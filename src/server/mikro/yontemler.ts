/**
 * yontemler.ts — Kodun kullandığı HER Mikro yönteminin TEK kaynaklı tablosu (YY-2.2a, şartname K1; 12.12.2026).
 *
 * NE: yöntem adı → { tür (okuyan / yazan), zarf (parametreler Mikro nesnesinin içinde mi dışında mı), zarfın kaynağı, belgede olup
 * olmadığı }. Belgesiz yöntemde kanıt notu. Bu adımda (YY-2.2a) YALNIZ veridir: `mikroPost` çağrıları ve gövdeler DEĞİŞMEDİ.
 *
 * `zarf` = KODUN BUGÜN gönderdiği yerdir (bayt değişmez); belgeyle ayrışan yöntem `sozlesme.testDuzenegi.ts` içindeki sapma
 * defterindedir. `farketmez` = parametresiz yöntem (`HealthCheck`, `VergiListesiV2`): gövde iki biçimde de aynıdır.
 * `zarfKaynagi`: `belge` = kodun zarfı belgenin zarfıyla AYNI (belge doğruluyor); `kod` = yalnız koddan (belgesiz, parametresiz ya
 * da belgeyle AYRIŞAN yöntem).
 * `kanit` (yalnız `belge: 'yok'`): `canli-olcum` (tarihli; yalnız gerçekten ölçülmüş), `kod-yorumu` (kodda yazılı gerekçe),
 * `dogrulanmadi` (elde kanıt yok — uydurulmaz).
 *
 * `evrak/kaydet` beyaz listesindeki adlar BURAYA kopyalanmaz: `MIKRO_EVRAK_KAPILARI` anahtarlarından türetilir (hepsi `yazan`,
 * `icinde`). Beyaz listeye eklenen ad tabloda otomatik görünür; belgesizse aşağıdaki `EVRAK_BELGESIZ` listesine kanıtıyla yazılmalıdır
 * (yoksa sözleşme testi kırmızı: «belge: var» iddiası özette bulunamaz).
 *
 * Bağımlılık yönü TEK: bu modül `mikroClient`i içe aktarmaz (yaprak; yalnız `src/lib/mikroEvrakKapilari`). Kullanıcı: sözleşme testi
 * ve ileride `okuyanIstemci.ts` (YY-2.2a sonraki parça).
 */
import { MIKRO_EVRAK_KAPILARI } from '../../lib/mikroEvrakKapilari.js';

export type YontemTuru = 'okuyan' | 'yazan';
export type ZarfYeri = 'icinde' | 'disinda' | 'farketmez';
export type Kanit =
  | { tur: 'canli-olcum'; kaynak: string; tarih: string }
  | { tur: 'kod-yorumu'; kaynak: string }
  | { tur: 'dogrulanmadi'; kaynak: string };

export interface YontemKaydi {
  tur: YontemTuru;
  zarf: ZarfYeri;
  zarfKaynagi: 'belge' | 'kod';
  belge: 'var' | 'yok';
  /** Yalnız `belge: 'yok'` iken zorunlu; `belge: 'var'` iken YOK. */
  kanit?: Kanit;
}

const DOGRULANMADI = (kaynak: string): Kanit => ({ tur: 'dogrulanmadi', kaynak });

// ── Okuyan (13) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const OKUYANLAR: ReadonlyArray<readonly [string, YontemKaydi]> = [
  // Belgede GET (gövdesiz); kod POST gönderir → http sapması defterde. Gövde parametresiz → zarf farketmez.
  ['HealthCheck', { tur: 'okuyan', zarf: 'farketmez', zarfKaynagi: 'kod', belge: 'var' }],
  ['StokListesiV2', { tur: 'okuyan', zarf: 'disinda', zarfKaynagi: 'belge', belge: 'var' }],
  ['CariListesiV2', { tur: 'okuyan', zarf: 'disinda', zarfKaynagi: 'belge', belge: 'var' }],
  ['VergiListesiV2', { tur: 'okuyan', zarf: 'farketmez', zarfKaynagi: 'kod', belge: 'var' }],
  ['SqlVeriOkuV2', { tur: 'okuyan', zarf: 'disinda', zarfKaynagi: 'belge', belge: 'var' }],
  ['GenelAmacliMaliyetListesiV2', {
    tur: 'okuyan', zarf: 'disinda', zarfKaynagi: 'kod', belge: 'yok',
    // Kanıt: `src/server/mikroClient.ts` «Şu ana kadarki stok / maliyet sorgularının bitiş tarihi» yorumu (SonTarih ile ölçüm).
    kanit: { tur: 'canli-olcum', tarih: '2026-07-30', kaynak: 'src/server/mikroClient.ts mikroBugun yorumu: aynı SKU için SonTarih=bugün → 1044 birim; ileri tarih → 0 (yöntem canlıda yanıt veriyor)' },
  }],
  ['GelenFaturalarV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
  ['EIrsaliyeListesiV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
  ['EBelgeDurumSorgulamaV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
  ['EMukellefSorgulamaV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
  ['GelenFaturaPdfV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
  ['FaturaPdfV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
  ['EBelgeXMLV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
];

// ── Yazan, sabit adlı çağrılar (11; `DekontKaydetV2` aynı zamanda beyaz listede) ────────────────────────────────────────────────
const yazanIcinde = (): YontemKaydi => ({ tur: 'yazan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' });
const YAZANLAR: ReadonlyArray<readonly [string, YontemKaydi]> = [
  ['StokKaydetV2', yazanIcinde()],
  ['CariKaydetV2', yazanIcinde()],
  ['SiparisKaydetV2', yazanIcinde()],
  ['FaturaKaydetV2', yazanIcinde()],
  ['IrsaliyeKaydetV2', yazanIcinde()],
  ['DekontKaydetV2', yazanIcinde()],
  ['MuhasebeFisKaydetV2', yazanIcinde()],
  ['TahsilatTediyeKaydetV2', yazanIcinde()],
  ['EArsivIptalV2', yazanIcinde()],
  // Belgede zarf İÇİNDE (`Mikro.EBelge[]`); kod DIŞINDA gönderir (`mikroPost(..., false, ...)`) → zarf sapması defterde (şartname S2).
  ['GelenFaturalarKabulV2', { tur: 'yazan', zarf: 'disinda', zarfKaynagi: 'kod', belge: 'var' }],
  ['GelenFaturalarRedV2', { tur: 'yazan', zarf: 'disinda', zarfKaynagi: 'kod', belge: 'var' }],
];

// ── `evrak/kaydet` beyaz listesinden türeyenlerden BELGESİZ olanlar (10) ───────────────────────────────────────────────────────
// Belgede yolu yok; kodda kullanılıyor (CRM, Servis, Bakım, İK ekranları). Canlıda çalıştığına dair elde kanıt YOK.
const EVRAK_BELGESIZ: ReadonlyArray<readonly [string, Kanit]> = [
  ['ZiyaretKaydetV2', DOGRULANMADI('belgede yok; kodda src/pages/CRMPage.tsx kullanıyor; canlı ölçüm yok')],
  ['ServisIsEmriKaydetV2', DOGRULANMADI('belgede yok; kodda src/components/ServisModule.tsx kullanıyor; canlı ölçüm yok')],
  ['ServisFormuKaydetV2', DOGRULANMADI('belgede yok; yalnız beyaz listede (src/lib/mikroEvrakKapilari.ts); canlı ölçüm yok')],
  ['ServisMalzemePlanKaydetV2', DOGRULANMADI('belgede yok; yalnız beyaz listede (src/lib/mikroEvrakKapilari.ts); canlı ölçüm yok')],
  ['ServisRotaPlanKaydetV2', DOGRULANMADI('belgede yok; yalnız beyaz listede (src/lib/mikroEvrakKapilari.ts); canlı ölçüm yok')],
  ['BakimHareketleriKaydetV2', DOGRULANMADI('belgede yok; yalnız beyaz listede (src/lib/mikroEvrakKapilari.ts); canlı ölçüm yok')],
  ['BakimSarfiyatlariKaydetV2', DOGRULANMADI('belgede yok; yalnız beyaz listede (src/lib/mikroEvrakKapilari.ts); canlı ölçüm yok')],
  ['BakimSozlesmeKaydetV2', DOGRULANMADI('belgede yok; yalnız beyaz listede (src/lib/mikroEvrakKapilari.ts); canlı ölçüm yok')],
  ['BakimTalepKaydetV2', DOGRULANMADI('belgede yok; kodda src/components/BakimModule.tsx kullanıyor; canlı ölçüm yok')],
  ['PersonelIzinTalepKaydetV2', DOGRULANMADI('belgede yok; kodda src/components/HRModule.tsx ve src/pages/IKPage.tsx kullanıyor; canlı ölçüm yok')],
];

function tabloyuKur(): ReadonlyMap<string, YontemKaydi> {
  const tablo = new Map<string, YontemKaydi>();
  const ekle = (ad: string, kayit: YontemKaydi): void => {
    if (tablo.has(ad)) throw new Error(`yöntem tablosunda '${ad}' iki kez tanımlı`);
    tablo.set(ad, kayit);
  };
  for (const [ad, k] of OKUYANLAR) ekle(ad, k);
  for (const [ad, k] of YAZANLAR) ekle(ad, k);
  const belgesiz = new Map(EVRAK_BELGESIZ);
  for (const ad of MIKRO_EVRAK_KAPILARI.keys()) {
    if (tablo.has(ad)) continue; // `DekontKaydetV2`: sabit adlı yazanlarda zaten var; kapı adı aynı kaydı kullanır.
    const kanit = belgesiz.get(ad);
    ekle(ad, kanit
      ? { tur: 'yazan', zarf: 'icinde', zarfKaynagi: 'kod', belge: 'yok', kanit }
      : { tur: 'yazan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' });
  }
  // Belgesiz listesindeki ad beyaz listede yoksa liste bayattır → sessizce yutulmaz.
  for (const ad of belgesiz.keys()) {
    if (!MIKRO_EVRAK_KAPILARI.has(ad)) throw new Error(`EVRAK_BELGESIZ '${ad}' evrak/kaydet beyaz listesinde yok`);
  }
  return tablo;
}

/** Yöntem adı → kayıt. Tek kaynak. Anahtar sırası: okuyanlar, sabit yazanlar, beyaz listeden türeyenler. */
export const YONTEM_TABLOSU: ReadonlyMap<string, YontemKaydi> = tabloyuKur();

/**
 * Yöntemin `Mikro` zarfı kararı (`mikroPost` 3. argümanı): tablodaki `zarf` `icinde` ise `true`, `disinda` ise `false`.
 * `farketmez` (parametresiz yöntem) ve tabloda OLMAYAN ad `varsayilan`a düşer (bugünkü değer; gövde iki biçimde de aynıdır / bilinmiyor).
 */
export function zarfIcinde(ad: string, varsayilan: boolean): boolean {
  const kayit = YONTEM_TABLOSU.get(ad);
  if (!kayit || kayit.zarf === 'farketmez') return varsayilan;
  return kayit.zarf === 'icinde';
}
