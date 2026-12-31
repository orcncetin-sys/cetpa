import React, { useState, useCallback, useEffect } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3, Users, Shield, Activity, FileText, Building2,
  List, Package,
  RefreshCw, Upload, Mail, Image as ImageIcon, Search,
} from 'lucide-react';
import { db, storage } from '../firebase';
import {
  doc, setDoc, updateDoc, deleteDoc,
} from '../lib/dbClient';
import { ref as storageRef, uploadBytes, getDownloadURL } from 'firebase/storage';
import { logFirestoreError as handleFirestoreError, OperationType } from '../utils/firebase';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import DocumentDesigner from '../components/DocumentDesigner';
import SuperAdminPanel from '../components/SuperAdminPanel';
import MfaSifirlaDugmesi from '../components/MfaSifirlaDugmesi';
import MakbuzEkleri from '../components/tahsilat/MakbuzEkleri';
import {
  BOS_CARI_SECIMI, MusteriCariSecimi, MusteriHesapHucresi, musteriRolAdi, useMusteriHesaplari, type CariSecimi,
} from '../components/MusteriHesabiYonetimi';
import { disRolDegeriMi, rolMu, yalnizYoneticiMi } from '../lib/rbac';
import { ERISIM_MATRISI_BOLUMLERI, ERISIM_MATRISI_ROLLERI, erisimDegeri } from '../lib/sekmeYetkileri';
import { authFetch } from '../services/authFetch';
import { firmaKimligiOku, type FirmaKimligi, type FirmaKimligiAlani } from '../services/firmaKimligiIstemcisi';
import { siparisDurumEtiketi } from '../utils/durumEtiketi';
import { gorunenSiparisNo, siparisIptalMi } from '../utils/siparis';
import { gecikmisOdemeler, GECIKME_ESIK_GUN } from '../utils/pano/finansKpi';
import { UserRole, type LucaConfig, type MikroConfig } from '../types';
import type { Lead, Order, InventoryItem, InventoryMovement, Employee } from '../types';
import { tlYaz, kisaTutar } from '../utils/currency';
import { basHarf } from '../utils/buyukHarf';
import { zamanDate, tarihSaatYaz } from '../utils/zaman';
import { ISTEMCI_HATALARI_UCU, type IstemciHatalariYaniti, type IstemciHatasiKaydi } from '../lib/istemciHatasi';
import { oc } from '../i18n/ortak';
import { postaNedeniMetni, type PostaNedeni } from '../lib/postaNedeni';
import { noktaYolluYama } from '../utils/noktaYolluYama';
import { sunucuHataMetni } from '../utils/sunucuHatasi';
import { mfKaynaksizMi } from '../lib/mfKaynagi';
import { mfKaynaksizNotu, mfKaynaksizSay } from '../utils/muhasebe/faturasizDisi';

function cn(...inputs: ClassValue[]) { return twMerge(clsx(inputs)); }

type AdminTabId = 'overview' | 'users' | 'access' | 'auditlog' | 'system' | 'company' | 'evrak' | 'tenants';

// Rol Simülatörü'nde İngilizce enum değeri (RBAC/Firestore'un kullandığı gerçek
// değer) yerine Türkçe görünen ad — yalnız görünüm katmanı, setUserRole'e giden
// değeri değiştirmez.
const ROL_ADI_TR: Record<UserRole, string> = {
  [UserRole.Admin]: 'Yönetici', [UserRole.Manager]: 'Müdür', [UserRole.Sales]: 'Satış',
  [UserRole.Logistics]: 'Lojistik', [UserRole.Accounting]: 'Muhasebe', [UserRole.HR]: 'İK',
  [UserRole.Purchasing]: 'Satın Alma', [UserRole.B2B]: 'B2B', [UserRole.Dealer]: 'Bayi',
  [UserRole.Legal]: 'Hukuk', [UserRole.Corporate]: 'Kurumsal', [UserRole.Quality]: 'Kalite',
};

interface Props {
  adminTab: AdminTabId;
  setAdminTab: (tab: AdminTabId) => void;
  isSuperAdmin?: boolean;
  kpiCurrency: 'TRY' | 'USD' | 'EUR';
  setKpiCurrency: (c: 'TRY' | 'USD' | 'EUR') => void;
  canAccess: (tab: string) => boolean;
  hasFullAccess: (tab: string) => boolean;
  currentLanguage: 'tr' | 'en';
  currentT: Record<string, string>;
  orders: Order[];
  leads: Lead[];
  inventory: InventoryItem[];
  exchangeRates: Record<string, number> | null;
  employees: Employee[];
  inventoryMovements: InventoryMovement[];
  userRole: string;
  user: { email?: string | null; uid?: string; providerData?: { providerId: string }[] } | null;
  isOwnerAdmin: boolean;
  auditLogs: Record<string, unknown>[];
  companySettings: Record<string, unknown>;
  setCompanySettings: React.Dispatch<React.SetStateAction<Record<string, unknown>>>;
  notifPrefs: Record<string, boolean>;
  toggleNotifPref: (key: string) => void;
  firestoreUsers: Record<string, unknown>[];
  mikroSettings: Partial<MikroConfig>;
  lucaSettings: Partial<LucaConfig>;
  setUserRole: (role: UserRole) => void;
  openConfirm: (opts: { title: string; message: string; confirmLabel?: string; variant?: 'danger' | 'default'; onConfirm: () => void }) => void;
  toast: (msg: string, type?: string) => void;
  logAuditAction: (action: string, details: string) => Promise<void>;
  setActiveTab: (tab: string) => void;
  /** «Son Siparişler» satırından sipariş ayrıntısını açar. Yalnız Siparişler'e erişebilene verilir; yoksa tablo tıklanmaz. */
  onSiparisAc?: (order: Order) => void;
}

export default function AdminPage({
  adminTab, setAdminTab, isSuperAdmin = false, kpiCurrency, setKpiCurrency,
  canAccess, hasFullAccess, currentLanguage, currentT,
  orders, leads, inventory, exchangeRates, employees, inventoryMovements,
  userRole, user, isOwnerAdmin,
  auditLogs, companySettings, setCompanySettings,
  notifPrefs, toggleNotifPref,
  firestoreUsers, mikroSettings, lucaSettings, setUserRole, openConfirm,
  toast, logAuditAction, setActiveTab, onSiparisAc,
}: Props) {
  // İptal sipariş satış değildir (K2): adet, müşteri ve ciro bu listeden. Teslim yüzdesi ve liste ham `orders`'tan.
  const iptalsizSiparisler = orders.filter(o => !siparisIptalMi(o));
  const [inviteEmail, setInviteEmail] = useState('');
  // Manuel kullanıcı ekleme (2026-08-28): hesap HEMEN açılır, davet akışı
  // gerekmez. Dönen parola-belirleme linki admin'e gösterilir (posta teslimine
  // bağımlı değil).
  const [yeniKullanici, setYeniKullanici] = useState({ email: '', ad: '', rol: 'Sales' });
  const [yeniKullaniciDurum, setYeniKullaniciDurum] = useState<{ tip: 'ok' | 'hata'; mesaj: string; link?: string } | null>(null);
  const [yeniKullaniciMesgul, setYeniKullaniciMesgul] = useState(false);
  // Müşteri / bayi hesabı (2026-10-21, şartname «müşteri siparişlerim» H18): «Kullanıcı Ekle»de dış rol (B2B / Bayi) seçilince cari
  // seçimi ZORUNLU (listeden seçilmeden düğme pasif; serbest yazım kabul edilmez). Müşteri hesabı bağları ve «Erişimi kapat / aç»,
  // «Cari kodunu tazele» YALNIZ Yönetici / süper yönetici için (sunucu kapısıyla aynı kural, `yalnizYoneticiMi`); başkasına liste
  // isteği de gitmez.
  const [yeniCari, setYeniCari] = useState<CariSecimi>(BOS_CARI_SECIMI);
  const yeniKullaniciDisRol = disRolDegeriMi(yeniKullanici.rol);
  const musteriYonetici = yalnizYoneticiMi(rolMu(userRole) ? userRole : null, isSuperAdmin);
  const musteriHesaplari = useMusteriHesaplari(musteriYonetici && adminTab === 'users');
  /** Detayı açık kullanıcı satırı (Göster). */
  const [acikKullanici, setAcikKullanici] = useState<string | null>(null);
  const [inviteRole, setInviteRole] = useState('Sales');
  const [inviteLoading, setInviteLoading] = useState(false);
  /** Davet yazıldı ama posta gitmedi: bağlantıyı yönetici kendisi iletir. Her gönderimde sıfırlanır. */
  const [davetSonucu, setDavetSonucu] = useState<{ email: string; link: string; neden: PostaNedeni } | null>(null);
  const [p571AuditFilter, setP571AuditFilter] = useState('');
  const [p571AuditAction, setP571AuditAction] = useState<string>('all');
  const [healthData, setHealthData] = useState<{
    status: string; uptime: number; env: string;
    firebase: boolean; postgres?: boolean; posta: boolean; whatsapp: boolean; iyzico: boolean;
    timestamp: string;
  } | null>(null);
  const [statsData, setStatsData] = useState<Record<string, number> | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);

  // ── Son tarayıcı hataları (YY-1.1 K6) ──────────────────────────────────────
  // Koleksiyon dinleyicisi KALKTI (eskiden bütün `clientErrors` tarayıcıya iniyordu): sekme açılışında bir kez ve «Yenile» düğmesiyle
  // `GET /api/istemci-hatalari` çağrılır — canlı akış yok, bilerek. Sunucu kiracı süzgeci ve eski şema eşlemesini yapar; e-posta dönmez.
  const [clientErrors, setClientErrors] = useState<IstemciHatasiKaydi[]>([]);
  const [clientErrorsLoading, setClientErrorsLoading] = useState(false);
  const [clientErrorsFailed, setClientErrorsFailed] = useState(false);
  const fetchClientErrors = useCallback(async () => {
    setClientErrorsLoading(true);
    try {
      const r = await authFetch(ISTEMCI_HATALARI_UCU);
      if (!r.ok) throw new Error(String(r.status));
      const yanit = await r.json() as IstemciHatalariYaniti;
      setClientErrors(Array.isArray(yanit.kayitlar) ? yanit.kayitlar : []);
      setClientErrorsFailed(false);
    } catch {
      setClientErrorsFailed(true);   // RBAC reddi / MFA / çevrimdışı: kart hata satırı gösterir, eski liste korunur
    }
    setClientErrorsLoading(false);
  }, []);
  useEffect(() => {
    if (adminTab === 'system') void fetchClientErrors();
  }, [adminTab, fetchClientErrors]);

  const fetchSystemHealth = useCallback(async () => {
    setHealthLoading(true);
    try {
      const [hr, sr] = await Promise.all([fetch('/api/health'), authFetch('/api/admin/stats')]);
      if (hr.ok) setHealthData(await hr.json() as typeof healthData);
      if (sr.ok) { const sd = await sr.json() as { counts: Record<string, number> }; setStatsData(sd.counts); }
    } catch { /* ignore — offline */ }
    setHealthLoading(false);
  }, []);

  useEffect(() => {
    if (adminTab === 'system') void fetchSystemHealth();
  }, [adminTab, fetchSystemHealth]);

  // ── Şirket Bilgileri: kayıtlı değerler ─────────────────────────────────────
  // Uçtan gelen dokuz alan YALNIZ burada tutulur, `companySettings` deposuna yazılmaz: depo kullanıcının dokunduğu alanları
  // taşır ve kayıt yaması yalnız ondan üretilir (utils/noktaYolluYama.ts).
  const [kayitliKimlik, setKayitliKimlik] = useState<FirmaKimligi | null>(null);
  const [kimlikOkunamadi, setKimlikOkunamadi] = useState(false);
  useEffect(() => {
    if (adminTab !== 'company') return;
    let iptal = false;
    void firmaKimligiOku().then(sonuc => {
      if (iptal) return;
      if (sonuc.ok) setKayitliKimlik(sonuc.kimlik);   // başarısız okuma önceki değeri korur
      setKimlikOkunamadi(!sonuc.ok);
    });
    return () => { iptal = true; };
  }, [adminTab]);
  /** Depoda alan VARSA (boş dize dâhil) o, yoksa kayıtlı değer: kullanıcının boşalttığı alan boş kalır. */
  const sirketAlani = (alan: FirmaKimligiAlani): string =>
    (companySettings[alan] as string | undefined) ?? kayitliKimlik?.[alan] ?? '';

  // Para biçimi TEK KAYNAK: utils/currency.kisaTutar — kur yoksa '—' basar,
  // sembol '—' yolunda eklenmez ("$—" yok), sahte sabit kur uydurulmaz.
  // İmza korunuyor; çağrı yerleri değişmedi.
  const fmtKpi = (v: number, fmt: 'full' | 'K' = 'full', decimals = 0): string =>
    kisaTutar(v, { fmt, ondalik: decimals, birim: kpiCurrency, rates: exchangeRates });


  const ref = storageRef;

  return (
    <motion.div key="admin" initial={{opacity:0,x:20}} animate={{opacity:1,x:0}} exit={{opacity:0,x:-20}} className="space-y-4">
    {/* Admin Sub-tab Nav (hidden on desktop — sidebar handles nav) */}
    <div className="lg:hidden overflow-x-auto scrollbar-none">
      <div className="flex gap-1 p-1 bg-white/80 border border-gray-100 rounded-2xl shadow-sm w-max">
        {([
          { id: 'overview', label: oc(currentLanguage).genel_bakis, icon: BarChart3 },
          { id: 'users', label: oc(currentLanguage).kullanicilar, icon: Users },
          { id: 'access', label: currentLanguage==='tr'?'Erişim Yönetimi':'Access Control', icon: Shield },
          { id: 'auditlog', label: currentLanguage==='tr'?'Audit Log':'Audit Log', icon: FileText },
          { id: 'system', label: currentLanguage==='tr'?'Sistem Durumu':'System Status', icon: Activity },
          { id: 'company', label: currentLanguage==='tr'?'Şirket Ayarları':'Company Settings', icon: Building2 },
          { id: 'evrak', label: currentLanguage==='tr'?'Evrak Tasarımı':'Document Design', icon: FileText },
          ...(isSuperAdmin ? [{ id: 'tenants' as const, label: oc(currentLanguage).musteri_yonetimi, icon: Building2 }] : []),
        ] as const).map(tab => {
          const Icon = tab.icon;
          return (
            <button key={tab.id} onClick={() => setAdminTab(tab.id)}
              className={`shrink-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all whitespace-nowrap ${adminTab === tab.id ? 'bg-brand text-white shadow-sm' : 'text-[#86868B] hover:text-[#1D1D1F] hover:bg-gray-100'}`}>
              <Icon size={13} />{tab.label}
            </button>
          );
        })}
      </div>
    </div>

    {/* OVERVIEW */}
    {adminTab === 'overview' && (
      <div className="space-y-4">
        {/* Department performance KPIs */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          {[
            { label: oc(currentLanguage).toplam_siparis, value: String(iptalsizSiparisler.length), color: 'text-brand', icon: Package, tab: 'orders' },
            { label: oc(currentLanguage).aktif_musteri, value: String(new Set(iptalsizSiparisler.map(o=>o.customerName).filter(Boolean)).size), color: 'text-blue-600', icon: Users, tab: 'crm' },
            { label: currentLanguage==='tr'?'Envanter':'Inventory Items', value: String(inventory.length), color: 'text-purple-600', icon: List, tab: 'inventory' },
          ].map((kpi,i) => {
            const Icon = kpi.icon;
            return (
              <div key={i} className="apple-card p-4 cursor-pointer hover:shadow-md transition-shadow"
                onClick={() => setActiveTab(kpi.tab)}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-gray-500 font-medium">{kpi.label}</span>
                  <Icon size={16} className={kpi.color} />
                </div>
                <div className={`text-2xl font-bold ${kpi.color}`}>{kpi.value}</div>
              </div>
            );
          })}
          {/* Revenue card with currency toggle */}
          {(() => {
            // B2 (şartname «Mikro bağlantı B»): işaretli kaynaksız MF ciro dışı — not kartın altında; sipariş sayısı kartında kalır (iptal ikisinde de yok).
            const totalTRY = iptalsizSiparisler.filter(o => !mfKaynaksizMi(o)).reduce((s,o)=>s+(o.totalPrice||0),0);
            const kaynaksizNotu = mfKaynaksizNotu(mfKaynaksizSay(iptalsizSiparisler), currentLanguage);
            // Kur yokken TL tutarı yabancı sembolle BASILMAZ: tlYaz null kurda '—'
            // döner (eski `|| 1` ₺40.000 → "$40.000", ~38× şişkin üretiyordu).
            return (
              <div className="apple-card p-4 cursor-pointer hover:shadow-md transition-shadow" onClick={() => setActiveTab('reports')}>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs text-gray-500 font-medium">{oc(currentLanguage).toplam_ciro}</span>
                  <div className="flex items-center gap-0.5 bg-gray-100 rounded-lg p-0.5" onClick={e => e.stopPropagation()}>
                    {(['TRY','USD','EUR'] as const).map(c => (
                      <button key={c} onClick={() => setKpiCurrency(c)}
                        className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md transition-all ${kpiCurrency===c ? 'bg-white shadow-sm text-gray-800' : 'text-gray-400 hover:text-gray-600'}`}>
                        {c === 'TRY' ? '₺' : c === 'USD' ? '$' : '€'}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="text-2xl font-bold text-green-600">{tlYaz(totalTRY, { birim: kpiCurrency, rates: exchangeRates, ondalik: 0 })}</div>
                {kaynaksizNotu && <p data-mf-kaynaksiz-notu="admin-ciro" className="mt-1 text-[10px] text-amber-700">{kaynaksizNotu}</p>}
              </div>
            );
          })()}
        </div>

        {/* Department Status Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            <h3 className="font-bold text-gray-800 mb-4">{currentLanguage==='tr'?'Departman Performansı':'Department Performance'}</h3>
            <div className="space-y-3">
              {[
                { name: oc(currentLanguage).crm_satis, value: iptalsizSiparisler.length, max: Math.max(iptalsizSiparisler.length, 1), color: 'bg-brand', unit: oc(currentLanguage).siparis },
                { name: oc(currentLanguage).envanter, value: inventory.filter(i=>i.stockLevel>i.lowStockThreshold).length, max: Math.max(inventory.length,1), color: 'bg-blue-500', unit: currentLanguage==='tr'?'aktif ürün':'active items' },
                { name: oc(currentLanguage).muhasebe, value: orders.length > 0 ? Math.round((orders.filter(o => o.status === 'Delivered').length / orders.length) * 100) : 0, max: 100, color: 'bg-green-500', unit: '%' },
              ].map((dept,i) => (
                <div key={i}>
                  <div className="flex items-center justify-between text-sm mb-1">
                    <span className="font-medium text-gray-700">{dept.name}</span>
                    <span className="text-gray-500 text-xs">{dept.value} {dept.unit}</span>
                  </div>
                  <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
                    <div className={`h-full ${dept.color} rounded-full transition-all`} style={{width:`${Math.min(100,(dept.value/dept.max)*100)}%`}} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            <h3 className="font-bold text-gray-800 mb-4">{currentLanguage==='tr'?'Bekleyen İşler':'Pending Actions'}</h3>
            <div className="space-y-2">
              {[
                { label: currentLanguage==='tr'?'Düşük stok uyarısı':'Low stock alerts', count: inventory.filter(i=>i.stockLevel<=i.lowStockThreshold).length, color: 'text-orange-500', bg: 'bg-orange-50' },
                { label: currentLanguage==='tr'?'Geciken ödeme':'Overdue payments', count: gecikmisOdemeler(orders, { simdi: Date.now(), gun: GECIKME_ESIK_GUN }).sayi, color: 'text-red-500', bg: 'bg-red-50' },
                { label: currentLanguage==='tr'?'Aktif teklif':'Active quotes', count: orders.filter(o=>o.status==='Pending').length, color: 'text-blue-500', bg: 'bg-blue-50' },
              ].map((item,i) => (
                <div key={i} className={`flex items-center justify-between p-3 ${item.bg} rounded-xl`}>
                  <span className="text-sm font-medium text-gray-700">{item.label}</span>
                  <span className={`text-lg font-bold ${item.color}`}>{item.count}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Recent Activity */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <h3 className="font-bold text-gray-800 mb-4">{currentLanguage==='tr'?'Son Siparişler':'Recent Orders'}</h3>
          <div className="overflow-x-auto">
            {/* min-w YOK (bilinçli): mobilde 2 görünür kolon — 560 zorlamak
                dar tabloya boş alanlı yatay scroll ekliyordu (code-review). */}
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-2 px-3 text-gray-500 font-medium">{oc(currentLanguage).musteri}</th>
                  <th className="text-right py-2 px-3 text-gray-500 font-medium">{oc(currentLanguage).tutar}</th>
                  <th className="text-center py-2 px-3 text-gray-500 font-medium hidden sm:table-cell">{oc(currentLanguage).durum}</th>
                </tr>
              </thead>
              <tbody>
                {orders.slice(0,8).map((o,i) => (
                  // Ad düğmesinin kendi işleyicisi YOK: tıklama / Enter / Boşluk satıra kabarır (tek çağrı).
                  <tr key={i} className={cn('border-b border-gray-50 hover:bg-gray-50', onSiparisAc && 'cursor-pointer')}
                    onClick={onSiparisAc ? () => onSiparisAc(o) : undefined}>
                    <td className="py-2.5 px-3 font-medium text-gray-800">
                      {onSiparisAc ? (
                        <button type="button" className="font-medium text-left cursor-pointer"
                          aria-label={currentLanguage==='tr'
                            ? `${o.customerName || gorunenSiparisNo(o)} siparişini aç`
                            : `Open order of ${o.customerName || gorunenSiparisNo(o)}`}>
                          {o.customerName||'—'}
                        </button>
                      ) : (o.customerName||'—')}
                    </td>
                    <td className="py-2.5 px-3 text-right font-semibold text-brand">{fmtKpi(o.totalPrice,'full',2)}</td>
                    <td className="py-2.5 px-3 text-center hidden sm:table-cell">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${o.status==='Delivered'?'bg-green-100 text-green-600':o.status==='Pending'?'bg-yellow-100 text-yellow-600':'bg-gray-100 text-gray-500'}`}>{siparisDurumEtiketi(o.status, currentLanguage) || '—'}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    )}

    {/* USERS */}
    {adminTab === 'users' && (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="font-bold text-gray-800">{currentLanguage==='tr'?'Kullanıcı Yönetimi':'User Management'}</h3>
              <p className="text-xs text-gray-400 mt-0.5">{firestoreUsers.length} {oc(currentLanguage).kullanici}</p>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-[560px] w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100">
                  <th className="text-left py-2 px-3 text-gray-500 font-medium">{oc(currentLanguage).kullanici_2}</th>
                  <th className="text-left py-2 px-3 text-gray-500 font-medium hidden sm:table-cell">E-posta</th>
                  <th className="text-center py-2 px-3 text-gray-500 font-medium">{oc(currentLanguage).rol}</th>
                  <th className="text-center py-2 px-3 text-gray-500 font-medium">{oc(currentLanguage).islem}</th>
                </tr>
              </thead>
              <tbody>
                {firestoreUsers.length > 0 ? firestoreUsers.map((u: Record<string, unknown>) => (
                  <tr key={u.id as string} className="border-b border-gray-50 hover:bg-gray-50/50">
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-full bg-brand/10 flex items-center justify-center text-brand font-bold text-xs">
                          {basHarf((u.email as string) || (u.displayName as string))}
                        </div>
                        <span className="font-medium text-gray-800 text-xs">{(u.displayName as string)||(u.email as string)?.split('@')[0]||'Kullanıcı'}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-gray-500 text-xs hidden sm:table-cell">{(u.email as string)||'—'}</td>
                    <td className="py-2.5 px-3 text-center">
                      {/* Dış rol (B2B / Bayi) satırı: rol seçicisi YERİNE müşteri hücresi (rozet + firma + cari kodu durumu + «Erişimi
                          kapat / aç» + «Cari bağla / Cari kodunu tazele»; H18). Satır içi seçici dış rol seçeneği TAŞIMAZ: dış rol
                          `/api/db` ile verilemez, müşteri hesabı yalnız aşağıdaki «Kullanıcı Ekle» ile cari seçilerek açılır. */}
                      {disRolDegeriMi(u.role) ? (
                        <MusteriHesapHucresi
                          uid={u.id as string}
                          rolAdi={musteriRolAdi(u.role, currentLanguage)}
                          dil={currentLanguage}
                          yonetici={musteriYonetici}
                          okuma={musteriHesaplari.okuma}
                          leads={leads}
                          openConfirm={openConfirm}
                          onDegisti={musteriHesaplari.yenile}
                        />
                      ) : (
                        <select
                          value={(u.role as string)||'Sales'}
                          onChange={async (e) => {
                            try {
                              await updateDoc(doc(db, 'users', u.id as string), { role: e.target.value });
                            } catch { console.debug('error updating role'); }
                          }}
                          className="text-[10px] font-bold px-2 py-1 rounded-lg bg-gray-100 border-none cursor-pointer"
                        >
                          {(['Admin','Manager','Accounting','Sales','Logistics','HR','Purchasing'] as string[]).map(r => (
                            <option key={r} value={r}>{r}</option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-center">
                      {u.id !== user?.uid && (
                        <button
                          onClick={() => {
                            openConfirm({
                              title: currentLanguage === 'tr' ? 'Kullanıcıyı Sil' : 'Delete User',
                              message: currentLanguage === 'tr' ? 'Bu kullanıcıyı silmek istediğinizden emin misiniz?' : 'Are you sure you want to delete this user?',
                              variant: 'danger',
                              onConfirm: async () => {
                                // Sunucu ucu: Firebase AUTH hesabı + users dokümanı
                                // birlikte silinir. Eskiden yalnız doc siliniyordu,
                                // Auth hesabı yetim yaşıyordu (2026-08-28 düzeltmesi).
                                try {
                                  const r = await authFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
                                  const d = await r.json() as { success: boolean; error?: string };
                                  if (!d.success) throw new Error(d.error || 'Silinemedi');
                                } catch (error) {
                                  handleFirestoreError(error, OperationType.DELETE, `users/${u.id}`);
                                }
                              }
                            });
                          }}
                          className="text-[10px] font-bold px-2 py-1 rounded-lg bg-red-50 text-red-500 hover:bg-red-100 transition-colors"
                        >
                          {oc(currentLanguage).sil}
                        </button>
                      )}
                      {u.id === user?.uid && (
                        <span className="text-[10px] text-gray-400">{currentLanguage==='tr'?'(Siz)':'(You)'}</span>
                      )}
                      <button
                        onClick={() => setAcikKullanici(acikKullanici === u.id ? null : u.id as string)}
                        className="ml-1 text-[10px] font-bold px-2 py-1 rounded-lg bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors"
                      >
                        {acikKullanici === u.id ? (oc(currentLanguage).gizle) : (currentLanguage==='tr'?'Göster':'Show')}
                      </button>
                    </td>
                  </tr>
                )).flatMap((satir, i) => {
                  const u = firestoreUsers[i] as Record<string, unknown>;
                  if (acikKullanici !== u.id) return [satir];
                  return [satir, (
                    <tr key={`${u.id}-detay`} className="bg-gray-50/70">
                      <td colSpan={4} className="px-4 py-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-[11px]">
                          <div><span className="text-gray-400 font-bold uppercase block">UID</span><span className="font-mono text-gray-600 break-all">{u.id as string}</span></div>
                          <div><span className="text-gray-400 font-bold uppercase block">{currentLanguage==='tr'?'Ad':'Name'}</span><span className="text-gray-600">{(u.displayName as string)||'—'}</span></div>
                          <div><span className="text-gray-400 font-bold uppercase block">{oc(currentLanguage).durum}</span><span className="text-gray-600">{(u.status as string)||'—'}</span></div>
                          <div><span className="text-gray-400 font-bold uppercase block">{oc(currentLanguage).firma}</span><span className="font-mono text-gray-600 break-all">{(u.companyId as string)||'—'}</span></div>
                        </div>
                        {/* 2FA sıfırlama (2026-10-11, şartname dış-rol-kapanışı D10): telefonunu kaybeden kullanıcının kurtarma yolu.
                            Kim görür kararı bileşende (sunucu kapısıyla aynı kural: yalnız Yönetici / süper yönetici, kendi satırı değil);
                            görmeyen için boş kalan sarmalayıcı yer kaplamaz. Çit: components/MfaSifirlaDugmesi.test.tsx. */}
                        <div className="mt-3 empty:hidden">
                          <MfaSifirlaDugmesi
                            hedefUid={u.id as string}
                            hedefAd={(u.email as string) || (u.displayName as string) || (u.id as string)}
                            cagiranUid={user?.uid}
                            cagiranRol={userRole}
                            superAdmin={isSuperAdmin}
                            dil={currentLanguage}
                            openConfirm={openConfirm}
                            toast={toast}
                          />
                        </div>
                      </td>
                    </tr>
                  )];
                }) : (
                  <tr><td colSpan={4} className="text-center py-8 text-gray-400 text-xs">{currentLanguage==='tr'?'Veritabanında kullanıcı kaydı bulunamadı. Kullanıcılar ilk giriş yaptıklarında buraya eklenir.':'No user records in the database. Users are added here when they first log in.'}</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ── Manuel Kullanıcı Ekle (2026-08-28) ── */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <div className="flex items-center gap-2 mb-1">
            <div className="w-8 h-8 bg-brand/10 rounded-xl flex items-center justify-center">
              <Users size={16} className="text-brand" />
            </div>
            <div>
              <h3 className="font-bold text-gray-800 text-sm">{currentLanguage==='tr'?'Kullanıcı Ekle (manuel)':'Add User (manual)'}</h3>
              <p className="text-xs text-gray-400">
                {currentLanguage==='tr'
                  ? 'Hesap hemen açılır; parola belirleme linkini kullanıcıya siz iletirsiniz (e-posta servisine bağımlı değildir).'
                  : 'Account is created immediately; you share the password-setup link yourself.'}
              </p>
            </div>
          </div>
          <div className="flex flex-col sm:flex-row gap-2 mt-3">
            <input type="email" placeholder="ornek@sirket.com" value={yeniKullanici.email}
              onChange={e => setYeniKullanici(k => ({ ...k, email: e.target.value }))}
              className="apple-input flex-1 text-sm" />
            <input type="text" placeholder={currentLanguage==='tr'?'Ad Soyad':'Full name'} value={yeniKullanici.ad}
              onChange={e => setYeniKullanici(k => ({ ...k, ad: e.target.value }))}
              className="apple-input flex-1 text-sm" />
            <select value={yeniKullanici.rol} onChange={e => { setYeniKullanici(k => ({ ...k, rol: e.target.value })); setYeniCari(BOS_CARI_SECIMI); }}
              className="apple-input text-sm">
              {(['Admin','Manager','Accounting','Sales','Logistics','HR','Purchasing','B2B','Dealer'] as string[]).map(r => <option key={r}>{r}</option>)}
            </select>
            <button
              disabled={yeniKullaniciMesgul || !yeniKullanici.email.trim() || (yeniKullaniciDisRol && yeniCari.leadId === null)}
              onClick={async () => {
                // Dış rol: seçili cari (`leadId`) gövdeye girer; seçilmemişse istek GİTMEZ (düğme zaten pasif; sunucu da 400 verir).
                const leadId = yeniKullaniciDisRol ? yeniCari.leadId : null;
                if (yeniKullaniciDisRol && leadId === null) return;
                setYeniKullaniciMesgul(true); setYeniKullaniciDurum(null);
                try {
                  const r = await authFetch('/api/admin/users', {
                    method: 'POST', headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                      email: yeniKullanici.email.trim(), displayName: yeniKullanici.ad.trim(), role: yeniKullanici.rol,
                      ...(leadId !== null ? { leadId } : {}),
                    }),
                  });
                  const d = await r.json() as { success: boolean; parolaLinki?: string; error?: string; bagYok?: boolean };
                  if (!d.success) throw new Error(d.error || 'Hata');
                  setYeniKullaniciDurum({
                    tip: 'ok',
                    mesaj: d.bagYok === true
                      ? (currentLanguage==='tr'
                        ? 'Kullanıcı oluşturuldu ama cari bağı yazılamadı: kullanıcı satırındaki «Cari bağla» ile bağlayın. Parola belirleme linkini iletin:'
                        : 'User created but the customer link could not be saved: link it with “Link customer” on the user’s row. Share the password link:')
                      : (currentLanguage==='tr' ? 'Kullanıcı oluşturuldu. Parola belirleme linkini iletin:' : 'User created. Share the password link:'),
                    link: d.parolaLinki,
                  });
                  setYeniKullanici({ email: '', ad: '', rol: 'Sales' });
                  setYeniCari(BOS_CARI_SECIMI);
                  if (leadId !== null) musteriHesaplari.yenile();
                } catch (e) {
                  setYeniKullaniciDurum({ tip: 'hata', mesaj: e instanceof Error ? e.message : String(e) });
                } finally { setYeniKullaniciMesgul(false); }
              }}
              className="apple-button-primary text-sm px-5 disabled:opacity-40 whitespace-nowrap"
            >
              {yeniKullaniciMesgul ? '…' : (oc(currentLanguage).olustur)}
            </button>
          </div>
          {yeniKullaniciDisRol && (
            <MusteriCariSecimi leads={leads} dil={currentLanguage} secim={yeniCari} onSecim={setYeniCari} />
          )}
          {yeniKullaniciDurum && (
            <div className={`mt-3 text-xs rounded-xl px-3 py-2 border ${yeniKullaniciDurum.tip==='ok' ? 'bg-green-50 border-green-100 text-green-700' : 'bg-red-50 border-red-100 text-red-600'}`}>
              <p>{yeniKullaniciDurum.mesaj}</p>
              {yeniKullaniciDurum.link && (
                <div className="mt-1.5 flex items-center gap-2">
                  <code className="flex-1 bg-white rounded-lg px-2 py-1 text-[10px] break-all border border-green-100">{yeniKullaniciDurum.link}</code>
                  <button onClick={() => { void navigator.clipboard.writeText(yeniKullaniciDurum.link!); }}
                    className="text-[10px] font-bold px-2 py-1 rounded-lg bg-green-100 hover:bg-green-200 transition-colors shrink-0">
                    {oc(currentLanguage).kopyala}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* ── Invite User ── */}
        <div className="bg-white rounded-2xl shadow-sm border border-blue-100 p-5">
          <div className="flex items-center gap-2 mb-4">
            <div className="w-8 h-8 bg-blue-50 rounded-xl flex items-center justify-center">
              <Mail size={16} className="text-blue-500" />
            </div>
            <div>
              <h3 className="font-bold text-gray-800 text-sm">{currentLanguage==='tr'?'Kullanıcı Davet Et':'Invite User'}</h3>
              <p className="text-xs text-gray-400">{currentLanguage==='tr'?'Davet bağlantısı oluştur':'Create an invite link'}</p>
            </div>
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!inviteEmail.trim()) return;
              setInviteLoading(true);
              setDavetSonucu(null);
              try {
                const r = await authFetch('/api/admin/invite', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ email: inviteEmail.trim(), role: inviteRole }),
                });
                const d = await r.json() as { success: boolean; emailSent?: boolean; inviteUrl?: string; neden?: PostaNedeni; error?: string };
                if (d.success) {
                  if (d.emailSent === false) {
                    // Sunucu sözleşmesi: posta gitmediyse bağlantı ve neden birlikte döner.
                    setDavetSonucu({ email: inviteEmail.trim(), link: d.inviteUrl as string, neden: d.neden as PostaNedeni });
                  } else {
                    toast(currentLanguage === 'tr' ? `Davet gönderildi: ${inviteEmail}` : `Invite sent to ${inviteEmail}`, 'success');
                  }
                  setInviteEmail('');
                } else {
                  toast(d.error || 'Davet gönderilemedi', 'error');
                }
              } catch (err) {
                toast(err instanceof Error ? err.message : 'Hata', 'error');
              } finally {
                setInviteLoading(false);
              }
            }}
            className="flex flex-col sm:flex-row gap-2"
          >
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={e => setInviteEmail(e.target.value)}
              placeholder="ornek@sirket.com"
              className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-brand transition-colors"
            />
            <select
              value={inviteRole}
              onChange={e => setInviteRole(e.target.value)}
              className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-sm outline-none focus:border-brand transition-colors"
            >
              {/* Dış rol (B2B / Bayi) davetle AÇILMAZ (sunucu 409 `DIS_ROL_DAVETLE_ACILMAZ`; H7 / H18): seçenek de yok. */}
              {(['Admin','Manager','Sales','Logistics','Accounting','HR','Purchasing'] as string[]).map(r => (
                <option key={r} value={r}>{r}</option>
              ))}
            </select>
            <button
              type="submit"
              disabled={inviteLoading || !inviteEmail}
              className="apple-button-primary flex items-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              {inviteLoading ? <RefreshCw className="w-4 h-4 animate-spin" /> : <Mail className="w-4 h-4" />}
              {currentLanguage === 'tr' ? 'Davet Gönder' : 'Send Invite'}
            </button>
          </form>
          {davetSonucu && (
            <div data-testid="davet-sonucu" className="mt-3 text-xs rounded-xl px-3 py-2 border bg-amber-50 border-amber-100 text-amber-700">
              <p className="font-bold break-all">{davetSonucu.email}</p>
              <p>
                {currentLanguage === 'tr'
                  ? `Davet bağlantısı oluşturuldu; e-posta gönderilemedi (${postaNedeniMetni(davetSonucu.neden, 'tr')}). Bağlantıyı kendiniz iletin.`
                  : `The invitation link was created; the email could not be sent (${postaNedeniMetni(davetSonucu.neden, 'en')}). Share the link yourself.`}
              </p>
              <div className="mt-1.5 flex items-center gap-2">
                <code className="flex-1 bg-white rounded-lg px-2 py-1 text-[10px] break-all border border-amber-100">{davetSonucu.link}</code>
                <button type="button" onClick={() => { void navigator.clipboard.writeText(davetSonucu.link); }}
                  className="text-[10px] font-bold px-2 py-1 rounded-lg bg-amber-100 hover:bg-amber-200 transition-colors shrink-0">
                  {oc(currentLanguage).kopyala}
                </button>
              </div>
            </div>
          )}
          {/* Herkese açık kayıt KAPALI (2026-10-17, şartname «kayıt kapanışı ve kuruş» A1 / A3, İ1-d): davet bağlantısı hesap AÇMAZ.
              Davetli Google ile girer; şifreyle girecekse hesabı yönetici açar. Davet postasının metniyle tutarlı
              (`src/server/davetPostasi.ts` `DAVET_POSTASI`). Eski not «e-posta üzerinden kayıt olabilir» kapanmış akışı anlatıyordu. */}
          <p className="text-[10px] text-gray-400 mt-2">
            {currentLanguage === 'tr'
              ? 'Davet edilen kişi davet bağlantısını açar ve o e-posta adresine bağlı Google hesabıyla giriş yapar; rolü davetle önceden atanır. E-posta ve şifreyle girecekse hesabını yukarıdaki «Kullanıcı Ekle (manuel)» ile açın ve parola belirleme bağlantısını siz iletin.'
              : 'The invitee opens the invitation link and signs in with the Google account linked to that email address; the role is pre-assigned by the invitation. If they will sign in with email and password, create their account with “Add User (manual)” above and share the password-setup link yourself.'}
          </p>
        </div>

        {/* Role Simulator */}
        <div className="bg-white rounded-2xl shadow-sm border border-amber-100 p-5">
          <div className="flex items-center gap-2 mb-3">
            <div className="w-8 h-8 bg-amber-50 rounded-xl flex items-center justify-center">
              <Shield size={16} className="text-amber-500" />
            </div>
            <div>
              <h3 className="font-bold text-gray-800 text-sm">{currentLanguage==='tr'?'Rol Simülatörü':'Role Simulator'}</h3>
              <p className="text-xs text-gray-400">{currentLanguage==='tr'?'Farklı rollerin UI\'sini test edin':'Test the UI as different roles'}</p>
            </div>
          </div>
          {/* Düğme metni role'ün TÜRKÇE karşılığı; setUserRole'e giden değer değişmedi
              (RBAC/Firestore'daki role alanı İngilizce enum — bu yalnız görünüm katmanı).
              Eskiden {role} ham enum değerini basıyordu ("Admin" yerine "Manager" gibi
              çevirisiz İngilizce metin — Türkçe arayüzde göze batıyordu). */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
            {([UserRole.Admin, UserRole.Manager, UserRole.Sales, UserRole.Logistics, UserRole.Accounting, UserRole.HR, UserRole.Purchasing, UserRole.B2B, UserRole.Dealer] as UserRole[]).map(role => (
              <button key={role} onClick={() => setUserRole(role)}
                className={cn(
                  'px-2 py-2 rounded-xl text-xs font-bold border transition-all',
                  userRole === role
                    ? 'bg-brand text-white border-brand shadow-sm'
                    : 'bg-gray-50 text-gray-600 border-gray-200 hover:border-gray-300 hover:bg-gray-100'
                )}>
                {currentLanguage === 'tr' ? ROL_ADI_TR[role] ?? role : role}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-amber-600 mt-3 bg-amber-50 rounded-lg px-2 py-1.5">
            ⚠️ {currentLanguage==='tr'?'Bu simülasyon sadece UI görünümünü değiştirir. Gerçek erişim kuralları sunucu tarafında uygulanır.':'This simulation only changes UI appearance. Actual access rules are enforced server-side.'}
          </p>
        </div>
      </div>
    )}

    {/* ACCESS CONTROL */}
    {adminTab === 'access' && (
      <div className="space-y-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <h3 className="font-bold text-gray-800 mb-2">{currentLanguage==='tr'?'Departman Erişim Matrisi':'Department Access Matrix'}</h3>
          <p className="text-xs text-gray-500 mb-4">{currentLanguage==='tr'?'Her rolün hangi bölümlere erişebileceğini görün':'See which sections each role can access'}</p>
          <div className="overflow-x-auto">
            <table className="min-w-[560px] w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200">
                  <th className="text-left py-2 px-3 text-gray-600 font-bold min-w-[140px]">{currentLanguage==='tr'?'Bölüm':'Section'}</th>
                  {ERISIM_MATRISI_ROLLERI.map(({ etiket }) => (
                    <th key={etiket} className="py-2 px-2 text-center text-gray-500 font-semibold whitespace-nowrap">{etiket}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ERISIM_MATRISI_BOLUMLERI.map(({ bolum, sekme }, i) => (
                  <tr key={bolum} className={`border-b border-gray-50 ${i%2===0?'bg-white':'bg-gray-50/50'}`}>
                    <td className="py-2.5 px-3 font-semibold text-gray-700">{bolum}</td>
                    {ERISIM_MATRISI_ROLLERI.map(({ etiket, rol }) => {
                      const deger = erisimDegeri(sekme, rol);
                      return (
                        <td key={etiket} className="py-2.5 px-2 text-center text-base"
                          title={deger === 'full' ? 'Tam erişim' : deger === 'readonly' ? 'Sadece okuma' : 'Erişim yok'}>
                          {deger === 'full' ? '✅' : deger === 'readonly' ? '👁' : '❌'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-3 text-xs text-gray-500">
            <span>✅ Tam erişim</span><span>👁 Sadece okuma</span><span>❌ Erişim yok</span>
          </div>
          <div className="mt-3 p-3 bg-amber-50 rounded-xl text-xs text-amber-700">
            {currentLanguage==='tr'?'Yetkiler rol kurallarından gelir; bu ekrandan değişmez.':'Permissions come from the role rules; they cannot be changed from this screen.'}
          </div>
        </div>
      </div>
    )}

    {/* AUDIT LOG — Phase 571: Enhanced with search + action filter */}
    {adminTab === 'auditlog' && (() => {
      const tr571 = currentLanguage === 'tr';
      // Derive unique actions
      const uniqueActions = Array.from(new Set(auditLogs.map(l => (l.action as string) || '').filter(Boolean)));
      const filtered571 = auditLogs.filter(log => {
        const matchSearch = !p571AuditFilter ||
          ((log.userEmail as string)||'').toLowerCase().includes(p571AuditFilter.toLowerCase()) ||
          ((log.details as string)||'').toLowerCase().includes(p571AuditFilter.toLowerCase()) ||
          ((log.action as string)||'').toLowerCase().includes(p571AuditFilter.toLowerCase());
        const matchAction = p571AuditAction === 'all' || (log.action as string) === p571AuditAction;
        return matchSearch && matchAction;
      });

      return (
        <div className="space-y-4">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-gray-400" />
                <h3 className="font-bold text-gray-800">{tr571?'Sistem Denetim İzi':'System Audit Trail'}</h3>
                <span className="text-[10px] text-gray-400">({filtered571.length}/{auditLogs.length})</span>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400" />
                  <input className="apple-input pl-8 text-xs py-1.5 w-48" placeholder={tr571?'Kullanıcı, aksiyon, detay…':'User, action, detail…'}
                    value={p571AuditFilter} onChange={e => setP571AuditFilter(e.target.value)} />
                </div>
                <select className="apple-input text-xs py-1.5 px-2" value={p571AuditAction} onChange={e => setP571AuditAction(e.target.value)}>
                  <option value="all">{tr571?'Tüm Aksiyonlar':'All Actions'}</option>
                  {uniqueActions.map(a => <option key={a} value={a}>{a}</option>)}
                </select>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-[560px] w-full text-sm">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50">
                    <th className="text-left py-2 px-3 text-[10px] font-bold text-gray-400 uppercase">{tr571?'Zaman':'Time'}</th>
                    <th className="text-left py-2 px-3 text-[10px] font-bold text-gray-400 uppercase hidden sm:table-cell">{oc(tr571).kullanici_2}</th>
                    <th className="text-left py-2 px-3 text-[10px] font-bold text-gray-400 uppercase">{tr571?'Aksiyon':'Action'}</th>
                    <th className="text-left py-2 px-3 text-[10px] font-bold text-gray-400 uppercase hidden md:table-cell">{oc(tr571).detay}</th>
                    <th className="text-left py-2 px-3 text-[10px] font-bold text-gray-400 uppercase hidden lg:table-cell">{tr571?'IP / Cihaz':'IP / Device'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {filtered571.length === 0 ? (
                    <tr><td colSpan={5} className="text-center py-8 text-gray-400 text-xs">{tr571?'Sonuç bulunamadı.':'No results found.'}</td></tr>
                  ) : (
                    filtered571.map((log: Record<string, unknown>, i: number) => {
                      const ts = zamanDate(log.createdAt) ?? zamanDate(log.timestamp);
                      const action = (log.action as string) || '—';
                      const actionColor = action.includes('DELETE') || action.includes('Sil') ? 'bg-red-100 text-red-700'
                        : action.includes('CREATE') || action.includes('Oluştur') ? 'bg-emerald-100 text-emerald-700'
                        : action.includes('UPDATE') || action.includes('Güncelle') ? 'bg-blue-100 text-blue-700'
                        : 'bg-brand/10 text-brand';
                      // Ayrıntı metni: hücre `truncate` keser; tamamı `title`'da (A8.2). İkisi AYNI değerden.
                      const ayrintiMetni = (log.details as string)||(log.description as string)||'—';
                      return (
                        <tr key={i} className="hover:bg-gray-50 transition-colors">
                          <td className="py-2.5 px-3 text-xs text-gray-500 whitespace-nowrap font-mono">
                            {ts ? ts.toLocaleString(tr571?'tr-TR':'en-US') : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-gray-600 hidden sm:table-cell">{(log.userEmail as string)||(log.userName as string)||'—'}</td>
                          <td className="py-2.5 px-3">
                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${actionColor}`}>{action}</span>
                          </td>
                          <td className="py-2.5 px-3 text-xs text-gray-500 hidden md:table-cell max-w-[320px]">
                            <span className="block truncate" title={ayrintiMetni}>{ayrintiMetni}</span>
                            {(() => {
                              const diff = log.diff as Record<string, { from: unknown; to: unknown }> | undefined;
                              if (!diff || !Object.keys(diff).length) return null;
                              const fmt = (v: unknown) => v === undefined || v === null || v === '' ? '∅' : typeof v === 'object' ? JSON.stringify(v).slice(0, 40) : String(v).slice(0, 40);
                              return (
                                <div className="mt-1 space-y-0.5">
                                  {Object.entries(diff).slice(0, 5).map(([field, ch]) => (
                                    <div key={field} className="text-[10px] flex items-center gap-1 flex-wrap">
                                      <span className="font-semibold text-gray-600">{field}:</span>
                                      <span className="text-red-500 line-through">{fmt(ch.from)}</span>
                                      <span className="text-gray-300">→</span>
                                      <span className="text-emerald-600">{fmt(ch.to)}</span>
                                    </div>
                                  ))}
                                  {Object.keys(diff).length > 5 && <span className="text-[10px] text-gray-400">+{Object.keys(diff).length - 5} alan</span>}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-gray-400 hidden lg:table-cell font-mono">{(log.ip as string)||'—'}</td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      );
    })()}

    {/* SYSTEM STATUS */}
    {adminTab === 'system' && (
      <div className="space-y-6">
        {/* Refresh button */}
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider">
            {currentLanguage === 'tr' ? 'Sistem Sağlık Durumu' : 'System Health'}
          </h3>
          <button
            onClick={() => void fetchSystemHealth()}
            disabled={healthLoading}
            className="apple-button-secondary flex items-center gap-2 text-xs"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${healthLoading ? 'animate-spin' : ''}`} />
            {oc(currentLanguage).yenile}
          </button>
        </div>

        {/* Service connectivity cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {([
            {
              name: 'PostgreSQL',
              ok: healthData ? (healthData.postgres ?? healthData.firebase) : null,
              status: !healthData ? (oc(currentLanguage).bekleniyor) : (healthData.postgres ?? healthData.firebase) ? (oc(currentLanguage).aktif) : (currentLanguage==='tr' ? 'Bağlantı Hatası' : 'Connection Error'),
              desc: currentLanguage==='tr' ? 'Gerçek zamanlı veritabanı (kendi sunucumuz)' : 'Real-time database (self-hosted)',
              optional: false,
              settingsTab: null as string|null,
            },
            {
              name: 'Firebase Auth',
              ok: true as boolean|null,
              status: user ? (currentLanguage==='tr' ? 'Giriş Yapıldı' : 'Authenticated') : (currentLanguage==='tr' ? 'Misafir (Anonim)' : 'Guest (Anonymous)'),
              desc: user?.email || 'anonymous',
              optional: false,
              settingsTab: null as string|null,
            },
            {
              name: 'TCMB Kur API',
              ok: !!exchangeRates as boolean|null,
              status: exchangeRates ? (oc(currentLanguage).bagli) : (oc(currentLanguage).bekleniyor),
              // Kurun KENDİSİNİ gösteren etiket: `|| 0` kur gelmeden "1 USD = ₺0.00"
              // gibi sahte kesinlik üretiyordu. Geçerli kur yoksa rakam HİÇ basılmaz.
              desc: (exchangeRates?.USD && isFinite(exchangeRates.USD) && exchangeRates.USD > 0)
                ? `1 USD = ₺${exchangeRates.USD.toFixed(2)}`
                : (currentLanguage==='tr' ? 'Güncelleniyor...' : 'Fetching...'),
              optional: false,
              settingsTab: null as string|null,
            },
            {
              name: 'Express Server',
              ok: !!healthData as boolean|null,
              status: healthData ? `${currentLanguage==='tr' ? 'Çalışıyor' : 'Running'} — ${Math.floor((healthData.uptime || 0) / 60)}m` : (currentLanguage==='tr' ? 'Bağlanılamadı' : 'Unreachable'),
              desc: healthData ? healthData.env : '—',
              optional: false,
              settingsTab: null as string|null,
            },
            {
              name: 'E-posta (kendi sunucumuz)',
              ok: healthData?.posta ? true : null,
              status: !healthData ? '…' : healthData.posta ? (oc(currentLanguage).yapilandirildi) : (oc(currentLanguage).yapilandirilmamis),
              desc: currentLanguage==='tr' ? 'Haftalık rapor ve davet e-postası; ayar sunucu ortamından' : 'Weekly report and invite emails; configured in the server environment',
              optional: true,
              settingsTab: null as string|null,
            },
            {
              name: 'WhatsApp (Twilio)',
              ok: healthData ? (healthData.whatsapp ? true : null) : null,
              status: !healthData ? '…' : healthData.whatsapp ? (oc(currentLanguage).yapilandirildi) : (oc(currentLanguage).yapilandirilmamis),
              desc: currentLanguage==='tr' ? 'Kargo bildirim mesajları' : 'Shipping notification messages',
              optional: true,
              settingsTab: 'settings' as string|null,
            },
            {
              name: 'İyzico (Ödeme)',
              ok: healthData ? (healthData.iyzico ? true : null) : null,
              status: !healthData ? '…' : healthData.iyzico ? (oc(currentLanguage).yapilandirildi) : (oc(currentLanguage).yapilandirilmamis),
              desc: currentLanguage==='tr' ? 'B2B ödeme entegrasyonu' : 'B2B payment integration',
              optional: true,
              settingsTab: 'settings' as string|null,
            },
            {
              name: 'Shopify',
              ok: true as boolean|null,
              status: currentLanguage==='tr' ? 'Manuel Sync' : 'Manual Sync',
              desc: currentLanguage==='tr' ? 'Son sync: manuel' : 'Last sync: manual',
              optional: false,
              settingsTab: null as string|null,
            },
          ] as { name: string; ok: boolean|null; status: string; desc: string; optional: boolean; settingsTab: string|null }[]).map((s, i) => {
            // ok=true → green, ok=false → red (required) or gray (optional not configured), ok=null → amber/pending
            const badge =
              s.ok === true  ? 'bg-green-100 text-green-700' :
              s.ok === false ? 'bg-red-100 text-red-600' :
              s.optional     ? 'bg-gray-100 text-gray-500' :
                               'bg-amber-100 text-amber-600';
            const dot = s.ok === true ? '●' : s.ok === false ? '●' : '○';
            return (
              <div key={i} className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-gray-800 text-sm">{s.name}</div>
                    <div className="text-xs text-gray-400 mt-0.5">{s.desc}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {s.ok !== true && s.optional && s.settingsTab && (
                      <button
                        onClick={() => setActiveTab(s.settingsTab!)}
                        className="text-[11px] font-semibold text-brand hover:underline whitespace-nowrap"
                      >
                        {currentLanguage==='tr' ? 'Yapılandır →' : 'Configure →'}
                      </button>
                    )}
                    <span className={`text-xs font-bold px-3 py-1.5 rounded-full whitespace-nowrap ${badge}`}>
                      {dot} {s.status}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Collection counts */}
        {statsData && (
          <div>
            <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider mb-3">
              {currentLanguage === 'tr' ? 'Koleksiyon Kayıt Sayıları' : 'Collection Record Counts'}
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {Object.entries(statsData).map(([col, cnt]) => (
                <div key={col} className="bg-white rounded-xl border border-gray-100 px-4 py-3 flex items-center justify-between">
                  <span className="text-xs text-gray-500 font-medium truncate">{col}</span>
                  <span className="text-sm font-black text-brand ml-2">{cnt.toLocaleString()}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Last refreshed */}
        {healthData && (
          <p className="text-xs text-gray-300 text-right">
            {currentLanguage === 'tr' ? 'Son güncelleme: ' : 'Last refreshed: '}
            {new Date(healthData.timestamp).toLocaleTimeString('tr-TR')}
          </p>
        )}

        {/* ── Phase 600: Entegrasyon Sağlık Durumu ───────────────────────────── */}
        {(() => {
          const tr600 = currentLanguage === 'tr';
          const integrations600 = [
            { name: 'Shopify', connected: !!(healthData as {shopify?:boolean}|null)?.shopify, lastSync: tr600?'Entegrasyon':'Integration', icon: '🛒', desc: oc(tr600).e_ticaret_entegrasyonu },
            { name: 'Mikro', connected: !!(mikroSettings as {connected?:boolean})?.connected, lastSync: (mikroSettings as {lastSync?:string})?.lastSync ? tarihSaatYaz((mikroSettings as {lastSync:string}).lastSync) : null, icon: '💼', desc: tr600?'ERP entegrasyonu (JumpBulut)':'ERP integration (JumpBulut)' },
            { name: 'Luca', connected: !!(lucaSettings as {connected?:boolean})?.connected, lastSync: (lucaSettings as {lastSync?:string})?.lastSync ? tarihSaatYaz((lucaSettings as {lastSync:string}).lastSync) : null, icon: '📒', desc: tr600?'Muhasebe entegrasyonu':'Accounting integration' },
            { name: 'Logo', connected: false, lastSync: null, icon: '🐯', desc: tr600?'Logo Tiger/Go ERP':'Logo Tiger/Go ERP' },
            { name: 'Dynamics', connected: false, lastSync: null, icon: '🪟', desc: tr600?'Microsoft Dynamics 365 BC':'Microsoft Dynamics 365 BC' },
            { name: 'SAP B1', connected: false, lastSync: null, icon: '🔷', desc: tr600?'SAP Business One':'SAP Business One' },
            { name: 'Gemini AI', connected: true, lastSync: tr600?'Sürekli':'Continuous', icon: '🤖', desc: tr600?'Lead skorlama yapay zekası':'Lead scoring AI' },
            { name: 'Firebase', connected: true, lastSync: tr600?'Gerçek zamanlı':'Real-time', icon: '🔥', desc: tr600?'Veritabanı & kimlik doğrulama':'Database & auth' },
          ];
          const connectedCount = integrations600.filter(i=>i.connected).length;
          return (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-gray-500 uppercase tracking-wider">{tr600?'🔌 Entegrasyon Sağlık Durumu':'🔌 Integration Health'}</h3>
                <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${connectedCount===integrations600.length?'bg-green-100 text-green-700':'bg-amber-100 text-amber-700'}`}>{connectedCount}/{integrations600.length} {tr600?'bağlı':'connected'}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {integrations600.map(integ=>(
                  <div key={integ.name} className={`rounded-xl border p-4 ${integ.connected?'bg-green-50/30 border-green-200':'bg-red-50/30 border-red-200'}`}>
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-lg">{integ.icon}</span>
                      <p className="font-bold text-gray-800 text-sm">{integ.name}</p>
                      <span className={`ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded-full ${integ.connected?'bg-green-100 text-green-700':'bg-red-100 text-red-600'}`}>{integ.connected?(oc(tr600).bagli):(oc(tr600).bagli_degil)}</span>
                    </div>
                    <p className="text-xs text-gray-500">{integ.desc}</p>
                    {integ.lastSync&&<p className="text-[10px] text-gray-400 mt-1">{tr600?'Son sync:':'Last sync:'} {integ.lastSync}</p>}
                  </div>
                ))}
              </div>
            </div>
          );
        })()}

        {/* ── Son Tarayıcı Hataları (YY-1.1 K6: sunucu ucundan, salt okuma; canlı akış yok) ── */}
        <div className="apple-card p-5">
          <div className="flex items-center justify-between mb-4 gap-3">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
              <span>🐛</span> {currentLanguage === 'tr' ? 'Son Uygulama Hataları' : 'Recent Client Errors'}
            </h3>
            <div className="flex items-center gap-2">
              <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${clientErrors.length > 0 ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                {clientErrors.length > 0
                  ? `${clientErrors.length} ${oc(currentLanguage).kayit}`
                  : (currentLanguage === 'tr' ? 'Temiz' : 'Clean')}
              </span>
              <button
                type="button"
                onClick={() => void fetchClientErrors()}
                disabled={clientErrorsLoading}
                className="apple-button-secondary px-3 py-1 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
              >
                <RefreshCw className={`w-3 h-3 ${clientErrorsLoading ? 'animate-spin' : ''}`} />
                {oc(currentLanguage).yenile}
              </button>
            </div>
          </div>
          {clientErrorsFailed && (
            <p role="alert" className="text-xs text-red-600 mb-3">
              {currentLanguage === 'tr' ? 'Hata kayıtları okunamadı.' : 'Could not load the error log.'}
            </p>
          )}
          {clientErrors.length === 0 ? (
            !clientErrorsFailed && (
              <p className="text-xs text-gray-400 py-6 text-center">
                {currentLanguage === 'tr' ? 'Kayıtlı hata yok. 👍' : 'No errors logged. 👍'}
              </p>
            )
          ) : (
            <div className="max-h-96 overflow-auto">
              <table className="w-full text-left text-[11px]">
                <thead className="text-[10px] text-gray-400">
                  <tr>
                    <th className="py-1.5 pr-3 font-semibold whitespace-nowrap">{currentLanguage === 'tr' ? 'Zaman' : 'Time'}</th>
                    <th className="py-1.5 pr-3 font-semibold">{currentLanguage === 'tr' ? 'Sekme' : 'Tab'}</th>
                    <th className="py-1.5 pr-3 font-semibold">{currentLanguage === 'tr' ? 'Alt sekme' : 'Sub-tab'}</th>
                    <th className="py-1.5 pr-3 font-semibold">{currentLanguage === 'tr' ? 'Sürüm' : 'Version'}</th>
                    <th className="py-1.5 pr-3 font-semibold">{oc(currentLanguage).tur}</th>
                    <th className="py-1.5 font-semibold">{currentLanguage === 'tr' ? 'İleti' : 'Message'}</th>
                  </tr>
                </thead>
                <tbody>
                  {clientErrors.map(e => {
                    const ms = Date.parse(e.zaman);
                    const when = Number.isFinite(ms) ? new Date(ms).toLocaleString(currentLanguage === 'tr' ? 'tr-TR' : 'en-US') : '—';
                    return (
                      <tr key={e.id} className="border-t border-gray-100 align-top hover:bg-gray-50/60">
                        <td className="py-2 pr-3 whitespace-nowrap text-gray-400">{when}</td>
                        <td className="py-2 pr-3 text-gray-700">{e.sekme}</td>
                        <td className="py-2 pr-3 text-gray-700">{e.altSekme || '—'}</td>
                        <td className="py-2 pr-3 font-mono text-gray-500">{e.surum || '—'}</td>
                        <td className="py-2 pr-3 font-semibold text-red-500">{e.tur}</td>
                        <td className="py-2 font-semibold text-gray-900 break-words">{e.ileti || '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-[10px] text-gray-400 mt-3">
            * {currentLanguage === 'tr'
              ? 'Son 100 kayıt. Kayıtları yalnız sunucu yazar; canlı akış yok, «Yenile» ile güncellenir.'
              : 'Last 100 records. Only the server writes them; no live feed — use "Refresh".'}
          </p>
        </div>
      </div>
    )}

    {/* COMPANY SETTINGS */}
    {adminTab === 'company' && (
      <div className="space-y-4">
        {/* Logo Upload */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <h3 className="font-bold text-gray-800 mb-4">{currentLanguage==='tr'?'Şirket Logosu':'Company Logo'}</h3>
          <div className="flex items-center gap-4">
            <div className="w-20 h-20 bg-gray-50 border-2 border-dashed border-gray-200 rounded-2xl flex items-center justify-center overflow-hidden flex-shrink-0">
              {logoUrl
                ? <img src={logoUrl} alt="Logo" className="w-full h-full object-contain" />
                : <ImageIcon className="w-8 h-8 text-gray-300" />
              }
            </div>
            <div className="flex-1">
              <p className="text-sm font-medium text-gray-700 mb-1">{currentLanguage==='tr'?'Logo Yükle':'Upload Logo'}</p>
              <p className="text-xs text-gray-400 mb-3">{currentLanguage==='tr'?'PNG, JPG, SVG — maks 2MB':'PNG, JPG, SVG — max 2MB'}</p>
              <label className="cursor-pointer apple-button-primary">
                <Upload className="w-3.5 h-3.5" />
                {isUploadingLogo ? (currentLanguage==='tr'?'Yükleniyor...':'Uploading...') : (oc(currentLanguage).dosya_sec)}
                <input type="file" accept="image/*" className="hidden" disabled={isUploadingLogo}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file || !user) return;
                    setIsUploadingLogo(true);
                    try {
                      const storageRef = ref(storage, `company/logo_${user.uid}`);
                      await uploadBytes(storageRef, file);
                      const url = await getDownloadURL(storageRef);
                      setLogoUrl(url);
                      setCompanySettings((prev: Record<string, unknown>) => ({ ...prev, logoUrl: url }));
                    } catch (err) {
                      console.error('Logo upload failed:', err);
                    } finally {
                      setIsUploadingLogo(false);
                    }
                  }}
                />
              </label>
            </div>
          </div>
        </div>



        {/* Company Info */}
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5">
          <h3 className="font-bold text-gray-800 mb-4">{currentLanguage==='tr'?'Şirket Bilgileri':'Company Information'}</h3>
          {kimlikOkunamadi && (
            <p role="alert" className="text-xs text-red-600 mb-3">
              {currentLanguage==='tr'?'Kayıtlı bilgiler okunamadı':'Could not read saved details'}
            </p>
          )}
          <div className="space-y-3">
            {([
              { label: oc(currentLanguage).sirket_adi, key: 'companyName', placeholder: 'CETPA A.Ş.' },
              { label: oc(currentLanguage).vergi_no, key: 'taxNo', placeholder: '1234567890' },
              { label: oc(currentLanguage).vergi_dairesi, key: 'taxOffice', placeholder: 'Kadıköy' },
              { label: oc(currentLanguage).adres, key: 'address', placeholder: 'İstanbul, Türkiye' },
              { label: 'E-posta', key: 'email', placeholder: 'info@cetpa.com.tr' },
              { label: oc(currentLanguage).telefon, key: 'phone', placeholder: '+90 5xx xxx xx xx' },
              { label: currentLanguage==='tr'?'IBAN':'IBAN', key: 'iban', placeholder: 'TR00 0000 0000 0000 0000 0000 00' },
              { label: currentLanguage==='tr'?'Web Sitesi':'Website', key: 'website', placeholder: 'https://cetpa.com.tr' },
            ] as const).map(f => (
              <div key={f.key}>
                <label className="block text-xs font-medium text-gray-600 mb-1">{f.label}</label>
                <input
                  type="text"
                  value={sirketAlani(f.key)}
                  onChange={e => setCompanySettings((prev: Record<string, unknown>) => ({...prev, [f.key]: e.target.value}))}
                  placeholder={f.placeholder}
                  className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand transition-colors"
                />
              </div>
            ))}

            {/* İmza / Footer alanı */}
            <div>
              <label className="block text-xs font-medium text-gray-600 mb-1">{currentLanguage==='tr'?'E-posta/PDF İmzası':'Email/PDF Signature'}</label>
              <textarea
                rows={3}
                value={sirketAlani('signature')}
                onChange={e => setCompanySettings((prev: Record<string, unknown>) => ({...prev, signature: e.target.value}))}
                placeholder={currentLanguage==='tr'?'CETPA A.Ş.\ninfo@cetpa.com.tr\n+90 5xx xxx xx xx':'CETPA A.Ş.\ninfo@cetpa.com.tr\n+90 5xx xxx xx xx'}
                className="w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand transition-colors resize-none font-mono"
              />
            </div>

            <button
              onClick={async () => {
                try {
                  // Yalnız dokunulan alanlar, nokta-yollu yama olarak (noktaYolluYama.ts): nesneyi bütün göndermek kayıtlı diğer alanları siliyordu.
                  const yama = noktaYolluYama('companySettings', companySettings);
                  // Dokunulan alan yoksa istek gitmez — 'kaydedildi' demek ve denetim kaydı düşmek gerçekleşmemiş bir değişikliği bildirirdi.
                  if (!Object.keys(yama).length) { toast(currentLanguage === 'tr' ? 'Değişiklik yok' : 'No changes', 'info'); return; }
                  await setDoc(doc(db, 'settings', 'app'), yama, { merge: true });
                  logAuditAction('Ayar Değişikliği', 'Şirket ayarları kaydedildi');
                  toast(oc(currentLanguage).ayarlar_kaydedildi, 'success');
                } catch (error) {
                  handleFirestoreError(error, OperationType.WRITE, 'settings/app');
                  toast(sunucuHataMetni(error) ?? (currentLanguage==='tr'?'Hata oluştu!':'Error occurred!'), 'error');
                }
              }}
              className="apple-button-primary w-full mt-2"
            >
              {oc(currentLanguage).kaydet}
            </button>
          </div>
        </div>

        {/* Makbuz ekleri: yalnız Yönetici / süper yönetici (sunucu kapısıyla aynı kural); başkasında kurulmaz, istek gitmez. */}
        {musteriYonetici && <MakbuzEkleri currentLanguage={currentLanguage === 'tr' ? 'tr' : 'en'} />}
      </div>
    )}

    {/* ── Evrak Tasarımı ── */}
    {adminTab === 'evrak' && (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="py-2">
        <DocumentDesigner currentLanguage={currentLanguage} />
      </motion.div>
    )}

    {adminTab === 'tenants' && isSuperAdmin && (
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="py-2">
        <SuperAdminPanel currentLanguage={currentLanguage} toast={toast as (m: string, t?: 'success' | 'error' | 'info') => void} />
      </motion.div>
    )}
    </motion.div>
  );
}
