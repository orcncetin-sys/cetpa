/**
 * InventoryView.tsx — Envanter yönetim ekranı
 *
 * App.tsx'ten çıkarıldı. Firestore koleksiyonları:
 *   inventory          — InventoryItem belgeleri
 *   inventoryMovements — Stok hareket logu
 *
 * Props olarak aldığı veriler App.tsx'teki onSnapshot aboneliklerinden gelir.
 */

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { logAudit } from '../services/auditLog';
import MikroPushButton from './MikroPushButton';
import { stokHareketPayload } from '../services/mikroEvrak';
import { motion, AnimatePresence } from 'motion/react';
import {
  RefreshCw, Search, Upload, Download, ShoppingCart, Plus, Scan,
  AlertTriangle, Copy, Eye, FileText, FileUp, History, CheckCircle2,
  X, Edit2, Trash2, Package,
} from 'lucide-react';
import {
  collection, updateDoc, deleteDoc, doc, serverTimestamp, addDoc, getDocs, incrementField, query, where, onSnapshot,
} from '../lib/dbClient';
import { db } from '../firebase';
import { logFirestoreError, OperationType } from '../utils/firebase';
import Papa from 'papaparse';
import {
  exportInventoryCSV,
  exportStockMovementsCSV,
  downloadInventoryImportTemplate,
  type StockMovementRow,
} from '../utils/export';
import { format } from 'date-fns';
import { tr as trLocale } from 'date-fns/locale';
import { cn } from '../lib/utils';
import { paraYaz } from '../utils/currency';
import { zamanMs, zamanDate, tarihYaz } from '../utils/zaman';

import ProductForm from './ProductForm';
import ProductDetail from './ProductDetail';
const BarcodeScanner = React.lazy(() => import('./BarcodeScanner'));
import SortHeader from './SortHeader';
import { confirmDelete } from '../lib/confirm';
import ModuleHeader from './ModuleHeader';
import { authFetch } from '../services/authFetch';
import { isAllowed } from '../lib/rbac';
import { SAYIM_ADI, stokDokumuMu, stokMaliyetDokumuIndir, type StokDokumSatiri } from '../utils/stokMaliyetCsv';
import { adetYaz } from '../utils/muhasebe/depoDeger';
import { bozukKodlamaVarMi, fazlaHucreVarMi, csvBasliklari, csvSatiriOku, guncellemeAlanlari, yeniKartAlanlari } from '../utils/envanterCsv';
import { envanterCsvMetni } from '../i18n/envanterCsv';
import { bugunAnahtari } from '../utils/zaman';
import { type LabelItem } from './LabelSheetModal';

import { type InventoryItem, type InventoryMovement, type Warehouse, type Consignment, type StockDiscrepancy } from '../types';
import { oc } from '../i18n/ortak';
import { eslesir } from '../utils/arama';
import { sutunSirala } from '../utils/eksikAlan';
import { normalizeHareket as normalizeHareketSaf, urunHaritasi } from '../lib/stokHareket';
import { useAppStore } from '../store/appStore';
import { entegrasyonUcKapisindanGecer } from '../lib/entegrasyonUcKapilari';

// ── Types ─────────────────────────────────────────────────────────────────────

interface PriceTier {
  'Retail'?: number;
  'B2B Standard'?: number;
  'B2B Premium'?: number;
  'Dealer'?: number;
}

export interface InventoryViewProps {
  inventory: InventoryItem[];
  categories: string[];
  selectedCategory: string;
  setSelectedCategory: (c: string) => void;
  currentT: Record<string, string>;
  currentLanguage: string;
  isAuthenticated?: boolean;
  userRole?: string | null;
  inventoryMovements: InventoryMovement[];
  warehouses: Warehouse[];
  onPrintLabels?: (items: LabelItem[]) => void;
  onQuickPO?: (item: { name: string; sku: string }) => void;
  exchangeRates?: Record<string, number> | null;
  consignments?: Consignment[];
  stockDiscrepancies?: StockDiscrepancy[];
  /** Genel aramadan (⌘K) ürün açma isteği: SKU arama kutusuna yazılır, kategori süzgeci «tümü» olur. `sayac` aynı ürüne art arda
   *  iki tıklamayı da yeni istek yapar. */
  aramaIstegi?: { sku: string; sayac: number } | null;
}

// ── Sayılacak kartlar (maliyet dökümü, SK17) ──────────────────────────────────

const SAYIM_LISTE_SINIRI = 50;

/** Önce negatif stoklu kartlar, sonra yalnız dövizli olanlar; her grupta dökümdeki sıra. `sayim` alanı olmayan yanıt: boş (SK18). */
function sayilacakKartlar(satirlar: StokDokumSatiri[]): StokDokumSatiri[] {
  const dolu = satirlar.filter(s => Array.isArray(s.sayim) && s.sayim.length > 0);
  return [...dolu.filter(s => s.sayim.includes('negatif-stok')), ...dolu.filter(s => !s.sayim.includes('negatif-stok'))];
}

/** Dövizli kartın birim maliyeti kendi para biriminde; dövizli olmayan kartta `null`. Sembol yalnız TAM `USD` / `EUR` / `GBP` metnine:
 *  `paraYaz` kodu büyük harfe çevirir, `try` gibi bir metne `₺` basardı. */
function kartBirimMaliyetiYaz(s: StokDokumSatiri): string | null {
  const { kartParaBirimi: pb, kartMaliyeti } = s;
  if (typeof pb !== 'string' || typeof kartMaliyeti !== 'number') return null;
  return pb === 'USD' || pb === 'EUR' || pb === 'GBP' ? paraYaz(kartMaliyeti, { birim: pb }) : `${adetYaz(kartMaliyeti)} ${pb}`;
}

// ── Component ─────────────────────────────────────────────────────────────────

const InventoryView: React.FC<InventoryViewProps> = ({
  inventory = [],
  categories = [],
  selectedCategory,
  setSelectedCategory,
  currentT,
  currentLanguage,
  isAuthenticated = false,
  inventoryMovements = [],
  warehouses = [],
  onPrintLabels,
  onQuickPO,
  exchangeRates,
  consignments = [],
  stockDiscrepancies = [],
  aramaIstegi,
}) => {
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<InventoryItem | null>(null);
  const [editingProduct, setEditingProduct] = useState<InventoryItem | null>(null);
  const [movements, setMovements] = useState<InventoryMovement[]>([]);
  const [searchTerm, setSearchTerm] = useState('');
  // İstek DEĞİŞİNCE (ya da ekran istekle açılınca) arama kutusu doldurulur; kullanıcı sonra elle silebilir.
  useEffect(() => {
    if (!aramaIstegi) return;
    setSearchTerm(aramaIstegi.sku);
    setSelectedCategory('all');
    setInvPage(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yalnız istek değişince; `setSelectedCategory` kimliği her çizimde değişebilir
  }, [aramaIstegi]);

  // ── Gerçek depo dağılımı ───────────────────────────────────────────────────
  // DEPO sütunu `item.location || 'Ana Depo'` yazıyordu. Mikro ürünlerinde
  // `location` HİÇ dolu değil (sema-kesif: 2367 ürünün tamamında sto_yer_kod
  // boş), dolayısıyla tüm katalog UYDURMA "Ana Depo" gösteriyordu — bu projede
  // defalarca düzeltilen "bilinmiyorsa uydurma" sınıfı.
  //
  // Gerçek konum warehouseItems.depoBreakdown'da (doc id `mikro-<sku>`), stok
  // miktar import'unun hareket defterinden türetip mutabakattan geçirdiği veri.
  const [depoDagilim, setDepoDagilim] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => {
    if (!isAuthenticated) return;
    const unsub = onSnapshot(
      collection(db, 'warehouseItems'),
      (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => {
        const map: Record<string, Record<string, number>> = {};
        for (const d of snap.docs) {
          const bd = d.data().depoBreakdown as Record<string, number> | null | undefined;
          if (!bd || !Object.keys(bd).length) continue;
          // doc id kalıbı: `mikro-<sku>` (SKU'daki / ve \ karakterleri _ olmuş)
          const id = String(d.id);
          if (id.startsWith('mikro-')) map[id.slice('mikro-'.length)] = bd;
        }
        setDepoDagilim(map);
      },
      () => setDepoDagilim({}),
    );
    return () => unsub();
  }, [isAuthenticated]);

  /** Ürünün depo etiketi. Bilinmiyorsa UYDURMAZ — '—' döner. */
  const depoEtiketi = useCallback((item: { sku?: string; location?: string }): string => {
    const sku = (item.sku || '').replace(/[/\\]/g, '_');
    const bd = depoDagilim[sku];
    if (bd) {
      const girdiler = Object.entries(bd).sort((a, b) => Number(b[1]) - Number(a[1]));
      const ad = (depo: string) => depo === '__devir'
        ? 'Devir (depo bilinmiyor)'
        : warehouses.find(w => w.id === `mikro-depo-${depo}`)?.name || `Depo ${depo}`;
      // Tek depo → adı; birden fazla → en büyüğü + kalan sayısı (tam liste title'da)
      return girdiler.length === 1
        ? ad(girdiler[0][0])
        : `${ad(girdiler[0][0])} +${girdiler.length - 1}`;
    }
    return item.location || '—';
  }, [depoDagilim, warehouses]);

  /** Depo dağılımının tam metni — hücre title'ında gösterilir. */
  const depoEtiketiTam = useCallback((item: { sku?: string; location?: string }): string => {
    const sku = (item.sku || '').replace(/[/\\]/g, '_');
    const bd = depoDagilim[sku];
    if (!bd) return item.location || 'Depo bilgisi yok';
    return Object.entries(bd)
      .sort((a, b) => Number(b[1]) - Number(a[1]))
      .map(([depo, q]) => {
        const ad = depo === '__devir'
          ? 'Devir (depo bilinmiyor)'
          : warehouses.find(w => w.id === `mikro-depo-${depo}`)?.name || `Depo ${depo}`;
        return `${ad}: ${Number(q).toLocaleString('tr-TR')}`;
      })
      .join(' · ');
  }, [depoDagilim, warehouses]);
  const [sortConfig, setSortConfig] = useState<{ key: string; direction: 'asc' | 'desc' }>({ key: 'name', direction: 'asc' });
  const [isScannerOpen, setIsScannerOpen] = useState(false);

  /**
   * Ürün silme — tablo ve kart görünümlerinin ORTAK yolu.
   * Eskiden iki ayrı `setConfirmState({...})` bloğu vardı ve yalnız tablo
   * görünümündeki `logAudit` çağırıyordu; kart görünümünden yapılan silmeler
   * denetim kaydına hiç düşmüyordu.
   */
  const handleDeleteProduct = async (item: { id: string; name: string; sku: string }) => {
    if (!(await confirmDelete(item.name, currentLanguage === 'tr' ? 'tr' : 'en'))) return;
    try {
      await deleteDoc(doc(db, 'inventory', item.id));
      logAudit('Ürün Silme', `${item.name} (${item.sku}) silindi`);
    } catch (error) {
      logFirestoreError(error as Error, OperationType.DELETE, `inventory/${item.id}`);
    }
  };

  // Mikro hareketini Cetpa biçimine çeviren normalleştirici `lib/stokHareket.ts`te (Stok sayfasındaki kartlar da kullanır).
  const urunSkuHaritasi = React.useMemo(() => urunHaritasi(inventory), [inventory]);
  const normalizeHareket = useCallback(
    (m: InventoryMovement): InventoryMovement => normalizeHareketSaf(m, urunSkuHaritasi),
    [urunSkuHaritasi],
  );

  useEffect(() => {
    setMovements(inventoryMovements.map(normalizeHareket));
  }, [inventoryMovements, normalizeHareket]);

  // ÜRÜN DETAYI: seçili ürünün TÜM hareketleri — global inventoryMovements
  // limit(200)'e takılı (App.tsx), o yüzden bir ürünün eski hareketleri detayda
  // BOŞ görünüyordu. Burada ürüne özel sorgulanır (200 sınırı yok): Cetpa hareketi
  // sku ile, Mikro hareketi sth_stok_kod ile eşleşir → iki sorgu, birleştir, normalize.
  const [detailMovements, setDetailMovements] = useState<InventoryMovement[]>([]);
  useEffect(() => {
    const sku = selectedProduct?.sku;
    if (!sku) { setDetailMovements([]); return; }
    let iptal = false;
    (async () => {
      try {
        const [mikroSnap, cetpaSnap] = await Promise.all([
          getDocs(query(collection(db, 'inventoryMovements'), where('sth_stok_kod', '==', sku))),
          getDocs(query(collection(db, 'inventoryMovements'), where('sku', '==', sku))),
        ]);
        if (iptal) return;
        const buf = new Map<string, InventoryMovement>();
        [...mikroSnap.docs, ...cetpaSnap.docs].forEach(d => buf.set(d.id, { id: d.id, ...(d.data() as object) } as InventoryMovement));
        setDetailMovements([...buf.values()].map(normalizeHareket));
      } catch { if (!iptal) setDetailMovements([]); }
    })();
    return () => { iptal = true; };
  }, [selectedProduct, normalizeHareket]);

  const handleSort = (key: string) => {
    setSortConfig(prev => ({
      key,
      direction: prev.key === key && prev.direction === 'asc' ? 'desc' : 'asc',
    }));
  };

  const filteredInventory = inventory
    .filter(item => {
      const matchesCategory = selectedCategory === 'all' || item.category === selectedCategory;
      const matchesSearch = eslesir(searchTerm, item.name, item.sku);
      return matchesCategory && matchesSearch;
    })
    .sort((a: InventoryItem, b: InventoryItem) => {
      if (sortConfig.key === 'stockStatus') {
        // Kritik (stok <= eşik) = 0, Normal = 1 — alfabetik değil, anlamlı sıralama
        const rank = (item: InventoryItem) => (item.stockLevel <= item.lowStockThreshold ? 0 : 1);
        const diff = rank(a) - rank(b);
        return sortConfig.direction === 'asc' ? diff : -diff;
      }
      if (sortConfig.key === 'location') {
        // DEPO hücresi item.location DEĞİL, depoEtiketi(item) (gerçek depo
        // dağılımından hesaplı, çoğu Mikro üründe location boş) gösteriyordu —
        // location'a göre sıralamak neredeyse hep berabere kalıp "rastgele"
        // görünüyordu (2026-08-17 bildirimi). Görünen etikete göre sırala.
        const diff = depoEtiketi(a).localeCompare(depoEtiketi(b), 'tr');
        return sortConfig.direction === 'asc' ? diff : -diff;
      }
      const deger = (item: InventoryItem) => (item as unknown as Record<string, unknown>)[sortConfig.key];
      return sutunSirala(deger(a), deger(b), sortConfig.direction === 'desc');
    });

  // ── Duplicate SKU tespiti ───────────────────────────────────────────────────
  const duplicateSkus = (() => {
    const counts = new Map<string, number>();
    for (const i of inventory) {
      const s = (i.sku || '').trim();
      if (s) counts.set(s, (counts.get(s) ?? 0) + 1);
    }
    return [...counts.entries()].filter(([, c]) => c > 1).map(([s]) => s);
  })();

  // ── Pagination — keeps the DOM small with 3000+ SKUs ────────────────────────
  const INV_PAGE_SIZE = 50;
  const [invPage, setInvPage] = useState(0);
  const invPageCount = Math.max(1, Math.ceil(filteredInventory.length / INV_PAGE_SIZE));
  const safeInvPage = Math.min(invPage, invPageCount - 1);
  const pagedInventory = filteredInventory.slice(safeInvPage * INV_PAGE_SIZE, (safeInvPage + 1) * INV_PAGE_SIZE);
  useEffect(() => { setInvPage(0); }, [searchTerm, selectedCategory]);

  const invPaginationControls = invPageCount > 1 ? (
    <div className="flex items-center justify-between px-2 py-3">
      <span className="text-xs text-[#86868B]">
        {filteredInventory.length} {oc(currentLanguage).urun_2} · {safeInvPage + 1}/{invPageCount}
      </span>
      <div className="flex gap-2">
        <button
          onClick={() => setInvPage(p => Math.max(0, p - 1))}
          disabled={safeInvPage === 0}
          className="apple-button-secondary px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          {currentLanguage === 'tr' ? '← Önceki' : '← Prev'}
        </button>
        <button
          onClick={() => setInvPage(p => Math.min(invPageCount - 1, p + 1))}
          disabled={safeInvPage >= invPageCount - 1}
          className="apple-button-secondary px-4 py-1.5 text-xs font-semibold disabled:opacity-40"
        >
          {currentLanguage === 'tr' ? 'Sonraki →' : 'Next →'}
        </button>
      </div>
    </div>
  ) : null;

  const [autoReorderLoading, setAutoReorderLoading] = useState(false);
  const [autoReorderResult, setAutoReorderResult] = useState<string | null>(null);
  // Kapı ortak tablodan (2026-10-17, iç rol daraltma A1 — İ3, İ4): «Otomatik SAS» `purchaseOrders` yazma ister (uç taslak SAS
  // yazar). Kilitlenen: Lojistik (Stok sekmesi tam yetkili), Muhasebe ve Satış (salt okunur). Geçemeyen rolde iki düğme de
  // ÇİZİLMEZ, çağrı HİÇ yapılmaz. Rol küresel depodan (bileşende rol adı yazılmaz).
  const depoRolu = useAppStore(s => s.userRole);
  const otomatikSasAcabilir = entegrasyonUcKapisindanGecer(depoRolu, 'POST /api/inventory/auto-reorder');
  // Phase 546: inline notes quick-edit
  const [p546EditingNoteId, setP546EditingNoteId] = useState<string | null>(null);
  const [p546NoteDraft, setP546NoteDraft] = useState('');

  // Numune/promosyon + fire/hasar stok hareketi kaydı
  const [isStockMovementModalOpen, setIsStockMovementModalOpen] = useState(false);
  const [movementProductId, setMovementProductId] = useState('');
  const [movementCategory, setMovementCategory] = useState<'numune_promosyon' | 'fire_hasar'>('numune_promosyon');
  const [movementQuantity, setMovementQuantity] = useState('1');
  const [movementNote, setMovementNote] = useState('');
  const [movementSaving, setMovementSaving] = useState(false);

  const stockMovementLabels: Record<'numune_promosyon' | 'fire_hasar', string> = {
    numune_promosyon: currentLanguage === 'tr' ? 'Numune / Promosyon' : 'Sample / Promotion',
    fire_hasar: currentLanguage === 'tr' ? 'Fire / Hasar' : 'Waste / Damage',
  };

  // Konsinye takip
  const [isConsignmentModalOpen, setIsConsignmentModalOpen] = useState(false);
  const [consignProductId, setConsignProductId] = useState('');
  const [consignRecipient, setConsignRecipient] = useState('');
  const [consignQuantity, setConsignQuantity] = useState('1');
  const [consignNotes, setConsignNotes] = useState('');
  const [consignSaving, setConsignSaving] = useState(false);
  const [consignActionLoading, setConsignActionLoading] = useState<string | null>(null);

  const handleSendConsignment = async () => {
    const item = inventory.find(i => i.id === consignProductId);
    const qty = Math.max(1, Math.floor(Number(consignQuantity) || 0));
    if (!item || qty <= 0 || !consignRecipient.trim()) return;
    setConsignSaving(true);
    try {
      await incrementField('inventory', item.id, 'stockLevel', -qty, 0);
      await addDoc(collection(db, 'inventoryMovements'), {
        productId: item.id,
        productName: item.name,
        sku: item.sku,
        type: 'out',
        quantity: qty,
        category: 'konsinye_cikis',
        reason: currentLanguage === 'tr' ? 'Konsinye Çıkış' : 'Consignment Out',
        note: consignRecipient.trim(),
        companyId: (item as unknown as { companyId?: string }).companyId ?? null,
        timestamp: serverTimestamp(),
      });
      await addDoc(collection(db, 'consignments'), {
        productId: item.id,
        sku: item.sku,
        productName: item.name,
        recipientName: consignRecipient.trim(),
        quantitySent: qty,
        quantitySold: 0,
        quantityReturned: 0,
        status: 'active',
        notes: consignNotes || undefined,
        companyId: (item as unknown as { companyId?: string }).companyId ?? null,
        createdAt: serverTimestamp(),
      });
      setIsConsignmentModalOpen(false);
      setConsignProductId('');
      setConsignRecipient('');
      setConsignQuantity('1');
      setConsignNotes('');
    } catch (error) {
      logFirestoreError(error as Error, OperationType.WRITE, 'consignments');
    } finally {
      setConsignSaving(false);
    }
  };

  // Konsinyeden bir kismi satildiginda: sadece kayit guncellenir (stockLevel zaten
  // cikiste dusulmustu, tekrar dokunulmaz). Kalan miktar tukenirse otomatik kapanir.
  const handleConsignmentSold = async (c: Consignment, soldQty: number) => {
    const outstanding = c.quantitySent - c.quantitySold - c.quantityReturned;
    const qty = Math.min(Math.max(1, soldQty), outstanding);
    if (qty <= 0) return;
    setConsignActionLoading(c.id);
    try {
      const newSold = c.quantitySold + qty;
      await updateDoc(doc(db, 'consignments', c.id), {
        quantitySold: newSold,
        status: newSold + c.quantityReturned >= c.quantitySent ? 'closed' : 'active',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      logFirestoreError(error as Error, OperationType.UPDATE, `consignments/${c.id}`);
    } finally {
      setConsignActionLoading(null);
    }
  };

  // Konsinyeden iade: satilmayan birimler stoga geri doner.
  const handleConsignmentReturn = async (c: Consignment) => {
    const outstanding = c.quantitySent - c.quantitySold - c.quantityReturned;
    if (outstanding <= 0) return;
    setConsignActionLoading(c.id);
    try {
      await incrementField('inventory', c.productId, 'stockLevel', outstanding, 0);
      await addDoc(collection(db, 'inventoryMovements'), {
        productId: c.productId,
        productName: c.productName,
        sku: c.sku,
        type: 'in',
        quantity: outstanding,
        category: 'konsinye_iade',
        reason: currentLanguage === 'tr' ? 'Konsinye İade' : 'Consignment Return',
        note: c.recipientName,
        companyId: c.companyId ?? null,
        timestamp: serverTimestamp(),
      });
      await updateDoc(doc(db, 'consignments', c.id), {
        quantityReturned: c.quantityReturned + outstanding,
        status: 'closed',
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      logFirestoreError(error as Error, OperationType.UPDATE, `consignments/${c.id}`);
    } finally {
      setConsignActionLoading(null);
    }
  };

  const [discrepancyResolving, setDiscrepancyResolving] = useState<string | null>(null);
  const handleResolveDiscrepancy = async (id: string) => {
    setDiscrepancyResolving(id);
    try {
      await updateDoc(doc(db, 'stockDiscrepancies', id), { resolved: true, resolvedAt: serverTimestamp() });
    } catch (error) {
      logFirestoreError(error as Error, OperationType.UPDATE, `stockDiscrepancies/${id}`);
    } finally {
      setDiscrepancyResolving(null);
    }
  };

  const handleSaveStockMovement = async () => {
    const item = inventory.find(i => i.id === movementProductId);
    const qty = Math.max(1, Math.floor(Number(movementQuantity) || 0));
    if (!item || qty <= 0) return;
    setMovementSaving(true);
    try {
      await incrementField('inventory', item.id, 'stockLevel', -qty, 0);
      await addDoc(collection(db, 'inventoryMovements'), {
        productId: item.id,
        productName: item.name,
        sku: item.sku,
        type: 'out',
        quantity: qty,
        category: movementCategory,
        reason: stockMovementLabels[movementCategory],
        note: movementNote || undefined,
        companyId: (item as unknown as { companyId?: string }).companyId ?? null,
        timestamp: serverTimestamp(),
      });
      setIsStockMovementModalOpen(false);
      setMovementProductId('');
      setMovementQuantity('1');
      setMovementNote('');
    } catch (error) {
      logFirestoreError(error as Error, OperationType.WRITE, 'inventoryMovements');
    } finally {
      setMovementSaving(false);
    }
  };

  // ── CSV Import state ────────────────────────────────────────────────────────
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importRows, setImportRows] = useState<Record<string, string>[]>([]);
  const [importHeaders, setImportHeaders] = useState<string[]>([]);
  const [importLoading, setImportLoading] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const importFileRef = useRef<HTMLInputElement>(null);
  const csvMetni = envanterCsvMetni(currentLanguage);
  const csvBaslik = csvBasliklari(importHeaders);
  const csvYukleyebilir = isAllowed(depoRolu, 'inventory', 'write');

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      transformHeader: h => h.trim(),
      complete: (results) => {
        const basliklar = results.meta.fields ?? [];
        if (bozukKodlamaVarMi(basliklar, results.data)) {
          setImportResult(csvMetni.utf8_degil);
          return;
        }
        if (fazlaHucreVarMi(results.data)) {
          setImportResult(csvMetni.fazla_hucre);
          return;
        }
        setImportHeaders(basliklar);
        setImportRows(results.data);
        setImportModalOpen(true);
      },
    });
    e.target.value = '';
  };

  /** 429 (hız sınırı): 60 sn beklenip AYNI yazma yinelenir, en çok 3 kez. */
  const hizSinirindaBekle = async <T,>(yaz: () => Promise<T>): Promise<T> => {
    for (let deneme = 0; ; deneme++) {
      try {
        return await yaz();
      } catch (err) {
        if (deneme >= 3 || (err as { status?: unknown }).status !== 429) throw err;
        await new Promise(r => setTimeout(r, 60_000));
      }
    }
  };

  const handleConfirmImport = async () => {
    if (!csvYukleyebilir || !csvBaslik.taninan) return;
    setImportLoading(true);
    let guncellenen = 0, eklenen = 0, atlanan = 0, okunamayan = 0;
    const ayniKodlu = new Set<string>();
    let kalinan: { sira: number; sku: string } | null = null;
    const ozet = () => [
      csvMetni.sonuc(guncellenen, eklenen, atlanan),
      ...(okunamayan > 0 ? [csvMetni.okunamayan_hucre(okunamayan)] : []),
      ...(ayniKodlu.size > 0 ? [csvMetni.ayni_kodlu([...ayniKodlu].join(', '))] : []),
    ].join(' · ');
    const kapat = () => { setImportModalOpen(false); setImportRows([]); };
    try {
      // Koleksiyonu BİR KEZ çek → SKU haritası (satır başına tam koleksiyon
      // okumak 3000 üründe yüz binlerce gereksiz doküman okuması demekti)
      const snap = await getDocs(collection(db, 'inventory'));
      const bySku = new Map<string, string[]>(); // sku → doc id'leri
      snap.docs.forEach(d => {
        const s = ((d.data().sku as string) || '').trim();
        if (s) bySku.set(s, [...(bySku.get(s) ?? []), d.id]);
      });
      for (const [i, row] of importRows.entries()) {
        const satir = csvSatiriOku(row);
        const { sku } = satir;
        const kartlar = bySku.get(sku);
        if (!sku || (kartlar && kartlar.length > 1)) {
          if (sku) ayniKodlu.add(sku);
          atlanan++;
          continue;
        }
        kalinan = { sira: i + 1, sku };
        if (kartlar) {
          okunamayan += satir.okunamayan;
          const alanlar = guncellemeAlanlari(satir);
          if (Object.keys(alanlar).length === 0) { atlanan++; continue; }
          await hizSinirindaBekle(() => updateDoc(doc(db, 'inventory', kartlar[0]), { ...alanlar, updatedAt: serverTimestamp() }));
          guncellenen++;
        } else {
          const kart = yeniKartAlanlari(satir);
          if (!kart) {
            if (satir.metin.name) okunamayan += satir.okunamayan;
            atlanan++;
            continue;
          }
          const newRef = await hizSinirindaBekle(() => addDoc(collection(db, 'inventory'), { ...kart, updatedAt: serverTimestamp(), createdAt: serverTimestamp() }));
          bySku.set(sku, [newRef.id]); // CSV içinde tekrar eden SKU duplike oluşturmasın
          logAudit('CSV Ürün Ekleme', `${kart.name} CSV ile eklendi`);
          eklenen++;
        }
      }
      setImportResult(ozet());
      kapat();
    } catch (err) {
      const hata = err instanceof Error ? err.message : 'Hata / Error';
      // Pencere kapanır: sonuç şeridi pencerenin arkasında kalır.
      setImportResult(kalinan ? `${csvMetni.durdu(kalinan.sira, kalinan.sku, hata)} · ${ozet()}` : hata);
      kapat();
    } finally {
      setImportLoading(false);
    }
  };

  // Stok maliyet dökümü (08.12.2026): kart başına miktar, birim maliyet, stok değeri, yıl içi alış / satış. Sunucu kapısı
  // `mikroFaturalar` OKUMA (Yönetici, Müdür, Muhasebe); düğme AYNI kuralla çizilir (geçemeyen rolde çizilmez, istek atılmaz).
  const maliyetDokumuIndirebilir = isAllowed(depoRolu, 'mikroFaturalar', 'read');
  const [maliyetDokumuYukleniyor, setMaliyetDokumuYukleniyor] = useState(false);
  // Sayım listesi ait olduğu şerit metniyle saklanır: şerit kapanınca ya da başka bir akış şeridi değiştirince kendiliğinden kaybolur.
  const [sayimListesi, setSayimListesi] = useState<{ serit: string; satirlar: StokDokumSatiri[] } | null>(null);
  const gorunenSayim = maliyetDokumuIndirebilir && sayimListesi && sayimListesi.serit === importResult && sayimListesi.satirlar.length > 0
    ? sayimListesi.satirlar : null;
  const handleMaliyetDokumu = async () => {
    if (!maliyetDokumuIndirebilir || maliyetDokumuYukleniyor) return;
    setMaliyetDokumuYukleniyor(true);
    try {
      const r = await authFetch('/api/reports/stok-maliyet-dokumu');
      const j: unknown = await r.json();
      if (!r.ok || !stokDokumuMu(j)) {
        const hata = j && typeof j === 'object' && typeof (j as { error?: unknown }).error === 'string' ? (j as { error: string }).error : `HTTP ${r.status}`;
        setImportResult(`Maliyet dökümü alınamadı: ${hata}`);
        return;
      }
      stokMaliyetDokumuIndir(j, bugunAnahtari());
      // Uyarı sayısı: yalnız veriye bağlı olanlar (kalıcı uyarılar her dökümde aynıdır; sayısını sunucu verir, burada sabit YOK).
      const ekUyari = j.bilgi.uyarilar.length - j.bilgi.kaliciUyariSayisi;
      const sayilacak = sayilacakKartlar(j.satirlar);
      const serit = `Maliyet dökümü indirildi: ${j.bilgi.dokumdekiKart} kart · stok değeri ${paraYaz(j.bilgi.stokDegeriToplami)} (KDV hariç)`
        + (ekUyari > 0 ? ` · ${ekUyari} uyarı dosyanın başındaki «Bilgi» bölümünde` : '')
        + (sayilacak.length > 0 ? ` · sayılacak ${sayilacak.length} kart` : '');
      setImportResult(serit);
      setSayimListesi({ serit, satirlar: sayilacak });
    } catch {
      setImportResult('Maliyet dökümü alınamadı: sunucuya ulaşılamadı.');
    } finally {
      setMaliyetDokumuYukleniyor(false);
    }
  };

  const handleAutoReorder = async () => {
    if (!otomatikSasAcabilir) return;
    setAutoReorderLoading(true);
    setAutoReorderResult(null);
    try {
      const r = await authFetch('/api/inventory/auto-reorder', { method: 'POST' });
      const d = await r.json() as {
        success: boolean; created: number; lowStockCount: number;
        message?: string; error?: string; items?: string[];
      };
      if (d.success) {
        // Sunucu artık dedup/özet mesajı gönderiyor (2026-08-31) — varsa onu göster;
        // yoksa eski yerel biçim.
        const msg = d.message ?? (d.created === 0
          ? (currentLanguage === 'tr' ? 'Tüm stoklar limitin üzerinde.' : 'All stock levels are above threshold.')
          : `${d.created} ${currentLanguage === 'tr' ? 'taslak SAS oluşturuldu' : 'draft POs created'} (${d.items?.slice(0, 3).join(', ')}${(d.items?.length ?? 0) > 3 ? '…' : ''})`);
        setAutoReorderResult(msg);
      } else {
        // "Çalışmıyor sanırım" arızasının kökü (2026-08-31): başarısızlıkta hiçbir
        // şey gösterilmiyordu — MFA/yetki/500 hataları sessizce yutuluyordu.
        setAutoReorderResult(
          (currentLanguage === 'tr' ? 'Hata: ' : 'Error: ') + (d.error ?? `HTTP ${r.status}`),
        );
      }
    } catch (e) {
      setAutoReorderResult(e instanceof Error ? e.message : 'Hata');
    } finally {
      setAutoReorderLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Row 1: Title + Add button */}
      <ModuleHeader
        title={currentT.inventory}
        subtitle={currentT.inventory_desc}
        icon={Package}
        actionButton={
          <div className="flex items-center gap-2">
            {otomatikSasAcabilir && (
            <button
              onClick={() => void handleAutoReorder()}
              disabled={autoReorderLoading}
              className="apple-button-secondary flex items-center gap-2 text-sm"
              title={currentLanguage === 'tr' ? 'Düşük stoklar için taslak SAS oluştur' : 'Create draft POs for low-stock items'}
            >
              {autoReorderLoading
                ? <RefreshCw className="w-4 h-4 animate-spin" />
                : <ShoppingCart className="w-4 h-4" />}
              {currentLanguage === 'tr' ? 'Otomatik SAS' : 'Auto-Reorder'}
            </button>
            )}
            <button onClick={() => setIsAddingProduct(true)} className="apple-button-primary flex items-center gap-2">
              <Plus className="w-4 h-4" /> {currentT.add_product}
            </button>
          </div>
        }
      />
      {/* Row 2: Search + Scan + Export */}
      <div className="flex flex-col sm:flex-row gap-3 -mt-4">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#86868B]" />
          <input
            type="text"
            placeholder={currentT.search}
            className="apple-input pl-10 w-full"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setIsScannerOpen(true)}
            className="apple-button-secondary flex items-center justify-center gap-2"
            title={oc(currentLanguage).barkod_qr_tara}
          >
            <Scan className="w-4 h-4" />
            <span>{oc(currentLanguage).barkod_qr_tara}</span>
          </button>
          {csvYukleyebilir && (
            <>
              {/* hidden CSV file picker */}
              <input
                ref={importFileRef}
                type="file"
                accept=".csv"
                className="hidden"
                onChange={handleImportFile}
              />
              <button
                onClick={() => importFileRef.current?.click()}
                className="apple-button-secondary p-2.5 flex items-center justify-center"
                title={currentLanguage === 'tr' ? 'CSV olarak içe aktar' : 'Import from CSV'}
              >
                <Upload className="w-4 h-4" />
              </button>
            </>
          )}
          <button
            onClick={() => exportInventoryCSV(inventory, currentLanguage)}
            className="apple-button-secondary p-2.5 flex items-center justify-center"
            title={currentLanguage === 'tr' ? 'CSV olarak dışa aktar' : 'Export as CSV'}
          >
            <Download className="w-4 h-4" />
          </button>
          {maliyetDokumuIndirebilir && (
            <button
              onClick={() => void handleMaliyetDokumu()}
              disabled={maliyetDokumuYukleniyor}
              className="apple-button-secondary px-3 py-2.5 flex items-center justify-center gap-1.5 text-xs font-semibold disabled:opacity-50"
              title={currentLanguage === 'tr' ? 'Stok maliyet dökümü: kart başına miktar, birim maliyet, stok değeri, yıl içi alış ve satış (CSV)' : 'Stock cost report (CSV)'}
            >
              <Download className="w-4 h-4" />
              {maliyetDokumuYukleniyor ? (currentLanguage === 'tr' ? 'Hazırlanıyor…' : 'Preparing…') : (currentLanguage === 'tr' ? 'Maliyet dökümü' : 'Cost report')}
            </button>
          )}
          {onPrintLabels && (
            <button
              onClick={() => {
                const labelData: LabelItem[] = filteredInventory.map(i => ({
                  id: i.id,
                  name: i.name,
                  sku: i.sku,
                  price: (i.prices as PriceTier | undefined)?.['Retail'] ?? (i as unknown as { price?: number }).price ?? 0,
                  unit: (i as unknown as { unit?: string }).unit,
                }));
                onPrintLabels(labelData);
              }}
              className="apple-button-secondary p-2.5 flex items-center justify-center"
              title={currentLanguage === 'tr' ? 'Etiket Yazdır' : 'Print Labels'}
            >
              <FileText className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* Auto-reorder result banner */}
      {autoReorderResult && (
        <div className="flex items-center gap-2 text-xs px-4 py-2.5 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700">
          <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
          <span>{autoReorderResult}</span>
          <button onClick={() => setAutoReorderResult(null)} className="ml-auto text-emerald-400 hover:text-emerald-600">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* CSV import result banner */}
      {importResult && (
        <div className="text-xs rounded-xl bg-blue-50 border border-blue-100 text-blue-700">
          <div className="flex items-center gap-2 px-4 py-2.5">
            <FileUp className="w-4 h-4 flex-shrink-0" />
            <span>{importResult}</span>
            <button onClick={() => setImportResult(null)} className="ml-auto text-blue-400 hover:text-blue-600">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {/* Maliyet dökümü şeridinin sayım listesi (SK17): metinler şerit gibi sabit Türkçe. */}
          {gorunenSayim && (
            <div className="px-4 pb-3">
              <p className="font-semibold mb-1">Sayılacak kartlar</p>
              <ul aria-label="Sayılacak kartlar" className="max-h-80 overflow-y-auto divide-y divide-gray-100">
                {gorunenSayim.slice(0, SAYIM_LISTE_SINIRI).map((s, i) => {
                  const birimMaliyet = kartBirimMaliyetiYaz(s);
                  return (
                    // Anahtarda sıra da var: aynı kodlu iki kart olabilir.
                    <li key={`${i}-${s.kod}`} className="flex flex-wrap gap-x-3 gap-y-0.5 py-1 break-words">
                      <span className="font-semibold break-all">{s.kod}</span>{' '}
                      <span className="min-w-0">{s.ad}</span>{' '}
                      <span>{adetYaz(s.miktar)}{s.birim ? ` ${s.birim}` : ''}</span>{' '}
                      <span>{s.sayim.map(n => SAYIM_ADI[n]).join(' · ')}</span>
                      {birimMaliyet !== null && <>{' '}<span>birim maliyet {birimMaliyet}</span></>}
                    </li>
                  );
                })}
              </ul>
              {gorunenSayim.length > SAYIM_LISTE_SINIRI && (
                <p className="mt-1">… ve {gorunenSayim.length - SAYIM_LISTE_SINIRI} kart daha: dosyadaki «Sayım» sütunu</p>
              )}
            </div>
          )}
        </div>
      )}

      {/* CSV Import Preview Modal */}
      <AnimatePresence>
        {importModalOpen && (
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 16 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 16 }}
              className="bg-white rounded-[2rem] shadow-2xl w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden"
            >
              {/* header */}
              <div className="px-8 py-5 border-b border-gray-100 flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 bg-blue-600 rounded-xl flex items-center justify-center text-white">
                    <FileUp className="w-4 h-4" />
                  </div>
                  <div>
                    <h2 className="text-lg font-bold text-[#1D1D1F]">
                      {currentLanguage === 'tr' ? 'CSV İçe Aktarma Önizlemesi' : 'CSV Import Preview'}
                    </h2>
                    <p className="text-xs text-[#86868B]">
                      {csvBaslik.adVar ? csvMetni.onizleme_ekler(importRows.length) : csvMetni.onizleme_eklemez(importRows.length)}
                    </p>
                  </div>
                </div>
                <button onClick={() => setImportModalOpen(false)} disabled={importLoading} aria-label={oc(currentLanguage).kapat} className="p-2 hover:bg-gray-100 rounded-full text-gray-400 disabled:opacity-40">
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* table */}
              <div className="flex-1 overflow-auto p-6">
                {!csvBaslik.taninan && <p role="alert" className="text-xs font-semibold text-red-600 mb-3">{csvMetni.taninan_sutun_yok}</p>}
                {csvBaslik.taninmayan.length > 0 && (
                  <p className="text-xs text-amber-700 mb-3 break-words">{csvMetni.taninmayan_basliklar(csvBaslik.taninmayan.join(', '))}</p>
                )}
                <div className="text-xs text-gray-400 mb-3 flex items-center gap-2">
                  <span>{currentLanguage === 'tr' ? 'Şablon indir:' : 'Download template:'}</span>
                  <button
                    onClick={() => downloadInventoryImportTemplate()}
                    className="text-brand font-semibold hover:underline flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" /> CETPA_Envanter_Sablon.csv
                  </button>
                </div>
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-gray-50">
                      {['sku', 'name', 'category', 'stockLevel', 'price_Retail', 'price_B2B Standard', 'supplier'].map(h => (
                        <th key={h} className="px-3 py-2 font-bold text-gray-500 border border-gray-100 whitespace-nowrap">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {importRows.slice(0, 50).map((row, i) => {
                      const exists = inventory.some(inv => inv.sku === (row.sku ?? '').trim());
                      return (
                        <tr key={i} className={exists ? 'bg-amber-50' : 'bg-white'}>
                          {['sku', 'name', 'category', 'stockLevel', 'price_Retail', 'price_B2B Standard', 'supplier'].map(h => (
                            <td key={h} className="px-3 py-1.5 border border-gray-100 text-gray-700 max-w-[140px] truncate">{row[h] ?? ''}</td>
                          ))}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {importRows.length > 50 && (
                  <p className="text-xs text-gray-400 mt-2 text-center">
                    {currentLanguage === 'tr' ? `...ve ${importRows.length - 50} satır daha` : `...and ${importRows.length - 50} more rows`}
                  </p>
                )}
                <div className="flex items-center gap-3 mt-4 text-xs text-gray-500">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-amber-100 border border-amber-200 inline-block" />
                    {currentLanguage === 'tr' ? 'Mevcut SKU — güncellenecek' : 'Existing SKU — will be updated'}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-3 h-3 rounded-sm bg-white border border-gray-200 inline-block" />
                    {csvBaslik.adVar ? csvMetni.yeni_sku_eklenecek : csvMetni.yeni_sku_atlanacak}
                  </span>
                </div>
              </div>

              {/* footer */}
              <div className="px-8 py-5 bg-gray-50/50 border-t border-gray-100 flex items-center justify-end gap-3">
                <button onClick={() => setImportModalOpen(false)} disabled={importLoading} className="apple-button-secondary disabled:opacity-40">
                  {oc(currentLanguage).iptal}
                </button>
                <button
                  onClick={() => void handleConfirmImport()}
                  disabled={importLoading || !csvBaslik.taninan}
                  className="apple-button-primary px-10 flex items-center gap-2"
                >
                  {importLoading && <RefreshCw className="w-4 h-4 animate-spin" />}
                  {oc(currentLanguage).ice_aktar}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Category Filters */}
      <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none -mx-1 px-1">
        <button
          onClick={() => setSelectedCategory('all')}
          className={cn(
            'px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap',
            selectedCategory === 'all'
              ? 'bg-brand text-white shadow-md'
              : 'bg-white text-[#86868B] border border-gray-200 hover:border-gray-300',
          )}
        >
          {oc(currentLanguage).tumu}
        </button>
        {categories.map(cat => (
          <button
            key={cat}
            onClick={() => setSelectedCategory(cat)}
            className={cn(
              'px-4 py-2 rounded-full text-xs font-bold transition-all whitespace-nowrap',
              selectedCategory === cat
                ? 'bg-brand text-white shadow-md'
                : 'bg-white text-[#86868B] border border-gray-200 hover:border-gray-300',
            )}
          >
            {cat}
          </button>
        ))}
      </div>

      <React.Suspense fallback={null}>
        <BarcodeScanner
        isOpen={isScannerOpen}
        onClose={() => setIsScannerOpen(false)}
        currentLanguage={currentLanguage as 'tr' | 'en'}
        title={oc(currentLanguage).urun_barkodu_tara}
        placeholder={currentLanguage === 'tr' ? 'SKU veya barkod girin...' : 'Enter SKU or barcode...'}
        onScan={(barcode) => {
        setSearchTerm(barcode);
        const match = inventory.find(i => i.sku === barcode || i.sku.toLowerCase() === barcode.toLowerCase() || (i as unknown as { barcode?: string }).barcode === barcode);
        if (match) setSelectedProduct(match);
        }}
        />
      </React.Suspense>
      <ProductForm
        isOpen={isAddingProduct}
        onClose={() => { setIsAddingProduct(false); setEditingProduct(null); }}
        initialData={editingProduct ?? undefined}
        onSave={() => {
          setIsAddingProduct(false);
          setEditingProduct(null);
        }}
        warehouses={warehouses}
        existingCategories={categories}
        exchangeRates={exchangeRates ?? undefined}
      />
      {selectedProduct && <ProductDetail product={selectedProduct} movements={(detailMovements.length ? detailMovements : movements) as never} warehouses={warehouses} onClose={() => setSelectedProduct(null)} />}

      <div className="grid grid-cols-1 xl:grid-cols-4 gap-8">
        <div className="xl:col-span-3 space-y-6">
          {/* Duplicate SKU uyarısı */}
          {duplicateSkus.length > 0 && (
            <div className="flex items-start gap-2 px-4 py-3 mb-3 bg-amber-50 border border-amber-200 rounded-xl">
              <AlertTriangle className="w-4 h-4 text-amber-500 mt-0.5 shrink-0" />
              <div className="text-xs text-amber-700">
                <b>{duplicateSkus.length}</b> {currentLanguage === 'tr' ? 'SKU birden fazla üründe kullanılıyor:' : 'SKUs are used by multiple products:'}{' '}
                {duplicateSkus.slice(0, 5).map(s => (
                  <button key={s} onClick={() => setSearchTerm(s)} className="font-mono font-bold underline decoration-dotted mr-1.5 hover:text-amber-900">{s}</button>
                ))}
                {duplicateSkus.length > 5 && '…'}
              </div>
            </div>
          )}

          {/* Desktop Table View */}
          <div className="apple-card overflow-hidden hidden md:block border border-gray-100 shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-gray-50/80 border-b border-gray-100">
                    <SortHeader
                      label={`${currentT.product} / SKU`}
                      sortKey="name"
                      currentSort={sortConfig}
                      onSort={handleSort}
                    />
                    <SortHeader
                      label={currentT.category}
                      sortKey="category"
                      currentSort={sortConfig}
                      onSort={handleSort}
                    />
                    <SortHeader
                      label={currentT.warehouse}
                      sortKey="location"
                      currentSort={sortConfig}
                      onSort={handleSort}
                    />
                    <SortHeader
                      label={currentT.stock}
                      sortKey="stockLevel"
                      currentSort={sortConfig}
                      onSort={handleSort}
                    />
                    <SortHeader
                      label={currentT.price}
                      sortKey="price"
                      currentSort={sortConfig}
                      onSort={handleSort}
                    />
                    {/* Phase 59: Cost Price + Margin column */}
                    <SortHeader
                      label={currentLanguage === 'tr' ? 'Maliyet / Marj' : 'Cost / Margin'}
                      sortKey="costPrice"
                      currentSort={sortConfig}
                      onSort={handleSort}
                      className="hidden xl:table-cell"
                    />
                    <SortHeader
                      label={currentT.status}
                      sortKey="stockStatus"
                      currentSort={sortConfig}
                      onSort={handleSort}
                    />
                    <th className="px-6 py-4 text-[11px] font-bold text-[#86868B] uppercase tracking-widest text-right">{currentT.actions}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {pagedInventory.map((item) => (
                    <tr key={item.id} className="hover:bg-gray-50/50 transition-colors cursor-pointer group" onClick={() => setSelectedProduct(item)}>
                      <td className="px-6 py-4">
                        <div className="flex flex-col">
                          <span className="text-sm font-bold text-gray-900">{item.name}</span>
                          {/* Phase 52: SKU click-to-copy */}
                          <button
                            className="flex items-center gap-1 w-fit group/sku mt-0.5"
                            onClick={e => { e.stopPropagation(); void navigator.clipboard.writeText(item.sku); }}
                            title={currentT.copy_sku || 'Copy SKU'}
                          >
                            <span className="text-[10px] font-mono text-[#86868B] tracking-wider group-hover/sku:text-brand transition-colors">{item.sku}</span>
                            <Copy className="w-2.5 h-2.5 text-gray-300 group-hover/sku:text-brand opacity-0 group-hover/sku:opacity-100 transition-all" />
                          </button>
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <span className="px-2 py-0.5 bg-gray-100 text-[#86868B] rounded-md text-[10px] font-bold uppercase">
                          {item.category || currentT.unspecified}
                        </span>
                      </td>
                      <td className="px-6 py-4 text-xs font-medium text-gray-600" title={depoEtiketiTam(item)}>
                        {depoEtiketi(item)}
                      </td>
                      <td className="px-6 py-4">
                        {/* Phase 33: Stock mini-gauge */}
                        {(() => {
                          const stock = item.stockLevel ?? 0;
                          const thresh = item.lowStockThreshold ?? 5;
                          const refMax = Math.max(thresh * 4, stock, 20);
                          const pct = Math.min(stock / refMax, 1);
                          const isCrit = stock === 0;
                          const isLow = stock > 0 && stock <= thresh;
                          const barColor = isCrit ? 'bg-red-500' : isLow ? 'bg-amber-400' : 'bg-emerald-400';
                          return (
                            <div className="space-y-1">
                              <div className="flex items-baseline gap-1.5">
                                {/* Binlik ayraçlı (15.826) + birim — 5 haneli sayılar
                                    ayraçsız okunmuyordu, birim de hiç yazmıyordu. */}
                                <span className={cn('text-sm font-bold tabular-nums', isCrit ? 'text-red-500' : isLow ? 'text-amber-600' : 'text-gray-900')}>
                                  {stock.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                                </span>
                                <span className="text-[10px] text-gray-400 font-medium uppercase">
                                  {(item as unknown as { unit?: string }).unit || 'ADET'}
                                </span>
                                {(isCrit || isLow) && <AlertTriangle className={`w-3 h-3 self-center ${isCrit ? 'text-red-500' : 'text-amber-500'}`} />}
                              </div>
                              <div className="w-16 h-1 bg-gray-100 rounded-full overflow-hidden">
                                <div className={`h-full ${barColor} rounded-full transition-all`} style={{ width: `${pct * 100}%` }} />
                              </div>
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-6 py-4">
                        <span className="text-sm font-bold text-gray-900">
                          {paraYaz((item as unknown as { price?: number }).price ?? (item.prices as PriceTier | undefined)?.['Retail'])}
                        </span>
                      </td>
                      {/* Phase 59: Cost Price + Margin cell */}
                      <td className="px-4 py-4 hidden xl:table-cell">
                        {(() => {
                          const retail = (item as unknown as { price?: number }).price ?? (item.prices as PriceTier | undefined)?.['Retail'] ?? 0;
                          const cost = (item as unknown as { costPrice?: number; cost?: number }).costPrice ?? (item as unknown as { cost?: number }).cost ?? 0;
                          const margin = retail > 0 && cost > 0 ? Math.round(((retail - cost) / retail) * 100) : null;
                          return (
                            <div className="flex flex-col gap-0.5">
                              <span className="text-xs font-semibold text-gray-500">{cost > 0 ? paraYaz(cost) : '—'}</span>
                              {margin !== null && (
                                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full w-fit ${margin >= 30 ? 'bg-emerald-50 text-emerald-700' : margin >= 15 ? 'bg-amber-50 text-amber-700' : 'bg-red-50 text-red-600'}`}>
                                  %{margin}
                                </span>
                              )}
                            </div>
                          );
                        })()}
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex flex-col gap-1">
                          <span className={cn(
                            'px-2 py-1 rounded-full text-[9px] font-bold uppercase tracking-wider w-fit',
                            item.stockLevel <= item.lowStockThreshold ? 'bg-red-50 text-red-600 border border-red-100' : 'bg-green-50 text-green-600 border border-green-100',
                          )}>
                            {item.stockLevel <= item.lowStockThreshold ? currentT.critical : currentT.normal}
                          </span>
                          {/* Phase 531: stock level progress bar */}
                          {(() => {
                            const stock531 = item.stockLevel ?? 0;
                            const thresh531 = item.lowStockThreshold ?? 5;
                            const max531 = Math.max(stock531, thresh531 * 3, 1);
                            const pct531 = Math.min(100, Math.round((stock531 / max531) * 100));
                            const barColor531 = stock531 === 0 ? 'bg-red-500' : stock531 <= thresh531 ? 'bg-amber-400' : 'bg-emerald-400';
                            return (
                              <div className="flex items-center gap-1.5 mt-0.5">
                                <div className="flex-1 h-1.5 bg-gray-100 rounded-full overflow-hidden max-w-[80px]">
                                  <div className={cn('h-full rounded-full transition-all', barColor531)} style={{ width: `${pct531}%` }} />
                                </div>
                                <span className="text-[9px] text-gray-500 tabular-nums">{stock531}</span>
                              </div>
                            );
                          })()}
                          {/* Phase 66: Last movement date */}
                          {(() => {
                            const lastMov = movements
                              .filter(m => (m as unknown as { productId?: string }).productId === item.id || m.productName === item.name)
                              .sort((a, b) => (zamanMs(b.timestamp) ?? 0) - (zamanMs(a.timestamp) ?? 0))[0];
                            if (!lastMov) return null;
                            const d = zamanDate(lastMov.timestamp);
                            if (!d) return null;
                            const daysAgo = Math.round((Date.now() - d.getTime()) / 86400000);
                            return (
                              <span className="text-[9px] text-gray-400" title={tarihYaz(lastMov.timestamp)}>
                                {daysAgo === 0
                                  ? (currentLanguage === 'tr' ? 'Bugün hareket' : 'Moved today')
                                  : (currentLanguage === 'tr' ? `${daysAgo}g önce` : `${daysAgo}d ago`)}
                              </span>
                            );
                          })()}
                        </div>
                      </td>
                      <td className="px-6 py-4">
                        <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                          {/* Phase 54: Quick Stock Adjustment */}
                          <button
                            onClick={async (e) => { e.stopPropagation(); if ((item.stockLevel ?? 0) <= 0) return; await incrementField('inventory', item.id, 'stockLevel', -1, 0); await addDoc(collection(db, 'inventoryMovements'), { productId: item.id, productName: item.name, sku: item.sku, type: 'out', quantity: 1, note: 'Hızlı düzeltme (-1)', companyId: (item as unknown as { companyId?: string }).companyId ?? null, timestamp: serverTimestamp() }); }}
                            className="p-1.5 rounded-lg hover:bg-red-50 text-gray-300 hover:text-red-500 transition-all font-bold text-xs"
                            title={currentLanguage === 'tr' ? 'Stok azalt' : 'Decrease stock'}
                          >
                            −
                          </button>
                          <button
                            onClick={async (e) => { e.stopPropagation(); await incrementField('inventory', item.id, 'stockLevel', 1, 0); await addDoc(collection(db, 'inventoryMovements'), { productId: item.id, productName: item.name, sku: item.sku, type: 'in', quantity: 1, note: 'Hızlı düzeltme (+1)', companyId: (item as unknown as { companyId?: string }).companyId ?? null, timestamp: serverTimestamp() }); }}
                            className="p-1.5 rounded-lg hover:bg-emerald-50 text-gray-300 hover:text-emerald-600 transition-all font-bold text-xs"
                            title={currentLanguage === 'tr' ? 'Stok artır' : 'Increase stock'}
                          >
                            +
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setSelectedProduct(item); }}
                            className="p-2 rounded-xl hover:bg-blue-50 text-[#86868B] hover:text-blue-600 transition-all"
                            title={oc(currentLanguage).incele}
                          >
                            <Eye className="w-4 h-4" />
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); setEditingProduct(item); setIsAddingProduct(true); }}
                            className="p-2 rounded-xl hover:bg-brand/10 text-[#86868B] hover:text-brand transition-all"
                            title={oc(currentLanguage).duzenle}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          {/* Phase 546: Inline notes quick-edit */}
                          <div className="relative" onClick={e => e.stopPropagation()}>
                            <button
                              onClick={() => {
                                if (p546EditingNoteId === item.id) {
                                  setP546EditingNoteId(null);
                                } else {
                                  setP546EditingNoteId(item.id);
                                  setP546NoteDraft((item as unknown as Record<string, unknown>).notes as string ?? '');
                                }
                              }}
                              className={cn(
                                'p-2 rounded-xl transition-all',
                                (item as unknown as Record<string, unknown>).notes
                                  ? 'text-amber-500 hover:bg-amber-50'
                                  : 'text-gray-300 hover:bg-gray-50 hover:text-gray-500',
                              )}
                              title={currentLanguage === 'tr' ? 'Not ekle / düzenle' : 'Add / edit note'}
                            >
                              <FileText className="w-4 h-4" />
                            </button>
                            {p546EditingNoteId === item.id && (
                              <div className="absolute right-0 top-full mt-1 z-50 bg-white border border-gray-200 rounded-2xl shadow-2xl p-3 w-64">
                                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1.5">
                                  {currentLanguage === 'tr' ? 'Ürün Notu' : 'Product Note'}
                                </p>
                                <textarea
                                  autoFocus
                                  value={p546NoteDraft}
                                  onChange={e => setP546NoteDraft(e.target.value)}
                                  rows={3}
                                  className="w-full bg-gray-50 border border-gray-100 rounded-xl px-3 py-2 text-xs outline-none focus:border-brand focus:ring-2 focus:ring-brand/10 resize-none"
                                  placeholder={currentLanguage === 'tr' ? 'Ürün hakkında not girin...' : 'Enter a note about this product...'}
                                />
                                <div className="flex gap-2 mt-2">
                                  <button
                                    onClick={async () => {
                                      try {
                                        await updateDoc(doc(db, 'inventory', item.id), { notes: p546NoteDraft });
                                        setAutoReorderResult(currentLanguage === 'tr' ? 'Not kaydedildi ✓' : 'Note saved ✓');
                                        setTimeout(() => setAutoReorderResult(null), 2500);
                                      } catch { /* noop */ }
                                      setP546EditingNoteId(null);
                                    }}
                                    className="flex-1 py-1.5 text-xs font-bold bg-brand text-white rounded-xl hover:bg-brand/90 transition-colors"
                                  >
                                    {oc(currentLanguage).kaydet}
                                  </button>
                                  <button
                                    onClick={() => setP546EditingNoteId(null)}
                                    className="px-3 py-1.5 text-xs font-bold text-gray-500 bg-gray-100 rounded-xl hover:bg-gray-200 transition-colors"
                                  >
                                    {oc(currentLanguage).iptal}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          <button
                            onClick={(e) => { e.stopPropagation(); void handleDeleteProduct(item); }}
                            className="p-2 rounded-xl hover:bg-red-50 text-[#86868B] hover:text-red-500 transition-all"
                            title={currentT.delete}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {invPaginationControls}
          </div>

          {/* Mobile Card View */}
          <div className="md:hidden space-y-4">
            {pagedInventory.map((item) => (
              <div key={item.id} className="apple-card p-4 space-y-4" onClick={() => setSelectedProduct(item)}>
                <div className="flex justify-between items-start">
                  <div>
                    <p className="text-sm font-bold">{item.name}</p>
                    <p className="text-xs text-[#86868B]">{item.sku}</p>
                  </div>
                  <span className={cn(
                    'px-2 py-1 rounded-full text-[10px] font-bold uppercase',
                    item.stockLevel <= item.lowStockThreshold ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600',
                  )}>
                    {item.stockLevel <= item.lowStockThreshold ? currentT.critical : currentT.normal}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-4 pt-4 border-t border-gray-100">
                  <div>
                    <p className="text-[10px] font-bold text-[#86868B] uppercase">{currentT.stock}</p>
                    {/* Phase 39: Mobile stock gauge */}
                    <p className="text-sm font-bold tabular-nums">
                      {(item.stockLevel ?? 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                      <span className="text-[10px] text-gray-400 font-medium uppercase ml-1">
                        {(item as unknown as { unit?: string }).unit || 'ADET'}
                      </span>
                    </p>
                    <div className="w-full h-1.5 bg-gray-100 rounded-full mt-1 overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${(item.stockLevel ?? 0) === 0 ? 'bg-red-500' : (item.stockLevel ?? 0) <= (item.lowStockThreshold ?? 5) ? 'bg-amber-400' : 'bg-emerald-400'}`}
                        style={{ width: `${Math.min(((item.stockLevel ?? 0) / Math.max((item.lowStockThreshold ?? 5) * 4, 1)) * 100, 100)}%` }} />
                    </div>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[#86868B] uppercase">{currentT.price}</p>
                    <p className="text-sm font-bold">{paraYaz((item as unknown as { price?: number }).price ?? (item.prices as PriceTier | undefined)?.['Retail'])}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[#86868B] uppercase">{currentT.category}</p>
                    <p className="text-xs font-medium">{item.category || currentT.unspecified}</p>
                  </div>
                  <div>
                    <p className="text-[10px] font-bold text-[#86868B] uppercase">{currentT.warehouse}</p>
                    <p className="text-xs font-medium" title={depoEtiketiTam(item)}>{depoEtiketi(item)}</p>
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2 pt-4 border-t border-gray-100">
                  <button
                    onClick={(e) => { e.stopPropagation(); setSelectedProduct(item); }}
                    className="p-2 rounded-xl bg-blue-50 text-blue-600"
                  >
                    <Eye className="w-4 h-4" />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); setEditingProduct(item); setIsAddingProduct(true); }}
                    className="p-2 rounded-xl bg-brand/10 text-brand"
                  >
                    <Edit2 className="w-4 h-4" />
                  </button>
                  <button
                    onClick={(e) => { e.stopPropagation(); void handleDeleteProduct(item); }}
                    className="p-2 rounded-xl bg-red-50 text-red-500"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
            {invPaginationControls}
          </div>
        </div>

        <div className="xl:col-span-1">
          <div className="apple-card p-6 border border-gray-100 shadow-sm sticky top-24">
            <div className="flex items-center justify-between mb-6">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <RefreshCw className="w-5 h-5 text-brand" /> {currentT.movements}
              </h3>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => setIsStockMovementModalOpen(true)}
                  className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
                  title={currentLanguage === 'tr' ? 'Numune/Fire kaydı ekle' : 'Add sample/waste entry'}
                >
                  <Plus className="w-4 h-4" />
                </button>
                {movements.length > 0 && (
                  <button
                    onClick={() => exportStockMovementsCSV(movements as unknown as StockMovementRow[], currentLanguage)}
                    className="p-1.5 rounded-lg hover:bg-gray-100 text-gray-400 hover:text-gray-600 transition-colors"
                    title={currentLanguage === 'tr' ? 'CSV olarak indir' : 'Download CSV'}
                  >
                    <Download className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
            <div className="space-y-4">
              {movements.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="w-12 h-12 bg-gray-50 rounded-full flex items-center justify-center mx-auto mb-3">
                    <History className="w-6 h-6 text-gray-300" />
                  </div>
                  <p className="text-sm text-gray-400 font-medium">{currentLanguage === 'tr' ? 'Kayıt bulunamadı' : 'No movements found'}</p>
                </div>
              ) : (
                <div className="divide-y divide-gray-50">
                  {movements.map((mov) => {
                    // Harekete tıklayınca ürün detayını aç (no-op'tı — 2026-08-02).
                    // productId (normalize) veya SKU ile envanterdeki ürünü bul.
                    const movProd = inventory.find(p => p.id === (mov as unknown as { productId?: string }).productId || (!!(mov as unknown as { sku?: string }).sku && p.sku === (mov as unknown as { sku?: string }).sku));
                    const movD = zamanDate(mov.timestamp);
                    return (
                    <div key={mov.id}
                      onClick={() => { if (movProd) setSelectedProduct(movProd); }}
                      className={cn('py-3 first:pt-0 last:pb-0 rounded-lg -mx-1 px-1 transition-colors', movProd ? 'cursor-pointer hover:bg-gray-50' : '')}
                      title={movProd ? (currentLanguage === 'tr' ? 'Ürün detayını gör' : 'View product detail') : undefined}>
                      <div className="flex items-center justify-between mb-1">
                        <span className={cn(
                          'text-[10px] font-bold uppercase px-1.5 py-0.5 rounded',
                          mov.type === 'in' ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600',
                        )}>
                          {mov.type === 'in' ? (oc(currentLanguage).giris) : (oc(currentLanguage).cikis)}
                        </span>
                        <span className="text-[10px] text-gray-400 font-medium">
                          {movD ? format(movD, 'HH:mm') : ''}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-1" onClick={e => e.stopPropagation()}>
                        <p className="text-xs font-bold text-gray-900 truncate">{mov.productName}</p>
                        <MikroPushButton
                          compact
                          method="DahiliStokHareketKaydetV2"
                          entityType="inventoryMovement"
                          entityId={mov.id}
                          buildPayload={() => {
                            const sku = (mov as unknown as { sku?: string }).sku;
                            if (!sku) return null;
                            return stokHareketPayload({
                              sku,
                              quantity: Number(mov.quantity),   // NaN/0 → stokHareketPayload throw eder; eskiden `|| 0` ile 0 adet gidiyordu
                              type: mov.type,
                            });
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between mt-1">
                        <span className="text-[10px] text-gray-500">
                          {movD ? format(movD, 'dd MMM yyyy', { locale: currentLanguage === 'tr' ? trLocale : undefined }) : ''}
                        </span>
                        <span className={cn(
                          'text-xs font-bold',
                          mov.type === 'in' ? 'text-green-600' : 'text-red-600',
                        )}>
                          {mov.type === 'in' ? '+' : '-'}{mov.quantity}
                        </span>
                      </div>
                    </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ── Mikro Senkron Sayım Farkları ── */}
      {stockDiscrepancies.length > 0 && (
        <div className="rounded-2xl border border-amber-200 bg-amber-50 overflow-hidden">
          <div className="px-4 py-3 flex items-center gap-2 border-b border-amber-200">
            <AlertTriangle className="w-4 h-4 text-amber-600" />
            <span className="text-xs font-bold text-amber-800">
              {currentLanguage === 'tr'
                ? `${stockDiscrepancies.length} üründe Mikro senkron sayım farkı tespit edildi`
                : `${stockDiscrepancies.length} products have a Mikro sync count discrepancy`}
            </span>
          </div>
          <div className="divide-y divide-amber-100 max-h-64 overflow-y-auto">
            {stockDiscrepancies.map(d => (
              <div key={d.id} className="px-4 py-2.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-gray-800 truncate">{d.productName} <span className="text-gray-400 font-normal">({d.sku})</span></p>
                  <p className="text-[11px] text-amber-700">
                    {currentLanguage === 'tr' ? 'Bizde' : 'Ours'}: {d.ourQty} → {currentLanguage === 'tr' ? 'Mikro' : 'Mikro'}: {d.mikroQty}
                    {' '}({d.diff > 0 ? '+' : ''}{d.diff})
                  </p>
                </div>
                <button
                  disabled={discrepancyResolving === d.id}
                  onClick={() => void handleResolveDiscrepancy(d.id)}
                  className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-white text-amber-700 border border-amber-300 hover:bg-amber-100 transition-colors disabled:opacity-40 flex-shrink-0"
                >
                  {currentLanguage === 'tr' ? 'İncelendi' : 'Reviewed'}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Konsinye Takibi ── */}
      {(() => {
        const active = consignments.filter(c => c.status === 'active');
        return (
          <div className="apple-card p-6 border border-gray-100 shadow-sm">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-bold flex items-center gap-2">
                <Package className="w-5 h-5 text-brand" />
                {currentLanguage === 'tr' ? 'Konsinye Çıkış Takibi (Bayi/Müşteride)' : 'Outbound Consignment (at Dealer/Customer)'}
                {active.length > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700">{active.length}</span>
                )}
              </h3>
              <button
                onClick={() => setIsConsignmentModalOpen(true)}
                className="apple-button-secondary flex items-center gap-1.5 text-xs px-3 py-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                {oc(currentLanguage).konsinye_gonder}
              </button>
            </div>
            {active.length === 0 ? (
              <p className="text-sm text-gray-400 py-4 text-center">
                {currentLanguage === 'tr' ? 'Aktif konsinye kaydı yok.' : 'No active consignments.'}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-[10px] font-bold text-[#86868B] uppercase border-b border-gray-100">
                      <th className="pb-2 pr-4">{oc(currentLanguage).urun}</th>
                      <th className="pb-2 pr-4">{currentLanguage === 'tr' ? 'Alıcı' : 'Recipient'}</th>
                      <th className="pb-2 pr-4 text-right">{currentLanguage === 'tr' ? 'Gönderilen' : 'Sent'}</th>
                      <th className="pb-2 pr-4 text-right">{currentLanguage === 'tr' ? 'Satılan' : 'Sold'}</th>
                      <th className="pb-2 pr-4 text-right">{currentLanguage === 'tr' ? 'Kalan' : 'Outstanding'}</th>
                      <th className="pb-2 text-right">{oc(currentLanguage).islem}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-50">
                    {active.map(c => {
                      const outstanding = c.quantitySent - c.quantitySold - c.quantityReturned;
                      const loading = consignActionLoading === c.id;
                      return (
                        <tr key={c.id}>
                          <td className="py-2.5 pr-4 font-medium">{c.productName}</td>
                          <td className="py-2.5 pr-4 text-gray-500">{c.recipientName}</td>
                          <td className="py-2.5 pr-4 text-right tabular-nums">{c.quantitySent}</td>
                          <td className="py-2.5 pr-4 text-right tabular-nums text-emerald-600">{c.quantitySold}</td>
                          <td className="py-2.5 pr-4 text-right tabular-nums font-bold">{outstanding}</td>
                          <td className="py-2.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                disabled={loading}
                                onClick={() => {
                                  const input = window.prompt(currentLanguage === 'tr' ? `Satılan adet (max ${outstanding}):` : `Units sold (max ${outstanding}):`, '1');
                                  const qty = Math.floor(Number(input) || 0);
                                  if (qty > 0) void handleConsignmentSold(c, qty);
                                }}
                                className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 hover:bg-emerald-100 transition-colors disabled:opacity-40"
                              >
                                {currentLanguage === 'tr' ? 'Satıldı' : 'Sold'}
                              </button>
                              <button
                                disabled={loading}
                                onClick={() => void handleConsignmentReturn(c)}
                                className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors disabled:opacity-40"
                              >
                                {currentLanguage === 'tr' ? 'İade Al' : 'Return'}
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        );
      })()}

      {isConsignmentModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setIsConsignmentModalOpen(false)}>
          <div className="apple-card w-full max-w-md p-6 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold">{oc(currentLanguage).konsinye_gonder}</h3>
              <button onClick={() => setIsConsignmentModalOpen(false)} className="p-1.5 rounded-full hover:bg-gray-100 text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{oc(currentLanguage).urun}</label>
                <select value={consignProductId} onChange={e => setConsignProductId(e.target.value)} className="apple-input w-full">
                  <option value="">{oc(currentLanguage).seciniz}</option>
                  {inventory.map(item => (
                    <option key={item.id} value={item.id}>{item.name} ({item.sku}) — {oc(currentLanguage).stok_2}: {item.stockLevel ?? 0}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{currentLanguage === 'tr' ? 'Alıcı (bayi/müşteri)' : 'Recipient (dealer/customer)'}</label>
                <input type="text" value={consignRecipient} onChange={e => setConsignRecipient(e.target.value)} className="apple-input w-full" placeholder={currentLanguage === 'tr' ? 'Örn: ABC Bayi' : 'e.g. ABC Dealer'} />
              </div>
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{currentLanguage === 'tr' ? 'Miktar' : 'Quantity'}</label>
                <input type="number" min={1} value={consignQuantity} onChange={e => setConsignQuantity(e.target.value)} className="apple-input w-full" />
              </div>
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{oc(currentLanguage).not_opsiyonel}</label>
                <input type="text" value={consignNotes} onChange={e => setConsignNotes(e.target.value)} className="apple-input w-full" />
              </div>
              <p className="text-[11px] text-gray-400">
                {currentLanguage === 'tr'
                  ? 'Ürün mülkiyeti bizde kalır; stoktan düşülür ama satış olarak sayılmaz. Satıldığında veya iade edildiğinde bu ekrandan kapatın.'
                  : 'Ownership stays with us; deducted from stock but not counted as a sale. Close it out here once sold or returned.'}
              </p>
              <button
                onClick={() => void handleSendConsignment()}
                disabled={!consignProductId || !consignRecipient.trim() || consignSaving}
                className="apple-button-primary w-full disabled:opacity-40"
              >
                {consignSaving ? '…' : (oc(currentLanguage).gonder)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Düşük stok uyarıları & akıllı sipariş önerileri (tablonun altına alındı) ── */}
      {/* ── Phase 31: Low-Stock Watchlist Panel ── */}
      {(() => {
        const critical = inventory.filter(i => (i.stockLevel ?? 0) === 0);
        const warning = inventory.filter(i => (i.stockLevel ?? 0) > 0 && (i.stockLevel ?? 0) <= (i.lowStockThreshold ?? 5));
        if (critical.length === 0 && warning.length === 0) return null;
        return (
          <div className="rounded-2xl border overflow-hidden" style={{ borderColor: critical.length > 0 ? '#fca5a5' : '#fde68a' }}>
            <div className={`px-4 py-3 flex items-center justify-between ${critical.length > 0 ? 'bg-red-50' : 'bg-amber-50'}`}>
              <div className="flex items-center gap-2">
                <AlertTriangle className={`w-4 h-4 ${critical.length > 0 ? 'text-red-500' : 'text-amber-500'}`} />
                <span className={`text-xs font-bold ${critical.length > 0 ? 'text-red-700' : 'text-amber-700'}`}>
                  {currentLanguage === 'tr'
                    ? `${critical.length > 0 ? `${critical.length} kritik (0 stok)` : ''}${critical.length > 0 && warning.length > 0 ? ', ' : ''}${warning.length > 0 ? `${warning.length} uyarı (düşük stok)` : ''}`
                    : `${critical.length > 0 ? `${critical.length} critical (out of stock)` : ''}${critical.length > 0 && warning.length > 0 ? ', ' : ''}${warning.length > 0 ? `${warning.length} low stock warning` : ''}`}
                </span>
              </div>
              {otomatikSasAcabilir && (
              <button onClick={() => void handleAutoReorder()} disabled={autoReorderLoading}
                className={`text-[10px] font-bold px-3 py-1 rounded-full transition-colors ${critical.length > 0 ? 'bg-red-100 text-red-700 hover:bg-red-200' : 'bg-amber-100 text-amber-700 hover:bg-amber-200'}`}>
                {autoReorderLoading ? '…' : (currentLanguage === 'tr' ? '⚡ Otomatik SAS' : '⚡ Auto-Reorder')}
              </button>
              )}
            </div>
            <div className="bg-white divide-y divide-gray-50 max-h-48 overflow-y-auto">
              {[...critical, ...warning].slice(0, 10).map(item => {
                const pct = item.lowStockThreshold > 0 ? Math.min((item.stockLevel ?? 0) / item.lowStockThreshold, 1) : 0;
                const isCrit = (item.stockLevel ?? 0) === 0;
                return (
                  <div key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                    <div className="flex-1 min-w-0">
                      <p className="text-xs font-semibold text-gray-800 truncate">{item.name}</p>
                      <p className="text-[10px] text-gray-400">{item.sku}</p>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                      <div className="w-20 h-1.5 bg-gray-100 rounded-full overflow-hidden">
                        <div className={`h-full rounded-full transition-all ${isCrit ? 'bg-red-500' : 'bg-amber-400'}`} style={{ width: `${pct * 100}%` }} />
                      </div>
                      <span className={`text-[10px] font-bold w-10 text-right ${isCrit ? 'text-red-600' : 'text-amber-600'}`}>
                        {item.stockLevel ?? 0}/{item.lowStockThreshold ?? 5}
                      </span>
                      {onQuickPO && (
                        <button
                          onClick={() => onQuickPO({ name: item.name, sku: item.sku })}
                          title={currentLanguage === 'tr' ? 'Satın Alma Talebi Oluştur' : 'Create Purchase Order'}
                          className={`text-[9px] font-bold px-2 py-1 rounded-full transition-colors flex items-center gap-0.5 ${isCrit ? 'bg-red-100 text-red-700 hover:bg-red-200' : 'bg-amber-100 text-amber-700 hover:bg-amber-200'}`}>
                          <ShoppingCart className="w-3 h-3" />
                          {currentLanguage === 'tr' ? 'SAS' : 'PO'}
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* ── Phase 107: Smart Reorder Suggestions ── */}
      {movements.length > 0 && (() => {
        const now107 = Date.now();
        const MS_30D = 30 * 24 * 60 * 60 * 1000;
        const consMap: Record<string, number> = {};
        for (const m of movements) {
          if (m.type !== 'out') continue;
          const ts = zamanMs(m.timestamp);
          if (ts === null || now107 - ts > MS_30D) continue;
          const key = (m as unknown as { productId?: string }).productId || m.productName;
          consMap[key] = (consMap[key] || 0) + m.quantity;
        }
        type Suggestion = { item: InventoryItem; monthlyOut: number; suggested: number };
        const suggestions: Suggestion[] = [];
        for (const item of inventory) {
          const key = item.id || item.name;
          const monthlyOut = consMap[key] ?? consMap[item.name] ?? 0;
          if (monthlyOut === 0) continue;
          const isLow = (item.stockLevel ?? 0) <= (item.lowStockThreshold ?? 5);
          if (!isLow) continue;
          const suggested = Math.max(Math.ceil(monthlyOut * 2), (item.lowStockThreshold ?? 5) - (item.stockLevel ?? 0));
          suggestions.push({ item, monthlyOut, suggested });
        }
        suggestions.sort((a, b) => b.suggested - a.suggested);
        if (suggestions.length === 0) return null;
        return (
          <div className="rounded-2xl border border-violet-100 bg-violet-50/40 overflow-hidden">
            <div className="px-4 py-3 flex items-center gap-2 bg-violet-50 border-b border-violet-100">
              <span className="text-[11px]">🧠</span>
              <span className="text-xs font-bold text-violet-700">
                {currentLanguage === 'tr' ? 'Akıllı Sipariş Önerileri' : 'Smart Reorder Suggestions'}
              </span>
              <span className="ml-auto text-[10px] text-violet-500">
                {currentLanguage === 'tr' ? 'Son 30 gün tüketimine göre' : 'Based on last 30-day usage'}
              </span>
            </div>
            <div className="divide-y divide-violet-100/60 max-h-44 overflow-y-auto">
              {suggestions.slice(0, 8).map(({ item, monthlyOut, suggested }) => (
                <div key={item.id} className="flex items-center gap-3 px-4 py-2.5 bg-white/50">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-gray-800 truncate">{item.name}</p>
                    <p className="text-[10px] text-gray-400">
                      {currentLanguage === 'tr'
                        ? `Aylık tüketim: ${monthlyOut} adet · Stok: ${item.stockLevel ?? 0}`
                        : `Monthly usage: ${monthlyOut} units · Stock: ${item.stockLevel ?? 0}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <div className="text-right">
                      <p className="text-[10px] text-violet-500 font-bold uppercase">
                        {currentLanguage === 'tr' ? 'Önerilen sipariş' : 'Suggested order'}
                      </p>
                      <p className="text-sm font-black text-violet-700">{suggested} {oc(currentLanguage).adet}</p>
                    </div>
                    {onQuickPO && (
                      <button
                        onClick={() => onQuickPO({ name: item.name, sku: item.sku })}
                        title={currentLanguage === 'tr' ? 'Satın Alma Talebi Oluştur' : 'Create PO'}
                        className="text-[9px] font-bold px-2 py-1 rounded-full bg-violet-100 text-violet-700 hover:bg-violet-200 transition-colors flex items-center gap-0.5">
                        <ShoppingCart className="w-3 h-3" />
                        SAS
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      })()}

      {isStockMovementModalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4" onClick={() => setIsStockMovementModalOpen(false)}>
          <div className="apple-card w-full max-w-md p-6 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-bold">{currentLanguage === 'tr' ? 'Stok Hareketi Ekle' : 'Add Stock Entry'}</h3>
              <button onClick={() => setIsStockMovementModalOpen(false)} className="p-1.5 rounded-full hover:bg-gray-100 text-gray-400">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-4">
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{oc(currentLanguage).urun}</label>
                <select
                  value={movementProductId}
                  onChange={e => setMovementProductId(e.target.value)}
                  className="apple-input w-full"
                >
                  <option value="">{oc(currentLanguage).seciniz}</option>
                  {inventory.map(item => (
                    <option key={item.id} value={item.id}>{item.name} ({item.sku}) — {oc(currentLanguage).stok_2}: {item.stockLevel ?? 0}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{oc(currentLanguage).sebep}</label>
                <div className="flex gap-2">
                  {(['numune_promosyon', 'fire_hasar'] as const).map(cat => (
                    <button
                      key={cat}
                      onClick={() => setMovementCategory(cat)}
                      className={cn(
                        'flex-1 text-xs font-bold px-3 py-2 rounded-xl transition-colors',
                        movementCategory === cat ? 'bg-brand text-white' : 'bg-gray-50 text-gray-500 hover:bg-gray-100',
                      )}
                    >
                      {stockMovementLabels[cat]}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{currentLanguage === 'tr' ? 'Miktar' : 'Quantity'}</label>
                <input
                  type="number"
                  min={1}
                  value={movementQuantity}
                  onChange={e => setMovementQuantity(e.target.value)}
                  className="apple-input w-full"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-[#86868B] uppercase mb-1.5 block">{oc(currentLanguage).not_opsiyonel}</label>
                <input
                  type="text"
                  value={movementNote}
                  onChange={e => setMovementNote(e.target.value)}
                  placeholder={currentLanguage === 'tr' ? 'Örn: fuar numunesi, kırık ürün...' : 'e.g. trade show sample, broken unit...'}
                  className="apple-input w-full"
                />
              </div>
              <p className="text-[11px] text-gray-400">
                {currentLanguage === 'tr'
                  ? 'Bu hareket stoktan düşülür ve Mikro senkronundan bağımsız, sadece satış/gelir raporlarından ayrı olarak izlenir.'
                  : 'This deducts from stock and is tracked separately from sales/revenue reporting, independent of Mikro sync.'}
              </p>
              <button
                onClick={() => void handleSaveStockMovement()}
                disabled={!movementProductId || movementSaving}
                className="apple-button-primary w-full disabled:opacity-40"
              >
                {movementSaving ? '…' : (oc(currentLanguage).kaydet)}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default InventoryView;
