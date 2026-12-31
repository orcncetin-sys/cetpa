/**
 * CariEkstrePanel.tsx — Cari Ekstre + Vade Analizi (AR Aging)
 *
 * Pure Firebase query — no Mikro needed.
 * Shows: current/30/60/90/90+ day aging buckets + row-level detail
 * per customer or across all customers.
 *
 * Usage:
 *   <CariEkstrePanel currentLanguage="tr" />                   ← all customers
 *   <CariEkstrePanel currentLanguage="tr" leadId={lead.id} />  ← one customer
 */

import { useState, useEffect } from 'react';
import {
  collection, query, where, onSnapshot,
} from '../lib/dbClient';
import { db } from '../firebase';
import { authFetch } from '../services/authFetch';
import { paraYaz } from '../utils/currency';
import { bilinenSayi } from '../utils/para';
import { baslikMatrahi } from '../lib/faturaMatrahi';
import { faturaEvrakiMi, faturaTuruEvraktan } from '../lib/faturaEvrakKosulu';
import { belgeNoOku } from '../hooks/useMikroFaturalar';
import { tarihYaz, zamanDate } from '../utils/zaman';
import { sutunSirala } from '../utils/eksikAlan';
import { FileText, AlertTriangle, CheckCircle2, Clock, TrendingUp, Download } from 'lucide-react';
import { type Order } from '../types';
import MikroFaturaDetay, { type MikroFaturaDetayVerisi } from './MikroFaturaDetay';
import { hareketTipiEtiket } from '../utils/muhasebe/hareketTipi';
import { odemeleriDagit } from '../utils/muhasebe/faturaOdemeDurumu';
import { useAppStore } from '../store/appStore';
import { isAllowed, rolMu } from '../lib/rbac';
import { tahsilatMakbuzuMetni } from '../i18n/tahsilatMakbuzu';
import { makbuzIndir, type Makbuz } from '../services/makbuzIstemcisi';

export { hareketTipiEtiket };

// ── Types ─────────────────────────────────────────────────────────────────────

interface AgingBuckets {
  current: number; // 0-30 days
  d30: number;     // 31-60
  d60: number;     // 61-90
  d90: number;     // 91-120
  over90: number;  // 120+
}

interface AgingRow {
  id: string;
  /** İlk sütunun ana metni (sıralama anahtarı da bu): sipariş kipinde müşteri adı, Mikro kipinde belge / evrak numarası. */
  customerName: string;
  /** Yalnız Mikro kipi: ana metnin altındaki ikinci satır (yoksa boş metin). */
  aciklama?: string;
  /** Yalnız Mikro kipi: ilk hücrenin ipucu (kesilmemiş tam metin). */
  ipucu?: string;
  amount: number;
  ageD: number;
  status: string;
  createdAt: string;
  leadId?: string;
  raw?: Record<string, unknown>; // raw document data
}

/** Mikro kipinde ödeme düşümünün sonucu (şartname «Cari Ekstre» KT1). */
interface OdemeSonucu {
  /** Listedeki en az bir satır hesaba katılamadı: açık toplam bilinmiyor. */
  hesaplanamadi: boolean;
  /** Satır `id` → açık kuruş. Hesaplanamayan caride BOŞ: açığı bilinmeyen satır 0 sayılmaz. */
  acik: ReadonlyMap<string, number>;
}

const ODEME_YOK: OdemeSonucu = { hesaplanamadi: false, acik: new Map() };

// ── Helpers ───────────────────────────────────────────────────────────────────

function ageLabel(ageD: number): string {
  if (ageD <= 30)  return '0–30';
  if (ageD <= 60)  return '31–60';
  if (ageD <= 90)  return '61–90';
  if (ageD <= 120) return '91–120';
  return '120+';
}

function ageColor(ageD: number): string {
  if (ageD <= 30)  return 'bg-green-100 text-green-700';
  if (ageD <= 60)  return 'bg-yellow-100 text-yellow-700';
  if (ageD <= 90)  return 'bg-orange-100 text-orange-700';
  return 'bg-red-100 text-red-600';
}

function fmt(n: number): string {
  return paraYaz(n);
}

/** Cari hareketin evrak numarası (tek kaynak: tablo ve Fatura Detayı): seri kırpılır, boş / null parça atılır (sıra 0 atılmaz). */
function evrakNumarasi(x: Record<string, unknown>): string {
  return [String(x.cha_evrakno_seri ?? '').trim(), x.cha_evrakno_sira].filter(v => v !== '' && v != null).join('-');
}

// ── Bucket bar ────────────────────────────────────────────────────────────────

function BucketBar({ buckets, lang }: { buckets: AgingBuckets; lang: string }) {
  const t = lang === 'tr';
  const total = Object.values(buckets).reduce((s, v) => s + v, 0) || 1;
  const items = [
    { label: t ? '0–30 Gün' : '0–30 Days',   value: buckets.current, color: 'bg-green-400' },
    { label: t ? '31–60 Gün' : '31–60 Days',  value: buckets.d30,     color: 'bg-yellow-400' },
    { label: t ? '61–90 Gün' : '61–90 Days',  value: buckets.d60,     color: 'bg-orange-400' },
    { label: t ? '91–120 Gün' : '91–120 Days', value: buckets.d90,    color: 'bg-red-400' },
    { label: t ? '120+ Gün' : '120+ Days',    value: buckets.over90,  color: 'bg-red-700' },
  ];
  return (
    <div className="space-y-3">
      {/* Stacked bar */}
      <div className="flex h-4 rounded-full overflow-hidden w-full gap-px">
        {items.map((b, i) => {
          const pct = (b.value / total) * 100;
          if (pct < 0.5) return null;
          return <div key={i} className={`${b.color} transition-all`} style={{ width: `${pct}%` }} title={`${b.label}: ${fmt(b.value)}`} />;
        })}
      </div>
      {/* Legend */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {items.map((b, i) => (
          <div key={i} className="flex items-center gap-2">
            <div className={`w-3 h-3 rounded-sm flex-shrink-0 ${b.color}`} />
            <div>
              <div className="text-[10px] text-gray-500">{b.label}</div>
              <div className="text-xs font-bold text-gray-800">{fmt(b.value)}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────

interface CariEkstrePanelProps {
  currentLanguage?: string;
  leadId?: string;       // if set: show only this customer's data (Cetpa orders modu)
  customerName?: string; // display name for the header
  /** Mikro cari kodu — verilirse ekstre mikroFaturalar'dan (gerçek fatura hareketleri) gelir. */
  cariKod?: string;
  /** cariBalances'tan gelen güncel bakiye — mikroFaturalar tahsilatı içermez, bakiye ayrı gelir. */
  balance?: number;
  /** Sadece GLOBAL modda (leadId/cariKod yokken) kullanılır: tüm carilerin net
   *  pozitif bakiyesi (cariBalanceToplam.ar) — "Toplam Alacak"a additive eklenir.
   *  Bu ekran eskiden salt native orders'tı (bkz. dosya başı yorumu), gerçek iş
   *  hacminin çoğu Mikro'dan geldiğinden hep ₺0'a yakın görünüyordu (2026-08-17
   *  bildirimi). Vade kovaları hâlâ yalnız native orders'tan — Mikro'da vade
   *  tarihi yok, sahte kesinlik üretmemek için oraya karışmıyor. */
  mikroArTotal?: number;
}

export default function CariEkstrePanel({
  currentLanguage = 'tr',
  leadId,
  customerName,
  cariKod,
  balance,
  mikroArTotal,
}: CariEkstrePanelProps) {
  const t = currentLanguage === 'tr';

  const [rows, setRows]       = useState<AgingRow[]>([]);
  const [buckets, setBuckets] = useState<AgingBuckets>({ current: 0, d30: 0, d60: 0, d90: 0, over90: 0 });
  const [loading, setLoading] = useState(true);
  /** Mikro ekstresi yüklenemedi (uç `success: false` ya da ağ hatası): dolu metin = sunucu iletisi ya da genel ileti.
   *  Eskiden sessizdi: boş tablo + ₺0 toplamlar «hareket yok» gibi okunuyordu. */
  const [hata, setHata] = useState<string | null>(null);
  /** «Yeniden dene» her basışta artar; yükleme etkisi baştan çalışır. */
  const [deneme, setDeneme] = useState(0);
  // Gerçek zamanlı hareketlerden hesaplanan bakiye — leads.balance gibi Mikro'yla
  // hiç senkronlanmayan/stale bir prop'a güvenmek yerine (2026-08-13 bildirimi:
  // Müşteri Adayı ekranında Bakiye hep ₺0,00 görünüyordu, oysa aynı cari Cariler
  // sayfasında doğru bakiyeyi gösteriyordu — kaynak farkı: Cariler'de canlı Mikro
  // senkronlu customer.balance kullanılıyor, lead.balance ise hiç güncellenmiyor).
  // Formül doğrulanmış (2026-07-30): eksi = Cetpa borçlu. SUM(cha_tip=0 ? +meblag : -meblag).
  const [computedBalance, setComputedBalance] = useState<number | null>(null);
  /** Yaşlandırmanın yönü: 'ar' = cari bize borçlu (alacağımız yaşlanıyor),
   *  'ap' = biz cariye borçluyuz (borcumuz yaşlanıyor). Net bakiyeden türer. */
  const [agingYonu, setAgingYonu] = useState<'ar' | 'ap'>('ar');
  const [odeme, setOdeme] = useState<OdemeSonucu>(ODEME_YOK);
  const [filter, setFilter]   = useState<'all' | 'overdue'>('all');
  const [sortCol, setSortCol] = useState<'ageD' | 'amount' | 'customerName'>('ageD');
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [selectedInvoice, setSelectedInvoice] = useState<MikroFaturaDetayVerisi | null>(null);

  const mikroModu = !!cariKod;

  // ── Tahsilat makbuzları (şartname «Tahsilat makbuzu» MK14): yalnız Mikro kipinde ve okuma yetkisiyle dinlenir ──
  const rol = useAppStore(s => s.userRole);
  const makbuzOkur = mikroModu && isAllowed(rolMu(rol) ? rol : null, 'tahsilatMakbuzlari', 'read');
  const [makbuzlar, setMakbuzlar] = useState<Makbuz[]>([]);
  const [makbuzHatasi, setMakbuzHatasi] = useState<string | null>(null);
  useEffect(() => {
    if (!makbuzOkur) return;
    return onSnapshot(
      collection(db, 'tahsilatMakbuzlari'),
      snap => setMakbuzlar(snap.docs.map(d => ({ ...(d.data() as unknown as Omit<Makbuz, 'id'>), id: d.id }))),
      () => setMakbuzlar([]),
    );
  }, [makbuzOkur]);

  // ── MİKRO MODU: cari'nin TÜM hesap hareketleri (mikroCariHareketler) ─────────
  // Eskiden mikroFaturalar okunuyordu — o YALNIZ faturaları tutar. Fatura-olmayan
  // hareketi olan cariler (7 MEHMET: sadece masraf; A BALIK) burada BOŞ görünüyordu.
  // Artık mikroCariHareketler okunur (fatura + masraf + dekont + tahsilat + virman;
  // /api/mikro/import/cari-hareket doldurur). Her hareket bir ekstre satırı:
  // tarih + evrak no + tip (Fatura/Masraf/Dekont…) + borç/alacak + tutar.
  //
  // onSnapshot(where(...)) DEĞİL, tek seferlik GET /api/mikro/cari-hareket/:cariKod —
  // dbClient shim'de where() istemcide filtreleniyor (TÜM koleksiyon indirilip
  // tarayıcıda süzülüyor), mikroCariHareketler şirket-geneli olduğundan tek cari
  // ekstresi için ŞİRKETİN TÜM cari hareket geçmişi indiriliyordu — "çok yavaş"
  // şikayetinin sebebi (2026-08-13). Yeni uç filtreyi sunucuda yapıp yalnız
  // eşleşen satırları döner. Bedeli: modal açıkken canlı güncelleme kayboldu
  // (kısa süreli detay ekranı için kabul edilebilir).
  useEffect(() => {
    if (!mikroModu) return;
    let iptal = false;
    setLoading(true);
    setHata(null);
    setOdeme(ODEME_YOK);
    /** İstek hiç yanıtlanmadı ya da öndeki katman 502 / 503 / 504 sayfası döndü (sunucu yeniden başlıyor olabilir). */
    let ulasilamadi = false;
    const yuklenemedi = (sunucuIletisi?: unknown) => {
      setOdeme(ODEME_YOK);
      const ileti = typeof sunucuIletisi === 'string' ? sunucuIletisi.trim() : '';
      const genel = t ? 'Ekstre yüklenemedi' : 'Statement could not be loaded';
      setHata(ulasilamadi
        ? (t ? 'Sunucuya ulaşılamadı. Birazdan yeniden deneyin.' : 'Could not reach the server. Please try again shortly.')
        : ileti ? `${genel}: ${ileti}` : genel);
      setLoading(false);
    };
    authFetch(`/api/mikro/cari-hareket/${encodeURIComponent(cariKod!)}`)
      .then(async r => {
        try {
          return await r.json();
        } catch (e) {
          ulasilamadi = [502, 503, 504].includes(r.status);
          throw e;
        }
      }, (e: unknown) => { ulasilamadi = true; throw e; })
      .then((json: { success: boolean; error?: unknown; satirlar?: Record<string, unknown>[] }) => {
        if (iptal) return;
        if (!json.success) { setRows([]); setComputedBalance(null); yuklenemedi(json.error); return; }
        const now = Date.now();
        const newBuckets: AgingBuckets = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
        const newRows: AgingRow[] = [];
        let balanceAcc = 0;
        // ── ÖN GEÇİŞ: net yönü bul ────────────────────────────────────────
        // Yaşlandırma eskiden YALNIZ borç satırlarını kovalıyordu (standart AR
        // aging). Bu, TEK YÖNLÜ alacak carilerinde (ör. 7 MEHMET: masraf
        // carisi, tüm hareketler cha_tip=1 = CETPA'nın borcu) kartları kalıcı
        // olarak ₺0 bırakıyordu — tabloda "120+ gün" rozetli 40 satır dururken
        // (2026-08-28 kullanıcı ekran görüntüsü). Net bakiye hangi yöndeyse O
        // yönün satırları kovalanır; kart etiketleri de yönü söyler
        // ("alacağımız" / "borcumuz"). O tarihte FIFO kapama yoktu, kovalar
        // baskın yönün brüt tutarıydı; 2026-12-30'dan beri (şartname «Cari
        // Ekstre» KT1–KT2) kovalar satırların ödemeler düşülmüş AÇIK
        // tutarıyla dolar (aşağıda); bu ön geçiş yön etiketini belirler.
        let netOn = 0;
        (json.satirlar ?? []).forEach(x0 => {
          const x = x0 as Record<string, unknown>;
          const tutar = Number(x.cha_meblag ?? 0);
          netOn += Number(x.cha_tip ?? 0) === 0 ? tutar : -tutar;
        });
        const yonAp = netOn < 0; // eksi = CETPA borçlu (doğrulanmış formül)
        setAgingYonu(yonAp ? 'ap' : 'ar');
        // ── ÖDEME DÜŞÜMÜ (KT1): tek kaynak Faturalar sekmesinin çekirdeği, yanıt başına bir kez. Satır `id`'siyle okunur
        // (`cariKod` prop'u kırpılmamış gelebilir). Çekirdeğin atladığı ya da hesaplayamadığı TEK satır bile carinin
        // tamamını «hesaplanamayan» yapar: açıklar, yön ve bakiye aynı satırlardan gelsin.
        const { cariler, bilinmeyenCari } = odemeleriDagit(json.satirlar ?? []);
        const acikKuruslar = new Map([...cariler.values()].flat().map(k => [k.id, k.acikKurus]));
        const hesaplanamadi = bilinmeyenCari > 0 || (json.satirlar ?? []).some(x => !acikKuruslar.has(String(x.id ?? '')));
        const sonuc: OdemeSonucu = { hesaplanamadi, acik: hesaplanamadi ? ODEME_YOK.acik : acikKuruslar };
        (json.satirlar ?? []).forEach(x0 => {
          const x = x0 as Record<string, unknown>;
          const dt = zamanDate(x.cha_tarihi);
          const ageD = dt ? Math.floor((now - dt.getTime()) / 86400000) : 0;
          const amount = Number(x.cha_meblag ?? 0);
          // cha_tip 0 = borç (satış/masraf → cari borçlanır), 1 = alacak (tahsilat/alış).
          const borc = Number(x.cha_tip ?? 0) === 0;
          balanceAcc += borc ? amount : -amount;
          const yon = borc ? (t ? 'Borç' : 'Debit') : (t ? 'Alacak' : 'Credit');
          // Alış faturası (evrak tipi 0 + cinsi 6) «Hareket (tip 0)» basılıyordu (şartname «Mikro bağlantı A» A6, 2026-11-05;
          // canlı 336 satır). Kural TEK kaynaktan (lib/faturaEvrakKosulu); evrak tipi 63 etiketi, cinsi 8 / 14 / 15 ve evrak tipi 1
          // değişmez (kanıt yok).
          const tipEtiket = faturaTuruEvraktan(x.cha_evrak_tip, x.cha_cinsi) === 'alis'
            ? (t ? 'Alış Faturası' : 'Purchase Invoice')
            : hareketTipiEtiket(x.cha_evrak_tip);
          // İlk sütunun ana metni NUMARADIR: belge no (cha_belge_no) → evrak no → «—» (şartname «Cari Ekstre» BN1, 2026-12-30).
          // Açıklama (cha_aciklama = "yemek masrafı" vb.; yoksa hizmet kodu) ana metin olmaz, numaranın altında ikinci satırdır:
          // masraf/dekont hareketleri ne olduğuyla yine görünür (kullanıcı isteği).
          const aciklama = String(x.cha_aciklama ?? '').trim();
          const hizKod = String(x.cha_kasa_hizkod ?? '').trim();
          const finalAciklama = aciklama || (hizKod ? `Hizmet/Masraf Kodu: ${hizKod}` : '');
          const belgeNo = belgeNoOku(x);
          const evrakNo = evrakNumarasi(x);
          const anaMetin = belgeNo ?? (evrakNo || '—');
          // Evrak no yalnız ana metin belge no iken ek olarak yazılır (aynıysa tekrar edilmez): durum ve ipucu aynı koşul.
          const ekEvrakNo = belgeNo && belgeNo !== evrakNo ? evrakNo : '';
          const ipucu = anaMetin === '—' && !finalAciklama ? undefined
            : [anaMetin, ekEvrakNo && `${t ? 'Evrak' : 'Voucher'} ${ekEvrakNo}`, finalAciklama].filter(Boolean).join(' · ');
          // Kovalar AÇIK tutarla dolar (KT2): çekirdeğin kuralında yalnız baskın yönün açığı kalır, karşı yön ve kapanmış
          // kalem 0'dır. Eskiden borç+alacak karışık toplanıp "Vadesi Geçmiş" şişiyordu (code-review bulgusu); sonra yalnız
          // borca sabitlendi ve bu kez borç carileri hep 0 gösterdi. Tüm hareketler yine satır olarak listelenir.
          const acikKurus = sonuc.acik.get(String(x.id ?? ''));
          if (acikKurus !== undefined) {
            const acik = acikKurus / 100;
            if (ageD <= 30)       newBuckets.current += acik;
            else if (ageD <= 60)  newBuckets.d30     += acik;
            else if (ageD <= 90)  newBuckets.d60     += acik;
            else if (ageD <= 120) newBuckets.d90     += acik;
            else                  newBuckets.over90  += acik;
          }
          newRows.push({
            id: String(x.id ?? ''),
            customerName: anaMetin,
            aciklama: finalAciklama,
            ipucu,
            amount,
            ageD,
            // Tip + yön (+ ana metin belge no ise evrak no): "Masraf · Borç · BD-12".
            status: `${tipEtiket} · ${yon}${ekEvrakNo ? ` · ${ekEvrakNo}` : ''}`,
            createdAt: tarihYaz(x.cha_tarihi),
            raw: x,
          });
        });
        setBuckets(newBuckets);
        setOdeme(sonuc);
        setRows(newRows);
        setComputedBalance(balanceAcc);
        setLoading(false);
      })
      .catch(() => { if (!iptal) { setRows([]); setComputedBalance(null); yuklenemedi(); } });
    return () => { iptal = true; };
  }, [mikroModu, cariKod, t, deneme]);

  // ── ORDERS MODU (Cetpa, eski davranış — CRM aging) ──────────────────────────
  useEffect(() => {
    if (mikroModu) return;
    const ordersRef = collection(db, 'orders');
    let q = query(
      ordersRef,
      where('status', 'in', ['Pending', 'Processing', 'Shipped']),
    );
    if (leadId) {
      q = query(
        ordersRef,
        where('leadId', '==', leadId),
        where('status', 'in', ['Pending', 'Processing', 'Shipped']),
      );
    }
    const unsub = onSnapshot(q, snap => {
      const now = Date.now();
      const newBuckets: AgingBuckets = { current: 0, d30: 0, d60: 0, d90: 0, over90: 0 };
      const newRows: AgingRow[] = [];

      snap.docs.forEach(d => {
        const o = d.data() as Order & { createdAt?: unknown; leadId?: string };
        const dt = zamanDate(o.createdAt);
        const ageD = dt ? Math.floor((now - dt.getTime()) / 86400000) : 0;
        const amount = Number(o.totalPrice ?? o.totalAmount ?? 0);

        if (ageD <= 30)       newBuckets.current += amount;
        else if (ageD <= 60)  newBuckets.d30     += amount;
        else if (ageD <= 90)  newBuckets.d60     += amount;
        else if (ageD <= 120) newBuckets.d90     += amount;
        else                  newBuckets.over90  += amount;

        newRows.push({
          id: d.id,
          customerName: o.customerName || '—',
          amount,
          ageD,
          status: o.status,
          createdAt: tarihYaz(o.createdAt),
          leadId: o.leadId,
        });
      });

      setBuckets(newBuckets);
      setRows(newRows);
      setLoading(false);
    }, () => setLoading(false));

    return () => unsub();
  }, [mikroModu, leadId]);

  // ── Derived ────────────────────────────────────────────────────────────────
  // Global modda (ne leadId ne cariKod) mikroArTotal additive eklenir — bkz.
  // CariEkstrePanelProps.mikroArTotal yorumu.
  const totalAR = Object.values(buckets).reduce((s, v) => s + v, 0) + (!mikroModu && !leadId ? (mikroArTotal ?? 0) : 0);
  const overdueAR = buckets.d30 + buckets.d60 + buckets.d90 + buckets.over90;

  /** Hesaplanamayan cari (KT4): iki kutu «—», çubuk yok, not var. Yükleme hatasında `odeme` sıfırdır. */
  const hesaplanamadi = mikroModu && odeme.hesaplanamadi;
  /** Açığı KALMAYAN satır (KT5). Açık bilgisi olmayan satır (sipariş kipi, hesaplanamayan cari) kapalı sayılmaz. */
  const kapali = (r: AgingRow) => mikroModu && odeme.acik.get(r.id) === 0;

  const displayed = [...rows]
    .filter(r => filter === 'all' || (r.ageD > 30 && !kapali(r)))
    .sort((a, b) => sutunSirala(a[sortCol], b[sortCol], sortDir === -1));

  /** Satır kimliği (küçük harfte GUID) → geçerli makbuz; birden çoksa en büyük sıra. */
  const satirMakbuzu = new Map<string, Makbuz>();
  if (makbuzOkur) {
    for (const x of [...makbuzlar].sort((a, b) => a.sira - b.sira)) {
      // GUID ASCII'dir: yerel ayarsız küçültme doğru olandır.
      if (x.durum === 'gecerli') satirMakbuzu.set(x.kaynak.guid.toLowerCase(), x);
    }
  }
  const satirinMakbuzu = (r: AgingRow) => satirMakbuzu.get(r.id.toLowerCase());
  const makbuzSutunu = displayed.some(r => satirinMakbuzu(r));
  const makbuzMetni = tahsilatMakbuzuMetni(t ? 'tr' : 'en');
  const makbuzuIndir = async (x: Makbuz) => {
    setMakbuzHatasi(null);
    try { await makbuzIndir(t ? 'tr' : 'en', [x]); }
    catch (e) { setMakbuzHatasi(e instanceof Error ? e.message : String(e)); }
  };

  const handleSort = (col: typeof sortCol) => {
    if (sortCol === col) setSortDir(d => d === 1 ? -1 : 1);
    else { setSortCol(col); setSortDir(-1); }
  };

  // ── CSV export ────────────────────────────────────────────────────────────
  const exportCSV = () => {
    // Mikro kipinde numara ve açıklama ayrı hücre, tırnak ikilenir; sipariş kipi satırı eskisi gibi.
    const header = [...(mikroModu ? ['Belge No', 'Açıklama'] : ['Müşteri']), 'Tutar (TRY)', 'Vade (Gün)', 'Durum', 'Tarih'];
    const csvRows = displayed.map(r => {
      const ilk = mikroModu ? [r.customerName === '—' ? '' : r.customerName, r.aciklama] : [r.customerName];
      return [...ilk, r.amount.toFixed(2), r.ageD, r.status, r.createdAt === '—' ? '' : r.createdAt]   // CSV: bilinmeyen tarih boş hücre (ekranda '—')
        .map(v => `"${mikroModu ? String(v).replace(/"/g, '""') : v}"`).join(',');
    });
    const csv = [header.join(','), ...csvRows].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a'); a.href = url; a.download = 'vade-analizi.csv'; a.click();
    URL.revokeObjectURL(url);
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-4">

      {/* Title */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <FileText className="w-4 h-4 text-gray-500" />
          <h3 className="font-bold text-sm text-gray-900">
            {customerName
              ? `${customerName} — ${t ? 'Cari Ekstre' : 'Account Statement'}`
              : (t ? 'Vade Analizi (AR Aging)' : 'AR Aging Report')}
          </h3>
        </div>
        <button onClick={exportCSV} className="flex items-center gap-1 text-[11px] text-gray-500 hover:text-gray-700 transition-colors">
          <Download className="w-3.5 h-3.5" />CSV
        </button>
      </div>

      {hata && (
        <div className="flex items-center gap-2">
          <div role="alert" className="flex flex-1 items-center gap-2 rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />{hata}
          </div>
          <button type="button" onClick={() => setDeneme(d => d + 1)} className="flex-shrink-0 rounded-xl border border-gray-200 px-3 py-2 text-xs font-bold text-gray-700 hover:bg-gray-100 transition-colors">
            {t ? 'Yeniden dene' : 'Try again'}
          </button>
        </div>
      )}

      {/* KPI row */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-blue-50 rounded-xl p-3 text-center">
          <div className="text-[10px] text-blue-500 font-bold uppercase">{mikroModu ? (agingYonu === 'ap' ? (t ? 'Toplam Borcumuz' : 'Total Payable') : (t ? 'Toplam Alacağımız' : 'Total Receivable')) : (t ? 'Toplam Alacak' : 'Total AR')}</div>
          <div className="text-base font-bold text-blue-700">{hata || hesaplanamadi ? '—' : fmt(totalAR)}</div>
        </div>
        <div className={`rounded-xl p-3 text-center ${hesaplanamadi ? 'bg-gray-50' : overdueAR > 0 ? 'bg-red-50' : 'bg-green-50'}`}>
          <div className={`text-[10px] font-bold uppercase ${hesaplanamadi ? 'text-gray-500' : overdueAR > 0 ? 'text-red-500' : 'text-green-500'}`}>{mikroModu && agingYonu === 'ap' ? (t ? 'Vadesi Geçmiş (borcumuz)' : 'Overdue (payable)') : (t ? 'Vadesi Geçmiş' : 'Overdue')}</div>
          <div className={`text-base font-bold ${hesaplanamadi ? 'text-gray-700' : overdueAR > 0 ? 'text-red-700' : 'text-green-700'}`}>{hata || hesaplanamadi ? '—' : fmt(overdueAR)}</div>
        </div>
        {mikroModu && hata ? (
          <div className="rounded-xl p-3 text-center bg-gray-50">
            <div className="text-[10px] font-bold uppercase text-gray-500">{t ? 'Bakiye' : 'Balance'}</div>
            <div className="text-base font-bold text-gray-700">—</div>
          </div>
        ) : mikroModu && (computedBalance !== null || balance !== undefined) ? (() => {
          // Bakiye: eksi = Cetpa borçlu (yeşil), artı = cari borçlu (kırmızı).
          // computedBalance TERCİH EDİLİR — aynı ekranda gösterilen hareketlerden
          // canlı hesaplanır, aksi halde `balance` prop'una düşülür (ör. Müşteri
          // Adayı ekranında lead.balance Mikro'yla hiç senkronlanmadığından hep 0
          // görünüyordu — 2026-08-13 bildirimi).
          const bal = computedBalance ?? balance ?? 0;
          return (
            <div className={`rounded-xl p-3 text-center ${bal < 0 ? 'bg-green-50' : bal > 0 ? 'bg-red-50' : 'bg-gray-50'}`}>
              <div className={`text-[10px] font-bold uppercase ${bal < 0 ? 'text-green-500' : bal > 0 ? 'text-red-500' : 'text-gray-500'}`}>{t ? (bal < 0 ? 'Bakiye (borcumuz)' : bal > 0 ? 'Bakiye (alacağımız)' : 'Bakiye') : 'Balance'}</div>
              <div className={`text-base font-bold ${bal < 0 ? 'text-green-700' : bal > 0 ? 'text-red-700' : 'text-gray-700'}`}>{fmt(Math.abs(bal))}</div>
            </div>
          );
        })() : (
          <div className="bg-gray-50 rounded-xl p-3 text-center">
            <div className="text-[10px] text-gray-500 font-bold uppercase">{mikroModu ? (t ? 'Hareket' : 'Entries') : (t ? 'Açık Sipariş' : 'Open Orders')}</div>
            <div className="text-base font-bold text-gray-700">{rows.length}</div>
          </div>
        )}
      </div>

      {makbuzHatasi && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{makbuzHatasi}</p>}

      {hesaplanamadi && (
        <p className="text-[11px] text-gray-500">
          {t
            ? 'Ödemeler düşülemedi: bu caride hesaba katılamayan hareket var (tutarı, yönü ya da tarihi okunamayan, eksi tutarlı, dövizli ya da cari hesabı dışı).'
            : 'Payments could not be applied: this account has an entry that cannot be included (unreadable amount, direction or date, negative amount, foreign currency, or not on the current account).'}
        </p>
      )}

      {/* Aging bar */}
      {!loading && rows.length > 0 && !hesaplanamadi && (
        <div className="bg-white rounded-2xl border border-gray-100 p-4 space-y-3">
          <h4 className="text-xs font-bold text-gray-500 uppercase flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5" />{t ? 'Vade Dağılımı' : 'Aging Distribution'}
          </h4>
          <BucketBar buckets={buckets} lang={currentLanguage} />
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
        {/* Table toolbar */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
          <div className="flex gap-2">
            {(['all', 'overdue'] as const).map(f => (
              <button
                key={f}
                onClick={() => setFilter(f)}
                className={`text-[11px] font-bold px-2.5 py-1 rounded-full transition-colors ${
                  filter === f ? 'bg-gray-900 text-white' : 'text-gray-500 hover:bg-gray-100'
                }`}
              >
                {f === 'all' ? (t ? 'Tümü' : 'All') : (t ? 'Vadesi Geçmiş' : 'Overdue')}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-gray-400">{displayed.length} {t ? 'kayıt' : 'records'}</span>
        </div>

        {loading ? (
          <div className="py-10 text-center text-sm text-gray-400">{t ? 'Yükleniyor…' : 'Loading…'}</div>
        ) : hata ? null : displayed.length === 0 ? (
          <div className="py-10 text-center">
            <CheckCircle2 className="w-8 h-8 text-green-400 mx-auto mb-2" />
            <p className="text-sm text-gray-500 font-medium">
              {mikroModu
                // Satır varken liste boşsa süzgeç boşaltmıştır (KT5): «hareket yok» denmez.
                ? rows.length > 0
                  ? (t ? 'Vadesi geçmiş kayıt yok.' : 'No overdue entries.')
                  : (t ? 'Bu cariye ait hesap hareketi yok.' : 'No entries for this account.')
                : (!leadId && (mikroArTotal ?? 0) > 0)
                  ? (t ? 'Sipariş bazlı detay yok — üstteki toplam Mikro cari bakiyelerinden.' : 'No order-level detail — total above is from Mikro cari balances.')
                  : (t ? 'Açık alacak yok.' : 'No open receivables.')}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-100">
                <tr>
                  {(mikroModu || !leadId) && (
                    <th
                      onClick={() => handleSort('customerName')}
                      className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px] cursor-pointer hover:text-gray-600 select-none"
                    >
                      {mikroModu ? (t ? 'Belge No' : 'Doc No') : (t ? 'Müşteri' : 'Customer')} {sortCol === 'customerName' ? (sortDir === -1 ? '↓' : '↑') : ''}
                    </th>
                  )}
                  <th
                    onClick={() => handleSort('amount')}
                    className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px] cursor-pointer hover:text-gray-600 select-none text-right"
                  >
                    {t ? 'Tutar' : 'Amount'} {sortCol === 'amount' ? (sortDir === -1 ? '↓' : '↑') : ''}
                  </th>
                  <th
                    onClick={() => handleSort('ageD')}
                    className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px] cursor-pointer hover:text-gray-600 select-none text-center"
                  >
                    {t ? 'Vade (Gün)' : 'Age (Days)'} {sortCol === 'ageD' ? (sortDir === -1 ? '↓' : '↑') : ''}
                  </th>
                  <th className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px] text-center">{t ? 'Durum' : 'Status'}</th>
                  <th className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px]">{t ? 'Tarih' : 'Date'}</th>
                  <th className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px] text-center">{t ? 'Uyarı' : 'Alert'}</th>
                  {makbuzSutunu && <th className="px-4 py-2.5 font-bold text-gray-400 uppercase text-[10px] text-center">{makbuzMetni.makbuz}</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {displayed.map(row => {
                  // Satış (63) VE alış (0 + cinsi 6) faturası detay açar: tek yüklem (lib/faturaEvrakKosulu, A6). Alış satırı
                  // `cha_tip` 1 olduğu için aşağıdaki `yon` 'gelen' olur.
                  const isFatura = !!row.raw && faturaEvrakiMi(row.raw.cha_evrak_tip, row.raw.cha_cinsi);
                  const acigiYok = kapali(row);
                  const makbuz = satirinMakbuzu(row);
                  return (
                  <tr
                    key={row.id}
                    onClick={() => {
                      if (!isFatura || !row.raw) return;
                      const x = row.raw;
                      const seri = String(x.cha_evrakno_seri ?? '').trim();
                      const sira = x.cha_evrakno_sira;
                      // `MikroFaturaDetayVerisi` sözleşmesi: NaN = BİLİNMİYOR (useMikroFaturalar ile aynı).
                      // Eski `Number(x ?? 0) || 0` okunamayan meblağı ₺0'lık gerçek bir fatura gibi
                      // gösteriyordu — aynı modal hook'tan gelirken '—' basıyor, buradan gelirken ₺0
                      // basıyordu (yarım düzeltme sınıfı). KDV farkı da bilinmeyene dokununca NaN olur.
                      const tutar = bilinenSayi(x.cha_meblag) ? Number(x.cha_meblag) : NaN;
                      // Matrah TEK KAYNAKTAN (lib/faturaMatrahi): aratoplam − Σcha_ft_iskonto (aratoplam BRÜT'tür). ft alanı
                      // henüz gelmemiş eski dokümanda BİLİNMİYOR ('—'); cari-hareket gece 'tam' yenilemesi getirir.
                      const baslik = baslikMatrahi(x);
                      const matrah = baslik ?? NaN;
                      setSelectedInvoice({
                        id: row.id,
                        faturaNo: evrakNumarasi(x),
                        // Mikro `cha_belge_no` (cari-hareket importunun seçim listesinde). Tablonun «Belge No» sütunu bu boşsa
                        // evrak numarasına düşer; pencere DÜŞMEZ: boş ya da alan yok → undefined → pencerede '—'.
                        belgeNo: belgeNoOku(x),
                        musteri: customerName ?? '—',
                        cariKod: cariKod ?? '—',
                        tarih: row.createdAt,
                        tutar,
                        matrah,
                        matrahKaynagi: baslik === null ? null : 'baslik',
                        // Aynı yön + evrak numaralı başka fatura başlığı bu cari listesinde var mı (canlıda giden 246): kalemler
                        // paylaşılır, detay matrahı/sağlamayı kalemden TÜRETMEZ. Liste yalnız bu carinin hareketleri — ikizi başka
                        // cariye aitse görülmez (sınır).
                        ortakAnahtar: rows.filter(r => r.raw && faturaEvrakiMi(r.raw.cha_evrak_tip, r.raw.cha_cinsi) && Number(r.raw.cha_tip ?? 0) === Number(x.cha_tip ?? 0)
                          && String(r.raw.cha_evrakno_seri ?? '').trim() === seri && String(r.raw.cha_evrakno_sira ?? '') === String(sira ?? '')).length > 1,
                        // Sınır: tevkifatlı faturada meblağ tevkifat kadar düşük → bu KDV o kadar eksik görünür (modellenmez).
                        kdv: tutar - matrah,
                        oran: null,
                        yon: Number(x.cha_tip ?? 0) === 1 ? 'gelen' : 'giden',
                        uuid: String(x.cha_uuid ?? x.cha_ettn ?? x.uuid ?? '') || undefined,
                      });
                    }}
                    className={`hover:bg-gray-50/50 transition-colors ${isFatura ? 'cursor-pointer' : ''}`}
                    title={isFatura ? (t ? 'Fatura detayını görüntüle' : 'View invoice details') : undefined}
                  >
                    {mikroModu ? (
                      // Numara ve açıklama ayrı ayrı kesilir; tam metin hücrenin ipucunda (satır ipucunun yerine geçer).
                      <td className="px-4 py-2.5 font-medium text-gray-800" title={row.ipucu}>
                        <div className="max-w-[160px] truncate">{row.customerName}</div>
                        {row.aciklama && <div className="max-w-[160px] truncate text-[10px] font-normal text-gray-400">{row.aciklama}</div>}
                      </td>
                    ) : !leadId && (
                      <td className="px-4 py-2.5 font-medium text-gray-800 max-w-[160px] truncate">{row.customerName}</td>
                    )}
                    <td className="px-4 py-2.5 text-right font-bold text-gray-800">{fmt(row.amount)}</td>
                    <td className="px-4 py-2.5 text-center">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${acigiYok ? 'bg-gray-100 text-gray-500' : ageColor(row.ageD)}`}>
                        {ageLabel(row.ageD)} {t ? 'gün' : 'd'}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-gray-100 text-gray-600">{row.status}</span>
                    </td>
                    <td className="px-4 py-2.5 text-gray-400">{row.createdAt}</td>
                    <td className="px-4 py-2.5 text-center">
                      {!acigiYok && row.ageD > 90
                        ? <span title={t ? 'Kritik gecikme' : 'Critical overdue'}><AlertTriangle className="w-4 h-4 text-red-400 mx-auto" /></span>
                        : !acigiYok && row.ageD > 30
                          ? <span title={t ? 'Vadesi geçmiş' : 'Overdue'}><Clock className="w-4 h-4 text-orange-400 mx-auto" /></span>
                          : <CheckCircle2 className="w-4 h-4 text-green-400 mx-auto" />}
                    </td>
                    {makbuzSutunu && (
                      <td className="px-4 py-2.5 text-center">
                        {makbuz && (
                          <button
                            type="button"
                            title={makbuz.no}
                            // Fatura satırında tıklama detayı açmasın.
                            onClick={e => { e.stopPropagation(); void makbuzuIndir(makbuz); }}
                            className="text-[11px] font-bold text-brand hover:underline"
                          >
                            {makbuzMetni.makbuz}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                )})}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedInvoice && (
        <MikroFaturaDetay
          fatura={selectedInvoice}
          currentLanguage={currentLanguage}
          onClose={() => setSelectedInvoice(null)}
        />
      )}
    </div>
  );
}
