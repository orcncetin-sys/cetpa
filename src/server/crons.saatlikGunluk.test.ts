// @vitest-environment node
/**
 * crons.saatlikGunluk.test.ts — saatlik Mikro kart senkronunun (stok + cari) GÖRÜNÜRLÜĞÜ ve adım yalıtımı, GERÇEK `crons.ts`
 * gövdesiyle (08.12.2026).
 *
 * NEDEN VAR: canlıda saatlik iş 04.12.2026 15:02'den beri veri yazmıyordu ve hiçbir kalıcı iz bırakmıyordu. Koddaki nedenler:
 *   • iş `syncLog`'a HİÇ yazmıyordu (yalnız konsol) → her koşu TEK sistem satırı bırakır (başarı / hata; denetim hedef kiracıya);
 *   • `mikroListeTumu`'nun `tamam` bayrağı atılıyordu → Mikro hata dönünce boş / yarım listeyle «tamamlandı» deniyordu;
 *   • stok ve cari TEK try içindeydi → stok çekimi düşünce (zaman aşımı) cari adımı hiç koşmuyordu;
 *   • liste sayfaları genel 30 sn sınırıyla çekiliyordu (elle içe aktarma `listeZamanAsimiMs()` kullanır).
 * Beklenen kapı atlamaları (koşan arka plan işi, bakım kilidi, gece cari bakiye adımı) günlüğe YAZILMAZ: konsolda kalır.
 *
 * Düzenek `crons.kiraciTaramasi.test.ts` ile aynı: zamanlayıcı yerine işleri yakalayan sahte, saatlik iş elle koşturulur.
 * SAHTE OLANLAR: zamanlayıcı, Mikro istemcisi (Mikro'ya istek YOK), Mikro aynası, arka plan işi kapısı, veritabanı (yazımlar
 * bellekte toplanır). `bakimKilidi`, cari / stok eşlemesi ve `acilisTani` gerçek.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdminDbLike } from './adminDbTypes.js';
import type { SqlCalistirici } from './bakimKilidi.js';
import { hataSinifi, senkronSatiri, TANIMSIZ_AD } from './acilisTani.js';
import { initIsKosturucu, isKosturucuTestSifirla } from './isKosturucu.js';

type Yanit = { ok: boolean; status: number; data: unknown };
const yakalanan = vi.hoisted(() => ({ isler: new Map<string, () => Promise<unknown>>() }));
const sahte = vi.hoisted(() => ({
  listeZamanAsimi: 123_456,                                       // gerçek varsayılandan (120 000) FARKLI: sabit değil yardımcı bağlı mı
  mikroPost: vi.fn(async (_yontem: string, _govde: Record<string, unknown>, _mikroIcinde?: boolean, _secenek?: unknown): Promise<Yanit> =>
    ({ ok: true, status: 200, data: {} })),
  kimlik: vi.fn(async (): Promise<{ firmaKodu: string } | null> => ({ firmaKodu: 'SINAMA' })),
  arkaPlanIsiKosan: vi.fn((): string | null => null),
  sendMail: vi.fn(async (_ileti: Record<string, unknown>): Promise<unknown> => ({})),
  vergiOraniCoz: vi.fn((_indeks: unknown, _tablo: unknown): number | null => null),
}));

// Giden posta: taşıyıcı sahte (hiçbir posta sunucusuna bağlantı açılmaz); `smtpPosta` gerçek.
vi.mock('nodemailer', () => ({ createTransport: () => ({ sendMail: sahte.sendMail, verify: async () => true, close: () => undefined }) }));
vi.mock('./zamanla.js', () => ({
  IS_SAAT_DILIMI: 'Europe/Istanbul',
  zamanla: (ifade: string, is: () => Promise<unknown>) => { yakalanan.isler.set(ifade, is); return { stop() {}, start() {} }; },
}));
vi.mock('./mikroClient.js', () => ({
  getMikroCreds: sahte.kimlik,
  mikroPost: sahte.mikroPost,
  mikroData: (d: unknown) => d,                                   // sahte yanıt zarfsız: doğrudan { StokListesi: [...] }
  listeZamanAsimiMs: () => sahte.listeZamanAsimi,
  mikroStokMiktari: () => null,
  mikroSatisFiyatlari: () => ({}),
  mikroVergiOranlari: async () => new Map(),
  vergiOraniCoz: sahte.vergiOraniCoz,
}));
vi.mock('./mikroMirror.js', () => ({ mirrorMikroStoklar: async () => undefined, mirrorMikroCariler: async () => undefined }));
vi.mock('./mikro/arkaPlanIsi.js', () => ({ arkaPlanIsiKosan: sahte.arkaPlanIsiKosan }));

import { initCrons } from './crons.js';

type Belge = { id: string; veri: Record<string, unknown> };
const SAHIP: Belge = { id: 'sahip-uid', veri: { email: 'sahip@example.test', role: 'Admin' } };
const IKINCI: Belge = { id: 'ikinci-sahip', veri: { role: 'Admin' } };
const SAATLIK = '0 * * * *';
const ISLEM = 'saatlik-kart-senkronu';
const HEDEF = 'inventory-leads';

const stokSayfasi = (...kodlar: string[]): Yanit =>
  ({ ok: true, status: 200, data: { StokListesi: kodlar.map(k => ({ sto_kod: k, sto_isim: `Ürün ${k}`, sto_birim1_ad: 'ADET' })) } });
const cariSayfasi = (...kodlar: string[]): Yanit =>
  ({ ok: true, status: 200, data: { CariListesi: kodlar.map(k => ({
    // Bütün alanlar dolu: cari özetine «N satırın … alanı bilinmiyor» notu düşmesin (özet metni birebir ölçülüyor).
    cari_kod: k, cari_unvan1: `Cari ${k}`, cari_EMail: `${k}@example.test`, cari_CepTel: '0000', cari_vdaire_no: `VKN-${k}`,
    cari_vdaire_adi: 'SINAMA', cari_efatura_fl: 0, cari_hareket_tipi: 0,
  })) } });
const HATA_YANITI: Yanit = { ok: false, status: 500, data: 'Internal Server Error' };
const kodlar = (adet: number, onek: string) => Array.from({ length: adet }, (_, i) => `${onek}-${i}`);
/** Mikro'nun sayfa sayfa vereceği yanıtlar: yöntem → sayfa dizisi (dizin = `Index`); dizide olmayan sayfa BOŞ liste. `Error` fırlar. */
function mikroKur(yanitlar: Record<string, Array<Yanit | Error>>): void {
  sahte.mikroPost.mockImplementation(async (yontem, govde) => {
    const y = yanitlar[yontem]?.[Number(govde.Index)] ?? { ok: true, status: 200, data: {} };
    if (y instanceof Error) throw y;
    return y;
  });
}

type Yazim = { tur: 'set' | 'update'; koleksiyon: string; veri: Record<string, unknown> };
type GunlukCagrisi = [islem: string, hedef: string, ozet: string, basarili: boolean, mikroRef: string | null, hata: string | null,
  sure: number | null, aktor?: { uid: string; email: string }, ayrinti?: Record<string, unknown>, secenek?: { denetimKiracisi?: string; denetimsiz?: boolean }];
/** İşleri kurar. Dönen: işlenen (commit edilmiş) yazımlar ve `writeSyncLog` çağrıları. */
function kur(secenek: { kullanicilar?: Belge[]; pool?: SqlCalistirici | null; gunlukHatasi?: Error; kiraci?: string } = {}) {
  const yazimlar: Yazim[] = [];
  const gunluk: GunlukCagrisi[] = [];
  let sira = 0;
  const db = {
    collection: (ad: string) => ({
      get: async () => {
        if (ad !== 'users') throw new Error(`beklenmeyen koleksiyon okuması: ${ad}`);
        return { docs: (secenek.kullanicilar ?? [SAHIP]).map(b => ({ id: b.id, data: () => b.veri })) };
      },
      doc: () => ({ id: `yeni-${++sira}`, koleksiyon: ad }),
    }),
    batch: () => {
      const bekleyen: Yazim[] = [];
      return {
        set: (ref: { koleksiyon: string }, veri: Record<string, unknown>) => { bekleyen.push({ tur: 'set', koleksiyon: ref.koleksiyon, veri }); },
        update: (ref: { koleksiyon: string }, veri: Record<string, unknown>) => { bekleyen.push({ tur: 'update', koleksiyon: ref.koleksiyon, veri }); },
        commit: async () => { yazimlar.push(...bekleyen); },
      };
    },
  } as unknown as AdminDbLike;
  yakalanan.isler.clear();
  initCrons({
    getAdminDb: () => db,
    getPgPool: () => secenek.pool ?? null,
    tenantSnap: async () => ({ docs: [] }),                       // boş kiracı: Mikro'dan gelen her kart YENİ
    serverTenantId: async () => secenek.kiraci ?? '',
    pgServerTimestamp: () => ({ __op: 'serverTimestamp' }),
    writeSyncLog: async (...a: GunlukCagrisi) => { gunluk.push(a); if (secenek.gunlukHatasi) throw secenek.gunlukHatasi; },
  });
  const yazilan = (koleksiyon: string) => yazimlar.filter(y => y.koleksiyon === koleksiyon).length;
  return { yazimlar, gunluk, yazilan };
}
async function kostur(): Promise<void> {
  const is = yakalanan.isler.get(SAATLIK);
  expect(is, 'saatlik iş kayıtlı değil').toBeTypeOf('function');
  await is?.();
}

const uyarilar: string[] = [];
beforeEach(() => {
  vi.stubEnv('MIKRO_CRON_SYNC', 'true');
  vi.stubEnv('MIKRO_CRON_COMPANY_ID', '');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  uyarilar.length = 0;
  vi.spyOn(console, 'warn').mockImplementation((...a: unknown[]) => { uyarilar.push(a.map(String).join(' ')); });
  sahte.mikroPost.mockReset();
  sahte.kimlik.mockReset().mockResolvedValue({ firmaKodu: 'SINAMA' });
  sahte.arkaPlanIsiKosan.mockReset().mockReturnValue(null);
  sahte.vergiOraniCoz.mockReset().mockReturnValue(null);
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('saatlik kart senkronu: her koşu syncLog\'a TEK sistem satırı yazar', () => {
  it('başarı: stok + cari özetiyle tek satır; aktör sistem, denetim satırı HEDEF kiracıya', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi('S-1', 'S-2')], CariListesiV2: [cariSayfasi('C-1')] });
    const d = kur();
    await kostur();
    expect([d.yazilan('inventory'), d.yazilan('leads')]).toEqual([2, 1]);
    expect(d.gunluk).toHaveLength(1);
    expect(d.gunluk[0]).toEqual([
      ISLEM, HEDEF, 'stok: 2 yeni/0 güncel, cari: 1 yeni/0 güncel', true, null, null, expect.any(Number),
      // Başarılı koşu denetim kaydına YAZILMAZ (`denetimsiz`): günde 24 «başarılı» satır denetim kaydını doldururdu.
      { uid: 'system', email: '' }, undefined, { denetimKiracisi: 'sahip-uid', denetimsiz: true },
    ]);
  });

  it('satırın adları acilis-tani süzgecinden geçer (tanımlayıcı biçimi) ve satır sistem satırıdır', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi('S-1')], CariListesiV2: [cariSayfasi('C-1')] });
    const d = kur();
    await kostur();
    const [islem, hedef, ozet, basarili, , hata, sure, aktor] = d.gunluk[0];
    const tani = senkronSatiri({ operation: islem, entityType: hedef, entityId: ozet, success: basarili, error: hata, duration: sure, userId: aktor?.uid }, '2026-12-08T10:00:05.000Z');
    expect(tani).toMatchObject({ islem: ISLEM, hedef: HEDEF, sistem: true, basarili: true, hataSinifi: null });
    expect([tani.islem, tani.hedef]).not.toContain(TANIMSIZ_AD);
  });

  it('hedef kiracı belirsiz (iki gerçek kiracı): Mikro\'ya çağrı YOK, hata satırı yazılır', async () => {
    const d = kur({ kullanicilar: [SAHIP, IKINCI] });
    await kostur();
    expect(sahte.mikroPost).not.toHaveBeenCalled();
    expect(d.gunluk).toHaveLength(1);
    expect(d.gunluk[0].slice(0, 6)).toEqual([ISLEM, HEDEF, 'atlandı', false, null, 'hedef kiracı belirsiz']);
    expect(d.gunluk[0][7]).toEqual({ uid: 'system', email: '' });
  });

  it('Mikro kimlik bilgisi yok: sessiz dönüş YOK, hata satırı yazılır', async () => {
    sahte.kimlik.mockResolvedValue(null);
    const d = kur();
    await kostur();
    expect(sahte.mikroPost).not.toHaveBeenCalled();
    expect(d.gunluk.map(g => g.slice(0, 6))).toEqual([[ISLEM, HEDEF, 'atlandı', false, null, 'Mikro kimlik bilgisi yok']]);
  });

  it('adımlardan ÖNCE beklenmeyen istisna (kimlik okunurken): koşu sessiz ölmez, hata satırı yazılır', async () => {
    sahte.kimlik.mockRejectedValue(new Error('ayar belgesi okunamadı'));
    const d = kur();
    await expect(kostur()).resolves.toBeUndefined();
    expect(d.gunluk.map(g => g.slice(0, 6))).toEqual([[ISLEM, HEDEF, 'koşu tamamlanmadı', false, null, 'ayar belgesi okunamadı']]);
  });

  it('günlük yazılamazsa iş düşmez: veri yine yazılır, uyarı konsola düşer', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi('S-1')], CariListesiV2: [cariSayfasi('C-1')] });
    const d = kur({ gunlukHatasi: new Error('PG kapalı') });
    await expect(kostur()).resolves.toBeUndefined();
    expect([d.yazilan('inventory'), d.yazilan('leads')]).toEqual([1, 1]);
    expect(uyarilar.join('\n')).toContain('günlüğü yazılamadı');
  });
});

describe('saatlik kart senkronu: beklenen kapı atlamaları günlüğe YAZILMAZ (konsolda kalır)', () => {
  it('koşan arka plan işi varken: satır yok', async () => {
    sahte.arkaPlanIsiKosan.mockReturnValue('stokMiktarImport');
    const d = kur();
    await kostur();
    expect([d.gunluk, sahte.mikroPost.mock.calls.length]).toEqual([[], 0]);
  });

  it.each([
    ['bakım kilidi', (sql: string) => (/id = \$2/.test(sql) ? [{ data: { aciklama: 'lead birleştir', baslangic: new Date().toISOString() } }] : [])],
    ['gece cari bakiye adımı', (sql: string) => (/id LIKE/.test(sql) ? [{ id: 'yazici:mikro-cron:pull-bakiye', data: { baslangic: new Date().toISOString() } }] : [])],
  ])('%s varken: satır yok, Mikro\'ya çağrı yok', async (_ad, satirlar) => {
    const pool: SqlCalistirici = { query: async (sql: string) => ({ rows: /^SELECT/.test(sql) ? satirlar(sql) : [] }) };
    const d = kur({ pool });
    await kostur();
    expect([d.gunluk, sahte.mikroPost.mock.calls.length]).toEqual([[], 0]);
    expect(uyarilar.join('\n')).toContain('atlandı');
  });
});

describe('saatlik kart senkronu: yarım listeyle «tamamlandı» DENMEZ', () => {
  it('stok listesi ilk sayfada hata döner: stok adımı hata; boş listeyle başarı satırı YOK', async () => {
    mikroKur({ StokListesiV2: [HATA_YANITI], CariListesiV2: [cariSayfasi('C-1')] });
    const d = kur();
    await kostur();
    expect(d.gunluk).toHaveLength(1);
    expect(d.gunluk[0].slice(2, 6)).toEqual([
      'stok: hata, cari: 1 yeni/0 güncel', false, null, 'stok: StokListesiV2: liste tamamlanmadı (0 satır okundu)',
    ]);
  });

  it('stok listesi ikinci sayfada kesilir: okunan 500 kart YAZILMAZ, adım hata', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi(...kodlar(500, 'S')), HATA_YANITI], CariListesiV2: [cariSayfasi('C-1')] });
    const d = kur();
    await kostur();
    expect(d.yazilan('inventory')).toBe(0);
    expect(d.gunluk[0].slice(3, 6)).toEqual([false, null, 'stok: StokListesiV2: liste tamamlanmadı (500 satır okundu)']);
  });
});

describe('saatlik kart senkronu: bir adımın düşmesi ötekini ENGELLEMEZ', () => {
  it('stok çekimi zaman aşımıyla fırlar: cari adımı YİNE koşar; satır hata ve sınıfı zaman aşımı', async () => {
    mikroKur({
      StokListesiV2: [new DOMException('The operation was aborted due to timeout', 'TimeoutError')],
      CariListesiV2: [cariSayfasi('C-1', 'C-2')],
    });
    const d = kur();
    await kostur();
    expect([d.yazilan('inventory'), d.yazilan('leads')]).toEqual([0, 2]);
    expect(d.gunluk).toHaveLength(1);
    expect(d.gunluk[0].slice(2, 6)).toEqual([
      'stok: hata, cari: 2 yeni/0 güncel', false, null, 'stok: The operation was aborted due to timeout',
    ]);
    expect(hataSinifi(d.gunluk[0][5])).toBe('zamanAsimi');
    // Başarısız koşu denetim kaydına YAZILIR: `denetimsiz` yok.
    expect(d.gunluk[0][9]).toEqual({ denetimKiracisi: 'sahip-uid' });
  });

  it('cari listesi hata döner: stok adımı yazılmış kalır; satır hata, iki adımın sonucu da özette', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi('S-1')], CariListesiV2: [HATA_YANITI] });
    const d = kur();
    await kostur();
    expect([d.yazilan('inventory'), d.yazilan('leads')]).toEqual([1, 0]);
    expect(d.gunluk[0].slice(2, 6)).toEqual([
      'stok: 1 yeni/0 güncel, cari: hata', false, null, 'cari: CariListesiV2: liste tamamlanmadı (0 satır okundu)',
    ]);
  });

  it('iki adım da düşer: tek satır, iki hata da iletide', async () => {
    mikroKur({ StokListesiV2: [HATA_YANITI], CariListesiV2: [new Error('ECONNREFUSED')] });
    const d = kur();
    await kostur();
    expect(d.gunluk).toHaveLength(1);
    expect(d.gunluk[0].slice(2, 6)).toEqual([
      'stok: hata, cari: hata', false, null, 'stok: StokListesiV2: liste tamamlanmadı (0 satır okundu) · cari: ECONNREFUSED',
    ]);
  });

  it('stok adımı döngünün ORTASINDA düşer: bekleyen stok yazımı cari adımının yığınına TAŞINMAZ', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi('S-1', 'S-2')], CariListesiV2: [cariSayfasi('C-1')] });
    sahte.vergiOraniCoz.mockReturnValueOnce(null).mockImplementationOnce(() => { throw new Error('vergi indeksi okunamadı'); });
    const d = kur();
    await kostur();
    expect([d.yazilan('inventory'), d.yazilan('leads')]).toEqual([0, 1]);
    expect(d.gunluk[0].slice(2, 6)).toEqual(['stok: hata, cari: 1 yeni/0 güncel', false, null, 'stok: vergi indeksi okunamadı']);
  });
});

describe('saatlik kart senkronu: liste sayfaları projenin liste zaman aşımıyla çekilir', () => {
  it('StokListesiV2 ve CariListesiV2 sayfa çağrılarının HEPSİ `listeZamanAsimiMs()` değerini taşır', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi(...kodlar(500, 'S')), stokSayfasi('S-son')], CariListesiV2: [cariSayfasi('C-1')] });
    kur();
    await kostur();
    const cagrilar = sahte.mikroPost.mock.calls.map(c => [c[0], c[3]]);
    expect(cagrilar).toEqual([
      ['StokListesiV2', { zamanAsimiMs: sahte.listeZamanAsimi }], ['StokListesiV2', { zamanAsimiMs: sahte.listeZamanAsimi }],
      ['CariListesiV2', { zamanAsimiMs: sahte.listeZamanAsimi }],
    ]);
  });
});


// ── YY-1.2 K3 / K4: koşturucuya sonuç eşlemesi ───────────────────────────────────────────────────────────────────────────
// GERÇEK koşturucu, kayıt yazımı yerine sahte havuz (yazılan belgeler toplanır); iş gövdesi yukarıdaki düzenekle koşar.
const kosuKayitlari: Array<Record<string, unknown>> = [];
function kosuKaydiniDinle(): void {
  isKosturucuTestSifirla();
  kosuKayitlari.length = 0;
  initIsKosturucu({ getPgPool: () => ({ query: async (_sql: string, p?: unknown[]) => { kosuKayitlari.push(JSON.parse(String(p?.[2]))); return { rows: [] }; } }) });
}
const bitenKayit = (): Record<string, unknown> | undefined => {
  const biten = kosuKayitlari.filter(k => k.sonuc !== 'kosuyor');
  return biten[biten.length - 1];
};

describe('YY-1.2 K3 · saatlik iş: sonuç koşturucuya taşınır', () => {
  beforeEach(() => kosuKaydiniDinle());
  afterEach(() => isKosturucuTestSifirla());

  it('başarı: tamam + {adim: 2, dusen: 0}; kayıt işin adıyla', async () => {
    mikroKur({ StokListesiV2: [stokSayfasi('S-1')], CariListesiV2: [cariSayfasi('C-1')] });
    kur();
    await kostur();
    expect(bitenKayit()).toMatchObject({ is: ISLEM, sonuc: 'tamam', ozet: { adim: 2, dusen: 0 }, kiraci: 'sahip-uid' });
  });

  it('adım hatası (stok düşer): hata + adim-hatasi + {adim: 2, dusen: 1}', async () => {
    mikroKur({ StokListesiV2: [HATA_YANITI], CariListesiV2: [cariSayfasi('C-1')] });
    kur();
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi', ozet: { adim: 2, dusen: 1 } });
  });

  it('kapı 1 · koşan arka plan işi: atlandi + arka-plan-isi', async () => {
    sahte.arkaPlanIsiKosan.mockReturnValue('stokMiktarImport');
    kur();
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'arka-plan-isi' });
  });

  it.each([
    ['bakım kilidi', 'bakim-kilidi', (sql: string) => (/id = \$2/.test(sql) ? [{ data: { aciklama: 'lead birleştir', baslangic: new Date().toISOString() } }] : [])],
    ['gece cari bakiye adımı', 'gece-bakiye-adimi', (sql: string) => (/id LIKE/.test(sql) ? [{ id: 'yazici:mikro-cron:pull-bakiye', data: { baslangic: new Date().toISOString() } }] : [])],
  ])('kapı · %s: atlandi + %s', async (_ad, neden, satirlar) => {
    const pool: SqlCalistirici = { query: async (sql: string) => ({ rows: /^SELECT/.test(sql) ? satirlar(sql) : [] }) };
    kur({ pool });
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden });
  });

  it('kapı · yazıcı kaydından SONRA görülen arka plan işi: atlandi + arka-plan-isi', async () => {
    sahte.arkaPlanIsiKosan.mockReturnValueOnce(null).mockReturnValue('stokMiktarImport');
    kur();
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'arka-plan-isi' });
  });

  it('hedef kiracı belirsiz: atlandi + kiraci-belirsiz; Mikro kimliği yok: atlandi + mikro-kimligi-yok', async () => {
    kur({ kullanicilar: [SAHIP, IKINCI] });
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'kiraci-belirsiz' });
    sahte.kimlik.mockResolvedValue(null);
    kur();
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'mikro-kimligi-yok' });
  });

  it('adımlardan önce beklenmeyen istisna: hata + adim-hatasi (koşu sessiz kaybolmaz)', async () => {
    sahte.kimlik.mockRejectedValue(new Error('ayar belgesi okunamadı'));
    kur();
    await kostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'adim-hatasi' });
    expect(JSON.stringify(bitenKayit())).not.toContain('ayar belgesi');
  });

  it('bayrak kapalıyken iş HİÇ kurulmaz (etkinMi anlamı birebir)', () => {
    vi.stubEnv('MIKRO_CRON_SYNC', 'false');
    kur();
    expect(yakalanan.isler.has(SAATLIK)).toBe(false);
  });
});

describe('YY-1.2 K4 · haftalık rapor: sağlayıcı yanıtı OKUNUR', () => {
  const HAFTALIK = '0 8 * * 1';
  /** nodemailer hata biçimi: ham ileti alıcı adresini taşır (kayda / günlüğe düşmemeli). */
  const smtpHatasi = (ek: Record<string, unknown>) => async () => { throw Object.assign(new Error('ham sunucu metni: alici@example.test'), ek); };
  beforeEach(() => {
    kosuKaydiniDinle();
    vi.stubEnv('WEEKLY_REPORT_ENABLED', 'true');
    vi.stubEnv('REPORT_RECIPIENT_EMAIL', 'alici@example.test');
    // Kimlikli kip (uydurma değerler): yerel kipte dış alan adlı sınama alıcısı ön redde düşerdi.
    vi.stubEnv('MAGAZA_BILDIRIM', '');
    vi.stubEnv('SMTP_HOST', 'posta.ornek.test');
    vi.stubEnv('SMTP_PORT', '');
    vi.stubEnv('SMTP_USER', 'gonderen@ornek.test');
    vi.stubEnv('SMTP_PASS', 'sinama-parolasi');
    sahte.sendMail.mockReset().mockResolvedValue({});
  });
  afterEach(() => { isKosturucuTestSifirla(); });

  async function haftalikKostur(): Promise<number> {
    kur({ kiraci: 'sahip-uid' });
    const is = yakalanan.isler.get(HAFTALIK);
    expect(is, 'haftalık rapor kayıtlı değil').toBeTypeOf('function');
    await is?.();
    return sahte.sendMail.mock.calls.length;
  }

  it.each([
    ['sunucu kabul etti', null, { sonuc: 'tamam' }],
    ['alıcı reddi (550)', { code: 'EENVELOPE', command: 'RCPT TO', responseCode: 550 }, { sonuc: 'hata', neden: 'posta-reddedildi' }],
    ['kimlik reddi (535)', { code: 'EAUTH', responseCode: 535 }, { sonuc: 'hata', neden: 'posta-reddedildi' }],
  ])('%s', async (_ad, hata, beklenen) => {
    if (hata) sahte.sendMail.mockImplementation(smtpHatasi(hata));
    expect(await haftalikKostur()).toBe(1);
    expect(bitenKayit()).toMatchObject({ is: 'haftalik-rapor', ...beklenen });
    expect(sahte.sendMail.mock.calls[0][0]).toMatchObject({ to: { name: '', address: 'alici@example.test' }, from: 'gonderen@ornek.test' });
  });

  it('ağ hatası: hata + ag-hatasi; kayıtta alıcı adresi ve ham ileti YOK', async () => {
    sahte.sendMail.mockImplementation(smtpHatasi({ code: 'ECONNECTION' }));
    await haftalikKostur();
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'ag-hatasi' });
    expect(JSON.stringify(kosuKayitlari)).not.toMatch(/alici@example|ham sunucu/);
  });

  it('erken dönüşler atlandi: alıcı / posta ayarı yok ya da posta kapalı → gönderim denenmez; hedef kiracı belirsiz → kiraci-belirsiz', async () => {
    for (const [ad, deger] of [['REPORT_RECIPIENT_EMAIL', ''], ['SMTP_PASS', ''], ['MAGAZA_BILDIRIM', 'kapali']]) {
      const eski = process.env[ad];
      vi.stubEnv(ad, deger);
      kosuKayitlari.length = 0;
      expect(await haftalikKostur(), ad).toBe(0);
      expect(bitenKayit(), ad).toMatchObject({ sonuc: 'atlandi' });
      vi.stubEnv(ad, eski ?? '');
    }
    kur({ kiraci: '' });
    await yakalanan.isler.get(HAFTALIK)?.();
    expect(sahte.sendMail).not.toHaveBeenCalled();
    expect(bitenKayit()).toMatchObject({ sonuc: 'atlandi', neden: 'kiraci-belirsiz' });
  });

  // Yerel kip + şirket dışı alıcı: bağlantı denenmeden ret; rapor ortak kutuya DÜŞMEZ.
  it('yerel kipte dış alıcı: posta-reddedildi, hiçbir kutuya gönderim yok', async () => {
    vi.stubEnv('SMTP_HOST', '127.0.0.1');   // tek aday: ret kalkarsa bile bu makinede yoklama yapılmaz
    vi.stubEnv('SMTP_USER', '');
    vi.stubEnv('SMTP_PASS', '');
    vi.stubEnv('APP_URL', 'https://ornek.test');
    expect(await haftalikKostur()).toBe(0);
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'posta-reddedildi' });
  });

  it('geçersiz alıcı adresi: posta-reddedildi; süre aşımı (belirsiz): ag-hatasi', async () => {
    vi.stubEnv('REPORT_RECIPIENT_EMAIL', 'bozuk adres');
    expect(await haftalikKostur()).toBe(0);
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'posta-reddedildi' });
    vi.stubEnv('REPORT_RECIPIENT_EMAIL', 'alici@example.test');
    kosuKayitlari.length = 0;
    vi.useFakeTimers();
    try {
      sahte.sendMail.mockImplementation(() => new Promise(() => undefined));
      const kosu = haftalikKostur();
      await vi.advanceTimersByTimeAsync(45_000);
      await kosu;
    } finally { vi.useRealTimers(); }
    expect(bitenKayit()).toMatchObject({ sonuc: 'hata', neden: 'ag-hatasi' });
  });

  it('bayrak kapalıyken haftalık iş kurulmaz', () => {
    vi.stubEnv('WEEKLY_REPORT_ENABLED', 'false');
    kur();
    expect(yakalanan.isler.has(HAFTALIK)).toBe(false);
  });
});
