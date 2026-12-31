/**
 * EsikNotlari.test.tsx — D1: Muhasebe rolünde («yazamaz») kutunun altındaki not, okuma düştüğünde «varsayılan kullanılıyor» notu.
 * Kaynak çiti (aşağıda): onay limiti kutusu ve notu MuhasebePage'de; hatırlatma günleri kutuları ve notu TahsilatHatirlatmaKutusu'nda.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { render, screen } from '@testing-library/react';
import { EsikNotlari } from './EsikNotlari';

describe('EsikNotlari', () => {
  it('yazamayan rol: değiştirebilecek roller yazar; okuma başarılıysa okuma notu yok', () => {
    render(<EsikNotlari yazabilir={false} okunamadi={false} dil="tr" />);
    expect(screen.getByText('Onay limitini yalnız Yönetici, hatırlatma günlerini Yönetici ve Müdür değiştirebilir.')).toBeTruthy();
    expect(screen.queryByRole('status')).toBeNull();
  });
  it('okuma düştü: «kayıtlı değer okunamadı, varsayılan kullanılıyor» görünür', () => {
    render(<EsikNotlari yazabilir okunamadi dil="tr" />);
    expect(screen.getByRole('status').textContent).toBe('Kayıtlı değer okunamadı, varsayılan kullanılıyor.');
    expect(screen.queryByText(/değiştirebilir/)).toBeNull();
  });
  it('yazabilen rol, okuma tamam: hiç not yok', () => {
    const { container } = render(<EsikNotlari yazabilir okunamadi={false} dil="tr" />);
    expect(container.textContent).toBe('');
  });
});

describe('MuhasebePage — eşik kutuları kaynak çiti (D1)', () => {
  const kod = fs.readFileSync(path.resolve(__dirname, '../pages/MuhasebePage.tsx'), 'utf8');
  const kutu = fs.readFileSync(path.resolve(__dirname, './muhasebe/TahsilatHatirlatmaKutusu.tsx'), 'utf8');
  it('iki eşiğin giriş kutusu yazma yetkisi yoksa devre dışı; not iki yerde', () => {
    expect(kutu.match(/disabled=\{!esikYazabilir\}/g)).toHaveLength(1);   // hatırlatma günleri: Yönetici + Müdür
    expect(kutu.match(/<EsikNotlari /g)).toHaveLength(1);
    expect(kod.match(/disabled=\{!limitYazabilir\}/g)).toHaveLength(1);   // onay limiti: yalnız Yönetici
    expect(kod.match(/<EsikNotlari /g)).toHaveLength(1);
    expect(kod.match(/disabled=\{!esikYazabilir\}/g)).toBeNull();
    expect(kod).toMatch(/<TahsilatHatirlatmaKutusu [^>]*?esikYazabilir=\{esikYazabilir\}/);
  });
  it('onay limiti kutusu ve notu limitYazabilir bayrağına bağlı; App bayrağı kancadan sayfaya geçirir', () => {
    expect(kod).toMatch(/<EsikNotlari yazabilir=\{limitYazabilir\}/);
    const app = fs.readFileSync(path.resolve(__dirname, '../App.tsx'), 'utf8');
    expect(app).toMatch(/limitYazabilir: esikLimitYazabilir/);
    expect(app).toMatch(/limitYazabilir=\{esikLimitYazabilir\}/);
  });
});
