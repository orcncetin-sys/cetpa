// @vitest-environment node
/**
 * isKosturucu.test.ts — YY-1.2 K2: koşturucu (gövde sözleşmesi, koşu kaydı, yazım kuralları, üst üste koşu kapısı, açılış taraması)
 * ve «koleksiyon sınıfı». Kayıt GERÇEK SQL ile (PGlite = PostgreSQL WASM, `docs` şeması canlıyla aynı sabitten).
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach, afterAll } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { DOCS_TABLOSU_DDL } from './docsSema';
import { SERVER_ONLY_COLLECTIONS } from '../lib/collections';
import { IS_KATALOGU } from './isKatalogu';
import {
  kosturucu, initIsKosturucu, isKosturucuTestSifirla, isDurumu, yetimKosulariKapat, kuruluKayitlariYaz, suankiKosuId, ISKOSULARI_KOLEKSIYONU,
} from './isKosturucu';

const db = new PGlite();
type Satir = Record<string, unknown>;
const havuz = (ek?: (sql: string) => void) => ({
  query: vi.fn(async (sql: string, p?: unknown[]) => { ek?.(sql); return { rows: (await db.query(sql, p)).rows as Satir[], rowCount: 0 }; }),
});
const kayitlar = async (): Promise<Satir[]> =>
  (await db.query("SELECT id, data FROM docs WHERE coll = 'isKosulari' ORDER BY data->>'baslangic', id")).rows.map(r => ({ _id: (r as Satir).id, ...((r as Satir).data as Satir) }));
const bekle = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

beforeAll(async () => { await db.exec(DOCS_TABLOSU_DDL); });
afterAll(async () => { await db.close(); });
beforeEach(async () => { isKosturucuTestSifirla(); await db.query("DELETE FROM docs"); vi.spyOn(console, 'error').mockImplementation(() => undefined); vi.spyOn(console, 'warn').mockImplementation(() => undefined); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('koşturucu — gövde sözleşmesi ve koşu kaydı', () => {
  it('tamam / atlandi / hata dönüşleri kayda aynen geçer; ozet yalnız ad–tam sayı çiftidir', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    await kosturucu('saatlik-kart-senkronu', async () => ({ sonuc: 'tamam', ozet: { adim: 2, dusen: 0 }, kiraci: 'k1' }))();
    await kosturucu('gece-mikro', async () => ({ sonuc: 'atlandi', neden: 'kiraci-belirsiz' }))();
    await kosturucu('kur', async () => ({ sonuc: 'hata', neden: 'kaynak-yok' }))();
    const k = await kayitlar();
    expect(k).toHaveLength(3);
    const by = (is: string) => k.find(x => x.is === is)!;
    expect(by('saatlik-kart-senkronu')).toMatchObject({ sonuc: 'tamam', ozet: { adim: 2, dusen: 0 }, kiraci: 'k1' });
    expect(by('gece-mikro')).toMatchObject({ sonuc: 'atlandi', neden: 'kiraci-belirsiz' });
    expect(by('kur')).toMatchObject({ sonuc: 'hata', neden: 'kaynak-yok' });
    for (const x of k) {
      expect(typeof x.baslangic).toBe('string'); expect(typeof x.bitis).toBe('string'); expect(typeof x.sureMs).toBe('number');
      expect(x).not.toHaveProperty('companyId'); expect(x).not.toHaveProperty('userId');
      expect(x._id).toMatch(new RegExp(`^${x.is}_\\d+_\\d{4}$`));
    }
  });

  it('kapalı kümede olmayan neden ve serbest metin ozet kayda GİRMEZ', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    await kosturucu('kur', (async () => ({ sonuc: 'hata', neden: 'Zeynep Yıldız 12.345,67 TL', ozet: { ad: 'a@b.com', sayi: 3, kesir: 1.5, 'Zeynep Y': 4 } })) as never)();
    const [x] = await kayitlar();
    expect(x.neden).toBe('adim-hatasi');
    expect(x.ozet).toEqual({ sayi: 3 });
    expect(JSON.stringify(x)).not.toMatch(/Zeynep|a@b\.com|12\.345/);
  });

  it('gövde fırlatırsa hata + istisna:<sınıf adı>; ham ileti kayıtta ve bellek durumunda YOK (yalnız konsolda)', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    class MikroHatasi extends Error { constructor(m: string) { super(m); this.name = 'MikroHatasi'; } }
    await kosturucu('gece-mikro', async () => { throw new MikroHatasi('Zeynep Yıldız 12.345,67 TL a@b.com'); })();
    const [x] = await kayitlar();
    expect(x).toMatchObject({ sonuc: 'hata', neden: 'istisna:MikroHatasi' });
    expect(JSON.stringify(x)).not.toMatch(/Zeynep|12\.345|a@b\.com/);
    expect(JSON.stringify(isDurumu('gece-mikro'))).not.toMatch(/Zeynep|12\.345|a@b\.com/);
    expect(console.error).toHaveBeenCalled();
  });

  it('fırlatılan şey Error değilse istisna:bilinmeyen; garip ad kapalı biçime indirilir', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    await kosturucu('kur', async () => { throw 'düz metin a@b.com'; })();   // eslint-disable-line no-throw-literal
    const e = new Error('x'); e.name = 'Zeynep Yıldız a@b.com';
    await kosturucu('saklama', async () => { throw e; })();
    const k = await kayitlar();
    expect(k.map(x => x.neden).sort()).toEqual(['istisna:Error', 'istisna:bilinmeyen']);
  });

  it('gövde BEKLENİR: 50 ms süren gövdede sureMs ≥ 50 ve sonuç gövdenin dönüşünden gelir', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    await kosturucu('saklama', async () => { await bekle(50); return { sonuc: 'tamam' as const, ozet: { silinen: 4 } }; })();
    const [x] = await kayitlar();
    expect(x.sureMs as number).toBeGreaterThanOrEqual(50);
    expect(x).toMatchObject({ sonuc: 'tamam', ozet: { silinen: 4 } });
  });

  it('başlangıçta `kosuyor` yazılır ve suankiKosuId bu kaydın kimliğidir; bitişte AYNI belge tamamlanır', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    let id: string | null = null; let ortada: Satir[] = [];
    await kosturucu('bekci', async () => { id = suankiKosuId('bekci'); await bekle(20); ortada = await kayitlar(); return { sonuc: 'tamam' }; })();
    expect(ortada).toHaveLength(1);
    expect(ortada[0]).toMatchObject({ sonuc: 'kosuyor', is: 'bekci', _id: id });
    expect(ortada[0]).not.toHaveProperty('bitis');
    const son = await kayitlar();
    expect(son).toHaveLength(1);
    expect(son[0]).toMatchObject({ sonuc: 'tamam', _id: id });
    expect(suankiKosuId('bekci')).toBeNull();
  });
});

describe('koşturucu — yazım kuralları', () => {
  it('başlangıç yazımı fırlatır, bitiş yazımı geçer → belge tam alanlarla var (update kullanılmaz)', async () => {
    let ilk = true;
    const p = havuz(() => { if (ilk) { ilk = false; throw new Error('bağlantı koptu'); } });
    initIsKosturucu({ getPgPool: () => p });
    await kosturucu('kur', async () => ({ sonuc: 'tamam', ozet: { birincilDustu: 1 } }))();
    const k = await kayitlar();
    expect(k).toHaveLength(1);
    expect(k[0]).toMatchObject({ is: 'kur', sonuc: 'tamam', ozet: { birincilDustu: 1 } });
    expect(typeof k[0].baslangic).toBe('string'); expect(typeof k[0].bitis).toBe('string'); expect(typeof k[0].sureMs).toBe('number');
    expect(isDurumu('kur')?.yazilamayanKayit).toBe(1);
    for (const c of p.query.mock.calls) expect(String(c[0])).not.toMatch(/^\s*UPDATE/i);
  });

  it('geç gelen başlangıç yazımı biten kaydı EZMEZ (başlangıç yalnız `kosuyor` satırının üstüne yazar)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    let serbest!: () => void; const kapi = new Promise<void>(r => { serbest = r; });
    let n = 0;
    const p = { query: vi.fn(async (sql: string, par?: unknown[]) => { if (n++ === 0) await kapi; return { rows: (await db.query(sql, par)).rows as Satir[], rowCount: 0 }; }) };
    initIsKosturucu({ getPgPool: () => p });
    const kos = kosturucu('kur', async () => ({ sonuc: 'tamam' as const }))();
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(3100);   // bitiş yazımı geçti; başlangıç (kapıda) 3 sn'de terk edildi
    await kos;
    expect((await kayitlar())[0]).toMatchObject({ sonuc: 'tamam' });
    serbest();                                  // terk edilen başlangıç yazımı şimdi veritabanına ulaşır
    await vi.advanceTimersByTimeAsync(50);
    await new Promise<void>(r => setImmediate(r));
    expect((await kayitlar())[0]).toMatchObject({ sonuc: 'tamam' });
  });

  it('yazım hiç çözülmezken gövde yine koşar; 3 sn sınırından sonra terk edilir ve zamanlayıcı sızmaz', async () => {
    vi.useFakeTimers();
    const asili = { query: vi.fn(() => new Promise<never>(() => undefined)) };
    initIsKosturucu({ getPgPool: () => asili });
    const govde = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    let bitti = false;
    const kos = kosturucu('kur', govde)().then(() => { bitti = true; });
    await vi.advanceTimersByTimeAsync(0);
    expect(govde).toHaveBeenCalledTimes(1);          // başlangıç yazımı beklenmeden gövdeye geçildi
    await vi.advanceTimersByTimeAsync(2999);
    expect(bitti).toBe(false);                        // bitiş yazımı hâlâ bekliyor (≤ 3 sn)
    await vi.advanceTimersByTimeAsync(2);
    await kos;
    expect(bitti).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    expect(isDurumu('kur')?.yazilamayanKayit).toBe(2);   // başlangıç + bitiş
    expect(isDurumu('kur')?.sonuc).toBe('tamam');
  });

  it('havuz yok (yerel geliştirme) → HİÇ yazım yok, iş koşar, bellek durumu tutulur', async () => {
    initIsKosturucu({ getPgPool: () => null });
    const govde = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    await kosturucu('kur', govde)();
    expect(govde).toHaveBeenCalledTimes(1);
    expect(await kayitlar()).toHaveLength(0);
    expect(isDurumu('kur')).toMatchObject({ sonuc: 'tamam', yazilamayanKayit: 0 });
  });

  it('bağımlılık bağlanmadan çağrı → iş koşar, hata atmaz', async () => {
    const govde = vi.fn(async () => ({ sonuc: 'atlandi' as const, neden: 'bakim-kilidi' as const }));
    await expect(kosturucu('saatlik-kart-senkronu', govde)()).resolves.toBeUndefined();
    expect(govde).toHaveBeenCalledTimes(1);
    expect(isDurumu('saatlik-kart-senkronu')).toMatchObject({ sonuc: 'atlandi', neden: 'bakim-kilidi' });
  });

  it('disk nöbetçisi adıyla HİÇ veritabanı yazımı yok; yalnız bellek durumu (sonTamam, ardışık hata)', async () => {
    const p = havuz();
    initIsKosturucu({ getPgPool: () => p });
    await kosturucu('disk-nobetcisi', async () => ({ sonuc: 'tamam' }))();
    await kosturucu('disk-nobetcisi', async () => ({ sonuc: 'hata', neden: 'adim-hatasi' }))();
    await kosturucu('disk-nobetcisi', async () => { throw new Error('disk'); })();
    expect(p.query).not.toHaveBeenCalled();
    expect(await kayitlar()).toHaveLength(0);
    const d = isDurumu('disk-nobetcisi')!;
    expect(d).toMatchObject({ sonuc: 'hata', neden: 'istisna:Error', ardisikHata: 2 });
    expect(typeof d.sonTamamBitis).toBe('number');
  });

  it('katalogda olmayan ad kurulurken HATA verir (yanlış adla sessiz kayıt olmaz)', () => {
    expect(() => kosturucu('yok-boyle-is' as never, async () => ({ sonuc: 'tamam' }))).toThrow(/katalog/i);
  });

  it('sahte saat: baslangic / bitis / sureMs `simdi`den gelir', async () => {
    let t = Date.parse('2026-12-12T08:00:00.000Z');
    initIsKosturucu({ getPgPool: () => havuz(), simdi: () => t });
    await kosturucu('bekci', async () => { t += 1234; return { sonuc: 'tamam' }; })();
    const [x] = await kayitlar();
    expect(x).toMatchObject({ baslangic: '2026-12-12T08:00:00.000Z', bitis: '2026-12-12T08:00:01.234Z', sureMs: 1234 });
  });
});

describe('koşturucu — üst üste koşu kapısı', () => {
  it('önceki koşu sürerken ikinci tetik → gövde ÇAĞRILMAZ, atlandi + onceki-kosu-suruyor; birincisi etkilenmez', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    let birak!: () => void; const kapi = new Promise<void>(r => { birak = r; });
    const ilk = vi.fn(async () => { await kapi; return { sonuc: 'tamam' as const }; });
    const ikinci = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    const bir = kosturucu('gece-mikro', ilk)();
    await bekle(10);
    await kosturucu('gece-mikro', ikinci)();
    expect(ikinci).not.toHaveBeenCalled();
    birak(); await bir;
    const k = await kayitlar();
    expect(k.map(x => `${x.sonuc}/${x.neden ?? ''}`).sort()).toEqual(['atlandi/onceki-kosu-suruyor', 'tamam/']);
    expect(isDurumu('gece-mikro')?.sonuc).toBe('tamam');
    // bitince yeni tetik yeniden koşar
    await kosturucu('gece-mikro', ikinci)();
    expect(ikinci).toHaveBeenCalledTimes(1);
  });

  it('gövde fırlatsa da kapı açılır (finally)', async () => {
    initIsKosturucu({ getPgPool: () => havuz() });
    await kosturucu('kur', async () => { throw new Error('x'); })();
    const g = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    await kosturucu('kur', g)();
    expect(g).toHaveBeenCalledTimes(1);
  });
});

describe('koşturucu — takılan koşu kapıyı kalıcı kilitlemez (D1-c)', () => {
  // `kur`: en uzun süre 5 dk. Saat elle ilerler; takılan koşunun gövdesi elle bırakılana kadar dönmez.
  const SINIR = IS_KATALOGU.find(i => i.ad === 'kur')!.enUzunSureMs;
  const T0 = Date.parse('2026-12-12T10:00:00.000Z');
  const kur = () => {
    let t = T0;
    initIsKosturucu({ getPgPool: () => havuz(), simdi: () => t });
    return { ilerle: (ms: number) => { t += ms; } };
  };
  const tak = () => { let birak!: () => void; const kapi = new Promise<void>(r => { birak = r; }); return { kapi, birak }; };

  it('sınır dolmadan gelen tetik atlanır (onceki-kosu-suruyor); gövde çalışmaz', async () => {
    const saat = kur(); const t = tak();
    const takili = kosturucu('kur', async () => { await t.kapi; return { sonuc: 'tamam' as const }; })();
    await bekle(10);
    saat.ilerle(SINIR);   // tam sınırda: AŞILMADI
    const g = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    await kosturucu('kur', g)();
    expect(g).not.toHaveBeenCalled();
    expect((await kayitlar()).map(x => `${x.sonuc}/${x.neden ?? ''}`).sort()).toEqual(['atlandi/onceki-kosu-suruyor', 'kosuyor/']);
    t.birak(); await takili;
  });

  it('sınır aşılınca gövde ÇALIŞIR, takılan kayıt hata + sure-asimi olur; eski gövde dönünce yeni koşunun durumu ve işareti bozulmaz; sonraki tetik normal koşar', async () => {
    const saat = kur(); const eski = tak(); const yeni = tak();
    const takili = kosturucu('kur', async () => { await eski.kapi; return { sonuc: 'tamam' as const, ozet: { eski: 1 } }; })();
    await bekle(10);
    const takiliId = suankiKosuId('kur');
    saat.ilerle(SINIR + 1);
    const yeniGovde = vi.fn(async () => { await yeni.kapi; return { sonuc: 'tamam' as const, ozet: { yeni: 1 } }; });
    const yeniKosu = kosturucu('kur', yeniGovde)();
    await bekle(20);
    expect(yeniGovde).toHaveBeenCalledTimes(1);
    const yeniId = suankiKosuId('kur');
    expect(yeniId).not.toBeNull(); expect(yeniId).not.toBe(takiliId);
    expect((await kayitlar()).find(x => x._id === takiliId)).toMatchObject({ sonuc: 'hata', neden: 'sure-asimi' });
    expect(isDurumu('kur')).toMatchObject({ sonuc: 'kosuyor', ardisikHata: 1 });

    // Terk edilen koşu dönüyor: kendi kaydını yazar, yeni koşunun işaretine / belleğine dokunmaz.
    saat.ilerle(1000);
    eski.birak(); await takili;
    expect((await kayitlar()).find(x => x._id === takiliId)).toMatchObject({ sonuc: 'tamam', ozet: { eski: 1 } });
    expect(suankiKosuId('kur')).toBe(yeniId);
    expect(isDurumu('kur')).toMatchObject({ sonuc: 'kosuyor', ardisikHata: 1 });
    expect(isDurumu('kur')?.sonTamamBitis).toBeUndefined();
    // işaret yaşıyor: yeni koşu sürerken tetik hâlâ atlanır
    const ara = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    await kosturucu('kur', ara)();
    expect(ara).not.toHaveBeenCalled();

    yeni.birak(); await yeniKosu;
    expect(suankiKosuId('kur')).toBeNull();
    expect(isDurumu('kur')).toMatchObject({ sonuc: 'tamam', ardisikHata: 0 });
    const ucuncu = vi.fn(async () => ({ sonuc: 'tamam' as const }));
    await kosturucu('kur', ucuncu)();
    expect(ucuncu).toHaveBeenCalledTimes(1);
  });
});

describe('açılış: `kuruldu_<is>` kaydı (D1-b)', () => {
  const kuruldular = async () => (await kayitlar()).filter(x => x.sonuc === 'kuruldu');
  const ac = (...etkin: string[]) => (ad: string) => etkin.includes(ad);
  it('etkin ve veritabanına yazan her iş için TEK kayıt yazılır; etkin olmayan iş ve disk nöbetçisi için yazılmaz', async () => {
    const ILK = Date.parse('2026-12-12T10:00:00.000Z');
    const n = await kuruluKayitlariYaz({ havuz: havuz(), simdi: () => ILK, etkinMi: ac('kur', 'haftalik-rapor', 'disk-nobetcisi') });
    expect(n).toBe(2);
    const k = await kuruldular();
    expect(k.map(x => x._id).sort()).toEqual(['kuruldu_haftalik-rapor', 'kuruldu_kur']);
    expect(k.find(x => x.is === 'kur')).toMatchObject({ sonuc: 'kuruldu', baslangic: new Date(ILK).toISOString() });
    expect(k.some(x => x.is === 'disk-nobetcisi' || x.is === 'gece-mikro')).toBe(false);
  });
  it('ikinci açılışta mevcut kaydın zamanı DEĞİŞMEZ; sonradan etkinleşen iş yeni kayıt alır', async () => {
    const ILK = Date.parse('2026-12-12T10:00:00.000Z');
    await kuruluKayitlariYaz({ havuz: havuz(), simdi: () => ILK, etkinMi: ac('kur') });
    await kuruluKayitlariYaz({ havuz: havuz(), simdi: () => ILK + 86_400_000, etkinMi: ac('kur', 'gece-mikro') });
    const k = await kuruldular();
    expect(k.find(x => x.is === 'kur')?.baslangic).toBe(new Date(ILK).toISOString());
    expect(k.find(x => x.is === 'gece-mikro')?.baslangic).toBe(new Date(ILK + 86_400_000).toISOString());
  });
  it('havuz yok → 0; yazım hata verirse açılış reddedilmez, konsola yazılır', async () => {
    expect(await kuruluKayitlariYaz({ havuz: null, etkinMi: ac('kur') })).toBe(0);
    const bozuk = { query: vi.fn(async () => { throw new Error('bağlantı yok'); }) };
    await expect(kuruluKayitlariYaz({ havuz: bozuk, etkinMi: ac('kur') })).resolves.toBe(0);
    expect(console.error).toHaveBeenCalled();
  });
  it('yetim taraması `kuruldu` kaydına dokunmaz', async () => {
    const SUREC = Date.parse('2026-12-12T10:00:00.000Z');
    await kuruluKayitlariYaz({ havuz: havuz(), simdi: () => SUREC - 86_400_000, etkinMi: ac('kur') });
    expect(await yetimKosulariKapat({ havuz: havuz(), surecBaslangici: SUREC, simdi: () => SUREC + 1000 })).toBe(0);
    expect((await kuruldular())[0]).toMatchObject({ sonuc: 'kuruldu' });
  });
});

describe('açılış taraması — yarıda kalan `kosuyor` kayıtları', () => {
  const yaz = (id: string, ek: Satir) => db.query("INSERT INTO docs (coll, id, data) VALUES ('isKosulari', $1, $2::jsonb)", [id, JSON.stringify({ is: 'gece-mikro', ...ek })]);
  it('bu süreçten ÖNCE başlamış iki yetim hata + surec-yeniden-basladi ile kapanır; bu süreçte başlayana ve biten kayda dokunulmaz', async () => {
    const SUREC = Date.parse('2026-12-12T10:00:00.000Z');
    await yaz('a', { baslangic: '2026-12-11T03:20:00.000Z', sonuc: 'kosuyor' });
    await yaz('b', { baslangic: '2026-12-12T09:00:00.000Z', sonuc: 'kosuyor', is: 'kur' });
    await yaz('c', { baslangic: '2026-12-12T10:00:05.000Z', sonuc: 'kosuyor', is: 'bekci' });
    await yaz('d', { baslangic: '2026-12-11T03:20:00.000Z', bitis: '2026-12-11T03:30:00.000Z', sureMs: 600000, sonuc: 'tamam', is: 'saklama' });
    const n = await yetimKosulariKapat({ havuz: havuz(), surecBaslangici: SUREC, simdi: () => SUREC + 1000 });
    expect(n).toBe(2);
    const k = Object.fromEntries((await kayitlar()).map(x => [x._id as string, x]));
    expect(k.a).toMatchObject({ sonuc: 'hata', neden: 'surec-yeniden-basladi', bitis: '2026-12-12T10:00:01.000Z' });
    expect(k.a.sureMs).toBe(Date.parse('2026-12-12T10:00:01.000Z') - Date.parse('2026-12-11T03:20:00.000Z'));
    expect(k.b).toMatchObject({ sonuc: 'hata', neden: 'surec-yeniden-basladi' });
    expect(k.c).toMatchObject({ sonuc: 'kosuyor' });
    expect(k.d).toMatchObject({ sonuc: 'tamam' });
  });
  it('havuz yok → 0, okuma hatası → reject ETMEZ', async () => {
    await expect(yetimKosulariKapat({ havuz: null, surecBaslangici: 0 })).resolves.toBe(0);
    const bozuk = { query: vi.fn(async () => { throw new Error('PG yok'); }) };
    await expect(yetimKosulariKapat({ havuz: bozuk, surecBaslangici: 0 })).resolves.toBe(0);
  });
});

describe('koleksiyon sınıfı ve katalog', () => {
  it('isKosulari SERVER_ONLY (istemci /api/db ve akıştan okuyamaz / yazamaz)', () => {
    expect(ISKOSULARI_KOLEKSIYONU).toBe('isKosulari');
    expect(SERVER_ONLY_COLLECTIONS).toContain('isKosulari');
  });
  it('katalog: sekiz iş, takvimler bugünkü ifadeler, yalnız disk nöbetçisi bellek kaydı', () => {
    expect(Object.fromEntries(IS_KATALOGU.map(i => [i.ad, i.takvim]))).toEqual({
      'saatlik-kart-senkronu': '0 * * * *', 'gece-mikro': '20 3 * * *', 'aylik-tam-senkron': '0 2 1 * *', 'haftalik-rapor': '0 8 * * 1',
      'kur': '*/30 * * * *', 'saklama': '15 8 * * *', 'bekci': '30 8 * * *', 'disk-nobetcisi': '7 * * * *',
    });
    expect(IS_KATALOGU.filter(i => i.kayit === 'bellek').map(i => i.ad)).toEqual(['disk-nobetcisi']);
  });
});
