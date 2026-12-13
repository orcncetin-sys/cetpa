// @vitest-environment node
/**
 * yazimSecenegi.degismez.test.ts — KAYNAK ÇİTİ (şartname `.wf/SARTNAME-yeniden-deneme-sunucuda-v3.md` K0a, § 8.2 commit 0-A; T0, H4).
 *
 * Mikro'ya YAZAN her `mikroPost` çağrısı 4. argüman olarak `MIKRO_YAZIM_SECENEGI`'ni geçer: stub yanıtında aynı gövde İKİNCİ kez
 * gönderilmez (S2). Yazan çağrı = 1. argümanı uç adı `/(Kaydet|Iptal|Kabul|Red|Olustur)V2$/` olan dize sabiti, ya da yöntem adı
 * değişken olan genel evrak ucu. 1. argümanı değişken olan HER çağrı aşağıdaki adlı listede olmalı — listede olmayan yeni
 * değişkenli çağrı kırmızıdır (yazan mı okuyan mı, kararı yazan verir ve buraya ekler).
 * Tarama: `src/server/**`, `server.ts`, `scripts/**` (test ve düzenek dosyaları hariç), yorumsuz kod (`src/test/kaynakTarama.ts`).
 * Çağrı argümanları parantez / dize dengesiyle ayrılır (çok satırlı çağrılar: e-Arşiv iptali, gelen fatura reddi).
 *
 * YY-2.2a (K5, 12.12.2026) — BİLİNÇLİ GENİŞLETME (ikinci bir tarayıcı yazılmadı; yazan çağrıların sayımı ve yazım seçeneği denetimi
 * DEĞİŞMEDİ): okuyan yöntem adıyla ham `mikroPost(` çağrısı yalnız tipli istemcide (`mikro/okuyanIstemci.ts`) ve adlı istisnalarda
 * (`OKUYAN_ISTISNALARI`) bulunur; sabit adlı her ham çağrının `inMikro` değeri yöntem tablosundaki `zarf`la aynıdır (`farketmez`
 * hariç); `MIKRO_EVRAK_KAPILARI`ndaki her ad tabloda `yazan` ve `icinde`dir. Denetimler saf işlevdir; olumsuz senaryolar
 * elle yazılmış kaynak metniyle sınanır. `eBelgeListeCek` satırı listeden kalktı (tipli istemciye taşındı).
 */
import { describe, it, expect } from 'vitest';
import { existsSync, readdirSync, statSync } from 'fs';
import { join } from 'path';
import { SRC_KOK, gorece, kaynakDosyalari, kodSatirlari } from '../../test/kaynakTarama';
import { MIKRO_EVRAK_KAPILARI } from '../../lib/mikroEvrakKapilari.js';
import { YONTEM_TABLOSU, type YontemKaydi } from './yontemler.js';

const KOK = join(SRC_KOK, '..');
const YAZAN_UC = /(Kaydet|Iptal|Kabul|Red|Olustur)V2$/;

/** `scripts/` altındaki `.ts` dosyaları (alt dizinler dâhil; test / düzenek hariç — `kaynakDosyalari` ile aynı süzgeç). */
function betikDosyalari(dizin: string): string[] {
  if (!existsSync(dizin)) return [];
  return readdirSync(dizin).flatMap(ad => {
    const yol = join(dizin, ad);
    if (statSync(yol).isDirectory()) return betikDosyalari(yol);
    return /\.ts$/.test(ad) && !/\.(test|spec|testDuzenegi)\.ts$/.test(ad) ? [yol] : [];
  });
}

const DOSYALAR = [
  ...kaynakDosyalari(join(SRC_KOK, 'server')),
  join(KOK, 'server.ts'),
  ...betikDosyalari(join(KOK, 'scripts')),
];

interface Cagri { dosya: string; satir: number; argumanlar: string[] }

/** `metin[ac]` = '(' → eşleşen ')' konumuna kadar üst düzey argümanlar (dize, şablon ve iç içe parantez dengeli). */
function argumanlariAyir(metin: string, ac: number): { argumanlar: string[]; son: number } {
  const argumanlar: string[] = [];
  let derinlik = 0;
  let parca = '';
  // Şablon dizesi içindeki `${ … }` ifadeleri için yığın: her öğe o ifadenin açıldığı süslü derinliği.
  const sablonYigini: number[] = [];
  let i = ac;
  for (; i < metin.length; i++) {
    const c = metin[i];
    if (c === '\'' || c === '"') {
      let j = i + 1;
      while (j < metin.length && metin[j] !== c) { if (metin[j] === '\\') j++; j++; }
      parca += metin.slice(i, j + 1); i = j; continue;
    }
    if (c === '`') {
      // Şablonu `${`'a ya da kapanış tırnağına kadar oku.
      let j = i + 1;
      while (j < metin.length && metin[j] !== '`' && !(metin[j] === '$' && metin[j + 1] === '{')) { if (metin[j] === '\\') j++; j++; }
      parca += metin.slice(i, metin[j] === '`' ? j + 1 : j + 2);
      if (metin[j] === '$') { sablonYigini.push(derinlik); derinlik++; i = j + 1; } else i = j;
      continue;
    }
    if (c === '}' && sablonYigini.length && sablonYigini[sablonYigini.length - 1] === derinlik - 1) {
      // `${ … }` kapandı → şablonun kalanını oku.
      sablonYigini.pop(); derinlik--;
      let j = i + 1;
      while (j < metin.length && metin[j] !== '`' && !(metin[j] === '$' && metin[j + 1] === '{')) { if (metin[j] === '\\') j++; j++; }
      parca += metin.slice(i, metin[j] === '`' ? j + 1 : j + 2);
      if (metin[j] === '$') { sablonYigini.push(derinlik); derinlik++; i = j + 1; } else i = j;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      derinlik++;
      if (derinlik === 1 && c === '(') continue;   // çağrının kendi açılışı
    } else if (c === ')' || c === ']' || c === '}') {
      derinlik--;
      if (derinlik === 0 && c === ')') { if (parca.trim() !== '') argumanlar.push(parca.trim()); return { argumanlar, son: i }; }
    } else if (c === ',' && derinlik === 1) {
      argumanlar.push(parca.trim()); parca = ''; continue;
    }
    parca += c;
  }
  throw new Error(`kapanmayan çağrı (konum ${ac})`);
}

/** Yorumsuz kaynak metnindeki her `mikroPost(` çağrısı (tanım hariç). Dosya adı yalnız raporlama içindir. */
function metindenCagrilar(dosya: string, metin: string): Cagri[] {
  const out: Cagri[] = [];
  const desen = /\bmikroPost\s*\(/g;
  for (let m = desen.exec(metin); m; m = desen.exec(metin)) {
    // Tanımın kendisi (`async function mikroPost(`) çağrı değildir.
    if (/function\s+$/.test(metin.slice(Math.max(0, m.index - 20), m.index))) continue;
    const ac = m.index + m[0].length - 1;
    const { argumanlar } = argumanlariAyir(metin, ac);
    out.push({ dosya, satir: metin.slice(0, m.index).split('\n').length, argumanlar });
  }
  return out;
}

function cagrilar(): Cagri[] {
  return DOSYALAR.flatMap(yol => metindenCagrilar(gorece(yol), kodSatirlari(yol).map(s => s.kod).join('\n')));
}

/** 1. argümanı DEĞİŞKEN olan çağrıların adlı listesi: dosya + ilk argüman → yazan mı (sabit zorunlu) okuyan mı. */
const DEGISKENLI: ReadonlyArray<{ dosya: string; ilk: string; tur: 'yazan' | 'okuyan'; neden: string; adet?: number }> = [
  // YY-2.2a (K4): tipli okuyan istemci TEK yerde (`cagir`: seçenek verilmişse / verilmemişse iki çağrı biçimi); zarf `zarfIcinde(yontem)`.
  { dosya: 'src/server/mikro/okuyanIstemci.ts', ilk: 'yontem', tur: 'okuyan', neden: 'tipli okuyan istemci (K4); 3. argüman tablodan', adet: 2 },
  { dosya: 'src/server/routes/mikroRoutes.ts', ilk: 'method', tur: 'yazan', neden: 'genel evrak ucu (POST /api/mikro/evrak/kaydet; yöntem beyaz listeden)' },
  // 2026-11-05 («Mikro bağlantı B» BH19.4): cron'un sayfalayıcısı ortak gövdeye taşındı; cari-kod-tani kuru koşusu da onu çağırır.
  { dosya: 'src/server/mikro/listeSayfalari.ts', ilk: 'method', tur: 'okuyan', neden: 'mikroListeTumu (eski cronPullAll) · StokListesiV2 / CariListesiV2' },
  // YY-2.3 A2: `makeMikroListImport` (ölü fabrika) `mikro/sqlImport.ts`'e taşındı; satır yeni dosya adıyla, çağrı sayısı aynı.
  { dosya: 'src/server/routes/mikro/sqlImport.ts', ilk: 'opts.method', tur: 'okuyan', neden: 'makeMikroListImport — liste importu' },
  // YY-2.3 A1: `ebelge-tani` ucu `mikro/tani.ts`'e taşındı; iki adlı istisna (burası ve `OKUYAN_ISTISNALARI`) yeni dosya adıyla, sayılar aynı.
  { dosya: 'src/server/routes/mikro/tani.ts', ilk: 'd.yontem', tur: 'okuyan', neden: "ebelge-tani zarf içi denemeleri: aynı iki liste yöntemi, Size 5, salt okuma (08.12.2026)" },
];

const dizeSabiti = (a: string): string | null => {
  const m = /^(['"])(.*)\1$/.exec(a);
  return m ? m[2] : null;
};

describe('K0a kaynak çiti — yazan her mikroPost çağrısı MIKRO_YAZIM_SECENEGI geçer', () => {
  const hepsi = cagrilar();

  it('tarama çalışıyor (çağrılar bulundu; genel evrak ve LUCA betiği taramada)', () => {
    expect(hepsi.length).toBeGreaterThan(20);
    expect(hepsi.some(c => c.dosya === 'scripts/luca-dekont-aktar.ts')).toBe(true);
    expect(hepsi.some(c => c.dosya === 'src/server/routes/mikroRoutes.ts' && c.argumanlar[0] === 'method')).toBe(true);
  });

  it('uç adı yazan bir dize sabiti olan her çağrı 4. argüman olarak MIKRO_YAZIM_SECENEGI geçer', () => {
    const eksik = hepsi
      .filter(c => { const ad = dizeSabiti(c.argumanlar[0] ?? ''); return ad !== null && YAZAN_UC.test(ad); })
      .filter(c => c.argumanlar[3] !== 'MIKRO_YAZIM_SECENEGI')
      .map(c => `${c.dosya}:${c.satir} ${c.argumanlar[0]} → 4. argüman: ${c.argumanlar[3] ?? '(yok)'}`);
    expect(eksik).toEqual([]);
  });

  it('1. argümanı değişken olan her çağrı adlı listede; listedeki «yazan» çağrı sabiti geçer, her liste satırı tam bir kez', () => {
    const degiskenli = hepsi.filter(c => dizeSabiti(c.argumanlar[0] ?? '') === null);
    const listeDisi = degiskenli
      .filter(c => !DEGISKENLI.some(d => d.dosya === c.dosya && d.ilk === c.argumanlar[0]))
      .map(c => `${c.dosya}:${c.satir} mikroPost(${c.argumanlar[0]}, …) — adlı listede yok: yazan mı okuyan mı karar verip listeye ekle`);
    expect(listeDisi).toEqual([]);
    for (const d of DEGISKENLI) {
      const eslesen = degiskenli.filter(c => c.dosya === d.dosya && c.argumanlar[0] === d.ilk);
      expect(eslesen.length, `${d.dosya} mikroPost(${d.ilk}, …) — ${d.neden}`).toBe(d.adet ?? 1);
      if (d.tur === 'yazan') for (const e of eslesen) expect(e.argumanlar[3], `${d.dosya}:${e.satir}`).toBe('MIKRO_YAZIM_SECENEGI');
    }
  });

  it('sabitli çağrı sayısı 13 (mikroRoutes 11 yazan uç + genel evrak; LUCA betiği)', () => {
    const sabitli = hepsi.filter(c => c.argumanlar[3] === 'MIKRO_YAZIM_SECENEGI').map(c => `${c.dosya} ${c.argumanlar[0]}`);
    expect(sabitli.sort()).toEqual([
      'scripts/luca-dekont-aktar.ts \'DekontKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'CariKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'DekontKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'EArsivIptalV2\'',
      'src/server/routes/mikroRoutes.ts \'FaturaKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'GelenFaturalarKabulV2\'',
      'src/server/routes/mikroRoutes.ts \'GelenFaturalarRedV2\'',
      'src/server/routes/mikroRoutes.ts \'IrsaliyeKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'MuhasebeFisKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'SiparisKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'StokKaydetV2\'',
      'src/server/routes/mikroRoutes.ts \'TahsilatTediyeKaydetV2\'',
      'src/server/routes/mikroRoutes.ts method',
    ]);
  });

  it("stub deseni (`'result' in`) yalnız yazimSecenegi.ts'te — ikinci bir stub tanımı yazılmaz", () => {
    const yerler = DOSYALAR.flatMap(yol => kodSatirlari(yol)
      .filter(s => /['"]result['"]\s+in\b/.test(s.kod))
      .map(s => `${gorece(yol)}:${s.n}`));
    expect(yerler.map(y => y.replace(/:\d+$/, ''))).toEqual(['src/server/mikro/yazimSecenegi.ts']);
  });

  // LUCA betiğinin davranış sınaması yok (operatör betiği; Mikro'ya yazar): hata metni de yalnız bu çitle tutulur (H4 «hata
  // metni `yazimHataMetni(httpOk, status, data)` ile üretilir»). Eski ifadeye dönülürse stub yine «HTTP 200» diye günlüğe düşer.
  it('LUCA betiği hata metnini `yazimHataMetni(httpOk, status, data)` ile üretir; eski `ErrorMessage || HTTP <durum>` ifadesi yok (H4)', () => {
    const kod = kodSatirlari(join(KOK, 'scripts', 'luca-dekont-aktar.ts')).map(s => s.kod);
    expect(kod.filter(s => /\byazimHataMetni\(\s*httpOk\s*,\s*status\s*,\s*data\s*\)/.test(s))).toHaveLength(1);
    expect(kod.filter(s => /ErrorMessage/.test(s) && /HTTP \$\{status\}/.test(s))).toEqual([]);
  });
});

// ── YY-2.2a K5: okuyan çağrılar tipli istemcide; zarf tabloyla uyumlu ──────────────────────────────────────────────────────────
/**
 * Tipli istemci DIŞINDA kalan, ADLA belirtilmiş okuyan ham çağrılar (satır numarasıyla değil: dosya + 1. argüman + 2. argüman metni).
 * `mikroSql` ve `mikroVergiOranlari` yerinde kalır (imzaları değişmez); `ebelge-tani` bilerek zarf DIŞI deneme yapar.
 * Değişken adlı okuyan çağrıların (listeSayfalari, ölü `makeMikroListImport`, teşhis ucunun zarf içi denemeleri) listesi `DEGISKENLI`dedir.
 */
// `zarfMuaf`: YALNIZ bilerek yanlış zarfla gönderen teşhis çağrısı zarf denetiminden çıkar. `mikroSql` ve `mikroVergiOranlari` tipli
// istemcinin dışında kalır ama zarfları tabloyla KARŞILAŞTIRILIR (08.12.2026 gelen kutusu zarf hatasının sınıfı; inceleme bulgusu).
const OKUYAN_ISTISNALARI: ReadonlyArray<{ dosya: string; ad: string; govde: string; neden: string; zarfMuaf?: true }> = [
  { dosya: 'src/server/mikroClient.ts', ad: 'SqlVeriOkuV2', govde: '{ SQLSorgu: sorgu }', neden: 'mikroSql (imza değişmez)' },
  { dosya: 'src/server/mikroClient.ts', ad: 'VergiListesiV2', govde: '{}', neden: 'mikroVergiOranlari (imza değişmez)' },
  { dosya: 'src/server/routes/mikro/tani.ts', ad: 'GelenFaturalarV2', govde: 'd.p', neden: 'ebelge-tani zarf DIŞI teşhis denemeleri (bilerek)', zarfMuaf: true },
];

type Tablo = ReadonlyMap<string, YontemKaydi>;

/** Sabit adlı okuyan ham çağrı: tipli istemcide değilse ve adlı istisna değilse hata. Tabloda olmayan sabit ad da hatadır. */
function hamOkuyanHatalari(hepsi: readonly Cagri[], tablo: Tablo): string[] {
  const hatalar: string[] = [];
  for (const c of hepsi) {
    const ad = dizeSabiti(c.argumanlar[0] ?? '');
    if (ad === null) continue;
    const kayit = tablo.get(ad);
    if (!kayit) { hatalar.push(`${c.dosya}:${c.satir} mikroPost('${ad}', …) — yöntem tablosunda (mikro/yontemler.ts) yok`); continue; }
    if (kayit.tur !== 'okuyan') continue;
    if (c.dosya === 'src/server/mikro/okuyanIstemci.ts') continue;
    if (OKUYAN_ISTISNALARI.some(i => i.dosya === c.dosya && i.ad === ad && i.govde === c.argumanlar[1])) continue;
    hatalar.push(`${c.dosya}:${c.satir} mikroPost('${ad}', …) — okuyan yöntem: mikro/okuyanIstemci.ts işlevini kullan (ya da adlı istisna ekle)`);
  }
  return hatalar;
}

/** Sabit adlı her ham çağrıda `inMikro` (3. argüman; yoksa `false`) tablonun `zarf`ıyla aynıdır (`farketmez` hariç). */
function zarfHatalari(hepsi: readonly Cagri[], tablo: Tablo): string[] {
  const hatalar: string[] = [];
  for (const c of hepsi) {
    const ad = dizeSabiti(c.argumanlar[0] ?? '');
    const kayit = ad === null ? undefined : tablo.get(ad);
    if (ad === null || !kayit || kayit.zarf === 'farketmez') continue;
    // Adlı istisna (ebelge-tani): zarf DIŞI deneme BİLEREK. Öteki istisnalar (mikroSql, mikroVergiOranlari) tabloyla karşılaştırılır.
    if (OKUYAN_ISTISNALARI.some(i => i.zarfMuaf && i.dosya === c.dosya && i.ad === ad && i.govde === c.argumanlar[1])) continue;
    const verilen = c.argumanlar[2] ?? 'false';
    if (verilen !== 'true' && verilen !== 'false') { hatalar.push(`${c.dosya}:${c.satir} ${ad} → inMikro sabit true / false olmalı (verilen: ${verilen})`); continue; }
    if ((verilen === 'true') !== (kayit.zarf === 'icinde')) hatalar.push(`${c.dosya}:${c.satir} ${ad} → inMikro ${verilen}, tabloda zarf '${kayit.zarf}'`);
  }
  return hatalar;
}

/** Uç adı yazan sabit çağrıda 4. argüman `MIKRO_YAZIM_SECENEGI` olmalı (yukarıdaki testin saf hâli; olumsuz senaryo için). */
function yazimSecenegiHatalari(hepsi: readonly Cagri[]): string[] {
  return hepsi
    .filter(c => { const ad = dizeSabiti(c.argumanlar[0] ?? ''); return ad !== null && YAZAN_UC.test(ad); })
    .filter(c => c.argumanlar[3] !== 'MIKRO_YAZIM_SECENEGI')
    .map(c => `${c.dosya}:${c.satir} ${c.argumanlar[0]} → 4. argüman: ${c.argumanlar[3] ?? '(yok)'}`);
}

/** `evrak/kaydet` beyaz listesindeki her ad tabloda `yazan` ve `icinde`. */
function kapiHatalari(kapilar: Iterable<string>, tablo: Tablo): string[] {
  const hatalar: string[] = [];
  for (const ad of kapilar) {
    const k = tablo.get(ad);
    if (!k) hatalar.push(`${ad}: beyaz listede ama yöntem tablosunda yok`);
    else if (k.tur !== 'yazan' || k.zarf !== 'icinde') hatalar.push(`${ad}: tabloda ${k.tur} / ${k.zarf}; beyaz liste «yazan» ve «icinde» ister`);
  }
  return hatalar;
}

describe('YY-2.2a K5 — okuyan çağrılar tipli istemcide; zarf tabloyla uyumlu', () => {
  const hepsi = cagrilar();

  it('okuyan bir yöntem adıyla ham mikroPost çağrısı yalnız tipli istemcide ve adlı istisnalarda; her sabit ad tabloda', () => {
    expect(hamOkuyanHatalari(hepsi, YONTEM_TABLOSU)).toEqual([]);
  });

  it('adlı istisnaların her biri taramada tam bir kez bulunur (bayat istisna kalmaz)', () => {
    for (const i of OKUYAN_ISTISNALARI) {
      const e = hepsi.filter(c => c.dosya === i.dosya && dizeSabiti(c.argumanlar[0] ?? '') === i.ad && c.argumanlar[1] === i.govde);
      expect(e.length, `${i.dosya} ${i.ad} ${i.govde} — ${i.neden}`).toBe(1);
    }
  });

  it('sabit adlı her ham çağrıda inMikro değeri tablonun zarf değeriyle aynı (Kabul / Red bugünkü hâliyle «disinda»)', () => {
    expect(zarfHatalari(hepsi, YONTEM_TABLOSU)).toEqual([]);
    expect(YONTEM_TABLOSU.get('GelenFaturalarKabulV2')?.zarf).toBe('disinda');
    expect(YONTEM_TABLOSU.get('GelenFaturalarRedV2')?.zarf).toBe('disinda');
  });

  it('MIKRO_EVRAK_KAPILARI\'ndaki her ad tabloda «yazan» ve «icinde»', () => {
    expect(MIKRO_EVRAK_KAPILARI.size).toBeGreaterThan(20);
    expect(kapiHatalari(MIKRO_EVRAK_KAPILARI.keys(), YONTEM_TABLOSU)).toEqual([]);
  });

  describe('olumsuz senaryolar (elle yazılmış kaynak)', () => {
    const cagri = (kod: string, dosya = 'src/server/routes/ornek.ts'): Cagri[] => metindenCagrilar(dosya, kod);

    it('ham okuyan çağrı eklenince kırmızı; tipli istemcide ya da adlı istisnada yeşil', () => {
      expect(hamOkuyanHatalari(cagri("await mikroPost('StokListesiV2', { StokKod: '' }, false);"), YONTEM_TABLOSU)).toHaveLength(1);
      expect(hamOkuyanHatalari(cagri("await mikroPost('SqlVeriOkuV2', { SQLSorgu: sql });"), YONTEM_TABLOSU)).toHaveLength(1);
      expect(hamOkuyanHatalari(cagri("await mikroPost('SqlVeriOkuV2', { SQLSorgu: sorgu }, false, secenek);", 'src/server/mikroClient.ts'), YONTEM_TABLOSU)).toEqual([]);
      expect(hamOkuyanHatalari(cagri("await mikroPost('SqlVeriOkuV2', { SQLSorgu: sorgu }, false, secenek);", 'src/server/baska.ts'), YONTEM_TABLOSU)).toHaveLength(1);
      expect(hamOkuyanHatalari(cagri("await mikroPost('StokListesiV2', g, false);", 'src/server/mikro/okuyanIstemci.ts'), YONTEM_TABLOSU)).toEqual([]);
      expect(hamOkuyanHatalari(cagri("await mikroPost('UydurmaV2', {}, true);"), YONTEM_TABLOSU)).toHaveLength(1);
    });

    it('bir yazan çağrıdan yazım seçeneği silinince kırmızı', () => {
      expect(yazimSecenegiHatalari(cagri("await mikroPost('StokKaydetV2', g, true, MIKRO_YAZIM_SECENEGI);"))).toEqual([]);
      expect(yazimSecenegiHatalari(cagri("await mikroPost('StokKaydetV2', g, true);"))).toHaveLength(1);
    });

    it('sabit adlı bir çağrının inMikro değeri ters çevrilince kırmızı; eksik ya da değişken inMikro da kırmızı; farketmez muaf', () => {
      expect(zarfHatalari(cagri("await mikroPost('StokKaydetV2', g, true, MIKRO_YAZIM_SECENEGI);"), YONTEM_TABLOSU)).toEqual([]);
      expect(zarfHatalari(cagri("await mikroPost('StokKaydetV2', g, false, MIKRO_YAZIM_SECENEGI);"), YONTEM_TABLOSU)).toHaveLength(1);
      expect(zarfHatalari(cagri("await mikroPost('StokKaydetV2', g);"), YONTEM_TABLOSU)).toHaveLength(1);
      expect(zarfHatalari(cagri("await mikroPost('StokListesiV2', g, true);"), YONTEM_TABLOSU)).toHaveLength(1);
      expect(zarfHatalari(cagri("await mikroPost('StokKaydetV2', g, zarf);"), YONTEM_TABLOSU)).toHaveLength(1);
      expect(zarfHatalari(cagri("await mikroPost('VergiListesiV2', {});"), YONTEM_TABLOSU)).toEqual([]);
      // mikroSql tipli istemcinin dışında kalır ama zarfı denetlenir; teşhis çağrısı bilerek muaftır.
      expect(zarfHatalari(cagri("await mikroPost('SqlVeriOkuV2', { SQLSorgu: sorgu }, false, secenek);", 'src/server/mikroClient.ts'), YONTEM_TABLOSU)).toEqual([]);
      expect(zarfHatalari(cagri("await mikroPost('SqlVeriOkuV2', { SQLSorgu: sorgu }, true, secenek);", 'src/server/mikroClient.ts'), YONTEM_TABLOSU)).toHaveLength(1);
      expect(zarfHatalari(cagri("await mikroPost('GelenFaturalarV2', d.p);", 'src/server/routes/mikro/tani.ts'), YONTEM_TABLOSU)).toEqual([]);
      expect(zarfHatalari(cagri("await mikroPost('HealthCheck', {}, true);"), YONTEM_TABLOSU)).toEqual([]);
    });

    it('beyaz listeye tabloda olmayan ad eklenince kırmızı; okuyan ya da zarf dışı ad da kırmızı', () => {
      expect(kapiHatalari([...MIKRO_EVRAK_KAPILARI.keys(), 'UydurmaKaydetV2'], YONTEM_TABLOSU)).toEqual(['UydurmaKaydetV2: beyaz listede ama yöntem tablosunda yok']);
      expect(kapiHatalari(['StokListesiV2'], YONTEM_TABLOSU)).toHaveLength(1);
      expect(kapiHatalari(['GelenFaturalarKabulV2'], YONTEM_TABLOSU)).toHaveLength(1);
    });
  });
});
