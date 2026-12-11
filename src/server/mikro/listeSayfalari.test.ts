// @vitest-environment node
/**
 * listeSayfalari.test.ts — Mikro `…ListesiV2` tam sayfalamasının sözleşmesi (08.12.2026).
 *
 * NEDEN VAR: saatlik kart senkronu (crons.ts) bu gövdeyi sayfa zaman aşımı VERMEDEN çağırıyordu; server.ts'in genel 30 sn sınırı
 * tek sayfada dolunca bütün koşu düşüyordu (aynı listeyi çeken elle içe aktarma `listeZamanAsimiMs()` kullanır). Sayfalayıcı
 * artık isteğe bağlı `secenek`'i her sayfa çağrısına AYNEN geçirir; vermeyen çağıran (cari-kod-tani kuru koşusu) bugünkü gibi
 * genel sınırla kalır. `tamam` bayrağı da burada kilitlenir: saatlik iş yarım listeyi artık hata sayıyor.
 *
 * SAHTE OLAN: Mikro istemcisi (Mikro'ya istek YOK).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Yanit = { ok: boolean; status: number; data: unknown };
const sahte = vi.hoisted(() => ({
  mikroPost: vi.fn(async (_yontem: string, _govde: Record<string, unknown>, _mikroIcinde?: boolean, _secenek?: unknown): Promise<Yanit> =>
    ({ ok: true, status: 200, data: {} })),
}));
vi.mock('../mikroClient.js', () => ({
  mikroPost: sahte.mikroPost,
  mikroData: (d: unknown) => d,                                   // sahte yanıt zarfsız: doğrudan { <listKey>: [...] }
}));

import { mikroListeTumu } from './listeSayfalari.js';

const satirlar = (adet: number, onek: string) => Array.from({ length: adet }, (_, i) => ({ kod: `${onek}${i}` }));
const sayfa = (adet: number, onek = 'S'): Yanit => ({ ok: true, status: 200, data: { Liste: satirlar(adet, onek) } });
/** Sayfa dizinine (`Index`) göre yanıt; dizide olmayan sayfa BOŞ liste döner. */
function mikroKur(sayfalar: Yanit[]): void {
  sahte.mikroPost.mockImplementation(async (_yontem, govde) => sayfalar[Number(govde.Index)] ?? { ok: true, status: 200, data: {} });
}

beforeEach(() => { sahte.mikroPost.mockReset(); });

describe('mikroListeTumu: sayfa zaman aşımı seçeneği her sayfa çağrısına geçer', () => {
  it('`secenek` verilirse HER sayfanın mikroPost çağrısında dördüncü bağımsız değişken odur', async () => {
    mikroKur([sayfa(500, 'A'), sayfa(3, 'B')]);
    const r = await mikroListeTumu('StokListesiV2', 'Liste', { Sort: 'sto_kod' }, { zamanAsimiMs: 120_000 });
    expect(r.tamam).toBe(true);
    expect(r.satirlar).toHaveLength(503);
    expect(sahte.mikroPost.mock.calls.map(c => c[3])).toEqual([{ zamanAsimiMs: 120_000 }, { zamanAsimiMs: 120_000 }]);
  });

  it('`secenek` verilmezse çağrı bugünkü gibi: seçenek YOK (genel 30 sn sınırı), gövde ve sayfa dizini değişmedi', async () => {
    mikroKur([sayfa(500, 'A'), sayfa(2, 'B')]);
    await mikroListeTumu('CariListesiV2', 'Liste', { Sort: 'cari_kod' });
    expect(sahte.mikroPost.mock.calls.map(c => [c[0], c[1], c[3]])).toEqual([
      ['CariListesiV2', { Sort: 'cari_kod', Size: '500', Index: 0 }, undefined],
      ['CariListesiV2', { Sort: 'cari_kod', Size: '500', Index: 1 }, undefined],
    ]);
  });
});

describe('mikroListeTumu: `tamam` yalnız boş ya da kısa sayfayla biten koşuda true', () => {
  it('kısa sayfa → tamam; ilk sayfa boş → tamam ve satır yok', async () => {
    mikroKur([sayfa(7)]);
    expect(await mikroListeTumu('X', 'Liste', {})).toMatchObject({ tamam: true, satirlar: satirlar(7, 'S') });
    mikroKur([]);
    expect(await mikroListeTumu('X', 'Liste', {})).toEqual({ tamam: true, satirlar: [] });
  });

  it('HTTP hatası ya da metin yanıt → tamam DEĞİL; o ana kadar okunan satırlar döner (çağıran karar verir)', async () => {
    mikroKur([sayfa(500), { ok: false, status: 500, data: 'Internal Server Error' }]);
    const yarim = await mikroListeTumu('X', 'Liste', {});
    expect([yarim.tamam, yarim.satirlar.length]).toEqual([false, 500]);
    mikroKur([{ ok: true, status: 200, data: '<html>geçit hatası</html>' }]);
    expect(await mikroListeTumu('X', 'Liste', {})).toEqual({ tamam: false, satirlar: [] });
  });

  it('istisna (zaman aşımı) sayfalayıcıda YUTULMAZ: çağırana fırlar', async () => {
    const zamanAsimi = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
    sahte.mikroPost.mockRejectedValue(zamanAsimi);
    await expect(mikroListeTumu('X', 'Liste', {}, { zamanAsimiMs: 30_000 })).rejects.toBe(zamanAsimi);
  });
});
