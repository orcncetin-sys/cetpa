/**
 * hareketTipi.test.ts — hareket türü etiketinin TEK kaynağı (şartname OK6, 2026-12-30). Etiket davranışı
 * `CariEkstrePanel.test.tsx` «hareketTipiEtiket — birim» bloğunda sınanır; burada iki içe aktarma yolunun AYNI işlev olduğu.
 */
import { describe, it, expect, vi } from 'vitest';
import { hareketTipiEtiket } from './hareketTipi';
import { hareketTipiEtiket as paneldenEtiket } from '../../components/CariEkstrePanel';

vi.mock('../../lib/dbClient', async () => (await import('../../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi);

describe('hareketTipiEtiket — tek kaynak', () => {
  it('Cari Ekstre panelinden dışa aktarılan, paylaşılan modüldeki işlevin KENDİSİDİR', () => {
    expect(paneldenEtiket).toBe(hareketTipiEtiket);
  });
});
