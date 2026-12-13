import { useState, useEffect, useMemo } from 'react';
import { confirmDelete } from '../lib/confirm';
import { motion, AnimatePresence } from 'motion/react';
import {
  FileText, Send, AlertTriangle, Clock, Plus, X, RefreshCw,
  CheckCircle, XCircle, Wifi, Search, Trash2, ChevronDown, Download, Inbox, Upload, FileCode,
  MapPin, PieChart,
} from 'lucide-react';
import { db } from '../firebase';
import { authFetch } from '../services/authFetch';
import CustomerCombobox from './CustomerCombobox';
import type { Lead } from '../types';
import { eBelgeIndir } from '../services/ebelgeIndir';
import { paraYaz } from '../utils/currency';
import { bugunAnahtari } from '../utils/zaman';
import {
  collection, addDoc, deleteDoc, doc,
  onSnapshot, query, serverTimestamp
} from '../lib/dbClient';
import { useEBelgeOzeti } from '../hooks/useEBelgeOzeti';
import { useMikroFaturalar, useCariAdMap } from '../hooks/useMikroFaturalar';
import { basarisizCekimler, gibSorguDurumu, kisaZaman } from '../utils/ebelge/ebelgeOzeti';
import { gidenEBelgeler } from '../utils/ebelge/gidenBelgeler';
import { guidAnahtari } from '../lib/ettn';
import { eslesir } from '../utils/arama';
import { useDataStore } from '../store/dataStore';
import { useAppStore } from '../store/appStore';
import { getMikroStatus } from '../services/mikroService';
import { ucKapisindanGecer, type MikroKapiliUc } from '../lib/mikroUcKapilari';
import { entegrasyonUcKapisindanGecer } from '../lib/entegrasyonUcKapilari';

interface VknSonuc { durum?: string; vknTckn?: string; unvan?: string; vergiDairesi?: string; il?: string; }
interface LucaKontor { remaining?: number; limit?: number; used?: number; }

// ─── Types ────────────────────────────────────────────────────────────────────

type BelgeTur = 'e-fatura' | 'e-arsiv' | 'e-irsaliye' | 'e-smm';
type BelgeDurum = 'Gönderildi' | 'Bekliyor' | 'Hata' | 'İptal';

interface EBelge {
  id: string;
  belgeNo: string;
  alici: string;
  vergiNo: string;
  tutar: number;
  belgeDate: string;
  tur: BelgeTur;
  durum: BelgeDurum | string;
  notes: string;
  createdAt?: unknown;
  // ── Mikro'dan çekilen belgelerde dolu (2026-07-30) ──
  /** 'mikro' ise belge GİB/Mikro kaynaklıdır; elle girilenlerde tanımsızdır. */
  kaynak?: string;
  yon?: 'gelen' | 'giden';
  uuid?: string;
  gibDurumu?: string;
  /** Mikro'da belge türü kolonu bulunamadığında true — tür tahmini güvenilmez. */
  turBelirsiz?: boolean;
  /** Türetilmiş giden satırda Mikro fatura kimliği (PDF `Fatura_Guid`). */
  faturaGuid?: string;
  /** true: satır `eBelgeler` belgesi DEĞİL, Mikro fatura aynasından türetildi (utils/ebelge/gidenBelgeler) — silinemez. */
  turetilmis?: boolean;
}

interface EBelgeMerkeziProps {
  currentLanguage: string;
  isAuthenticated: boolean;
  /** Muhasebe'deki "Faturalar" (fatura kayıtları/kesme) sekmesine geçiş — o ekran
   *  Satışlar sekmesiyle paylaşılan Mikro-fatura hesaplamasına bağlı olduğundan
   *  buraya taşınmadı (2026-08-13), yalnız hızlı geçiş linki eklendi. */
  onGoToFaturalar?: () => void;
  /** CRM kayıtları — alıcı seçimi için. Boş geçilebilir: e-belge alıcısı CRM'de
   *  OLMAYABİLİR (inşaat toptancısında tek seferlik alıcı olağandır), o yüzden
   *  alan serbest yazıma da açık kalır (2026-09-04 kullanıcı kararı). */
  leads?: Lead[];
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const cn = (...classes: unknown[]) => classes.filter(Boolean).join(' ');

// ── Mikro uçları = ortak tablodaki kapı anahtarları (karar turu 2026-10-11 — K6, K7 / H1, İ3, İ4) ─────────────────────
// Düğmenin KOŞULU ve çağrılan YOL aynı sabitten çıkar (`'YÖNTEM /yol'`): kapı değişince düğme onu izler, biri değişip
// öbürü kalamaz. Koşul sekme tablosundan (`isAuthenticated` = `hasFullAccess('ebelge')`) DEĞİL, sunucunun okuduğu ortak
// tablodan sorulur — sekme tablosu ayrışırsa düğme sessizce ölmesin (tıklanır, 403 döner).
const CEKIM_UCU = {
  gelen: 'POST /api/mikro/ebelge/gelen',
  eirsaliye: 'POST /api/mikro/ebelge/eirsaliye',
} as const satisfies Record<string, MikroKapiliUc>;
/** Ortak tablo anahtarının yol parçası (`'POST /api/…'` → `'/api/…'`). */
const ucYolu = (uc: MikroKapiliUc): string => uc.slice(uc.indexOf(' ') + 1);

function generateBelgeNo(tur: BelgeTur, existingBelgeler: { belgeNo: string; tur: BelgeTur }[]): string {
  const prefix: Record<BelgeTur, string> = {
    'e-fatura': 'EF',
    'e-arsiv': 'EA',
    'e-irsaliye': 'EI',
    'e-smm': 'ES',
  };
  const year = new Date().getFullYear();
  const yearPrefix = `${prefix[tur]}-${year}-`;
  // Find highest sequence number for this type in the current year
  const existing = existingBelgeler
    .filter(b => b.tur === tur && b.belgeNo.startsWith(yearPrefix))
    .map(b => parseInt(b.belgeNo.replace(yearPrefix, ''), 10))
    .filter(n => !isNaN(n));
  const next = existing.length > 0 ? Math.max(...existing) + 1 : 1;
  return `${yearPrefix}${String(next).padStart(4, '0')}`;
}

const TUR_LABELS: Record<BelgeTur, string> = {
  'e-fatura': 'E-Fatura',
  'e-arsiv': 'E-Arşiv',
  'e-irsaliye': 'E-İrsaliye',
  'e-smm': 'E-SMM',
};

const DURUM_CONFIG: Record<BelgeDurum, { label: string; color: string; icon: React.ReactNode }> = {
  Gönderildi: {
    label: 'Gönderildi',
    color: 'bg-green-100 text-green-700',
    icon: <CheckCircle size={12} />,
  },
  Bekliyor: {
    label: 'Bekliyor',
    color: 'bg-amber-100 text-amber-700',
    icon: <Clock size={12} />,
  },
  Hata: {
    label: 'Hata',
    color: 'bg-red-100 text-red-700',
    icon: <AlertTriangle size={12} />,
  },
  İptal: {
    label: 'İptal',
    color: 'bg-gray-100 text-gray-500',
    icon: <XCircle size={12} />,
  },
};

const SUB_TABS: { key: BelgeTur; label: string }[] = [
  { key: 'e-fatura', label: 'E-Fatura' },
  { key: 'e-arsiv', label: 'E-Arşiv' },
  { key: 'e-irsaliye', label: 'E-İrsaliye' },
  { key: 'e-smm', label: 'E-SMM' },
];

// ─── Toast ────────────────────────────────────────────────────────────────────

function useToast() {
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);
  const show = (msg: string, type: 'success' | 'error' = 'success') => {
    setToast({ msg, type });
    setTimeout(() => setToast(null), 3000);
  };
  return { toast, show };
}

// ─── Main Component ───────────────────────────────────────────────────────────

export default function EBelgeMerkezi({ isAuthenticated, onGoToFaturalar, leads = [] }: EBelgeMerkeziProps) {
  const [activeTab, setActiveTab] = useState<BelgeTur>('e-fatura');
  const [belgeler, setBelgeler] = useState<EBelge[]>([]);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);
  const { toast, show: showToast } = useToast();

  // Rol küresel depodan; bileşende rol adı yazılmaz. Geçemeyen rolde düğme ÇİZİLMEZ, çağrı HİÇ yapılmaz (İ3 — ölü düğme yok).
  // H2'den sonra sekmeyi yalnız geçen roller görür; bileşen yine KENDİ koşulunu taşır (sekme tablosuna güvenmez).
  const rol = useAppStore(s => s.userRole);
  const cekebilir = (uc: MikroKapiliUc) => ucKapisindanGecer(rol, uc);
  // K7 / H1: indirme kapısı İKİ YÖNDE de aynı — belgenin yönü koşula girmez.
  const pdfIndirebilir = ucKapisindanGecer(rol, 'POST /api/mikro/ebelge/pdf');
  const xmlIndirebilir = ucKapisindanGecer(rol, 'POST /api/mikro/ebelge/xml');
  // LUCA kontör kartı (2026-10-17, iç rol daraltma L1): `eBelgeler` okuma — kapı entegrasyon tablosundan. Geçemeyen rolde kart
  // ÇİZİLMEZ ve istek HİÇ atılmaz.
  const kontorOkuyabilir = entegrasyonUcKapisindanGecer(rol, 'GET /api/luca/kontor');

  // ── VKN Sorgulama + Luca Kontör (2026-08-13) ──
  // Muhasebe'deki eski "e-Fatura" sekmesinden buraya taşındı — iki ayrı ekran
  // aynı "e-Fatura" işini gösteriyordu (kullanıcı bulgusu, kafa karıştırıcı).
  // Bu bölüm Luca entegrasyonunu (VKN sorgu + kontör) kapsar — GİB/Mikro belge takibinden (yukarısı) AYRI bir kaynak.
  // «Gönderim Bekleyen Faturalar» kartı ve «e-Fatura Gönder» düğmesi KALKTI (2026-10-19, şartname «takip kodu + LUCA reddi» LA):
  // `invoices` kaydı LUCA e-Fatura'ya AYNEN gidiyordu (kayıt Mikro'yla bağsız, kiracı / tekrar denetimi yok); fatura artık yalnız
  // Mikro'dan kesilir ve LUCA'ya Mikro'dan aktarılır, sunucu ucu 400 döner. Kartın düğmeden başka işi yoktu (ölçüldü): «gönderim
  // bekleyen» listesi gönderim yolu kalmayınca yanıltıcı olurdu, `invoices` dinleyicisi de yalnız bu kart içindi.
  const [vknSearch, setVknSearch] = useState('');
  const [vknResult, setVknResult] = useState<VknSonuc | null>(null);
  const [vknLoading, setVknLoading] = useState(false);
  const [lucaKontor, setLucaKontor] = useState<LucaKontor | null>(null);
  const [lucaNotConfigured, setLucaNotConfigured] = useState(false);
  const [lucaApiKey, setLucaApiKey] = useState('');
  const [lucaCompanyId, setLucaCompanyId] = useState('');

  useEffect(() => {
    const unsub = onSnapshot(doc(db, 'settings', 'luca'), snap => {
      if (snap.exists()) {
        const cfg = snap.data() as { apiKey?: string; companyId?: string };
        setLucaApiKey(cfg.apiKey || '');
        setLucaCompanyId(cfg.companyId || '');
      }
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!kontorOkuyabilir) return;   // kapıdan geçemeyen rolde istek atılmaz (İ3)
    authFetch('/api/luca/kontor')
      .then(res => res.json())
      .then(data => {
        if (data.success) { setLucaKontor(data.data); setLucaNotConfigured(false); }
        else if (data.notConfigured) setLucaNotConfigured(true);
      })
      .catch(console.error);
  }, [kontorOkuyabilir]);

  const handleVknSorgula = async () => {
    if (!vknSearch.trim() || vknSearch.trim().length < 10) {
      showToast('Lütfen geçerli bir VKN veya TCKN girin', 'error');
      return;
    }
    setVknLoading(true);
    setVknResult(null);
    try {
      const res = await authFetch(`/api/gib/vkn/${vknSearch}`, {
        headers: { 'x-gib-api-key': lucaApiKey, 'x-gib-integrator-vkn': lucaCompanyId },
      });
      const data = await res.json();
      if (data.success) setVknResult(data.data);
      else if (data.notConfigured) showToast('GİB API anahtarı yapılandırılmamış. Ayarlar → Entegrasyonlar bölümünden LUCA_API_KEY ekleyin.', 'error');
      else showToast(data.error || 'Sorgulama başarısız', 'error');
    } catch {
      showToast('Sorgulama hatası', 'error');
    } finally {
      setVknLoading(false);
    }
  };

  // ── Mikro'dan çekme (2026-07-30) ──────────────────────────────────────────
  // Bu ekran daha önce TAMAMEN elle giriliyordu; belgeler artık Mikro/GİB'den
  // gelir. Elle giriş "Yeni Belge" ile korunuyor (Mikro'ya düşmeyen kayıtlar
  // için), ama asıl kaynak çekim.
  const [cekiliyor, setCekiliyor] = useState<string | null>(null);
  const [yonFiltre, setYonFiltre] = useState<'hepsi' | 'gelen' | 'giden'>('hepsi');
  const yilBasi = `${new Date().getFullYear()}-01-01`;
  const bugun = bugunAnahtari();

  /** Sunucu ucunu çağır; başarısızlıkta HATAYI GÖSTER — sessizce "başarılı"
   *  gösterip boş liste bırakmak bu projede tekrar eden bir hataydı. */
  const cek = async (etiket: string, uc: MikroKapiliUc, body: Record<string, unknown>) => {
    setCekiliyor(etiket);
    try {
      // authFetch ŞART — /api/mikro/ebelge/{gelen,eirsaliye} requireAuth
      // arkasında. Düz fetch olduğu için bu ekranın çekme düğmeleri (o gün üç taneydi)
      // canlıda hiç çalışmamıştı (401). Yakalanamamasının sebebi: yol burada
      // değişken, o yüzden "fetch('/api/..." taramasına takılmıyordu. (Yol artık
      // ortak tablo anahtarından çıkar — `ucYolu(uc)`; düğmenin koşulu da aynı anahtar.)
      const r = await authFetch(ucYolu(uc), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ilkTarih: yilBasi, sonTarih: bugun, ...body }),
      });
      const d = await r.json() as { success?: boolean; total?: number; error?: string; uyari?: string; note?: string };
      if (!r.ok || !d.success) { showToast(d.error || `${etiket} çekilemedi.`, 'error'); return; }
      // `note`: sunucunun okuma özeti ("N belgenin tutarı okunamadı" / "UYARI: tutar hiçbir belgede okunamadı…").
      // Rota bunu döndürüyordu ama burada HİÇ okunmuyordu — okuma arızası yeşil "alındı" bildirimiyle geçiyordu
      // (2026-09-19 kapanış incelemesi; "yazıldı ama bağlanmadı" sınıfı). Arıza kırmızı gösterilir.
      const ek = [d.uyari, d.note].filter(Boolean).join(' · ');
      showToast(`${etiket}: ${d.total ?? 0} belge alındı.${ek ? ' ' + ek : ''}`, d.note?.startsWith('UYARI:') ? 'error' : 'success');
    } catch {
      showToast(`${etiket} çekilemedi — sunucuya ulaşılamadı.`, 'error');
    } finally {
      setCekiliyor(null);
      ozetYenile();   // çekim durum bloğunu yazdı (başarılı da başarısız da): başlıktaki uyarı satırı güncel kalsın
    }
  };

  /** Belgenin RESMİ PDF'ini Mikro'dan al ve indir.
   *  Uygulamanın jsPDF çıktısı resmi nüsha DEĞİLDİR; bu gerçek olanıdır.
   *  İndirme mantığı ortak serviste (MikroFaturaDetay de aynısını kullanır); servis rol kapısını isteği atmadan önce
   *  KENDİSİ de sorar. PDF isteği yön TAŞIMAZ (H1: kapı yöne bağlı değil). */
  const indirPdf = async (belge: EBelge) => {
    // Türetilmiş GİDEN satır: PDF `Fatura_Guid` ile istenir, uuid GEÇİRİLMEZ (sunucu uuid'yi GELEN belge yöntemine çevirir).
    const hata = await eBelgeIndir(belge.turetilmis
      ? { tur: 'pdf', faturaGuid: belge.faturaGuid, dosyaAdi: belge.belgeNo || belge.id }
      : { tur: 'pdf', uuid: belge.uuid, faturaGuid: belge.id, dosyaAdi: belge.belgeNo || belge.id }, true);
    if (hata) showToast(hata, 'error');
  };

  /** Belgenin XML'ini (UBL) indir — e-belgenin YASAL aslı budur; PDF yalnız
   *  görüntüsüdür. Mali müşavire gönderim ve arşiv için gereken bu. */
  const indirXml = async (belge: EBelge) => {
    const hata = await eBelgeIndir({
      tur: 'xml', uuid: belge.uuid, belgeTuru: belge.tur, yon: belge.yon,
      dosyaAdi: belge.belgeNo || belge.uuid || belge.id,
    }, true);
    if (hata) showToast(hata, 'error');
  };

  // GİB durumu (şartname «e-belge gece» EG10, 08.12.2026): eskiden `settings/gib.connected` alanıydı ve bu rozete TIKLANARAK elle
  // değiştiriliyordu (gerçek bağlantıyla ilgisi yoktu; `settings` Muhasebe'ye kapalı olduğu için o rol hiç okuyamıyordu). Artık
  // sunucunun yazdığı son GİB durum sorgusu sonucudur; rozet tıklanamaz. Kural tek yerde: utils/ebelge/ebelgeOzeti.gibSorguDurumu.
  const [ozetDurumu, ozetYenile] = useEBelgeOzeti();
  const gib = ozetDurumu.tur === 'geldi' ? gibSorguDurumu(ozetDurumu.ozet.durumSorgu, Date.now()) : null;
  const cekimUyarilari = ozetDurumu.tur === 'geldi' ? basarisizCekimler(ozetDurumu.ozet) : [];

  // Mikro connection rozeti — eskiden settings/mikro.enabled (manuel bir
  // yapılandırma anahtarı) okuyordu, GERÇEK bağlantı durumunu yansıtmıyordu:
  // Mikro fiilen çalışırken (e-Fatura Takip 616 gerçek fatura gösteriyor) bu
  // rozet hâlâ "Bağlı Değil" diyordu (2026-08-17 bildirimi: "mikro bağlı ama
  // bağlı değil diyor"). GET /api/mikro/status (getMikroCreds + token testi
  // yapan gerçek uç, MikroSyncPanel'in de kullandığı) ile değiştirildi — tek
  // seferlik fetch, yeni bir realtime listener DEĞİL (2026-08-13 bulgusunun
  // "3. dinleyici olma" endişesi burada geçerli değil).
  const mikroSettings = useDataStore(s => s.mikroSettings) as { lastSync?: string | null };
  const mikroLastSync = mikroSettings.lastSync ?? null;
  const [mikroEnabled, setMikroEnabled] = useState(false);
  useEffect(() => {
    let iptal = false;
    getMikroStatus().then(s => { if (!iptal) setMikroEnabled(!!s.connected); }).catch(() => {});
    return () => { iptal = true; };
  }, []);

  // Form state
  const [form, setForm] = useState({
    belgeNo: '',
    alici: '',
    vergiNo: '',
    tutar: '',
    belgeDate: bugunAnahtari(),
    tur: 'e-fatura' as BelgeTur,
    durum: 'Bekliyor' as BelgeDurum,
    notes: '',
  });

  // Firestore listener
  useEffect(() => {
    if (!isAuthenticated) return;
    const q = query(collection(db, 'eBelgeler'));
    const unsub = onSnapshot(q, snap => {
      setBelgeler(snap.docs.map(d => ({ id: d.id, ...(d.data() as Omit<EBelge, 'id'>) })));
    });
    return unsub;
  }, [isAuthenticated]);

  const openModal = () => {
    setForm({
      belgeNo: generateBelgeNo(activeTab, belgeler),
      alici: '',
      vergiNo: '',
      tutar: '',
      belgeDate: bugunAnahtari(),
      tur: activeTab,
      durum: 'Bekliyor',
      notes: '',
    });
    setShowModal(true);
  };

  const handleTurChange = (tur: BelgeTur) => {
    setForm(f => ({ ...f, tur, belgeNo: generateBelgeNo(tur, belgeler) }));
  };

  const handleSave = async () => {
    if (!form.belgeNo || !form.alici || !form.tutar) {
      showToast('Lütfen zorunlu alanları doldurun.', 'error');
      return;
    }
    try {
      await addDoc(collection(db, 'eBelgeler'), {
        ...form,
        tutar: parseFloat(form.tutar) || 0,
        createdAt: serverTimestamp(),
      });
      showToast(`${TUR_LABELS[form.tur]} belgesi oluşturuldu.`);
      setShowModal(false);
    } catch {
      showToast('Belge kaydedilemedi.', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    // Gönderilmiş e-Belge yasal olarak silinemez (iptal edilmeli) — koruma.
    const belge = belgeler.find(b => b.id === id);
    if (belge?.durum === 'Gönderildi') { showToast('Gönderilmiş belge silinemez; iptal edilmelidir.', 'error'); setDeleting(null); return; }
    if (!await confirmDelete()) return;
    try {
      await deleteDoc(doc(db, 'eBelgeler', id));
      showToast('Belge silindi.');
    } catch {
      showToast('Silme başarısız.', 'error');
    } finally {
      setDeleting(null);
    }
  };

  // GİDEN e-Fatura / e-Arşiv: Mikro fatura aynasından TÜRETİLİR (EG11; kopya yazılmaz, kural utils/ebelge/gidenBelgeler). Liste,
  // özet kartları ve «N kayıt» AYNI birleşik listeden; belge numarası üretimi ve silme yalnız `eBelgeler` belgelerini (`belgeler`) okur.
  const mikroFaturalar = useMikroFaturalar(isAuthenticated);
  // Cari adları KİRACI GENELİ `leads` dinleyicisinden (EK4; kalıp TahsilatModule): App'in `leads` niteliği Yönetici / Müdür dışındaki
  // rollerde `assignedTo == kullanıcı` süzgeçlidir; sekmenin asıl kullanıcısı Muhasebe'de boş gelir ve «Alıcı» sütunu ad yerine cari
  // kodu basardı. Yeni yetki açmaz (`leads` okuma kuralı Muhasebe'yi içerir). `leads` niteliği yalnız yeni belge formundaki seçici için.
  const [cariLeads, setCariLeads] = useState<Array<Record<string, unknown>>>([]);
  useEffect(() => {
    if (!isAuthenticated) return;
    const unsub = onSnapshot(
      collection(db, 'leads'),
      (snap: { docs: Array<{ data: () => Record<string, unknown> }> }) => setCariLeads(snap.docs.map(d => d.data())),
      () => setCariLeads([]),
    );
    return () => unsub();
  }, [isAuthenticated]);
  const cariAdMap = useCariAdMap(cariLeads);
  const giden = useMemo(
    () => gidenEBelgeler(mikroFaturalar, cariAdMap, new Set(belgeler.map(b => guidAnahtari(b.uuid)).filter(Boolean))),
    [mikroFaturalar, cariAdMap, belgeler],
  );
  const tumBelgeler: EBelge[] = useMemo(() => [...belgeler, ...giden.belgeler], [belgeler, giden]);

  const filtered = tumBelgeler.filter(b => {
    const matchesTab = b.tur === activeTab;
    const matchesYon = yonFiltre === 'hepsi' || b.yon === yonFiltre;
    // Türkçe-duyarlı ortak yardımcı (EK6): `toLowerCase()` «KİLİT»teki İ'yi «i + birleşik nokta» (U+0307) yapar, büyük harfli Mikro / CRM adında «kilit» bulunmazdı.
    const matchesSearch = eslesir(search, b.belgeNo, b.alici, b.vergiNo);
    return matchesTab && matchesYon && matchesSearch;
  });

  // KPI counts — all docs (not just active tab)
  const toplam = tumBelgeler.length;
  const gonderilen = tumBelgeler.filter(b => b.durum === 'Gönderildi').length;
  const hata = tumBelgeler.filter(b => b.durum === 'Hata').length;
  const bekleyen = tumBelgeler.filter(b => b.durum === 'Bekliyor').length;

  const fmt = (n: number) => paraYaz(n);

  return (
    <div className="space-y-5">
      {/* Toast */}
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className={cn(
              'fixed top-4 right-4 z-50 px-4 py-3 rounded-xl text-sm font-medium shadow-lg',
              toast.type === 'success' ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
            )}
          >
            {toast.msg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          { label: 'Toplam Belge', value: toplam, icon: <FileText size={16} />, color: 'text-blue-600 bg-blue-50' },
          { label: 'Gönderilen', value: gonderilen, icon: <Send size={16} />, color: 'text-green-600 bg-green-50' },
          { label: 'Hata / Red', value: hata, icon: <AlertTriangle size={16} />, color: 'text-red-600 bg-red-50' },
          { label: 'Bekleyen', value: bekleyen, icon: <Clock size={16} />, color: 'text-amber-600 bg-amber-50' },
        ].map(kpi => (
          <div key={kpi.label} className="apple-card p-4 flex items-center gap-3">
            <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0', kpi.color)}>
              {kpi.icon}
            </div>
            <div>
              <p className="text-xl font-bold text-gray-900">{kpi.value}</p>
              <p className="text-xs text-gray-500">{kpi.label}</p>
            </div>
          </div>
        ))}
      </div>

      {onGoToFaturalar && (
        <button onClick={onGoToFaturalar} className="w-full flex items-center justify-between apple-card px-4 py-3 hover:bg-gray-50 transition-colors text-left">
          <span className="flex items-center gap-2 text-sm font-semibold text-gray-700"><FileText size={16} className="text-gray-400" /> Fatura kayıtlarını (kesme, Mikro+Cetpa listesi) Muhasebe → Faturalar'da görün</span>
          <span className="text-xs font-bold text-brand">Git →</span>
        </button>
      )}

      {/* ── VKN Sorgulama + Luca Kontör ──
          (2026-08-13, Muhasebe'nin eski "e-Fatura" sekmesinden taşındı) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="apple-card p-5">
          <div className="flex items-center gap-3 mb-4">
            <div className="w-9 h-9 rounded-xl bg-brand/10 flex items-center justify-center text-brand"><Search size={18} /></div>
            <div>
              <h3 className="font-bold text-gray-900 text-sm">VKN Sorgulama</h3>
              <p className="text-[11px] text-gray-500">GİB üzerinden e-Fatura mükellefi sorgulayın</p>
            </div>
          </div>
          <div className="flex gap-2 mb-3">
            <input
              type="text" placeholder="TCKN veya VKN giriniz" maxLength={11}
              className="flex-1 apple-input px-3 py-2.5 text-sm"
              value={vknSearch} onChange={e => setVknSearch(e.target.value)}
            />
            <button onClick={handleVknSorgula} disabled={vknLoading} className="apple-button-primary px-5 text-sm disabled:opacity-50">
              {vknLoading ? 'Sorgulanıyor…' : 'Sorgula'}
            </button>
          </div>
          {vknResult && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
              <div className="flex justify-between items-center mb-2">
                <span className="text-[10px] font-bold text-brand px-2 py-1 bg-brand/10 rounded-lg uppercase">Durum: {vknResult.durum}</span>
                <span className="text-xs text-gray-500 font-mono">{vknResult.vknTckn}</span>
              </div>
              <h4 className="font-bold text-gray-900 text-sm mb-1">{vknResult.unvan}</h4>
              <div className="flex items-center gap-2 text-xs text-gray-500"><MapPin size={12} /><span>{vknResult.vergiDairesi} / {vknResult.il}</span></div>
            </motion.div>
          )}
        </div>

        {kontorOkuyabilir && (
        <div className="apple-card p-5 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-3 mb-4">
              <div className="w-9 h-9 rounded-xl bg-blue-50 flex items-center justify-center text-blue-600"><PieChart size={18} /></div>
              <div>
                <h3 className="font-bold text-gray-900 text-sm">Luca Kontör Bakiyesi</h3>
                <p className="text-[11px] text-gray-500">e-Fatura gönderim kredileriniz</p>
              </div>
            </div>
            {lucaKontor ? (
              <div className="space-y-3">
                <div className="flex justify-between items-end">
                  <div><p className="text-[10px] font-bold text-gray-400 uppercase mb-1">Kalan Kontör</p><p className="text-3xl font-bold text-gray-900">{(lucaKontor.remaining ?? 0).toLocaleString('tr-TR')}</p></div>
                  <div className="text-right"><p className="text-[10px] font-bold text-gray-400 uppercase mb-1">Toplam</p><p className="text-sm font-bold text-gray-900">{(lucaKontor.limit ?? 0).toLocaleString('tr-TR')}</p></div>
                </div>
                <div className="h-2 bg-gray-100 rounded-full overflow-hidden"><div className="h-full bg-blue-500 rounded-full" style={{ width: `${lucaKontor.limit ? ((lucaKontor.used ?? 0) / lucaKontor.limit) * 100 : 0}%` }} /></div>
              </div>
            ) : lucaNotConfigured ? (
              <div className="flex flex-col items-center justify-center h-20 gap-1.5 text-center">
                <p className="text-xs font-bold text-amber-600">e-Fatura entegrasyonu aktif değil</p>
                <p className="text-[11px] text-gray-400">LUCA_API_KEY ortam değişkenini ayarlayın</p>
              </div>
            ) : (
              <div className="flex items-center justify-center h-20 text-sm text-gray-400">Yükleniyor…</div>
            )}
          </div>
        </div>
        )}
      </div>

      {/* Sub-tabs + Actions */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="overflow-x-auto scrollbar-none">
          <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
            {SUB_TABS.map(tab => (
              <button
                key={tab.key}
                onClick={() => setActiveTab(tab.key)}
                className={`shrink-0 inline-flex items-center justify-center px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${activeTab === tab.key ? 'bg-brand text-white shadow-sm' : 'text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100'}`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
        {/* GIB status + add button */}
        <div className="flex items-center gap-2 flex-shrink-0">
          {/* GİB durum rozeti — TIKLANAMAZ; sunucunun son GİB durum sorgusu sonucunu gösterir (EG10). Yetkisiz rolde çizilmez;
              yükleniyor / alınamadı «—» («bağlı değil» DENMEZ). */}
          {ozetDurumu.tur !== 'yetkiYok' && (() => {
            const ton = gib === null || gib.tur === 'yok' ? 'gri' : gib.tur === 'bagli' ? 'yesil' : gib.tur === 'bayat' ? 'kehribar' : 'kirmizi';
            const metin = gib === null ? 'GİB durumu —'
              : gib.tur === 'yok' ? 'GİB: henüz sorgulanmadı'
              : gib.tur === 'bagli' ? 'GİB bağlı'
              : gib.tur === 'bayat' ? `GİB: son sorgu ${gib.gun} gün önce`
              : 'GİB: son sorgu başarısız';
            const sinif = {
              yesil: { kutu: 'bg-green-50 border-green-200', nokta: 'bg-green-500 animate-pulse', ikon: 'text-green-600', yazi: 'text-green-700' },
              kehribar: { kutu: 'bg-amber-50 border-amber-200', nokta: 'bg-amber-500', ikon: 'text-amber-600', yazi: 'text-amber-700' },
              kirmizi: { kutu: 'bg-red-50 border-red-200', nokta: 'bg-red-400', ikon: 'text-red-600', yazi: 'text-red-700' },
              gri: { kutu: 'bg-gray-50 border-gray-200', nokta: 'bg-gray-300', ikon: 'text-gray-400', yazi: 'text-gray-500' },
            }[ton];
            const not = ozetDurumu.tur === 'geldi' ? ozetDurumu.ozet.durumSorgu?.not : undefined;
            return (
              <span data-testid="gib-rozeti" title={not || undefined} className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-full ${sinif.kutu}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${sinif.nokta}`} />
                <Wifi size={12} className={sinif.ikon} />
                <span className={`text-xs font-medium ${sinif.yazi}`}>{metin}</span>
                {gib !== null && gib.tur !== 'yok' && <span className="text-[10px] text-gray-400 hidden sm:inline">{kisaZaman(gib.zaman)}</span>}
              </span>
            );
          })()}
          {/* Mikro durum rozeti — salt-okunur BİLGİ amaçlı, düğmeleri KİLİTLEMEZ.
              settings/mikro.enabled sunucunun /api/mikro/ebelge/* uçlarında
              hiç kontrol edilmiyor (getMikroCreds() env değişkenlerine veya
              Firestore kimlik bilgilerine bakıyor, enabled bayrağına değil) —
              rozet kapalı görünse bile çekim gerçekte çalışabilir (ör. Luca
              karşılıklı-dışlama enabled'ı false yapmış ama kimlik bilgileri
              hâlâ geçerli). O yüzden düğmeleri disabled yapmıyoruz, yalnız
              ipucu veriyoruz (2026-08-13 code review bulgusu — düğmeleri
              kilitlemek yanlış-negatif üretirdi). */}
          <span
            title={mikroEnabled ? (mikroLastSync ? `Son senkronizasyon: ${mikroLastSync}` : 'Mikro entegrasyonu aktif') : 'Mikro entegrasyonu kapalı görünüyor (Muhasebe → Banka Hareketleri → Bağlantı Ayarları) — yine de çekmeyi deneyebilirsiniz.'}
            className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-full ${mikroEnabled ? 'bg-green-50 border-green-200' : 'bg-gray-50 border-gray-200'}`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${mikroEnabled ? 'bg-green-500 animate-pulse' : 'bg-red-400'}`} />
            <Wifi size={12} className={mikroEnabled ? 'text-green-600' : 'text-gray-400'} />
            <span className={`text-xs font-medium ${mikroEnabled ? 'text-green-700' : 'text-gray-500'}`}>
              {mikroEnabled ? 'Mikro Bağlı' : 'Mikro Bağlı Değil'}
            </span>
          </span>
          {/* Mikro'dan çekme — gelen e-fatura ve e-irsaliye (aynı işlevler her gece 03:20'de de koşar). GİDEN düğmesi YOK
              (08.12.2026): giden e-Fatura / e-Arşiv fatura aynasından türetilir, çekilecek ayrı liste yok (bkz. gidenBelgeler).
              K6: iki uç `eBelgeler`'e YAZAR → her düğme kendi ucunun kapısından geçen rolde çizilir. */}
          {cekebilir(CEKIM_UCU.gelen) && (
            <button
              onClick={() => cek('Gelen e-Fatura', CEKIM_UCU.gelen, {})}
              disabled={!!cekiliyor}
              title="GİB'den gelen e-faturaları çek"
              className="apple-button-secondary flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-50"
            >
              <Inbox size={15} />
              {cekiliyor === 'Gelen e-Fatura' ? 'Çekiliyor…' : 'Gelen'}
            </button>
          )}
          {cekebilir(CEKIM_UCU.eirsaliye) && (
            <button
              onClick={() => cek('e-İrsaliye', CEKIM_UCU.eirsaliye, { yon: 'giden' })}
              disabled={!!cekiliyor}
              title="e-İrsaliye listesini çek"
              className="apple-button-secondary flex items-center gap-1.5 px-3 py-2 text-sm disabled:opacity-50"
            >
              <RefreshCw size={15} className={cekiliyor === 'e-İrsaliye' ? 'animate-spin' : ''} />
              e-İrsaliye
            </button>
          )}
          <button onClick={openModal} className="apple-button-primary flex items-center gap-1.5 px-4 py-2 text-sm">
            <Plus size={15} />
            Yeni Belge
          </button>
        </div>
      </div>

      {/* Kaynak bilgisi + son çekim uyarıları (EG10 / EG11) */}
      <div className="space-y-1 px-1" data-testid="ebelge-bilgi">
        <p className="text-xs text-gray-500">
          Giden e-Fatura ve e-Arşiv Mikro fatura aynasından gelir, her gece güncellenir. İptal edilen ve alıcının reddettiği faturalar İptal &amp; İade listesindedir.
        </p>
        {(giden.turuOkunamayan > 0 || giden.uuidsiz > 0) && (
          <p className="text-xs text-gray-500">
            {[giden.turuOkunamayan > 0 ? `${giden.turuOkunamayan} giden faturanın e-belge türü okunamadı` : null,
              giden.uuidsiz > 0 ? `${giden.uuidsiz} giden faturada GİB numarası (UUID) yok` : null].filter(Boolean).join(' · ')}
            : bu faturalar listede yok.
          </p>
        )}
        {cekimUyarilari.map(u => (
          <p key={u.ad} className="text-xs text-red-600 flex items-start gap-1">
            <AlertTriangle size={12} className="mt-0.5 flex-shrink-0" />
            <span>
              {{ gelen: 'Gelen kutusu', eIrsaliyeGiden: 'e-İrsaliye (giden)', eIrsaliyeGelen: 'e-İrsaliye (gelen)' }[u.ad]} son çekimi başarısız
              {Number.isFinite(Date.parse(u.zaman)) ? ` (${kisaZaman(new Date(u.zaman))})` : ''}{u.not ? `: ${u.not}` : ''}
            </span>
          </p>
        ))}
      </div>

      {/* Table card */}
      <div className="apple-card overflow-hidden">
        {/* Search bar */}
        <div className="p-4 border-b border-gray-100 flex items-center gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              className="apple-input w-full pl-9 pr-3 py-2 text-sm"
              placeholder="Belge no, alıcı veya vergi no ara..."
              value={search}
              onChange={e => setSearch(e.target.value)}
            />
          </div>
          {/* Yön filtresi — Mikro'dan çekilen belgeler gelen/giden olarak damgalanır */}
          <div className="flex gap-1 p-0.5 bg-gray-100 rounded-lg">
            {([['hepsi','Hepsi'],['gelen','Gelen'],['giden','Giden']] as const).map(([k, l]) => (
              <button key={k} onClick={() => setYonFiltre(k)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${yonFiltre === k ? 'bg-white shadow-sm text-[#1D1D1F]' : 'text-gray-500 hover:text-[#1D1D1F]'}`}>
                {l}
              </button>
            ))}
          </div>
          <span className="text-xs text-gray-400">{filtered.length} kayıt</span>
        </div>

        {/* Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="bg-gray-50 text-xs text-gray-500 uppercase tracking-wide">
                <th className="px-4 py-3 text-left font-medium">Belge No</th>
                <th className="px-4 py-3 text-left font-medium">Alıcı / Gönderici</th>
                <th className="px-4 py-3 text-left font-medium">Vergi No</th>
                <th className="px-4 py-3 text-right font-medium">Tutar</th>
                <th className="px-4 py-3 text-left font-medium">Tarih</th>
                <th className="px-4 py-3 text-left font-medium">Tür</th>
                <th className="px-4 py-3 text-left font-medium">Yön</th>
                <th className="px-4 py-3 text-left font-medium">Durum</th>
                <th className="px-4 py-3 text-center font-medium">İşlemler</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-10 text-center text-gray-400 text-sm">
                    Bu kategoride henüz belge yok.
                  </td>
                </tr>
              ) : (
                filtered.map(belge => {
                  // Mikro'dan gelen durum metni bizim 4 sabitimizden farklı
                  // olabilir (GİB statüleri serbest metin). Eşleşmezse ÇÖKME —
                  // ham metni nötr rozetle göster.
                  const dur = DURUM_CONFIG[belge.durum as BelgeDurum] ?? {
                    label: String(belge.durum || '—'),
                    color: 'bg-gray-100 text-gray-600',
                    icon: null,
                  };
                  const mikroKaynakli = belge.kaynak === 'mikro';
                  // «Yeniden gönder» düğmesi KALDIRILDI (EG10, 08.12.2026): uygulamada GİB'e gönderim yok; düğme yalnız yerel
                  // `durum` alanını 'Gönderildi' yapıp «yeniden gönderildi» diyordu (sahte başarı).
                  // PDF: türetilmiş giden satırda `Fatura_Guid` şart; ötekilerde yalnız UUID (UUID'siz satırda istemci belge kimliğini
                  // `faturaGuid` diye yollar, PDF ucu 36 karakterlik kimlik ister ve 400 döner → düğme çizilmez).
                  const pdfVar = belge.turetilmis ? !!belge.faturaGuid : !!belge.uuid;
                  return (
                    <tr key={belge.id} className="hover:bg-gray-50/60 transition-colors">
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-gray-800">{belge.belgeNo}</td>
                      <td className="px-4 py-3 text-gray-700 font-medium">{belge.alici}</td>
                      <td className="px-4 py-3 text-gray-500 font-mono text-xs">{belge.vergiNo || '—'}</td>
                      <td className="px-4 py-3 text-right font-semibold text-gray-900">{fmt(belge.tutar)}</td>
                      <td className="px-4 py-3 text-gray-500 text-xs">{belge.belgeDate}</td>
                      <td className="px-4 py-3">
                        <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded-lg text-xs font-medium">
                          {TUR_LABELS[belge.tur]}
                        </span>
                        {belge.turBelirsiz && (
                          <span className="ml-1 text-[10px] text-amber-600" title="Mikro'da belge türü kolonu bulunamadı — tür kesin değil">?</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        {belge.yon ? (
                          <span className={cn('inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium',
                            belge.yon === 'gelen' ? 'bg-purple-50 text-purple-700' : 'bg-teal-50 text-teal-700')}>
                            {belge.yon === 'gelen' ? <Inbox size={11} /> : <Upload size={11} />}
                            {belge.yon === 'gelen' ? 'Gelen' : 'Giden'}
                          </span>
                        ) : (
                          <span className="text-xs text-gray-400" title="Elle girilmiş kayıt">elle</span>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <span className={cn('inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium', dur.color)}>
                          {dur.icon}
                          {dur.label}
                        </span>
                        {/* Türetilmiş giden satırda GİB'in kendi metni (kod ve açıklama): durumun dayanağı. */}
                        {belge.turetilmis && belge.gibDurumu && <div className="text-[10px] text-gray-400 mt-0.5">{belge.gibDurumu}</div>}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-2">
                          {pdfIndirebilir && mikroKaynakli && pdfVar && (
                            <button
                              onClick={() => void indirPdf(belge)}
                              className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-600 transition-colors"
                              title="Resmi PDF'i indir (Mikro/GİB)"
                            >
                              <Download size={14} />
                            </button>
                          )}
                          {xmlIndirebilir && mikroKaynakli && belge.uuid && (
                            <button
                              onClick={() => void indirXml(belge)}
                              className="p-1.5 rounded-lg hover:bg-indigo-50 text-indigo-600 transition-colors"
                              title="XML indir — e-belgenin yasal aslı (PDF yalnız görüntüsüdür)"
                            >
                              <FileCode size={14} />
                            </button>
                          )}
                          {/* Türetilmiş satır `eBelgeler` belgesi değildir: silinemez. */}
                          {belge.turetilmis ? null : deleting === belge.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() => handleDelete(belge.id)}
                                className="px-2 py-1 bg-red-600 text-white rounded-lg text-xs"
                              >
                                Evet
                              </button>
                              <button
                                onClick={() => setDeleting(null)}
                                className="px-2 py-1 bg-gray-200 text-gray-700 rounded-lg text-xs"
                              >
                                Hayır
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => setDeleting(belge.id)}
                              className="p-1.5 rounded-lg hover:bg-red-50 text-gray-400 hover:text-red-500 transition-colors"
                            >
                              <Trash2 size={14} />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add Document Modal */}
      <AnimatePresence>
        {showModal && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm"
            onClick={e => e.target === e.currentTarget && setShowModal(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto"
            >
              {/* Modal header */}
              <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100">
                <h3 className="font-semibold text-gray-900">Yeni E-Belge Ekle</h3>
                <button onClick={() => setShowModal(false)} className="p-1.5 rounded-xl hover:bg-gray-100 text-gray-400">
                  <X size={18} />
                </button>
              </div>

              <div className="p-6 space-y-4">
                {/* Tur */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Belge Türü</label>
                  <div className="relative">
                    <select
                      className="apple-input w-full px-3 py-2.5 text-sm appearance-none pr-8"
                      value={form.tur}
                      onChange={e => handleTurChange(e.target.value as BelgeTur)}
                    >
                      {SUB_TABS.map(t => (
                        <option key={t.key} value={t.key}>{t.label}</option>
                      ))}
                    </select>
                    <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                </div>

                {/* Belge No */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Belge No</label>
                  <input
                    className="apple-input w-full px-3 py-2.5 text-sm font-mono"
                    value={form.belgeNo}
                    onChange={e => setForm(f => ({ ...f, belgeNo: e.target.value }))}
                    placeholder="Otomatik oluşturulur"
                  />
                </div>

                {/* Alıcı */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Alıcı / Gönderici <span className="text-red-500">*</span></label>
                  {/* CRM'den seç VEYA elle yaz: CustomerCombobox yazmayı engellemez,
                      yalnız eşleşen kayıtları önerir. Seçilirse vergi no da CRM'den
                      dolar; elle girilmişse dokunulmaz (2026-09-04 kullanıcı kararı:
                      "manuel de eklensin, CRM'den de gelsin"). */}
                  <CustomerCombobox
                    leads={leads}
                    value={form.alici}
                    onChange={v => setForm(f => ({ ...f, alici: v }))}
                    onSelect={l => setForm(f => ({ ...f, alici: l.name, vergiNo: l.taxId ?? f.vergiNo }))}
                    placeholder="Müşteri / firma adı — CRM'den seçin veya elle yazın"
                    inputClassName="apple-input w-full px-3 py-2.5 text-sm"
                    emptyText="CRM'de bulunamadı — elle yazmaya devam edebilirsiniz"
                  />
                </div>

                {/* Vergi No */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Vergi No</label>
                  <input
                    className="apple-input w-full px-3 py-2.5 text-sm font-mono"
                    value={form.vergiNo}
                    onChange={e => setForm(f => ({ ...f, vergiNo: e.target.value }))}
                    placeholder="10 haneli vergi numarası"
                    maxLength={11}
                  />
                </div>

                {/* Tutar + Tarih */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">Tutar (₺) <span className="text-red-500">*</span></label>
                    <input
                      type="number"
                      className="apple-input w-full px-3 py-2.5 text-sm"
                      value={form.tutar}
                      onChange={e => setForm(f => ({ ...f, tutar: e.target.value }))}
                      placeholder="0,00"
                      min={0}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1.5">Belge Tarihi</label>
                    <input
                      type="date"
                      className="apple-input w-full px-3 py-2.5 text-sm"
                      value={form.belgeDate}
                      onChange={e => setForm(f => ({ ...f, belgeDate: e.target.value }))}
                    />
                  </div>
                </div>

                {/* Durum */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Durum</label>
                  <div className="relative">
                    <select
                      className="apple-input w-full px-3 py-2.5 text-sm appearance-none pr-8"
                      value={form.durum}
                      onChange={e => setForm(f => ({ ...f, durum: e.target.value as BelgeDurum }))}
                    >
                      {(['Bekliyor', 'Gönderildi', 'Hata', 'İptal'] as BelgeDurum[]).map(d => (
                        <option key={d} value={d}>{d}</option>
                      ))}
                    </select>
                    <ChevronDown size={14} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                  </div>
                </div>

                {/* Notlar */}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1.5">Notlar</label>
                  <textarea
                    className="apple-input w-full px-3 py-2.5 text-sm resize-none"
                    rows={2}
                    value={form.notes}
                    onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                    placeholder="İsteğe bağlı not..."
                  />
                </div>
              </div>

              {/* Footer */}
              <div className="flex justify-end gap-3 px-6 py-4 border-t border-gray-100 bg-gray-50">
                <button onClick={() => setShowModal(false)} className="apple-button-secondary px-5 py-2 text-sm">
                  İptal
                </button>
                <button onClick={handleSave} className="apple-button-primary px-5 py-2 text-sm">
                  Kaydet
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
