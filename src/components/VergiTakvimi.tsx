import { useState, useEffect } from 'react';
import { collection, addDoc, onSnapshot, query, serverTimestamp, doc, updateDoc, getDocs } from '../lib/dbClient';
import { db } from '../firebase';
import { Calendar, CheckCircle2, AlertTriangle, Clock, RefreshCw, TrendingUp } from 'lucide-react';
import { byField } from '../utils/fsSort';
import { paraYaz } from '../utils/currency';
import { alanMetni } from '../utils/eksikAlan';
import { gunFarki, gunAnahtari, bugunAnahtari, tarihYaz } from '../utils/zaman';
import { oc } from '../i18n/ortak';
import { ayKdvOnerisi, type VTOrder } from '../utils/muhasebe/vergiTakvimiKdv';
import { useMikroFaturalar } from '../hooks/useMikroFaturalar';
import { beyanDonemi, RECURRING_TEMPLATES } from '../utils/muhasebe/beyanDonemi';
import { useToast } from './Toast';

interface VergiDeadline {
  id: string;
  vergiTuru: string;
  sonTarih: string;
  donem: string;
  durum: 'Yapılacak' | 'Tamamlandı' | 'Gecikmiş';
  sorumlu: string;
  tahminiTutar?: number;
  notlar?: string;
  createdAt?: unknown;
}

export function generateDeadlines(year: number): Omit<VergiDeadline, 'id' | 'createdAt'>[] {
  const result: Omit<VergiDeadline, 'id' | 'createdAt'>[] = [];
  for (let month = 1; month <= 12; month++) {
    RECURRING_TEMPLATES.forEach(t => {
      const lastDay = new Date(year, month, 0).getDate();
      const day = Math.min(t.gunOfMonth, lastDay);
      const sonTarih = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      const donem = `${year}/${String(month).padStart(2,'0')}`;
      result.push({ vergiTuru: t.vergiTuru, sonTarih, donem, durum: 'Yapılacak', sorumlu: 'Mali Müşavir' });
    });
  }
  // Quarterly: Geçici Vergi
  [{ ay: 5, gun: 17 }, { ay: 8, gun: 17 }, { ay: 11, gun: 17 }, { ay: 2, gun: 17, nextYear: true }].forEach(q => {
    const y = q.nextYear ? year + 1 : year;
    result.push({ vergiTuru: 'Geçici Vergi', sonTarih: `${y}-${String(q.ay).padStart(2,'0')}-${String(q.gun).padStart(2,'0')}`, donem: `${year} Q`, durum: 'Yapılacak', sorumlu: 'Mali Müşavir' });
  });
  // Annual: Kurumlar Vergisi
  result.push({ vergiTuru: 'Kurumlar Vergisi', sonTarih: `${year + 1}-04-30`, donem: `${year} Yıllık`, durum: 'Yapılacak', sorumlu: 'Mali Müşavir' });
  return result.sort((a, b) => a.sonTarih.localeCompare(b.sonTarih));
}

/**
 * «Takvimi Oluştur»un yazacağı satırlar: `yil` + sonraki yıl için koleksiyonda OLMAYANLAR (08.12.2026). Üretim eskiden yalnız
 * koleksiyon boşken yazıyordu: canlıda 65 satır varken düğme ölüydü, sonraki yıl üretilemiyordu. Anahtar tür + son tarih; `donem`
 * olmaz (dört Geçici Vergi satırı aynı dönemi taşır). Var olan satıra dokunulmaz, tekrar basış mükerrer üretmez.
 */
export function eksikVergiSatirlari(mevcut: readonly { vergiTuru?: unknown; sonTarih?: unknown }[], yil: number): Omit<VergiDeadline, 'id' | 'createdAt'>[] {
  const var_ = new Set(mevcut.map(v => `${v.vergiTuru}|${v.sonTarih}`));
  return [...generateDeadlines(yil), ...generateDeadlines(yil + 1)].filter(d => !var_.has(`${d.vergiTuru}|${d.sonTarih}`));
}

export default function VergiTakvimi({ currentLanguage, isAuthenticated, orders = [] }: { currentLanguage: string; isAuthenticated: boolean; orders?: VTOrder[] }) {
  const tr = currentLanguage === 'tr';
  const toast = useToast();
  const [deadlines, setDeadlines] = useState<VergiDeadline[]>([]);
  const [filter, setFilter] = useState<'all' | 'upcoming' | 'late' | 'done'>('upcoming');
  const [isGenerating, setIsGenerating] = useState(false);
  const [editTutarId, setEditTutarId] = useState<string | null>(null);
  const [tutarDraft, setTutarDraft] = useState('');

  // Tutar kaydet (manuel / mali müşavir / ERP). Düzenlenebilir.
  const saveTutar = async (id: string, val: number) => {
    await updateDoc(doc(db, 'vergiTakvimi', id), { tahminiTutar: val });
    setEditTutarId(null);
  };
  // Yaklaşım 1 — KDV Beyannamesi için dönemin satış KDV'sini faturalardan türet (öneri). Hesap saf modülde
  // (utils/muhasebe/vergiTakvimiKdv.ayKdvOnerisi; kaynaksız MF kapısı, şartname «Mikro bağlantı B» B2 #4).
  // Mikro faturaları yalnız siparişi olmayan iade faturaları için (31.12.2026).
  const mikroFaturalar = useMikroFaturalar(true);
  const ayKdvOner = (donem: string): number => ayKdvOnerisi(orders, donem, mikroFaturalar);

  useEffect(() => {
    const unsub = onSnapshot(query(collection(db, 'vergiTakvimi')), snap => {
      const data = snap.docs.map(d => ({ id: d.id, ...d.data() } as VergiDeadline)).sort(byField('sonTarih', 'asc'));
      // Auto-mark overdue
      const today = bugunAnahtari();
      const updated = data.map(d => d.durum === 'Yapılacak' && d.sonTarih < today ? { ...d, durum: 'Gecikmiş' as const } : d);
      setDeadlines(updated);
    });
    return () => unsub();
  }, []);

  const today = bugunAnahtari();
  const in30Days = gunAnahtari(Date.now() + 30 * 86400000) ?? '';   // today ile AYNI (yerel) gün kuralı

  const upcoming = deadlines.filter(d => d.durum === 'Yapılacak' && d.sonTarih >= today && d.sonTarih <= in30Days);
  const late = deadlines.filter(d => d.durum === 'Gecikmiş' || (d.durum === 'Yapılacak' && d.sonTarih < today));
  const done = deadlines.filter(d => d.durum === 'Tamamlandı');

  const filtered = filter === 'upcoming' ? deadlines.filter(d => d.sonTarih >= today && d.sonTarih <= in30Days && d.durum !== 'Tamamlandı')
    : filter === 'late' ? late
    : filter === 'done' ? done
    : deadlines;

  // Tamamla / geri al — tamamlanmışsa tarihe göre Gecikmiş/Yapılacak'a döner.
  const toggleDone = async (d: { id: string; durum: string; sonTarih: string }) => {
    const next = d.durum === 'Tamamlandı'
      ? (d.sonTarih < today ? 'Gecikmiş' : 'Yapılacak')
      : 'Tamamlandı';
    await updateDoc(doc(db, 'vergiTakvimi', d.id), { durum: next });
  };

  const generateCalendar = async () => {
    setIsGenerating(true);
    // 08.12.2026: sonuç her durumda söylenir (eskiden kayıt varken sessizce hiçbir şey yapmıyor, yazma hatasını da yutuyordu).
    let eklenen = 0;
    try {
      const existing = await getDocs(collection(db, 'vergiTakvimi'));
      const eksik = eksikVergiSatirlari(existing.docs.map(s => s.data()), new Date().getFullYear());
      for (const d of eksik) {
        await addDoc(collection(db, 'vergiTakvimi'), { ...d, createdAt: serverTimestamp() });
        eklenen++;
      }
      if (eklenen > 0) toast(tr ? `${eklenen} kayıt eklendi` : `${eklenen} records added`, 'success');
      else toast(tr ? 'Takvim güncel' : 'Calendar is up to date', 'info');
    } catch {
      // Yarıda kesilen üretimde yazılan satırlar kalır; ikinci basış yalnız eksikleri tamamlar.
      toast(eklenen > 0
        ? (tr ? `${eklenen} kayıt eklendi, kalanı eklenemedi. Yeniden deneyin.` : `${eklenen} records added, the rest failed. Try again.`)
        : (tr ? 'Takvim oluşturulamadı' : 'Calendar could not be generated'), 'error');
    } finally { setIsGenerating(false); }
  };

  const getDaysBadge = (sonTarih: string, durum: string) => {
    if (durum === 'Tamamlandı') return { label: tr ? 'Tamamlandı' : 'Done', cls: 'bg-green-100 text-green-700' };
    // Yerel gün farkı (utils/zaman) — eski UTC-gece-yarısı hesabı TR'de 00:00-03:00 arası "Bugün"ü "1g" gösteriyordu.
    const days = gunFarki(sonTarih, new Date());
    if (days === null) return { label: '—', cls: 'bg-gray-100 text-gray-500' };
    if (days < 0) return { label: tr ? `${Math.abs(days)}g gecikmiş` : `${Math.abs(days)}d overdue`, cls: 'bg-red-100 text-red-700' };
    if (days === 0) return { label: oc(tr).bugun_2, cls: 'bg-red-100 text-red-700' };
    if (days <= 7) return { label: `${days}g`, cls: 'bg-orange-100 text-orange-700' };
    if (days <= 30) return { label: `${days}g`, cls: 'bg-amber-100 text-amber-700' };
    return { label: `${days}g`, cls: 'bg-blue-100 text-blue-600' };
  };

  const vergiColors: Record<string, string> = {
    'KDV Beyannamesi': 'bg-blue-50 border-l-blue-400',
    'Muhtasar ve Prim Hizmet Beyannamesi': 'bg-purple-50 border-l-purple-400',
    'Damga Vergisi': 'bg-amber-50 border-l-amber-400',
    'SGK Bildirimi': 'bg-teal-50 border-l-teal-400',
    'Ba-Bs Formu': 'bg-indigo-50 border-l-indigo-400',
    'Geçici Vergi': 'bg-orange-50 border-l-orange-400',
    'Kurumlar Vergisi': 'bg-red-50 border-l-red-400',
  };

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
        {[
          { label: tr ? 'Bu Ay Yaklaşan' : 'Due This Month', val: upcoming.length, icon: Calendar, color: 'text-blue-600', bg: 'bg-blue-50' },
          { label: oc(tr).geciken, val: late.length, icon: AlertTriangle, color: 'text-red-600', bg: 'bg-red-50' },
          { label: oc(tr).tamamlanan, val: done.length, icon: CheckCircle2, color: 'text-green-600', bg: 'bg-green-50' },
          { label: oc(tr).toplam_tutar, val: paraYaz(deadlines.reduce((s, d) => s + (d.tahminiTutar || 0), 0), { ondalik: 0 }), icon: TrendingUp, color: 'text-indigo-600', bg: 'bg-indigo-50' },
          { label: oc(tr).toplam_kayit, val: deadlines.length, icon: Clock, color: 'text-gray-600', bg: 'bg-gray-50' },
        ].map(k => (
          <div key={k.label} className={`apple-card flex items-center gap-3 p-4 ${k.bg}`}>
            <k.icon className={`w-5 h-5 flex-shrink-0 ${k.color}`} />
            <div><p className="text-xs text-gray-500">{k.label}</p><p className={`text-2xl font-bold ${k.color}`}>{k.val}</p></div>
          </div>
        ))}
      </div>

      {/* Late alerts banner */}
      {late.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-red-500 flex-shrink-0" />
          <p className="text-sm font-semibold text-red-800">{late.length} {tr ? 'beyanname/ödeme gecikmiş!' : 'declaration/payment overdue!'}</p>
        </div>
      )}

      <div className="apple-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex gap-1 bg-gray-100 rounded-xl p-1">
            {[
              { id: 'upcoming', label: tr ? 'Yaklaşan (30g)' : 'Upcoming (30d)' },
              { id: 'late', label: oc(tr).geciken },
              { id: 'done', label: tr ? 'Tamamlanan' : 'Done' },
              { id: 'all', label: oc(tr).tumu },
            ].map(t => (
              <button key={t.id} onClick={() => setFilter(t.id as typeof filter)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${filter === t.id ? 'bg-white shadow text-gray-900' : 'text-gray-500 hover:text-gray-700'}`}>
                {t.label}
              </button>
            ))}
          </div>
          {isAuthenticated && (
            <button onClick={generateCalendar} disabled={isGenerating} className="apple-button-secondary flex items-center gap-2 text-sm">
              <RefreshCw className={`w-4 h-4 ${isGenerating ? 'animate-spin' : ''}`} />
              {tr ? 'Takvimi Oluştur' : 'Generate Calendar'}
            </button>
          )}
        </div>

        {filtered.length === 0 && (
          <div className="text-center py-12 space-y-3">
            <Calendar className="w-12 h-12 text-gray-200 mx-auto" />
            <p className="text-gray-400 text-sm">{tr ? '"Takvimi Oluştur" ile otomatik vergi takvimini yükleyin' : 'Click "Generate Calendar" to auto-load tax deadlines'}</p>
          </div>
        )}

        <div className="space-y-2">
          {filtered.map(d => {
            const badge = getDaysBadge(d.sonTarih, d.durum);
            const colorCls = vergiColors[d.vergiTuru] ?? 'bg-gray-50 border-l-gray-300';
            return (
              <div key={d.id} className={`flex items-center justify-between p-3 rounded-xl border border-l-4 ${colorCls}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="font-semibold text-gray-900 text-sm">{d.vergiTuru}</p>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-semibold ${badge.cls}`}>{badge.label}</span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {oc(tr).donem_2} {beyanDonemi(d)} &nbsp;•&nbsp;
                    {tr ? 'Son Tarih:' : 'Deadline:'} {tarihYaz(d.sonTarih)} &nbsp;•&nbsp;
                    {d.sorumlu}
                  </p>
                </div>
                {/* Tutar (düzenlenebilir — manuel/müşavir/ERP; KDV'de faturadan öneri) */}
                <div className="flex items-center mx-2 flex-shrink-0">
                  {editTutarId === d.id ? (
                    <div className="flex items-center gap-1">
                      <input type="number" autoFocus value={tutarDraft} onChange={e => setTutarDraft(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') saveTutar(d.id, Number(tutarDraft) || 0); if (e.key === 'Escape') setEditTutarId(null); }}
                        placeholder="0" className="w-28 px-2 py-1 text-xs text-right bg-white border border-gray-200 rounded-lg outline-none focus:border-brand tabular-nums" />
                      <button onClick={() => saveTutar(d.id, Number(tutarDraft) || 0)} className="text-green-600 hover:text-green-700 text-sm font-bold px-1">✓</button>
                      <button onClick={() => setEditTutarId(null)} className="text-gray-400 hover:text-gray-600 text-sm px-1">✕</button>
                    </div>
                  ) : (
                    <button disabled={!isAuthenticated}
                      onClick={() => { setEditTutarId(d.id); setTutarDraft(String(d.tahminiTutar ?? (alanMetni(d.vergiTuru).includes('KDV') ? Math.round(ayKdvOner(beyanDonemi(d))) || '' : ''))); }}
                      className="text-xs text-right tabular-nums hover:bg-white rounded-lg px-2 py-1 transition-colors disabled:cursor-default"
                      title={tr ? 'Tutarı düzenle (mali müşavir / e-Beyanname)' : 'Edit amount'}>
                      {d.tahminiTutar
                        ? <span className="font-bold text-gray-900">{paraYaz(d.tahminiTutar, { ondalik: 0 })}</span>
                        : (alanMetni(d.vergiTuru).includes('KDV') && ayKdvOner(beyanDonemi(d)) > 0)
                          ? <span className="text-blue-500" title={tr ? 'Faturalardan türetilen satış KDV önerisi' : 'Suggested from invoices'}>≈{paraYaz(ayKdvOner(beyanDonemi(d)), { ondalik: 0 })} <span className="text-[9px] opacity-70">öner</span></span>
                          : isAuthenticated ? <span className="text-gray-300">{tr ? '+ tutar' : '+ amount'}</span> : null}
                    </button>
                  )}
                </div>
                {isAuthenticated && d.durum !== 'Tamamlandı' && (
                  <button onClick={() => toggleDone(d)}
                    className="ml-3 flex items-center gap-1 text-xs font-semibold text-green-600 hover:text-green-700 bg-green-50 hover:bg-green-100 px-3 py-1.5 rounded-full transition-colors flex-shrink-0">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {tr ? 'Tamamla' : 'Mark Done'}
                  </button>
                )}
                {d.durum === 'Tamamlandı' && (
                  isAuthenticated ? (
                    <button onClick={() => toggleDone(d)} title={tr ? 'Geri al (tamamlanmadı işaretle)' : 'Undo (mark not done)'}
                      className="ml-3 flex items-center gap-1 text-xs font-semibold text-green-600 hover:text-amber-600 bg-green-50 hover:bg-amber-50 px-3 py-1.5 rounded-full transition-colors flex-shrink-0 group/done">
                      <CheckCircle2 className="w-3.5 h-3.5 group-hover/done:hidden" />
                      <span className="hidden group-hover/done:inline">↩</span>
                      <span className="group-hover/done:hidden">{oc(tr).tamam}</span>
                      <span className="hidden group-hover/done:inline">{oc(tr).geri_al}</span>
                    </button>
                  ) : (
                    <span className="ml-3 flex items-center gap-1 text-xs font-semibold text-green-600">
                      <CheckCircle2 className="w-3.5 h-3.5" /> {oc(tr).tamam}
                    </span>
                  )
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
