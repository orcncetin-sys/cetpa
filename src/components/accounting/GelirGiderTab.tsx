import { motion } from 'motion/react';
import { TrendingUp, TrendingDown } from 'lucide-react';
import { formatInCurrency, paraYaz } from '../../utils/currency';
import { ekranTutari, sayiSirala } from '../../utils/para';
import { cubukYuzdesi } from '../../utils/muhasebe/gelirGider';
import { gunBasi } from '../../utils/zaman';
import type { DonemKari, GiderSatiri, Neden } from '../../utils/muhasebe/donemKari';
import { formatTRY, type AccountingT } from './shared';
import { dokumDonemAdi, type KartDokumuProp } from '../../utils/muhasebe/kartDokumu';
import KartDokumuBolumu from './KartDokumuBolumu';
import { isaretRengi } from '../../utils/isaretRengi';
import type { EvrakAc } from '../../utils/faturaEsle';
import { oc } from '../../i18n/ortak';
import { ac } from '../../i18n/accounting';

/**
 * Kur ETİKETİ ("1 USD = ₺41,20"). Kur yoksa RAKAM BASMAZ.
 *
 * ESKİDEN: `(exchangeRates.USD || 0).toLocaleString(...)` — dış koşul yalnız
 * `exchangeRates` nesnesinin varlığına bakıyordu, o nesnede USD/EUR anahtarı
 * eksik ya da 0 olduğunda etiket "1 USD = ₺0,00" yazıyordu. Sıfır bir kur
 * değil, "veri yok" demek; onu rakam olarak basmak sahte kesinlik.
 */
const kurEtiketi = (
  currency: 'USD' | 'EUR',
  exchangeRates: Record<string, number> | undefined,
  currentLanguage: string,
): string => {
  const kur = exchangeRates?.[currency];
  // `Number.isFinite`, global `isFinite` DEĞİL (CLAUDE.md): global sürüm null/'''i 0'a zorlar.
  if (!kur || !Number.isFinite(kur) || kur <= 0) {
    return oc(currentLanguage).kur_bekleniyor;
  }
  return `1 ${currency} = ${paraYaz(kur)}`;
};

/** Neden satırının metni; koşul ve sıra `donemKari`'dedir. */
const nedenMetni = (n: Neden, k: AccountingT, para: (x: number) => string): string => {
  const adet = n.adet ?? NaN;
  const tutar = para(n.tutar ?? NaN);
  switch (n.kod) {
    case 'maliyetsizSatir': return k.kz_maliyetsiz_satir(adet);
    case 'netiBilinmeyenSatir': return k.kz_neti_bilinmeyen_satir(adet);
    case 'maliyetsizSatisIadesi': return k.kz_maliyetsiz_iade(adet);
    case 'okunamayanSatir': return k.kz_okunamayan_satir(adet);
    case 'tarihsizMasraf': return k.kz_tarihsiz_masraf(adet);
    case 'stokAynasiBos': return k.kz_stok_aynasi_bos;
    case 'cariAynasiBos': return k.kz_cari_aynasi_bos;
    case 'gelirKaydiYok': return k.kz_gelir_kaydi_yok;
    case 'stokCikisiYok': return k.kz_stok_cikisi_yok;
    case 'cariDisiMasraf': return k.kz_cari_disi_masraf(adet, tutar);
    case 'gecersizAralik': return k.kz_gecersiz_aralik;
    case 'dogrulanamayanMasraf': return k.kz_dogrulanamayan_masraf(adet);
    case 'stokluMasraf': return k.kz_stoklu_masraf(adet, tutar);
    case 'tutarsizKayit': return k.net_hesaplanamadi_tutarsiz_kayit_var;
    case 'alinamadi': return k.kz_alinamadi;
  }
};
const giderSatiriAdi = (s: GiderSatiri, k: AccountingT): string =>
  s.etiket === 'hizmet' ? k.kz_hizmet(s.kod) : s.etiket === 'masraf' ? k.kz_masraf(s.kod) : k.kz_diger(s.kod);

type DrillDown = { title: string; rows: { label: string; value: string; sub?: string; badge?: string; badgeColor?: string }[]; total?: string };
type MonthlyDatum = { month: string; gelir: number; gider: number };

interface GelirGiderTabProps {
  t: AccountingT;
  currentLanguage: string;
  MONTHS: string[];
  gelirMonth: number;
  setGelirMonth: (v: number) => void;
  gelirYear: number;
  setGelirYear: (v: number) => void;
  gelirDateFrom: string;
  setGelirDateFrom: (v: string) => void;
  gelirDateTo: string;
  setGelirDateTo: (v: string) => void;
  gelirUseRange: boolean;
  setGelirUseRange: (v: boolean) => void;
  gelirCurrency: 'TRY' | 'USD' | 'EUR';
  setGelirCurrency: (c: 'TRY' | 'USD' | 'EUR') => void;
  exchangeRates: Record<string, number> | undefined;
  setDrillDown: (d: DrillDown | null) => void;
  gelirBreakdown: Record<string, number>;
  giderBreakdown: Record<string, number>;
  toplamGelir: number;
  toplamGider: number;
  netKar: number;
  monthlyData: MonthlyDatum[];
  maxChartVal: number;
  /** Tutarı bilinmeyen (toplama girmeyen) gelir / gider kaydı adedi — KPI altı not. */
  gelirTutarsiz: number;
  giderTutarsiz: number;
  /** Tarihi çözülemeyen kayıt adedi — hiçbir döneme dahil edilmedi. */
  tarihsiz: number;
  /** Seçili dönemde 600 (Mikro) gelirinden DIŞLANAN faturasız (Q) satışın notu (utils/muhasebe/faturasizDisi); yoksa null. */
  faturasizNotu: string | null;
  /** Maliyet, Brüt Kâr, birleşik gider ve Net (utils/muhasebe/donemKari). Verilmezse sekme üç kartla çizilir. */
  kar?: DonemKari;
  /** Karta göre brüt kâr dökümü. Verilmezse bölüm çizilmez. */
  dokum?: KartDokumuProp;
  /** Döküm ayrıntısındaki evrak numarasından fatura penceresi. */
  onEvrakAc?: EvrakAc;
}

export default function GelirGiderTab({
  t, currentLanguage, MONTHS, gelirMonth, setGelirMonth, gelirYear, setGelirYear,
  gelirDateFrom, setGelirDateFrom, gelirDateTo, setGelirDateTo, gelirUseRange, setGelirUseRange,
  gelirCurrency, setGelirCurrency, exchangeRates, setDrillDown,
  gelirBreakdown, giderBreakdown, toplamGelir, toplamGider, netKar, monthlyData, maxChartVal,
  gelirTutarsiz, giderTutarsiz, tarihsiz, faturasizNotu, kar, dokum, onEvrakAc,
}: GelirGiderTabProps) {
  const k = ac(currentLanguage);
  const para = (n: number): string => formatInCurrency(n, gelirCurrency, exchangeRates);
  /** Sunucuya bağlı kartın metni: yüklenirken «…». */
  const bagli = (n: number): string => (kar?.durum === 'yukleniyor' ? '…' : para(n));
  const giderDegeri = kar ? kar.gider : toplamGider;
  const netDegeri = kar ? kar.net : netKar;
  const giderNotAdedi = kar ? kar.giderTutarsiz : giderTutarsiz;
  // Mikro satırları fiş hesaplarından ÖNCE; tablo bu sırayı, pencere tutar sırasını basar.
  const giderSatirlari: [string, number][] = [
    ...(kar?.giderKirilimi ?? []).map((s): [string, number] => [giderSatiriAdi(s, k), ekranTutari(s.tutar)]),
    ...Object.entries(giderBreakdown),
  ];
  const giderDurumu = kar?.giderKirilimiDurumu ?? null;
  const giderDurumMetni = giderDurumu === null ? null
    : giderDurumu === 'yukleniyor' ? k.kz_tablo_yukleniyor : giderDurumu === 'cariYok' ? k.kz_cari_aynasi_bos : k.kz_tablo_alinamadi;
  // NaN net ("bir kayıt bile bilinmiyor") `netKar >= 0` kıyasında false döner ve eskiden
  // sessizce 'Zarar' rozeti + kırmızı basardı; nötr gri + '—' + not için ayrı bayrak.
  const netBilinmiyor = !Number.isFinite(netDegeri);
  const netPenceresi = () => {
    // Prop'suz çizimde bilinmeyen Net '—' rozeti taşır (bugünkü); kâr birleşimiyle rozet yalnız sayı varken.
    const rozet = netBilinmiyor ? (kar ? {} : { badge: '—', badgeColor: 'bg-gray-100 text-gray-500' })
      : netDegeri >= 0 ? { badge: 'Kâr', badgeColor: 'bg-green-100 text-green-600' } : { badge: 'Zarar', badgeColor: 'bg-red-100 text-red-600' };
    setDrillDown({ title: k.net_kar_zarar_ozeti, rows: [
      { label: k.totalIncome, value: para(toplamGelir) },
      ...(kar ? [{ label: k.kz_smm, value: bagli(kar.maliyet) }, { label: k.kz_brut_kar, value: bagli(kar.brut) }] : []),
      { label: k.totalExpense, value: bagli(giderDegeri) },
      { label: 'Net', value: bagli(netDegeri), ...rozet },
    ] });
  };
  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Filters */}
      <div className="apple-card p-4 flex flex-wrap gap-3 items-center">
        <span className="text-sm font-medium text-gray-600">{t.period}</span>
        <select value={gelirMonth} onChange={e => { setGelirMonth(Number(e.target.value)); setGelirUseRange(false); }} className="apple-input py-2 px-3">
          {MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
        </select>
        <input type="number" value={gelirYear} onChange={e => { setGelirYear(Number(e.target.value)); setGelirUseRange(false); }} className="apple-input py-2 px-3 w-24" />
        <span className="text-gray-300 text-sm">|</span>
        <span className="text-sm font-medium text-gray-600">{currentLanguage === 'en' ? 'Or date range:' : 'Veya tarih aralığı:'}</span>
        <input
          type="date"
          value={gelirDateFrom}
          onChange={e => {
            setGelirDateFrom(e.target.value);
            if (e.target.value) {
              setGelirUseRange(true);
              // `new Date(string)` DEĞİL (zaman.ts): tarih-only string UTC gece yarısına sabitlenir,
              // UTC batısındaki tarayıcıda ay bir gün kayık okunurdu. Hesap katmanı (gelirGider.ts)
              // YEREL gün anahtarı kullanıyor — seçici de aynı takvimde kalmalı. Çözülemezse dokunma.
              const d = gunBasi(e.target.value);
              if (d) {
                setGelirMonth(d.getMonth() + 1);
                setGelirYear(d.getFullYear());
              }
            }
          }}
          className="apple-input py-2 px-3"
        />
        <span className="text-gray-400 text-sm">—</span>
        <input
          type="date"
          value={gelirDateTo}
          onChange={e => {
            setGelirDateTo(e.target.value);
            if (e.target.value) setGelirUseRange(true);
          }}
          className="apple-input py-2 px-3"
        />
        {gelirUseRange && (
          <button onClick={() => { setGelirUseRange(false); setGelirDateFrom(''); setGelirDateTo(''); }} className="text-xs font-bold text-brand hover:underline">
            ✕ {currentLanguage === 'en' ? 'Clear range' : 'Aralığı temizle'}
          </button>
        )}
      </div>
      {tarihsiz > 0 && <p className="text-[10px] text-amber-600 px-1">{tarihsiz} {ac(currentLanguage).kayit_tarihsiz_hicbir_doneme_dahil_edilmedi}</p>}
      {faturasizNotu && <p data-faturasiz-notu="gelir-gider" className="text-[10px] text-gray-500 px-1">{faturasizNotu}</p>}
      {/* Currency switcher + KPI Cards */}
      <div className="flex items-center gap-1 apple-card px-3 py-2 w-fit">
        <span className="text-xs text-gray-400 font-medium mr-1">{oc(currentLanguage).para_birimi_2}</span>
        {(['TRY', 'USD', 'EUR'] as const).map(cur => (
          <button
            key={cur}
            onClick={() => setGelirCurrency(cur)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all ${gelirCurrency === cur ? 'bg-brand text-white shadow-sm' : 'text-gray-500 hover:bg-gray-100'}`}
          >
            {cur === 'TRY' ? '₺ TRY' : cur === 'USD' ? '$ USD' : '€ EUR'}
          </button>
        ))}
        {exchangeRates && (
          <span className="ml-2 text-[10px] text-gray-400 font-mono">
            {gelirCurrency === 'TRY' ? 'TCMB' : kurEtiketi(gelirCurrency, exchangeRates, currentLanguage)}
          </span>
        )}
      </div>
      <div className={`grid grid-cols-1 gap-3 ${kar ? 'sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-5' : 'sm:grid-cols-3'}`}>
        <button onClick={() => setDrillDown({ title: ac(currentLanguage).gelir_detayi, rows: Object.entries(gelirBreakdown).sort(([,a],[,b]) => sayiSirala(a, b, true)).map(([hesap,tutar])=>({ label: hesap, value: formatInCurrency(tutar, gelirCurrency, exchangeRates) })), total: formatInCurrency(toplamGelir, gelirCurrency, exchangeRates) })} data-kart="gelir" className="apple-card p-4 text-left cursor-pointer group">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-gray-500 font-medium">{t.totalIncome}</span>
            <TrendingUp size={16} className="text-green-500" />
          </div>
          <div data-deger className="text-2xl font-bold text-green-600">
            {formatInCurrency(toplamGelir, gelirCurrency, exchangeRates)}
          </div>
          {gelirTutarsiz > 0 && <p className="text-[10px] text-amber-600">{gelirTutarsiz} {ac(currentLanguage).kayit_tutarsiz_toplama_girmedi}</p>}
          <div className="text-[10px] text-gray-300 mt-1 group-hover:text-gray-400 transition-colors">{ac(currentLanguage).detay_icin_tikla_mikro_satis_faturalari_dahil}</div>
        </button>
        {kar && (
          <div data-kart="maliyet" className="apple-card p-4">
            <span className="block text-xs text-gray-500 font-medium mb-1">{k.kz_smm}</span>
            <div data-deger className="text-2xl font-bold text-gray-800">{bagli(kar.maliyet)}</div>
            {kar.kapsamYuzdesi !== null && <p className="text-[10px] text-gray-500">{k.kz_kapsam(kar.kapsamYuzdesi)}</p>}
          </div>
        )}
        {kar && (
          <div data-kart="brut" className="apple-card p-4">
            <span className="block text-xs text-gray-500 font-medium mb-1">{k.kz_brut_kar}</span>
            <div data-deger className={`text-2xl font-bold ${isaretRengi(kar.brut)}`}>{bagli(kar.brut)}</div>
            {kar.bilinenSatis && (
              <p className="text-[10px] text-gray-500">{k.kz_bilinen_satis(para(kar.bilinenSatis.tutar),
                kar.bilinenSatis.marj.toLocaleString(currentLanguage === 'en' ? 'en-US' : 'tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 }))}</p>
            )}
          </div>
        )}
        <button onClick={() => setDrillDown({ title: k.gider_detayi, rows: [...giderSatirlari].sort(([,a],[,b]) => sayiSirala(a, b, true)).map(([hesap,tutar])=>({ label: hesap, value: para(tutar) })), total: bagli(giderDegeri) })} data-kart="gider" className="apple-card p-4 text-left cursor-pointer group">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-gray-500 font-medium">{t.totalExpense}</span>
            <TrendingDown size={16} className="text-red-500" />
          </div>
          <div data-deger className="text-2xl font-bold text-red-600">
            {bagli(giderDegeri)}
          </div>
          {giderNotAdedi > 0 && <p className="text-[10px] text-amber-600">{giderNotAdedi} {k.kayit_tutarsiz_toplama_girmedi}</p>}
          <div className="text-[10px] text-gray-300 mt-1 group-hover:text-gray-400 transition-colors">{kar ? k.kz_gider_alt_yazi : k.detay_icin_tikla_yalniz_elle_girilen_kayitlar_mi}</div>
        </button>
        <button onClick={netPenceresi} data-kart="net" className="apple-card p-4 text-left cursor-pointer group">
          <div className="flex items-center justify-between mb-1">
            <span className="text-xs text-gray-500 font-medium">{t.netProfit}</span>
            <span className={`text-base font-black ${netBilinmiyor ? 'text-gray-400' : netDegeri >= 0 ? 'text-green-500' : 'text-red-500'}`}>
              {gelirCurrency === 'USD' ? '$' : gelirCurrency === 'EUR' ? '€' : '₺'}
            </span>
          </div>
          <div data-deger className={`text-2xl font-bold ${isaretRengi(netDegeri)}`}>
            {bagli(netDegeri)}
          </div>
          {!kar && netBilinmiyor && <p className="text-[10px] text-amber-600">{k.net_hesaplanamadi_tutarsiz_kayit_var}</p>}
          <div className="text-[10px] text-gray-300 mt-1 group-hover:text-gray-400 transition-colors">{oc(currentLanguage).detay_icin_tikla}</div>
        </button>
      </div>
      {kar && kar.nedenler.length > 0 && (
        <ul className="px-1 space-y-0.5">
          {kar.nedenler.map(n => <li key={n.kod} data-neden={n.kod} className="text-[10px] text-amber-600">{nedenMetni(n, k, para)}</li>)}
        </ul>
      )}
      {kar && (
        <div className="px-1 space-y-0.5 text-[10px] text-gray-500">
          <p data-kz-not>{k.kz_fifo_notu}</p>
          <p data-kz-not>{k.kz_gider_notu}</p>
          {kar.demirbasNotu && <p data-kz-not>{k.kz_demirbas_notu(kar.demirbasNotu.adet, para(kar.demirbasNotu.tutar))}</p>}
          {kar.faturasizMaliyet !== null && <p data-kz-not>{k.kz_faturasiz_maliyet(para(kar.faturasizMaliyet))}</p>}
          {kar.iadeNotu && <p data-kz-not>{k.kz_iade_notu(kar.iadeNotu.satisIadesi, kar.iadeNotu.alisIadesi)}</p>}
        </div>
      )}
      {dokum && (
        <KartDokumuBolumu dokum={dokum} currentLanguage={currentLanguage} paraBirimi={gelirCurrency} exchangeRates={exchangeRates}
          onEvrakAc={onEvrakAc} donemAdi={dokumDonemAdi(gelirYear, gelirMonth, gelirUseRange && gelirDateFrom && gelirDateTo ? { from: gelirDateFrom, to: gelirDateTo } : null)} />
      )}
      {/* Bar Chart */}
      <div className="apple-card p-4">
        <h3 className="font-semibold text-gray-800 mb-4">{t.annualChart(gelirYear)}</h3>
        <div className="overflow-x-auto">
          <div className="flex items-end gap-2 min-w-[600px] h-48 px-2">
            {monthlyData.map((d, i) => {
              // Yükseklik hesabı tek kaynakta (utils/muhasebe/gelirGider.cubukYuzdesi): null =
              // o ayın tutarı BİLİNMİYOR. Eskiden `(NaN / tavan) * 100` → `height: "NaN%"` (tarayıcı
              // yok sayar) + `minHeight: 0` çıkıyor, çubuk HİÇ çizilmiyordu; tutarı okunamayan ay
              // hareketsiz ayla aynı görünüyordu. DashboardPage'in 7 günlük eğiliminde verilen
              // karar burada da: gri taban çubuğu + başlıkta '—'.
              const gelirYuzde = cubukYuzdesi(d.gelir, maxChartVal);
              const giderYuzde = cubukYuzdesi(d.gider, maxChartVal);
              return (
              <div key={i} className="flex-1 flex flex-col items-center gap-1">
                <div className="w-full flex items-end justify-center gap-0.5 h-36">
                  <div
                    className={`flex-1 rounded-t-sm transition-all ${gelirYuzde === null ? 'bg-gray-300' : 'bg-green-400'}`}
                    style={{ height: `${gelirYuzde ?? 4}%`, minHeight: gelirYuzde === null || d.gelir > 0 ? 4 : 0 }}
                    title={`${t.income}: ${formatTRY(d.gelir)}`}
                  />
                  <div
                    className={`flex-1 rounded-t-sm transition-all ${giderYuzde === null ? 'bg-gray-300' : 'bg-red-400'}`}
                    style={{ height: `${giderYuzde ?? 4}%`, minHeight: giderYuzde === null || d.gider > 0 ? 4 : 0 }}
                    title={`${t.expense}: ${formatTRY(d.gider)}`}
                  />
                </div>
                <span className="text-[10px] text-gray-500">{d.month.slice(0, 3)}</span>
              </div>
              );
            })}
          </div>
          <div className="flex gap-4 mt-2 justify-center flex-wrap">
            <div className="flex items-center gap-1.5 text-xs text-gray-500"><div className="w-3 h-3 rounded-sm bg-green-400" /> {t.income}</div>
            <div className="flex items-center gap-1.5 text-xs text-gray-500"><div className="w-3 h-3 rounded-sm bg-red-400" /> {t.expense}</div>
            {monthlyData.some(d => !Number.isFinite(d.gelir) || !Number.isFinite(d.gider)) && (
              <div className="flex items-center gap-1.5 text-xs text-gray-500"><div className="w-3 h-3 rounded-sm bg-gray-300" /> {ac(currentLanguage).gri_tutar_bilinmiyor}</div>
            )}
          </div>
        </div>
      </div>
      {/* Breakdown Tables */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h4 className="font-semibold text-gray-800 mb-3 text-sm">{t.incomeBreakdown}</h4>
          <div className="overflow-x-auto">
            <table className="apple-table">
              <thead><tr className="border-b border-gray-100"><th className="text-left py-1.5 px-2 text-gray-500 font-medium">{t.account}</th><th className="text-right py-1.5 px-2 text-gray-500 font-medium">{t.amount}</th></tr></thead>
              <tbody>
                {Object.entries(gelirBreakdown).length === 0 && <tr><td colSpan={2} className="text-center py-4 text-gray-400 text-xs">{t.noIncomeThisPeriod}</td></tr>}
                {Object.entries(gelirBreakdown).map(([hesap, tutar], i) => (
                  <tr key={i} className="border-b border-gray-50"><td className="py-2 px-2 text-gray-600 text-xs">{hesap}</td><td className="py-2 px-2 text-right font-semibold text-green-600">{formatTRY(tutar)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <h4 className="font-semibold text-gray-800 mb-3 text-sm">{t.expenseBreakdown}</h4>
          <div className="overflow-x-auto">
            <table data-gider-tablosu className="apple-table">
              <thead><tr className="border-b border-gray-100"><th className="text-left py-1.5 px-2 text-gray-500 font-medium">{t.account}</th><th className="text-right py-1.5 px-2 text-gray-500 font-medium">{t.amount}</th></tr></thead>
              <tbody>
                {giderDurumMetni !== null && <tr><td colSpan={2} className="text-center py-2 text-gray-400 text-xs">{giderDurumMetni}</td></tr>}
                {giderDurumMetni === null && giderSatirlari.length === 0 && <tr><td colSpan={2} className="text-center py-4 text-gray-400 text-xs">{t.noExpenseThisPeriod}</td></tr>}
                {giderSatirlari.map(([hesap, tutar], i) => (
                  <tr key={i} className="border-b border-gray-50"><td className="py-2 px-2 text-gray-600 text-xs">{hesap}</td><td className="py-2 px-2 text-right font-semibold text-red-600">{formatTRY(tutar)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
