/**
 * yazdirmadaAcikTema.test.ts — yazdırmada `dark` sınıfı kökten kalkar, sonra tema koyuysa geri gelir (2026-11-21).
 * Koyu temada basılan QR etiketinde konum adı beyaz kâğıda açık gri çıkıyordu (2.55).
 */
import { describe, it, expect, afterEach } from 'vitest';
import { join } from 'path';
import { SRC_KOK, kodSatirlari } from '../test/kaynakTarama';
import { yazdirmadaAcikTema } from './yazdirmadaAcikTema';

const kok = document.documentElement;
const koyu = () => kok.classList.contains('dark');
const olay = (ad: 'beforeprint' | 'afterprint') => window.dispatchEvent(new Event(ad));

describe('yazdirmadaAcikTema', () => {
  let temizle: (() => void) | undefined;
  afterEach(() => {
    temizle?.();
    temizle = undefined;
    kok.classList.remove('dark');
  });

  it('koyu temada: `beforeprint` sınıfı kaldırır, `afterprint` geri koyar', () => {
    kok.classList.add('dark');
    temizle = yazdirmadaAcikTema(() => true);
    expect(koyu()).toBe(true); // kurulum temaya dokunmaz
    olay('beforeprint');
    expect(koyu()).toBe(false);
    olay('afterprint');
    expect(koyu()).toBe(true);
  });

  it('açık temada: `beforeprint` ve `afterprint` sonrası sınıf yok', () => {
    temizle = yazdirmadaAcikTema(() => false);
    olay('beforeprint');
    expect(koyu()).toBe(false);
    olay('afterprint');
    expect(koyu()).toBe(false);
  });

  it('`afterprint` GÜNCEL temayı okur: yazdırma sürerken tema açığa döndüyse sınıf geri gelmez', () => {
    let tema = true;
    kok.classList.add('dark');
    temizle = yazdirmadaAcikTema(() => tema);
    olay('beforeprint');
    tema = false;
    olay('afterprint');
    expect(koyu()).toBe(false);
  });

  it('temizlik iki dinleyiciyi de kaldırır: sonraki `beforeprint` / `afterprint` sınıfa dokunmaz', () => {
    kok.classList.add('dark');
    yazdirmadaAcikTema(() => true)();
    olay('beforeprint');
    expect(koyu()).toBe(true);
    kok.classList.remove('dark');
    olay('afterprint');
    expect(koyu()).toBe(false);
  });

  it('App.tsx yardımcıyı güncel tema ref\'iyle kurar (yazılıp bağlanmamış kalmasın)', () => {
    const kod = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod).join('\n');
    expect(kod).toMatch(/useEffect\(\(\) => yazdirmadaAcikTema\(\(\) => darkModeRef\.current\), \[\]\)/);
  });
});
