import { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Brain, Sparkles, X, Loader2, TrendingUp, AlertCircle } from 'lucide-react';
import { ThinkingOrb } from 'thinking-orbs';
import Markdown from 'react-markdown';
import { AiHatasi, analyzeDashboard } from '../services/geminiService';
import type { PanoAnalizGirdisi } from '../utils/pano/analizOzeti';
import { oc } from '../i18n/ortak';

interface DashboardAnalysisProps {
  data: PanoAnalizGirdisi;
  /** EN modunda düğme/modal Türkçe kalıyordu (2026-08-31 kullanıcı bildirimi:
   *  "gemini translate forgot") — bileşen dile bağlandı. */
  currentLanguage?: string;
}

/** Hatanın ekrana basılan nedeni. DÜZ metin: sunucu iletisi Markdown olarak yorumlanmaz. Sıra önemli (ilk eşleşen kazanır). */
function hataMetni(e: unknown, tr: boolean): string {
  if (e instanceof AiHatasi) {
    if (e.kod === 401) return tr ? 'Oturum süresi dolmuş olabilir. Yeniden giriş yapın.' : 'Your session may have expired. Please sign in again.';
    if (e.kod === 429) return tr ? 'Çok fazla istek gönderildi. Biraz sonra yeniden deneyin.' : 'Too many requests. Please try again shortly.';
    if (e.kod === 503 && e.sunucuIletisi?.includes('not configured')) {
      return tr ? 'Yapay zekâ yapılandırılmamış. Ayarlar → AI bölümünden Gemini anahtarını girin.' : 'AI is not configured. Enter the Gemini key under Settings → AI.';
    }
    if (e.kod >= 200 && e.kod < 300) return tr ? 'Gemini boş ya da okunamayan yanıt döndürdü.' : 'Gemini returned an empty or unreadable response.';
    if (e.sunucuIletisi) return e.sunucuIletisi;
    return tr ? `Sunucu yanıt vermedi (HTTP ${e.kod}).` : `The server did not respond (HTTP ${e.kod}).`;
  }
  if (e instanceof Error && e.message === 'Not authenticated') return tr ? 'Oturum bulunamadı. Yeniden giriş yapın.' : 'No session found. Please sign in again.';
  return tr ? 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.' : 'Could not reach the server. Check your connection.';
}

export default function DashboardAnalysis({ data, currentLanguage = 'tr' }: DashboardAnalysisProps) {
  const tr = currentLanguage === 'tr';
  const [isOpen, setIsOpen] = useState(false);
  const [analysis, setAnalysis] = useState<string | null>(null);
  const [hata, setHata] = useState<{ neden: unknown } | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  /** Son isteğin numarası: yalnız onun sonucu / hatası duruma yazılır. */
  const sira = useRef(0);

  const analizEt = async () => {
    const no = ++sira.current;
    setIsLoading(true);
    setAnalysis(null);
    setHata(null);
    try {
      const result = await analyzeDashboard(data, { dil: tr ? 'tr' : 'en' });
      if (no === sira.current) setAnalysis(result);
    } catch (error) {
      console.error(error);
      if (no === sira.current) setHata({ neden: error });
    } finally {
      if (no === sira.current) setIsLoading(false);
    }
  };

  const handleAnalyze = () => {
    setIsOpen(true);
    // İstek sürerken ikinci istek gönderilmez; yalnız pencere açılır.
    if (!isLoading) void analizEt();
  };

  return (
    <>
      <button
        onClick={handleAnalyze}
        className="apple-button-primary flex items-center gap-2 bg-gradient-to-r from-purple-600 to-[#ff4000] hover:from-purple-700 hover:to-[#e63900] shadow-lg shadow-purple-500/20"
      >
        <Sparkles className="w-4 h-4" />
        {tr ? 'Gemini ile Analiz Et' : 'Analyze with Gemini'}
      </button>

      <AnimatePresence>
        {isOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              className="bg-white rounded-3xl shadow-2xl w-full max-w-4xl max-h-[85vh] overflow-hidden flex flex-col"
            >
              <div className="p-6 border-b border-gray-100 flex justify-between items-center bg-gray-50/50">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-purple-100 rounded-xl">
                    <Brain className="w-6 h-6 text-purple-600" />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-gray-900">{tr ? 'Stratejik Dashboard Analizi' : 'Strategic Dashboard Analysis'}</h2>
                    <p className="text-sm text-gray-500">{tr ? 'Gemini ile hazırlanan özet rapor.' : 'Summary report prepared with Gemini.'}</p>
                  </div>
                </div>
                <button onClick={() => setIsOpen(false)} className="p-2 hover:bg-gray-200 rounded-full transition-colors">
                  <X className="w-5 h-5 text-gray-500" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-8">
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center h-64 space-y-4">
                    {/* ThinkingOrb (thinking-orbs, 2026-09-04): dönen spinner yerine
                        işin TÜRÜNÜ anlatan animasyon — 'solving' hesaplama/çıkarım
                        yapıldığını gösterir. Canvas tabanlı, tema-duyarlı (auto),
                        sıfır bağımlılık. Uzun süren AI çağrısında "takıldı mı?"
                        hissini azaltır. */}
                    <ThinkingOrb
                      state="solving" size={64} theme="light"
                      aria-label={tr ? 'Veriler analiz ediliyor' : 'Analyzing data'}
                    />
                    <div className="text-center">
                      <p className="text-lg font-medium text-gray-900">{tr ? 'Veriler Analiz Ediliyor...' : 'Analyzing data…'}</p>
                      <p className="text-sm text-gray-500">{tr ? 'Yüksek düşünme modu aktif. Bu işlem biraz zaman alabilir.' : 'High-reasoning mode active. This may take a moment.'}</p>
                    </div>
                  </div>
                ) : hata ? (
                  <div role="alert" className="flex flex-col items-center justify-center h-64 space-y-4 text-center">
                    <AlertCircle className="w-8 h-8 text-red-500" />
                    <div>
                      <h3 className="text-lg font-medium text-gray-900">{tr ? 'Analiz yapılamadı' : 'Analysis failed'}</h3>
                      <p className="text-sm text-gray-500">{hataMetni(hata.neden, tr)}</p>
                    </div>
                    <button onClick={() => void analizEt()} disabled={isLoading} className="apple-button-secondary px-8">
                      {tr ? 'Yeniden dene' : 'Try again'}
                    </button>
                  </div>
                ) : (
                  <div className="prose prose-purple max-w-none">
                    <div className="markdown-body">
                      <Markdown>{analysis || ''}</Markdown>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-6 border-t border-gray-100 bg-gray-50/50 flex justify-between items-center">
                <div className="flex items-center gap-4 text-xs text-gray-400">
                  <div className="flex items-center gap-1">
                    <TrendingUp className="w-3 h-3" /> {tr ? 'Canlı Veri' : 'Live Data'}
                  </div>
                  <div className="flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" /> {tr ? 'Stratejik Öneriler' : 'Strategic Insights'}
                  </div>
                </div>
                <button
                  onClick={() => setIsOpen(false)}
                  className="apple-button-secondary px-8"
                >
                  {oc(tr).kapat}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
