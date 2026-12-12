// @vitest-environment node
/**
 * sozlesme.test.ts — Mikro SÖZLEŞME testi (YY-2.2a, şartname K3 madde 1, 2, 3, 5, 6, 7, 8; 12.12.2026). Ağa çıkmaz.
 * Madde 4 (tipli okuyan istemcinin gövde alanları): dosya sonundaki «madde 4» bölümü; gövdeler `hesaplananSapmalar`ın 3. parametresine girer.
 * Saf işlevler ve defter: `sozlesme.testDuzenegi.ts`. Tablo: `yontemler.ts`. Özet: `belge/mikroBelgeOzeti.json`.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { MIKRO_EVRAK_KAPILARI } from '../../lib/mikroEvrakKapilari.js';
import { mikroPost } from '../mikroClient.js';
import * as okuyan from './okuyanIstemci.js';
import { YONTEM_TABLOSU, type YontemKaydi } from './yontemler.js';
import { BAGLAM_ADLARI, belgedenOzet, govdeMetni, ozetMetni, type BelgeOzeti } from './belge/ozetUret.js';
import {
  BILINEN_SAPMALAR, SAPMA_TURLERI, defterFarki, govdeYollari, hesaplananSapmalar, sapmaKimligi, tabloHatalari,
  type DefterSatiri, type IstemciGovdesi, type YontemTablosu,
} from './sozlesme.testDuzenegi.js';

// Madde 4: tipli istemci gerçek `mikroClient`e hiç gitmez; `mikroPost` sahtesi gövdeyi ve çağrı biçimini yakalar (ağ yok).
vi.mock('../mikroClient.js', () => ({ mikroPost: vi.fn(async () => ({ ok: true, status: 200, data: {} })) }));

const OZET_METNI = readFileSync(fileURLToPath(new URL('./belge/mikroBelgeOzeti.json', import.meta.url)), 'utf-8');
const OZET: BelgeOzeti = JSON.parse(OZET_METNI);
const BOS_GOVDELER: ReadonlyMap<string, readonly IstemciGovdesi[]> = new Map();
const kopya = (t: YontemTablosu, degis: (ad: string, k: YontemKaydi) => YontemKaydi): YontemTablosu =>
  new Map([...t].map(([ad, k]) => [ad, degis(ad, k)]));
const govde = (yontem: string, ...g: unknown[]): ReadonlyMap<string, readonly IstemciGovdesi[]> =>
  new Map([[yontem, g.map((x, i) => ({ etiket: `temsili-${i}`, govde: x }))]]);

describe('madde 1 — tablo ↔ belge özeti', () => {
  it('«belge: var» her yöntem özette vardır; «belge: yok» olanlar özette YOKTUR ve kanıtı boş değildir', () => {
    expect(tabloHatalari(YONTEM_TABLOSU, OZET)).toEqual([]);
  });

  it('tablo 49 yöntem: 13 okuyan + 36 yazan; belgesiz 11 (1 okuyan + 10 yazan); beyaz listedeki her ad yazan ve zarf içinde', () => {
    const k = [...YONTEM_TABLOSU.values()];
    expect(YONTEM_TABLOSU.size).toBe(49);
    expect(k.filter(x => x.tur === 'okuyan')).toHaveLength(13);
    expect(k.filter(x => x.tur === 'yazan')).toHaveLength(36);
    expect(k.filter(x => x.belge === 'yok')).toHaveLength(11);
    expect(k.filter(x => x.belge === 'yok' && x.tur === 'okuyan')).toHaveLength(1);
    for (const ad of MIKRO_EVRAK_KAPILARI.keys()) {
      expect(YONTEM_TABLOSU.get(ad), ad).toMatchObject({ tur: 'yazan', zarf: 'icinde' });
    }
  });

  it('kanıt türleri: yalnız «canli-olcum» tarih taşır; elde kanıtı olmayan «dogrulanmadi» yazılır', () => {
    const kanitlar = [...YONTEM_TABLOSU].flatMap(([ad, k]) => (k.kanit ? [[ad, k.kanit] as const] : []));
    expect(kanitlar).toHaveLength(11);
    for (const [ad, kanit] of kanitlar) {
      if (kanit.tur === 'canli-olcum') expect(kanit.tarih, ad).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      else expect('tarih' in kanit, ad).toBe(false);
    }
    expect(kanitlar.filter(([, c]) => c.tur === 'canli-olcum').map(([ad]) => ad)).toEqual(['GenelAmacliMaliyetListesiV2']);
    expect(kanitlar.filter(([, c]) => c.tur === 'dogrulanmadi')).toHaveLength(10);
  });
});

describe('madde 2 ve 3 — zarf ve HTTP yöntemi', () => {
  const hesaplanan = hesaplananSapmalar(YONTEM_TABLOSU, OZET, BOS_GOVDELER);
  const tur = (t: string) => hesaplanan.filter(s => s.tur === t).map(s => s.id).sort();

  it('zarf sapması yalnız Kabul ve Red (belge İÇİNDE, kod DIŞINDA); farketmez ve belgesizler muaf', () => {
    expect(tur('zarf')).toEqual(['GelenFaturalarKabulV2:zarf', 'GelenFaturalarRedV2:zarf']);
  });

  it('HTTP sapması yalnız HealthCheck (belge GET, kod POST)', () => {
    expect(tur('http')).toEqual(['HealthCheck:http']);
  });

  it('tablo zarfı «belge» kaynaklıysa belgeyle ayrışmaz', () => {
    const ayrisan = new Set(hesaplanan.filter(s => s.tur === 'zarf').map(s => s.yontem));
    for (const [ad, k] of YONTEM_TABLOSU) if (k.zarfKaynagi === 'belge') expect(ayrisan.has(ad), ad).toBe(false);
  });
});

describe('madde 5 — bilinen sapma defteri', () => {
  it('hesaplanan sapma kümesi = defter kümesi (eksik, bayat ve yinelenen boş); defter 14 satır: 2 zarf + 1 http + 11 belgede-yok', () => {
    const fark = defterFarki(hesaplananSapmalar(YONTEM_TABLOSU, OZET, BOS_GOVDELER), BILINEN_SAPMALAR);
    expect(fark).toEqual({ eksik: [], bayat: [], yinelenen: [] });
    expect(BILINEN_SAPMALAR).toHaveLength(14);
    const sayim = (t: string) => BILINEN_SAPMALAR.filter(d => d.id.split(':')[1] === t).length;
    expect([sayim('zarf'), sayim('http'), sayim('belgede-yok')]).toEqual([2, 1, 11]);
  });

  it('her satır `yontem:tur[:alanYolu]` kimliği, boş olmayan not ve sahip, geçerli karar taşır; yöntem tabloda vardır', () => {
    for (const d of BILINEN_SAPMALAR) {
      const [yontem, tur, ...yol] = d.id.split(':');
      expect(YONTEM_TABLOSU.has(yontem), d.id).toBe(true);
      expect(SAPMA_TURLERI as readonly string[], d.id).toContain(tur);
      if (tur === 'alan' || tur === 'alan-buyuk-kucuk') expect(yol.join(':'), d.id).not.toBe('');
      else expect(yol, d.id).toEqual([]);
      expect(d.not.trim(), d.id).not.toBe('');
      expect(d.sahip.trim(), d.id).not.toBe('');
      expect(['bekliyor', 'kabul'], d.id).toContain(d.karar);
    }
  });

  it('okuyan yöntemlerde ALAN sapması defterde yoktur (çıkarsa deftere eklenmez: iş durur)', () => {
    expect(BILINEN_SAPMALAR.filter(d => /:alan(-buyuk-kucuk)?:/.test(d.id))).toEqual([]);
  });
});

describe('madde 6 — sözleşmenin DIŞINDA kalanlar (adıyla)', () => {
  it('bağlam alanları (CalismaYili türü dâhil; Alias, FirmaNo, SubeNo) özetin `ici` haritasında yoktur; `baglam` listesine ayrılmıştır', () => {
    for (const y of OZET.yontemler) {
      for (const yol of Object.keys(y.ici)) expect(BAGLAM_ADLARI, `${y.ad}.${yol}`).not.toContain(yol.split(/[.[]/)[0]);
      for (const b of y.baglam) expect(BAGLAM_ADLARI, `${y.ad} bağlam`).toContain(b);
    }
  });

  it('V3 sürümleri ve `required` özet kapsamında değildir: tabloda V3 adlı yöntem yok; özet `required` anahtarı taşımaz', () => {
    expect([...YONTEM_TABLOSU.keys()].filter(ad => /V3$/.test(ad))).toEqual([]);
    expect(OZET_METNI).not.toMatch(/"required"/);
  });
});

describe('madde 7 — özet bütünlüğü (CI\'da koşar; belge gerekmez)', () => {
  // Üreticiden BAĞIMSIZ sağlama: testte `createHash` (üretim kodu `crypto.hash` kullanır).
  const sha = (m: string) => createHash('sha256').update(Buffer.from(m, 'utf8')).digest('hex');

  it('ozetSha256 gövdeyle uyuşur; özet YALNIZ kodun kullandığı ve belgede olan yöntemleri içerir (38); yöntem adları ikili sırayla tekil', () => {
    expect(OZET.ozetSha256).toBe(sha(govdeMetni(OZET.yontemler)));
    // Depo herkese açık: belgenin tamamı (124 yöntem) değil, yalnız tablodaki «belge: var» yöntemler özete girer.
    const beklenen = [...YONTEM_TABLOSU].filter(([, k]) => k.belge === 'var').map(([ad]) => ad).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    expect(beklenen).toHaveLength(38);
    expect(OZET.yontemSayisi).toBe(beklenen.length);
    expect(OZET.yontemler.map(y => y.ad)).toEqual(beklenen);
    const adlar = OZET.yontemler.map(y => y.ad);
    expect(adlar).toEqual([...new Set(adlar)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
    expect(OZET.kaynakSha256).toMatch(/^[0-9a-f]{64}$/);
  });

  it('dosya biçimi kanoniktir: UTF-8, LF, tarih yok; dosya metni `ozetMetni(özet)` ile aynıdır', () => {
    expect(OZET_METNI).toBe(ozetMetni(OZET));
    expect(OZET_METNI).not.toContain('\r');
    expect(OZET_METNI.endsWith('}\n')).toBe(true);
    expect(OZET_METNI).not.toMatch(/\d{4}-\d{2}-\d{2}/);
  });

  it('yalnız izinli anahtarlar ve türler vardır', () => {
    expect(Object.keys(OZET)).toEqual(['kaynakSha256', 'yontemSayisi', 'ozetSha256', 'yontemler']);
    const turler = new Set(['object', 'array', 'string', 'integer', 'number', 'belirsiz']);
    for (const y of OZET.yontemler) {
      expect(Object.keys(y), y.ad).toEqual(['ad', 'http', 'zarfBelirsiz', 'baglam', 'dis', 'ici']);
      expect(['get', 'post'], y.ad).toContain(y.http);
      for (const h of [y.dis, y.ici]) for (const [yol, tur] of Object.entries(h)) expect(turler.has(tur), `${y.ad}.${yol}`).toBe(true);
    }
  });

  it('değerlerde kimlik bilgisi ya da adres deseni yoktur (32 haneli onaltılık dizi, @, http, localhost)', () => {
    const metinler: string[] = [];
    for (const y of OZET.yontemler) metinler.push(y.ad, y.http, ...y.baglam, ...Object.keys(y.dis), ...Object.values(y.dis), ...Object.keys(y.ici), ...Object.values(y.ici));
    for (const m of metinler) {
      expect(m, m).not.toMatch(/[0-9a-f]{32}/i);
      expect(m, m).not.toMatch(/@|http|localhost/i);
    }
  });
});

describe('madde 8 — yeniden üretim (belge varsa bayt bayt aynı)', () => {
  // Belge depo DIŞINDADIR ve yolu depoya yazılmaz: yalnız `MIKRO_BELGE_YOLU` verilirse sınanır.
  const belgeYolu = process.env.MIKRO_BELGE_YOLU ?? '';
  const belgeVar = belgeYolu !== '' && existsSync(belgeYolu);
  if (!belgeVar) console.warn('[sozlesme.test] MIKRO_BELGE_YOLU verilmedi ya da dosya yok; yeniden üretim testi ATLANDI.');

  it.skipIf(!belgeVar)('belgedenOzet çıktısı depodaki dosyayla bayt bayt aynıdır (belge yoksa: «belge bulunamadı», MIKRO_BELGE_YOLU)', () => {
    expect(ozetMetni(belgedenOzet(readFileSync(belgeYolu, 'utf-8'), new Set(YONTEM_TABLOSU.keys())))).toBe(OZET_METNI);
  });
});

describe('olumsuz senaryolar (saf işlevlere elle girdiyle)', () => {
  const hesapla = (t: YontemTablosu = YONTEM_TABLOSU, g: ReadonlyMap<string, readonly IstemciGovdesi[]> = BOS_GOVDELER) => hesaplananSapmalar(t, OZET, g);

  it('defterden satır çıkar → eksik', () => {
    const eksiltilmis = BILINEN_SAPMALAR.filter(d => d.id !== 'HealthCheck:http');
    expect(defterFarki(hesapla(), eksiltilmis)).toEqual({ eksik: ['HealthCheck:http'], bayat: [], yinelenen: [] });
  });

  it('bayat satır ekle → bayat; aynı satırı iki kez yaz → yinelenen', () => {
    const bayat: DefterSatiri = { id: 'StokListesiV2:zarf', not: 'x', sahip: 'x', karar: 'bekliyor' };
    expect(defterFarki(hesapla(), [...BILINEN_SAPMALAR, bayat])).toEqual({ eksik: [], bayat: ['StokListesiV2:zarf'], yinelenen: [] });
    expect(defterFarki(hesapla(), [...BILINEN_SAPMALAR, BILINEN_SAPMALAR[0]]).yinelenen).toEqual([BILINEN_SAPMALAR[0].id]);
  });

  it('tabloda bir okuyanın zarfını ters çevir → zarf sapması (defterde olmadığı için eksik)', () => {
    const ters = kopya(YONTEM_TABLOSU, (ad, k) => (ad === 'StokListesiV2' ? { ...k, zarf: 'icinde' } : k));
    const s = hesapla(ters);
    expect(s.map(x => x.id)).toContain('StokListesiV2:zarf');
    expect(defterFarki(s, BILINEN_SAPMALAR).eksik).toEqual(['StokListesiV2:zarf']);
  });

  it('tabloda Kabul / Red zarfını belgeye çevir → sapma kalkar (defterde bayat kalır)', () => {
    const duzeltilmis = kopya(YONTEM_TABLOSU, (ad, k) => (/^GelenFaturalar(Kabul|Red)V2$/.test(ad) ? { ...k, zarf: 'icinde' } : k));
    expect(defterFarki(hesapla(duzeltilmis), BILINEN_SAPMALAR).bayat.sort()).toEqual(['GelenFaturalarKabulV2:zarf', 'GelenFaturalarRedV2:zarf']);
  });

  it('tipli gövdeye belgede olmayan alan ekle → alan sapması', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('SqlVeriOkuV2', { SQLSorgu: 'select 1', Uydurma: 1 }));
    expect(s.filter(x => x.tur.startsWith('alan')).map(x => x.id)).toEqual(['SqlVeriOkuV2:alan:Uydurma']);
  });

  it('doğru gövde sapma üretmez: iç içe nesne ve sayı alanları', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('EBelgeDurumSorgulamaV2', { EBelge: { EFaturaTipi: 0, EBelgeTipi: 1, UUID: 'u' } }));
    expect(s.filter(x => x.tur.startsWith('alan'))).toEqual([]);
  });

  it('nesneyi diziye çevir → alan sapması (düğümün türü, dizi öğesi ve içindeki yol)', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('EBelgeDurumSorgulamaV2', { EBelge: [{ UUID: 'u' }] }));
    expect(s.filter(x => x.tur === 'alan').map(x => x.id)).toEqual(['EBelgeDurumSorgulamaV2:alan:EBelge', 'EBelgeDurumSorgulamaV2:alan:EBelge[]', 'EBelgeDurumSorgulamaV2:alan:EBelge[].UUID']);
  });

  it('diziyi nesneye çevir → alan sapması (Kabul / Red belge tarafında EBelge dizidir)', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('GelenFaturalarKabulV2', { EBelge: { UUID: 'u' } }));
    expect(s.filter(x => x.tur === 'alan').map(x => x.alanYolu)).toEqual(['EBelge', 'EBelge.UUID']);
  });

  it('metin yerine sayı → alan sapması; tam sayı değer belgede `number` olan alana girer', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('StokListesiV2', { Size: 500, Index: 0 }));
    expect(s.filter(x => x.tur === 'alan').map(x => x.id)).toEqual(['StokListesiV2:alan:Size']);
  });

  it('yalnız büyük / küçük harf farkı ayrı tür olarak bildirilir', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('StokListesiV2', { size: '5' }));
    expect(s.filter(x => x.tur.startsWith('alan')).map(x => x.id)).toEqual(['StokListesiV2:alan-buyuk-kucuk:size']);
  });

  it('kırpma yapılmaz: sonunda boşluk olan alan adı farklı alandır; `Mikro` anahtarı gövdede çıkarsa sapmadır', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('SqlVeriOkuV2', { 'SQLSorgu ': 'x', Mikro: {} }));
    expect(s.filter(x => x.tur.startsWith('alan')).map(x => x.alanYolu).sort()).toEqual(['Mikro', 'SQLSorgu ']);
  });

  it('belgesiz yöntemde alan denetimi atlanır', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('GenelAmacliMaliyetListesiV2', { Herhangi: 1 }));
    expect(s.filter(x => x.tur.startsWith('alan'))).toEqual([]);
  });

  it('farketmez yöntem: parametresiz gövde sapma üretmez; zarf karşılaştırılmaz', () => {
    const s = hesapla(YONTEM_TABLOSU, govde('VergiListesiV2', {}));
    expect(s.filter(x => x.yontem === 'VergiListesiV2')).toEqual([]);
  });

  it('tablo hataları: «belge: var» ama özette yok; «belge: yok» ama özette var; kanıtsız belgesiz', () => {
    const t = new Map<string, YontemKaydi>([
      ['UydurmaV2', { tur: 'okuyan', zarf: 'icinde', zarfKaynagi: 'belge', belge: 'var' }],
      ['StokListesiV2', { tur: 'okuyan', zarf: 'disinda', zarfKaynagi: 'kod', belge: 'yok', kanit: { tur: 'dogrulanmadi', kaynak: 'x' } }],
      ['BelgesizV2', { tur: 'yazan', zarf: 'icinde', zarfKaynagi: 'kod', belge: 'yok' }],
    ]);
    expect(tabloHatalari(t, OZET)).toEqual([
      'UydurmaV2: tabloda «belge: var» ama özette yok',
      'StokListesiV2: tabloda «belge: yok» ama özette var',
      'BelgesizV2: belgesiz yöntemde kanıt notu yok',
    ]);
  });

  it('özet üretici: bozuk belge çökmez (Mikro yok, Mikro nesne değil, gövdesiz GET); tekrarlanan ad hata', () => {
    const belge = {
      paths: {
        '/Api/a/Birinci': { post: { requestBody: { content: { 'application/json': { schema: { properties: { Mikro: { type: 'string' }, X: { type: 'integer' } } } } } } } },
        '/api/b/Ikinci': { get: {} },
        '/api/b/Ucuncu': { post: { requestBody: { content: { 'application/json': { schema: { properties: { Mikro: { type: 'object', properties: { ApiKey: { type: 'string' }, L: { type: 'array', items: { type: 'object', properties: { Ç: { type: 'number' } } } } } } } } } } } } },
      },
    };
    const o = belgedenOzet(JSON.stringify(belge));
    expect(o.yontemler.map(y => [y.ad, y.zarfBelirsiz])).toEqual([['Birinci', true], ['Ikinci', true], ['Ucuncu', false]]);
    expect(o.yontemler[0].dis).toEqual({ X: 'integer' });
    expect(o.yontemler[2]).toMatchObject({ baglam: ['ApiKey'], ici: { L: 'array', 'L[]': 'object', 'L[].Ç': 'number' } });
    expect(() => belgedenOzet(JSON.stringify({ paths: { '/a/X': {}, '/b/X': {} } }))).toThrow(/birden çok yolda/);
    expect(belgedenOzet(JSON.stringify(belge))).toEqual(o);
  });

  it('kimlik biçimi', () => {
    expect(sapmaKimligi('A', 'zarf')).toBe('A:zarf');
    expect(sapmaKimligi('A', 'alan', 'B.C[]')).toBe('A:alan:B.C[]');
  });
});

describe('madde 4 — tipli okuyan istemcinin gövde alanları (temsilî girdiyle)', () => {
  const sahte = vi.mocked(mikroPost);
  beforeEach(() => { sahte.mockClear(); });

  const sayfa = { Size: 100, Index: 3 };
  const ebelge = { EBelge: { EFaturaTipi: 1, EBelgeTipi: 2, UUID: '11111111-2222-3333-4444-555555555555' } };
  /** Her tipli işlev, TÜM alanları dolu bir temsilî girdiyle (isteğe bağlı alanlar dâhil). Beklenen: yöntem adı. */
  const ORNEKLER: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
    ['HealthCheck', () => okuyan.healthCheck()],
    ['StokListesiV2', () => okuyan.stokListesi({ StokKod: 'A', TarihTipi: 2, IlkTarih: '2000-01-01', SonTarih: '2026-07-15', Sort: 'sto_kod', Size: '5', Index: 0 })],
    ['CariListesiV2', () => okuyan.cariListesi({ FieldName: 'cari_kod', WhereStr: 'cari_baglanti_tipi=0', Sort: 'cari_kod', Size: '500', Index: 1 })],
    ['SqlVeriOkuV2', () => okuyan.sqlVeriOku({ SQLSorgu: 'SELECT 1' })],
    ['GenelAmacliMaliyetListesiV2', () => okuyan.genelAmacliMaliyetListesi({ StokKod: 'A', IlkTarih: '2000-01-01', SonTarih: '2026-07-15', Depolar: '1,2' })],
    ['GelenFaturalarV2', () => okuyan.gelenFaturalar({ IlkTarih: '2026-01-01', SonTarih: '2026-07-15', GIBFaturaNo: '', VKNo: '1234567890' }, sayfa)],
    ['EIrsaliyeListesiV2', () => okuyan.eIrsaliyeListesi({ IlkTarih: '2026-01-01', SonTarih: '2026-07-15', EIrsaliyeTipi: 1 }, sayfa)],
    ['EBelgeDurumSorgulamaV2', () => okuyan.eBelgeDurumSorgulama(ebelge)],
    ['EMukellefSorgulamaV2', () => okuyan.eMukellefSorgulama({ EMukellef: { VKN_TCKN: '1234567890' } })],
    ['GelenFaturaPdfV2', () => okuyan.gelenFaturaPdf({ UUID: 'u' })],
    ['FaturaPdfV2', () => okuyan.faturaPdf({ Fatura_Guid: 'g' })],
    ['EBelgeXMLV2', () => okuyan.eBelgeXml(ebelge)],
  ];

  async function govdeleriTopla(): Promise<ReadonlyMap<string, readonly IstemciGovdesi[]>> {
    const harita = new Map<string, IstemciGovdesi[]>();
    for (const [yontem, cagir] of ORNEKLER) {
      sahte.mockClear();
      await cagir();
      expect(sahte, yontem).toHaveBeenCalledTimes(1);
      const [ad, govde] = sahte.mock.calls[0];
      expect(ad).toBe(yontem);
      harita.set(yontem, [{ etiket: `okuyanIstemci.${yontem}`, govde }]);
    }
    return harita;
  }

  it('tipli işlevler 13 okuyanın 12\'sini kapsar (VergiListesiV2 mikroClient içinde kalır) ve her yöntem tabloda okuyandır', () => {
    const ad = ORNEKLER.map(([a]) => a);
    expect(new Set(ad).size).toBe(12);
    const okuyanlar = [...YONTEM_TABLOSU].filter(([, k]) => k.tur === 'okuyan').map(([a]) => a);
    expect(okuyanlar.filter(a => !ad.includes(a))).toEqual(['VergiListesiV2']);
  });

  it('her işlevin gövdesinin yaprak yolları belgede aynı yerde ve aynı türde: okuyanlarda ALAN sapması YOK', async () => {
    const sapmalar = hesaplananSapmalar(YONTEM_TABLOSU, OZET, await govdeleriTopla());
    expect(sapmalar.filter(s => s.tur === 'alan' || s.tur === 'alan-buyuk-kucuk')).toEqual([]);
    expect(defterFarki(sapmalar, BILINEN_SAPMALAR)).toEqual({ eksik: [], bayat: [], yinelenen: [] });
  });

  it('gövdede bağlam alanı ya da `Mikro` anahtarı yoktur (bağlamı `mikroPost` ekler)', async () => {
    for (const liste of (await govdeleriTopla()).values()) {
      for (const { etiket, govde } of liste) {
        for (const yol of govdeYollari(govde).keys()) {
          const kok = yol.split(/[.[]/)[0];
          expect(kok, `${etiket} ${yol}`).not.toBe('Mikro');
          expect(BAGLAM_ADLARI, `${etiket} ${yol}`).not.toContain(kok);
        }
      }
    }
  });

  it('çağrı biçimi: 3. argüman tablodaki zarfla AÇIK boolean (farketmez → false); 4. argüman yalnız seçenek verildiyse', async () => {
    for (const [yontem, cagir] of ORNEKLER) {
      sahte.mockClear();
      await cagir();
      const arg = sahte.mock.calls[0];
      const zarf = YONTEM_TABLOSU.get(yontem)?.zarf;
      expect(arg.length, yontem).toBe(3);
      expect(arg[2], yontem).toBe(zarf === 'icinde');
    }
    sahte.mockClear();
    await okuyan.sqlVeriOku({ SQLSorgu: 'x' }, { zamanAsimiMs: 1234 });
    expect(sahte.mock.calls[0]).toHaveLength(4);
    expect(JSON.stringify(sahte.mock.calls[0][3])).toBe('{"zamanAsimiMs":1234}');
  });

  it('seçenek tipi stub tekrarını kapatamaz; tipli gövdede `Mikro` ve bağlam alanı tür düzeyinde yoktur', () => {
    type Yok<T, A extends string> = A extends keyof T ? false : true;
    const secenekte: Yok<okuyan.OkuyanSecenek, 'stubYenidenDeneme'> = true;
    const sqlde: Yok<okuyan.SqlVeriOkuGovdesi, 'Mikro' | 'ApiKey' | 'FirmaKodu'> = true;
    const stokta: Yok<okuyan.StokListesiGovdesi, 'Mikro' | 'ApiKey' | 'FirmaKodu'> = true;
    expect([secenekte, sqlde, stokta]).toEqual([true, true, true]);
  });

  it('olumsuz: tipli gövdeye belgede olmayan alan eklenirse sapma çıkar (işlevin ürettiği gövde değiştirilirse test kırılır)', async () => {
    const govdeler = new Map(await govdeleriTopla());
    const g = govdeler.get('StokListesiV2')?.[0];
    if (!g) throw new Error('StokListesiV2 gövdesi toplanmadı');
    govdeler.set('StokListesiV2', [{ etiket: g.etiket, govde: { ...(g.govde as Record<string, unknown>), Uydurma: 1 } }]);
    expect(hesaplananSapmalar(YONTEM_TABLOSU, OZET, govdeler).filter(s => s.tur === 'alan').map(s => s.id)).toEqual(['StokListesiV2:alan:Uydurma']);
  });
});

describe('bağımlılık yönü (K1 / K4) — kaynak çiti', () => {
  const ice = (dosya: string): string[] =>
    readFileSync(fileURLToPath(new URL(dosya, import.meta.url)), 'utf-8').split('\n').filter(s => /^\s*(import|export)\b.*\bfrom\b/.test(s));

  it('mikroClient.ts tipli istemciyi ve yöntem tablosunu içe AKTARMAZ (döngü ve test sahtesi bozulmasın)', () => {
    expect(ice('../mikroClient.ts').filter(s => /okuyanIstemci|yontemler/.test(s))).toEqual([]);
  });

  it('yontemler.ts mikroClient\'i içe aktarmaz; okuyanIstemci.ts yalnız mikroClient ve yontemler\'e bağlanır', () => {
    expect(ice('./yontemler.ts').filter(s => /mikroClient/.test(s))).toEqual([]);
    expect(ice('./okuyanIstemci.ts').map(s => s.match(/from\s+'([^']+)'/)?.[1]).sort()).toEqual(['../mikroClient.js', './yontemler.js']);
  });
});
