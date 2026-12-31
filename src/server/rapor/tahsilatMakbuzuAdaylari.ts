/**
 * tahsilatMakbuzuAdaylari.ts: hangi Mikro tahsilatı makbuz alır (saf çekirdek; şartname «Tahsilat makbuzu» MK1–MK5b, 30.12.2026).
 *
 * Kaynak yalnız `mikroCariHareketler`; yalnız çağıranın kiracısına ETİKETLİ satırlar (satış faturası, virman eşi ve düzeltme
 * alacağı da). Bilinmeyen tahmin edilmez: yöntem ya da banka okunamıyorsa boş kalır. Girdi değiştirilmez.
 */
import { evrakKodu, faturaEvrakiMi } from '../../lib/faturaEvrakKosulu.js';
import { bilinenSayi, kurusaYuvarla } from '../../utils/para.js';
import { gunAnahtari, zamanMs } from '../../utils/zaman.js';
import { kimlikAnahtari, kodSirasi, metin } from './donemKarZarar.js';

type Belge = Readonly<Record<string, unknown>>;

export interface MakbuzGirdisi {
  /** `mikroCariHareketler` belgeleri (ham `cha_*`). */
  satirlar: readonly Belge[];
  /** Cari adı ve vergi no kaynağı; `id` + `mikroCariKod`. */
  leadler: readonly Belge[];
  /** `bankAccounts` belgeleri. */
  bankalar: readonly Belge[];
  cid: string;
}

export type MakbuzYontemi = 'havale' | 'kart' | 'cek';
export interface MakbuzKaynagi { guid: string; evrakTipi: number; seri: string; sira: number | null }

export interface MakbuzAdayi {
  tarih: string;
  tutar: number;
  cariKod: string;
  cariAd: string;
  vergiNo: string;
  yontem: MakbuzYontemi | null;
  banka: string;
  odenenFirma: string;
  belgeNo: string;
  kaynak: MakbuzKaynagi;
}

export type DisaridaNedeni =
  | 'kimlikYok' | 'tutarYok' | 'gunYok' | 'doviz' | 'turTaninmiyor' | 'duzeltildi' | 'virmanEsiYok' | 'cariYok' | 'satisYok';

export interface Disarida {
  neden: DisaridaNedeni;
  cariKod: string;
  cariAd: string;
  tarih: string | null;
  tutar: number | null;
  evrakTipi: number | null;
  cinsi: number | null;
  /** Yalnız `duzeltildi`: düzelten virmanın (alacaklı) carisi. */
  virman?: { cariKod: string; cariAd: string };
}

export interface MakbuzAdaylari { adaylar: MakbuzAdayi[]; disarida: Disarida[] }
/** `duzeltilenler`: virmanla düzeltilen alacakların GUID'leri (küçük harf); plan, verilmiş makbuzu bununla sınar. */
export interface MakbuzCozumu extends MakbuzAdaylari { duzeltilenler: ReadonlySet<string> }

/** (evrak tipi, cinsi): gelen havale, kredi kartı, açılış dekontu, cari virman. */
const TAHSILAT_TURLERI: ReadonlySet<string> = new Set(['34/0', '1/19', '29/5', '57/5']);
/** Virmanın düzeltebildiği alacak türleri. */
const DUZELTILEBILIR: ReadonlySet<string> = new Set(['34/0', '1/19', '29/5']);

const sayi = (x: unknown): number | null => (bilinenSayi(x) ? Number(x) : null);
export const kurusOku = (x: unknown): number | null => (bilinenSayi(x) ? Math.round(kurusaYuvarla(Number(x)) * 100) : null);
const tur = (h: Belge): string => `${sayi(h.cha_evrak_tip)}/${sayi(h.cha_cinsi)}`;
/** Alan yoksa satır TL sayılır (`utils/muhasebe/faturaOdemeDurumu` ile aynı kural). */
const dovizli = (h: Belge): boolean => sayi(h.cha_d_cins) !== null && sayi(h.cha_d_cins) !== 0;
const cariAlacagi = (h: Belge): boolean => sayi(h.cha_cari_cins) === 0 && sayi(h.cha_tip) === 1;
/** Satırın türü ve dövizi makbuza uyuyor mu (MK1; MK7 «adayDegil»). */
export const tahsilatSatiriMi = (h: Belge): boolean => cariAlacagi(h) && TAHSILAT_TURLERI.has(tur(h)) && !dovizli(h);
/** Mal alışı (0/6) ve satış faturası ile gider faturası (0/8) tahsilat adayı da «tanınmayan tür» de değildir. */
const faturaSatiri = (h: Belge): boolean =>
  faturaEvrakiMi(h.cha_evrak_tip, h.cha_cinsi) || (evrakKodu(h.cha_evrak_tip) === 0 && evrakKodu(h.cha_cinsi) === 8);

interface SiraAnahtari { gun: string; seri: string; sira: number | null; guid: string }
/** MK5: gün, seri, sıra (sayısal; okunamayan sonda), GUID. */
function siraKiyasi(a: SiraAnahtari, b: SiraAnahtari): number {
  return kodSirasi(a.gun, b.gun) || kodSirasi(a.seri, b.seri)
    || Number(a.sira === null) - Number(b.sira === null) || (a.sira !== null && b.sira !== null ? a.sira - b.sira : 0)
    || kodSirasi(a.guid, b.guid);
}
const satirAnahtari = (h: Belge): SiraAnahtari => ({
  gun: gunAnahtari(h.cha_tarihi) ?? '', seri: metin(h.cha_evrakno_seri), sira: sayi(h.cha_evrakno_sira),
  guid: kimlikAnahtari(h.cha_Guid),
});
const satirSirasi = (a: Belge, b: Belge): number => siraKiyasi(satirAnahtari(a), satirAnahtari(b));
export const adaySirasi = (a: MakbuzAdayi, b: MakbuzAdayi): number =>
  siraKiyasi({ ...a.kaynak, gun: a.tarih }, { ...b.kaynak, gun: b.tarih });

/** MK4 (29/5): yalnız TAM sözcük; iki tür birden ya da hiçbiri → `null`. */
function aciklamaYontemi(aciklama: unknown): MakbuzYontemi | null {
  const sozcukler = new Set(metin(aciklama).toLocaleLowerCase('tr-TR').split(/[^\p{L}]+/u));
  const cek = sozcukler.has('çek');
  const havale = ['fast', 'hvl', 'havale', 'eft'].some(s => sozcukler.has(s));
  if (cek === havale) return null;
  return cek ? 'cek' : 'havale';
}

function yontemOku(h: Belge): MakbuzYontemi | null {
  const t = tur(h);
  if (t === '29/5') return aciklamaYontemi(h.cha_aciklama);
  if (sayi(h.cha_kasa_hizmet) !== 2) return null;
  return t === '34/0' ? 'havale' : t === '1/19' ? 'kart' : null;
}

/** Banka adı: karşı hesap banka (`cha_kasa_hizmet` 2) ve kodu kiracının TEK hesabıyla eşleşiyorsa; yoksa boş. */
function bankaOku(h: Belge, bankalar: readonly Belge[], cid: string): string {
  const kod = metin(h.cha_kasa_hizkod);
  if (!kod || sayi(h.cha_kasa_hizmet) !== 2) return '';
  const eslesen = bankalar.filter(b => b.companyId === cid && metin(b.mikroKod) === kod);
  return eslesen.length === 1 ? metin(eslesen[0].bankName) : '';
}

/** MK5b: cari kodu → ad ve vergi no. Birden çok lead'de `mikroSyncedAt` en yeni, eşitse kimlik sırası. */
function cariSozlugu(leadler: readonly Belge[], cid: string): (kod: string) => { ad: string; vergiNo: string } {
  const damga = (l: Belge): number => zamanMs(l.mikroSyncedAt) ?? -Infinity;
  const harita = new Map<string, Belge>();
  for (const l of leadler) {
    const kod = metin(l.mikroCariKod);
    if (!kod || (l.companyId && l.companyId !== cid)) continue;
    const onceki = harita.get(kod);
    if (!onceki || damga(l) > damga(onceki) || (damga(l) === damga(onceki) && kodSirasi(metin(l.id), metin(onceki.id)) < 0)) {
      harita.set(kod, l);
    }
  }
  return kod => {
    const l = harita.get(kod);
    const ad = l ? [metin(l.company) || metin(l.name), metin(l.unvan2)].filter(Boolean).join(' ') : '';
    return { ad: ad === kod ? '' : ad, vergiNo: l ? metin(l.taxId) || metin(l.taxNo) : '' };
  };
}

interface VirmanCifti { borc: Belge; alacak: Belge }
/** MK3: aynı (seri, sıra, gün) tip 57 evrağı tam bir borç + bir alacak ve eşit tutarsa çifttir. Anahtar: alacak satırı. */
function virmanCiftleri(satirlar: readonly Belge[]): Map<Belge, VirmanCifti> {
  const gruplar = new Map<string, Belge[]>();
  for (const h of satirlar) {
    const { gun, seri, sira } = satirAnahtari(h);
    if (sayi(h.cha_evrak_tip) !== 57 || !gun || sira === null) continue;
    const anahtar = JSON.stringify([seri, sira, gun]);
    const grup = gruplar.get(anahtar);
    if (grup) grup.push(h); else gruplar.set(anahtar, [h]);
  }
  const ciftler = new Map<Belge, VirmanCifti>();
  for (const grup of gruplar.values()) {
    const borc = grup.find(h => sayi(h.cha_tip) === 0);
    const alacak = grup.find(h => sayi(h.cha_tip) === 1);
    if (grup.length !== 2 || !borc || !alacak) continue;
    const tutar = kurusOku(alacak.cha_meblag);
    if (tutar !== null && tutar === kurusOku(borc.cha_meblag)) ciftler.set(alacak, { borc, alacak });
  }
  return ciftler;
}

/**
 * Düzeltme virmanı: borçlu caride aynı gün ve aynı tutarda bir tahsilat alacağı varsa. BİRE BİR eşlenir (virmanlar da alacaklar
 * da MK5 sırasıyla), ham satırlarda (yanlış carinin satış faturası olmasa da bulunur). Dönen: virman alacağı → düzelttiği alacak.
 */
function duzeltmeEslesmeleri(satirlar: readonly Belge[], ciftler: ReadonlyMap<Belge, VirmanCifti>): Map<Belge, Belge> {
  const anahtar = (kod: unknown, h: Belge): string => JSON.stringify([metin(kod), gunAnahtari(h.cha_tarihi), kurusOku(h.cha_meblag)]);
  const bekleyen = new Map<string, Belge[]>();
  for (const h of [...satirlar].sort(satirSirasi)) {
    if (!cariAlacagi(h) || !DUZELTILEBILIR.has(tur(h)) || dovizli(h) || !metin(h.cha_kod)) continue;
    const a = anahtar(h.cha_kod, h);
    const sira = bekleyen.get(a);
    if (sira) sira.push(h); else bekleyen.set(a, [h]);
  }
  const eslesme = new Map<Belge, Belge>();
  for (const { borc, alacak } of [...ciftler.values()].sort((x, y) => satirSirasi(x.alacak, y.alacak))) {
    if (dovizli(borc) || dovizli(alacak) || !metin(borc.cha_kod)) continue;
    const yanlis = bekleyen.get(anahtar(borc.cha_kod, borc))?.shift();
    if (yanlis) eslesme.set(alacak, yanlis);
  }
  return eslesme;
}

export function makbuzCozumu(g: MakbuzGirdisi): MakbuzCozumu {
  const satirlar = g.satirlar.filter(h => h.companyId === g.cid);
  const cari = cariSozlugu(g.leadler, g.cid);
  const satisliCariler = new Set(satirlar
    .filter(h => sayi(h.cha_cari_cins) === 0 && sayi(h.cha_evrak_tip) === 63).map(h => metin(h.cha_kod)));
  const ciftler = virmanCiftleri(satirlar);
  const eslesme = duzeltmeEslesmeleri(satirlar, ciftler);
  /** Düzeltilen alacak → düzelten virmanın carisi. */
  const duzelten = new Map<Belge, string>([...eslesme].map(([virman, yanlis]) => [yanlis, metin(virman.cha_kod)]));

  const adaylar: MakbuzAdayi[] = [];
  const disarida: Disarida[] = [];
  for (const h of satirlar) {
    if (!cariAlacagi(h) || faturaSatiri(h)) continue;
    const guid = kimlikAnahtari(h.cha_Guid), kurus = kurusOku(h.cha_meblag), tarih = gunAnahtari(h.cha_tarihi);
    const cariKod = metin(h.cha_kod);
    const { ad, vergiNo } = cari(cariKod);
    const birak = (neden: DisaridaNedeni, ek?: Pick<Disarida, 'virman'>): void => {
      disarida.push({
        neden, cariKod, cariAd: ad, tarih, tutar: kurus === null ? null : kurus / 100,
        evrakTipi: sayi(h.cha_evrak_tip), cinsi: sayi(h.cha_cinsi), ...ek,
      });
    };
    if (!guid) { birak('kimlikYok'); continue; }
    if (kurus === null || kurus <= 0) { birak('tutarYok'); continue; }
    if (tarih === null) { birak('gunYok'); continue; }
    if (dovizli(h)) { birak('doviz'); continue; }
    if (!TAHSILAT_TURLERI.has(tur(h))) { birak('turTaninmiyor'); continue; }
    const duzeltenKod = duzelten.get(h);
    if (duzeltenKod !== undefined) { birak('duzeltildi', { virman: { cariKod: duzeltenKod, cariAd: cari(duzeltenKod).ad } }); continue; }
    const virmanMi = sayi(h.cha_evrak_tip) === 57;
    const cift = ciftler.get(h);
    if (virmanMi && !cift) { birak('virmanEsiYok'); continue; }
    if (!cariKod || !ad) { birak('cariYok'); continue; }
    if (!satisliCariler.has(cariKod)) { birak('satisYok'); continue; }

    /** Düzeltme virmanı yöntemini ve bankasını düzelttiği alacaktan alır; ödenen firma yazılmaz. */
    const yanlis = eslesme.get(h);
    const odemeSatiri = yanlis ?? h;
    const borclu = !yanlis && cift && sayi(cift.borc.cha_cari_cins) === 0 ? cari(metin(cift.borc.cha_kod)).ad : '';
    adaylar.push({
      tarih, tutar: kurus / 100, cariKod, cariAd: ad, vergiNo,
      yontem: yontemOku(odemeSatiri), banka: bankaOku(odemeSatiri, g.bankalar, g.cid), odenenFirma: borclu,
      belgeNo: metin(h.cha_belge_no),
      kaynak: { guid, evrakTipi: Number(h.cha_evrak_tip), seri: metin(h.cha_evrakno_seri), sira: sayi(h.cha_evrakno_sira) },
    });
  }
  const duzeltilenler = new Set([...duzelten.keys()].map(h => kimlikAnahtari(h.cha_Guid)).filter(Boolean));
  return { adaylar: adaylar.sort(adaySirasi), disarida, duzeltilenler };
}

export function makbuzAdaylari(g: MakbuzGirdisi): MakbuzAdaylari {
  const { adaylar, disarida } = makbuzCozumu(g);
  return { adaylar, disarida };
}
