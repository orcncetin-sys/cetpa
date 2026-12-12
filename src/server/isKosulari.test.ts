// @vitest-environment node
/**
 * isKosulari.test.ts — YY-1.2 K5 / K6'nın kullanacağı SAF okuyucu (`kosulariOku`) ve değerlendirme işlevi
 * (`zamanliIsleriDegerlendir`). Okuma GERÇEK SQL ile (PGlite); zaman `simdi: () => number` ile verilir.
 * Bekçiye / ops ucuna bağlama sonraki parçada: burada yalnız okuyucunun ve kuralların sözleşmesi sınanır.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { kosulariOku, zamanliIsleriDegerlendir, zamanliIslerBlogu, type KosuOkumasi } from './isKosulari';
import { IS_KATALOGU, isTanimi, etkinMi } from './isKatalogu';
import type { IsDurumu } from './isKosturucu';

const db = new PGlite();
const havuz = { query: vi.fn(async (sql: string, p?: unknown[]) => ({ rows: (await db.query(sql, p)).rows as Array<Record<string, unknown>> })) };
const SIMDI = Date.parse('2026-12-12T09:00:00.000Z');
const simdi = () => SIMDI;
const SAAT = 3_600_000;
const GUN = 24 * SAAT;
const iso = (oncekiMs: number) => new Date(SIMDI - oncekiMs).toISOString();
let sayac = 0;
const kayit = (is: string, oncekiMs: number, sonuc: string, ek: Record<string, unknown> = {}) => {
  const baslangic = iso(oncekiMs);
  const veri: Record<string, unknown> = { is, baslangic, sonuc, ...ek };
  if (sonuc !== 'kosuyor') { veri.bitis = new Date(Date.parse(baslangic) + 1000).toISOString(); veri.sureMs = 1000; }
  return db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', $1, $2::jsonb)", [`${is}_${++sayac}`, JSON.stringify(veri)]);
};
const kuruldu = (is: string, oncekiMs: number) =>
  db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', $1, $2::jsonb)", [`kuruldu_${is}`, JSON.stringify({ is, baslangic: iso(oncekiMs), sonuc: 'kuruldu' })]);
const hepsi = (_: string) => true;
const degerlendir = async (o: { etkin?: (ad: string) => boolean; mikro?: boolean; bellek?: Record<string, IsDurumu>; okuma?: KosuOkumasi; haricId?: string } = {}) =>
  zamanliIsleriDegerlendir({
    okuma: o.okuma ?? await kosulariOku(havuz, { haricId: o.haricId }), bellek: o.bellek ?? {}, simdi,
    etkinMi: o.etkin ?? hepsi, mikroKimligiVar: o.mikro ?? true, surecBaslangici: SIMDI - 5 * 60_000,
  });
const sadece = (ad: string) => (a: string) => a === ad;
const satir = (r: Awaited<ReturnType<typeof degerlendir>>, is: string) => r.isler.find(x => x.is === is)!;

beforeAll(async () => { await db.exec(DOCS_TABLOSU_DDL); });
afterAll(async () => { await db.close(); });
beforeEach(async () => { await db.query('DELETE FROM docs'); havuz.query.mockClear(); });

describe('katalog', () => {
  it('her iş için etkinMi: bayraksız işte true; bayraklı işte bugünkü koşul (=== \'true\')', () => {
    const eski = { m: process.env.MIKRO_CRON_SYNC, w: process.env.WEEKLY_REPORT_ENABLED };
    try {
      delete process.env.MIKRO_CRON_SYNC; delete process.env.WEEKLY_REPORT_ENABLED;
      expect(etkinMi('kur')).toBe(true); expect(etkinMi('bekci')).toBe(true);
      expect(etkinMi('gece-mikro')).toBe(false); expect(etkinMi('haftalik-rapor')).toBe(false);
      process.env.MIKRO_CRON_SYNC = 'true'; process.env.WEEKLY_REPORT_ENABLED = '1';
      expect(etkinMi('saatlik-kart-senkronu')).toBe(true); expect(etkinMi('aylik-tam-senkron')).toBe(true);
      expect(etkinMi('haftalik-rapor')).toBe(false);   // yalnız 'true'
    } finally {
      if (eski.m === undefined) delete process.env.MIKRO_CRON_SYNC; else process.env.MIKRO_CRON_SYNC = eski.m;
      if (eski.w === undefined) delete process.env.WEEKLY_REPORT_ENABLED; else process.env.WEEKLY_REPORT_ENABLED = eski.w;
    }
  });
  it('süre ve sessizlik sınırları şartnamedeki başlangıç varsayımlarıdır', () => {
    const s = (ad: Parameters<typeof isTanimi>[0]) => [isTanimi(ad).enUzunSessizlikMs / SAAT, isTanimi(ad).enUzunSureMs / 60_000];
    expect(s('saatlik-kart-senkronu')).toEqual([3, 30]); expect(s('gece-mikro')).toEqual([26, 240]);
    expect(s('aylik-tam-senkron')).toEqual([32 * 24, 360]); expect(s('haftalik-rapor')).toEqual([8 * 24, 30]);
    expect(s('kur')).toEqual([2, 5]); expect(s('saklama')).toEqual([26, 30]);
    expect(s('bekci')).toEqual([30, 30]); expect(s('disk-nobetcisi')).toEqual([3, 5]);
    expect(IS_KATALOGU.filter(i => i.mikro).map(i => i.ad)).toEqual(['saatlik-kart-senkronu', 'gece-mikro', 'aylik-tam-senkron']);
  });
});

describe('okuyucu', () => {
  it('iş başına son kayıt, son tamam, son iki biten koşu ve en eski kayıt; koleksiyonun tamamı çekilmez', async () => {
    await kayit('kur', 10 * GUN, 'tamam');
    await kayit('kur', 3 * SAAT, 'hata', { neden: 'kaynak-yok' });
    await kayit('kur', 2 * SAAT, 'tamam', { ozet: { birincilDustu: 1 } });
    await kayit('kur', 1 * SAAT, 'hata', { neden: 'kaynak-yok' });
    await kayit('kur', 30 * 60_000, 'kosuyor');
    await kayit('bekci', 5 * GUN, 'atlandi', { neden: 'kiraci-belirsiz' });
    const o = await kosulariOku(havuz);
    expect(o.isler.kur.enEski).toBe(iso(10 * GUN));
    expect(o.isler.bekci.enEski).toBe(iso(5 * GUN));
    expect(o.isler.bekci.sonBeklenmeyen).toBe(iso(5 * GUN));
    expect(o.isler.kur.son).toMatchObject({ sonuc: 'kosuyor' });
    expect(o.isler.kur.sonTamam).toMatchObject({ sonuc: 'tamam', ozet: { birincilDustu: 1 } });
    expect(o.isler.kur.sonBitenler.map(k => k.sonuc)).toEqual(['hata', 'tamam']);     // en yeni önce
    expect(o.isler.bekci.son).toMatchObject({ sonuc: 'atlandi', neden: 'kiraci-belirsiz' });
    expect(o.isler.bekci.sonTamam).toBeNull();
    // az sayıda sorgu, her biri sınırlı: satır sayısı kayıt sayısıyla büyümez (en çok iş × 2)
    expect(havuz.query.mock.calls.length).toBeLessThanOrEqual(4);
  });
  it('üst üste-koşu atlamaları «son kayıt» ve «biten koşu» sayılmaz (takılı `kosuyor` maskelenmez)', async () => {
    await kayit('gece-mikro', 3 * SAAT, 'kosuyor');
    await kayit('gece-mikro', 2 * SAAT, 'atlandi', { neden: 'onceki-kosu-suruyor' });
    await kayit('gece-mikro', 1 * SAAT, 'atlandi', { neden: 'onceki-kosu-suruyor' });
    const o = await kosulariOku(havuz);
    expect(o.isler['gece-mikro'].son).toMatchObject({ sonuc: 'kosuyor' });
    expect(o.isler['gece-mikro'].sonBitenler).toEqual([]);
  });
  it('`haricId` kendi süren kaydı okumadan çıkarır; tablo boşken boş okuma', async () => {
    expect(await kosulariOku(havuz)).toEqual({ isler: {} });
    await kayit('bekci', 2 * GUN, 'tamam');
    await db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', 'kendi', $1::jsonb)", [JSON.stringify({ is: 'bekci', baslangic: iso(60_000), sonuc: 'kosuyor' })]);
    const o = await kosulariOku(havuz, { haricId: 'kendi' });
    expect(o.isler.bekci.son).toMatchObject({ sonuc: 'tamam' });
  });
  it('başka koleksiyonun satırları okunmaz', async () => {
    await db.query("INSERT INTO docs (coll, id, data) VALUES ('syncLog', 'x', $1::jsonb)", [JSON.stringify({ is: 'kur', baslangic: iso(GUN), sonuc: 'tamam' })]);
    expect(await kosulariOku(havuz)).toEqual({ isler: {} });
  });
});

describe('değerlendirme — K5 kuralları', () => {
  it('taze `tamam` → sağlıklı', async () => {
    await kayit('kur', 30 * 60_000, 'tamam', { ozet: { birincilDustu: 0 } });
    const r = await degerlendir({ etkin: sadece('kur') });
    expect(satir(r, 'kur')).toMatchObject({ durum: 'saglikli', ok: true });
    expect(satir(r, 'kur').detay).toMatch(/kur/);
    expect(r.ok).toBe(true);
  });
  it('eski `tamam` (en uzun sessizlikten eski) → kırmızı', async () => {
    await kayit('kur', 3 * SAAT, 'tamam');
    const r = await degerlendir({ etkin: sadece('kur') });
    expect(satir(r, 'kur')).toMatchObject({ durum: 'kirmizi', ok: false });
    expect(r.ok).toBe(false);
  });
  it('işin SON kaydı takılı `kosuyor` ve en uzun süreyi aşmış → kırmızı; süre dolmadıysa sağlıklı', async () => {
    await kayit('gece-mikro', 10 * SAAT, 'tamam');
    await kayit('gece-mikro', 5 * SAAT, 'kosuyor');   // 4 saat sınırı aşıldı
    expect(satir(await degerlendir({ etkin: sadece('gece-mikro') }), 'gece-mikro')).toMatchObject({ durum: 'kirmizi' });
    await db.query('DELETE FROM docs');
    await kayit('gece-mikro', 10 * SAAT, 'tamam');
    await kayit('gece-mikro', 1 * SAAT, 'kosuyor');
    expect(satir(await degerlendir({ etkin: sadece('gece-mikro') }), 'gece-mikro')).toMatchObject({ durum: 'saglikli' });
  });
  it('yetim `kosuyor` (eski) + daha yeni `tamam` → sağlıklı: eski kayıtlar sayılmaz', async () => {
    await kayit('gece-mikro', 2 * GUN, 'kosuyor');
    await kayit('gece-mikro', 1 * SAAT, 'tamam');
    expect(satir(await degerlendir({ etkin: sadece('gece-mikro') }), 'gece-mikro')).toMatchObject({ durum: 'saglikli' });
  });
  it('tek `hata` → sağlıklı, ayrıntıda görünür (son sonuç + neden + sayaçlar)', async () => {
    await kayit('kur', 50 * 60_000, 'tamam');
    await kayit('kur', 20 * 60_000, 'hata', { neden: 'kaynak-yok', ozet: { birincilDustu: 1 } });
    const s = satir(await degerlendir({ etkin: sadece('kur') }), 'kur');
    expect(s).toMatchObject({ durum: 'saglikli', ok: true });
    expect(s.detay).toMatch(/hata/); expect(s.detay).toMatch(/kaynak-yok/); expect(s.detay).toMatch(/birincilDustu=1/);
  });
  it('biten son iki koşu da `hata` → kırmızı; arada `atlandi` varsa zincir kırılır', async () => {
    await kayit('kur', 50 * 60_000, 'tamam');
    await kayit('kur', 30 * 60_000, 'hata', { neden: 'kaynak-yok' });
    await kayit('kur', 10 * 60_000, 'hata', { neden: 'kaynak-yok' });
    expect(satir(await degerlendir({ etkin: sadece('kur') }), 'kur')).toMatchObject({ durum: 'kirmizi' });
    await kayit('kur', 5 * 60_000, 'atlandi', { neden: 'onceki-kosu-suruyor' });   // sayılmaz: hâlâ kırmızı
    expect(satir(await degerlendir({ etkin: sadece('kur') }), 'kur')).toMatchObject({ durum: 'kirmizi' });
    await kayit('kur', 2 * 60_000, 'atlandi', { neden: 'kiraci-belirsiz' });
    expect(satir(await degerlendir({ etkin: sadece('kur') }), 'kur')).toMatchObject({ durum: 'saglikli' });
  });
  it('bayrağı kapalı iş «beklenmiyor»; Mikro kimliği yoksa üç Mikro işi «beklenmiyor»', async () => {
    const r = await degerlendir({ etkin: a => a !== 'haftalik-rapor', mikro: false });
    expect(satir(r, 'haftalik-rapor')).toMatchObject({ durum: 'beklenmiyor', ok: true });
    for (const a of ['saatlik-kart-senkronu', 'gece-mikro', 'aylik-tam-senkron']) expect(satir(r, a)).toMatchObject({ durum: 'beklenmiyor', ok: true });
    expect(satir(r, 'kur').durum).not.toBe('beklenmiyor');
  });
  it('hiç `tamam` kaydı olmayan iş: çıpa işin KENDİ `kuruldu` kaydıdır; tabloda 23 günlük başka iş kayıtları varken bugün etkinleşen haftalık rapor yeşil «henüz koşmadı» (m2)', async () => {
    await kayit('kur', 23 * GUN, 'tamam'); await kayit('bekci', 23 * GUN, 'tamam'); await kayit('saklama', 23 * GUN, 'tamam');
    await kuruldu('haftalik-rapor', 60_000);
    const r = await degerlendir({ etkin: sadece('haftalik-rapor') });
    expect(satir(r, 'haftalik-rapor')).toMatchObject({ durum: 'henuz-kosmadi', ok: true });
    expect(r.ok).toBe(true);
  });
  it('`kuruldu` 40 gün önce, aylık iş hiç koşmamış → kırmızı (başka işin tamam kaydı çıpayı taşımaz)', async () => {
    await kuruldu('aylik-tam-senkron', 40 * GUN);
    await kayit('kur', 1 * SAAT, 'tamam');
    const r = await degerlendir({ etkin: sadece('aylik-tam-senkron') });
    expect(satir(r, 'aylik-tam-senkron')).toMatchObject({ durum: 'kirmizi', ok: false });
    expect(satir(r, 'aylik-tam-senkron').detay).toMatch(/hiç başarılı koşu yok/);
  });
  it('`kuruldu` 40 gün önce ama 3 gün önce `mikro-kimligi-yok` atlaması var → yeşil; `kiraci-belirsiz` de aynı (m6)', async () => {
    await kuruldu('aylik-tam-senkron', 40 * GUN);
    await kayit('aylik-tam-senkron', 3 * GUN, 'atlandi', { neden: 'mikro-kimligi-yok' });
    expect(satir(await degerlendir({ etkin: sadece('aylik-tam-senkron') }), 'aylik-tam-senkron')).toMatchObject({ durum: 'henuz-kosmadi', ok: true });
    await db.query('DELETE FROM docs');
    await kuruldu('aylik-tam-senkron', 40 * GUN);
    await kayit('aylik-tam-senkron', 3 * GUN, 'atlandi', { neden: 'kiraci-belirsiz' });
    expect(satir(await degerlendir({ etkin: sadece('aylik-tam-senkron') }), 'aylik-tam-senkron').ok).toBe(true);
  });
  it('başka nedenli atlama (bakim-kilidi) çıpayı İLERLETMEZ', async () => {
    await kuruldu('aylik-tam-senkron', 40 * GUN);
    await kayit('aylik-tam-senkron', 3 * GUN, 'atlandi', { neden: 'bakim-kilidi' });
    expect(satir(await degerlendir({ etkin: sadece('aylik-tam-senkron') }), 'aylik-tam-senkron')).toMatchObject({ durum: 'kirmizi' });
  });
  it('`kuruldu` kaydı yok (eski kurulum): çıpa işin kendi en eski kaydı; hiç kaydı yoksa «henüz koşmadı»', async () => {
    await kayit('aylik-tam-senkron', 40 * GUN, 'hata', { neden: 'adim-hatasi' });
    expect(satir(await degerlendir({ etkin: sadece('aylik-tam-senkron') }), 'aylik-tam-senkron')).toMatchObject({ durum: 'kirmizi' });
    await db.query('DELETE FROM docs');
    expect(satir(await degerlendir({ etkin: sadece('aylik-tam-senkron') }), 'aylik-tam-senkron')).toMatchObject({ durum: 'henuz-kosmadi' });
  });
  it('`kuruldu` kaydı «son kayıt», «biten koşu» ve ops bloğuna girmez: yalnız `kuruldu` olan iş «henüz koşmadı», «son sonuç: yok» (m4)', async () => {
    await kuruldu('kur', 60_000);
    const okuma = await kosulariOku(havuz);
    expect(okuma.isler.kur.son).toBeNull();
    expect(okuma.isler.kur.sonTamam).toBeNull();
    expect(okuma.isler.kur.sonBitenler).toEqual([]);
    expect(okuma.isler.kur.kuruldu).toBe(iso(60_000));
    const s = satir(await degerlendir({ etkin: sadece('kur'), okuma }), 'kur');
    expect(s.durum).toBe('henuz-kosmadi');
    expect(s.detay).toContain('son sonuç: yok');
    expect(s.detay).not.toContain('kuruldu');
    expect(zamanliIslerBlogu(okuma, {}).kur).toMatchObject({ sonuc: null, baslangic: null, sonTamam: null });
  });
  it('`kuruldu` kaydı kendinden önceki gerçek kaydı «son» olmaktan çıkarmaz ve araya girip hata zincirini kırmaz', async () => {
    await kayit('kur', 50 * 60_000, 'hata', { neden: 'kaynak-yok' });
    await kayit('kur', 30 * 60_000, 'hata', { neden: 'kaynak-yok' });
    await kuruldu('kur', 5 * 60_000);
    const okuma = await kosulariOku(havuz);
    expect(okuma.isler.kur.son).toMatchObject({ sonuc: 'hata' });
    expect(satir(await degerlendir({ etkin: sadece('kur'), okuma }), 'kur')).toMatchObject({ durum: 'kirmizi' });
  });
  it('tablo boş → hepsi «henüz koşmadı», genel sonuç sağlıklı', async () => {
    const r = await degerlendir();
    expect(r.ok).toBe(true);
    expect(r.isler).toHaveLength(IS_KATALOGU.length);
    for (const x of r.isler.filter(i => i.is !== 'disk-nobetcisi')) expect(x.durum).toBe('henuz-kosmadi');
  });
  it('bekçinin kendi süren kaydı (haricId) alarm üretmez; çıkarılmazsa takılı sayılırdı', async () => {
    await kayit('bekci', 20 * SAAT, 'tamam');
    await db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', 'kendi', $1::jsonb)", [JSON.stringify({ is: 'bekci', baslangic: iso(2 * 60 * 60_000), sonuc: 'kosuyor' })]);
    expect(satir(await degerlendir({ etkin: sadece('bekci') }), 'bekci')).toMatchObject({ durum: 'kirmizi' });
    expect(satir(await degerlendir({ etkin: sadece('bekci'), haricId: 'kendi' }), 'bekci')).toMatchObject({ durum: 'saglikli' });
  });
  it('bayrak sınaması: etkinMi verilmezse katalogdaki bugünkü koşul kullanılır', async () => {
    const r = await zamanliIsleriDegerlendir({ okuma: { isler: {} }, bellek: {}, simdi, mikroKimligiVar: true, surecBaslangici: SIMDI });
    expect(r.isler.map(x => x.is)).toEqual(IS_KATALOGU.map(x => x.ad));
  });
});

describe('değerlendirme — disk nöbetçisi (yalnız bellek)', () => {
  const durum = (ek: Partial<IsDurumu>): IsDurumu => ({ baslangic: SIMDI - 60_000, bitis: SIMDI - 59_000, sonuc: 'tamam', yazilamayanKayit: 0, ardisikHata: 0, sonTamamBitis: SIMDI - 59_000, ...ek });
  it('taze bellek durumu sağlıklı; sessizlik aşılırsa kırmızı; üst üste iki hata kırmızı; takılı koşu kırmızı', async () => {
    const e = sadece('disk-nobetcisi');
    expect(satir(await degerlendir({ etkin: e, bellek: { 'disk-nobetcisi': durum({}) } }), 'disk-nobetcisi')).toMatchObject({ durum: 'saglikli' });
    expect(satir(await degerlendir({ etkin: e, bellek: { 'disk-nobetcisi': durum({ sonTamamBitis: SIMDI - 4 * SAAT }) } }), 'disk-nobetcisi')).toMatchObject({ durum: 'kirmizi' });
    expect(satir(await degerlendir({ etkin: e, bellek: { 'disk-nobetcisi': durum({ sonuc: 'hata', neden: 'adim-hatasi', ardisikHata: 1 }) } }), 'disk-nobetcisi')).toMatchObject({ durum: 'saglikli' });
    expect(satir(await degerlendir({ etkin: e, bellek: { 'disk-nobetcisi': durum({ sonuc: 'hata', neden: 'adim-hatasi', ardisikHata: 2 }) } }), 'disk-nobetcisi')).toMatchObject({ durum: 'kirmizi' });
    expect(satir(await degerlendir({ etkin: e, bellek: { 'disk-nobetcisi': durum({ sonuc: 'kosuyor', baslangic: SIMDI - 10 * 60_000, bitis: undefined, sonTamamBitis: SIMDI - 3_600_000 }) } }), 'disk-nobetcisi')).toMatchObject({ durum: 'kirmizi' });
  });
  it('bellekte durum yok: süreç tazeyken «henüz koşmadı», süreç 4 saatten eskiyken kırmızı (çıpa = süreç başlangıcı, yalnız bellek işi için)', async () => {
    const taze = await zamanliIsleriDegerlendir({ okuma: { isler: {} }, bellek: {}, simdi, etkinMi: sadece('disk-nobetcisi'), mikroKimligiVar: true, surecBaslangici: SIMDI - 60_000 });
    expect(satir(taze, 'disk-nobetcisi')).toMatchObject({ durum: 'henuz-kosmadi' });
    const eski = await zamanliIsleriDegerlendir({ okuma: { isler: {} }, bellek: {}, simdi, etkinMi: sadece('disk-nobetcisi'), mikroKimligiVar: true, surecBaslangici: SIMDI - 4 * SAAT });
    expect(satir(eski, 'disk-nobetcisi')).toMatchObject({ durum: 'kirmizi' });
  });
});
