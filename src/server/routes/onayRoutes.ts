/**
 * onayRoutes.ts — onay talebinin sunucu uçları (Onay Yönetimi C1a: SU1 aç, SU2 karar ver, SU3 listele; C2: SU4–SU6 satın alma).
 *
 *   • `POST /api/onay/talep` — damgaları (durum, talep eden, kiracı, zaman) sunucu yazar.
 *   • `POST /api/onay/:id/karar` — satır kilidi, geçiş tablosu, «kendi talebi» kuralı ve koşullu yazım TEK PG işleminde.
 *   • `GET /api/onay/talepler` — Yönetici / Müdür kiracının hepsini, öbür iç roller yalnız kendi talebini alır.
 *   • `POST /api/satin-alma/siparis` — sipariş ve onay talebi TEK işlemde doğar.
 *   • `POST /api/satin-alma/siparis/:id` — içerik güncellenir ve YENİ talep açılır (iptal edilmiş sipariş böyle geri alınır).
 *   • `POST /api/satin-alma/siparis/:id/durum` — ilerletme ve iptal; teslimde stok girişi AYNI işlemde (GS1–GS5). `geriAl` ile
 *     bir adım geri; teslimin stok girişi de AYNI işlemde geri alınır (GA3, GA4).
 *
 * Satın alma siparişinde kilit sırası her yolda: önce onay talebi satırı, sonra sipariş satırı. Her UPDATE okunan durumu koşul
 * olarak taşır; 0 satırda 409 ve işlemin TAMAMI geri alınır.
 *
 * Kural kararları `src/lib/onayKurali.ts` ve `src/lib/satinAlmaDurumu.ts`'tedir; burada kopyası yoktur. Yazım doğrudan SQL'dir (zaman alanları ISO dizesi).
 * Yayın ve denetim kaydı COMMIT'ten SONRA; denetim işlemin parçası değildir ve içerik (başlık, tutar, not) taşımaz.
 * Zil bildirimi denetimden SONRA ve işlem dışında yazılır: yeni talep kiracının yetkililerine, karar ve sistem kapatması talebin
 * sahibine. Bildirim hatası loglanır, uç yanıtını değiştirmez.
 * Rotalar `express.json` ve `apiLimiter`'dan SONRA kayıtlıdır (server.ts).
 */
import { createHash, randomUUID } from 'node:crypto';
import type { Express, Request, RequestHandler, Response } from 'express';
import { kendiTalebineKararVerebilir, ONAY_KARAR_ROLLERI, onayGecisiGecerli, onayKararRoluMu, onayOnceligi } from '../../lib/onayKurali.js';
import { STAFF_ROLES, type DbOp } from '../../lib/rbac.js';
import { duzenlenebilir, iptalEdilebilir, oncekiDurum, onayliMi, sonrakiDurum, SIPARIS_ACAN_ROLLER } from '../../lib/satinAlmaDurumu.js';
import { satinAlmaTalebi, type TalepSiparisi } from '../../lib/satinAlmaTalebi.js';
import { metniKes } from '../../utils/muhasebe/ekstreOku.js';
import { kurusaYuvarla } from '../../utils/para.js';
import { yaziciyiIstegeBagla } from '../bakimKilidi.js';
import { bakimKilidiMesaji } from '../mikro/arkaPlanIsi.js';
import {
  OnayKarariGovdesi, OnayTalebiGovdesi, SatinAlmaDurumGovdesi, SatinAlmaGuncellemeGovdesi, SatinAlmaSiparisGovdesi,
} from '../schemas.js';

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
  requireCollectionAccess: (coll: string, op: DbOp) => RequestHandler;
  getUserRole: (uid: string) => Promise<string | null>;
  reqCompanyId: (req: Request) => Promise<string>;
  reqActor: (req: Request) => { uid: string; email: string };
  writeAuditLog: (actor: { uid: string; email: string }, action: string, details: string, diff?: undefined, kiraci?: string) => Promise<void>;
  /** server.ts `broadcastDocChange` — ham SQL yazımı açık istemcilere duyurulur. */
  broadcastDocChange: (coll: string, type: 'set' | 'delete', id: string, data?: unknown) => void;
  /** Belge kimliği (GUID biçiminde değil): stok hareketi bununla yazılır, `teslimStokGirisi`. */
  genDocId: () => string;
}

const KOLEKSIYON = 'approvalRequests';
const KIMLIK = /^[A-Za-z0-9_-]{1,64}$/;
/** SU3 yanıtına giren alanlar (`OnayTalebi`; `id` ayrıca eklenir, `companyId` dönmez). */
const YANIT_ALANLARI = [
  'type', 'title', 'description', 'status', 'priority', 'amount', 'payload', 'kaynak', 'category', 'urgency', 'fileUrl', 'fileName',
  'fileSize', 'requestedByUid', 'requestedBy', 'requestedByRole', 'decidedByUid', 'approvedBy', 'managerNote', 'createdAt', 'resolvedAt',
] as const;
const HAVUZ_YOK = { success: false, error: 'Veritabanı yok.' } as const;
const SIPARIS = 'purchaseOrders';
const GECERSIZ_SIPARIS = { success: false, error: 'Sipariş bilgileri geçersiz.' } as const;
/** `totalAmount` bu değerden küçük olmalı. */
const TOPLAM_SINIRI = 1e12;

type Veri = Record<string, unknown>;
/** Yazılan bir belge: COMMIT'ten sonra yayınlanır. `silindi` ise `data` silinen belgenin son hâlidir (kiracı etiketi). */
interface Yazilan { coll: string; id: string; data: unknown; silindi?: true }
type SiparisIcerigi = ReturnType<typeof SatinAlmaGuncellemeGovdesi.parse>;

/** Bir olayın zil bildirimi. `bekliyor` yetkililere, `karar` / `kapandi` talebin sahibine gider. */
type Bildirim = { talepId: string; type: 'info' | 'success' | 'warning'; title: string; message: string } & (
  | { olay: 'bekliyor'; katkiUidler: readonly unknown[] }
  | { olay: 'karar'; sahipUid: unknown; sonuclandi: boolean }
  | { olay: 'kapandi'; sahipUid: unknown }
);
/** Bir olayda en çok bu kadar alıcıya yazılır. */
const ALICI_SINIRI = 50;
const KARAR_BILDIRIMI = {
  approved: { type: 'success', title: 'Talebiniz onaylandı' },
  rejected: { type: 'warning', title: 'Talebiniz reddedildi' },
  in_review: { type: 'info', title: 'Talebiniz incelemeye alındı' },
} as const;
const metin = (v: unknown): string => (typeof v === 'string' ? v : '');
const bekleyenBildirimi = (talepId: string, talepEden: string, baslik: unknown, katkiUidler: readonly unknown[] = []): Bildirim =>
  ({ olay: 'bekliyor', talepId, type: 'info', title: 'Onay bekleyen talep', message: `${talepEden}: ${metin(baslik)}`, katkiUidler });
/** Sistem kapatması: `eski`, kapatılan talebin kilitli okumadaki hâlidir. */
const kapandiBildirimi = (talepId: string, eski: Veri, neden: string): Bildirim =>
  ({ olay: 'kapandi', talepId, type: 'info', title: 'Talebiniz kapandı', message: `${neden} · ${metin(eski.title)}`, sahipUid: eski.requestedByUid });

/**
 * Olayın alıcıları (kiracı süzgeçli). `bekliyor`: işlemi yapan ve talebe karar veremeyecek katkıcılar dışındaki yetkililer
 * (yeni talebin sahibi işlemi yapandır). Öbür olaylar: kiracıda hâlâ iç rolde olan sahip; işlemi yapan sahipse kimse.
 */
async function bildirimAlicilari(havuz: Sorgu, cid: string, islemYapan: string, b: Bildirim): Promise<string[]> {
  if (b.olay !== 'bekliyor') {
    if (typeof b.sahipUid !== 'string' || b.sahipUid === '' || b.sahipUid === islemYapan) return [];
    const r = await havuz.query(
      "SELECT data->>'role' AS rol FROM docs WHERE coll = 'users' AND id = $1 AND COALESCE(NULLIF(data->>'companyId', ''), id) = $2",
      [b.sahipUid, cid],
    );
    return STAFF_ROLES.some(rol => rol === r.rows[0]?.rol) ? [b.sahipUid] : [];
  }
  const r = await havuz.query(
    "SELECT id, data->>'role' AS rol FROM docs WHERE coll = 'users' AND COALESCE(NULLIF(data->>'companyId', ''), id) = $1 AND data->>'role' = ANY($2) ORDER BY id",
    [cid, ONAY_KARAR_ROLLERI],
  );
  const baskaYetkiliSayisi = r.rows.length - 1;
  return r.rows
    .filter(y => y.id !== islemYapan
      && !(b.katkiUidler.includes(y.id) && !kendiTalebineKararVerebilir({ rol: y.rol, talepEdenMi: true, baskaYetkiliSayisi })))
    .map(y => String(y.id));
}

/** İşlem içinde verilen ret: ROLLBACK edilir ve bu durum + sabit ileti yanıt olur. */
class Ret extends Error {
  constructor(readonly durum: 403 | 404 | 409, ileti: string) { super(ileti); }
}
const bulunamadi = (): Ret => new Ret(404, 'Onay talebi bulunamadı.');
const siparisBulunamadi = (): Ret => new Ret(404, 'Sipariş bulunamadı.');
const siparisDegisti = (): Ret => new Ret(409, 'Sipariş bu sırada değişti. Listeyi yenileyin.');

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

/** Siparişin `onay` bağı; yoksa ya da nesne değilse `null`. */
const onayBagi = (s: Veri): Veri | null => (typeof s.onay === 'object' && s.onay !== null ? s.onay as Veri : null);
const bagliTalepId = (s: Veri): string | null => {
  const id = onayBagi(s)?.talepId;
  return typeof id === 'string' && id !== '' ? id : null;
};
const acikMi = (t: Veri): boolean => t.status === 'pending' || t.status === 'in_review';

/** Siparişin kiracı süzgeçli okuması; `kilitle` ise `FOR UPDATE`. Yoksa `null`. */
async function siparisOku(client: Sorgu, id: string, cid: string, kilitle: boolean): Promise<Veri | null> {
  const r = await client.query(
    `SELECT data FROM docs WHERE coll = 'purchaseOrders' AND id = $1 AND data->>'companyId' = $2${kilitle ? ' FOR UPDATE' : ''}`,
    [id, cid],
  );
  return r.rows.length ? r.rows[0].data as Veri : null;
}

/** Kilit sırası: önce bağlı talep satırı, sonra sipariş satırı. Bağ okuma ile kilit arasında değişmişse 409. */
async function siparisVeTalebiKilitle(client: Sorgu, id: string, cid: string): Promise<{ siparis: Veri; talepId: string | null; talep: Veri | null }> {
  const once = await siparisOku(client, id, cid, false);
  if (!once) throw siparisBulunamadi();
  const talepId = bagliTalepId(once);
  let talep: Veri | null = null;
  if (talepId !== null) {
    const r = await client.query(
      "SELECT data FROM docs WHERE coll = 'approvalRequests' AND id = $1 AND data->>'companyId' = $2 FOR UPDATE",
      [talepId, cid],
    );
    if (r.rows.length) talep = r.rows[0].data as Veri;
  }
  const siparis = await siparisOku(client, id, cid, true);
  if (!siparis) throw siparisBulunamadi();
  if (bagliTalepId(siparis) !== talepId) throw siparisDegisti();
  return { siparis, talepId, talep };
}

/** Siparişe koşullu yazım: `okunanDurum` hâlâ geçerliyse `silinen` alanlar düşer, `yama` üstüne yazılır. */
async function siparisYaz(client: Sorgu, id: string, cid: string, okunanDurum: unknown, yama: Veri, silinen: string[] = []): Promise<Yazilan> {
  const r = await client.query(
    "UPDATE docs SET data = (data - $4::text[]) || $5::jsonb, updated_at = now() WHERE coll = 'purchaseOrders' AND id = $1 AND data->>'companyId' = $2 AND data->>'status' = $3 RETURNING data",
    [id, cid, okunanDurum, silinen, JSON.stringify(yama)],
  );
  if (!r.rows.length) throw siparisDegisti();
  return { coll: SIPARIS, id, data: r.rows[0].data };
}

/**
 * SİSTEM KAPATMASI: bekleyen talep sistem notuyla `rejected` olur. Bu bir onaylayan kararı değildir: `approvedBy` ve
 * `decidedByUid` yazılmaz, satırda varsa düşer (kimin yaptığı denetim kaydındadır).
 */
async function sistemKapatmasi(client: Sorgu, id: string, cid: string, okunanDurum: unknown, not: string): Promise<Yazilan> {
  const yama = { status: 'rejected', resolvedAt: new Date().toISOString(), managerNote: not };
  const r = await client.query(
    "UPDATE docs SET data = (data - 'approvedBy' - 'decidedByUid') || $4::jsonb, updated_at = now() WHERE coll = 'approvalRequests' AND id = $1 AND data->>'companyId' = $2 AND data->>'status' = $3 RETURNING data",
    [id, cid, okunanDurum, JSON.stringify(yama)],
  );
  if (!r.rows.length) throw siparisDegisti();
  return { coll: KOLEKSIYON, id, data: r.rows[0].data };
}

/** Gövdeden siparişin içerik alanları; toplam sunucuda hesaplanır ve BİR kez yuvarlanır. Sınır dışı toplamda `null`. */
function siparisIcerigi(g: SiparisIcerigi): (SiparisIcerigi & { totalAmount: number }) | null {
  const totalAmount = kurusaYuvarla(g.items.reduce((t, k) => t + k.quantity * k.purchasePrice, 0));
  return Number.isFinite(totalAmount) && totalAmount < TOPLAM_SINIRI ? { ...g, totalAmount } : null;
}

/** Stok kartı kiracı süzgeci (genel yolunkiyle aynı): kendi etiketli ya da etiketsiz kart. `$2` kiracı. */
const KART_SUZGECI = "(data->>'companyId' = $2 OR NOT (data ? 'companyId'))";
/** Stok değeri sayı sayılır (yok / `null` → 0 ayrıca); bunun dışındaki değer bozuktur ve kart yazılmaz. */
const STOK_SAYISI = /^\s*-?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?\s*$/;
interface KilitliKart { stok: unknown; ad: unknown }
const stokOkunur = (k: KilitliKart): boolean => k.stok === null || (typeof k.stok === 'string' && STOK_SAYISI.test(k.stok));

/** Teslim kaleminin stok kartı kimliği (kilitsiz): önce belge kimliği, sonra dolu `sku` (kendi etiketli kart önce). */
async function kartKimligiBul(client: Sorgu, cid: string, kalem: Veri): Promise<string | null> {
  if (typeof kalem.id === 'string' && kalem.id !== '') {
    const r = await client.query(`SELECT id FROM docs WHERE coll = 'inventory' AND id = $1 AND ${KART_SUZGECI}`, [kalem.id, cid]);
    if (r.rows.length) return String(r.rows[0].id);
  }
  if (typeof kalem.sku !== 'string' || kalem.sku.trim() === '') return null;
  const r = await client.query(
    `SELECT id FROM docs WHERE coll = 'inventory' AND data->>'sku' = $1 AND ${KART_SUZGECI} ORDER BY (data ? 'companyId') DESC, id LIMIT 1`,
    [kalem.sku, cid],
  );
  return r.rows.length ? String(r.rows[0].id) : null;
}

/** Kartları KİMLİK SIRASIYLA `FOR UPDATE` kilitler; bulunamayan (silinmiş) kart sonuçta yoktur. */
async function kartlariKilitle(client: Sorgu, kimlikler: readonly string[], cid: string): Promise<Map<string, KilitliKart>> {
  const kartlar = new Map<string, KilitliKart>();
  for (const id of [...new Set(kimlikler)].sort()) {
    const r = await client.query(
      `SELECT data->>'stockLevel' AS stok, data->>'name' AS ad FROM docs WHERE coll = 'inventory' AND id = $1 AND ${KART_SUZGECI} FOR UPDATE`,
      [id, cid],
    );
    if (r.rows.length) kartlar.set(id, { stok: r.rows[0].stok, ad: r.rows[0].ad });
  }
  return kartlar;
}

/** Kilitli karta `fark` ekler; toplama SQL `numeric` ile, alt sınır yok. Kartın yazılan hâlini döner. */
async function stokEkle(client: Sorgu, id: string, cid: string, fark: number): Promise<Yazilan> {
  const r = await client.query(
    `UPDATE docs SET data = jsonb_set(data, '{stockLevel}', to_jsonb(COALESCE((data->>'stockLevel')::numeric, 0) + $3::numeric)), updated_at = now() WHERE coll = 'inventory' AND id = $1 AND ${KART_SUZGECI} RETURNING data`,
    [id, cid, fark],
  );
  return { coll: 'inventory', id, data: r.rows[0].data };
}

/**
 * Teslimin stok girişi (GS1–GS3), çağıranın işlemi içinde. Kartı bulunamayan ya da stok değeri bozuk kalem stok yazmaz,
 * adı `eslesmeyen`'e girer. Miktarı sonlu ve artı sayı olmayan kalem atlanır.
 */
async function teslimStokGirisi(client: Sorgu, cid: string, siparis: Veri, yeniKimlik: () => string): Promise<{
  stokGirisi: Array<{ productId: string; miktar: number; hareketId: string }>; eslesmeyen: string[]; kartlar: Yazilan[]; hareketler: Yazilan[];
}> {
  const kalemler: Array<{ kalem: Veri; miktar: number; kartId: string | null }> = [];
  for (const ham of Array.isArray(siparis.items) ? siparis.items as unknown[] : []) {
    if (typeof ham !== 'object' || ham === null) continue;
    const kalem = ham as Veri;
    const miktar = kalem.quantity;
    if (typeof miktar !== 'number' || !Number.isFinite(miktar) || miktar <= 0) continue;
    kalemler.push({ kalem, miktar, kartId: await kartKimligiBul(client, cid, kalem) });
  }
  const kilitli = await kartlariKilitle(client, kalemler.flatMap(k => (k.kartId === null ? [] : [k.kartId])), cid);
  const stokGirisi: Array<{ productId: string; miktar: number; hareketId: string }> = [];
  const eslesmeyen: string[] = [];
  // Aynı kart iki kalemde olabilir: ikisi de ayrı UPDATE ile girer, yayın son hâliyle bir kez yapılır.
  const kartlar = new Map<string, Yazilan>();
  const hareketler: Yazilan[] = [];
  for (const { kalem, miktar, kartId } of kalemler) {
    const kart = kartId === null ? undefined : kilitli.get(kartId);
    if (kartId === null || !kart || !stokOkunur(kart)) {
      eslesmeyen.push(metin(kalem.name) || metin(kalem.sku));
      continue;
    }
    kartlar.set(kartId, await stokEkle(client, kartId, cid, miktar));
    // GUID biçiminde OLMAZ: stok kodu göçü GUID kimlikli hareketi Mikro satırı sayar ve kartıyla birlikte taşımaz.
    const hareketId = yeniKimlik();
    const hareket = {
      productId: kartId, ...(typeof kart.ad === 'string' ? { productName: kart.ad } : {}), type: 'in', quantity: miktar,
      reason: `Satın Alma Siparişi #${metin(siparis.orderNumber)}`, notes: `Tedarikçi: ${metin(siparis.supplier)}`,
      timestamp: new Date().toISOString(), companyId: cid,
    };
    await client.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)', ['inventoryMovements', hareketId, JSON.stringify(hareket)]);
    hareketler.push({ coll: 'inventoryMovements', id: hareketId, data: hareket });
    stokGirisi.push({ productId: kartId, miktar, hareketId });
  }
  return { stokGirisi, eslesmeyen, kartlar: [...kartlar.values()], hareketler };
}

const teslimKaydiYok = (): Ret => new Ret(409, 'Bu teslimin stok girişi kaydı yok; geri alınamaz.');

/** `stokGirisi` girdisi; beklenen biçimde değilse teslim geri alınamaz (hiçbir şey yazılmaz). */
function stokGirdisi(ham: unknown): { productId: string; miktar: number; hareketId: string } {
  const { productId, miktar, hareketId } = (typeof ham === 'object' && ham !== null ? ham : {}) as Veri;
  if (typeof productId !== 'string' || productId === '' || typeof hareketId !== 'string' || hareketId === ''
    || typeof miktar !== 'number' || !Number.isFinite(miktar) || miktar <= 0) throw teslimKaydiYok();
  return { productId, miktar, hareketId };
}

/**
 * Teslimin stok girişini geri alır (GA4), çağıranın işlemi içinde: kartlardan miktar düşülür (alt sınır yok) ve o teslimin
 * stok hareketleri silinir. Kartlardan biri yoksa ya da stok değeri bozuksa fırlatır (işlemin TAMAMI geri alınır).
 */
async function teslimStokGeriAl(client: Sorgu, cid: string, stokGirisi: readonly unknown[]): Promise<Yazilan[]> {
  const girdiler = stokGirisi.map(stokGirdisi);
  const kilitli = await kartlariKilitle(client, girdiler.map(g => g.productId), cid);
  if (girdiler.some(g => !kilitli.has(g.productId))) throw new Ret(409, 'Stok kartı bulunamadı; teslim geri alınamadı.');
  if ([...kilitli.values()].some(k => !stokOkunur(k))) throw new Ret(409, 'Stok değeri bozuk; teslim geri alınamadı.');
  const kartlar = new Map<string, Yazilan>();
  const silinenler: Yazilan[] = [];
  for (const { productId, miktar, hareketId } of girdiler) {
    kartlar.set(productId, await stokEkle(client, productId, cid, -miktar));
    // Belge zaten yoksa adım atlanır.
    const r = await client.query(
      "DELETE FROM docs WHERE coll = 'inventoryMovements' AND id = $1 AND data->>'companyId' = $2 RETURNING data",
      [hareketId, cid],
    );
    if (r.rows.length) silinenler.push({ coll: 'inventoryMovements', id: hareketId, data: r.rows[0].data, silindi: true });
  }
  return [...kartlar.values(), ...silinenler];
}

/** Siparişin onay talebini yazar (SD5 özeti + damgalar). */
async function talepYaz(
  client: Sorgu, talepId: string, siparisId: string, ozet: TalepSiparisi,
  damga: { requestedByUid: string; requestedBy: string; requestedByRole: string; companyId: string; createdAt: string },
): Promise<Yazilan> {
  const alanlar = satinAlmaTalebi(ozet);
  // Numarası olmayan eski kayıtta `payload`'a boş numara konmaz.
  if (ozet.orderNumber === '') delete alanlar.payload.orderNumber;
  const belge = {
    type: 'purchase_order', ...alanlar, status: 'pending', ...damga,
    kaynak: { tur: SIPARIS, kimlik: siparisId },
  };
  await client.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)', [KOLEKSIYON, talepId, JSON.stringify(belge)]);
  return { coll: KOLEKSIYON, id: talepId, data: belge };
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
  const yayinla = (yazilanlar: Yazilan[]): void => {
    for (const y of yazilanlar) {
      // Tür AÇIK sabitle geçer: silme yayınlarını sayan çit taraması görsün.
      if (y.silindi) C.broadcastDocChange(y.coll, 'delete', y.id, y.data);
      else C.broadcastDocChange(y.coll, 'set', y.id, y.data);
    }
  };
  const uyar = (ne: string, e: unknown): void => console.warn(`[onay] ${ne}:`, e instanceof Error ? e.message : String(e));
  /** Zil bildirimlerini yazar; sonuçlanan / kapanan talebin okunmamış `bekliyor` bildirimlerini okundu yapar. FIRLATMAZ. */
  const bildir = async (havuz: OnayPgHavuzu, cid: string, islemYapan: string, b: Bildirim): Promise<void> => {
    try {
      const alicilar = await bildirimAlicilari(havuz, cid, islemYapan, b);
      if (alicilar.length > ALICI_SINIRI) console.warn(`[onay] bildirim alıcıları ${ALICI_SINIRI} ile sınırlandı: ${b.talepId}`);
      for (const userId of alicilar.slice(0, ALICI_SINIRI)) {
        try {
          const id = randomUUID();
          const belge = {
            userId, title: metniKes(b.title, 120), message: metniKes(b.message, 300), type: b.type, read: false,
            createdAt: new Date().toISOString(), hedef: { tur: 'onay', talepId: b.talepId, olay: b.olay },
          };
          await havuz.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)', ['notifications', id, JSON.stringify(belge)]);
          C.broadcastDocChange('notifications', 'set', id, belge);
        } catch (e) { uyar('bildirim yazılamadı', e); }
      }
    } catch (e) { uyar('bildirim alıcıları okunamadı', e); }
    // Yeni talep ve incelemeye alma bekleyen bildirimi kapatmaz.
    if (b.olay === 'bekliyor' || (b.olay === 'karar' && !b.sonuclandi)) return;
    try {
      const r = await havuz.query(
        `UPDATE docs SET data = data || '{"read": true}'::jsonb, updated_at = now() WHERE coll = 'notifications' AND data->'hedef'->>'tur' = 'onay' AND data->'hedef'->>'talepId' = $1 AND data->'hedef'->>'olay' = 'bekliyor' AND data->>'read' IS DISTINCT FROM 'true' RETURNING id, data`,
        [b.talepId],
      );
      for (const s of r.rows) C.broadcastDocChange('notifications', 'set', String(s.id), s.data);
    } catch (e) { uyar('bekleyen bildirim kapatılamadı', e); }
  };
  /** Kalem yazan uçlar bakım kilidine uyar: kilit varken 423 verilir ve `true` döner; yoksa uç yazıcı olarak kaydolur. */
  const bakimda = async (havuz: OnayPgHavuzu, res: Response): Promise<boolean> => {
    const kilit = await yaziciyiIstegeBagla(havuz, `satin-alma:${randomUUID()}`, res);
    if (kilit) res.status(423).json({ success: false, error: bakimKilidiMesaji(kilit) });
    return kilit !== null;
  };
  /** Sipariş açan / düzenleyen rol kapısı; rol değilse 403 fırlatır. */
  const siparisRolu = async (uid: string): Promise<string> => {
    const rol = await C.getUserRole(uid);
    if (rol === null || !SIPARIS_ACAN_ROLLER.includes(rol)) throw new Ret(403, 'Satın alma siparişi açma ve düzenleme yetkiniz yok.');
    return rol;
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
      await bildir(havuz, cid, aktor.uid, bekleyenBildirimi(id, belge.requestedBy, belge.title));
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
      const { belge, siparisYazimi, talepBildirimi } = await islemde(havuz, async client => {
        const okunan = await client.query(
          "SELECT data FROM docs WHERE coll = 'approvalRequests' AND id = $1 AND data->>'companyId' = $2 FOR UPDATE",
          [id, cid],
        );
        if (!okunan.rows.length) throw bulunamadi();
        const kayit = okunan.rows[0].data as { status?: unknown; requestedByUid?: unknown; title?: unknown; type?: unknown; kaynak?: { tur?: unknown; kimlik?: unknown } };
        if (!onayKararRoluMu(rol)) throw new Ret(403, 'Talebe yalnız Yönetici ya da Müdür karar verebilir.');
        if (!onayGecisiGecerli(kayit, karar)) throw new Ret(409, 'Talep bu duruma geçirilemez.');
        // Siparişe bağlı satın alma talebi: karar AYNI işlemde siparişe işlenir.
        const kaynakId = kayit.type === 'purchase_order' && kayit.kaynak?.tur === SIPARIS ? kayit.kaynak.kimlik : undefined;
        const siparisId = typeof kaynakId === 'string' && KIMLIK.test(kaynakId) ? kaynakId : null;
        const siparis = siparisId === null ? null : await siparisOku(client, siparisId, cid, true);
        // Siparişi açan ve düzenleyen herkes «talep eden» sayılır.
        const katki = siparis?.katkiUidler;
        if (kayit.requestedByUid === aktor.uid || (Array.isArray(katki) && katki.includes(aktor.uid))) {
          // Kiracı = `companyId`, yoksa belge kimliği. Durum ve son giriş BAKILMAZ (davet edilmiş hesap da sayılır).
          const sayim = await client.query(
            "SELECT count(*)::int AS n FROM docs WHERE coll = 'users' AND COALESCE(NULLIF(data->>'companyId', ''), id) = $1 AND data->>'role' = ANY($3) AND id <> $2",
            [cid, aktor.uid, ONAY_KARAR_ROLLERI],
          );
          if (!kendiTalebineKararVerebilir({ rol, talepEdenMi: true, baskaYetkiliSayisi: Number(sayim.rows[0].n) })) {
            throw new Ret(403, 'Kendi talebinizi onaylayamazsınız.');
          }
        }
        const bagli = siparis !== null && bagliTalepId(siparis) === id && siparis.status === 'Taslak';
        if (siparisId !== null && !bagli && karar !== 'rejected') {
          throw new Ret(409, 'Bağlı sipariş onay beklemiyor; talep yalnız reddedilebilir.');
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
        const siparisYazimi = siparisId !== null && siparis !== null && bagli
          ? await siparisYaz(client, siparisId, cid, siparis.status, {
            ...(karar === 'approved' ? { status: 'Beklemede' } : karar === 'rejected' ? { status: 'İptal Edildi' } : {}),
            onay: { ...onayBagi(siparis), durum: karar },
            updatedAt: new Date().toISOString(),
          })
          : null;
        const talepBildirimi: Bildirim = {
          olay: 'karar', talepId: id, ...KARAR_BILDIRIMI[karar], message: metin(kayit.title), sahipUid: kayit.requestedByUid, sonuclandi,
        };
        return { belge: yazilan.rows[0].data, siparisYazimi, talepBildirimi };
      });
      C.broadcastDocChange(KOLEKSIYON, 'set', id, belge);
      if (siparisYazimi) yayinla([siparisYazimi]);
      await denetle(req, 'Onay talebi karar verildi', `${id}: ${karar}, karar veren ${aktor.email || aktor.uid}`, cid);
      await bildir(havuz, cid, aktor.uid, talepBildirimi);
      res.json({ success: true, status: karar });
    } catch (e) {
      hata(res, '[/api/onay/karar]', e, 'Karar kaydedilemedi.');
    }
  });

  app.post('/api/satin-alma/siparis', ...kapilar, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const cozum = SatinAlmaSiparisGovdesi.safeParse(req.body);
    if (!cozum.success) { res.status(400).json(GECERSIZ_SIPARIS); return; }
    const { istekKimligi, ...govde } = cozum.data;
    const icerik = siparisIcerigi(govde);
    if (!icerik) { res.status(400).json(GECERSIZ_SIPARIS); return; }
    // Özet ham gövdeden değil şema çıktısından: anahtar sırası ve kırpma farkı yanlış ret üretmesin.
    const istekOzeti = createHash('sha256').update(JSON.stringify(govde)).digest('hex');
    try {
      const aktor = C.reqActor(req);
      const rol = await siparisRolu(aktor.uid);
      const cid = await C.reqCompanyId(req);
      if (await bakimda(havuz, res)) return;
      const sonuc = await islemde(havuz, async client => {
        // Tekrar anahtarı: aynı kiracı + anahtar istekleri sıraya girer (emsal: depo transferi).
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`satin-alma:${cid}:${istekKimligi}`]);
        const tekrar = await client.query(
          "SELECT id, data FROM docs WHERE coll = 'purchaseOrders' AND data->>'companyId' = $1 AND data->>'istekKimligi' = $2 LIMIT 1",
          [cid, istekKimligi],
        );
        if (tekrar.rows.length) {
          const eski = tekrar.rows[0].data as Veri;
          if (eski.istekOzeti !== istekOzeti) {
            throw new Ret(409, 'Bu sipariş önceki denemede kaydedildi. Listeyi yenileyip siparişi düzenleyin.');
          }
          return { id: String(tekrar.rows[0].id), talepId: bagliTalepId(eski), orderNumber: eski.orderNumber, yazilanlar: [] as Yazilan[], talepBildirimi: null };
        }
        const id = randomUUID();
        const talepId = randomUUID();
        const orderNumber = `PO-${id.slice(0, 8).toUpperCase()}`;
        const createdAt = new Date().toISOString();
        const ad = await gorunenAd(client, aktor);
        const talep = await talepYaz(client, talepId, id, { ...icerik, orderNumber },
          { requestedByUid: aktor.uid, requestedBy: ad, requestedByRole: rol, companyId: cid, createdAt });
        const belge = {
          ...icerik, orderNumber, status: 'Taslak', onay: { talepId, durum: 'pending' }, istekKimligi, istekOzeti,
          katkiUidler: [aktor.uid], createdByUid: aktor.uid, createdBy: ad, companyId: cid, createdAt,
        };
        await client.query('INSERT INTO docs (coll, id, data) VALUES ($1, $2, $3)', [SIPARIS, id, JSON.stringify(belge)]);
        const talepBildirimi = bekleyenBildirimi(talepId, ad, (talep.data as Veri).title, belge.katkiUidler);
        return { id, talepId, orderNumber, yazilanlar: [talep, { coll: SIPARIS, id, data: belge }], talepBildirimi };
      });
      yayinla(sonuc.yazilanlar);
      if (sonuc.yazilanlar.length) await denetle(req, 'Satın alma siparişi açıldı', `${sonuc.id}, talep ${sonuc.talepId}`, cid);
      if (sonuc.talepBildirimi) await bildir(havuz, cid, aktor.uid, sonuc.talepBildirimi);
      res.json({ success: true, id: sonuc.id, talepId: sonuc.talepId, orderNumber: sonuc.orderNumber });
    } catch (e) {
      hata(res, '[/api/satin-alma/siparis]', e, 'Sipariş açılamadı.');
    }
  });

  app.post('/api/satin-alma/siparis/:id', ...kapilar, async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const id = String(req.params.id);
    if (!KIMLIK.test(id)) { hata(res, '[/api/satin-alma/siparis/:id]', siparisBulunamadi(), ''); return; }
    const cozum = SatinAlmaGuncellemeGovdesi.safeParse(req.body);
    if (!cozum.success) { res.status(400).json(GECERSIZ_SIPARIS); return; }
    const icerik = siparisIcerigi(cozum.data);
    if (!icerik) { res.status(400).json(GECERSIZ_SIPARIS); return; }
    try {
      const aktor = C.reqActor(req);
      const rol = await siparisRolu(aktor.uid);
      const cid = await C.reqCompanyId(req);
      if (await bakimda(havuz, res)) return;
      const sonuc = await islemde(havuz, async client => {
        const { siparis, talepId: eskiId, talep: eski } = await siparisVeTalebiKilitle(client, id, cid);
        // Bağlı talebi bulunamayan sipariş yalnız iptal edilmişse (geri alma) yeni taleple sürer.
        if (onayBagi(siparis) && !eski && siparis.status !== 'İptal Edildi') throw new Ret(409, 'Bağlı talep bulunamadı.');
        if (!duzenlenebilir(siparis)) throw new Ret(409, 'Bu sipariş artık düzenlenemez.');
        if (siparis.status === 'Taslak' && eski && !acikMi(eski)) throw new Ret(409, 'Bağlı talep sonuçlanmış.');

        const ad = await gorunenAd(client, aktor);
        const simdi = new Date().toISOString();
        const yazilanlar: Yazilan[] = [];
        const bildirimler: Bildirim[] = [];
        // Bekleyen eski talep kapanır (onaylayan açık penceresindeki ESKİ içeriğe karar veremez); sonuçlanmışa dokunulmaz.
        if (eskiId !== null && eski && acikMi(eski)) {
          yazilanlar.push(await sistemKapatmasi(client, eskiId, cid, eski.status, `Sipariş düzenlendi; yeni talep açıldı. (${ad})`));
          bildirimler.push(kapandiBildirimi(eskiId, eski, 'Sipariş düzenlendi, yeni talep açıldı'));
        }
        const talepId = randomUUID();
        const orderNumber = typeof siparis.orderNumber === 'string' ? siparis.orderNumber : '';
        const yeniTalep = await talepYaz(client, talepId, id, { ...icerik, orderNumber },
          { requestedByUid: aktor.uid, requestedBy: ad, requestedByRole: rol, companyId: cid, createdAt: simdi });
        yazilanlar.push(yeniTalep);

        const silinen: string[] = [];
        if (icerik.expectedDate === undefined) silinen.push('expectedDate');
        if (icerik.notes === undefined) silinen.push('notes');
        // Tedarikçi bağı ÇİFT olarak: gövdede biri varsa ikisi de gövdedeki gibi; ikisi de yoksa yalnız ad aynıysa korunur.
        if (icerik.supplierId !== undefined || icerik.mikroCariKod !== undefined) {
          if (icerik.supplierId === undefined) silinen.push('supplierId');
          if (icerik.mikroCariKod === undefined) silinen.push('mikroCariKod');
        } else if (typeof siparis.supplier !== 'string' || siparis.supplier.trim() !== icerik.supplier) {
          silinen.push('supplierId', 'mikroCariKod');
        }
        const katki: unknown[] = Array.isArray(siparis.katkiUidler) ? siparis.katkiUidler : [];
        const katkiUidler = katki.includes(aktor.uid) ? katki : [...katki, aktor.uid];
        yazilanlar.push(await siparisYaz(client, id, cid, siparis.status, {
          ...icerik, status: 'Taslak', onay: { talepId, durum: 'pending' }, katkiUidler, updatedAt: simdi,
        }, silinen));
        bildirimler.push(bekleyenBildirimi(talepId, ad, (yeniTalep.data as Veri).title, katkiUidler));
        return { talepId, yazilanlar, bildirimler };
      });
      yayinla(sonuc.yazilanlar);
      await denetle(req, 'Satın alma siparişi güncellendi', `${id}, talep ${sonuc.talepId}`, cid);
      for (const b of sonuc.bildirimler) await bildir(havuz, cid, aktor.uid, b);
      res.json({ success: true, talepId: sonuc.talepId });
    } catch (e) {
      hata(res, '[/api/satin-alma/siparis/:id]', e, 'Sipariş güncellenemedi.');
    }
  });

  app.post('/api/satin-alma/siparis/:id/durum', ...kapilar, C.requireCollectionAccess('purchaseOrders', 'write'), async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const havuz = C.getPgPool();
    if (!havuz) { res.status(503).json(HAVUZ_YOK); return; }
    const id = String(req.params.id);
    if (!KIMLIK.test(id)) { hata(res, '[/api/satin-alma/durum]', siparisBulunamadi(), ''); return; }
    const cozum = SatinAlmaDurumGovdesi.safeParse(req.body);
    if (!cozum.success) { res.status(400).json({ success: false, error: 'Durum bilgisi geçersiz.' }); return; }
    const govde = cozum.data;
    const { durum } = govde;
    // Dallar bu sırayla ayrılır: geri alma, işaretsiz teslim, teslim, öbürleri.
    if ('geriAl' in govde) {
      const hedef = govde.durum;
      try {
        const aktor = C.reqActor(req);
        const cid = await C.reqCompanyId(req);
        // `Sipariş Edildi`'ye dönüş teslimin geri alınmasıdır: stok yazar, bakım kilidine uyar (GS5).
        if (hedef === 'Sipariş Edildi' && await bakimda(havuz, res)) return;
        const { yazilanlar, eskiDurum } = await islemde(havuz, async client => {
          const siparis = await siparisOku(client, id, cid, true);
          if (!siparis) throw siparisBulunamadi();
          // Stok girişi kaydı olmayan teslim, onay bağına bakılmadan kendi iletisiyle reddedilir.
          if (hedef === 'Sipariş Edildi' && siparis.status === 'Teslim Alındı'
            && (siparis.receivedApplied !== true || !Array.isArray(siparis.stokGirisi))) throw teslimKaydiYok();
          if (oncekiDurum(siparis) !== hedef) throw new Ret(409, 'Sipariş bu duruma geri alınamaz.');
          // Denetimlerden sonra `Teslim Alındı` satırında `stokGirisi` dizidir.
          const teslimdi = siparis.status === 'Teslim Alındı';
          const stok = teslimdi ? await teslimStokGeriAl(client, cid, siparis.stokGirisi as unknown[]) : [];
          const simdi = new Date().toISOString();
          const izler: unknown[] = Array.isArray(siparis.geriAlmalar) ? siparis.geriAlmalar : [];
          const siparisYazimi = await siparisYaz(client, id, cid, siparis.status, {
            status: hedef, updatedAt: simdi, geriAlmalar: [...izler, { adim: siparis.status, zaman: simdi, uid: aktor.uid }],
            ...(teslimdi ? { receivedApplied: false } : {}),
          }, teslimdi ? ['stokGirisi'] : []);
          return { yazilanlar: [siparisYazimi, ...stok], eskiDurum: String(siparis.status) };
        });
        yayinla(yazilanlar);
        await denetle(req, 'Satın alma siparişi adımı geri alındı', `${id}: ${eskiDurum} → ${hedef}`, cid);
        res.json({ success: true, status: hedef });
      } catch (e) {
        hata(res, '[/api/satin-alma/durum]', e, 'Sipariş durumu değiştirilemedi.');
      }
      return;
    }
    const teslim = durum === 'Teslim Alındı';
    if (teslim && !('stokSunucuda' in govde && govde.stokSunucuda)) {
      res.status(409).json({ success: false, error: 'Uygulama güncellendi; sayfayı yenileyip yeniden deneyin.' });
      return;
    }
    try {
      const aktor = C.reqActor(req);
      const cid = await C.reqCompanyId(req);
      if (teslim && await bakimda(havuz, res)) return;
      const { yazilanlar, kapanan, eslesmeyen } = await islemde(havuz, async client => {
        const simdi = new Date().toISOString();
        if (durum !== 'İptal Edildi') {
          const siparis = await siparisOku(client, id, cid, true);
          if (!siparis) throw siparisBulunamadi();
          if (sonrakiDurum(siparis) !== durum) {
            throw new Ret(409, onayliMi(siparis) ? 'Sipariş bu duruma geçirilemez.' : 'Onaylanmamış sipariş ilerletilemez.');
          }
          // Stoku zaten girilmiş satırda (GS4) yalnız durum ilerler.
          const giris = teslim && siparis.receivedApplied !== true ? await teslimStokGirisi(client, cid, siparis, C.genDocId) : null;
          const siparisYazimi = await siparisYaz(client, id, cid, siparis.status, {
            status: durum, updatedAt: simdi, ...(giris ? { receivedApplied: true, stokGirisi: giris.stokGirisi } : {}),
          });
          return {
            yazilanlar: [siparisYazimi, ...(giris ? [...giris.kartlar, ...giris.hareketler] : [])],
            kapanan: null, eslesmeyen: giris?.eslesmeyen ?? [],
          };
        }
        const { siparis, talepId, talep } = await siparisVeTalebiKilitle(client, id, cid);
        if (!iptalEdilebilir(siparis)) throw new Ret(409, 'Bu sipariş artık iptal edilemez.');
        const yazilan: Yazilan[] = [];
        let kapanan: Bildirim | null = null;
        const acik = talep !== null && acikMi(talep);
        if (talepId !== null && talep && acik) {
          yazilan.push(await sistemKapatmasi(client, talepId, cid, talep.status, `Sipariş iptal edildi. (${await gorunenAd(client, aktor)})`));
          kapanan = kapandiBildirimi(talepId, talep, 'Sipariş iptal edildi');
        }
        // Onaylı (ya da sonuçlanmış) talebin bağı olduğu gibi kalır; açık ya da bulunamayan talepte bağ «cancelled» olur.
        const bagKapanir = acik || (talep === null && siparis.onay !== undefined && siparis.onay !== null);
        yazilan.push(await siparisYaz(client, id, cid, siparis.status, {
          status: durum, updatedAt: simdi,
          ...(bagKapanir ? { onay: { ...onayBagi(siparis), durum: 'cancelled' } } : {}),
        }));
        return { yazilanlar: yazilan, kapanan, eslesmeyen: [] as string[] };
      });
      yayinla(yazilanlar);
      await denetle(req, 'Satın alma siparişi durumu değişti', `${id}: ${durum}`, cid);
      if (kapanan) await bildir(havuz, cid, aktor.uid, kapanan);
      res.json({ success: true, status: durum, ...(eslesmeyen.length ? { eslesmeyen } : {}) });
    } catch (e) {
      hata(res, '[/api/satin-alma/durum]', e, 'Sipariş durumu değiştirilemedi.');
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
