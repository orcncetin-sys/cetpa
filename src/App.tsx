import { useMuhasebeEsikleri } from './hooks/useMuhasebeEsikleri';
import { TAB_PERMISSIONS } from './lib/sekmeYetkileri';
import { useSekmeVerileri } from './hooks/useSekmeVerileri';
import { useShallow } from 'zustand/react/shallow';
import { zamanMs, zamanDate, ayAnahtari, gunAnahtari, bugunAnahtari, tarihSaatYaz } from './utils/zaman';
import { yazdirmadaAcikTema } from './utils/yazdirmadaAcikTema';
import AIChat from './components/AIChat';
import ModuleHeader from './components/ModuleHeader';
import MuhasebeGroupNav from './components/MuhasebeGroupNav';
const InventoryViewComponent = React.lazy(() => import('./components/InventoryView'));
const PriceIntelPanel        = React.lazy(() => import('./components/PriceIntelPanel'));
const RaporlarPage            = React.lazy(() => import('./pages/RaporlarPage'));
import type { P570Targets } from './pages/RaporlarPage';  // `import type` derlemede SİLİNİR — lazy paket bölünmesi etkilenmez
const SettingsPage            = React.lazy(() => import('./pages/SettingsPage'));
const AdminPage               = React.lazy(() => import('./pages/AdminPage'));
const CRMPage                 = React.lazy(() => import('./pages/CRMPage'));
const UretimPage              = React.lazy(() => import('./pages/UretimPage'));
const ProjePage               = React.lazy(() => import('./pages/ProjePage'));
const KalitePage              = React.lazy(() => import('./pages/KalitePage'));
const OrdersPage              = React.lazy(() => import('./pages/OrdersPage'));
const OnlineSiparislerPage    = React.lazy(() => import('./pages/OnlineSiparislerPage'));
const MuhasebePage            = React.lazy(() => import('./pages/MuhasebePage'));
const SatinAlmaPage           = React.lazy(() => import('./pages/SatinAlmaPage'));
const IKPage                  = React.lazy(() => import('./pages/IKPage'));
const InventoryPage           = React.lazy(() => import('./pages/InventoryPage'));
const DashboardPage           = React.lazy(() => import('./pages/DashboardPage'));
const MesaiPage               = React.lazy(() => import('./pages/MesaiPage'));
const SelfservisPage          = React.lazy(() => import('./pages/SelfservisPage'));
const HukukPage               = React.lazy(() => import('./pages/HukukPage'));
const KurumsalPage            = React.lazy(() => import('./pages/KurumsalPage'));
import { logFirestoreError as importedLogFirestoreError, OperationType } from './utils/firebase';
import { MfaSettings, MfaChallengeModal } from './components/MfaSettings';
import { getMfaStatus } from './lib/mfa';
import React, { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signInWithEmailAndPassword,
  sendEmailVerification,
  sendPasswordResetEmail,
  GoogleAuthProvider,
  signOut,
  deleteUser,
  getRedirectResult,
  User
} from 'firebase/auth';
import {
  collection,
  onSnapshot,
  query,
  where,
  addDoc,
  updateDoc,
  doc,
  serverTimestamp,
  deleteDoc,
  setDoc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  authedFetch,
  incrementField,
  resetStream
} from './lib/dbClient';
import { sortByCreatedAt } from './utils/fsSort';
import { STOK_SAYFASI_HAREKET_SAYISI, hareketleriYenidenEskiye, pencereIcindeYazildi, zilBildirimleri } from './utils/enYeniKayitlar';
import {
  ref,
  uploadBytes,
  getDownloadURL
} from 'firebase/storage';
import {
  LayoutDashboard,
  Users,
  Truck,
  Package,
  LogOut,
  Search,
  Calculator,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Clock,
  TrendingUp,
  BarChart3,
  Scan,
  RefreshCw,
  FileText,
  Calendar,
  Trash2,
  Edit2,
  List,
  Mail,
  Upload,
  Shield,
  Bell,
  Settings,
  ChevronRight,
  Download,
  CreditCard,
  DollarSign,
  Lock,
  History,
  Globe,
  X,
  Menu,
  FileDown,
  Target as TargetIcon,
  UserCheck,
  ShieldCheck,
  Sparkles,
  Activity,
  Building2,
  BookOpen,
  ShoppingBag,
  ShoppingCart,
  Factory,
  Award,
  Moon,
  Sun,
  Check,
  Tag,
  ChevronDown,
  BarChart2,
  Wallet,
  Wrench,
  Headphones,
  Ship,
  GitBranch,
  Receipt,
  Hash,
  TrendingDown
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { auth, db, storage } from './firebase';
import { authFetch } from './services/authFetch';
import { captureInviteFromUrl, redeemPendingInvite, getPendingInvite } from './lib/invite';
import { syncOrderWithCari } from './services/mikroService';
import { pushMikroEvrak, processMikroRetries, izinTalepPayload } from './services/mikroEvrak';
import { kuyrukYurutebilir } from './lib/kuyrukSahipligi';
import { 
  type Shipment, 
  UserRole, 
  type Lead, 
  type Order, 
  type OrderLineItem, 
  type InventoryItem, 
  type Quotation,
  type Employee,
  type Payroll,
  type InventoryMovement,
  type Consignment,
  type StockDiscrepancy,
  type Warehouse, Vehicle, LocationStock,
  type RouteStop,
  type LucaConfig,
  type MikroConfig,
  type Supplier
} from './types';
import { scoreLead } from './services/geminiService';
import { adayAiAlanlari } from './lib/adayAiPuani';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
// recharts importu KALDIRILDI (2026-08-31 performans ölçümü): 10 sembolün
// HİÇBİRİ App.tsx'te kullanılmıyordu ama 272 KB'lık vendor-charts chunk'ını
// AÇILIŞ grafiğine sokuyordu — grafikler zaten lazy sayfa/panel chunk'larından
// yükleniyor. Buraya recharts importu GERİ EKLEME; grafik gerekiyorsa ilgili
// lazy sayfada kullan.
import { format, subDays, startOfDay, endOfDay, isWithinInterval } from 'date-fns';
// ── Lazy auth/marketing pages (not needed on initial render) ─────────────────
const LandingPage = React.lazy(() => import('./components/LandingPage'));
const OnboardingFlow = React.lazy(() => import('./components/OnboardingFlow'));
// Mağaza paneli «ERP ile bağlan» onay sayfası (şartname § 5.3). Sayfa tembel; YOL SABİTİ ise aşağıda STATİK içe aktarılır
// (doğrulama betiğinin 7. sondası yol metnini ana betikte arar).
const MagazaPanelBaglanPage = React.lazy(() => import('./pages/MagazaPanelBaglanPage'));
// Müşteri / bayi ekranı «ERP ile giriş» onay sayfası (2026-10-21, şartname «müşteri siparişlerim» H16) — aynı kalıp: sayfa tembel, yol
// sabiti STATİK.
const MagazaBayiBaglanPage = React.lazy(() => import('./pages/MagazaBayiBaglanPage'));
const PricingPage = React.lazy(() => import('./components/PricingPage'));

// ── Kimlik gerektirmeyen tanıtım/yasal sayfalar ───────────────────────────
// Bunlar YAZILMIŞ ama HİÇ BAĞLANMAMIŞTI (bkz. src/lib/publicPaths.ts): landing
// altbilgisindeki 5 bağlantının hedefi yoktu, çünkü uygulamada tek bir <Route>
// bile tanımlı değil. Aşağıdaki harita `Record<PublicPageKey, ...>` tipinde —
// publicPaths.ts'e yol eklenip buraya sayfası konmazsa DERLEME KIRILIR.
const DevelopersPage = React.lazy(() => import('./components/ApiPage'));
const BlogPage = React.lazy(() => import('./components/BlogPage'));
const CareerPage = React.lazy(() => import('./components/CareerPage'));
const PrivacyPage = React.lazy(() => import('./components/PrivacyPage'));
const TermsPage = React.lazy(() => import('./components/TermsPage'));

type GenelSayfaProps = { currentLanguage: Language; darkMode: boolean; onBack: () => void };

const PUBLIC_PAGES: Record<PublicPageKey, React.LazyExoticComponent<React.ComponentType<GenelSayfaProps>>> = {
  developers: DevelopersPage,
  blog: BlogPage,
  careers: CareerPage,
  privacy: PrivacyPage,
  terms: TermsPage,
};
import { confirmAction, setConfirmLanguage } from './lib/confirm';
import GlobalConfirm from './components/GlobalConfirm';
import YeniSurumSeridi from './components/YeniSurumSeridi';
import { confirmDelete } from './lib/confirm';
import { MUHASEBE_MENU, type MuhasebeTarget } from './lib/muhasebeMenu';
import MuhasebeMenuBar from './components/MuhasebeMenuBar';
import { koleksiyonAktif, resetLazyCollections } from './lib/lazyCollections';
import OnboardingChecklist from './components/OnboardingChecklist';
import DataImportWizard from './components/DataImportWizard';
import GlobalSearch from './components/GlobalSearch';
import DateRangePicker from './components/DateRangePicker';
import LabelSheetModal, { type LabelItem } from './components/LabelSheetModal';
import { ToastProvider, useToast } from './components/Toast';
import EmailComposeModal from './components/EmailComposeModal';
import ShortcutModal from './components/ShortcutModal';
import ReturnModal from './components/ReturnModal';
import CustomerStatementModal from './components/CustomerStatementModal';
import DeliveryNoteModal from './components/DeliveryNoteModal';
import StockCountModal from './components/StockCountModal';
import QuickShipmentModal from './components/QuickShipmentModal';
import OverduePanel from './components/OverduePanel';
import PaymentMethodModal from './components/PaymentMethodModal';
import { odemeAlindiYamasi, type OdemeYontemi } from './utils/siparisler/odemeYontemi';
import type { SiparisTutarlari } from './utils/siparisler/siparisKalemFiyati';
import { sunucuHataMetni } from './utils/sunucuHatasi';
import { translations, type Language } from './translations';
import { optimizeRoute, sevkiyatiSuruyor } from './utils/logistics';
import { itemCostTRY } from './utils/cost';
import { hedefYamasi, hedefleriOku } from './utils/pano/hedefButce';
import { kisaTutar, paraYaz } from './utils/currency';
import { irsaliyeIstegi, irsaliyeNedenMetni, irsaliyeYanitMesaji, irsaliyeSonucYamasi, type IrsaliyeYaniti } from './utils/siparisler/irsaliyeGonder';
import { siparisBelgeTipi, belgeTipiCelisiyor, musteriBelgeTipi } from './utils/siparisler/belgeTipi';
import { bayatKalemVar, kalemSatirKdv, mikroFaturasiKesilmisOlabilir } from './utils/siparisler/faturaDurumu';
import { faturaSonucMesaji, faturaSonucUyarisi, faturaYanitMesaji, type FaturaYaniti } from './utils/siparisler/faturaGonder';
import { ettnGecersizMetni, ettnGirdisi } from './utils/siparisler/ettnGirdisi';
import type { FaturaSonucEki } from './components/siparis/FaturaSonucuSecenekleri';
import { useBelgeKilidi } from './hooks/useBelgeKilidi';
import { ucKapisindanGecer } from './lib/mikroUcKapilari';
import { FATURA_GONDERIM_ALANI, faturaIsareti, type FaturaSonucKarari, type MikroFaturaGonderimi } from './lib/faturaGonderimi';
import { magazaSiparisiMi } from './utils/siparisler/magazaSiparisi';
import { teslimatAdresiMetni } from './utils/siparisler/teslimatAdresi';
import { gorunenSiparisNo, siparisIptalMi } from './utils/siparis';
import { alisIadesiSiparisiMi } from './lib/alisIadesi';
import { useDataStore } from './store/dataStore';

// ── Lazy imports (loaded on first tab visit — keeps initial bundle ~40% lighter) ─
const B2BPortalComponent = React.lazy(() => import('./components/B2BPortal'));
// static: already bundled via InventoryView
const AccountingModule        = React.lazy(() => import('./components/AccountingModule'));
const PurchasingModule        = React.lazy(() => import('./components/PurchasingModule'));
const HRModule                = React.lazy(() => import('./components/HRModule'));
const ProductionModule        = React.lazy(() => import('./components/ProductionModule'));
const QualityModule           = React.lazy(() => import('./components/QualityModule'));
const ProjectModule           = React.lazy(() => import('./components/ProjectModule'));
const FinancePanel            = React.lazy(() => import('./components/FinancePanel'));
const RiskPanel               = React.lazy(() => import('./components/RiskPanel'));
const AnalyticsPanel          = React.lazy(() => import('./components/AnalyticsPanel'));
const CariEkstrePanel         = React.lazy(() => import('./components/CariEkstrePanel'));
const BOMPanel                = React.lazy(() => import('./components/BOMPanel'));
const OrderTrackingView       = React.lazy(() => import('./components/OrderTrackingView'));
const EBelgeMerkezi           = React.lazy(() => import('./components/EBelgeMerkezi'));
const BakimModule             = React.lazy(() => import('./components/BakimModule'));
const ServisModule            = React.lazy(() => import('./components/ServisModule'));
const IhracatModule           = React.lazy(() => import('./components/IhracatModule'));
const SubeModule              = React.lazy(() => import('./components/SubeModule'));
const VergiTakvimi            = React.lazy(() => import('./components/VergiTakvimi'));
const LotSeriModule           = React.lazy(() => import('./components/LotSeriModule'));
const TerritoryModule         = React.lazy(() => import('./components/TerritoryModule'));
const PerformansModule        = React.lazy(() => import('./components/PerformansModule'));
const CPQPanel                = React.lazy(() => import('./components/CPQPanel'));
const DunningModule           = React.lazy(() => import('./components/DunningModule'));
const MRPModule               = React.lazy(() => import('./components/MRPModule'));
const UrunAgaciModule         = React.lazy(() => import('./components/UrunAgaciModule'));
const HoldingModule           = React.lazy(() => import('./components/HoldingModule'));
const MuhtasarModule          = React.lazy(() => import('./components/MuhtasarModule'));
const MobileWMSModule         = React.lazy(() => import('./components/MobileWMSModule'));
const GelirTanimaModule       = React.lazy(() => import('./components/GelirTanimaModule'));
const SabitKiymetModule       = React.lazy(() => import('./components/SabitKiymetModule'));
const MaliyetMerkeziModule    = React.lazy(() => import('./components/MaliyetMerkeziModule'));
const KasaModule              = React.lazy(() => import('./components/KasaModule'));
const TahsilatModule          = React.lazy(() => import('./components/TahsilatModule'));
import NewLeadModal, { type NewLeadData } from './components/NewLeadModal';
import AddOrderModal from './components/AddOrderModal';
import AddShipmentModal from './components/AddShipmentModal';
import EditLeadModal from './components/EditLeadModal';
import ApprovalQueue, { usePendingApprovalCount } from './components/ApprovalQueue';
import {
  type UserSubscription,
  type SubscriptionPlan,
  type BillingCycle,
  canAccessModule,
  createTrialSubscription,
} from './types/subscription';
import { useAppStore } from './store/appStore';
import { useRouteSync } from './hooks/useRouteSync';
import {
  adminSekmesiMi, crmSekmesiMi, lojistikSekmesiMi, muhasebeDurumunuKimliktenBul, muhasebeKimliginiDurumdanBul,
  raporSekmesiMi, satinAlmaSekmesiMi, yoldanSekme,
} from './lib/altSekmeler';
import { useLocation, useNavigate } from 'react-router-dom';
import { isAllowed } from './lib/rbac';
import { useKonumYayini } from './hooks/useKonumYayini';
import { birlesikAraclar } from './utils/filo';
import { publicPageKey, type PublicPageKey } from './lib/publicPaths';
import { MAGAZA_PANEL_BAGLAN_YOLU } from './lib/magazaPanelBaglan';
import { MAGAZA_BAYI_BAGLAN_YOLU } from './lib/magazaPanelBaglan';
import { TOP_LEVEL_TABS } from './lib/topLevelTabs';
import { hatayiBildir, baglamiAyarla } from './services/errorLogger';
import { parcaHatasiMi } from './lib/hataParcaDeseni';
import { altSekmeKimligi } from './lib/hataSekmesi';
import { CIKIS_BELIRTEC_SURE_SINIRI_MS, CIKIS_SURE_SINIRI_MS, cikisBelirteciAl, cikisIstegiGonder } from './lib/oturumCikisi';
import DisRolEkrani, { disRolMu, disRolEkraniGosterilir, veriSekmesi } from './components/DisRolEkrani';
import ProfilYuklenemediEkrani from './components/ProfilYuklenemediEkrani';
import { ROL_YENIDEN_DENEME_MS, profilHatasiSinifi, veriOturumuSec, type RolDurumu } from './lib/rolCozumu';

// --- Utility ---
function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// --- Types ---

// B2BPortal + SortHeader extracted to separate files
const B2BPortal = B2BPortalComponent;

// --- Error Handling ---

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  userId?: string;
}

// YY-1.1 (K3): fırlatılan iletide e-posta, ad ve sağlayıcı bilgisi (eski `authInfo`) YOK — ileti hata sınırından sunucuya gider.
// `error` anahtarı AYNEN kalır: üst `ErrorBoundary` `permission-denied`ı oradan okur.
export function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    operationType,
    path,
    userId: auth.currentUser?.uid,
  };
  console.error('Firestore Error:', errInfo.error, '|', errInfo.operationType, errInfo.path);
  throw new Error(JSON.stringify(errInfo));
}

// ... (rest of imports)

/** Zil belgesinin `hedef` alanı onay bildirimiyse talep kimliği, değilse `null`. */
function onayBildirimiTalebi(hedef: unknown): string | null {
  if (typeof hedef !== 'object' || hedef === null) return null;
  const { tur, talepId } = hedef as { tur?: unknown; talepId?: unknown };
  return tur === 'onay' && typeof talepId === 'string' && talepId !== '' ? talepId : null;
}

// Non-throwing version — use inside onSnapshot error callbacks to avoid unhandled rejections
// (The logFirestoreError function is now imported from ./utils/firebase)

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { hasError: boolean, errorInfo: string }> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorInfo: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorInfo: error.message };
  }
  // YY-1.1 (K4): üst sınırın çökmesi de sunucuya bildirilir (eskiden bu sınırda `componentDidCatch` yoktu).
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    hatayiBildir({ tur: 'react-sinir', ileti: error.message, yigin: error.stack, bilesenYigini: info.componentStack ?? undefined });
  }

  render() {
    if (this.state.hasError) {
      let displayMessage = "Bir hata oluştu. Lütfen sayfayı yenileyin.";
      try {
        const parsed = JSON.parse(this.state.errorInfo);
        if (parsed.error.includes('permission-denied')) {
          displayMessage = "Bu işlemi yapmak için yetkiniz bulunmuyor.";
        }
      } catch (e) { console.debug(e); }

      return (
        <div className="flex flex-col items-center justify-center min-h-screen bg-gray-50 p-4 text-center">
          <AlertCircle className="w-16 h-16 text-red-500 mb-4" />
          <h1 className="text-2xl font-bold text-gray-900 mb-2">Hata Oluştu</h1>
          <p className="text-gray-600 mb-6 max-w-md">{displayMessage}</p>
          <button
            onClick={() => window.location.reload()}
            className="apple-button-primary"
          >
            Yeniden Dene
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ── TabErrorBoundary: per-module crash isolation (Red-team Fix 1) ────────────
export class TabErrorBoundary extends React.Component<
  { children: React.ReactNode; tabName: string; resetKey: string; lang?: string },
  { hasError: boolean; errorMsg: string }
> {
  constructor(props: { children: React.ReactNode; tabName: string; resetKey: string; lang?: string }) {
    super(props);
    this.state = { hasError: false, errorMsg: '' };
  }
  static getDerivedStateFromError(error: Error) { return { hasError: true, errorMsg: error.message }; }
  // Navigasyon değişince hata durumunu SIFIRLA (2026-08-30 canlı bulgu): tek
  // boundary tüm sekmeleri sardığından, bir modül çökünce diğer sekmeler de
  // o sekmenin adıyla "hayalet çökme" ekranı gösteriyordu (Satın Alma çöktü →
  // İK ve Hukuk da çökmüş SANILDI). Tetik `resetKey` (sekme id'si + sidebar'ın
  // sürdüğü alt-sekmeler) — yerelleştirilmiş tabName DEĞİL: etikete bağlamak
  // hem dil değişiminde niyetlenmemiş reset tetikliyordu hem de Muhasebe'nin
  // 29 alt sekmesi gibi modül-İÇİ geçişleri görmüyordu (2026-08-31 code-review:
  // Banka çökünce Kasa'ya geçiş de hata ekranında kalıyordu).
  componentDidUpdate(prevProps: { resetKey: string }) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, errorMsg: '' });
    }
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[TabErrorBoundary:${this.props.tabName}]`, error);
    hatayiBildir({ tur: 'react-sinir', ileti: error.message, yigin: error.stack, bilesenYigini: info.componentStack ?? undefined });
    // Eksik parça (yayından sonra silinmiş eski `/assets/…`) burada KENDİLİĞİNDEN YENİLENMEZ (şartname yeni-sürüm-bildirimi S4,
    // 2026-10-17): eskiden 300 ms sonra sayfa kendiliğinden yenileniyordu — kullanıcının açık formu / taslağı uyarısız gidiyordu.
    // Artık yenilemeyi kullanıcı yapar: aşağıdaki «Sayfayı Yenile» düğmesi ve ekranın altındaki şerit («Bu sayfa için yenileme
    // gerekiyor» — Vite'ın `vite:preloadError` olayından, src/lib/yeniSurum.ts).
  }
  /** Eksik parça hatasında «Sayfayı Yenile»: hizmet çalışanı kaydı ve önbellekler temizlenir, sonra sayfa yenilenir
   *  (eskiden kendiliğinden yapılan kurtarma — artık yalnız kullanıcının tıklamasıyla). */
  private parcaHatasindanYenile() {
    const yenile = () => window.location.reload();
    const temizlik: Promise<unknown>[] = [];
    if ('serviceWorker' in navigator) {
      temizlik.push(navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister()))));
    }
    if (window.caches) temizlik.push(caches.keys().then(ks => Promise.all(ks.map(k => caches.delete(k)))));
    // Temizlik asılı kalsa da yenileme 1 sn'den fazla beklemez.
    void Promise.race([Promise.allSettled(temizlik), new Promise(r => setTimeout(r, 1000))]).then(yenile);
  }
  render() {
    if (this.state.hasError) {
      const isTR = this.props.lang !== 'en';
      const msg = this.state.errorMsg || '';
      const isChunkError = parcaHatasiMi(msg);
      return (
        <div className="apple-card p-10 flex flex-col items-center justify-center text-center gap-4 min-h-[280px]">
          <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center">
            <AlertCircle className="w-7 h-7 text-red-400" />
          </div>
          <div>
            <h3 className="font-bold text-gray-900 text-base mb-1">
              {isTR ? `${this.props.tabName} modülünde bir hata oluştu` : `Error in ${this.props.tabName} module`}
            </h3>
            <p className="text-sm text-gray-500 max-w-xs mx-auto">
              {isChunkError
                ? (isTR ? 'Yeni sürüm yüklendi. Sayfayı yenileyin (önbellek temizlenecek).' : 'A new version was deployed. Reload the page (cache will be cleared).')
                : (isTR ? 'Diğer modüller etkilenmedi. Yeniden yüklemek için butona tıklayın.' : 'Other modules are unaffected. Click below to reload.')}
            </p>
          </div>
          <button
            onClick={() => {
              if (isChunkError) this.parcaHatasindanYenile();
              else this.setState({ hasError: false, errorMsg: '' });
            }}
            className="apple-button-secondary px-6 py-2 text-sm font-semibold"
          >
            {isChunkError ? (isTR ? '↺ Sayfayı Yenile' : '↺ Reload Page') : (isTR ? '↺ Modülü Yenile' : '↺ Reload Module')}
          </button>
          {msg && <p className="text-[10px] text-gray-400 font-mono max-w-md break-all bg-gray-50 rounded-lg px-3 py-2">{msg}</p>}
        </div>
      );
    }
    return this.props.children;
  }
}

// ── Multi-currency helpers ──────────────────────────────────────────────────
/**
 * Returns the cost of an inventory item expressed in TRY.
 * Items now store their native currency in costCurrency (USD/EUR/TRY).
 * Backward-compatible: items without costCurrency are assumed TRY.
 */
// itemCostTRY src/utils/cost.ts'e taşındı (InventoryPage ile paylaşılıyor).

/**
 * Returns a specific price tier of an item expressed in TRY.
 * Items may store prices in USD/EUR (priceCurrency). Falls back to TRY if unset.
 */
// haversineDistance and optimizeRoute are imported from ./utils/logistics

const InventoryView = InventoryViewComponent;
// --- Unauthorized Access View ---
import UnauthorizedView from './components/UnauthorizedView';
import ReadOnlyBanner from './components/ReadOnlyBanner';
import { basHarf } from './utils/buyukHarf';
import { oc } from './i18n/ortak';
import { osc } from './i18n/onlineSiparis';
import { SATIN_ALMA_MENU } from './lib/satinAlmaMenu';
import { alisSiparisiSatiri, type AlisSiparisiSatiri } from './utils/satinAlma/alisSiparisiSatiri';
import { mfKaynaksizMi } from './lib/mfKaynagi';

// ── Eski hash yönlendirmesi GÖÇÜ — Router mount olmadan ÖNCE ─────────────────
// Path yönlendirmesine geçmeden önceki linkler/yer imleri `/#crm` biçimindeydi
// (eski `window.location.hash = activeTab` efekti; 2026-08-30'da söküldü).
// Göç BURADA, modül yüklenirken yapılmak ZORUNDA: efekt/initializer içinde
// yapılan önceki deneme, BrowserRouter URL'yi ondan önce okuduğu için
// useRouteSync'in mount efektince eziliyordu (pathToTab('/')='dashboard' →
// hash'ten okunan sekme kayboluyordu — 2026-08-31 code-review bulgusu).
// Landing çapaları (#fiyatlar vb.) sekme adı olmadığından dokunulmaz.
(() => {
  const h = window.location.hash.replace(/^#/, '').split('/')[0];
  if (!h || !TOP_LEVEL_TABS.has(h)) return;
  const yol = window.location.pathname === '/' ? `/${h}` : window.location.pathname;
  history.replaceState(null, '', yol + window.location.search);
})();

// ── /analytics GÖÇÜ (2026-09-04) — Router mount'tan ÖNCE ─────────────────────
// "Analitik" ust sekmesi kaldirilip Raporlar'in ALT SEKMESI yapildi (kullanici:
// "Analitik ile raporlari birlestir, raporlar kalsin, analitik i kaldir").
// Eski yer imleri ve dis linkler `/analytics` biçimindeydi; yonlendirilmezse
// bilinmeyen yol olarak dashboard'a duserlerdi. YY-1.3: alt sekme artik adreste —
// dogrudan `/reports/analitik`e (sorgu korunur); AppContent alt sekmeyi adresten okur.
(() => {
  if (window.location.pathname !== '/analytics') return;
  history.replaceState(null, '', '/reports/analitik' + window.location.search);
})();

// ── Back to Top — sol altta, sayfa kaydırılınca görünür ───────────────────────
const BackToTopButton: React.FC = () => {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const onScroll = () => setVisible(window.scrollY > 400);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  if (!visible) return null;
  return (
    <button
      onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
      aria-label="Başa dön"
      className="fixed bottom-6 left-6 z-[200] w-11 h-11 rounded-full bg-white/90 backdrop-blur border border-gray-200 shadow-lg flex items-center justify-center text-gray-600 hover:text-brand hover:border-brand/30 hover:shadow-xl transition-all"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </button>
  );
};


// Kur Değerleme sayısal girişi — modül seviyesinde (render içinde tanımlanırsa
// her tuşta yeniden mount olur ve focus kaybolur).
const FxInput = ({ value, onChange, w = 'w-28' }: { value: number; onChange: (v: number) => void; w?: string }) => (
  <input type="number" step="0.01" value={value || ''} onChange={e => onChange(Number(e.target.value) || 0)}
    placeholder="0" className={`${w} px-2 py-1 text-xs text-right bg-gray-50 border border-gray-200 rounded-lg outline-none focus:border-brand tabular-nums`} />
);

// KUR YEDEGI KALDIRILDI (2026-08-26).
//
// Burada `const FX_FALLBACK = { USD: 38, EUR: 41 }` duruyordu: canli kur
// gelmedigi her an TL tutarlar 2024'ten kalma SABIT bir kurla bolunuyor, sonuc
// da guncel kurmus gibi $/€ ile basiliyordu. Bir onceki yedek (`|| 1`) ham TL'yi
// dolar diye gosteriyordu; bu yedek ise sessizce YANLIS ama makul gorunen bir
// rakam uretiyordu — ikincisi daha tehlikelidir, cunku fark edilmez.
//
// CLAUDE.md: guvenilir hesaplanamayan rakam yerine yaniltici bir sayi degil '—'
// goster. Cevirinin tek dogru yeri `src/utils/currency.ts` (`kurCevir`): kur
// yoksa null doner, cagiran da '—' basar.

// Modül seviyesinde (render-içi tanım yerine) — her render'da yeni identity/remount engeli.
function DeltaBadge({ delta }: { delta: number | null | undefined }) {
  if (delta == null || isNaN(delta)) return null;
  const up = delta >= 0;
  return (
    <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-full ${up ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-500'}`}>
      {up ? '▲' : '▼'} {Math.abs(delta).toFixed(1)}%
    </span>
  );
}

// KpiCurrencyToggle src/components/KpiCurrencyToggle.tsx'e tasindi (sayfa
// ayrimlarinda paylasiliyor).

// Davet kodunu, herhangi bir yonlendirme/render olmadan ONCE yakala:
// Google girisi sayfadan ayrilip geri donuyor ve `?invite=` parametresi o turda
// kayboluyor. Modul yuklenirken calismasi icin bilerek bilesen disinda.
captureInviteFromUrl();

// ── Herkese açık kayıt kapalı (2026-10-17, şartname «kayıt kapanışı» A1 / A2) ─────────────────────────────────────────────
/** Giriş ekranının kalıcı notu: hesap açmanın tek yolu yönetici (Yönetim → Kullanıcılar → «Kullanıcı Ekle (manuel)» ya da davet). */
const HESAP_ACMA_NOTU = { tr: 'Hesabınızı CETPA yöneticiniz açar.', en: 'Your CETPA administrator creates your account.' } as const;
/** CETPA'da `users` kaydı olmayan hesapla giriş denendi (A2 c). Sunucunun aynı durumdaki reddi (server.ts `KAYIT_YOK_YANITI`)
 *  aynı cümleyi taşır. */
const KAYITSIZ_HESAP_ILETISI = {
  tr: `Bu hesap için CETPA'da kullanıcı kaydı yok. ${HESAP_ACMA_NOTU.tr}`,
  en: `There is no CETPA user record for this account. ${HESAP_ACMA_NOTU.en}`,
} as const;
/**
 * Bekleyen davetle gelen kişinin YENİ kimlik hesabı Firebase'de açılamadı (`auth/admin-restricted-operation` — konsolda «Oluşturmayı
 * etkinleştir» kapalı, A5). Davet kabulü oturum ister: hesap açılamayınca davet akışı kapanır — genel «kayıt yok» iletisi yerine
 * davetliye yolu söylenir (şartname «kayıt kapanışı ve kuruş» İ1-a, 2026-10-17). Yöneticinin yolu: Yönetim → Kullanıcılar →
 * «Kullanıcı Ekle (manuel)» (sunucu hesabı açar). Not: A5 ÖNERİLMEZ (kod kapısı yeterli); açılırsa davet yerine bu yol.
 * İleti bölümü Yönetim ekranındaki GERÇEK başlığıyla anar (AdminPage.tsx «Kullanıcı Ekle (manuel)» / "Add User (manual)"; inceleme 2
 * İ2-b: şartnamenin İ1-a metnindeki bölüm adı Yönetim ekranında YOKTU). Çit: davetPostasi.test.ts İ1-d.
 */
const DAVETLI_HESAP_ACILAMADI_ILETISI = {
  tr: 'Davetiniz kabul edilemedi: bu kurulumda yeni hesabı yalnız CETPA yöneticiniz açabilir. Yöneticinizden sizin için «Kullanıcı Ekle (manuel)» ile hesap açmasını isteyin.',
  en: 'Your invitation could not be accepted: in this installation only your CETPA administrator can create new accounts. Ask your administrator to create an account for you with "Add User (manual)".',
} as const;
/** `auth/admin-restricted-operation` iletisi: bekleyen davet varsa davetliye özel ileti, yoksa kayıtsız hesap iletisi (İ1-a). */
function kisitliIslemIletisi(dil: Language): string {
  const ileti = getPendingInvite() ? DAVETLI_HESAP_ACILAMADI_ILETISI : KAYITSIZ_HESAP_ILETISI;
  return dil === 'tr' ? ileti.tr : ileti.en;
}
/** «Bu girişte açıldı» sayılmak için hesabın açılış anının şimdiye en çok bu kadar uzak olması gerekir (saat farkı payı dâhil). */
const YENI_HESAP_PENCERESI_MS = 10 * 60_000;
/**
 * Firebase kimlik hesabı BU girişte mi açıldı? Yalnız `true` ise kayıtsız hesap silinir (A2 c: «yeni olduğu kesin bilinmiyorsa
 * SİLİNMEZ, yalnız oturum kapanır»). Ölçüt: hesabın açılış anı ile son giriş anı AYNI (Firebase ikisini ilk girişte birlikte yazar;
 * sonraki her giriş son girişi ilerletir) VE açılış şimdiye yakın — saklı oturumla yeniden açılan, bir daha hiç girilmemiş ESKİ hesap
 * «yeni» sayılmaz. Biri okunamazsa `false`. `getAdditionalUserInfo(...).isNewUser` kullanılmadı: oturum dinleyicisi giriş sonucunu
 * (UserCredential) görmez, yönlendirmeli girişte sonuç başka bir turda gelir.
 */
function hesapBuGiristeAcildi(u: Pick<User, 'metadata'>, simdi: number): boolean {
  const acilis = Date.parse(u.metadata?.creationTime ?? '');
  const sonGiris = Date.parse(u.metadata?.lastSignInTime ?? '');
  if (!Number.isFinite(acilis) || !Number.isFinite(sonGiris) || acilis !== sonGiris) return false;
  return Math.abs(simdi - acilis) <= YENI_HESAP_PENCERESI_MS;
}

export default function App() {
  // «Yeni sürüm yayında» şeridi hata sınırının DIŞINDA: her sayfada (giriş ekranı, dış rol sayfası dâhil) aynı şerit, uygulama
  // içeriği çökse de kalır (şartname yeni-sürüm-bildirimi S3; src/components/YeniSurumSeridi.tsx).
  return (
    <>
      <ErrorBoundary>
        <ToastProvider>
          <AppContent />
          <GlobalConfirm />
        </ToastProvider>
      </ErrorBoundary>
      <YeniSurumSeridi />
    </>
  );
}

function AppContent() {
  const [currentLanguage, setCurrentLanguage] = useState<Language>('tr');
  const [darkMode, setDarkMode] = useState(false); // synced from userPrefs/{uid} on login
  const darkModeFromServerRef = React.useRef(false); // listener'dan gelen değeri işaretler (echo-write engeli)
  // GÜNCEL darkMode'u ref'te tut (2026-08-24 React denetimi). userPrefs
  // dinleyicisinin bağımlılık dizisi darkMode'u İÇERMİYOR, dolayısıyla oradaki
  // closure mount anındaki değerde (false) donuyordu. Karşılaştırma bayat
  // değere göre yapılınca echo-koruma bayrağı yanlışlıkla açık kalıyor ve
  // kullanıcının BİR SONRAKİ tercih değişikliği sunucuya hiç yazılmıyordu —
  // tema kalıcı olmuyordu. Ref her zaman güncel olduğu için karşılaştırma doğru.
  const darkModeRef = React.useRef(darkMode);

  // Onay diyalogunun "Vazgeç/Cancel" metni React ağacının dışındaki bir modülde
  // (lib/confirm.ts) üretiliyor — dili oraya bildirmezsek İngilizce kullanan
  // kullanıcı Türkçe düğme görür.
  useEffect(() => { setConfirmLanguage(currentLanguage === 'tr' ? 'tr' : 'en'); }, [currentLanguage]);
  // Oturum dinleyicisi bir kez kurulur (bağımlılığı yok): giriş ekranına yazdığı iletinin dili GÜNCEL dilden okunur.
  const dilRef = useRef<Language>(currentLanguage);
  useEffect(() => { dilRef.current = currentLanguage; }, [currentLanguage]);

  // ── Zustand store sync ────────────────────────────────────────────────────
  const { setExchangeRates: storeSetRates,
          setUser: storeSetUser, setUserRole: storeSetRole, setCompanyId: storeSetCompanyId,
          companyId: storeCompanyId } = useAppStore();

  // ── Phase 25: Online / offline indicator ──────────────────────────────────
  const [isOnline, setIsOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const handleOnline  = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online',  handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online',  handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Phase 514: live clock
  useEffect(() => {
    const t = setInterval(() => setDashClock(new Date()), 1000);
    return () => clearInterval(t);
  }, []);  

  React.useEffect(() => {
    const html = document.documentElement;
    darkModeRef.current = darkMode;          // ref'i güncel tut (bkz. tanımı)
    if (darkMode) { html.classList.add('dark'); } else { html.classList.remove('dark'); }
    // Listener'dan gelen değer için Firestore'a echo-yazma yapma (yarış/loop engeli).
    if (darkModeFromServerRef.current) { darkModeFromServerRef.current = false; return; }
    const uid = auth.currentUser?.uid;
    if (uid) setDoc(doc(db, 'userPrefs', uid), { darkMode }, { merge: true }).catch(() => {});
  }, [darkMode]);
  // Yazdırma süresince `dark` sınıfı kalkar (gerekçe: utils/yazdirmadaAcikTema); `afterprint` güncel temayı ref'ten okur.
  useEffect(() => yazdirmadaAcikTema(() => darkModeRef.current), []);
  const toast = useToast();
  const currentT = translations[currentLanguage];
  const dashT = currentLanguage === 'en' ? {
    greeting: 'Hello', subtitle: 'Cetpa Sales & Logistics — Overview',
    total_orders: 'Total Orders', pending: 'pending', active_leads: 'Active Leads', total: 'total',
    inventory_label: 'Inventory', low_stock: 'low stock', total_revenue: 'Total Revenue', all_time: 'all time',
    quick_access: 'Quick Access', new_lead: 'New Lead', new_order: 'New Order',
    logistics: 'Logistics', reports: 'Reports', delayed: 'Overdue',
    recent_orders: 'Recent Orders', see_all: 'All →', no_orders: 'No orders yet',
    low_stock_alert: 'Low Stock Alert', inventory_link: 'Inventory →', units: 'units',
    all_in_stock: 'All products in stock', lead_summary: 'Lead Pipeline Summary',
    lead_labels: { New: 'New', Contacted: 'Contacted', Qualified: 'Qualified', Proposal: 'Proposal', Negotiation: 'Negotiation', 'Closed Won': 'Won' },
  } : {
    greeting: 'Merhaba', subtitle: 'Cetpa Satış & Lojistik — Genel Özet',
    total_orders: 'Toplam Sipariş', pending: 'bekliyor', active_leads: 'Aktif Müşteri Adayı', total: 'toplam',
    inventory_label: 'Envanter', low_stock: 'düşük stok', total_revenue: 'Toplam Gelir', all_time: 'tüm zamanlar',
    quick_access: 'Hızlı Erişim', new_lead: 'Yeni Müşteri Adayı', new_order: 'Yeni Sipariş',
    logistics: 'Lojistik', reports: 'Raporlar', delayed: 'Geciken Öd.',
    recent_orders: 'Son Siparişler', see_all: 'Tümü →', no_orders: 'Henüz sipariş yok',
    low_stock_alert: 'Düşük Stok Uyarısı', inventory_link: 'Envanter →', units: 'adet',
    all_in_stock: 'Tüm ürünler yeterli stokta', lead_summary: 'Müşteri Adayı Hattı Özeti',
    lead_labels: { New: 'Yeni', Contacted: 'İletişimde', Qualified: 'Nitelikli', Proposal: 'Teklif', Negotiation: 'Müzakere', 'Closed Won': 'Kazanıldı' },
  };
  const [user, setUser] = useState<User | null>(null);
  const [isGuestMode, setIsGuestMode] = useState(false);
  const [emailLogin, setEmailLogin] = useState({ email: '', password: '' });
  const [isEmailLoginLoading, setIsEmailLoginLoading] = useState(false);
  // Herkese açık kayıt YOK (2026-10-17, şartname «kayıt kapanışı» A1): hesabı CETPA yöneticisi açar (Yönetim → Kullanıcılar →
  // «Kullanıcı Ekle (manuel)» ya da davet). Giriş ekranında yalnız e-posta + şifreyle giriş, Google ile giriş ve şifre sıfırlama var.
  const [authMode, setAuthMode] = useState<'signin'|'reset'>('signin');
  const [resetSent, setResetSent] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  // 2FA: kullanıcının 2FA'sı açık ama bu oturum doğrulanmamışsa challenge sürülür.
  const [mfaChallenge, setMfaChallenge] = useState(false);
  const [showMfaSettings, setShowMfaSettings] = useState(false);
  // Başlangıç değeri `Sales` (tip ve tüketiciler DEĞİŞMEDİ). Bu değer ROL DEĞİLDİR: rol yalnız `rolDurumu === 'cozuldu'` iken
  // gerçektir — kabuk ve veri kapısı (`veriOturumu`) onu başka durumda KULLANMAZ (şartname «kayıt kapanışı ve kuruş» R1, 2026-10-17;
  // eskiden profil okunamayınca bu varsayılan kalıyor, arayüzün tamamı Satış rolüyle çiziliyordu). ÇIKIŞTA (`handleLogout` + oturum
  // dinleyicisinin `!u` dalı) ve her açılış turunun başında rol bu başlangıç değerine döner: önceki oturumun rolü TAŞINMAZ.
  const [userRole, setUserRole] = useState<UserRole>(UserRole.Sales);
  // Rolün çözüm durumu (R1; anlamları `lib/rolCozumu.ts`). Oturum varken `'cozuldu'` olmadan uygulama kabuğu ÇİZİLMEZ (aşağıda
  // Render: yükleniyor görünümü / iki adımlı doğrulama penceresi / «Profiliniz yüklenemedi.») ve veri BAŞLAMAZ (`veriOturumu`).
  const [rolDurumu, setRolDurumu] = useState<RolDurumu>('bekliyor');
  // «Yeniden dene» çözümü sürüyor mu (R2″): sürerken düğme pasif; ikinci tıklama ikinci çözüm başlatmaz (ref aynı bilginin eşzamanlı kopyası).
  const [rolCozumSuruyor, setRolCozumSuruyor] = useState(false);
  const rolCozumSuruyorRef = useRef(false);
  // Çıkış sürüyor mu (inceleme 2 İ2-a, 2026-10-17): `handleLogout` sunucu çıkışını beklerken (en çok 5 sn) oturum hâlâ açıktır;
  // o arada başlayan «Yeniden dene» yeni bir tur alıp çıkışın bayatlattığı turu geçer ve Yönetici kabuğunu açıyordu (dinleyiciler
  // başlıyordu). Bayrak `handleLogout`ta kurulur, sonunda (hata verse de) sıfırlanır; «Yeniden dene» girişinde denetlenir. Görüntü
  // durumu DEĞİLDİR: düğmeyi `ProfilYuklenemediEkrani`nın kendi `cikiyor`u pasifleştirir (`rolCozumSuruyor` «Deneniyor…» basardı).
  const cikisSuruyorRef = useRef(false);
  // Açılış TURU numarası (R2″): her tur (dinleyici turu, «Yeniden dene») bir numara alır; `!u` turu ve çıkış numarayı artırır. Kullanıcı,
  // rol, rol durumu ve kiracı kimliği yalnız tur GÜNCELKEN (ve `auth.currentUser` aynı hesapken) yazılır; bayat tur sessizce biter.
  const acilisTuruRef = useRef(0);
  // Bekleyen kendiliğinden yeniden deneme (R2): `!u` turu ve çıkış onu iptal eder (bekleme `false` ile çözülür, tur biter).
  const yenidenDenemeRef = useRef<{ iptal: () => void } | null>(null);
  // Oturum dinleyicisinin çözümünü «Yeniden dene»ye açar (dinleyici efekti kurar; düğme çağırır).
  const profiliYenidenCozRef = useRef<((u: User) => void) | null>(null);
  // Kullanıcının users/{uid} kaydında role alanı boşsa eskiden sessizce
  // 'Sales'e düşülüyordu — kullanıcı gerçek rolünün ne olduğunu hiç fark
  // etmeden en kısıtlı role ile geziniyordu (2026-08-17 kullanıcı bildirimi:
  // "role boşsa çalışmasın"). Artık sessiz düşme YOK — bu bayrak true olunca
  // normal uygulama render edilmez, açık bir uyarı ekranı gösterilir.
  const [roleMissing, setRoleMissing] = useState(false);
  // Davet uygulanamadiysa "rol atanmamis" ekraninda GERCEK sebebi goster.
  const [inviteError, setInviteError] = useState<string | null>(null);

  // ── Dış rol (B2B / Bayi) kapısı — şartname dış-rol-kapanışı D5 (2026-10-11) ─────────────────────────────────────────
  // Dış rol ERP kabuğunu GÖRMEZ (aşağıda Render: tek sayfa `DisRolEkrani`) ve ERP verisi İSTEMEZ: veri dinleyicileri, akış
  // bağlantısı, rapor özeti ve Mikro yeniden deneme zamanlayıcısı bu bayrakla başlamaz. Üyelik TEK yerden sorulur
  // (`disRolMu` → rbac.ts `EXTERNAL_ROLES`); yeni dış rol koşulu rol adıyla YAZILMAZ. Ana veri efektindeki eski
  // `UserRole.Dealer` sipariş sorgusu dalı artık ulaşılmaz (ölü yüzey — B2BPortal'daki dallarla birlikte Faz 4 listesinde).
  // YENİ VERİ EFEKTİ YAZARKEN: oturumu veri kapısından al ve yanına `|| disRol` ekle (ör. `if (!veriOturumu || disRol) return;`,
  // aşağıda `veriOturumu`) ve bağımlılık dizisine ikisini yaz. Unutulursa `DisRolEkrani.uygulama.test.tsx` kırmızıya döner (dış rolde izin dışı istek / dinleyici).
  const disRol = disRolMu(userRole);
  // ── Veri kapısı (R1′): `user`'a bakan HER veri kapısı oturumu BURADAN alır — kapı efekt efekt yazılmaz. Rol çözülmeden
  // (`rolDurumu !== 'cozuldu'`) ve belgede rol yokken (`roleMissing`) `null`: dinleyici, akış bağlantısı, rapor özeti, Mikro
  // zamanlayıcısı başlamaz; sorgu Satış biçimiyle (`assignedTo` süzgeci) kurulmaz. YENİ VERİ EFEKTİ: `if (!veriOturumu || disRol)`.
  const veriOturumu = veriOturumuSec(user, rolDurumu, roleMissing);
  // ── Rol Simülatörü (Yönetim → Kullanıcılar) — 2026-10-17, iç rol şartnamesi § 8 «Bilinen sınır»ın kalıcı çözümü ──────────
  // Seçilen rol İKİ kaynağa birden yazılır (`simulatorRolunuAyarla`): bu bileşenin yerel rolü (prop'tan okuyan kapılar: B2BPortal,
  // cari arama kutuları, sekme tablosu) VE küresel depo (depodan okuyan kapılar: ajan panelleri, LUCA, SKU, e-Belge, Mikro düğmeleri
  // ve kuyruk kartı, `mikroEvrak` / `ebelgeIndir` servis süzgeçleri). Eskiden yalnız yerel rol değişiyordu: aynı ekranda iki rol vardı.
  // Simülasyon YALNIZ ARAYÜZDÜR — arka plan işi ondan ETKİLENMEZ: Mikro yeniden deneme zamanlayıcısı oturumun GERÇEK rolüyle koşar
  // (`kuyrukRolu`; sunucu da gerçek role bakar). Simüle rolle koşsaydı gerçek rolün gönderebildiği işler simülasyon boyunca bekler,
  // dış rol seçilince zamanlayıcı hiç kurulmazdı (eskiden yerel rolü okuduğu için tam böyleydi). Gerçek rol simülasyonun İLK adımında
  // açılış TURUYLA (`acilisTuruRef`) birlikte saklanır: çıkış, oturum değişimi ve her yeni açılış turu numarayı artırır, kayıt
  // kendiliğinden geçersizleşir; gerçek role dönülünce simülasyon biter. Açılış rol ataması, `rolDurumu` ve `veriOturumu` akışı bu
  // ayarlayıcıdan GEÇMEZ (yalnız turu okur). Simülatör yalnız Yönetim sekmesinde (yalnız Yönetici) çizilir: Yönetici dışı rol seçilince
  // sekme kapısı panoya yönlendirir; simülasyondan çıkış sayfa yenileme ya da çıkıştır (ikisi de iki kaynağı birlikte sıfırlar).
  // Çit + davranış: components/RolSimulatoru.uygulama.test.tsx.
  const [simulasyon, setSimulasyon] = useState<{ tur: number; gercekRol: UserRole } | null>(null);
  const gercekRolKaydi = simulasyon !== null && simulasyon.tur === acilisTuruRef.current ? simulasyon.gercekRol : null;
  const kuyrukRolu = gercekRolKaydi ?? userRole;
  const simulatorRolunuAyarla = (r: UserRole) => {
    const gercekRol = gercekRolKaydi ?? userRole;
    setSimulasyon(r === gercekRol ? null : { tur: acilisTuruRef.current, gercekRol });
    setUserRole(r);
    storeSetRole(r);
  };

  // Permission helpers
  const canAccess = (tab: string) => {
    if (disRol) return false; // dış rol: tabloda olsun olmasın HİÇBİR sekme
    const perms = TAB_PERMISSIONS[tab];
    if (!perms) return true; // unknown tabs: default allow
    return perms.full.includes(userRole) || perms.readonly.includes(userRole);
  };
  const hasFullAccess = (tab: string) => {
    if (disRol) return false; // göremediği sekmede tam yetkisi de olamaz (kayıtsız sekme dalı dış role açılmasın)
    const perms = TAB_PERMISSIONS[tab];
    if (!perms) return true;
    return perms.full.includes(userRole);
  };

  const [isAuthReady, setIsAuthReady] = useState(false);
  // YY-1.3: açılış adresi (üst + alt sekme). Alt sekme durumlarının İLK değeri adresten okunur → rol çözüldüğü anda alt sekme de
  // doğrudur; `/lojistik/depo` açılışta `sevkiyat`a düşüp adresi silmez. Kanca (`useRouteSync`) alt sekme durumlarından SONRA çağrılır.
  const [ilkSekmeCifti] = useState(() => yoldanSekme(window.location.pathname));
  const [activeTab, setActiveTab] = useState(() => {
    // Prefer URL path (React Router), fall back to legacy hash
    const path = window.location.pathname.replace(/^\//, '').split('/')[0];
    const hash = window.location.hash.replace('#', '');
    return path || hash || 'dashboard';
  });
  // SEKME kapılı veri dinleyicilerine giden sekme (`useSekmeVerileri`, stok sayım oturumu): oturum yokken, rol çözülmeden ve dış
  // rolde BOŞ. Bu dinleyicilerin kendi oturum koşulu yok; `activeTab` doğrudan verilseydi rol okunmadan ÖNCE abone olurlardı.
  // Oturum veri kapısından (`veriOturumu`) gelir: kullanıcı açılış turunun başında yazılır, rol çözülmeden sekme açılmaz (R1′).
  const veriSekme = veriSekmesi({ oturumVar: !!veriOturumu, rol: userRole, sekme: activeTab });
  // URL ↔ activeTab bidirectional sync (React Router): `useRouteSync` alt sekme durumlarının bildiriminden SONRA çağrılır (aşağıda).
  const konum = useLocation();
  // İLK yol — useRouteSync '/dashboard'ı anında '/'a çevirdiği için (tabToPath)
  // landing kapısı güncel pathname'e bakamaz; mount anındaki yol saklanır.
  // ⚠ Bu hook BURADA olmak zorunda: koşullu return'lerden (trackOrderId,
  // isAuthReady) sonra çağrılınca React #310 (hook sırası) ile TÜM uygulama
  // ErrorBoundary'ye düştü (2026-08-30 canlı hata — 10 dk içinde geri alındı).
  // Eski `/#sekme` biçimi modül yüklenirken path'e göçürüldü (dosya başındaki
  // IIFE) — burada yalnız pathname okumak yeterli.
  const [ilkYol] = useState(() => window.location.pathname);
  // Mağaza paneli «ERP ile bağlan» onay sayfası (§ 5.3): sekme DEĞİLDİR; bu yolda pazarlama sayfası çizilmez (oturumsuz
  // kullanıcı doğrudan giriş sayfasına düşer), oturumlu kullanıcı onay sayfasını görür. `ilkYol`dan türer (kanca değil).
  const baglanSayfasi = ilkYol === MAGAZA_PANEL_BAGLAN_YOLU;
  // Müşteri / bayi ekranı onay sayfası (H16): aynı kural — oturumsuz kullanıcı giriş sayfasına düşer; oturumlu kullanıcı (dış rol dâhil)
  // onay sayfasını görür. Kapı rol bloğundan SONRA, dış rol dalından ÖNCE (aşağıda).
  const bayiBaglanSayfasi = ilkYol === MAGAZA_BAYI_BAGLAN_YOLU;
  // <html lang> dil secimini izlesin: EN icerik acikken lang="tr" kalirsa
  // ekran okuyucu Ingilizceyi Turkce fonetikle okur (WCAG 3.1.1, a11y teshisi).
  useEffect(() => { document.documentElement.lang = currentLanguage; }, [currentLanguage]);
  // Araç konum yayını — UYGULAMA AÇIKKEN sürer, Canlı Sevkiyat sekmesine
  // bağlı değildir (2026-08-28 kullanıcı düzeltmesi). Panel yalnız aracı
  // seçip localStorage bayrağını yazar; yayın burada yaşar.
  useKonumYayini({
    aktif: !!veriOturumu && isAllowed(userRole, 'vehiclePositions', 'write'),   // rol çözülmeden yayın başlamaz (R1′)
    kullaniciUid: veriOturumu?.uid,
    plakaBul: id => vehicles.find(v => v.id === id)?.plate
      ?? warehouses.find(w => `wh-${w.id}` === id)?.name ?? '',
  });
  const gezin = useNavigate();

  const adrestenAlt = <T extends string>(ust: string, gecerliMi: (s: unknown) => s is T, varsayilan: T): T =>
    ilkSekmeCifti.ust === ust && gecerliMi(ilkSekmeCifti.alt) ? ilkSekmeCifti.alt : varsayilan;
  const [lojistikTab, setLojistikTab] = useState<string>(() => adrestenAlt('lojistik', lojistikSekmesiMi, 'sevkiyat'));
  const [crmTab, setCrmTab] = useState<string>(() => adrestenAlt('crm', crmSekmesiMi, 'leads'));
  // Rapor kartından Müşteriler'e inerken ada filtre taşı (2026-08-31).
  const [raporMusteriAra, setRaporMusteriAra] = useState('');
  const [adminTab, setAdminTab] = useState<'overview'|'users'|'access'|'auditlog'|'system'|'company'|'evrak'|'tenants'>(() => adrestenAlt('admin', adminSekmesiMi, 'overview'));
  const [isSuperAdmin, setIsSuperAdmin] = useState(false);
  // K4: süper yönetici bilgisinin BİLİNİP bilinmediği (istek başarıyla dönünce true). `isSuperAdmin` `false` ile başlar ve hata yutulur:
  // «bilinmiyor» ile «değil» ayrılmazsa `/admin/tenants` açılışta yanlışlıkla düşerdi.
  const [superAdminBilindi, setSuperAdminBilindi] = useState(false);
  // YY-1.3: adresten (`/muhasebe/<menü kimliği>`) okunan Muhasebe durumu; rapor kimliklerinde iç sekme varsayılan kalır.
  type MuhasebeRaporDurumu = 'genel'|'sabit-kiymet'|'maliyet'|'ap'|'butce'|'nakit-akis'|'banka'|'ar-aging'|'finansal-oranlar'|'pnl'|'kasa'|'bilanco'|'mutabakat'|'masraf'|'babs'|'kdv'|'cari'|'fatura-takip'|'fiyat-kural'|'butce-gercek'|'oto-fatura'|'gelir-tanima'|'kdv-mutabakat'|'gelir-gider-butce'|'varyans-analiz'|'kur-degerleme'|'tekrar-fatura'|'sirket-arasi';
  const ilkMuhasebe = ilkSekmeCifti.ust === 'muhasebe' ? muhasebeDurumunuKimliktenBul(ilkSekmeCifti.alt) : null;
  const [muhasebeTab, setMuhasebeTab] = useState<MuhasebeRaporDurumu>(() => (ilkMuhasebe?.muhasebeTab ?? 'genel') as MuhasebeRaporDurumu);
  // Birleşik Muhasebe menüsü (2026-07-21): AccountingModule'ün hangi iç sekmesinde
  // olduğu App seviyesinde tutulur ki sidebar'dan doğrudan bir ERP sekmesi açılabilsin.
  const [muhasebeAccountingTab, setMuhasebeAccountingTab] = useState<string>(() => ilkMuhasebe?.muhasebeAccountingTab ?? 'faturalar');
  // Lifted from ReportsDashboard so sidebar can control it
  // 'analitik' 2026-09-04'te eklendi: ayri "Analitik" ust sekmesi Raporlar'in ALTINA
  // tasindi (kullanici: "Analitik ile raporlari birlestir, raporlar kalsin, analitik
  // kaldirilsin"). Iki ayri ust sekme ayni soruyu iki farkli yerde cevapliyordu.
  // /analytics goc: artik adrese (`/reports/analitik`) yazilir; ilk deger adresten okunur (YY-1.3).
  const [appReportsTab, setAppReportsTab] = useState<'genel'|'crm'|'envanter'|'lojistik'|'ik'|'urunler'|'analitik'>(() => adrestenAlt('reports', raporSekmesiMi, 'genel'));

  // ── Dashboard summary (30-day KPI deltas) ─────────────────────────────────
  const [summaryData, setSummaryData] = useState<{
    orders:    { count: number; prevCount: number; delta: number };
    revenue:   { total: number; prev: number; delta: number };
    leads:     { total: number; new30: number };
    inventory: { total: number; lowStock: number };
    delivered: number;
  } | null>(null);

  // Panel KPI özeti. Bağımlılık `user` ŞART: eskiden `[]` idi, yani istek uygulama
  // açılır açılmaz — Firebase oturum token'ı hazır olmadan — gidiyor ve 401 alıyordu.
  // Boş dizi yüzünden giriş tamamlandıktan sonra BİR DAHA denenmiyordu; hata da
  // yutulduğu için özet sessizce hiç yüklenmiyordu (konsolda 401 olarak görünür).
  useEffect(() => {
    if (!veriOturumu || disRol) return;
    authFetch('/api/reports/summary')
      .then(r => r.ok ? r.json() : null)
      .then((d: typeof summaryData) => { if (d) setSummaryData(d); })
      .catch(() => {});
  }, [veriOturumu, disRol]);

  // ── System health state ────────────────────────────────────────────────────
  const [healthData, setHealthData] = useState<{
    status: string; uptime: number; env: string;
    firebase: boolean; posta: boolean; whatsapp: boolean; iyzico: boolean;
    timestamp: string;
  } | null>(null);
  const fetchSystemHealth = useCallback(async () => {
    try {
      const hr = await fetch('/api/health');
      if (hr.ok) setHealthData(await hr.json() as typeof healthData);
    } catch { /* ignore — offline */ }
  }, []);

  useEffect(() => {
    if (adminTab === 'system') void fetchSystemHealth();
  }, [adminTab, fetchSystemHealth]);

  // Süper-admin (SaaS operatörü) mü? — kiracı yönetimi sekmesinin görünürlüğü için
  useEffect(() => {
    setSuperAdminBilindi(false);
    if (!user) { setIsSuperAdmin(false); return; }
    let cancelled = false;
    (async () => {
      try {
        const res = await authedFetch('/api/superadmin/me');
        if (res.ok && !cancelled) { const d = await res.json() as { isSuperAdmin?: boolean }; setIsSuperAdmin(!!d.isSuperAdmin); setSuperAdminBilindi(true); }
      } catch { /* ignore */ }
    })();
    return () => { cancelled = true; };
  }, [user]);
  const [firestoreUsers, setFirestoreUsers] = useState<Record<string, unknown>[]>([]);
  const [auditLogs, setAuditLogs] = useState<Record<string, unknown>[]>([]);

  // Firma logosu özelleştirmesi — settings/app.logoUrl'den yüklenir, header'da gösterilir

  const [isUploadingLogo, setIsUploadingLogo] = useState(false);


  // Notification preferences — must be top-level (not inside conditional IIFE) to respect Rules of Hooks

  const toggleNotifPref = (key: string) => {
    setNotifPrefs(prev => {
      const next = { ...prev, [key]: !prev[key] };
      const uid = auth.currentUser?.uid;
      if (uid) setDoc(doc(db, 'userPrefs', uid), { notifPrefs: next }, { merge: true }).catch(() => {});
      return next;
    });
  };
  // SEÇİCİ ŞART (2026-08-24 React denetimi): `useDataStore()` seçicisiz
  // çağrılırsa zustand TÜM store'a abone olur — 160 alanın herhangi biri
  // değişince bu kök bileşen ve altındaki tüm ağaç yeniden render olur.
  // Mikro import'u/SSE akışı sırasında saniyede onlarca `change` olayı gelir
  // (inventoryMovements, notifications…) ve kullanıcı o sırada form doldurup
  // tabloda gezinirken arayüz donuklaşır.
  //
  // useShallow ile yalnız AŞAĞIDA OKUNAN 56 alan izlenir; geri kalan 104
  // alanın değişimi artık render tetiklemez. Setter'lar sabit referans
  // olduğundan sığ karşılaştırmayı bozmaz; state dizileri güncellenince
  // kimlikleri değişir, yani gerçekten gerektiğinde render olur.
  const {
    leads,
    setLeads,
    orders,
    setOrders,
    shipments,
    setShipments,
    inventory,
    setInventory,
    appQuotations,
    setAppQuotations,
    warehouses,
    setWarehouses,
    vehicles,
    setVehicles,
    locationStocks,
    setLocationStocks,
    inventoryMovements,
    setInventoryMovements,
    consignments,
    setConsignments,
    stockDiscrepancies,
    setStockDiscrepancies,
    employees,
    setEmployees,
    payrolls,
    setPayrolls,
    commissionRules,
    setCommissionRules,
    suppliers,
    setSuppliers,
    userSubscription,
    setUserSubscription,
    paymentHistory,
    setPaymentHistory,
    notifications,
    setNotifications,
    fxPos,
    setFxPos,
    companySettings,
    setCompanySettings,
    logoUrl,
    setLogoUrl,
    geminiApiKeySetting,
    setGeminiApiKeySetting,
    mikroSettings,
    setMikroSettings,
    lucaSettings,
    setLucaSettings,
    exchangeRates,
    setExchangeRates,
    branchNames,
    setBranchNames,
    notifPrefs,
    setNotifPrefs,
  } = useDataStore(useShallow(s => ({
    leads: s.leads,
    setLeads: s.setLeads,
    orders: s.orders,
    setOrders: s.setOrders,
    shipments: s.shipments,
    setShipments: s.setShipments,
    inventory: s.inventory,
    setInventory: s.setInventory,
    appQuotations: s.appQuotations,
    setAppQuotations: s.setAppQuotations,
    warehouses: s.warehouses,
    setWarehouses: s.setWarehouses,
    vehicles: s.vehicles,
    setVehicles: s.setVehicles,
    locationStocks: s.locationStocks,
    setLocationStocks: s.setLocationStocks,
    inventoryMovements: s.inventoryMovements,
    setInventoryMovements: s.setInventoryMovements,
    consignments: s.consignments,
    setConsignments: s.setConsignments,
    stockDiscrepancies: s.stockDiscrepancies,
    setStockDiscrepancies: s.setStockDiscrepancies,
    employees: s.employees,
    setEmployees: s.setEmployees,
    payrolls: s.payrolls,
    setPayrolls: s.setPayrolls,
    commissionRules: s.commissionRules,
    setCommissionRules: s.setCommissionRules,
    suppliers: s.suppliers,
    setSuppliers: s.setSuppliers,
    userSubscription: s.userSubscription,
    setUserSubscription: s.setUserSubscription,
    paymentHistory: s.paymentHistory,
    setPaymentHistory: s.setPaymentHistory,
    notifications: s.notifications,
    setNotifications: s.setNotifications,
    fxPos: s.fxPos,
    setFxPos: s.setFxPos,
    companySettings: s.companySettings,
    setCompanySettings: s.setCompanySettings,
    logoUrl: s.logoUrl,
    setLogoUrl: s.setLogoUrl,
    geminiApiKeySetting: s.geminiApiKeySetting,
    setGeminiApiKeySetting: s.setGeminiApiKeySetting,
    mikroSettings: s.mikroSettings,
    setMikroSettings: s.setMikroSettings,
    lucaSettings: s.lucaSettings,
    setLucaSettings: s.setLucaSettings,
    exchangeRates: s.exchangeRates,
    setExchangeRates: s.setExchangeRates,
    branchNames: s.branchNames,
    setBranchNames: s.setBranchNames,
    notifPrefs: s.notifPrefs,
    setNotifPrefs: s.setNotifPrefs,
  })));

  const [dateRange, setDateRange] = useState({
    startDate: format(subDays(new Date(), 30), 'yyyy-MM-dd'),
    endDate: format(new Date(), 'yyyy-MM-dd')
  });

  // eBA approval queue pending count (badge on nav tab)
  // Rol çözülmeden onay sayacı dinlenmez (R1′): kanca rolden başka bir şeye bakmaz, rol yerine `null` verilir.
  const pendingApprovalsCount = usePendingApprovalCount(veriOturumu ? userRole : null, veriOturumu?.email);

  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  // Masaüstü kenar menüsü: aktif grubun alt listesi OKLA kapatılıp açılabilsin (2026-09-18 kullanıcı bildirimi).
  // Alt liste yalnız "grup aktif mi"ye bağlıydı; okun kendi durumu yoktu, basınca hiçbir şey olmuyordu.
  // Yalnız kullanıcının KAPATTIĞI gruplar tutulur; başka gruba geçip dönünce liste yeniden açık gelir.
  const [kapaliMenuGruplari, setKapaliMenuGruplari] = useState<ReadonlySet<string>>(() => new Set());
  const [kpiCurrency, setKpiCurrency] = useState<'TRY'|'USD'|'EUR'>('TRY');
  // TRY seciliyken kur hic sorgulanmaz — davranis eskisiyle birebir ayni.
  // USD/EUR seciliyken kur yoksa uydurma yerine '—' doner (bkz. FX_FALLBACK notu).
  const fmtKpi = (v: number, fmt: 'full' | 'K' = 'full', decimals = 0): string =>
    kisaTutar(v, { fmt, ondalik: decimals, birim: kpiCurrency, rates: exchangeRates });

  // ── Commission Rules (for lead detail commission summary) ─────────────────
  interface CommissionRuleApp { id: string; tier: string; targetAmount: number; commissionRate: number; bonusRate: number; period: 'monthly' | 'quarterly'; }

  useEffect(() => {
    if (!veriOturumu || disRol || activeTab !== 'crm') return; // yalnızca CRM lead detayında kullanılır
    const unsub = onSnapshot(collection(db, 'commissionRules'), snap => {
      setCommissionRules(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as CommissionRuleApp))));
    });
    return () => unsub();
   
  }, [veriOturumu, activeTab, disRol]);

  // ── Phase 29: Supplier Directory ──────────────────────────────────────────

  const [purchasingSubTab, setPurchasingSubTab] = useState<'pos' | 'suppliers' | 'scorecard' | 'odeme-takvimi' | 'tedarikci-portal' | 'satin-butce' | 'tedarik-risk' | 'fiyat-karsilastirma'>(() => adrestenAlt('satin-alma', satinAlmaSekmesiMi, 'pos'));

  // ── URL ↔ sekme eşitlemesi (YY-1.3) ───────────────────────────────────────
  // Kanca TÜM alt sekme durumlarından SONRA çağrılır (kimlikleri okur). `kendiliginden()`: kullanıcı eylemi OLMAYAN her sekme
  // değişiminden hemen önce çağrılır → sıradaki adres yazımı `replace` olur (Geri tuzağı yok). Bugün bu etkiler: rol kapısı (aşağıda),
  // Admin → `tenants` düşüşü (aşağıda). Abonelik kapısı yalnız tıklamada çalışır (`handleTabClick`), kendiliğinden değişim yapmaz.
  const altSekmeKimligiDurumdan = ((): string => {
    switch (activeTab) {
      case 'lojistik': return lojistikTab;
      case 'crm': return crmTab;
      case 'admin': return adminTab;
      case 'satin-alma': return purchasingSubTab;
      case 'reports': return appReportsTab;
      case 'muhasebe': return muhasebeKimliginiDurumdanBul(muhasebeTab, muhasebeAccountingTab);
      default: return '';
    }
  })();
  const { kendiliginden } = useRouteSync({
    activeTab, setActiveTab,
    altSekme: {
      kimlik: altSekmeKimligiDurumdan,
      // Adres kaynaklı değişim (Geri / İleri / elle adres): kenar menü tıklamasının durum değişimleri + yan etkileri
      // (seçili aday ve sipariş boşaltılır, mobil menü kapanır). Üst sekme kancada ayrıca ayarlanır.
      uygula: (ust, alt) => {
        setSelectedLead(null); setSelectedOrder(null);
        setIsMobileMenuOpen(false);
        if (ust === 'lojistik') setLojistikTab(alt);
        else if (ust === 'crm') setCrmTab(alt);
        else if (ust === 'admin' && adminSekmesiMi(alt)) setAdminTab(alt);
        else if (ust === 'satin-alma' && satinAlmaSekmesiMi(alt)) setPurchasingSubTab(alt);
        else if (ust === 'reports' && raporSekmesiMi(alt)) setAppReportsTab(alt);
        else if (ust === 'muhasebe') {
          const d = muhasebeDurumunuKimliktenBul(alt);
          if (d) {
            setMuhasebeTab(d.muhasebeTab as MuhasebeRaporDurumu);
            if (d.muhasebeAccountingTab !== undefined) setMuhasebeAccountingTab(d.muhasebeAccountingTab);
          }
        }
      },
    },
  });

  // K4: Admin → Müşteri Yönetimi (`tenants`) yalnız süper yönetici içindir. Düşüş YALNIZ «bilindi ve süper yönetici değil» iken:
  // bilinmiyorken (istek sürüyor ya da hata verdi) durum ve adres KORUNUR (ekran sekme içeriğini çizmez; AdminPage kapısı).
  useEffect(() => {
    if (activeTab !== 'admin' || adminTab !== 'tenants' || !superAdminBilindi || isSuperAdmin) return;
    kendiliginden({ ust: 'admin', alt: 'overview' });
    setAdminTab('overview');
  }, [activeTab, adminTab, superAdminBilindi, isSuperAdmin, kendiliginden]);

  // YY-1.1 (K4): hata bildiriminin bağlamı. Alt sekme modül düzeyi tek kayda yazılır (`services/errorLogger`); hata sınırları ve küresel
  // yakalayıcılar oradan okur, sınırlara nitelik geçirilmez. DÜZEN etkisi: sınırın `componentDidCatch`i aynı işlemde koşsa bile bağlam
  // bildirim kurulmadan önce yerindedir. Rolsüz hesapta (`roleMissing`) bildirim gönderilmez (sunucu 403 `ROL_YOK` verirdi). Çıkışta temizlenir.
  useLayoutEffect(() => {
    baglamiAyarla({
      altSekme: altSekmeKimligi(activeTab, { lojistikTab, crmTab, adminTab, purchasingSubTab, appReportsTab, muhasebeTab, muhasebeAccountingTab }),
      rolsuz: roleMissing,
    });
  }, [activeTab, lojistikTab, crmTab, adminTab, purchasingSubTab, appReportsTab, muhasebeTab, muhasebeAccountingTab, roleMissing]);
  useLayoutEffect(() => () => baglamiAyarla({ altSekme: '', rolsuz: false }), []);
  const [addingSupplier, setAddingSupplier] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [newSupplier, setNewSupplier] = useState<Partial<Supplier>>({});

  useEffect(() => {
    if (!veriOturumu || disRol || !['satin-alma', 'muhasebe', 'lojistik'].includes(activeTab)) return;
    const unsub = onSnapshot(collection(db, 'suppliers'), snap => {
      setSuppliers(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() } as Supplier))));
    }, err => console.error('suppliers:', err));
    return () => unsub();
   
  }, [veriOturumu, activeTab, disRol]);

  const [vknLookupLoading, setVknLookupLoading] = useState(false);
  const [vknLookupMsg, setVknLookupMsg] = useState<{text: string; ok: boolean} | null>(null);

  const handleVknLookup = async () => {
    const vkn = (newSupplier.taxNo || '').trim();
    if (vkn.length < 10) {
      setVknLookupMsg({ text: currentLanguage === 'tr' ? 'VKN/TCKN 10 haneli olmalı.' : 'VKN/TCKN must be 10 digits.', ok: false });
      return;
    }
    setVknLookupLoading(true);
    setVknLookupMsg(null);
    try {
      const res = await authFetch(`/api/gib/vkn/${vkn}`);
      const json = await res.json();
      if (json.success && json.data) {
        const d = json.data;
        setNewSupplier(prev => ({
          ...prev,
          name: prev.name || d.unvan || '',
          company: d.unvan || prev.company || '',
          taxNo: d.vknTckn || vkn,
          taxOffice: d.vergiDairesi || prev.taxOffice || '',
          address: d.il ? (prev.address || d.il) : (prev.address || ''),
        }));
        setVknLookupMsg({ text: currentLanguage === 'tr' ? `✓ ${d.unvan} bulundu.` : `✓ Found: ${d.unvan}`, ok: true });
      } else if (json.notConfigured) {
        setVknLookupMsg({ text: currentLanguage === 'tr' ? 'GİB API anahtarı yapılandırılmamış. Lütfen sunucu ayarlarını kontrol edin.' : 'GİB API key not configured. Check server settings.', ok: false });
      } else {
        setVknLookupMsg({ text: json.error || (currentLanguage === 'tr' ? 'Kayıt bulunamadı.' : 'Record not found.'), ok: false });
      }
    } catch {
      setVknLookupMsg({ text: currentLanguage === 'tr' ? 'Sorgu başarısız. Sunucu çalışıyor mu?' : 'Query failed. Is the server running?', ok: false });
    } finally {
      setVknLookupLoading(false);
    }
  };

  const handleSaveSupplier = async () => {
    if (!newSupplier.name?.trim()) return;
    try {
      if (editingSupplier) {
        await updateDoc(doc(db, 'suppliers', editingSupplier.id), { ...newSupplier });
      } else {
        await addDoc(collection(db, 'suppliers'), { ...newSupplier, createdAt: serverTimestamp() });
      }
      setAddingSupplier(false); setEditingSupplier(null); setNewSupplier({}); setVknLookupMsg(null);
      toast(currentLanguage === 'tr' ? 'Tedarikçi kaydedildi ✓' : 'Supplier saved ✓', 'success');
    } catch (e) { console.error('[handleSaveSupplier]', e); toast(currentLanguage === 'tr' ? 'Tedarikçi kaydedilemedi.' : 'Failed to save supplier.', 'error'); }
  };

  const handleDeleteSupplier = async (id: string) => {
    const s = suppliers.find(x => x.id === id);
    if (!await confirmDelete(s?.name, currentLanguage === 'tr' ? 'tr' : 'en')) return;
    await deleteDoc(doc(db, 'suppliers', id));
  };

  // ── Phase 38: Recently Viewed trail ───────────────────────────────────────
  const [recentlyViewed, setRecentlyViewed] = useState<{ type: 'order' | 'lead' | 'product'; id: string; label: string; tab: string }[]>([]);
  const trackView = useCallback((item: { type: 'order' | 'lead' | 'product'; id: string; label: string; tab: string }) => {
    setRecentlyViewed(prev => {
      const next = [item, ...prev.filter(r => r.id !== item.id)].slice(0, 5);
      const uid = auth.currentUser?.uid;
      if (uid) setDoc(doc(db, 'userPrefs', uid), { recentlyViewed: next }, { merge: true }).catch(() => {});
      return next;
    });
  }, []);

  // ── Phase 27: Dashboard Quick Note ────────────────────────────────────────
  const [quickNote, setQuickNote] = useState<string>('');
  const quickNoteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handleQuickNoteChange = (val: string) => {
    setQuickNote(val);
    if (quickNoteTimer.current) clearTimeout(quickNoteTimer.current);
    quickNoteTimer.current = setTimeout(() => {
      const uid = auth.currentUser?.uid;
      if (uid) setDoc(doc(db, 'userPrefs', uid), { quickNote: val }, { merge: true }).catch(() => {});
    }, 600);
  };

  // ─── Subscription State ─────────────────────────────────────────────────

  const [showLoginPage, setShowLoginPage] = useState(false);
  const [showDemoForm, setShowDemoForm] = useState(false);
  const [demoForm, setDemoForm] = useState({ name: '', company: '', email: '', phone: '', message: '' });
  const [demoSubmitting, setDemoSubmitting] = useState(false);
  const [demoSubmitted, setDemoSubmitted] = useState(false);
  const [enteredApp, setEnteredApp] = useState(false);
  const [showPricingPage, setShowPricingPage] = useState(false);
  const [subscriptionLoaded, setSubscriptionLoaded] = useState(false);


  // Admin emails that bypass subscription gating entirely
  const ADMIN_EMAILS = ['orcncetin@gmail.com'];
  const isOwnerAdmin = !!(user?.email && ADMIN_EMAILS.includes(user.email));

  // Load subscription from Firestore
  useEffect(() => {
    const oturum = veriOturumu;   // veri kapısı (R1′): rol çözülmeden abonelik dinlenmez
    if (!oturum || disRol) { setUserSubscription(null); setSubscriptionLoaded(false); setPaymentHistory([]); return; }

    // Owner/admin accounts get a permanent enterprise subscription — no Firestore doc needed
    if (ADMIN_EMAILS.includes(oturum.email ?? '')) {
      setUserSubscription({
        plan: 'enterprise',
        status: 'active',
        cycle: 'annual',
        startDate: '2024-01-01',
        endDate: '2099-12-31',
        currentPeriodEnd: '2099-12-31',
        maxUsers: 9999,
        currentUsers: 1,
      } as unknown as UserSubscription);
      setSubscriptionLoaded(true);
      return;
    }

    const unsub = onSnapshot(doc(db, 'subscriptions', oturum.uid), (snap) => {
      if (snap.exists()) {
        setUserSubscription(snap.data() as UserSubscription);
      } else {
        setUserSubscription(null);
      }
      setSubscriptionLoaded(true);
    }, () => setSubscriptionLoaded(true));

    // Load real payment history from Firestore
    const unsubPayments = onSnapshot(
      query(collection(db, 'payments'), where('userId', '==', oturum.uid), limit(24)),
      (snap) => {
        setPaymentHistory(sortByCreatedAt(snap.docs.map(d => {
          const data = d.data();
          return { id: d.id, ...data, status: (['paid','pending','failed'].includes(data.status) ? data.status : 'paid') } as { id: string; date: string; amount: number; plan: string; planName?: Record<string, string>; cycle: string; status: 'paid' | 'pending' | 'failed' };
        })));
      },
      () => { /* payments collection may not exist yet */ }
    );

    return () => { unsub(); unsubPayments(); };
  }, [veriOturumu, disRol]);

  // ── Mikro retry kuyruğu: başarısız push'lar geçici hatada kuyruğa girer;
  //    burada açılışta + 90 sn'de bir bekleyenler yeniden denenir (exponential backoff) ──
  // K10 (2026-10-11): iş SAHİBİNİNDİR — yürütücüye bu oturumun KİMLİĞİ (kullanıcı + rol) verilir; yalnız kendi işini, rolünün
  // yöntem kapısından geçtiği işi alır (lib/kuyrukSahipligi). Zamanlayıcı kuyruğu yürütemeyen oturumda HİÇ kurulmaz: dış rolde
  // ve rolü atanmamış hesapta (`roleMissing` — o durumda `userRole` varsayılan değerinde kalır, ona güvenilmez) eskiden her
  // 90 saniyede `GET /api/db/syncJobs` 403 alıp yutuluyordu; 2FA doğrulanmadan da koşmaz (istek 403 alır, rol henüz çözülmemiştir).
  // Dış rol de burada durur (dış rol kapanışı D5): `kuyrukYurutebilir` yalnız iç role «evet» der — ayrı `disRol` koşulu gerekmez.
  // Kimlik veri kapısından (`veriOturumu`, R1′): rol çözülmeden kimlik boştur, zamanlayıcı kurulmaz.
  // Rol `kuyrukRolu`dur (2026-10-17): Rol Simülatörü süreken oturumun GERÇEK rolü, değilse `userRole` — simülasyon yalnız arayüzdür,
  // zamanlayıcı simülasyonda yeniden kurulmaz ve süzgeci değişmez (yukarıda «Rol Simülatörü» bloğu).
  // Çıkış sürerken (`cikisSuruyorRef`, İ2-a) tur atılmaz: çıkan oturum adına kuyruk okunmaz / yürütülmez (yayin17 delta incelemesi).
  useEffect(() => {
    const kimlik = { uid: veriOturumu?.uid, rol: roleMissing ? null : kuyrukRolu };
    if (mfaChallenge || !kuyrukYurutebilir(kimlik)) return;
    let cancelled = false;
    const tick = () => { if (!cancelled && !cikisSuruyorRef.current) void processMikroRetries(kimlik).catch(() => {}); };
    tick(); // açılışta bir kez
    const timer = setInterval(tick, 90_000);
    return () => { cancelled = true; clearInterval(timer); };
  }, [veriOturumu, kuyrukRolu, roleMissing, mfaChallenge]);

  // Check if module is accessible by subscription
  const canAccessBySubscription = (tabId: string): boolean => {
    if (isGuestMode) return true;   // Guest mode: no gating
    if (isOwnerAdmin) return true;  // Owner/admin: full access always
    if (!userSubscription) return false;
    if (tabId === 'settings' || tabId === 'admin') return true; // Always allow settings/admin
    return canAccessModule(userSubscription, tabId);
  };

  // Handle tab clicks with subscription gating. Geçiş yapıldıysa `true`, fiyat sayfasına dönüldüyse `false`.
  const handleTabClick = (tabId: string): boolean => {
    if (!canAccessBySubscription(tabId) && userSubscription) {
      // Go directly to pricing page when a locked (PRO) module is clicked
      setShowPricingPage(true);
      return false;
    }
    setActiveTab(tabId);
    setIsMobileMenuOpen(false);
    return true;
  };

  // Subscription handlers
  const handleSelectPlan = async (planId: SubscriptionPlan, cycle: BillingCycle) => {
    if (!user) return;
    // Enterprise uses custom pricing — redirect to contact form
    if (planId === 'enterprise') {
      window.open('mailto:sales@cetpa.com.tr?subject=Enterprise Plan', '_blank');
      return;
    }
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error('Not authenticated');
      const res = await fetch('/api/stripe/create-checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ planId, cycle }),
      });
      if (!res.ok) throw new Error(`Checkout error ${res.status}`);
      const data = await res.json() as { url?: string; error?: string };
      if (data.url) {
        window.location.href = data.url;   // redirect to Stripe Checkout
      } else {
        throw new Error(data.error ?? 'No checkout URL returned');
      }
    } catch (e) {
      console.error('[handleSelectPlan]', e);
      toast(currentLanguage === 'tr' ? 'Ödeme sayfası açılamadı.' : 'Could not open checkout page.', 'error');
    }
  };

  const handleStartTrial = async (planId: SubscriptionPlan) => {
    if (!user) return;
    const sub = createTrialSubscription(planId);
    try {
      await setDoc(doc(db, 'subscriptions', user.uid), sub);
      setShowPricingPage(false);
    } catch (e) {
      console.error('[handleStartTrial]', e);
      toast(currentLanguage === 'tr' ? 'Deneme başlatılamadı.' : 'Could not start trial.', 'error');
    }
  };

  const handleOnboardingComplete = async (subscription: UserSubscription, companyInfo: { name: string; sector: string; size: string }) => {
    if (!user) return;
    try {
      await setDoc(doc(db, 'subscriptions', user.uid), subscription);
      await setDoc(doc(db, 'companies', user.uid), { ...companyInfo, createdAt: serverTimestamp() }, { merge: true });
    } catch (e) {
      console.error('[handleOnboardingComplete]', e);
      toast(currentLanguage === 'tr' ? 'Kurulum kaydedilemedi.' : 'Could not save onboarding data.', 'error');
    }
  };

  const handleCancelSubscription = async () => {
    if (!user || !userSubscription) return;
    try {
      await setDoc(doc(db, 'subscriptions', user.uid), {
        ...userSubscription,
        status: 'cancelled',
        cancelledAt: new Date().toISOString(),
      });
      toast(currentLanguage === 'tr' ? 'Abonelik iptal edildi.' : 'Subscription cancelled.', 'success');
    } catch (e) {
      console.error('[handleCancelSubscription]', e);
      toast(currentLanguage === 'tr' ? 'İptal işlemi başarısız.' : 'Could not cancel subscription.', 'error');
    }
  };

  // Lock body scroll when menu is open
  React.useEffect(() => {
    document.body.style.overflow = isMobileMenuOpen ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [isMobileMenuOpen]);

  // Global search keyboard shortcut — Cmd+K / Ctrl+K
  React.useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (e.target as HTMLElement).isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setGlobalSearchOpen(v => !v);
      }
      // Phase 28: ? key → shortcut cheat-sheet
      if (e.key === '?' && !inInput && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setShortcutModalOpen(v => !v);
      }
      // Single-key tab navigation (only when not in an input)
      if (!inInput && !e.metaKey && !e.ctrlKey && !e.altKey) {
        switch (e.key) {
          case 'd': setActiveTab('dashboard'); break;
          case 'o': setActiveTab('orders');    break;
          case 'c': setActiveTab('crm');       break;
          case 'i': setActiveTab('inventory'); break;
          case 'r': setActiveTab('reports');   break;
        }
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  // Phase 68: N shortcut — open new-item form based on active tab
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName);
      if (inInput || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (e.key !== 'n') return;
      e.preventDefault();
      if (activeTab === 'orders') { setSelectedLead(null); setIsAddingOrder(true); }
      else if (activeTab === 'crm') { setIsAddingLead(true); }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [activeTab]);  

  const filteredOrders = orders.filter(o => {
    if (!o.createdAt) return true;
    const orderDate = zamanDate(o.createdAt);
    if (!orderDate) return false; // tarih var ama çözülemiyor → aralık dışı (eski Invalid Date davranışıyla aynı)
    return isWithinInterval(orderDate, {
      start: startOfDay(new Date(dateRange.startDate)),
      end: endOfDay(new Date(dateRange.endDate))
    });
  });

  const filteredLeads = leads.filter(l => {
    if (!l.createdAt) return true;
    const leadDate = zamanDate(l.createdAt);
    if (!leadDate) return false; // tarih var ama çözülemiyor → aralık dışı (eski Invalid Date davranışıyla aynı)
    return isWithinInterval(leadDate, {
      start: startOfDay(new Date(dateRange.startDate)),
      end: endOfDay(new Date(dateRange.endDate))
    });
  });

  // Eski hash yönlendirmesinin kalıntısı KALDIRILDI (2026-08-30): burada her
  // sekme değişiminde `window.location.hash = activeTab` yazılıyordu — path
  // senkronuna (useRouteSync) geçtiğimiz hâlde URL'ye `#dashboard` eklemeye
  // devam ediyordu; çıkış/paylaşım sonrası landing `/#dashboard` ile açılıyordu.
  // Eski yer imlerinin göçü dosya başındaki modül-düzeyi IIFE'de (Router'dan önce).

  // Erişilemeyen sekmeden panoya yönlendir.
  //
  // `activeTab` BAĞIMLILIĞA EKLENDİ (2026-08-24 React denetimi). Dizi yalnız
  // [userRole] idi: rol değişmediği sürece effect hiç koşmuyordu, oysa sekme
  // BAŞKA yollardan da değişiyor — klavye kısayolları (c/i/o/r), tarayıcı
  // geri/ileri (useRouteSync) ve programatik setActiveTab. HR rolündeki bir
  // kullanıcı 'c' tuşuna basınca crm'e geçiyor, yetkisi olmadığı halde panoya
  // atılmıyor ve UnauthorizedView ekranında TAKILI kalıyordu.
  //
  // `isAuthReady` GUARD'I EKLENDİ (2026-08-31 code-review bulgusu): rol auth
  // listener'da ASENKRON gelir ve o ana dek varsayılan 'Sales'tir. Guard'sız
  // hâli, kısıtlı sekmeye derin bağlantıyı (ör. Admin'in /admin yer imi) daha
  // gerçek rol yüklenmeden panoya çevirip URL'yi siliyordu — yetkili kullanıcı
  // için bile. `user` yokken de dokunma: landing/login görünür, sekme kararı
  // girişten sonraya kalır.
  // DÜZELTME (2026-10-17, şartname «kayıt kapanışı ve kuruş» R1″): eski yorum «isAuthReady=true iken rol artık gerçek roldür»
  // diyordu — YANLIŞTI: profil okunamayınca (ya da son giriş yazımı düşünce) rol hiç atanmıyor, isAuthReady yine true oluyor ve
  // Yönetici'nin /admin adresi Satış varsayılanıyla panoya çevriliyordu. Rol YALNIZ `rolDurumu === 'cozuldu'` iken gerçektir;
  // `'bekliyor'`, `'dogrulama'` ve `'okunamadi'` durumlarında sekmeye ve adrese DOKUNULMAZ («Yeniden dene» başarıda adres korunur).
  useEffect(() => {
    if (!isAuthReady || !user || rolDurumu !== 'cozuldu') return;
    if (!canAccess(activeTab)) {
      kendiliginden({ ust: 'dashboard' });   // kendiliğinden değişim: adres `replace` ile panoya iner (yetkisiz adrese Geri ile dönülüp tuzağa düşülmez)
      setActiveTab('dashboard');
    }
  }, [userRole, activeTab, isAuthReady, user, rolDurumu]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    // Try local Express server first (dev), then fall back to Frankfurter public API
    const setRatesFromFrankfurter = () =>
      fetch('https://api.frankfurter.app/latest?from=USD&to=TRY,EUR')
        .then(r => r.json())
        .then(data => {
          // Yanit gecersizse KUR YAZMA (2026-08-26). Eskiden `?? 38` / `?? 0.92`
          // ile uydurma kurlar store'a yaziliyordu; oradan da TUM uygulamaya
          // yayiliyordu — her KPI, rapor ve PDF sahte ama makul bir rakam
          // gosteriyordu. Kur yoksa `exchangeRates` bos kalir ve tuketiciler
          // (kurCevir uzerinden) '—' gosterir.
          const tryPerUsd = Number(data?.rates?.TRY);
          const eurPerUsd = Number(data?.rates?.EUR);
          if (!Number.isFinite(tryPerUsd) || tryPerUsd <= 0 ||
              !Number.isFinite(eurPerUsd) || eurPerUsd <= 0) {
            console.error('Frankfurter API gecersiz kur dondu; kur ayarlanmadi:', data);
            return;
          }
          const tryPerEur = tryPerUsd / eurPerUsd;
          setExchangeRates({ USD: tryPerUsd, EUR: tryPerEur });
          storeSetRates({ USD: tryPerUsd, EUR: tryPerEur });
        })
        .catch(err => console.error('Frankfurter API failed:', err));

    fetch('/api/settings/exchange-rates')
      .then(res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json();
      })
      .then(data => {
        if (data?.rates?.USD) { setExchangeRates(data.rates); storeSetRates(data.rates); }
        else setRatesFromFrankfurter();
      })
      .catch(() => setRatesFromFrankfurter());
  }, []);

  useEffect(() => {
    if (!veriOturumu || !userRole || disRol) return;
    // 08.12.2026: sorguda sırasız limit(10) vardı. dbClient sınırı önbellek sırasıyla keser: hep aynı 10 bildirim görünüyor,
    // yeni bildirim zile düşmüyordu. Tamamı alınır, `zilBildirimleri` sıralayıp en yeni 10'u keser.
    const unsubNotifications = onSnapshot(query(collection(db, 'notifications'), where('userId', '==', veriOturumu.uid)), (snap) => {
      setNotifications(zilBildirimleri(snap.docs.map(doc => ({ id: doc.id, ...doc.data() }))));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'notifications', auth.currentUser?.uid));
    return () => unsubNotifications();
  }, [veriOturumu, userRole, disRol]);

  useEffect(() => {
    if (!veriOturumu || userRole !== 'Admin') return;
    getDocs(query(collection(db, 'users'), limit(50)))
      .then(snap => setFirestoreUsers(sortByCreatedAt(snap.docs.map(d => ({ id: d.id, ...d.data() })))))
      .catch(() => {});
  }, [veriOturumu, userRole]);

  const markNotificationRead = async (id: string) => {
    try {
      await updateDoc(doc(db, 'notifications', id), { read: true });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `notifications/${id}`);
    }
  };

  const createNotification = async (title: string, message: string, type: 'info' | 'warning' | 'success' = 'info') => {
    if (!user) return;
    try {
      await addDoc(collection(db, 'notifications'), {
        userId: user.uid,
        title,
        message,
        type,
        read: false,
        createdAt: serverTimestamp()
      });
    } catch (error) {
      console.error('Error creating notification:', error);
    }
  };

  // ── Auto-notification engine ──────────────────────────────────────────────
  // Runs once per session after data loads. Checks business rules and creates
  // notifications if they don't already exist (deduped by a 24h window).
  useEffect(() => {
    const user = veriOturumu;   // veri kapısı (R1′): önceki oturumdan kalan stok / sipariş durumu yeni oturumda tetiklemesin
    if (!user || !inventory.length || !orders.length) return;

    const dedupeKey = `autonotif_${user.uid}_${bugunAnahtari()}`;
    if (sessionStorage.getItem(dedupeKey)) return;
    sessionStorage.setItem(dedupeKey, '1');

    const now = Date.now();
    const DAY = 86_400_000;

    const autoNotify = async (title: string, message: string, type: 'info' | 'warning' | 'success') => {
      if (!user) return;
      try {
        // Check for duplicate in last 24h
        const recent = await getDocs(query(
          collection(db, 'notifications'),
          where('userId', '==', user.uid),
          where('title', '==', title),
        ));
        // 08.12.2026: sırasız limit(1) sırası belirsiz ilk eşleşmeye bakıyordu; o kayıt 24 saati geçince koruma düşüyor, her
        // yeni sekme aynı bildirimi yeniden yazıyordu. Karar EN YENİ eşleşmeye göre verilir.
        if (pencereIcindeYazildi(recent.docs.map(d => d.data().createdAt), now, DAY)) return; // already notified today
        await addDoc(collection(db, 'notifications'), {
          userId: user.uid, title, message, type, read: false, createdAt: serverTimestamp()
        });
      } catch { /* silent */ }
    };

    // İstek fırtınası koruması: inventory/orders her SSE güncellemesinde yeni
    // referans üretir ve bu effect'i tetikler; throttle olmadan her tetikte
    // notifications'a 2-3 GET atılıp tarayıcı havuzu tükeniyordu
    // (ERR_INSUFFICIENT_RESOURCES). Otomatik bildirimler saatte bir koşar.
    const lastRun = Number(sessionStorage.getItem('autoNotifyLastRun') || 0);
    if (now - lastRun < 60 * 60 * 1000) return;
    sessionStorage.setItem('autoNotifyLastRun', String(now));

    const run = async () => {
      const lang = currentLanguage;

      // 1. Low stock items
      const lowStock = inventory.filter(i => i.stockLevel <= i.lowStockThreshold);
      if (lowStock.length > 0) {
        await autoNotify(
          lang === 'tr' ? '⚠️ Düşük Stok Uyarısı' : '⚠️ Low Stock Alert',
          lang === 'tr'
            ? `${lowStock.length} ürün kritik stok seviyesinde: ${lowStock.slice(0, 3).map(i => i.name).join(', ')}${lowStock.length > 3 ? '...' : ''}`
            : `${lowStock.length} product(s) at critical stock: ${lowStock.slice(0, 3).map(i => i.name).join(', ')}${lowStock.length > 3 ? '...' : ''}`,
          'warning'
        );
      }

      // 2. Overdue pending orders (> 7 days)
      const overdueOrders = orders.filter(o => {
        if (o.status !== 'Pending') return false;
        const ms = zamanMs(o.createdAt);
        if (ms === null) return false; // tarihi bilinmiyor → gecikmiş SAYMA
        return now - ms > 7 * DAY;
      });
      if (overdueOrders.length > 0) {
        await autoNotify(
          lang === 'tr' ? '🕐 Bekleyen Siparişler' : '🕐 Pending Orders Overdue',
          lang === 'tr'
            ? `${overdueOrders.length} sipariş 7 günden uzun süredir bekliyor.`
            : `${overdueOrders.length} order(s) have been pending for over 7 days.`,
          'warning'
        );
      }

      // 3. Welcome / first login
      const allNotifs = await getDocs(query(collection(db, 'notifications'), where('userId', '==', user.uid), limit(2)));
      if (allNotifs.empty) {
        await autoNotify(
          lang === 'tr' ? '👋 Cetpa\'ya Hoş Geldiniz!' : '👋 Welcome to Cetpa!',
          lang === 'tr'
            ? 'Sisteme başarıyla giriş yaptınız. İyi çalışmalar!'
            : 'You have successfully logged in. Have a productive day!',
          'success'
        );
      }
    };

    run();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [veriOturumu, inventory, orders]);

  const logAuditAction = useCallback(async (action: string, details: string) => {
    if (!user) return;
    try {
      await addDoc(collection(db, 'auditLog'), {
        action,
        details,
        userId: user.uid,
        companyId: storeCompanyId ?? user.uid,
        userName: user?.displayName || user?.email || 'Misafir',
        userEmail: user?.email || '',
        timestamp: serverTimestamp()
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'auditLog');
    }
  }, [user, storeCompanyId]);

  // ── Add/Edit Lead ──────────────────────────────────────────────────────────
  const [isAddingLead, setIsAddingLead] = useState(false);
  const [editingLeadId, setEditingLeadId] = useState<string|null>(null);

  // ── Add Order ──────────────────────────────────────────────────────────────
  const [isScoring, setIsScoring] = useState(false);
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [selectedOrder, setSelectedOrder] = useState<Order | null>(null);
  // Sipariş ayrıntısını açar (Online Siparişler ve Yönetim «Son Siparişler»): ayrıntı OrdersPage'in `selectedOrder` görünümünde yaşar.
  const siparisiAc = (order: Order) => {
    setSelectedOrder(order);
    setActiveTab('orders');
    trackView({ type: 'order', id: order.id, label: `${gorunenSiparisNo(order)} — ${order.customerName}`, tab: 'orders' });
  };

  // Lead quick-note — saved to leads/{id}.quickNote in Firestore
  const [labelItems,         setLabelItems]         = useState<LabelItem[] | null>(null);
  // Public order tracking — read from URL on mount
  const trackOrderId = new URLSearchParams(window.location.search).get('track') ?? null;
  const [isAddingOrder, setIsAddingOrder] = useState(false);
  const [isAddingShipment, setIsAddingShipment] = useState(false);
  const [editingShipmentId, setEditingShipmentId] = useState<string | null>(null);
  const [shipmentInitialData, setShipmentInitialData] = useState<Partial<Shipment>>({ status: 'Pending' });
  /** "Siparişi kopyala" tohumu — sipariş penceresi açılırken bununla dolar. Pencere kendi taslağını kendisi tutar; burada
   *  ayrı bir `newOrder` / `orderLineItems` kopyası YOK (eskiden vardı: pencere okumuyordu, üç ekran boşa yazıyordu). */
  const [siparisTohumu, setSiparisTohumu] = useState<{ order: Partial<Order>; kalemler: OrderLineItem[] } | null>(null);
  const [isPushingToShopify, setIsPushingToShopify] = useState(false);
  const [productSearch, setProductSearch] = useState('');
  const [showProductPicker, setShowProductPicker] = useState(false);
  const [isOrderScannerOpen, setIsOrderScannerOpen] = useState(false);
  const leadFromOrderRef = useRef(false); // Phase 82: track lead-modal opened from order form
  const [isEditingLead, setIsEditingLead] = useState(false);

  // --- Filters ---
  // ── Phase 501-515 ────────────────────────────────────────────────────────────
  const [showStmtModal, setShowStmtModal] = useState<string|null>(null); // Phase 502 — customerId
  const [deliveryNoteOrder, setDeliveryNoteOrder] = useState<Order|null>(null); // Phase 506
  const [deliveryNoteText, setDeliveryNoteText] = useState(''); // Phase 506
  // ── Phase 504-520 ────────────────────────────────────────────────────────────
  const [showStockCount, setShowStockCount] = useState(false); // Phase 507
  const [stockCountDraft, setStockCountDraft] = useState<Record<string, number>>({}); // Phase 507
  const [stockCountSaving, setStockCountSaving] = useState(false); // Phase 507
  const [stockCountSearch, setStockCountSearch] = useState(''); // Phase 507
  const [dashClock, setDashClock] = useState(new Date()); // Phase 514
  const [showQuickShipment, setShowQuickShipment] = useState<Order|null>(null); // Phase 512
  // ── Phase 515-534 ────────────────────────────────────────────────────────────
  const [p528Dismissed, setP528Dismissed] = useState<Set<string>>(new Set()); // Phase 528 — smart alerts
  const [p532PayOrder, setP532PayOrder] = useState<Order|null>(null); // Phase 532 — payment method picker
  const [showOverduePanel, setShowOverduePanel] = useState(false); // Phase 538 — overdue payments panel
  const [shipmentsExpanded, setShipmentsExpanded] = useState(false); // Phase 539 — shipments KPI
  // ── Phase 543–545 ────────────────────────────────────────────────────────────
  // ── Phase 547: Bilanço — bank accounts fetched on demand ──────────────────
  // ── Phase 548: Masraf Yönetimi — expense claims ────────────────────────────
  const [p548Form, setP548Form] = useState(false);
  const [p548Draft, setP548Draft] = useState({ employeeName: '', category: 'Ulaşım', amount: '', currency: 'TRY', date: bugunAnahtari(), description: '' });
  // ── Phase 549: İade Yönetimi (RMA) ──────────────────────────────────────
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [shortcutModalOpen, setShortcutModalOpen] = useState(false); // Phase 28
  // ── User invite state ─────────────────────────────────────────────

  // ── Phase 99: Monthly Sales Target ───────────────────────────────────────
  const [monthlyTarget, setMonthlyTarget] = useState<number>(0);
  const [isEditingTarget, setIsEditingTarget] = useState(false);
  const [targetDraft, setTargetDraft] = useState('');
  // Per-month target history: { "2026-05": 100000, ... } — synced from settings/targets
  const [monthlyTargets, setMonthlyTargets] = useState<Record<string, number>>({});
  /**
   * Aylık hedefi kaydeder / KALDIRIR. `value === 0` "hedefi kaldır" demektir (Phase 99'un
   * `hedefGirdisi(...).durum === 'temizle'` yolu buraya 0 ile gelir).
   *
   * SİLME ARTIK GERÇEKLEŞİYOR (2026-09-19 delta bulgusu): eski kod anahtarı yamadan
   * `delete` edip `{merge:true}` ile gönderiyordu, oysa merge'ün her katmanı yamada OLMAYAN
   * anahtarı korur (sunucu `pgShim.mergeDocData`, istemci önbelleği `dbClient` — ikisi de
   * `{...eski, ...yeni}`). Silme sessiz no-op kalıyor, dinleyici eski hedefi anında geri
   * yazıyordu. `hedefYamasi` anahtarı yamaya AÇIKÇA `null` koyar (FORM KURALI) ve yalnız
   * değişen ayı gönderir — tüm haritayı merge'lemek eşzamanlı düzenlemede başka ayları eziyordu.
   */
  const saveMonthlyTarget = (monthKey: string, value: number) => {
    const hedef = value === 0 ? null : value;
    const oncekiHedefler = monthlyTargets, oncekiBuAy = monthlyTarget;
    if (monthKey === bugunAnahtari().slice(0, 7)) setMonthlyTarget(value);
    const { yerel, yama } = hedefYamasi(monthlyTargets, monthKey, hedef);
    setMonthlyTargets(yerel);
    // HATA GÖRÜNÜR (2026-09-19 son inceleme): eski boş `catch` yazım düşünce (ağ, 5xx, ya da `settings`
    // yalnız Yönetici/Müdür'e yazılabildiği için 403) hiçbir şey söylemiyordu. İyimser state de GERİ ALINIR:
    // doküman hiç yokken dinleyici `!snap.exists()` ile erken döner ve kaydedilmemiş hedef oturum boyunca
    // Pano'da ve CRM'de kaydedilmiş gibi yüzdeyle çizilirdi. Tek kaydedici → Pano ve CRM aynı davranır.
    setDoc(doc(db, 'settings', 'targets'), yama, { merge: true }).catch(() => {
      setMonthlyTargets(oncekiHedefler);
      setMonthlyTarget(oncekiBuAy);
      toast(currentLanguage === 'tr' ? 'Hedef kaydedilemedi.' : 'Failed to save target.', 'error');
    });
  };
  // ── Phase 551: Tedarikçi Portalı ─────────────────────────────────────────
  const [p551SelSupplier, setP551SelSupplier] = useState<string>('');
  // ── Phase 552: Mesai & Devam (Time & Attendance) ─────────────────────────
  const [p552AddForm, setP552AddForm] = useState(false);
  const [p552Draft, setP552Draft] = useState({ employeeName: '', date: bugunAnahtari(), checkIn: '09:00', checkOut: '18:00' });
  // ── Phase 553: Çalışan Self-Servis ───────────────────────────────────────
  // (no extra state — uses existing employees/payrolls/leaveRequests)
  // ── Phase 555: Ba/Bs Formu ───────────────────────────────────────────────
  const [p555Period, setP555Period] = useState(() => bugunAnahtari().slice(0, 7));
  // ── Phase 557: Senaryo Bütçesi ───────────────────────────────────────────
  const [p557Scenario, setP557Scenario] = useState<'base'|'best'|'worst'>('base');
  // ── Phase 554: WMS Bin/Location ──────────────────────────────────────────
  // ── Phase 556: SGK e-Bildirge ─────────────────────────────────────────────
  const [p556Period, setP556Period] = useState(() => bugunAnahtari().slice(0, 7));
  // ── Phase 558: KDV Analiz Raporu ─────────────────────────────────────────
  const [p558Year, setP558Year] = useState(() => String(new Date().getFullYear()));
  // ── Phase 559: Müşteri Cari Hesap Ekstresi ────────────────────────────────
  const [p559Customer, setP559Customer] = useState('');
  // ── Phase 560: Sipariş Onay Akışı ────────────────────────────────────────
  // O4-B3 (08.12.2026): onay limiti ve tahsilat hatırlatma günleri kiracının ayar belgesinde KALICI (hook: useMuhasebeEsikleri).
  const {
    onayLimiti: p560ApprovalThreshold, onayLimitiAyarla: setP560ApprovalThreshold,
    hatirlatmaGunleri: p607ReminderDays, hatirlatmaGunleriAyarla: setP607ReminderDays,
    yazabilir: esikYazabilir, limitYazabilir: esikLimitYazabilir, okunamadi: esikOkunamadi,
  } = useMuhasebeEsikleri(isAuthReady && !!veriOturumu && !!userRole && !mfaChallenge && !disRol, currentLanguage, toast, userRole);
  // ── Phase 561: MRP Reorder Suggestions ────────────────────────────────────
  const [p561ShowAll, setP561ShowAll] = useState(false);
  // ── Phase 562: Stock Reservation View ─────────────────────────────────────
  const [p562ShowReservations, setP562ShowReservations] = useState(false);
  // ── Phase 563: Multi-Currency P&L ────────────────────────────────────────
  const [p563PnlCurrency, setP563PnlCurrency] = useState<'TRY'|'USD'|'EUR'>('TRY');
  // ── Phase 564: e-Fatura Takip ──────────────────────────────────────────────
  const [p564FaturaFilter, setP564FaturaFilter] = useState<'all'|'missing'|'synced'|'pending'>('missing');
  // ── Phase 567: Tedarikçi Değerlendirme Matrisi ────────────────────────────
  // Önceden yalnız local state'ti, sayfa yenilenince kayboluyordu (2026-08-13
  // KPI denetimi bulgusu). Artık supplierRatings koleksiyonundan canlı okunur;
  // yazma saveSupplierRating ile (SatinAlmaPage'e prop olarak geçiliyor).
  const [p567Ratings, setP567Ratings] = useState<Record<string, Record<string,number>>>({});
  useEffect(() => {
    if (!veriOturumu || disRol) return;
    const unsub = onSnapshot(collection(db, 'supplierRatings'), snap => {
      const next: Record<string, Record<string, number>> = {};
      snap.docs.forEach(d => { next[d.id] = (d.data() as { ratings?: Record<string, number> }).ratings ?? {}; });
      setP567Ratings(next);
    }, () => {});
    return unsub;
  }, [veriOturumu, disRol]);
  const saveSupplierRating = (supplierId: string, criteriaKey: string, score: number) => {
    setDoc(doc(db, 'supplierRatings', supplierId), {
      ratings: { ...(p567Ratings[supplierId] || {}), [criteriaKey]: score },
      companyId: storeCompanyId ?? user?.uid ?? null,
      updatedAt: serverTimestamp(),
    }, { merge: true }).catch(() => {});
  };
  // ── Phase 568: Ürün Maliyet Kartı ────────────────────────────────────────
  const [p568Overhead, setP568Overhead] = useState(15); // overhead %
  const [p568SortBy, setP568SortBy] = useState<'margin'|'cost'|'name'>('margin');
  // ── Phase 570: KPI Hedef Takibi ───────────────────────────────────────────
  // Önceden yalnız local state'ti (2026-08-13 KPI denetimi bulgusu) — kullanıcının
  // girdiği hedefler sayfa yenilenince varsayılana dönüyordu. reportTargets/kpiHedefleri
  // dokümanından yüklenir — 'settings' koleksiyonu ADMIN_ONLY olduğundan (rbac.ts)
  // KULLANILMADI, ayrı bir koleksiyon (Manager/Accounting de yazabilsin diye).
  // Başlangıç TÜMÜ `null` (delta 2026-09-22): eski tohum `{revenue: 500000, orders: 100, …}`
  // UYDURMA hedefti. Hiç hedef girmemiş kiracı Raporlar'ı açınca RaporlarPage dolu bir ölçek
  // çubuğu + renkli yüzde rozeti çiziyor ("Hedef: 500.000 · %24"), hedef kutusu da 500000 ile
  // ÖN-DOLDURULUYOR (kullanıcı girmiş gibi) ve 800 ms sonra bu uydurma DB'ye yazılıyordu.
  // RaporlarPage'in kendi sözleşmesi (`P570Targets`: "null = hedef girilmemiş → rozet/çubuk '—'")
  // yalnız kullanıcı kutuyu ELLE boşaltırsa devreye giriyordu. Sahte kesinlik yasağı: hedef
  // bilinmiyorsa 0 da 500.000 de değil, BİLİNMİYOR.
  //
  // AÇIK MADDE (2026-09-22 düzeltme turu, KULLANICI KARARI BEKLİYOR): bu tohum YALNIZ İSTEMCİ
  // tarafında null'landı. Eski kod `{...p570Targets}` TAMAMINI `merge: true` ile yazdığı ve
  // snapshot işleyicisi her yüklemede yeni bir nesne ürettiği için, hedef kaydetmiş HER
  // kiracının `reportTargets/kpiHedefleri_<cid>` dokümanında dört alanın dördü de doludur —
  // üçü kullanıcının hiç girmediği tohum değeri (revenue 500000 / orders 100 /
  // avgOrderVal 5000 / leadConv 30). O kiracılarda P570 hâlâ "Hedef: ₺500K" gösterir.
  // Temizlik bir VERİ GÖÇÜDÜR ve kullanıcı onayı ister: 500.000'i gerçekten kendisi girmiş
  // olabilir, tohumla ayırt edilemez. Yeni tohum yalnız HİÇ dokümanı olmayan kiracıya yarar.
  const [p570Targets, setP570Targets] = useState<P570Targets>({ revenue: null, orders: null, avgOrderVal: null, leadConv: null });
  const p570LoadedRef = useRef(false);
  /** Kiracının KAYITLI hedef dokümanı var mı — "hepsini sil" yazmasını mümkün kılar (aşağıya bak). */
  const p570DocVarRef = useRef(false);
  /** Hedeflerin YÜKLENDİĞİ kiracı — değişimi ancak buna bakarak anlaşılır (aşağıdaki sıfırlama). */
  const p570CidRef = useRef<string | null>(null);
  useEffect(() => {
    // Sabit 'kpiHedefleri' doc ID'si TÜM kiracılar arasında paylaşılıyordu —
    // ilk kaydeden firma companyId'yi damgalıyor, sonraki firmaların yazması
    // sunucuda ownsDoc() 403'üyle SESSİZCE reddediliyordu (.catch(()=>{})),
    // okuması da 404 dönüyordu (2026-08-13 code review bulgusu). Doc ID'yi
    // companyId ile namespace'liyoruz — TENANT_COLLECTIONS deseni (companyId
    // alanı) zaten var, eksik olan kiracı-başına-benzersiz doc ID'ydi.
    const cid = storeCompanyId ?? user?.uid ?? null;
    // KİRACI DEĞİŞİMİNDE SIFIRLA (delta 2026-09-22). Eskiden ne state ne de refler başa
    // alınıyordu: süper-admin hedefi KAYITLI bir firmadan hedefi OLMAYAN firmaya geçince
    // (a) yeni kiracının KPI kartlarında öncekinin hedefi + yüzde rozeti görünüyor,
    // (b) `p570DocVarRef` hâlâ `true` olduğu için aşağıdaki "boş dokümanı yazma" kapısı
    // DEVREYE GİRMİYOR ve 800 ms sonra önceki kiracının hedefleri yeni kiracının
    // dokümanına YAZILIYORDU. Snapshot `exists() === false` iken hiçbir state yazmadığı
    // için kapının dayandığı bilgi de bayat kalıyordu.
    // Sıfırlama `cid` GERÇEKTEN değiştiğinde yapılır: `user` nesnesinin kimliği token
    // yenilemesinde de değişebilir ve her seferinde kullanıcının yazdığı hedef silinirdi.
    if (p570CidRef.current !== cid) {
      p570CidRef.current = cid;
      p570LoadedRef.current = false;
      p570DocVarRef.current = false;
      setP570Targets({ revenue: null, orders: null, avgOrderVal: null, leadConv: null });
    }
    if (!cid || !veriOturumu || disRol) return;   // veri kapısı (R1′): rol çözülmeden kiracının hedefleri dinlenmez
    const unsub = onSnapshot(doc(db, 'reportTargets', `kpiHedefleri_${cid}`), snap => {
      p570LoadedRef.current = true;
      p570DocVarRef.current = snap.exists();
      if (snap.exists()) setP570Targets(prev => ({ ...prev, ...(snap.data() as Partial<typeof prev>) }));
    }, () => {});
    return unsub;
  }, [storeCompanyId, user, veriOturumu, disRol]);
  const p570SaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!p570LoadedRef.current) return; // ilk yükleme tamamlanmadan geri-yazma yapma
    const cid = storeCompanyId ?? user?.uid ?? null;
    if (!cid) return;
    // Hiç hedef girilmemiş VE kayıtlı doküman da yoksa yazma: tohum artık tümü `null` olduğu
    // için bu çağrı yeni kiracıya BOŞ bir doküman üretirdi. Doküman zaten varsa yazılır —
    // yoksa "kayıtlı hedeflerin hepsini sil" işlemi sessizce kaydedilmez ve sayfa yenilenince
    // silinen hedefler geri gelirdi.
    if (!p570DocVarRef.current && Object.values(p570Targets).every(v => v === null)) return;
    if (p570SaveTimer.current) clearTimeout(p570SaveTimer.current);
    p570SaveTimer.current = setTimeout(() => {
      setDoc(doc(db, 'reportTargets', `kpiHedefleri_${cid}`), { ...p570Targets, companyId: cid, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
    }, 800);
    return () => { if (p570SaveTimer.current) clearTimeout(p570SaveTimer.current); };
  }, [p570Targets, storeCompanyId, user]);
  // ── Phase 571: Audit Trail Filter ────────────────────────────────────────
  // ── Phase 572: Employee Performance Scorecard ─────────────────────────────
  const [p572SelEmpId, setP572SelEmpId] = useState<string>('');
  // ── Phase 573: Dynamic Pricing Rules Engine ───────────────────────────────
  const [p573Draft, setP573Draft] = useState({name:'',type:'bulk' as 'bulk'|'customer-tier'|'promo',minQty:'',tierName:'',discountPct:'',active:true});
  const [p573ShowForm, setP573ShowForm] = useState(false);
  // ── Phase 574: Inventory Valuation Report ─────────────────────────────────
  const [p574ValMethod, setP574ValMethod] = useState<'cost'|'retail'|'weighted'>('cost');
  // ── Phase 575: Customer Returns & Complaints ──────────────────────────────
  // ── Phase 576: Supply Chain KPI Dashboard ─────────────────────────────────
  // ── Phase 579: Batch/Serial Number Tracking ───────────────────────────────
  const [p579ShowForm, setP579ShowForm] = useState(false);
  const [p579Draft, setP579Draft] = useState({sku:'',productName:'',batchNo:'',expiryDate:'',qty:'',location:''});
  const [p579Search, setP579Search] = useState('');
  // ── Phase 580: Budget vs Actual ───────────────────────────────────────────
  const [p580Year, setP580Year] = useState(() => String(new Date().getFullYear()));
  // ── Phase 581: Sales Rep Performance ──────────────────────────────────────
  // ── Phase 582: Project Cost Tracking ──────────────────────────────────────
  const [p582Projects, setP582Projects] = useState<Array<{id:string;name:string;budget:number;spent:number;status:'Aktif'|'Tamamlandı'|'Beklemede'}>>([]);
  const [p582ShowForm, setP582ShowForm] = useState(false);
  const [p582Draft, setP582Draft] = useState({name:'',budget:'',spent:'',status:'Aktif' as 'Aktif'|'Tamamlandı'|'Beklemede'});
  const [p582EditId, setP582EditId] = useState<string|null>(null);
  // ── Phase 583: Warranty & Service Requests ────────────────────────────────
  // ── Phase 584: Physical Inventory / Cycle Count ───────────────────────────
  const [p584CountItems, setP584CountItems] = useState<Array<{id:string;sku:string;name:string;systemQty:number;countedQty?:number;variance?:number}>>([]);
  const [p584Active, setP584Active] = useState(false);
  const [p584Finalizing, setP584Finalizing] = useState(false);
  // KALICI sayım oturumu (2026-07-21): devam eden sayım stockCountSessions'ta
  // saklanır — reload'da kaldığı yerden devam eder; kapatınca doc silinir.
  const [p584SessionId, setP584SessionId] = useState<string | null>(null);
  // Sayimi kapatirken: sayilan (countedQty dolu) ve fark olan her urun icin
  // stockLevel'i sayilan degere getirir + inventoryMovements'a sayim_duzeltme
  // kategorisiyle loglar + tum oturumu 'stockCounts'a arsivler. Onceden bu
  // veriler "Sayımı Kapat"ta sessizce atiliyordu (hicbir stok/kayit etkisi yoktu).
  const handleFinalizeCycleCount = async () => {
    setP584Finalizing(true);
    try {
      const counted = p584CountItems.filter(i => i.countedQty !== undefined);
      const variant = counted.filter(i => (i.variance || 0) !== 0);
      for (const item of variant) {
        const diff = item.variance || 0;
        await incrementField('inventory', item.id, 'stockLevel', diff, 0);
        await addDoc(collection(db, 'inventoryMovements'), {
          productId: item.id,
          productName: item.name,
          sku: item.sku,
          type: diff > 0 ? 'in' : 'out',
          quantity: Math.abs(diff),
          category: 'sayim_duzeltme',
          reason: currentLanguage === 'tr' ? 'Sayım Düzeltmesi' : 'Count Correction',
          companyId: user?.uid ?? null,
          timestamp: serverTimestamp(),
        });
      }
      await addDoc(collection(db, 'stockCounts'), {
        items: counted.map(i => ({ productId: i.id, sku: i.sku, productName: i.name, systemQty: i.systemQty, countedQty: i.countedQty, variance: i.variance || 0 })),
        totalCounted: counted.length,
        totalVariance: variant.length,
        companyId: user?.uid ?? null,
        countedBy: user?.email ?? user?.uid ?? null,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      importedLogFirestoreError(error as Error, OperationType.WRITE, 'stockCounts', auth.currentUser?.uid);
    } finally {
      setP584Finalizing(false);
      setP584Active(false);
      setP584CountItems([]);
      // Kalıcı oturumu kapat (sonuç zaten stockCounts'a yazıldı)
      if (p584SessionId) { void deleteDoc(doc(db, 'stockCountSessions', p584SessionId)).catch(() => {}); setP584SessionId(null); }
    }
  };
  // ── Phase 585: Customer Loyalty Score ─────────────────────────────────────
  // ── Phase 586: Sales Target by Rep ────────────────────────────────────────
  // ── Phase 587: Quality Inspection Checklist ───────────────────────────────
  const [p587NewItem, setP587NewItem] = useState('');
  // ── Phase 588: Consignment Stock ──────────────────────────────────────────
  const [p588ShowForm, setP588ShowForm] = useState(false);
  const [p588Draft, setP588Draft] = useState({supplierName:'',productName:'',sku:'',qty:'',agreedPrice:'',locationCode:'',startDate:bugunAnahtari()});
  // ── Phase 590: Notification Inbox ─────────────────────────────────────────
  // ── Phase 591: Auto-Invoice Scheduler ─────────────────────────────────────
  const [p591ShowForm, setP591ShowForm] = useState(false);
  const [p591Draft, setP591Draft] = useState({customerName:'',amount:'',frequency:'monthly' as 'monthly'|'quarterly'|'yearly',nextDate:'',description:''});
  // ── Phase 593: Vehicle Fleet Tracking ─────────────────────────────────────
  // ── Phase 595: Task & Reminder Board ──────────────────────────────────────
  const [p595Tasks, setP595Tasks] = useState<Array<{id:string;title:string;dueDate:string;assignedTo:string;module:string;priority:'Düşük'|'Orta'|'Yüksek'|'Kritik';done:boolean}>>([]);
  const [p595ShowForm, setP595ShowForm] = useState(false);
  const [p595Draft, setP595Draft] = useState({title:'',dueDate:'',assignedTo:'',module:'',priority:'Orta' as 'Düşük'|'Orta'|'Yüksek'|'Kritik'});
  // ── Phase 596: Smart Replenishment Advisor ────────────────────────────────
  // ── Phase 597: Revenue Recognition Schedule ───────────────────────────────
  const [p597Contracts, setP597Contracts] = useState<Array<{id:string;customerName:string;totalValue:number;startDate:string;endDate:string;recognized:number}>>([]);
  const [p597ShowForm, setP597ShowForm] = useState(false);
  const [p597Draft, setP597Draft] = useState({customerName:'',totalValue:'',startDate:'',endDate:'',recognized:''});
  // ── Phase 598: Contract Renewal Alerts ────────────────────────────────────
  const [p598AlertDays, setP598AlertDays] = useState(30);
  // ── Phase 599: Employee Skill Matrix ──────────────────────────────────────
  const [p599Skills] = useState(['Excel','ERP','Müşteri İlişkileri','Proje Yönetimi','Teknik Destek','Muhasebe','Lojistik','İngilizce','Satış']);
  const [p599Ratings, setP599Ratings] = useState<Record<string,Record<string,number>>>({});
  const [p599SelEmp, setP599SelEmp] = useState<string>('');
  // ── Phase 600: Integration Health Dashboard ────────────────────────────────
  // (state derived from existing config — no new useState needed)
  // ── Phase 601: Müşteri Segmentasyon Analizi ───────────────────────────────
  // ── Phase 602: Çoklu Döviz Sipariş Yönetimi ──────────────────────────────
  // ── Phase 604: Satıcı Komisyon Takibi ─────────────────────────────────────
  // ── Phase 605: Üretim Kapasitesi Planlama ─────────────────────────────────
  const [p605Capacity, setP605Capacity] = useState<Array<{id?:string;line:string;maxCap:number;planned:number;actual:number}>>([]);
  const [p605EditId, setP605EditId] = useState<string|null>(null);
  const [p605ShowForm, setP605ShowForm] = useState(false);
  const [p605Draft, setP605Draft] = useState({line:'',maxCap:'',planned:'',actual:''});
  // ── Phase 606: E-posta Kampanya Takibi ────────────────────────────────────
  // ── Phase 607: Tahsilat Hatırlatma Otomasyonu ─────────────────────────────
  // ── Phase 608: Tedarikçi Fiyat Karşılaştırması ───────────────────────────
  const [p608SelProduct, setP608SelProduct] = useState('');
  const [p608ShowForm, setP608ShowForm] = useState(false);
  const [p608Draft, setP608Draft] = useState({supplier:'',price:'',leadDays:'',minQty:'',validUntil:''});
  // ── Phase 609: SLA & Müşteri Memnuniyeti Takibi ───────────────────────────
  // ── Phase 610: Kâr Merkezi Analizi ───────────────────────────────────────
  const [p610Period, setP610Period] = useState<'this_month'|'last_month'|'ytd'>('this_month');
  // ── Phase 611: Stok Devir Hızı ────────────────────────────────────────────
  const [p611Period, setP611Period] = useState<'30d'|'90d'|'180d'>('90d');
  // ── Phase 612: Satın Alma Bütçesi ─────────────────────────────────────────
  const [p612ShowForm, setP612ShowForm] = useState(false);
  const [p612Draft, setP612Draft] = useState({category:'',allocated:'',period:bugunAnahtari().slice(0, 7)});
  // ── Phase 613: Müşteri Portföy Analizi ────────────────────────────────────
  // ── Phase 614: Nakit Pozisyon Özeti ──────────────────────────────────────
  // ── Phase 615: Üretim Kalite Metrikleri ──────────────────────────────────
  // Phase 615 üretim kalite metrikleri — KALICI (productionMetrics koleksiyonu,
  // 2026-07-21). onSnapshot ile yüklenir; add/edit/delete DB'ye yazar.
  const [p615Metrics, setP615Metrics] = useState<Array<{id:string;date:string;line:string;total:number;defects:number;rework:number}>>([]);
  const [p615ShowForm, setP615ShowForm] = useState(false);
  const [p615EditId, setP615EditId] = useState<string|null>(null);
  const [p615Draft, setP615Draft] = useState({date:bugunAnahtari(),line:'',total:'',defects:'',rework:''});
  // Kalite modülünün aktif sekmesi — Üretim Kalite Metrikleri yalnız KPI sekmesinde
  // gösterilsin diye (aksi halde her sekmenin altında sabit kalıyordu).
  const [qualityActiveTab, setQualityActiveTab] = useState<string>('qc');
  // ── Phase 616: Çalışan Devir Analizi ─────────────────────────────────────
  const [p616Period, setP616Period] = useState<'3m'|'6m'|'12m'>('12m');
  // ── Phase 617: KDV Mutabakat ──────────────────────────────────────────────
  const [p617Month, setP617Month] = useState(()=>bugunAnahtari().slice(0, 7));
  // ── Phase 618: Proje Zaman Çizelgesi ─────────────────────────────────────
  const [p618Projects, setP618Projects] = useState<Array<{id:string;name:string;start:string;end:string;progress:number;status:'Aktif'|'Tamamlandı'|'Gecikmiş'|'Beklemede';owner:string}>>([]);
  const [p618ShowForm, setP618ShowForm] = useState(false);
  const [p618Draft, setP618Draft] = useState({name:'',start:'',end:'',progress:'0',status:'Aktif' as 'Aktif'|'Tamamlandı'|'Gecikmiş'|'Beklemede',owner:''});
  const [p618EditId, setP618EditId] = useState<string|null>(null);
  // ── Phase 621: Talep Yönetimi (Demand Management) ─────────────────────────
  const [p621Demands, setP621Demands] = useState<Array<{id:string;productName:string;sku:string;requestedQty:number;requestedBy:string;priority:'Düşük'|'Orta'|'Yüksek';status:'Bekliyor'|'Onaylandı'|'Reddedildi'|'Sipariş Verildi';notes?:string;createdAt:string}>>([]);
  // ── Phase 622: İhracat & Gümrük Takibi ───────────────────────────────────
  // ── Phase 623: Akreditif & Ödeme Belgesi Takibi ──────────────────────────
  const [p623LCs, setP623LCs] = useState<Array<{id:string;bank:string;beneficiary:string;amount:number;currency:'USD'|'EUR';expiryDate:string;status:'Açık'|'Kullanıldı'|'Sona Erdi'|'İptal';ref:string}>>([]);
  const [p623ShowForm, setP623ShowForm] = useState(false);
  const [p623Draft, setP623Draft] = useState({bank:'',beneficiary:'',amount:'',currency:'USD' as 'USD'|'EUR',expiryDate:'',ref:''});
  // ── Phase 624: Üretim Emri Yönetimi ──────────────────────────────────────
  const [p624Orders, setP624Orders] = useState<Array<{id:string;productName:string;qty:number;plannedStart:string;plannedEnd:string;status:'Planlandı'|'Üretimde'|'Tamamlandı'|'İptal';priority:'Normal'|'Acil';workCenter:string}>>([]);
  /** Urun agaclari (BOM) — MRP II malzeme patlatmasi bunu kullanir. 2026-09-04'e
   *  kadar MRPModule'e `boms={[]}` geciliyordu ve malzeme ihtiyaci hic hesaplanmiyordu
   *  (projede BOM veri kaynagi yoktu; UrunAgaciModule ile eklendi). */
  const [urunAgaclari, setUrunAgaclari] = useState<Array<{ id: string; productName: string; productSku: string; components: Array<{ inventoryId: string; name: string; quantity: number; unit: string }> }>>([]);
  const [p624ShowForm, setP624ShowForm] = useState(false);
  const [p624Draft, setP624Draft] = useState({productName:'',qty:'',plannedStart:'',plannedEnd:'',status:'Planlandı' as 'Planlandı'|'Üretimde'|'Tamamlandı'|'İptal',priority:'Normal' as 'Normal'|'Acil',workCenter:''});
  // ── Phase 625: Gelir Gider Bütçe Karşılaştırması ─────────────────────────
  const [p625BudgetYear, setP625BudgetYear] = useState(()=>new Date().getFullYear());
  // SEKME-KAPILI CANLI VERI — 18 koleksiyonun dinleyicileri ve state'i
  // src/hooks/useSekmeVerileri.ts'te. Kanca state'i SAHIPLENIR ve DONDURUR:
  // cagrilmazsa asagidaki degiskenler tanimsiz kalir ve DERLEME KIRILIR —
  // yani 'yazdim ama baglamadim' (olu useDataSync) hatasi imkansiz.
  const {
    p547BankAccounts, p547FixedAssets, p548Masraflar, p549Iadeler, p552Records, p554Bins, aracKonumlari, p573Rules, p579Batches, p587Checks, p588Consign, p591Schedules, p608Quotes, p612Budgets, p612Yuklendi, p625BudgetData, p627Risks, p636Calculated, p636Payrolls, p638MatchResults, webhookConfigs, dashVergiDeadlines,
    // Setter'lar: alt bilesenlere prop olarak geciyorlar
    setP547BankAccounts, setP547FixedAssets, setP548Masraflar, setP549Iadeler, setP552Records, setP554Bins, setP573Rules, setP579Batches, setP587Checks, setP588Consign, setP591Schedules, setP608Quotes, setP612Budgets, setP625BudgetData, setP627Risks, setP636Calculated, setP636Payrolls, setP638MatchResults, setWebhookConfigs,
  } = useSekmeVerileri({ user: veriOturumu, activeTab: veriSekme, muhasebeTab, lojistikTab, purchasingSubTab, p625BudgetYear,
    butceOkuyabilir: isAllowed(userRole, 'purchaseBudgets', 'read') });

  const [p625EditMonth, setP625EditMonth] = useState<number|null>(null);
  // ── Phase 626: Müşteri Ödeme Analizi ─────────────────────────────────────
  // ── Phase 627: Tedarik Zinciri Riski ─────────────────────────────────────
  const [p627ShowForm, setP627ShowForm] = useState(false);
  const [p627Draft, setP627Draft] = useState({supplier:'',riskType:'Tedarik Kesintisi' as 'Tedarik Kesintisi'|'Kalite'|'Fiyat Artışı'|'Teslimat Gecikmesi'|'Diğer',severity:'Orta' as 'Düşük'|'Orta'|'Yüksek'|'Kritik',probability:'50',mitigationPlan:''});
  // ── Phase 628: Stok Optimizasyon Analizi ─────────────────────────────────
  // ── Phase 629: Çalışan Performans KPI ────────────────────────────────────
  const [p629KpiPeriod, setP629KpiPeriod] = useState<'this_month'|'last_month'|'ytd'>('this_month');
  // ── Phase 630: Fatura Takip & Yaşlandırma ─────────────────────────────────
  const [p630InvoicePeriod, setP630InvoicePeriod] = useState<'7d'|'30d'|'60d'|'90d'>('30d');
  // ── Red-team Fix A: Integration Staleness Detection ───────────────────────
  const [staleIntegrations, setStaleIntegrations] = useState<string[]>([]);
  const [staleAlertDismissed, setStaleAlertDismissed] = useState(false);
  useEffect(() => {
    const STALE_HOURS = 24;
    const threshold = Date.now() - STALE_HOURS * 3600000;
    const stale: string[] = [];
    const mikroTs = zamanMs(mikroSettings.lastSync);
    const lucaTs  = zamanMs(lucaSettings.lastSync);
    if (mikroSettings.enabled && mikroSettings.connected && mikroTs !== null && mikroTs < threshold) stale.push('Mikro ERP');
    if (lucaSettings.enabled && lucaSettings.connected && lucaTs !== null && lucaTs < threshold) stale.push('Luca');
    setStaleIntegrations(stale);
    setStaleAlertDismissed(false);
  }, [mikroSettings, lucaSettings]);

  // ── Red-team Fix B: KVKK onayı (kurumsal planlar), kullanıcı başına BİR kez (Orçun, 31.12.2026) ──────
  // Onay kullanıcının kendi belgesinde (`users/{uid}`: `kvkkOnaySurumu`, `kvkkOnayTarihi`) durur, profil çözümünde okunur. Eskiden
  // sekmeye yazılıyordu: her yeni sekme yeniden soruyor, aynı sekmede giren başka hesap öncekinin onayını devralıyordu.
  // Bildirim metni değişirse sürüm artırılır: herkese yeniden sorulur.
  const KVKK_ONAY_SURUMU = 1;
  const [showKvkkModal, setShowKvkkModal] = useState(false);
  /** `null` = profil çözülmedi, onay durumu bilinmiyor: sorulmaz. */
  const [kvkkOnayli, setKvkkOnayli] = useState<boolean | null>(null);
  useEffect(() => {
    if (kvkkOnayli === false && user && userSubscription?.plan && ['business','enterprise'].includes(userSubscription.plan)) {
      const t = setTimeout(() => setShowKvkkModal(true), 1500);
      return () => clearTimeout(t);
    }
  }, [user, userSubscription, kvkkOnayli]);
  const acceptKvkk = () => {
    if (!user) return;
    setKvkkOnayli(true);
    setShowKvkkModal(false);
    updateDoc(doc(db, 'users', user.uid), { kvkkOnaySurumu: KVKK_ONAY_SURUMU, kvkkOnayTarihi: serverTimestamp() }).catch((e: unknown) => {
      console.error('[kvkk] onay yazılamadı', profilHatasiSinifi(e).durum);
      toast(currentLanguage === 'tr'
        ? 'KVKK onayınız kaydedilemedi; bir sonraki girişte yeniden sorulacak.'
        : 'Your consent could not be saved; you will be asked again at your next sign-in.', 'error');
    });
  };
  const [kvkkConcern, setKvkkConcern] = useState(false);
  const [kvkkCopied, setKvkkCopied] = useState(false);
  const copyKvkkContact = async () => {
    try { await navigator.clipboard.writeText('info@cetpa.com.tr'); setKvkkCopied(true); setTimeout(() => setKvkkCopied(false), 2000); } catch { /* clipboard yok */ }
  };

  // ── Gemini AI (Yapay Zeka Destek Modülü) kullanım onayı ─────────────────────
  // Mikro'nun kendi AI modülündeki desenle ayni: Aydinlatma Metni + Kullanim
  // Kosullari icin iki ayri onay, kullanicinin kendi hesabina (aiConsents/{uid})
  // kalici olarak yazilir - burada gercek bir onay kaydi/audit izi tutulur (ne zaman, hangi
  // versiyon metni onaylandi).
  const AI_CONSENT_VERSION = 1;
  const [aiConsentChecked, setAiConsentChecked] = useState(false);
  const [aiConsentGiven, setAiConsentGiven] = useState(false);
  const [showAiConsentModal, setShowAiConsentModal] = useState(false);
  const [aiConsentAydinlatma, setAiConsentAydinlatma] = useState(false);
  const [aiConsentKosullar, setAiConsentKosullar] = useState(false);
  const [aiConsentExpanded, setAiConsentExpanded] = useState<'aydinlatma' | 'kosullar' | null>(null);

  useEffect(() => {
    const oturum = veriOturumu;   // veri kapısı (R1′)
    if (!oturum || disRol) { setAiConsentChecked(false); setAiConsentGiven(false); return; }
    (async () => {
      try {
        const snap = await getDoc(doc(db, 'aiConsents', oturum.uid));
        const given = snap.exists() && (snap.data() as { accepted?: boolean; version?: number }).accepted === true
          && (snap.data() as { version?: number }).version === AI_CONSENT_VERSION;
        setAiConsentGiven(given);
      } catch {
        setAiConsentGiven(false);
      } finally {
        setAiConsentChecked(true);
      }
    })();
  }, [veriOturumu, disRol]);

  // Mikro'nun kendi AI modul deseninde oldugu gibi kullanim denenmeden ONCE
  // proaktif olarak goster (KVKK modaliyla ayni gecikme deseni - ust uste
  // binmesinler diye biraz daha gec).
  useEffect(() => {
    if (aiConsentChecked && !aiConsentGiven && user) {
      const t = setTimeout(() => setShowAiConsentModal(true), 2500);
      return () => clearTimeout(t);
    }
  }, [aiConsentChecked, aiConsentGiven, user]);

  const acceptAiConsent = async () => {
    if (!user || !aiConsentAydinlatma || !aiConsentKosullar) return;
    try {
      await setDoc(doc(db, 'aiConsents', user.uid), {
        userId: user.uid,
        accepted: true,
        version: AI_CONSENT_VERSION,
        acceptedAt: serverTimestamp(),
        acceptedBy: user.email || user.uid,
      });
      setAiConsentGiven(true);
      setShowAiConsentModal(false);
    } catch { /* kullanici tekrar deneyebilir, modal acik kalir */ }
  };

  // ── Stripe Checkout return handler ───────────────────────────────────────
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');
    if (!checkout) return;
    // Strip the param from the URL without a full reload
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);
    if (checkout === 'success') {
      const plan = params.get('plan') ?? '';
      toast(
        currentLanguage === 'tr'
          ? `🎉 Ödeme başarılı! ${plan ? plan.charAt(0).toUpperCase() + plan.slice(1) + ' planı' : 'Plan'} aktif edildi.`
          : `🎉 Payment successful! ${plan ? plan.charAt(0).toUpperCase() + plan.slice(1) + ' plan' : 'Plan'} is now active.`,
        'success'
      );
      setShowPricingPage(false);
    } else if (checkout === 'cancel') {
      toast(
        currentLanguage === 'tr' ? 'Ödeme iptal edildi.' : 'Payment was cancelled.',
        'error'
      );
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Red-team Fix C: PWA Install Prompt ────────────────────────────────────
  const [pwaPromptEvent, setPwaPromptEvent] = useState<Event & {prompt:()=>void; userChoice:Promise<{outcome:string}>} | null>(null);
  const [showPwaBanner, setShowPwaBanner] = useState(false);
  useEffect(() => {
    const handler = (e: Event) => { e.preventDefault(); setPwaPromptEvent(e as Event & {prompt:()=>void;userChoice:Promise<{outcome:string}>}); setShowPwaBanner(true); };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);
  const installPwa = () => { pwaPromptEvent?.prompt(); pwaPromptEvent?.userChoice.then(() => setShowPwaBanner(false)); };

  // ── Red-team Fix D: Data Import Wizard ────────────────────────────────────
  const [showDataImport, setShowDataImport] = useState(false);
  // ── Phase 633: RFM Müşteri Segmentasyonu ──────────────────────────────────
  // ── Phase 634: Bütçe-Fiili Varyans Analizi ────────────────────────────────
  const [p634Period, setP634Period] = useState<'this_month'|'last_month'|'ytd'>('this_month');
  // ── Phase 635: Kur Değerleme (FX Revaluation) ─────────────────────────────
  // Kur Değerleme: açık döviz pozisyonu (foreign tutar) + defterdeki kur — editlenebilir,
  // settings/fxRevaluation'da saklanır. Güncel kur canlı TCMB'den (exchangeRates).

  const [fxRefreshing, setFxRefreshing] = useState(false);
  
  const fxSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const updateFx = (field: keyof typeof fxPos, value: number) => {
    setFxPos(prev => {
      const next = { ...prev, [field]: value };
      if (fxSaveTimer.current) clearTimeout(fxSaveTimer.current);
      fxSaveTimer.current = setTimeout(() => {
        void setDoc(doc(db, 'settings', 'fxRevaluation'), { ...next, updatedAt: serverTimestamp() }, { merge: true }).catch(() => {});
      }, 600);
      return next;
    });
  };
  const refreshFxRates = async () => {
    setFxRefreshing(true);
    try {
      const res = await fetch('/api/settings/exchange-rates');
      const data = await res.json();
      if (data?.rates?.USD) { setExchangeRates(data.rates); storeSetRates(data.rates); }
    } catch { /* başarısızsa mevcut kalır */ }
    setFxRefreshing(false);
  };
  // ── Phase 636: SGK/Net Bordro Hesaplama Motoru ────────────────────────────
  const [p636Month, setP636Month] = useState(()=>bugunAnahtari().slice(0, 7));
  // ── Phase 637: Kapasite Planlama ──────────────────────────────────────────
  const [p637Horizon, setP637Horizon] = useState<'7d'|'30d'|'90d'>('30d');
  // ── Phase 638: Otomatik Ödeme Eşleştirme ──────────────────────────────────
  const [p638Running, setP638Running] = useState(false);
  // ── Phase 639: İade & Kredi Notu ──────────────────────────────────────────
  const [p639Returns, setP639Returns] = useState<Array<{id:string;orderId:string;customerName:string;reason:string;amount:number;status:'Bekliyor'|'Onaylandı'|'Reddedildi';createdAt:string}>>([]);
  // ── Phase 640: Tekrarlayan Fatura / Abonelik ───────────────────────────────
  const [p640Subs, setP640Subs] = useState<Array<{id:string;customerName:string;amount:number;frequency:'Aylık'|'3 Aylık'|'Yıllık';nextDate:string;status:'Aktif'|'Pasif'|'İptal'}>>([]);
  const [p640ShowForm, setP640ShowForm] = useState(false);
  const [p640Draft, setP640Draft] = useState({customerName:'',amount:'',frequency:'Aylık' as 'Aylık'|'3 Aylık'|'Yıllık',nextDate:bugunAnahtari()});
  // ── Phase 641: Denetim İzi (Audit Trail) ──────────────────────────────────

  // ── Phase 642: Garanti Takip ───────────────────────────────────────────────
  const [p642Warranties, setP642Warranties] = useState<Array<{id:string;productName:string;sku:string;serialNo:string;customerName:string;purchaseDate:string;warrantyMonths:number;status:'Aktif'|'Sona Erdi'|'Talep Açık'}>>([]);
  const [p642ShowForm, setP642ShowForm] = useState(false);
  const [p642Draft, setP642Draft] = useState({productName:'',sku:'',serialNo:'',customerName:'',purchaseDate:bugunAnahtari(),warrantyMonths:'12'});
  // ── Phase 643: Şirketlerarası İşlemler ────────────────────────────────────
  const [p643Txns, setP643Txns] = useState<Array<{id:string;from:string;to:string;amount:number;currency:'TRY'|'USD'|'EUR';desc:string;date:string;status:'Bekliyor'|'Netleştirildi'}>>([]);
  const [p643ShowForm, setP643ShowForm] = useState(false);
  const [p643Draft, setP643Draft] = useState({from:'Cetpa A.Ş.',to:'Cetpa Lojistik Ltd.',amount:'',currency:'TRY' as 'TRY'|'USD'|'EUR',desc:'',date:bugunAnahtari()});
  // ── Phase 644: MRP / Malzeme İhtiyaç Planlaması ───────────────────────────
  const [p644Horizon, setP644Horizon] = useState(30);

  // ── Phase 645–650 state ───────────────────────────────────────────────────


  // ── Phase 649: Subscribe to webhookConfigs collection ────────────────────

  // ── Phase 632: Konsolidasyon & Holding Raporu ─────────────────────────────
  // p632Consolidation kaldırıldı — hiç render edilmeyen hardcoded dummy veriydi.
  // ── Phase 547: Fetch bank accounts + fixed assets for Bilanço ───────────

  // ── Phase 548: Fetch expense claims (masraf) ───────────────────────────

  // ── Phase 591: Oto. Fatura planları — KALICI (autoInvoiceSchedules; p640
  //    Tekrarlayan Fatura'nın recurringBilling'inden BİLEREK ayrı, şema farklı) ──

  // ── Phase 612: Satın alma bütçesi — KALICI (purchaseBudgets, 2026-07-21) ──

  // ── Phase 608: RFQ teklif karşılaştırma — KALICI (rfqQuotes, 2026-07-21) ──

  // ── Phase 627: Tedarikçi riskleri — KALICI (supplierRisks, 2026-07-21) ────

  // ── Phase 588+579: Konsinye + Lot/Parti — KALICI (2026-07-21) ─────────────

  // ── Phase 584: Devam eden sayım oturumu — reload'da kaldığı yerden (tek-seferlik) ──
  useEffect(() => {
    if (veriSekme !== 'inventory' || p584Active) return;
    void (async () => {
      try {
        const snap = await getDocs(collection(db, 'stockCountSessions'));
        const s = snap.docs[0];
        if (s) {
          const data = s.data() as { items?: typeof p584CountItems };
          if (data.items?.length) { setP584CountItems(data.items); setP584SessionId(s.id); setP584Active(true); }
        }
      } catch { /* çevrimdışı vb. — sessiz geç */ }
    })();
  }, [veriSekme]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Phase 625: Gelir/Gider bütçe — KALICI (revExpBudgets, ay-bazlı doc) ───

  // ── Phase 636: Bordro hesabı — son koşu geri yüklenir (payrollRuns) ───────

  // ── Phase 638: Banka eşleştirme — son koşu geri yüklenir (bankMatchRuns) ──

  // ── Phase 587: Kalite kontrol çeklisti — KALICI (qualityChecklist) ────────

  // ── Phase 573: Fiyat kuralları — KALICI (pricingRules, 2026-07-21) ────────

  // ── Phase 552: Fetch time & attendance when on IK tab ────────────────────

  // ── Phase 554: Fetch WMS bins when on lojistik/wms tab ──────────────────

  // ── Phase 549: Fetch RMA/İade requests ──────────────────────────────────

  // ── Phase 543: Subscribe to vergiTakvimi when on dashboard ───────────────

  // ── Phase 100: In-App Email Compose ──────────────────────────────────────
  const [emailCompose, setEmailCompose] = useState<{ open: boolean; to: string; name: string; subject: string; body: string }>({
    open: false, to: '', name: '', subject: '', body: ''
  });
  const [emailSending, setEmailSending] = useState(false);
  // ── Phase 101: Order Activity Timeline ───────────────────────────────────
  type TimelineEntry = { action: string; actor: string; ts: number; note?: string };
  // ── Phase 102: Quick PO prefill ──────────────────────────────────────────
  const [quickPOProduct, setQuickPOProduct] = useState<{ name: string; sku: string } | null>(null);
  // ── Phase 110: AP Tracker — purchase orders for accounting ───────────────
  const [apPurchaseOrders, setApPurchaseOrders] = useState<AlisSiparisiSatiri[]>([]);
  const [apCurrency, setApCurrency] = useState<'TRY' | 'USD' | 'EUR'>('TRY');
  // ── Phase 111: Support Tickets ────────────────────────────────────────────
  const [supportTickets, setSupportTickets] = useState<Array<{
    id: string; title: string; customerName: string; orderId?: string;
    priority: 'low' | 'medium' | 'high'; status: 'open' | 'in_progress' | 'resolved';
    createdAt?: unknown; assignedTo?: string; description?: string;
  }>>([]);
  // ── Phase 112: RMA / Returns ──────────────────────────────────────────────
  const [returnModal, setReturnModal] = useState<{ open: boolean; order: Order | null }>({ open: false, order: null });
  const [returnReason, setReturnReason] = useState('');
  const [returnItems, setReturnItems] = useState<string>('');
  const [returnAmount, setReturnAmount] = useState<number>(0);
  const [returnSubmitting, setReturnSubmitting] = useState(false);
  // ── Phase 115: Email Campaign Manager ────────────────────────────────────
  // ── Phase 116: Contract Management ────────────────────────────────────────
  const [contracts, setContracts] = useState<Array<{
    id: string; customerName: string; title: string; value: number;
    startDate: string; endDate: string; status: string; autoRenew: boolean;
  }>>([]);
  // ── Phase 121: Leave Management ──────────────────────────────────────────
  const [leaveRequests, setLeaveRequests] = useState<Array<{
    id: string; employeeId: string; employeeName: string;
    type: 'annual' | 'sick' | 'unpaid' | 'other';
    startDate: string; endDate: string; days: number;
    status: 'pending' | 'approved' | 'rejected'; reason?: string;
  }>>([]);
  const [showLeaveForm, setShowLeaveForm] = useState(false);
  const [leaveForm, setLeaveForm] = useState({ employeeName: '', type: 'annual' as 'annual' | 'sick' | 'unpaid' | 'other', startDate: '', endDate: '', reason: '' });
  // ── Phase 117: Payroll ────────────────────────────────────────────────────
  const [payrollMonth, setPayrollMonth] = useState(() => bugunAnahtari().slice(0, 7));
  const [payrollView, setPayrollView] = useState<'summary' | 'detail'>('summary');
  // ── Phase 118: Bank Reconciliation ───────────────────────────────────────
  const [bankBalance, setBankBalance] = useState<number>(NaN); // ekstre bakiyesi girilene dek BİLİNMİYOR — ₺0 değil (Faz 3, 2026-09-13)
  const [bankBalanceDraft, setBankBalanceDraft] = useState('');
  const [bankBalanceEditing, setBankBalanceEditing] = useState(false);
  const [reconMonth, setReconMonth] = useState(() => bugunAnahtari().slice(0, 7));
  // ── Phase 119: Recurring Order Templates ─────────────────────────────────
  const [recurringOrders, setRecurringOrders] = useState<Array<{
    id: string; templateName: string; customerName: string; totalPrice: number;
    frequency: 'weekly' | 'monthly' | 'quarterly'; nextDue: string; active: boolean;
  }>>([]);
  // ── Phase 122: Price Override Approval ──────────────────────────────────
  const [priceOverrides, setPriceOverrides] = useState<Array<{
    id: string; requestedBy: string; customerName: string;
    productName: string; standardPrice: number; requestedPrice: number;
    reason: string; status: 'pending' | 'approved' | 'rejected';
    createdAt: unknown;
  }>>([]);
  // ── Phase 113: Budget vs Actuals ─────────────────────────────────────────
  type BudgetEntry = { dept: string; budgetTRY: number };
  const [budgets, setBudgets] = useState<BudgetEntry[]>([]);
  const [allBudgetsFirestore, setAllBudgetsFirestore] = useState<Record<string, BudgetEntry[]>>({});
  const [budgetDraft, setBudgetDraft] = useState<Record<string, string>>({});
  const [budgetMonth, setBudgetMonth] = useState(() => bugunAnahtari().slice(0, 7));
  // Sync budgets state when month selector or Firestore data changes
  useEffect(() => {
    setBudgets(allBudgetsFirestore[budgetMonth] ?? []);
  }, [budgetMonth, allBudgetsFirestore]);
  const [butceCurrency, setButceCurrency] = useState<'TRY' | 'USD' | 'EUR'>('TRY');
  // Kategori chip'leri YALNIZCA envanterdeki gerçek ürünlerden türer —
  // categories koleksiyonundaki dummy/eski kayıtlar filtreye sızamaz.
  // (firestoreCategories ürün formu dropdown'ı için ayrıca duruyor.)
  const inventoryCategories = [...new Set(
    inventory.map(i => i.category).filter((c): c is string => !!c)
  )].sort((a, b) => a.localeCompare(b, 'tr'));
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  // Genel aramadan (⌘K) ürün açma isteği: Stok ekranı SKU'yu arama kutusuna yazar. `sayac` aynı ürüne art arda iki tıklamayı da
  // yeni istek yapar. Stok sekmesinden çıkınca silinir (sonradan sekmeye dönünce eski arama geri gelmesin).
  const [stokAramaIstegi, setStokAramaIstegi] = useState<{ sku: string; sayac: number } | null>(null);
  useEffect(() => { if (activeTab !== 'inventory') setStokAramaIstegi(null); }, [activeTab]);
  // Panodaki durum etiketinden gelen istek: Siparişler o durum süzülü açılır. Sipariş sekmesinden çıkınca silinir.
  const [siparisDurumIstegi, setSiparisDurumIstegi] = useState<string | null>(null);
  useEffect(() => { if (activeTab !== 'orders') setSiparisDurumIstegi(null); }, [activeTab]);
  // Zildeki onay bildiriminden gelen istek: Onay Yönetimi o talebin penceresini açar. Sekmeden çıkınca ve oturumdaki
  // kullanıcı değişince silinir.
  const [acilacakTalepId, setAcilacakTalepId] = useState<string | null>(null);
  useEffect(() => { if (activeTab !== 'onaylar') setAcilacakTalepId(null); }, [activeTab]);
  useEffect(() => { setAcilacakTalepId(null); }, [user?.uid]);
  // 08.12.2026: Stok sayfasının hareket kartı aldığı listenin TAMAMINI basar; kart `InventoryView` içinde kesilene kadar
  // sayfaya en yeni dilim gider (eskiden sorgudaki sırasız 200). Raporlar ve Yönetim `inventoryMovements`ın tamamını alır.
  const stokSayfasiHareketleri = React.useMemo(() => inventoryMovements.slice(0, STOK_SAYFASI_HAREKET_SAYISI), [inventoryMovements]);

  // ── Confirmation Modal state (replaces PIN + window.confirm) ──────────────
  /**
   * Onay diyalogu - App kokunde bir kez mount edilen <GlobalConfirm /> uzerinden.
   *
   * Eskiden App.tsx kendi yerel onay state'ini ve modal render'ini tasiyordu,
   * yani uygulamada IKI ayri onay altyapisi vardi (GlobalConfirm zaten mount
   * ediliyordu). Artik tek kaynak var. `openConfirm`'un imzasi bilerek KORUNDU:
   * AdminPage/OrdersPage/CRMPage'e prop olarak geciyor ve 15+ cagri noktasi bu
   * callback bicimini kullaniyor - mekanizma birlesti, cagri noktalarina
   * dokunulmadi.
   */
  const openConfirm = (opts: {
    title: string;
    message: string;
    confirmLabel?: string;
    variant?: 'danger' | 'default';
    onConfirm: () => void;
  }) => {
    void confirmAction({
      title: opts.title,
      message: opts.message,
      confirmLabel: opts.confirmLabel,
      variant: opts.variant,
    }).then(ok => { if (ok) opts.onConfirm(); })
      // onConfirm eskiden tıklama işleyicisinde SENKRON çağrılıyordu; hata
      // atarsa konsola düşerdi. Promise zincirinde aynı hata "unhandled
      // rejection" olup sessizleşir — açıkça yakalıyoruz.
      .catch(err => console.error('[openConfirm] onConfirm hata verdi:', err));
  };

  const DEPOTS = {
    eski_sanayi: { name: 'Eski Sanayi', lat: 36.9081, lng: 30.6956 },
    havalimani: { name: 'Havalimanı', lat: 36.8985, lng: 30.8005 }
  };
  const [selectedDepot, setSelectedDepot] = useState<'eski_sanayi' | 'havalimani'>('eski_sanayi');

  // --- Route Optimizer State ---
  const [routeStops, setRouteStops] = useState<RouteStop[]>([]);
  const [isRouteOptimized, setIsRouteOptimized] = useState(false);

  // --- Auth & User Profile ---
  // OTURUM AÇILIŞI (şartname «kayıt kapanışı ve kuruş» A2 + R1–R5′, 2026-10-17). Her açılış TURU (dinleyici turu ya da «Yeniden dene»)
  // bir numara alır (`acilisTuruRef`); kullanıcı, rol, rol durumu ve kiracı kimliği yalnız tur GÜNCELKEN yazılır (R2″) — `!u` turu ve
  // çıkış numarayı artırıp bekleyen yeniden denemeyi iptal eder, bayat tur kapanmış oturumu geri açmaz. Turun başında rol açılış
  // varsayılanına, durum `'bekliyor'`a döner: kabuk çözüm bitene kadar yükleniyor görünümüdür (önceki oturumun rolü görünmez).
  // Çözüm denemesi YAZMAZ, sonuç döner: kayıt okundu → rol (R3: rol ÖNCE atanır, son giriş yazımı ARDINDAN, düşerse yalnız günlük);
  // kayıt yok → sahip kurulumu (R5′: rol yalnız `setDoc` BAŞARILIYSA) ya da kayıtsız hesap (A2 c); ret → sınıf (R2: 403 + `mfaRequired`
  // → doğrulama; diğer her ret → en çok üç kendiliğinden yeniden deneme, sonra `'okunamadi'`). Hiçbir yolda sessizce Admin ya da
  // Sales atanmaz. Günlük yalnız durum kodunu yazar (R4: e-posta / kimlik YOK).
  useEffect(() => {
    /** Tur hâlâ güncel mi (R2″): numarası son tur VE kimlikteki hesap aynı. */
    const turGuncel = (tur: number, u: User): boolean => tur === acilisTuruRef.current && auth.currentUser?.uid === u.uid;
    /** İptal edilebilir bekleme: süre dolunca `true`; `!u` turu / çıkış / yeni tur iptal ederse `false` (tur biter). */
    const iptalliBekle = (ms: number): Promise<boolean> => new Promise(coz => {
      const zamanlayici = setTimeout(() => { yenidenDenemeRef.current = null; coz(true); }, ms);
      yenidenDenemeRef.current = { iptal: () => { clearTimeout(zamanlayici); yenidenDenemeRef.current = null; coz(false); } };
    });

    type ProfilDenemesi =
      | { tur: 'cozuldu'; rol: UserRole | null; companyId: string; ikiAdimBekliyor: boolean; davetHatasi: string | null; kvkkOnayli: boolean;
          sonGiris: { ref: ReturnType<typeof doc>; veri: Record<string, unknown> } | null }
      | { tur: 'kayitsiz'; davetHatasi: string | null }
      | { tur: 'ret'; sinif: ReturnType<typeof profilHatasiSinifi>; davetHatasi: string | null };

    /** Çözümün TEK denemesi — durum YAZMAZ (yazım turun sonunda, tur güncelse). «Yeniden dene» de bunun tamamını koşar. */
    const profilDenemesi = async (u: User): Promise<ProfilDenemesi> => {
      let davetHatasi: string | null = null;
      try {
        // 2FA: kullanıcının 2FA'sı açık ama oturum doğrulanmamışsa challenge sür. `getMfaStatus` fırlatmaz (kalıcı hatada
        // «kapalı» döner); doğrulama kararını asıl veren aşağıdaki okumanın 403 + `mfaRequired` yanıtıdır (R2).
        let ikiAdimBekliyor = false;
        try {
          const mfa = await getMfaStatus();
          ikiAdimBekliyor = mfa.enabled && !mfa.verified;
        } catch { /* status alınamazsa engelleme */ }
        // ── Bekleyen daveti UYGULA (users dokumani OKUNMADAN once) ──────────
        // Sunucu users/{uid}'e role + companyId yaziyor; sirayi boyle kurunca
        // asagidaki mevcut mantik hicbir ozel dal gerektirmeden davetteki rolu
        // okuyor. Ters sırada davetli henüz kaydı olmayan hesap sayılır ve
        // oturumu kapatılırdı (kayıtsız hesap dalı, şartname «kayıt kapanışı» A2).
        if (!u.isAnonymous && getPendingInvite()) {
          const davet = await redeemPendingInvite(authFetch);
          if (davet && davet.ok === false) {
            // Sessizce yutma: kullanici neden hala rolsuz oldugunu bilmeli.
            console.warn('[invite] Davet uygulanamadi:', davet.error);
            davetHatasi = davet.error;
          }
        }

        // Kendi profili. «Kayıt yok» YALNIZ sunucunun 404'üdür (`getDoc`, durum koduyla — R2′); başka her ret fırlar ve aşağıda
        // sınıflandırılır. Eskiden HER hata «iki adımlı doğrulama bekliyor» sayılıyor, rol atanmıyor, `Sales` kalıyordu (R yolu 1).
        const userRef = doc(db, 'users', u.uid);
        const userSnap = await getDoc(userRef);

        // Giriş konumu ARTIK TAHMİN EDİLMİYOR (2026-08-11).
        // Eskiden her girişte ipapi.co'ya IP ile konum sorulur, CSP bunu engellediği
        // için `catch` bloğu sabit 'Antalya, TR' yazardı. Sonuç: giriş kayıtlarında
        // HİÇ ÖLÇÜLMEMİŞ bir konum gerçekmiş gibi duruyordu — güvenlik incelemesinde
        // "kullanıcı Antalya'dan giriş yaptı" diye okunan bu kayıt uydurmaydı.
        // Ayrıca her girişte kullanıcının IP'si 3. partiye gidiyordu.
        // Konum bilinmiyorsa bilinmiyor yazılır; uydurma veri kayıttan iyidir.
        const location = 'Bilinmiyor';
        const userData = {
          name: u.displayName || 'Anonymous',
          email: u.email || '',
          photoURL: u.photoURL || '',
          lastLogin: serverTimestamp(),
          device: navigator.userAgent,
          location
        };

        if (!userSnap.exists() && u.email === 'orcncetin@gmail.com') {
          // (a) Sahip hesabının kurulum dalı. Sunucuda kayıt kapısı (server.ts `kendiKaydiniAcmaEngeli`) kendi belgesini açmayı yalnız
          // doğrulanmış süper yönetici e-postasına bırakır; gövdedeki rol alanını rol yükseltme kapısı (`guardRoleEscalation`) artık
          // süper yöneticinin KENDİ belgesinde muaf tutar (R5′ — eski «rol yükseltme kapısı DEĞİŞMEDİ» notu geçersiz: o kapı bu yazımı
          // 403'le kesiyor, rol hiç atanmıyordu — R yolu 3). Rol (Admin, `'cozuldu'`) yalnız yazım BAŞARILIYSA döner: düşerse istisna
          // aşağıdaki sınıflandırmaya gider (403 + `mfaRequired` → doğrulama; 403 `KAYIT_YOK` dâhil diğer her ret → yeniden deneme).
          const role = 'Admin';
          await setDoc(userRef, { ...userData, role, createdAt: serverTimestamp() });
          return { tur: 'cozuldu', rol: role as UserRole, companyId: u.uid, ikiAdimBekliyor, davetHatasi, kvkkOnayli: false, sonGiris: null };
        }
        if (!userSnap.exists()) return { tur: 'kayitsiz', davetHatasi };

        const rawRole = userSnap.data()?.role as string | undefined;
        // Sahip hesabı (mevcut kayıt için de) — role alanı boşsa/silinmişse bile bu e-posta kendi uygulamasından kilitlenmesin.
        // Rolü olmayan başka hesap sessizce 'Sales'e DÜŞMEZ: `null` → «rol atanmamış» ekranı (veri de başlamaz — `veriOturumu`).
        const rol: UserRole | null = u.email === 'orcncetin@gmail.com' && !rawRole
          ? UserRole.Admin
          : !u.isAnonymous && !rawRole
            ? null
            : (u.isAnonymous ? 'Admin' : rawRole) as UserRole;
        // Gerçek companyId = users/{uid}.companyId ?? uid (davet edilen üyeler için).
        const companyId = (userSnap.data()?.companyId as string) || u.uid;
        const kvkkOnayli = userSnap.data()?.kvkkOnaySurumu === KVKK_ONAY_SURUMU;
        return { tur: 'cozuldu', rol, companyId, ikiAdimBekliyor, davetHatasi, kvkkOnayli, sonGiris: { ref: userRef, veri: userData } };
      } catch (e) {
        return { tur: 'ret', sinif: profilHatasiSinifi(e), davetHatasi };
      }
    };

    /**
     * (c) KAYITSIZ HESAP — şartname «kayıt kapanışı» A2 (2026-10-17, kullanıcı kararı «kapat»). Bekleyen davet (b) çözüm denemesinde
     * uygulandı: başarılıysa sunucu belgeyi yazmıştır ve bu dala hiç gelinmez. Buraya gelen hesabın CETPA'da kullanıcı kaydı YOK:
     * eskiden istemci `role: 'Sales'` ile kendi belgesini yazıp hesabı açıyordu (internetteki herkes Google ile ilk girişte hesap sahibi
     * oluyordu). Artık: `users` YAZILMAZ, kimlik hesabı yalnız BU girişte açıldığı kesinse silinir (`hesapBuGiristeAcildi`), oturum her
     * durumda kapanır, giriş ekranı nedeni söyler. Anonim hesap da bu dala düşer (eski «anonim → Admin» kurulumu kalktı).
     * Silme / çıkış kendi `null` turunu doğurur (tur numarası ilerler): bu dalın son yazımları tur numarasına değil, BAŞKA bir hesabın
     * oturum açmamış olmasına bakar — yazdıkları zaten oturumu kapatır.
     */
    const kayitsizHesabiKapat = async (u: User, davetHatasi: string | null): Promise<void> => {
      const baskaHesapAcik = () => !!auth.currentUser && auth.currentUser.uid !== u.uid;
      setInviteError(null);           // davetin hatası aşağıdaki iletide; «rol atanmamış» ekranına taşınmaz
      setMfaChallenge(false);
      if (hesapBuGiristeAcildi(u, Date.now())) {
        try {
          await deleteUser(u);
        } catch (e) {
          // Silinemedi (ör. ağ): oturum yine kapanır; hesap kayıtsız kalır, sunucu ona hiçbir veri vermez.
          console.warn('[giriş] kayıtsız yeni hesap silinemedi:', e);
        }
      }
      if (baskaHesapAcik()) return;
      try {
        await signOut(auth);
      } catch (e) {
        console.error('[giriş] kayıtsız hesabın oturumu kapatılamadı:', e);
      }
      if (baskaHesapAcik()) return;
      const tr = dilRef.current === 'tr';
      const ileti = tr ? KAYITSIZ_HESAP_ILETISI.tr : KAYITSIZ_HESAP_ILETISI.en;
      setAuthMode('signin');
      setResetSent(false);
      setAuthError(davetHatasi ? `${tr ? 'Davet uygulanamadı' : 'The invitation could not be applied'}: ${davetHatasi} ${ileti}` : ileti);
      setShowLoginPage(true);
      // Oturum yukarıda kapatıldı; Firebase'in `null` turu bu dalın beklemeleri sırasında araya girmiş olabilir — burada `u`
      // YAZILMAZ (turun başında yazılan kullanıcı da geri alınır), yoksa kapanmış oturum geri açılırdı.
      setUser(null);
      storeSetUser(null);
      storeSetCompanyId(null);
      setRolDurumu('bekliyor');
      setIsAuthReady(true);
    };

    /** Bir açılış turu: deneme → (gerekirse bekle, yeniden dene) → sonucu yaz. Bayat tur hiçbir şey yazmadan biter (R2″). */
    const turuKos = async (u: User, tur: number): Promise<void> => {
      for (let deneme = 0; ; deneme++) {
        const s = await profilDenemesi(u);
        if (!turGuncel(tur, u)) return;
        if (s.tur === 'kayitsiz') { await kayitsizHesabiKapat(u, s.davetHatasi); return; }
        if (s.tur === 'ret') {
          console.error('[açılış] profil okunamadı', s.sinif.durum);
          const bekleme = s.sinif.tur === 'yeniden' ? ROL_YENIDEN_DENEME_MS[deneme] : undefined;
          if (bekleme !== undefined) {
            if (!(await iptalliBekle(bekleme)) || !turGuncel(tur, u)) return;
            continue;
          }
          if (s.davetHatasi) setInviteError(s.davetHatasi);
          if (s.sinif.tur === 'dogrulama') setMfaChallenge(true);   // doğrulama penceresi AÇIKÇA (getMfaStatus düşmüş olsa da)
          setRolDurumu(s.sinif.tur === 'dogrulama' ? 'dogrulama' : 'okunamadi');
          setUser(u);
          storeSetUser(u);
          storeSetCompanyId(null);   // kiracı bilinmiyor: tahmin (uid) YAZILMAZ
          setIsAuthReady(true);
          return;
        }
        // Kayıt okundu (ya da sahip kurulumu yazıldı): rol ÖNCE atanır (R3).
        setMfaChallenge(s.ikiAdimBekliyor);
        if (s.davetHatasi) setInviteError(s.davetHatasi);
        if (s.rol === null) {
          setRoleMissing(true);
        } else {
          // roleMissing'i burada da temizle — aksi halde rol'süz bir hesaptan çıkıp AYNI SEKMEDE rolü düzgün bir hesapla giriş
          // yapan biri, bir önceki oturumdan kalan bayrakla yanlışlıkla engellenir (code-review bulgusu).
          setRoleMissing(false);
          setUserRole(s.rol);
          storeSetRole(s.rol);
        }
        setRolDurumu('cozuldu');
        setKvkkOnayli(s.kvkkOnayli);
        setUser(u);
        storeSetUser(u);
        storeSetCompanyId(s.companyId);
        setIsAuthReady(true);
        // Son giriş yazımı rolden SONRA ve rolü geri almadan (R3): eskiden önce koşuyor, düşünce fırlatıyor, rol hiç atanmıyordu
        // (R yolu 2). Sonucu beklenmez — yanıt gecikse de kabuk açılır; ret yalnız günlüğe (durum kodu) yazılır.
        const sonGiris = s.sonGiris;
        if (sonGiris) {
          void updateDoc(sonGiris.ref, sonGiris.veri).catch((e: unknown) => {
            console.error('[açılış] son giriş yazılamadı', profilHatasiSinifi(e).durum);
          });
        }
        return;
      }
    };

    // «Yeniden dene» (R2″): aynı çözümün TAMAMI yeni bir turla; çözüm sürerken pasif (ikinci tıklama ikinci tur başlatmaz).
    profiliYenidenCozRef.current = (u: User) => {
      if (rolCozumSuruyorRef.current || cikisSuruyorRef.current || auth.currentUser?.uid !== u.uid) return;   // çıkış sürerken de pasif (İ2-a)
      yenidenDenemeRef.current?.iptal();
      const tur = ++acilisTuruRef.current;
      rolCozumSuruyorRef.current = true;
      setRolCozumSuruyor(true);
      void turuKos(u, tur).finally(() => {
        if (tur !== acilisTuruRef.current) return;   // tur bayatladı: bayrağı yeni tur / çıkış zaten sıfırladı
        rolCozumSuruyorRef.current = false;
        setRolCozumSuruyor(false);
      });
    };

    const unsubscribe = onAuthStateChanged(auth, (u) => {
      const tur = ++acilisTuruRef.current;
      yenidenDenemeRef.current?.iptal();   // önceki turun bekleyen yeniden denemesi biter (R2″)
      rolCozumSuruyorRef.current = false;
      setRolCozumSuruyor(false);
      // Önceki oturumun rolü TAŞINMAZ: oturum kapandığında (`handleLogout` dışından da gelebilir: başka sekmeden çıkış, belirteç
      // iptali) ve yeni turun başında rol açılış varsayılanına, durum `'bekliyor'`a döner.
      setUserRole(UserRole.Sales);
      storeSetRole(UserRole.Sales);
      setRoleMissing(false);
      setInviteError(null);   // önceki oturumun davet gerekçesi de taşınmaz (aynı sekmede giren başka hesabın ekranında görünmesin)
      setRolDurumu('bekliyor');
      // KVKK onayı hesaba aittir: yeni turun profili okunana kadar bilinmez, önceki hesabın açık penceresi kapanır.
      setKvkkOnayli(null);
      setShowKvkkModal(false);
      // Şirket Bilgileri'nde dokunulan alanlar sonraki oturumun formuna ve kayıt yamasına TAŞINMAZ (çıkış ve hesap değişimi).
      setCompanySettings({});
      if (!u) {
        setUser(null);
        storeSetUser(null);
        storeSetCompanyId(null);
        setIsAuthReady(true);
        return;
      }
      // Kullanıcı turun BAŞINDA yazılır (tur güncel): kabuk değil, yükleniyor görünümü çizilir (`'bekliyor'`); veri kapısı kapalı.
      setUser(u);
      storeSetUser(u);
      storeSetCompanyId(null);
      // Tur beklenmez: yeniden deneme beklemeleri (1 + 3 + 9 sn) dinleyiciyi tutmasın; sonraki tur bu turu bayatlatır (R2″).
      void turuKos(u, tur);
    });
    return () => unsubscribe();
  }, []);

  // --- Real-time Logo & Settings ---
  

  // --- AI Config (Gemini key) ---
  

  // --- Real-time Mikro & Luca Settings ---
  

  // --- GIB connection status + Branch names for order form ---
  

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;

    if (file.size > 2 * 1024 * 1024) {
      toast(currentT.logo_size_error, 'error');
      return;
    }

    setIsUploadingLogo(true);
    try {
      const logoRef = ref(storage, `settings/logo`);
      await uploadBytes(logoRef, file);
      const url = await getDownloadURL(logoRef);

      await setDoc(doc(db, 'settings', 'app'), { logoUrl: url }, { merge: true });
      setLogoUrl(url);
      logAuditAction(currentT.logo_update, currentT.logo_updated);
      toast(currentT.logo_update_success, 'success');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'settings/app');
      toast(currentT.logo_upload_failed, 'error');
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleLogin = async () => {
    setAuthError(null);
    const provider = new GoogleAuthProvider();
    provider.setCustomParameters({ prompt: 'select_account' });

    try {
      await signInWithPopup(auth, provider);
    } catch (error) {
      const code = (error as Record<string, unknown>)?.code as string | undefined;

      // Popup flow can fail in Safari/strict privacy/adblock contexts.
      if (code === 'auth/popup-blocked' || code === 'auth/cancelled-popup-request') {
        try {
          await signInWithRedirect(auth, provider);
          return;
        } catch (redirectError) {
          console.error("Redirect login error:", redirectError);
        }
      }

      if (code === 'auth/unauthorized-domain') {
        const currentDomain = window.location.hostname;
        toast(
          currentLanguage === 'tr'
            ? `"${currentDomain}" Firebase Auth için yetkili değil. Firebase Console > Authentication > Settings > Authorized domains altına "${currentDomain}" ekleyin.`
            : `"${currentDomain}" is not authorized for Firebase Auth. Add "${currentDomain}" in Firebase Console > Authentication > Settings > Authorized domains.`,
          'error'
        );
      } else if (code === 'auth/operation-not-allowed') {
        toast(
          currentLanguage === 'tr'
            ? "Google ile giriş Firebase Authentication ayarlarında etkin değil. Sign-in method altından Google provider'ı aktif edin."
            : "Google sign-in is not enabled in Firebase Authentication. Enable the Google provider under Sign-in method.",
          'error'
        );
      } else if (code === 'auth/popup-closed-by-user') {
        toast(currentLanguage === 'tr' ? 'Giriş penceresi kapatıldı.' : 'The sign-in popup was closed.', 'info');
      } else if (code === 'auth/admin-restricted-operation') {
        // Firebase konsolunda «Oluşturmayı etkinleştir» kapalıysa (şartname «kayıt kapanışı» A5) istemci yeni hesap AÇAMAZ —
        // Google ile ilk giriş bu kodla düşer. Kayıtsız hesabın oturum açılışındaki iletisiyle AYNI; bekleyen davet varsa davetliye
        // özel ileti (İ1-a).
        setAuthError(kisitliIslemIletisi(currentLanguage));
      } else {
        toast(
          currentLanguage === 'tr'
            ? `Google ile giriş başarısız: ${code || 'bilinmeyen-hata'}`
            : `Google sign-in failed: ${code || 'unknown-error'}`,
          'error',
        );
      }
      console.error("Login error:", error);
    }
  };

  const handleEmailSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);

    if (!emailLogin.email || !emailLogin.password) {
      setAuthError(currentLanguage === 'tr' ? 'E-posta ve şifre gerekli.' : 'Email and password are required.');
      return;
    }

    setIsEmailLoginLoading(true);
    try {
      await signInWithEmailAndPassword(auth, emailLogin.email.trim(), emailLogin.password);
    } catch (error) {
      const code = (error as Record<string, unknown>)?.code as string | undefined;
      if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setAuthError(currentLanguage === 'tr' ? 'E-posta veya şifre hatalı.' : 'Invalid email or password.');
      } else if (code === 'auth/invalid-email') {
        setAuthError(currentLanguage === 'tr' ? 'Geçersiz e-posta adresi.' : 'Invalid email address.');
      } else if (code === 'auth/too-many-requests') {
        setAuthError(currentLanguage === 'tr' ? 'Çok fazla deneme yapıldı. Lütfen daha sonra tekrar deneyin.' : 'Too many attempts. Please try again later.');
      } else {
        setAuthError(currentLanguage === 'tr' ? `Giriş başarısız: ${code || 'bilinmeyen-hata'}` : `Sign in failed: ${code || 'unknown-error'}`);
      }
      console.error('Email login error:', error);
    } finally {
      setIsEmailLoginLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const tr = currentLanguage === 'tr';
    if (!emailLogin.email.trim()) {
      setAuthError(tr ? 'E-posta adresi gerekli.' : 'Email address is required.');
      return;
    }
    setIsEmailLoginLoading(true);
    try {
      await sendPasswordResetEmail(auth, emailLogin.email.trim());
      setResetSent(true);
    } catch (error) {
      const code = (error as Record<string, unknown>)?.code as string | undefined;
      if (code === 'auth/user-not-found') {
        // Don't reveal if email exists for security
        setResetSent(true);
      } else {
        setAuthError(tr ? 'Sıfırlama e-postası gönderilemedi.' : 'Could not send reset email.');
      }
    } finally {
      setIsEmailLoginLoading(false);
    }
  };

  useEffect(() => {
    getRedirectResult(auth).catch((error) => {
      // Yönlendirmeli Google girişi (açılır pencere engelliyse) yeni hesapta da `handleLogin` ile AYNI kodla düşer (A5); sayfa
      // yeniden yüklendiği için giriş ekranı açılır ki ileti görünsün.
      if ((error as Record<string, unknown>)?.code === 'auth/admin-restricted-operation') {
        setAuthError(kisitliIslemIletisi(dilRef.current));   // bekleyen davet varsa davetliye özel ileti (İ1-a)
        setShowLoginPage(true);
      }
      console.error('Redirect result error:', error);
    });
  }, []);

  const handleLogout = async () => {
    if (isGuestMode) {
      setIsGuestMode(false);
      setUser(null);
      storeSetUser(null);
      return;
    }
    // Sunucu çıkışı (çerez silme + yenileme belirteci iptali) `signOut`tan ÖNCE ve BEKLENEREK gider; kimlik
    // sarmalayıcısına uğramaz: eskiden `signOut`tan sonra `authedFetch` ile atılıyordu, kullanıcı yokken sarmalayıcı
    // fırlatıyor ve istek HİÇ gitmiyordu (oturum çerezi silinmiyor, yenileme belirteçleri iptal edilmiyordu;
    // 2026-10-09). Önce beklenmesinin nedeni: iptal uid bazlı ve küreseldir; yanıt gecikirken kullanıcı aynı hesapla
    // yeniden girseydi yeni oturumun belirteci de iptal olurdu. Modülde 5 sn süre sınırı var, asla fırlatmaz.
    // Süren açılış turu (ya da «Yeniden dene») BAYATLAR ve bekleyen yeniden denemesi iptal edilir (R2″): çıkış sürerken dönen bir
    // profil okuması kapanmış oturumu geri açmaz. Çıkış bayrağı turdan ÖNCE kurulur: çıkış sürerken basılan «Yeniden dene» yeni tur
    // ALMAZ (İ2-a; yoksa çıkışın bayatlattığı turu geçip Yönetici kabuğunu açıyordu). Bayrak `finally`de sıfırlanır (hata verse de).
    // Kimlik belirteci isteğe eklenir (H17, 2026-10-21): dış rol akış açmadığı için oturum çerezi YOK; sunucu kullanıcıyı Bearer'dan
    // tanır, iptali ve yenileme belirteci iptalini ancak böyle yazar. Belirteç en çok 2 sn beklenir (alınamazsa istek belirteçsiz
    // gider), istek kalan 3 sn ile sınırlı: toplam en çok 5 sn. `authedFetch` KULLANILMAZ (2026-10-09 gerekçesi, yukarıda).
    cikisSuruyorRef.current = true;
    try {
      acilisTuruRef.current += 1;
      yenidenDenemeRef.current?.iptal();
      const cikanKullanici = auth.currentUser;
      const belirtec = await cikisBelirteciAl(cikanKullanici ? () => cikanKullanici.getIdToken() : undefined);
      const sunucuCikisi = await cikisIstegiGonder(fetch, CIKIS_SURE_SINIRI_MS - CIKIS_BELIRTEC_SURE_SINIRI_MS, belirtec);
      if (!sunucuCikisi) console.warn('[handleLogout] sunucu çıkışı başarısız — oturum çerezi silinmemiş / yenileme belirteçleri iptal edilmemiş olabilir');
      try {
        await signOut(auth); // await: oturum kapanışı tamamlanmadan state temizlenmesin
      } catch (e) { console.error('[handleLogout]', e); }
      // Yerel durum + SSE oturum cookie'sini temizle (bayat veri kalmasın).
      setUser(null);
      storeSetUser(null);
      storeSetCompanyId(null);
      resetStream(); // SSE bağlantısı + bellekteki kiracı verisini temizle
      resetLazyCollections(); // tembel koleksiyon kapıları da başa alınsın
      // Rol de açılış varsayılanına döner: aynı sekmede rolü yazılmayan sonraki giriş önceki rolü (ör. Dealer) devralmasın
      // (oturum dinleyicisinin `!u` dalıyla aynı üç satır — orası `handleLogout` dışından gelen çıkışları kapsar).
      setUserRole(UserRole.Sales);
      storeSetRole(UserRole.Sales);
      setRoleMissing(false);
      setInviteError(null);
      setRolDurumu('bekliyor');   // R1: çıkışta rol durumu da başa döner
    } finally {
      cikisSuruyorRef.current = false;
      rolCozumSuruyorRef.current = false;
      setRolCozumSuruyor(false);
    }
  };

  // --- Data Fetching ---
  useEffect(() => {
    const user = veriOturumu;   // veri kapısı (R1′): rol çözülmeden (`'cozuldu'` değilken) hiçbir dinleyici kurulmaz
    if (!isAuthReady || !user || !userRole) return;
    if (mfaChallenge) return; // 2FA doğrulanana kadar tenant verisi yüklenmez
    if (disRol) return; // dış rol (B2B / Bayi): ERP verisi dinlenmez, akış bağlantısı açılmaz (şartname dış-rol-kapanışı D5)

    // Data is scoped by companyId (= uid of the account owner).
    // Documents without a companyId field are legacy/test data and are excluded.
    const companyId = storeCompanyId ?? user.uid;

    const leadsQuery = (userRole === UserRole.Admin || userRole === UserRole.Manager)
      ? query(collection(db, 'leads'), where('companyId', '==', companyId))
      : query(collection(db, 'leads'), where('companyId', '==', companyId), where('assignedTo', '==', user.uid));
    const unsubLeads = onSnapshot(leadsQuery, (snapshot) => {
      setLeads(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Lead)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'leads', auth.currentUser?.uid));

    const ordersQuery = (userRole === UserRole.Dealer)
      ? query(collection(db, 'orders'), where('companyId', '==', companyId), where('assignedTo', '==', user.uid))
      : query(collection(db, 'orders'), where('companyId', '==', companyId));
    const unsubOrders = onSnapshot(ordersQuery, (snapshot) => {
      setOrders(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Order)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'orders', auth.currentUser?.uid));

    const unsubInventory = onSnapshot(query(collection(db, 'inventory'), where('companyId', '==', companyId)), (snapshot) => {
      const items = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryItem));
      setInventory(items);

      // Düşük stok bildirimi: ürün-başına DEĞİL, TEK ÖZET bildirim (günde bir).
      // Önceki sürüm her düşük-stok ürün için ayrı POST atıyordu; 2000+ ürün
      // kritik olunca sunucuyu boğan bir fırtına yaratıyordu (429/503).
      const uid = auth.currentUser?.uid;
      const lowCount = items.filter(i => (i.stockLevel ?? 0) <= (i.lowStockThreshold ?? 5)).length;
      const DAY = 24 * 60 * 60 * 1000;
      const last = Number(sessionStorage.getItem('lowStockNotifyAt') || 0);
      if (uid && lowCount > 0 && Date.now() - last > DAY) {
        sessionStorage.setItem('lowStockNotifyAt', String(Date.now()));
        void addDoc(collection(db, 'notifications'), {
          userId: uid,
          title: currentLanguage === 'tr' ? 'Düşük Stok Uyarısı' : 'Low Stock Alert',
          message: currentLanguage === 'tr'
            ? `${lowCount} ürün kritik stok seviyesinde.`
            : `${lowCount} product(s) at critical stock level.`,
          type: 'warning', read: false, createdAt: serverTimestamp(),
        }).catch(() => { /* non-critical */ });
      }
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'inventory', auth.currentUser?.uid));


    const unsubWarehouses = onSnapshot(collection(db, 'warehouses'), (snapshot) => {
      setWarehouses(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Warehouse)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'warehouses', auth.currentUser?.uid));

    // ARAÇ + KONUM STOKLARI — 2026-08-24'e kadar HİÇ ABONE OLUNMUYORDU.
    //
    // QR Depo/Araç Transfer sistemi (Vehicle tipi, locationStocks koleksiyonu,
    // TransferScanPanel, LocationStockReport) yazıldı ve sunucu tarafı çalışıyor:
    // OrdersPage araç ekleyince `addDoc('vehicles')` BAŞARILI oluyor. Ama hiçbir
    // dinleyici bu iki koleksiyonu okumadığı için liste boş kalıyor ve sayfa
    // yenilense de asla dolmuyordu — özellik sessizce ölüydü.
    //
    // Neden gözden kaçtı: dinleyiciler yarım kalmış bir refactor'ün dosyasında
    // (`src/hooks/useDataSync.ts`, 2026-08-25'te SİLİNDİ) YAZILMIŞ
    // ama o dosya HİÇBİR YERDEN import edilmiyor (ölü kod). Canlı dinleyiciler
    // bu dosyada duruyor ve o ikisi buraya hiç kopyalanmamış.
    //
    // dbClient tarafında ek bir sonuç daha var: abonesi olmayan koleksiyon SSE
    // `colls` listesine hiç girmediği için sunucu o koleksiyonun verisini zaten
    // hiç göndermiyordu.
    const unsubVehicles = onSnapshot(collection(db, 'vehicles'), (snapshot) => {
      setVehicles(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Vehicle)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'vehicles', auth.currentUser?.uid));

    const unsubLocationStocks = onSnapshot(collection(db, 'locationStocks'), (snapshot) => {
      setLocationStocks(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as LocationStock)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'locationStocks', auth.currentUser?.uid));

    // 08.12.2026: sorguda sırasız limit(200) vardı. dbClient sınırı önbellek sırasıyla keser: hareketlerin belirsiz 200'ü
    // geliyor, yeni kayıt (önbelleğin sonuna düşer) hiç görünmüyor, raporlar eksik veriyle hesaplanıyordu. Tamamı alınır,
    // yeniden eskiye sıralanır; Stok sayfasına giden dilim `stokSayfasiHareketleri`.
    const unsubMovements = onSnapshot(query(collection(db, 'inventoryMovements'), where('companyId', '==', companyId)), (snapshot) => {
      setInventoryMovements(hareketleriYenidenEskiye(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as InventoryMovement))));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'inventoryMovements', auth.currentUser?.uid));

    const unsubConsignments = onSnapshot(query(collection(db, 'consignments'), where('companyId', '==', companyId)), (snapshot) => {
      setConsignments(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Consignment)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'consignments', auth.currentUser?.uid));

    // Phase 615 üretim kalite metrikleri — KALICI (2026-07-21)
    const unsubProductionMetrics = onSnapshot(query(collection(db, 'productionMetrics'), where('companyId', '==', companyId)), (snapshot) => {
      setP615Metrics(snapshot.docs.map(doc => ({ id: doc.id, ...(doc.data() as Record<string, unknown>) } as {id:string;date:string;line:string;total:number;defects:number;rework:number})));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'productionMetrics', auth.currentUser?.uid));

    const unsubDiscrepancies = onSnapshot(query(collection(db, 'stockDiscrepancies'), where('companyId', '==', companyId), where('resolved', '==', false), limit(100)), (snapshot) => {
      setStockDiscrepancies(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as StockDiscrepancy)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'stockDiscrepancies', auth.currentUser?.uid));

    const unsubEmployees = onSnapshot(collection(db, 'employees'), (snapshot) => {
      setEmployees(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Employee)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'employees', auth.currentUser?.uid));

    const unsubPayrolls = onSnapshot(collection(db, 'payrolls'), (snapshot) => {
      setPayrolls(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Payroll)));
    }, () => { /* non-critical */ });

    const unsubShipments = onSnapshot(collection(db, 'shipments'), (snapshot) => {
      setShipments(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() } as Shipment)));
    }, (error) => importedLogFirestoreError(error, OperationType.LIST, 'shipments', auth.currentUser?.uid));

    // auditLog aboneliği ayrı, admin sekmesine gate'li bir effect'te (aşağıda)

    // ── Phase 110: Fetch purchaseOrders for AP Tracker ───────────────────────
    const unsubAPOrders = onSnapshot(collection(db, 'purchaseOrders'), (snapshot) => {
      setApPurchaseOrders(snapshot.docs.map(d => alisSiparisiSatiri(d.id, d.data())));
    }, () => { /* non-critical */ });

    // ── Phase 111: Support Tickets ────────────────────────────────────────────
    const unsubTickets = onSnapshot(query(collection(db, 'supportTickets'), limit(100)), (snapshot) => {
      setSupportTickets(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as typeof supportTickets[number])));
    }, () => { /* non-critical */ });

    // ── Phase 116: Contracts ──────────────────────────────────────────────────
    const unsubContracts = onSnapshot(collection(db, 'contracts'), (snapshot) => {
      setContracts(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as typeof contracts[number])));
    }, () => { /* non-critical */ });

    // ── Phase 119: Recurring Orders ───────────────────────────────────────────
    const unsubRecurring = onSnapshot(collection(db, 'recurringOrders'), (snapshot) => {
      setRecurringOrders(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as typeof recurringOrders[number])));
    }, () => { /* non-critical */ });

    // ── Phase 121: Leave Requests ─────────────────────────────────────────────
    const unsubLeave = onSnapshot(query(collection(db, 'leaveRequests'), limit(100)), (snapshot) => {
      setLeaveRequests(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as typeof leaveRequests[number])));
    }, () => { /* non-critical */ });

    // ── Phase 122: Price Override Approvals ──────────────────────────────────
    const unsubPriceOverrides = onSnapshot(query(collection(db, 'priceOverrides'), limit(100)), (snapshot) => {
      setPriceOverrides(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as typeof priceOverrides[number])));
    }, () => { /* non-critical */ });

    // ── Phase 145: App-level quotations for Reports Dashboard ─────────────────
    const unsubAppQuotations = onSnapshot(query(collection(db, 'quotations'), limit(200)), (snapshot) => {
      setAppQuotations(snapshot.docs.map(d => ({ id: d.id, ...d.data() } as Quotation)));
    }, () => { /* non-critical */ });

    // ── userPrefs listener — dark mode, notif prefs, starred orders, quick note, recently viewed ──
    const unsubUserPrefs = onSnapshot(doc(db, 'userPrefs', user.uid), (snap) => {
      if (!snap.exists()) return;
      const d = snap.data();
      // exists() geçildi ama data()'nın imzası yine de undefined dönebiliyor;
      // gerçek guard koy — `!` ile bastırma.
      if (!d) return;
      // darkModeRef.current — closure'daki bayat `darkMode` DEĞİL. Böylece bayrak
      // yalnız değer GERÇEKTEN farklıysa set edilir; setDarkMode state'i
      // değiştirir, [darkMode] effect'i koşar ve bayrağı temizler.
      if (d.darkMode !== undefined && d.darkMode !== darkModeRef.current) { darkModeFromServerRef.current = true; setDarkMode(d.darkMode as boolean); }
      if (d.notifPrefs) setNotifPrefs(d.notifPrefs as Record<string, boolean>);
      if (typeof d.quickNote === 'string') setQuickNote(d.quickNote);
      if (Array.isArray(d.recentlyViewed)) setRecentlyViewed(d.recentlyViewed);
    }, () => { /* non-critical */ });

    // ── Monthly targets listener ──────────────────────────────────────────────
    const unsubTargets = onSnapshot(doc(db, 'settings', 'targets'), (snap) => {
      if (!snap.exists()) return;
      // Silinen ay dokümanda `null` olarak durur (bkz. saveMonthlyTarget) — `hedefleriOku`
      // null/0/negatif/okunamayan değeri hedef SAYMAZ. Eski `d[curKey] !== undefined` kapısı
      // hem null'ı hedef sanıyor hem de anahtar YOKKEN state'i hiç sıfırlamıyordu: hedef
      // silindikten sonra kart eski yüzdeyi çizmeye devam ediyordu.
      const hedefler = hedefleriOku(snap.data());
      setMonthlyTargets(hedefler);
      const curKey = bugunAnahtari().slice(0, 7);
      setMonthlyTarget(hedefler[curKey] ?? 0);     // 0 = "hedef yok" (hedefGerceklesme oranı null döner)
    }, () => { /* non-critical */ });

    // ── Budget vs Actuals listener ────────────────────────────────────────────
    const unsubBudgets = onSnapshot(doc(db, 'settings', 'budgets'), (snap) => {
      if (!snap.exists()) return;
      setAllBudgetsFirestore(snap.data() as Record<string, BudgetEntry[]>);
    }, () => { /* non-critical */ });

    return () => {
      unsubLeads();
      unsubOrders();
      unsubInventory();
      unsubWarehouses();
      unsubVehicles();
      unsubLocationStocks();
      unsubMovements();
      unsubConsignments();
      unsubProductionMetrics();
      unsubDiscrepancies();
      unsubEmployees();
      unsubPayrolls();
      unsubShipments();
      unsubAPOrders();
      unsubTickets();
      unsubContracts();
      unsubRecurring();
      unsubLeave();
      unsubPriceOverrides();
      unsubAppQuotations();
      unsubUserPrefs();
      unsubTargets();
      unsubBudgets();
    };
  }, [veriOturumu, userRole, isAuthReady, storeCompanyId, mfaChallenge, disRol]);

  // ── auditLog: yalnızca Admin > Denetim Kaydı açıkken dinle ────────────────
  useEffect(() => {
    if (!veriOturumu || disRol || activeTab !== 'admin') return;
    const companyId = storeCompanyId ?? veriOturumu.uid;
    const unsub = onSnapshot(
      query(collection(db, 'auditLog'), where('companyId', '==', companyId), orderBy('timestamp', 'desc'), limit(100)),
      (snapshot) => setAuditLogs(snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }))),
      (error) => importedLogFirestoreError(error, OperationType.LIST, 'auditLog', auth.currentUser?.uid)
    );
    return () => unsub();

  }, [veriOturumu, activeTab, storeCompanyId, disRol]);

  // ── Phase extended collections — Firestore subscriptions ─────────────────
  useEffect(() => {
    if (!veriOturumu || disRol) return;
    const u: (() => void)[] = [];
    // Bkz. lazyCollections.ts — modül-özel koleksiyonlar ilgili sekme açılana
    // kadar dinlenmez. Tüm dinleyicilerin AYNI kararı vermesi için ortak kapı.
    const sub = (col: string, setter: (d: unknown[]) => void) => {
      if (!koleksiyonAktif(col, activeTab)) return;
      u.push(onSnapshot(collection(db, col), s => setter(s.docs.map(d => ({ id: d.id, ...d.data() }))), () => setter([])));
    };

    sub('projectCosts',    (d) => setP582Projects(d as typeof p582Projects));
    sub('workflowTasks',   (d) => setP595Tasks(d as typeof p595Tasks));
    sub('revenueContracts',(d) => setP597Contracts(d as typeof p597Contracts));
    sub('capacityLines',   (d) => setP605Capacity(d as typeof p605Capacity));
    sub('projectTimelines',(d) => setP618Projects(d as typeof p618Projects));
    sub('demandRequests',  (d) => setP621Demands(d as typeof p621Demands));
    sub('letterOfCredit',  (d) => setP623LCs(d as typeof p623LCs));
    sub('productionOrders',(d) => setP624Orders(d as typeof p624Orders));
    sub('urunAgaclari',    (d) => setUrunAgaclari(d as typeof urunAgaclari));
    sub('returns',         (d) => setP639Returns(d as typeof p639Returns));
    sub('recurringBilling',(d) => setP640Subs(d as typeof p640Subs));
    sub('warranties',      (d) => setP642Warranties(d as typeof p642Warranties));
    sub('intercompanyTxns',(d) => setP643Txns(d as typeof p643Txns));

    return () => u.forEach(fn => fn());
  }, [veriOturumu?.uid, activeTab, disRol]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Customer Risk Scoring — writes to customerRisks collection ──────────
  useEffect(() => {
    if (!veriOturumu || leads.length === 0) return;   // veri kapısı (R1′)
    // Günlük throttle: SSE her snapshot'ta leads referansını yeniler; throttle
    // olmadan her yüklemede 187 PUT atılıp gereksiz yük oluşuyordu.
    const lastRisk = Number(sessionStorage.getItem('riskScoreAt') || 0);
    if (Date.now() - lastRisk < 24 * 60 * 60 * 1000) return;
    // Debounce: only run 3 s after last lead/order change to avoid write storms
    const timer = setTimeout(async () => {
      sessionStorage.setItem('riskScoreAt', String(Date.now()));
      const now = new Date();
      for (const lead of leads) {
        try {
          const customerOrders = orders.filter(
            o => o.leadId === lead.id || o.customerName === lead.name
          );
          const totalBalance = customerOrders
            .filter(o => o.status !== 'Delivered' && o.status !== 'Cancelled')
            .reduce((sum, o) => sum + (Number(o.totalPrice) || 0), 0);

          // Overdue: orders past their payment term date
          let daysAllowed = 30;
          if (lead.paymentTerms) {
            const match = lead.paymentTerms.match(/\d+/);
            if (match) daysAllowed = parseInt(match[0], 10);
          }
          const overdueCount = customerOrders.filter(o => {
            if (o.status === 'Delivered' || o.status === 'Cancelled') return false;
            // TARIH COZULEMEZSE SIPARIS GECIKMIS SAYILMAZ, "BUGUN" SAYILMAZ
            // (2026-08-24 tarih denetimi). Eskiden `new Date(syncedAt || now)`
            // vardi: pazaryeri siparislerinde (Shopify/Trendyol/Hepsiburada)
            // syncedAt ALANI YOK, dolayisiyla siparis tarihi BUGUN oluyordu ->
            // vade her zaman gelecekte -> 120 gun gecikmis bir siparis bile
            // ASLA gecikmis sayilmiyordu. Bu sayi kalici `customerRisks`
            // riskScore'una yaziliyor, yani hata veritabanina isleniyordu.
            // Ayrica `createdAt` bir Timestamp ORNEGI oldugunda `new Date(x)`
            // Invalid Date verir (sinifin toString/valueOf'u yok).
            // `zamanMs`'in kabul ettiği birlik tipi (ZamanBenzeri) dışa aktarılmıyor;
            // imzadan türetiliyor ki alanlar `unknown` kalmasın.
            const oAny = o as unknown as { createdAt?: Parameters<typeof zamanMs>[0]; syncedAt?: Parameters<typeof zamanMs>[0] };
            const siparisMs = zamanMs(oAny.createdAt) ?? zamanMs(oAny.syncedAt);
            if (siparisMs === null) return false;   // tarihi bilinmiyor -> gecikmis SAYMA
            const due = new Date(siparisMs);
            due.setDate(due.getDate() + daysAllowed);
            return now > due;
          }).length;

          const creditLimit = Number(lead.creditLimit) || 0;
          const utilisation = creditLimit > 0 ? Math.min(totalBalance / creditLimit, 1) : 0;

          // Risk score 0–100: weighted sum of utilisation, overdue, and order count
          const riskScore = Math.min(
            Math.round(utilisation * 50 + overdueCount * 20 + (customerOrders.length > 10 ? 10 : 0)),
            100
          );

          // İzlenecek bir şey yoksa (sipariş yok + bakiye 0 + limit 0) yazma —
          // gereksiz kayıt/PUT'tan kaçın.
          if (customerOrders.length === 0 && totalBalance === 0 && creditLimit === 0) continue;

          await setDoc(doc(db, 'customerRisks', lead.id), {
            customerId: lead.id,
            customerName: lead.name,
            company: lead.company || '',
            currentBalance: totalBalance,
            creditLimit,
            riskScore,
            overdueOrders: overdueCount,
            totalOrders: customerOrders.length,
            updatedAt: serverTimestamp(),
          }, { merge: true });
        } catch {
          // Non-critical — risk panel will show stale data
        }
      }
    }, 3000);
    return () => clearTimeout(timer);
  }, [leads, orders, veriOturumu]);

  // --- Reports Filters ---
  // Nearest-neighbor TSP heuristic starting from Antalya (Eski Sanayi) depot
  const handleBuildRoute = () => {
    const eligible = orders.filter(o => o.location && sevkiyatiSuruyor(o));
    if (eligible.length === 0) {
      toast(currentT.no_active_orders_to_route, 'info');
      return;
    }
    const stops: RouteStop[] = eligible.map(o => ({
      orderId: o.id,
      customerName: o.customerName,
      address: teslimatAdresiMetni(o) || 'Unknown Address',
      location: o.location!,
      status: o.status,
      estimatedMinutes: 0,
      sequence: 0,
    }));
    const optimized = optimizeRoute(stops, DEPOTS[selectedDepot]);
    setRouteStops(optimized);
    setIsRouteOptimized(true);
  };

  const handleClearRoute = () => {
    setRouteStops([]);
    setIsRouteOptimized(false);
  };

  const handleAddShipmentSubmit = async (formData: Partial<Shipment>) => {
    if (!user) return;
    try {
      if (editingShipmentId) {
        await updateDoc(doc(db, 'shipments', editingShipmentId), {
          ...formData,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, 'shipments'), {
          ...formData,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp()
        });
      }
      setEditingShipmentId(null);
      setIsAddingShipment(false);
    } catch (error) {
      handleFirestoreError(error, editingShipmentId ? OperationType.UPDATE : OperationType.CREATE, 'shipments');
    }
  };

  const handleAddLead = async (data: NewLeadData) => {
    if (!user) return;

    // Duplicate onleme: VKN (rakam-disi karakterler yok sayilarak normalize) ->
    // case-insensitive isim/sirket. PurchasingModule'deki tedarikci deseniyle
    // ayni oncelik sirasi (VKN en guvenilir kimlik, isim en zayif).
    const normalizeVkn = (v?: string) => (v || '').replace(/\D/g, '');
    const vkn = normalizeVkn(data.taxId);
    const nameKey = data.name.trim().toLowerCase();
    const companyKey = (data.company || '').trim().toLowerCase();
    const existingLead = leads.find(l => {
      const lVkn = normalizeVkn((l as unknown as { taxId?: string }).taxId);
      if (vkn && lVkn === vkn) return true;
      const lName = (l.name || '').trim().toLowerCase();
      if (nameKey && lName === nameKey) return true;
      const lCompany = ((l as unknown as { company?: string }).company || '').trim().toLowerCase();
      if (companyKey && lCompany && lCompany === companyKey) return true;
      return false;
    });
    if (existingLead) {
      toast(
        currentLanguage === 'tr'
          ? `Bu VKN/isimde bir kayıt zaten var: "${existingLead.name}". Lütfen mevcut kaydı düzenleyin.`
          : `A record with this tax ID/name already exists: "${existingLead.name}". Please edit the existing record instead.`,
        'error'
      );
      return;
    }

    // Gemini AI (lead skorlama) yalnizca kullanici aydinlatma metni + kullanim
    // kosullarini onaylamissa calisir - onay yoksa modal gosterilir ve lead
    // AI skorlamasi olmadan (0 / not yok) olusturulur; CRM'in temel islevi
    // (lead ekleme) bir AI onay karari yuzunden engellenmez.
    const useAi = aiConsentChecked && aiConsentGiven;
    if (aiConsentChecked && !aiConsentGiven) setShowAiConsentModal(true);

    setIsScoring(true);
    try {
      // AI hatası adayı ENGELLEMEZ ve sahte puan yazmaz: aday onaysız yolla aynı biçimde (puan 0, AI notu yok) kaydedilir.
      const ai = await adayAiAlanlari(data, useAi, scoreLead);
      const docRef = await addDoc(collection(db, 'leads'), {
        ...data, status: 'New', score: ai.score,
        notes: ai.notes,
        companyId: storeCompanyId ?? user?.uid ?? 'guest',
        assignedTo: user?.uid ?? 'guest', createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
        customerType: 'B2B' as const,
      });
      createNotification(
        currentLanguage === 'tr' ? 'Yeni Müşteri Adayı' : 'New Lead',
        `${data.name}${data.company ? ` — ${data.company}` : ''} ${currentLanguage === 'tr' ? 'eklendi' : 'added'}${ai.bildirimEki}`,
        'info'
      ).catch(() => {});
      if (ai.puanAlinamadi) {
        toast(currentLanguage === 'tr' ? 'AI puanı alınamadı, aday puansız kaydedildi.' : 'AI score unavailable; the lead was saved without a score.', 'error');
      }
      if (leadFromOrderRef.current) {
        const freshLead = { id: docRef.id, ...data, status: 'New' as const, score: ai.score, assignedTo: user?.uid ?? 'guest', customerType: 'B2B' as const };
        // Pencere müşteri bilgisini seçili müşteriden kendisi doldurur.
        setSelectedLead(freshLead as unknown as Lead);
        leadFromOrderRef.current = false;
      }
      setIsAddingLead(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'leads');
    } finally {
      setIsScoring(false);
    }
  };

  // ── Generic sort helper ──────────────────────────────────────────────────

  /** Kaydı süren siparişin kimliği — başarısız denemeden sonraki yeniden denemede AYNI doküman yazılsın diye. */
  const bekleyenSiparisKimligiRef = useRef<string | null>(null);
  const handleAddOrder = async (
    newOrder: Partial<Order>,
    orderLineItems: OrderLineItem[],
    tutarlar: SiparisTutarlari
  ) => {
    // Müşterisiz / kalemsiz sipariş KAYDEDİLMEZ (pencere de denetler; burası ikinci kapı). Eskiden 'Unknown Customer' adıyla,
    // kalemsiz ve ₺0 tutarlı sipariş yazılıyor, faturalıysa 0 TL'lik yevmiye fişi oluşuyordu.
    const customerName = (selectedLead ? selectedLead.name : newOrder.customerName ?? '').trim();
    if (!customerName) throw new Error(currentLanguage === 'tr' ? 'Müşteri adı boş.' : 'Customer name is empty.');
    if (orderLineItems.length === 0) throw new Error(currentLanguage === 'tr' ? 'Sipariş kalemi yok.' : 'The order has no items.');

    // Pre-generate the Firestore doc ref so its ID can be reused as a stable order reference.
    // Kimlik, kayıt BAŞARILI olana kadar aynı kalır: yazım sunucuya ulaşıp yanıtı kaybolursa (bağlantı kopması, 502) pencere
    // "kaydedilemedi" der ve kullanıcı yeniden dener — yeni kimlik üretilseydi aynı sipariş ikinci kez açılırdı.
    const orderDocRef = bekleyenSiparisKimligiRef.current
      ? doc(collection(db, 'orders'), bekleyenSiparisKimligiRef.current)
      : doc(collection(db, 'orders'));
    bekleyenSiparisKimligiRef.current = orderDocRef.id;
    // Elle açılan siparişin görünen numarası. (Ad tarihsel: bu alan Shopify sipariş no'su için açılmıştı.)
    // 2026-10-02: her sipariş kaydında Shopify'a TASLAK SİPARİŞ gönderimi KALDIRILDI — Cetpa'da elle açılan toptan sipariş
    // çevrim içi mağazanın siparişi değildir; mağaza kapalı / bağlı değilken her kayıtta "Shopify taslağı oluşturulmadı"
    // hatası basıyordu. Mağaza siparişleri ters yönde, webhook ile gelir (Online Siparişler).
    const shopifyOrderId = `SHP-${orderDocRef.id.slice(0, 8).toUpperCase()}`;

    {
      // Tutarlar PENCEREDEN, tek hesaptan gelir (utils/siparisler/siparisKalemFiyati.siparisTutarlari): matrah + KDV = toplam.
      // Eskiden burada `toplam = Σ fiyat × miktar` KDV DÂHİL sayılıp matrah ondan ayrıştırılıyordu — oysa aynı kalem fiyatı
      // Mikro'ya KDV HARİÇ gidiyor (govdeSiparis `sip_b_fiyat`): 250 × 12 Cetpa'da 3.000, Mikro'da 3.600 oluyordu
      // (kullanıcı 2026-10-03: «hesap hatası var»). Kalem `price`'ı artık HEP KDV hariç net birimdir.
      const { matrah: kdvHaricTutar, kdv: kdvTutari, toplam: finalTotal } = tutarlar;
      if (![kdvHaricTutar, kdvTutari, finalTotal].every(Number.isFinite) || finalTotal <= 0 || kdvTutari < 0) {
        throw new Error(currentLanguage === 'tr' ? 'Sipariş tutarı hesaplanamadı.' : 'The order total could not be calculated.');
      }
      const kdvOran = newOrder.faturali ? (newOrder.kdvOran ?? 20) : 0;
      // Faturasız siparişte KDV YOKTUR — pencere oranı 0 geçer; tutarsız gövde (faturasız + KDV'li) kaydedilmez.
      if (!newOrder.faturali && kdvTutari !== 0) {
        throw new Error(currentLanguage === 'tr' ? 'Faturasız siparişte KDV olamaz.' : 'An order without invoice cannot carry VAT.');
      }

      try {
        // Use setDoc with the pre-generated ref so the doc ID is deterministic
        // trackingNumber is derived from the Firestore doc ID — no random needed
        await setDoc(orderDocRef, {
          ...newOrder,
          shopifyOrderId,
          customerName,
          leadId: selectedLead ? selectedLead.id : null,
          // Müşteri tipi SEÇİLİ MÜŞTERİDEN (rozetler ve segment raporları okur). Eskiden elle açılan siparişe hiç yazılmıyordu;
          // kopyada müşteri değiştirilirse tohumdan gelen eski tip de kalırdı (`...newOrder`'dan SONRA: onu ezer).
          // Müşterisiz (serbest adla) siparişte tip UYDURULMAZ.
          ...(selectedLead?.customerType ? { customerType: selectedLead.customerType } : {}),
          totalPrice: finalTotal,
          lineItems: orderLineItems,
          faturali: newOrder.faturali ?? false,
          // Varsayılan YOK (2026-09-19): eski `|| (faturali ? 'e-fatura' : null)` tip seçilmemiş faturalı siparişi e-Fatura
          // sayıyordu. Form (AddOrderModal) faturalı siparişte tipi zorunlu kılar; tip müşterinin e-Fatura kaydından türer.
          faturaTipi: newOrder.faturali ? (newOrder.faturaTipi ?? null) : null,
          kdvOran,
          kdvHaricTutar,
          kdvTutari,
          trackingNumber: `TRK-${orderDocRef.id.slice(0, 12).toUpperCase()}`,
          location: null,
          companyId: storeCompanyId ?? user?.uid ?? null,
          assignedTo: user?.uid ?? null,
          createdAt: serverTimestamp(),
          syncedAt: serverTimestamp()
        });
        bekleyenSiparisKimligiRef.current = null;   // yazıldı — sonraki sipariş yeni kimlik alır
      } catch (error) {
        // Sipariş YAZILAMADI: fırlat — pencere açık kalır ve nedeni gösterir. Eskiden hata burada yutuluyor, pencere kapanıp
        // form siliniyordu (kullanıcı siparişin kaydedildiğini sanıyordu).
        // DİKKAT: bu dosyadaki `handleFirestoreError` kendisi FIRLATIR (kimlik / e-posta içeren ham JSON ile) — burada o
        // kullanılırsa aşağıdaki okunur neden hiç kurulmaz ve pencere ham JSON basar. Fırlatmayan günlükleyici kullanılır.
        importedLogFirestoreError(error, OperationType.CREATE, 'orders', auth.currentUser?.uid);
        throw new Error(sunucuHataMetni(error) ?? (currentLanguage === 'tr' ? 'sunucuya yazılamadı — bağlantıyı kontrol edip yeniden deneyin.' : 'could not write to the server — check the connection and try again.'));
      }

      // Buradan sonrası sipariş YAZILDIKTAN sonra koşar: hiçbir hata siparişi "kaydedilmedi" gibi göstermez (yeniden
      // denemede mükerrer sipariş açılırdı) — her adım kendi hatasını kullanıcıya bildirir.
      try {
        await createNotification(
          currentLanguage === 'tr' ? 'Yeni Sipariş' : 'New Order',
          currentLanguage === 'tr' ? `${customerName} için yeni sipariş oluşturuldu.` : `New order created for ${customerName}.`,
          'success'
        );

        // Faturalı satışlarda otomatik yevmiye kaydı oluştur
        if (newOrder.faturali) {
          try {
            await addDoc(collection(db, 'journalEntries'), {
              date: bugunAnahtari(),
              fiş: `SIP-${shopifyOrderId}`,
              aciklama: `${customerName} - Faturalı Satış`,
              debitHesap: '120 - Alıcılar',
              alacakHesap: '600 - Yurt İçi Satışlar',
              borc: kdvHaricTutar,
              alacak: kdvHaricTutar,
              kdvOran,
              kategori: 'Satış',
              createdAt: serverTimestamp(),
            });
            if (kdvOran > 0) {
              await addDoc(collection(db, 'journalEntries'), {
                date: bugunAnahtari(),
                fiş: `SIP-${shopifyOrderId}-KDV`,
                aciklama: `${customerName} - KDV %${kdvOran}`,
                debitHesap: '120 - Alıcılar',
                alacakHesap: '391 - Hesaplanan KDV',
                borc: kdvTutari,
                alacak: kdvTutari,
                kdvOran,
                kategori: 'Satış',
                createdAt: serverTimestamp(),
              });
            }
          } catch (journalErr) {
            // SESSİZ DEĞİL (2026-08-22 denetim bulgusu P5→CONFIRMED): faturalı
            // satışın yevmiye kaydı MUHASEBE verisidir; console.warn'u kimse
            // görmez ve fiş eksik kalınca mizan/KDV raporu sessizce yanlış olur.
            // Sipariş oluşturmayı DÜŞÜRMÜYORUZ (satış gerçekleşti) ama kullanıcı
            // fişin oluşmadığını ve elle girmesi gerektiğini görüyor.
            console.error('Yevmiye kaydı oluşturulamadı:', journalErr);
            toast(currentLanguage === 'tr'
              ? `DİKKAT: ${shopifyOrderId} siparişinin yevmiye fişi OLUŞMADI — muhasebeye elle girin.`
              : `WARNING: journal entry for order ${shopifyOrderId} was NOT created — enter it manually.`, 'error');
          }

          // ── Resmi (faturalı) satış → Mikro'ya sipariş kaydı ─────────────────
          // Faturasız işlemler Mikro'ya GİTMEZ — stok takibi yalnızca yerelde
          // kalır (çift stok kontrolü: resmi stok Mikro'da, gayriresmi yerelde).
          if (selectedLead) {
            try {
              const orderForMikro = {
                ...newOrder,
                customerName,
                totalPrice:   finalTotal,
                lineItems:    orderLineItems,
                mikroCariKod: (selectedLead as unknown as Record<string, unknown>).mikroCariKod,
              } as unknown as Record<string, unknown>;
              const { cariResult, orderResult } = await syncOrderWithCari(
                selectedLead as unknown as Record<string, unknown>,
                selectedLead.id,
                orderForMikro,
                orderDocRef.id
              );
              if (orderResult.success) {
                logAuditAction('Mikro Sipariş Kaydı', `${customerName} — resmi sipariş Mikro'ya kaydedildi (${orderResult.mikroEvrakNo ?? 'evrak no yok'})`);
                toast(currentLanguage === 'tr' ? `Sipariş Mikro'ya kaydedildi ✓` : 'Order synced to Mikro ✓', 'success');
              } else if (!orderResult.notConfigured) {
                logAuditAction('Mikro Sipariş Hatası', `${customerName} — ${orderResult.error ?? cariResult.error ?? 'bilinmeyen hata'}`);
                toast(currentLanguage === 'tr' ? `Mikro kaydı başarısız: ${orderResult.error ?? ''}` : `Mikro sync failed: ${orderResult.error ?? ''}`, 'error');
              }
            } catch (mikroErr) {
              console.warn('Mikro sipariş kaydı başarısız:', mikroErr);
            }
          }
        }
      } catch (error) {
        console.error('[handleAddOrder] sipariş sonrası adım başarısız:', error);
        toast(currentLanguage === 'tr' ? 'Sipariş kaydedildi, ancak bildirim / muhasebe adımlarından biri tamamlanamadı.' : 'The order was saved, but a follow-up step (notification / accounting) failed.', 'error');
      }
    }
  };

  // Sipariş kalemlerine göre stok hareketi uygular ve inventoryMovements'a loglar.
  // direction 'out' = sevkiyatta düş, 'in' = iptal/iade'de geri yükle. Idempotent
  // değil — çağıran stockApplied flag'iyle çift uygulamayı engeller.
  const applyOrderStockMovement = async (order: Order, direction: 'out' | 'in', reason: string): Promise<string[]> => {
    const basarisiz: string[] = [];  // stoğu GÜNCELLENEMEYEN ürünler (P1)
    for (const li of (order.lineItems || []) as unknown as Array<Record<string, unknown>>) {
      const invId = li.inventoryId as string | undefined;
      const qty = Number(li.quantity) || 0;
      if (!invId || qty <= 0) continue;
      const inv = inventory.find(i => i.id === invId);
      if (!inv) continue;
      try {
        // Atomik artırma (yarış koşulu yok); 'out' min 0'a clamp'lenir.
        await incrementField('inventory', invId, 'stockLevel', direction === 'out' ? -qty : qty, 0);
        await addDoc(collection(db, 'inventoryMovements'), {
          type: direction, productId: invId,
          productName: inv.name || (li.name as string) || (li.title as string) || invId,
          quantity: qty, reason, orderId: order.id,
          companyId: storeCompanyId ?? user?.uid ?? null,
          timestamp: serverTimestamp(),
        });
      } catch (err) {
        console.error('[applyOrderStockMovement]', err);
        basarisiz.push(inv.name || String(invId));
      }
    }
    return basarisiz;
  };

  // ── e-İrsaliye: mükerrer gönderim kapıları ───────────────────────────────
  // Sunucu rotasında gönderim ÖNCESİ mükerrer kontrolü yok ve gövdedeki `date` her
  // istekte farklı — aynı sevkiyat iki kez POST edilirse Mikro'da İKİ resmî e-İrsaliye
  // oluşur. Üç kapı gerekiyor, üçü de zorunlu:
  //   1. UÇUŞTA olan istek (`eIrsaliyeSurenRef`): yanıt gelmeden ikinci tıklama.
  //      `ref` çünkü kapı SENKRON kapanmalı — state güncellemesi bir sonraki render'a
  //      kadar görünmez, iki hızlı tıklama arasındaki pencereyi kapatmaz.
  //   2. TAMAMLANMIŞ gönderim (`orders.irsaliyeGonderildi` / `irsaliyeNo`):
  //      `irsaliyeSonucunuYaz` yazar, düğmenin görünürlük koşulu okur.
  //   3. TAMAMLANMIŞ gönderim, YEREL kopya bayatlasa da (`eIrsaliyeTamamlananRef`):
  //      düğmenin koşulu YALNIZ `selectedOrder`a bakıyor ve o nesneyi yayan yazıcılar
  //      (durum onayı, düzenleme kaydı) işareti yerelde silebiliyordu; canlı dinleyici
  //      `orders`ı tazeleyene kadar düğme yeniden etkin oluyordu (2026-09-19 delta).
  //      Bu kapı sayfanın yerel kopyasından BAĞIMSIZ: `orders` listesi + oturum içi küme.
  //      Kalıcı çözüm SUNUCUDA: rota `mikroPost`tan önce `shipments/{firebaseId}` damgasına
  //      bakıp 409 dönmeli — iki sekme / iki kullanıcı buradan kapatılamaz (`acikSorular`).
  // Kümeler ve kararlar ORTAK kilit modülünde (2026-10-17, şartname «e-Fatura çift kesim» D11): utils/siparisler/belgeKilidi —
  // e-Fatura AYNI modülü kullanır; burada kopya Set ref YOK. Görsel kilit (`suruyor`) kancanın kendi durumudur.
  const eIrsaliyeKilidi = useBelgeKilidi();
  /** Düğmenin görsel kilidi. id → gönderim sürüyor. */
  const eIrsaliyeGonderiliyor = eIrsaliyeKilidi.suruyor;

  /** Bu sipariş için e-İrsaliye ZATEN kesilmiş mi (canlı liste)? Yerel `selectedOrder` kopyasına GÜVENMEZ; oturum içi
   *  «tamamlandı» kümesi kilidin kendisinde. GÜNCEL depodan okunur (`useDataStore.getState()`, inceleme 1 İ1-6): işleyici onay
   *  penceresinin `onConfirm` kapanışından çağrılır — pencereyi açan çizimin `orders`ı, pencere açıkken gelen yayını (başka sekme
   *  irsaliyeyi kesti) görmezdi. */
  const eIrsaliyeKesilmis = (orderId: string): boolean => {
    const o = useDataStore.getState().orders.find(x => x.id === orderId);
    return !!o && (o.irsaliyeGonderildi === true || !!o.irsaliyeNo);
  };

  /** Kilidi alır; gönderim sürüyorsa ya da belge zaten kesilmişse nedenini döner (çağıran VAZGEÇER). */
  const eIrsaliyeKilidiAl = (orderId: string): 'alindi' | 'suruyor' | 'kesilmis' => eIrsaliyeKilidi.kilit.al(orderId, eIrsaliyeKesilmis(orderId));
  const eIrsaliyeKilidiBirak = (orderId: string) => eIrsaliyeKilidi.kilit.birak(orderId);

  /**
   * Başarılı e-İrsaliye sonucunu siparişe yazar. Sunucu numarayı yalnız `shipments/{id}`'ye
   * yazdığı için `orders` işaretini istemci koyar; işaret konmazsa detaydaki düğme etkin kalır
   * ve aynı sevkiyat ikinci kez resmî belge olarak kesilir.
   *
   * SIRA ÖNEMLİ: oturum içi Set ÖNCE işaretlenir. `updateDoc` başarısız olsa bile (ağ/403)
   * belge Mikro'da KESİLMİŞTİR — kullanıcı "başarısız" sanıp yeniden basarsa mükerrer belge
   * oluşurdu. DB yazımı başarısızsa çağıran yüksek sesle uyarır (sessiz yutma yok).
   */
  const irsaliyeSonucunuYaz = async (orderId: string, d: IrsaliyeYaniti) => {
    const yama = irsaliyeSonucYamasi(d);
    if (!yama) return;
    eIrsaliyeKilidi.kilit.tamamlandi(orderId);
    await updateDoc(doc(db, 'orders', orderId), yama);
    setSelectedOrder(onceki => (onceki && onceki.id === orderId ? { ...onceki, ...yama } : onceki));
  };

  const handleUpdateOrderStatus = async (orderId: string, status: Order['status']) => {
    try {
      // Phase 101: append timeline entry
      const ord101r = orders.find(o => o.id === orderId) as unknown as Record<string, unknown> | undefined;
      const prevTimeline = Array.isArray(ord101r?.timeline)
        ? ord101r!.timeline as { action: string; actor: string; ts: number }[]
        : [];
      const newEntry = { action: `Durum: ${status}`, actor: user?.displayName || user?.email || 'Sistem', ts: Date.now() };
      const updatedTimeline = [...prevTimeline, newEntry];
      await updateDoc(doc(db, 'orders', orderId), { status, timeline: updatedTimeline });
      logAuditAction(currentT.order_status_update, `${currentT.order} #${orderId} ${currentT.order_status_updated_to.replace('{0}', (currentT as Record<string, string>)[status.toLowerCase()] || status)}`);

      // ── Stok hareketi: sevkiyatta düş, iptalde geri yükle (idempotent) ──────
      {
        const ordStk = orders.find(o => o.id === orderId);
        const applied = (ordStk as unknown as Record<string, unknown> | undefined)?.stockApplied === true;
    // BAYRAK YALNIZ TAM BAŞARIDA (2026-08-22 denetim bulgusu P1→CONFIRMED):
    // eskiden satır hatası yutulup (console.error) bayrak KOŞULSUZ true
    // yapılıyordu — stok hiç düşmemişken sipariş "stok uygulandı" sayılıyor,
    // idempotency bayrağı da yeniden denemeyi sonsuza dek engelliyordu.
    // Kısmi başarıda bayrağı yine set ediyoruz (başarılı satırları ikinci kez
    // düşmemek için) ama kullanıcıya YÜKSEK SESLE hangi satırların düşmediğini
    // söylüyoruz — sessiz yanlış stok, gürültülü eksik stoktan kötüdür.
        if (ordStk && !applied && (status === 'Shipped' || status === 'Delivered')) {
          const hatalilar = await applyOrderStockMovement(ordStk, 'out', oc(currentLanguage).sevkiyat);
          await updateDoc(doc(db, 'orders', orderId), { stockApplied: true });
          if (hatalilar.length) toast(currentLanguage === 'tr'
            ? `DİKKAT: ${hatalilar.length} ürünün stoğu düşürülemedi: ${hatalilar.join(', ')} — elle düzeltin.`
            : `WARNING: stock not decremented for ${hatalilar.length} item(s): ${hatalilar.join(', ')} — fix manually.`, 'error');
        } else if (ordStk && applied && status === 'Cancelled') {
          const hatalilar = await applyOrderStockMovement(ordStk, 'in', oc(currentLanguage).siparis_iptali);
          await updateDoc(doc(db, 'orders', orderId), { stockApplied: false });
          if (hatalilar.length) toast(currentLanguage === 'tr'
            ? `DİKKAT: ${hatalilar.length} ürünün stoğu geri yüklenemedi: ${hatalilar.join(', ')} — elle düzeltin.`
            : `WARNING: stock not restored for ${hatalilar.length} item(s): ${hatalilar.join(', ')} — fix manually.`, 'error');
        }
      }

      // ── Notification trigger on key status changes ─────────────────────────
      {
        const ord = orders.find(o => o.id === orderId);
        if (ord) {
          if (status === 'Delivered') {
            createNotification(
              currentLanguage === 'tr' ? 'Sipariş Teslim Edildi' : 'Order Delivered',
              `${ord.customerName} — #${ord.shopifyOrderId ?? orderId.slice(0, 8)} ${currentLanguage === 'tr' ? 'teslim edildi' : 'delivered'} ${paraYaz(ord.totalPrice)}`,
              'success'
            ).catch(() => {});
          } else if (status === 'Shipped') {
            createNotification(
              currentLanguage === 'tr' ? 'Sipariş Kargoya Verildi' : 'Order Shipped',
              `${ord.customerName} — #${ord.shopifyOrderId ?? orderId.slice(0, 8)} ${currentLanguage === 'tr' ? 'kargoya verildi' : 'shipped'}`,
              'info'
            ).catch(() => {});
          } else if (status === 'Cancelled') {
            createNotification(
              oc(currentLanguage).siparis_iptal_edildi,
              `${ord.customerName} — #${ord.shopifyOrderId ?? orderId.slice(0, 8)}`,
              'warning'
            ).catch(() => {});
          }
        }
      }

      // ── 'Kargoda' e-İrsaliye OTOMATİĞİ YOK (2026-09-19 delta bulgusu) ──────
      // Burada bir `status === 'Shipped'` dalı vardı ve e-İrsaliye'yi kendiliğinden
      // kesiyor "sayılıyordu". Gerçekte ÖLÜ KODDU: bu fonksiyonun tek çağıranı
      // DeliveryNoteModal ve sabit `'Delivered'` geçiriyor; kullanıcı durumu 'Kargoda'
      // yapınca SAYFA-YEREL `handleUpdateOrderStatus` (OrdersPage.tsx / CRMPage.tsx)
      // çalışıyor ve e-İrsaliye isteği hiç atılmıyordu ("yazıldı ama bağlanmadı" sınıfı).
      // Ölü dal, canlıymış gibi üstüne kod eklenen bir yanılsama üretiyordu; kaldırıldı.
      // e-İrsaliye'nin TEK çağrı yüzeyi sipariş detayındaki düğme (`handleEIrsaliye`).
      // Otomatiğin gerçekten bağlanması RESMÎ BELGE kesen bir yan etkidir → kullanıcı
      // kararı; `acikSorular`da (sayfa-yerel kopyaların App sürümüyle birleştirilmesi de
      // o işin parçası: yerel kopya `updatedAt`/`deliveredAt`, App sürümü `timeline` yazıyor).

      // Auto-send email + WhatsApp on Shipped / Delivered (fire-and-forget)
      // Çevrim içi mağaza siparişinde ÇALIŞMAZ (şartname online-siparis v2 E3): kargo / teslim bildirimini müşteriye Shopify kendisi yollar — buradan da gönderilirse müşteri aynı olay için iki ileti alır (webhook `customerEmail` / `customerPhone` yazdığı için bu dal kendiliğinden tetiklenirdi).
      const iletiSiparisi = orders.find(o => o.id === orderId);
      if ((status === 'Shipped' || status === 'Delivered') && !magazaSiparisiMi(iletiSiparisi)) {
        const ord  = iletiSiparisi;
        const lead = ord ? leads.find(l => l.id === ord.leadId) : null;
        const toEmail = lead?.email || ord?.customerEmail;
        const toPhone = lead?.phone || ord?.customerPhone;

        if (toEmail && ord) {
          authFetch('/api/email/order-notification', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId, status,
              customerEmail: toEmail,
              customerName:  ord.customerName,
              orderNo:       ord.shopifyOrderId,
              lang:          currentLanguage,
            }),
          }).then(r => r.json())
            .then((d: { success: boolean; notConfigured?: boolean }) => {
              if (d.success) toast(currentLanguage === 'tr' ? 'Bildirim e-postası gönderildi ✓' : 'Notification email sent ✓', 'success');
            }).catch(() => {});
        }

        // WhatsApp notification (fire-and-forget)
        if (toPhone && ord) {
          authFetch('/api/whatsapp/order-notification', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              orderId, status,
              phone:        toPhone,
              customerName: ord.customerName,
              orderNo:      ord.shopifyOrderId,
              lang:         currentLanguage,
            }),
          }).then(r => r.json())
            .then((d: { success: boolean; notConfigured?: boolean }) => {
              if (d.success) toast(currentLanguage === 'tr' ? 'WhatsApp bildirimi gönderildi ✓' : 'WhatsApp notification sent ✓', 'success');
            }).catch(() => {});
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
    }
  };

  // ── Mikro: e-İrsaliye (sipariş detayı düğmesi) ────────────────────────────
  // e-İrsaliye'nin TEK çağrı yüzeyi: depo/KDV/carisi SONRADAN tamamlanan siparişte
  // durumu geri alıp tekrar 'Kargoda' yapmak gerekmesin (3/n açık maddesi).
  const handleEIrsaliye = async (order: Order) => {
    const istek = irsaliyeIstegi(order, leads.find(l => l.id === order.leadId));
    if (!istek.gonderilebilir) {
      if (istek.neden) toast(irsaliyeNedenMetni(istek.neden, currentLanguage), 'error');
      return;
    }
    // Yanıt gelmeden ikinci tıklama = Mikro'da İKİNCİ resmî e-İrsaliye. Düğmenin
    // görünürlük koşulu (`!irsaliyeNo`) burada koruma DEĞİL: numara ancak yanıt
    // döndükten sonra yazılıyor, istek uçarken düğme hâlâ etkin; üstelik o koşul
    // sayfanın BAYAT `selectedOrder` kopyasına bakıyor.
    const kilit = eIrsaliyeKilidiAl(order.id);
    if (kilit === 'suruyor') return;                       // görsel kilit zaten "Gönderiliyor…" diyor
    if (kilit === 'kesilmis') {
      toast(currentLanguage === 'tr'
        ? 'Bu sevkiyat için e-İrsaliye zaten kesildi — ikinci resmî belge oluşmasın diye gönderilmedi.'
        : 'An e-waybill was already issued for this shipment — not sent again to avoid a duplicate official document.', 'info');
      return;
    }
    try {
      const r = await authFetch('/api/mikro/irsaliye/kaydet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(istek.govde),
      });
      const d = await r.json() as IrsaliyeYaniti;
      // `irsaliyeYanitMesaji` notConfigured'da SESSİZ döner — bu, isteği kullanıcı
      // istemeden atan otomatik akış için doğru; ELLE basılan düğme için DEĞİL: kullanıcı
      // tıklayıp ne başarı ne hata görürdü ("sessizce çalışmayan düğme yok" kuralının
      // düğmenin kendi yolunda ihlali).
      const m = irsaliyeYanitMesaji(r.status, d, currentLanguage);
      if (m.tur) {
        toast(m.metin, m.tur);
      } else if (d.notConfigured) {
        toast(currentLanguage === 'tr'
          ? 'Mikro bağlantısı kurulu değil — e-İrsaliye gönderilemedi.'
          : 'Mikro connection is not configured — the e-waybill was not sent.', 'info');
      }
      // Sunucu numarayı `shipments/{firebaseId}`'ye yazıyor, `orders`a DEĞİL — düğmenin
      // görünürlük koşulu kendi başına kapanmaz ve aynı sevkiyat ikinci kez e-İrsaliye
      // olarak kesilebilir. İşareti (ve varsa numarayı) siparişe de yaz.
      try {
        await irsaliyeSonucunuYaz(order.id, d);
      } catch {
        // Belge Mikro'da KESİLDİ ama sipariş işaretlenemedi (ağ/403). Sessiz kalmak ya da
        // yalnız "hata" demek kullanıcıyı yeniden göndermeye iter → mükerrer resmî belge.
        toast(currentLanguage === 'tr'
          ? 'e-İrsaliye Mikro\'da oluşturuldu ama sipariş işaretlenemedi — YENİDEN GÖNDERMEYİN, sayfayı yenileyin.'
          : 'The e-waybill was created in Mikro but the order could not be marked — DO NOT resend, refresh the page.', 'error');
      }
    } catch (e) {
      // Yanıt okunamadı (proxy HTML'i, kopan bağlantı): sunucu isteği tamamlamış ve belgeyi
      // kesmiş OLABİLİR. "Hata" demek yeterli değil — kullanıcı yeniden basarsa mükerrer olur.
      toast(currentLanguage === 'tr'
        ? `e-İrsaliye yanıtı alınamadı (${e instanceof Error ? e.message : String(e)}) — belge Mikro'da kesilmiş OLABİLİR, tekrar göndermeden önce Mikro'dan kontrol edin.`
        : `No response for the e-waybill (${e instanceof Error ? e.message : String(e)}) — the document MAY have been issued in Mikro; check Mikro before resending.`, 'error');
    } finally {
      eIrsaliyeKilidiBirak(order.id);
    }
  };

  // ── e-Fatura: push order to Mikro ────────────────────────────────────────────
  // ÇİFT KESİM KORUMASI (2026-10-17, şartname `.wf/SARTNAME-efatura-cift-kesim.md` § 7 D6 / D8 / D9 / D11):
  //   • Uçuş kilidi e-İrsaliye ile ORTAK modülden (utils/siparisler/belgeKilidi). Eski `faturaLoading` ölüydü (setter'sız yerel
  //     state): düğme yanıt beklerken etkin kalıyor, ikinci tıklama Mikro'da İKİNCİ resmî e-Fatura kesebiliyordu.
  //   • «Kesilmiş mi» CANLI listeden ve sunucu işaretinden (`mikroFaturasiKesilmisOlabilir`); kesin koruma sunucudadır (koşullu
  //     talep — Mikro'ya ikinci istek hiç gitmez). İstemci kilidi ikinci isteği ağa çıkarmaz ve kullanıcıyı yanıltmaz.
  //   • İleti yanıttaki `kod`'dan (`faturaYanitMesaji`); yanıt okunamazsa «kesilmiş OLABİLİR» (e-İrsaliye kalıbı).
  //   • Her yanıttaki güncel işaret yerel duruma yamanır: yayın gelmeden de uyarı / gizleme doğrudur (D8).
  const mikroFaturaKilidi = useBelgeKilidi();
  /** Görsel kilit: id → fatura gönderimi sürüyor (liste ve ayrıntı düğmesi pasif ve «Gönderiliyor…»). */
  const mikroFaturaGonderiliyor = mikroFaturaKilidi.suruyor;
  /** İ3: düğme / seçenek yalnız sunucu kapısından geçen rolde çizilir (ortak uç tablosu; kesebilen çözebilir — D6). */
  const mikroFaturaKesebilir = ucKapisindanGecer(userRole, 'POST /api/mikro/fatura/kaydet');
  const mikroFaturaSonucuCozebilir = ucKapisindanGecer(userRole, 'POST /api/mikro/fatura/sonuc');
  /** Canlı listeye göre faturası kesilmiş OLABİLİR mi — yerel `selectedOrder` kopyasına GÜVENMEZ. GÜNCEL depodan okunur
   *  (inceleme 1, İ1-6): onaydan sonraki yeniden denetim (c) `await confirmAction`'dan SONRA koşar; bu çizimin `orders` kapanışı
   *  pencere açıkken gelen yayını (başka sekme / kullanıcı faturayı kesti ya da gönderiyor) görmez ve istek giderdi. */
  const mikroFaturaKesilmis = (orderId: string): boolean =>
    mikroFaturasiKesilmisOlabilir(useDataStore.getState().orders.find(x => x.id === orderId));
  /** Yanıttaki güncel işareti `orders` ve `selectedOrder` yerel durumuna İŞLEVSEL güncelleyiciyle yamar (D8; araya giren
   *  yazımı ezmez). `null` = işaret yok (geri alındı / çözüldü) → anahtar SİLİNİR. */
  const faturaIsaretiniYama = (orderId: string, isaret: MikroFaturaGonderimi | null, ek: Partial<Order> = {}) => {
    const yamala = (o: Order): Order => {
      const kalan: Order = { ...o };
      delete kalan[FATURA_GONDERIM_ALANI];
      return { ...kalan, ...ek, ...(isaret ? { [FATURA_GONDERIM_ALANI]: isaret } : {}) };
    };
    useDataStore.setState(s => ({ orders: s.orders.map(o => (o.id === orderId ? yamala(o) : o)) }));
    setSelectedOrder(o => (o && o.id === orderId ? yamala(o) : o));
  };
  const faturaKesilmisUyarisi = () => toast(currentLanguage === 'tr'
    ? 'Bu siparişin faturası kesildi ya da gönderim sonucu bekleniyor — ikinci resmî belge oluşmasın diye gönderilmedi.'
    : 'This order was already invoiced or its invoice result is pending — not sent again to avoid a duplicate official document.', 'info');
  const handleMikroFatura = async (order: Order) => {
    if (!mikroFaturaKesebilir) return;   // İ3: bu rolde düğme çizilmez; sunucu da 403 döner
    // (a) SALT-OKUR denetim: gönderim sürüyorsa ya da fatura kesilmiş OLABİLİRSE onay penceresi AÇILMAZ (kilit alınmaz).
    const onDurum = mikroFaturaKilidi.kilit.durum(order.id, mikroFaturaKesilmis(order.id));
    if (onDurum === 'suruyor') return;                     // görsel kilit zaten «Gönderiliyor…» diyor
    if (onDurum === 'kesilmis') { faturaKesilmisUyarisi(); return; }
    try {
      const lead = leads.find(l => l.id === order.leadId);
      // BELGE TİPİ: sipariş üzerindeki seçim → müşterinin e-Fatura kaydı → bilinmiyorsa GÖNDERME (utils/siparisler/
      // belgeTipi). Eski `order.faturaTipi || 'e-arsiv'` tipi bilinmeyen siparişi e-ARŞİV sayıyordu; sunucu ise aynı
      // siparişi e-FATURA sayıyordu. e-Fatura'ya kayıtlı alıcıya e-Arşiv kesmek usulsüz belgedir.
      const belgeTipi = siparisBelgeTipi(order, lead);
      if (!belgeTipi) {
        toast(currentLanguage === 'tr'
          ? 'Belge tipi bilinmiyor: müşterinin e-Fatura kaydı okunamadı. Siparişi düzenleyip belge tipini (e-Fatura / e-Arşiv) seçin ya da Mikro cari importunu çalıştırın.'
          : 'Document type unknown: the customer’s e-Invoice registration could not be read. Edit the order and choose the type, or run the Mikro customer import.', 'error');
        return;
      }
      // BAYAT KALEM → BELGE KESİLMEZ (inceleme 2026-10-08). Kalemin satır KDV'si ve — KDV dâhil girilen fiyatta — net birim
      // fiyatı kalemin `vatRate`'iyle yazılır; sipariş oranı ondan farklıysa kalem eski orana aittir. Eski kapı yalnız satır
      // KDV'sini düşürüp gönderiyordu: KDV dâhil çapada bayat net fiyat yeni oranla çarpılır, belge YANLIŞ toplamla kesilirdi
      // (yazılan 50,01 yerine 45,85). Çare düzenleme formu: yeniden kaydetmek kalemleri güncel orana çeker (formKayit —
      // kendi kendini onarma). Bugün hiçbir yazıcı bu durumu üretmiyor (düzenlemenin her yolu kalemleri yeniler); kapı
      // ileride eklenecek bir yazıcıya karşı emniyettir. Sipariş oranı hiç yoksa karışılmaz — sunucu 400 ile sebebini söyler.
      // Yüklem saf işlevde ve testli: utils/siparisler/faturaDurumu (`bayatKalemVar`, `kalemSatirKdv`).
      if (bayatKalemVar(order)) {
        toast(currentLanguage === 'tr'
          ? 'Fatura kesilmedi: sipariş kalemleri siparişin KDV oranıyla uyuşmuyor (kalemler eski orandan kalmış). Siparişi düzenleme formunda açıp yeniden kaydedin, sonra faturayı kesin.'
          : 'Invoice not issued: the order lines do not match the order VAT rate (lines are from an older rate). Open the order in the edit form, save it again, then issue the invoice.', 'error');
        return;
      }
      // ONAY (2026-09-19 kullanıcı kararı "onay alsın" — resmî belge): gönderilecek belge TİPİ açıkça söylenir. Siparişteki
      // tip müşterinin BİLİNEN e-Fatura kaydıyla çelişiyorsa (mevcut siparişlerdeki tip kullanıcı seçimi değil, kaldırılan
      // sezgilerle yazıldı) bu, onay metninde UYARI olarak öne çıkar — sessizce yanlış belge kesilmez.
      const tipAdi = (t: string) => (t === 'e-fatura' ? 'e-Fatura' : t === 'e-arsiv' ? 'e-Arşiv' : currentLanguage === 'tr' ? 'İhracat faturası' : 'Export invoice');
      const celiski = belgeTipiCelisiyor(order, lead);
      const kayitTipi = musteriBelgeTipi(lead);
      const onaylandi = await confirmAction({
        title: currentLanguage === 'tr' ? `${tipAdi(belgeTipi)} kesilsin mi?` : `Issue ${tipAdi(belgeTipi)}?`,
        message: currentLanguage === 'tr'
          ? `${order.customerName} — belge tipi: ${tipAdi(belgeTipi)}.${celiski && kayitTipi ? ` DİKKAT: müşterinin e-Fatura kaydına göre ${tipAdi(kayitTipi)} olmalı; siparişte ${tipAdi(belgeTipi)} yazıyor. Emin değilseniz vazgeçip siparişi düzenleyin.` : ''} Bu işlem Mikro'da RESMÎ belge keser ve geri alınamaz.`
          : `${order.customerName} — document type: ${tipAdi(belgeTipi)}.${celiski && kayitTipi ? ` WARNING: the customer's registration says ${tipAdi(kayitTipi)}; the order says ${tipAdi(belgeTipi)}. If unsure, cancel and edit the order.` : ''} This issues an OFFICIAL document in Mikro and cannot be undone.`,
        confirmLabel: currentLanguage === 'tr' ? 'Faturayı kes' : 'Issue invoice',
        variant: celiski ? 'warning' : 'default',
      });
      if (!onaylandi) return;
      // (c) Onaydan SONRA, istekten hemen önce kilit — yeniden denetler: onay beklerken ikinci tıklama / yayın araya girebilir.
      const kilit = mikroFaturaKilidi.kilit.al(order.id, mikroFaturaKesilmis(order.id));
      if (kilit === 'suruyor') return;
      if (kilit === 'kesilmis') { faturaKesilmisUyarisi(); return; }
      let durum: number | null = null;
      let d: FaturaYaniti | null = null;
      try {
        // (d) İstek.
        const r = await authFetch('/api/mikro/fatura/kaydet', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            order: {
              mikroCariKod: lead?.mikroCariKod || lead?.cariKod || lead?.taxId || order.customerName,
              customerName: order.customerName,
              // quantity/price: sunucu FaturaKaydetSchema bunları bekliyor (C15).
              // kdv: sipariş penceresinin kaleme yazdığı SATIR KDV'si — sunucu onu belgeye aynen yazar (KDV dâhil girilen fiyatta
              // yazılan toplam korunur; matrahtan yeniden hesaplansa 1 kuruş sapabilirdi). Kalemin oranı sipariş oranından
              // farklıysa (bayat kalem) istek buraya HİÇ gelmez — yukarıdaki kapı durdurur; kalemde oran yoksa KDV gönderilmez
              // (hangi orana ait olduğu bilinmez — sunucu güncel orandan hesaplar). Kural: faturaDurumu.kalemSatirKdv.
              lineItems: (order.lineItems || []).map(l => {
                const kdv = kalemSatirKdv(l, order.kdvOran);
                return { name: l.title || l.name || l.sku, sku: l.sku, quantity: l.quantity, price: l.price, ...(kdv !== undefined ? { kdv } : {}) };
              }),
              totalPrice: order.totalPrice,
              faturaTipi: belgeTipi,
              // Sunucu bunu Mikro gövdesinde ZORUNLU kılar (varsayılan yok):
              // kdvOran → vergi işaretçisi + sth_vergi. `?? 20` EKLEMEYİN — eksikse
              // istek 400 döner ve sebebi aşağıdaki toast'ta kullanıcıya söylenir.
              // 2026-09-19 delta bulgusu: bu satır `?? 20` ile kalmıştı, yani aynı
              // sipariş irsaliyede 400 alırken faturada %20 KDV ile Mikro defterine
              // YAZILIYORDU (ürün gerçekte %10'luksa yasal e-Fatura yanlış kesiliyor).
              kdvOran: order.kdvOran,
              // Siparişte sevk deposu seçilmişse fatura satırı da o depoya yazılır; yoksa alan JSON'da düşer ve
              // sunucu pariteye (Mikro varsayılanı) döner — throw e-Fatura kesmeyi durdururdu (karar Açık İşler'de).
              depoNo: order.depoNo,
            },
            firebaseId: order.id,
          }),
        });
        durum = r.status;
        // Gövde okunamazsa (vekilin HTML'i, kopan bağlantı) `null` → «kesilmiş OLABİLİR».
        d = await r.json().then((j: unknown) => (j && typeof j === 'object' && !Array.isArray(j) ? j as FaturaYaniti : null), () => null);
        if (d?.success) mikroFaturaKilidi.kilit.tamamlandi(order.id);   // başarı (`localUpdateFailed` dâhil): bu oturumda kapalı
      } catch {
        d = null;   // yanıt ALINAMADI: sunucu isteği tamamlamış ve faturayı kesmiş OLABİLİR
      } finally {
        mikroFaturaKilidi.kilit.birak(order.id);   // (e) her yolda
      }
      // D8: yanıttaki güncel işaret (404'te alan yok → dokunulmaz). Başarıda sunucunun AYNI ifadede yazdığı fatura alanları da
      // yamanır — `localUpdateFailed`ta sunucu satırı yazmadı: yalnız işaret (talebin `gonderiliyor`u → düğme yine kapalı).
      if (d && FATURA_GONDERIM_ALANI in d) {
        faturaIsaretiniYama(order.id, faturaIsareti(d), d.success && !d.localUpdateFailed
          ? { ...(d.mikroFaturaNo ? { mikroFaturaNo: d.mikroFaturaNo } : {}), hasInvoice: true, mikroSynced: true } : {});
      }
      if (d?.success) {
        // İleti TEK yerden (`faturaYanitMesaji`): «kaydedildi» ya da — sipariş işaretlenemediyse — «YENİDEN GÖNDERMEYİN» (İA-2).
        const basari = faturaYanitMesaji(durum, d, currentLanguage);
        toast(basari.metin, basari.tur);
        // Belge tipi Mikro gövdesine yalnız V17 zarfında girer; sunucu ortamı V16 ise seçim Mikro'ya GİTMEDİ — söyle.
        if (d.belgeTipiIletildi === false) toast(currentLanguage === 'tr'
          ? `DİKKAT: belge tipi (${tipAdi(belgeTipi)}) Mikro'ya İLETİLEMEDİ (sunucu Mikro V16 zarfında çalışıyor). Mikro'da belgenin tipini kontrol edin.`
          : `WARNING: the document type (${tipAdi(belgeTipi)}) was NOT passed to Mikro (server runs the V16 envelope). Check the type in Mikro.`, 'error');
        return;
      }
      const m = faturaYanitMesaji(durum, d, currentLanguage);
      toast(m.metin, m.tur);
    } catch (e) {
      // Onaydan ÖNCEKİ adımlar (belge tipi, kalem denetimi): istek gitmedi.
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  // ── e-Fatura: belirsiz kaydı çöz (D6) ─────────────────────────────────────────
  // «Mikro'da var» → kesilmiş sayılır; «Mikro'da yok, yeniden gönderilebilir» → işaret silinir. Yanlış «yok» ikinci resmî belgeyi
  // doğurur: kesimle eşdeğer karar — HER ZAMAN onayla (kullanıcı kuralı «resmî belge HER ZAMAN onayla»), «yok» `danger`.
  // Onay metni cari, tutar ve işaretin zamanını / kimini taşır: kullanıcı Mikro'da arayabilsin; aynı siparişte arka arkaya iki
  // belirsiz deneme oluşursa çözülen SON denemedir (istemci `istekNo` göndermez — D13) ve zaman bunu görünür kılar.
  // ETTN (şartname «fatura gövde + gece MF» § 9.B B5, 2026-10-19): «Mikro'da var» ile isteğe bağlı ETTN girilebilir; «ETTN ekle»
  // (`gonderildi` ama geçerli ETTN'si yok) AYNI uca `karar: 'ettnEkle'` ile gider. Gövdeye ANAHTAR yazılır (`ettnGirdisi` — ölçüt
  // sunucuyla AYNI `cetpaEttnAnahtari`); yerel yama YANITTAKİ `ettn` ile (sunucunun YAZDIĞI satırdan), ham girdiyle değil.
  /** `fatura/sonuc` isteği: HTTP durumu (`null` = yanıt alınamadı) ve JSON gövde (`null` = okunamadı). */
  const faturaSonucIstegi = async (govde: Record<string, unknown>): Promise<{ durum: number | null; d: FaturaYaniti | null }> => {
    try {
      const r = await authFetch('/api/mikro/fatura/sonuc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(govde),
      });
      const d = await r.json().then((j: unknown) => (j && typeof j === 'object' && !Array.isArray(j) ? j as FaturaYaniti : null), () => null);
      return { durum: r.status, d };
    } catch {
      return { durum: null, d: null };
    }
  };
  /** Yanıttaki ETTN — sunucunun YAZDIĞI satırdan (B2); yoksa `undefined`. */
  const yanitEttni = (d: FaturaYaniti | null): string | undefined => (typeof d?.ettn === 'string' && d.ettn !== '' ? d.ettn : undefined);
  /** Başarı / hata iletisi ve (varsa) ayna uyarısı. */
  const faturaSonucIletisi = (durum: number | null, d: FaturaYaniti | null, istenen: FaturaSonucKarari) => {
    const m = faturaSonucMesaji(durum, d, currentLanguage, istenen);
    toast(m.metin, m.tur);
    const u = faturaSonucUyarisi(d, currentLanguage);
    if (u) toast(u.metin, u.tur);
  };
  const handleMikroFaturaSonuc = async (order: Order, karar: FaturaSonucKarari, ek: FaturaSonucEki = {}) => {
    if (!mikroFaturaSonucuCozebilir) return;
    if (karar === 'ettnEkle') {
      // Seçenekler bu kararı vermez; verilirse «ETTN ekle» işleyicisine gider (tek yol, tek onay).
      if (ek.ettn !== undefined) await handleMikroFaturaEttnEkle(order, ek.ettn);
      return;
    }
    const tr = currentLanguage === 'tr';
    const canli = orders.find(x => x.id === order.id) ?? order;
    const isaret = faturaIsareti(canli);
    const deneme = isaret
      ? (tr ? `Gönderim denemesi: ${tarihSaatYaz(isaret.zaman, undefined, currentLanguage)} · ${isaret.kim || '—'}.` : `Attempt: ${tarihSaatYaz(isaret.zaman, undefined, currentLanguage)} · ${isaret.kim || '—'}.`)
      : '';
    const ozet = `${canli.customerName} — ${paraYaz(canli.totalPrice)}. ${deneme}`;
    const no = ek.numara?.trim() ?? '';
    // ETTN yalnız «Mikro'da var»da; bileşen geçersizde düğmeyi pasif tutar — buraya geçersiz gelirse istek GİTMEZ (savunma).
    const ettnGirdi = ettnGirdisi(karar === 'mikrodaVar' ? ek.ettn ?? '' : '');
    if (ettnGirdi.gecersiz) { toast(ettnGecersizMetni(currentLanguage), 'error'); return; }
    const ettn = ettnGirdi.anahtar;
    const ettnMetni = ettn ? ` · ETTN: ${ettn}` : (tr ? ' · ETTN girilmedi' : ' · ETTN not entered');
    const onaylandi = await confirmAction(karar === 'mikrodaYok' ? {
      title: tr ? 'Fatura Mikro\'da yok mu?' : 'Is the invoice missing in Mikro?',
      message: tr
        ? `${ozet} Bu siparişin faturasının Mikro'da OLMADIĞINI onaylıyorsunuz: kayıt silinir ve fatura YENİDEN gönderilebilir. Fatura Mikro'da kesilmişse ikinci bir resmî belge oluşur — önce Mikro'da bu cari ve tutarla arayın.`
        : `${ozet} You confirm the invoice is NOT in Mikro: the record is cleared and the invoice can be sent AGAIN. If it was issued in Mikro, a second official document will be created — search Mikro for this customer and amount first.`,
      confirmLabel: tr ? 'Mikro\'da yok, yeniden gönderilebilir' : 'Not in Mikro, can be sent again',
      variant: 'danger',
    } : {
      title: tr ? 'Fatura Mikro\'da kesilmiş mi?' : 'Was the invoice issued in Mikro?',
      message: tr
        ? `${ozet} Bu siparişin faturasının Mikro'da KESİLDİĞİNİ onaylıyorsunuz (${no ? `No: ${no}` : 'numara girilmedi'}${ettnMetni}): sipariş faturalanmış sayılır ve yeniden gönderilemez.`
        : `${ozet} You confirm the invoice WAS issued in Mikro (${no ? `No: ${no}` : 'no number entered'}${ettnMetni}): the order counts as invoiced and cannot be sent again.`,
      confirmLabel: tr ? 'Mikro\'da var' : 'It is in Mikro',
      variant: 'warning',
    });
    if (!onaylandi) return;
    const { durum, d } = await faturaSonucIstegi({
      firebaseId: order.id, karar,
      ...(karar === 'mikrodaVar' && no ? { numara: no } : {}),
      ...(karar === 'mikrodaVar' && ettn ? { ettn } : {}),
    });
    // «Mikro'da var» sunucuda kaydet başarısıyla AYNI fatura alanlarını yazar (İ1-4; server/mikro/faturaGonderimi.sonucVarYamasi):
    // `hasInvoice`, `mikroSynced`, numara verildiyse `mikroFaturaNo`, ETTN verildiyse `ettn` (YANITTAKİ — yazılan satırdan).
    // Kesim zamanı bilinmediği için yazılmaz (uydurma yok).
    if (d && FATURA_GONDERIM_ALANI in d) {
      const yazilanEttn = yanitEttni(d);
      faturaIsaretiniYama(order.id, faturaIsareti(d), d.success && d.karar === 'mikrodaVar'
        ? { hasInvoice: true, mikroSynced: true, ...(d.numara ? { mikroFaturaNo: d.numara } : {}), ...(yazilanEttn ? { ettn: yazilanEttn } : {}) } : {});
    }
    faturaSonucIletisi(durum, d, karar);
  };

  // ── e-Fatura: kesilmiş faturaya ETTN ekle (§ 9.B B2 / B5) ─────────────────────
  // Görünürlük OrdersPage'de (`gonderildi` + geçerli ETTN yok + `fatura/sonuc` kapısı). ETTN resmî belgenin kimliğidir ve sonradan
  // buradan DÜZELTİLEMEZ (sunucu yalnız geçerli ETTN yokken yazar) — HER ZAMAN onayla; metinde cari, tutar, numara ve anahtar.
  const handleMikroFaturaEttnEkle = async (order: Order, ettnHam: string) => {
    if (!mikroFaturaSonucuCozebilir) return;
    const tr = currentLanguage === 'tr';
    const g = ettnGirdisi(ettnHam);
    if (g.anahtar === '') { toast(ettnGecersizMetni(currentLanguage), 'error'); return; }
    const canli = orders.find(x => x.id === order.id) ?? order;
    const no = canli.mikroFaturaNo || faturaIsareti(canli)?.numara || '';
    const ozet = `${canli.customerName} — ${paraYaz(canli.totalPrice)}${no ? ` · No: ${no}` : ''} · ETTN: ${g.anahtar}.`;
    const onaylandi = await confirmAction({
      title: tr ? 'ETTN eklensin mi?' : 'Add the ETTN?',
      message: tr
        ? `${ozet} Bu ETTN'nin Mikro'da BU siparişin faturasına ait olduğunu onaylıyorsunuz: gece Mikro faturalarından sipariş türetilirken fatura bu siparişe bağlanır. Kaydedilen ETTN buradan değiştirilemez — Mikro'daki e-Fatura ekranıyla karşılaştırın.`
        : `${ozet} You confirm this ETTN belongs to THIS order's invoice in Mikro: when orders are derived from Mikro invoices overnight, the invoice is linked to this order. The saved ETTN cannot be changed here — compare it with the e-Invoice screen in Mikro.`,
      confirmLabel: tr ? 'ETTN ekle' : 'Add ETTN',
      variant: 'warning',
    });
    if (!onaylandi) return;
    const { durum, d } = await faturaSonucIstegi({ firebaseId: order.id, karar: 'ettnEkle', ettn: g.anahtar });
    if (d && FATURA_GONDERIM_ALANI in d) {
      const yazilanEttn = yanitEttni(d);
      faturaIsaretiniYama(order.id, faturaIsareti(d), d.success && d.karar === 'ettnEkle' && yazilanEttn ? { ettn: yazilanEttn } : {});
    }
    faturaSonucIletisi(durum, d, 'ettnEkle');
  };

  // ── iyzico: generate payment link ─────────────────────────────────────────
  const handleIyzicoPaymentLink = async (order: Order) => {
    try {
      const lead = leads.find(l => l.id === order.leadId);
      const r = await authFetch('/api/iyzico/payment-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId:        order.id,
          amount:         order.totalPrice,
          currency:       'TRY',
          customerName:   order.customerName,
          customerEmail:  lead?.email || order.customerEmail || '',
          customerPhone:  lead?.phone || '',
          // TAM adres metni. Şehir / ülke istek gövdesinde YOK: sunucu ikisini sipariş kaydından okur (istemciye güvenmez).
          shippingAddress: teslimatAdresiMetni(order) || 'Türkiye',
          taxId:          lead?.taxId || '11111111111',
          lineItems:      (order.lineItems || []).map(l => ({
            name:  l.title || l.name || l.sku,
            price: l.price,
            qty:   l.quantity,
          })),
        }),
      });
      const d = await r.json() as { success: boolean; paymentPageUrl?: string; notConfigured?: boolean; error?: string };
      if (d.success && d.paymentPageUrl) {
        // Open in new tab + copy to clipboard
        window.open(d.paymentPageUrl, '_blank');
        navigator.clipboard?.writeText(d.paymentPageUrl).catch(() => {});
        toast(currentLanguage === 'tr' ? 'Ödeme linki oluşturuldu ve açıldı ✓' : 'Payment link created and opened ✓', 'success');
        setSelectedOrder(o => (o && o.id === order.id ? { ...o, iyzicoPaymentUrl: d.paymentPageUrl } : o));
      } else if (d.notConfigured) {
        toast(currentLanguage === 'tr' ? 'iyzico yapılandırılmamış. Entegrasyonlar\'dan API anahtarını girin.' : 'iyzico not configured. Add API key in Integrations.', 'error');
      } else {
        toast(d.error || (currentLanguage === 'tr' ? 'Ödeme linki oluşturulamadı.' : 'Payment link failed.'), 'error');
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : String(e), 'error');
    }
  };

  const handleEditLeadSubmit = async (updatedData: Partial<Lead>) => {
    if (!selectedLead) return;
    try {
      await updateDoc(doc(db, 'leads', selectedLead.id), { ...updatedData, updatedAt: serverTimestamp() });
      setSelectedLead({ ...selectedLead, ...updatedData } as Lead);
      setIsEditingLead(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `leads/${selectedLead.id}`);
    }
  };

  // ── Phase 89 + Phase 532: Toggle order payment status (with method picker) ──
  const handleToggleOrderPaid = (order: Order) => {
    if (!order.paid) {
      // Phase 532: show payment method picker before marking as paid
      setP532PayOrder(order);
    } else {
      // Mark as unpaid directly (no method needed)
      updateDoc(doc(db, 'orders', order.id), { paid: false, paidAt: null, paymentMethod: null })
        .then(() => toast(currentLanguage === 'tr' ? 'Ödeme bekliyor olarak işaretlendi' : 'Marked as unpaid', 'info'))
        // Fırlatmayan günlükleyici + bildirim (handleConfirmPayment ile aynı kalıp): `handleFirestoreError` catch'in içinde
        // fırlatıyor, hata yakalanmamış reddine dönüşüp kullanıcıya hiçbir şey göstermiyordu.
        .catch(err => {
          importedLogFirestoreError(err, OperationType.UPDATE, `orders/${order.id}`, auth.currentUser?.uid);
          toast(sunucuHataMetni(err) ?? (currentLanguage === 'tr' ? 'Ödeme durumu değiştirilemedi.' : 'Payment status could not be changed.'), 'error');
        });
    }
  };
  // Yöntem PENCEREDEN gelir (2026-10-02): eskiden işleyici parametre almıyor, kendi kopya durumunu (hep 'bank_transfer')
  // yazıyordu — kullanıcı Nakit / Çek seçse de her ödeme "EFT/Havale" kaydediliyordu. Dönen değer: kayıt yazıldı mı
  // (pencere yalnız `true`da kapanır; hata kullanıcıya gösterilir, sessizce yutulmaz).
  const handleConfirmPayment = async (yontem: OdemeYontemi): Promise<boolean> => {
    if (!p532PayOrder) return false;
    try {
      await updateDoc(doc(db, 'orders', p532PayOrder.id), odemeAlindiYamasi(yontem, serverTimestamp()));
      toast(currentLanguage === 'tr' ? '✓ Ödeme alındı' : '✓ Payment recorded', 'success');
      setP532PayOrder(null);
      return true;
    } catch (error) {
      // Fırlatmayan günlükleyici: `handleFirestoreError` fırlattığı için bildirim ve `return false` hiç koşmuyordu.
      importedLogFirestoreError(error, OperationType.UPDATE, `orders/${p532PayOrder.id}`, auth.currentUser?.uid);
      toast(sunucuHataMetni(error) ?? (currentLanguage === 'tr' ? 'Ödeme kaydedilemedi.' : 'Payment could not be saved.'), 'error');
      return false;
    }
  };

  // --- Render ---

  // Genel tanıtım/yasal sayfalar — kimlik GEREKTİRMEZ.
  // isAuthReady beklenmiyor: bu sayfalar tamamen statik, oturum durumundan
  // bağımsız. Aynı dosyadaki public sipariş takibiyle aynı desendir.
  const genelSayfa = publicPageKey(konum.pathname);
  if (genelSayfa) {
    const Sayfa = PUBLIC_PAGES[genelSayfa];
    return (
      <React.Suspense fallback={<div className={cn("h-screen flex items-center justify-center", darkMode ? "bg-[#0a0a0a]" : "bg-white")}><div className="w-8 h-8 rounded-full border-2 border-[#ff4000] border-t-transparent animate-spin" /></div>}>
        <Sayfa
          currentLanguage={currentLanguage}
          darkMode={darkMode}
          onBack={() => gezin('/')}
        />
      </React.Suspense>
    );
  }

  // Public order tracking — no auth required
  if (trackOrderId) {
    return (
      <OrderTrackingView
        orderId={trackOrderId}
        currentLanguage={currentLanguage}
        onBack={() => { window.history.pushState({}, '', '/'); window.location.reload(); }}
      />
    );
  }

  // Yükleniyor görünümü: oturum çözülene kadar ve oturum varken rol çözülürken (`'bekliyor'`, aşağıdaki kapı) AYNI görünüm.
  const yukleniyorGorunumu = (
    <div className={cn("h-screen flex items-center justify-center transition-colors duration-500", darkMode ? "bg-[#0a0a0a]" : "bg-[#F5F5F7]")}>
      <Clock className="animate-spin text-brand" />
    </div>
  );
  if (!isAuthReady) return (
    yukleniyorGorunumu
  );

  // İki adımlı doğrulama penceresi — TEK tanım, iki yerde çizilir: rol çözülmeden aşağıdaki kapıda (`'dogrulama'`) ve kabuğun
  // içinde (`mfaChallenge` — bugünkü yeri; profili okunmuş ama bu oturumu doğrulanmamış hesap).
  const ikiAdimPenceresi = (
    <MfaChallengeModal
      currentLanguage={currentLanguage as 'tr' | 'en'}
      onSuccess={() => { setMfaChallenge(false); window.location.reload(); }}
      onCancel={() => { setMfaChallenge(false); handleLogout(); }}
    />
  );

  // ─── Rol çözülmeden kabuk YOK (şartname «kayıt kapanışı ve kuruş» R1 / R6, 2026-10-17) ───
  // Oturum varken `rolDurumu === 'cozuldu'` olmadan uygulama kabuğu (menü, sekmeler, modüller) ÇİZİLMEZ — veri de başlamaz
  // (`veriOturumu`). Profil okuması düşen bayi de iç menüyü görmez: dış rol sayfası, karşılama ve kabuk bu kapıdan SONRA.
  // ÖLÇÜM (2026-10-17): iki adımlı doğrulama penceresi ve «rol atanmamış» ekranı kabuğun İÇİNDE çiziliyordu. Kapı doğrulama
  // penceresini gizlerdi → `'dogrulama'`da pencere BURADA çizilir. «Rol atanmamış» hesabın profili OKUNMUŞTUR (`'cozuldu'`,
  // `roleMissing`): kapı onu gizlemez, ekran bugünkü yerinde kalır (veri kapısı yine kapalı).
  if (user && rolDurumu !== 'cozuldu') {
    if (rolDurumu === 'dogrulama') return (
      <div className="min-h-screen" style={{ background: 'var(--bg-base)' }}>{ikiAdimPenceresi}</div>
    );
    if (rolDurumu === 'okunamadi') return (
      <ProfilYuklenemediEkrani
        dil={currentLanguage}
        suruyor={rolCozumSuruyor}
        onYenidenDene={() => profiliYenidenCozRef.current?.(user)}
        onCikis={handleLogout}
      />
    );
    return yukleniyorGorunumu;
  }

  // ─── Müşteri / bayi ekranı onay sayfası (2026-10-21, H16): rol bloğundan SONRA, dış rol dalından ÖNCE ───
  // Bayi ekranının «ERP ile giriş»i müşteri hesabını (B2B / Bayi) buraya yollar: dış rol bu yolda kilit ekranını DEĞİL onay sayfasını görür.
  // Rol çözülmeden (yukarıdaki kapı) ve iki adımlı doğrulama beklerken çizilmez. İstemci rol kapısı YOK: hüküm sunucudan (iç rol, rolsüz
  // hesap, bağsız hesap sayfada sunucunun koduyla uyarı alır). Sayfa ERP verisi İSTEMEZ (yalnız firma okuma ucu ve yetki kodu).
  if (bayiBaglanSayfasi && user && !mfaChallenge) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white"><div className="w-8 h-8 rounded-full border-2 border-[#ff4000] border-t-transparent animate-spin" /></div>}>
        <MagazaBayiBaglanPage currentLanguage={currentLanguage} eposta={user.email ?? ''} onCikis={handleLogout} davetHatasi={inviteError} />
      </React.Suspense>
    );
  }

  // ─── Dış rol (B2B / Bayi): ERP kabuğu ÇİZİLMEZ — tek sayfa (şartname dış-rol-kapanışı D5) ───
  // Karşılama sayfasından, giriş sonrası kapılardan (mağaza paneli onayı, kurulum, fiyatlandırma) ve kabuktan ÖNCE: dış rol
  // hesabı oturum açıkken bunların hiçbirine ulaşmaz. Herkese açık sayfalar ve sipariş takibi yukarıda, etkilenmez.
  if (disRolEkraniGosterilir({ oturumVar: !!user, rol: userRole, ikiAdimBekliyor: mfaChallenge })) {
    return <DisRolEkrani dil={currentLanguage} onCikis={handleLogout} davetHatasi={inviteError} />;
  }

  // --- Entrance Logic: Landing vs Login vs App ---
  // OTURUMLU kullanıcı bir UYGULAMA yoluna geldiyse (ör. /dashboard, /crm)
  // landing gösterilmez — doğrudan panele girer. `enteredApp` yalnız bellekte
  // olduğundan her tam yenilemede sıfırlanıyordu; oturum açıkken bile
  // app.cetpa.com.tr/dashboard LANDING açıyordu (2026-08-30 canlı bulgu).
  // Kök '/' bilinçli olarak landing'de kalır: oturumlu kullanıcı siteyi
  // gezebilmeli; panele "Panele Git" ya da herhangi bir derin yol götürür.
  const uygulamaYolundaMi = ilkYol !== '/' && TOP_LEVEL_TABS.has(ilkYol.replace(/^\//, '').split('/')[0]);
  if (!enteredApp && !isGuestMode && user && uygulamaYolundaMi) {
    setEnteredApp(true);
  }
  if (!enteredApp && !isGuestMode && !(user && uygulamaYolundaMi)) {
    if ((!showLoginPage || user) && !baglanSayfasi && !bayiBaglanSayfasi) {
      const handleDemoSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!demoForm.name || !demoForm.email) return;
        setDemoSubmitting(true);
        try {
          await addDoc(collection(db, 'demoRequests'), {
            ...demoForm,
            createdAt: serverTimestamp(),
            status: 'new',
            source: 'landing',
          });
          setDemoSubmitted(true);
        } catch {
          // silently ignore
        } finally {
          setDemoSubmitting(false);
        }
      };

      return (
        <>
          <React.Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white"><div className="w-8 h-8 rounded-full border-2 border-[#ff4000] border-t-transparent animate-spin" /></div>}>
          <LandingPage
            currentLanguage={currentLanguage}
            onLoginClick={() => setShowLoginPage(true)}
            onTryClick={() => {
              if (user) setEnteredApp(true);
              else setShowDemoForm(true);
            }}
            onDashboardClick={() => setEnteredApp(true)}
            heroImageUrl="/ss-panel.webp"
            isLoggedIn={!!user}
            onLanguageToggle={() => setCurrentLanguage(currentLanguage === 'tr' ? 'en' : 'tr')}
            darkMode={darkMode}
            onDarkModeToggle={() => setDarkMode(!darkMode)}
          />
          </React.Suspense>

          {/* Demo Request Modal */}
          <AnimatePresence>
            {showDemoForm && (
              <>
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  className="fixed inset-0 z-[200] bg-black/60 backdrop-blur-sm"
                  onClick={() => { setShowDemoForm(false); setDemoSubmitted(false); setDemoForm({ name: '', company: '', email: '', phone: '', message: '' }); }}
                />
                <motion.div
                  initial={{ opacity: 0, y: 40, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 20, scale: 0.97 }}
                  transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  className="fixed inset-0 z-[201] flex items-center justify-center p-4 pointer-events-none"
                >
                  <div className={cn("w-full max-w-lg rounded-[2.5rem] max-h-[90vh] overflow-y-auto pointer-events-auto shadow-2xl", darkMode ? "bg-[#1c1c1e] border border-white/10" : "bg-white border border-black/5")}>
                    {!demoSubmitted ? (
                      <>
                        {/* Header */}
                        <div className={cn("px-10 pt-10 pb-6 border-b", darkMode ? "border-white/10" : "border-black/5")}>
                          <div className="flex items-center justify-between mb-1">
                            <h2 className={cn("text-2xl font-black tracking-tight", darkMode ? "text-white" : "text-[#1D1D1F]")}>
                              {currentLanguage === 'tr' ? 'Demo Talebi' : 'Request a Demo'}
                            </h2>
                            <button
                              onClick={() => { setShowDemoForm(false); setDemoForm({ name: '', company: '', email: '', phone: '', message: '' }); }}
                              className={cn("p-2 rounded-xl transition-all", darkMode ? "text-white/65 hover:text-white hover:bg-white/10" : "text-gray-400 hover:text-gray-900 hover:bg-black/5")}
                            >
                              <X className="w-5 h-5" />
                            </button>
                          </div>
                          <p className={cn("text-sm", darkMode ? "text-white/65" : "text-black/70")}>
                            {currentLanguage === 'tr' ? 'Bilgilerinizi bırakın, ekibimiz 24 saat içinde ulaşsın.' : 'Leave your details and our team will reach out within 24 hours.'}
                          </p>
                        </div>

                        {/* Form */}
                        <form onSubmit={handleDemoSubmit} className="px-10 py-8 space-y-4">
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <label className={cn("text-[10px] font-black uppercase tracking-widest ml-1", darkMode ? "text-white/60" : "text-gray-400")}>
                                {oc(currentLanguage).ad_soyad_2}
                              </label>
                              <input
                                type="text"
                                required
                                value={demoForm.name}
                                onChange={e => setDemoForm(p => ({ ...p, name: e.target.value }))}
                                placeholder={currentLanguage === 'tr' ? 'Adınız' : 'Your name'}
                                className={cn("w-full rounded-2xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-white placeholder-white/20" : "bg-gray-50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <label className={cn("text-[10px] font-black uppercase tracking-widest ml-1", darkMode ? "text-white/60" : "text-gray-400")}>
                                {oc(currentLanguage).sirket}
                              </label>
                              <input
                                type="text"
                                value={demoForm.company}
                                onChange={e => setDemoForm(p => ({ ...p, company: e.target.value }))}
                                placeholder={currentLanguage === 'tr' ? 'Şirket adı' : 'Company name'}
                                className={cn("w-full rounded-2xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-white placeholder-white/20" : "bg-gray-50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                              />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-4">
                            <div className="space-y-1.5">
                              <label className={cn("text-[10px] font-black uppercase tracking-widest ml-1", darkMode ? "text-white/60" : "text-gray-400")}>
                                {currentLanguage === 'tr' ? 'E-posta *' : 'Email *'}
                              </label>
                              <input
                                type="email"
                                required
                                value={demoForm.email}
                                onChange={e => setDemoForm(p => ({ ...p, email: e.target.value }))}
                                placeholder="ornek@sirket.com"
                                className={cn("w-full rounded-2xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-white placeholder-white/20" : "bg-gray-50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                              />
                            </div>
                            <div className="space-y-1.5">
                              <label className={cn("text-[10px] font-black uppercase tracking-widest ml-1", darkMode ? "text-white/60" : "text-gray-400")}>
                                {oc(currentLanguage).telefon}
                              </label>
                              <input
                                type="tel"
                                value={demoForm.phone}
                                onChange={e => setDemoForm(p => ({ ...p, phone: e.target.value }))}
                                placeholder="+90 5xx xxx xx xx"
                                className={cn("w-full rounded-2xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-white placeholder-white/20" : "bg-gray-50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                              />
                            </div>
                          </div>
                          <div className="space-y-1.5">
                            <label className={cn("text-[10px] font-black uppercase tracking-widest ml-1", darkMode ? "text-white/60" : "text-gray-400")}>
                              {currentLanguage === 'tr' ? 'Mesajınız' : 'Message'}
                            </label>
                            <textarea
                              rows={3}
                              value={demoForm.message}
                              onChange={e => setDemoForm(p => ({ ...p, message: e.target.value }))}
                              placeholder={currentLanguage === 'tr' ? 'Hangi modüllere ihtiyaç duyduğunuzu kısaca belirtin...' : 'Briefly describe which modules you need...'}
                              className={cn("w-full rounded-2xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium resize-none", darkMode ? "bg-white/5 border border-white/10 text-white placeholder-white/20" : "bg-gray-50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                            />
                          </div>
                          <button
                            type="submit"
                            disabled={demoSubmitting}
                            className="w-full bg-brand hover:bg-brand-hover text-white font-black py-4 rounded-2xl transition-all disabled:opacity-60 active:scale-[0.98] shadow-lg shadow-brand/20 text-sm mt-2"
                          >
                            {demoSubmitting
                              ? (currentLanguage === 'tr' ? 'GÖNDERİLİYOR...' : 'SENDING...')
                              : (currentLanguage === 'tr' ? 'DEMO TALEBİ GÖNDER' : 'SEND DEMO REQUEST')}
                          </button>
                        </form>
                      </>
                    ) : (
                      /* Success state */
                      <div className="px-10 py-16 text-center">
                        <div className="w-16 h-16 bg-green-500/10 rounded-full flex items-center justify-center mx-auto mb-6">
                          <CheckCircle2 className="w-8 h-8 text-green-500" />
                        </div>
                        <h2 className={cn("text-2xl font-black mb-3", darkMode ? "text-white" : "text-[#1D1D1F]")}>
                          {currentLanguage === 'tr' ? 'Talebiniz Alındı!' : 'Request Received!'}
                        </h2>
                        <p className={cn("text-sm mb-8", darkMode ? "text-white/65" : "text-black/70")}>
                          {currentLanguage === 'tr' ? 'Ekibimiz en kısa sürede sizinle iletişime geçecek.' : 'Our team will contact you as soon as possible.'}
                        </p>
                        <button
                          onClick={() => { setShowDemoForm(false); setDemoSubmitted(false); setDemoForm({ name: '', company: '', email: '', phone: '', message: '' }); }}
                          className={cn("px-8 py-3 rounded-2xl font-bold text-sm transition-all", darkMode ? "bg-white/10 text-white hover:bg-white/20" : "bg-black/5 text-[#1D1D1F] hover:bg-black/10")}
                        >
                          {oc(currentLanguage).kapat}
                        </button>
                      </div>
                    )}
                  </div>
                </motion.div>
              </>
            )}
          </AnimatePresence>
        </>
      );
    }
  }

  // Handle Login Page Exit
  if (!user && !isGuestMode) {
    return (
      <div className={cn("min-h-screen relative flex items-center justify-center overflow-hidden font-avenir transition-colors duration-500", darkMode ? "bg-[#0a0a0a]" : "bg-white")}>
        {/* Animated blurred blob background */}
        <div className="absolute inset-0 overflow-hidden pointer-events-none">
          {/* Primary brand-red orb — top-left */}
          <div
            className={cn("absolute -top-48 -left-48 w-[750px] h-[750px] rounded-full blur-[160px] animate-pulse", darkMode ? "bg-brand/35" : "bg-brand/20")}
            style={{ animationDuration: '3s' }}
          />
          {/* Secondary dark orb — bottom-right */}
          <div
            className={cn("absolute -bottom-48 -right-32 w-[650px] h-[650px] rounded-full blur-[140px] animate-pulse", darkMode ? "bg-black" : "bg-black/8")}
            style={{ animationDuration: '4s', animationDelay: '1s' }}
          />
          {/* Accent red orb — center-right */}
          <div
            className={cn("absolute top-1/2 -translate-y-1/2 -right-32 w-[400px] h-[400px] rounded-full blur-[120px] animate-pulse", darkMode ? "bg-brand/15" : "bg-brand/10")}
            style={{ animationDuration: '5s', animationDelay: '0.5s' }}
          />
          {/* Subtle grain overlay for texture */}
          <div className={cn("absolute inset-0 opacity-[0.03]", darkMode ? "bg-white" : "bg-black")} style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg viewBox=\'0 0 256 256\' xmlns=\'http://www.w3.org/2000/svg\'%3E%3Cfilter id=\'noise\'%3E%3CfeTurbulence type=\'fractalNoise\' baseFrequency=\'0.9\' numOctaves=\'4\'/%3E%3C/filter%3E%3Crect width=\'100%25\' height=\'100%25\' filter=\'url(%23noise)\'/%3E%3C/svg%3E")', backgroundSize: '128px' }} />
        </div>

        {/* Back to Home */}
        <button
          onClick={() => setShowLoginPage(false)}
          className={cn("absolute top-6 left-6 flex items-center gap-2 transition-all z-20 text-xs font-bold px-4 py-2 rounded-full border backdrop-blur-xl shadow-sm", darkMode ? "bg-white/5 border-white/10 text-white/60 hover:text-white hover:bg-white/10" : "bg-white/60 border-black/5 text-gray-500 hover:text-gray-900 hover:bg-white")}
        >
          <X className="w-4 h-4" />
          {currentLanguage === 'tr' ? 'Anasayfaya Dön' : 'Back to Home'}
        </button>

        {/* Toggles */}
        <div className="absolute top-6 right-6 flex items-center gap-2 z-20">
          <button
            onClick={() => setCurrentLanguage(currentLanguage === 'tr' ? 'en' : 'tr')}
            className={cn("flex items-center gap-1.5 px-3 py-2 rounded-xl backdrop-blur-xl border text-xs font-bold transition-all shadow-sm outline-none", darkMode ? "bg-white/5 border-white/10 text-white/60 hover:text-white hover:bg-white/10" : "bg-white/70 border-black/8 text-gray-600 hover:text-gray-900 hover:bg-white")}
          >
            <Globe className="w-3.5 h-3.5" />
            {currentLanguage === 'tr' ? 'EN' : 'TR'}
          </button>
          <button
            onClick={() => setDarkMode(!darkMode)}
            title={darkMode ? (currentLanguage === 'tr' ? 'Açık Mod' : 'Light Mode') : (currentLanguage === 'tr' ? 'Karanlık Mod' : 'Dark Mode')}
            className={cn("flex items-center justify-center w-[38px] h-[38px] rounded-xl backdrop-blur-xl border transition-all shadow-sm outline-none", darkMode ? "bg-white/5 border-white/10 text-white/60 hover:text-white hover:bg-white/10" : "bg-white/70 border-black/8 text-gray-500 hover:text-gray-900 hover:bg-white")}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>

        {/* Glass card */}
        <motion.div
          initial={{ opacity: 0, y: 32, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="relative z-10 w-full max-w-md mx-4"
        >
          <div className={cn("backdrop-blur-3xl rounded-[2.5rem] overflow-hidden transition-colors duration-500", darkMode ? "bg-[#1c1c1e]/90 border border-white/10 shadow-[0_40px_80px_rgba(0,0,0,0.6)]" : "bg-white/80 border border-white shadow-[0_40px_80px_rgba(0,0,0,0.08)]")}>
            {/* Brand strip */}
            <div className="px-10 pt-10 pb-6 text-center">
              <div className="flex justify-center mb-5">
                <img src="/cetpalogo.avif" alt="CETPA" className="h-12 w-auto object-contain drop-shadow-sm" />
              </div>
              <h1 className={cn("text-2xl font-black tracking-tight mb-1", darkMode ? "text-[#f5f5f7]" : "text-[#1D1D1F]")}>
                {authMode === 'reset'
                  ? (currentLanguage === 'tr' ? 'Şifre Sıfırla' : 'Reset Password')
                  : (currentLanguage === 'tr' ? 'Hoş Geldiniz' : 'Welcome Back')}
              </h1>
              <p className={cn("text-sm font-medium", darkMode ? "text-white/50" : "text-gray-500")}>
                CETPA Cloud ERP
              </p>
            </div>

            <div className="px-10 pb-8 space-y-4">
              {/* ── PASSWORD RESET mode ── */}
              {authMode === 'reset' && (
                resetSent
                  ? <div className="text-center py-4 space-y-3">
                      <div className="w-12 h-12 rounded-full bg-green-100 flex items-center justify-center mx-auto">
                        <svg className="w-6 h-6 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" /></svg>
                      </div>
                      <p className={cn("text-sm font-semibold", darkMode ? "text-white" : "text-gray-800")}>
                        {currentLanguage === 'tr' ? 'Sıfırlama bağlantısı e-postanıza gönderildi.' : 'Reset link sent to your email.'}
                      </p>
                      <button onClick={() => { setAuthMode('signin'); setResetSent(false); }} className="text-brand text-sm font-black hover:underline">
                        {oc(currentLanguage).giris_yap}
                      </button>
                    </div>
                  : <form onSubmit={handlePasswordReset} className="space-y-4">
                      <p className={cn("text-xs", darkMode ? "text-white/50" : "text-gray-500")}>
                        {currentLanguage === 'tr' ? 'E-posta adresinizi girin, sıfırlama bağlantısı gönderelim.' : 'Enter your email and we\'ll send a reset link.'}
                      </p>
                      <input type="email" value={emailLogin.email}
                        onChange={(e) => setEmailLogin(prev => ({ ...prev, email: e.target.value }))}
                        placeholder={oc(currentLanguage).ornek_cetpa_com}
                        className={cn("w-full rounded-2xl px-5 py-3.5 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-[#f5f5f7] placeholder-white/20" : "bg-gray-50/50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                        autoComplete="email" autoFocus />
                      <button type="submit" disabled={isEmailLoginLoading}
                        className="w-full font-black py-3.5 px-6 rounded-2xl transition-all disabled:opacity-60 text-sm active:scale-[0.98] bg-brand hover:bg-brand/90 text-white shadow-lg outline-none">
                        {isEmailLoginLoading ? '...' : (currentLanguage === 'tr' ? 'SIFIRLAMA BAĞLANTISI GÖNDER' : 'SEND RESET LINK')}
                      </button>
                      <button type="button" onClick={() => { setAuthMode('signin'); setAuthError(null); }}
                        className={cn("w-full text-sm font-semibold", darkMode ? "text-white/65 hover:text-white/70" : "text-gray-400 hover:text-gray-600")}>
                        {oc(currentLanguage).giris_yap}
                      </button>
                    </form>
              )}

              {/* ── SIGN IN mode ── */}
              {authMode === 'signin' && (
                <form onSubmit={handleEmailSignIn} className="space-y-3">
                  <div className="space-y-1">
                    <label className={cn("text-[10px] font-black uppercase tracking-widest ml-1", darkMode ? "text-white/60" : "text-gray-400")}>
                      {currentLanguage === 'tr' ? 'E-POSTA ADRESİ' : 'EMAIL ADDRESS'}
                    </label>
                    <input type="email" value={emailLogin.email}
                      onChange={(e) => setEmailLogin(prev => ({ ...prev, email: e.target.value }))}
                      placeholder={oc(currentLanguage).ornek_cetpa_com}
                      className={cn("w-full rounded-xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-[#f5f5f7] placeholder-white/20" : "bg-gray-50/50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                      autoComplete="email" />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between ml-1">
                      <label className={cn("text-[10px] font-black uppercase tracking-widest", darkMode ? "text-white/60" : "text-gray-400")}>
                        {currentLanguage === 'tr' ? 'ŞİFRE' : 'PASSWORD'}
                      </label>
                      <button type="button" onClick={() => { setAuthMode('reset'); setAuthError(null); }}
                        className="text-[10px] font-bold text-brand hover:underline">
                        {currentLanguage === 'tr' ? 'Şifremi Unuttum' : 'Forgot password?'}
                      </button>
                    </div>
                    <input type="password" value={emailLogin.password}
                      onChange={(e) => setEmailLogin(prev => ({ ...prev, password: e.target.value }))}
                      placeholder="••••••••"
                      className={cn("w-full rounded-xl px-4 py-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/10 transition-all font-medium", darkMode ? "bg-white/5 border border-white/10 text-[#f5f5f7] placeholder-white/20" : "bg-gray-50/50 border border-gray-200 text-[#1D1D1F] placeholder-gray-400")}
                      autoComplete="current-password" />
                  </div>
                  <button type="submit" disabled={isEmailLoginLoading}
                    className="w-full font-black py-3.5 px-6 rounded-2xl transition-all disabled:opacity-60 text-sm active:scale-[0.98] bg-[#1D1D1F] hover:bg-black text-white shadow-xl shadow-black/20 outline-none">
                    {isEmailLoginLoading ? (currentLanguage === 'tr' ? 'GİRİŞ YAPILIYOR...' : 'SIGNING IN...') : (currentLanguage === 'tr' ? 'GİRİŞ YAP' : 'SIGN IN')}
                  </button>
                </form>
              )}

              {authError && (
                <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }}
                  className="text-xs text-red-400 bg-red-500/10 border border-red-500/20 rounded-xl px-3 py-2 text-center">
                  {authError}
                </motion.p>
              )}

              {/* Divider */}
              {authMode !== 'reset' && (
                <>
                  <div className="relative flex items-center gap-4 py-1">
                    <div className={cn("flex-1 h-px", darkMode ? "bg-white/10" : "bg-gray-100")} />
                    <span className={cn("text-[11px] font-bold uppercase tracking-widest", darkMode ? "text-white/55" : "text-gray-300")}>
                      {currentLanguage === 'tr' ? 'veya' : 'OR'}
                    </span>
                    <div className={cn("flex-1 h-px", darkMode ? "bg-white/10" : "bg-gray-100")} />
                  </div>
                  {/* Google */}
                  <button onClick={handleLogin}
                    className={cn("w-full flex items-center justify-center gap-3 font-bold py-3.5 px-6 rounded-2xl transition-all shadow-sm group active:scale-[0.98]", darkMode ? "bg-white/5 hover:bg-white/10 border border-white/10 text-[#f5f5f7]" : "bg-white hover:bg-gray-50 border border-gray-200 text-[#1D1D1F]")}>
                    <svg viewBox="0 0 24 24" className="w-5 h-5 flex-shrink-0" xmlns="http://www.w3.org/2000/svg">
                      <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                      <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                      <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                      <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                    </svg>
                    {currentT.sign_in_google || 'Google ile Devam Et'}
                  </button>
                  {/* Herkese açık kayıt YOK (A1): kayıt sekmesinin yerinde hesabın nasıl açıldığı yazar. Kayıtsız hesap iletisi
                      aynı cümleyle bittiği için o ileti görünürken tekrarlanmaz. */}
                  {!(authError ?? '').includes(HESAP_ACMA_NOTU[currentLanguage === 'tr' ? 'tr' : 'en']) && (
                    <p className={cn("text-xs text-center font-medium", darkMode ? "text-white/60" : "text-gray-500")}>
                      {HESAP_ACMA_NOTU[currentLanguage === 'tr' ? 'tr' : 'en']}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          <p className={cn("text-center text-xs mt-4", darkMode ? "text-white/55" : "text-gray-400")}>
            © 2026 CETPA · {currentT.authorized_only || 'Authorized Personnel Only'}
          </p>
        </motion.div>
      </div>
    );
  }

  // ─── Mağaza paneli onay sayfası (§ 5.3): giriş bloğundan SONRA, Onboarding kapısından ÖNCE ───
  // Oturumsuz kullanıcı yukarıdaki giriş sayfasına düşer, girişten sonra buraya gelir (adres parçası yerinde kalır:
  // useRouteSync bu yolda adrese dokunmaz). İstemci rol kapısı YOK: hüküm tıklamadan sonra sunucudan gelir.
  if (baglanSayfasi && user) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white"><div className="w-8 h-8 rounded-full border-2 border-[#ff4000] border-t-transparent animate-spin" /></div>}>
        <MagazaPanelBaglanPage currentLanguage={currentLanguage} ad={user.displayName ?? ''} eposta={user.email ?? ''} />
      </React.Suspense>
    );
  }

  // ─── Onboarding Gate: Show onboarding for new users ───────────────────
  if (user && subscriptionLoaded && !userSubscription && !isGuestMode && !showPricingPage && !isOwnerAdmin) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white"><div className="w-8 h-8 rounded-full border-2 border-[#ff4000] border-t-transparent animate-spin" /></div>}>
        <OnboardingFlow
          currentLanguage={currentLanguage}
          onComplete={handleOnboardingComplete}
        />
      </React.Suspense>
    );
  }

  // ─── Pricing Page (full screen) ───────────────────────────────────────
  if (showPricingPage) {
    return (
      <React.Suspense fallback={<div className="fixed inset-0 flex items-center justify-center bg-white"><div className="w-8 h-8 rounded-full border-2 border-[#ff4000] border-t-transparent animate-spin" /></div>}>
        <PricingPage
          currentLanguage={currentLanguage}
          onSelectPlan={handleSelectPlan}
          onStartTrial={handleStartTrial}
          showBackButton={true}
          onBack={() => {
            if (userSubscription) setShowPricingPage(false);
            else {
              setShowPricingPage(false);
              setEnteredApp(false);
            }
          }}
        />
      </React.Suspense>
    );
  }

  // Tüm sekme/alt-modül id'leri için tek kaynak etiket lookup'ı (header + hata sınırı)
  const tabLabelOf = (id: string): string => (({
    dashboard: currentT.dashboard, crm: oc(currentLanguage).crm_satis,
    inventory: currentT.inventory, lojistik: currentLanguage === 'tr' ? 'Lojistik & Depo' : 'Logistics',
    muhasebe: oc(currentLanguage).muhasebe, 'satin-alma': oc(currentLanguage).satin_alma,
    ik: currentLanguage === 'tr' ? 'İK' : 'HR', hukuk: currentLanguage === 'tr' ? 'Hukuk' : 'Legal',
    proje: oc(currentLanguage).projeler, production: oc(currentLanguage).uretim,
    kalite: currentLanguage === 'tr' ? 'Kalite' : 'Quality', kurumsal: currentLanguage === 'tr' ? 'Kurumsal' : 'Governance',
    b2b: 'B2B Portal', risk: 'Risk', reports: currentT.reports, onaylar: oc(currentLanguage).onaylar,
    admin: currentT.admin, settings: oc(currentLanguage).ayarlar,
    ebelge: oc(currentLanguage).e_belge_merkezi, vergi: oc(currentLanguage).vergi_takvimi,
    ihracat: oc(currentLanguage).ithalat_ihracat, lotseri: oc(currentLanguage).lot_seri_takip,
    bakim: oc(currentLanguage).bakim_onarim, sube: oc(currentLanguage).subeler,
    servis: currentLanguage === 'tr' ? 'Servis' : 'After-Sales Service', iade: oc(currentLanguage).iade_degisim,
    orders: oc(currentLanguage).siparisler, mesai: oc(currentLanguage).mesai_devam,
    'online-siparisler': osc(currentLanguage).online_siparisler,
    selfservis: currentLanguage === 'tr' ? 'Self-Servis Portalı' : 'Self-Service Portal',
    cpq: currentLanguage === 'tr' ? 'CPQ Teklif' : 'CPQ Quote', dunning: currentLanguage === 'tr' ? 'Tahsilat Takip' : 'Dunning',
    finance: currentLanguage === 'tr' ? 'Finans Paneli' : 'Finance Panel', gelirtanima: currentLanguage === 'tr' ? 'IFRS 15 Gelir Tanıma' : 'IFRS 15 Rev. Rec.',
    holding: currentLanguage === 'tr' ? 'Holding Yönetimi' : 'Holding', mobilewms: oc(currentLanguage).mobil_wms,
    mrp: 'MRP II', muhtasar: currentLanguage === 'tr' ? 'Muhtasar' : 'Withholding', performans: oc(currentLanguage).performans,
    territory: oc(currentLanguage).satis_bolgeleri,
    analytics: oc(currentLanguage).analitik,
    'fiyat-istihbarat': oc(currentLanguage).fiyat_istihbarati,
  } as Record<string, string>)[id] || id);

  return (
    <div className="min-h-screen font-avenir overflow-x-hidden" style={{ background: 'var(--bg-base)', color: 'var(--text-primary)' }}>
      {/* Navigation */}
      <nav className="sticky top-0 z-50 backdrop-blur-3xl border-b shadow-sm" style={{ background: 'var(--nav-bg)', borderColor: 'var(--nav-border)' }}>
        <div className="max-w-7xl mx-auto px-3 sm:px-4 h-14 sm:h-16 flex items-center gap-2">
          <div className="flex items-center gap-2 sm:gap-3 flex-1 min-w-0">
            {/* Always-visible hamburger */}
            <button
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className={cn("p-2 transition-colors flex-shrink-0 rounded-xl", darkMode ? "text-white/70 hover:text-white hover:bg-white/10" : "text-gray-600 hover:text-gray-900 hover:bg-black/[0.06]")}
            >
              {isMobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>

            {/* Logo */}
            {/* Mobil (2026-08-30 SS denetimi): logo shrink edebilmeli (flex-shrink-0
                dar ekranda sağ kümeyle çakıştırıyordu) ve yükleme rozeti mobilde
                logonun üstüne biniyordu — rozet artık yalnız sm+ hover'da. */}
            <button onClick={() => setActiveTab('dashboard')} className="flex items-center gap-2 hover:opacity-80 transition-opacity min-w-0">
              <div className="relative group min-w-0">
                <img src={logoUrl || '/cetpalogo.avif'} alt="Logo" className="h-8 w-auto max-w-[104px] sm:max-w-[160px] object-contain" />
                {isUploadingLogo && (
                  <div className="absolute inset-0 flex items-center justify-center bg-white/60 rounded">
                    <Clock className="w-4 h-4 animate-spin text-brand" />
                  </div>
                )}
                {userRole === 'Admin' && (
                  <label className="hidden sm:block absolute -bottom-1.5 -right-1.5 bg-brand rounded-full p-1 shadow-md ring-2 ring-white cursor-pointer opacity-0 group-hover:opacity-100 transition-opacity z-10" onClick={e => e.stopPropagation()} title={currentLanguage === 'tr' ? 'Şirket logosunu yükle' : 'Upload company logo'}>
                    <Upload className="w-3 h-3 text-white" />
                    <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/avif,image/webp" className="hidden" onChange={handleLogoUpload} />
                  </label>
                )}
              </div>
            </button>

            {/* Active tab label */}
            <span className={cn("font-semibold text-sm truncate hidden sm:block", darkMode ? "text-white/90" : "text-gray-900")}>
              {tabLabelOf(activeTab)}
            </span>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">

            {/* Language toggle — icon only on mobile, icon+text on sm+ */}
            <button
              onClick={() => setCurrentLanguage(currentLanguage === 'tr' ? 'en' : 'tr')}
              className={cn("flex items-center gap-1 sm:gap-1.5 px-2 sm:px-3 py-2 rounded-xl border text-xs font-bold transition-all outline-none", darkMode ? "bg-white/10 border-white/15 text-white/70 hover:text-white hover:bg-white/20" : "bg-black/[0.05] border-black/10 text-gray-600 hover:text-gray-900 hover:bg-black/[0.09]")}
            >
              <Globe className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="hidden sm:inline">{currentLanguage === 'tr' ? 'EN' : 'TR'}</span>
            </button>

            {/* Global search trigger */}
            <button
              onClick={() => setGlobalSearchOpen(true)}
              className={cn(
                "hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-xl border text-xs transition-all outline-none flex-shrink-0",
                darkMode
                  ? "bg-white/5 border-white/10 text-white/65 hover:bg-white/10 hover:text-white/70"
                  : "bg-black/[0.04] border-black/10 text-gray-400 hover:bg-black/[0.07]"
              )}
              title={currentLanguage === 'tr' ? 'Ara (⌘K)' : 'Search (⌘K)'}
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden lg:inline">{currentLanguage === 'tr' ? 'Ara…' : 'Search…'}</span>
              <kbd className="hidden lg:inline text-[9px] bg-black/[0.06] px-1 py-0.5 rounded font-mono">⌘K</kbd>
            </button>

            {/* Keyboard shortcut help — Phase 28 */}
            <button
              onClick={() => setShortcutModalOpen(true)}
              className={cn("hidden md:flex items-center justify-center w-[34px] h-[34px] sm:w-[38px] sm:h-[38px] rounded-xl border transition-all outline-none flex-shrink-0 font-bold", darkMode ? "bg-white/5 border-white/10 text-white/65 hover:bg-white/10 hover:text-white/70" : "bg-black/[0.04] border-black/10 text-gray-400 hover:bg-black/[0.07] hover:text-gray-600")}
              title={currentLanguage === 'tr' ? 'Klavye kısayolları (?)' : 'Keyboard shortcuts (?)'}
            >
              <span className="text-xs">?</span>
            </button>

            {/* Dark mode toggle */}
            <button
              onClick={() => setDarkMode(!darkMode)}
              className={cn("flex items-center justify-center w-[34px] h-[34px] sm:w-[38px] sm:h-[38px] rounded-xl border transition-all outline-none flex-shrink-0", darkMode ? "bg-white/10 border-white/15 text-white/70 hover:text-white hover:bg-white/20" : "bg-black/[0.05] border-black/10 text-gray-500 hover:text-gray-900 hover:bg-black/[0.09]")}
              title={darkMode ? 'Açık Mod' : 'Karanlık Mod'}
            >
              {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setIsNotificationsOpen(!isNotificationsOpen)}
                className={cn("relative p-2 transition-colors rounded-xl", darkMode ? "text-white/70 hover:text-white hover:bg-white/10" : "text-gray-500 hover:text-gray-900 hover:bg-black/[0.06]")}
              >
                <Bell className="w-5 h-5" />
                {notifications.filter(n => !n.read).length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 bg-brand rounded-full border-2 border-black/80 flex items-center justify-center">
                    <span className="text-[9px] font-bold text-white leading-none px-0.5">
                      {notifications.filter(n => !n.read).length > 9 ? '9+' : notifications.filter(n => !n.read).length}
                    </span>
                  </span>
                )}
              </button>

              <AnimatePresence>
                {isNotificationsOpen && (
                  <>
                    <div className="fixed inset-0 z-[99]" onClick={() => setIsNotificationsOpen(false)} />
                    <motion.div
                      initial={{ opacity: 0, y: 10, scale: 0.95 }}
                      animate={{ opacity: 1, y: 0, scale: 1 }}
                      exit={{ opacity: 0, y: 10, scale: 0.95 }}
                      className="fixed sm:absolute inset-x-3 sm:inset-x-auto sm:right-0 top-16 sm:top-auto sm:mt-2 sm:w-80 apple-card z-[100] shadow-2xl overflow-hidden"
                    >
                      {/* Header */}
                      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
                        <div className="flex items-center gap-2">
                          <h3 className="font-bold text-sm">{currentT.notifications}</h3>
                          {notifications.filter(n => !n.read).length > 0 && (
                            <span className="bg-brand/10 text-brand text-[10px] font-bold px-1.5 py-0.5 rounded-full">
                              {notifications.filter(n => !n.read).length}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1">
                          {notifications.some(n => !n.read) && (
                            <button
                              onClick={async () => {
                                for (const n of notifications.filter(x => !x.read)) {
                                  await markNotificationRead(n.id as string);
                                }
                              }}
                              className="text-[10px] text-brand font-semibold hover:underline px-2 py-1"
                            >
                              {currentLanguage === 'tr' ? 'Tümünü okundu işaretle' : 'Mark all read'}
                            </button>
                          )}
                          <button onClick={() => setIsNotificationsOpen(false)} className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100">
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      {/* List */}
                      <div className="divide-y divide-gray-50 max-h-96 overflow-y-auto">
                        {notifications.map((n: Record<string, unknown>) => {
                          const type = n.type as string || 'info';
                          const typeConfig = {
                            warning: { bg: 'bg-amber-50', dot: 'bg-amber-400', border: 'border-amber-100' },
                            success: { bg: 'bg-green-50', dot: 'bg-green-500', border: 'border-green-100' },
                            info:    { bg: 'bg-blue-50',  dot: 'bg-blue-400',  border: 'border-blue-100' },
                          }[type] ?? { bg: 'bg-gray-50', dot: 'bg-gray-300', border: 'border-gray-100' };
                          const dateObj = zamanDate(n.createdAt);
                          const timeStr = dateObj ? format(dateObj, 'HH:mm') : '';
                          const isToday = gunAnahtari(n.createdAt) === bugunAnahtari(); // yerel gün anahtarı; çözülemeyen tarih "bugün" sayılmaz (dateStr zaten dateObj ile korunuyor)
                          const dateStr = dateObj && !isToday ? format(dateObj, 'dd.MM') : '';
                          return (
                            <div
                              key={n.id as string}
                              onClick={() => {
                                // Gezinme okundu yazımını beklemez; hata `handleFirestoreError`da loglanır.
                                markNotificationRead(n.id as string).catch(() => {});
                                const talepId = onayBildirimiTalebi(n.hedef);
                                if (!talepId) return;
                                setIsNotificationsOpen(false);
                                setSelectedLead(null); setSelectedOrder(null);
                                if (handleTabClick('onaylar')) setAcilacakTalepId(talepId);
                              }}
                              className={cn(
                                "flex gap-3 px-4 py-3 cursor-pointer transition-colors hover:bg-gray-50",
                                !n.read && typeConfig.bg
                              )}
                            >
                              <div className="flex-shrink-0 mt-0.5">
                                <div className={cn("w-2 h-2 rounded-full mt-1", n.read ? 'bg-gray-200' : typeConfig.dot)} />
                              </div>
                              <div className="flex-1 min-w-0">
                                <p className={cn("text-xs font-semibold leading-tight", n.read ? 'text-gray-500' : 'text-[#1D1D1F]')}>
                                  {n.title as string}
                                </p>
                                <p className="text-[11px] text-gray-400 mt-0.5 leading-snug line-clamp-2">{n.message as string}</p>
                                <p className="text-[10px] text-gray-300 mt-1">{dateStr || timeStr}</p>
                              </div>
                            </div>
                          );
                        })}
                        {notifications.length === 0 && (
                          <div className="text-center py-10">
                            <Bell className="w-8 h-8 text-gray-200 mx-auto mb-2" />
                            <p className="text-xs text-gray-400">{currentLanguage === 'tr' ? 'Bildirim yok' : 'No notifications'}</p>
                          </div>
                        )}
                      </div>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>

            <div className={cn("flex items-center gap-2 pl-2 sm:pl-3 border-l", darkMode ? "border-white/15" : "border-black/10")}>
              {/* Profil bloğu — hesap ayarlarına gider. Ayarlar sekmesi Admin/Manager/
                  isOwnerAdmin dışına kapalı (bkz. satır ~4024 sidebar aynı koşulu
                  kullanıyor); diğer rollerde tıklama şimdilik no-op — hazır bir
                  "kendi profilim" hedefi yok, en azından mevcut davranışı bozmuyor
                  (2026-08-13 kullanıcı bildirimi: tıklayınca hiçbir yere gitmiyordu). */}
              <button
                type="button"
                onClick={() => { if (userRole === 'Admin' || userRole === 'Manager' || isOwnerAdmin) setActiveTab('settings'); }}
                title={currentLanguage === 'tr' ? 'Hesap Ayarları' : 'Account Settings'}
                className={cn(
                  "flex items-center gap-2 rounded-xl -mx-1 px-1 py-0.5 transition-colors",
                  (userRole === 'Admin' || userRole === 'Manager' || isOwnerAdmin)
                    ? (darkMode ? "hover:bg-white/10 cursor-pointer" : "hover:bg-black/5 cursor-pointer")
                    : "cursor-default"
                )}
              >
                <div className="text-right hidden md:block">
                  <p className={cn("text-xs font-semibold leading-none", darkMode ? "text-white/90" : "text-gray-900")}>{user?.displayName || 'Misafir'}</p>
                  <span className={cn(
                    "text-[9px] font-bold px-1.5 py-0.5 rounded-full mt-0.5 inline-block",
                    userRole === 'Admin' ? 'bg-brand/20 text-brand' :
                    userRole === 'Manager' ? 'bg-orange-500/20 text-orange-400' :
                    userRole === 'Accounting' ? 'bg-blue-500/20 text-blue-400' :
                    userRole === 'Sales' ? 'bg-green-500/20 text-green-400' :
                    userRole === 'Logistics' ? 'bg-purple-500/20 text-purple-400' :
                    userRole === 'HR' ? 'bg-pink-500/20 text-pink-400' :
                    userRole === 'Purchasing' ? 'bg-cyan-500/20 text-cyan-400' :
                    'bg-white/10 text-white/50'
                  )}>{userRole}</span>
                </div>
                <div className="relative w-8 h-8 flex-shrink-0">
                  {/* Taban: baş harf — foto yüklenmezse/hatalıysa bu görünür */}
                  <div className={cn("absolute inset-0 rounded-full bg-brand/20 border border-brand/30 flex items-center justify-center", darkMode && "border-brand/40")}>
                    <span className="text-xs font-bold text-brand">{basHarf(user?.displayName || user?.email)}</span>
                  </div>
                  {user?.photoURL && (
                    <img src={user.photoURL} referrerPolicy="no-referrer" loading="lazy"
                      onError={e => { e.currentTarget.style.display = 'none'; }}
                      className={cn("absolute inset-0 w-8 h-8 rounded-full border-2 shadow-sm object-cover", darkMode ? "border-white/20" : "border-black/10")} alt="User" />
                  )}
                </div>
              </button>
              {user && (
                <button onClick={() => setShowMfaSettings(true)} title={currentLanguage === 'tr' ? 'Güvenlik (2FA)' : 'Security (2FA)'}
                  className={cn("hidden sm:block p-2.5 -m-1 transition-colors flex-shrink-0 rounded-xl", darkMode ? "text-white/65 hover:text-emerald-400 hover:bg-white/10" : "text-gray-400 hover:text-emerald-600 hover:bg-emerald-50")}>
                  <ShieldCheck className="w-4 h-4" />
                </button>
              )}
              <button onClick={handleLogout} className={cn("p-1.5 transition-colors flex-shrink-0 rounded-xl", darkMode ? "text-white/65 hover:text-red-400 hover:bg-white/10" : "text-gray-400 hover:text-red-500 hover:bg-red-50")}>
                <LogOut className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* Mobile Navigation Menu */}
      <AnimatePresence>
        {isMobileMenuOpen && (
          <motion.div
            initial={{ opacity: 0, x: -24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.22, ease: [0.23, 1, 0.32, 1] }}
            className="fixed inset-0 backdrop-blur-3xl z-40 flex flex-col pt-14 sm:pt-16"
            style={{ background: darkMode ? 'rgba(10,10,10,0.95)' : 'rgba(245,245,247,0.96)' }}
          >
            {/* Nav grid — fills all available space */}
            <div className="flex-1 min-h-0 px-4 pt-4 pb-2">
              <div className="grid grid-cols-4 sm:grid-cols-5 md:grid-cols-6 gap-2 h-full" style={{ gridAutoRows: 'minmax(0, 1fr)' }}>
                {([
                  { id: 'dashboard', label: currentT.dashboard || 'Dashboard', icon: LayoutDashboard },
                  { id: 'crm', label: oc(currentLanguage).crm_satis, icon: Users },
                  { id: 'inventory', label: currentT.inventory, icon: List },
                  { id: 'lojistik', label: oc(currentLanguage).lojistik_depo, icon: Truck },
                  { id: 'muhasebe', label: oc(currentLanguage).muhasebe_finans, icon: BookOpen },
                  { id: 'satin-alma', label: oc(currentLanguage).satin_alma, icon: ShoppingCart },
                  { id: 'ik', label: oc(currentLanguage).insan_kaynaklari, icon: UserCheck },
                  { id: 'hukuk', label: oc(currentLanguage).hukuk_uyum, icon: ShieldCheck },
                  { id: 'proje', label: oc(currentLanguage).proje_yonetimi, icon: TargetIcon },
                  { id: 'production', label: currentLanguage === 'tr' ? 'Üretim Yönetimi' : 'Production Management', icon: Factory },
                  { id: 'kalite', label: oc(currentLanguage).kalite_yonetimi, icon: Award },
                  { id: 'kurumsal', label: oc(currentLanguage).kurumsal_yonetim, icon: Building2 },
                  { id: 'b2b', label: currentLanguage === 'tr' ? 'B2B Bayi Portalı' : 'B2B Dealer Portal', icon: ShoppingBag },
                  { id: 'risk', label: currentLanguage === 'tr' ? 'Risk & Uyarılar' : 'Risk & Alerts', icon: AlertTriangle },
                  { id: 'reports', label: currentT.reports, icon: BarChart3 },
                  { id: 'onaylar', label: oc(currentLanguage).onaylar, icon: CheckCircle2 },
                  ...(userRole === 'Admin' || isOwnerAdmin ? [{ id: 'admin', label: currentT.admin, icon: Shield }] : []),
                  ...(userRole === 'Admin' || userRole === 'Manager' || isOwnerAdmin ? [{ id: 'settings', label: oc(currentLanguage).ayarlar, icon: Settings }] : [])
                ] as { id: string; label: string; icon: React.ElementType }[]).filter(tab => canAccess(tab.id)).map(tab => {
                  const navChildOf: Record<string,string> = { lotseri:'production', bakim:'production', ihracat:'lojistik', ebelge:'muhasebe', vergi:'muhasebe', sube:'crm', servis:'crm', iade:'crm', orders:'crm', 'online-siparisler':'crm', mesai:'ik', selfservis:'ik', territory:'crm', cpq:'crm', performans:'ik', dunning:'muhasebe', mrp:'inventory', holding:'muhasebe', muhtasar:'ik', mobilewms:'lojistik', gelirtanima:'muhasebe' };
                  const isActive = activeTab === tab.id || navChildOf[activeTab] === tab.id;
                  const isLocked = !isGuestMode && userSubscription && !canAccessBySubscription(tab.id);
                  // Phase 30 — tab count badges
                  const badgeCount = tab.id === 'orders'
                    ? orders.filter(o => o.status === 'Pending').length
                    : tab.id === 'crm'
                      ? leads.filter(l => l.status === 'New').length
                      : tab.id === 'inventory'
                        ? inventory.filter(i => (i.stockLevel ?? 0) <= (i.lowStockThreshold ?? 5)).length
                        : tab.id === 'onaylar'
                          ? pendingApprovalsCount
                          : 0;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => handleTabClick(tab.id)}
                      className={cn(
                        "flex flex-col items-center justify-center gap-1 p-2 rounded-xl text-[10px] font-semibold transition-all duration-200 w-full h-full min-h-0 relative",
                        isActive
                          ? "text-brand bg-brand/15 border border-brand/25"
                          : isLocked
                            ? darkMode
                              ? "text-white/55 hover:text-white/65 hover:bg-white/[0.04] border border-transparent"
                              : "text-gray-300 hover:text-gray-400 hover:bg-gray-50 border border-transparent"
                            : darkMode
                              ? "text-white/60 hover:text-white hover:bg-white/[0.08] border border-transparent"
                              : "text-gray-500 hover:text-gray-900 hover:bg-black/[0.06] border border-transparent"
                      )}
                    >
                      <div className="relative">
                        <tab.icon className={cn("w-5 h-5 flex-shrink-0", isActive ? "text-brand" : isLocked ? "opacity-40" : "")} />
                        {isLocked && (
                          <Lock className="w-2.5 h-2.5 absolute -top-1 -right-1 text-amber-500" />
                        )}
                        {/* Count badge */}
                        {!isLocked && badgeCount > 0 && (
                          <span className="absolute -top-1 -right-1.5 min-w-[14px] h-3.5 bg-brand rounded-full text-white text-[8px] font-bold flex items-center justify-center px-0.5 leading-none">
                            {badgeCount > 99 ? '99+' : badgeCount}
                          </span>
                        )}
                      </div>
                      <span className="text-center leading-tight line-clamp-2">{tab.label}</span>
                      {isLocked && (
                        <span className={cn(
                          "text-[7px] font-bold px-1.5 py-0.5 rounded-full mt-0.5",
                          darkMode ? "bg-amber-500/20 text-amber-400" : "bg-amber-100 text-amber-600"
                        )}>PRO</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Bottom section: settings + contact */}
            <div className={cn("px-4 pb-4 pt-3", darkMode ? "border-t border-white/[0.10]" : "border-t border-black/[0.08]")}>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { setCurrentLanguage(currentLanguage === 'tr' ? 'en' : 'tr'); }}
                  className={cn("flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-all",
                    darkMode ? "bg-white/[0.08] border-white/10 text-white/60 hover:text-white hover:bg-white/15"
                              : "bg-black/[0.05] border-black/10 text-gray-500 hover:text-gray-900 hover:bg-black/10")}
                >
                  <Globe className="w-3.5 h-3.5 text-brand" />
                  {currentLanguage === 'tr' ? 'EN' : 'TR'}
                </button>
                {/* Logo yükleme mobilde BURADAN (2026-08-31 code-review): header
                    rozeti mobilde logoya bindiği için gizlendi; bu label
                    handleLogoUpload'ın mobildeki tek erişim yolu. */}
                {userRole === 'Admin' && (
                  <label className={cn("sm:hidden flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-all cursor-pointer",
                    darkMode ? "bg-white/[0.08] border-white/10 text-white/60 hover:text-white hover:bg-white/15"
                              : "bg-black/[0.05] border-black/10 text-gray-500 hover:text-gray-900 hover:bg-black/10")}>
                    {isUploadingLogo
                      ? <Clock className="w-3.5 h-3.5 animate-spin text-brand" />
                      : <Upload className="w-3.5 h-3.5 text-brand" />}
                    Logo
                    <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/avif,image/webp" className="hidden" onChange={handleLogoUpload} />
                  </label>
                )}
                {/* 2FA ayarı mobil header'dan menüye taşındı (2026-08-30) —
                    header dar ekrana sığmıyordu; kalkan sm+ header'da kalır. */}
                {user && (
                  <button
                    onClick={() => { setShowMfaSettings(true); setIsMobileMenuOpen(false); }}
                    className={cn("sm:hidden flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition-all",
                      darkMode ? "bg-white/[0.08] border-white/10 text-white/60 hover:text-white hover:bg-white/15"
                                : "bg-black/[0.05] border-black/10 text-gray-500 hover:text-gray-900 hover:bg-black/10")}
                  >
                    <ShieldCheck className="w-3.5 h-3.5 text-brand" />
                    {currentLanguage === 'tr' ? 'Güvenlik' : 'Security'}
                  </button>
                )}
                <div className={cn("flex-1 flex items-center justify-end gap-3 text-[10px]", darkMode ? "text-white/60" : "text-gray-400")}>
                  <a href="mailto:info@cetpa.com.tr" className={cn("flex items-center gap-1 transition-all", darkMode ? "hover:text-white/60" : "hover:text-gray-700")}>
                    <Mail className="w-3 h-3 text-brand" /> info@cetpa.com.tr
                  </a>
                  <span>© 2026 CETPA</span>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Phase 25: Offline Banner ── */}
      <AnimatePresence>
        {!isOnline && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="bg-amber-500 text-white text-center text-xs font-bold py-2 px-4 flex items-center justify-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
              {currentLanguage === 'tr'
                ? 'İnternet bağlantısı yok — veriler yüklenemiyor olabilir.'
                : 'No internet connection — data may not load.'}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Left Sidebar + Content Wrapper ── */}
      <div className="flex">

        {/* ── Persistent Left Sidebar (desktop only) ── */}
        {(() => {
          type SidebarItem = { label: string; subId: string; action: () => void };
          type SidebarGroup = {
            id: string; label: string; icon: React.ElementType;
            childIds?: string[];
            children?: SidebarItem[];
          };
          const tr = currentLanguage === 'tr';
          const sidebarGroups: SidebarGroup[] = [
            { id: 'dashboard', label: oc(tr).panel, icon: LayoutDashboard },
            {
              id: 'crm', label: oc(tr).crm_satis, icon: Users,
              childIds: ['sube', 'servis', 'iade', 'orders', 'online-siparisler', 'territory', 'cpq'],
              children: [
                { label: oc(tr).musteri_adaylari,       subId: 'leads',       action: () => { setActiveTab('crm'); setCrmTab('leads'); } },
                { label: oc(tr).musteriler,          subId: 'musteriler',  action: () => { setActiveTab('crm'); setCrmTab('musteriler'); } },
                { label: oc(tr).siparisler,             subId: 'orders',      action: () => setActiveTab('orders') },
                { label: osc(tr).online_siparisler,     subId: 'online-siparisler', action: () => setActiveTab('online-siparisler') },
                { label: oc(tr).iade_degisim, subId: 'iade',        action: () => setActiveTab('iade') }, // Phase 549
                { label: tr ? 'Pipeline' : 'Pipeline',             subId: 'pipeline',    action: () => { setActiveTab('crm'); setCrmTab('pipeline'); } },
                { label: oc(tr).kampanyalar,         subId: 'kampanya',    action: () => { setActiveTab('crm'); setCrmTab('kampanya'); } },
                { label: oc(tr).sozlesmeler,         subId: 'sozlesmeler', action: () => { setActiveTab('crm'); setCrmTab('sozlesmeler'); } },
                { label: tr ? 'Destek Talepleri' : 'Support',      subId: 'tickets',     action: () => { setActiveTab('crm'); setCrmTab('tickets'); } },
                { label: oc(tr).hedefler,              subId: 'hedefler',    action: () => { setActiveTab('crm'); setCrmTab('hedefler'); } },
                { label: oc(tr).komisyon,           subId: 'komisyon',    action: () => { setActiveTab('crm'); setCrmTab('komisyon'); } },
                { label: oc(tr).satis_bolgeleri,  subId: 'territory',   action: () => setActiveTab('territory') },
                { label: tr ? 'CPQ Teklif' : 'CPQ',               subId: 'cpq',         action: () => setActiveTab('cpq') },
                { label: oc(tr).subeler,              subId: 'sube',        action: () => setActiveTab('sube') },
                { label: tr ? 'Servis' : 'After-Sales',            subId: 'servis',      action: () => setActiveTab('servis') },
              ],
            },
            {
              id: 'inventory', label: oc(tr).envanter, icon: List,
              childIds: ['lotseri', 'bakim', 'mrp', 'fiyat-istihbarat'],
              children: [
                { label: tr ? 'Stok Yönetimi' : 'Stock Management', subId: 'inventory', action: () => setActiveTab('inventory') },
                { label: tr ? 'Lot / Seri Takip' : 'Lot/Serial',  subId: 'lotseri',   action: () => setActiveTab('lotseri') },
                { label: oc(tr).bakim_onarim,     subId: 'bakim',     action: () => setActiveTab('bakim') },
                { label: tr ? 'MRP II / Kapasite' : 'MRP II',     subId: 'mrp',       action: () => setActiveTab('mrp') },
                { label: oc(tr).fiyat_istihbarati, subId: 'fiyat-istihbarat', action: () => setActiveTab('fiyat-istihbarat') },
              ],
            },
            {
              id: 'lojistik', label: tr ? 'Lojistik & Depo' : 'Logistics', icon: Truck,
              childIds: ['ihracat', 'mobilewms'],
              children: [
                { label: tr ? 'Sevkiyat' : 'Shipments',              subId: 'sevkiyat',        action: () => { setActiveTab('lojistik'); setLojistikTab('sevkiyat'); } },
                { label: tr ? 'Kargo Takip' : 'Cargo Tracking',      subId: 'kargo_takip',     action: () => { setActiveTab('lojistik'); setLojistikTab('kargo_takip'); } },
                { label: oc(tr).depo,                  subId: 'depo',             action: () => { setActiveTab('lojistik'); setLojistikTab('depo'); } },
                { label: tr ? 'Bin / Lokasyon' : 'Bin / Location',   subId: 'wms',              action: () => { setActiveTab('lojistik'); setLojistikTab('wms'); } }, // Phase 554
                { label: tr ? 'Transfer' : 'Transfer',               subId: 'transfer',         action: () => { setActiveTab('lojistik'); setLojistikTab('transfer'); } },
                { label: tr ? 'QR Transfer' : 'QR Transfer',         subId: 'qr-transfer',      action: () => { setActiveTab('lojistik'); setLojistikTab('qr-transfer'); } },
                { label: tr ? 'Giden İrsaliye' : 'Dispatch Notes',   subId: 'giden_irsaliye',   action: () => { setActiveTab('lojistik'); setLojistikTab('giden_irsaliye'); } },
                { label: tr ? 'Gelen İrsaliye' : 'Receiving',        subId: 'gelen_irsaliye',   action: () => { setActiveTab('lojistik'); setLojistikTab('gelen_irsaliye'); } },
                { label: oc(tr).tedarik_zinciri_kpi, subId: 'tedarik-kpi', action: () => { setActiveTab('lojistik'); setLojistikTab('tedarik-kpi'); } }, // Phase 576
                { label: tr ? 'Araç Takip' : 'Fleet Tracking', subId: 'arac-takip',         action: () => { setActiveTab('lojistik'); setLojistikTab('arac-takip'); } }, // Phase 593
                { label: oc(tr).canli_sevkiyat, subId: 'canli',            action: () => { setActiveTab('lojistik'); setLojistikTab('canli'); } },
                { label: tr ? 'İhracat & Gümrük' : 'Export & Customs', subId: 'ihracat-gumruk', action: () => { setActiveTab('lojistik'); setLojistikTab('ihracat-gumruk'); } }, // Phase 622
                { label: oc(tr).ithalat_ihracat,   subId: 'ihracat',          action: () => setActiveTab('ihracat') },
                { label: oc(tr).mobil_wms,           subId: 'mobilewms',        action: () => setActiveTab('mobilewms') },
              ],
            },
            {
              id: 'muhasebe', label: tr ? 'Muhasebe & Finans' : 'Accounting', icon: BookOpen,
              childIds: ['ebelge', 'vergi', 'finance', 'holding', 'gelirtanima', 'dunning'],
              // Birleşik menü (2026-07-21): sidebar + AccountingModule yatay barı TEK
              // kaynaktan (MUHASEBE_MENU) render edilir → aynı liste, tekrar yok.
              children: MUHASEBE_MENU.map(m => ({
                label: tr ? m.tr : m.en,
                subId: m.id,
                target: m.target,
                action: () => {
                  if (m.target.kind === 'accounting') { setActiveTab('muhasebe'); setMuhasebeTab('genel'); setMuhasebeAccountingTab(m.target.tab); }
                  else if (m.target.kind === 'muhasebe') { setActiveTab('muhasebe'); setMuhasebeTab(m.target.tab as typeof muhasebeTab); }
                  else setActiveTab(m.target.tab);
                },
              })),
            },
            {
              id: 'satin-alma', label: oc(tr).satin_alma, icon: ShoppingCart,
              // Tek kaynak (2026-09-18): mobil sekme barı (SatinAlmaPage) ile AYNI liste — lib/satinAlmaMenu.
              children: SATIN_ALMA_MENU.map(m => ({
                label: m.etiket(tr), subId: m.key,
                action: () => { setActiveTab('satin-alma'); setPurchasingSubTab(m.key); },
              })),
            },
            {
              id: 'ik', label: tr ? 'İnsan Kaynakları' : 'HR', icon: UserCheck,
              childIds: ['selfservis', 'muhtasar', 'performans', 'mesai'],
              children: [
                { label: tr ? 'Çalışanlar & İK' : 'Employees & HR',         subId: 'ik-main',    action: () => setActiveTab('ik') },
                { label: oc(tr).mesai_devam,         subId: 'mesai',      action: () => setActiveTab('mesai') }, // Phase 552
                { label: oc(tr).performans_degerlendirme, subId: 'performans', action: () => setActiveTab('performans') },
                { label: tr ? 'Self-Servis Portalı' : 'Self-Service',        subId: 'selfservis', action: () => setActiveTab('selfservis') }, // Phase 553
                { label: tr ? 'SGK e-Bildirge' : 'SGK e-Declaration',        subId: 'sgk-bildirge', action: () => setActiveTab('ik') }, // Phase 556 (renders in IK tab)
                { label: tr ? 'Muhtasar & SGK' : 'Muhtasar & SGK',          subId: 'muhtasar',   action: () => setActiveTab('muhtasar') },
                // Masraf Yönetimi İK'dan kaldırıldı — tek kanonik yer Muhasebe grubu (Phase 548 merge)
              ],
            },
            { id: 'hukuk',    label: oc(tr).hukuk_uyum,  icon: ShieldCheck },
            { id: 'proje',    label: tr ? 'Proje Yönetimi' : 'Projects',           icon: TargetIcon },
            { id: 'production', label: oc(tr).uretim,              icon: Factory },
            { id: 'kalite',   label: tr ? 'Kalite Yönetimi' : 'Quality',           icon: Award },
            { id: 'kurumsal', label: tr ? 'Kurumsal Yönetim' : 'Governance',       icon: Building2 },
            { id: 'b2b',      label: tr ? 'B2B Bayi Portalı' : 'B2B Portal',       icon: ShoppingBag },
            { id: 'risk',     label: tr ? 'Risk & Uyarılar' : 'Risk',              icon: AlertTriangle },
            {
              id: 'reports', label: oc(tr).raporlar, icon: BarChart3,
              children: [
                { label: oc(tr).genel_bakis,          subId: 'r-genel',    action: () => { setActiveTab('reports'); setAppReportsTab('genel'); } },
                { label: oc(tr).crm_satis,       subId: 'r-crm',      action: () => { setActiveTab('reports'); setAppReportsTab('crm'); } },
                { label: oc(tr).envanter,            subId: 'r-envanter', action: () => { setActiveTab('reports'); setAppReportsTab('envanter'); } },
                { label: oc(tr).lojistik,            subId: 'r-lojistik', action: () => { setActiveTab('reports'); setAppReportsTab('lojistik'); } },
                { label: tr ? 'İnsan Kaynakları' : 'HR',           subId: 'r-ik',       action: () => { setActiveTab('reports'); setAppReportsTab('ik'); } },
                { label: tr ? 'Ürün Performansı' : 'Products',     subId: 'r-urunler',  action: () => { setActiveTab('reports'); setAppReportsTab('urunler'); } },
                { label: oc(tr).analitik,            subId: 'r-analitik', action: () => { setActiveTab('reports'); setAppReportsTab('analitik'); } },
              ],
            },
            { id: 'onaylar',   label: oc(tr).onaylar,           icon: CheckCircle2 },
            ...(userRole === 'Admin' ? [{
              id: 'admin', label: tr ? 'Yönetim' : 'Admin', icon: Shield,
              children: [
                { label: oc(tr).genel_bakis,    subId: 'a-overview', action: () => { setActiveTab('admin'); setAdminTab('overview'); } },
                { label: oc(tr).kullanicilar,       subId: 'a-users',    action: () => { setActiveTab('admin'); setAdminTab('users'); } },
                { label: tr ? 'Erişim Kontrolü' : 'Access',  subId: 'a-access',   action: () => { setActiveTab('admin'); setAdminTab('access'); } },
                { label: 'Audit Log',                          subId: 'a-auditlog', action: () => { setActiveTab('admin'); setAdminTab('auditlog'); } },
                { label: tr ? 'Şirket Bilgileri' : 'Company', subId: 'a-company',  action: () => { setActiveTab('admin'); setAdminTab('company'); } },
                ...(isSuperAdmin ? [{ label: oc(tr).musteri_yonetimi, subId: 'a-tenants', action: () => { setActiveTab('admin'); setAdminTab('tenants'); } }] : []),
              ],
            }] as SidebarGroup[] : []),
            ...((userRole === 'Admin' || userRole === 'Manager') ? [{ id: 'settings', label: oc(tr).ayarlar, icon: Settings }] as SidebarGroup[] : []),
          ].filter(g => canAccess(g.id));

          return (
            <aside className={cn(
              'hidden lg:flex flex-col w-56 xl:w-60 shrink-0 sticky top-16 overflow-y-auto border-r scrollbar-thin',
              'h-[calc(100vh-4rem)]',
              darkMode ? 'bg-[#0a0a0a] border-white/[0.08]' : 'bg-white/90 backdrop-blur border-gray-100'
            )}>
              <nav className="flex-1 py-2 px-1.5 space-y-0.5 overflow-y-auto">
                {sidebarGroups.map(group => {
                  const Icon = group.icon;
                  const isGroupActive = activeTab === group.id || (group.childIds ?? []).includes(activeTab);
                  const isChildActive = (subId: string, target?: MuhasebeTarget) => {
                    // check if this sub-item corresponds to current state
                    if (subId === activeTab) return true;
                    if (subId === 'ik-main' && activeTab === 'ik') return true; // IK main
                    if (subId === 'tedarikci-portal' && activeTab === 'satin-alma' && purchasingSubTab === 'tedarikci-portal') return true; // Phase 551
                    if (activeTab === 'crm') return subId === crmTab;
                    if (activeTab === 'muhasebe') {
                      // Birleşik menü: hedefe göre eşle (aynı isimli rapor/ERP öğeleri
                      // çakışmasın — ERP sekmesi yalnız 'genel'de, rapor kendi tab'ında aktif).
                      if (target) {
                        if (target.kind === 'accounting') return muhasebeTab === 'genel' && muhasebeAccountingTab === target.tab;
                        if (target.kind === 'muhasebe') return muhasebeTab === target.tab;
                        return false; // app hedefleri yukarıda subId===activeTab ile yakalanır
                      }
                      return muhasebeTab === 'genel' ? subId === muhasebeAccountingTab : subId === muhasebeTab;
                    }
                    if (activeTab === 'lojistik') return subId === lojistikTab;
                    if (activeTab === 'satin-alma') return subId === purchasingSubTab;
                    if (activeTab === 'admin') return subId === `a-${adminTab}`;
                    if (activeTab === 'reports') return subId === `r-${appReportsTab}`;
                    return false;
                  };
                  const hasChildren = group.children && group.children.length > 0;

                  return (
                    <div key={group.id}>
                      <div className="relative">
                      <button
                        onClick={() => {
                          if (isGroupActive && !hasChildren) return;
                          setKapaliMenuGruplari(prev => { if (!prev.has(group.id)) return prev; const n = new Set(prev); n.delete(group.id); return n; });
                          setSelectedLead(null); setSelectedOrder(null); // detay görünümünü kapat
                          setActiveTab(group.id);
                          if (group.id === 'crm') setCrmTab('leads');
                          if (group.id === 'muhasebe') setMuhasebeTab('genel');
                          if (group.id === 'lojistik') setLojistikTab('sevkiyat');
                          if (group.id === 'satin-alma') setPurchasingSubTab('pos');
                          if (group.id === 'admin') setAdminTab('overview');
                          if (group.id === 'reports') setAppReportsTab('genel');
                        }}
                        className={cn(
                          'w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-xs font-semibold transition-all text-left',
                          isGroupActive && !hasChildren
                            ? darkMode ? 'bg-brand/20 text-brand' : 'bg-brand/10 text-brand'
                            : isGroupActive && hasChildren
                              ? darkMode ? 'text-white font-bold' : 'text-gray-900 font-bold'
                              : darkMode ? 'text-white/50 hover:text-white/80 hover:bg-white/[0.06]' : 'text-gray-500 hover:text-gray-900 hover:bg-gray-50'
                        )}
                      >
                        <Icon className={cn('w-4 h-4 shrink-0', isGroupActive ? 'text-brand' : '')} />
                        <span className={cn('truncate flex-1', hasChildren && 'pr-6')}>{group.label}</span>
                      </button>
                      {/* Ok AYRI bir hedef: aktif grupta alt listeyi kapatır/açar; pasif grupta gruba gider (liste açık gelir).
                          Düğme içinde düğme geçersiz HTML olduğundan satırın üstüne konumlandırılır. */}
                      {hasChildren && (
                        <button
                          type="button"
                          aria-expanded={isGroupActive && !kapaliMenuGruplari.has(group.id)}
                          aria-label={`${group.label} — ${isGroupActive && !kapaliMenuGruplari.has(group.id) ? (tr ? 'alt menüyü gizle' : 'collapse submenu') : (tr ? 'alt menüyü göster' : 'expand submenu')}`}
                          onClick={e => {
                            e.stopPropagation();
                            if (!isGroupActive) { (e.currentTarget.previousElementSibling as HTMLButtonElement | null)?.click(); return; }
                            setKapaliMenuGruplari(prev => { const n = new Set(prev); if (n.has(group.id)) n.delete(group.id); else n.add(group.id); return n; });
                          }}
                          className={cn('absolute right-1 top-1/2 -translate-y-1/2 p-1.5 rounded-lg transition-colors', darkMode ? 'hover:bg-white/10' : 'hover:bg-gray-100')}
                        >
                          <ChevronDown className={cn('w-3 h-3 shrink-0 transition-transform', isGroupActive && !kapaliMenuGruplari.has(group.id) ? 'rotate-180 text-brand' : darkMode ? 'text-white/60' : 'text-gray-300')} />
                        </button>
                      )}
                      </div>

                      {hasChildren && isGroupActive && !kapaliMenuGruplari.has(group.id) && (
                        <div className="mt-0.5 ml-3 pl-2.5 border-l space-y-0.5 pb-1" style={{ borderColor: darkMode ? 'rgba(255,255,255,0.08)' : '#e5e7eb' }}>
                          {group.children!.map(child => {
                            const active = isChildActive(child.subId, (child as { target?: MuhasebeTarget }).target);
                            return (
                              <button
                                key={child.subId}
                                onClick={() => { setSelectedLead(null); setSelectedOrder(null); child.action(); setIsMobileMenuOpen(false); }}
                                className={cn(
                                  'w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition-all',
                                  active
                                    ? darkMode ? 'bg-brand/20 text-brand' : 'bg-brand/10 text-brand font-semibold'
                                    : darkMode ? 'text-white/65 hover:text-white/70 hover:bg-white/[0.05]' : 'text-gray-500 hover:text-gray-800 hover:bg-gray-50'
                                )}
                              >
                                {child.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </nav>
            </aside>
          );
        })()}

        {/* pb-28: mobilde yüzen butonlar (sohbet + onboarding) sayfa sonunu
            örtüyordu (2026-08-30 SS denetimi) — içerik dibi butonların üstüne
            kadar kaydırılabilir olmalı. sm+'da eski dolgu korunur. */}
        <main className="flex-1 min-w-0 px-3 sm:px-4 lg:px-6 py-4 sm:py-6 pb-28 sm:pb-6 overflow-x-hidden">

          {/* ── Red-team Fix: Integration Staleness Banner ────────────── */}
          {staleIntegrations.length > 0 && !staleAlertDismissed && (
            <div className="mb-4 flex items-center gap-3 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
              <AlertCircle className="w-4 h-4 text-amber-500 flex-shrink-0" />
              <p className="text-xs font-semibold text-amber-800 flex-1">
                {currentLanguage === 'tr'
                  ? `⚠️ ${staleIntegrations.join(', ')} entegrasyonu 24 saatten uzun süredir senkronize edilmedi. Muhasebe verileriniz güncel olmayabilir.`
                  : `⚠️ ${staleIntegrations.join(', ')} integration hasn't synced in 24+ hours. Your accounting data may be stale.`}
              </p>
              <button onClick={() => { setActiveTab('settings'); setStaleAlertDismissed(true); }} className="text-xs font-bold text-amber-700 underline whitespace-nowrap">
                {currentLanguage === 'tr' ? 'Ayarlara Git' : 'Fix in Settings'}
              </button>
              <button onClick={() => setStaleAlertDismissed(true)} className="text-amber-400 hover:text-amber-600 ml-1 text-sm font-bold leading-none">✕</button>
            </div>
          )}

          {/* ── Red-team Fix: PWA Install Banner ─────────────────────── */}
          {showPwaBanner && (
            <div className="mb-4 flex items-center gap-3 bg-blue-50 border border-blue-200 rounded-xl px-4 py-3">
              <span className="text-lg flex-shrink-0">📲</span>
              <p className="text-xs font-semibold text-blue-800 flex-1">
                {currentLanguage === 'tr' ? 'CETPA\'yı ana ekrana ekleyin — çevrimdışı da çalışır.' : 'Install CETPA on your home screen — works offline too.'}
              </p>
              <button onClick={installPwa} className="apple-button-primary text-xs px-4 py-1.5 whitespace-nowrap">
                {currentLanguage === 'tr' ? 'Yükle' : 'Install'}
              </button>
              <button onClick={() => setShowPwaBanner(false)} className="text-blue-400 hover:text-blue-600 ml-1 text-sm font-bold leading-none">✕</button>
            </div>
          )}

          {/* ── 2FA: girişte challenge (oturum doğrulanana dek veri yüklenmez) ── */}
          {mfaChallenge && ikiAdimPenceresi}

          {/* ── Role atanmamış: sessizce 'Sales'e düşmek yerine durdur ── */}
          {roleMissing && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
              <div className="apple-card max-w-md w-full p-8 space-y-4 text-center max-h-[90vh] overflow-y-auto">
                <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center mx-auto">
                  <ShieldCheck className="w-6 h-6 text-amber-600" />
                </div>
                <h3 className="font-bold text-gray-900 text-base">
                  {currentLanguage === 'tr' ? 'Hesabınıza rol atanmamış' : 'No role assigned to your account'}
                </h3>
                <p className="text-sm text-gray-600 leading-relaxed">
                  {currentLanguage === 'tr'
                    ? 'Bu hesap için bir kullanıcı rolü tanımlı değil, bu yüzden erişim açılamıyor. Lütfen yöneticinizden Süper-admin panelinden bir rol atamasını isteyin.'
                    : 'No user role is defined for this account, so access cannot be granted. Please ask your administrator to assign a role from the Super-admin panel.'}
                </p>
                {/* Davet bağlantısıyla gelip takılan kullanıcı GERÇEK sebebi görsün
                    (süresi dolmuş / kullanılmış / başka e-posta için) — aksi halde
                    yukarıdaki genel metin yanıltıcı olur. */}
                {inviteError && (
                  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2 leading-relaxed">
                    {currentLanguage === 'tr' ? 'Davet bağlantısı işlenemedi: ' : 'Invite link could not be applied: '}
                    <span className="font-semibold">{inviteError}</span>
                  </p>
                )}
                <button onClick={handleLogout} className="apple-button-primary w-full justify-center py-2.5 text-sm">
                  {currentLanguage === 'tr' ? 'Çıkış Yap' : 'Log Out'}
                </button>
              </div>
            </div>
          )}

          {/* ── 2FA: kullanıcı güvenlik ayarları ── */}
          {showMfaSettings && user && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setShowMfaSettings(false)}>
              <div className="w-full max-w-md max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                <MfaSettings currentLanguage={currentLanguage as 'tr' | 'en'} />
                <button onClick={() => setShowMfaSettings(false)} className="mt-3 w-full apple-button-secondary justify-center py-2.5 text-sm">
                  {oc(currentLanguage).kapat}
                </button>
              </div>
            </div>
          )}

          {/* ── Red-team Fix: KVKK Data Processing Modal ─────────────── */}
          {showKvkkModal && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
              <div className="apple-card max-w-md w-full p-8 space-y-5 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-blue-100 flex items-center justify-center flex-shrink-0">
                    <ShieldCheck className="w-5 h-5 text-blue-600" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-base">
                    {currentLanguage === 'tr' ? 'KVKK Veri İşleme Bildirimi' : 'Data Processing Notice (KVKK/GDPR)'}
                  </h3>
                </div>
                <p className="text-sm text-gray-600 leading-relaxed">
                  {currentLanguage === 'tr'
                    ? 'CETPA, iş verilerinizi kendi yönetimindeki sunucuda çalışan veritabanında saklar; kimlik doğrulama ve dosya depolama Google Firebase (AB/Frankfurt) üzerindedir. 6698 sayılı KVKK kapsamında kişisel verilerin işlenmesine açık rızanız gerekmektedir. Verileriniz üçüncü şahıslarla paylaşılmaz.'
                    : 'CETPA stores your business data in a database on a server it operates; authentication and file storage run on Google Firebase (Frankfurt, EU). Processing personal data under KVKK (Law 6698) requires your explicit consent. Your data is not shared with third parties.'}
                </p>
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                  <p className="text-xs text-amber-800 font-medium">
                    {currentLanguage === 'tr'
                      ? '⚠️ Kamu sektörü ve finans kuruluşları için yerli sunucu seçeneğini inceleyiniz: info@cetpa.com.tr'
                      : '⚠️ Public sector & financial institutions: inquire about on-premise hosting at info@cetpa.com.tr'}
                  </p>
                </div>
                {kvkkConcern ? (
                  <div className="flex flex-col gap-3">
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 space-y-2">
                      <p className="text-sm text-gray-700">
                        {currentLanguage === 'tr'
                          ? 'KVKK, veri saklama veya yerli sunucu talepleriniz için ekibimize ulaşın:'
                          : 'Reach our team for data residency, retention or on-premise requests:'}
                      </p>
                      <div className="flex items-center justify-between gap-2 bg-white border border-gray-200 rounded-lg px-3 py-2">
                        <span className="text-sm font-semibold text-gray-900 select-all">info@cetpa.com.tr</span>
                        <button onClick={copyKvkkContact} className="text-xs font-bold text-brand hover:underline whitespace-nowrap">
                          {kvkkCopied ? (currentLanguage === 'tr' ? '✓ Kopyalandı' : '✓ Copied') : (oc(currentLanguage).kopyala)}
                        </button>
                      </div>
                      <a href="mailto:info@cetpa.com.tr?subject=KVKK%20Talebi" className="block text-xs text-brand hover:underline">
                        {currentLanguage === 'tr' ? 'E-posta uygulamasında aç →' : 'Open in mail app →'}
                      </a>
                    </div>
                    <button onClick={() => setKvkkConcern(false)} className="apple-button-secondary w-full py-3 text-sm font-bold">
                      {oc(currentLanguage).geri}
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    <button onClick={acceptKvkk} className="apple-button-primary w-full py-3 text-sm font-bold">
                      {currentLanguage === 'tr' ? 'Okudum, Kabul Ediyorum' : 'I Understand & Accept'}
                    </button>
                    <button onClick={() => setKvkkConcern(true)} className="apple-button-secondary w-full py-3 text-sm font-bold text-center">
                      {currentLanguage === 'tr' ? 'Sorun Var?' : 'Concerns?'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ── Gemini AI (Yapay Zeka Destek Modülü) kullanım onayı ── */}
          {showAiConsentModal && (
            <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
              <div className="apple-card max-w-md w-full p-8 space-y-5 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-violet-100 flex items-center justify-center flex-shrink-0">
                    <Sparkles className="w-5 h-5 text-violet-600" />
                  </div>
                  <h3 className="font-bold text-gray-900 text-base">
                    {currentLanguage === 'tr' ? 'Yapay Zeka Destek Modülü' : 'AI Support Module'}
                  </h3>
                </div>
                <p className="text-sm text-gray-600 leading-relaxed">
                  {currentLanguage === 'tr'
                    ? 'Yapay Zeka Destek Modülünü (lead skorlama, AI sohbet, analiz önerileri) kullanabilmek için aydınlatma metni ve kullanıcı sözleşmesi metnine onay verilmesi gerekmektedir.'
                    : 'To use the AI Support Module (lead scoring, AI chat, analysis suggestions), you must consent to the disclosure notice and user agreement.'}
                </p>

                {aiConsentExpanded && (
                  <div className="bg-gray-50 border border-gray-200 rounded-xl p-4 max-h-56 overflow-y-auto text-xs text-gray-600 leading-relaxed space-y-2">
                    {aiConsentExpanded === 'aydinlatma' ? (
                      currentLanguage === 'tr' ? (
                        <>
                          <p><strong>Aydınlatma Metni (KVKK m.10):</strong></p>
                          <p>Bu modülü kullandığınızda; lead/müşteri adı, şirket, iletişim bilgileri ve girdiğiniz notlar gibi kişisel veriler, analiz/skorlama/öneri üretimi amacıyla Google LLC tarafından işletilen Gemini API'ye (ABD merkezli, uluslararası veri aktarımı içerir) iletilir. Veriler Google'ın kendi saklama politikaları kapsamında işlenir, CETPA tarafından reklam/pazarlama amacıyla kullanılmaz veya üçüncü kişilerle paylaşılmaz. Onayınızı istediğiniz zaman Ayarlar'dan geri çekebilirsiniz; geri çekmeniz AI destekli özellikleri devre dışı bırakır, uygulamanın diğer işlevlerini etkilemez.</p>
                        </>
                      ) : (
                        <>
                          <p><strong>Disclosure Notice:</strong></p>
                          <p>When you use this module, personal data you enter (lead/customer name, company, contact details, notes) is sent to Google's Gemini API (US-based, involves international data transfer) for analysis/scoring/suggestion generation. Data is processed under Google's own retention policies; CETPA does not use it for advertising and does not share it with other third parties. You may withdraw consent anytime in Settings; withdrawing disables AI-assisted features only.</p>
                        </>
                      )
                    ) : (
                      currentLanguage === 'tr' ? (
                        <>
                          <p><strong>Kullanım Koşulları:</strong></p>
                          <p>AI çıktıları (skor, öneri, analiz) otomatik üretilmiştir ve bir tavsiye niteliği taşır; nihai iş/finansal kararlar için tek başına dayanak olarak kullanılmamalıdır. CETPA, AI çıktılarının doğruluğunu garanti etmez. Modülü kötüye kullanım (örn. üçüncü kişilere ait hassas veriyi yetkisiz şekilde girme) kullanıcının sorumluluğundadır.</p>
                        </>
                      ) : (
                        <>
                          <p><strong>Terms of Use:</strong></p>
                          <p>AI outputs (scores, suggestions, analysis) are automatically generated and advisory in nature; they should not be used as the sole basis for final business/financial decisions. CETPA does not guarantee the accuracy of AI outputs. Misuse of the module (e.g. entering unauthorized sensitive third-party data) is the user's responsibility.</p>
                        </>
                      )
                    )}
                  </div>
                )}

                <div className="space-y-3">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiConsentAydinlatma}
                      onChange={e => setAiConsentAydinlatma(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-brand flex-shrink-0"
                    />
                    <span className="text-sm text-gray-700">
                      <button type="button" onClick={(e) => { e.preventDefault(); setAiConsentExpanded(aiConsentExpanded === 'aydinlatma' ? null : 'aydinlatma'); }} className="text-brand font-semibold hover:underline">
                        {currentLanguage === 'tr' ? "Aydınlatma Metni'ni" : "the Disclosure Notice"}
                      </button>
                      {currentLanguage === 'tr'
                        ? " okudum, verilerin aydınlatma metni kapsamında işlenmesine onay veriyorum."
                        : " I have read and consent to data processing under it."}
                    </span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiConsentKosullar}
                      onChange={e => setAiConsentKosullar(e.target.checked)}
                      className="mt-0.5 w-4 h-4 accent-brand flex-shrink-0"
                    />
                    <span className="text-sm text-gray-700">
                      <button type="button" onClick={(e) => { e.preventDefault(); setAiConsentExpanded(aiConsentExpanded === 'kosullar' ? null : 'kosullar'); }} className="text-brand font-semibold hover:underline">
                        {currentLanguage === 'tr' ? "Kullanım Koşulları Metni'ni" : "the Terms of Use"}
                      </button>
                      {currentLanguage === 'tr' ? " okudum, onaylıyorum." : " I have read and approve."}
                    </span>
                  </label>
                </div>

                <div className="flex flex-col gap-3">
                  <button
                    onClick={() => void acceptAiConsent()}
                    disabled={!aiConsentAydinlatma || !aiConsentKosullar}
                    className="apple-button-primary w-full py-3 text-sm font-bold disabled:opacity-40"
                  >
                    {currentLanguage === 'tr' ? 'Onayla' : 'Accept'}
                  </button>
                  <button
                    onClick={() => setShowAiConsentModal(false)}
                    className="apple-button-secondary w-full py-3 text-sm font-bold text-center"
                  >
                    {currentLanguage === 'tr' ? 'Şimdilik Reddet (AI özellikleri kapalı kalır)' : 'Decline for now (AI features stay off)'}
                  </button>
                </div>
              </div>
            </div>
          )}

        <TabErrorBoundary
          tabName={tabLabelOf(activeTab)}
          resetKey={`${activeTab}:${lojistikTab}:${crmTab}:${adminTab}:${muhasebeTab}:${purchasingSubTab}:${appReportsTab}:${muhasebeAccountingTab}`}
          lang={currentLanguage}
        >
        <React.Suspense fallback={
          <div className="flex flex-col items-center justify-center min-h-[320px] gap-4">
            <div className="w-8 h-8 rounded-full border-2 border-brand border-t-transparent animate-spin" />
            <p className="text-sm text-gray-400">{currentLanguage === 'tr' ? 'Modül yükleniyor…' : 'Loading module…'}</p>
          </div>
        }>
        <AnimatePresence mode="wait">

          {/* ── Dashboard (Home) ── */}
          {activeTab === 'dashboard' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <DashboardPage
                currentLanguage={currentLanguage}
                currentT={currentT}
                dashT={dashT}
                activeTab={activeTab}
                darkMode={darkMode}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                orders={orders}
                leads={leads}
                inventory={inventory}
                shipments={shipments}
                filteredOrders={filteredOrders}
                filteredLeads={filteredLeads}
                exchangeRates={exchangeRates}
                user={user}
                toast={toast}
                fmtKpi={fmtKpi}
                setActiveTab={setActiveTab}
                canAccess={canAccess}
                // Seçili sipariş kalmışsa liste yerine ayrıntı açılırdı.
                onDurumAc={durum => { setSiparisDurumIstegi(durum); setSelectedOrder(null); setActiveTab('orders'); }}
                onYeniSiparis={hasFullAccess('orders')
                  ? () => { setSelectedLead(null); setSelectedOrder(null); setActiveTab('orders'); setIsAddingOrder(true); }
                  : undefined}
                summaryData={summaryData}
                monthlyTarget={monthlyTarget}
                dateRange={dateRange}
                setDateRange={setDateRange}
                dashClock={dashClock}
                dashVergiDeadlines={dashVergiDeadlines}
                recentlyViewed={recentlyViewed}
                setRecentlyViewed={setRecentlyViewed}
                quickNote={quickNote}
                handleQuickNoteChange={handleQuickNoteChange}
                shipmentsExpanded={shipmentsExpanded}
                setShipmentsExpanded={setShipmentsExpanded}
                isEditingTarget={isEditingTarget}
                setIsEditingTarget={setIsEditingTarget}
                targetDraft={targetDraft}
                setTargetDraft={setTargetDraft}
                saveMonthlyTarget={saveMonthlyTarget}
                priceOverrides={priceOverrides}
                leaveRequests={leaveRequests}
                p528Dismissed={p528Dismissed}
                setP528Dismissed={setP528Dismissed}
                p595Tasks={p595Tasks}
                p595ShowForm={p595ShowForm}
                setP595ShowForm={setP595ShowForm}
                p595Draft={p595Draft}
                setP595Draft={setP595Draft}
                setSelectedLead={setSelectedLead}
                setCrmTab={setCrmTab}
                setSelectedOrder={setSelectedOrder}
                setShowOverduePanel={setShowOverduePanel}
                setGlobalSearchOpen={setGlobalSearchOpen}
              />
            </React.Suspense>
          )}

          {/* ── Reports Dashboard ── */}
          {activeTab === 'reports' && (
            <motion.div key="reports" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6">
              <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
                <RaporlarPage
                  canAccess={canAccess} hasFullAccess={hasFullAccess}
                  currentLanguage={currentLanguage} currentT={currentT}
                  orders={orders} leads={leads} inventory={inventory}
                  exchangeRates={exchangeRates} userRole={userRole} employees={employees}
                  appQuotations={appQuotations} inventoryMovements={inventoryMovements}
                  recurringOrders={recurringOrders} shipments={shipments} appReportsTab={appReportsTab}
                  setAppReportsTab={setAppReportsTab} onNavigate={setActiveTab}
                  onMusteriAc={(ad: string) => { setRaporMusteriAra(ad); setCrmTab('musteriler'); setActiveTab('crm'); }}
                  p570Targets={p570Targets} setP570Targets={setP570Targets}
                  fmtKpi={fmtKpi}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Muhasebe & Finans ── */}
          {/* ── Muhasebe & Finans ── */}
          {activeTab === 'muhasebe' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <MuhasebePage
                currentLanguage={currentLanguage}
                currentT={currentT}
                canAccess={canAccess}
                hasFullAccess={hasFullAccess}
                user={user}
                userRole={userRole}
                orders={orders}
                employees={employees}
                warehouses={warehouses}
                suppliers={suppliers}
                inventory={inventory}
                leads={leads}
                exchangeRates={exchangeRates}
                fmtKpi={fmtKpi}
                createNotification={createNotification}
                toast={toast}
                setActiveTab={setActiveTab}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                fxPos={fxPos}
                updateFx={updateFx}
                refreshFxRates={refreshFxRates}
                fxRefreshing={fxRefreshing}
                muhasebeTab={muhasebeTab}
                setMuhasebeTab={setMuhasebeTab}
                muhasebeAccountingTab={muhasebeAccountingTab}
                setMuhasebeAccountingTab={setMuhasebeAccountingTab}
                budgets={budgets}
                setBudgets={setBudgets}
                allBudgetsFirestore={allBudgetsFirestore}
                setAllBudgetsFirestore={setAllBudgetsFirestore}
                budgetDraft={budgetDraft}
                setBudgetDraft={setBudgetDraft}
                budgetMonth={budgetMonth}
                setBudgetMonth={setBudgetMonth}
                butceCurrency={butceCurrency}
                setButceCurrency={setButceCurrency}
                apPurchaseOrders={apPurchaseOrders}
                setApPurchaseOrders={setApPurchaseOrders}
                apCurrency={apCurrency}
                setApCurrency={setApCurrency}
                p607ReminderDays={p607ReminderDays}
                setP607ReminderDays={setP607ReminderDays}
                esikYazabilir={esikYazabilir}
                limitYazabilir={esikLimitYazabilir}
                esikOkunamadi={esikOkunamadi}
                bankBalance={bankBalance}
                setBankBalance={setBankBalance}
                bankBalanceDraft={bankBalanceDraft}
                setBankBalanceDraft={setBankBalanceDraft}
                bankBalanceEditing={bankBalanceEditing}
                setBankBalanceEditing={setBankBalanceEditing}
                reconMonth={reconMonth}
                setReconMonth={setReconMonth}
                p547BankAccounts={p547BankAccounts}
                setP547BankAccounts={setP547BankAccounts}
                p547FixedAssets={p547FixedAssets}
                setP547FixedAssets={setP547FixedAssets}
                p548Masraflar={p548Masraflar}
                setP548Masraflar={setP548Masraflar}
                p548Form={p548Form}
                setP548Form={setP548Form}
                p548Draft={p548Draft}
                setP548Draft={setP548Draft}
                p555Period={p555Period}
                setP555Period={setP555Period}
                p559Customer={p559Customer}
                setP559Customer={setP559Customer}
                p560ApprovalThreshold={p560ApprovalThreshold}
                setP560ApprovalThreshold={setP560ApprovalThreshold}
                p563PnlCurrency={p563PnlCurrency}
                setP563PnlCurrency={setP563PnlCurrency}
                p564FaturaFilter={p564FaturaFilter}
                setP564FaturaFilter={setP564FaturaFilter}
                p573Rules={p573Rules}
                setP573Rules={setP573Rules}
                p573Draft={p573Draft}
                setP573Draft={setP573Draft}
                p573ShowForm={p573ShowForm}
                setP573ShowForm={setP573ShowForm}
                p557Scenario={p557Scenario}
                setP557Scenario={setP557Scenario}
                p558Year={p558Year}
                setP558Year={setP558Year}
                p580Year={p580Year}
                setP580Year={setP580Year}
                p591Schedules={p591Schedules}
                setP591Schedules={setP591Schedules}
                p591ShowForm={p591ShowForm}
                setP591ShowForm={setP591ShowForm}
                p591Draft={p591Draft}
                setP591Draft={setP591Draft}
                p597Contracts={p597Contracts}
                setP597Contracts={setP597Contracts}
                p597ShowForm={p597ShowForm}
                setP597ShowForm={setP597ShowForm}
                p597Draft={p597Draft}
                setP597Draft={setP597Draft}
                p610Period={p610Period}
                setP610Period={setP610Period}
                p617Month={p617Month}
                setP617Month={setP617Month}
                p623LCs={p623LCs}
                setP623LCs={setP623LCs}
                p623ShowForm={p623ShowForm}
                setP623ShowForm={setP623ShowForm}
                p623Draft={p623Draft}
                setP623Draft={setP623Draft}
                p625BudgetYear={p625BudgetYear}
                setP625BudgetYear={setP625BudgetYear}
                p625BudgetData={p625BudgetData}
                setP625BudgetData={setP625BudgetData}
                p625EditMonth={p625EditMonth}
                setP625EditMonth={setP625EditMonth}
                p630InvoicePeriod={p630InvoicePeriod}
                setP630InvoicePeriod={setP630InvoicePeriod}
                p634Period={p634Period}
                setP634Period={setP634Period}
                p638MatchResults={p638MatchResults}
                setP638MatchResults={setP638MatchResults}
                p638Running={p638Running}
                setP638Running={setP638Running}
                p640Subs={p640Subs}
                setP640Subs={setP640Subs}
                p640ShowForm={p640ShowForm}
                setP640ShowForm={setP640ShowForm}
                p640Draft={p640Draft}
                setP640Draft={setP640Draft}
                p643Txns={p643Txns}
                setP643Txns={setP643Txns}
                p643ShowForm={p643ShowForm}
                setP643ShowForm={setP643ShowForm}
                p643Draft={p643Draft}
                setP643Draft={setP643Draft}
              />
            </React.Suspense>
          )}


          {/* ── Satın Alma ── */}
          {activeTab === 'satin-alma' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <SatinAlmaPage
                aiOnayli={aiConsentGiven}
                currentLanguage={currentLanguage}
                canAccess={canAccess}
                hasFullAccess={hasFullAccess}
                user={user}
                userRole={userRole}
                darkMode={darkMode}
                orders={orders}
                inventory={inventory}
                inventoryCategories={inventoryCategories}
                suppliers={suppliers}
                companyId={storeCompanyId ?? user?.uid ?? null}
                exchangeRates={exchangeRates}
                fmtKpi={fmtKpi}
                toast={toast}
                setActiveTab={setActiveTab}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                purchasingSubTab={purchasingSubTab}
                setPurchasingSubTab={setPurchasingSubTab}
                apPurchaseOrders={apPurchaseOrders}
                addingSupplier={addingSupplier}
                setAddingSupplier={setAddingSupplier}
                editingSupplier={editingSupplier}
                setEditingSupplier={setEditingSupplier}
                supplierSearch={supplierSearch}
                setSupplierSearch={setSupplierSearch}
                newSupplier={newSupplier}
                setNewSupplier={setNewSupplier}
                vknLookupLoading={vknLookupLoading}
                vknLookupMsg={vknLookupMsg}
                setVknLookupMsg={setVknLookupMsg}
                handleVknLookup={handleVknLookup}
                handleSaveSupplier={handleSaveSupplier}
                handleDeleteSupplier={handleDeleteSupplier}
                quickPOProduct={quickPOProduct}
                setQuickPOProduct={setQuickPOProduct}
                p551SelSupplier={p551SelSupplier}
                setP551SelSupplier={setP551SelSupplier}
                p567Ratings={p567Ratings}
                saveSupplierRating={saveSupplierRating}
                p608SelProduct={p608SelProduct}
                setP608SelProduct={setP608SelProduct}
                p608Quotes={p608Quotes}
                setP608Quotes={setP608Quotes}
                p608ShowForm={p608ShowForm}
                setP608ShowForm={setP608ShowForm}
                p608Draft={p608Draft}
                setP608Draft={setP608Draft}
                p612Budgets={p612Budgets}
                p612Yuklendi={p612Yuklendi}
                setP612Budgets={setP612Budgets}
                p612ShowForm={p612ShowForm}
                setP612ShowForm={setP612ShowForm}
                p612Draft={p612Draft}
                setP612Draft={setP612Draft}
                p627Risks={p627Risks}
                setP627Risks={setP627Risks}
                p627ShowForm={p627ShowForm}
                setP627ShowForm={setP627ShowForm}
                p627Draft={p627Draft}
                setP627Draft={setP627Draft}
              />
            </React.Suspense>
          )}

          {/* ── Phase 552: Mesai & Devam (Time & Attendance) ── */}
          {activeTab === 'mesai' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Mesai bloğu MesaiPage'e çıkarıldı (2026-09-03, App.tsx bölme). */}
              <MesaiPage
                currentLanguage={currentLanguage} hasFullAccess={hasFullAccess}
                p552Records={p552Records}
                p552AddForm={p552AddForm} setP552AddForm={setP552AddForm}
                p552Draft={p552Draft} setP552Draft={setP552Draft}
              />
            </React.Suspense>
          )}

          {/* ── Phase 553: Çalışan Self-Servis Portalı ── */}
          {activeTab === 'selfservis' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Self-servis bloğu SelfservisPage'e çıkarıldı (2026-09-03, App.tsx bölme). */}
              <SelfservisPage
                currentLanguage={currentLanguage} user={user}
                employees={employees} payrolls={payrolls} p552Records={p552Records}
              />
            </React.Suspense>
          )}

          {/* ── İnsan Kaynakları ── */}
          {activeTab === 'ik' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <IKPage
                currentLanguage={currentLanguage}
                canAccess={canAccess}
                hasFullAccess={hasFullAccess}
                user={user}
                userRole={userRole}
                darkMode={darkMode}
                orders={orders}
                leads={leads}
                employees={employees}
                exchangeRates={exchangeRates}
                fmtKpi={fmtKpi}
                toast={toast}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                leaveRequests={leaveRequests}
                showLeaveForm={showLeaveForm}
                setShowLeaveForm={setShowLeaveForm}
                leaveForm={leaveForm}
                setLeaveForm={setLeaveForm}
                payrollMonth={payrollMonth}
                setPayrollMonth={setPayrollMonth}
                payrollView={payrollView}
                setPayrollView={setPayrollView}
                p552Records={p552Records}
                p556Period={p556Period}
                setP556Period={setP556Period}
                p572SelEmpId={p572SelEmpId}
                setP572SelEmpId={setP572SelEmpId}
                p599Ratings={p599Ratings}
                setP599Ratings={setP599Ratings}
                p599SelEmp={p599SelEmp}
                setP599SelEmp={setP599SelEmp}
                p616Period={p616Period}
                setP616Period={setP616Period}
                p629KpiPeriod={p629KpiPeriod}
                setP629KpiPeriod={setP629KpiPeriod}
                p636Month={p636Month}
                setP636Month={setP636Month}
                p636Payrolls={p636Payrolls}
                setP636Payrolls={setP636Payrolls}
                p636Calculated={p636Calculated}
                setP636Calculated={setP636Calculated}
              />
            </React.Suspense>
          )}

          {/* ── Hukuk & Uyum ── */}
          {activeTab === 'hukuk' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Hukuk bloğu (Phase 598 sözleşme uyarıları + LegalModule) HukukPage'e çıkarıldı (2026-09-03, App.tsx bölme). */}
              <HukukPage
                currentLanguage={currentLanguage} user={user} userRole={userRole}
                canAccess={canAccess} hasFullAccess={hasFullAccess}
                p597Contracts={p597Contracts}
                p598AlertDays={p598AlertDays} setP598AlertDays={setP598AlertDays}
              />
            </React.Suspense>
          )}

          {/* ── Proje Yönetimi ── */}
          {activeTab === 'proje' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Proje bloğu ProjePage'e çıkarıldı (2026-08-31, App.tsx bölme). */}
              <ProjePage
                currentLanguage={currentLanguage} isModuleAuthenticated={!!user && hasFullAccess('proje')} userRole={userRole}
                canAccess={canAccess} hasFullAccess={hasFullAccess} toast={toast}
                p582Projects={p582Projects} p582ShowForm={p582ShowForm} setP582ShowForm={setP582ShowForm}
                p582Draft={p582Draft} setP582Draft={setP582Draft} p582EditId={p582EditId} setP582EditId={setP582EditId}
                p618Projects={p618Projects} p618ShowForm={p618ShowForm} setP618ShowForm={setP618ShowForm}
                p618Draft={p618Draft} setP618Draft={setP618Draft} p618EditId={p618EditId} setP618EditId={setP618EditId}
              />
            </React.Suspense>
          )}

          {activeTab === 'kalite' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Kalite bloğu KalitePage'e çıkarıldı (2026-08-31, App.tsx bölme). */}
              <KalitePage
                currentLanguage={currentLanguage} isModuleAuthenticated={!!user && hasFullAccess('kalite')}
                canAccess={canAccess} hasFullAccess={hasFullAccess} toast={toast}
                p587Checks={p587Checks} p587NewItem={p587NewItem} setP587NewItem={setP587NewItem}
                qualityActiveTab={qualityActiveTab} setQualityActiveTab={setQualityActiveTab}
                p615Metrics={p615Metrics} p615ShowForm={p615ShowForm} setP615ShowForm={setP615ShowForm}
                p615Draft={p615Draft} setP615Draft={setP615Draft} p615EditId={p615EditId} setP615EditId={setP615EditId}
              />
            </React.Suspense>
          )}

          {activeTab === 'production' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Üretim bloğu UretimPage'e çıkarıldı (2026-08-31, App.tsx bölme). */}
              <UretimPage
                currentLanguage={currentLanguage} isAuthenticated={!!user}
                canAccess={canAccess} hasFullAccess={hasFullAccess}
                setActiveTab={setActiveTab} toast={toast}
                p605Capacity={p605Capacity} p605ShowForm={p605ShowForm} setP605ShowForm={setP605ShowForm}
                p605Draft={p605Draft} setP605Draft={setP605Draft} p605EditId={p605EditId} setP605EditId={setP605EditId}
                p624Orders={p624Orders} p624ShowForm={p624ShowForm} setP624ShowForm={setP624ShowForm}
                p624Draft={p624Draft} setP624Draft={setP624Draft}
                p637Horizon={p637Horizon} setP637Horizon={setP637Horizon}
              />
            </React.Suspense>
          )}

          {/* ── Kurumsal Yönetim ── */}
          {activeTab === 'kurumsal' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              {/* Kurumsal blok KurumsalPage'e çıkarıldı (2026-09-03, App.tsx bölme). */}
              <KurumsalPage
                currentLanguage={currentLanguage} user={user} userRole={userRole}
                canAccess={canAccess} hasFullAccess={hasFullAccess} setActiveTab={setActiveTab}
              />
            </React.Suspense>
          )}

          {/* ── Holding grubu: Otomatik Hatırlatıcı / Holding / IFRS15 / Finans Paneli /
              E-Belge / Vergi Takvimi — TEK motion.div + TEK key altında birleşti
              (2026-08-13, kullanıcı bulgusu: aralarında geçiş "sayfa yenileniyor" gibi
              hissettiriyordu). Kök neden: her biri AYRI activeTab + AnimatePresence
              child'ıydı, geçişte tam exit→wait→enter animasyonu + üstteki büyük
              Suspense fallback'i tetikleniyordu. activeTab DEĞERLERİ DEĞİŞMEDİ —
              canAccess/RBAC, DashboardPage girişleri (setActiveTab('vergi'/'ebelge')),
              MuhasebeGroupNav, useRouteSync TOP_LEVEL_TABS hepsi aynı kaldı; yalnız
              JSX'te aynı gruba toplandı, iç içe activeTab kontrolüyle seçiliyor. */}
          {(activeTab === 'finance' || activeTab === 'ebelge' || activeTab === 'dunning' || activeTab === 'holding' || activeTab === 'gelirtanima' || activeTab === 'vergi') && (
            <motion.div key="holding-hub" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <MuhasebeMenuBar
                currentLanguage={currentLanguage}
                aktifMi={(tt) => tt.kind === 'app' && tt.tab === activeTab}
                onSelect={(tt) => {
                  if (tt.kind === 'app') { setActiveTab(tt.tab); return; }
                  setActiveTab('muhasebe');
                  if (tt.kind === 'accounting') { setMuhasebeTab('genel'); setMuhasebeAccountingTab(tt.tab); }
                  else setMuhasebeTab(tt.tab as typeof muhasebeTab);
                }}
              />

              {activeTab === 'finance' && (
                <FinancePanel orders={orders} currentLanguage={currentLanguage as 'tr' | 'en'} exchangeRates={exchangeRates} displayCurrency={kpiCurrency} />
              )}

              {activeTab === 'ebelge' && (
                !canAccess('ebelge') ? <UnauthorizedView currentLanguage={currentLanguage} tab={oc(currentLanguage).e_belge_merkezi} /> : (
                  <>
                    {!hasFullAccess('ebelge') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                    <MuhasebeGroupNav aktif="ebelge" currentLanguage={currentLanguage} onNavigate={setActiveTab} />
                    <ModuleHeader
                      title={oc(currentLanguage).e_belge_merkezi}
                      subtitle={currentLanguage === 'tr' ? 'E-Fatura, E-Arşiv, E-İrsaliye ve E-SMM belge yönetimi' : 'E-Invoice, E-Archive, E-Waybill and E-SMM document management'}
                      icon={FileText}
                    />
                    <EBelgeMerkezi
                      currentLanguage={currentLanguage}
                      isAuthenticated={!!user && hasFullAccess('ebelge')}
                      leads={leads}
                      onGoToFaturalar={() => { setActiveTab('muhasebe'); setMuhasebeTab('genel'); setMuhasebeAccountingTab('faturalar'); }}
                    />
                  </>
                )
              )}

              {activeTab === 'dunning' && (
                <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                  <DunningModule currentLanguage={currentLanguage} isAuthenticated={!!user} orders={orders} />
                </React.Suspense>
              )}

              {activeTab === 'holding' && (
                <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                  <HoldingModule currentLanguage={currentLanguage} isAuthenticated={!!user} exchangeRates={exchangeRates} />
                </React.Suspense>
              )}

              {activeTab === 'gelirtanima' && (
                <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                  <GelirTanimaModule currentLanguage={currentLanguage} isAuthenticated={!!user} />
                </React.Suspense>
              )}

              {activeTab === 'vergi' && (
                !canAccess('vergi') ? <UnauthorizedView currentLanguage={currentLanguage} tab={oc(currentLanguage).vergi_takvimi} /> : (
                  <>
                    {!hasFullAccess('vergi') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                    <MuhasebeGroupNav aktif="vergi" currentLanguage={currentLanguage} onNavigate={setActiveTab} />
                    <ModuleHeader
                      title={oc(currentLanguage).vergi_takvimi}
                      subtitle={currentLanguage === 'tr' ? 'KDV, muhtasar, kurumlar vergisi ve diğer beyanname takvimleri' : 'VAT, withholding tax, corporate tax and other declaration schedules'}
                      icon={Receipt}
                    />
                    <VergiTakvimi currentLanguage={currentLanguage} isAuthenticated={!!user && hasFullAccess('vergi')} orders={orders} />
                  </>
                )
              )}
            </motion.div>
          )}

          {/* ── Risk Panel ── */}
          {activeTab === 'risk' && (
            <motion.div key="risk" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <RiskPanel
                orders={orders}
                leads={leads}
                currentLanguage={currentLanguage as 'tr' | 'en'}
                userRole={userRole}
                setActiveTab={setActiveTab}
                exchangeRates={exchangeRates}
              />
            </motion.div>
          )}


          {/* ── eBA Onay Kuyruğu ── */}
          {activeTab === 'onaylar' && (
            <motion.div key="onaylar" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }}>
              <ApprovalQueue
                currentLanguage={currentLanguage as 'tr' | 'en'}
                isAuthenticated={!!user}
                userRole={userRole}
                userEmail={user?.email}
                userName={user?.displayName}
                acilacakTalepId={acilacakTalepId}
                onTalepAcildi={() => setAcilacakTalepId(null)}
              />
            </motion.div>
          )}

          {/* ── Admin Panel ── */}
          {/* ── Admin Panel ── */}
          {activeTab === 'admin' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <AdminPage
                adminTab={adminTab}
                setAdminTab={setAdminTab}
                isSuperAdmin={isSuperAdmin}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                canAccess={canAccess}
                hasFullAccess={hasFullAccess}
                currentLanguage={currentLanguage}
                currentT={currentT}
                orders={orders}
                leads={leads}
                inventory={inventory}
                exchangeRates={exchangeRates}
                employees={employees}
                inventoryMovements={inventoryMovements}
                userRole={userRole}
                user={user}
                isOwnerAdmin={isOwnerAdmin}
                auditLogs={auditLogs}
                companySettings={companySettings}
                setCompanySettings={setCompanySettings}
                notifPrefs={notifPrefs}
                toggleNotifPref={toggleNotifPref}
                firestoreUsers={firestoreUsers}
                mikroSettings={mikroSettings}
                lucaSettings={lucaSettings}
                setUserRole={simulatorRolunuAyarla}
                openConfirm={openConfirm}
                toast={toast}
                logAuditAction={logAuditAction}
                setActiveTab={setActiveTab}
                onSiparisAc={canAccess('orders') ? siparisiAc : undefined}
              />
            </React.Suspense>
          )}


          {/* ── Settings / Ayarlar ── */}
          {activeTab === 'settings' && (userRole === 'Admin' || userRole === 'Manager' || isOwnerAdmin) && (
            <motion.div key="settings" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-6 max-w-3xl">
              <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
                <SettingsPage
                  currentLanguage={currentLanguage}
                  userRole={userRole}
                  user={user}
                  isOwnerAdmin={isOwnerAdmin}
                  exchangeRates={exchangeRates}
                  setExchangeRates={setExchangeRates}
                  userSubscription={userSubscription}
                  paymentHistory={paymentHistory}
                  companySettings={companySettings}
                  setCompanySettings={setCompanySettings}
                  geminiApiKeySetting={geminiApiKeySetting}
                  setGeminiApiKeySetting={setGeminiApiKeySetting}
                  notifPrefs={notifPrefs}
                  toggleNotifPref={toggleNotifPref}
                  auditLogs={auditLogs}
                  webhookConfigs={webhookConfigs}
                  toast={toast}
                  logAuditAction={logAuditAction}
                  handleSelectPlan={handleSelectPlan}
                  handleCancelSubscription={handleCancelSubscription}
                  setShowPricingPage={setShowPricingPage}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── B2B Portal ── */}
          {activeTab === 'b2b' && (
            <motion.div key="b2b" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <B2BPortal user={user} userRole={userRole} leads={leads} inventory={inventory} orders={orders} currentT={currentT} currentLanguage={currentLanguage} exchangeRates={exchangeRates} />
            </motion.div>
          )}

          {/* ── Bakım-Onarım ── */}
          {activeTab === 'bakim' && (
            <motion.div key="bakim" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              {!canAccess('bakim') ? <UnauthorizedView currentLanguage={currentLanguage} tab={oc(currentLanguage).bakim_onarim} /> : (
                <>
                  {!hasFullAccess('bakim') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                  {/* ── Üretim Group Nav ── */}
                  <div className="overflow-x-auto scrollbar-none">
                    <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
                      <button onClick={() => setActiveTab('production')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Factory className="w-3.5 h-3.5" />
                        {oc(currentLanguage).uretim_yonetimi}
                      </button>
                      <button onClick={() => setActiveTab('lotseri')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Hash className="w-3.5 h-3.5" />
                        {oc(currentLanguage).lot_seri_takip}
                      </button>
                      <button className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-brand text-white shadow-sm whitespace-nowrap">
                        <Wrench className="w-3.5 h-3.5" />
                        {oc(currentLanguage).bakim_onarim}
                      </button>
                    </div>
                  </div>
                  <ModuleHeader
                    title={currentLanguage === 'tr' ? 'Bakım-Onarım Yönetimi' : 'Plant Maintenance'}
                    subtitle={currentLanguage === 'tr' ? 'Ekipman sicili, iş emirleri, bakım planı ve arıza takibi' : 'Equipment register, work orders, maintenance schedule and failure tracking'}
                    icon={Wrench}
                  />
                  <BakimModule currentLanguage={currentLanguage} isAuthenticated={!!user && hasFullAccess('bakim')} />
                </>
              )}
            </motion.div>
          )}

          {/* ── Servis Yönetimi ── */}
          {activeTab === 'servis' && (
            <motion.div key="servis" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              {!canAccess('servis') ? <UnauthorizedView currentLanguage={currentLanguage} tab={currentLanguage === 'tr' ? 'Servis Yönetimi' : 'Service Management'} /> : (
                <>
                  {!hasFullAccess('servis') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                  {/* ── CRM Group Nav ── */}
                  <div className="overflow-x-auto scrollbar-none">
                    <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
                      <button onClick={() => setActiveTab('crm')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Users className="w-3.5 h-3.5" />
                        {oc(currentLanguage).crm_satis}
                      </button>
                      <button onClick={() => setActiveTab('sube')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <GitBranch className="w-3.5 h-3.5" />
                        {oc(currentLanguage).subeler}
                      </button>
                      <button className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-brand text-white shadow-sm whitespace-nowrap">
                        <Headphones className="w-3.5 h-3.5" />
                        {oc(currentLanguage).servis}
                      </button>
                    </div>
                  </div>
                  <ModuleHeader
                    title={currentLanguage === 'tr' ? 'Servis Yönetimi' : 'After-Sales Service'}
                    subtitle={currentLanguage === 'tr' ? 'Servis talepleri, SLA takibi, garanti ve teknisyen yönetimi' : 'Service tickets, SLA tracking, warranty and technician management'}
                    icon={Headphones}
                  />
                  <ServisModule currentLanguage={currentLanguage} isAuthenticated={!!user && hasFullAccess('servis')} />
                </>
              )}
            </motion.div>
          )}

          {/* ── İthalat / İhracat ── */}
          {activeTab === 'ihracat' && (
            <motion.div key="ihracat" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              {!canAccess('ihracat') ? <UnauthorizedView currentLanguage={currentLanguage} tab={oc(currentLanguage).ithalat_ihracat} /> : (
                <>
                  {!hasFullAccess('ihracat') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                  {/* ── Lojistik Group Nav ── */}
                  <div className="overflow-x-auto scrollbar-none">
                    <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
                      <button onClick={() => setActiveTab('lojistik')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Truck className="w-3.5 h-3.5" />
                        {oc(currentLanguage).lojistik_depo}
                      </button>
                      <button className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-brand text-white shadow-sm whitespace-nowrap">
                        <Ship className="w-3.5 h-3.5" />
                        {oc(currentLanguage).ithalat_ihracat}
                      </button>
                    </div>
                  </div>
                  <ModuleHeader
                    title={currentLanguage === 'tr' ? 'İthalat / İhracat' : 'Import / Export'}
                    subtitle={currentLanguage === 'tr' ? 'Dış ticaret, akreditif ve gümrük beyanname yönetimi' : 'Foreign trade, letters of credit and customs declarations'}
                    icon={Ship}
                  />
                  <IhracatModule currentLanguage={currentLanguage} isAuthenticated={!!user && hasFullAccess('ihracat')} exchangeRates={exchangeRates} />
                </>
              )}
            </motion.div>
          )}

          {/* ── Territory Management ── */}
          {activeTab === 'territory' && (
            <motion.div key="territory" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                <TerritoryModule
                  currentLanguage={currentLanguage}
                  isAuthenticated={!!user}
                  orders={orders}
                  leads={leads}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── CPQ ── */}
          {activeTab === 'cpq' && (
            <motion.div key="cpq" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                <CPQPanel currentLanguage={currentLanguage} isAuthenticated={!!user} />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Performans Değerlendirme ── */}
          {activeTab === 'performans' && (
            <motion.div key="performans" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                <PerformansModule
                  currentLanguage={currentLanguage}
                  isAuthenticated={!!user}
                  employees={employees}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── MRP II / Kapasite Planlama ── */}
          {activeTab === 'mrp' && (
            <motion.div key="mrp" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                {/* CANLI VERI (2026-09-04): buraya eskiden `productionOrders={[]}` ve
                    `boms={[]}` geciliyordu — MRP II ekrani hem bos goruniyor hem de
                    malzeme ihtiyaci hesaplayamiyordu. productionOrders dinleyicisi
                    (p624Orders) zaten vardi; BOM icin veri kaynagi HIC YOKTU, bu yuzden
                    UrunAgaciModule + `urunAgaclari` koleksiyonu yazildi (kullanici istegi). */}
                <MRPModule
                  currentLanguage={currentLanguage}
                  isAuthenticated={!!user}
                  productionOrders={p624Orders}
                  boms={urunAgaclari}
                  inventory={inventory}
                />
                {/* Urun agaci tanimlama MRP'nin HEMEN ALTINDA: kullanici "malzeme
                    ihtiyaci cikmiyor" dedigi anda ayni ekranda tanimlayabilsin. */}
                <UrunAgaciModule
                  currentLanguage={currentLanguage}
                  isAuthenticated={!!user && hasFullAccess('mrp')}
                  inventory={inventory}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Muhtasar & SGK e-Bildirge ── */}
          {activeTab === 'muhtasar' && (
            <motion.div key="muhtasar" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                <MuhtasarModule
                  currentLanguage={currentLanguage}
                  isAuthenticated={!!user}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Mobil WMS ── */}
          {activeTab === 'mobilewms' && (
            <motion.div key="mobilewms" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              <React.Suspense fallback={<div className="apple-card p-8 text-center text-gray-400">Yükleniyor…</div>}>
                <MobileWMSModule
                  currentLanguage={currentLanguage}
                  isAuthenticated={!!user}
                  inventory={inventory}
                  orders={orders}
                  warehouses={warehouses}
                />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Şube Yönetimi ── */}
          {activeTab === 'sube' && (
            <motion.div key="sube" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              {!canAccess('sube') ? <UnauthorizedView currentLanguage={currentLanguage} tab={oc(currentLanguage).sube_yonetimi} /> : (
                <>
                  {!hasFullAccess('sube') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                  {/* ── CRM Group Nav ── */}
                  <div className="overflow-x-auto scrollbar-none">
                    <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
                      <button onClick={() => setActiveTab('crm')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Users className="w-3.5 h-3.5" />
                        {oc(currentLanguage).crm_satis}
                      </button>
                      <button className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-brand text-white shadow-sm whitespace-nowrap">
                        <GitBranch className="w-3.5 h-3.5" />
                        {oc(currentLanguage).subeler}
                      </button>
                      <button onClick={() => setActiveTab('servis')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Headphones className="w-3.5 h-3.5" />
                        {oc(currentLanguage).servis}
                      </button>
                    </div>
                  </div>
                  <ModuleHeader
                    title={oc(currentLanguage).sube_yonetimi}
                    subtitle={currentLanguage === 'tr' ? 'Şubeler, şubeler arası transfer ve şube bazlı P&L analizi' : 'Branches, inter-branch transfers and branch P&L analysis'}
                    icon={GitBranch}
                  />
                  <SubeModule currentLanguage={currentLanguage} isAuthenticated={!!user && hasFullAccess('sube')} inventory={inventory} />
                </>
              )}
            </motion.div>
          )}

          {activeTab === 'lotseri' && (
            <motion.div key="lotseri" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }} className="space-y-4">
              {!canAccess('lotseri') ? <UnauthorizedView currentLanguage={currentLanguage} tab={oc(currentLanguage).lot_seri_takip} /> : (
                <>
                  {!hasFullAccess('lotseri') && <ReadOnlyBanner currentLanguage={currentLanguage} />}
                  {/* ── Üretim Group Nav ── */}
                  <div className="overflow-x-auto scrollbar-none">
                    <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
                      <button onClick={() => setActiveTab('production')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Factory className="w-3.5 h-3.5" />
                        {oc(currentLanguage).uretim_yonetimi}
                      </button>
                      <button className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-brand text-white shadow-sm whitespace-nowrap">
                        <Hash className="w-3.5 h-3.5" />
                        {oc(currentLanguage).lot_seri_takip}
                      </button>
                      <button onClick={() => setActiveTab('bakim')} className="shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100 transition-all whitespace-nowrap">
                        <Wrench className="w-3.5 h-3.5" />
                        {oc(currentLanguage).bakim_onarim}
                      </button>
                    </div>
                  </div>
                  <ModuleHeader
                    title={currentLanguage === 'tr' ? 'Lot & Seri No Takibi' : 'Lot & Serial Tracking'}
                    subtitle={currentLanguage === 'tr' ? 'Lot kayıtları, seri numaraları, hareketler ve karantina yönetimi' : 'Lot records, serial numbers, movements and quarantine management'}
                    icon={Hash}
                  />
                  <LotSeriModule currentLanguage={currentLanguage} isAuthenticated={!!user && hasFullAccess('lotseri')} inventory={inventory} leads={leads} />
                </>
              )}
            </motion.div>
          )}

          {/* ── Fiyat İstihbaratı ── */}
          {activeTab === 'fiyat-istihbarat' && (
            <motion.div key="fiyat-istihbarat" initial={{ opacity: 0, x: 20 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -20 }}>
              <React.Suspense fallback={<div className="p-8 text-center text-gray-400 text-sm">{oc(currentLanguage).yukleniyor}</div>}>
                <PriceIntelPanel inventory={inventory} currentLanguage={currentLanguage} toast={toast as (m: string, t?: 'success' | 'error' | 'info') => void} />
              </React.Suspense>
            </motion.div>
          )}

          {/* ── Inventory ── */}
          {activeTab === 'inventory' && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <InventoryPage
                currentLanguage={currentLanguage}
                currentT={currentT}
                hasFullAccess={hasFullAccess}
                user={user}
                userRole={userRole}
                darkMode={darkMode}
                inventory={inventory}
                inventoryMovements={stokSayfasiHareketleri}
                inventoryCategories={inventoryCategories}
                orders={orders}
                warehouses={warehouses}
                consignments={consignments}
                stockDiscrepancies={stockDiscrepancies}
                aramaIstegi={stokAramaIstegi}
                exchangeRates={exchangeRates}
                fmtKpi={fmtKpi}
                toast={toast}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                selectedCategory={selectedCategory}
                setSelectedCategory={setSelectedCategory}
                setActiveTab={setActiveTab}
                setLabelItems={setLabelItems}
                setQuickPOProduct={setQuickPOProduct}
                handleFinalizeCycleCount={handleFinalizeCycleCount}
                setShowStockCount={setShowStockCount}
                setStockCountDraft={setStockCountDraft}
                setStockCountSearch={setStockCountSearch}
                p561ShowAll={p561ShowAll}
                setP561ShowAll={setP561ShowAll}
                p562ShowReservations={p562ShowReservations}
                setP562ShowReservations={setP562ShowReservations}
                p568Overhead={p568Overhead}
                setP568Overhead={setP568Overhead}
                p568SortBy={p568SortBy}
                setP568SortBy={setP568SortBy}
                p574ValMethod={p574ValMethod}
                setP574ValMethod={setP574ValMethod}
                p579Batches={p579Batches}
                setP579Batches={setP579Batches}
                p579ShowForm={p579ShowForm}
                setP579ShowForm={setP579ShowForm}
                p579Draft={p579Draft}
                setP579Draft={setP579Draft}
                p579Search={p579Search}
                setP579Search={setP579Search}
                p584CountItems={p584CountItems}
                p584SessionId={p584SessionId}
                setP584SessionId={setP584SessionId}
                setP584CountItems={setP584CountItems}
                p584Active={p584Active}
                setP584Active={setP584Active}
                p584Finalizing={p584Finalizing}
                p588Consign={p588Consign}
                setP588Consign={setP588Consign}
                p588ShowForm={p588ShowForm}
                setP588ShowForm={setP588ShowForm}
                p588Draft={p588Draft}
                setP588Draft={setP588Draft}
                p611Period={p611Period}
                setP611Period={setP611Period}
                p642Warranties={p642Warranties}
                setP642Warranties={setP642Warranties}
                p642ShowForm={p642ShowForm}
                setP642ShowForm={setP642ShowForm}
                p642Draft={p642Draft}
                setP642Draft={setP642Draft}
                p644Horizon={p644Horizon}
                setP644Horizon={setP644Horizon}
              />
            </React.Suspense>
          )}

          {/* ── CRM Pipeline ── */}
          {/* ── CRM ── */}
          {(activeTab === 'crm' || activeTab === 'iade') && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <CRMPage
                p549Iadeler={p549Iadeler}
                contracts={contracts}
                monthlyTarget={monthlyTarget}
                monthlyTargets={monthlyTargets}
                saveMonthlyTarget={saveMonthlyTarget}
                crmTab={crmTab}
                setCrmTab={setCrmTab}
                musteriAra={raporMusteriAra}
                aiOnayli={aiConsentGiven}
                selectedLead={selectedLead}
                setSelectedLead={setSelectedLead}
                hasFullAccess={hasFullAccess}
                currentLanguage={currentLanguage}
                currentT={currentT}
                orders={orders}
                leads={leads}
                inventory={inventory}
                exchangeRates={exchangeRates}
                employees={employees}
                userRole={userRole}
                user={user}
                kpiCurrency={kpiCurrency}
                setKpiCurrency={setKpiCurrency}
                appQuotations={appQuotations}
                activeTab={activeTab}
                darkMode={darkMode}
                warehouses={warehouses}
                supportTickets={supportTickets}
                commissionRules={commissionRules}
                trackView={trackView}
                setIsEditingLead={setIsEditingLead}
                setEmailCompose={setEmailCompose}
                handleToggleOrderPaid={handleToggleOrderPaid}
                openConfirm={openConfirm}
                toast={toast}
                setActiveTab={setActiveTab}
                setIsAddingLead={setIsAddingLead}
                setSelectedOrder={setSelectedOrder}
                setIsAddingOrder={setIsAddingOrder}
                logAuditAction={logAuditAction}
              />
            </React.Suspense>
          )}


          {/* ── Orders List ── */}
          {/* ── Orders + Lojistik (her ikisi de OrdersPage içinde) ── */}
          {(activeTab === 'orders' || activeTab === 'lojistik') && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <OrdersPage
                p554Bins={p554Bins}
                baslangicDurumu={siparisDurumIstegi ?? undefined}
                aracKonumlari={aracKonumlari}
                konumYazabilir={isAllowed(userRole, 'vehiclePositions', 'write')}
                irsaliyeKesebilir={isAllowed(userRole, 'shipments', 'write')}
                siparisDetayiAcilabilir={canAccess('orders')}
                kullaniciUid={user?.uid}
                selectedOrder={selectedOrder}
                setSelectedOrder={setSelectedOrder}
                lojistikTab={lojistikTab}
                setLojistikTab={setLojistikTab}
                routeStops={routeStops}
                isRouteOptimized={isRouteOptimized}
                selectedDepot={selectedDepot}
                setSelectedDepot={setSelectedDepot}
                DEPOTS={DEPOTS}
                recurringOrders={recurringOrders}
                hasFullAccess={hasFullAccess}
                currentLanguage={currentLanguage}
                currentT={currentT}
                orders={orders}
                leads={leads}
                inventory={inventory}
                exchangeRates={exchangeRates}
                employees={employees}
                userRole={userRole}
                user={user}
                kpiCurrency={kpiCurrency} setKpiCurrency={setKpiCurrency}
                activeTab={activeTab}
                darkMode={darkMode}
                warehouses={warehouses}
                vehicles={vehicles}
                locationStocks={locationStocks}
                shipments={shipments}
                setSiparisTohumu={setSiparisTohumu}
                handleMikroFatura={handleMikroFatura}
                handleMikroFaturaSonuc={handleMikroFaturaSonuc}
                handleMikroFaturaEttnEkle={handleMikroFaturaEttnEkle}
                mikroFaturaGonderiliyor={mikroFaturaGonderiliyor}
                mikroFaturaKesebilir={mikroFaturaKesebilir}
                mikroFaturaSonucuCozebilir={mikroFaturaSonucuCozebilir}
                handleEIrsaliye={handleEIrsaliye}
                eIrsaliyeGonderiliyor={eIrsaliyeGonderiliyor}
                handleIyzicoPaymentLink={handleIyzicoPaymentLink}
                setRouteStops={setRouteStops}
                handleBuildRoute={handleBuildRoute}
                handleClearRoute={handleClearRoute}
                handleToggleOrderPaid={handleToggleOrderPaid}
                trackView={trackView}
                openConfirm={openConfirm}
                toast={toast}
                setActiveTab={setActiveTab}
                setSelectedLead={setSelectedLead}
                setIsAddingOrder={setIsAddingOrder}
                logAuditAction={logAuditAction}
              />
            </React.Suspense>
          )}

          {/* ── Online Siparişler — çevrim içi mağaza (Shopify webhook) siparişleri (2026-10-02) ──
              Ayrı abonelik YOK: App'in dinlediği `orders` prop olarak gider, sayfa `magazaSiparisiMi` ile süzer.
              Sipariş detayı OrdersPage'in `selectedOrder` görünümünde yaşar → satır tıklanınca seç + 'orders'
              sekmesine geç (Global Arama `onSelectOrder` ve Lojistik sevkiyat listesiyle AYNI yol). İzin tablosunda
              iki sekmenin rolleri aynıdır; bu ekranı gören herkes detayı da açabilir.
              `ayarlaraGit` yalnız bağlantıyı DÜZENLEYEBİLEN role verilir (Yönetici ya da süper-admin — kartın
              `duzenleyebilir` kuralı ve sunucudaki `yalnizYonetici` ile AYNI koşul). Eski kapı `canAccess('settings')`ti:
              Manager'a «Bağlantıyı kur» düğmesi çiziliyor, Ayarlar'da ise kart ona salt okunur açılıyordu (çıkmaz);
              rolü Admin olmayan süper-admin ise düğmeyi hiç göremiyordu. Ayarlar sekmesinin çizim kapısı bu iki
              durumu da kabul eder → düğme hiçbir zaman Pano'ya atmaz. */}
          {activeTab === 'online-siparisler' && canAccess('online-siparisler') && (
            <React.Suspense fallback={<div className="flex justify-center py-20"><div className="animate-spin w-8 h-8 border-4 border-brand border-t-transparent rounded-full" /></div>}>
              <OnlineSiparislerPage
                orders={orders}
                currentLanguage={currentLanguage}
                onSiparisAc={siparisiAc}
                ayarlaraGit={(userRole === 'Admin' || isOwnerAdmin) ? () => setActiveTab('settings') : undefined}
              />
            </React.Suspense>
          )}

        </AnimatePresence>
        </React.Suspense>
        </TabErrorBoundary>
      </main>
      </div>{/* ── /flex wrapper (sidebar + main) ── */}


      {/* ── Add Lead Modal (Zod-validated) ── */}
      <NewLeadModal
        isOpen={isAddingLead}
        isScoring={isScoring}
        fromOrder={leadFromOrderRef.current}
        currentLanguage={currentLanguage}
        currentT={currentT}
        onClose={() => { leadFromOrderRef.current = false; setIsAddingLead(false); }}
        onSubmit={handleAddLead}
      />

      {/* ── Add Order Modal ── */}
      <AddOrderModal
        isOpen={isAddingOrder}
        onClose={() => {
          setIsAddingOrder(false);
          setSiparisTohumu(null);                   // "Siparişi kopyala" tohumu tek kullanımlıktır — sonraki açılışa taşınmasın
          bekleyenSiparisKimligiRef.current = null; // pencere kapandı: yarım kalan denemenin kimliği yeni siparişe taşınmasın
        }}
        kurlar={exchangeRates}
        tohum={siparisTohumu}
        selectedLead={selectedLead}
        setSelectedLead={setSelectedLead}
        leads={leads}
        inventory={inventory}
        warehouses={warehouses}
        branchNames={branchNames}
        currentLanguage={currentLanguage}
        currentT={currentT}
        onSubmit={handleAddOrder}
        onAddLeadClick={() => { leadFromOrderRef.current = true; setIsAddingLead(true); }}
        onGoToInventory={() => setActiveTab('inventory')}
      />

      {/* ── Add Shipment Modal ── */}
      <AddShipmentModal
        vehicles={birlesikAraclar(vehicles, warehouses) /* plaka-adlı Mikro depoları da araç sayar */}
        isOpen={isAddingShipment}
        onClose={() => {
          setIsAddingShipment(false);
          setEditingShipmentId(null);
        }}
        leads={leads}
        initialData={shipmentInitialData}
        onSubmit={handleAddShipmentSubmit}
      />

      {/* ── Edit Lead Modal ── */}
      <EditLeadModal
        isOpen={isEditingLead}
        onClose={() => setIsEditingLead(false)}
        lead={selectedLead}
        currentT={currentT}
        onSubmit={handleEditLeadSubmit}
      />

      {/* ── Sipariş düzenleme modalı OrdersPage.tsx'te ──────────────────────────
          Burada `<EditOrderModal isOpen={isEditingOrder}>` duruyordu ama `isEditingOrder`
          state'ini TRUE yapan tek bir satır yoktu (setter prop olarak da geçmiyordu): modal
          hiçbir zaman açılamıyordu — "yazıldı ama bağlanmadı" sınıfı (yetim kaldığı commit:
          `dab5a86` sayfa çıkarımı). Kullanıcının gördüğü Düzenle düğmesi OrdersPage'in kendi
          modalını açıyor; Sevk Deposu ve KDV Oranı alanları 2026-09-19'da ORAYA taşındı
          (patch sözleşmesi `siparisDuzenlemeYamasi` zaten orada). Bileşen + `handleEditOrderSubmit`
          + `isEditingOrder` state'i silindi. */}
      {/* Global search palette (⌘K) */}
      {globalSearchOpen && (
        <GlobalSearch
          orders={orders}
          leads={leads}
          inventory={inventory}
          currentLanguage={currentLanguage}
          onSelectOrder={order => {
            setSelectedOrder(order);
            setActiveTab('orders');
            setGlobalSearchOpen(false);
          }}
          onSelectLead={lead => {
            setSelectedLead(lead);
            setActiveTab('crm');
            setGlobalSearchOpen(false);
          }}
          onSelectProduct={item => {
            setStokAramaIstegi(onceki => ({ sku: item.sku, sayac: (onceki?.sayac ?? 0) + 1 }));
            setActiveTab('inventory');
            setGlobalSearchOpen(false);
          }}
          onClose={() => setGlobalSearchOpen(false)}
        />
      )}

      {/* Inventory label sheet modal */}
      {labelItems && (
        <LabelSheetModal
          items={labelItems}
          currentLanguage={currentLanguage}
          onClose={() => setLabelItems(null)}
        />
      )}

      {/* ── Back to Top (sol alt) ── */}
      <BackToTopButton />

      {/* ── Email Verification Banner ── */}
      {user && !user.isAnonymous && user.providerData?.[0]?.providerId === 'password' && !user.emailVerified && (
        <div className="fixed top-0 left-0 right-0 z-[300] bg-amber-500 text-white text-xs font-bold px-4 py-2.5 flex items-center justify-between gap-4 shadow-lg">
          <span>
            {currentLanguage === 'tr'
              ? `📧 E-posta adresinizi doğrulamanız gerekiyor. ${user.email} adresine bir doğrulama bağlantısı gönderildi.`
              : `📧 Please verify your email address. A verification link was sent to ${user.email}.`}
          </span>
          <button
            onClick={async () => { try { await sendEmailVerification(user); toast(currentLanguage === 'tr' ? 'Doğrulama e-postası yeniden gönderildi.' : 'Verification email resent.', 'success'); } catch { /* ignore */ } }}
            className="shrink-0 bg-white/20 hover:bg-white/30 rounded-lg px-3 py-1 transition-colors whitespace-nowrap"
          >
            {currentLanguage === 'tr' ? 'Yeniden Gönder' : 'Resend'}
          </button>
        </div>
      )}

      {/* ── Onboarding Checklist (post-purchase activation) ── */}
      {user && userSubscription && (
        <OnboardingChecklist
          userId={user.uid}
          currentLanguage={currentLanguage}
          onNavigate={(tab, subTarget) => {
            setSelectedLead(null); setSelectedOrder(null); // açık detay görünümünü kapat
            setActiveTab(tab as typeof activeTab);
            // Hedef sayfanın doğru alt-sekmesine/aksiyonuna indir
            if (tab === 'crm') setCrmTab(subTarget === 'musteriler' ? 'musteriler' : 'leads');
            else if (tab === 'muhasebe') setMuhasebeTab(subTarget === 'banka' ? 'banka' : 'genel');
            else if (tab === 'orders' && subTarget === 'add') setIsAddingOrder(true);
            else if (tab === 'admin') setAdminTab(subTarget === 'invite' ? 'users' : 'overview');
          }}
          onOpenImport={() => setShowDataImport(true)}
        />
      )}

      {/* ── Data Import Wizard ── */}
      <DataImportWizard
        isOpen={showDataImport}
        onClose={() => setShowDataImport(false)}
        currentLanguage={currentLanguage}
        userId={user?.uid ?? ''}
      />

      <AIChat
        currentLanguage={currentLanguage}
        businessContext={(() => {
          const buAy = bugunAnahtari().slice(0, 7);
          const thisMonth = orders.filter(o => ayAnahtari(o.createdAt) === buAy); // çözülemeyen tarih → null → bu aya sayılmaz
          // B2 (şartname «Mikro bağlantı B»): işaretli kaynaksız MF ciro dışı ama adette kalır. İptal bu ayın adedine girmez (K2).
          const totalRev = thisMonth.filter(o=>o.status!=='Cancelled' && !mfKaynaksizMi(o)).reduce((s,o)=>s+(o.totalPrice||0),0);
          const pendingOrders = orders.filter(o=>o.status==='Pending').length;
          const processingOrders = orders.filter(o=>o.status==='Processing').length;
          const lowStockItems = inventory.filter(i=>(i.stockLevel||0)<=(i.lowStockThreshold||5)).length;
          const activeLeads = leads.filter(l=>!['Closed Won','Closed Lost','Closed'].includes(l.status)).length;
          const topLead = [...leads].sort((a,b)=>(b.score||0)-(a.score||0))[0];
          // Alış iadesi siparişi müşteri siparişi değildir; müşteri iptali oranda ve toplamda kalır.
          const musteriSiparisleri = orders.filter(o => !alisIadesiSiparisiMi(o));
          const cancelledRatio = musteriSiparisleri.length > 0 ? Math.round(musteriSiparisleri.filter(siparisIptalMi).length / musteriSiparisleri.length * 100) : 0;
          return [
            `Bu Ay Ciro: ${paraYaz(totalRev, { ondalik: 0 })} (${thisMonth.filter(o => !siparisIptalMi(o)).length} sipariş)`,
            `Bekleyen Siparişler: ${pendingOrders} | İşlemde: ${processingOrders}`,
            `Düşük Stok Uyarısı: ${lowStockItems} ürün`,
            `Aktif Lead: ${activeLeads}${topLead ? ` | En Yüksek Puanlı: ${topLead.name} (${topLead.score||'?'})` : ''}`,
            `Toplam Sipariş: ${musteriSiparisleri.length} | İptal Oranı: %${cancelledRatio}`,
            `Toplam Envanter SKU: ${inventory.length} | Çalışan: ${employees.filter(e=>e.status==='Aktif').length}`,
          ].join('\n');
        })()}
      />

      {/* ── Phase 112: RMA / Return Modal ── */}
      {returnModal.open && returnModal.order && (
        <ReturnModal
          order={returnModal.order}
          onClose={() => setReturnModal({ open: false, order: null })}
          currentLanguage={currentLanguage as 'tr' | 'en'}
          userEmail={user?.email || 'guest'}
          onSuccess={(msg) => toast(msg, 'success')}
          onError={(msg) => toast(msg, 'error')}
        />
      )}

      {/* ── Phase 100: In-App Email Compose Modal ── */}
      {emailCompose.open && (
        <EmailComposeModal
          emailCompose={emailCompose}
          setEmailCompose={setEmailCompose}
          currentLanguage={currentLanguage as 'tr' | 'en'}
          userEmail={user?.email || 'system'}
          onSuccess={(msg) => toast(msg, 'success')}
          onError={(msg) => toast(msg, 'error')}
          leads={leads}
        />
      )}

      {/* ── Phase 28: Keyboard Shortcut Cheat-Sheet ── */}
      {shortcutModalOpen && (
        <ShortcutModal
          isOpen={shortcutModalOpen}
          onClose={() => setShortcutModalOpen(false)}
          currentLanguage={currentLanguage as 'tr' | 'en'}
        />
      )}

      {/* ── Phase 502: Customer Statement Modal ── */}
      {showStmtModal && (
        <CustomerStatementModal
          leadId={showStmtModal}
          onClose={() => setShowStmtModal(null)}
          leads={leads}
          orders={orders}
          currentLanguage={currentLanguage as 'tr' | 'en'}
        />
      )}

      {/* ── Phase 506: Delivery Note Modal ── */}
      {deliveryNoteOrder && (
        <DeliveryNoteModal
          order={deliveryNoteOrder}
          deliveryNoteText={deliveryNoteText}
          setDeliveryNoteText={setDeliveryNoteText}
          onClose={() => { setDeliveryNoteOrder(null); setDeliveryNoteText(''); }}
          onConfirm={async () => {
            const ord = deliveryNoteOrder;
            await handleUpdateOrderStatus(ord.id, 'Delivered');
            if (deliveryNoteText.trim()) {
              await updateDoc(doc(db, 'orders', ord.id), { deliveryNote: deliveryNoteText.trim(), deliveredAt: serverTimestamp() });
            }
            setSelectedOrder(o => (o && o.id === ord.id ? { ...o, status: 'Delivered' } : o));
            setDeliveryNoteOrder(null);
            setDeliveryNoteText('');
            toast(currentLanguage === 'tr' ? 'Sipariş teslim edildi ✓' : 'Order marked as delivered ✓', 'success');
          }}
          currentLanguage={currentLanguage as 'tr' | 'en'}
        />
      )}

      {/* ── Phase 507: Quick Stock Count Modal ── */}
      {showStockCount && (
        <StockCountModal
          isOpen={showStockCount}
          onClose={() => setShowStockCount(false)}
          currentLanguage={currentLanguage as 'tr' | 'en'}
          inventory={inventory}
          onSuccess={(msg) => toast(msg, 'success')}
          onError={(msg) => toast(msg, 'error')}
        />
      )}

      {/* ── Phase 512: Quick Shipment Modal ── */}
      {showQuickShipment && (
        <QuickShipmentModal
          order={showQuickShipment}
          onClose={() => setShowQuickShipment(null)}
          currentLanguage={currentLanguage as 'tr' | 'en'}
          onSuccess={(msg) => {
            toast(msg, 'success');
            setShowQuickShipment(null);
          }}
        />
      )}

      {/* ── Phase 538: Overdue Payments Slide-in Panel ── */}
      <OverduePanel
        isOpen={showOverduePanel}
        onClose={() => setShowOverduePanel(false)}
        currentLanguage={currentLanguage as 'tr' | 'en'}
        orders={orders}
        onMarkPaid={handleToggleOrderPaid}
      />

      {/* ── Phase 532: Payment Method Picker Modal ── */}
      {p532PayOrder && (
        <PaymentMethodModal
          order={p532PayOrder}
          onClose={() => setP532PayOrder(null)}
          onConfirm={handleConfirmPayment}
          currentLanguage={currentLanguage as 'tr' | 'en'}
        />
      )}

    </div>
  );
}
