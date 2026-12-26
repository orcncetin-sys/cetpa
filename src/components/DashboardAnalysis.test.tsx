/**
 * DashboardAnalysis.test.tsx: «Gemini ile Analiz Et» penceresi. Hata nedeni ekrana çıkar, yeniden denenir,
 * eski istek yeni sonucu ezmez. Yalnız `analyzeDashboard` ve animasyon tuvali sahtedir; `AiHatasi` gerçektir.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('../firebase', () => ({ auth: { currentUser: null } }));
// jsdom'da tuval yok; animasyon bu dosyanın konusu değil.
vi.mock('thinking-orbs', () => ({ ThinkingOrb: () => null }));
const analiz = vi.hoisted(() => vi.fn());
vi.mock('../services/geminiService', async (asil) => ({ ...(await asil<typeof import('../services/geminiService')>()), analyzeDashboard: analiz }));

import DashboardAnalysis from './DashboardAnalysis';
import { AiHatasi } from '../services/geminiService';
import type { PanoAnalizGirdisi } from '../utils/pano/analizOzeti';

const veri: PanoAnalizGirdisi = { orders: [], leads: [], inventory: [], revenue: 0 };

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); analiz.mockReset(); });

const anaDugme = (dil: 'tr' | 'en' = 'tr') => screen.getByRole('button', { name: dil === 'tr' ? 'Gemini ile Analiz Et' : 'Analyze with Gemini' });
async function ac(dil: 'tr' | 'en' = 'tr') {
  render(<DashboardAnalysis data={veri} currentLanguage={dil} />);
  await act(async () => { fireEvent.click(anaDugme(dil)); });
}
/** Elle çözülen istek. */
function bekleyen() {
  let coz!: (s: string) => void;
  let reddet!: (e: unknown) => void;
  const soz = new Promise<string>((c, r) => { coz = c; reddet = r; });
  return { soz, coz, reddet };
}

describe('başarı', () => {
  it('yanıt Markdown olarak çizilir; veri ve dil servise geçer; hata kutusu yok', async () => {
    analiz.mockResolvedValue('## Başlık\n\n**kalın** metin');
    await ac();
    expect(screen.getByRole('heading', { name: 'Başlık' })).toBeTruthy();
    expect(screen.getByText('kalın').tagName).toBe('STRONG');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(analiz).toHaveBeenCalledWith(veri, { dil: 'tr' });
  });

  it.each([
    ['tr' as const, 'Gemini ile hazırlanan özet rapor.'],
    ['en' as const, 'Summary report prepared with Gemini.'],
  ])('alt başlık model sürümü söylemez (%s)', async (dil, metin) => {
    analiz.mockResolvedValue('rapor');
    await ac(dil);
    const altBaslik = screen.getByText(metin);
    expect(altBaslik.textContent).toBe(metin);
    expect(document.body.textContent).not.toMatch(/3\.1|\bPro\b/);
    expect(analiz).toHaveBeenCalledWith(veri, { dil });
  });
});

describe('hata nedeni', () => {
  it.each([
    ['401', new AiHatasi(401, 'Unauthorized'), 'Oturum süresi dolmuş olabilir. Yeniden giriş yapın.'],
    ['429', new AiHatasi(429, 'Too many'), 'Çok fazla istek gönderildi. Biraz sonra yeniden deneyin.'],
    ['503 yapılandırılmamış', new AiHatasi(503, 'AI is not configured.'), 'Yapay zekâ yapılandırılmamış. Ayarlar → AI bölümünden Gemini anahtarını girin.'],
    ['2xx', new AiHatasi(200, null), 'Gemini boş ya da okunamayan yanıt döndürdü.'],
    ['sunucu iletisi', new AiHatasi(504, 'Gemini süresinde yanıt vermedi.'), 'Gemini süresinde yanıt vermedi.'],
    ['503 başka neden', new AiHatasi(503, 'Sunucu meşgul.'), 'Sunucu meşgul.'],
    ['iletisiz', new AiHatasi(500, null), 'Sunucu yanıt vermedi (HTTP 500).'],
    ['oturum yok', new Error('Not authenticated'), 'Oturum bulunamadı. Yeniden giriş yapın.'],
    ['ağ', new TypeError('Failed to fetch'), 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edin.'],
  ])('TR: %s', async (_ad, e, metin) => {
    analiz.mockRejectedValue(e);
    await ac();
    const kutu = screen.getByRole('alert');
    expect(kutu.querySelector('h3')?.textContent).toBe('Analiz yapılamadı');
    expect(kutu.querySelector('p')?.textContent).toBe(metin);
    expect(document.querySelector('.markdown-body')).toBeNull();
  });

  it.each([
    ['401', new AiHatasi(401, null), 'Your session may have expired. Please sign in again.'],
    ['429', new AiHatasi(429, null), 'Too many requests. Please try again shortly.'],
    ['503', new AiHatasi(503, 'AI is not configured.'), 'AI is not configured. Enter the Gemini key under Settings → AI.'],
    ['2xx', new AiHatasi(200, null), 'Gemini returned an empty or unreadable response.'],
    ['iletisiz', new AiHatasi(500, null), 'The server did not respond (HTTP 500).'],
    ['oturum yok', new Error('Not authenticated'), 'No session found. Please sign in again.'],
    ['ağ', new TypeError('Failed to fetch'), 'Could not reach the server. Check your connection.'],
  ])('EN: %s', async (_ad, e, metin) => {
    analiz.mockRejectedValue(e);
    await ac('en');
    const kutu = screen.getByRole('alert');
    expect(kutu.querySelector('h3')?.textContent).toBe('Analysis failed');
    expect(kutu.querySelector('p')?.textContent).toBe(metin);
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('sunucu iletisi Markdown olarak yorumlanmaz', async () => {
    analiz.mockRejectedValue(new AiHatasi(502, 'AI çağrısı başarısız: **kalın** [bağ](x)'));
    await ac();
    expect(screen.getByText('AI çağrısı başarısız: **kalın** [bağ](x)')).toBeTruthy();
    expect(screen.getByRole('alert').querySelector('strong, a')).toBeNull();
  });
});

describe('yeniden deneme ve yarış', () => {
  it('«Yeniden dene» ikinci çağrıyı yapar; sürerken hata temizlenir, başarıda kutu kalkar', async () => {
    const ikinci = bekleyen();
    analiz.mockRejectedValueOnce(new AiHatasi(500, null)).mockReturnValueOnce(ikinci.soz);
    await ac();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Yeniden dene' })); });
    expect(analiz).toHaveBeenCalledTimes(2);
    expect(analiz.mock.calls[1]).toEqual([veri, { dil: 'tr' }]);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Veriler Analiz Ediliyor...')).toBeTruthy();
    await act(async () => { ikinci.coz('yeni rapor'); });
    expect(screen.getByText('yeni rapor')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('istek sürerken kapat ve yeniden aç: ikinci istek gitmez', async () => {
    const ilk = bekleyen();
    analiz.mockReturnValue(ilk.soz);
    await ac();
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Kapat' })); });
    await waitFor(() => expect(screen.queryByText('Stratejik Dashboard Analizi')).toBeNull());
    await act(async () => { fireEvent.click(anaDugme()); });
    expect(analiz).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Veriler Analiz Ediliyor...')).toBeTruthy();
    await act(async () => { ilk.coz('tek rapor'); });
    expect(screen.getByText('tek rapor')).toBeTruthy();
  });

  // Aynı çizimde iki tıklama: ikisi de «yüklenmiyor» görür ve iki istek gider. Sıra numarası son isteği tutar.
  it.each([
    ['sonuç', (i: ReturnType<typeof bekleyen>) => i.coz('ESKİ')],
    ['hata', (i: ReturnType<typeof bekleyen>) => i.reddet(new AiHatasi(500, null))],
  ])('geç dönen eski isteğin %s yeni sonucu ezmez', async (_ad, bitir) => {
    const eski = bekleyen();
    const yeni = bekleyen();
    analiz.mockReturnValueOnce(eski.soz).mockReturnValueOnce(yeni.soz);
    render(<DashboardAnalysis data={veri} />);
    const dugme = anaDugme();
    await act(async () => { fireEvent.click(dugme); fireEvent.click(dugme); });
    expect(analiz).toHaveBeenCalledTimes(2);
    await act(async () => { yeni.coz('YENİ'); });
    await act(async () => { bitir(eski); });
    expect(screen.getByText('YENİ')).toBeTruthy();
    expect(screen.queryByText('ESKİ')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('geç dönen eski istek yeni isteğin yükleniyor durumunu kapatmaz', async () => {
    const eski = bekleyen();
    analiz.mockReturnValueOnce(eski.soz).mockReturnValueOnce(bekleyen().soz);
    render(<DashboardAnalysis data={veri} />);
    const dugme = anaDugme();
    await act(async () => { fireEvent.click(dugme); fireEvent.click(dugme); });
    await act(async () => { eski.coz('ESKİ'); });
    expect(screen.getByText('Veriler Analiz Ediliyor...')).toBeTruthy();
  });
});
