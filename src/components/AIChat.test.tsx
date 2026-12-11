// @vitest-environment jsdom
/**
 * AIChat.test.tsx — sohbet penceresi hata NEDENİNİ gösterir, ölçmediği durumu («Çevrimiçi») yazmaz (08.12.2026).
 *
 * NEDEN VAR: canlıda Gemini yanıt vermezken (bekçi `ai_gemini`: zaman aşımı) pencere başlığında koşulsuz yeşil «Çevrimiçi»
 * yazıyordu ve her hatada yalnız «Üzgünüm, şu an yanıt veremiyorum.» çıkıyordu. Sunucu nedeni gövdede `{ error }` olarak
 * döndürür (aiRoutes: 503 yapılandırılmamış, `geminiHataMesaji` Türkçe metni, 403 iki adımlı doğrulama); istemci onu atıyordu.
 *
 * KİLİTLENEN:
 *   1. `!res.ok` → iletide sunucunun `error` metni; gövde JSON değilse (vekil sunucu HTML'i) «HTTP <kod>».
 *   2. Ağ hatası / oturum yok → hatanın kendi metni.
 *   3. Başlıkta «Çevrimiçi» YOK (durum ölçülmüyor).
 *   4. Başarılı yanıt aynen basılır (değişmedi).
 * Mutasyon (yapılıp geri alındı, raporda): `!res.ok` dalı eski `AI proxy <kod>` + sabit metne döndürülünce 1 ve 2 kırmızı;
 * «Çevrimiçi» satırı geri konunca 3 kırmızı.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import AIChat from './AIChat';

vi.mock('../firebase', () => ({ auth: { currentUser: { getIdToken: async () => 'belirtec' } } }));

const jsonYanit = (govde: unknown, kod = 200): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
let yanit: () => Response | Promise<Response> = () => jsonYanit({ text: 'Merhaba' });
const agIstegi = vi.fn((_girdi: RequestInfo | URL, _init?: RequestInit) => Promise.resolve().then(() => yanit()));
const bekle = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };

let kaydirmaOnceki: PropertyDescriptor | undefined;
beforeEach(() => {
  yanit = () => jsonYanit({ text: 'Merhaba' });
  agIstegi.mockClear();
  vi.stubGlobal('fetch', agIstegi);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // jsdom'da `scrollIntoView` yok; AIChat ileti listesini kaydırır (kalıp: YeniSurumSeridi.test.tsx).
  kaydirmaOnceki = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, writable: true, value: vi.fn() });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  if (kaydirmaOnceki) Object.defineProperty(Element.prototype, 'scrollIntoView', kaydirmaOnceki);
  else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

/** Pencereyi açar, iletiyi yazıp gönderir, yanıtın işlenmesini bekler. */
async function sor(metin: string, dil: 'tr' | 'en' = 'tr'): Promise<void> {
  const { container } = render(<AIChat currentLanguage={dil} />);
  const acmaDugmesi = container.querySelector('button');
  if (!acmaDugmesi) throw new Error('açma düğmesi yok');
  fireEvent.click(acmaDugmesi);
  const kutu = await screen.findByPlaceholderText(dil === 'tr' ? 'Mesajınızı yazın...' : 'Type your message...');
  fireEvent.change(kutu, { target: { value: metin } });
  const gonder = kutu.parentElement?.querySelector('button');
  if (!gonder) throw new Error('gönder düğmesi yok');
  fireEvent.click(gonder);
  await bekle();
}

describe('AIChat — hata nedeni ve durum satırı', () => {
  it('503 «yapılandırılmamış»: sunucunun nedeni iletide görünür', async () => {
    yanit = () => jsonYanit({ error: 'AI service not configured. Enter your Gemini API key in Settings → AI.' }, 503);
    await sor('en iyi müşteri kim?');
    expect(screen.getByText('Üzgünüm, şu an yanıt veremiyorum: AI service not configured. Enter your Gemini API key in Settings → AI.')).toBeInTheDocument();
  });

  it('502 Gemini hatası: `geminiHataMesaji` Türkçe metni aynen görünür', async () => {
    yanit = () => jsonYanit({ error: 'AI çağrısı başarısız: The operation was aborted due to timeout' }, 502);
    await sor('stok riski var mı?');
    expect(screen.getByText('Üzgünüm, şu an yanıt veremiyorum: AI çağrısı başarısız: The operation was aborted due to timeout')).toBeInTheDocument();
  });

  it('403 iki adımlı doğrulama: neden görünür', async () => {
    yanit = () => jsonYanit({ error: 'İki faktörlü doğrulama gerekli.', mfaRequired: true }, 403);
    await sor('nakit durumu?');
    expect(screen.getByText('Üzgünüm, şu an yanıt veremiyorum: İki faktörlü doğrulama gerekli.')).toBeInTheDocument();
  });

  it('gövde JSON değilse (vekil sunucu HTML hata sayfası) «HTTP <kod>» yazılır', async () => {
    yanit = () => new Response('<html><body>502 Bad Gateway</body></html>', { status: 502, headers: { 'Content-Type': 'text/html' } });
    await sor('geciken sipariş?');
    expect(screen.getByText('Üzgünüm, şu an yanıt veremiyorum: HTTP 502')).toBeInTheDocument();
  });

  it('`error` metin değilse (boş / nesne) «HTTP <kod>» yazılır', async () => {
    yanit = () => jsonYanit({ error: { ayrinti: 'x' } }, 400);
    await sor('merhaba');
    expect(screen.getByText('Üzgünüm, şu an yanıt veremiyorum: HTTP 400')).toBeInTheDocument();
  });

  it('ağ hatası: hatanın kendi metni görünür', async () => {
    yanit = () => Promise.reject(new TypeError('Failed to fetch'));
    await sor('merhaba');
    expect(screen.getByText('Üzgünüm, şu an yanıt veremiyorum: Failed to fetch')).toBeInTheDocument();
  });

  it('İngilizce arayüzde de neden eklenir', async () => {
    yanit = () => jsonYanit({ error: 'AI service not configured. Enter your Gemini API key in Settings → AI.' }, 503);
    await sor('top customer?', 'en');
    expect(screen.getByText('Sorry, I cannot respond right now: AI service not configured. Enter your Gemini API key in Settings → AI.')).toBeInTheDocument();
  });

  it('başlıkta «Çevrimiçi» yazmaz: durum ölçülmüyor (hata sonrasında da)', async () => {
    yanit = () => jsonYanit({ error: 'Gemini kotası dolu (429)' }, 503);
    await sor('merhaba');
    expect(screen.getByText('Cetpa AI Asistan')).toBeInTheDocument();
    expect(screen.queryByText(/Çevrimiçi/)).toBeNull();
  });

  it('başarılı yanıt aynen basılır; istek /api/ai/chat ucuna iletiyle gider', async () => {
    yanit = () => jsonYanit({ text: 'En iyi müşteriniz Şirin Yapı.' });
    await sor('en iyi müşteri kim?');
    expect(screen.getByText('En iyi müşteriniz Şirin Yapı.')).toBeInTheDocument();
    expect(screen.queryByText(/yanıt veremiyorum/)).toBeNull();
    expect(agIstegi).toHaveBeenCalledTimes(1);
    const [yol, init] = agIstegi.mock.calls[0];
    expect(yol).toBe('/api/ai/chat');
    expect(JSON.parse(String(init?.body)).message).toBe('en iyi müşteri kim?');
  });
});
