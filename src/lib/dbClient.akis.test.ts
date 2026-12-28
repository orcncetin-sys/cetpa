/**
 * Akış yöneticisi: ilk veri beklentisi ve `yetkisiz` bildirimi. `lib/dbClient` GERÇEKTİR; sahte olan yalnız dış dünya
 * (Firebase kimliği, `fetch`, `EventSource`, zaman).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('../firebase', () => ({
  auth: { currentUser: { getIdToken: () => Promise.resolve('jeton') }, onAuthStateChanged: () => () => {} },
}));

class SahteAkis {
  static CLOSED = 2;
  static hepsi: SahteAkis[] = [];
  readyState = 0;
  onerror: (() => void) | null = null;
  private dinleyiciler = new Map<string, (ev: { data: string }) => void>();
  constructor(readonly url: string) { SahteAkis.hepsi.push(this); }
  addEventListener(tur: string, fn: (ev: { data: string }) => void): void { this.dinleyiciler.set(tur, fn); }
  close(): void { this.readyState = 2; }
  yolla(tur: string, ham: string): void { this.dinleyiciler.get(tur)?.({ data: ham }); }
  ilkVeri(coll: string, idler: string[] = []): void {
    this.yolla('init', JSON.stringify({ coll, docs: idler.map(id => ({ id, data: {} })) }));
  }
  yetkisiz(...adlar: unknown[]): void { this.yolla('yetkisiz', JSON.stringify(adlar)); }
}

let db: typeof import('./dbClient');

const baglanti = (sira: number): SahteAkis => SahteAkis.hepsi[sira - 1];
const sayi = (): number => SahteAkis.hepsi.length;
const bekle = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const abone = (coll: string, geriCagri: (idler: string[]) => void = () => {}) =>
  db.onSnapshot(db.collection(null, coll), snap => geriCagri(snap.docs.map(d => d.id)));

/** Yeni bağlantı tam 400 ms sonra kurulur: ne daha erken ne daha geç. */
async function dortYuzdeBaglanir(): Promise<void> {
  const once = sayi();
  await bekle(399);
  expect(sayi()).toBe(once);
  await bekle(1);
  expect(sayi()).toBe(once + 1);
}

/** a, b ve yasak için abonelik + ilk bağlantı. */
async function ilkBaglanti(): Promise<void> {
  abone('a'); abone('b'); abone('yasak');
  await bekle(400);
  expect(sayi()).toBe(1);
}

beforeEach(async () => {
  vi.useFakeTimers();
  SahteAkis.hepsi = [];
  vi.stubGlobal('EventSource', SahteAkis);
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({ ok: true })));
  vi.resetModules(); // akış yöneticisi modül düzeyinde tektir: her test taze kopya ister
  db = await import('./dbClient');
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('akış: yetkisiz bildirimi bekleyen ilk veri kümesinden düşürür', () => {
  const siralar = {
    'bildirim ilk': ['yetkisiz', 'a', 'b'],
    'bildirim arada': ['a', 'yetkisiz', 'b'],
    'bildirim son': ['a', 'b', 'yetkisiz'],
  };

  for (const [ad, sira] of Object.entries(siralar)) {
    const olaylariYolla = () => {
      for (const olay of sira) {
        if (olay === 'yetkisiz') baglanti(1).yetkisiz('yasak');
        else baglanti(1).ilkVeri(olay);
      }
    };

    it(`${ad}, yeni abonelik olaylardan önce: son olaydan 400 ms sonra bağlanır`, async () => {
      await ilkBaglanti();
      abone('c');
      await bekle(1000);
      expect(sayi()).toBe(1);
      olaylariYolla();
      await dortYuzdeBaglanir();
    });

    it(`${ad}, yeni abonelik olaylardan sonra: 400 ms sonra bağlanır`, async () => {
      await ilkBaglanti();
      olaylariYolla();
      abone('c');
      await dortYuzdeBaglanir();
    });
  }

  it('art arda üç abonelik: reddedilen ad her bağlantıda yeniden beklenir ve yeniden düşer', async () => {
    abone('a'); abone('yasak');
    await bekle(400);
    baglanti(1).ilkVeri('a');
    baglanti(1).yetkisiz('yasak');

    for (const [sira, yeni] of ['c', 'd', 'e'].entries()) {
      abone(yeni);
      await dortYuzdeBaglanir();
      const es = baglanti(sira + 2);
      expect(new URL(es.url, 'http://x').searchParams.get('init')?.split(',')).toContain('yasak');
      // Olayları henüz gelmemiş bağlantıda yeni abonelik ertelenir.
      const birak = abone('z');
      await bekle(5000);
      expect(sayi()).toBe(sira + 2);
      birak();
      es.ilkVeri(yeni);
      es.yetkisiz('yasak');
      await bekle(400); // ertelenen değerlendirme: küme değişmediği için yeni bağlantı yok
      expect(sayi()).toBe(sira + 2);
    }
  });

  it('önceden hazır koleksiyon sonradan reddedilirse hazır kalır ve yeni abone eski satırı görür', async () => {
    await ilkBaglanti();
    baglanti(1).ilkVeri('a');
    baglanti(1).ilkVeri('b');
    baglanti(1).ilkVeri('yasak', ['satir-1']);
    baglanti(1).onerror?.();
    await bekle(1000);
    expect(sayi()).toBe(2);

    const eskiAbone = vi.fn();
    abone('yasak', eskiAbone);
    await bekle(0);
    eskiAbone.mockClear();
    baglanti(2).yetkisiz('yasak');
    expect(eskiAbone).not.toHaveBeenCalled();
    expect(db.isCollectionReady('yasak')).toBe(true);
    const yeniAbone = vi.fn();
    abone('yasak', yeniAbone);
    await bekle(0);
    expect(yeniAbone).toHaveBeenCalledWith(['satir-1']);
  });

  it('bildirim hiç gelmezse erteleme 60 saniyelik koruma dolana dek sürer', async () => {
    await ilkBaglanti();
    baglanti(1).ilkVeri('a');
    baglanti(1).ilkVeri('b');
    abone('c');
    await bekle(60_399);
    expect(sayi()).toBe(1);
    await bekle(1);
    expect(sayi()).toBe(2);
  });

  it('bozuk veri yok sayılır; ardından gelen geçerli bildirim işlenir', async () => {
    await ilkBaglanti();
    baglanti(1).ilkVeri('a');
    baglanti(1).ilkVeri('b');
    abone('c');
    for (const ham of ['bozuk{', 'null', '"yasak"', '{"yasak":true}', '7']) {
      expect(() => baglanti(1).yolla('yetkisiz', ham)).not.toThrow();
    }
    await bekle(1000);
    expect(sayi()).toBe(1);
    baglanti(1).yetkisiz('yasak');
    await dortYuzdeBaglanir();
  });

  it('karışık dizide dize olmayan öğeler atlanır, geçerli adlar işlenir', async () => {
    await ilkBaglanti();
    baglanti(1).ilkVeri('a');
    abone('c');
    baglanti(1).yetkisiz(1, null, {}, 'b', ['x'], 'yasak');
    await dortYuzdeBaglanir();
  });

  it('reddedilenin geri çağrısı çağrılmaz ve koleksiyon hazır sayılmaz', async () => {
    const geriCagri = vi.fn();
    abone('a'); abone('yasak', geriCagri);
    await bekle(400);
    baglanti(1).yetkisiz('yasak');
    baglanti(1).ilkVeri('a');
    await bekle(1000);
    expect(geriCagri).not.toHaveBeenCalled();
    expect(db.isCollectionReady('yasak')).toBe(false);
    expect(db.isCollectionReady('a')).toBe(true);
  });

  it('bekleyen küme boşalınca koruma zamanlayıcısı temizlenir', async () => {
    await ilkBaglanti();
    expect(vi.getTimerCount()).toBe(1);
    baglanti(1).ilkVeri('a');
    baglanti(1).ilkVeri('b');
    expect(vi.getTimerCount()).toBe(1);
    baglanti(1).yetkisiz('yasak');
    expect(vi.getTimerCount()).toBe(0);
  });
});
