/**
 * DemandForecastPanel.tsx — AI Demand Forecast & Cash-Flow Projection
 *
 * Reads the last 90 days of orders + current inventory from Firestore,
 * sends a compact digest to Gemini, and renders demand trends,
 * a 3-month cash-flow bar chart (recharts), reorder alerts, and
 * actionable recommendations.
 */

import { sayiBicimleyici } from '../utils/recharts';
import { kisaTutar, paraYaz } from '../utils/currency';
import { bilinenSayi } from '../utils/para';
import { katla } from '../utils/arama';
import { useState } from 'react';
import {
  TrendingUp, RefreshCw, AlertCircle, Package,
  DollarSign, ChevronDown, ChevronUp,
} from 'lucide-react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, Cell,
} from 'recharts';
import { collection, getDocs, query, where, limit, Timestamp } from '../lib/dbClient';
import { zamanDate, ayAnahtari, bugunAnahtari } from '../utils/zaman';
import { auth, db } from '../firebase';
import { gibReddedildi } from '../lib/gibDurum';
import { mfKaynaksizMi } from '../lib/mfKaynagi';
import { siparisIptalMi } from '../utils/siparis';
import { alisIadesiBasligiMi } from '../lib/alisIadesi';
import { oc } from '../i18n/ortak';

// ── Types ─────────────────────────────────────────────────────────────────────

interface TopProduct {
  name: string;
  units: number;
  trend: 'up' | 'down' | 'stable';
}

interface CashFlowMonth {
  month: string;       // "YYYY-MM"
  projected: number;
}

interface ReorderAlert {
  product: string;
  currentStock: number;
  recommendedReorder: number;
}

interface ForecastData {
  summary: string;
  topProducts: TopProduct[];
  cashFlow: CashFlowMonth[];
  recommendations: string[];
  reorderAlerts: ReorderAlert[];
}

// ── Helpers ───────────────────────────────────────────────────────────────────

// Stok bağlamı (08.12.2026). Stok alanı `stockLevel`dır (Mikro aktarımı yalnız onu yazar); eski `quantity` yalnız sayımda
// yazılan bayat alandır, okunmaz. Bilinmeyen stok 0 değildir: `null` taşınır, modele «?» gider, o ürüne uyarı basılmaz.
type StokKarti = { name?: string; sku?: string; stockLevel?: number | null };
interface UrunStogu { name: string; stok: number | null }

/**
 * Talep listesindeki her ürünün sistemdeki stoğu. Talep ada göre toplandığı için aynı adlı kartların stoğu da toplanır;
 * kart yoksa ya da kartlardan birinin stoğu bilinmiyorsa `null`. Adı çözülemeyen harekette anahtar stok kodudur (sku ile de aranır).
 */
export function urunStoklari(urunAdlari: string[], envanter: StokKarti[]): UrunStogu[] {
  return urunAdlari.map(name => {
    const kartlar = envanter.filter(i => i.name === name || i.sku === name);
    const bilinir = kartlar.length > 0 && kartlar.every(i => bilinenSayi(i.stockLevel));
    return { name, stok: bilinir ? kartlar.reduce((t, i) => t + Number(i.stockLevel), 0) : null };
  });
}

/** Sunucu istemine giden stok satırı: yalnız talep listesindeki ürünler, bilinmeyen stok «?». */
export function stokBaglami(stoklar: UrunStogu[]): string {
  return stoklar.map(s => `${s.name} (${s.stok ?? '?'} units)`).join('; ');
}

/**
 * Modelin döndürdüğü uyarılardan yalnız stoğu BİLİNEN ürününkiler kalır; `currentStock` modelin yazdığı sayı değil sistemdeki
 * stoktur (yanıt şemasında alan zorunlu olduğu için model stoğu bilmediği üründe de sayı döndürür).
 */
export function uyarilariStoklaEsle(uyarilar: ReorderAlert[] | undefined, stoklar: UrunStogu[]): ReorderAlert[] {
  return (uyarilar ?? []).flatMap(u => {
    const s = stoklar.find(x => katla(x.name) === katla(u.product));
    return s && s.stok !== null ? [{ ...u, product: s.name, currentStock: s.stok }] : [];
  });
}

function trendBadge(trend: 'up' | 'down' | 'stable') {
  const cfg = {
    up:     { cls: 'bg-emerald-100 text-emerald-700', label: '↑' },
    down:   { cls: 'bg-red-100 text-red-600',         label: '↓' },
    stable: { cls: 'bg-gray-100 text-gray-500',       label: '→' },
  }[trend];
  return (
    <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

interface DemandForecastPanelProps {
  currentLanguage?: string;
}

export default function DemandForecastPanel({ currentLanguage = 'tr' }: DemandForecastPanelProps) {
  const tr = currentLanguage === 'tr';
  const [loading,  setLoading]  = useState(false);
  const [forecast, setForecast] = useState<ForecastData | null>(null);
  const [error,    setError]    = useState<string | null>(null);
  const [showRaw,  setShowRaw]  = useState(false);

  const generate = async () => {
    setLoading(true); setError(null); setForecast(null);

    try {
      // ── 1. Fetch last 90 days of orders & mikroFaturalar ────────────────
      const since90 = Timestamp.fromDate(new Date(Date.now() - 90 * 86_400_000));
      const since90Iso = new Date(Date.now() - 90 * 86_400_000).toISOString();
      
      const ordersQ  = query(collection(db, 'orders'), where('syncedAt', '>=', since90));
      const mFaturaQ = query(collection(db, 'mikroFaturalar'), where('cha_tarihi', '>=', since90Iso));
      
      // Mikro stok ÇIKIŞLARI (sth_tip=1=satış) — ürün-bazlı talep için (fatura
      // başlığında satır yok, per-ürün STOK_HAREKETLERI'nden gelir).
      const mHareketQ = query(collection(db, 'inventoryMovements'), where('sth_tip', '==', 1), limit(10000));
      const [ordersSnap, invSnap, mFaturaSnap, mHareketSnap] = await Promise.all([
        getDocs(ordersQ),
        getDocs(collection(db, 'inventory')),
        getDocs(mFaturaQ),
        getDocs(mHareketQ),
      ]);

      type RawOrder = {
        id: string; customerName: string; totalPrice: number; status: string; source?: unknown; mfKaynaksiz?: unknown;
        lineItems?: { title?: string; name?: string; sku?: string; quantity: number; price: number }[];
        syncedAt?: { toDate?: () => Date };
      };
      type RawInv = { id: string; name: string; sku?: string; stockLevel?: number | null };

      // İptal sipariş talep değildir (K2): döngü, modele giden adet ve «veri yok» kapısı bu listeden.
      const orders   = ordersSnap.docs.map(d => ({ id: d.id, ...d.data() } as RawOrder)).filter(o => !siparisIptalMi(o));
      const inventory = invSnap.docs.map(d => ({ id: d.id, ...d.data() } as RawInv));
      // Alıcının reddettiği e-Fatura (GİB 2002) talep/ciro sayılmaz — useMikroFaturalar ile aynı kural (lib/gibDurum).
      const mikroFaturalar = mFaturaSnap.docs.map(d => d.data()).filter(f => !gibReddedildi(f as Record<string, unknown>));
      const mikroHareketler = mHareketSnap.docs.map(d => d.data());

      if (orders.length === 0 && mikroFaturalar.length === 0 && mikroHareketler.length === 0) {
        setError(tr ? 'Son 90 günde veri bulunamadı. Önce kayıt oluşturun.' : 'No orders or invoices found in the last 90 days.');
        return;
      }

      // ── 2. Aggregate product demand & monthly revenue ────────────────────
      const productMap: Record<string, { units: number; revenue: number; byMonth: Record<string, number> }> = {};
      const monthlyRevenue: Record<string, number> = {};
      // Tutarı okunamayan sipariş/fatura ciroya ₺0 olarak EKLENMEZ, ay bazında SAYILIR (2026-09-18
      // delta turu). Eski `(o.totalPrice || 0)` / `(Number(f.cha_meblag) || 0)` bunları gerçek ₺0 satış
      // sayıyor ve eksik ayı Gemini'ye kesin bir sayı gibi veriyordu; aynı faturayı muhasebe sekmeleri
      // '—' + "N kayıt tutarsız" diye gösteriyor (yarım düzeltme sınıfı). Not prompt'a da düşer.
      const monthlyBilinmeyen: Record<string, number> = {};
      const tutarsizSay = (mon: string) => { monthlyBilinmeyen[mon] = (monthlyBilinmeyen[mon] ?? 0) + 1; };

      for (const o of orders) {
        // Tarihsiz sipariş BUGÜN'e sayılmaz (eski `?? new Date()` cari ayı şişiriyordu) — hesaptan düşer.
        const mon = ayAnahtari(o.syncedAt);
        if (!mon) continue;
        // B2 (şartname «Mikro bağlantı B»): işaretli kaynaksız MF ciro projeksiyonuna girmez (ürün talebi adedi aşağıda değişmez).
        if (mfKaynaksizMi(o)) { /* ciro dışı */ }
        else if (bilinenSayi(o.totalPrice)) monthlyRevenue[mon] = (monthlyRevenue[mon] ?? 0) + Number(o.totalPrice);
        else tutarsizSay(mon);

        for (const item of o.lineItems ?? []) {
          const name = item.title ?? item.name ?? item.sku ?? 'Unknown';
          productMap[name] ??= { units: 0, revenue: 0, byMonth: {} };
          productMap[name].units   += item.quantity;
          productMap[name].revenue += item.quantity * item.price;
          productMap[name].byMonth[mon] = (productMap[name].byMonth[mon] ?? 0) + item.quantity;
        }
      }

      // Add Mikro sales invoices (cha_tip === 0) to revenue projection
      for (const f of mikroFaturalar) {
        // Tedarikçiye kesilen iade faturası ciro projeksiyonuna girmez (31.12.2026).
        if (Number(f.cha_tip) === 0 && Number(f.cha_iptal ?? 0) === 0 && !alisIadesiBasligiMi(f as Record<string, unknown>)) {
          const dStr = String(f.cha_tarihi || '');
          if (dStr.length >= 7) {
            const mon = dStr.slice(0, 7); // 'YYYY-MM'
            // Ham okuma (hook yok): meblağı NULL/bozuk fatura ciroya ₺0 girmez, o ayın sayacına yazılır.
            if (bilinenSayi(f.cha_meblag)) monthlyRevenue[mon] = (monthlyRevenue[mon] ?? 0) + Number(f.cha_meblag);
            else tutarsizSay(mon);
          }
        }
      }

      // Mikro stok çıkışları (satış) → ürün-bazlı talep. Son 90 gün; ad inventory'den
      // (sth_stok_kod → sku), çözülemezse kod. Revenue EKLENMEZ (mikroFaturalar'da var,
      // çift sayım olmasın) — yalnız units (talep) sinyali.
      const cutoff90 = Date.now() - 90 * 86_400_000;
      for (const m of mikroHareketler) {
        const raw = m as Record<string, unknown>;
        const sku = String(raw.sth_stok_kod ?? '');
        if (!sku) continue;
        const dt = zamanDate(raw.sth_tarih);
        const mon = ayAnahtari(dt);
        if (!dt || !mon || dt.getTime() < cutoff90) continue;
        const qty = Math.abs(Number(raw.sth_miktar) || 0);
        if (!qty) continue;
        const name = inventory.find(p => p.sku === sku)?.name ?? sku;
        productMap[name] ??= { units: 0, revenue: 0, byMonth: {} };
        productMap[name].units += qty;
        productMap[name].byMonth[mon] = (productMap[name].byMonth[mon] ?? 0) + qty;
      }

      const topProducts = Object.entries(productMap)
        .sort((a, b) => b[1].units - a[1].units)
        .slice(0, 8)
        .map(([name, d]) => ({
          name,
          units: d.units,
          months: Object.entries(d.byMonth).sort().map(([m, u]) => `${m}:${u}`).join('|'),
        }));

      // Yalnız tutarsız kaydı olan ay da listede GÖRÜNÜR ('—' + sayaç): eskiden o ay ya hiç
      // görünmüyor ya da ₺0 olarak geçiyordu, model "o ay satış yoktu" diye okuyordu.
      const monthlyArr = [...new Set([...Object.keys(monthlyRevenue), ...Object.keys(monthlyBilinmeyen)])].sort()
        .map(m => {
          const bilinmeyen = monthlyBilinmeyen[m] ?? 0;
          const tutar = m in monthlyRevenue ? paraYaz(monthlyRevenue[m], { ondalik: 0 }) : '—';
          return bilinmeyen > 0 ? `${m}: ${tutar} (${bilinmeyen} ${tr ? 'kaydın tutarı bilinmiyor, dahil değil' : 'record(s) with unknown amount, excluded'})` : `${m}: ${tutar}`;
        });

      // 08.12.2026: bağlam envanterin ilk 20 kartının `quantity`sinden değil, talep listesindeki ürünlerin `stockLevel`ından.
      const stoklar = urunStoklari(topProducts.map(p => p.name), inventory);
      const inventoryCtx = stokBaglami(stoklar);

      // ── 3. Call server-side Gemini proxy ─────────────────────────────────
      const today = bugunAnahtari().slice(0, 7);
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error(tr ? 'Oturum açık değil.' : 'Not authenticated.');

      const serverRes = await fetch('/api/ai/demand-forecast', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          ordersCount:    orders.length,
          monthlyArr,
          topProductsCtx: topProducts.map(p => `${p.name}: ${p.units} units [${p.months}]`),
          inventoryCtx,
          today,
          lang: currentLanguage,
        }),
      });
      if (!serverRes.ok) {
        const err = await serverRes.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error ?? (tr ? `Sunucu hatası: ${serverRes.status}` : `Server error: ${serverRes.status}`));
      }

      const data = await serverRes.json() as ForecastData;
      setForecast({ ...data, reorderAlerts: uyarilariStoklaEsle(data.reorderAlerts, stoklar) });

    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">

      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-violet-50 rounded-xl flex items-center justify-center">
            <TrendingUp className="w-5 h-5 text-violet-600" />
          </div>
          <div>
            <h3 className="font-bold text-sm text-gray-900">
              {tr ? 'AI Talep Tahmini & Nakit Akışı' : 'AI Demand Forecast & Cash Flow'}
            </h3>
            <p className="text-[11px] text-gray-400">
              {tr ? 'Gemini · son 90 gün sipariş ve Mikro fatura verisi' : 'Gemini · last 90 days of order & Mikro invoice data'}
            </p>
          </div>
        </div>
        <button
          onClick={generate}
          disabled={loading}
          className="flex items-center gap-1.5 py-2 px-4 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-bold transition-colors disabled:opacity-40"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          {loading
            ? (tr ? 'Analiz ediliyor…' : 'Analysing…')
            : (tr ? 'Tahmin Oluştur' : 'Generate Forecast')}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl p-3 bg-red-50 text-red-600 text-xs flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 flex-shrink-0" /> {error}
        </div>
      )}

      {/* Loading pulse */}
      {loading && (
        <div className="space-y-3 animate-pulse">
          {[80, 56, 72].map((h, i) => (
            <div key={i} className={`h-${h === 80 ? '20' : h === 56 ? '14' : '16'} bg-gray-100 rounded-xl`} style={{ height: h }} />
          ))}
        </div>
      )}

      {/* Results */}
      {forecast && !loading && (
        <div className="space-y-4">

          {/* Executive summary */}
          <div className="rounded-xl bg-violet-50 border border-violet-100 p-4">
            <p className="text-sm text-violet-900 leading-relaxed">{forecast.summary}</p>
          </div>

          {/* Top products */}
          {forecast.topProducts?.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
              <h4 className="text-xs font-bold text-gray-500 uppercase flex items-center gap-1.5">
                <Package className="w-3.5 h-3.5" />
                {tr ? 'Öne Çıkan Ürünler' : 'Top Products'}
              </h4>
              <div className="space-y-2">
                {forecast.topProducts.map((p, i) => (
                  <div key={i} className="flex items-center justify-between gap-3">
                    <span className="text-xs text-gray-700 font-medium truncate">{p.name}</span>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <span className="text-xs text-gray-400 tabular-nums">
                        {p.units.toLocaleString('tr-TR')} {oc(tr).adet}
                      </span>
                      {trendBadge(p.trend)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Cash flow bar chart */}
          {forecast.cashFlow?.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-3">
              <h4 className="text-xs font-bold text-gray-500 uppercase flex items-center gap-1.5">
                <DollarSign className="w-3.5 h-3.5" />
                {tr ? '3 Aylık Nakit Akışı Tahmini' : '3-Month Cash Flow Projection'}
              </h4>
              <ResponsiveContainer width="100%" height={140}>
                <BarChart data={forecast.cashFlow} margin={{ top: 4, right: 4, left: 0, bottom: 0 }} barSize={32}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f0f0f0" />
                  <XAxis dataKey="month" tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                  <YAxis
                    tickFormatter={v => kisaTutar(v, { fmt: 'K' })}
                    tick={{ fontSize: 10, fill: '#9ca3af' }}
                    axisLine={false} tickLine={false} width={48}
                  />
                  <Tooltip
                    formatter={sayiBicimleyici((v) => [paraYaz(v, { ondalik: 0 }), tr ? 'Tahmini' : 'Projected'])}
                    contentStyle={{ borderRadius: 10, border: '1px solid #e5e7eb', fontSize: 11 }}
                  />
                  <Bar dataKey="projected" radius={[6, 6, 0, 0]}>
                    {forecast.cashFlow.map((_, i) => (
                      <Cell key={i} fill={i === 0 ? '#7c3aed' : i === 1 ? '#8b5cf6' : '#a78bfa'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}

          {/* Reorder alerts */}
          {forecast.reorderAlerts?.length > 0 && (
            <div className="bg-white rounded-xl border border-amber-100 p-4 space-y-3">
              <h4 className="text-xs font-bold text-amber-600 uppercase flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5" />
                {tr ? 'Yeniden Sipariş Uyarıları' : 'Reorder Alerts'}
              </h4>
              <div className="space-y-2">
                {forecast.reorderAlerts.map((a, i) => (
                  <div key={i} className="flex items-center justify-between gap-3 text-xs">
                    <span className="text-gray-700 font-medium truncate">{a.product}</span>
                    <div className="flex items-center gap-3 flex-shrink-0 text-[11px]">
                      <span className="text-gray-400">
                        {oc(tr).stok}:&nbsp;<b className="text-red-600">{a.currentStock}</b>
                      </span>
                      <span className="text-gray-400">
                        {tr ? 'Sipariş Et' : 'Reorder'}:&nbsp;<b className="text-emerald-600">{a.recommendedReorder}</b>
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Recommendations */}
          {forecast.recommendations?.length > 0 && (
            <div className="bg-white rounded-xl border border-gray-100 p-4 space-y-2">
              <h4 className="text-xs font-bold text-gray-500 uppercase">
                {tr ? 'AI Önerileri' : 'AI Recommendations'}
              </h4>
              <ul className="space-y-1.5">
                {forecast.recommendations.map((r, i) => (
                  <li key={i} className="text-xs text-gray-700 flex items-start gap-2">
                    <span className="text-violet-400 font-bold mt-0.5 flex-shrink-0">•</span>
                    {r}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Raw JSON debug toggle */}
          <button
            onClick={() => setShowRaw(v => !v)}
            className="w-full flex items-center justify-center gap-1 text-[10px] text-gray-300 hover:text-gray-400 transition-colors py-1"
          >
            {showRaw ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            {showRaw ? (tr ? 'Ham veriyi gizle' : 'Hide raw') : (tr ? 'Ham JSON' : 'Raw JSON')}
          </button>
          {showRaw && (
            <pre className="text-[10px] bg-gray-50 rounded-xl p-3 overflow-auto text-gray-500 max-h-48">
              {JSON.stringify(forecast, null, 2)}
            </pre>
          )}
        </div>
      )}

      {/* Empty state */}
      {!forecast && !loading && !error && (
        <div className="text-center py-10 border-2 border-dashed border-gray-100 rounded-xl">
          <TrendingUp className="w-10 h-10 text-gray-200 mx-auto mb-3" />
          <p className="text-sm text-gray-400 font-medium">
            {tr ? '"Tahmin Oluştur" butonuna basın' : 'Press "Generate Forecast" to start'}
          </p>
          <p className="text-[11px] text-gray-300 mt-1">
            {tr
              ? 'Son 90 gün sipariş verisi Gemini ile analiz edilir.'
              : 'Last 90 days of order data is analysed with Gemini.'}
          </p>
        </div>
      )}
    </div>
  );
}
