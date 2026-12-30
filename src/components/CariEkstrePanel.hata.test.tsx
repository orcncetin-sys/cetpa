/**
 * CariEkstrePanel.hata.test.tsx — Mikro kipinde ekstre yüklenemezse panel söylesin (onarım 4, O4-A6).
 * Uç `success: false` döndüğünde ya da ağ koptuğunda panel sessizce boş tablo ve ₺0 toplamlar çiziyordu: «hareket yok» ile
 * «yüklenemedi» ayırt edilemiyordu. Hata durumunda bant, toplam / bakiye alanları «—», tablo «hareket yok» DEMEZ.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import CariEkstrePanel from './CariEkstrePanel';

const authFetch = vi.fn();
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => authFetch(...a) }));
vi.mock('../services/ebelgeIndir', () => ({ eBelgeIndir: vi.fn() }));
vi.mock('../lib/dbClient', async () => (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

beforeEach(() => authFetch.mockReset());
afterEach(() => cleanup());

const yanit = (govde: unknown) => authFetch.mockReturnValue(Promise.resolve({ ok: true, json: () => Promise.resolve(govde) }));
/** KPI kutusu: etiket metninden değer metnine. */
const kpi = (etiket: RegExp): string => {
  const e = screen.getAllByText(etiket).find(x => x.tagName === 'DIV' && x.className.includes('uppercase'));
  if (!e) throw new Error(`KPI etiketi yok: ${String(etiket)}`);
  return e.nextElementSibling?.textContent ?? '';
};
const ciz = () => render(<CariEkstrePanel cariKod="120.01.001" currentLanguage="tr" balance={500} customerName="Şahin Yapı" />);

describe('CariEkstrePanel — hata durumu', () => {
  it('uç success:false → bant (sunucu iletisiyle), toplamlar ve bakiye «—», «hareket yok» denmez', async () => {
    yanit({ success: false, error: 'Mikro bağlantısı kurulamadı.' });
    ciz();
    const bant = await screen.findByRole('alert');
    expect(bant.textContent).toContain('Ekstre yüklenemedi');
    expect(bant.textContent).toContain('Mikro bağlantısı kurulamadı.');
    expect(kpi(/Toplam Alacağımız/)).toBe('—');
    expect(kpi(/Vadesi Geçmiş/)).toBe('—');
    expect(kpi(/^Bakiye/)).toBe('—');
    expect(screen.queryByText(/hesap hareketi yok/)).toBeNull();
  });

  it('sunucu iletisi yoksa yalnız «Ekstre yüklenemedi»', async () => {
    yanit({ success: false });
    ciz();
    const bant = await screen.findByRole('alert');
    expect(bant.textContent).toBe('Ekstre yüklenemedi');
  });

  it('ağ hatası → aynı bant ve «—»', async () => {
    // Ağ hatası: istek çözülür ama gövde okunamaz (ya da istek reddedilir; zincir ikisini de aynı `.catch`te toplar).
    authFetch.mockReturnValue(Promise.resolve({ ok: false, json: () => Promise.reject(new Error('ağ koptu')) }));
    ciz();
    const bant = await screen.findByRole('alert');
    expect(bant.textContent).toContain('Ekstre yüklenemedi');
    expect(kpi(/Toplam Alacağımız/)).toBe('—');
    expect(kpi(/^Bakiye/)).toBe('—');
    expect(screen.queryByText(/hesap hareketi yok/)).toBeNull();
  });

  it('başarılı yanıt → eskisi gibi: bant yok, toplam ve tablo dolu', async () => {
    yanit({ success: true, satirlar: [{ id: 'h1', cha_kod: '120.01.001', cha_evrak_tip: 29, cha_tip: 0, cha_meblag: 100, cha_tarihi: '2025-04-23', cha_evrakno_seri: 'LUCA', cha_evrakno_sira: '1' }] });
    ciz();
    expect(await screen.findByText('Açılış fişi · Borç')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(kpi(/Toplam Alacağımız/)).toMatch(/100,00/);
  });

  it('başarılı ama gerçekten hareketsiz cari → «hesap hareketi yok», bant yok', async () => {
    yanit({ success: true, satirlar: [] });
    ciz();
    expect(await screen.findByText(/hesap hareketi yok/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
