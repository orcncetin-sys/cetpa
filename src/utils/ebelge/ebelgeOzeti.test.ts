/**
 * ebelgeOzeti.test.ts — e-belge durum özetinin İSTEMCİ kuralları (şartname «e-belge gece» EG4 / EG8 / EG9 / EG10, EH4 / EH5; 08.12.2026).
 *
 * NEDEN VAR — Pano'daki E-Belge kartı hiçbir kodun yazmadığı bir alanı okuyup HER ZAMAN «GİB Bağlı Değil» diyordu; e-Belge
 * Merkezi'ndeki rozet elle tıklanan bir anahtardı. İkisi de artık sunucunun yazdığı dört bloğu bu dosyadaki TEK kuralla okur.
 * Burada kilitlenenler, kuralın «sahte kesinlik» üretebileceği yerlerdir:
 *
 *   1. `ozetCoz` — yanıt başarılı değilse `null` («alınamadı»; «bağlı değil» DEĞİL). Başarılı yanıtta biçimi bozuk blok YALNIZ
 *      kendisi `null` olur (öteki bloklar düşmez); hiç yazılmamış blok da `null`'dır ama özetin kendisi `null` OLMAZ.
 *   2. `gibSorguDurumu` — bayat başarı «bağlı» SAYILMAZ: eşik TAM 36. saattir (36 dâhil). Başarısız sorgu ne kadar eski olursa
 *      olsun «başarısız»dır («bayat»a dönüp kehribara yumuşamaz). Zamanı okunamayan blok «yok»tur (tarih uydurulmaz).
 *   3. `kisaZaman` — `GG.AA SS:DD`, İSTANBUL saatiyle; tarayıcının dilimi başka olsa da (sunucu ISO / UTC yazar).
 *   4. `basarisizCekimler` — yalnız başarısız ÇEKİM blokları (GİB sorgusu bu listeye girmez: onun yeri rozet), sıra sabit.
 *
 * MUTASYON AYIRT EDİCİLİĞİ: eşik iddiaları sınırın iki yanını da sınar (36 sa − 1 ms «bağlı», 36 sa «bayat»); dilim iddiası süreç
 * dilimini değiştirip ÖNCE değiştiğini kanıtlar (makine İstanbul'dayken `timeZone` seçeneği silinse de yeşil kalan test olmasın).
 */
import { describe, it, expect, afterEach } from 'vitest';
import {
  ozetCoz, gibSorguDurumu, kisaZaman, basarisizCekimler, GIB_BAYAT_SAAT,
  type EBelgeDurumBlogu, type EBelgeOzeti,
} from './ebelgeOzeti';

const SAAT = 3_600_000;
/** Gece taramasının bittiği an: 08.12.2026 03:21 İstanbul = 00:21 UTC. */
const GECE = '2026-12-08T00:21:00.000Z';
const GECE_MS = Date.UTC(2026, 11, 8, 0, 21, 0);

const blok = (basarili: boolean, zaman = GECE, not = ''): EBelgeDurumBlogu => ({ basarili, zaman, not });
const BOS: EBelgeOzeti = { durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null };

describe('ozetCoz — yanıt başarılı değilse `null` (çağıran «alınamadı» der)', () => {
  const gecerliBloklar = { durumSorgu: blok(true), gelen: blok(false, GECE, 'Mikro hatası'), eIrsaliyeGiden: blok(true), eIrsaliyeGelen: blok(true) };

  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
    ['düz metin (IIS hata sayfası)', '<html>Bad Gateway</html>'],
    ['sayı', 42],
    ['boş nesne (`success` yok)', {}],
    ['`success: false` — bloklar geçerli olsa da', { success: false, ...gecerliBloklar }],
    ["`success: 'true'` (metin) — yalnız TAM `true` başarıdır", { success: 'true', ...gecerliBloklar }],
    ['`success: 1`', { success: 1, ...gecerliBloklar }],
    ['hata gövdesi', { error: 'Bu veri için yetkiniz yok.' }],
  ])('%s → null', (_ad, ham) => {
    expect(ozetCoz(ham)).toBeNull();
  });

  it('başarılı yanıt, dört blok da geçerli → dördü de alan alan taşınır', () => {
    expect(ozetCoz({ success: true, ...gecerliBloklar })).toEqual({
      durumSorgu: { basarili: true, zaman: GECE, not: '' },
      gelen: { basarili: false, zaman: GECE, not: 'Mikro hatası' },
      eIrsaliyeGiden: { basarili: true, zaman: GECE, not: '' },
      eIrsaliyeGelen: { basarili: true, zaman: GECE, not: '' },
    });
  });

  it('başarılı ama HİÇ blok yazılmamış → özet VAR, dört blok `null` («henüz sorgulanmadı» ≠ «alınamadı»)', () => {
    const o = ozetCoz({ success: true });
    expect(o).not.toBeNull();
    expect(o).toEqual(BOS);
    expect(ozetCoz({ success: true, durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null })).toEqual(BOS);
  });

  it('özet YALNIZ dört bloğu taşır: eski `connected` / `lastCheck` alanları ve bloğun fazladan alanları geçmez', () => {
    const o = ozetCoz({ success: true, connected: true, lastCheck: GECE, durumSorgu: { ...blok(true, GECE, '12 belge soruldu'), connected: true, soruldu: 12 } });
    expect(Object.keys(o ?? {}).sort()).toEqual(['durumSorgu', 'eIrsaliyeGelen', 'eIrsaliyeGiden', 'gelen']);
    expect(Object.keys(o?.durumSorgu ?? {}).sort()).toEqual(['basarili', 'not', 'zaman']);
    expect(o?.durumSorgu).toEqual({ basarili: true, zaman: GECE, not: '12 belge soruldu' });
  });
});

describe('ozetCoz — biçimi bozuk blok YALNIZ kendisi `null` olur', () => {
  it.each<[string, unknown]>([
    ["`basarili` metin ('true')", { basarili: 'true', zaman: GECE, not: '' }],
    ['`basarili` sayı (1)', { basarili: 1, zaman: GECE, not: '' }],
    ['`basarili` yok', { zaman: GECE, not: '' }],
    ['`zaman` sayı (epoch ms)', { basarili: true, zaman: GECE_MS, not: '' }],
    ['`zaman` yok', { basarili: true, not: '' }],
    ['`zaman` null', { basarili: true, zaman: null, not: '' }],
    ['blok düz metin', 'başarılı'],
    ['blok `true`', true],
    ['blok boş dizi', []],
    ['blok boş nesne', {}],
  ])('%s → o blok null, öteki üç blok yerinde', (_ad, bozuk) => {
    const o = ozetCoz({ success: true, durumSorgu: blok(true), gelen: bozuk, eIrsaliyeGiden: blok(false, GECE, 'süre bütçesi doldu'), eIrsaliyeGelen: blok(true) });
    expect(o).toEqual({
      durumSorgu: blok(true),
      gelen: null,
      eIrsaliyeGiden: blok(false, GECE, 'süre bütçesi doldu'),
      eIrsaliyeGelen: blok(true),
    });
  });

  it('bozuk blok hangi adda olursa olsun yalnız o ad düşer (dört ad tek tek)', () => {
    const adlar = ['durumSorgu', 'gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen'] as const;
    for (const bozukAd of adlar) {
      const ham: Record<string, unknown> = { success: true };
      for (const ad of adlar) ham[ad] = ad === bozukAd ? { basarili: 'evet', zaman: GECE } : blok(true, GECE, ad);
      const o = ozetCoz(ham);
      for (const ad of adlar) expect(o?.[ad], `${bozukAd} bozukken ${ad}`).toEqual(ad === bozukAd ? null : blok(true, GECE, ad));
    }
  });

  it.each<[string, Record<string, unknown>]>([
    ['`not` alanı yok', { basarili: true, zaman: GECE }],
    ['`not` null', { basarili: true, zaman: GECE, not: null }],
    ['`not` sayı', { basarili: true, zaman: GECE, not: 502 }],
    ['`not` nesne', { basarili: true, zaman: GECE, not: { mesaj: 'x' } }],
  ])("%s → blok GEÇERLİ, not '' (boş metin; blok bu yüzden düşmez)", (_ad, ham) => {
    expect(ozetCoz({ success: true, gelen: ham })?.gelen).toEqual({ basarili: true, zaman: GECE, not: '' });
  });

  it('`not` metni aynen taşınır (kırpılmaz, kısaltılmaz): Mikro\'nun kendi cümlesi ekrana gider', () => {
    const mikro = 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu. Lütfen tekrar deneyin.';
    expect(ozetCoz({ success: true, gelen: { basarili: false, zaman: GECE, not: mikro } })?.gelen?.not).toBe(mikro);
  });
});

describe('gibSorguDurumu — kart ve rozetin TEK kuralı', () => {
  it('eşik sabiti 36 saat (şartname EG9; `SonSenkronRozeti` ile aynı)', () => {
    expect(GIB_BAYAT_SAAT).toBe(36);
  });

  it('blok yok → «yok» (bağlı da değil, kopuk da değil)', () => {
    expect(gibSorguDurumu(null, GECE_MS)).toEqual({ tur: 'yok' });
  });

  it.each<[string, string]>([
    ['boş metin', ''],
    ['serbest metin', 'dün gece'],
    ['tarih olmayan sayı metni', 'abc123'],
    ['geçersiz ay / gün', '2026-13-45T00:00:00.000Z'],
  ])('zamanı okunamayan blok (%s) → «yok»; başarılı da olsa başarısız da olsa tarih UYDURULMAZ', (_ad, zaman) => {
    expect(gibSorguDurumu(blok(true, zaman), GECE_MS)).toEqual({ tur: 'yok' });
    expect(gibSorguDurumu(blok(false, zaman, 'hata'), GECE_MS)).toEqual({ tur: 'yok' });
  });

  it('başarılı ve taze → «bağlı»; zaman bloğun zamanıdır (şimdi DEĞİL)', () => {
    const d = gibSorguDurumu(blok(true), GECE_MS + 5 * SAAT);
    expect(d).toEqual({ tur: 'bagli', zaman: new Date(GECE_MS) });
    expect(d.tur === 'bagli' && d.zaman.getTime()).toBe(GECE_MS);
    // Aynı an (0 saat) da bağlıdır.
    expect(gibSorguDurumu(blok(true), GECE_MS)).toEqual({ tur: 'bagli', zaman: new Date(GECE_MS) });
  });

  it('SINIR: 36 saatten 1 ms önce «bağlı», TAM 36. saatte «bayat» (36 dâhil)', () => {
    expect(gibSorguDurumu(blok(true), GECE_MS + 36 * SAAT - 1)).toEqual({ tur: 'bagli', zaman: new Date(GECE_MS) });
    expect(gibSorguDurumu(blok(true), GECE_MS + 36 * SAAT)).toEqual({ tur: 'bayat', zaman: new Date(GECE_MS), gun: 1 });
  });

  it.each<[string, number, number]>([
    ['36 sa', 1, 36],
    ['47 sa 59 dk', 1, 47 + 59 / 60],
    ['48 sa (tam iki gün)', 2, 48],
    ['71 sa 59 dk', 2, 71 + 59 / 60],
    ['72 sa', 3, 72],
    ['6 gün 5 sa', 6, 6 * 24 + 5],
    ['30 gün', 30, 30 * 24],
  ])('bayat gün sayısı AŞAĞI yuvarlanır: %s → %i gün', (_ad, gun, saat) => {
    const d = gibSorguDurumu(blok(true), GECE_MS + saat * SAAT);
    expect(d).toEqual({ tur: 'bayat', zaman: new Date(GECE_MS), gun });
  });

  it('başarısız (taze) → «başarısız» + zaman; gün alanı YOK', () => {
    const d = gibSorguDurumu(blok(false, GECE, 'Mikro yanıt vermedi'), GECE_MS + 2 * SAAT);
    expect(d).toEqual({ tur: 'basarisiz', zaman: new Date(GECE_MS) });
    expect('gun' in d).toBe(false);
  });

  it('başarısız blok BAYAT olsa da «başarısız»dır (kırmızı, kehribara yumuşamaz) — 36. saatte, 10 gün sonra', () => {
    expect(gibSorguDurumu(blok(false), GECE_MS + 36 * SAAT)).toEqual({ tur: 'basarisiz', zaman: new Date(GECE_MS) });
    expect(gibSorguDurumu(blok(false), GECE_MS + 240 * SAAT)).toEqual({ tur: 'basarisiz', zaman: new Date(GECE_MS) });
  });

  it('saat dilimi ekli ISO metni de okunur (sunucu +03:00 yazarsa an aynı)', () => {
    const d = gibSorguDurumu(blok(true, '2026-12-08T03:21:00+03:00'), GECE_MS + SAAT);
    expect(d).toEqual({ tur: 'bagli', zaman: new Date(GECE_MS) });
  });
});

describe('kisaZaman — `GG.AA SS:DD`, İstanbul saatiyle (EH5)', () => {
  const ilkDilim = process.env.TZ;
  afterEach(() => {
    if (ilkDilim === undefined) delete process.env.TZ; else process.env.TZ = ilkDilim;
  });

  it('UTC 00:21 → 03:21 (gece taramasının ekranda görünen saati)', () => {
    expect(kisaZaman(new Date(GECE))).toBe('08.12 03:21');
  });

  it('gün ve ay İstanbul\'a göre: UTC 21:30 (07.12) → 08.12 00:30; gece yarısı «24» değil «00»', () => {
    expect(kisaZaman(new Date('2026-12-07T21:30:00.000Z'))).toBe('08.12 00:30');
    expect(kisaZaman(new Date('2026-12-07T21:00:00.000Z'))).toBe('08.12 00:00');
    // Yıl sonu: UTC 31.12 22:05 → İstanbul 01.01 01:05.
    expect(kisaZaman(new Date('2026-12-31T22:05:00.000Z'))).toBe('01.01 01:05');
  });

  it('tek haneli gün / ay / saat / dakika iki haneye tamamlanır', () => {
    expect(kisaZaman(new Date('2026-01-05T06:07:00.000Z'))).toBe('05.01 09:07');
  });

  it('yazın da +3 (Türkiye yaz saati uygulamıyor): UTC 12:00 → 15:00', () => {
    expect(kisaZaman(new Date('2026-07-01T12:00:00.000Z'))).toBe('01.07 15:00');
  });

  it('öğleden sonra 24 saat biçimi: UTC 14:45 → 17:45 («05:45» değil)', () => {
    expect(kisaZaman(new Date('2026-12-08T14:45:00.000Z'))).toBe('08.12 17:45');
  });

  it.each<[string, number]>([
    ['America/Los_Angeles', 16],   // 07.12 16:21
    ['Asia/Tokyo', 9],             // 08.12 09:21
    ['UTC', 0],                    // 08.12 00:21
  ])('tarayıcı dilimi %s iken de İstanbul saati basılır', (dilim, yerelSaat) => {
    process.env.TZ = dilim;
    const d = new Date(GECE);
    // ÖNCE kanıt: süreç dilimi gerçekten değişti (yoksa aşağıdaki iddia İstanbul'daki makinede kendiliğinden geçerdi).
    expect(d.getHours(), 'süreç dilimi değişmedi: bu ortamda dilim iddiası sınanamıyor').toBe(yerelSaat);
    expect(new Intl.DateTimeFormat('tr-TR', { hour: '2-digit', hour12: false }).format(d)).toBe(String(yerelSaat).padStart(2, '0'));
    expect(kisaZaman(d)).toBe('08.12 03:21');
  });
});

describe('basarisizCekimler — e-Belge Merkezi başlığının altındaki uyarı satırları', () => {
  it('hiç blok yok → boş liste', () => {
    expect(basarisizCekimler(BOS)).toEqual([]);
  });

  it('üç çekim de başarılı → boş liste', () => {
    expect(basarisizCekimler({ durumSorgu: blok(true), gelen: blok(true), eIrsaliyeGiden: blok(true), eIrsaliyeGelen: blok(true) })).toEqual([]);
  });

  it('GİB sorgusu (`durumSorgu`) başarısızsa bu listeye GİRMEZ: onun yeri rozettir', () => {
    expect(basarisizCekimler({ ...BOS, durumSorgu: blok(false, GECE, 'GİB yanıt vermedi') })).toEqual([]);
    expect(basarisizCekimler({ durumSorgu: blok(false), gelen: blok(true), eIrsaliyeGiden: blok(true), eIrsaliyeGelen: blok(true) })).toEqual([]);
  });

  it('yalnız başarısız bloklar döner; her biri AYRI satır, zamanı ve notu kendi bloğundan', () => {
    const sonuc = basarisizCekimler({
      durumSorgu: blok(true),
      gelen: blok(false, '2026-12-08T00:31:00.000Z', 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu.'),
      eIrsaliyeGiden: blok(true, '2026-12-08T00:32:00.000Z', '4 kayıt'),
      eIrsaliyeGelen: blok(false, '2026-12-08T00:33:00.000Z', 'süre bütçesi doldu (3 sayfa okundu)'),
    });
    expect(sonuc).toEqual([
      { ad: 'gelen', zaman: '2026-12-08T00:31:00.000Z', not: 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu.' },
      { ad: 'eIrsaliyeGelen', zaman: '2026-12-08T00:33:00.000Z', not: 'süre bütçesi doldu (3 sayfa okundu)' },
    ]);
  });

  it.each(['gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen'] as const)('tek başına %s başarısız → tek satır, adı o', ad => {
    const o: EBelgeOzeti = { durumSorgu: blok(true), gelen: blok(true), eIrsaliyeGiden: blok(true), eIrsaliyeGelen: blok(true), [ad]: blok(false, GECE, `${ad} düştü`) };
    expect(basarisizCekimler(o)).toEqual([{ ad, zaman: GECE, not: `${ad} düştü` }]);
  });

  it('SIRA SABİT: gelen → e-irsaliye giden → e-irsaliye gelen (nesnenin anahtar sırasından bağımsız)', () => {
    const tersSira: EBelgeOzeti = {
      eIrsaliyeGelen: blok(false, GECE, 'c'),
      eIrsaliyeGiden: blok(false, GECE, 'b'),
      gelen: blok(false, GECE, 'a'),
      durumSorgu: null,
    };
    expect(basarisizCekimler(tersSira).map(x => x.ad)).toEqual(['gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen']);
    expect(basarisizCekimler(tersSira).map(x => x.not)).toEqual(['a', 'b', 'c']);
  });
});
