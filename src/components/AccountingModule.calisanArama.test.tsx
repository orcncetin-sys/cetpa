/**
 * AccountingModule.calisanArama.test.tsx — çalışan araması çökmesin, Türkçe kuralla küçültsün (onarım 4, O4-A1).
 * `position` alanı olmayan kayıtta `e.position.toLowerCase()` çöküyordu; İ / I küçültmesi de kuralsızdı.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import type { Employee } from '../types';

vi.mock('../lib/dbClient', async () => (await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);
afterEach(() => cleanup());

const kisi = (id: string, name: string, position?: string): Employee =>
  ({ id, name, employeeId: id, tcId: '', department: '', startDate: '2026-01-01', email: '', phone: '', ...(position === undefined ? {} : { position }) } as unknown as Employee);

const CALISANLAR = [kisi('e1', 'ISI Mühendisi', 'Mühendis'), kisi('e2', 'İZMİR Şube', 'Müdür'), kisi('e3', 'Pozisyonsuz Kişi')];

function ciz() {
  render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated initialTab="calisanlar" employees={CALISANLAR} />);
  return screen.getByPlaceholderText(/\.\.\.$/);
}

describe('AccountingModule — çalışan araması', () => {
  it('position alanı olmayan kayıt + dolu arama: çökme yok, ad eşleşen satır görünür', () => {
    const kutu = ciz();
    fireEvent.change(kutu, { target: { value: 'müdür' } });   // adı eşleşmeyen kayıtta pozisyon okunur
    expect(screen.getByText('İZMİR Şube')).toBeInTheDocument();
    expect(screen.queryByText('Pozisyonsuz Kişi')).toBeNull();
  });
  it('«isi» → «ISI …» (I ↔ ı değil, ASCII bağışlayıcı)', () => {
    fireEvent.change(ciz(), { target: { value: 'isi' } });
    expect(screen.getByText('ISI Mühendisi')).toBeInTheDocument();
  });
  it('«izmir» → «İZMİR …»', () => {
    fireEvent.change(ciz(), { target: { value: 'izmir' } });
    expect(screen.getByText('İZMİR Şube')).toBeInTheDocument();
    expect(screen.queryByText('ISI Mühendisi')).toBeNull();
  });
});
