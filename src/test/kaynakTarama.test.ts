// @vitest-environment node
/**
 * `mikroRotaDosyalari()` — Mikro rota kaynak kümesi (YY-2.3 K5). Geçici klasörle: alt klasöre iner, test ve düzenek
 * dosyalarını atlar, sıra kararlıdır; klasör yoksa yalnız giriş noktası. Gerçek ağaçta bugün küme yalnız giriş noktasıdır.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { mikroRotaDosyalari, SRC_KOK } from './kaynakTarama';

const gecici: string[] = [];
afterEach(() => { for (const d of gecici.splice(0)) rmSync(d, { recursive: true, force: true }); });

function ag(dosyalar: string[]): string {
  const kok = mkdtempSync(join(tmpdir(), 'mikro-rota-kumesi-'));
  gecici.push(kok);
  for (const d of dosyalar) {
    mkdirSync(join(kok, d, '..'), { recursive: true });
    writeFileSync(join(kok, d), '// boş\n');
  }
  return kok;
}
const goreli = (kok: string, liste: string[]): string[] => liste.map(y => y.slice(kok.length + 1));

describe('mikroRotaDosyalari', () => {
  it('klasör yoksa yalnız giriş noktası', () => {
    const kok = ag(['mikroRoutes.ts', 'baskaRoutes.ts']);
    expect(goreli(kok, mikroRotaDosyalari(kok))).toEqual(['mikroRoutes.ts']);
  });

  it('alt klasöre iner; giriş noktası başta, gerisi yol sırasında; test, düzenek ve .ts dışı dosyalar atlanır', () => {
    const kok = ag([
      'mikroRoutes.ts', 'mikroRoutes.testDuzenegi.ts', 'mikroRoutes.import.test.ts', 'baskaRoutes.ts',
      'mikro/z.ts', 'mikro/a.ts', 'mikro/a.test.ts', 'mikro/ortak.testDuzenegi.ts', 'mikro/not.md',
      'mikro/derin/b.ts', 'mikro/derin/derin2/c.tsx', 'mikro/derin/derin2/c.spec.ts',
    ]);
    expect(goreli(kok, mikroRotaDosyalari(kok))).toEqual([
      'mikroRoutes.ts', 'mikro/a.ts', 'mikro/derin/b.ts', 'mikro/derin/derin2/c.tsx', 'mikro/z.ts',
    ]);
  });

  it('sıra kararlı: aynı ağaçta iki çağrı aynı sonucu verir; dosyaların oluşturulma sırası sonucu değiştirmez', () => {
    const a = ag(['mikroRoutes.ts', 'mikro/m.ts', 'mikro/b.ts', 'mikro/k/x.ts']);
    const b = ag(['mikro/k/x.ts', 'mikro/b.ts', 'mikro/m.ts', 'mikroRoutes.ts']);
    expect(mikroRotaDosyalari(a)).toEqual(mikroRotaDosyalari(a));
    expect(goreli(a, mikroRotaDosyalari(a))).toEqual(goreli(b, mikroRotaDosyalari(b)));
  });

  it('gerçek ağaçta küme: giriş noktası + mikro/ altı, yol sırasıyla (yeni dilim listeye dosya ekler)', () => {
    const routes = join(SRC_KOK, 'server', 'routes');
    expect(mikroRotaDosyalari()).toEqual([
      join(routes, 'mikroRoutes.ts'),
      join(routes, 'mikro', 'ebelge.ts'),
      join(routes, 'mikro', 'gece.ts'),
      join(routes, 'mikro', 'iceAktarma.ts'),
      join(routes, 'mikro', 'okuma.ts'),
      join(routes, 'mikro', 'ortak.ts'),
      join(routes, 'mikro', 'pull.ts'),
      join(routes, 'mikro', 'sqlImport.ts'),
      join(routes, 'mikro', 'tani.ts'),
      join(routes, 'mikro', 'turler.ts'),
    ]);
  });
});
