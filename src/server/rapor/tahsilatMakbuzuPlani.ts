/**
 * tahsilatMakbuzuPlani.ts: verilmiş makbuzlar ile aynadaki tahsilatlar karşılaştırılır (saf; şartname «Tahsilat makbuzu» MK7,
 * 30.12.2026). Önizleme, «ver» ve gece AYNI planı kullanır; neyin uygulanacağı (elle / gece) çağıranındır (MK8).
 */
import { gunAnahtari } from '../../utils/zaman.js';
import { kimlikAnahtari, kodSirasi, metin } from './donemKarZarar.js';
import {
  kurusOku, makbuzCozumu, tahsilatSatiriMi,
  type Disarida, type MakbuzAdayi, type MakbuzGirdisi, type MakbuzKaynagi,
} from './tahsilatMakbuzuAdaylari.js';

type Belge = Readonly<Record<string, unknown>>;

export type IptalNedeni = 'kaynakSilindi' | 'kaynakDegisti' | 'duzeltmeVirmani' | 'adayDegil';
interface MakbuzKimligi { id: string; sira: number; no: string }
export interface Tasima extends MakbuzKimligi { neden: 'kaynakSilindi'; eskiKaynak: MakbuzKaynagi; kaynak: MakbuzKaynagi }
export interface Iptal extends MakbuzKimligi { neden: IptalNedeni }
export interface MakbuzPlani {
  tasinacak: Tasima[];
  iptalEdilecek: Iptal[];
  /** MK5 sırasıyla; aynı (cari, gün, kuruş) üçlüsünde geçerli bir makbuz var. */
  olasiYineleme: MakbuzAdayi[];
  /** MK5 sırasıyla. */
  yeni: MakbuzAdayi[];
  disarida: Disarida[];
}

const uclu = (cariKod: string, gun: string, kurus: number | null): string => JSON.stringify([cariKod, gun, kurus]);
const adayUclusu = (a: MakbuzAdayi): string => uclu(a.cariKod, a.tarih, kurusOku(a.tutar));
const makbuzUclusu = (m: Belge): string => uclu(metin(m.cariKod), metin(m.tarih), kurusOku(m.tutar));
const kaynagi = (m: Belge): MakbuzKaynagi => m.kaynak as MakbuzKaynagi;
const kimligi = (m: Belge): MakbuzKimligi => ({ id: metin(m.id), sira: Number(m.sira), no: metin(m.no) });

/** `makbuzlar`: `tahsilatMakbuzlari` belgeleri (`id` ile). `satisYok` ve `cariYok` verilmiş makbuzu ETKİLEMEZ. */
export function makbuzPlani(g: MakbuzGirdisi & { makbuzlar: readonly Belge[] }): MakbuzPlani {
  const { adaylar, disarida, duzeltilenler } = makbuzCozumu(g);
  const satirlar = new Map<string, Belge>();
  for (const h of g.satirlar) {
    if (h.companyId === g.cid) satirlar.set(kimlikAnahtari(h.cha_Guid), h);
  }

  /** 1. Kaynağını yitiren: `null` → kaynak yerinde. */
  const yitirmeNedeni = (m: Belge): IptalNedeni | null => {
    const guid = kimlikAnahtari(kaynagi(m).guid);
    const h = satirlar.get(guid);
    if (!h) return 'kaynakSilindi';
    if (uclu(metin(h.cha_kod), gunAnahtari(h.cha_tarihi) ?? '', kurusOku(h.cha_meblag)) !== makbuzUclusu(m)) return 'kaynakDegisti';
    if (duzeltilenler.has(guid)) return 'duzeltmeVirmani';
    return tahsilatSatiriMi(h) ? null : 'adayDegil';
  };

  const gecerli = g.makbuzlar
    .filter(m => m.companyId === g.cid && m.durum === 'gecerli')
    .sort((a, b) => Number(a.sira) - Number(b.sira) || kodSirasi(metin(a.id), metin(b.id)));
  const yitirilen: Array<{ m: Belge; neden: IptalNedeni }> = [];
  const duran: Belge[] = [];
  for (const m of gecerli) {
    const neden = yitirmeNedeni(m);
    if (neden) yitirilen.push({ m, neden }); else duran.push(m);
  }

  const bagli = new Set(duran.map(m => kimlikAnahtari(kaynagi(m).guid)));
  const numarasiz = adaylar.filter(a => !bagli.has(a.kaynak.guid));

  // 2. Taşıma (yalnız silinen kaynak) ve 3. iptal.
  const havuz = new Map<string, MakbuzAdayi[]>();
  for (const a of numarasiz) {
    const sira = havuz.get(adayUclusu(a));
    if (sira) sira.push(a); else havuz.set(adayUclusu(a), [a]);
  }
  const tasinacak: Tasima[] = [];
  const iptalEdilecek: Iptal[] = [];
  const tasinan = new Set<MakbuzAdayi>();
  for (const { m, neden } of yitirilen) {
    const yeniSatir = neden === 'kaynakSilindi' ? havuz.get(makbuzUclusu(m))?.shift() : undefined;
    if (!yeniSatir) { iptalEdilecek.push({ ...kimligi(m), neden }); continue; }
    tasinan.add(yeniSatir);
    tasinacak.push({ ...kimligi(m), neden: 'kaynakSilindi', eskiKaynak: kaynagi(m), kaynak: yeniSatir.kaynak });
  }

  // 4. Olası yineleme ve 5. yeni.
  const duranUcluler = new Set(duran.map(makbuzUclusu));
  const kalan = numarasiz.filter(a => !tasinan.has(a));
  return {
    tasinacak,
    iptalEdilecek,
    olasiYineleme: kalan.filter(a => duranUcluler.has(adayUclusu(a))),
    yeni: kalan.filter(a => !duranUcluler.has(adayUclusu(a))),
    disarida,
  };
}
