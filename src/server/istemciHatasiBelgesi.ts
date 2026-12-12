/**
 * istemciHatasiBelgesi.ts — tarayıcı hata bildiriminin SUNUCU TARAFI saf kuralları (YY-1.1, K2 + K6; 12.12.2026).
 *
 *  • `istemciHatasiBelgesi(govde, kimlik)` — gövdeyi doğrular, alan beyaz listesinden geçirir, kişisel veriyi süzer, KIRPAR ve saklanacak
 *    belgeyi kurar. Sıra sözleşmedir: tip denetimi → SÜZ → KIRP → yaz (sınırda kesilen e-posta / jeton süzgeçten kaçmasın).
 *  • `turKovasi(tur)` — günlük tavanın iki kovası: çekirdek (gerçek hata) ve gürültü (`sessiz`, `parca`, `diger`).
 *  • `eskiSemayiEsle(id, veri, zaman)` — `clientErrors` içindeki kayıtları TEK biçime çevirir: eski şema (`kind`, `message`, `stack`,
 *    `url`, `userAgent`, `userEmail`) ve yeni şema (`tur`, `ileti`, `yigin`, …). Yönetici kartı ucu (`GET /api/istemci-hatalari`) kullanır.
 *    E-posta alanı ASLA çıkmaz; eski kayıtların metin alanları da süzgeçten geçer (eski iletiler e-posta taşıyabilir).
 *
 * Kimlik (`companyId`, `userId`, `rol`) YALNIZ çağıranın argümanından gelir: gövdedeki aynı adlı alanlar beyaz liste dışıdır ve atılır.
 * HTTP, veritabanı, saat bu modülde YOK (saat argümandır) — rota `routes/istemciHatasiRoutes.ts`.
 */
import { suzVeKirp } from '../lib/hataSuzgeci.js';
import { EXTERNAL_ROLES, disRolDegeriMi } from '../lib/rbac.js';
import { surumGecerli } from '../lib/surumKimligi.js';
import { TOP_LEVEL_TABS } from '../lib/topLevelTabs.js';
import {
  ALT_SEKME_DESENI, CEKIRDEK_HATA_TURLERI, HATA_ALAN_SINIRLARI, HATA_TURLERI,
  type HataTuru, type IstemciHatasiKaydi,
} from '../lib/istemciHatasi.js';

export type HataKovasi = 'cekirdek' | 'gurultu';

/** Saklanan belge. `timestamp` mevcut `docs` kayıtlarıyla aynı biçimdedir (`pgServerTimestamp` çözümü). */
export interface IstemciHatasiBelgesi {
  tur: HataTuru;
  ileti: string;
  yigin: string;
  bilesenYigini: string;
  sekme: string;
  altSekme: string;
  surum: string;
  yol: string;
  kaynak: string;
  tarayici: string;
  companyId: string;
  userId: string;
  rol: string;
  timestamp: { _seconds: number; _nanoseconds: number };
}

export interface HataKimligi { companyId: string; userId: string; rol: string }

export type HataBelgesiSonucu = { ok: true; belge: IstemciHatasiBelgesi } | { ok: false; hata: string };

const HATA_TURU_KUMESI: ReadonlySet<string> = new Set(HATA_TURLERI);

/**
 * `docs` satırının ÇEKİRDEK hata olup olmadığını söyleyen SQL koşulu (bekçi eşiği ve Yönetici kartı sayımı aynı tanımı kullanır). ESKİ ŞEMALI kayıt
 * (`tur` alanı yok: `kind` / `message` …) çekirdek sayılır — şartname K6; eskiden bütün kayıtlar eşiğe giriyordu.
 */
export const CEKIRDEK_HATA_SQL = `(data->>'tur' IN (${CEKIRDEK_HATA_TURLERI.map(t => `'${t}'`).join(', ')}) OR NOT (data ? 'tur'))`;

/**
 * DIŞ ROL (B2B / Bayi) kaydı SQL koşulu: `rol` alanı (sunucunun damgası) dış rol listesinde. Liste `EXTERNAL_ROLES`'tan türer (elle rol listesi YOK).
 * Eski şemalı / rolsüz kayıtta `rol` yoktur → dış rol DEĞİL.
 */
export const DIS_ROL_KAYDI_SQL = `(COALESCE(data->>'rol', '') IN (${EXTERNAL_ROLES.map(r => `'${r}'`).join(', ')}))`;

/** Bekçi eşiğinin saydığı kayıt: çekirdek tür VE dış rol DEĞİL (D1-a: dış rol bildirimi gürültü kovasındadır, eşiği doldurmaz). */
export const BEKCI_CEKIRDEK_SQL = `(${CEKIRDEK_HATA_SQL} AND NOT ${DIS_ROL_KAYDI_SQL})`;

/** Kovanın TEK kuralı: dış rol bildirimi `tur` ne olursa olsun gürültüdür; iç rolde tür belirler. */
export function bildirimKovasi(tur: unknown, rol: unknown): HataKovasi {
  return disRolDegeriMi(rol) ? 'gurultu' : turKovasi(tur);
}

/** Çekirdek (gerçek hata) → `cekirdek`; `sessiz`, `parca`, `diger` ve bilinmeyen → `gurultu`. */
export function turKovasi(tur: unknown): HataKovasi {
  return typeof tur === 'string' && CEKIRDEK_HATA_TURLERI.some(t => t === tur) ? 'cekirdek' : 'gurultu';
}

const metinMi = (v: unknown): v is string => typeof v === 'string';

/** Süzgeçsiz kırpma (tarayıcı kimliği): yüksek vekil çiftin yarısı bırakılmaz. */
function duzKirp(v: unknown, sinir: number): string {
  if (!metinMi(v)) return '';
  const k = v.slice(0, sinir);
  const son = k.charCodeAt(k.length - 1);
  return son >= 0xd800 && son <= 0xdbff ? k.slice(0, -1) : k;
}

/**
 * Yol alanı: yalnız `pathname`. Tam adres pathname'e iner; sorgu ve parça atılır; `/` ile başlamayan değer boş. Süzgeçten geçer
 * (yolda 10–11 haneli kimlik numarası olabilir).
 */
function yolAlani(ham: unknown): string {
  if (!metinMi(ham)) return '';
  let y = ham.trim();
  if (/^[a-z][a-z0-9+.-]{1,15}:\/\//i.test(y)) {
    try { y = new URL(y).pathname; } catch { return ''; }
  }
  y = y.split(/[?#]/, 1)[0] ?? '';
  if (!y.startsWith('/')) return '';
  return suzVeKirp(y, HATA_ALAN_SINIRLARI.yol);
}

function sekmeAlani(ham: unknown): string {
  return metinMi(ham) && TOP_LEVEL_TABS.has(ham) ? ham : 'diger';
}

/**
 * Gövdeyi doğrular ve saklanacak belgeyi kurar.
 *  • düz nesne değilse ret (dizi, `null`, metin, sayı, gövdesiz);
 *  • `ileti` ve `yigin` ikisi de boş (yalnız boşluk dâhil) ise ret — yazılmaz, tavandan düşmez;
 *  • geçersiz alan kaydı DÜŞÜRMEZ: alan boş (ya da `diger`) kalır.
 */
export function istemciHatasiBelgesi(govde: unknown, kimlik: HataKimligi, simdiMs: number = Date.now()): HataBelgesiSonucu {
  if (typeof govde !== 'object' || govde === null || Array.isArray(govde)) return { ok: false, hata: 'Gövde bir JSON nesnesi olmalı.' };
  const g = govde as Record<string, unknown>;
  const ileti = suzVeKirp(g.ileti, HATA_ALAN_SINIRLARI.ileti);
  const yigin = suzVeKirp(g.yigin, HATA_ALAN_SINIRLARI.yigin);
  // Boşluk denetimi HAM metne bakar: süzülünce boşalan iletinin (yalnız e-posta) yığını doluysa kayıt yine anlamlıdır; ham ikisi de boşsa değildir.
  const hamBos = (v: unknown): boolean => !metinMi(v) || v.trim() === '';
  if (hamBos(g.ileti) && hamBos(g.yigin)) return { ok: false, hata: '`ileti` ya da `yigin` dolu olmalı.' };
  return {
    ok: true,
    belge: {
      tur: metinMi(g.tur) && g.tur !== '' && HATA_TURU_KUMESI.has(g.tur) ? (g.tur as HataTuru) : 'diger',
      ileti,
      yigin,
      bilesenYigini: suzVeKirp(g.bilesenYigini, HATA_ALAN_SINIRLARI.bilesenYigini),
      sekme: sekmeAlani(g.sekme),
      altSekme: metinMi(g.altSekme) && ALT_SEKME_DESENI.test(g.altSekme) ? g.altSekme : '',
      surum: surumGecerli(g.surum) ? g.surum : '',
      yol: yolAlani(g.yol),
      kaynak: suzVeKirp(g.kaynak, HATA_ALAN_SINIRLARI.kaynak),
      tarayici: duzKirp(g.tarayici, HATA_ALAN_SINIRLARI.tarayici),
      companyId: kimlik.companyId,
      userId: kimlik.userId,
      rol: kimlik.rol,
      timestamp: { _seconds: Math.floor(simdiMs / 1000), _nanoseconds: (simdiMs % 1000) * 1e6 },
    },
  };
}

// ── Eski şema eşlemesi (K6) ───────────────────────────────────────────────────────────────────────────────────────────────────
/** Eski `kind` değerleri → `tur`. `errorSink` türleri (`sse-stream-down`, `firestore-listener`) yeni dilde `sessiz`dir. */
const ESKI_TUR: Readonly<Record<string, HataTuru>> = {
  error: 'error', unhandledrejection: 'unhandledrejection', 'sse-stream-down': 'sessiz', 'firestore-listener': 'sessiz',
};

/** İlk dolu METİN alanı (yeni ad, sonra eski ad). */
const ilkMetin = (...adaylar: unknown[]): string => adaylar.find((a): a is string => metinMi(a) && a !== '') ?? '';
const doluMetin = (v: unknown, yedek: string): string => (metinMi(v) && v.trim() !== '' ? v : yedek);

/**
 * `clientErrors` belgesini kart / uç biçimine çevirir. Yeni şemalı (`tur` metin alanı olan) kayıt kendi alanlarıyla; eski şemalı kayıt
 * `kind` → `tur`, `message` → `ileti`, `stack` → `yigin`, `url` → `yol`, `userAgent` → `tarayici`, `source` → `kaynak` eşlemesiyle okunur.
 * Sekmesi / sürümü olmayan satır `bilinmiyor` sayılır. `userEmail`, `userId`, `companyId` ve `rol` çıktıya GİRMEZ.
 */
export function eskiSemayiEsle(id: string, veri: Record<string, unknown> | null | undefined, zamanIso: string): IstemciHatasiKaydi {
  const v: Record<string, unknown> = veri !== null && typeof veri === 'object' && !Array.isArray(veri) ? veri : {};
  const yeniSema = metinMi(v.tur);
  const tur: HataTuru = yeniSema
    ? (HATA_TURU_KUMESI.has(v.tur as string) ? (v.tur as HataTuru) : 'diger')
    : (metinMi(v.kind) ? ESKI_TUR[v.kind] ?? 'diger' : 'diger');
  return {
    id,
    zaman: zamanIso,
    tur,
    ileti: suzVeKirp(ilkMetin(v.ileti, v.message), HATA_ALAN_SINIRLARI.ileti),
    yigin: suzVeKirp(ilkMetin(v.yigin, v.stack), HATA_ALAN_SINIRLARI.yigin),
    bilesenYigini: suzVeKirp(v.bilesenYigini, HATA_ALAN_SINIRLARI.bilesenYigini),
    sekme: doluMetin(v.sekme, 'bilinmiyor'),
    altSekme: metinMi(v.altSekme) ? v.altSekme : '',
    surum: doluMetin(v.surum, 'bilinmiyor'),
    yol: yolAlani(ilkMetin(v.yol, v.url)),
    kaynak: suzVeKirp(ilkMetin(v.kaynak, v.source), HATA_ALAN_SINIRLARI.kaynak),
    tarayici: duzKirp(ilkMetin(v.tarayici, v.userAgent), HATA_ALAN_SINIRLARI.tarayici),
  };
}
