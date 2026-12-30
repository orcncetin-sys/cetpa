import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Scale, FileText, ShieldCheck, Plus, Search, Trash2, Edit2,
  AlertTriangle, CheckCircle2, Clock, Calendar, ChevronRight, Folder, X, Eye, TrendingUp,
  Upload, ThumbsUp, ThumbsDown, Send, Paperclip, CheckSquare
} from 'lucide-react';
import { confirmAction, confirmDelete } from '../lib/confirm';
import { db, auth, storage } from '../firebase';
import {
  collection, onSnapshot, addDoc, updateDoc, deleteDoc,
  doc, serverTimestamp, query
} from '../lib/dbClient';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import { logFirestoreError, OperationType } from '../utils/firebase';
import { zamanDate, tarihYaz, bugunAnahtari } from '../utils/zaman';
import {
  type Contract,
  type LegalCase,
  type ComplianceItem,
  type LegalDoc,
  type OnayDurumu,
  type HukukKategorisi,
  type HukukAciliyeti
} from '../types';
import { talepAc, kararVer, talepleriAl, type OnayKaydi, type OnayKarari } from '../services/onayIstemcisi';
import { metniKes } from '../utils/muhasebe/ekstreOku';
import { cn } from '../lib/utils';
import { sortByCreatedAt, byField } from '../utils/fsSort';
import { paraYaz } from '../utils/currency';
import { oc } from '../i18n/ortak';

const SortHeader: React.FC<{ label: string; sortKey: string; currentSort: { key: string; direction: 'asc' | 'desc' } | null; onSort: (key: string) => void }> = ({ label, sortKey, currentSort, onSort }) => (
  <th 
    className="py-4 px-6 text-[#86868B] font-bold cursor-pointer hover:bg-gray-50 transition-colors group/header"
    onClick={() => onSort(sortKey)}
  >
    <div className="flex items-center gap-2">
      {label}
      <TrendingUp className={cn(
        "w-3 h-3 transition-all opacity-0 group-hover/header:opacity-100",
        currentSort?.key === sortKey ? "opacity-100 text-[#ff4000]" : "text-gray-300",
        currentSort?.key === sortKey && currentSort.direction === 'desc' ? "rotate-180" : ""
      )} />
    </div>
  </th>
);

// Contract, LegalCase, ComplianceItem are imported from ../types

/** Onay durumu → ortak sözlük anahtarı ve renk; süzgeç çipleri de bu sırayla çizilir. */
const ONAY_DURUMU: Record<OnayDurumu, { anahtar: 'bekliyor' | 'incelemede' | 'onaylandi' | 'reddedildi'; renk: string }> = {
  pending:   { anahtar: 'bekliyor',   renk: 'bg-orange-100 text-orange-700' },
  in_review: { anahtar: 'incelemede', renk: 'bg-blue-100 text-blue-700' },
  approved:  { anahtar: 'onaylandi',  renk: 'bg-green-100 text-green-700' },
  rejected:  { anahtar: 'reddedildi', renk: 'bg-red-100 text-red-700' },
};
const ONAY_SUZGECLERI = ['Tümü', 'pending', 'in_review', 'approved', 'rejected'] as const;

interface LegalModuleProps {
  currentLanguage: 'tr' | 'en';
  isAuthenticated: boolean;
  userRole: string | null;
}

const LegalModule: React.FC<LegalModuleProps> = ({ currentLanguage, userRole }) => {
  const [activeTab, setActiveTab] = useState<'contracts' | 'cases' | 'compliance' | 'documents' | 'approvals'>('contracts');
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [cases, setCases] = useState<LegalCase[]>([]);
  /** KVKK veri sahibi talepleri — 2026-09-04'e kadar bu koleksiyona YAZILIYOR ama
   *  hicbir yerde OKUNMUYORDU; ekrandaki metin "dataRequests koleksiyonunda izlenir"
   *  diyordu ama izleyen bir yuzey yoktu. KVKK m.13: 30 gun icinde sonuclandirilmali. */
  const [dataRequests, setDataRequests] = useState<Array<{
    id: string; subjectEmail: string; type: string; status: string;
    requestedBy?: string | null; createdAt?: unknown;
  }>>([]);
  const [compliance, setCompliance] = useState<ComplianceItem[]>([]);
  const [legalDocs, setLegalDocs] = useState<LegalDoc[]>([]);
  /** `null` = liste henüz alınamadı (yükleniyor ya da hata): sayaç, rozet ve boş liste iletisi basılmaz. */
  const [approvals, setApprovals] = useState<OnayKaydi[] | null>(null);
  const [onaylarAlinamadi, setOnaylarAlinamadi] = useState(false);
  /** Liste isteği sırası: geç gelen eski yanıt yenisinin üstüne yazmaz. */
  const onayIstekSirasi = useRef(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [contractsFilter, setContractsFilter] = useState<'Tümü' | 'Aktif' | 'Yenileme Bekliyor' | 'Süresi Dolan' | 'Taslak'>('Tümü');
  const [casesFilter, setCasesFilter] = useState<'Tümü' | 'Devam Ediyor' | 'Kazanılan' | 'Kaybedilen' | 'Temyiz'>('Tümü');
  const [complianceFilter, setComplianceFilter] = useState<'Tümü' | 'Uyumlu' | 'Uyumsuz' | 'İncelemede'>('Tümü');
  const [approvalsFilter, setApprovalsFilter] = useState<(typeof ONAY_SUZGECLERI)[number]>('Tümü');
  // KVKK politika paneli + veri talebi formu
  const [kvkkPolicyOpen, setKvkkPolicyOpen] = useState(false);
  const [kvkkReqEmail, setKvkkReqEmail] = useState('');
  const [kvkkReqType, setKvkkReqType] = useState<'erasure' | 'access' | 'rectification'>('erasure');
  const [kvkkReqSaving, setKvkkReqSaving] = useState(false);
  const [kvkkReqDone, setKvkkReqDone] = useState(false);
  const [docsFilter, setDocsFilter] = useState<string>('Tümü');
  const [docUploadCategory, setDocUploadCategory] = useState<string>('Diğer');
  const docUploadRef = useRef<HTMLInputElement>(null);
  const approvalUploadRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  // Approval form state
  const [showApprovalForm, setShowApprovalForm] = useState(false);
  const [approvalForm, setApprovalForm] = useState({
    title: '', description: '', category: 'Belge' as HukukKategorisi,
    urgency: 'Orta' as HukukAciliyeti
  });
  const [approvalFile, setApprovalFile] = useState<File | null>(null);
  const [approvalNoteMap, setApprovalNoteMap] = useState<Record<string, string>>({});

  // Sorting States
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' } | null>(null);

  const handleDocUpload = async (e: React.ChangeEvent<HTMLInputElement>, category: string) => {
    if (!e.target.files?.[0]) return;
    const file = e.target.files[0];
    setUploading(true);
    try {
      const storageRef = ref(storage, `legal-docs/${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      await addDoc(collection(db, 'legalDocs'), {
        title: file.name, type: category, date: bugunAnahtari(),
        status: 'Aktif', fileUrl: url, fileName: file.name, fileSize: file.size,
        uploadedBy: auth.currentUser?.email || 'unknown', createdAt: serverTimestamp()
      });
      showToast(currentLanguage === 'tr' ? `"${file.name}" yüklendi` : `"${file.name}" uploaded`);
    } catch (err) {
      logFirestoreError(err, OperationType.CREATE, 'legalDocs', auth.currentUser?.uid);
      showToast(currentLanguage === 'tr' ? 'Yükleme başarısız' : 'Upload failed', 'error');
    } finally { setUploading(false); if (e.target) e.target.value = ''; }
  };

  const handleApprovalFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) setApprovalFile(e.target.files[0]);
  };

  /** Hukuk onay listesi canlı DEĞİLDİR: açılışta, her talep ve her karar sonrasında uçtan yeniden alınır. */
  const onaylariYenile = useCallback(async () => {
    const sira = ++onayIstekSirasi.current;
    const sonuc = await talepleriAl();
    if (sira !== onayIstekSirasi.current) return;
    if (sonuc.ok) setApprovals(sonuc.talepler.filter(a => a.type === 'legal'));
    setOnaylarAlinamadi(!sonuc.ok);
  }, []);

  useEffect(() => { void onaylariYenile(); }, [onaylariYenile]);

  const handleSubmitApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvalForm.title) return;
    setUploading(true);
    try {
      let dosya: { fileUrl: string; fileName: string; fileSize: number } | undefined;
      if (approvalFile) {
        const storageRef = ref(storage, `approval-docs/${Date.now()}_${approvalFile.name}`);
        await uploadBytes(storageRef, approvalFile);
        dosya = {
          fileUrl: await getDownloadURL(storageRef),
          fileName: metniKes(approvalFile.name, 200),
          fileSize: approvalFile.size,
        };
      }
      // Gövde alanları TEK TEK: talep edeni, durumu ve zamanı sunucu yazar.
      const sonuc = await talepAc({
        type: 'legal',
        title: approvalForm.title,
        description: approvalForm.description,
        category: approvalForm.category,
        urgency: approvalForm.urgency,
        ...dosya,
      });
      void onaylariYenile();
      if (!sonuc.ok) {
        showToast(sonuc.hata, 'error');
        return;
      }
      showToast(currentLanguage === 'tr' ? 'Onay talebi oluşturuldu' : 'Approval request submitted');
      setApprovalForm({ title: '', description: '', category: 'Belge', urgency: 'Orta' });
      setApprovalFile(null);
      setShowApprovalForm(false);
    } catch (err) {
      // Buraya yalnız dosya yüklemesi düşer (istemci işlevleri fırlatmaz).
      logFirestoreError(err, OperationType.CREATE, 'approvalRequests', auth.currentUser?.uid);
      showToast(oc(currentLanguage).hata_olustu, 'error');
    } finally { setUploading(false); }
  };

  // Karar uçuştayken aynı kayda ikinci karar gönderilmez: ilki kaydedildikten sonra ikincisi «geçirilemez» hatası basardı.
  const kararUcusta = useRef(new Set<string>());
  const handleApprovalAction = async (id: string, karar: OnayKarari) => {
    if (kararUcusta.current.has(id)) return;
    kararUcusta.current.add(id);
    const sonuc = await kararVer(id, karar, approvalNoteMap[id]);
    kararUcusta.current.delete(id);
    void onaylariYenile();
    if (!sonuc.ok) {
      showToast(sonuc.hata, 'error');
      return;
    }
    showToast(
      sonuc.status === 'approved'
        ? (currentLanguage === 'tr' ? 'Talep onaylandı' : 'Request approved')
        : sonuc.status === 'rejected'
        ? (currentLanguage === 'tr' ? 'Talep reddedildi' : 'Request rejected')
        : (currentLanguage === 'tr' ? 'İncelemeye alındı' : 'Under review'),
      sonuc.status === 'approved' ? 'success' : sonuc.status === 'rejected' ? 'error' : 'info'
    );
    setApprovalNoteMap(prev => { const n = { ...prev }; delete n[id]; return n; });
  };

  const handleDeleteDoc = async (id: string) => {
    const ok = await confirmAction({
      title: currentLanguage === 'tr' ? 'Belgeyi Sil' : 'Delete Document',
      message: currentLanguage === 'tr' ? 'Bu belgeyi kalıcı olarak silmek istediğinize emin misiniz?' : 'Are you sure you want to permanently delete this document?',
      confirmLabel: oc(currentLanguage).sil,
      variant: 'danger',
    });
    if (!ok) return;
    try { await deleteDoc(doc(db, 'legalDocs', id)); showToast(currentLanguage === 'tr' ? 'Belge silindi' : 'Document deleted'); }
    catch (err) { logFirestoreError(err, OperationType.DELETE, `legalDocs/${id}`, auth.currentUser?.uid); }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    handleDocUpload(e, docUploadCategory);
  };

  const handleSort = (key: string) => {
    let direction: 'asc' | 'desc' = 'asc';
    if (sortConfig && sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const getSortedData = <T extends Record<string, any>>(data: T[]) => {
    if (!sortConfig) return data;
    return [...data].sort((a, b) => {
      const aVal = a[sortConfig.key];
      const bVal = b[sortConfig.key];
      if (aVal < bVal) return sortConfig.direction === 'asc' ? -1 : 1;
      if (aVal > bVal) return sortConfig.direction === 'asc' ? 1 : -1;
      return 0;
    });
  };
  
  // Modal States
  const [modalConfig, setModalConfig] = useState<{ isOpen: boolean; type: 'contract' | 'case' | 'compliance' | 'documents' | null; mode: 'add' | 'edit' | 'view'; data: Contract | LegalCase | ComplianceItem | LegalDoc | string | null }>({
    isOpen: false,
    type: null,
    mode: 'add',
    data: null
  });
  
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' | 'info' } | null>(null);

  const showToast = (msg: string, type: 'success' | 'error' | 'info' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };

  useEffect(() => {
    const unsubs: (() => void)[] = [];
    // Stagger subscriptions to prevent Firebase watch-stream assertion errors
    // when many listeners are registered simultaneously.
    const t1 = setTimeout(() => {
      unsubs.push(onSnapshot(query(collection(db, 'contracts')), (snap) => {
        setContracts(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as Contract))).sort(byField('no','asc')));
      }, (err) => logFirestoreError(err, OperationType.LIST, 'contracts', auth.currentUser?.uid)));
    }, 0);
    const t2 = setTimeout(() => {
      unsubs.push(onSnapshot(query(collection(db, 'legalCases')), (snap) => {
        setCases(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as LegalCase))).sort(byField('no','asc')));
      }, (err) => logFirestoreError(err, OperationType.LIST, 'legalCases', auth.currentUser?.uid)));
    }, 150);
    const t3 = setTimeout(() => {
      unsubs.push(onSnapshot(query(collection(db, 'complianceItems')), (snap) => {
        setCompliance(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as ComplianceItem))).sort(byField('title','asc')));
      }, (err) => logFirestoreError(err, OperationType.LIST, 'complianceItems', auth.currentUser?.uid)));
    }, 300);

    const t4 = setTimeout(() => {
      unsubs.push(onSnapshot(query(collection(db, 'legalDocs')), (snap) => {
        setLegalDocs(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as LegalDoc))));
      }, (err) => logFirestoreError(err, OperationType.LIST, 'legalDocs', auth.currentUser?.uid)));
    }, 450);
    const t6 = setTimeout(() => {
      unsubs.push(onSnapshot(query(collection(db, 'dataRequests')), (snap) => {
        setDataRequests(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as typeof dataRequests[number]))));
      }, (err) => logFirestoreError(err, OperationType.LIST, 'dataRequests', auth.currentUser?.uid)));
    }, 750);

    return () => {
      clearTimeout(t1); clearTimeout(t2); clearTimeout(t3); clearTimeout(t4); clearTimeout(t6);
      unsubs.forEach(u => u());
    };
  }, []);

  const saveContracts = async (newContract: Omit<Contract, 'id'>) => {
    try {
      if (modalConfig.mode === 'edit' && typeof modalConfig.data === 'object' && modalConfig.data !== null && 'id' in modalConfig.data) {
        await updateDoc(doc(db, 'contracts', (modalConfig.data as Contract).id), newContract as Record<string, unknown>);
        showToast(currentLanguage === 'tr' ? 'Sözleşme güncellendi' : 'Contract updated');
      } else {
        await addDoc(collection(db, 'contracts'), { ...newContract, createdAt: serverTimestamp() });
        showToast(currentLanguage === 'tr' ? 'Sözleşme oluşturuldu' : 'Contract created');
      }
    } catch (err) {
      logFirestoreError(err, modalConfig.mode === 'edit' ? OperationType.UPDATE : OperationType.CREATE, 'contracts', auth.currentUser?.uid);
      showToast(oc(currentLanguage).hata_olustu, 'error');
    }
  };

  const saveCases = async (newCase: Omit<LegalCase, 'id'>) => {
    try {
      if (modalConfig.mode === 'edit' && typeof modalConfig.data === 'object' && modalConfig.data !== null && 'id' in modalConfig.data) {
        await updateDoc(doc(db, 'legalCases', (modalConfig.data as LegalCase).id), newCase as Record<string, unknown>);
        showToast(currentLanguage === 'tr' ? 'Dava güncellendi' : 'Case updated');
      } else {
        await addDoc(collection(db, 'legalCases'), { ...newCase, createdAt: serverTimestamp() });
        showToast(currentLanguage === 'tr' ? 'Dava oluşturuldu' : 'Case created');
      }
    } catch (err) {
      logFirestoreError(err, modalConfig.mode === 'edit' ? OperationType.UPDATE : OperationType.CREATE, 'legalCases', auth.currentUser?.uid);
      showToast(oc(currentLanguage).hata_olustu, 'error');
    }
  };

  const saveCompliance = async (newItem: Omit<ComplianceItem, 'id'>) => {
    try {
      if (modalConfig.mode === 'edit' && typeof modalConfig.data === 'object' && modalConfig.data !== null && 'id' in modalConfig.data) {
        await updateDoc(doc(db, 'complianceItems', (modalConfig.data as ComplianceItem).id), newItem as Record<string, unknown>);
        showToast(currentLanguage === 'tr' ? 'Uyum öğesi güncellendi' : 'Compliance item updated');
      } else {
        await addDoc(collection(db, 'complianceItems'), { ...newItem, createdAt: serverTimestamp() });
        showToast(currentLanguage === 'tr' ? 'Uyum öğesi oluşturuldu' : 'Compliance item created');
      }
    } catch (err) {
      logFirestoreError(err, modalConfig.mode === 'edit' ? OperationType.UPDATE : OperationType.CREATE, 'complianceItems', auth.currentUser?.uid);
      showToast(oc(currentLanguage).hata_olustu, 'error');
    }
  };

  const handleDelete = async (id: string, type: 'contract' | 'case' | 'compliance') => {
    if (!(await confirmDelete(undefined, currentLanguage === 'tr' ? 'tr' : 'en'))) return;
    try {
      const col = type === 'contract' ? 'contracts' : type === 'case' ? 'legalCases' : 'complianceItems';
      await deleteDoc(doc(db, col, id));
      showToast(oc(currentLanguage).kayit_basariyla_silindi);
    } catch (err) {
      logFirestoreError(err, OperationType.DELETE, `${type}s/${id}`, auth.currentUser?.uid);
      showToast(oc(currentLanguage).hata_olustu, 'error');
    }
  };

  const handleSaveModal = async (e: React.FormEvent) => {
    e.preventDefault();
    const formData = new FormData(e.target as HTMLFormElement);
    const data = Object.fromEntries(formData.entries());
    
    if (modalConfig.type === 'contract') {
      const contractData = {
        ...data,
        value: Number(data.value)
      };
      await saveContracts(contractData as unknown as Omit<Contract, 'id'>);
    } else if (modalConfig.type === 'case') {
      const caseData = {
        ...data,
        amount: Number(data.amount)
      };
      await saveCases(caseData as unknown as Omit<LegalCase, 'id'>);
    } else if (modalConfig.type === 'compliance') {
      const compData = {
        ...data,
        isCritical: data.isCritical === 'true'
      };
      await saveCompliance(compData as unknown as Omit<ComplianceItem, 'id'>);
    }
    
    setModalConfig({ isOpen: false, type: null, mode: 'add', data: null });
  };

  const t = {
    contracts: oc(currentLanguage).sozlesmeler,
    cases: currentLanguage === 'tr' ? 'Dava & İtirazlar' : 'Cases & Objections',
    compliance: currentLanguage === 'tr' ? 'Uyum & KVKK' : 'Compliance & GDPR',
    documents: currentLanguage === 'tr' ? 'Belgeler' : 'Documents',
    add: oc(currentLanguage).ekle,
    search: oc(currentLanguage).ara,
    status: oc(currentLanguage).durum,
    actions: oc(currentLanguage).islemler,
  };

  // KPIs — null-guard (undefined value/amount crash engeli).
  const activeContractsValue = contracts.filter(c => c.status === 'Aktif').reduce((sum, c) => sum + (Number(c.value) || 0), 0);
  const totalCasesValue = cases.reduce((sum, c) => sum + (Number(c.amount) || 0), 0);

  const onayMgr = userRole === 'Admin' || userRole === 'Manager';
  const onaySay = (durum: OnayDurumu) => (approvals ? approvals.filter(a => a.status === durum).length : '—');
  const gorunenOnaylar = (approvals ?? []).filter(a => approvalsFilter === 'Tümü' || a.status === approvalsFilter);

  return (
    <div className="space-y-6">
      {/* Tabs */}
      <div className="flex gap-2 p-1.5 bg-white border border-gray-200 rounded-2xl w-max shadow-sm overflow-x-auto max-w-full scrollbar-none">
        {[
          { id: 'contracts', label: t.contracts, icon: FileText, count: contracts.length },
          { id: 'cases', label: t.cases, icon: Scale, count: cases.length },
          { id: 'compliance', label: t.compliance, icon: ShieldCheck, count: compliance.length },
          { id: 'documents', label: t.documents, icon: Folder, count: legalDocs.length },
          { id: 'approvals', label: oc(currentLanguage).onaylar, icon: CheckSquare, count: approvals ? approvals.filter(a => a.status === 'pending' || a.status === 'in_review').length : null },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as 'contracts' | 'cases' | 'compliance' | 'documents' | 'approvals')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-all whitespace-nowrap ${activeTab === tab.id ? 'bg-[#ff4000] text-white shadow-md' : 'text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-50'}`}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
            {tab.count !== null && (
              <span className={`px-2 py-0.5 rounded-full text-[10px] ${activeTab === tab.id ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-500'}`}>
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Content */}
      <AnimatePresence mode="wait">
        {/* CONTRACTS TAB */}
        {activeTab === 'contracts' && (
          <motion.div key="contracts" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <button className="apple-card p-6 flex flex-col justify-between cursor-pointer group text-left" onClick={() => { setActiveTab('contracts'); setContractsFilter('Tümü'); setSearchQuery(''); }}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{oc(currentLanguage).toplam}</p>
                  <FileText className="w-5 h-5 text-blue-500" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{contracts.length}</p>
              </button>
              <button className="apple-card p-6 flex flex-col justify-between cursor-pointer group text-left" onClick={() => { setActiveTab('contracts'); setContractsFilter('Aktif'); setSearchQuery(''); }}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{oc(currentLanguage).aktif}</p>
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{contracts.filter(c => c.status === 'Aktif').length}</p>
              </button>
              <button className="apple-card p-6 flex flex-col justify-between cursor-pointer group text-left" onClick={() => { setActiveTab('contracts'); setContractsFilter('Yenileme Bekliyor'); setSearchQuery(''); }}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{currentLanguage === 'tr' ? 'Sona Yaklaşan' : 'Expiring Soon'}</p>
                  <AlertTriangle className="w-5 h-5 text-orange-500" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{contracts.filter(c => c.status === 'Yenileme Bekliyor').length}</p>
              </button>
              <button className="apple-card p-6 flex flex-col justify-between cursor-pointer group text-left" onClick={() => setActiveTab('contracts')}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{currentLanguage === 'tr' ? 'Aktif Değer' : 'Active Value'}</p>
                  <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-[#ff4000] transition-colors" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{paraYaz(activeContractsValue, { ondalik: 0 })}</p>
              </button>
            </div>

            {/* Search & Add */}
            <div className="flex flex-col sm:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                <input 
                  type="text" 
                  placeholder={currentLanguage === 'tr' ? 'Sözleşme ara...' : 'Search contracts...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="apple-input w-full pl-12 pr-4 py-3"
                />
              </div>
              <button onClick={() => setModalConfig({ isOpen: true, type: 'contract', mode: 'add', data: null })} className="apple-button-primary flex items-center justify-center gap-2 px-6 py-3">
                <Plus className="w-5 h-5" /> {t.add}
              </button>
            </div>

            {/* Table */}
            <div className="apple-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-[560px] w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <SortHeader label={currentLanguage === 'tr' ? 'No' : 'No'} sortKey="no" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).baslik} sortKey="title" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).taraf} sortKey="party" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).bitis} sortKey="endDate" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).deger} sortKey="value" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={t.status} sortKey="status" currentSort={sortConfig} onSort={handleSort} />
                      <th className="py-4 px-6 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {getSortedData(contracts.filter(c => 
                      (contractsFilter === 'Tümü' || c.status === contractsFilter) &&
                      (c.title.toLowerCase().includes(searchQuery.toLowerCase()) || c.party.toLowerCase().includes(searchQuery.toLowerCase()))
                    )).map((contract: Contract) => (
                      <tr key={contract.id} className="hover:bg-gray-50 transition-colors group">
                        <td className="py-4 px-6 font-mono text-xs text-gray-500">{contract.no}</td>
                        <td className="py-4 px-6 font-bold text-[#1D1D1F]">{contract.title}</td>
                        <td className="py-4 px-6 text-gray-600">{contract.party}</td>
                        <td className="py-4 px-6 text-gray-600 flex items-center gap-1.5"><Calendar className="w-3.5 h-3.5 text-gray-400"/> {contract.endDate}</td>
                        <td className="py-4 px-6 font-semibold text-[#1D1D1F]">{paraYaz(contract.value, { ondalik: 0 })}</td>
                        <td className="py-4 px-6">
                          <span className={`px-3 py-1 rounded-full text-[11px] font-bold ${
                            contract.status === 'Aktif' ? 'bg-green-100 text-green-700' :
                            contract.status === 'Yenileme Bekliyor' ? 'bg-orange-100 text-orange-700' :
                            contract.status === 'Süresi Dolan' ? 'bg-red-100 text-red-700' :
                            'bg-gray-100 text-gray-700'
                          }`}>
                            {contract.status}
                          </span>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => setModalConfig({ isOpen: true, type: 'contract', mode: 'view', data: contract })} className="p-2 hover:bg-blue-50 text-blue-500 rounded-xl transition-colors" title={oc(currentLanguage).incele}><Eye className="w-4 h-4" /></button>
                            <button onClick={() => setModalConfig({ isOpen: true, type: 'contract', mode: 'edit', data: contract })} className="p-2 hover:bg-gray-200 text-gray-500 rounded-xl transition-colors" title={oc(currentLanguage).duzenle}><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => handleDelete(contract.id, 'contract')} className="p-2 hover:bg-red-50 text-red-500 rounded-xl transition-colors" title={oc(currentLanguage).sil}><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* CASES TAB */}
        {activeTab === 'cases' && (
          <motion.div key="cases" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
              <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col justify-between cursor-pointer hover:border-[#ff4000] transition-colors group" onClick={() => { setActiveTab('cases'); setCasesFilter('Tümü'); setSearchQuery(''); }}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{currentLanguage === 'tr' ? 'Toplam Dava' : 'Total Cases'}</p>
                  <Scale className="w-5 h-5 text-blue-500" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{cases.length}</p>
              </div>
              <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col justify-between cursor-pointer hover:border-[#ff4000] transition-colors group" onClick={() => { setActiveTab('cases'); setCasesFilter('Devam Ediyor'); setSearchQuery(''); }}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{currentLanguage === 'tr' ? 'Devam Eden' : 'Ongoing'}</p>
                  <Clock className="w-5 h-5 text-orange-500" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{cases.filter(c => c.status === 'Devam Ediyor').length}</p>
              </div>
              <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col justify-between cursor-pointer hover:border-[#ff4000] transition-colors group" onClick={() => { setActiveTab('cases'); setCasesFilter('Kazanılan'); setSearchQuery(''); }}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{oc(currentLanguage).kazanilan}</p>
                  <CheckCircle2 className="w-5 h-5 text-green-500" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{cases.filter(c => c.status === 'Kazanılan').length}</p>
              </div>
              <div className="bg-white rounded-3xl p-6 border border-gray-100 shadow-sm flex flex-col justify-between cursor-pointer hover:border-[#ff4000] transition-colors group" onClick={() => setActiveTab('cases')}>
                <div className="flex justify-between items-start mb-4">
                  <p className="text-sm font-semibold text-[#86868B]">{oc(currentLanguage).toplam_deger}</p>
                  <ChevronRight className="w-5 h-5 text-gray-400 group-hover:text-[#ff4000] transition-colors" />
                </div>
                <p className="text-3xl font-bold text-[#1D1D1F]">{paraYaz(totalCasesValue, { ondalik: 0 })}</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                <input 
                  type="text" 
                  placeholder={currentLanguage === 'tr' ? 'Dava ara...' : 'Search cases...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-12 pr-4 py-3 bg-white border border-gray-200 rounded-2xl text-sm focus:border-[#ff4000] outline-none transition-all shadow-sm"
                />
              </div>
              <button onClick={() => setModalConfig({ isOpen: true, type: 'case', mode: 'add', data: null })} className="apple-button-primary flex items-center justify-center gap-2 px-6 py-3 rounded-2xl">
                <Plus className="w-5 h-5" /> {currentLanguage === 'tr' ? 'Dava Ekle' : 'Add Case'}
              </button>
            </div>

            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-[560px] w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <SortHeader label="No" sortKey="no" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).baslik} sortKey="title" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={currentLanguage === 'tr' ? 'Mahkeme' : 'court'} sortKey="court" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={currentLanguage === 'tr' ? 'Duruşma' : 'Hearing'} sortKey="nextHearing" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).tutar} sortKey="amount" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={t.status} sortKey="status" currentSort={sortConfig} onSort={handleSort} />
                      <th className="py-4 px-6 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {getSortedData(cases.filter(c => 
                      (casesFilter === 'Tümü' || c.status === casesFilter) &&
                      c.title.toLowerCase().includes(searchQuery.toLowerCase())
                    )).map((item: LegalCase) => (
                      <tr key={item.id} className="hover:bg-gray-50 transition-colors group">
                        <td className="py-4 px-6 font-mono text-xs text-gray-500">{item.no}</td>
                        <td className="py-4 px-6">
                          <p className="font-bold text-[#1D1D1F]">{item.title}</p>
                          <p className="text-[10px] text-gray-400 uppercase tracking-wider">{item.type}</p>
                        </td>
                        <td className="py-4 px-6 text-gray-600">{item.court}</td>
                        <td className="py-4 px-6 text-gray-600">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-gray-400"/>
                            {item.nextHearing || '—'}
                          </div>
                        </td>
                        <td className="py-4 px-6 text-right font-bold text-[#ff4000]">{paraYaz(item.amount, { ondalik: 0 })}</td>
                        <td className="py-4 px-6 text-center">
                          <span className={`px-3 py-1 rounded-full text-[10px] font-bold ${
                            item.status === 'Devam Ediyor' ? 'bg-blue-100 text-blue-700' :
                            item.status === 'Kazanılan' ? 'bg-green-100 text-green-700' :
                            item.status === 'Kaybedilen' ? 'bg-red-100 text-red-700' :
                            'bg-orange-100 text-orange-700'
                          }`}>{item.status}</span>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => setModalConfig({ isOpen: true, type: 'case', mode: 'view', data: item })} className="p-2 hover:bg-blue-50 text-blue-500 rounded-xl transition-colors" title={oc(currentLanguage).incele}><Eye className="w-4 h-4" /></button>
                            <button onClick={() => setModalConfig({ isOpen: true, type: 'case', mode: 'edit', data: item })} className="p-2 hover:bg-gray-100 text-gray-500 rounded-xl transition-colors" title={oc(currentLanguage).duzenle}><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => handleDelete(item.id, 'case')} className="p-2 hover:bg-red-50 text-red-500 rounded-xl transition-colors" title={oc(currentLanguage).sil}><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* COMPLIANCE TAB */}
        {activeTab === 'compliance' && (
          <motion.div key="compliance" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">

            {/* ── KVKK Aydınlatma & Veri Saklama Politikası (belgelenmiş) ── */}
            {(() => {
              const tr = currentLanguage === 'tr';
              return (
                <div className="apple-card p-5 border border-blue-100 bg-blue-50/30">
                  <button
                    onClick={() => setKvkkPolicyOpen(o => !o)}
                    className="w-full flex items-center justify-between text-left"
                  >
                    <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-blue-600" />
                      {tr ? 'KVKK Aydınlatma & Veri Saklama Politikası' : 'KVKK/GDPR Notice & Data Retention Policy'}
                    </h3>
                    <span className="text-xs text-blue-600 font-bold">{kvkkPolicyOpen ? (tr ? 'Gizle ▲' : 'Hide ▲') : (tr ? 'Göster ▼' : 'Show ▼')}</span>
                  </button>
                  {kvkkPolicyOpen && (
                    <div className="mt-4 space-y-4 text-xs text-gray-700 leading-relaxed">
                      <div>
                        <p className="font-bold text-gray-900 mb-1">{tr ? '1. Veri Sorumlusu' : '1. Data Controller'}</p>
                        <p>{tr
                          ? 'CETPA, 6698 sayılı KVKK kapsamında veri sorumlusudur. Veriler Google Firebase (Frankfurt, AB) altyapısında ve kendi PostgreSQL sunucumuzda saklanır.'
                          : 'CETPA is the data controller under KVKK Law 6698. Data is stored on Google Firebase (Frankfurt, EU) and our self-hosted PostgreSQL server.'}</p>
                      </div>
                      <div>
                        <p className="font-bold text-gray-900 mb-1">{tr ? '2. İşlenen Veri Kategorileri' : '2. Processed Data Categories'}</p>
                        <p>{tr
                          ? 'Kimlik (ad, e-posta), iletişim (telefon, adres), müşteri/tedarikçi cari bilgileri (vergi no, bakiye), işlem güvenliği (IP, cihaz, oturum kayıtları).'
                          : 'Identity (name, email), contact (phone, address), customer/supplier account data (tax ID, balance), transaction security (IP, device, session logs).'}</p>
                      </div>
                      <div>
                        <p className="font-bold text-gray-900 mb-1">{tr ? '3. Saklama Süreleri' : '3. Retention Periods'}</p>
                        <ul className="list-disc pl-5 space-y-0.5">
                          <li>{tr ? 'Ticari kayıtlar (fatura, sipariş, cari): 10 yıl (VUK/TTK gereği)' : 'Commercial records (invoices, orders): 10 years (Tax/Commercial Code)'}</li>
                          <li>{tr ? 'Denetim/erişim kayıtları (auditLog): 2 yıl' : 'Audit/access logs: 2 years'}</li>
                          <li>{tr ? 'Hata kayıtları (clientErrors): 90 gün' : 'Error logs: 90 days'}</li>
                          <li>{tr ? 'Oturum çerezleri: 5 gün' : 'Session cookies: 5 days'}</li>
                        </ul>
                      </div>
                      <div>
                        <p className="font-bold text-gray-900 mb-1">{tr ? '4. İlgili Kişi Hakları' : '4. Data Subject Rights'}</p>
                        <p>{tr
                          ? 'KVKK m.11 uyarınca: verilerinize erişme, düzeltilmesini/silinmesini isteme, işlemeye itiraz etme hakkınız vardır. Talepler için aşağıdaki formu kullanın.'
                          : 'Under KVKK Art.11: you have the right to access, rectify/erase your data and object to processing. Use the form below for requests.'}</p>
                      </div>
                      <div className="border-t border-blue-100 pt-4">
                        <p className="font-bold text-gray-900 mb-2">{tr ? 'Veri Silme / Erişim Talebi Oluştur' : 'Create Data Deletion / Access Request'}</p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="email"
                            placeholder={tr ? 'İlgili kişi e-postası' : 'Data subject email'}
                            value={kvkkReqEmail}
                            onChange={e => setKvkkReqEmail(e.target.value)}
                            className="apple-input text-xs flex-1"
                          />
                          <select value={kvkkReqType} onChange={e => setKvkkReqType(e.target.value as 'erasure' | 'access' | 'rectification')} className="apple-input text-xs">
                            <option value="erasure">{tr ? 'Silme' : 'Erasure'}</option>
                            <option value="access">{tr ? 'Erişim' : 'Access'}</option>
                            <option value="rectification">{tr ? 'Düzeltme' : 'Rectification'}</option>
                          </select>
                          <button
                            disabled={!kvkkReqEmail || kvkkReqSaving}
                            onClick={async () => {
                              if (!kvkkReqEmail) return;
                              setKvkkReqSaving(true);
                              try {
                                await addDoc(collection(db, 'dataRequests'), {
                                  subjectEmail: kvkkReqEmail, type: kvkkReqType, status: 'Bekliyor',
                                  requestedBy: auth.currentUser?.email ?? null, createdAt: serverTimestamp(),
                                });
                                setKvkkReqEmail(''); setKvkkReqDone(true); setTimeout(() => setKvkkReqDone(false), 2500);
                              } catch (err) { logFirestoreError(err, OperationType.CREATE, 'dataRequests', auth.currentUser?.uid); }
                              setKvkkReqSaving(false);
                            }}
                            className="apple-button-primary text-xs whitespace-nowrap"
                          >
                            {kvkkReqDone ? (oc(tr).kaydedildi) : (tr ? 'Talep Oluştur' : 'Create Request')}
                          </button>
                        </div>
                        <p className="text-[10px] text-gray-400 mt-2">{tr
                          ? 'Talep, 30 gün içinde sonuçlandırılmalıdır (KVKK m.13).'
                          : 'Requests must be resolved within 30 days (KVKK Art.13).'}</p>

                        {/* TALEP LISTESI (2026-09-04): kayitlar yaziliyor ama hicbir
                            yerde gorunmuyordu — kullanici "talep olusturuldu" mesajini
                            gorup sonra takip edemiyordu. 30 gunluk yasal sure de
                            izlenemiyordu; artik gecikenler kirmizi. */}
                        <div className="mt-4 border-t border-gray-100 pt-3">
                          <p className="text-xs font-semibold text-gray-700 mb-2">
                            {tr ? `Talepler (${dataRequests.length})` : `Requests (${dataRequests.length})`}
                          </p>
                          {dataRequests.length === 0 ? (
                            <p className="text-[11px] text-gray-400">{tr ? 'Henüz talep yok.' : 'No requests yet.'}</p>
                          ) : (
                            <div className="space-y-1.5 max-h-64 overflow-y-auto">
                              {dataRequests.map(r => {
                                const d = zamanDate(r.createdAt);
                                const gun = d ? Math.floor((Date.now() - d.getTime()) / 86400000) : null;
                                const acik = r.status !== 'Tamamlandı' && r.status !== 'Reddedildi';
                                const gecikti = acik && gun !== null && gun > 30;
                                return (
                                  <div key={r.id} className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-[11px] ${gecikti ? 'bg-red-50' : 'bg-gray-50'}`}>
                                    <div className="min-w-0">
                                      <p className="font-medium text-gray-800 truncate">{r.subjectEmail}</p>
                                      <p className="text-[10px] text-gray-500">
                                        {r.type}
                                        {d && ` · ${tarihYaz(r.createdAt)}`}
                                        {gun !== null && ` · ${gun} ${oc(tr).gun}`}
                                        {gecikti && (tr ? ' · SÜRE AŞILDI' : ' · OVERDUE')}
                                      </p>
                                    </div>
                                    <select
                                      value={r.status}
                                      onChange={async e => {
                                        try { await updateDoc(doc(db, 'dataRequests', r.id), { status: e.target.value }); }
                                        catch (err) { logFirestoreError(err, OperationType.UPDATE, 'dataRequests', auth.currentUser?.uid); }
                                      }}
                                      className="apple-input text-[10px] px-2 py-1 flex-shrink-0"
                                    >
                                      <option>Bekliyor</option>
                                      <option>İşlemde</option>
                                      <option>Tamamlandı</option>
                                      <option>Reddedildi</option>
                                    </select>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="flex flex-col sm:flex-row gap-4">
              <div className="relative flex-1">
                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
                <input 
                  type="text" 
                  placeholder={currentLanguage === 'tr' ? 'Uyum maddesi ara...' : 'Search compliance items...'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-12 pr-4 py-3 bg-white border border-gray-200 rounded-2xl text-sm focus:border-[#ff4000] outline-none transition-all shadow-sm"
                />
              </div>
              <button onClick={() => setModalConfig({ isOpen: true, type: 'compliance', mode: 'add', data: null })} className="apple-button-primary flex items-center justify-center gap-2 px-6 py-3 rounded-2xl">
                <Plus className="w-5 h-5" /> {oc(currentLanguage).yeni_ekle}
              </button>
            </div>

            <div className="flex gap-2">
              {['Tümü', 'Uyumlu', 'Uyumsuz', 'İncelemede'].map(f => (
                <button key={f} onClick={() => { setComplianceFilter(f as 'Tümü' | 'Uyumlu' | 'Uyumsuz' | 'İncelemede'); setSearchQuery(''); }} className={`px-4 py-2 rounded-full text-xs font-bold ${complianceFilter === f ? 'bg-[#ff4000] text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{f}</button>
              ))}
            </div>

            <div className="bg-white rounded-3xl border border-gray-100 shadow-sm overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-[560px] w-full text-sm text-left">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <SortHeader label={oc(currentLanguage).baslik} sortKey="title" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).sorumlu} sortKey="responsible" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={oc(currentLanguage).tarih} sortKey="nextDate" currentSort={sortConfig} onSort={handleSort} />
                      <SortHeader label={t.status} sortKey="status" currentSort={sortConfig} onSort={handleSort} />
                      <th className="py-4 px-6 text-right"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {getSortedData(compliance.filter(c => (complianceFilter === 'Tümü' || c.status === complianceFilter) && c.title.toLowerCase().includes(searchQuery.toLowerCase()))).map((item: ComplianceItem) => (
                      <tr key={item.id} className="hover:bg-gray-50 transition-colors group">
                        <td className="py-4 px-6">
                          <div className="flex items-center gap-2">
                            <p className="font-bold text-[#1D1D1F]">{item.title}</p>
                            {item.isCritical && <span className="text-[9px] font-bold text-red-500 bg-red-50 px-1.5 py-0.5 rounded uppercase">Kritik</span>}
                          </div>
                          <p className="text-[11px] text-gray-400 italic truncate max-w-xs">{item.description}</p>
                        </td>
                        <td className="py-4 px-6 text-gray-600 font-medium">{item.responsible}</td>
                        <td className="py-4 px-6 text-gray-600">
                          <div className="flex items-center gap-1.5">
                            <Calendar className="w-3.5 h-3.5 text-gray-400"/>
                            {item.nextDate}
                          </div>
                        </td>
                        <td className="py-4 px-6 text-center">
                          <span className={`flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold ${
                            item.status === 'Uyumlu' ? 'bg-green-100 text-green-700' :
                            item.status === 'Uyumsuz' ? 'bg-red-100 text-red-700' :
                            item.status === 'İncelemede' ? 'bg-yellow-100 text-yellow-700' :
                            'bg-blue-100 text-blue-700'
                          }`}>
                            {item.status === 'Uyumlu' && <CheckCircle2 className="w-3 h-3" />}
                            {item.status === 'Uyumsuz' && <AlertTriangle className="w-3 h-3" />}
                            {item.status === 'İncelemede' && <Clock className="w-3 h-3" />}
                            {item.status}
                          </span>
                        </td>
                        <td className="py-4 px-6 text-right">
                          <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                            <button onClick={() => setModalConfig({ isOpen: true, type: 'compliance', mode: 'view', data: item })} className="p-2 hover:bg-blue-50 text-blue-500 rounded-xl transition-colors" title={oc(currentLanguage).incele}><Eye className="w-4 h-4" /></button>
                            <button onClick={() => setModalConfig({ isOpen: true, type: 'compliance', mode: 'edit', data: item })} className="p-2 hover:bg-gray-100 text-gray-500 rounded-xl transition-colors" title={oc(currentLanguage).duzenle}><Edit2 className="w-4 h-4" /></button>
                            <button onClick={() => handleDelete(item.id, 'compliance')} className="p-2 hover:bg-red-50 text-red-500 rounded-xl transition-colors" title={oc(currentLanguage).sil}><Trash2 className="w-4 h-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </motion.div>
        )}

        {/* DOCUMENTS TAB */}
        {activeTab === 'documents' && (
          <motion.div key="documents" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            {/* Upload Controls */}
            <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
              <div className="flex flex-wrap gap-2">
                {['Tümü', 'Sözleşme Şablonları', 'Hukuki Yazışmalar', 'Mahkeme Belgeleri', 'Diğer'].map(cat => (
                  <button key={cat} onClick={() => setDocsFilter(cat)} className={`px-3 py-1.5 rounded-full text-xs font-bold transition-all ${docsFilter === cat ? 'bg-[#ff4000] text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{cat}</button>
                ))}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <select value={docUploadCategory} onChange={e => setDocUploadCategory(e.target.value)} className="apple-input text-sm py-2 px-3 rounded-xl">
                  <option value="Sözleşme Şablonları">{currentLanguage === 'tr' ? 'Sözleşme Şablonları' : 'Contract Templates'}</option>
                  <option value="Hukuki Yazışmalar">{currentLanguage === 'tr' ? 'Hukuki Yazışmalar' : 'Legal Correspondence'}</option>
                  <option value="Mahkeme Belgeleri">{currentLanguage === 'tr' ? 'Mahkeme Belgeleri' : 'Court Documents'}</option>
                  <option value="Diğer">{oc(currentLanguage).diger}</option>
                </select>
                <input type="file" ref={docUploadRef} className="hidden" onChange={e => handleDocUpload(e, docUploadCategory)} />
                <button onClick={() => docUploadRef.current?.click()} disabled={uploading} className="apple-button-primary flex items-center gap-2 px-5 py-2.5 disabled:opacity-60">
                  <Upload className="w-4 h-4" />
                  {uploading ? (currentLanguage === 'tr' ? 'Yükleniyor...' : 'Uploading...') : (currentLanguage === 'tr' ? 'Belge Yükle' : 'Upload')}
                </button>
              </div>
            </div>

            {/* Document List */}
            {legalDocs.filter(d => docsFilter === 'Tümü' || d.type === docsFilter).length === 0 ? (
              <div className="apple-card p-16 text-center">
                <div className="w-20 h-20 bg-gray-50 rounded-3xl flex items-center justify-center mx-auto mb-5">
                  <Folder className="w-10 h-10 text-gray-300" />
                </div>
                <p className="font-bold text-[#1D1D1F] mb-1">{currentLanguage === 'tr' ? 'Belge bulunamadı' : 'No documents found'}</p>
                <p className="text-sm text-gray-400">{currentLanguage === 'tr' ? 'Yeni belge yüklemek için kategori seçip butona tıklayın.' : 'Select a category and click Upload to add documents.'}</p>
              </div>
            ) : (
              <div className="apple-card overflow-hidden">
                <div className="divide-y divide-gray-50">
                  {legalDocs.filter(d => docsFilter === 'Tümü' || d.type === docsFilter).map((document) => (
                    <div key={document.id} className="flex items-center justify-between p-4 hover:bg-gray-50 transition-colors group">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-xl bg-red-50 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5 text-red-500" />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-[#1D1D1F] text-sm truncate">{document.title}</p>
                          <p className="text-[11px] text-gray-400">
                            {document.type} · {document.date}
                            {document.fileSize ? ` · ${(document.fileSize / 1024).toFixed(0)} KB` : ''}
                            {document.uploadedBy ? ` · ${document.uploadedBy}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 opacity-0 group-hover:opacity-100 transition-opacity shrink-0 ml-4">
                        {document.fileUrl && (
                          <a href={document.fileUrl} target="_blank" rel="noopener noreferrer" className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 font-bold text-[11px] hover:bg-blue-100 transition-colors">
                            {oc(currentLanguage).goruntule}
                          </a>
                        )}
                        {document.fileUrl && (
                          <a href={document.fileUrl} download={document.fileName || document.title} className="px-3 py-1.5 rounded-lg bg-[#ff4000]/10 text-[#ff4000] font-bold text-[11px] hover:bg-[#ff4000]/20 transition-colors">
                            {oc(currentLanguage).indir}
                          </a>
                        )}
                        <button onClick={() => handleDeleteDoc(document.id)} className="p-2 hover:bg-red-50 text-red-400 hover:text-red-600 rounded-xl transition-colors" title={oc(currentLanguage).sil}>
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
        {/* APPROVALS TAB */}
        {activeTab === 'approvals' && (
          <motion.div key="approvals" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} className="space-y-6">
            {/* KPI Cards */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {([
                { label: oc(currentLanguage).bekliyor, count: onaySay('pending'), color: 'text-orange-600', bg: 'bg-orange-50', icon: Clock },
                { label: oc(currentLanguage).onaylandi, count: onaySay('approved'), color: 'text-green-600', bg: 'bg-green-50', icon: CheckCircle2 },
                { label: oc(currentLanguage).reddedildi, count: onaySay('rejected'), color: 'text-red-600', bg: 'bg-red-50', icon: ThumbsDown },
                { label: oc(currentLanguage).incelemede, count: onaySay('in_review'), color: 'text-blue-600', bg: 'bg-blue-50', icon: Eye },
              ] as const).map(kpi => (
                <div key={kpi.label} className="apple-card p-5">
                  <div className="flex justify-between items-start mb-3">
                    <p className="text-xs font-bold text-gray-500 uppercase tracking-wide">{kpi.label}</p>
                    <div className={`w-8 h-8 rounded-xl ${kpi.bg} flex items-center justify-center`}>
                      <kpi.icon className={`w-4 h-4 ${kpi.color}`} />
                    </div>
                  </div>
                  <p className="text-3xl font-bold text-[#1D1D1F]">{kpi.count}</p>
                </div>
              ))}
            </div>

            {/* Filter + New Request */}
            <div className="flex flex-col sm:flex-row gap-4 justify-between items-start sm:items-center">
              <div className="flex flex-wrap gap-2">
                {ONAY_SUZGECLERI.map(f => (
                  <button key={f} onClick={() => setApprovalsFilter(f)} className={`px-4 py-2 rounded-full text-xs font-bold transition-all ${approvalsFilter === f ? 'bg-[#ff4000] text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>{f === 'Tümü' ? f : oc(currentLanguage)[ONAY_DURUMU[f].anahtar]}</button>
                ))}
              </div>
              <button onClick={() => setShowApprovalForm(v => !v)} className="apple-button-primary flex items-center gap-2 px-5 py-2.5">
                <Plus className="w-4 h-4" /> {oc(currentLanguage).yeni_talep}
              </button>
            </div>

            {/* New Approval Form */}
            {showApprovalForm && (
              <motion.div initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} className="apple-card p-6">
                <h3 className="text-base font-bold text-[#1D1D1F] mb-5 flex items-center gap-2">
                  <Send className="w-4 h-4 text-[#ff4000]" />
                  {currentLanguage === 'tr' ? 'Yeni Onay Talebi' : 'New Approval Request'}
                </h3>
                <form onSubmit={handleSubmitApproval} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Başlık *' : 'Title *'}</label>
                    <input value={approvalForm.title} onChange={e => setApprovalForm(p => ({ ...p, title: e.target.value }))} required maxLength={200} className="apple-input w-full" placeholder={currentLanguage === 'tr' ? 'Talep başlığı...' : 'Request title...'} />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).aciklama}</label>
                    <textarea value={approvalForm.description} onChange={e => setApprovalForm(p => ({ ...p, description: e.target.value }))} rows={3} maxLength={4000} className="apple-input w-full resize-none" placeholder={currentLanguage === 'tr' ? 'Detay açıklaması...' : 'Detailed description...'} />
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).kategori}</label>
                      <select value={approvalForm.category} onChange={e => setApprovalForm(p => ({ ...p, category: e.target.value as HukukKategorisi }))} className="apple-input w-full">
                        <option value="Sözleşme">{oc(currentLanguage).sozlesme}</option>
                        <option value="Belge">{currentLanguage === 'tr' ? 'Belge' : 'Document'}</option>
                        <option value="Hukuki">{currentLanguage === 'tr' ? 'Hukuki' : 'Legal'}</option>
                        <option value="Uyum">{currentLanguage === 'tr' ? 'Uyum' : 'Compliance'}</option>
                        <option value="Diğer">{oc(currentLanguage).diger}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Aciliyet' : 'Urgency'}</label>
                      <select value={approvalForm.urgency} onChange={e => setApprovalForm(p => ({ ...p, urgency: e.target.value as HukukAciliyeti }))} className="apple-input w-full">
                        <option value="Düşük">{oc(currentLanguage).dusuk}</option>
                        <option value="Orta">{oc(currentLanguage).orta}</option>
                        <option value="Yüksek">{oc(currentLanguage).yuksek}</option>
                        <option value="Kritik">{oc(currentLanguage).kritik}</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Dosya Ekle (opsiyonel)' : 'Attach File (optional)'}</label>
                    <div className="flex items-center gap-3">
                      <input type="file" ref={approvalUploadRef} className="hidden" onChange={handleApprovalFileChange} />
                      <button type="button" onClick={() => approvalUploadRef.current?.click()} className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 text-sm font-bold transition-colors">
                        <Paperclip className="w-4 h-4" />
                        {approvalFile ? approvalFile.name : (currentLanguage === 'tr' ? 'Dosya Seç' : 'Select File')}
                      </button>
                      {approvalFile && (
                        <button type="button" onClick={() => setApprovalFile(null)} className="text-gray-400 hover:text-red-500 transition-colors">
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="flex justify-end gap-3 pt-2 border-t border-gray-100">
                    <button type="button" onClick={() => { setShowApprovalForm(false); setApprovalFile(null); }} className="px-6 py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors">
                      {oc(currentLanguage).iptal}
                    </button>
                    <button type="submit" disabled={uploading} className="apple-button-primary px-8 py-2.5 disabled:opacity-60">
                      {uploading ? (oc(currentLanguage).gonderiliyor) : (currentLanguage === 'tr' ? 'Talep Gönder' : 'Submit Request')}
                    </button>
                  </div>
                </form>
              </motion.div>
            )}

            {/* Approval List */}
            {onaylarAlinamadi && (
              <p className="text-center text-sm font-medium text-red-600 py-4">{currentLanguage === 'tr' ? 'Talepler alınamadı.' : 'Requests could not be loaded.'}</p>
            )}
            {!approvals && !onaylarAlinamadi && (
              <p className="text-center text-sm font-medium text-gray-400 py-16">{currentLanguage === 'tr' ? 'Talepler yükleniyor…' : 'Loading requests…'}</p>
            )}
            {approvals && !onaylarAlinamadi && gorunenOnaylar.length === 0 ? (
              <div className="apple-card p-16 text-center">
                <div className="w-20 h-20 bg-gray-50 rounded-3xl flex items-center justify-center mx-auto mb-5">
                  <CheckSquare className="w-10 h-10 text-gray-300" />
                </div>
                <p className="font-bold text-[#1D1D1F] mb-1">{currentLanguage === 'tr' ? 'Onay talebi bulunamadı' : 'No approval requests found'}</p>
                <p className="text-sm text-gray-400">{currentLanguage === 'tr' ? '"Yeni Talep" butonuyla onay süreci başlatın.' : 'Use "New Request" to start an approval flow.'}</p>
              </div>
            ) : (
              <div className="space-y-4">
                {gorunenOnaylar.map(approval => (
                  <div key={approval.id} className="apple-card p-5">
                    <div className="flex flex-col md:flex-row gap-4 justify-between">
                      <div className="flex-1 min-w-0">
                        <p className="font-bold text-[#1D1D1F] text-base">{approval.title}</p>
                        {approval.description && <p className="text-sm text-gray-500 mt-0.5">{approval.description}</p>}
                        <div className="flex flex-wrap items-center gap-2 mt-2">
                          <span className="px-2.5 py-1 bg-gray-100 text-gray-600 rounded-full text-[11px] font-bold">{approval.category}</span>
                          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
                            approval.urgency === 'Kritik' ? 'bg-red-100 text-red-700' :
                            approval.urgency === 'Yüksek' ? 'bg-orange-100 text-orange-700' :
                            approval.urgency === 'Orta' ? 'bg-yellow-100 text-yellow-700' :
                            'bg-green-100 text-green-700'
                          }`}>{approval.urgency}</span>
                          {/* Bilinmeyen durum «Bekliyor» diye basılmaz: ham değer gri. */}
                          <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${ONAY_DURUMU[approval.status]?.renk ?? 'bg-gray-100 text-gray-600'}`}>
                            {ONAY_DURUMU[approval.status] ? oc(currentLanguage)[ONAY_DURUMU[approval.status].anahtar] : approval.status}
                          </span>
                          <span className="text-[11px] text-gray-400">{currentLanguage === 'tr' ? 'Talep Eden:' : 'By:'} {approval.requestedBy}</span>
                          {approval.fileUrl && (
                            <a href={approval.fileUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1 px-2.5 py-1 bg-blue-50 text-blue-600 rounded-full text-[11px] font-bold hover:bg-blue-100 transition-colors">
                              <Paperclip className="w-3 h-3" /> {approval.fileName || (currentLanguage === 'tr' ? 'Dosya' : 'File')}
                            </a>
                          )}
                        </div>
                        {approval.managerNote && (
                          <p className="text-xs text-gray-500 mt-2 italic bg-gray-50 px-3 py-2 rounded-xl">
                            <span className="font-bold not-italic">{currentLanguage === 'tr' ? 'Not:' : 'Note:'}</span> {approval.managerNote}
                            {approval.approvedBy && <span className="ml-2 text-gray-400 not-italic">— {approval.approvedBy}</span>}
                          </p>
                        )}
                      </div>
                      {onayMgr && (approval.status === 'pending' || approval.status === 'in_review') && (
                        <div className="flex flex-col gap-2 shrink-0 min-w-[220px]">
                          <input
                            type="text"
                            placeholder={currentLanguage === 'tr' ? 'Not ekle (opsiyonel)...' : 'Add note (optional)...'}
                            value={approvalNoteMap[approval.id] || ''}
                            onChange={e => setApprovalNoteMap(prev => ({ ...prev, [approval.id]: e.target.value }))}
                            maxLength={2000}
                            className="apple-input text-sm py-2 px-3 w-full"
                          />
                          <div className="flex gap-2">
                            {approval.status === 'pending' && (
                              <button onClick={() => handleApprovalAction(approval.id, 'in_review')} className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-blue-50 text-blue-600 text-xs font-bold hover:bg-blue-100 transition-colors">
                                <Eye className="w-3.5 h-3.5" /> {currentLanguage === 'tr' ? 'İncele' : 'Review'}
                              </button>
                            )}
                            <button onClick={() => handleApprovalAction(approval.id, 'rejected')} className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-red-50 text-red-500 text-xs font-bold hover:bg-red-100 transition-colors">
                              <ThumbsDown className="w-3.5 h-3.5" /> {oc(currentLanguage).reddet}
                            </button>
                            <button onClick={() => handleApprovalAction(approval.id, 'approved')} className="flex-1 flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-green-50 text-green-600 text-xs font-bold hover:bg-green-100 transition-colors">
                              <ThumbsUp className="w-3.5 h-3.5" /> {oc(currentLanguage).onayla}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* MODALS */}
      <AnimatePresence>
        {modalConfig.isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setModalConfig({ isOpen: false, type: null, mode: 'add', data: null })} className="absolute inset-0 bg-black/40 backdrop-blur-sm" />
            <motion.div initial={{ opacity: 0, scale: 0.95, y: 20 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: 0.95, y: 20 }} className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl relative z-10 overflow-hidden">
              <div className="p-6 border-b border-gray-100 flex items-center justify-between">
                <h3 className="text-xl font-bold text-[#1D1D1F]">
                  {modalConfig.data ? (oc(currentLanguage).duzenle) : (oc(currentLanguage).yeni_ekle)}
                </h3>
                <button onClick={() => setModalConfig({ isOpen: false, type: null, mode: 'add', data: null })} className="p-2 hover:bg-gray-100 rounded-full transition-colors">
                  <X className="w-5 h-5 text-gray-500" />
                </button>
              </div>
              
              <form onSubmit={handleSaveModal} className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
                {modalConfig.type === 'contract' && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">No</label>
                        <input name="no" defaultValue={(modalConfig.data as Contract)?.no || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).tur}</label>
                        <input name="type" defaultValue={(modalConfig.data as Contract)?.type || ''} required className="apple-input w-full" />
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).baslik}</label>
                      <input name="title" defaultValue={(modalConfig.data as Contract)?.title || ''} required className="apple-input w-full" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).taraf}</label>
                      <input name="party" defaultValue={(modalConfig.data as Contract)?.party || ''} required className="apple-input w-full" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).baslangic}</label>
                        <input type="date" name="startDate" defaultValue={(modalConfig.data as Contract)?.startDate || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).bitis}</label>
                        <input type="date" name="endDate" defaultValue={(modalConfig.data as Contract)?.endDate || ''} required className="apple-input w-full" />
                      </div>
                    </div>
                    <div className="grid grid-cols-3 gap-4">
                      <div className="col-span-2">
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).deger}</label>
                        <input type="number" name="value" defaultValue={(modalConfig.data as Contract)?.value || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).para_birimi}</label>
                        <select name="currency" defaultValue={(modalConfig.data as Contract)?.currency || 'TRY'} className="apple-input w-full">
                          <option value="TRY">TRY</option>
                          <option value="USD">USD</option>
                          <option value="EUR">EUR</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).durum}</label>
                      <select name="status" defaultValue={(modalConfig.data as Contract)?.status || 'Aktif'} className="apple-input w-full">
                        <option value="Aktif">{oc(currentLanguage).aktif}</option>
                        <option value="Yenileme Bekliyor">{currentLanguage === 'tr' ? 'Yenileme Bekliyor' : 'Renewal Pending'}</option>
                        <option value="Süresi Dolan">{currentLanguage === 'tr' ? 'Süresi Dolan' : 'Expired'}</option>
                        <option value="Taslak">{oc(currentLanguage).taslak}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Sözleşme Dosyası (PDF)' : 'Contract File (PDF)'}</label>
                      <input type="file" accept=".pdf" onChange={handleFileUpload} className="apple-input w-full" />
                    </div>
                  </>
                )}

                {modalConfig.type === 'case' && (
                  <>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">No</label>
                        <input name="no" defaultValue={(modalConfig.data as LegalCase)?.no || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).tur}</label>
                        <select name="type" defaultValue={(modalConfig.data as LegalCase)?.type || 'İcra'} className="apple-input w-full">
                          <option value="İcra">{currentLanguage === 'tr' ? 'İcra' : 'Execution'}</option>
                          <option value="Ceza">{currentLanguage === 'tr' ? 'Ceza' : 'Criminal'}</option>
                          <option value="Hukuk">{currentLanguage === 'tr' ? 'Hukuk' : 'Civil'}</option>
                          <option value="İdare">{currentLanguage === 'tr' ? 'İdare' : 'Administrative'}</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).baslik}</label>
                      <input name="title" defaultValue={(modalConfig.data as LegalCase)?.title || ''} required className="apple-input w-full" />
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Mahkeme' : 'Court'}</label>
                      <select name="court" defaultValue={(modalConfig.data as LegalCase)?.court || 'Asliye Hukuk'} className="apple-input w-full">
                        <option value="Asliye Hukuk">{currentLanguage === 'tr' ? 'Asliye Hukuk' : 'District Civil Court'}</option>
                        <option value="Sulh Hukuk">{currentLanguage === 'tr' ? 'Sulh Hukuk' : 'Conciliation Court'}</option>
                        <option value="İcra Mahkemesi">{currentLanguage === 'tr' ? 'İcra Mahkemesi' : 'Execution Court'}</option>
                        <option value="Ceza Mahkemesi">{currentLanguage === 'tr' ? 'Ceza Mahkemesi' : 'Criminal Court'}</option>
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Davacı' : 'Plaintiff'}</label>
                        <input name="plaintiff" defaultValue={(modalConfig.data as LegalCase)?.plaintiff || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Davalı' : 'Defendant'}</label>
                        <input name="defendant" defaultValue={(modalConfig.data as LegalCase)?.defendant || ''} required className="apple-input w-full" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Avukat' : 'Lawyer'}</label>
                        <input name="lawyer" defaultValue={(modalConfig.data as LegalCase)?.lawyer || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Sonraki Duruşma' : 'Next Hearing'}</label>
                        <input type="date" name="nextHearing" defaultValue={(modalConfig.data as LegalCase)?.nextHearing || ''} className="apple-input w-full" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).tutar}</label>
                        <input type="number" name="amount" defaultValue={(modalConfig.data as LegalCase)?.amount || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).durum}</label>
                        <select name="status" defaultValue={(modalConfig.data as LegalCase)?.status || 'Devam Ediyor'} className="apple-input w-full">
                          <option value="Devam Ediyor">{currentLanguage === 'tr' ? 'Devam Ediyor' : 'Ongoing'}</option>
                          <option value="Kazanılan">{oc(currentLanguage).kazanilan}</option>
                          <option value="Kaybedilen">{currentLanguage === 'tr' ? 'Kaybedilen' : 'Lost'}</option>
                          <option value="Temyiz">{currentLanguage === 'tr' ? 'Temyiz' : 'Appeal'}</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).aciklama}</label>
                      <textarea name="description" defaultValue={(modalConfig.data as LegalCase)?.description || ''} rows={3} className="apple-input w-full resize-none" />
                    </div>
                  </>
                )}

                {modalConfig.type === 'documents' && (
                  <div className="space-y-4">
                    <h4 className="font-bold text-[#1D1D1F] flex items-center gap-2">
                      <Folder className="w-4 h-4 text-gray-400" />
                      {typeof modalConfig.data === 'string' ? modalConfig.data : ''}
                    </h4>
                    {(() => {
                      const category = typeof modalConfig.data === 'string' ? modalConfig.data : '';
                      const categoryDocs = legalDocs.filter(d => !category || category === 'Tümü' || d.type === category);
                      if (categoryDocs.length === 0) {
                        return (
                          <div className="flex flex-col items-center justify-center py-10 text-center gap-3">
                            <Folder className="w-10 h-10 text-gray-200" />
                            <p className="text-sm font-semibold text-gray-400">
                              {currentLanguage === 'tr' ? 'Bu kategoride henüz belge yok.' : 'No documents in this category yet.'}
                            </p>
                            <p className="text-xs text-gray-300">
                              {currentLanguage === 'tr' ? '"Belgeler" sekmesinden yeni belge yükleyebilirsiniz.' : 'Upload documents from the "Documents" tab.'}
                            </p>
                          </div>
                        );
                      }
                      return (
                        <ul className="space-y-2">
                          {categoryDocs.map((document) => (
                            <li key={document.id} className="flex items-center justify-between p-4 bg-gray-50 hover:bg-white hover:shadow-md transition-all rounded-2xl border border-transparent hover:border-brand/10 text-sm group/file">
                              <div className="flex items-center gap-3">
                                <div className="w-10 h-10 rounded-xl bg-white border border-gray-100 flex items-center justify-center shadow-sm">
                                  {document.fileName?.endsWith('.pdf') ? <FileText className="w-5 h-5 text-red-500" /> : <ShieldCheck className="w-5 h-5 text-blue-500" />}
                                </div>
                                <div>
                                  <p className="font-bold text-gray-800">{document.title}</p>
                                  <p className="text-[10px] text-gray-400 uppercase font-bold tracking-wider">
                                    {document.fileName?.split('.').pop() ?? document.type}
                                    {document.fileSize ? ` · ${(document.fileSize / 1024).toFixed(0)} KB` : ''}
                                  </p>
                                </div>
                              </div>
                              <div className="flex gap-2">
                                {document.fileUrl && (
                                  <a href={document.fileUrl} target="_blank" rel="noopener noreferrer"
                                    className="px-3 py-1.5 rounded-lg bg-blue-50 text-blue-600 font-bold text-[11px] hover:bg-blue-100 transition-colors">
                                    {oc(currentLanguage).goruntule}
                                  </a>
                                )}
                                {document.fileUrl && (
                                  <a href={document.fileUrl} download={document.fileName || document.title}
                                    className="px-3 py-1.5 rounded-lg bg-[#ff4000]/10 text-[#ff4000] font-bold text-[11px] hover:bg-[#ff4000]/20 transition-colors">
                                    {oc(currentLanguage).indir}
                                  </a>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      );
                    })()}
                  </div>
                )}

                {modalConfig.type === 'compliance' && (
                  <>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).baslik}</label>
                      <input name="title" defaultValue={(modalConfig.data as ComplianceItem)?.title || ''} required className="apple-input w-full" />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).sorumlu}</label>
                        <input name="responsible" defaultValue={(modalConfig.data as ComplianceItem)?.responsible || ''} required className="apple-input w-full" />
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).sonraki_tarih}</label>
                        <input type="date" name="nextDate" defaultValue={(modalConfig.data as ComplianceItem)?.nextDate || ''} required className="apple-input w-full" />
                      </div>
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{currentLanguage === 'tr' ? 'Kritik mi?' : 'Is Critical?'}</label>
                        <select name="isCritical" defaultValue={(modalConfig.data as ComplianceItem)?.isCritical ? 'true' : 'false'} className="apple-input w-full">
                          <option value="true">{currentLanguage === 'tr' ? 'Evet' : 'Yes'}</option>
                          <option value="false">{currentLanguage === 'tr' ? 'Hayır' : 'No'}</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).durum}</label>
                        <select name="status" defaultValue={(modalConfig.data as ComplianceItem)?.status || 'Uyumlu'} className="apple-input w-full">
                          <option value="Uyumlu">{oc(currentLanguage).uyumlu}</option>
                          <option value="Uyumsuz">{oc(currentLanguage).uyumsuz}</option>
                          <option value="İncelemede">{oc(currentLanguage).incelemede}</option>
                          <option value="Planlı">{currentLanguage === 'tr' ? 'Planlı' : 'Planned'}</option>
                        </select>
                      </div>
                    </div>
                    <div>
                      <label className="block text-xs font-bold text-gray-500 uppercase mb-1">{oc(currentLanguage).aciklama}</label>
                      <textarea name="description" defaultValue={(modalConfig.data as ComplianceItem)?.description || ''} rows={3} className="apple-input w-full resize-none" />
                    </div>
                  </>
                )}

                <div className="pt-4 flex justify-end gap-3 border-t border-gray-100">
                  <button type="button" onClick={() => setModalConfig({ isOpen: false, type: null, mode: 'add', data: null })} className="px-6 py-2.5 rounded-xl text-sm font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition-colors">
                    {oc(currentLanguage).iptal}
                  </button>
                  <button type="submit" className="apple-button-primary px-8 py-2.5">
                    {oc(currentLanguage).kaydet}
                  </button>
                </div>
              </form>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* TOAST */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 50 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 50 }}
            className={`fixed top-4 right-4 z-[310] flex items-center gap-3 px-6 py-4 rounded-2xl shadow-2xl text-sm font-bold text-white ${
              toast.type === 'success' ? 'bg-green-600' : toast.type === 'error' ? 'bg-red-600' : 'bg-blue-600'
            }`}
          >
            {toast.type === 'success' ? <CheckCircle2 className="w-5 h-5" /> : <AlertTriangle className="w-5 h-5" />}
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>

    </div>
  );
};

export default LegalModule;
