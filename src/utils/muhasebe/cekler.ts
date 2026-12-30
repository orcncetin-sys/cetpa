/**
 * cekler.ts — Çekler sekmesinin saf yardımcıları: tek form tipi, etiketler, form ↔ kayıt, kayıt gövdesi, CSV satırı.
 * Form nesnesi elle KURULMAZ: `bosCekFormu` ya da `kayittanForma` verir.
 */
import { format } from 'date-fns';
import { alanMetni } from '../eksikAlan';
import type { AccountingT } from '../../i18n/accounting';
import type { Check } from '../../types';

export type CekTuru = Check['type'];
export type CekDurumu = Check['status'];
export type BelgeTuru = NonNullable<Check['belgeTuru']>;

/** Bütün alanlar zorunlu; boş metin `''`. Bilinmeyen tür / durum `''`: kullanıcı seçmedikçe kayda yazılmaz. */
export interface CekFormu {
  checkNo: string;
  bankName: string;
  amount: number | '';
  dueDate: string;
  drawer: string;
  type: CekTuru | '';
  status: CekDurumu | '';
  belgeTuru: BelgeTuru;
  alinanKisi: string;
  not: string;
  ciroEdilen: string;
  ciroTarihi: string;
  /** Listeden seçilen carinin Mikro kodu; kodsuz cari / eski serbest ad → `''`. */
  alinanKisiCariKod: string;
  ciroEdilenCariKod: string;
}

/** `addDoc` / `updateDoc` gövdesi (zaman damgası çağıranda eklenir). Konmayan anahtar kayıttaki değeri korur. */
export interface CekKayitGovdesi {
  checkNo: string;
  bankName: string;
  amount: number | '';
  dueDate: string;
  drawer: string;
  belgeTuru: BelgeTuru;
  type?: CekTuru;
  status?: CekDurumu;
  alinanKisi?: string | null;
  not?: string | null;
  ciroEdilen?: string | null;
  ciroTarihi?: string | null;
  alinanKisiCariKod?: string | null;
  ciroEdilenCariKod?: string | null;
}

const ALINAN_DURUMLARI: readonly CekDurumu[] = ['Aktif', 'Bankada', 'Ciro Edildi', 'Tahsil Edildi', 'İade'];
const VERILEN_DURUMLARI: readonly CekDurumu[] = ['Aktif', 'Tahsil Edildi', 'İade'];

/** Türün durum kümesi; bilinmeyen / eksik tür «Alınan» kümesini kullanır. */
export const durumSecenekleri = (type: unknown): readonly CekDurumu[] =>
  type === 'Verilen' ? VERILEN_DURUMLARI : ALINAN_DURUMLARI;

/** Saklı durum türün kümesindeyse kendisi; değilse `''` (bilinmiyor). */
export const bilinenDurum = (type: unknown, status: unknown): CekDurumu | '' =>
  durumSecenekleri(type).find(d => d === status) ?? '';

/** Ekran etiketi; bilinmeyen durum «—». */
export function cekDurumEtiketi(t: AccountingT, type: unknown, status: unknown): string {
  const verilen = type === 'Verilen';
  switch (bilinenDurum(type, status)) {
    case 'Aktif': return verilen ? t.cek_durum_acik : t.cek_durum_elde;
    case 'Bankada': return t.cek_durum_bankada;
    case 'Ciro Edildi': return t.cek_durum_ciro;
    case 'Tahsil Edildi': return verilen ? t.cek_durum_odendi : t.cek_durum_tahsil;
    case 'İade': return t.cek_durum_iade;
    case '': return '—';
  }
}

/** Alanı olmayan (ya da yabancı değerli) kayıt çek sayılır. */
const belgeTuruCoz = (v: unknown): BelgeTuru => (v === 'senet' ? 'senet' : 'cek');

export const belgeTuruEtiketi = (t: AccountingT, belgeTuru: unknown): string =>
  belgeTuruCoz(belgeTuru) === 'senet' ? t.cek_belge_senet : t.cek_belge_cek;

export function bosCekFormu(simdi: Date = new Date()): CekFormu {
  return {
    checkNo: '', bankName: '', amount: 0, dueDate: format(simdi, 'yyyy-MM-dd'), drawer: '', type: 'Alınan', status: 'Aktif',
    belgeTuru: 'cek', alinanKisi: '', not: '', ciroEdilen: '', ciroTarihi: '',
    alinanKisiCariKod: '', ciroEdilenCariKod: '',
  };
}

/** Eksik / `null` alan boş gelir. Tutar sonlu sayı değilse BOŞ kalır: kayıt tutar iletisiyle durur. */
export function kayittanForma(c: Partial<Check>): CekFormu {
  const type: CekTuru | '' = c.type === 'Alınan' || c.type === 'Verilen' ? c.type : '';
  return {
    checkNo: alanMetni(c.checkNo),
    bankName: alanMetni(c.bankName),
    amount: typeof c.amount === 'number' && Number.isFinite(c.amount) ? c.amount : '',
    dueDate: alanMetni(c.dueDate),
    drawer: alanMetni(c.drawer),
    type,
    status: bilinenDurum(type, c.status),
    belgeTuru: belgeTuruCoz(c.belgeTuru),
    alinanKisi: alanMetni(c.alinanKisi),
    not: alanMetni(c.not),
    ciroEdilen: alanMetni(c.ciroEdilen),
    ciroTarihi: alanMetni(c.ciroTarihi),
    alinanKisiCariKod: alanMetni(c.alinanKisiCariKod),
    ciroEdilenCariKod: alanMetni(c.ciroEdilenCariKod),
  };
}

/** Formda tür değişimi: «Verilen»de olmayan durum (Bankada / Ciro Edildi) «Aktif»e döner; bilinmeyen durum bilinmeyen kalır. */
export function turDegistir(form: CekFormu, type: CekTuru): CekFormu {
  const status = form.status === '' || durumSecenekleri(type).includes(form.status) ? form.status : 'Aktif';
  return { ...form, type, status };
}

/**
 * Kayıt gövdesi. Mevcut yedi alan formdaki gibi yazılır (bilinmeyen tür / durum hariç); `belgeTuru` hep yazılır.
 * Yeni metin alanları kırpılır; boşsa YENİ kayıtta konmaz, DÜZENLEMEDE açık `null` yazılır (güncelleme birleştirir,
 * alan ancak böyle silinir). Ciro alanları yalnız «Ciro Edildi» iken kullanılır; durum bilinmiyorsa dokunulmaz.
 */
export function cekKayitGovdesi(form: CekFormu, duzenleme: boolean): CekKayitGovdesi {
  const govde: CekKayitGovdesi = {
    checkNo: form.checkNo, bankName: form.bankName, amount: form.amount, dueDate: form.dueDate, drawer: form.drawer,
    belgeTuru: form.belgeTuru,
  };
  if (form.type) govde.type = form.type;
  if (form.status) govde.status = form.status;

  type MetinAlani = 'alinanKisi' | 'alinanKisiCariKod' | 'not' | 'ciroEdilen' | 'ciroEdilenCariKod' | 'ciroTarihi';
  const metinYaz = (alan: MetinAlani, deger: string) => {
    const dolu = deger.trim();
    if (dolu) govde[alan] = dolu;
    else if (duzenleme) govde[alan] = null;
  };
  metinYaz('alinanKisi', form.alinanKisi);
  metinYaz('alinanKisiCariKod', form.alinanKisiCariKod);
  metinYaz('not', form.not);
  if (form.status) {
    const ciro = form.status === 'Ciro Edildi';
    metinYaz('ciroEdilen', ciro ? form.ciroEdilen : '');
    metinYaz('ciroEdilenCariKod', ciro ? form.ciroEdilenCariKod : '');
    metinYaz('ciroTarihi', ciro ? form.ciroTarihi : '');
  }
  return govde;
}

/**
 * CSV satırı: eski altı sütun (çek no, banka, tutar, vade, lehtar / borçlu, tür), ardından belge türü, durum,
 * kimden, ciro edilen, ciro tarihi, not. Eksik / `null` değer BOŞ hücredir (`exportCSV` `String(c)` basar).
 */
export function cekCsvSatiri(t: AccountingT, c: Check): (string | number)[] {
  return [
    alanMetni(c.checkNo),
    alanMetni(c.bankName),
    Number.isFinite(c.amount) ? c.amount : '',
    alanMetni(c.dueDate),
    alanMetni(c.drawer),
    alanMetni(c.type),
    belgeTuruEtiketi(t, c.belgeTuru),
    bilinenDurum(c.type, c.status) ? cekDurumEtiketi(t, c.type, c.status) : '',
    alanMetni(c.alinanKisi),
    alanMetni(c.ciroEdilen),
    alanMetni(c.ciroTarihi),
    alanMetni(c.not),
  ];
}
