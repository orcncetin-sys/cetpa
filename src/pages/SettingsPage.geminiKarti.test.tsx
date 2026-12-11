// @vitest-environment jsdom
/**
 * SettingsPage.geminiKarti.test.tsx — Ayarlar → Gemini AI kartı (08.12.2026).
 *
 * NEDEN VAR: kart rozeti kutudaki metne (`geminiApiKeySetting`) bakıyordu. Anahtar tarayıcıya hiç yüklenmez (sır maskeli gelir,
 * istemcide `settings/aiConfig` okuyan kod yok), kutu her açılışta boştur → anahtar kayıtlıyken de «Eksik» yazıyordu. Kutu boşken
 * «Kaydet» `{ geminiApiKey: '' }` yazıp kayıtlı anahtarı EZİYOR, üstüne «kaydedildi ✓» diyordu.
 *
 * KİLİTLENEN:
 *   1. Rozet sunucunun durum ucundan (`GET /api/ai/status`) beslenir: yapılandırıldıysa «Yapılandırıldı · <kaynak>», değilse
 *      «Eksik»; uç yanıt vermezse rozet HİÇ çizilmez (bilinmeyen durum yazılmaz).
 *   2. Anahtar kutuya yüklenmez; kaynak bu ekransa yer tutucu «Kayıtlı anahtar var; değiştirmek için yenisini girin».
 *   3. Kutu boş / yalnız boşlukken «Kaydet» kapalıdır: `setDoc` çağrılmaz.
 *   4. Başarılı kayıttan sonra kutu boşalır ve durum yeniden sorulur; başarısız kayıtta kutu KORUNUR.
 *   5. Durum ucu `requireAdmin` (Yönetici + Müdür) kapılıdır: kapıdan geçmeyecek rol istek atmaz.
 * Mutasyon (yapılıp geri alındı, raporda): rozet yeniden kutuya bakınca 1 kırmızı; `disabled` koşulundan boşluk denetimi
 * çıkınca 3 kırmızı; kayıt sonrası kutu boşaltma / durum yenileme çıkınca 4 kırmızı.
 * Ağır ve ilgisiz kartlar boş çizilir (CRMPage.mikroCariBagla.test.tsx kalıbı).
 */
import React, { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { setDoc } from '../lib/dbClient';
import { authFetch } from '../services/authFetch';
import SettingsPage from './SettingsPage';

vi.mock('../firebase', () => ({ db: {}, storage: {}, auth: { currentUser: { uid: 'u-1', getIdToken: async () => 'belirtec' } } }));
vi.mock('../lib/dbClient', async (asil) => {
  const a = await asil<typeof import('../lib/dbClient')>();
  return { ...a, onSnapshot: vi.fn(() => () => {}), setDoc: vi.fn(async () => {}) };
});
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));
vi.mock('../components/SubscriptionPanel', () => ({ default: () => null }));
vi.mock('../components/ERPHubPanel', () => ({ default: () => null }));
vi.mock('../components/IntegrationHealthPanel', () => ({ default: () => null }));
vi.mock('../components/SkuMappingPanel', () => ({ default: () => null }));
vi.mock('../components/MarketplacePanel', () => ({ default: () => null }));
vi.mock('../components/ShopifyBaglantiKarti', () => ({ default: () => null }));

const jsonYanit = (govde: unknown, kod = 200): Response => new Response(JSON.stringify(govde), { status: kod, headers: { 'Content-Type': 'application/json' } });
const KAYITLI = { configured: true, source: 'firestore' };
const ORTAM = { configured: true, source: 'env' };
const YOK = { configured: false, source: 'none' };
const YER_TUTUCU_KAYITLI = 'Kayıtlı anahtar var; değiştirmek için yenisini girin';

/** Durum ucunun sıradaki yanıtı; her çağrıda yeniden okunur (kayıttan sonra değişen durum sınansın diye). */
let durumYaniti: () => Response | Promise<Response> = () => jsonYanit(YOK);
let testYaniti: () => Response = () => jsonYanit({ ok: true, source: 'env', model: 'gemini-flash-latest' });
const istek = vi.mocked(authFetch);
const kayit = vi.mocked(setDoc);
const toast = vi.fn();
const durumIstekleri = () => istek.mock.calls.filter(c => c[0] === '/api/ai/status');
const bekle = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };

function Sarmal({ rol, sahip, dil }: { rol: string; sahip: boolean; dil: 'tr' | 'en' }): React.ReactElement {
  // Kutunun durumu App'te tutulur (`geminiApiKeySetting`); burada aynı sözleşmeyle sarılır.
  const [anahtar, setAnahtar] = useState('');
  const bos = () => {};
  return (
    <SettingsPage
      currentLanguage={dil} userRole={rol} user={{ email: 'yonetici@example.test', uid: 'u-1' }} isOwnerAdmin={sahip}
      exchangeRates={null} setExchangeRates={bos} userSubscription={null} paymentHistory={[]}
      companySettings={{}} setCompanySettings={bos} geminiApiKeySetting={anahtar} setGeminiApiKeySetting={setAnahtar}
      notifPrefs={{}} toggleNotifPref={bos} auditLogs={[]} webhookConfigs={[]} toast={toast} logAuditAction={async () => {}}
      handleSelectPlan={bos} handleCancelSubscription={bos} setShowPricingPage={bos}
    />
  );
}
async function ac(rol = 'Admin', sahip = false, dil: 'tr' | 'en' = 'tr'): Promise<void> {
  render(<Sarmal rol={rol} sahip={sahip} dil={dil} />);
  await bekle();
}
const kart = (): HTMLElement => {
  const k = screen.getByText('Gemini AI').closest('div.bg-white');
  if (!(k instanceof HTMLElement)) throw new Error('Gemini kartı yok');
  return k;
};
const kutu = (): HTMLInputElement => {
  const k = kart().querySelector('input[type="password"]');
  if (!(k instanceof HTMLInputElement)) throw new Error('anahtar kutusu yok');
  return k;
};
const kaydetDugmesi = (ad = 'Kaydet'): HTMLButtonElement => within(kart()).getByRole('button', { name: ad }) as HTMLButtonElement;
async function yaz(metin: string): Promise<void> { fireEvent.change(kutu(), { target: { value: metin } }); await bekle(); }

beforeEach(() => {
  durumYaniti = () => jsonYanit(YOK);
  testYaniti = () => jsonYanit({ ok: true, source: 'env', model: 'gemini-flash-latest' });
  istek.mockReset();
  istek.mockImplementation(async (girdi) => (girdi === '/api/ai/status' ? durumYaniti() : girdi === '/api/ai/test' ? testYaniti() : jsonYanit({})));
  kayit.mockReset();
  kayit.mockImplementation(async () => {});
  toast.mockClear();
});
afterEach(() => { cleanup(); });

describe('Ayarlar → Gemini kartı: rozet durum ucundan', () => {
  it('anahtar bu ekrandan kayıtlı: kutu boşken de «Yapılandırıldı» + kaynak; «Eksik» yok; anahtar kutuya yüklenmez', async () => {
    durumYaniti = () => jsonYanit(KAYITLI);
    await ac();
    expect(within(kart()).getByText('Yapılandırıldı · bu ekranda kaydedilen anahtar')).toBeInTheDocument();
    expect(within(kart()).queryByText('Eksik')).toBeNull();
    expect(kutu().value).toBe('');
    expect(kutu().placeholder).toBe(YER_TUTUCU_KAYITLI);
    expect(durumIstekleri()).toHaveLength(1);
  });

  it('kaynak sunucu ortam değişkeni: rozette kaynak yazar; yer tutucu olağan', async () => {
    durumYaniti = () => jsonYanit(ORTAM);
    await ac();
    expect(within(kart()).getByText('Yapılandırıldı · sunucu ortam değişkeni (GEMINI_API_KEY)')).toBeInTheDocument();
    expect(kutu().placeholder).toBe('AIza...');
  });

  it('anahtar hiç yok: «Eksik»', async () => {
    await ac();
    expect(within(kart()).getByText('Eksik')).toBeInTheDocument();
    expect(within(kart()).queryByText(/Yapılandırıldı/)).toBeNull();
    expect(kutu().placeholder).toBe('AIza...');
  });

  it('rozet kutudaki metne BAKMAZ: anahtar yokken kutuya yazmak «Yapılandırıldı» yapmaz', async () => {
    await ac();
    await yaz('AIzaYazilanAmaKaydedilmeyen');
    expect(within(kart()).getByText('Eksik')).toBeInTheDocument();
    expect(within(kart()).queryByText(/Yapılandırıldı/)).toBeNull();
  });

  it.each([
    ['403', () => jsonYanit({ error: 'Bu işlem için yönetici yetkisi gerekir.' }, 403)],
    ['500', () => jsonYanit({ error: 'x' }, 500)],
    ['ağ hatası', () => Promise.reject(new TypeError('Failed to fetch'))],
  ] as [string, () => Response | Promise<Response>][])('durum ucu yanıt vermezse (%s) rozet çizilmez: ne «Eksik» ne «Yapılandırıldı»', async (_ad, yanit) => {
    durumYaniti = yanit;
    await ac();
    expect(within(kart()).queryByText('Eksik')).toBeNull();
    expect(within(kart()).queryByText(/Yapılandırıldı/)).toBeNull();
  });

  it.each([
    ['Admin', false, 1], ['Manager', false, 1], ['Sales', true, 1],   // `requireAdmin` = Yönetici + Müdür; süper yönetici her kapıdan geçer
    ['Sales', false, 0], ['Accounting', false, 0],
  ] as [string, boolean, number][])('rol %s (süper yönetici: %s) → durum ucuna %i istek', async (rol, sahip, adet) => {
    await ac(rol, sahip);
    expect(durumIstekleri()).toHaveLength(adet);
  });

  it('İngilizce arayüz: rozet ve yer tutucu çevrilir', async () => {
    durumYaniti = () => jsonYanit(KAYITLI);
    await ac('Admin', false, 'en');
    expect(within(kart()).getByText('Configured · key saved on this screen')).toBeInTheDocument();
    expect(kutu().placeholder).toBe('A key is saved; enter a new one to replace it');
  });
});

describe('Ayarlar → Gemini kartı: «Kaydet» kayıtlı anahtarı ezmez', () => {
  it.each(['', '   '])('kutu «%s» iken «Kaydet» kapalı: tıklama `setDoc` çağırmaz, «kaydedildi» bildirimi çıkmaz', async metin => {
    durumYaniti = () => jsonYanit(KAYITLI);
    await ac();
    if (metin) await yaz(metin);
    expect(kaydetDugmesi()).toBeDisabled();
    fireEvent.click(kaydetDugmesi());
    await bekle();
    expect(kayit).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it('dolu kutu: kırpılmış anahtar `settings/aiConfig`e birleştirerek yazılır; kutu boşalır; durum yeniden sorulur ve rozet güncellenir', async () => {
    await ac();
    expect(within(kart()).getByText('Eksik')).toBeInTheDocument();
    await yaz('  AIzaYeniAnahtar  ');
    expect(kaydetDugmesi()).toBeEnabled();
    durumYaniti = () => jsonYanit(KAYITLI);   // sunucu kayıtta önbelleği düşürür (server.ts invalidateGeminiKeyCache)
    fireEvent.click(kaydetDugmesi());
    await bekle();
    expect(kayit).toHaveBeenCalledTimes(1);
    const [ref, veri, secenek] = kayit.mock.calls[0];
    expect(ref.path).toBe('settings/aiConfig');
    expect(veri).toEqual({ geminiApiKey: 'AIzaYeniAnahtar' });
    expect(secenek).toEqual({ merge: true });
    expect(toast).toHaveBeenCalledWith('Gemini API anahtarı kaydedildi ✓', 'success');
    expect(kutu().value).toBe('');
    expect(durumIstekleri()).toHaveLength(2);
    expect(within(kart()).getByText('Yapılandırıldı · bu ekranda kaydedilen anahtar')).toBeInTheDocument();
    expect(kutu().placeholder).toBe(YER_TUTUCU_KAYITLI);
    expect(kaydetDugmesi()).toBeDisabled();   // boşalan kutuyla ikinci tıklama anahtarı silemez
  });

  it('kayıt başarısızsa kutu KORUNUR (yeniden denenebilsin), hata bildirimi çıkar, durum yeniden sorulmaz', async () => {
    await ac();
    await yaz('AIzaYeniAnahtar');
    kayit.mockImplementation(async () => { throw new Error('403 yetki'); });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    fireEvent.click(kaydetDugmesi());
    await bekle();
    expect(kutu().value).toBe('AIzaYeniAnahtar');
    expect(toast).toHaveBeenCalledWith('Kaydedilemedi: 403 yetki', 'error');
    expect(durumIstekleri()).toHaveLength(1);
    vi.restoreAllMocks();
  });
});

describe('Ayarlar → Gemini kartı: «Test Et» bildirimi kaynak etiketini rozetle paylaşır', () => {
  it('başarılı test: kaynak etiketi ve model bildirimde', async () => {
    await ac();
    fireEvent.click(within(kart()).getByRole('button', { name: 'Test Et' }));
    await bekle();
    expect(toast).toHaveBeenCalledWith('AI çalışıyor ✓ (kaynak: sunucu ortam değişkeni (GEMINI_API_KEY), model: gemini-flash-latest)', 'success');
  });

  it('başarısız test: kaynak + sunucunun hata metni', async () => {
    testYaniti = () => jsonYanit({ ok: false, source: 'firestore', model: 'gemini-flash-latest', error: 'The operation was aborted due to timeout' });
    await ac();
    fireEvent.click(within(kart()).getByRole('button', { name: 'Test Et' }));
    await bekle();
    expect(toast).toHaveBeenCalledWith('AI başarısız (kaynak: bu ekranda kaydedilen anahtar, model: gemini-flash-latest): The operation was aborted due to timeout', 'error');
  });
});
