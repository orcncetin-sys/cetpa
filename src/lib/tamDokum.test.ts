// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest';
import { parse } from 'pg-connection-string';
import { pgDumpAdaylari, baglantiOrtami, dokumAlinsinMi, silinecekDokumler, tamDokumHukmu } from './tamDokum';

const GIB = 1024 ** 3;
const DAKIKA = 60_000;
const GUN = 24 * 60 * DAKIKA;
const SIMDI = Date.UTC(2026, 0, 20, 12, 0);

describe('pgDumpAdaylari', () => {
  const surumKlasorleri = ['9.6', '15', '16', 'eski', '17rc'];
  const yol = (surum: string) => `C:\\Program Files\\PostgreSQL\\${surum}\\bin\\pg_dump.exe`;

  it('PG_DUMP_PATH doluysa tek aday odur', () => {
    for (const platform of ['win32', 'linux']) {
      expect(pgDumpAdaylari({ pgDumpPath: '/ornek/pg_dump', platform, surumKlasorleri })).toEqual(['/ornek/pg_dump']);
    }
  });

  it('win32: sürüm klasörleri sayıca büyükten küçüğe, sayı olmayan ad yok, sonda PATH adayı', () => {
    expect(pgDumpAdaylari({ pgDumpPath: '', platform: 'win32', surumKlasorleri }))
      .toEqual([yol('16'), yol('15'), yol('9.6'), 'pg_dump']);
    expect(yol('16')).toBe('C:\\Program Files\\PostgreSQL\\16\\bin\\pg_dump.exe');
  });

  it('öteki platformda yalnız PATH adayı', () => {
    expect(pgDumpAdaylari({ pgDumpPath: undefined, platform: 'linux', surumKlasorleri })).toEqual(['pg_dump']);
    expect(pgDumpAdaylari({ pgDumpPath: undefined, platform: 'darwin', surumKlasorleri })).toEqual(['pg_dump']);
  });
});

describe('baglantiOrtami', () => {
  const ortam = (adres: string) => {
    const sonuc = baglantiOrtami(parse(adres));
    for (const deger of Object.values(sonuc)) expect(deger).not.toContain(adres);
    return sonuc;
  };

  it('tam adres altı değişken verir', () => {
    expect(ortam('postgresql://kullanici:PAROLA-ISARETI@db.ornek.test:5433/vt?sslmode=verify-full')).toEqual({
      PGHOST: 'db.ornek.test', PGPORT: '5433', PGUSER: 'kullanici',
      PGPASSWORD: 'PAROLA-ISARETI', PGDATABASE: 'vt', PGSSLMODE: 'verify-full',
    });
  });

  it('yüzde kodlu kullanıcı, parola ve veritabanı adı çözülmüş gelir', () => {
    expect(ortam('postgresql://k%40a:p%3A%23%2F%20x@db.ornek.test/v%C3%A9%20t'))
      .toMatchObject({ PGUSER: 'k@a', PGPASSWORD: 'p:#/ x', PGDATABASE: 'vé t' });
  });

  it('soket biçiminde PGHOST soket yoludur', () => {
    expect(ortam('postgresql://u:PAROLA-ISARETI@/vt?host=/var/run/ornek'))
      .toEqual({ PGHOST: '/var/run/ornek', PGUSER: 'u', PGPASSWORD: 'PAROLA-ISARETI', PGDATABASE: 'vt' });
  });

  it('IPv6 sunucu adından köşeli ayraçlar atılır', () => {
    expect(ortam('postgresql://u:p@[::1]:5432/vt').PGHOST).toBe('::1');
  });

  it('parolasız ve boş parolalı adreste PGPASSWORD anahtarı yok', () => {
    expect(ortam('postgresql://u@db.ornek.test/vt')).not.toHaveProperty('PGPASSWORD');
    expect(ortam('postgresql://u:@db.ornek.test/vt')).not.toHaveProperty('PGPASSWORD');
  });

  it('eksik alan için değişken hiç konmaz', () => {
    expect(ortam('postgresql://db.ornek.test')).toEqual({ PGHOST: 'db.ornek.test' });
  });

  it('PGSSLMODE yalnız libpq değeriyle verilir; no-verify require olur', () => {
    const kip = (deger: string) => ortam(`postgresql://u:p@db.ornek.test/vt?sslmode=${deger}`);
    expect(kip('no-verify').PGSSLMODE).toBe('require');
    expect(kip('disable').PGSSLMODE).toBe('disable');
    expect(kip('uydurma')).not.toHaveProperty('PGSSLMODE');
    for (const deger of ['allow', 'prefer', 'require', 'verify-ca', 'verify-full']) {
      expect(baglantiOrtami({ sslmode: deger })).toEqual({ PGSSLMODE: deger });
    }
  });
});

describe('dokumAlinsinMi', () => {
  it('5 GiB altında alınmaz, sınırda alınır', () => {
    expect(dokumAlinsinMi({ bosBayt: 5 * GIB - 1, sonDokumBayt: 1 })).toBe(false);
    expect(dokumAlinsinMi({ bosBayt: 5 * GIB, sonDokumBayt: 1 })).toBe(true);
  });

  it('boş alan son dökümün 3 katının altındaysa alınmaz', () => {
    expect(dokumAlinsinMi({ bosBayt: 9 * GIB - 1, sonDokumBayt: 3 * GIB })).toBe(false);
    expect(dokumAlinsinMi({ bosBayt: 9 * GIB, sonDokumBayt: 3 * GIB })).toBe(true);
  });

  it('ilk koşuda yalnız 5 GiB kuralı geçerlidir', () => {
    expect(dokumAlinsinMi({ bosBayt: 5 * GIB })).toBe(true);
    expect(dokumAlinsinMi({ bosBayt: 5 * GIB - 1 })).toBe(false);
  });
});

describe('silinecekDokumler', () => {
  const dosya = (ad: string, zamanMs: number, bayt = 1000) => ({ ad, zamanMs, bayt });
  const dokum = (no: string, zamanMs: number, bayt?: number) => dosya(`cetpa_tam_${no}.dump`, zamanMs, bayt);
  const ad = (no: string) => `cetpa_tam_${no}.dump`;
  const sil = (dosyalar: ReturnType<typeof dosya>[]) => silinecekDokumler(dosyalar, SIMDI).sort();
  afterEach(() => vi.unstubAllEnvs());

  it('aynı günün yalnız en yeni dökümü kalır', () => {
    const dosyalar = [
      dokum('bugun-1', SIMDI - 3 * DAKIKA),
      dokum('bugun-2', SIMDI - 2 * DAKIKA),
      dokum('bugun-3', SIMDI - DAKIKA),
      ...[1, 2, 3, 4, 5, 6].map(g => dokum(`gun-${g}`, SIMDI - g * GUN)),
    ];
    expect(sil(dosyalar)).toEqual([ad('bugun-1'), ad('bugun-2')]);
  });

  it('gün UTC gününe göre ayrılır', () => {
    // UTC koşan makinede yerel gün ile UTC günü aynıdır; ayrım görünsün diye dilim sabitlenir.
    vi.stubEnv('TZ', 'Europe/Istanbul');
    expect(sil([
      dokum('gece-oncesi', Date.UTC(2026, 0, 18, 23, 30)),
      dokum('gece-sonrasi', Date.UTC(2026, 0, 19, 0, 30)),
    ])).toEqual([]);
  });

  it('en yeni 7 günün dökümü kalır: 9 günde 9 dökümden en eski 2 silinir', () => {
    const dosyalar = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(g => dokum(`gun-${g}`, SIMDI - g * GUN));
    expect(sil(dosyalar)).toEqual([ad('gun-7'), ad('gun-8')]);
  });

  it('toplam 2 GiB aşılınca en eskiden silinir, tavana inince durur', () => {
    const dosyalar = [0, 1, 2, 3].map(g => dokum(`gun-${g}`, SIMDI - g * GUN, GIB));
    expect(sil(dosyalar)).toEqual([ad('gun-2'), ad('gun-3')]);
  });

  it('tavandan büyük tek döküm kalır', () => {
    expect(sil([dokum('dev', SIMDI - DAKIKA, 10 * GIB)])).toEqual([]);
  });

  it('en yeni döküm listede yer almaz', () => {
    const dosyalar = [
      dokum('yeni', SIMDI - 30 * GUN, 10 * GIB),
      dokum('eski', SIMDI - 31 * GUN, 10 * GIB),
    ];
    expect(sil(dosyalar)).toEqual([ad('eski')]);
  });

  it('sıra ada göre değil değişiklik zamanına göredir', () => {
    // Ad sırası zaman sırasının tersi: a en eski, i en yeni.
    const dosyalar = [...'abcdefghi'].map((h, i) => dokum(h, SIMDI - (8 - i) * GUN)).reverse();
    expect(sil(dosyalar)).toEqual([ad('a'), ad('b')]);
    expect(sil([dokum('z', SIMDI - 2 * DAKIKA), dokum('a', SIMDI - DAKIKA)])).toEqual([ad('z')]);
  });

  it('1 saatten eski geçici dosya silinir, daha yenisine dokunulmaz', () => {
    expect(sil([
      dosya('cetpa_tam_a_1.dump.tmp', SIMDI - 59 * DAKIKA),
      dosya('cetpa_tam_b_2.dump.tmp', SIMDI - 61 * DAKIKA),
    ])).toEqual(['cetpa_tam_b_2.dump.tmp']);
  });

  it('durum dosyası ve tanınmayan adlar listede yok, tavana da sayılmaz', () => {
    const yabanci = ['durum.json', 'durum.json.tmp', 'cetpa_db_ornek.dump', 'cetpa_tam_ornek.txt', 'x_cetpa_tam_1.dump']
      .map(a => dosya(a, SIMDI - 30 * GUN, 10 * GIB));
    expect(sil([...yabanci, dokum('a', SIMDI - GUN), dokum('b', SIMDI - 2 * GUN)])).toEqual([]);
  });
});

describe('tamDokumHukmu', () => {
  const SAAT = 60 * DAKIKA;
  const MB = 1024 ** 2;
  /** `ad` işlevin girdisi değildir; ayrıntıya dosya adı sızarsa aşağıdaki denetim görsün diye verilir. */
  const dokum = (yasMs: number, bayt = 3 * MB) => ({ ad: 'cetpa_tam_ornek.dump', bayt, zamanMs: SIMDI - yasMs });
  const durum = (sonuc: string, yasMs: number) => ({ zaman: new Date(SIMDI - yasMs).toISOString(), sonuc });
  const hukum = (d: ReturnType<typeof durum> | null, dokumler: ReturnType<typeof dokum>[]) => {
    const sonuc = tamDokumHukmu({ durum: d, dokumler, simdiMs: SIMDI });
    for (const parca of ['/', '\\', '.dump']) expect(sonuc.ayrinti).not.toContain(parca);
    return sonuc;
  };
  const METINLER = [
    ['pg_dump-yok', 'pg_dump bulunamadı'],
    ['pg_dump-cikis', 'pg_dump hata ile çıktı'],
    ['pg_dump-sure', 'pg_dump süre sınırını aştı'],
    ['adres-okunamadi', 'veritabanı adresi okunamadı'],
    ['disk-yetersiz', 'boş disk alanı yetersiz, döküm alınmadı'],
    ['disk-olculemedi', 'boş disk alanı ölçülemedi, döküm alınmadı'],
    ['kucuk-dokum', 'döküm beklenenden küçük çıktı'],
    ['yazilamadi', 'yedek klasörüne yazılamadı'],
  ];
  const KOSMADI = 'döküm yok; gece görevi henüz koşmadı ya da döküm üretmedi';

  it('döküm yok, durum yok: kırmızı', () => {
    expect(hukum(null, [])).toEqual({ ok: false, ayrinti: KOSMADI });
  });

  it.each(METINLER)('döküm yok, sonuç %s: kırmızı, sınıfın metniyle', (sonuc, metin) => {
    expect(hukum(durum(sonuc, SAAT), [])).toEqual({ ok: false, ayrinti: `döküm yok; ${metin}` });
  });

  it('döküm yok ve sonuç hata sınıfı değil: neden yazılmaz, koşmadı denir', () => {
    for (const sonuc of ['tamam', 'uydurma', 'constructor']) {
      expect(hukum(durum(sonuc, SAAT), [])).toEqual({ ok: false, ayrinti: KOSMADI });
    }
  });

  it('5 saatlik döküm ve tamam: yeşil; yaş, boyut, adet ve toplam yazılır', () => {
    // En yeni döküm listenin ortasında: sıra girdiye değil zamana göre.
    const dokumler = [dokum(29 * SAAT, 2 * MB), dokum(5 * SAAT, 3 * MB), dokum(53 * SAAT, MB)];
    expect(hukum(durum('tamam', 5 * SAAT), dokumler))
      .toEqual({ ok: true, ayrinti: 'son döküm 5 saat önce, 3.0 MB; tutulan 3 döküm, toplam 6.0 MB' });
  });

  it('25 saat 59 dakika yeşil, tam 26 saat kırmızı', () => {
    const once = 26 * SAAT - DAKIKA;
    expect(hukum(durum('tamam', once), [dokum(once)]).ok).toBe(true);
    expect(hukum(durum('tamam', 26 * SAAT), [dokum(26 * SAAT)]))
      .toEqual({ ok: false, ayrinti: 'son döküm 26 saat önce; gece görevi son 26 saatte döküm üretmedi' });
  });

  it('29 saatlik döküm ve tamam: kırmızı, tamam neden olarak yazılmaz', () => {
    const sonuc = hukum(durum('tamam', 29 * SAAT), [dokum(29 * SAAT)]);
    expect(sonuc).toEqual({ ok: false, ayrinti: 'son döküm 29 saat önce; gece görevi son 26 saatte döküm üretmedi' });
    expect(sonuc.ayrinti).not.toContain('tamam');
  });

  it('bayat döküm, durum yok: görev döküm üretmedi denir', () => {
    expect(hukum(null, [dokum(29 * SAAT)]).ayrinti)
      .toBe('son döküm 29 saat önce; gece görevi son 26 saatte döküm üretmedi');
  });

  it('bayat döküm ve ondan yeni hata kaydı: hatanın metni; eski hata kaydı neden sayılmaz', () => {
    expect(hukum(durum('pg_dump-sure', 5 * SAAT), [dokum(29 * SAAT)]))
      .toEqual({ ok: false, ayrinti: 'son döküm 29 saat önce; pg_dump süre sınırını aştı' });
    expect(hukum(durum('pg_dump-sure', 53 * SAAT), [dokum(29 * SAAT)]).ayrinti)
      .toBe('son döküm 29 saat önce; gece görevi son 26 saatte döküm üretmedi');
  });

  it('9 KB döküm taze olsa da kırmızı; 10.240 bayt yeşil, bir eksiği kırmızı', () => {
    const boyut = (bayt: number) => hukum(durum('tamam', SAAT), [dokum(SAAT, bayt)]).ok;
    expect(boyut(9 * 1024)).toBe(false);
    expect(boyut(10_239)).toBe(false);
    expect(boyut(10_240)).toBe(true);
  });

  it.each(METINLER)('taze döküm ve ondan yeni %s: kırmızı, sınıfın metniyle', (sonuc, metin) => {
    expect(hukum(durum(sonuc, SAAT), [dokum(5 * SAAT)]))
      .toEqual({ ok: false, ayrinti: `son koşu başarısız: ${metin}; eldeki döküm 5 saat önceki` });
  });

  it('taze döküm ve ondan eski hata kaydı: yeşil, durum güncel değil', () => {
    expect(hukum(durum('disk-yetersiz', 29 * SAAT), [dokum(5 * SAAT)])).toEqual({
      ok: true, ayrinti: 'son döküm 5 saat önce, 3.0 MB; tutulan 1 döküm, toplam 3.0 MB; durum kaydı güncel değil',
    });
  });

  it('durum dökümden 5 dakikadan az önceyse aynı koşunun sayılır', () => {
    const ok = (fark: number) => hukum(durum('yazilamadi', 5 * SAAT + fark), [dokum(5 * SAAT)]).ok;
    expect(ok(5 * DAKIKA - 1000)).toBe(false);
    expect(ok(5 * DAKIKA)).toBe(true);
  });

  it('taze döküm, durum yok: yeşil, durum kaydı yok', () => {
    expect(hukum(null, [dokum(5 * SAAT)])).toEqual({
      ok: true, ayrinti: 'son döküm 5 saat önce, 3.0 MB; tutulan 1 döküm, toplam 3.0 MB; durum kaydı yok',
    });
  });

  it.each(['constructor', 'uydurma'])('sözlükte olmayan sonuç (%s) aynen yazılmaz', sonuc => {
    expect(hukum(durum(sonuc, SAAT), [dokum(5 * SAAT)]))
      .toEqual({ ok: false, ayrinti: 'son koşu başarısız: bilinmeyen neden; eldeki döküm 5 saat önceki' });
    expect(hukum(durum(sonuc, SAAT), [dokum(29 * SAAT)]))
      .toEqual({ ok: false, ayrinti: 'son döküm 29 saat önce; bilinmeyen neden' });
  });
});
