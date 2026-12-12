/**
 * okuyanIstemci.ts — Mikro'dan OKUYAN yöntemlerin tipli istemcisi (YY-2.2a, şartname K4; 12.12.2026).
 *
 * Her işlev gövdeyi KENDİ kurar (alan adı, SIRA ve tür çağrı yerlerinin bugünkü hâlidir; Mikro'ya giden bayt DEĞİŞMEZ) ve
 * `mikroPost`u yöntem tablosundaki zarfla (`yontemler.ts`) çağırır. Dönüş bugünkü `mikroPost` dönüşüdür (yanıt tiplemesi YOK).
 * Çağrı biçimi: üçüncü argüman her zaman açık `true` / `false`; dördüncü argüman YALNIZ çağıran seçenek verdiyse geçilir.
 * Seçenek tipi `{ zamanAsimiMs?: number }`dir: okuyan işlev stub tekrarını (`stubYenidenDeneme`) kapatamaz.
 * Tipli gövdelerde Mikro bağlam alanı (ApiKey, FirmaKodu …) ya da `Mikro` anahtarı YOKTUR; bağlamı `mikroPost` ekler.
 *
 * Bağımlılık yönü TEK: bu modül `mikroClient` (yalnız `mikroPost`) ve `yontemler`i içe aktarır; `mikroClient` bunu içe AKTARMAZ.
 * Taşınmayanlar (adıyla): `mikroSql`, `mikroVergiOranlari` (mikroClient.ts), `mikroListeTumu` (listeSayfalari.ts), `ebelge-tani`
 * teşhis ucunun iki ham çağrısı, ölü `makeMikroListImport`, `scripts/luca-dekont-aktar.ts` (yazan). Çit: `yazimSecenegi.degismez.test.ts`.
 */
import { mikroPost } from '../mikroClient.js';
import { zarfIcinde } from './yontemler.js';

export type OkuyanYaniti = Awaited<ReturnType<typeof mikroPost>>;
export interface OkuyanSecenek { zamanAsimiMs?: number }

/** Çağrı biçimi kuralı tek yerde: 3. argüman tablodan açık boolean; 4. argüman yalnız seçenek verildiyse. */
function cagir(yontem: string, govde: Record<string, unknown>, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> {
  const zarf = zarfIcinde(yontem, false);
  return secenek === undefined
    ? mikroPost(yontem, govde, zarf)
    : mikroPost(yontem, govde, zarf, { zamanAsimiMs: secenek.zamanAsimiMs });
}

// ── Gövde tipleri (alan adları Mikro belgesinin özetiyle sözleşme testinde karşılaştırılır) ─────────────────────────────────────
/** Liste yöntemlerinde `Size` METİN, `Index` sayıdır (bugünkü çağrı yerleri). */
export interface StokListesiGovdesi { StokKod: string; TarihTipi: number; IlkTarih: string; SonTarih: string; Sort: string; Size: string; Index: number }
export interface CariListesiGovdesi { FieldName: string; WhereStr: string; Sort: string; Size: string; Index: number }
export interface SqlVeriOkuGovdesi { SQLSorgu: string }
export interface GenelAmacliMaliyetGovdesi { StokKod: string; IlkTarih: string; SonTarih: string; Depolar: string }
/** e-Belge liste yöntemlerinde `Size` SAYI; sayfa alanları gövdenin ARDINA eklenir. */
export interface EBelgeSayfasi { Size: number; Index: number }
export interface GelenFaturalarGovdesi { IlkTarih: string; SonTarih: string; GIBFaturaNo: string; VKNo: string }
export interface EIrsaliyeListesiGovdesi { IlkTarih: string; SonTarih: string; EIrsaliyeTipi: number }
/** `EBelgeDurumSorgulamaV2` ve `EBelgeXMLV2` tek nesne tipini paylaşır. */
export interface EBelgeKimligi { EFaturaTipi: number; EBelgeTipi: number; UUID: string }
export interface EBelgeGovdesi { EBelge: EBelgeKimligi }
export interface EMukellefGovdesi { EMukellef: { VKN_TCKN: string } }
export interface GelenFaturaPdfGovdesi { UUID: string }
export interface FaturaPdfGovdesi { Fatura_Guid: string }

// ── İşlevler ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export const healthCheck = (secenek?: OkuyanSecenek): Promise<OkuyanYaniti> => cagir('HealthCheck', {}, secenek);

export const stokListesi = (g: StokListesiGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('StokListesiV2', { StokKod: g.StokKod, TarihTipi: g.TarihTipi, IlkTarih: g.IlkTarih, SonTarih: g.SonTarih, Sort: g.Sort, Size: g.Size, Index: g.Index }, secenek);

export const cariListesi = (g: CariListesiGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('CariListesiV2', { FieldName: g.FieldName, WhereStr: g.WhereStr, Sort: g.Sort, Size: g.Size, Index: g.Index }, secenek);

export const sqlVeriOku = (g: SqlVeriOkuGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('SqlVeriOkuV2', { SQLSorgu: g.SQLSorgu }, secenek);

export const genelAmacliMaliyetListesi = (g: GenelAmacliMaliyetGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('GenelAmacliMaliyetListesiV2', { StokKod: g.StokKod, IlkTarih: g.IlkTarih, SonTarih: g.SonTarih, Depolar: g.Depolar }, secenek);

export const gelenFaturalar = (g: GelenFaturalarGovdesi, s: EBelgeSayfasi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('GelenFaturalarV2', { IlkTarih: g.IlkTarih, SonTarih: g.SonTarih, GIBFaturaNo: g.GIBFaturaNo, VKNo: g.VKNo, Size: s.Size, Index: s.Index }, secenek);

export const eIrsaliyeListesi = (g: EIrsaliyeListesiGovdesi, s: EBelgeSayfasi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('EIrsaliyeListesiV2', { IlkTarih: g.IlkTarih, SonTarih: g.SonTarih, EIrsaliyeTipi: g.EIrsaliyeTipi, Size: s.Size, Index: s.Index }, secenek);

const eBelgeNesnesi = (g: EBelgeGovdesi): Record<string, unknown> =>
  ({ EBelge: { EFaturaTipi: g.EBelge.EFaturaTipi, EBelgeTipi: g.EBelge.EBelgeTipi, UUID: g.EBelge.UUID } });

export const eBelgeDurumSorgulama = (g: EBelgeGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('EBelgeDurumSorgulamaV2', eBelgeNesnesi(g), secenek);

export const eBelgeXml = (g: EBelgeGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('EBelgeXMLV2', eBelgeNesnesi(g), secenek);

export const eMukellefSorgulama = (g: EMukellefGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('EMukellefSorgulamaV2', { EMukellef: { VKN_TCKN: g.EMukellef.VKN_TCKN } }, secenek);

export const gelenFaturaPdf = (g: GelenFaturaPdfGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('GelenFaturaPdfV2', { UUID: g.UUID }, secenek);

export const faturaPdf = (g: FaturaPdfGovdesi, secenek?: OkuyanSecenek): Promise<OkuyanYaniti> =>
  cagir('FaturaPdfV2', { Fatura_Guid: g.Fatura_Guid }, secenek);
