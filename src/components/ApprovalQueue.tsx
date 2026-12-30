/**
 * ApprovalQueue.tsx — eBA-style employee approval workflow
 *
 * Talepler yönetici onay kuyruğuna düşer; Yönetici / Müdür onaylar, reddeder ya da incelemeye alır. Onay bu ekranda
 * yalnız kaydın durumunu değiştirir (saklanan işlem kendiliğinden çalıştırılmaz).
 *
 * Koleksiyon `approvalRequests`: yazma yalnız sunucu uçlarından (`services/onayIstemcisi`). Liste her rolde önce
 * `GET /api/onay/talepler`'den gelir; Yönetici / Müdür'de ayrıca canlı dinleyici vardır.
 */

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  CheckCircle2, XCircle, Clock, Filter, Search,
  ShoppingCart, Package, Users, FileText, ChevronRight,
  AlertCircle, MessageSquare, Building2, Scale
} from 'lucide-react';
import { collection, onSnapshot, query, where } from '../lib/dbClient';
import { db } from '../firebase';
import { cn } from '../lib/utils';
import ModuleHeader from './ModuleHeader';
import { sortByCreatedAt } from '../utils/fsSort';
import { oncelikEtiketi } from '../utils/durumEtiketi';
import { paraYaz } from '../utils/currency';
import { zamanDate, tarihYaz } from '../utils/zaman';
import { eslesir } from '../utils/arama';
import { oc } from '../i18n/ortak';
import { kararVer, talepleriAl, type OnayKaydi, type OnayKarari } from '../services/onayIstemcisi';
import type { OnayDurumu, OnayTuru } from '../types';

// ── Types ─────────────────────────────────────────────────────────────────────

/** «Bekleyen» sayılan durumlar: süzgeç, KPI ve rozet AYNI kümeyi sayar. */
const BEKLEYEN_DURUMLAR: readonly OnayDurumu[] = ['pending', 'in_review'];
const bekliyorMu = (durum: OnayDurumu): boolean => BEKLEYEN_DURUMLAR.includes(durum);
/** `pending` süzgeci bekleyen kümesinin tamamıdır; öbür süzgeçler tek durumdur. */
const suzgeceUyar = (durum: OnayDurumu, suzgec: OnayDurumu | 'all'): boolean =>
  suzgec === 'all' || (suzgec === 'pending' ? bekliyorMu(durum) : durum === suzgec);

interface ApprovalQueueProps {
  currentLanguage: 'tr' | 'en';
  isAuthenticated: boolean;
  userRole: string | null;
  userEmail?: string | null;
  userName?: string | null;
  /** Dışarıdan (zil bildirimi) istenen talep: liste uçtan yeniden alınır, listedeyse penceresi açılır. */
  acilacakTalepId?: string | null;
  /** İstek işlendi (eşleşsin eşleşmesin, alım başarısız da olsa). */
  onTalepAcildi?: () => void;
}

const TYPE_META: Record<OnayTuru, { icon: React.ElementType; color: string; bg: string; label: Record<'tr' | 'en', string> }> = {
  purchase_order:       { icon: ShoppingCart, color: 'text-blue-600',   bg: 'bg-blue-50',   label: { tr: 'Satınalma Emri',     en: 'Purchase Order'     } },
  inventory_adjustment: { icon: Package,      color: 'text-emerald-600',bg: 'bg-emerald-50',label: { tr: 'Stok Düzeltme',      en: 'Stock Adjustment'   } },
  leave_request:        { icon: Users,        color: 'text-violet-600', bg: 'bg-violet-50', label: { tr: 'İzin Talebi',        en: 'Leave Request'      } },
  expense_request:      { icon: FileText,     color: 'text-amber-600',  bg: 'bg-amber-50',  label: { tr: 'Masraf Talebi',      en: 'Expense Request'    } },
  price_change:         { icon: Building2,    color: 'text-orange-600', bg: 'bg-orange-50', label: { tr: 'Fiyat Değişikliği',  en: 'Price Change'       } },
  discount_approval:    { icon: AlertCircle,  color: 'text-red-600',    bg: 'bg-red-50',    label: { tr: 'İndirim Onayı',      en: 'Discount Approval'  } },
  other:                { icon: MessageSquare,color: 'text-gray-600',   bg: 'bg-gray-50',   label: { tr: 'Diğer',              en: 'Other'              } },
  legal:                { icon: Scale,        color: 'text-indigo-600', bg: 'bg-indigo-50', label: { tr: 'Hukuk',              en: 'Legal'              } },
};

const DURUM_META: Record<OnayDurumu, { renk: string; anahtar: 'bekliyor' | 'incelemede' | 'onaylandi' | 'reddedildi' }> = {
  pending:   { renk: 'bg-amber-100 text-amber-700',     anahtar: 'bekliyor'   },
  in_review: { renk: 'bg-blue-100 text-blue-700',       anahtar: 'incelemede' },
  approved:  { renk: 'bg-emerald-100 text-emerald-700', anahtar: 'onaylandi'  },
  rejected:  { renk: 'bg-red-100 text-red-700',         anahtar: 'reddedildi' },
};

const PRIORITY_COLORS: Record<string, string> = {
  high:   'bg-red-100 text-red-700',
  medium: 'bg-amber-100 text-amber-700',
  low:    'bg-gray-100 text-gray-600',
};

// ── Main Component ─────────────────────────────────────────────────────────────

export default function ApprovalQueue({
  currentLanguage, isAuthenticated, userRole, acilacakTalepId, onTalepAcildi
}: ApprovalQueueProps) {
  /** `null` = liste henüz hiç alınamadı (yükleniyor ya da hata): sayaç ve boş liste iletisi basılmaz. */
  const [requests, setRequests] = useState<OnayKaydi[] | null>(null);
  const [alinamadi, setAlinamadi] = useState(false);
  const [activeFilter, setActiveFilter] = useState<OnayDurumu | 'all'>('pending');
  const [typeFilter, setTypeFilter] = useState<OnayTuru | 'all'>('all');
  const [search, setSearch] = useState('');
  const [selectedRequest, setSelectedRequest] = useState<OnayKaydi | null>(null);
  const [managerNote, setManagerNote] = useState('');
  const [processing, setProcessing] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; ok: boolean } | null>(null);
  /** Canlı dinleyici veri verdiyse liste onundur: sonradan gelen uç yanıtı üstüne yazmaz. */
  const dinleyiciVerdi = useRef(false);

  const isMgr = userRole === 'Admin' || userRole === 'Manager';
  const t = currentLanguage;

  const showToast = (text: string, ok = true) => {
    setToastMsg({ text, ok });
    setTimeout(() => setToastMsg(null), 3000);
  };

  const listeyiIsle = useCallback((sonuc: Awaited<ReturnType<typeof talepleriAl>>) => {
    if (dinleyiciVerdi.current) return;
    if (sonuc.ok) setRequests(sonuc.talepler);
    setAlinamadi(!sonuc.ok);
  }, []);
  const yenile = useCallback(async () => { listeyiIsle(await talepleriAl()); }, [listeyiIsle]);

  useEffect(() => {
    if (!isAuthenticated) return;
    dinleyiciVerdi.current = false;
    void yenile();
    if (!isMgr) return;
    return onSnapshot(query(collection(db, 'approvalRequests')), snap => {
      dinleyiciVerdi.current = true;
      setRequests(sortByCreatedAt(snap.docs.map(d => ({ ...d.data(), id: d.id }) as OnayKaydi)));
      setAlinamadi(false);
    }, err => console.error('approvalRequests:', err));
  }, [isAuthenticated, isMgr, yenile]);

  const pencereyiAc = useCallback((req: OnayKaydi) => { setSelectedRequest(req); setManagerNote(''); }, []);

  /** İşlenen istek: aynı kimlik sürdükçe pencere yeniden açılmaz, geri çağrı yinelenmez. */
  const tuketilen = useRef<string | null>(null);
  const geriCagri = useRef(onTalepAcildi);
  useEffect(() => { geriCagri.current = onTalepAcildi; });
  /** Açık pencere: geç gelen yanıt, kullanıcının o arada kendi açtığı pencereyi (ve yazdığı notu) değiştirmez. */
  const acikTalep = useRef(selectedRequest);
  useEffect(() => { acikTalep.current = selectedRequest; });
  useEffect(() => {
    if (!acilacakTalepId) { tuketilen.current = null; return; }
    if (!isAuthenticated || tuketilen.current === acilacakTalepId) return;
    tuketilen.current = null;
    let guncel = true;
    // Eşleştirme bu alımın döndürdüğü listeyle yapılır (durumdaki liste eski olabilir).
    void talepleriAl().then(sonuc => {
      if (!guncel) return;
      listeyiIsle(sonuc);
      tuketilen.current = acilacakTalepId;
      geriCagri.current?.();
      const talep = sonuc.ok ? sonuc.talepler.find(r => r.id === acilacakTalepId) : undefined;
      if (talep && !acikTalep.current) pencereyiAc(talep);
    });
    return () => { guncel = false; };
  }, [acilacakTalepId, isAuthenticated, listeyiIsle, pencereyiAc]);

  const liste = requests ?? [];

  // Filter
  const filtered = liste.filter(r =>
    suzgeceUyar(r.status, activeFilter)
    && (typeFilter === 'all' || r.type === typeFilter)
    && eslesir(search, r.title, r.requestedBy));

  // Stats
  const say = (suzgec: OnayDurumu) => (requests ? requests.filter(r => suzgeceUyar(r.status, suzgec)).length : '—');

  const pencereyiKapat = () => { setSelectedRequest(null); setManagerNote(''); };

  const handleDecision = async (karar: OnayKarari) => {
    if (!selectedRequest) return;
    setProcessing(true);
    const id = selectedRequest.id;
    const sonuc = await kararVer(id, karar, managerNote.trim());
    setProcessing(false);
    if (!sonuc.ok) {
      showToast(sonuc.hata, false);
      // 403 / 409: kayıt ya da yetki ekrandakinden farklı. Öbür hatalarda pencere ve not kalır.
      if (sonuc.durum !== 403 && sonuc.durum !== 409) return;
    } else if (karar === 'approved') {
      showToast(t === 'tr' ? '✓ Talep onaylandı.' : '✓ Request approved.');
    } else if (karar === 'rejected') {
      showToast(t === 'tr' ? '✗ Talep reddedildi.' : '✗ Request rejected.', false);
    } else {
      showToast(t === 'tr' ? '✓ Talep incelemeye alındı.' : '✓ Request taken under review.');
    }
    // Yanıt beklenirken pencere kapatılıp BAŞKA bir talep açılmış olabilir: yalnız karar verilen kaydın penceresi kapanır
    // (öbür talebe yazılan not kaybolmasın; not alanı her açılışta zaten boşalır).
    setSelectedRequest(acik => (acik?.id === id ? null : acik));
    await yenile();
  };

  // Tanınmayan durum «Bekliyor» diye basılmaz: ham değer, gri.
  const statusBadge = (status: OnayDurumu) => DURUM_META[status]?.renk ?? 'bg-gray-100 text-gray-600';
  const statusLabel = (status: OnayDurumu) => (DURUM_META[status] ? oc(t)[DURUM_META[status].anahtar] : status);

  /** Ayrıntı penceresinin alan satırları; değeri olmayan satır çizilmez. */
  const ayrintiSatirlari = (r: OnayKaydi): [string, string | undefined][] => {
    const karar = zamanDate(r.resolvedAt);
    return [
      [t === 'tr' ? 'Tür' : 'Type', (TYPE_META[r.type] || TYPE_META.other).label[t]],
      [t === 'tr' ? 'Talep Eden' : 'Requested By', r.requestedBy],
      [t === 'tr' ? 'Rol' : 'Role', r.requestedByRole],
      [t === 'tr' ? 'Karar Tarihi' : 'Decision Date', karar ? tarihYaz(karar, { day: '2-digit', month: '2-digit', year: 'numeric' }, t) : undefined],
      [t === 'tr' ? 'Kategori' : 'Category', r.category],
      [t === 'tr' ? 'Aciliyet' : 'Urgency', r.urgency],
    ];
  };

  return (
    <div className="space-y-6">
      {/* Toast */}
      <AnimatePresence>
        {toastMsg && (
          <motion.div
            initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}
            className={cn('fixed top-20 right-5 z-[9999] px-5 py-3 rounded-2xl shadow-xl text-sm font-bold',
              toastMsg.ok ? 'bg-emerald-500 text-white' : 'bg-red-500 text-white')}
          >
            {toastMsg.text}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Header */}
      <ModuleHeader
        title={t === 'tr' ? 'Onay Yönetimi (eBA)' : 'Approval Queue (eBA)'}
        subtitle={t === 'tr'
          ? 'Çalışan talepleri yönetici onayına düşer.'
          : 'Employee requests routed to manager approval.'}
        icon={CheckCircle2}
      />

      {/* KPI Row */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: t === 'tr' ? 'Bekleyen' : 'Pending',   value: say('pending'),  color: 'text-amber-600',   bg: 'bg-amber-50',   filter: 'pending'  as const },
          { label: t === 'tr' ? 'Onaylanan' : 'Approved', value: say('approved'), color: 'text-emerald-600', bg: 'bg-emerald-50', filter: 'approved' as const },
          { label: t === 'tr' ? 'Reddedilen' : 'Rejected',value: say('rejected'), color: 'text-red-600',     bg: 'bg-red-50',     filter: 'rejected' as const },
        ].map(s => (
          <button key={s.filter} onClick={() => setActiveFilter(s.filter)}
            className={cn('p-4 rounded-2xl text-left transition-all hover:scale-[1.02] shadow-sm',
              s.bg, activeFilter === s.filter ? 'ring-2 ring-offset-1 ring-brand' : '')}>
            <p className={cn('text-2xl font-black', s.color)}>{s.value}</p>
            <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mt-0.5">{s.label}</p>
          </button>
        ))}
      </div>

      {/* Filters: arama ve durum çipleri bir satırda, tür çipleri kendi satırında; çipler sığmayınca alt satıra sarar. */}
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-3">
        <div className="relative flex-1 sm:min-w-[16rem]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder={t === 'tr' ? 'Talep veya kullanıcı ara…' : 'Search request or user…'}
            className="apple-input pl-10 w-full"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          {(['all', 'pending', 'in_review', 'approved', 'rejected'] as const).map(f => (
            <button key={f} onClick={() => setActiveFilter(f)}
              className={cn('px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all',
                activeFilter === f ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-500 hover:bg-gray-200')}>
              {f === 'all' ? (t === 'tr' ? 'Tümü' : 'All') : statusLabel(f)}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2 sm:basis-full" data-testid="onay-tur-cipleri">
          <button onClick={() => setTypeFilter('all')}
            className={cn('px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap',
              typeFilter === 'all' ? 'bg-gray-900 text-white' : 'bg-gray-100 text-gray-500')}>
            <Filter className="w-3 h-3 inline mr-1" />
            {t === 'tr' ? 'Tür' : 'Type'}
          </button>
          {Object.entries(TYPE_META).map(([key, meta]) => (
            <button key={key} onClick={() => setTypeFilter(typeFilter === key as OnayTuru ? 'all' : key as OnayTuru)}
              className={cn('px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all',
                typeFilter === key ? `${meta.bg} ${meta.color}` : 'bg-gray-100 text-gray-500 hover:bg-gray-200')}>
              {meta.label[t]}
            </button>
          ))}
        </div>
      </div>

      {/* Request List */}
      <div className="space-y-3">
        {alinamadi && (
          <p className="text-center text-sm font-medium text-red-600 py-4">
            {t === 'tr' ? 'Talepler alınamadı.' : 'Requests could not be loaded.'}
          </p>
        )}
        {!requests && !alinamadi && (
          <p className="text-center text-sm font-medium text-gray-400 py-16">
            {t === 'tr' ? 'Talepler yükleniyor…' : 'Loading requests…'}
          </p>
        )}
        {requests && !alinamadi && filtered.length === 0 && (
          <div className="text-center py-16 border-2 border-dashed border-gray-100 rounded-2xl">
            <CheckCircle2 className="w-12 h-12 text-gray-200 mx-auto mb-3" />
            <p className="text-gray-400 text-sm font-medium">
              {t === 'tr' ? 'Talep bulunamadı.' : 'No requests found.'}
            </p>
          </div>
        )}
        <AnimatePresence mode="popLayout">
          {filtered.map(req => {
            const meta = TYPE_META[req.type] || TYPE_META.other;
            const Icon = meta.icon;
            const d = zamanDate(req.createdAt);
            return (
              <motion.div
                key={req.id}
                layout
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.96 }}
                className="apple-card p-5 flex items-start gap-4 cursor-pointer hover:shadow-md transition-all"
                onClick={() => pencereyiAc(req)}
              >
                <div className={cn('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0', meta.bg)}>
                  <Icon className={cn('w-5 h-5', meta.color)} />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-bold text-gray-900 text-sm truncate">{req.title}</p>
                    <div className="flex items-center gap-1.5 flex-shrink-0">
                      {(req.priority === 'high' || req.priority === 'medium') && (
                        <span className={cn('text-[9px] font-bold px-1.5 py-0.5 rounded-full', PRIORITY_COLORS[req.priority])}>
                          {oncelikEtiketi(req.priority, currentLanguage)}
                        </span>
                      )}
                      <span className={cn('text-[10px] font-bold px-2 py-0.5 rounded-full', statusBadge(req.status))}>
                        {statusLabel(req.status)}
                      </span>
                    </div>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5 truncate">{req.description}</p>
                  <div className="flex items-center gap-3 mt-2">
                    <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded-full', meta.bg, meta.color)}>
                      {meta.label[t]}
                    </span>
                    <span className="text-[10px] text-gray-400">
                      {req.requestedBy}
                    </span>
                    {req.amount != null && (
                      <span className="text-[10px] font-bold text-gray-600">
                        {paraYaz(req.amount, { ondalik: 0 })}
                      </span>
                    )}
                    <span className="text-[10px] text-gray-300 ml-auto">
                      {d ? tarihYaz(d, { day: '2-digit', month: 'short' }, t === 'tr' ? 'tr' : 'en') : '—'}
                    </span>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-gray-300 flex-shrink-0 mt-1" />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      {/* Detail / Action Modal */}
      <AnimatePresence>
        {selectedRequest && (
          <motion.div
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="fixed inset-0 z-[9999] bg-black/40 backdrop-blur-sm flex items-center justify-center p-4"
            onClick={pencereyiKapat}
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }} animate={{ scale: 1, y: 0 }} exit={{ scale: 0.95, y: 20 }}
              onClick={e => e.stopPropagation()}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-lg overflow-hidden max-h-[90vh] overflow-y-auto"
            >
              {/* Modal header */}
              {(() => {
                const meta = TYPE_META[selectedRequest.type] || TYPE_META.other;
                const Icon = meta.icon;
                return (
                  <div className={cn('px-6 py-5 flex items-center gap-4', meta.bg)}>
                    <div className="w-12 h-12 bg-white/60 rounded-2xl flex items-center justify-center">
                      <Icon className={cn('w-6 h-6', meta.color)} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-bold text-gray-900 truncate">{selectedRequest.title}</p>
                      <p className="text-xs text-gray-500">{meta.label[t]} · {selectedRequest.requestedBy}</p>
                    </div>
                    <span className={cn('text-[10px] font-bold px-2 py-1 rounded-full', statusBadge(selectedRequest.status))}>
                      {statusLabel(selectedRequest.status)}
                    </span>
                  </div>
                );
              })()}

              <div className="p-6 space-y-5">
                {/* Description */}
                <div>
                  <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                    {t === 'tr' ? 'Açıklama' : 'Description'}
                  </p>
                  <p className="text-sm text-gray-700 leading-relaxed">{selectedRequest.description}</p>
                </div>

                <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-xs">
                  {ayrintiSatirlari(selectedRequest).filter(([, deger]) => deger).map(([etiket, deger]) => (
                    <React.Fragment key={etiket}>
                      <dt className="text-gray-500">{etiket}</dt>
                      <dd className="font-medium text-gray-800 break-words">{deger}</dd>
                    </React.Fragment>
                  ))}
                </dl>
                {selectedRequest.fileUrl && (
                  <a href={selectedRequest.fileUrl} target="_blank" rel="noopener noreferrer"
                    className="flex items-center gap-2 text-xs font-bold text-blue-700 hover:underline break-all">
                    <FileText className="w-4 h-4 flex-shrink-0" />
                    {selectedRequest.fileName || (t === 'tr' ? 'Ek dosya' : 'Attachment')}
                  </a>
                )}

                {/* Payload preview */}
                {selectedRequest.payload && (
                  <div className="bg-gray-50 rounded-2xl p-4">
                    <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-2">
                      {t === 'tr' ? 'Talep Detayları' : 'Request Details'}
                    </p>
                    <div className="space-y-1">
                      {Object.entries(selectedRequest.payload).filter(([, v]) => v != null && v !== '').slice(0, 8).map(([k, v]) => (
                        <div key={k} className="flex items-center justify-between text-xs">
                          <span className="text-gray-500 capitalize">{k.replace(/_/g, ' ')}</span>
                          <span className="font-medium text-gray-800 truncate max-w-[200px]">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Existing manager note */}
                {selectedRequest.managerNote && (
                  <div className="bg-blue-50 rounded-2xl p-4">
                    <p className="text-[10px] font-bold text-blue-400 uppercase tracking-wider mb-1">
                      {t === 'tr' ? 'Yönetici Notu' : "Manager's Note"}
                    </p>
                    <p className="text-sm text-blue-700">{selectedRequest.managerNote}</p>
                    {selectedRequest.approvedBy && (
                      <p className="text-[10px] text-blue-400 mt-1">— {selectedRequest.approvedBy}</p>
                    )}
                  </div>
                )}

                {/* Manager action area */}
                {isMgr && bekliyorMu(selectedRequest.status) && (
                  <div className="space-y-3">
                    <div>
                      <label className="text-[10px] font-bold text-gray-400 uppercase tracking-wider">
                        {t === 'tr' ? 'Yönetici Notu (isteğe bağlı)' : 'Manager Note (optional)'}
                      </label>
                      <textarea
                        value={managerNote}
                        onChange={e => setManagerNote(e.target.value)}
                        maxLength={2000}
                        rows={2}
                        placeholder={t === 'tr' ? 'Onay veya ret gerekçesi…' : 'Reason for approval or rejection…'}
                        className="apple-input w-full mt-1 resize-none text-sm"
                      />
                    </div>
                    <div className="flex gap-3">
                      {selectedRequest.status === 'pending' && (
                        <button
                          onClick={() => handleDecision('in_review')}
                          disabled={processing}
                          className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-blue-50 text-blue-700 font-bold text-sm hover:bg-blue-100 transition-colors disabled:opacity-50"
                        >
                          <Clock className="w-4 h-4" />
                          {t === 'tr' ? 'İncelemeye al' : 'Take under review'}
                        </button>
                      )}
                      <button
                        onClick={() => handleDecision('rejected')}
                        disabled={processing}
                        className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-red-50 text-red-700 font-bold text-sm hover:bg-red-100 transition-colors disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        {t === 'tr' ? 'Reddet' : 'Reject'}
                      </button>
                      <button
                        onClick={() => handleDecision('approved')}
                        disabled={processing}
                        className="flex-1 flex items-center justify-center gap-2 py-3 rounded-2xl bg-emerald-500 text-white font-bold text-sm hover:bg-emerald-600 transition-colors disabled:opacity-50"
                      >
                        {processing
                          ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          : <CheckCircle2 className="w-4 h-4" />}
                        {t === 'tr' ? 'Onayla' : 'Approve'}
                      </button>
                    </div>
                  </div>
                )}

                {!isMgr && bekliyorMu(selectedRequest.status) && (
                  <div className="flex items-center gap-2 bg-amber-50 rounded-2xl px-4 py-3">
                    <Clock className="w-4 h-4 text-amber-600 flex-shrink-0" />
                    <p className="text-xs text-amber-700 font-medium">
                      {t === 'tr' ? 'Talebiniz yönetici onayı bekliyor.' : 'Your request is awaiting manager approval.'}
                    </p>
                  </div>
                )}
              </div>

              <div className="px-6 pb-6">
                <button onClick={pencereyiKapat}
                  className="apple-button-secondary w-full">
                  {t === 'tr' ? 'Kapat' : 'Close'}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── Hook: returns pending count for notification badge ────────────────────────

export function usePendingApprovalCount(userRole: string | null, userEmail?: string | null): number {
  const [count, setCount] = useState(0);
  useEffect(() => {
    const isMgr = userRole === 'Admin' || userRole === 'Manager';
    if (!isMgr) { setCount(0); return; }
    const q = query(collection(db, 'approvalRequests'), where('status', 'in', BEKLEYEN_DURUMLAR));
    const unsub = onSnapshot(q, snap => setCount(snap.size), () => setCount(0));
    return () => unsub();
  }, [userRole, userEmail]);
  return count;
}
