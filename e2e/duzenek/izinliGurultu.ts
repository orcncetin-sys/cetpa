/**
 * izinliGurultu.ts — İZİNLİ GÜRÜLTÜ LİSTESİ (AÇIK liste). Ortak denetimler (`denetimler.ts`) bu listenin DIŞINDAKİ her
 * konsol `error` / `warning`, her ≥ 400 yanıt ve her yerel olmayan köken için kırmızı verir.
 *
 * Liste ÖLÇÜMDEN yazıldı (12.12.2026; üretim kipi, dist derlemesi, Yönetici, 1440 px, her ekran hem kenar menüden hem doğrudan
 * adresle açıldı; ölçüm yöntemi `e2e/BENIOKU.md`). Satır = `yöntem + yol deseni + durum` (yanıt) ya da `tür + ileti kalıbı + konum`
 * (konsol); her satırın GEREKÇESİ yazılıdır. Yeni bir satır eklemek kararı gerektirir: gerekçesiz satır eklenmez.
 *
 * Bir satırın nedeni ortadan kalkınca satır gereksizleşir; `kullanilmayanKirmizi` seçeneği testi kırarak listenin şişmesini engeller.
 */

export type EkranKimligi = 'pano' | 'muhasebe' | 'lojistik' | 'siparisler' | 'stok' | 'crm' | 'satinAlma';

export interface IzinliYanit { yontem: string; yol: RegExp; durum: number; gerekce: string }
export interface IzinliKonsol { tur: 'error' | 'warning'; metin: RegExp; url?: RegExp; gerekce: string }
export interface IzinliKoken { koken: string; gerekce: string }
export interface IzinliSunucuKonsol { kalip: RegExp; gerekce: string }

export interface IzinliListe {
  yanit: IzinliYanit[];
  konsol: IzinliKonsol[];
  /** Yerel olmayan köken (tam köken dizesi). Bu listedeki kökenler bile kesilir ya da sahte yanıtlanır; liste YALNIZ «beklenen» demektir. */
  koken: IzinliKoken[];
  /** Sunucunun `console.error` / `console.warn` satırları («E ...» / «W ...» biçimi). */
  sunucuKonsol: IzinliSunucuKonsol[];
}

/** Sunucu günlüğünde KIRMIZI sayılan kalıplar (izinli listede bulunsa bile): işlem / SQL bozulması. */
export const SUNUCU_YASAK_KALIPLAR: RegExp[] = [/current transaction is aborted/i, /syntax error/i, /does not exist/i, /duplicate key/i];

const BOS: IzinliListe = { yanit: [], konsol: [], koken: [], sunucuKonsol: [] };

/** Her ekranda (yedi ekranın hepsinde, hem menüden hem adresle açılışta ölçüldü). */
export const HER_EKRAN: IzinliListe = {
  yanit: [
    {
      yontem: 'GET', yol: /^\/api\/settings\/exchange-rates$/, durum: 404,
      gerekce: 'Sunucunun kur önbelleği düzenekte boştur: dış kur kaynaklarına giden istek sahtedir («Exchange rates: iki kaynak da başarısız»).',
    },
  ],
  konsol: [
    { tur: 'warning', metin: /^Service Worker registration blocked by Playwright$/, gerekce: 'Düzenek servis çalışanını bilerek engeller (`serviceWorkers: block`): önbellek testi etkilemesin, ağa çıkış tek yerden denetlensin.' },
    {
      tur: 'error', metin: /^Failed to load resource: the server responded with a status of 404 \(Not Found\)$/, url: /\/api\/settings\/exchange-rates$/,
      gerekce: 'Yukarıdaki kur ucu 404 yanıtının tarayıcı konsoluna düşen karşılığı.',
    },
    {
      tur: 'error', metin: /^Connecting to 'https:\/\/api\.frankfurter\.app\/latest\?from=USD&to=TRY,EUR' violates the following Content Security Policy directive/, url: /\/assets\/index-[\w-]+\.js$/,
      gerekce: 'İstemcinin dış kur kaynağına yaptığı istek tarayıcıda engellenir; konsol satırı beklenir. İstek ağa hiç çıkmaz.',
    },
    {
      tur: 'error', metin: /^Fetch API cannot load https:\/\/api\.frankfurter\.app\/latest\?from=USD&to=TRY,EUR\. Refused to connect because it violates the document's Content Security Policy\.$/, url: /\/assets\/index-[\w-]+\.js$/,
      gerekce: 'Aynı engelin `fetch` tarafındaki iletisi.',
    },
    { tur: 'error', metin: /^Frankfurter API failed: TypeError: Failed to fetch/, url: /\/assets\/index-[\w-]+\.js$/, gerekce: 'Aynı engel: istemcinin kendi günlük satırı.' },
  ],
  koken: [
    {
      koken: 'https://identitytoolkit.googleapis.com',
      gerekce: 'Firebase kimlik ucu: `accounts:lookup` düzenekte yerel sahte yanıtla karşılanır (gerçek Firebase\'e istek gitmez).',
    },
  ],
  sunucuKonsol: [
    { kalip: /^[EW] Exchange rates:/, gerekce: 'Kur önbelleği: dış kaynaklar sahte olduğu için «iki kaynak da başarısız» günlüğü beklenir.' },
    { kalip: /^[EW] \[disk-nobetcisi\]/, gerekce: 'Disk nöbetçisi koşulan makinenin doluluğunu yazar (makineye bağlı gürültü; test sonucu değildir).' },
    {
      kalip: /^W \[posta\] basarisiz neden=yapilandirilmamis$/,
      gerekce: 'Düzenekte posta sunucusu yapılandırılmamıştır: koşulan makinenin diski doluysa disk nöbetçisi uyarı postası dener ve posta modülü gönderilemediğini tek satırla yazar (makineye bağlı gürültü; ardından `[disk-nobetcisi]` satırı gelir). Başka neden kodu izinli DEĞİLDİR.',
    },
  ],
};

const HARITA_KONSOL: IzinliKonsol = {
  tur: 'error', metin: /^Failed to load resource: net::ERR_BLOCKED_BY_CLIENT\.Inspector$/, url: /^https:\/\/tile\.openstreetmap\.org\/\d+\/\d+\/\d+\.png$/,
  gerekce: 'Lojistik haritası OpenStreetMap döşemelerini ister (ölçüm: 12 döşeme); düzenek dış ağı keser, tarayıcı her kesik istek için konsola bir satır yazar.',
};

/** Ekrana özel satırlar (HER_EKRAN'a EK). */
export const EKRANA_OZEL: Record<EkranKimligi, IzinliListe> = {
  pano: BOS,
  muhasebe: BOS,
  lojistik: {
    ...BOS,
    konsol: [HARITA_KONSOL],
    koken: [{ koken: 'https://tile.openstreetmap.org', gerekce: 'Harita döşemeleri: istek düzenekte KESİLİR (route abort), dışarı çıkmaz.' }],
  },
  siparisler: BOS,
  stok: BOS,
  crm: BOS,
  satinAlma: BOS,
};

/** Ekranın geçerli listesi: her ekranda geçerli satırlar + ekrana özel satırlar. */
export function izinliListe(ekran: EkranKimligi | undefined): IzinliListe {
  const o = ekran ? EKRANA_OZEL[ekran] : BOS;
  return {
    yanit: [...HER_EKRAN.yanit, ...o.yanit], konsol: [...HER_EKRAN.konsol, ...o.konsol],
    koken: [...HER_EKRAN.koken, ...o.koken], sunucuKonsol: [...HER_EKRAN.sunucuKonsol, ...o.sunucuKonsol],
  };
}
