/**
 * onayRoutes.ts — onay talebinin sunucu uçları (Onay Yönetimi C1a: SU1 aç, SU2 karar ver, SU3 listele).
 *
 *   • `POST /api/onay/talep` — damgaları (durum, talep eden, kiracı, zaman) sunucu yazar.
 *   • `POST /api/onay/:id/karar` — satır kilidi, geçiş tablosu, «kendi talebi» kuralı ve koşullu yazım TEK PG işleminde.
 *   • `GET /api/onay/talepler` — Yönetici / Müdür kiracının hepsini, öbür iç roller yalnız kendi talebini alır.
 *
 * Kural kararları `src/lib/onayKurali.ts`'tedir; burada kopyası yoktur. Yazım doğrudan SQL'dir (zaman alanları ISO dizesi).
 * Yayın ve denetim kaydı COMMIT'ten SONRA; denetim işlemin parçası değildir ve içerik (başlık, tutar, not) taşımaz.
 * Rotalar `express.json` ve `apiLimiter`'dan SONRA kayıtlıdır (server.ts).
 */
import { randomUUID } from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import { kendiTalebineKararVerebilir, onayGecisiGecerli, onayKararRoluMu, onayOnceligi } from '../../lib/onayKurali.js';
import { OnayKarariGovdesi, OnayTalebiGovdesi } from '../schemas.js';

interface Sorgu {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>; rowCount?: number | null }>;
}
export interface OnayPgHavuzu extends Sorgu {
  connect: () => Promise<Sorgu & { release: () => void }>;
}

/** server.ts'ten ihtiyaç duyulan HER ŞEY — açık liste (import DEĞİL; döngü olurdu). */
export interface OnayRouteCtx {
  getPgPool: () => OnayPgHavuzu | null;
  requireAuth: RequestHandler;
  requireMfaVerified: RequestHandler;
  requireStaff: RequestHandler;
  getUserRole: (uid: string) => Promise<string | null>;
  reqCompanyId: (req: Request) => Promise<string>;
  reqActor: (req: Request) => { uid: string; email: string };
  writeAuditLog: (actor: { uid: string; email: string }, action: string, details: string, diff?: undefined, kiraci?: string) => Promise<void>;
  /** server.ts `broadcastDocChange` — ham SQL yazımı açık istemcilere duyurulur. */
  broadcastDocChange: (coll: string, type: 'set' | 'delete', id: string, data?: unknown) => void;
}

const KOLEKSIYON = 'approvalRequests';
const KIMLIK = /^[A-Za-z0-9_-]{1,64}$/;
/** SU3 yanıtına giren alanlar (`OnayTalebi`; `id` ayrıca eklenir, `companyId` dönmez). */
const YANIT_ALANLARI = [
  'type', 'title', 'description', 'status', 'priority', 'amount', 'payload', 'kaynak', 'category', 'urgency', 'fileUrl', 'fileName',
  'fileSize', 'requestedByUid', 'requestedBy', 'requestedByRole', 'decidedByUid', 'approvedBy', 'managerNote', 'createdAt', 'resolvedAt',
] as const;
const HAVUZ_YOK = { success: false, error: 'Veritabanı yok.' } as const;

/** İşlem içinde verilen ret: ROLLBACK edilir ve bu durum + sabit ileti yanıt olur. */
class Ret extends Error {
  constructor(readonly durum: 403 | 404 | 409, ileti: string) { super(ileti); }
}
const bulunamadi = (): Ret => new Ret(404, 'Onay talebi bulunamadı.');

/** Tek PG işlemi: hata olursa ROLLBACK ve hata çağırana. */
async function islemde<T>(havuz: OnayPgHavuzu, is: (client: Sorgu) => Promise<T>): Promise<T> {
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

/** `users/<uid>.displayName` (kırpılmış, boş değilse), yoksa oturum e-postası. */
async function gorunenAd(client: Sorgu, aktor: { uid: string; email: string }): Promise<string> {
  const r = await client.query("SELECT data->>'displayName' AS ad FROM docs WHERE coll = 'users' AND id = $1", [aktor.uid]);
  const ad = r.rows[0]?.ad;
  return typeof ad === 'string' && ad.trim() !== '' ? ad.trim() : aktor.email;
}

export function onayRoutes(app: Express, C: OnayRouteCtx): void {
  const kapilar = [C.requireAuth, C.requireMfaVerified, C.requireStaff];
  /** Denetim işlemin parçası değildir: başarısızlığı yanıtı bozmaz. */
  const denetle = (req: Request, eylem: string, ayrinti: string, cid: string): Promise<void> =>
    C.writeAuditLog(C.reqActor(req), eylem, ayrinti, undefined, cid)
      .catch(e => console.warn('[onay] denetim kaydı yazılamadı:', e instanceof Error ? e.message : String(e)));
  const hata = (res: Response, yol: string, e: unknown, ileti: string): void => {
    if (e instanceof Ret) { res.status(e.durum).json({ success: false, error: e.message }); return; }
    console.error(yol, e instanceof Error ? e.message : String(e));
    res.status(500).json({ success: false, error: ileti });
  };

  app.post('/api/onay/talep', ...kapilar, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const cozum = OnayTalebiGovdesi.safeParse(req.body);
    if (!cozum.success) { res.status(400).json({ success: false, error: 'Talep bilgileri geçersiz.' }); return; }
    const g = cozum.data;
    try {
      const aktor = C.reqActor(req);
      const cid = await C.reqCompanyId(req);
      const rol = await C.getUserRole(aktor.uid);
      const id = randomUUID();
      const belge = await islemde(havuz, async client => {
        const yeni = {
          ...g,
          priority: g.priority ?? onayOnceligi(g.type, g.urgency),
          status: 'pending',
          requestedByUid: aktor.uid,
          requestedBy: await gorunenAd(client, aktor),
          // Rolsüz süper yöneticide boş metin.
          requestedByRole: rol ?? '',
          companyId: cid,
          createdAt: new Date().toISOString(),
        };
        await client.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)', [KOLEKSIYON, id, JSON.stringify(yeni)]);
        return yeni;
      });
      C.broadcastDocChange(KOLEKSIYON, 'set', id, belge);
      await denetle(req, 'Onay talebi açıldı', `${id} (${g.type})`, cid);
      res.json({ success: true, id });
    } catch (e) {
      hata(res, '[/api/onay/talep]', e, 'Onay talebi açılamadı.');
    }
  });

  app.post('/api/onay/:id/karar', ...kapilar, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const id = String(req.params.id);
    if (!KIMLIK.test(id)) { hata(res, '[/api/onay/karar]', bulunamadi(), ''); return; }
    const cozum = OnayKarariGovdesi.safeParse(req.body);
    if (!cozum.success) { res.status(400).json({ success: false, error: 'Karar bilgileri geçersiz.' }); return; }
    const { karar } = cozum.data;
    // Boş / yalnız boşluk not «verilmedi» sayılır.
    const not = cozum.data.not?.trim() ? cozum.data.not : undefined;
    try {
      const aktor = C.reqActor(req);
      const cid = await C.reqCompanyId(req);
      // Rol işlemden ÖNCE okunur: satır kilidi tutulurken havuzdan ikinci bağlantı istenmez.
      const rol = await C.getUserRole(aktor.uid);
      const belge = await islemde(havuz, async client => {
        const okunan = await client.query(
          "SELECT data FROM docs WHERE coll = 'approvalRequests' AND id = $1 AND data->>'companyId' = $2 FOR UPDATE",
          [id, cid],
        );
        if (!okunan.rows.length) throw bulunamadi();
        const kayit = okunan.rows[0].data as { status?: unknown; requestedByUid?: unknown };
        if (!onayKararRoluMu(rol)) throw new Ret(403, 'Talebe yalnız Yönetici ya da Müdür karar verebilir.');
        if (!onayGecisiGecerli(kayit, karar)) throw new Ret(409, 'Talep bu duruma geçirilemez.');
        if (kayit.requestedByUid === aktor.uid) {
          // Kiracı = `companyId`, yoksa belge kimliği. Durum ve son giriş BAKILMAZ (davet edilmiş hesap da sayılır).
          const sayim = await client.query(
            "SELECT count(*)::int AS n FROM docs WHERE coll = 'users' AND COALESCE(NULLIF(data->>'companyId', ''), id) = $1 AND data->>'role' IN ('Admin', 'Manager') AND id <> $2",
            [cid, aktor.uid],
          );
          if (!kendiTalebineKararVerebilir({ rol, talepEdenMi: true, baskaYetkiliSayisi: Number(sayim.rows[0].n) })) {
            throw new Ret(403, 'Kendi talebinizi onaylayamazsınız.');
          }
        }
        const sonuclandi = karar !== 'in_review';
        const yama = {
          status: karar,
          decidedByUid: aktor.uid,
          ...(not !== undefined ? { managerNote: not } : {}),
          ...(sonuclandi ? { approvedBy: await gorunenAd(client, aktor), resolvedAt: new Date().toISOString() } : {}),
        };
        // `managerNote` önce düşürülür: not verilmediyse önceki inceleme notu karar verenin notu gibi görünmez.
        const yazilan = await client.query(
          "UPDATE docs SET data = (data - 'managerNote') || $4::jsonb, updated_at = now() WHERE coll = 'approvalRequests' AND id = $1 AND data->>'companyId' = $2 AND data->>'status' = $3 RETURNING data",
          [id, cid, kayit.status, JSON.stringify(yama)],
        );
        if (!yazilan.rows.length) throw new Ret(409, 'Talep bu sırada değişti. Listeyi yenileyin.');
        return yazilan.rows[0].data;
      });
      C.broadcastDocChange(KOLEKSIYON, 'set', id, belge);
      await denetle(req, 'Onay talebi karar verildi', `${id}: ${karar}, karar veren ${aktor.email || aktor.uid}`, cid);
      res.json({ success: true, status: karar });
    } catch (e) {
      hata(res, '[/api/onay/karar]', e, 'Karar kaydedilemedi.');
    }
  });

  app.get('/api/onay/talepler', ...kapilar, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    try {
      const { uid } = C.reqActor(req);
      const cid = await C.reqCompanyId(req);
      const hepsi = onayKararRoluMu(await C.getUserRole(uid));
      const r = await havuz.query(
        `SELECT id, data FROM docs WHERE coll = 'approvalRequests' AND data->>'companyId' = $1${hepsi ? '' : " AND data->>'requestedByUid' = $2"} ORDER BY data->>'createdAt' DESC`,
        hepsi ? [cid] : [cid, uid],
      );
      const talepler = r.rows.map(satir => {
        const veri = satir.data as Record<string, unknown>;
        return Object.fromEntries([['id', satir.id], ...YANIT_ALANLARI.filter(a => a in veri).map(a => [a, veri[a]])]);
      });
      res.json({ success: true, talepler });
    } catch (e) {
      hata(res, '[/api/onay/talepler]', e, 'Talepler alınamadı.');
    }
  });
}
