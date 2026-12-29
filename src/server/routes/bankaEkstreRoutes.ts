/**
 * bankaEkstreRoutes.ts — banka hareketlerini ekstreden yazan ve geri alan iki uç (şartname «banka hareketleri ekstreden» BE4 /
 * BE5). Hareketler mevcut `bankTransactions` koleksiyonuna `source: 'import'` ile yazılır.
 *
 *   • `POST /api/banka/ekstre-ice-aktar` — tek PG işlemi. YİNELENEBİLİR: belge kimliği (kiracı, hesap, tarih, tutar, bakiye, sıra)
 *     özetidir; sıra, aynı (tarih, tutar, bakiye) üçlüsünün gövdedeki kaçıncı geçişi olduğudur (SAYAÇ: gün içinde meşru yinelenen
 *     satır kaybolmaz, aynı dosya ikinci kez satır eklemez). Açıklama kimliğe GİRMEZ.
 *   • `DELETE /api/banka/ekstre-partisi/:parti` — bir yüklemenin EKLEDİĞİ satırları siler (istemci POST + `X-Cetpa-Method` tüneller).
 *
 * Yazım doğrudan SQL'dir: parti alanları (`importBatch`, `importFile`, `daySeq`) `/api/db` yolunda sunucu türetilen alandır.
 * Denetim kaydı ve yayın COMMIT'ten SONRA; denetim işlemin parçası değildir.
 *
 * GÖVDE AYRIŞTIRICISI: genel `express.json` sınırı 100 KB; 5.000 satır bunu aşar. Bu yol için ayrıştırıcı GENEL ayrıştırıcıdan
 * ÖNCE bağlanır (server.ts; `stokKodGocuGovdeAyristiricisi` deseni). Rotalar `express.json` ve `apiLimiter`'dan SONRA kayıtlıdır.
 */
import { createHash, randomUUID } from 'node:crypto';
import express, { type Express, type NextFunction, type Request, type RequestHandler, type Response } from 'express';
import type { DbOp } from '../../lib/rbac.js';
import { kurus } from '../../utils/muhasebe/ekstreHareket.js';
import { yaziciyiIstegeBagla } from '../bakimKilidi.js';
import { bakimKilidiMesaji } from '../mikro/arkaPlanIsi.js';
import { EkstreIceAktarGovdesi } from '../schemas.js';

/** Gövde ayrıştırıcısının bağlandığı yol (server.ts `app.use(EKSTRE_ICE_AKTAR_YOLU, …)`). */
export const EKSTRE_ICE_AKTAR_YOLU = '/api/banka/ekstre-ice-aktar';
/** 5.000 satır × (500 karakter açıklama + alanlar). */
const GOVDE_SINIRI = '4mb';

/** Bu yolun gövde ayrıştırıcısı + yalnız ayrıştırma hatasını yanıtlayan hata ara katmanı (başka hata genel yakalayıcıya gider). */
export function bankaEkstreGovdeAyristiricisi(): Array<RequestHandler | ((err: unknown, req: Request, res: Response, next: NextFunction) => void)> {
  return [
    express.json({ limit: GOVDE_SINIRI }),
    (err: unknown, _req: Request, res: Response, next: NextFunction): void => {
      const tur = err && typeof err === 'object' ? (err as { type?: unknown }).type : undefined;
      if (tur === 'entity.parse.failed') { res.status(400).json({ success: false, error: 'Gövde JSON olarak okunamadı.' }); return; }
      if (tur === 'entity.too.large') { res.status(413).json({ success: false, error: 'Gövde çok büyük (en çok 4 MB).' }); return; }
      next(err);
    },
  ];
}

interface Sorgu {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>; rowCount?: number | null }>;
}
export interface BankaEkstrePgHavuzu extends Sorgu {
  connect: () => Promise<Sorgu & { release: () => void }>;
}

/** server.ts'ten ihtiyaç duyulan HER ŞEY — açık liste (import DEĞİL; döngü olurdu). */
export interface BankaEkstreRouteCtx {
  getPgPool: () => BankaEkstrePgHavuzu | null;
  requireAuth: RequestHandler;
  requireMfaVerified: RequestHandler;
  requireCollectionAccess: (coll: string, op: DbOp) => RequestHandler;
  reqCompanyId: (req: Request) => Promise<string>;
  reqActor: (req: Request) => { uid: string; email: string };
  /** server.ts `sahipliDoc` — yabancı kiracının belgesinde `null`. */
  sahipliDoc: (req: Request, coll: string, id: string) => Promise<Record<string, unknown> | null>;
  writeAuditLog: (actor: { uid: string; email: string }, action: string, details: string, diff?: undefined, kiraci?: string) => Promise<void>;
  /** server.ts `broadcastDocChange` — ham SQL yazımı açık istemcilere duyurulur. */
  broadcastDocChange: (coll: string, type: 'set' | 'delete', id: string, data?: unknown) => void;
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const HAVUZ_YOK = { success: false, error: 'Veritabanı yok.' } as const;

const doluMetin = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';

/** Tek PG işlemi: hata olursa ROLLBACK ve hata çağırana. */
async function islemde<T>(havuz: BankaEkstrePgHavuzu, is: (client: Sorgu) => Promise<T>): Promise<T> {
  const client = await havuz.connect();
  try {
    await client.query('BEGIN');
    const sonuc = await is(client);
    await client.query('COMMIT');
    return sonuc;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
}

export function bankaEkstreRoutes(app: Express, C: BankaEkstreRouteCtx): void {
  /** Denetim işlemin parçası değildir: başarısızlığı yanıtı bozmaz. */
  const denetle = (req: Request, eylem: string, ayrinti: string, cid: string): Promise<void> =>
    C.writeAuditLog(C.reqActor(req), eylem, ayrinti, undefined, cid)
      .catch(e => console.warn('[banka ekstresi] denetim kaydı yazılamadı:', e instanceof Error ? e.message : String(e)));

  app.post('/api/banka/ekstre-ice-aktar', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('bankTransactions', 'write'), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    // Gövdeden DEĞER ve bilinmeyen anahtarın ADI yankılanmaz: yalnız ilk sorunun yolu döner.
    const cozum = EkstreIceAktarGovdesi.safeParse(req.body);
    if (!cozum.success) {
      res.status(400).json({ success: false, error: 'Ekstre gövdesi geçersiz.', alan: cozum.error.issues[0].path.join('.') });
      return;
    }
    const g = cozum.data;
    try {
      const cid = await C.reqCompanyId(req);
      const hesap = await C.sahipliDoc(req, 'bankAccounts', g.accountId);
      if (!hesap) { res.status(404).json({ success: false, error: 'Banka hesabı bulunamadı.' }); return; }
      // Ad ve para birimi İSTEMCİDEN ALINMAZ; bilinmeyen para birimi 'TRY' sayılmaz.
      const accountName = hesap.bankName;
      const currency = hesap.currency;
      if (!doluMetin(accountName)) { res.status(422).json({ success: false, error: 'Banka hesabının adı yok. Banka & Kasa\'dan hesabı düzenleyin.' }); return; }
      if (!doluMetin(currency)) { res.status(422).json({ success: false, error: 'Banka hesabının para birimi yok. Banka & Kasa\'dan hesabı düzenleyin.' }); return; }

      // Bakım kilidi: depo transferi ucuyla aynı (uç yazıcı olarak kaydolur; kayıt yanıt bitince silinir).
      const kilit = await yaziciyiIstegeBagla(havuz, `banka-ekstre:${randomUUID()}`, res);
      if (kilit) { res.status(423).json({ success: false, error: bakimKilidiMesaji(kilit) }); return; }

      const parti = randomUUID();
      const createdAt = new Date().toISOString();
      const gecisSayaci = new Map<string, number>();
      const gunSayaci = new Map<string, number>();
      const belgeler = g.satirlar.map(s => {
        const anahtar = `${s.tarih}|${kurus(s.tutar)}|${kurus(s.bakiye)}`;
        const n = gecisSayaci.get(anahtar) ?? 0;
        gecisSayaci.set(anahtar, n + 1);
        const daySeq = gunSayaci.get(s.tarih) ?? 0;
        gunSayaci.set(s.tarih, daySeq + 1);
        const id = 'ekstre-' + createHash('sha256').update(`${cid}|${g.accountId}|${anahtar}|${n}`).digest('hex').slice(0, 40);
        return {
          id, accountId: g.accountId, accountName, date: s.tarih,
          ...(s.saat !== undefined ? { time: s.saat } : {}),
          description: s.aciklama, amount: s.tutar, type: s.tutar > 0 ? 'credit' : 'debit', balance: s.bakiye, currency,
          reference: s.referans ?? '', costCenterId: g.costCenterId ?? '', costCenterName: g.costCenterName ?? '',
          source: 'import', daySeq, importBatch: parti,
          ...(g.dosyaAdi?.trim() ? { importFile: g.dosyaAdi } : {}),
          companyId: cid, createdAt,
        };
      });

      const eklenenler = await islemde(havuz, async client => {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`banka-ekstre:${cid}:${g.accountId}`]);
        const eklenen: typeof belgeler = [];
        for (const b of belgeler) {
          const r = await client.query(
            'INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3) ON CONFLICT (coll, id) DO NOTHING RETURNING id',
            ['bankTransactions', b.id, JSON.stringify(b)],
          );
          if (r.rows.length) eklenen.push(b);
        }
        return eklenen;
      });

      for (const b of eklenenler) C.broadcastDocChange('bankTransactions', 'set', b.id, b);
      const tarihler = g.satirlar.map(s => s.tarih).sort();
      const ilkTarih = tarihler[0];
      const sonTarih = tarihler[tarihler.length - 1];
      const eklenen = eklenenler.length;
      const zatenVar = belgeler.length - eklenen;
      // Açıklama metinleri ve tutarlar kayda GİRMEZ.
      await denetle(req, 'Banka ekstresi içe aktarıldı',
        `${accountName}: ${eklenen} eklendi, ${zatenVar} zaten vardı (${ilkTarih} – ${sonTarih}), yükleme ${parti}`, cid);
      res.json({ success: true, eklenen, zatenVar, parti, ilkTarih, sonTarih });
    } catch (e) {
      console.error('[/api/banka/ekstre-ice-aktar]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Ekstre içe aktarılamadı.' });
    }
  });

  app.delete('/api/banka/ekstre-partisi/:parti', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('bankTransactions', 'delete'), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const parti = String(req.params.parti);
    if (!UUID_V4.test(parti)) { res.status(400).json({ success: false, error: 'Geçersiz yükleme kimliği.' }); return; }
    try {
      const cid = await C.reqCompanyId(req);
      const kilit = await yaziciyiIstegeBagla(havuz, `banka-ekstre:${randomUUID()}`, res);
      if (kilit) { res.status(423).json({ success: false, error: bakimKilidiMesaji(kilit) }); return; }

      // Kiracı koşulu ZORUNLU: etiketsiz belge silinmez.
      const silinenler = await islemde(havuz, async client => (await client.query(
        "DELETE FROM docs WHERE coll = 'bankTransactions' AND data->>'importBatch' = $1 AND data->>'source' = 'import' AND data->>'companyId' = $2 RETURNING id, data",
        [parti, cid],
      )).rows.map(r => ({ id: String(r.id), data: r.data })));

      for (const r of silinenler) C.broadcastDocChange('bankTransactions', 'delete', r.id, r.data);
      await denetle(req, 'Banka ekstresi yüklemesi geri alındı', `${silinenler.length} satır silindi, yükleme ${parti}`, cid);
      res.json({ success: true, silinen: silinenler.length });
    } catch (e) {
      console.error('[/api/banka/ekstre-partisi]', e instanceof Error ? e.message : String(e));
      res.status(500).json({ success: false, error: 'Yükleme geri alınamadı.' });
    }
  });
}
