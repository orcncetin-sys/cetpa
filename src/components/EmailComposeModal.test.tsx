// @vitest-environment jsdom
/**
 * EmailComposeModal.test.tsx — gönderilemeyen e-postanın ekran metni (26.12.2026, şartname «Resend kaldırılır» K6): neden kodu
 * ekran dilinde; kod yoksa sunucu metni; vekilin HTML yanıtında HTTP kodu.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import EmailComposeModal from './EmailComposeModal';
import { postaNedeniMetni } from '../lib/postaNedeni';

const authedFetch = vi.hoisted(() => vi.fn());
vi.mock('../lib/dbClient', () => ({ authedFetch, updateDoc: vi.fn(), doc: vi.fn() }));
vi.mock('../firebase', () => ({ db: {} }));

afterEach(() => { cleanup(); authedFetch.mockReset(); });

const onError = vi.fn();
const onSuccess = vi.fn();
async function gonder(yanit: Response, dil: 'tr' | 'en' = 'tr'): Promise<void> {
  onError.mockClear();
  onSuccess.mockClear();
  authedFetch.mockResolvedValue(yanit);
  render(<EmailComposeModal
    emailCompose={{ open: true, to: 'alici@ornek.test', name: 'Alıcı', subject: 'Konu', body: 'Gövde' }}
    setEmailCompose={() => {}} leads={[]} currentLanguage={dil} onSuccess={onSuccess} onError={onError}
  />);
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Gönder|Send/ })); });
  await act(async () => { await new Promise(r => setTimeout(r, 0)); });
}
const json = (kod: number, govde: unknown) => new Response(JSON.stringify(govde), { status: kod });

describe('EmailComposeModal — başarısız gönderim', () => {
  it.each(['tr', 'en'] as const)('`neden` varsa metin ondan üretilir (%s)', async dil => {
    await gonder(json(503, { success: false, error: 'Sunucunun Türkçe metni', neden: 'dis-alici' }), dil);
    expect(onError).toHaveBeenCalledWith(postaNedeniMetni('dis-alici', dil));
    expect(onSuccess).not.toHaveBeenCalled();
  });
  it('`neden` yoksa `error`', async () => {
    await gonder(json(403, { error: 'Yetki yok' }));
    expect(onError).toHaveBeenCalledWith('Yetki yok');
  });
  it('vekilin HTML 502 yanıtı: «Gönderilemedi (HTTP 502)»', async () => {
    await gonder(new Response('<html>Bad Gateway</html>', { status: 502 }));
    expect(onError).toHaveBeenCalledWith('Gönderilemedi (HTTP 502)');
  });
  it('başarı: `success`', async () => {
    await gonder(json(200, { success: true }));
    expect(onSuccess).toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });
});
