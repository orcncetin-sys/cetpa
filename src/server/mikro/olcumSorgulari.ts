/**
 * olcumSorgulari.ts: `GET /api/mikro/sema-kesif`'e eklenen salt okunur ölçü sorguları (şartname `.wf/SARTNAME-olcum-eki.md`
 * OE1–OE4). Vade (`cha_vade`), stok grup kolonları ve satın alma iş emri için kural yazılmadan ÖNCE alınan ölçü.
 * 31.12.2026: masraf / hizmet faturasının (0 + cinsi 8) KDV'si hangi kolonda duruyor; mal alışı ve satış karşılaştırma içindir.
 *
 * Yalnız sayı, dağılım, kolon / tablo adı ve en küçük / en büyük değer döner; kimlik taşıyan hiçbir kolon seçilmez.
 * Saf modül: Express / Mikro istemcisi içe aktarılmaz; Mikro'ya yazım yok.
 */

const VERGI_KOLONLARI = Array.from({ length: 20 }, (_, i) => `cha_vergi${i + 1}`);
const FT_MASRAF_KOLONLARI = Array.from({ length: 4 }, (_, i) => `cha_ft_masraf${i + 1}`);
const ILAVE_KDV_KOLONLARI = Array.from({ length: 20 }, (_, i) => `cha_ilave_edilecek_kdv${i + 1}`);
const FT_ISKONTO_KOLONLARI = Array.from({ length: 6 }, (_, i) => `cha_ft_iskonto${i + 1}`);
/** KDV dışı vergi, kesinti ve yuvarlama: `meblağ - matrah` farkına karışabilenler. */
const DIGER_VERGI_KOLONLARI = ['cha_stopaj', 'cha_otvtutari', 'cha_oivtutari', 'cha_oiv_vergi', 'cha_tevkifat_toplam', 'cha_vergifon_toplam',
  'cha_yuvarlama'] as const;

/** Canlı şema ölçüsüne dayanan kolon adları (OE4): `sema-kesif` → `chaKolonlari` (INFORMATION_SCHEMA.COLUMNS). */
export const OLCUM_KANITI: Readonly<Record<string, string>> = {
  ...Object.fromEntries([...VERGI_KOLONLARI, ...FT_MASRAF_KOLONLARI, ...ILAVE_KDV_KOLONLARI, ...DIGER_VERGI_KOLONLARI, 'cha_kdv_toplam', 'cha_vergipntr']
    .map(ad => [ad, 'INFORMATION_SCHEMA chaKolonlari (sema-kesif, 31.12.2026)'])),
  cha_vade: 'INFORMATION_SCHEMA chaKolonlari (sema-kesif, 30.12.2026)',
  cha_projekodu: 'INFORMATION_SCHEMA chaKolonlari (sema-kesif, 30.12.2026)',
  cha_sip_uid: 'INFORMATION_SCHEMA chaKolonlari (sema-kesif, 30.12.2026)',
};

const BOS_GUID = '00000000-0000-0000-0000-000000000000';
/** Stok grup ölçütü (OE2.5 ve OE3 AYNI listeyi kullanır). */
const GRUP_SOZCUKLERI = ['grup', 'kategori', 'marka', 'reyon', 'sektor', 'uretici'] as const;
const GRUP_DOLULUK_SINIRI = 20;

const toplam = (kolonlar: readonly string[]): string => `(${kolonlar.map(k => `ISNULL(${k}, 0)`).join(' + ')})`;
/** `faturaVergiAlanlari` alt sorgularının dışarı taşıdığı kolonlar (kimlik yok). */
const VERGI_OLCU_KOLONLARI = ['cha_evrak_tip', 'cha_cinsi', 'cha_tip', 'cha_vergipntr', 'cha_normal_Iade', 'cha_meblag', ...DIGER_VERGI_KOLONLARI,
  'dovizli', 'cariDisi', 'kdvAlani', 'matrah', 'vergiler', 'ftMasraf', 'ilaveKdv'].join(', ');
/** Kuruş yuvarlaması: matrah ve vergi ayrı yuvarlanır (`lib/faturaMatrahi.ts` SAGLAMA_PAYI tabanı). */
const PAY = 0.06;

export const OLCUM_SORGULARI: ReadonlyArray<{ ad: string; sql: string }> = [
  // Vade alanı ne taşıyor: gün sayısı mı, `YYYYMMDD` tarih mi, boş mu. `belgeGunu`: tarih sınıfında belge gününe eşit satır.
  { ad: 'chaVadeSinifDagilimi',
    sql: 'SELECT cha_evrak_tip, cha_cinsi, cha_tip, sinif, COUNT(*) AS adet, MIN(cha_vade) AS enKucuk, MAX(cha_vade) AS enBuyuk, ' +
         'SUM(belgeGunu) AS belgeGunuAdedi FROM (SELECT cha_evrak_tip, cha_cinsi, cha_tip, cha_vade, ' +
         "CASE WHEN cha_vade IS NULL THEN 'bos' WHEN cha_vade = 0 THEN 'sifir' WHEN cha_vade < 0 THEN 'eksi' " +
         "WHEN cha_vade BETWEEN 1 AND 9999 THEN 'gun' WHEN cha_vade BETWEEN 19000101 AND 21001231 THEN 'tarih' ELSE 'diger' END AS sinif, " +
         'CASE WHEN cha_vade BETWEEN 19000101 AND 21001231 AND cha_vade = YEAR(cha_tarihi) * 10000 + MONTH(cha_tarihi) * 100 + DAY(cha_tarihi) ' +
         'THEN 1 ELSE 0 END AS belgeGunu FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) = 0) t ' +
         'GROUP BY cha_evrak_tip, cha_cinsi, cha_tip, sinif ORDER BY cha_evrak_tip, cha_cinsi, cha_tip, sinif' },
  { ad: 'chaVadeDegerleri',
    sql: 'SELECT TOP 40 cha_vade, cha_evrak_tip, cha_tip, COUNT(*) AS adet FROM CARI_HESAP_HAREKETLERI ' +
         'WHERE ISNULL(cha_iptal, 0) = 0 AND (cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi IN (6, 8))) ' +
         'GROUP BY cha_vade, cha_evrak_tip, cha_tip ORDER BY COUNT(*) DESC' },
  { ad: 'odemePlanlariKolonlari',
    sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'ODEME_PLANLARI' ORDER BY ORDINAL_POSITION" },
  { ad: 'sthKolonlari',
    sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'STOK_HAREKETLERI' ORDER BY ORDINAL_POSITION" },
  { ad: 'stoklarGrupKolonlari',
    sql: "SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'STOKLAR' AND (" +
         GRUP_SOZCUKLERI.map(s => `COLUMN_NAME LIKE '%${s}%'`).join(' OR ') + ') ORDER BY ORDINAL_POSITION' },
  { ad: 'stokGrupTabloAdaylari',
    sql: 'SELECT TABLE_NAME, (SELECT COUNT(*) FROM INFORMATION_SCHEMA.COLUMNS c WHERE c.TABLE_NAME = t.TABLE_NAME) AS kolonSayisi ' +
         "FROM INFORMATION_SCHEMA.TABLES t WHERE t.TABLE_NAME LIKE '%GRUP%' OR t.TABLE_NAME LIKE '%KATEGORI%' " +
         "OR t.TABLE_NAME LIKE '%MARKA%' OR t.TABLE_NAME LIKE '%REYON%' ORDER BY TABLE_NAME" },
  { ad: 'chaProjeSiparisDolulugu',
    sql: 'SELECT cha_evrak_tip, cha_cinsi, COUNT(*) AS adet, ' +
         "SUM(CASE WHEN ISNULL(cha_projekodu, '') <> '' THEN 1 ELSE 0 END) AS projeKoduDolu, " +
         `SUM(CASE WHEN ISNULL(CAST(cha_sip_uid AS NVARCHAR(40)), '') NOT IN ('', '${BOS_GUID}') THEN 1 ELSE 0 END) AS siparisBagiDolu ` +
         'FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) = 0 GROUP BY cha_evrak_tip, cha_cinsi ORDER BY cha_evrak_tip, cha_cinsi' },
  // Fatura başlığında KDV: `cha_kdv_toplam` mı, `cha_vergi1..20` mi. `sinif`: `meblağ - matrah` farkını hangisi tutuyor; `tutmuyor`
  // satırlarında öbür vergi / masraf / yuvarlama toplamları nedeni gösterir. İade, dövizli ve cari dışı satır ayrı grupta.
  { ad: 'faturaVergiAlanlari',
    sql: 'SELECT cha_evrak_tip, cha_cinsi, cha_tip, cha_vergipntr, cha_normal_Iade, dovizli, cariDisi, sinif, COUNT(*) AS adet, ' +
         'SUM(cha_meblag) AS meblag, SUM(matrah) AS matrah, SUM(fark) AS fark, SUM(kdvAlani) AS kdvToplamAlani, SUM(vergiler) AS vergiKolonlari, ' +
         'SUM(CASE WHEN kdvAlani <> 0 THEN 1 ELSE 0 END) AS kdvToplamDolu, SUM(CASE WHEN vergiler <> 0 THEN 1 ELSE 0 END) AS vergiDolu, ' +
         `SUM(ftMasraf) AS ftMasraf, SUM(ilaveKdv) AS ilaveKdv, ${DIGER_VERGI_KOLONLARI.map(k => `SUM(ISNULL(${k}, 0)) AS ${k}`).join(', ')} ` +
         `FROM (SELECT ${VERGI_OLCU_KOLONLARI}, fark, CASE WHEN fark IS NULL THEN 'bilinmiyor' WHEN ABS(fark) <= ${PAY} THEN 'farkYok' ` +
         `WHEN ABS(fark - kdvAlani) <= ${PAY} AND ABS(fark - vergiler) <= ${PAY} THEN 'ikisi' ` +
         `WHEN ABS(fark - kdvAlani) <= ${PAY} THEN 'kdvToplam' WHEN ABS(fark - vergiler) <= ${PAY} THEN 'vergiKolonlari' ELSE 'tutmuyor' END AS sinif ` +
         `FROM (SELECT ${VERGI_OLCU_KOLONLARI}, cha_meblag - matrah AS fark ` +
         `FROM (SELECT cha_evrak_tip, cha_cinsi, cha_tip, cha_vergipntr, cha_normal_Iade, cha_meblag, ${DIGER_VERGI_KOLONLARI.join(', ')}, ` +
         'CASE WHEN ISNULL(cha_d_cins, 0) <> 0 THEN 1 ELSE 0 END AS dovizli, CASE WHEN ISNULL(cha_cari_cins, 0) <> 0 THEN 1 ELSE 0 END AS cariDisi, ' +
         `ISNULL(cha_kdv_toplam, 0) AS kdvAlani, cha_aratoplam - ${toplam(FT_ISKONTO_KOLONLARI)} AS matrah, ${toplam(VERGI_KOLONLARI)} AS vergiler, ` +
         `${toplam(FT_MASRAF_KOLONLARI)} AS ftMasraf, ${toplam(ILAVE_KDV_KOLONLARI)} AS ilaveKdv ` +
         'FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) = 0 ' +
         'AND (cha_evrak_tip = 63 OR (cha_evrak_tip = 0 AND cha_cinsi IN (6, 8, 14, 15)))) b) f) t ' +
         'GROUP BY cha_evrak_tip, cha_cinsi, cha_tip, cha_vergipntr, cha_normal_Iade, dovizli, cariDisi, sinif ' +
         'ORDER BY cha_evrak_tip, cha_cinsi, cha_tip, cha_vergipntr, cha_normal_Iade, dovizli, cariDisi, sinif' },
  { ad: 'masrafVergiKolonDagilimi',
    sql: `SELECT cha_vergipntr, COUNT(*) AS adet, ${VERGI_KOLONLARI.map(k => `SUM(ISNULL(${k}, 0)) AS ${k}`).join(', ')} ` +
         'FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) = 0 AND cha_evrak_tip = 0 AND cha_cinsi = 8 ' +
         'GROUP BY cha_vergipntr ORDER BY cha_vergipntr' },
  { ad: 'masrafVergiAylik',
    sql: 'SELECT YEAR(cha_tarihi) AS yil, MONTH(cha_tarihi) AS ay, cha_tip, cha_normal_Iade, COUNT(*) AS adet, SUM(cha_meblag) AS meblag, ' +
         `SUM(ISNULL(cha_kdv_toplam, 0)) AS kdvToplamAlani, SUM(${toplam(VERGI_KOLONLARI)}) AS vergiKolonlari ` +
         'FROM CARI_HESAP_HAREKETLERI WHERE ISNULL(cha_iptal, 0) = 0 AND cha_evrak_tip = 0 AND cha_cinsi = 8 ' +
         'GROUP BY YEAR(cha_tarihi), MONTH(cha_tarihi), cha_tip, cha_normal_Iade ORDER BY YEAR(cha_tarihi), MONTH(cha_tarihi), cha_tip, cha_normal_Iade' },
];

/** OE3: `STOKLAR` şemasından grup kolonları. Ad SQL'e gömüleceği için biçim şartı zorunlu. */
export function stokGrupKolonlari(semaKolonlari: readonly string[]): string[] {
  return semaKolonlari
    .filter(k => /^sto_[A-Za-z0-9_]+$/.test(k) && GRUP_SOZCUKLERI.some(s => new RegExp(s, 'i').test(k)))
    .slice(0, GRUP_DOLULUK_SINIRI);
}

/** OE3: tek SELECT ile toplam kart, kolon başına dolu kart ve farklı değer SAYISI. Değerlerin kendisi dönmez. */
export function stokGrupDoluluguSql(kolonlar: readonly string[]): string {
  const parcalar = kolonlar.map(k =>
    `SUM(CASE WHEN ISNULL(CAST(${k} AS NVARCHAR(200)), '') <> '' THEN 1 ELSE 0 END) AS ${k}_dolu, ` +
    `COUNT(DISTINCT NULLIF(CAST(${k} AS NVARCHAR(200)), '')) AS ${k}_farkli`);
  return `SELECT COUNT(*) AS toplam, ${parcalar.join(', ')} FROM STOKLAR`;
}
