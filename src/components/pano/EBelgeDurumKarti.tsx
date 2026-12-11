/**
 * EBelgeDurumKarti — Pano'daki hızlı durum şeridinin «E-Belge» kartı (rol kararları inceleme düzeltmesi, 2026-10-17).
 *
 * Kart e-Belge sekmesine götürür. H2'den (2026-10-11) sonra Satış ve Lojistik o sekmeyi GÖRMEZ; kart onlarda çizilseydi
 * tıklama App.tsx'in sessiz geri çevirmesine düşer, panoya döner ve hiçbir mesaj çıkmazdı (ölü giriş). Bu yüzden kart
 * sekmeye erişemeyen rolde ÇİZİLMEZ.
 *
 * Koşul rol adı taşımaz: sekme tablosundan (`canAccess`, App.tsx TAB_PERMISSIONS) sorulur. Nitelik ZORUNLU — isteğe
 * bağlı olsaydı çağıran onu geçirmeyi unutabilir, kart yine herkese çizilirdi («yazıldı ama bağlanmadı» sınıfı).
 * Çit + davranış: EBelgeDurumKarti.test.tsx. Şeridin öteki kartları (Kasa / Vergi / Bakım) ayrı karar, bu bileşende değil.
 *
 * GERÇEK DURUM (şartname «e-belge gece» EG9, 08.12.2026): kart eskiden `gibConnected` depo alanını okuyordu; o alanı HİÇBİR
 * kod yazmıyordu, kart her zaman «GİB Bağlı Değil» gösteriyordu. Artık sunucunun yazdığı son GİB durum sorgusu sonucunu
 * okur (`useEBelgeOzeti` → `gibSorguDurumu`): başarılı ve taze → «GİB bağlı»; başarılı ama 36 saatten eski → kehribar;
 * başarısız → kırmızı + tarih; hiç sorgu yok → «Henüz sorgulanmadı»; yükleniyor / alınamadı → «—» («bağlı değil» DENMEZ).
 *
 * İKİ KATMAN: dış bileşen yalnız sekme kapısını sorar (`canAccess` render başına TEK çağrı); kanca kapıdan sonra çizilen iç
 * bileşendedir. Rol açılışta varsayılandan gerçeğe döner: kanca erken dönüşten sonra aynı bileşende çağrılsaydı kanca sayısı
 * render'lar arasında değişir, React hata fırlatırdı. İsteğin kendi koşulu kancadaki uç kapısıdır (ortak tablo).
 */
import { FileText } from 'lucide-react';
import { dc } from '../../i18n/dashboard';
import { useEBelgeOzeti } from '../../hooks/useEBelgeOzeti';
import { gibSorguDurumu, kisaZaman } from '../../utils/ebelge/ebelgeOzeti';

interface Props {
  /** Sekme erişimi — App.tsx'in `canAccess`'i (tam + salt okunur). Kart yalnız `canAccess('ebelge')` doğruysa çizilir. */
  canAccess: (tab: string) => boolean;
  setActiveTab: (tab: string) => void;
  currentLanguage: 'tr' | 'en';
}

type Ton = 'yesil' | 'kehribar' | 'kirmizi' | 'gri';
const TON: Record<Ton, { nokta: string; metin: string }> = {
  yesil: { nokta: 'bg-green-500 animate-pulse', metin: 'text-green-600' },
  kehribar: { nokta: 'bg-amber-500', metin: 'text-amber-600' },
  kirmizi: { nokta: 'bg-red-400', metin: 'text-red-500' },
  gri: { nokta: 'bg-gray-300', metin: 'text-gray-400' },
};

export default function EBelgeDurumKarti({ canAccess, setActiveTab, currentLanguage }: Props) {
  if (!canAccess('ebelge')) return null;
  return <EBelgeDurumKartiIci setActiveTab={setActiveTab} currentLanguage={currentLanguage} />;
}

function EBelgeDurumKartiIci({ setActiveTab, currentLanguage }: Omit<Props, 'canAccess'>) {
  const [ozet] = useEBelgeOzeti();
  if (ozet.tur === 'yetkiYok') return null;
  const m = dc(currentLanguage);
  const g = ozet.tur === 'geldi' ? gibSorguDurumu(ozet.ozet.durumSorgu, Date.now()) : null;
  const gorunum: { ana: string; alt: string; ton: Ton } =
    g === null ? { ana: '—', alt: ozet.tur === 'yukleniyor' ? m.veri_yukleniyor : m.gib_durum_alinamadi, ton: 'gri' }
    : g.tur === 'yok' ? { ana: m.gib_henuz_sorgulanmadi, alt: m.gib_gece_sorgusu_bekleniyor, ton: 'gri' }
    : g.tur === 'bagli' ? { ana: m.gib_bagli, alt: `${m.gib_son_sorgu} ${kisaZaman(g.zaman)}`, ton: 'yesil' }
    : g.tur === 'bayat' ? { ana: `${m.gib_son_sorgu} ${g.gun} ${m.gib_gun_once}`, alt: kisaZaman(g.zaman), ton: 'kehribar' }
    : { ana: m.gib_son_sorgu_basarisiz, alt: kisaZaman(g.zaman), ton: 'kirmizi' };
  return (
    <button onClick={() => setActiveTab('ebelge')} className="apple-card p-4 text-left hover:shadow-md hover:scale-[1.01] transition-all group flex flex-col min-h-[120px]">
      <div className="flex items-center gap-2 mb-2">
        <div className="w-7 h-7 rounded-lg bg-indigo-50 flex items-center justify-center flex-shrink-0">
          <FileText className="w-3.5 h-3.5 text-indigo-600" />
        </div>
        <span className="text-xs font-bold text-gray-500 uppercase truncate">{m.e_belge}</span>
      </div>
      <p className="text-xl font-bold text-gray-900 mt-auto leading-tight">{gorunum.ana}</p>
      <p className="text-[10px] text-gray-400 mt-0.5 truncate">{m.e_fatura_e_arsiv_e_irsaliye}</p>
      <div className="flex items-center gap-1 mt-1.5">
        <span className={`w-1.5 h-1.5 rounded-full ${TON[gorunum.ton].nokta}`} />
        <span className={`text-[10px] font-semibold ${TON[gorunum.ton].metin}`}>{gorunum.alt}</span>
      </div>
    </button>
  );
}
