// @vitest-environment jsdom
/**
 * InventoryView.arama.test.tsx — Stok ekranı araması (onarım turu 2, 08.12.2026).
 *
 * O2-1: genel aramadan (⌘K) ürüne tıklamak ürünün SKU'sunu Stok ekranının arama kutusuna yazar; kategori süzgeci «tümü» olur,
 *       sayfa başa döner. Aynı ürüne art arda iki tıklama da çalışır (istek `{ sku, sayac }`).
 * O2-2: arama Türkçe-duyarlı (`utils/arama.ts`): «isi» → «ISI YALITIM», «izolasyon» → «İZOLASYON», «ısı» → «ISI YALITIM».
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';

vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(), updateDoc: vi.fn(), deleteDoc: vi.fn(), setDoc: vi.fn(), serverTimestamp: () => 'TS',
  getDocs: vi.fn(() => Promise.resolve({ docs: [], empty: true, size: 0 })), incrementField: vi.fn(),
}));
vi.mock('./MikroPushButton', () => ({ default: () => null }));
vi.mock('../services/auditLog', () => ({ logAudit: vi.fn() }));

import InventoryView, { type InventoryViewProps } from './InventoryView';

const kart = (id: string, sku: string, name: string, category = 'Genel') =>
  ({ id, sku, name, category, stockLevel: 3, lowStockThreshold: 1, price: 10, prices: {} });
const URUNLER = [
  kart('u1', 'ISI-001', 'ISI YALITIM LEVHASI', 'Yalıtım'),
  kart('u2', 'IZO-002', 'İZOLASYON BANDI', 'Yalıtım'),
  kart('u3', 'DYO-15', 'DYO Boya 15 L', 'Boya'),
];

/** Kategori durumu üstte (App'te olduğu gibi): `setSelectedCategory` gerçekten süzgeci değiştirir, ayrıca çağrıları sayılır. */
const ciz = (ek: Partial<InventoryViewProps> = {}, secili = 'all') => {
  useAppStore.setState({ userRole: UserRole.Admin });
  const kategoriYaz = vi.fn();
  const Kap = (p: Partial<InventoryViewProps>) => {
    const [kategori, setKategori] = React.useState(secili);
    return (
      <InventoryView
        inventory={URUNLER as never} categories={['Yalıtım', 'Boya']} selectedCategory={kategori}
        setSelectedCategory={(c: string) => { kategoriYaz(c); setKategori(c); }}
        currentT={{ search: 'Ara' }} currentLanguage="tr" inventoryMovements={[]} warehouses={[]} {...ek} {...p}
      />
    );
  };
  const sonuc = render(<Kap />);
  return { setSelectedCategory: kategoriYaz, yeniden: (p: Partial<InventoryViewProps>) => sonuc.rerender(<Kap {...p} />) };
};
const kutu = () => screen.getByPlaceholderText('Ara') as HTMLInputElement;
const yaz = (v: string) => fireEvent.change(kutu(), { target: { value: v } });
const gorunur = (ad: string) => screen.queryAllByText(ad).length > 0;

afterEach(cleanup);

describe('O2-2 · Stok araması İ / I', () => {
  it.each([
    ['isi', 'ISI YALITIM LEVHASI'],
    ['ısı', 'ISI YALITIM LEVHASI'],
    ['izolasyon', 'İZOLASYON BANDI'],
    ['İZOLASYON', 'İZOLASYON BANDI'],
  ])('«%s» → «%s» bulunur', (sorgu, beklenen) => {
    ciz();
    yaz(sorgu);
    expect(gorunur(beklenen)).toBe(true);
  });

  it('eşleşmeyen sorgu listeyi boşaltır; SKU ile arama sürer (mevcut davranış)', () => {
    ciz();
    yaz('zzz-yok');
    expect(gorunur('ISI YALITIM LEVHASI') || gorunur('DYO Boya 15 L')).toBe(false);
    yaz('dyo-15');
    expect(gorunur('DYO Boya 15 L')).toBe(true);
    expect(gorunur('ISI YALITIM LEVHASI')).toBe(false);
  });
});

describe('O2-1 · aramadan ürün açma (`aramaIstegi`)', () => {
  it('(a) istekle açılınca: kutuda SKU, listede yalnız o ürün, kategori «tümü» istenir', () => {
    const { setSelectedCategory } = ciz({ aramaIstegi: { sku: 'DYO-15', sayac: 1 } }, 'Yalıtım');
    expect(kutu().value).toBe('DYO-15');
    expect(gorunur('DYO Boya 15 L')).toBe(true);
    expect(gorunur('ISI YALITIM LEVHASI')).toBe(false);
    expect(setSelectedCategory).toHaveBeenCalledWith('all');
  });

  it('(b) istek DEĞİŞİNCE güncellenir; aynı SKU + yeni sayaç da yeniden uygulanır (kullanıcı arada aramayı sildiyse)', () => {
    const { yeniden } = ciz({ aramaIstegi: { sku: 'DYO-15', sayac: 1 } });
    yeniden({ aramaIstegi: { sku: 'ISI-001', sayac: 2 } });
    expect(kutu().value).toBe('ISI-001');
    expect(gorunur('ISI YALITIM LEVHASI')).toBe(true);
    expect(gorunur('DYO Boya 15 L')).toBe(false);
    yaz('');
    expect(kutu().value).toBe('');
    yeniden({ aramaIstegi: { sku: 'ISI-001', sayac: 3 } });
    expect(kutu().value).toBe('ISI-001');
  });

  it('istek yoksa kutu boş başlar; kullanıcı elle silebilir', () => {
    ciz();
    expect(kutu().value).toBe('');
    ciz({ aramaIstegi: { sku: 'DYO-15', sayac: 1 } });
    const k = screen.getAllByPlaceholderText('Ara').at(-1) as HTMLInputElement;
    expect(k.value).toBe('DYO-15');
    fireEvent.change(k, { target: { value: '' } });
    expect(k.value).toBe('');
  });
});
