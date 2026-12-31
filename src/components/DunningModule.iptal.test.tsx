/**
 * DunningModule.iptal.test.tsx — iptal sipariş gecikmiş alacak DEĞİLDİR: «Siparişlerden Aktar» onu saymaz ve kaydetmez
 * (şartname «iptal sipariş» IC2.9). Modül GERÇEKTEN çizilir. Veri uydurmadır.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type React from 'react';

const { addDoc } = vi.hoisted(() => ({ addDoc: vi.fn(async (_hedef: unknown, _veri: Record<string, unknown>) => ({ id: 'yeni' })) }));
vi.mock('../lib/dbClient', () => ({
  collection: (_db: unknown, ad: string) => ({ ad }), doc: () => ({}), addDoc, updateDoc: vi.fn(), deleteDoc: vi.fn(),
  onSnapshot: () => () => {}, serverTimestamp: () => 's',
}));
vi.mock('../firebase', () => ({ db: {}, storage: {}, auth: { currentUser: null } }));

import DunningModule from './DunningModule';

type Siparisler = NonNullable<React.ComponentProps<typeof DunningModule>['orders']>;
const siparis = (id: string, ek: Record<string, unknown> = {}) => ({
  id, shopifyOrderId: `ORN-${id}`, customerName: 'Örnek', totalPrice: 100, status: 'Delivered', createdAt: '2026-01-10T09:00:00', ...ek,
});
const ciz = (liste: Record<string, unknown>[]) =>
  render(<DunningModule currentLanguage="tr" isAuthenticated orders={liste as unknown as Siparisler} />);
const dugme = () => screen.queryByRole('button', { name: /Siparişlerden Aktar/ });

beforeEach(() => { addDoc.mockClear(); });
afterEach(() => cleanup());

describe('DunningModule — iptal sipariş', () => {
  it('vadesi geçmiş iptal sipariş sayılmaz ve gecikmiş fatura olarak kaydedilmez', async () => {
    ciz([siparis('1'), siparis('2', { status: 'Cancelled', totalPrice: 90000 })]);
    const d = dugme();
    expect(d?.textContent).toContain('(1)');
    await act(async () => { if (d) fireEvent.click(d); });
    expect(addDoc.mock.calls.map(c => c[1].siparisId)).toEqual(['1']);
  });
  it('yalnız iptal sipariş varsa aktarma düğmesi çıkmaz', () => {
    ciz([siparis('2', { status: 'Cancelled' })]);
    expect(dugme()).toBeNull();
  });
});
