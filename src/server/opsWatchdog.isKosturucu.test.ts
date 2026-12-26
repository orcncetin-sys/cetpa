// @vitest-environment node
/**
 * opsWatchdog.isKosturucu.test.ts — YY-1.2 K3: bekçi ve disk nöbetçisi koşturucuya BAĞLANDI (yazıldı ama bağlanmadı çiti).
 *   • `initOpsWatchdog` iki işi `zamanla('<ifade>', kosturucu(…))` ile kaydeder; saatlik tetik ve açılıştan 30 sn sonraki ilk ölçüm
 *     koşturucudan geçer (bellekte son koşu durumu oluşur);
 *   • disk nöbetçisi veritabanına HİÇ yazmaz: koşturucunun havuzu bu iş için hiç istenmez (PostgreSQL'den bağımsızlık, 31.07.2026);
 *   • elle koşu (`diskNobetcisi(true)`) koşturucudan geçmez, durumu değiştirmez.
 * Disk ölçümü sahte (`statfs` sağlıklı bir disk döner): gerçek diskte log budama yolu koşmasın.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { initOpsWatchdog, diskNobetcisi, type OpsDeps } from './opsWatchdog';
import { initIsKosturucu, isKosturucuTestSifirla, isDurumu } from './isKosturucu';

const yakalanan = vi.hoisted(() => ({ isler: new Map<string, () => unknown>() }));
vi.mock('./zamanla.js', async (asil) => ({
  ...(await asil<typeof import('./zamanla')>()),
  zamanla: (ifade: string, is: () => unknown) => { yakalanan.isler.set(ifade, is); return { stop() {}, start() {} }; },
}));

const havuzIstegi = vi.fn(() => null);
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(fs.promises, 'statfs').mockResolvedValue({ blocks: 1000, bsize: 4096, bavail: 600 } as never);   // %60 boş
  isKosturucuTestSifirla();
  yakalanan.isler.clear();
  havuzIstegi.mockClear();
  initIsKosturucu({ getPgPool: havuzIstegi });
  initOpsWatchdog({} as OpsDeps);
});
afterEach(() => { isKosturucuTestSifirla(); vi.useRealTimers(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('bekçi + disk nöbetçisi koşturucuya bağlı', () => {
  it("iki iş katalogdaki takvimle kayıtlı: '30 8 * * *' bekçi, '7 * * * *' disk nöbetçisi", () => {
    expect([...yakalanan.isler.keys()].sort()).toEqual(['30 8 * * *', '7 * * * *']);
    expect(isDurumu('bekci')).toBeNull();                 // henüz koşmadı
    expect(isDurumu('disk-nobetcisi')).toBeNull();
  });

  it('saatlik disk tetiği koşturucudan geçer: bellekte tamam durumu; veritabanı havuzu HİÇ istenmez', async () => {
    await yakalanan.isler.get('7 * * * *')!();
    expect(isDurumu('disk-nobetcisi')).toMatchObject({ sonuc: 'tamam', yazilamayanKayit: 0 });
    expect(havuzIstegi).not.toHaveBeenCalled();
  });

  it('açılıştan 30 sn sonraki ilk ölçüm de koşturucudan geçer', async () => {
    await vi.advanceTimersByTimeAsync(29_999);
    expect(isDurumu('disk-nobetcisi')).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await vi.waitFor(() => expect(isDurumu('disk-nobetcisi')?.sonuc).toBe('tamam'));
    expect(havuzIstegi).not.toHaveBeenCalled();
  });

  it('ölçüm başarısızsa (statfs fırlatır): bellekte hata; yine veritabanına yazım yok', async () => {
    vi.spyOn(fs.promises, 'statfs').mockRejectedValue(new Error('statfs yok'));
    await yakalanan.isler.get('7 * * * *')!();
    expect(isDurumu('disk-nobetcisi')).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi' });
    expect(havuzIstegi).not.toHaveBeenCalled();
  });

  it('elle koşu (`diskNobetcisi(true)`) koşturucudan geçmez: durum oluşmaz', async () => {
    vi.stubEnv('MAGAZA_BILDIRIM', 'kapali');   // posta kapalı: hiçbir posta sunucusuna bağlantı açılmaz
    await diskNobetcisi(true);
    expect(isDurumu('disk-nobetcisi')).toBeNull();
  });
});
