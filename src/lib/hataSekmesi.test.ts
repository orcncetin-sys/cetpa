import { describe, expect, it } from 'vitest';
import { TOP_LEVEL_TABS } from './topLevelTabs';
import { ALT_SEKME_DESENI } from './istemciHatasi';
import { altSekmeKimligi, sekmeKimligi, type AltSekmeDurumlari } from './hataSekmesi';

const DURUM: AltSekmeDurumlari = {
  lojistikTab: 'sevkiyat', crmTab: 'leads', adminTab: 'system', purchasingSubTab: 'tedarikci-portal',
  appReportsTab: 'analitik', muhasebeTab: 'kasa', muhasebeAccountingTab: 'faturalar',
};

describe('sekmeKimligi (YY-1.1 K4)', () => {
  it('`/` panodur; her üst sekme yolu kendi kimliğine çevrilir', () => {
    expect(sekmeKimligi('/')).toBe('dashboard');
    for (const s of TOP_LEVEL_TABS) expect(sekmeKimligi(`/${s}`), s).toBe(s);
  });
  it('yolun ilk parçası okunur: alt yol, sondaki eğik çizgi', () => {
    expect(sekmeKimligi('/muhasebe/fatura/12')).toBe('muhasebe');
    expect(sekmeKimligi('/crm/')).toBe('crm');
  });
  it('bilinmeyen yol, büyük harf, metin olmayan girdi → `diger`', () => {
    expect(sekmeKimligi('/yok-boyle-bir-sekme')).toBe('diger');
    expect(sekmeKimligi('/Muhasebe')).toBe('diger');
    expect(sekmeKimligi('')).toBe('diger');
    expect(sekmeKimligi(undefined)).toBe('diger');
  });
});

describe('altSekmeKimligi (YY-1.1 K4)', () => {
  it('her üst sekme için ilgili alt sekme durumunu seçer', () => {
    expect(altSekmeKimligi('lojistik', DURUM)).toBe('sevkiyat');
    expect(altSekmeKimligi('crm', DURUM)).toBe('leads');
    expect(altSekmeKimligi('admin', DURUM)).toBe('system');
    expect(altSekmeKimligi('satin-alma', DURUM)).toBe('tedarikci-portal');
    expect(altSekmeKimligi('reports', DURUM)).toBe('analitik');
    expect(altSekmeKimligi('muhasebe', DURUM)).toBe('kasa');
  });
  it('Muhasebe: ERP sekmesindeyken (`genel`) iç sekmenin kimliği, öbür alt sekmelerde `muhasebeTab`', () => {
    expect(altSekmeKimligi('muhasebe', { ...DURUM, muhasebeTab: 'genel', muhasebeAccountingTab: 'banka-hareketleri' })).toBe('banka-hareketleri');
    expect(altSekmeKimligi('muhasebe', { ...DURUM, muhasebeTab: 'bilanco' })).toBe('bilanco');
  });
  it('alt sekmesi olmayan üst sekme ve bilinmeyen kimlik → boş', () => {
    for (const s of ['dashboard', 'orders', 'inventory', 'settings', 'diger']) expect(altSekmeKimligi(s, DURUM), s).toBe('');
  });
  it('sunucunun kabul etmeyeceği değer boş döner (büyük harf, boşluk, 64 karakterden uzun)', () => {
    expect(altSekmeKimligi('crm', { ...DURUM, crmTab: 'Leads Özel' })).toBe('');
    expect(altSekmeKimligi('crm', { ...DURUM, crmTab: 'a'.repeat(65) })).toBe('');
    expect(altSekmeKimligi('muhasebe', { ...DURUM, muhasebeTab: 'genel', muhasebeAccountingTab: '' })).toBe('');
  });
  it('döndürülen her değer sunucunun desenine uyar (ya da boştur)', () => {
    for (const s of [...TOP_LEVEL_TABS, 'diger']) {
      const v = altSekmeKimligi(s, DURUM);
      expect(v === '' || ALT_SEKME_DESENI.test(v), s).toBe(true);
    }
  });
});
