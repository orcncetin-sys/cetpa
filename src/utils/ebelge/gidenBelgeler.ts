/**
 * gidenBelgeler.ts — e-Belge Merkezi'nin GİDEN e-Fatura / e-Arşiv satırları, Mikro fatura aynasından TÜRETİLİR (şartname «e-belge
 * gece» EG11, 08.12.2026). Kopya YAZILMAZ: kaynak `useMikroFaturalar` kancasının çıktısıdır (her gece çekilen `mikroFaturalar`).
 *
 * NEDEN VAR — «Giden» çekme düğmesi `EBELGE_EVRAK_HAREKETLERI` tablosunu okuyordu; o tablo giden belge listesi değil, e-belgenin
 * ödeme / sevk ek bilgisidir (canlıda 40 satır) ve süzgeç hiç satır döndürmüyordu: e-Belge Merkezi canlıda BOŞTU. Giden belgenin
 * gerçek kaynağı fatura başlıklarıdır; onlar zaten her gece aynalanıyor ve GİB durumu gece taramasıyla işleniyor.
 *
 * KURALLAR:
 *   • Alınan: giden ∧ faturasız DEĞİL (K3: seri Q e-belge değildir) ∧ geçerli GİB numarası (UUID) ∧ türü bilinen (0 e-Fatura, 1 e-Arşiv).
 *   • TÜR: önce GİB'in yanıt verdiği tip (`gibBelgeTipi`), yoksa Mikro'nun işlem türü (`ebelgeTuru`). İkisi çelişebilir (ölçüm
 *     08.12.2026: evrak 474 Mikro'da e-Arşiv işaretli, GİB'de e-Fatura); çelişkide GİB'in dediği geçerlidir. Kural TEK yardımcıda
 *     (`utils/muhasebe/ebelgeTuru.gecerliEbelgeTuru`); Muhasebe → Faturalar süzgeci ve tür çipi de onu okur (EK7).
 *   • UUID ham alınmaz: kırpılır, süslü parantez soyulur; GUID biçimli ve sıfır-olmayan değilse fatura UUID'siz sayılır.
 *   • İptal edilen ve alıcının reddettiği fatura kancada düşer: buraya hiç GELMEZ (kullanıcı 25.09.2026: yalnız İptal & İade listesinde).
 *   • DURUM SABİT DEĞİLDİR: UUID + tür, belgenin GİB'e gittiğini KANITLAMAZ (ölçüm 17.10.2026: ikisi de dolu, GİB «bulunamadı»).
 *     «Gönderildi» YALNIZ ölçülmüş olumlu belge kodlarında (`lib/gibDurum.GIB_ULASTI_KODLARI`: 1002, 2001, 1006; EK5). Listede olmayan
 *     kod → «GİB durumu bilinmiyor» (nötr), altında GİB'in metni AYNEN; kod yoksa «GİB durumu bilinmiyor», metin yok.
 *   • Aynı UUID `eBelgeler`'de de varsa türetilmiş satır üretilmez (çift satır olmaz).
 *   • Aynı UUID'yi taşıyan iki başlık TEK satırdır, tutar başlıkların toplamıdır (EK8; biri bilinmiyorsa toplam bilinmiyor = NaN).
 *     Satırın öteki alanları (numara, durum, `faturaGuid`) İLK başlıktan gelir.
 *   • PDF `Fatura_Guid` ile istenir (`faturaGuid`); sunucu `uuid`'yi GELEN belge yöntemine çevirdiği için PDF isteğinde uuid GEÇİRİLMEZ.
 */
import type { MikroFatura } from '../../hooks/useMikroFaturalar';
import { ettnGecerli, guidAnahtari, guidBicimli } from '../../lib/ettn';
import { GIB_ULASTI_KODLARI } from '../../lib/gibDurum';
import { gecerliEbelgeTuru } from '../muhasebe/ebelgeTuru';

/** Türetilmiş satırın durumu, GİB kodu yokken ya da kod ölçülmüş olumlu kodlardan biri değilken. e-Belge Merkezi tanımadığı durumu nötr gri rozetle basar. */
export const GIB_DURUMU_BILINMIYOR = 'GİB durumu bilinmiyor';

export interface GidenEBelge {
  id: string;
  belgeNo: string;
  alici: string;
  vergiNo: string;
  /** Fatura toplamı; NaN = bilinmiyor (`paraYaz` «—» basar). */
  tutar: number;
  belgeDate: string;
  tur: 'e-fatura' | 'e-arsiv';
  durum: string;
  notes: string;
  kaynak: 'mikro';
  yon: 'giden';
  /** Süslü parantezi soyulmuş GİB numarası. */
  uuid: string;
  /** `<kod> — <açıklama>`; GİB kodu yoksa alan yok. */
  gibDurumu?: string;
  /** Mikro fatura kimliği (PDF `Fatura_Guid`); GUID biçimli değilse alan yok ve PDF düğmesi çizilmez. */
  faturaGuid?: string;
  /** Ayırt edici: bu satır `eBelgeler` belgesi DEĞİL (silinemez, sırası elle belge numarasını etkilemez). */
  turetilmis: true;
}

export interface GidenEBelgeSonucu {
  belgeler: GidenEBelge[];
  /** Geçerli UUID'si olup e-belge türü okunamayan giden fatura sayısı. */
  turuOkunamayan: number;
  /** Geçerli GİB numarası olmayan (faturasız olmayan) giden fatura sayısı. */
  uuidsiz: number;
}

const soy = (v: unknown): string => String(v ?? '').trim().replace(/^\{|\}$/g, '');

export function gidenEBelgeler(
  faturalar: readonly MikroFatura[],
  cariAdi: ReadonlyMap<string, string>,
  /** `eBelgeler` belgelerinin UUID anahtarları (`guidAnahtari` ile). */
  mevcutUuidler: ReadonlySet<string>,
): GidenEBelgeSonucu {
  const belgeler: GidenEBelge[] = [];
  /** UUID anahtarı → o UUID için üretilmiş satır (aynı UUID'li ikinci başlık yeni satır açmaz, tutarı buna eklenir). */
  const uuidSatiri = new Map<string, GidenEBelge>();
  let turuOkunamayan = 0, uuidsiz = 0;
  for (const f of faturalar) {
    if (f.yon !== 'giden' || f.faturasiz === true) continue;
    const ettn = soy(f.uuid);
    if (!guidBicimli(ettn) || !ettnGecerli(ettn)) { uuidsiz++; continue; }
    const gecerli = gecerliEbelgeTuru(f);
    const tur = gecerli === 0 || gecerli === 1 ? gecerli : null;
    if (tur === null) { turuOkunamayan++; continue; }
    const anahtar = guidAnahtari(ettn);
    if (mevcutUuidler.has(anahtar)) continue;
    const onceki = uuidSatiri.get(anahtar);
    if (onceki) { onceki.tutar += f.tutar; continue; }   // NaN (bilinmiyor) toplamı da NaN yapar: sahte toplam yok
    const faturaGuid = soy(f.id);
    const kod = f.gibBelgeKodu;
    const satir: GidenEBelge = {
      id: `mf:${f.id}`,
      belgeNo: f.faturaNo,
      alici: cariAdi.get(f.cariKod) || f.cariKod || '—',
      vergiNo: '',
      tutar: f.tutar,
      belgeDate: f.tarih,
      tur: tur === 0 ? 'e-fatura' : 'e-arsiv',
      durum: kod && GIB_ULASTI_KODLARI.has(kod) ? 'Gönderildi' : GIB_DURUMU_BILINMIYOR,
      notes: '',
      kaynak: 'mikro',
      yon: 'giden',
      uuid: ettn,
      ...(kod ? { gibDurumu: f.gibBelgeAciklama ? `${kod} — ${f.gibBelgeAciklama}` : kod } : {}),
      ...(guidBicimli(faturaGuid) ? { faturaGuid } : {}),
      turetilmis: true,
    };
    belgeler.push(satir);
    uuidSatiri.set(anahtar, satir);
  }
  return { belgeler, turuOkunamayan, uuidsiz };
}
