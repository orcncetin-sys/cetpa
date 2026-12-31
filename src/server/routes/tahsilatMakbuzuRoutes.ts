/**
 * tahsilatMakbuzuRoutes.ts: tahsilat makbuzunun üç ucu ve numara veren TEK yol `makbuzUygula` (şartname «Tahsilat makbuzu»
 * MK6, MK8, MK9).
 *
 *   • `GET  /api/muhasebe/tahsilat-makbuzu/basim`: basım anında okunan firma bilgisi ve makbuz ekleri (dondurulmaz).
 *   • `GET  /api/muhasebe/tahsilat-makbuzu/onizleme`: «ver» ne yapacak (yazmaz).
 *   • `POST /api/muhasebe/tahsilat-makbuzu/ver`: onaylanan planı uygular.
 *
 * Gece adımı (routes/mikro/gece.ts) aynı `makbuzUygula`'yı `gece` kipiyle çağırır: taşıma ve iptal YALNIZ insan onayıyla.
 * Yazım tek PG işlemindedir ve kiracı danışma kilidi altında plan yeniden hesaplanır. Mikro'ya YAZILMAZ. GUID, vergi no ve
 * cari kodu günlüğe / denetime yazılmaz.
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import { tahsilatMakbuzuVermeYetkisi, type AppRole, type DbOp } from '../../lib/rbac.js';
import type { AdminDbLike } from '../adminDbTypes.js';
import { yaziciyiIstegeBagla } from '../bakimKilidi.js';
import { bakimKilidiMesaji } from '../mikro/arkaPlanIsi.js';
import { adaySirasi, kurusOku, type MakbuzAdayi } from '../rapor/tahsilatMakbuzuAdaylari.js';
import { makbuzPlani, type MakbuzPlani } from '../rapor/tahsilatMakbuzuPlani.js';
import { firmaKimligiOku } from './firmaKimligiRoutes.js';
import { makbuzEkleriOku } from './makbuzEkleriRoutes.js';
import { cariAktarimKosuyor } from './mikro/sqlImport.js';

export const TAHSILAT_MAKBUZU_KOLEKSIYONU = 'tahsilatMakbuzlari';

type Belge = Record<string, unknown>;
interface Sorgu {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Belge[] }>;
}
export interface MakbuzPgHavuzu extends Sorgu {
  connect: () => Promise<Sorgu & { release: () => void }>;
}

/** Kiracının planı; `ver`, gece (kilit altında) ve önizleme AYNI okumayı kullanır. */
async function planOku(q: Sorgu, cid: string): Promise<{ plan: MakbuzPlani; makbuzlar: Belge[] }> {
  const oku = async (coll: string, etiketsizDahil = false): Promise<Belge[]> => {
    const { rows } = await q.query(
      `SELECT id, data FROM docs WHERE coll = $1 AND (data->>'companyId' = $2${etiketsizDahil ? " OR NOT (data ? 'companyId')" : ''})`,
      [coll, cid],
    );
    return rows.map(r => ({ ...(r.data as Belge), id: String(r.id) }));
  };
  const satirlar = await oku('mikroCariHareketler');
  const leadler = await oku('leads', true);   // etiketsiz eski lead kabul (MK5b)
  const bankalar = await oku('bankAccounts');
  const makbuzlar = await oku(TAHSILAT_MAKBUZU_KOLEKSIYONU);
  return { plan: makbuzPlani({ satirlar, leadler, bankalar, cid, makbuzlar }), makbuzlar };
}

/** Elle vermede numara alacaklar: yeni + olası yineleme, birlikte MK5 sırasında. */
const numaralanacaklar = (plan: MakbuzPlani): MakbuzAdayi[] => [...plan.yeni, ...plan.olasiYineleme].sort(adaySirasi);

export interface PlanOzeti { adet: number; toplamKurus: number; ozet: string }
/** Onaylanan şey: dondurulacak iş alanları + taşıma, iptal ve olası yineleme listeleri. `verildi` / `veren` / `durum` GİRMEZ. */
function planOzeti(plan: MakbuzPlani): PlanOzeti {
  const sirali = numaralanacaklar(plan);
  const icerik = JSON.stringify({
    numaralanacak: sirali.map(a => [a.tarih, a.tutar, a.cariKod, a.cariAd, a.vergiNo, a.yontem, a.banka, a.odenenFirma, a.belgeNo,
      a.kaynak.guid, a.kaynak.evrakTipi, a.kaynak.seri, a.kaynak.sira]),
    olasiYineleme: plan.olasiYineleme.map(a => a.kaynak.guid),
    tasinacak: plan.tasinacak.map(t => [t.id, t.kaynak.guid]),
    iptalEdilecek: plan.iptalEdilecek.map(i => [i.id, i.neden]),
  });
  return {
    adet: sirali.length,
    // Aday tutarı her zaman okunur (MK2 `tutarYok` aday olmaz); `kurusOku` burada `null` dönmez.
    toplamKurus: sirali.reduce((t, a) => t + Number(kurusOku(a.tutar)), 0),
    ozet: createHash('sha256').update(icerik).digest('hex'),
  };
}

export type MakbuzKipi = { tur: 'gece' } | { tur: 'elle'; beklenen: PlanOzeti };
export type UygulaSonucu =
  | { tur: 'aktarimKosuyor' }
  | { tur: 'uyusmazlik' }
  | {
    tur: 'tamam'; verilen: number; tasinan: number; iptalEdilen: number; ilkNo: string | null; sonNo: string | null;
    /** Yalnız gece kipinde dolar: insan onayı bekleyenler. */
    bekleyen: { tasima: number; iptal: number; olasiYineleme: number };
  };

export interface UygulaDep {
  havuz: MakbuzPgHavuzu;
  broadcastDocChange: (coll: string, type: 'set', id: string, data: unknown) => void;
  veren: string;
}

const makbuzNo = (sira: number): string => `TM-${String(sira).padStart(6, '0')}`;
const makbuzKimligi = (cid: string, sira: number): string => 'tm-' + createHash('sha256').update(`${cid}|${sira}`).digest('hex');

/** İki yazıcı aynı numarayı almaya çalıştı: işlem geri alınır. */
class NumaraCakismasi extends Error {}

/**
 * Tek PG işlemi (MK8). Bakım kilidi ÇAĞIRANINDIR (uç `yaziciyiIstegeBagla`, gece `yaziciOlarakCalistir`).
 * `gece`: taşıma / iptal bekleyen plan varsa HİÇBİR ŞEY yazılmaz; yoksa yalnız «yeni» adaylar numara alır.
 */
export async function makbuzUygula(d: UygulaDep, cid: string, kip: MakbuzKipi): Promise<UygulaSonucu> {
  if (cariAktarimKosuyor()) return { tur: 'aktarimKosuyor' };
  const client = await d.havuz.connect();
  const yazilanlar: Array<{ id: string; data: Belge }> = [];
  let sonuc: UygulaSonucu;
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`tahsilat-makbuzu:${cid}`]);
    const { plan, makbuzlar } = await planOku(client, cid);
    // Aktarım okuma sırasında başladıysa yarım ayna okunmuş olabilir.
    if (cariAktarimKosuyor()) { await client.query('ROLLBACK'); return { tur: 'aktarimKosuyor' }; }
    if (kip.tur === 'elle') {
      const o = planOzeti(plan);
      if (o.adet !== kip.beklenen.adet || o.toplamKurus !== kip.beklenen.toplamKurus || o.ozet !== kip.beklenen.ozet) {
        await client.query('ROLLBACK');
        return { tur: 'uyusmazlik' };
      }
    }
    const gece = kip.tur === 'gece';
    const bekliyor = gece && (plan.tasinacak.length > 0 || plan.iptalEdilecek.length > 0);
    const eski = new Map(makbuzlar.map(m => [String(m.id), m]));
    const guncelle = async (id: string, yama: (m: Belge) => Belge): Promise<void> => {
      // Plan bu işlemde okunan belgelerden üretildi: kimlik haritada vardır.
      const { id: _kimlik, ...m } = eski.get(id) as Belge;
      const data = { ...m, ...yama(m) };
      await client.query('UPDATE docs SET data = $3 WHERE coll = $1 AND id = $2', [TAHSILAT_MAKBUZU_KOLEKSIYONU, id, JSON.stringify(data)]);
      yazilanlar.push({ id, data });
    };

    let tasinan = 0, iptalEdilen = 0;
    if (!gece) {
      for (const t of plan.tasinacak) {
        await guncelle(t.id, m => ({ kaynak: t.kaynak, oncekiKaynaklar: [...(Array.isArray(m.oncekiKaynaklar) ? m.oncekiKaynaklar : []), t.eskiKaynak] }));
        tasinan++;
      }
      const simdi = new Date().toISOString();
      for (const i of plan.iptalEdilecek) {
        await guncelle(i.id, () => ({ durum: 'iptal', iptalNedeni: i.neden, iptalTarihi: simdi }));
        iptalEdilen++;
      }
    }

    const verilecek = !gece ? numaralanacaklar(plan) : bekliyor ? [] : plan.yeni;
    const numaralar: string[] = [];
    if (verilecek.length) {
      // Kiracının İPTALLERİ DÂHİL, sayısal.
      const { rows } = await client.query(
        "SELECT MAX((data->>'sira')::int) AS son FROM docs WHERE coll = $1 AND data->>'companyId' = $2",
        [TAHSILAT_MAKBUZU_KOLEKSIYONU, cid],
      );
      // Hiç makbuz yoksa `MAX` NULL döner: ilk numara 1.
      let sira = rows[0]?.son === null ? 0 : Number(rows[0]?.son);
      if (!Number.isInteger(sira)) throw new Error('son makbuz numarası okunamadı');
      const verildi = new Date().toISOString();
      for (const a of verilecek) {
        sira++;
        const id = makbuzKimligi(cid, sira);
        const data: Belge = {
          companyId: cid, seri: 'TM', sira, no: makbuzNo(sira), ...a, oncekiKaynaklar: [], durum: 'gecerli',
          iptalNedeni: null, iptalTarihi: null, verildi, veren: d.veren,
        };
        const yazim = await client.query(
          'INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3) ON CONFLICT (coll, id) DO NOTHING RETURNING id',
          [TAHSILAT_MAKBUZU_KOLEKSIYONU, id, JSON.stringify(data)],
        );
        if (!yazim.rows.length) throw new NumaraCakismasi('makbuz numarası zaten kullanılmış');
        yazilanlar.push({ id, data });
        numaralar.push(makbuzNo(sira));
      }
    }
    await client.query('COMMIT');
    sonuc = {
      tur: 'tamam', verilen: numaralar.length, tasinan, iptalEdilen,
      ilkNo: numaralar[0] ?? null, sonNo: numaralar[numaralar.length - 1] ?? null,
      bekleyen: gece
        ? { tasima: plan.tasinacak.length, iptal: plan.iptalEdilecek.length, olasiYineleme: plan.olasiYineleme.length }
        : { tasima: 0, iptal: 0, olasiYineleme: 0 },
    };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
  for (const y of yazilanlar) d.broadcastDocChange(TAHSILAT_MAKBUZU_KOLEKSIYONU, 'set', y.id, y.data);
  return sonuc;
}

/** «N makbuz verildi (TM-000001 - TM-000009)»: yalnız adet ve numara aralığı. */
export const verilenMetni = (s: { verilen: number; ilkNo: string | null; sonNo: string | null }): string =>
  s.verilen ? `${s.verilen} makbuz verildi (${s.ilkNo} - ${s.sonNo})` : 'yeni makbuz yok';

/** Önizleme yanıtı (MK9). GUID DÖNMEZ. */
function onizlemeGovdesi(plan: MakbuzPlani) {
  const sirali = numaralanacaklar(plan);
  const yontem = { havale: 0, kart: 0, cek: 0, yontemsiz: 0 };
  for (const a of sirali) yontem[a.yontem ?? 'yontemsiz']++;
  return {
    yeni: plan.yeni.length,
    olasiYineleme: plan.olasiYineleme.length,
    ...planOzeti(plan),
    tasinacak: plan.tasinacak.map(t => ({ no: t.no, neden: t.neden })),
    iptalEdilecek: plan.iptalEdilecek.map(i => ({ no: i.no, neden: i.neden })),
    ilkTarih: sirali[0]?.tarih ?? null,
    sonTarih: sirali[sirali.length - 1]?.tarih ?? null,
    yontem,
    disarida: plan.disarida.map(x => ({
      neden: x.neden, cariAd: x.cariAd, tarih: x.tarih, tutar: x.tutar, evrakTipi: x.evrakTipi, cinsi: x.cinsi,
      ...(x.virman ? { virmanCariAd: x.virman.cariAd } : {}),
    })),
  };
}

export interface TahsilatMakbuzuRouteCtx {
  getAdminDb: () => AdminDbLike;
  getPgPool: () => MakbuzPgHavuzu | null;
  requireAuth: RequestHandler;
  requireMfaVerified: RequestHandler;
  requireCollectionAccess: (coll: string, op: DbOp) => RequestHandler;
  getUserRole: (uid: string) => Promise<AppRole | null>;
  reqCompanyId: (req: Request) => Promise<string>;
  reqActor: (req: Request) => { uid: string; email: string };
  serverTenantId: () => Promise<string>;
  writeAuditLog: (actor: { uid: string; email: string }, action: string, details: string, diff?: undefined, kiraci?: string) => Promise<void>;
  broadcastDocChange: (coll: string, type: 'set' | 'delete', id: string, data?: unknown) => void;
}

const YOL = '/api/muhasebe/tahsilat-makbuzu';
const HAVUZ_YOK = { success: false, error: 'Veritabanı yok.' } as const;
const AKTARIM_KOSUYOR = 'Mikro cari hareket aktarımı koşuyor. Bitince yeniden deneyin.';
const hataMetni = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export function tahsilatMakbuzuRoutes(app: Express, C: TahsilatMakbuzuRouteCtx): void {
  const onbelleksiz: RequestHandler = (_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); };
  /** Verme yetkisi: koleksiyon yazma kapısı DEĞİL (sunucu-yazar koleksiyon); tek işlev, süper yönetici baypası yok. */
  const vermeKapisi: RequestHandler = async (req, res, next) => {
    try {
      if (tahsilatMakbuzuVermeYetkisi(await C.getUserRole((req as Request & { uid?: string }).uid || ''))) { next(); return; }
      res.status(403).json({ success: false, error: 'Makbuz verme yetkiniz yok.' });
    } catch (e) {
      console.error('[tahsilat-makbuzu]', hataMetni(e));
      res.status(500).json({ success: false, error: 'Yetki okunamadı.' });
    }
  };

  app.get('/api/muhasebe/tahsilat-makbuzu/basim', onbelleksiz, C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('tahsilatMakbuzlari', 'read'), async (req: Request, res: Response) => {
    try {
      const cid = await C.reqCompanyId(req);
      const db = C.getAdminDb();
      const k = await firmaKimligiOku(db, cid, C.serverTenantId);
      res.json({
        success: true,
        firma: {
          unvan: k.companyName, adres: k.address, telefon: k.phone, eposta: k.email, web: k.website,
          vergiDairesi: k.taxOffice, vergiNo: k.taxNo,
        },
        ek: await makbuzEkleriOku(db, cid),
      });
    } catch (e) {
      console.error(`[${YOL}/basim]`, hataMetni(e));
      res.status(500).json({ success: false, error: 'Basım bilgileri okunamadı.' });
    }
  });

  app.get('/api/muhasebe/tahsilat-makbuzu/onizleme', onbelleksiz, C.requireAuth, C.requireMfaVerified, vermeKapisi, async (req: Request, res: Response) => {
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    try {
      const { plan } = await planOku(havuz, await C.reqCompanyId(req));
      res.json({ success: true, ...onizlemeGovdesi(plan) });
    } catch (e) {
      console.error(`[${YOL}/onizleme]`, hataMetni(e));
      res.status(500).json({ success: false, error: 'Makbuz önizlemesi hazırlanamadı.' });
    }
  });

  app.post('/api/muhasebe/tahsilat-makbuzu/ver', onbelleksiz, C.requireAuth, C.requireMfaVerified, vermeKapisi, async (req: Request, res: Response) => {
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const { adet, toplamKurus, ozet } = (req.body ?? {}) as Belge;
    if (typeof adet !== 'number' || !Number.isInteger(adet) || typeof toplamKurus !== 'number' || !Number.isInteger(toplamKurus) || typeof ozet !== 'string') {
      res.status(400).json({ success: false, error: 'Gövde geçersiz: adet, toplamKurus ve ozet gerekli.' });
      return;
    }
    try {
      const cid = await C.reqCompanyId(req);
      const kilit = await yaziciyiIstegeBagla(havuz, `tahsilat-makbuzu:${randomUUID()}`, res);
      if (kilit) { res.status(423).json({ success: false, error: bakimKilidiMesaji(kilit) }); return; }
      const aktor = C.reqActor(req);
      const s = await makbuzUygula(
        { havuz, broadcastDocChange: C.broadcastDocChange, veren: aktor.email || aktor.uid },
        cid, { tur: 'elle', beklenen: { adet, toplamKurus, ozet } },
      );
      if (s.tur === 'aktarimKosuyor') { res.status(409).json({ success: false, error: AKTARIM_KOSUYOR }); return; }
      if (s.tur === 'uyusmazlik') { res.status(409).json({ success: false, error: 'Liste önizlemeden sonra değişti. Önizlemeyi yenileyin.' }); return; }
      if (s.verilen || s.tasinan || s.iptalEdilen) {
        // Denetim işlemin parçası değildir: başarısızlığı yanıtı bozmaz.
        await C.writeAuditLog(aktor, 'Tahsilat makbuzu verildi', `${verilenMetni(s)}; ${s.tasinan} taşındı, ${s.iptalEdilen} iptal edildi`, undefined, cid)
          .catch(e => console.warn('[tahsilat makbuzu] denetim kaydı yazılamadı:', hataMetni(e)));
      }
      res.json({ success: true, verilen: s.verilen, tasinan: s.tasinan, iptalEdilen: s.iptalEdilen, ilkNo: s.ilkNo, sonNo: s.sonNo });
    } catch (e) {
      console.error(`[${YOL}/ver]`, hataMetni(e));
      if (e instanceof NumaraCakismasi) { res.status(409).json({ success: false, error: 'Makbuz numarası çakıştı. Yeniden deneyin.' }); return; }
      res.status(500).json({ success: false, error: 'Makbuzlar oluşturulamadı.' });
    }
  });
}
