/**
 * Sağ alt köşe çiti (şartname «Faturalar sıralama ve ödeme kalemi» SK1 / SK2).
 *
 * KÖŞE KURALI: sağ alt şerit yüzen düğmelerindir — sohbet düğmesi `right-6`, kurulum rehberi hapı `right-24`. Modüllerin
 * bildirim kutuları sağ ÜSTTE durur (`fixed top-4 right-4`); alt köşeye yeni sabit öğe konmaz. Kutunun katmanı e-posta doğrulama
 * şeridininkinden (`App.tsx`, `fixed top-0 left-0 right-0 z-[N]`) YÜKSEKTİR: şerit aynı köşeyi kaplar ve alçak katmandaki kutuyu
 * örter. Eşik sabit yazılmaz, şeridin satırından okunur (şerit yükseltilirse çit kırmızı olur).
 *
 * Desen: aynı kod satırında `fixed`, `bottom-(4|6|8)` ve `right-(4|6|8)`. `from-bottom-4` bir konum sınıfı değil giriş
 * animasyonudur (`slide-in-from-bottom-4`), sayılmaz. Bilinen sınır: ayrı dizgilere / satırlara bölünen sınıflar yakalanmaz.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'path';
import { kaynakDosyalari, kodSatirlari, SRC_KOK, suclular } from './kaynakTarama';

const KOSE = /^(?=.*\bfixed\b)(?=.*(?<!-from-)\bbottom-(4|6|8)(?![\d.]))(?=.*\bright-(4|6|8)(?![\d.]))/;

const dosyalar = [
  ...kaynakDosyalari(join(SRC_KOK, 'components')),
  ...kaynakDosyalari(join(SRC_KOK, 'pages')),
  join(SRC_KOK, 'App.tsx'),
];

/** Bildirim kutusu sağ üste taşınan yedi modül ve kutusunu tanıtan durum adı. */
const KUTULAR = [
  'AccountingModule.tsx', 'HRModule.tsx', 'LegalModule.tsx', 'SabitKiymetModule.tsx', 'ProjectModule.tsx',
  'DealerCommissionPanel.tsx', 'CorporateGovernanceModule.tsx',
];

/** E-posta doğrulama şeridinin katmanı: `App.tsx`'te ekranın üstünü boydan boya kaplayan tek sabit öğe. */
const seritKatmani = (): number => {
  const satirlar = kodSatirlari(join(SRC_KOK, 'App.tsx')).filter(s => /\bfixed top-0 left-0 right-0\b/.test(s.kod));
  expect(satirlar).toHaveLength(1);
  return Number(/\bz-\[(\d+)\]/.exec(satirlar[0]?.kod ?? '')?.[1]);
};

describe('sağ alt köşe', () => {
  it('desen: konum sınıflarını yakalar, komşu sayıları ve giriş animasyonunu yakalamaz', () => {
    expect(KOSE.test('<div className="fixed bottom-6 right-6 z-[100]">')).toBe(true);
    expect(KOSE.test('<div className="fixed right-8 md:bottom-8">')).toBe(true);
    expect(KOSE.test('<div className="fixed bottom-24 right-6">')).toBe(false);
    expect(KOSE.test('<div className="fixed bottom-6 right-24">')).toBe(false);
    expect(KOSE.test('<div className="fixed bottom-6 left-6">')).toBe(false);
    expect(KOSE.test('<div className="fixed top-4 right-4 slide-in-from-bottom-4">')).toBe(false);
  });

  it('köşede yalnız sohbet düğmesi durur', () => {
    const bulunan = suclular(dosyalar, KOSE);
    expect(bulunan.map(s => s.site.replace(/:\d+$/, '')), JSON.stringify(bulunan, null, 2)).toEqual(['src/components/AIChat.tsx']);
  });

  it('doğrulama şeridinin katmanı okunur', () => {
    expect(seritKatmani()).toBeGreaterThan(0);
  });

  it.each(KUTULAR)('%s: bildirim kutusu `top-4 right-4`, katmanı doğrulama şeridinin üstünde', ad => {
    const satirlar = kodSatirlari(join(SRC_KOK, 'components', ad))
      .filter(s => /\bfixed top-4 right-4\b/.test(s.kod));
    expect(satirlar).toHaveLength(1);
    const z = /\bz-\[(\d+)\]/.exec(satirlar[0]?.kod ?? '');
    expect(Number(z?.[1])).toBeGreaterThan(seritKatmani());
  });
});
