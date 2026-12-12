// @vitest-environment node
/**
 * istemciHatasiTavan.test.ts — tür bazlı günlük tavan sayacı (YY-1.1, K5). Saf modül: saat ve gün anahtarı enjekte edilir.
 */
import { describe, it, expect } from 'vitest';
import { istemciHatasiAyarlari, tavanSayaci, kullaniciSayaci, istanbulGunBaslangici } from './istemciHatasiTavan';

const TAVAN = { cekirdek: 3, gurultu: 2 };

describe('ayar nesnesi (dışa aktarılır, test küçültebilir)', () => {
  it('varsayılanlar şartnameyle aynı: kullanıcı başına 30 istek / 5 dk; kiracı başına günde çekirdek 400, gürültü 100; KULLANICI başına günde çekirdek 50, gürültü 20', () => {
    expect(istemciHatasiAyarlari).toEqual({ kullaniciIstekSayisi: 30, pencereMs: 5 * 60 * 1000, gunlukTavan: { cekirdek: 400, gurultu: 100 }, kullaniciGunlukTavan: { cekirdek: 50, gurultu: 20 } });
  });
});

describe('tavanSayaci', () => {
  it('tohumlanmadan denetim yapılmaz: `tohumsuz` döner, sayaç artmaz', () => {
    const s = tavanSayaci();
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('tohumsuz');
    s.tohumla('A', '2026-12-12', { cekirdek: 0, gurultu: 0 });
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('tamam');
  });

  it('kontrol + artırma tek adım: tavana kadar `tamam`, sonra `dolu`', () => {
    const s = tavanSayaci();
    s.tohumla('A', '2026-12-12', { cekirdek: 0, gurultu: 0 });
    expect([1, 2, 3, 4, 5].map(() => s.dene('A', 'cekirdek', '2026-12-12', TAVAN))).toEqual(['tamam', 'tamam', 'tamam', 'dolu', 'dolu']);
    // dolu iken sayaç taşmaz: iade sonrası bir yer açılır
    s.iade('A', 'cekirdek', '2026-12-12');
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('tamam');
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('dolu');
  });

  it('iki kova AYRI: gürültü dolunca çekirdek hâlâ yazılır (gürültü çekirdeği boğamaz)', () => {
    const s = tavanSayaci();
    s.tohumla('A', '2026-12-12', { cekirdek: 0, gurultu: 0 });
    expect(['gurultu', 'gurultu', 'gurultu'].map(k => s.dene('A', k as 'gurultu', '2026-12-12', TAVAN))).toEqual(['tamam', 'tamam', 'dolu']);
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('tamam');
  });

  it('kiracılar birbirinden bağımsız', () => {
    const s = tavanSayaci();
    s.tohumla('A', '2026-12-12', { cekirdek: 3, gurultu: 0 });
    s.tohumla('B', '2026-12-12', { cekirdek: 0, gurultu: 0 });
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('dolu');
    expect(s.dene('B', 'cekirdek', '2026-12-12', TAVAN)).toBe('tamam');
  });

  it('tohum o günkü kayıt sayısıdır (yeniden başlatma sonrası sayaç sıfırdan başlamaz); ilk tohum kazanır, ikincisi yok sayılır', () => {
    const s = tavanSayaci();
    s.tohumla('A', '2026-12-12', { cekirdek: 2, gurultu: 1 });
    s.tohumla('A', '2026-12-12', { cekirdek: 0, gurultu: 0 });             // eşzamanlı ikinci tohum: ezmez
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('tamam');       // 3. (son)
    expect(s.dene('A', 'cekirdek', '2026-12-12', TAVAN)).toBe('dolu');
    expect(s.dene('A', 'gurultu', '2026-12-12', TAVAN)).toBe('tamam');
    expect(s.dene('A', 'gurultu', '2026-12-12', TAVAN)).toBe('dolu');
  });

  it('gün değişince yeni gün sıfırdan başlar ve ESKİ günlerin girdileri silinir (bellek büyümez)', () => {
    const s = tavanSayaci();
    for (const k of ['A', 'B', 'C']) { s.tohumla(k, '2026-12-12', { cekirdek: 3, gurultu: 0 }); s.dene(k, 'cekirdek', '2026-12-12', TAVAN); }
    expect(s.girdiSayisi()).toBe(3);
    expect(s.tohumlu('A', '2026-12-13')).toBe(false);
    s.tohumla('A', '2026-12-13', { cekirdek: 0, gurultu: 0 });
    expect(s.girdiSayisi()).toBe(1);                                          // 12.12 girdileri temizlendi
    expect(s.dene('A', 'cekirdek', '2026-12-13', TAVAN)).toBe('tamam');
    // eski güne dönülmez: temizlenmiş gün tohumsuzdur
    expect(s.tohumlu('B', '2026-12-12')).toBe(false);
  });

  it('tavan her çağrıda okunur (ayar nesnesi canlı küçültülebilir)', () => {
    const s = tavanSayaci();
    s.tohumla('A', '2026-12-12', { cekirdek: 0, gurultu: 0 });
    expect(s.dene('A', 'cekirdek', '2026-12-12', { cekirdek: 1, gurultu: 1 })).toBe('tamam');
    expect(s.dene('A', 'cekirdek', '2026-12-12', { cekirdek: 1, gurultu: 1 })).toBe('dolu');
    expect(s.dene('A', 'cekirdek', '2026-12-12', { cekirdek: 5, gurultu: 1 })).toBe('tamam');
  });
});

describe('istanbulGunBaslangici', () => {
  it('gün anahtarının İstanbul gece yarısı (UTC+3) anı', () => {
    expect(istanbulGunBaslangici('2026-12-12').toISOString()).toBe('2026-12-11T21:00:00.000Z');
    expect(istanbulGunBaslangici('2026-07-01').toISOString()).toBe('2026-06-30T21:00:00.000Z');   // yaz saati yok (2016'dan beri sabit +03)
  });
});

describe('kullaniciSayaci (D1-a)', () => {
  const GUN = '2026-12-12';
  it('anahtar KULLANICIDIR: A tavana dayanınca B etkilenmez; kovalar ayrı', () => {
    const s = kullaniciSayaci();
    expect([1, 2, 3, 4].map(() => s.dene('A', 'cekirdek', GUN, TAVAN))).toEqual(['tamam', 'tamam', 'tamam', 'dolu']);
    expect(s.dene('A', 'gurultu', GUN, TAVAN)).toBe('tamam');
    expect(s.dene('B', 'cekirdek', GUN, TAVAN)).toBe('tamam');
  });
  it('tohum gerekmez (ilk çağrıda kendiliğinden açılır); dolu iken sayaç artmaz, iade yer açar, sıfırın altına inmez', () => {
    const s = kullaniciSayaci();
    for (let i = 0; i < 3; i++) s.dene('A', 'cekirdek', GUN, TAVAN);
    expect(s.dene('A', 'cekirdek', GUN, TAVAN)).toBe('dolu');
    s.iade('A', 'cekirdek', GUN);
    expect(s.dene('A', 'cekirdek', GUN, TAVAN)).toBe('tamam');
    expect(s.dene('A', 'cekirdek', GUN, TAVAN)).toBe('dolu');
    const t = kullaniciSayaci();
    t.iade('Z', 'cekirdek', GUN);                                          // girdisiz iade: hata yok
    expect([1, 2, 3, 4].map(() => t.dene('Z', 'cekirdek', GUN, TAVAN))).toEqual(['tamam', 'tamam', 'tamam', 'dolu']);
  });
  it('gün değişimi sayacı sıfırlar; eski günün girdisi yeni gün girdisi açılınca silinir (bellek büyümez)', () => {
    const s = kullaniciSayaci();
    for (let i = 0; i < 4; i++) s.dene('A', 'cekirdek', '2026-12-11', TAVAN);
    s.dene('B', 'cekirdek', '2026-12-11', TAVAN);
    expect(s.girdiSayisi()).toBe(2);
    expect(s.dene('A', 'cekirdek', GUN, TAVAN)).toBe('tamam');             // yeni gün: sıfırdan
    expect(s.girdiSayisi()).toBe(1);                                       // 11'inin iki girdisi de gitti
  });
});
