/**
 * MikroFaturaDetay.tsx — Mikro faturasının detay penceresi + XML/PDF indirme.
 *
 * 2026-08-01: Faturalar sekmesinde yalnız tablo vardı; kullanıcı satıra girip
 * belgenin XML ve PDF'ini alabilmek istedi.
 *
 * XML e-belgenin YASAL aslıdır, PDF yalnız görüntüsüdür — mali müşavire
 * gönderim ve arşiv için gereken XML'dir. İkisi de Mikro'dan çekilir
 * (/api/mikro/ebelge/xml ve /api/mikro/ebelge/pdf).
 *
 * UUID yoksa e-belge çekilemez: fatura Mikro'da kesilmiş ama GİB'e
 * gönderilmemiş (ya da kağıt fatura) olabilir. O durumda düğmeler yerine
 * sebebi yazılır — sessizce boş buton göstermek yanıltıcı olur.
 *
 * ROL (karar turu 2026-10-11 — K7 / H1, H11, İ3, İ5): pencere rolü KÜRESEL DEPODAN okur (açan dört yüzey rol geçirmez;
 * yeni açan da unutamaz). PDF / XML düğmeleri, rolün sunucudaki indirme kapısından (`lib/mikroUcKapilari`) geçemediği
 * yerde ÇİZİLMEZ — eskiden her rolde çiziliydi, yalnız veriyle kapalıydı (ölü düğme). Kapı İKİ YÖNDE de aynıdır; faturanın
 * yönü koşula GİRMEZ. Başlıksız açılışın amber notu, başlığı okuyamayan rolde çekim penceresini değil yetkiyi söyler.
 * Belge No / Tarih satırları role göre DEĞİŞMEZ (başlığı okuyamayan rolde Belge No veri katmanından zaten gelmez → '—').
 */
import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { X, Download, FileCode, Loader2, AlertTriangle, Package } from 'lucide-react';
import { eBelgeIndir } from '../services/ebelgeIndir';
import { authFetch } from '../services/authFetch';
import { paraYaz } from '../utils/currency';
import { VERGI_PNTR_ORAN, type MatrahKaynagi } from '../hooks/useMikroFaturalar';
import { kalemleriCoz, kalemSaglamasi, birimFiyatOndaligi, satirMasrafi } from '../lib/stokFiyat';
import { bilinenSayi } from '../utils/para';
import { faturaTarihMetni } from '../utils/muhasebe/faturaUstBilgisi';
import { oc } from '../i18n/ortak';
import { useAppStore } from '../store/appStore';
import { useDataStore } from '../store/dataStore';
import { cariAdHaritasi } from '../utils/muhasebe/satislar';
import { ucKapisindanGecer } from '../lib/mikroUcKapilari';
import { isAllowed } from '../lib/rbac';
import { faturaTuruEvraktan } from '../lib/faturaEvrakKosulu';
import { hareketTipiEtiket } from '../utils/muhasebe/hareketTipi';
import type { OdemeDurumu } from '../utils/muhasebe/faturaOdemeDurumu';

export interface MikroFaturaDetayVerisi {
  id: string;
  faturaNo: string;
  /** Mikro `cha_belge_no` (gelen faturada tedarikçinin fatura numarası); `undefined` = boş / bilinmiyor → pencerede '—'.
   *  ANAHTAR BİLEREK ZORUNLU (`?` YOK — çit, 2026-10-10): opsiyonel olsaydı nesneyi elle kuran üretici alanı unutunca derleyici
   *  susardı ve o yüzeyde Belge No sessizce '—' kalırdı (yarım düzeltme sınıfı). Yeni üretici `belgeNo`'yu AÇIKÇA yazmak
   *  zorunda — kaynağında yoksa `belgeNo: undefined`. (Yayılım yetmez: `MikroFatura.belgeNo` opsiyonel, tsc reddeder.) */
  belgeNo: string | undefined;
  musteri: string;
  cariKod: string;
  /** Fatura tarihi. Üreticiye göre `YYYY-AA-GG` (mikroFaturalar), `GG.AA.YYYY` (Cari Ekstre), boş ya da '—' gelir;
   *  pencere `faturaTarihMetni` ile GG.AA.YYYY basar (çözülemeyen metin ham, boş '—'). */
  tarih: string;
  /** **NaN = BİLİNMİYOR** (useMikroFaturalar ile aynı sözleşme) — ekranda '—', toplama girmez. */
  tutar: number;
  /** **NaN = BİLİNMİYOR.** */
  kdv: number;
  /** **NaN = BİLİNMİYOR.** */
  matrah: number;
  /** useMikroFaturalar ile aynı: 'baslik'/'satir' → `matrah` Mikro'nun NET okuması; yoksa ESKİ (brüt) doküman. */
  matrahKaynagi?: MatrahKaynagi;
  /** Aynı yön + evrak numarasında birden çok Mikro başlığı: kalemler hepsinin toplamı — Matrah/sağlama kalemden türetilmez. */
  ortakAnahtar?: boolean;
  oran: number | null;
  oranKarma?: boolean;
  yon: 'gelen' | 'giden';
  uuid?: string;
  /** Fatura BAŞLIĞI Cetpa'da yok (stok hareketinin evrak anahtarından açıldı — `utils/faturaEsle.hareketFaturasi`):
   *  toplam/KDV/matrah bilinmiyor, kalemler seri+sıra+yön ile doğrudan Mikro'dan gelir. */
  baslikYok?: boolean;
}

interface Props {
  fatura: MikroFaturaDetayVerisi;
  currentLanguage: string;
  onClose: () => void;
  /** Açık bir ayrıntı listesinin (z-[70]) üstünden açılıyorsa true; verilmezse bugünkü katman. */
  listeUstunde?: boolean;
}

const tl = (n: number) => paraYaz(n);

/** `GET /api/muhasebe/fatura-odeme-ayrinti` yanıtının «bulundu» gövdesi (kalem = bu faturaya düşen karşı kayıt payı). */
interface OdemeAyrintisi {
  durum: OdemeDurumu;
  acik: number;
  odenen: number;
  kalemler: Array<{ tarih: string; evrakTip: number | null; cinsi: number | null; seri: string; sira: number | null; aciklama: string; tutar: number }>;
}

export default function MikroFaturaDetay({ fatura, currentLanguage, onClose, listeUstunde }: Props) {
  const tr = currentLanguage === 'tr';
  const [indiriliyor, setIndiriliyor] = useState<'xml' | 'pdf' | null>(null);
  const [hata, setHata] = useState<string | null>(null);

  // Rol kapıları — soru sunucunun okuduğu AYNI tablodan; bileşende rol adı yazılmaz. Her düğme KENDİ ucunu sorar
  // (bugün iki uç aynı kapıda; biri değişirse düğmesi onu izler). Yön koşula girmez (H1).
  const rol = useAppStore(s => s.userRole);
  const pdfIndirebilir = ucKapisindanGecer(rol, 'POST /api/mikro/ebelge/pdf');
  const xmlIndirebilir = ucKapisindanGecer(rol, 'POST /api/mikro/ebelge/xml');
  // H11: fatura BAŞLIĞI `mikroFaturalar`'dan gelir; okuyamayan rolde başlık «yüklenmemiş» değil, role KAPALIDIR.
  const baslikOkuyabilir = isAllowed(rol, 'mikroFaturalar', 'read');

  // «Ödeme» bölümü (şartname OK5, 2026-12-30). Başlıksız açılışın `id`si Mikro GUID'i değildir — uca gönderilmez.
  const odemeIstenir = isAllowed(rol, 'mikroCariHareketler', 'read') && !fatura.baslikYok && !!fatura.id;
  // Sonuç ait olduğu fatura kimliğiyle saklanır: fatura değişince eskisinin tutarları yeni başlığın altında görünmez.
  // `veri: null` = hesaplanamadı.
  const [odemeSonucu, setOdemeSonucu] = useState<{ id: string; veri: OdemeAyrintisi | null } | null>(null);
  useEffect(() => {
    if (!odemeIstenir) return;
    let iptal = false;
    const id = fatura.id;
    (async () => {
      let veri: OdemeAyrintisi | null = null;
      try {
        const r = await authFetch(`/api/muhasebe/fatura-odeme-ayrinti?fatura=${encodeURIComponent(id)}`);
        const d = await r.json() as (Partial<OdemeAyrintisi> & { success?: boolean; bulundu?: boolean }) | null;
        if (r.ok && d?.success === true && d.bulundu === true && Array.isArray(d.kalemler)
          && (d.durum === 'odendi' || d.durum === 'kismi' || d.durum === 'odenmedi')) veri = d as OdemeAyrintisi;
      } catch { /* ağ / JSON hatası: veri null → «hesaplanamadı» */ }
      if (!iptal) setOdemeSonucu({ id, veri });
    })();
    return () => { iptal = true; };
  }, [odemeIstenir, fatura.id]);

  // Cari adı PENCEREDE çözülür (CA1, 2026-12-29): stok hareketinden açılan faturada üretici adı bilmez, `musteri`ye cari
  // kodunu ya da '—' koyar. Üreticinin gerçek adı ezilmez; kayıt bulunamazsa değer olduğu gibi kalır (ad uydurulmaz).
  const cariler = useDataStore(s => s.leads);
  const adHaritasi = useMemo(() => cariAdHaritasi(cariler), [cariler]);
  const cariKodu = fatura.cariKod.trim();
  const verilenAd = fatura.musteri.trim();
  const musteriAdi = verilenAd && verilenAd !== '—' && verilenAd !== cariKodu
    ? fatura.musteri
    : adHaritasi.get(cariKodu) ?? fatura.musteri;

  /** Fatura KALEMLERİ (satırları) — Mikro Jump'ta fatura açılınca görülenin karşılığı.
   *  Başlık CARI_HESAP_HAREKETLERI'nde, satırlar STOK_HAREKETLERI'nde durur; sunucu
   *  evrak seri+sıra ve yön (satış=4 / alış=3) ile eşleştirir. */
  // faturaNo 'SERİ-SIRA' biçiminde birleştirilmişti; sıra son parçadır.
  const { seri, sira } = useMemo(() => {
    const p = (fatura.faturaNo || '').split('-');
    return { sira: p.at(-1) ?? '', seri: p.length > 1 ? p.slice(0, -1).join('-') : '' };
  }, [fatura.faturaNo]);
  const evrakOkunabilir = /^\d+$/.test(sira);

  const [kalemler, setKalemler] = useState<Record<string, unknown>[] | null>(null);
  const [cekimDurum, setCekimDurum] = useState<'yukleniyor' | 'hazir' | 'hata'>('yukleniyor');
  const [cekimHata, setCekimHata] = useState<string | null>(null);

  useEffect(() => {
    if (!evrakOkunabilir) return;   // durum türetilir, effect'te setState yok
    let iptal = false;
    (async () => {
      try {
        const r = await authFetch('/api/mikro/fatura/kalemler', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ seri, sira, yon: fatura.yon }),
        });
        const d = await r.json() as { success?: boolean; error?: string; kalemler?: Record<string, unknown>[] };
        if (iptal) return;
        if (!r.ok || !d.success) { setCekimDurum('hata'); setCekimHata(d.error || (tr ? 'Kalemler alınamadı.' : 'Failed to load lines.')); return; }
        setKalemler(d.kalemler ?? []);
        setCekimDurum('hazir');
      } catch {
        if (!iptal) { setCekimDurum('hata'); setCekimHata(tr ? 'Sunucuya ulaşılamadı.' : 'Server unreachable.'); }
      }
    })();
    return () => { iptal = true; };
  }, [seri, sira, evrakOkunabilir, fatura.yon, tr]);

  // Okunamayan evrak no bir RENDER durumudur, effect yan etkisi değil.
  const kalemDurum = evrakOkunabilir ? cekimDurum : 'hata';
  const kalemHata = evrakOkunabilir
    ? cekimHata
    : (tr ? 'Evrak numarası okunamadı — kalemler getirilemiyor.' : 'Unreadable document number.');

  /** Karma KDV kırılımı (2026-08-17, kullanıcı bildirdi): fatura başlığı tek bir
   *  "%20" gösteriyordu ama satırlarda hem %10 hem %20'li ürün olabiliyordu.
   *  `kalemler` zaten sth_vergi_pntr/sth_vergi/sth_tutar'ı satır satır getiriyor
   *  — yeni bir Mikro sorgusu gerekmeden, burada gruplanıp gerçek kırılım
   *  gösterilebilir (liste ekranındaki "Karma" rozeti yalnız uyarı verir,
   *  burada asıl rakamlar var). */
  /** Kalem netleri: satırın KDV'si + (biliniyorsa) fatura toplamıyla çözülür — lib/stokFiyat.kalemleriCoz. */
  // Ortak anahtarda (aynı numaralı birden çok başlık) kalemler başlıklar arasında PAYLAŞILIR: bu başlığın toplamıyla hakemlemek
  // kalem netlerini yanlış ölçeğe çekerdi → başlık verilmez, kalemler yalnız kendi KDV'leriyle çözülür (hakem 2026-09-29, K3).
  const hakemToplami = fatura.ortakAnahtar === true ? undefined : fatura.tutar;
  const cozumler = useMemo(() => (kalemler?.length ? kalemleriCoz(kalemler, hakemToplami) : []), [kalemler, hakemToplami]);

  const oranKirilim = useMemo(() => {
    if (!kalemler?.length) return null;
    const map = new Map<string, { oran: number | null; matrah: number; kdv: number }>();
    for (const [i, k] of kalemler.entries()) {
      const oran = VERGI_PNTR_ORAN[String(k.sth_vergi_pntr ?? '')] ?? null;
      const key = oran === null ? 'bilinmiyor' : String(oran);
      const cur = map.get(key) ?? { oran, matrah: 0, kdv: 0 };
      // Matrah NET'tir (iskonto düşülmüş — lib/stokFiyat.satirNet, KDV ile sağlanır); eskiden BRÜT sth_tutar toplanıyordu
      // ve iskontolu faturada matrah + KDV fatura toplamını tutmuyordu. Hesaplanamayan satır 0 SAYILMAZ, atlanır.
      // Tur 2 (2026-09-28): satır masrafı (nakliye vb.) KDV matrahına girer — sağlama kutusu ve kdvUyumsuz KDV'yi
      // (net + masraf) üzerinden kabul ediyor; kırılımın matrahı da aynı taban (üstteki Matrah satırıyla tutarlı).
      const net = cozumler[i]?.net;
      if (net != null) cur.matrah += net + satirMasrafi(k);
      if (bilinenSayi(k.sth_vergi)) cur.kdv += Math.abs(Number(k.sth_vergi));
      map.set(key, cur);
    }
    return [...map.values()].sort((a, b) => (b.oran ?? -1) - (a.oran ?? -1));
  }, [kalemler, cozumler]);

  /** SAĞLAMA — tek tanım lib/stokFiyat.kalemSaglamasi (sipariş detayı ve fişi de aynısını kullanır). */
  const saglama = useMemo(() => (kalemler?.length ? kalemSaglamasi(kalemler, cozumler, fatura.tutar) : null), [kalemler, cozumler, fatura.tutar]);

  /** Sağlama 3 durum (2026-09-26, evrak 420). Eskiden başlık hakemi Mikro'nun tutarsız başlığıyla KDV'nin ele verdiği
   *  doğru neti eziyor ve sağlama YAPI GEREĞİ tutuyordu (döngüsel) → yanıltıcı yeşil "✓". Artık:
   *   • mikroTutarsiz — fark TAM Mikro'nun fazladan eklediği iskonto kadar: Mikro kaydı kendi içinde tutarsız, kalem
   *     netleri (KDV ile sağlanan, iskontolu) doğru. Kullanıcı: "net tutar iskontolu halde göstermeli". YEŞİLDEN ÖNCE
   *     bakılır: büyük faturada sağlama payı (on binde 5) Mikro'nun fazlasından büyük olabilir → "tutuyor" ile birlikte
   *     true olur ve yeşil ✓ kalem satırındaki ⚠ ile çelişirdi (tur 1, 2026-09-28);
   *   • yeşil — toplam tutuyor, satır KDV'leri pntr oranına uyuyor (kdvUyumsuz yok), hiçbir kalemin neti çift iskonto
   *     okumasından ayırt edilemez değil (ciftBelirsiz yok) ve Mikro fazlası yok;
   *   • toplamTutuyor — toplam tutuyor ama yukarıdakilerden biri yok (yeşil verilmez, TEK kutu, kesin hükümle);
   *   • tutmuyor — eski amber uyarı. */
  /** Aynı numaralı birden çok başlık (canlıda giden 246, 12.000 + 3.000): kalem ucu evrak numarasıyla BÜTÜN satırları döndürür
   *  → kalemler iki faturanın toplamıdır. Matrah başlıktan, sağlama/KDV-uyum kutuları GÖSTERİLMEZ (yanlış "tutmuyor" demesin). */
  const ortakAnahtar = fatura.ortakAnahtar === true;
  /** Başlık da yok, numara da ortak: hangi fatura olduğu belirlenemedi (utils/faturaEsle.evrakFaturasi) — başlığa atıf yapılmaz. */
  const belirsiz = fatura.baslikYok === true && ortakAnahtar;
  const kdvUyumsuz = ortakAnahtar ? 0 : saglama?.kdvUyumsuz ?? 0;
  const ciftBelirsiz = ortakAnahtar ? 0 : saglama?.ciftBelirsiz ?? 0;
  const saglamaDurum: 'yesil' | 'mikroTutarsiz' | 'toplamTutuyor' | 'tutmuyor' | null = !saglama || ortakAnahtar ? null
    : saglama.mikroKaydiTutarsiz ? 'mikroTutarsiz'
    : saglama.tutuyor && kdvUyumsuz === 0 && ciftBelirsiz === 0 && !((saglama.mikroFazlasi ?? 0) > 0) ? 'yesil'
    : saglama.tutuyor ? 'toplamTutuyor'
    : 'tutmuyor';
  /** Matrah: kalemler eksiksiz çözüldüyse Σ kalem neti + Σ satır masrafı (iskontolu; e-faturadaki KDV matrahı — KDV bu
   *  tabana oturur, sağlama kutusu da bunu kullanır). Mikro başlığındaki matrah, import `matrahKaynagi` yazıyorsa Mikro'nun
   *  NET okumasıdır (lib/faturaMatrahi, iskonto düşülü): 'baslik' = `cha_aratoplam − Σcha_ft_iskonto` (masraf hariç), 'satir'
   *  = Σ(sth_tutar − Σiskonto + Σmasraf); alan yoksa ESKİ doküman (`SUM(sth_tutar)` — satır iskontosu düşülmemiş).
   *  Kalemler yok/eksikse başlık değeri (bugünkü davranış). */
  const kalemMatrahi = saglama && saglama.eksik === 0 && !ortakAnahtar ? saglama.net + saglama.masraf : null;
  const baslikMatrahi = bilinenSayi(fatura.matrah) ? Math.abs(Number(fatura.matrah)) : null;
  /** Not RAKAMLA kapanır (tur 2, 2026-09-28): başlık [− iskonto] − Mikro'nun fazladan eklediği + masraf = Matrah. Eskiden
   *  "brüte bir kez daha eklenmiş" dalı faturanın genel durumuna (mikroTutarsiz) bağlıydı — karma faturada (başka kalemin
   *  KDV'si uymayınca durum "tutmuyor") yalnız "iskonto düşülmemiş" deniyor, fark yarı açıklanıyordu; kalem satırındaki ⚠
   *  ise mikroFazlasi'na bağlı. Artık ikisi AYNI ölçü (mikroFazlasi > 0). Matrah aşama 2 (2026-09-29): iskonto terimi
   *  YALNIZ eski (brüt başlıklı) dokümanda — yeni başlıkta zaten düşülü; eski dokümanda "Faturaları yeniden çekin" eki.
   *  Masraf terimi yalnız başlığın masrafı İÇERMEDİĞİ durumda: 'satir' kaynaklı başlık masrafı zaten içerir (satirNetSql) —
   *  ikinci kez eklenmez. Parçalar başlık farkını kapatmıyorsa (ör. tutarı zaten net satır) açıklama UYDURULMAZ, yalnız
   *  başlık değeri yazılır. */
  const matrahNotu = (() => {
    if (belirsiz) return undefined;
    if (ortakAnahtar) return tr ? 'başlıktan — aynı evrak numaralı başka bir Mikro faturasıyla kalemler paylaşılıyor' : 'from the header — lines are shared with another Mikro invoice of the same number';
    if (!saglama || kalemMatrahi === null || baslikMatrahi === null || Math.abs(baslikMatrahi - kalemMatrahi) <= 0.01) return undefined;
    const fazla = saglama.mikroFazlasi ?? 0;
    const eskiKayit = fatura.matrahKaynagi !== 'baslik' && fatura.matrahKaynagi !== 'satir';
    const iskonto = eskiKayit ? saglama.iskonto : 0;
    const masraf = fatura.matrahKaynagi === 'satir' ? 0 : saglama.masraf;
    const parcalar: string[] = [];
    if (iskonto > 0.005) parcalar.push(tr ? `iskonto ${tl(iskonto)} düşülmemiş (eski kayıt — Faturaları yeniden çekin)` : `discount ${tl(iskonto)} not deducted (old record — re-pull invoices)`);
    if (fazla > 0) parcalar.push(tr ? `${tl(fazla)} brüte bir kez daha eklenmiş` : `${tl(fazla)} added to the gross once more`);
    if (masraf > 0) parcalar.push(tr ? `masraf ${tl(masraf)} matraha dahil` : `charges ${tl(masraf)} included in the base`);
    const kapaniyor = Math.abs(baslikMatrahi - iskonto - fazla + masraf - kalemMatrahi) <= Math.max(0.01, kalemler?.length ? kalemler.length * 0.01 : 0.01);
    const bas = tr ? `Mikro başlığı ${tl(fatura.matrah)}` : `Mikro header ${tl(fatura.matrah)}`;
    return kapaniyor && parcalar.length ? `${bas} — ${parcalar.join(', ')}` : bas;
  })();
  const masrafMetni = (s: { masraf: number }) => (s.masraf > 0 ? (tr ? ` + masraf ${tl(s.masraf)}` : ` + charges ${tl(s.masraf)}`) : '');

  const indir = async (tur: 'xml' | 'pdf') => {
    if (indiriliyor) return;
    setIndiriliyor(tur);
    setHata(null);
    // İndirme mantığı ortak serviste (EBelgeMerkezi de aynısını kullanır).
    setHata(await eBelgeIndir({
      tur,
      uuid: fatura.uuid,
      // Başlıksız kayıt (hareketFaturasi) `id`si Mikro GUID'i DEĞİL ('hareket|gelen||410') — sunucuya gönderilmez
      // (inceleme 2026-09-25: her denemede 400). Düğme zaten kapalı; bu ikinci çit.
      faturaGuid: fatura.baslikYok ? undefined : fatura.id,
      belgeTuru: 'e-fatura',
      yon: fatura.yon,
      dosyaAdi: fatura.faturaNo || fatura.id,
    }, tr));
    setIndiriliyor(null);
  };

  // Değer hücresi `min-w-0 break-words`: boşluksuz uzun belge no (tedarikçinin fatura numarası) dar ekranda satırı yatay
  // taşırıyordu. İKİSİ BİRLİKTE gerekir — `overflow-wrap: break-word` esnek öğenin en küçük içerik genişliğini küçültmez,
  // `min-width: 0` olmadan sözcük yine kırılmaz (390 px'te ölçüldü, inceleme 2026-10-10). `break-all` DEĞİL: unvanı sözcük
  // ortasından bölerdi. Kardeş satır: MuhasebePage `satir564` — birlikte değişir.
  const satir = (etiket: string, deger: string, not?: ReactNode) => (
    <div className="flex items-center justify-between py-2 border-b border-gray-50 last:border-0">
      <span className="text-xs text-gray-500">{etiket}</span>
      <span className="text-sm font-semibold text-[#1D1D1F] text-right min-w-0 break-words">
        {deger}
        {not && <span className="block text-[10px] font-normal text-amber-700">{not}</span>}
      </span>
    </div>
  );

  const odemeBolumu = () => {
    const sonuc = odemeSonucu?.id === fatura.id ? odemeSonucu : null;
    const veri = sonuc?.veri;
    // Faturalar sekmesindeki AYNI üç rozet (metin ve renk).
    const rozet: Record<OdemeDurumu, [string, string]> = {
      odendi: ['bg-green-100 text-green-600', oc(tr).odendi],
      kismi: ['bg-amber-100 text-amber-700', oc(tr).kismi],
      odenmedi: ['bg-red-100 text-red-600', tr ? 'Ödenmedi' : 'Unpaid'],
    };
    return (
      <div className="mt-4" data-testid="odeme-bolumu">
        <span className="text-xs font-bold text-gray-600">{oc(tr).odeme}</span>
        {!sonuc && (
          <div className="flex items-center gap-2 text-xs text-gray-400 py-2">
            <Loader2 size={13} className="animate-spin" />{tr ? 'Ödeme bilgisi yükleniyor…' : 'Loading payment information…'}
          </div>
        )}
        {sonuc && !veri && <p className="text-xs text-gray-400 py-2">{tr ? 'Ödeme durumu hesaplanamadı.' : 'Payment status could not be calculated.'}</p>}
        {veri && (
          <>
            <div className="flex items-center justify-between py-2 border-b border-gray-50">
              <span className="text-xs text-gray-500">{tr ? 'Ödeme durumu' : 'Payment status'}</span>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${rozet[veri.durum][0]}`}>{rozet[veri.durum][1]}</span>
            </div>
            {satir(oc(tr).odenen, paraYaz(veri.odenen))}
            {satir(tr ? 'Açık kalan' : 'Open amount', paraYaz(veri.acik))}
            <p className="text-[11px] font-semibold text-gray-500 mt-2 mb-1">{tr ? 'Bu faturayı kapatan kayıtlar' : 'Records that close this invoice'}</p>
            {veri.kalemler.length === 0 ? (
              <p className="text-xs text-gray-400 py-1">{tr ? 'Bu faturaya düşen ödeme yok.' : 'No payment applies to this invoice.'}</p>
            ) : (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-gray-400 border-b border-gray-100">
                      <th className="text-left font-semibold py-1.5 px-1">{oc(tr).tarih}</th>
                      <th className="text-left font-semibold py-1.5 px-1">{oc(tr).tur}</th>
                      <th className="text-left font-semibold py-1.5 px-1">{tr ? 'Evrak' : 'Document'}</th>
                      <th className="text-left font-semibold py-1.5 px-1">{oc(tr).aciklama}</th>
                      <th className="text-right font-semibold py-1.5 px-1">{oc(tr).tutar}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {veri.kalemler.map((k, i) => {
                      const faturaTuru = faturaTuruEvraktan(k.evrakTip, k.cinsi);
                      return (
                        <tr key={i} className="border-b border-gray-50 last:border-0">
                          <td className="py-1.5 px-1 text-gray-600 whitespace-nowrap">{faturaTarihMetni(k.tarih)}</td>
                          <td className="py-1.5 px-1 text-[#1D1D1F]">
                            {faturaTuru === 'satis' ? (tr ? 'Satış Faturası' : 'Sales Invoice')
                              : faturaTuru === 'alis' ? (tr ? 'Alış Faturası' : 'Purchase Invoice')
                              // Bilinmeyen tür `null` gelir: `Number(null)` 0 olurdu («tip 0» uydurulmasın).
                              : hareketTipiEtiket(k.evrakTip ?? undefined)}
                          </td>
                          <td className="py-1.5 px-1 font-mono text-gray-500 whitespace-nowrap">{[k.seri, k.sira].filter(x => x !== null && x !== '').join('-') || '—'}</td>
                          <td className="py-1.5 px-1 text-gray-500 break-words">{k.aciklama || '—'}</td>
                          <td className="py-1.5 px-1 text-right tabular-nums font-semibold text-[#1D1D1F] whitespace-nowrap">{paraYaz(k.tutar)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            <p className="text-[10px] text-gray-400 mt-1">
              {tr ? 'Eşleştirme hesaptır: ödemeler en eski borçtan başlanarak düşülür.' : 'The matching is calculated: payments are applied to the oldest debt first.'}
            </p>
          </>
        )}
      </div>
    );
  };

  return (
    // z-[60]: bu modal çoğu yerde BAŞKA bir z-50 modalın içinden açılır (Fiyat Karşılaştırma → İşlem Detayı → evrak,
    // cari ekstre, ürün detayı). Aynı z-50'de DOM sırası kazanıyordu ve fatura, onu açan İşlem Detayı'nın ALTINDA
    // kalıyordu (2026-09-18 kullanıcı bildirimi). Bildirim/toast katmanları z-[100]+ — onların altında kalır.
    // `listeUstunde` (Satışlar ayrıntı listesi z-[70] açıkken): z-[75] — liste altında açık kalır.
    <div className={`fixed inset-0 ${listeUstunde ? 'z-[75]' : 'z-[60]'} flex items-center justify-center bg-black/40 p-4`} onClick={onClose}>
      {/* Kalem tablosu eklendiği için genişletildi; uzun faturada gövde kaydırılır. */}
      {/* max-w-2xl (eski: max-w-lg): kalem tablosu 8 sütun oldu (Net Birim eklendi) — 512px'te ürün adı 3-4 satıra kırılıyordu. */}
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-xl max-h-[90vh] flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between p-5 border-b border-gray-100">
          <div>
            <h3 className="font-bold text-[#1D1D1F]">
              {tr ? 'Fatura Detayı' : 'Invoice Detail'}
              <span className={`ml-2 text-[10px] font-bold px-2 py-0.5 rounded-full align-middle ${fatura.yon === 'gelen' ? 'bg-purple-100 text-purple-600' : 'bg-teal-100 text-teal-700'}`}>
                {fatura.yon === 'gelen' ? (oc(tr).gelen) : (oc(tr).giden)}
              </span>
            </h3>
            <p className="text-xs text-gray-500 mt-0.5 font-mono">{fatura.faturaNo || '—'}</p>
          </div>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-gray-100 text-gray-400"><X size={18} /></button>
        </div>

        <div className="p-5 overflow-y-auto flex-1 min-h-0">
          {/* Üst bilgi (2026-10-10 kullanıcı isteği): Fatura No · Belge No · Tarih, gövdenin EN ÜSTÜNDE. Üçü de HER ZAMAN çizilir —
              boş / bilinmeyen '—' (gizlenmez; başlıksız açılışta aşağıdaki amber not sebebi söyler — «yüklenmedi» ya da, başlığı
              okuyamayan rolde, «rolünüze açık değil»; başlıklıda '—' = Mikro'da boş). Fatura no başlık altındaki mono metinde de
              DURUR. Tarih eskiden cari kodunun altında HAM basılıyordu ('2026-08-31'); buraya taşındı, yinelenmez. Etiketler ortak
              sözlükten — satır içi çift yazılmaz (ortak değişmez testi). */}
          {satir(oc(tr).fatura_no, fatura.faturaNo || '—')}
          {satir(oc(tr).belge_no, fatura.belgeNo?.trim() || '—')}
          {satir(oc(tr).tarih, faturaTarihMetni(fatura.tarih))}
          {satir(tr ? 'Müşteri / Cari' : 'Customer', musteriAdi)}
          {satir(tr ? 'Cari kodu' : 'Account code', fatura.cariKod || '—')}
          {/* `typeof === 'number'` NaN'ı SAYI SANIYORDU: hook grubu (2026-09-18) okunamayan
              tutar/kdv/matrahı NaN yaptığından bu kontrol "biliniyor" deyip `tl(NaN)`e giriyordu.
              `bilinenSayi` NaN'ı da eler — bilinmeyen alan '—' basar (oranı da yazılmaz). */}
          {satir(tr ? 'Matrah' : 'Base', kalemMatrahi !== null ? tl(kalemMatrahi) : bilinenSayi(fatura.matrah) ? tl(fatura.matrah) : '—', matrahNotu)}
          {satir(oc(tr).kdv, bilinenSayi(fatura.kdv) ? `${tl(fatura.kdv)}${fatura.oranKarma ? (tr ? ' (Karma oran)' : ' (Mixed rate)') : (fatura.oran !== null ? ` (%${fatura.oran})` : '')}` : '—')}
          {/* Ortak anahtarda kırılım GÖSTERİLMEZ: kalemlerden hesaplanır ve kalemler öbür başlıkla paylaşılıyor — bu faturanın
              başlıktan gelen KDV'siyle tutmayan rakamlar basardı (hakem 2026-09-29, K2). */}
          {fatura.oranKarma && oranKirilim && oranKirilim.length > 1 && !ortakAnahtar && (
            <div className="bg-amber-50 rounded-xl px-3 py-2 my-2 space-y-1">
              <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">{tr ? 'KDV Kırılımı' : 'VAT Breakdown'}</p>
              {oranKirilim.map(r => (
                <div key={String(r.oran)} className="flex items-center justify-between text-xs">
                  <span className="text-gray-600">{r.oran === null ? (oc(tr).bilinmiyor) : `%${r.oran}`}</span>
                  <span className="font-semibold text-[#1D1D1F]">{tl(r.kdv)} <span className="text-gray-400 font-normal">({tr ? 'matrah' : 'base'} {tl(r.matrah)})</span></span>
                </div>
              ))}
            </div>
          )}
          {/* Toplam Mikro'nunki KALIR (cari borç o rakamla); kayıt KDV ile tutarsızsa KDV ile tutarlı toplam yanında. */}
          {satir(oc(tr).toplam, bilinenSayi(fatura.tutar) ? tl(fatura.tutar) : '—',
            saglama?.mikroKaydiTutarsiz && !ortakAnahtar ? (tr ? `KDV ile tutarlı toplam ${tl(saglama.kalemToplami)}` : `VAT-consistent total ${tl(saglama.kalemToplami)}`) : undefined)}
          {odemeIstenir && odemeBolumu()}
          {/* H11 (2026-10-11): başlığı OKUYABİLEN rolde bugünkü metin (çekim penceresi); OKUYAMAYAN rolde sebep yetkidir —
              «Faturaları Çek» demek o role yapamayacağı bir işi önerirdi. */}
          {belirsiz && (
            <p className="text-[11px] text-amber-600 mt-1">
              {tr
                ? 'Aynı evrak numarasıyla birden çok Mikro faturası olabilir: hangisi olduğu belirlenemedi; aşağıdaki kalemler hepsinin satırlarıdır.'
                : 'There may be more than one Mikro invoice with this document number: it could not be determined which one this is; the lines below belong to all of them.'}
            </p>
          )}
          {fatura.baslikYok && !belirsiz && (
            <p className="text-[11px] text-amber-600 mt-1">
              {baslikOkuyabilir
                ? (tr
                  ? 'Fatura başlığı Cetpa\'da yok ("Faturaları Çek" bu tarihi kapsamamış olabilir) — toplam/KDV bilinmiyor; kalemler doğrudan Mikro\'dan.'
                  : 'Invoice header not in Cetpa (the invoice pull may not cover this date) — totals/VAT unknown; lines are read directly from Mikro.')
                : (tr
                  ? 'Fatura başlık bilgisi rolünüze açık değil — belge no, toplam ve KDV gösterilmez; kalemler doğrudan Mikro\'dan.'
                  : 'Invoice header details are not available to your role — document no, total and VAT are not shown; lines are read directly from Mikro.')}
            </p>
          )}

          {/* ── Fatura kalemleri ── */}
          <div className="mt-4">
            <div className="flex items-center gap-1.5 mb-2">
              <Package size={13} className="text-gray-400" />
              <span className="text-xs font-bold text-gray-600">
                {oc(tr).kalemler}
                {kalemler?.length ? <span className="text-gray-400 font-normal"> · {kalemler.length}</span> : null}
              </span>
            </div>

            {kalemDurum === 'yukleniyor' && (
              <div className="flex items-center gap-2 text-xs text-gray-400 py-2">
                <Loader2 size={13} className="animate-spin" />{tr ? 'Kalemler yükleniyor…' : 'Loading lines…'}
              </div>
            )}

            {kalemDurum === 'hata' && (
              <div className="flex items-start gap-2 text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2">
                <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" />{kalemHata}
              </div>
            )}

            {kalemDurum === 'hazir' && kalemler?.length === 0 && (
              <p className="text-xs text-gray-400 py-2">
                {tr
                  ? 'Bu faturanın stok satırı yok — hizmet/masraf faturası olabilir.'
                  : 'No stock lines — may be a service/expense invoice.'}
              </p>
            )}

            {kalemDurum === 'hazir' && !!kalemler?.length && (
              <div className="overflow-x-auto -mx-1">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-gray-400 border-b border-gray-100">
                      <th className="text-left font-semibold py-1.5 px-1">{oc(tr).urun}</th>
                      <th className="text-right font-semibold py-1.5 px-1">{oc(tr).miktar}</th>
                      <th className="text-left font-semibold py-1.5 px-1">{oc(tr).birim}</th>
                      <th className="text-right font-semibold py-1.5 px-1">{oc(tr).brut}</th>
                      <th className="text-right font-semibold py-1.5 px-1">{tr ? 'İskonto' : 'Discount'}</th>
                      <th className="text-right font-semibold py-1.5 px-1">{tr ? 'Net' : 'Net'}</th>
                      <th className="text-right font-semibold py-1.5 px-1 whitespace-nowrap">{tr ? 'Net Birim' : 'Net Unit'}</th>
                      <th className="text-right font-semibold py-1.5 px-1">{oc(tr).kdv}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {kalemler.map((k, i) => {
                      const n = cozumler[i];
                      const sku    = String(k.sth_stok_kod ?? '');
                      const ad     = String(k.urunAdi ?? '') || sku || '—';
                      // Bilinmeyen sayı ₺0 basılmaz ('—'); net/iskonto lib/stokFiyat.satirNet (KDV ile sağlanır).
                      const miktar = bilinenSayi(k.sth_miktar) ? Number(k.sth_miktar) : null;
                      const kdv = bilinenSayi(k.sth_vergi) ? Number(k.sth_vergi) : null;
                      const fa = n?.kaynak === 'faturaAltiKdvden' || n?.kaynak === 'faturaAltiBasliktan';
                      // Mikro kaydı kendi içinde tutarsız: brüt = sth_tutar − Σisk (e-faturanın Mal Hizmet Tutarı); Mikro'nun
                      // ham tutarı tooltip'te — kullanıcı Mikro'daki rakamla karşılaştırabilsin.
                      const mikroTutarsiz = n?.kaynak === 'mikroKaydiTutarsiz';
                      const mikroTutarMetni = bilinenSayi(k.sth_tutar) ? tl(Math.abs(Number(k.sth_tutar))) : '—';
                      const mikroTutarIpucu = mikroTutarsiz
                        ? (tr ? `Mikro tutarı ${mikroTutarMetni} — satır iskontosu Mikro'da brüte bir kez daha eklenmiş; brüt = Mikro tutarı − iskonto (e-faturadaki Mal Hizmet Tutarı)`
                              : `Mikro amount ${mikroTutarMetni} — the line discount was added to the gross once more in Mikro; gross = Mikro amount − discount (Goods/Services Amount on the e-invoice)`)
                        : undefined;
                      // Birim = MİKTARIN birimi (ana birim) — Mikro miktarı ana birime çevirip saklar (canlı ölçüm 2026-09-19,
                      // bkz. server/mikro/eslemeFatura.kalemleriBirimle). Satır başka birimle GİRİLDİYSE sunucu `girisBirimi`
                      // yollar; o yalnız bilgi notudur — Miktar ve Net Birim ana birim üzerindendir.
                      const girisBirimi = typeof k.girisBirimi === 'string' && k.girisBirimi ? k.girisBirimi : null;
                      return (
                        <tr key={`${sku}-${i}`} className="border-b border-gray-50 last:border-0">
                          <td className="py-1.5 px-1 text-[#1D1D1F]">
                            <span className="font-medium">{ad}</span>
                            {sku && ad !== sku && <span className="block text-[10px] text-gray-400 font-mono">{sku}</span>}
                          </td>
                          <td className="py-1.5 px-1 text-right tabular-nums text-gray-600">
                            {miktar === null ? '—' : miktar.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                          </td>
                          {/* Birim sunucuda sto_birimX_ad'dan çözülür (2026-08-31);
                              şemada yoksa '—' — uydurma 'ADET' yazılmaz. */}
                          <td className="py-1.5 px-1 text-left text-gray-500">
                            {String(k.birim ?? '') || '—'}
                            {girisBirimi && (
                              <span className="block text-[10px] text-gray-400 whitespace-nowrap"
                                title={tr ? `Faturada ${girisBirimi} ile girilmiş; Mikro miktarı ana birime çevirip saklar — Miktar ve Net Birim ana birim üzerindendir.` : `Entered in ${girisBirimi}; Mikro stores quantity in the base unit — Quantity and Net Unit are per base unit.`}>
                                {tr ? `${girisBirimi} ile girilmiş` : `entered in ${girisBirimi}`}
                              </span>
                            )}
                          </td>
                          <td className={`py-1.5 px-1 text-right tabular-nums whitespace-nowrap ${mikroTutarsiz ? 'text-red-700' : 'text-gray-400'}`} title={mikroTutarIpucu}>
                            {mikroTutarsiz && <span role="img" aria-label={mikroTutarIpucu} className="mr-0.5">⚠</span>}
                            {n?.brut != null ? tl(n.brut) : '—'}
                          </td>
                          <td className={`py-1.5 px-1 text-right tabular-nums whitespace-nowrap ${n?.iskonto ? 'text-amber-700' : 'text-gray-300'}`}
                            title={fa ? (tr ? 'Fatura altı iskonto — satırda yazılı değil; fatura toplamından / satırın KDV\'sinden türetildi' : 'Invoice-level discount — not on the line; derived from the invoice total / line VAT') : undefined}>
                            {n?.iskonto != null ? (n.iskonto > 0 ? `−${tl(n.iskonto)}` : tl(0)) : '—'}
                          </td>
                          <td className="py-1.5 px-1 text-right tabular-nums font-semibold text-[#1D1D1F]">{n?.net != null ? tl(n.net) : '—'}</td>
                          {/* Net birim fiyat = iskonto düşülmüş net ÷ miktar (lib/stokFiyat.kalemleriCoz — KDV HARİÇ). Miktarı 0/bilinmeyen
                              satırda (fiyat farkı) '—'. 2 ondalık net tutarı geri üretmiyorsa 4 ondalık basılır (birimFiyatOndaligi). */}
                          <td className="py-1.5 px-1 text-right tabular-nums text-[#1D1D1F] whitespace-nowrap"
                            title={tr ? 'İskonto düşülmüş net tutar ÷ miktar (KDV hariç) — Birim sütunundaki birim başına' : 'Net amount after discount ÷ quantity (excl. VAT) — per the unit shown'}>
                            {n?.birimFiyat != null ? paraYaz(n.birimFiyat, { ondalik: birimFiyatOndaligi(n.birimFiyat, n.miktar, n.net) }) : '—'}
                          </td>
                          <td className="py-1.5 px-1 text-right tabular-nums text-gray-500">{kdv === null ? '—' : tl(kdv)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {saglama && ortakAnahtar && (
                  <p className="mt-2 text-[11px] rounded-lg px-2.5 py-1.5 text-gray-600 bg-gray-50 border border-gray-200">
                    {tr
                      ? "Mikro'da bu evrak numarasıyla BİRDEN ÇOK fatura başlığı var; yukarıdaki kalemler hepsinin ortak satırları. Sağlama yapılmadı — matrah ve KDV bu faturanın başlığından."
                      : 'Mikro has MORE THAN ONE invoice header with this number; the lines above are shared by all of them. No reconciliation — base and VAT come from this invoice\'s header.'}
                  </p>
                )}
                {saglama && saglamaDurum === 'yesil' && (
                  <p className="mt-2 text-[11px] rounded-lg px-2.5 py-1.5 text-emerald-700 bg-emerald-50">
                    {tr ? `✓ Sağlama: kalem neti ${tl(saglama.net)}${masrafMetni(saglama)} + KDV ${tl(saglama.kdv)} = fatura toplamı ${tl(saglama.kalemToplami)}${saglama.iskonto > 0 ? ` (iskonto −${tl(saglama.iskonto)} düşülmüş)` : ''}` : `✓ Check: line net ${tl(saglama.net)}${masrafMetni(saglama)} + VAT ${tl(saglama.kdv)} = invoice total ${tl(saglama.kalemToplami)}${saglama.iskonto > 0 ? ` (discount −${tl(saglama.iskonto)} deducted)` : ''}`}
                  </p>
                )}
                {saglama && saglamaDurum === 'mikroTutarsiz' && (
                  <p className="mt-2 text-[11px] rounded-lg px-2.5 py-1.5 text-red-700 bg-red-50 border border-red-200">
                    {tr
                      ? `Mikro kaydı KDV ile TUTARSIZ: kalem neti ${tl(saglama.net)}${masrafMetni(saglama)} + KDV ${tl(saglama.kdv)} = ${tl(saglama.kalemToplami)}; Mikro'daki fatura toplamı ${tl(Math.abs(Number(fatura.tutar)))} — fark ${tl(Math.abs(saglama.fark))}: satır iskontosu Mikro'da brüte bir kez daha eklenmiş. Net tutarlar iskontolu (KDV ile sağlanan) gösteriliyor; faturayı Mikro'da düzeltin.`
                      : `Mikro record INCONSISTENT with VAT: line net ${tl(saglama.net)}${masrafMetni(saglama)} + VAT ${tl(saglama.kdv)} = ${tl(saglama.kalemToplami)}; invoice total in Mikro ${tl(Math.abs(Number(fatura.tutar)))} — diff ${tl(Math.abs(saglama.fark))}: the line discount was added to the gross once more in Mikro. Net amounts are shown after discount (reconciled with VAT); correct the invoice in Mikro.`}
                  </p>
                )}
                {saglama && saglamaDurum === 'toplamTutuyor' && (
                  <p className="mt-2 text-[11px] rounded-lg px-2.5 py-1.5 text-amber-700 bg-amber-50 border border-amber-200">
                    {/* TEK kutu: oranı bilinen satır ÖLÇÜLDÜ ve uymadıysa kesin hüküm ("tutmuyor"), "doğrulanamadı" değil. Son seçeneğe
                        YALNIZ mikroFazlasi > 0 iken ulaşılır (yoksa durum yeşildir): satır KDV'si o durumda ZATEN doğrulanmıştır —
                        gerekçe asıl bulguyu (Mikro'nun fazlası) söyler (tur 3, 2026-09-28; eskiden "satır KDV'si doğrulanamadı"). */}
                    {tr
                      ? `Toplam tutuyor (kalem neti ${tl(saglama.net)}${masrafMetni(saglama)} + KDV ${tl(saglama.kdv)} = fatura toplamı ${tl(saglama.kalemToplami)}), ancak ${
                        kdvUyumsuz > 0 ? `${kdvUyumsuz} kalemde KDV satırın KDV oranıyla tutmuyor — Mikro kaydını kontrol edin.`
                        : ciftBelirsiz > 0 ? `${ciftBelirsiz} kalemde iskontonun Mikro'da brüte bir kez daha eklenip eklenmediği satırdan ayırt edilemiyor — e-faturayla karşılaştırın.`
                        : `Mikro'da ${tl(saglama.mikroFazlasi ?? 0)} satır iskontosu brüte bir kez daha eklenmiş (kalem netleri KDV ile sağlandı, iskontolu gösteriliyor); Mikro'daki fatura toplamı bu fazlayı tam açıklamıyor (fark ${tl(Math.abs(saglama.fark))}) — faturayı e-faturayla karşılaştırıp Mikro'da düzeltin.`}`
                      : `Total matches (line net ${tl(saglama.net)}${masrafMetni(saglama)} + VAT ${tl(saglama.kdv)} = invoice total ${tl(saglama.kalemToplami)}), but ${
                        kdvUyumsuz > 0 ? `VAT on ${kdvUyumsuz} line(s) does not match the line's VAT rate — check the Mikro record.`
                        : ciftBelirsiz > 0 ? `on ${ciftBelirsiz} line(s) it cannot be told from the line whether Mikro added the discount to the gross once more — compare with the e-invoice.`
                        : `in Mikro ${tl(saglama.mikroFazlasi ?? 0)} of line discount was added to the gross once more (line nets reconciled with VAT, shown after discount); the invoice total in Mikro does not fully account for this excess (diff ${tl(Math.abs(saglama.fark))}) — compare with the e-invoice and correct it in Mikro.`}`}
                  </p>
                )}
                {saglama && saglamaDurum === 'tutmuyor' && (
                  <p className="mt-2 text-[11px] rounded-lg px-2.5 py-1.5 text-amber-700 bg-amber-50 border border-amber-200">
                    {tr ? `Sağlama TUTMUYOR: kalem neti + KDV = ${tl(saglama.kalemToplami)}, fatura toplamı ${tl(Math.abs(Number(fatura.tutar)))} (fark ${tl(saglama.fark)})${saglama.eksik > 0 ? ` · ${saglama.eksik} alan okunamadı` : ''} — iskonto/masraf dağılımı bu faturada doğrulanamadı.` : `Check FAILED: line net + VAT = ${tl(saglama.kalemToplami)}, invoice total ${tl(Math.abs(Number(fatura.tutar)))} (diff ${tl(saglama.fark)})${saglama.eksik > 0 ? ` · ${saglama.eksik} unreadable fields` : ''} — discount/charge allocation could not be verified for this invoice.`}
                  </p>
                )}
                {/* Başlık hakeminin sağlaması döngüsel olabilir; satır KDV'sinin pntr oranına uyması BAĞIMSIZ güvenlik ağı. */}
                {kdvUyumsuz > 0 && saglamaDurum !== 'toplamTutuyor' && (
                  <p className="mt-1.5 text-[11px] rounded-lg px-2.5 py-1.5 text-amber-700 bg-amber-50 border border-amber-200">
                    {tr
                      ? `${kdvUyumsuz} kalemde KDV, satırın KDV oranıyla tutmuyor — Mikro kaydını kontrol edin.`
                      : `VAT on ${kdvUyumsuz} line(s) does not match the line's VAT rate — check the Mikro record.`}
                  </p>
                )}
                {ciftBelirsiz > 0 && kdvUyumsuz === 0 && saglamaDurum !== 'toplamTutuyor' && (
                  <p className="mt-1.5 text-[11px] rounded-lg px-2.5 py-1.5 text-amber-700 bg-amber-50 border border-amber-200">
                    {tr
                      ? `${ciftBelirsiz} kalemde iskontonun Mikro'da brüte bir kez daha eklenip eklenmediği satırdan ayırt edilemiyor — e-faturayla karşılaştırın.`
                      : `On ${ciftBelirsiz} line(s) it cannot be told from the line whether Mikro added the discount to the gross once more — compare with the e-invoice.`}
                  </p>
                )}
              </div>
            )}
          </div>

          {hata && (
            <div className="mt-3 flex items-start gap-2 text-xs text-red-700 bg-red-50 rounded-xl px-3 py-2">
              <AlertTriangle size={13} className="mt-0.5 flex-shrink-0" />{hata}
            </div>
          )}

          {/* Not indirme düğmelerini açıklar — düğmesi çizilmeyen rolde (kapıdan geçemiyor) not da çizilmez. */}
          {(pdfIndirebilir || xmlIndirebilir) && !fatura.uuid && !fatura.baslikYok && (
            <div className="mt-3 text-xs text-amber-800 bg-amber-50 rounded-xl px-3 py-2">
              {tr
                ? 'Bu faturanın GİB belge kimliği (UUID) yok — e-belge olarak gönderilmemiş olabilir. XML çekilemez; PDF Mikro belge numarasıyla denenir.'
                : 'No GİB document id (UUID) — may not have been sent as an e-document. XML unavailable; PDF is attempted by document id.'}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 p-5 border-t border-gray-100 flex-shrink-0">
          <button onClick={onClose} className="apple-button-secondary px-4 py-2 text-sm">{oc(tr).kapat}</button>
          {/* İ3 — ölü düğme yok: rol indirme kapısından geçemiyorsa düğme ÇİZİLMEZ (istek de atılmaz; servis aynı soruyu kendisi de sorar). */}
          {pdfIndirebilir && (
            <button
              onClick={() => void indir('pdf')}
              disabled={!!indiriliyor || (fatura.baslikYok === true && !fatura.uuid)}
              title={belirsiz ? (tr ? 'Fatura belirlenemediği için PDF çekilemez' : 'PDF unavailable: the invoice could not be identified') : fatura.baslikYok && !fatura.uuid ? (tr ? "Fatura başlığı Cetpa'da yok — belge kimliği bilinmiyor, PDF çekilemez (önce \"Faturaları Çek\")" : 'Invoice header not in Cetpa — document id unknown, PDF unavailable') : undefined}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-gray-200 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-50"
            >
              {indiriliyor === 'pdf' ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
              PDF
            </button>
          )}
          {xmlIndirebilir && (
            <button
              onClick={() => void indir('xml')}
              disabled={!!indiriliyor || !fatura.uuid}
              title={!fatura.uuid ? (tr ? 'UUID yok — XML çekilemez' : 'No UUID') : (tr ? 'XML — belgenin yasal aslı' : 'XML — legal original')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {indiriliyor === 'xml' ? <Loader2 size={14} className="animate-spin" /> : <FileCode size={14} />}
              XML
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
