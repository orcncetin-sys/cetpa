// Gelir/Gider → «Karta göre brüt kâr» bölümü: başlık, özet, tablo, ayrıntı ve dışa aktarım. Türetim: utils/muhasebe/kartDokumu.
// Arama, sıralama, sayfa ve açık satırlar tablonun yerel durumudur; tablo yalnız veri varken çizilir, veri gidince sıfırlanır.
import { Fragment, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { formatInCurrency, type ExchangeRates } from '../../utils/currency';
import {
  birimDeger, brutKar, dokumBrutKari, evrakNo, gunYazisi, kartDokumuCsv, kartKatmanlariCsv, kartSatirGorunumu, satirlariSec,
  musteriDokumuCsv, musteriSatirGorunumu,
  type CsvTablosu, type KartDokumuDurumu, type KartDokumuProp, type KartGorunumu, type KartNotu, type MusteriAnahtari,
  type MusteriGorunumu, type Siralama, type SiralamaAnahtari,
} from '../../utils/muhasebe/kartDokumu';
import { exportCSV, type AccountingT } from './shared';
import { ac } from '../../i18n/accounting';
import type { EvrakAc, EvrakEki } from '../../utils/faturaEsle';
import type { FaturaAnahtari } from '../../lib/stokFiyat';
import { isaretRengi } from '../../utils/isaretRengi';

const SAYFA = 50;
const BASLIK_SINIFI = 'px-2 py-2 text-[10px] font-bold text-gray-500';

interface Bicim {
  k: AccountingT;
  para: (n: number) => string;
  sayi: (n: number) => string;
  yuzde: (n: number) => string;
}

const notMetni = (n: KartNotu, { k, para, sayi }: Bicim): string => {
  switch (n.kod) {
    case 'maliyetsizSatir': return k.kd_not_maliyetsiz(n.adet, para(n.tutar), sayi(n.miktar));
    case 'netiBilinmeyenSatir': return k.kz_neti_bilinmeyen_satir(n.adet);
    case 'maliyetsizSatisIadesi': return k.kz_maliyetsiz_iade(n.adet);
    case 'kapali': return k.kd_not_kapali;
  }
};

/** Hücre içinde düğmeli sıralama başlığı. */
function SiralamaBasligi<A extends string>({ anahtar, ad, siralama, sirala }: {
  anahtar: A; ad: string; siralama: Siralama<A> | null; sirala: (a: A) => void;
}) {
  const etkin = siralama?.anahtar === anahtar ? siralama : null;
  const metinSutunu = anahtar === 'kod' || anahtar === 'ad';
  return (
    <th aria-sort={etkin ? (etkin.azalan ? 'descending' : 'ascending') : undefined} className={`${BASLIK_SINIFI} ${metinSutunu ? 'text-left' : 'text-right'}`}>
      <button type="button" onClick={() => sirala(anahtar)} className={`font-bold hover:text-brand ${etkin ? 'text-brand' : ''}`}>
        {ad}{etkin && <span aria-hidden="true">{etkin.azalan ? ' ↓' : ' ↑'}</span>}
      </button>
    </th>
  );
}

/** Ayrıntıdaki küçük tablo; ilk `sol` sütun sola yaslı. */
function KucukTablo({ basliklar, sol, satirlar, kalan }: {
  basliklar: string[]; sol: number; satirlar: React.ReactNode[][]; kalan: string | null;
}) {
  const yasla = (i: number) => (i < sol ? 'text-left' : 'text-right');
  return (
    <table className="w-full text-xs">
      <thead><tr>{basliklar.map((b, i) => <th key={i} className={`${BASLIK_SINIFI} ${yasla(i)}`}>{b}</th>)}</tr></thead>
      <tbody>
        {satirlar.map((s, i) => (
          <tr key={i} className="border-t border-gray-100">{s.map((h, j) => <td key={j} className={`px-2 py-1 ${yasla(j)}`}>{h}</td>)}</tr>
        ))}
        {kalan !== null && <tr className="border-t border-gray-100"><td colSpan={basliklar.length} className="px-2 py-1 text-gray-500">{kalan}</td></tr>}
      </tbody>
    </table>
  );
}

/** Evrak / belge numarası: Fatura Detayı'nı açar. Evrak sırası boşsa ya da pencere bağlı değilse düz metin. */
function evrakDugmesi(metin: string, seri: string, sira: string, yon: FaturaAnahtari['yon'], ek: EvrakEki, onEvrakAc?: EvrakAc): React.ReactNode {
  if (!onEvrakAc || !sira) return metin;
  return <button type="button" onClick={() => onEvrakAc({ seri, sira, yon }, ek)} className="text-brand hover:underline font-medium">{metin}</button>;
}

function Ayrinti({ s, b, onEvrakAc }: { s: KartGorunumu; b: Bicim; onEvrakAc?: EvrakAc }) {
  const { k, para, sayi } = b;
  const { katmanlar, digerKatman, satislar, digerSatis } = s.kart;
  const miktar = (n: number) => (s.birim ? `${sayi(n)} ${s.birim}` : sayi(n));
  return (
    <div className="space-y-3">
      <div>
        <h5 className="text-xs font-semibold text-gray-700 mb-1">{k.kd_katmanlar}</h5>
        {katmanlar.length === 0 && !digerKatman ? <p className="text-xs text-gray-500">{k.kd_katman_yok}</p> : (
          <KucukTablo sol={4} basliklar={[k.kd_tarih, k.kd_evrak_no, k.kd_belge_no, k.kd_cari_kodu, k.kd_miktar, k.kd_birim_maliyet, k.kd_maliyet]}
            satirlar={katmanlar.map(x => {
              // Alış ve satış iadesi fatura evrakıdır (evrak tipi 3): yön «gelen».
              const no = (metin: string) => evrakDugmesi(metin, x.seri, x.sira, 'gelen', { tarih: x.tarih, cariKod: x.cariKod, belgeNo: x.belgeNo }, onEvrakAc);
              return [
                <>{gunYazisi(x.tarih)}{x.tur === 'iade' && <span className="ml-1 text-amber-600">{k.kd_iade_etiketi}</span>}</>,
                no(evrakNo(x.seri, x.sira) || '—'), x.belgeNo ? no(x.belgeNo) : '—', x.cariKod ?? '—', miktar(x.miktar),
                para(birimDeger(x.maliyet, x.miktar)), para(x.maliyet),
              ];
            })}
            kalan={digerKatman ? k.kd_diger_katman(digerKatman.adet, para(digerKatman.maliyet)) : null} />
        )}
      </div>
      {satislar.length > 0 && (
        <div>
          <h5 className="text-xs font-semibold text-gray-700 mb-1">{k.kd_satislar}</h5>
          <KucukTablo sol={2} basliklar={[k.kd_tarih, k.kd_evrak_no, k.kd_miktar, k.kd_satis_neti, k.kd_maliyet, k.kd_brut_kar, k.kd_birim_satis, k.kd_birim_maliyet]}
            satirlar={satislar.map(x => {
              const brut = brutKar(x.net, x.maliyet);
              return [
                gunYazisi(x.tarih), evrakDugmesi(evrakNo(x.seri, x.sira) || '—', x.seri, x.sira, 'giden', { tarih: x.tarih }, onEvrakAc), sayi(x.miktar), para(x.net), para(x.maliyet),
                <span className={isaretRengi(brut)}>{para(brut)}</span>, para(birimDeger(x.net, x.miktar)), para(birimDeger(x.maliyet, x.miktar)),
              ];
            })}
            kalan={digerSatis ? k.kd_diger_satis(digerSatis.adet, para(digerSatis.net), para(digerSatis.maliyet)) : null} />
        </div>
      )}
      <p className="text-[10px] text-gray-500">{k.kd_ayrinti_notu}</p>
    </div>
  );
}

function KartSatirlari({ s, b, acik, cevir, onEvrakAc }: { s: KartGorunumu; b: Bicim; acik: boolean; cevir: () => void; onEvrakAc?: EvrakAc }) {
  const { para, sayi, yuzde } = b;
  const sag = 'px-2 py-2 text-right whitespace-nowrap';
  return (
    <Fragment>
      <tr data-kart-satiri={s.kod} onClick={cevir} className="border-t border-gray-100 align-top cursor-pointer hover:bg-gray-50">
        <td className="px-2 py-2">
          {/* Satır da aynı işi yapar: tıklama ona ulaşmasın, yoksa durum iki kez çevrilir. */}
          <button type="button" aria-expanded={acik} onClick={e => { e.stopPropagation(); cevir(); }} className="flex items-center gap-1 font-semibold text-gray-800">
            <ChevronRight aria-hidden="true" className={`w-3 h-3 transition-transform ${acik ? 'rotate-90' : ''}`} />
            {s.kod}
          </button>
          {s.notlar.map(n => <p key={n.kod} className="text-[10px] text-amber-600">{notMetni(n, b)}</p>)}
        </td>
        <td className="px-2 py-2 text-gray-600">{s.ad || '—'}</td>
        <td className={sag}>{Number.isFinite(s.miktar) && s.birim ? `${sayi(s.miktar)} ${s.birim}` : sayi(s.miktar)}</td>
        <td className={sag}>{para(s.net)}</td>
        <td className={sag}>{para(s.maliyet)}</td>
        <td className={`${sag} font-semibold ${isaretRengi(s.brut)}`}>{para(s.brut)}</td>
        <td className={sag}>{yuzde(s.marj)}</td>
        <td className={sag}>{para(s.birimSatis)}</td>
        <td className={sag}>{para(s.birimMaliyet)}</td>
      </tr>
      {acik && <tr data-kart-ayrinti={s.kod} className="bg-gray-50"><td colSpan={9} className="px-4 py-3"><Ayrinti s={s} b={b} onEvrakAc={onEvrakAc} /></td></tr>}
    </Fragment>
  );
}

type Veri = Extract<KartDokumuDurumu, { tur: 'veri' }>;
interface TabloProps { veri: Veri; b: Bicim; paraBirimi: string; exchangeRates: ExchangeRates | undefined; donemAdi: string; onEvrakAc?: EvrakAc }

function Tablo({ veri, b, paraBirimi, exchangeRates, donemAdi, onEvrakAc }: TabloProps) {
  const { k, para } = b;
  const [arama, setArama] = useState('');
  const [siralama, setSiralama] = useState<Siralama | null>(null);
  const [gorunen, setGorunen] = useState(SAYFA);
  const [aciklar, setAciklar] = useState<ReadonlySet<string>>(new Set<string>());
  const secili = satirlariSec(veri.kartlar.map(kartSatirGorunumu), arama, siralama);
  /** Döngü: artan, azalan, sunucu sırası. */
  const sirala = (anahtar: SiralamaAnahtari) => {
    setSiralama(s => (s?.anahtar !== anahtar ? { anahtar, azalan: false } : s.azalan ? null : { anahtar, azalan: true }));
    setGorunen(SAYFA);
  };
  const cevir = (kod: string) => setAciklar(onceki => {
    const yeni = new Set(onceki);
    if (!yeni.delete(kod)) yeni.add(kod);
    return yeni;
  });
  const indir = (ad: string, t: CsvTablosu) => exportCSV(`${ad}-${donemAdi}.csv`, t.basliklar, t.satirlar);
  const birim = { birim: paraBirimi, kurlar: exchangeRates };
  const sutunlar: [SiralamaAnahtari, string][] = [
    ['kod', k.kd_stok_kodu], ['ad', k.kd_ad], ['miktar', k.kd_satis_miktari], ['net', k.kd_satis_neti], ['maliyet', k.kd_maliyet],
    ['brut', k.kd_brut_kar], ['marj', k.kd_marj], ['birimSatis', k.kd_birim_satis], ['birimMaliyet', k.kd_birim_maliyet],
  ];
  return (
    <div className="space-y-2">
      <p className="text-xs text-gray-600">{k.kd_ozet(veri.kartSayisi, para(dokumBrutKari(veri.donem)))}</p>
      {veri.kartlarKesildi && <p className="text-[10px] text-amber-600">{k.kd_kesik(veri.kartSayisi)}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={arama} placeholder={k.kd_ara} aria-label={k.kd_ara}
          onChange={e => { setArama(e.target.value); setGorunen(SAYFA); }} className="apple-input py-2 px-3 text-xs" />
        <button type="button" onClick={() => indir('kart-dokumu', kartDokumuCsv(secili, birim, k))} className="text-xs font-bold text-brand hover:underline">{k.kd_kartlar_csv}</button>
        <button type="button" onClick={() => indir('kart-katmanlari', kartKatmanlariCsv(secili, birim, k))} className="text-xs font-bold text-brand hover:underline">{k.kd_katmanlar_csv}</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr>{sutunlar.map(([anahtar, ad]) => <SiralamaBasligi key={anahtar} anahtar={anahtar} ad={ad} siralama={siralama} sirala={sirala} />)}</tr></thead>
          <tbody>
            {secili.slice(0, gorunen).map(s => <KartSatirlari key={s.kod} s={s} b={b} acik={aciklar.has(s.kod)} cevir={() => cevir(s.kod)} onEvrakAc={onEvrakAc} />)}
          </tbody>
        </table>
      </div>
      {secili.length > gorunen && (
        <button type="button" onClick={() => setGorunen(n => n + SAYFA)} className="text-xs font-bold text-brand hover:underline">
          {k.kd_daha_fazla(secili.length - gorunen)}
        </button>
      )}
    </div>
  );
}

/** «Müşteriye göre» tablosu: kart tablosuyla aynı arama, sıralama ve sayfa kuralı. */
function MusteriTablosu({ satirlar, b, paraBirimi, exchangeRates, donemAdi }: {
  satirlar: MusteriGorunumu[]; b: Bicim; paraBirimi: string; exchangeRates: ExchangeRates | undefined; donemAdi: string;
}) {
  const { k, para, sayi, yuzde } = b;
  const [arama, setArama] = useState('');
  const [siralama, setSiralama] = useState<Siralama<MusteriAnahtari> | null>(null);
  const [gorunen, setGorunen] = useState(SAYFA);
  const secili = satirlariSec(satirlar, arama, siralama);
  /** Döngü: artan, azalan, sunucu sırası. */
  const sirala = (anahtar: MusteriAnahtari) => {
    setSiralama(s => (s?.anahtar !== anahtar ? { anahtar, azalan: false } : s.azalan ? null : { anahtar, azalan: true }));
    setGorunen(SAYFA);
  };
  const indir = () => {
    const t = musteriDokumuCsv(secili, { birim: paraBirimi, kurlar: exchangeRates }, k);
    exportCSV(`musteri-dokumu-${donemAdi}.csv`, t.basliklar, t.satirlar);
  };
  const sutunlar: [MusteriAnahtari, string][] = [
    ['ad', k.kd_musteri], ['fatura', k.kd_fatura], ['net', k.kd_satis_neti], ['maliyet', k.kd_maliyet], ['brut', k.kd_brut_kar], ['marj', k.kd_marj],
  ];
  const sag = 'px-2 py-2 text-right whitespace-nowrap';
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input type="search" value={arama} placeholder={k.kd_ara} aria-label={k.kd_ara}
          onChange={e => { setArama(e.target.value); setGorunen(SAYFA); }} className="apple-input py-2 px-3 text-xs" />
        <button type="button" onClick={indir} className="text-xs font-bold text-brand hover:underline">{k.kd_musteriler_csv}</button>
      </div>
      <div className="overflow-x-auto">
        <table data-musteri-tablosu className="w-full text-xs">
          <thead><tr>{sutunlar.map(([anahtar, ad]) => <SiralamaBasligi key={anahtar} anahtar={anahtar} ad={ad} siralama={siralama} sirala={sirala} />)}</tr></thead>
          <tbody>
            {secili.slice(0, gorunen).map(s => (
              <tr key={s.kod} data-musteri-satiri={s.kod} className="border-t border-gray-100 align-top">
                <td className="px-2 py-2">
                  <p className="font-semibold text-gray-800">{s.aramaMetni}</p>
                  {s.kod && <p className="text-[10px] text-gray-500">{s.kod}</p>}
                  {s.musteri.maliyetsizSatir > 0 && <p className="text-[10px] text-amber-600">{k.kd_not_maliyetsiz_tutar(s.musteri.maliyetsizSatir, para(s.musteri.maliyetsizSatisNeti))}</p>}
                  {s.musteri.netiBilinmeyenSatir > 0 && <p className="text-[10px] text-amber-600">{k.kz_neti_bilinmeyen_satir(s.musteri.netiBilinmeyenSatir)}</p>}
                  {s.musteri.maliyetsizSatisIadesi > 0 && <p className="text-[10px] text-amber-600">{k.kz_maliyetsiz_iade(s.musteri.maliyetsizSatisIadesi)}</p>}
                </td>
                <td className={sag}>{sayi(s.fatura)}</td>
                <td className={sag}>{para(s.net)}</td>
                <td className={sag}>{para(s.maliyet)}</td>
                <td className={`${sag} font-semibold ${isaretRengi(s.brut)}`}>{para(s.brut)}</td>
                <td className={sag}>{yuzde(s.marj)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {secili.length > gorunen && (
        <button type="button" onClick={() => setGorunen(n => n + SAYFA)} className="text-xs font-bold text-brand hover:underline">
          {k.kd_daha_fazla(secili.length - gorunen)}
        </button>
      )}
    </div>
  );
}

interface KartDokumuBolumuProps {
  dokum: KartDokumuProp;
  currentLanguage: string;
  paraBirimi: string;
  exchangeRates: ExchangeRates | undefined;
  /** CSV dosya adlarının dönem parçası. */
  donemAdi: string;
  /** Ayrıntıdaki evrak / belge numaralarından fatura penceresi. Verilmezse numaralar düz metin. */
  onEvrakAc?: EvrakAc;
  /** Cari kodu → ad («Müşteriye göre»). Kod haritada yoksa kod yazılır. */
  cariAdMap?: ReadonlyMap<string, string>;
}

export default function KartDokumuBolumu({ dokum, currentLanguage, paraBirimi, exchangeRates, donemAdi, onEvrakAc, cariAdMap }: KartDokumuBolumuProps) {
  const [gorunum, setGorunum] = useState<'kart' | 'musteri'>('kart');
  const k = ac(currentLanguage);
  const yerel = currentLanguage === 'en' ? 'en-US' : 'tr-TR';
  const b: Bicim = {
    k,
    para: n => formatInCurrency(n, paraBirimi, exchangeRates),
    sayi: n => (Number.isFinite(n) ? n.toLocaleString(yerel, { maximumFractionDigits: 4 }) : '—'),
    yuzde: n => (Number.isFinite(n) ? n.toLocaleString(yerel, { minimumFractionDigits: 1, maximumFractionDigits: 1 }) : '—'),
  };
  const { acik, durum } = dokum;
  const mesaj = (m: string) => <p className="text-xs text-gray-500">{m}</p>;
  // Eski sunucu yanıtında `musteriler` yoktur: düğmesi de yoktur, kart görünümü kalır.
  const musteriler = durum.tur === 'veri' ? durum.musteriler : undefined;
  const musteriGorunumu = gorunum === 'musteri' && musteriler !== undefined;
  const gorunumDugmesi = (deger: 'kart' | 'musteri', ad: string) => {
    const secili = (deger === 'musteri') === musteriGorunumu;
    return (
      <button type="button" aria-pressed={secili} onClick={() => setGorunum(deger)}
        className={`px-3 py-1.5 rounded-lg text-xs font-bold ${secili ? 'bg-brand text-white' : 'text-gray-500 hover:bg-gray-100'}`}>{ad}</button>
    );
  };
  return (
    <div data-kart-dokumu className="apple-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h3 className="font-semibold text-gray-800 text-sm">{k.kd_baslik}</h3>
        <button type="button" onClick={() => dokum.degistir(!acik)} className="text-xs font-bold text-brand hover:underline">{acik ? k.kd_gizle : k.kd_goster}</button>
      </div>
      {acik && musteriler !== undefined && (
        <div className="flex gap-1">
          {gorunumDugmesi('kart', k.kd_karta_gore)}
          {gorunumDugmesi('musteri', k.kd_musteriye_gore)}
        </div>
      )}
      {acik && (
        durum.tur === 'yukleniyor' ? mesaj(k.kd_yukleniyor)
          : durum.tur === 'hata' ? mesaj(k.kd_alinamadi)
          : durum.kartSayisi === 0 ? mesaj(k.kd_bos)
          : musteriGorunumu ? (
            <MusteriTablosu satirlar={musteriler.map(m => musteriSatirGorunumu(m, cariAdMap, k.kd_musterisiz))} b={b}
              paraBirimi={paraBirimi} exchangeRates={exchangeRates} donemAdi={donemAdi} />
          ) : <Tablo veri={durum} b={b} paraBirimi={paraBirimi} exchangeRates={exchangeRates} donemAdi={donemAdi} onEvrakAc={onEvrakAc} />
      )}
    </div>
  );
}
