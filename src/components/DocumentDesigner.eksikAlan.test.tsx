/**
 * DocumentDesigner.eksikAlan.test.tsx — belge türü olmayan ya da metin olmayan şablon belgesi Belge Tasarımcısını düşürmez:
 * örnek belge numarasında tür yerine «—» yazılır; tam şablonda metin değişmez (şartname `.wf/SARTNAME-kucuk-duzeltmeler.md` K1 / D1).
 * GERÇEK `DocumentDesigner` çizilir; yalnız veri katmanı sahte. Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render } from '@testing-library/react';
import DocumentDesigner from './DocumentDesigner';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  setDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
}));
beforeEach(() => sifirla());

const ciz = async (veri: Record<string, unknown>) => {
  koleksiyonAyarla('documentTemplates', [{ id: 'fatura', veri }]);
  render(<DocumentDesigner currentLanguage="tr" />);
  await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
  return document.body.textContent ?? '';
};

describe('Belge Tasarımcısı: belge türü eksik şablon (D1)', () => {
  it('türsüz şablon: önizleme çizilir, örnek belge numarası «—» ile başlar', async () => {
    const metin = await ciz({ title: 'Örnek Başlık', color: '#000000', vatRate: 20 });
    expect(metin).toContain('Canlı Önizleme');
    expect(metin).toContain('#—-2026-0001');
  });
  it('türü sayı olan şablon: önizleme çizilir, numara sayıyı metin olarak taşır', async () => {
    const metin = await ciz({ docType: 5, title: 'Örnek Başlık', color: '#000000', vatRate: 20 });
    expect(metin).toContain('Canlı Önizleme');
    expect(metin).toContain('#5-2026-0001');
  });
  it('türü nesne olan şablon: önizleme çizilir, numara «—» ile başlar', async () => {
    const metin = await ciz({ docType: {}, title: 'Örnek Başlık', color: '#000000', vatRate: 20 });
    expect(metin).toContain('Canlı Önizleme');
    expect(metin).toContain('#—-2026-0001');
  });
  it('tam şablon: görünen metin değişmez (#FATURA-2026-0001)', async () => {
    const metin = await ciz({ docType: 'fatura', title: 'Örnek Başlık', color: '#000000', vatRate: 20 });
    expect(metin).toContain('#FATURA-2026-0001');
  });
});
