import React, { useState } from 'react';
import { motion } from 'motion/react';
import { DollarSign, TrendingUp, TrendingDown, FileText, Clock, CheckCircle2, AlertCircle, AlarmClock, Waves, Info } from 'lucide-react';
import { useMikroFaturalar } from '../hooks/useMikroFaturalar';
import { zamanMs, tarihYaz } from '../utils/zaman';
import { odemeTakipli, gorunenSiparisNo } from '../utils/siparis';
import { tlYaz } from '../utils/currency';
import { sutunSirala } from '../utils/eksikAlan';
import { toplaBilinen, tahsilatOrani, tutarBirlestir, ekranTutari, tamTutar } from '../utils/para';
import { mikroFaturaSuz, mikroCiroMaliyet, nativeCiroMaliyet, birlesikKar, finansSiparisSayaclari } from '../utils/muhasebe/mikroCiro';
import { mfKaynaksizNotu } from '../utils/muhasebe/faturasizDisi';
import { oc } from '../i18n/ortak';

interface Order {
  id?: string;
  shopifyOrderId?: string | number;
  customerName?: string;
  totalPrice?: number;
  cost?: number;
  status?: string;
  hasInvoice?: boolean;
  paid?: boolean;        // Phase 98
  // Kanonik `src/types.ts` bu alanlari `unknown` ilan ediyor; dar bir union
  // App.tsx'ten gelen Order[]'i REDDEDIYORDU (strictNullChecks bunu ortaya
  // cikardi). Cozumleme `zamanMs` ile yapiliyor.
  syncedAt?: unknown;
  createdAt?: unknown;
  /** 'mikro-fatura' = Mikro satis faturasindan turetildi; `paid` alani YOKTUR.
   *  Alan zaten okunuyordu ama tipte yoktu ve `as` cast'iyle erisiliyordu. */
  source?: string;
}

interface FinancePanelProps {
  orders: Order[];
  currentLanguage: 'tr' | 'en';
  exchangeRates?: Record<string, number> | null;
  displayCurrency?: 'TRY' | 'USD' | 'EUR';
}

// YEREL `toDate` KALDIRILDI (2026-08-26). Iki olumcul kusuru vardi:
//   1. `if (!val) return new Date()` — tarihi olmayan kayit BUGUNE dusuyordu.
//      Asagidaki yaslandirma kovalarinda bu, odenmemis ve TARIHSIZ bir
//      siparisi "0-30 gun" (en taze) kovasina koyuyordu: gercekte ne kadar
//      geciktigi bilinmiyorken rapor onu saglikli gosteriyordu.
//   2. `toDate` METODU OLMAYAN ham zarf ({_seconds,_nanoseconds}) icin
//      `new Date(nesne)` -> Invalid Date.
// `zamanMs` her iki durumda da `null` doner (asla "simdi") — cagri yerleri
// artik bunu ACIKCA ele aliyor.

const FinancePanel: React.FC<FinancePanelProps> = ({ orders = [], currentLanguage, exchangeRates, displayCurrency: externalCurrency }) => {
  // Component-scoped: yalnız bu panel mount olduğunda abone olur (App.tsx'te
  // her oturum için hep-açık bir kopyası vardı, hem login öncesi tetiklenen
  // yanlış bir kapıyla — `!!userRole` hiç falsy olmuyordu — hem MuhasebePage'in
  // kendi aboneliğiyle çift; 2026-08-13 code review bulgusu, buraya taşındı).
  const mikroFaturalar = useMikroFaturalar(true);
  const [sort, setSort] = useState<{key: string; dir: 'asc'|'desc'}>({key: 'date', dir: 'desc'});
  const [localCurrency, setLocalCurrency] = useState<'TRY'|'USD'|'EUR'>('TRY');
  const toggleSort = (key: string) => setSort(s => ({key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc'}));

  // Use external currency if provided, otherwise local toggle
  const currency = externalCurrency ?? localCurrency;
  // KUR UYDURMASI KALDIRILDI (2026-08-26). Eskiden kur okunurken "yoksa 1"
  // yedegi vardi: bolen 1 olunca TL tutari OLDUGU GIBI kalip
  // basina '$' konuyordu (₺40.000 -> "$40.000", ~38 kat sisirilmis).
  // Cevirinin tek dogru yeri `kurCevir`; kur yoksa null doner, biz de
  // yaniltici bir sayi yerine '—' basariz (CLAUDE.md: sahte kesinlik yok).
  // TRY yolunda `kurCevir` tutari aynen dondurur -> davranis birebir ayni.
  // Sembol de ICERIDE ekleniyor: cagri yerleri disaridan {sym} eklerse kur
  // yokken "$—" gibi bir sey cikardi.
  // 2026-09-05: gövde tek kaynağa (tlYaz) devredildi — kur yoksa '—', bilinmeyen tutar '—'.
  const cvt      = (v: unknown): string =>
    tlYaz(v, { birim: currency, rates: exchangeRates, ondalik: 0 });

  // Native orders (bu caride Mikro-ağırlıklı satışlar orders'a değil mikroFaturalar'a
  // düşüyor — orders tek başına kullanılınca panel hep ₺0 gösteriyordu, 2026-08-13).
  // Çift sayım koruması (2026-09-01): faturadan türetilen siparişler dışlanır —
  // aşağıda mikroCiro zaten aynı faturaları topluyor.
  // Tutarı/maliyeti bilinmeyen sipariş 0 SAYILMAZ, SAYILIR (`Tutar.bilinmeyen`) — eski
  // `(o.totalPrice || 0)` / `(o.cost || 0)` reduce'ları ciroyu sessizce eksiltiyordu.
  // KÜME BİRLİĞİ (2026-09-18 hakem turu): maliyet de CİROYLA AYNI kümeden sayılır — maliyet
  // TÜM `orders` üzerinden sayılınca, cirodan bilerek dışlanan Mikro-türevi sipariş (maliyeti
  // tasarım gereği yok) marjı ve Net Kâr'ı kalıcı olarak veto ediyordu.
  // Hesap tek kaynakta (utils/muhasebe/mikroCiro.nativeCiroMaliyet).
  const { ciro: nativeCiro, maliyet: nativeMaliyet } = nativeCiroMaliyet(orders);

  // Mikro faturaları — giden(satış)/gelen(alış). KDV Mutabakat/Satışlar sekmeleriyle
  // aynı desen: additive, native ile toplanır. "Toplam Maliyet" burada gerçek COGS
  // değil, alış faturaları toplamıdır (Mikro fatura satırında ürün maliyeti yok —
  // aynı kısıt Finansal Oranlar sekmesinde de var).
  // Hesap tek kaynakta (utils/muhasebe/mikroCiro.ts) — SubeModule ve DashboardPage aynı toplamı oradan alır.
  const mikroGiden = mikroFaturaSuz(mikroFaturalar, { yon: 'giden' });
  // Faturalı / Faturasız / Toplam Sipariş sayaçları — MF ikizi bir kez sayılır, seri Q Mikro satırı Faturasız'a
  // (S1 (a); hesap tek kaynakta utils/muhasebe/mikroCiro.finansSiparisSayaclari).
  const siparisSayaclari = finansSiparisSayaclari(orders, mikroGiden);
  const { ciro: mikroCiro, maliyet: mikroMaliyet } = mikroCiroMaliyet(mikroFaturalar);
  const ciroT    = tutarBirlestir(nativeCiro, mikroCiro);
  const maliyetT = tutarBirlestir(nativeMaliyet, mikroMaliyet);
  const combinedRevenue = ekranTutari(ciroT);        // EKRAN: kısmi toplam + "N kayıt tutarsız" notu
  const combinedCost    = ekranTutari(maliyetT);
  // TÜRETME: net kâr başka bir sayıdan doğuyor — bir kayıt bile bilinmiyorsa '—'
  // ("kısmi ciro − tam maliyet" bir kâr değil, bilinmeyen kadar yanlış bir sayıdır).
  const combinedProfit  = birlesikKar(ciroT, maliyetT);
  const kpiBilinmeyen   = ciroT.bilinmeyen + maliyetT.bilinmeyen;

  const recentOrders = [...orders]
    .sort((a, b) => {
      if (sort.key === 'date') {
        // Cozulemeyen tarih: siralamada en sona (bugunmus gibi davranmaz).
        const av = zamanMs(a.syncedAt ?? a.createdAt);
        const bv = zamanMs(b.syncedAt ?? b.createdAt);
        if (av === null || bv === null) return av === bv ? 0 : av === null ? 1 : -1;
        return sort.dir === 'asc' ? av - bv : bv - av;
      }
      // «Sipariş No» GÖRÜNEN numarayla sıralanır: yerel ve Mikro türevi siparişte numara `orderNumber`dadır.
      if (sort.key === 'shopifyOrderId') return sutunSirala(gorunenSiparisNo(a), gorunenSiparisNo(b), sort.dir === 'desc');
      return sutunSirala((a as Record<string, unknown>)[sort.key], (b as Record<string, unknown>)[sort.key], sort.dir === 'desc');
    })
    .slice(0, 10);

  const statusColor = (status?: string) => {
    switch (status) {
      case 'Delivered': return 'bg-green-100 text-green-700';
      case 'Shipped':   return 'bg-blue-100 text-blue-700';
      case 'Processing':return 'bg-yellow-100 text-yellow-700';
      case 'Cancelled': return 'bg-red-100 text-red-700';
      default:          return 'bg-gray-100 text-gray-600';
    }
  };

  const statusLabel = (status?: string) => {
    if (currentLanguage === 'en') return status || '—';
    const map: Record<string, string> = {
      Delivered: 'Teslim Edildi', Shipped: 'Kargoda', Processing: 'İşleniyor',
      Cancelled: 'İptal', Pending: 'Bekliyor'
    };
    return map[status || ''] || status || '—';
  };

  const kpis = [
    { label: oc(currentLanguage).toplam_ciro, value: cvt(combinedRevenue), icon: DollarSign, color: 'text-green-600', bg: 'bg-green-50' },
    { label: oc(currentLanguage).toplam_maliyet,  value: cvt(combinedCost),    icon: TrendingDown, color: 'text-red-500',   bg: 'bg-red-50'   },
    { label: oc(currentLanguage).net_kar,          value: cvt(combinedProfit),       icon: TrendingUp,   color: 'text-blue-600', bg: 'bg-blue-50'  },
  ];

  // Phase 98: Unpaid revenue analytics
  // YARIM DUZELTME DUZELTILDI (2026-09-04): yukaridaki totalRevenue mikro-fatura
  // turevlerini disliyordu ama bu tahsilat hesaplari dislamiyordu — o kayitlarda
  // `paid` YOK, dolayisiyla hepsi "odenmemis" sayilip tahsilat orani cokuyordu.
  // TEK KAYNAK (Faz 1 4/n): `tahsilatOrani` — yalnız ödemesi izlenen, iptal olmayan, tutarı
  // BİLİNEN siparişler. Eski `|| 0` reduce'ları tutarı bilinmeyen siparişi 0 sayıp oranı
  // sessizce kaydırıyordu; izlenen ciro 0 iken "%0 tahsilat" basıyordu (sahte kesinlik → null).
  const odemeIzlenen  = orders.filter(o => odemeTakipli(o));
  const unpaidOrders  = odemeIzlenen.filter(o => !o.paid && o.status !== 'Cancelled');
  // EKRAN sözleşmesi: kısmi toplam + sayaç notu; HİÇ bilinen yoksa '—' (ham `.toplam` orada
  // ₺0 basıyordu — "hiç alacak yok" ile "hepsi okunamadı" aynı şey değil).
  const unpaidT       = toplaBilinen(unpaidOrders, o => o.totalPrice);
  const unpaidRevenue = ekranTutari(unpaidT);
  const tahsilat      = tahsilatOrani(orders);
  const paidRevenue   = tahsilat.odenen;
  const collectionRate = tahsilat.oran;   // number | null

  // ── Phase 127: Financial Health Score ───────────────────────────────────
  // Marj TÜRETİLEN sayıdır (`tamTutar`): native ciro ya da maliyetin BİR kaydı bile
  // bilinmiyorsa marj hesaplanmaz (null) — kısmi cirodan "%42 marj" üretmek sahte kesinliktir.
  // Payda ≤ 0 iken de null: "%0 marj" basılmaz. (Kapsam AYNEN native — Mikro faturasında
  // ürün maliyeti yok, o yüzden skora hiç girmiyordu; bu karar korunuyor.)
  const marjCiro    = tamTutar(nativeCiro);
  const marjMaliyet = tamTutar(nativeMaliyet);
  const marginPct = Number.isFinite(marjCiro) && marjCiro > 0 && Number.isFinite(marjMaliyet)
    ? Math.round(((marjCiro - marjMaliyet) / marjCiro) * 100)
    : null;
  const deliveryRate = orders.length > 0 ? Math.round((orders.filter(o => o.status === 'Delivered').length / orders.length) * 100) : 0;
  // Hesaplanamayan bileşen skora 0 katkı yapar (tahsilat oranıyla aynı kural) — not yukarıda basılır.
  const healthScore = Math.round(((collectionRate ?? 0) * 0.4) + (Math.min(marginPct ?? 0, 50) * 0.6) + (deliveryRate * 0.2)) ;
  const clampedScore = Math.min(100, Math.max(0, healthScore));
  const scoreColor = clampedScore >= 70 ? 'text-emerald-600' : clampedScore >= 40 ? 'text-amber-600' : 'text-red-500';
  const scoreLabel = clampedScore >= 70
    ? (oc(currentLanguage).saglikli)
    : clampedScore >= 40
    ? (currentLanguage === 'tr' ? 'Orta' : 'Moderate')
    : (currentLanguage === 'tr' ? 'Dikkat' : 'Attention');

  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
      {/* ── Phase 127: Financial Health Score ── */}
      <div className="bg-white border border-gray-100 rounded-2xl shadow-sm p-5">
        <div className="flex items-center justify-between mb-4">
          <div>
            <h3 className="text-sm font-bold text-gray-800">{currentLanguage === 'tr' ? 'Finansal Sağlık Skoru' : 'Financial Health Score'}</h3>
            <p className="text-[10px] text-gray-400 mt-0.5">{currentLanguage === 'tr' ? 'Tahsilat · Kâr Marjı · Teslimat' : 'Collection · Margin · Delivery'}</p>
            {(collectionRate == null || tahsilat.bilinmeyen > 0) && (
              <p className="text-[9px] text-amber-600 mt-1 flex items-center gap-1 max-w-xs">
                <Info size={10} className="flex-shrink-0" />
                {collectionRate == null
                  ? (currentLanguage === 'tr' ? 'Tahsilat oranı hesaplanamıyor: ödemesi izlenen ve tutarı bilinen sipariş yok — skora 0 katkı.' : 'Collection rate unavailable: no tracked orders with a known amount — contributes 0 to the score.')
                  : (currentLanguage === 'tr' ? `${tahsilat.bilinmeyen} siparişin tutarı bilinmiyor, tahsilat oranına dahil edilmedi.` : `${tahsilat.bilinmeyen} order(s) have an unknown amount and are excluded from the collection rate.`)}
              </p>
            )}
            {marginPct === null && (
              <p className="text-[9px] text-amber-600 mt-1 flex items-center gap-1 max-w-xs">
                <Info size={10} className="flex-shrink-0" />
                {currentLanguage === 'tr'
                  ? 'Kâr marjı hesaplanamıyor: tutarı ya da maliyeti bilinmeyen sipariş var (ya da ciro yok) — skora 0 katkı.'
                  : 'Margin unavailable: some orders have an unknown amount or cost (or there is no revenue) — contributes 0 to the score.'}
              </p>
            )}
            {mikroGiden.length > 0 && (
              <p className="text-[9px] text-gray-400 mt-1 flex items-center gap-1 max-w-xs">
                <Info size={10} className="flex-shrink-0" />
                {currentLanguage === 'tr'
                  ? 'Bu skor ve aşağıdaki tahsilat/vade/nakit akış bölümleri yalnız native sipariş verisine dayanır — Mikro faturalarının ödeme durumu henüz senkronize edilmiyor.'
                  : 'This score and the collection/aging/cash-flow sections below use native order data only — Mikro invoice payment status is not synced yet.'}
              </p>
            )}
          </div>
          <div className="text-right">
            <span className={`text-3xl font-black ${scoreColor}`}>{clampedScore}</span>
            <span className="text-gray-300 text-lg font-bold">/100</span>
            <p className={`text-xs font-bold ${scoreColor}`}>{scoreLabel}</p>
          </div>
        </div>
        {/* Score bar */}
        <div className="w-full bg-gray-100 rounded-full h-3 overflow-hidden mb-3">
          <div
            className={`h-3 rounded-full transition-all duration-1000 ${clampedScore >= 70 ? 'bg-emerald-400' : clampedScore >= 40 ? 'bg-amber-400' : 'bg-red-400'}`}
            style={{ width: `${clampedScore}%` }}
          />
        </div>
        {/* Component metrics */}
        <div className="grid grid-cols-3 gap-3">
          {[
            { label: currentLanguage === 'tr' ? 'Tahsilat' : 'Collection', value: collectionRate, unit: '%', weight: 40 },
            { label: oc(currentLanguage).kar_marji, value: marginPct, unit: '%', weight: 40 },
            { label: currentLanguage === 'tr' ? 'Teslimat' : 'Delivery', value: deliveryRate, unit: '%', weight: 20 },
          ].map(m => (
            <div key={m.label} className="text-center">
              <p className={`text-lg font-bold ${m.value == null ? 'text-gray-400' : m.value >= 50 ? 'text-emerald-600' : m.value >= 25 ? 'text-amber-600' : 'text-red-500'}`}>{m.value == null ? '—' : `${m.value}${m.unit}`}</p>
              <p className="text-[10px] text-gray-400">{m.label}</p>
              <div className="w-full bg-gray-100 rounded-full h-1 mt-1 overflow-hidden">
                <div className={`h-1 rounded-full ${m.value == null ? 'bg-gray-200' : m.value >= 50 ? 'bg-emerald-400' : m.value >= 25 ? 'bg-amber-400' : 'bg-red-400'}`} style={{ width: `${m.value == null ? 0 : Math.min(m.value, 100)}%` }} />
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Phase 98: Unpaid Revenue Alert */}
      {unpaidOrders.length > 0 && (
        <div className="flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-2xl px-5 py-4">
          <div className="w-9 h-9 rounded-xl bg-amber-100 flex items-center justify-center flex-shrink-0">
            <AlertCircle className="w-5 h-5 text-amber-600" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-bold text-amber-800">
              {currentLanguage === 'tr'
                ? `${unpaidOrders.length} siparişte ödeme tahsil edilmedi`
                : `${unpaidOrders.length} order${unpaidOrders.length !== 1 ? 's' : ''} with pending payment`}
            </p>
            <p className="text-xs text-amber-600 mt-0.5">
              {cvt(unpaidRevenue)} {currentLanguage === 'tr' ? 'tahsil bekliyor' : 'outstanding'} · {currentLanguage === 'tr' ? 'Tahsilat Oranı' : 'Collection Rate'}: <strong>{collectionRate == null ? '—' : `${collectionRate}%`}</strong>
              {tahsilat.bilinmeyen > 0 && (currentLanguage === 'tr' ? ` · ${tahsilat.bilinmeyen} siparişin tutarı bilinmiyor (toplama girmedi)` : ` · ${tahsilat.bilinmeyen} order(s) with unknown amount (excluded)`)}
            </p>
          </div>
          <div className="flex-shrink-0">
            <div className="w-24 bg-amber-200 rounded-full h-2">
              <div className="bg-emerald-500 h-2 rounded-full transition-all" style={{ width: `${collectionRate == null ? 0 : collectionRate}%` }} />
            </div>
            <p className="text-[9px] text-amber-600 font-bold text-right mt-1">{collectionRate == null ? '—' : `${collectionRate}%`} {currentLanguage === 'tr' ? 'tahsil' : 'collected'}</p>
          </div>
        </div>
      )}
      {/* ── Phase 105: Invoice Aging Table ── */}
      {unpaidOrders.length > 0 && (() => {
        const now = Date.now();
        type AgingBucket = { label: string; days: string; orders: Order[]; color: string; bg: string; dot: string };
        const buckets: AgingBucket[] = [
          { label: currentLanguage === 'tr' ? 'Güncel (0–30 gün)' : 'Current (0–30 d)',  days: '0-30',  orders: [], color: 'text-emerald-700', bg: 'bg-emerald-50', dot: 'bg-emerald-400' },
          { label: currentLanguage === 'tr' ? 'Orta (31–60 gün)'  : 'Moderate (31–60 d)', days: '31-60', orders: [], color: 'text-amber-700',   bg: 'bg-amber-50',   dot: 'bg-amber-400'  },
          { label: currentLanguage === 'tr' ? 'Kritik (61–90 gün)': 'Serious (61–90 d)',  days: '61-90', orders: [], color: 'text-orange-700',  bg: 'bg-orange-50',  dot: 'bg-orange-400' },
          { label: currentLanguage === 'tr' ? 'Gecikmiş (90+ gün)': 'Overdue (90+ d)',    days: '90+',   orders: [], color: 'text-red-700',     bg: 'bg-red-50',     dot: 'bg-red-500'    },
        ];
        unpaidOrders.forEach(o => {
          // TARIHI COZULEMEYEN odenmemis siparis: eskiden days=0 ile "0-30 gun"
          // kovasina, yani EN TAZE gruba dusuyordu. Bilinmeyen bir yasi
          // "yeni" saymak yanlis yonde hata; en geciken kovaya koyuyoruz ki
          // insan gozune gorunsun (alarm yonu = guvenli taraf).
          const ms = zamanMs(o.createdAt);
          const days = ms === null ? Infinity : Math.floor((now - ms) / 86400000);
          if      (days <= 30) buckets[0].orders.push(o);
          else if (days <= 60) buckets[1].orders.push(o);
          else if (days <= 90) buckets[2].orders.push(o);
          else                 buckets[3].orders.push(o);
        });
        // Kova tutarları: tutarı okunamayan sipariş 0 SAYILMAZ, SAYILIR (2026-09-18 hakem turu —
        // aynı ekranda Ciro kartı "N kayıt tutarsız" derken bu kovalar o siparişi ₺0 sayıyordu).
        // Kovanın TAMAMI tutarsızsa ekranda '—' (yoksa "bu vadede borç yok" gibi okunurdu).
        const kovalar = buckets.map(b => ({ ...b, tutar: toplaBilinen(b.orders, o => o.totalPrice) }));
        const aktifKovalar = kovalar.filter(b => b.orders.length > 0);
        if (aktifKovalar.length === 0) return null;
        const tutarsizKova = aktifKovalar.reduce((s, b) => s + b.tutar.bilinmeyen, 0);
        // Bilinmeyen kova ölçeğe girmez; `, 1` sıfıra-bölme koruması (para iddiası değil).
        const maxAmt = Math.max(...aktifKovalar.map(b => ekranTutari(b.tutar)).filter(v => Number.isFinite(v)), 1);
        return (
          <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center gap-2">
              <AlarmClock size={16} className="text-orange-400" />
              <h3 className="font-bold text-gray-800">{currentLanguage === 'tr' ? 'Alacak Vade Analizi' : 'AR Aging Analysis'}</h3>
              <span className="ml-auto text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                {currentLanguage === 'tr' ? 'Ödenmemiş siparişler' : 'Unpaid orders'}
              </span>
            </div>
            <div className="divide-y divide-gray-50">
              {kovalar.map((b, bi) => {
                if (b.orders.length === 0) return null;
                const amt = ekranTutari(b.tutar);
                const barW = Number.isFinite(amt) ? Math.round((amt / maxAmt) * 100) : 0;
                return (
                  <div key={bi} className="px-5 py-3.5 flex items-center gap-4">
                    <div className="flex items-center gap-2 w-44 flex-shrink-0">
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${b.dot}`} />
                      <span className="text-xs font-semibold text-gray-700 truncate">{b.label}</span>
                    </div>
                    <div className="flex-1 flex items-center gap-3">
                      <div className="flex-1 bg-gray-100 rounded-full h-2 overflow-hidden">
                        <div
                          className={`h-2 rounded-full transition-all duration-700 ${b.dot}`}
                          style={{ width: `${barW}%` }}
                        />
                      </div>
                      <span className={`text-xs font-bold flex-shrink-0 w-20 text-right ${b.color}`}>
                        {cvt(amt)}
                      </span>
                    </div>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0 ${b.bg} ${b.color}`}>
                      {b.orders.length} {currentLanguage === 'tr' ? 'sipariş' : 'order'}{b.orders.length !== 1 ? (currentLanguage === 'en' ? 's' : '') : ''}
                    </span>
                  </div>
                );
              })}
            </div>
            <div className="px-5 py-2.5 bg-gray-50 border-t border-gray-100 flex justify-between items-center">
              <span className="text-[10px] text-gray-400">
                {currentLanguage === 'tr' ? 'Toplam tahsil edilmemiş' : 'Total outstanding'}
              </span>
              <span className="text-xs font-black text-gray-800">{cvt(unpaidRevenue)}</span>
            </div>
            {tutarsizKova > 0 && (
              <div className="px-5 pb-3 -mt-1">
                <p className="text-[10px] text-amber-600">
                  {currentLanguage === 'tr'
                    ? `${tutarsizKova} siparişin tutarı okunamadı — vade kovaları ve toplam kısmi toplamdır (o siparişler ₺0 sayılmadı).`
                    : `${tutarsizKova} order(s) have an unreadable amount — the aging buckets and the total are partial sums (those orders were not counted as ₺0).`}
                </p>
              </div>
            )}
          </div>
        );
      })()}

      {/* KPI Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {kpis.map((k, i) => {
          const Icon = k.icon;
          return (
            <div key={i} className={`apple-card p-6 ${k.bg} relative`}>
              {/* Currency toggle — only on first card */}
              {i === 0 && !externalCurrency && (
                <button
                  onClick={() => setLocalCurrency(c => c === 'TRY' ? 'USD' : c === 'USD' ? 'EUR' : 'TRY')}
                  className="absolute top-3 right-3 text-[9px] font-bold bg-white/70 px-1.5 py-0.5 rounded-full text-gray-500 hover:bg-white transition-colors border border-gray-200"
                >
                  {currency}
                </button>
              )}
              <div className="flex items-center gap-3 mb-2">
                <Icon className={k.color} size={20} />
                <h3 className="text-sm font-bold text-gray-500">{k.label}</h3>
              </div>
              <p className={`text-3xl font-bold ${k.color}`}>{k.value}</p>
            </div>
          );
        })}
      </div>
      {/* Tutarı okunamayan kayıt varsa KPI'lar KISMİ toplamdır — sessizce eksik göstermek yerine söylenir
          (Net Kâr zaten '—' basar: türetilen sayı tek bir bilinmeyenle bile üretilmez). */}
      {kpiBilinmeyen > 0 && (
        <p className="text-[11px] text-amber-600 flex items-center gap-1 -mt-2">
          <Info size={11} className="flex-shrink-0" />
          {currentLanguage === 'tr'
            ? `${kpiBilinmeyen} kaydın tutarı/maliyeti okunamadı — yukarıdaki toplamlar kısmi, Net Kâr hesaplanamıyor.`
            : `${kpiBilinmeyen} record(s) have an unreadable amount/cost — the totals above are partial and Net Profit cannot be computed.`}
        </p>
      )}

      {/* Invoice / Order Summary */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {[
          { label: currentLanguage === 'tr' ? 'Faturalı Sipariş' : 'Invoiced Orders',   value: siparisSayaclari.faturali,  icon: CheckCircle2, color: 'text-green-600' },
          { label: currentLanguage === 'tr' ? 'Faturasız Sipariş' : 'Uninvoiced',        value: siparisSayaclari.faturasiz, icon: AlertCircle,  color: 'text-orange-500' },
          { label: oc(currentLanguage).toplam_siparis,          value: siparisSayaclari.toplam,    icon: FileText,     color: 'text-blue-600' },
        ].map((s, i) => {
          const Icon = s.icon;
          return (
            <div key={i} className="apple-card p-5 flex items-center gap-4">
              <div className="p-2 bg-gray-50 rounded-xl"><Icon className={s.color} size={22} /></div>
              <div>
                <p className="text-xs font-bold text-gray-400 uppercase tracking-wider">{s.label}</p>
                <p className={`text-2xl font-bold ${s.color}`}>{s.value}</p>
              </div>
            </div>
          );
        })}
      </div>
      {/* Kaynaksız MF (şartname «Mikro bağlantı B» B2 #2): Mikro'da satış faturası olmayan MF siparişi sayaçlara girmedi. */}
      {mfKaynaksizNotu(siparisSayaclari.kaynaksizDisi, currentLanguage) && (
        <p data-mf-kaynaksiz-notu="finans" className="text-[11px] text-amber-700 -mt-2">{mfKaynaksizNotu(siparisSayaclari.kaynaksizDisi, currentLanguage)}</p>
      )}

      {/* ── Phase 109: Cash Flow Forecast ── */}
      {(() => {
        const now109 = new Date();
        const startOfWeek = (d: Date) => {
          const copy = new Date(d);
          copy.setHours(0, 0, 0, 0);
          copy.setDate(copy.getDate() - copy.getDay());
          return copy;
        };
        const weekLabel = (offset: number) => {
          const d = new Date(now109);
          d.setDate(d.getDate() + offset * 7);
          return tarihYaz(d, { month: 'short', day: 'numeric' }, currentLanguage === 'tr' ? 'tr' : 'en');
        };

        // Build 8 weeks: -3 past, current, +4 future
        const weeks = Array.from({ length: 8 }, (_, i) => {
          const weekOffset = i - 3;
          const weekStart = startOfWeek(new Date(now109.getTime() + weekOffset * 7 * 86400000));
          const weekEnd   = new Date(weekStart.getTime() + 7 * 86400000);
          const isCurrent = weekOffset === 0;
          const isFuture  = weekOffset > 0;

          const relevant = orders.filter(o => {
            const raw = o.syncedAt || o.createdAt;
            if (!raw) return false;
            const ms = zamanMs(raw);
            if (ms === null) return false;   // cozulemeyen tarih haftaya sayilmaz
            return ms >= weekStart.getTime() && ms < weekEnd.getTime();
          });

          // Tahsilat izlenmeyen (mikro-fatura turevi) kayitlar nakit akisina
          // "beklenen giris" olarak yazilamaz — o para Mikro'da tahsil edilmis olabilir.
          // Tutarı okunamayan sipariş haftaya ₺0 GİRMEZ, SAYILIR (2026-09-18 hakem turu) —
          // eski `(o.totalPrice || 0)` nakit akışını sessizce eksiltiyordu.
          const izlenen    = relevant.filter(o => odemeTakipli(o));
          const collectedT = toplaBilinen(izlenen.filter(o => o.paid), o => o.totalPrice);
          const expectedT  = toplaBilinen(izlenen.filter(o => !o.paid && o.status !== 'Cancelled'), o => o.totalPrice);
          const inflowT    = isFuture ? expectedT : collectedT;

          return { weekOffset, isCurrent, isFuture, inflowT, inflow: ekranTutari(inflowT), label: weekLabel(weekOffset * 7) };
        });

        // Bilinmeyen hafta ölçeğe girmez; `, 1` sıfıra-bölme koruması (para iddiası değil).
        const maxVal = Math.max(...weeks.map(w => w.inflow).filter(v => Number.isFinite(v)), 1);
        const gelecekHaftalar = weeks.filter(w => w.isFuture);
        const forecastT = tutarBirlestir(...gelecekHaftalar.map(w => w.inflowT));
        const totalForecast = ekranTutari(forecastT);   // EKRAN: kısmi toplam + aşağıdaki not
        const tutarsizHafta = weeks.reduce((s, w) => s + w.inflowT.bilinmeyen, 0);

        return (
          <div className="bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden">
            <div className="px-5 py-4 border-b border-gray-100 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Waves size={16} className="text-blue-400" />
                <h3 className="font-bold text-gray-800">{currentLanguage === 'tr' ? 'Nakit Akış Tahmini' : 'Cash Flow Forecast'}</h3>
              </div>
              <span className="text-[10px] text-gray-400">
                {currentLanguage === 'tr' ? '4 haftalık tahmin' : '4-week projection'} · {cvt(totalForecast)}
              </span>
            </div>
            <div className="px-5 py-4">
              <div className="flex items-end gap-1.5 h-28">
                {weeks.map((w, i) => {
                  // Tutarı hiç bilinmeyen hafta: çubuk çizilmez (0 yükseklik "o hafta para
                  // girmedi" demekti); başlıkta `cvt` zaten '—' basar.
                  const barH = Number.isFinite(w.inflow) && maxVal > 0
                    ? Math.max((w.inflow / maxVal) * 100, w.inflow > 0 ? 8 : 0)
                    : 0;
                  const barColor = w.isCurrent
                    ? 'bg-brand'
                    : w.isFuture
                    ? 'bg-blue-300'
                    : 'bg-emerald-300';
                  return (
                    <div key={i} className="flex-1 flex flex-col items-center gap-1" title={`${w.label}: ${cvt(w.inflow)}`}>
                      <div className="w-full flex flex-col justify-end" style={{ height: '80px' }}>
                        <div
                          className={`w-full rounded-t-md transition-all duration-500 ${barColor} ${w.isFuture ? 'opacity-60' : ''}`}
                          style={{ height: `${barH}%` }}
                        />
                      </div>
                      <span className={`text-[8px] font-bold text-center leading-tight ${w.isCurrent ? 'text-brand' : 'text-gray-400'}`}>
                        {w.label}
                      </span>
                    </div>
                  );
                })}
              </div>
              <div className="flex items-center gap-4 mt-3 pt-3 border-t border-gray-50">
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-emerald-300 flex-shrink-0" />
                  <span className="text-[10px] text-gray-400">{currentLanguage === 'tr' ? 'Tahsil edilen' : 'Collected'}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-brand flex-shrink-0" />
                  <span className="text-[10px] text-gray-400">{oc(currentLanguage).bu_hafta}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-300 flex-shrink-0" />
                  <span className="text-[10px] text-gray-400">{oc(currentLanguage).beklenen}</span>
                </div>
              </div>
              {tutarsizHafta > 0 && (
                <p className="text-[10px] text-amber-600 mt-2">
                  {currentLanguage === 'tr'
                    ? `${tutarsizHafta} siparişin tutarı okunamadı — haftalık çubuklar ve 4 haftalık tahmin kısmi toplamdır.`
                    : `${tutarsizHafta} order(s) have an unreadable amount — the weekly bars and the 4-week projection are partial sums.`}
                </p>
              )}
            </div>
          </div>
        );
      })()}

      {/* Recent Invoices Table */}
      <div className="apple-card overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center gap-2">
          <Clock size={16} className="text-gray-400" />
          <h3 className="font-bold text-gray-800">{currentLanguage === 'tr' ? 'Son Siparişler / Faturalar' : 'Recent Orders / Invoices'}</h3>
          <span className="ml-auto text-xs text-gray-400">{currentLanguage === 'tr' ? 'Son 10 kayıt' : 'Last 10 records'}</span>
        </div>
        {recentOrders.length === 0 ? (
          <div className="p-12 text-center">
            <FileText className="mx-auto mb-3 text-gray-300" size={40} />
            <p className="text-gray-400 text-sm">{oc(currentLanguage).henuz_siparis_verisi_yok}</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-gray-50 border-b border-gray-100">
                  {[
                    {k:'shopifyOrderId', label: currentLanguage==='tr'?'Sipariş No':'Order #', align:'text-left', cls:''},
                    {k:'customerName', label: oc(currentLanguage).musteri, align:'text-left', cls:'hidden sm:table-cell'},
                    {k:'totalPrice', label: oc(currentLanguage).tutar, align:'text-right', cls:''},
                    {k:'status', label: oc(currentLanguage).durum, align:'text-center', cls:''},
                    {k:'date', label: oc(currentLanguage).tarih, align:'text-center', cls:'hidden md:table-cell'},
                  ].map(({k, label, align, cls}) => {
                    const active = sort.key === k;
                    return (
                      <th key={k} onClick={() => toggleSort(k)} className={`py-3 px-5 ${align} text-[10px] font-bold uppercase tracking-wider cursor-pointer select-none transition-colors ${cls} ${active?'text-brand':'text-gray-400 hover:text-gray-600'}`}>
                        {label} <span className={active?'opacity-100':'opacity-25'}>{active?(sort.dir==='asc'?'↑':'↓'):'↕'}</span>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {recentOrders.map((o, i) => (
                  <tr key={o.id || i} className="hover:bg-gray-50/50 transition-all">
                    <td className="py-3.5 px-5 font-mono text-xs text-gray-600">
                      {gorunenSiparisNo(o)}
                    </td>
                    <td className="py-3.5 px-5 font-medium text-gray-800 hidden sm:table-cell">{o.customerName || '—'}</td>
                    <td className="py-3.5 px-5 text-right font-bold text-gray-900">
                      {cvt(o.totalPrice)}
                    </td>
                    <td className="py-3.5 px-5 text-center">
                      <span className={`text-[10px] font-bold px-2 py-1 rounded-full ${statusColor(o.status)}`}>
                        {statusLabel(o.status)}
                      </span>
                    </td>
                    <td className="py-3.5 px-5 text-center hidden md:table-cell">
                      {o.hasInvoice
                        ? <CheckCircle2 size={16} className="text-green-500 mx-auto" />
                        : <Clock size={16} className="text-gray-300 mx-auto" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </motion.div>
  );
};

export default FinancePanel;
