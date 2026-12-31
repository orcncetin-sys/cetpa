import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  LineChart, Line, BarChart, Bar, PieChart, Pie, Cell,
  XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer,
} from 'recharts';
import { format, subMonths, startOfMonth } from 'date-fns';
import { tr as trLocale, enUS } from 'date-fns/locale';
import { TrendingUp, TrendingDown, ShoppingCart, Users, Package, DollarSign } from 'lucide-react';
import { zamanMs } from '../utils/zaman';
import { siparisTarih, siparisTutari } from '../utils/siparis';
import { toplaBilinen, ekranTutari, tamTutar } from '../utils/para';
import { urunSatislari, kalemTutari, kdvDahilKalemVar, type SatisSatiri } from '../utils/pano/stokSevkiyat';
import { aktifAdayMi, adayDonusumOrani, stokDurumu } from '../utils/pano/finansKpi';
import { kapsamNotu } from '../utils/rapor/kapsamNotu';
import { rc } from '../i18n/rapor';

interface Order {
  status?: string;
  syncedAt?: unknown;   // kanonik src/types.ts ile ayni (bkz. zamanMs)
  /** NaN/eksik = BİLİNMİYOR. `siparisTutari` ile oku — `Number(x) || 0` sahte sifir uretir. */
  totalPrice?: unknown;
  /** Mikro faturasindan turetilen sentetik siparis ikisini de yazar (RaporlarPage). */
  totalAmount?: unknown;
  assignedTo?: string | null;   // kanonik tipte null da olabiliyor
  customerId?: string;
  customerName?: string;
  // 08.12.2026: eski `items` / `qty` kanonik tipte YOK (src/types.ts `lineItems` / `quantity`); ürün grafiği hiç çizilmiyordu.
  lineItems?: readonly SatisSatiri[] | null;
}

interface Lead {
  status?: string;
  createdAt?: unknown;  // kanonik src/types.ts ile ayni (bkz. zamanMs)
  value?: number;
  source?: string;
}

interface InventoryItem {
  name?: string;
  stockLevel?: number;
  // `stokDurumu`nun okuduğu zincirler (08.12.2026): seviye `stockLevel → stock`, eşik `lowStockThreshold → minStock`.
  stock?: unknown;
  lowStockThreshold?: unknown;
  minStock?: unknown;
  prices?: Record<string, number>;
}

interface AnalyticsPanelProps {
  orders: Order[];
  /** İptaller DÂHİL ham liste: durum dağılımı ve boş durum kapısı (şartname «iptal raporlar» IR2). */
  tumSiparisler: Order[];
  leads?: Lead[];
  inventory?: InventoryItem[];
  currentLanguage: 'tr' | 'en';
}

const BRAND = '#ff4000';
const COLORS = ['#ff4000', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899'];

// YEREL `toDate` KALDIRILDI (2026-08-26). `if (!val) return new Date()` yuzunden
// tarihi COZULEMEYEN her siparis "SIMDI" sayiliyordu; asagidaki
// `>= thisMonth` suzgeci de onu ICINDE BULUNULAN AYIN CIROSUNA katiyordu.
// Yani Mikro'dan syncedAt'siz gelen kayitlar bu ayin gelirini SISIRIYORDU.
// `zamanMs` cozemezse null doner (asla "simdi"); cagri yerleri artik disliyor.

const AnalyticsPanel: React.FC<AnalyticsPanelProps> = ({
  orders = [],
  tumSiparisler,
  leads = [],
  inventory = [],
  currentLanguage,
}) => {
  const t = currentLanguage === 'tr';
  const locale = t ? trLocale : enUS;

  /* ── KPI cards ── */
  const kpis = useMemo(() => {
    const activeOrders = orders.filter(o => o.status !== 'Cancelled');

    const now = new Date();
    const thisMonth = startOfMonth(now);
    const lastMonth = startOfMonth(subMonths(now, 1));

    // Tarihi cozulemeyen siparis HICBIR aya sayilmaz (eskiden hepsi bu aya
    // dusuyordu). Bir aya ait oldugu bilinmiyorsa o ayin cirosu olarak
    // gosterilemez — CLAUDE.md: "sahte kesinlik gosterme".
    // 2026-09-04: tarih artik `siparisTarihMs` ile cozuluyor (syncedAt -> createdAt
    // -> orderDate). Yalniz `syncedAt` okundugunda Mikro faturasindan turetilen
    // siparisler hicbir aya girmiyor ama totalRevenue'ya giriyordu; aylik toplamlar
    // genel toplami tutmuyordu.
    //
    // TUTAR 2026-09-18 (delta turu): eski `reduce((s, o) => s + (Number(o.totalPrice) || 0), 0)`
    // tutari BILINMEYEN siparisi (RaporlarPage Mikro faturasini `totalPrice: f.tutar` ile
    // sentetik siparise ceviriyor; hook artik NaN veriyor) ₺0'lik GERCEK bir satis sayiyordu.
    // Ayni sayfanin Genel sekmesi o kaydi "N kayit tutarsiz" diye sayarken Analitik sekmesi
    // sessizce ₺0 basiyordu — iki sekme ayni veriyi farkli gosteriyordu (yarim duzeltme).
    // Artik `toplaBilinen`: bilinmeyen toplama girmez, SAYILIR; ekran `ekranTutari` ile.
    const toplamT = toplaBilinen(activeOrders, siparisTutari);
    const buAyT = toplaBilinen(
      activeOrders.filter(o => { const d = siparisTarih(o); return !!d && d.getTime() >= thisMonth.getTime(); }),
      siparisTutari,
    );
    const gecenAyT = toplaBilinen(
      activeOrders.filter(o => { const d = siparisTarih(o); return !!d && d.getTime() >= lastMonth.getTime() && d.getTime() < thisMonth.getTime(); }),
      siparisTutari,
    );

    // BUYUME bir TURETMEDIR (para.ts `tamTutar`): bir ayin tek bir siparisi bile bilinmiyorsa
    // "kismi bu ay / tam gecen ay" orani bir buyume degil, bilinmeyen kadar yanlis bir sayidir.
    // Payda bilinmiyor ya da ≤ 0 ise null → '—' ("%0 buyume" basilmaz; eskiden 0 basiyordu).
    const buAyTam = tamTutar(buAyT), gecenAyTam = tamTutar(gecenAyT);
    const revenueGrowth = Number.isFinite(buAyTam) && Number.isFinite(gecenAyTam) && gecenAyTam > 0
      ? ((buAyTam - gecenAyTam) / gecenAyTam) * 100
      : null;

    // 08.12.2026: eski satırlar var olmayan 'Won' / 'Lost' durumlarına bakıyordu ('Closed Won' dönüşmüş sayılmıyor,
    // 'Closed Won' / 'Closed Lost' aktif sayılıyordu). Tek kaynak `pano/finansKpi` (Genel sekmesi «Lead Dönüşüm %» ile
    // aynı pay / payda); payda 0 ise oran null, «0% dönüşüm» basılmaz.
    const activeLeads = leads.filter(a => aktifAdayMi(a));
    const conversionRate = adayDonusumOrani(leads).oran;

    // 08.12.2026: eski satır sabit 5 eşiğiyle sayıyor (ürünün kendi eşiğini yok sayıyor), seviyesi okunamayan kartı sıfır
    // stok sayıp kritik gösteriyordu. Tek tanım `stokDurumu` (Genel Bakış «Düşük Stok» ile aynı sayı); okunamayanlar kartın notunda.
    const stok = stokDurumu(inventory);
    const lowStockCount = stok.esikAltinda.length;

    return {
      // `totalRevenue` JSX'te basilmiyor (HEAD'de de basilmiyordu) — sozlesmeyi bozmamak icin
      // ekran sozlesmesiyle hesaplanip birakildi; tuketicisi olursa '—' davranisi hazir.
      totalRevenue: ekranTutari(toplamT),
      thisMonthRevenue: ekranTutari(buAyT),
      tutarsizBuAy: buAyT.bilinmeyen,
      tutarsizToplam: toplamT.bilinmeyen,
      revenueGrowth,
      activeLeads: activeLeads.length,
      conversionRate,
      totalOrders: activeOrders.length,
      lowStockCount,
      stokSeviyesiBilinmeyen: stok.seviyesiBilinmeyen,
      stokEsigiBilinmeyen: stok.esigiBilinmeyen,
    };
  }, [orders, leads, inventory]);

  /* ── Monthly revenue trend (last 6 months) ── */
  const revenueByMonth = useMemo(() => {
    const months: { name: string; date: Date; revenue: number; orders: number; bilinmeyen: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = subMonths(new Date(), i);
      months.push({
        name: format(d, 'MMM', { locale }),
        date: startOfMonth(d),
        revenue: 0,
        orders: 0,
        bilinmeyen: 0,
      });
    }
    orders.filter(o => o.status !== 'Cancelled').forEach(o => {
      const d = siparisTarih(o);
      if (!d) return;            // aylik grafige tarihsiz kayit girmez
      const idx = months.findIndex(m => format(d, 'MMM yyyy') === format(m.date, 'MMM yyyy'));
      if (idx !== -1) {
        // Tutari bilinmeyen siparis ciroya ₺0 olarak EKLENMEZ, ayri sayilir (eski
        // `Number(o.totalPrice) || 0` onu gercek bir ₺0 satis yapiyordu). Siparis SAYISI
        // yine artar — siparisin varligi biliniyor, yalniz tutari bilinmiyor.
        const v = siparisTutari(o);
        if (Number.isFinite(v)) months[idx].revenue += v; else months[idx].bilinmeyen += 1;
        months[idx].orders += 1;
      }
    });
    return months;
  }, [orders, locale]);

  /** Son 6 ayda tutari okunamayan siparis adedi — ciro cizgisinin altindaki not. */
  const aylikBilinmeyen = revenueByMonth.reduce((s, m) => s + m.bilinmeyen, 0);

  /* ── Order status distribution ── */
  const orderStatusData = useMemo(() => {
    const map: Record<string, number> = {};
    tumSiparisler.forEach(o => {
      const s = o.status || 'Unknown';
      map[s] = (map[s] || 0) + 1;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [tumSiparisler]);

  /* ── Lead source distribution ── */
  const leadSourceData = useMemo(() => {
    const map: Record<string, number> = {};
    leads.forEach(l => {
      const s = l.source || (t ? 'Diğer' : 'Other');
      map[s] = (map[s] || 0) + 1;
    });
    return Object.entries(map).map(([name, value]) => ({ name, value }));
  }, [leads, t]);

  /* ── Top 5 products by revenue ── */
  // 08.12.2026: eski gövde olmayan `o.items` / `item.qty` alanlarını okuyordu, kart hiç çizilmiyordu. «Ürün Performansı»
  // ile AYNI kaynak (`urunSatislari` + `kalemTutari`): Mikro türevi kalem `price` taşımaz, tutarı `netTutar` / `total`da.
  // Liste ciroya göre azalan gelir; cirosu hiç bilinmeyen ürün ₺0 çubuğu olarak çizilmez.
  const iptalsiz = useMemo(() => orders.filter(o => o.status !== 'Cancelled'), [orders]);
  const topProducts = useMemo(() =>
    urunSatislari(iptalsiz, { baslikYedegi: true, tutarSec: kalemTutari })
      .map(u => ({ ad: u.ad ?? (t ? 'Bilinmiyor' : 'Unknown'), revenue: ekranTutari(u.ciro) }))
      .filter(u => Number.isFinite(u.revenue))
      .slice(0, 5)
      .map(({ ad, revenue }) => ({ name: ad.length > 18 ? ad.slice(0, 16) + '…' : ad, revenue })),
  [iptalsiz, t]);
  // Dipnot kapısı «Ürün Performansı» ile aynı: eski Mikro kalemi yalnız KDV dâhil `total` taşır, native kalem KDV hariçtir.
  const kdvDahilKalem = useMemo(() => kdvDahilKalemVar(iptalsiz), [iptalsiz]);

  // Bilinmeyen tutar '—' (eskiden `NaN.toFixed(0)` → "₺NaN"); bilinen degerlerde bicim AYNEN ayni.
  const fmt = (n: number) => !Number.isFinite(n)
    ? '—'
    : n >= 1_000_000
    ? `₺${(n / 1_000_000).toFixed(1)}M`
    : n >= 1_000
    ? `₺${(n / 1_000).toFixed(0)}K`
    : `₺${n.toFixed(0)}`;

  const KPICard = ({ icon: Icon, label, value, sub, up, not }: { icon: React.ElementType; label: string; value: string; sub?: string; up?: boolean; not?: string }) => (
    <div className="apple-card p-5 flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <div className="w-9 h-9 rounded-xl bg-brand/10 flex items-center justify-center">
          <Icon className="w-4.5 h-4.5 text-brand" />
        </div>
        {sub && (
          <span className={`text-[11px] font-bold flex items-center gap-0.5 ${up ? 'text-emerald-500' : 'text-red-400'}`}>
            {up ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}
            {sub}
          </span>
        )}
      </div>
      <p className="text-[11px] text-gray-400 font-medium">{label}</p>
      <p className="text-2xl font-black text-gray-900 leading-none">{value}</p>
      {not && <p className="text-[10px] text-amber-600 leading-tight">{not}</p>}
    </div>
  );

  // Yalnız iptal siparişi olan kiracıda durum pastası yine çizilir → ham listeye bakılır.
  const hasData = tumSiparisler.length > 0 || leads.length > 0;

  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="space-y-6 pb-8">

      {/* KPI row */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard
          icon={DollarSign}
          label={t ? 'Bu Ay Ciro' : 'This Month Revenue'}
          value={fmt(kpis.thisMonthRevenue)}
          // Buyume hesaplanamiyorsa rozet HIC basilmaz ('—' yerine "+0%" gostermek sahte kesinlikti).
          sub={kpis.revenueGrowth === null ? undefined : `${kpis.revenueGrowth >= 0 ? '+' : ''}${kpis.revenueGrowth.toFixed(0)}%`}
          up={kpis.revenueGrowth !== null && kpis.revenueGrowth >= 0}
          not={kpis.tutarsizBuAy > 0
            ? (t ? `${kpis.tutarsizBuAy} kayıt tutarsız — toplama girmedi` : `${kpis.tutarsizBuAy} records without amount — excluded`)
            : undefined}
        />
        <KPICard
          icon={ShoppingCart}
          label={t ? 'Toplam Sipariş' : 'Total Orders'}
          value={String(kpis.totalOrders)}
          not={kpis.tutarsizToplam > 0
            ? (t ? `${kpis.tutarsizToplam} kaydın tutarı bilinmiyor — ciro toplamlarına girmedi` : `${kpis.tutarsizToplam} record(s) without amount — excluded from revenue totals`)
            : undefined}
        />
        <KPICard
          icon={Users}
          label={t ? 'Aktif Lead' : 'Active Leads'}
          value={String(kpis.activeLeads)}
          // Oran hesaplanamıyorsa rozet HİÇ basılmaz (ciro büyümesi kartıyla aynı kalıp; «0% dönüşüm» sahte kesinlikti).
          sub={kpis.conversionRate === null ? undefined : `${kpis.conversionRate}% ${t ? 'dönüşüm' : 'conv.'}`}
          up={kpis.conversionRate !== null && kpis.conversionRate > 20}
        />
        <KPICard
          icon={Package} label={t ? 'Kritik Stok' : 'Low Stock'} value={String(kpis.lowStockCount)} up={kpis.lowStockCount === 0}
          // 08.12.2026: seviyesi ya da eşiği okunamayan kart sayıya girmediği için onlar varken «Sorun yok» denmez (rozet basılmaz).
          sub={kpis.lowStockCount > 0 ? (t ? 'Ürün' : 'items') : kpis.stokSeviyesiBilinmeyen + kpis.stokEsigiBilinmeyen === 0 ? (t ? 'Sorun yok' : 'All clear') : undefined}
          // Genel Bakış «Düşük Stok» kartıyla aynı not (GenelOzet `dusukStokNotu`).
          not={kapsamNotu(
            { miktarsiz: kpis.stokSeviyesiBilinmeyen, esiksiz: kpis.stokEsigiBilinmeyen },
            { birim: 'urun', dil: currentLanguage, sonuc: t ? 'sayıya dâhil değil' : 'not included in the count' },
          ) ?? undefined}
        />
      </div>

      {!hasData && (
        <div className="apple-card p-12 text-center space-y-3">
          <div className="w-16 h-16 bg-gray-100 rounded-2xl flex items-center justify-center mx-auto">
            <TrendingUp className="w-8 h-8 text-gray-300" />
          </div>
          <p className="font-bold text-gray-400">{t ? 'Henüz veri yok' : 'No data yet'}</p>
          <p className="text-sm text-gray-300">{t ? 'Sipariş ve lead ekledikçe grafikler burada görünür.' : 'Charts will appear as you add orders and leads.'}</p>
        </div>
      )}

      {hasData && (
        <>
          {/* Revenue + Orders trend */}
          <div className="apple-card p-6">
            <h3 className="font-bold text-gray-800 text-sm mb-5">{t ? 'Aylık Ciro & Sipariş Trendi (Son 6 Ay)' : 'Monthly Revenue & Orders (Last 6 Months)'}</h3>
            {aylikBilinmeyen > 0 && (
              <p className="text-[10px] text-amber-600 -mt-3 mb-3">
                {t ? `${aylikBilinmeyen} siparişin tutarı okunamadı — ciroya girmedi, sipariş sayısında var` : `${aylikBilinmeyen} order(s) with unreadable amount — excluded from revenue, counted in orders`}
              </p>
            )}
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={revenueByMonth} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                  <YAxis yAxisId="left" tick={{ fontSize: 11 }} tickFormatter={v => v >= 1000 ? `${(v/1000).toFixed(0)}K` : String(v)} />
                  <YAxis yAxisId="right" orientation="right" tick={{ fontSize: 11 }} />
                  <Tooltip formatter={(val, name) => [name === 'revenue' ? fmt(Number(val)) : val, name === 'revenue' ? (t ? 'Ciro' : 'Revenue') : (t ? 'Sipariş' : 'Orders')]} />
                  <Legend formatter={(val) => val === 'revenue' ? (t ? 'Ciro' : 'Revenue') : (t ? 'Sipariş' : 'Orders')} />
                  <Line yAxisId="left" type="monotone" dataKey="revenue" stroke={BRAND} strokeWidth={2.5} dot={{ fill: BRAND, r: 4 }} />
                  <Line yAxisId="right" type="monotone" dataKey="orders" stroke="#0ea5e9" strokeWidth={2} strokeDasharray="4 2" dot={{ fill: '#0ea5e9', r: 3 }} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Order status donut */}
            <div className="apple-card p-6">
              <h3 className="font-bold text-gray-800 text-sm mb-5">{t ? 'Sipariş Durumları' : 'Order Status Distribution'}</h3>
              {orderStatusData.length > 0 ? (
                <div className="h-52 flex items-center gap-4">
                  <ResponsiveContainer width="55%" height="100%">
                    <PieChart>
                      <Pie data={orderStatusData} dataKey="value" cx="50%" cy="50%" innerRadius={45} outerRadius={75} paddingAngle={3}>
                        {orderStatusData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                  <div className="flex-1 space-y-2">
                    {orderStatusData.map((d, i) => (
                      <div key={d.name} className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
                          <span className="text-[11px] text-gray-600 truncate max-w-[80px]">{d.name}</span>
                        </div>
                        <span className="text-[11px] font-bold text-gray-800">{d.value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="h-52 flex items-center justify-center text-gray-300 text-sm">{t ? 'Sipariş yok' : 'No orders'}</div>
              )}
            </div>

            {/* Lead source bar */}
            <div className="apple-card p-6">
              <h3 className="font-bold text-gray-800 text-sm mb-5">{t ? 'Lead Kaynakları' : 'Lead Sources'}</h3>
              {leadSourceData.length > 0 ? (
                <div className="h-52">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={leadSourceData} layout="vertical" margin={{ left: 0, right: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f0f0f0" />
                      <XAxis type="number" tick={{ fontSize: 10 }} />
                      <YAxis dataKey="name" type="category" tick={{ fontSize: 10 }} width={72} />
                      <Tooltip />
                      <Bar dataKey="value" radius={[0, 6, 6, 0]}>
                        {leadSourceData.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="h-52 flex items-center justify-center text-gray-300 text-sm">{t ? 'Lead yok' : 'No leads'}</div>
              )}
            </div>
          </div>

          {/* Top products */}
          {topProducts.length > 0 && (
            <div className="apple-card p-6">
              <h3 className="font-bold text-gray-800 text-sm mb-5">{t ? 'En Çok Satan Ürünler (Ciro)' : 'Top Products by Revenue'}</h3>
              <div className="h-52">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={topProducts} margin={{ top: 0, right: 4, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                    <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                    <YAxis tick={{ fontSize: 10 }} tickFormatter={v => v >= 1000 ? `${(v/1000).toFixed(0)}K` : String(v)} />
                    <Tooltip formatter={v => [fmt(Number(v)), t ? 'Ciro' : 'Revenue']} />
                    <Bar dataKey="revenue" fill={BRAND} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
              {kdvDahilKalem && (
                <p className="text-[10px] text-gray-400 mt-1">{rc(currentLanguage).mikro_faturasindan_tureyen_kalemlerde_satir_tuta}</p>
              )}
            </div>
          )}
        </>
      )}
    </motion.div>
  );
};

export default AnalyticsPanel;
