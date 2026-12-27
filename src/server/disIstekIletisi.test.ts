import { describe, it, expect } from 'vitest';
import { disIstekIletisi } from './disIstekIletisi';

describe('disIstekIletisi', () => {
  it('yedi neden üç sabit iletiden birine düşer', () => {
    expect((['ic-ag', 'adres', 'zaman', 'cozum', 'baglanti', 'tls', 'govde'] as const).map(disIstekIletisi)).toEqual([
      'Adres iç ağa çözülüyor ya da geçersiz.', 'Adres iç ağa çözülüyor ya da geçersiz.', 'Hedef süresinde yanıt vermedi.',
      'Hedefe bağlanılamadı.', 'Hedefe bağlanılamadı.', 'Hedefe bağlanılamadı.', 'Hedefe bağlanılamadı.',
    ]);
  });
});
