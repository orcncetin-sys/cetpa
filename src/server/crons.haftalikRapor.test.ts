// @vitest-environment node
/**
 * crons.haftalikRapor.test.ts — haftalık rapor gövdesinde stok adları HTML'e metin olarak basılır.
 * İş GERÇEK `crons.ts` gövdesiyle koşar; zamanlayıcı ve posta taşıyıcısı sahtedir (ağa çıkılmaz).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminDbLike } from './adminDbTypes.js';

const yakalanan = vi.hoisted(() => ({ isler: new Map<string, () => Promise<unknown>>() }));
const sahte = vi.hoisted(() => ({ sendMail: vi.fn(async (_ileti: Record<string, unknown>): Promise<unknown> => ({})) }));

vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: sahte.sendMail, verify: async () => true, close: () => undefined }) }));
vi.mock('./zamanla.js', () => ({
  IS_SAAT_DILIMI: 'Europe/Istanbul',
  zamanla: (ifade: string, is: () => Promise<unknown>) => { yakalanan.isler.set(ifade, is); return { stop() {}, start() {} }; },
}));

import { initCrons } from './crons.js';

const HAFTALIK = '0 8 * * 1';

/** Haftalık işi verilen stok kartlarıyla koşturur; gönderilen postanın HTML gövdesini döndürür. */
async function raporHtml(stoklar: Array<Record<string, unknown>>): Promise<string> {
  yakalanan.isler.clear();
  initCrons({
    getAdminDb: () => ({} as unknown as AdminDbLike),   // haftalık iş yalnız varlığına bakar; okumalar `tenantSnap` ile
    tenantSnap: async (koleksiyon: string) => ({
      docs: (koleksiyon === 'inventory' ? stoklar : []).map((veri, i) => ({ id: `s-${i}`, data: () => veri, ref: {} as never })),
    }),
    serverTenantId: async () => 'ornek-kiraci',
    pgServerTimestamp: () => ({}),
    writeSyncLog: async () => undefined,
  });
  const is = yakalanan.isler.get(HAFTALIK);
  expect(is, 'haftalık rapor kayıtlı değil').toBeTypeOf('function');
  await is?.();
  expect(sahte.sendMail).toHaveBeenCalledTimes(1);
  return String(sahte.sendMail.mock.calls[0][0].html);
}

beforeEach(() => {
  vi.stubEnv('WEEKLY_REPORT_ENABLED', 'true');
  vi.stubEnv('MIKRO_CRON_SYNC', 'false');
  vi.stubEnv('REPORT_RECIPIENT_EMAIL', 'alici@example.test');
  vi.stubEnv('MAGAZA_BILDIRIM', '');
  vi.stubEnv('SMTP_HOST', 'posta.ornek.test');
  vi.stubEnv('SMTP_PORT', '');
  vi.stubEnv('SMTP_USER', 'gonderen@ornek.test');
  vi.stubEnv('SMTP_PASS', 'sinama-parolasi');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  sahte.sendMail.mockClear();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('haftalık rapor · düşük stok adları', () => {
  it('özel karakterli ad metin olarak basılır, ham etiket gövdeye girmez', async () => {
    const html = await raporHtml([
      { name: 'Boya <b>"Mat"</b> & Astar \'5 L\'', stockLevel: 0 },
      { name: 'Çimento 50 kg', stockLevel: 1 },
      { name: 'Vida <i>3,5 × 25</i>', stockLevel: 2 },
    ]);
    expect(html).toContain('Boya &lt;b&gt;&quot;Mat&quot;&lt;/b&gt; &amp; Astar &#39;5 L&#39;, Çimento 50 kg, Vida &lt;i&gt;3,5 × 25&lt;/i&gt;');
    expect(html).not.toContain('<b>');
    expect(html).not.toContain('<i>');   // kaçış listedeki HER ada uygulanır, yalnız ilkine değil
  });

  it('adı olmayan kart boş basılır (liste bozulmaz)', async () => {
    const html = await raporHtml([{ stockLevel: 0 }, { name: 'Kum', stockLevel: 0 }]);
    expect(html).toContain('margin:4px 0 0;">, Kum</p>');
    expect(html).not.toContain('undefined');
  });
});
