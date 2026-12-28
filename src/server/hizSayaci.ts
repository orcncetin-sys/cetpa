/**
 * hizSayaci.ts — sunucu hız tabanı: istek süresinin kovalara ayrılması, rota sınıflandırması, bellek sayacı, yüzdelik ve
 * `/api` ara katmanı. İstek yolunda G/Ç yoktur; kalıcı yazım ayrı modüldedir.
 *
 * Etikette kiracı, kullanıcı, belge kimliği, sorgu dizesi ve ham yol BULUNMAZ: etiket = yöntem + rota deseni; `/api/db`
 * uçlarında desen yerine beyaz listeli koleksiyon adı.
 */
import type { NextFunction, Request, Response } from 'express';
import { ADMIN_ONLY_COLLECTIONS, KURALLI_KOLEKSIYONLAR } from '../lib/rbac';
import {
  DELIBERATELY_UNSCOPED_COLLECTIONS, SERVER_ONLY_COLLECTIONS, TENANT_COLLECTIONS, USER_SCOPED_COLLECTIONS,
} from '../lib/collections';

// ── Kovalar ──────────────────────────────────────────────────────────────────
export const KOVA_ORANI = 1.1;
/** Satıra yazılır. Kova sınırları değişirse artar; farklı sürümler toplanmaz. */
export const KOVA_SURUMU = 1;
/** Kova 0…116; son kova «yaklaşık 57,6 sn ve üstü». */
export const KOVA_SAYISI = 117;
const SON_KOVA = KOVA_SAYISI - 1;

/** Kova sütunundaki özel kodlar: süre tutulmaz, yalnız sayılır. */
export const SONUC_4XX = -4;
export const SONUC_5XX = -5;
export const SONUC_KOPAN = -1;

export function kovaNo(sureMs: number): number | null {
  if (!Number.isFinite(sureMs) || sureMs < 0) return null;
  if (sureMs <= 1) return 0;
  // Küçük pay: tam sınırdaki değer kayan nokta yüzünden bir üst kovaya taşmasın.
  return Math.min(SON_KOVA, Math.ceil(Math.log(sureMs) / Math.log(KOVA_ORANI) - 1e-9));
}

/** Kovanın üst sınırı (ms). */
export function kovaUstSiniri(no: number): number {
  return KOVA_ORANI ** no;
}

/**
 * Yüzdelik (ms), kova içi doğrusal ara değerle. `p` 0…1 arasıdır. Yalnız süre kovaları sayılır (özel kodlar girmez).
 * Az örnekte hüküm yok: p95 ve üstü için 100, altı için 20 örnek gerekir. Son kovada ara değer yoktur: alt sınır döner.
 */
export function yuzdelik(kovalar: Map<number, number>, p: number): number | null {
  const sirali = [...kovalar].filter(([no, adet]) => no >= 0 && adet > 0).sort((a, b) => a[0] - b[0]);
  const n = sirali.reduce((toplam, [, adet]) => toplam + adet, 0);
  if (n < (p >= 0.95 ? 100 : 20)) return null;
  const sira = p * n;
  let onceki = 0;
  for (const [no, adet] of sirali) {
    if (onceki + adet >= sira) {
      if (no >= SON_KOVA) break;
      const alt = no === 0 ? 0 : kovaUstSiniri(no - 1);
      return alt + (kovaUstSiniri(no) - alt) * ((sira - onceki) / adet);
    }
    onceki += adet;
  }
  return kovaUstSiniri(SON_KOVA - 1);
}

// ── Sınıflandırma ────────────────────────────────────────────────────────────
export type HizSinifi =
  | 'db-okuma' | 'db-yazma' | 'sistem' | 'oturum' | 'okuma' | 'toplu-is' | 'dis-sistem' | 'okuyan-post' | 'ic-yazma' | 'eslesmedi';

const ETIKET_TAVANI = 120;
const DIGER = 'diger';

/** Koleksiyon adı istemciden gelir: yalnız mevcut altı kümede bulunan ad etikete girer. */
const BILINEN_KOLEKSIYONLAR: ReadonlySet<string> = new Set([
  ...KURALLI_KOLEKSIYONLAR, ...ADMIN_ONLY_COLLECTIONS, ...TENANT_COLLECTIONS, ...SERVER_ONLY_COLLECTIONS,
  ...USER_SCOPED_COLLECTIONS, ...DELIBERATELY_UNSCOPED_COLLECTIONS,
]);

/**
 * `/api/db` dışındaki uçların önek tablosu; İLK eşleşen kazanır (sıra anlamlıdır). `/` ile biten girdi önektir; ötekiler
 * desenin kendisiyle ya da altındaki yollarla eşleşir. `tam` girdilerinde yalnız desenin kendisi eşleşir. `yontem`
 * verilmişse yalnız o yöntem için geçerlidir.
 */
const ONEK_TABLOSU: ReadonlyArray<{ sinif: HizSinifi; yontem?: string; tam?: true; onekler: readonly string[] }> = [
  // Yerel kayıt / bellek okuyan uçlar (dakikalık mağaza yoklaması, her açılışta istenen kur önbelleği): `dis-sistem` önekinden
  // ÖNCE; aynı yolların öteki yöntemleri orada kalır.
  { sinif: 'okuma', yontem: 'GET', tam: true, onekler: ['/api/shopify/baglanti', '/api/settings/exchange-rates'] },
  // `toplu-is`, `sistem`den ÖNCE: stok kod göçü uçları `/api/ops/` altında da durur.
  { sinif: 'toplu-is', onekler: [
    '/api/mikro/import/', '/api/mikro/pull/', '/api/mikro/tamir/',
    '/api/parasut/import/', '/api/logo/import/', '/api/sap/import/', '/api/dynamics/import/',
    '/api/shopify/sync', '/api/trendyol/sync', '/api/hepsiburada/sync', '/api/luca/sync/',
    '/api/stok-kod-gocu/', '/api/ops/stok-kod-gocu/',
    '/api/email/bulk-campaign', '/api/sku-mapping/auto-match', '/api/inventory/auto-reorder',
    '/api/admin/cleanup-dummy-inventory', '/api/superadmin/temizlik/', '/api/superadmin/tenants/:companyId/backup',
  ] },
  { sinif: 'sistem', onekler: [
    '/api/health', '/api/surum', '/api/hit', '/api/istemci-hatasi', '/api/ops/', '/api/shopify/webhook', '/api/stripe/webhook',
  ] },
  { sinif: 'oturum', onekler: [
    '/api/db/session', '/api/mfa/', '/api/magaza/panel/oturum', '/api/magaza/panel/cikis',
    '/api/magaza/bayi/oturum', '/api/magaza/bayi/cikis',
  ] },
  { sinif: 'dis-sistem', onekler: [
    '/api/mikro/', '/api/parasut/', '/api/logo/', '/api/sap/', '/api/dynamics/', '/api/luca/', '/api/shopify/',
    '/api/trendyol/', '/api/hepsiburada/', '/api/marketplace/', '/api/iyzico/', '/api/stripe/', '/api/whatsapp/',
    '/api/email/', '/api/ai/', '/api/tracking/', '/api/gib/',
    '/api/integrations/health', '/api/webhooks/test', '/api/settings/exchange-rates', '/api/exchange-rates/at',
  ] },
  // Posta ve ödeme sağlayıcısına giden uçlar: `ic-yazma`ya karışmasın.
  { sinif: 'dis-sistem', tam: true, onekler: [
    '/api/admin/invite', '/api/superadmin/tenants/:companyId/invite', '/api/superadmin/tenants/:companyId/payment-link',
  ] },
  { sinif: 'okuyan-post', onekler: ['/api/magaza/siparis-durumu'] },
];

const onekUyar = (desen: string, onek: string): boolean =>
  onek.endsWith('/') ? desen.startsWith(onek) : desen === onek || desen.startsWith(`${onek}/`);

/**
 * İsteği sınıfa ve etikete çevirir; `null` = ölçülmez. `desen`: rota deseni (eşleşen rota yoksa boş). `koleksiyon`:
 * `/api/db` uçlarındaki yol parametresi. Hiçbir girdide fırlatmaz.
 */
export function sinifla(
  { yontem, desen, koleksiyon }: { yontem: string; desen?: string | null; koleksiyon?: unknown },
): { sinif: HizSinifi; etiket: string } | null {
  const y = yontem === 'HEAD' ? 'GET' : yontem;
  const sonuc = (sinif: HizSinifi, etiket: string) => ({ sinif, etiket: etiket.length > ETIKET_TAVANI ? DIGER : etiket });
  if (!desen) return sonuc('eslesmedi', y);
  // Uzun ömürlü yanıt: süresi hız ölçüsü değildir.
  if (desen === '/api/db/stream') return null;
  if (desen.startsWith('/api/db/:coll')) {
    const ad = typeof koleksiyon === 'string' && BILINEN_KOLEKSIYONLAR.has(koleksiyon) ? koleksiyon : DIGER;
    const ek = desen.endsWith('/increment') ? '+artir' : desen.endsWith('/cas') ? '+cas' : '';
    return sonuc(y === 'GET' ? 'db-okuma' : 'db-yazma', `${y} ${ad}${ek}`);
  }
  const grup = ONEK_TABLOSU.find(g =>
    (!g.yontem || g.yontem === y) && g.onekler.some(o => (g.tam ? desen === o : onekUyar(desen, o))));
  return sonuc(grup ? grup.sinif : y === 'GET' ? 'okuma' : 'ic-yazma', `${y} ${desen}`);
}

// ── Bellek sayacı ────────────────────────────────────────────────────────────
export interface HizSatiri { sinif: string; etiket: string; kova: number; adet: number }

/** Bellekteki anahtar tavanı: aşılınca yeni anahtar `diger` etiketine yazılır. */
export const ANAHTAR_TAVANI = 20_000;

export class HizSayaci {
  private harita = new Map<string, HizSatiri>();
  private atilanAdet = 0;

  /** Geçersiz süre (`kova` = `null`) sayaca girmez; yalnız atılan sayısı artar. */
  kaydet(sinif: string, etiket: string, kova: number | null): void {
    if (kova === null) { this.atilanAdet += 1; return; }
    this.ekle({ sinif, etiket, kova, adet: 1 });
  }

  /** Haritayı boşaltıp döner; satırlar anahtar (sınıf, etiket, kova) başına tekildir. */
  bosalt(): HizSatiri[] {
    const satirlar = [...this.harita.values()];
    this.harita = new Map();
    return satirlar;
  }

  /** Yazım düşerse sayılar kaybolmasın. */
  geriKoy(satirlar: readonly HizSatiri[]): void {
    for (const s of satirlar) this.ekle(s);
  }

  get anahtarSayisi(): number { return this.harita.size; }
  get atilan(): number { return this.atilanAdet; }

  private ekle({ sinif, etiket, kova, adet }: HizSatiri): void {
    let ad = etiket;
    let anahtar = JSON.stringify([sinif, ad, kova]);
    if (!this.harita.has(anahtar) && this.harita.size >= ANAHTAR_TAVANI) {
      ad = DIGER;
      anahtar = JSON.stringify([sinif, ad, kova]);
    }
    const mevcut = this.harita.get(anahtar);
    if (mevcut) mevcut.adet += adet;
    else this.harita.set(anahtar, { sinif, etiket: ad, kova, adet });
  }
}

/** Sürecin tek sayacı. */
export const hizSayaci = new HizSayaci();

// ── Ara katman ───────────────────────────────────────────────────────────────
/**
 * `/api` isteklerinin süresini sayaca yazar. Sınırlayıcı değildir. Ölçüm isteği hiçbir durumda düşüremez: bütün gövde
 * `try` içindedir ve `next()` koşulsuz çağrılır. Etiket YANIT SONUNDA okunur (rota o ana dek belli değildir).
 */
export function hizOlcer(req: Request, res: Response, next: NextFunction): void {
  try {
    const baslangic = performance.now();
    let islendi = false;
    // `finish` ve `close`tan önce gelen kazanır; `finish` gelmeden `close` = yanıt bitmeden kopan istek.
    const isle = (kopan: boolean): void => {
      if (islendi) return;
      islendi = true;
      try {
        const rotaYolu: unknown = req.route?.path;
        const desen = typeof rotaYolu === 'string' ? (req.baseUrl ?? '').toLowerCase() + rotaYolu : null;
        const s = sinifla({ yontem: req.method, desen, koleksiyon: req.params?.coll });
        if (!s) return;
        const kova = kopan ? SONUC_KOPAN
          : res.statusCode >= 500 ? SONUC_5XX
            : res.statusCode >= 400 ? SONUC_4XX
              : kovaNo(performance.now() - baslangic);
        hizSayaci.kaydet(s.sinif, s.etiket, kova);
      } catch { /* ölçüm yanıt yolunu düşüremez */ }
    };
    res.once('finish', () => isle(false));
    res.once('close', () => isle(true));
  } catch { /* ölçüm kurulamazsa istek ölçüsüz sürer */ }
  next();
}
