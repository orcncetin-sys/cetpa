/**
 * envanterCsv.ts: Envanter CSV yüklemesinin saf kuralları (satın alma bütçesi şartnamesi CS1-CS4).
 * Güncellemede yalnız dosyada başlığı olan ve hücresi dolu alanlar yazılır; okunamayan sayı 0 ya da varsayılan YAPILMAZ.
 */
const METIN_BASLIKLARI = ['name', 'category', 'supplier', 'warehouseId'] as const;
const FIYAT_BASLIKLARI = ['price_Retail', 'price_B2B Standard', 'price_B2B Premium', 'price_Dealer'] as const;
const SAYI_BASLIKLARI = ['stockLevel', 'lowStockThreshold', ...FIYAT_BASLIKLARI] as const;
const VERI_BASLIKLARI: readonly string[] = [...METIN_BASLIKLARI, ...SAYI_BASLIKLARI];

type MetinBasligi = (typeof METIN_BASLIKLARI)[number];
type SayiBasligi = (typeof SAYI_BASLIKLARI)[number];

/** Virgül de ondalık ayraçtır; binlik ayraç, para işareti ve ikiden çok ondalık hane okunmaz. */
const SAYI_DESENI = /^-?\d+([.,]\d{1,2})?$/;

export interface CsvSatiri {
  sku: string;
  metin: Partial<Record<MetinBasligi, string>>;
  sayi: Partial<Record<SayiBasligi, number>>;
  /** Dolu olup sayı olarak okunamayan hücre sayısı. */
  okunamayan: number;
}

const hucre = (satir: Record<string, unknown>, baslik: string): string => {
  const d = satir[baslik];
  return typeof d === 'string' ? d.trim() : '';
};

export function csvSatiriOku(satir: Record<string, unknown>): CsvSatiri {
  const sonuc: CsvSatiri = { sku: hucre(satir, 'sku'), metin: {}, sayi: {}, okunamayan: 0 };
  for (const b of METIN_BASLIKLARI) {
    const h = hucre(satir, b);
    if (h) sonuc.metin[b] = h;
  }
  for (const b of SAYI_BASLIKLARI) {
    const h = hucre(satir, b);
    if (!h) continue;
    if (SAYI_DESENI.test(h)) sonuc.sayi[b] = Number(h.replace(',', '.'));
    else sonuc.okunamayan++;
  }
  return sonuc;
}

/** Var olan kartın güncelleme alanları. Fiyat kademesi noktalı anahtarla yazılır: öbür kademeler korunur. Boş nesne = yazılacak yok. */
export function guncellemeAlanlari({ metin, sayi }: CsvSatiri): Record<string, string | number> {
  const alanlar: Record<string, string | number> = { ...metin };
  for (const [baslik, deger] of Object.entries(sayi)) {
    alanlar[baslik.startsWith('price_') ? `prices.${baslik.slice('price_'.length)}` : baslik] = deger;
  }
  return alanlar;
}

/** Yeni kartta boş ya da sütunsuz sayı hücresinin aldığı değer. */
const YENI_KART_SAYILARI: Record<SayiBasligi, number> = {
  stockLevel: 0, lowStockThreshold: 5,
  price_Retail: 0, 'price_B2B Standard': 0, 'price_B2B Premium': 0, price_Dealer: 0,
};

/** Yeni kart gövdesi (zaman damgaları hariç). Adı olmayan ya da okunamayan hücresi olan satırdan kart AÇILMAZ (`null`). */
export function yeniKartAlanlari({ sku, metin, sayi, okunamayan }: CsvSatiri) {
  if (!metin.name || okunamayan > 0) return null;
  const s = { ...YENI_KART_SAYILARI, ...sayi };
  return {
    sku,
    source: 'csv',
    name: metin.name,
    category: metin.category ?? '',
    stockLevel: s.stockLevel,
    lowStockThreshold: s.lowStockThreshold,
    prices: {
      'Retail': s.price_Retail,
      'B2B Standard': s['price_B2B Standard'],
      'B2B Premium': s['price_B2B Premium'],
      'Dealer': s.price_Dealer,
    },
    supplier: metin.supplier ?? '',
    warehouseId: metin.warehouseId ?? '',
  };
}

/** Başlıklar çağrılmadan önce kırpılmış olmalı. `taninan`: `sku` VE en az bir veri başlığı var. */
export function csvBasliklari(basliklar: readonly string[]) {
  return {
    taninan: basliklar.includes('sku') && basliklar.some(b => VERI_BASLIKLARI.includes(b)),
    adVar: basliklar.includes('name'),
    taninmayan: basliklar.filter(b => b !== '' && b !== 'sku' && !VERI_BASLIKLARI.includes(b)),
  };
}

/** Başlıktan fazla hücresi olan satır var mı? Tırnaksız «299,90» iki hücreye bölünür, değerler yan sütuna kayar; hangi değerin doğru
 *  olduğu bilinemez. Fazla hücre boş olsa da kayma olabilir, muaf tutulmaz. */
export const fazlaHucreVarMi = (satirlar: readonly Record<string, unknown>[]): boolean => satirlar.some(s => '__parsed_extra' in s);

/** U+FFFD: dosya UTF-8 değil (bozuk harfler karta yazılırdı). Fazla hücreler (`__parsed_extra`) de taranır. */
export function bozukKodlamaVarMi(basliklar: readonly string[], satirlar: readonly Record<string, unknown>[]): boolean {
  const bozuk = (d: unknown): boolean => (Array.isArray(d) ? d.some(bozuk) : typeof d === 'string' && d.includes('\uFFFD'));
  return basliklar.some(bozuk) || satirlar.some(s => Object.values(s).some(bozuk));
}
