/**
 * mikro-bolme-karsilastir.mjs — `mikroRoutes.ts` bölünmesinin BAYT BAYT taşıma denetimi (YY-2.3 K4).
 *
 * TABAN her dilimde bölünmeden ÖNCEKİ tek dosyadır (`--eski-ref <bölünme öncesi başvuru>`); yeni küme = giriş noktası + o ana
 * kadar açılmış bütün alt dosyalar (`routes/mikro/**`).
 *
 * Kurallar (hepsi fark üretir; eksik satır HER ZAMAN hatadır; boş satırlar atlanır):
 *  1. SATIR EŞİTLİĞİ: eski dosyanın satırları = yeni kümenin satırları, çoklu küme olarak, girinti dâhil BİREBİR. İçe aktarma
 *     deyimleri satır karşılaştırmasından çıkarılır (kaynakları ayrıca denetlenir); `export` öneki atılır.
 *  2. İZİNLİ EK SATIRLAR yalnız şunlardır (konuma bağlı; sayaçlar dosya başınadır):
 *     - alt dosyada: ilk kaydedici imzası (`(app: Express, C: MikroRouteCtx[, ad: Tür…])` ya da ortak kurucu için
 *       `(C: MikroRouteCtx)`), dosyanın son satırı olan kapanışı, imzadan HEMEN sonraki ardışık yapı bozumu blokları
 *       (`const { a, b } = ortak;`, tek / çok satırlı), kapanıştan HEMEN önceki TEK dönüş nesnesi (`return { a, b };`),
 *     - giriş noktasında: `mikroRoutes()` gövdesinin EN ÜST düzeyindeki devretme çağrıları (`xRoutes(app, C, ortak);`,
 *       `const x = xRoutes(app, C, ortak);`, `const { a } = xRoutes(app, C);`, `const ortak = ortakKur(C);`) ve bir devretmeyi
 *       HEMEN izleyen yapı bozumu blokları (`const { a, b } = ortak;`).
 *  3. EK SATIRLARDAKİ ADLAR eski adları gölgeleyemez:
 *     - imzadaki ek parametre adı ve devretme sonucuna bağlanan tek ad eski dosyada HİÇ geçmeyen bir ad olmalı,
 *     - yapı bozumuyla alınan ve dönüş nesnesiyle verilen her ad eski `mikroRoutes()` gövdesinin en üst düzeyinde BİLDİRİLMİŞ
 *       yalın bir ad olmalı (yeniden adlandırma, varsayılan, çağrı, yayma yok); `let` ile bildirilen (yeniden atanabilen) ad
 *       AKTARILAMAZ: yapı bozumu değeri kopyalar, sonraki atamalar öteki dosyada görünmez (o değişken ve onu atayan / okuyan
 *       kod aynı dosyada kalır). Eski gövdenin en üst düzeyinde `var` ve `using` bildirimi desteklenmez (çıkış 2),
 *     - yapı bozumunun kaynağı alt dosyada imzadaki bir ek parametre, giriş noktasında daha önce devretmeyle bağlanmış bir nesne,
 *     - devretmenin ek bağımsız değişkenleri daha önce devretmeyle bağlanmış nesne adları,
 *     - devredilen ad alt klasörden içe aktarılmış olmalı ve kaydedici başına en çok bir kez devredilir,
 *     - dönüş nesnesindeki adı bildiren ifade o dosyada olmalı.
 *  4. SIRA: her dosyanın gövde satırları eski dosyadaki göreli sırayı korur. TAM YÜRÜYÜŞ: eski gövde, yeni dosyaların
 *     gövdelerinin iç içe geçmesi olmalı (her eski satır tam bir yeni satırla eşlenir); aynı metinli bir satır (`  });`) eski
 *     dosyanın başka yerindeki eşiyle eşlenip yer değişimini gizleyemez.
 *  5. İFADE BÜTÜNLÜĞÜ: eski dosyanın her üst düzey ifadesi (kök düzeydeki bildirimler ve `mikroRoutes()` gövdesinin ifadeleri;
 *     önündeki yorum bloğuyla birlikte) TEK dosyada kalır.
 *     KAPSAM: eski `mikroRoutes()` gövdesinin bir ifadesi yeni kümede de bir kaydedicinin (ya da `mikroRoutes()`'un) gövdesinde
 *     durur; kök düzeye yalnız TÜR bildirimi çıkabilir (çalışma zamanı ve kapanış değişmesin). Eski dosyanın kök düzey
 *     bildirimi bir işlevin gövdesine giremez.
 *  6. İÇE AKTARMA (sözdizimi ağacından okunur): eski dosyanın içe aktardığı her ad yeni kümede AYNI modülden ve AYNI simgeden
 *     gelmeli; eski dosyada olmayan yeni ad yalnız giriş noktasından (`MikroRouteCtx`), alt klasördeki kardeş dosyalardan (test /
 *     düzenek dosyaları hariç) ya da `express`'ten gelebilir; eski dosyada olmayan yan etkili içe aktarma (`import '…';`) farktır.
 *     Eskide olup yeni kümede hiçbir yerde içe aktarılmayan adlar BİLGİ olarak yazılır (fark değil).
 *  7. Sözdizimi hatası olan yeni dosya farktır. Alt klasörde `.ts` / `.tsx` dışında dosya bulunamaz (taranmayan dosya farktır;
 *     test ve düzenek dosyaları taranmaz ve sayılmaz); alt klasörden içe aktarma yalnız TARANAN bir dosyaya çözülürse izinlidir.
 * DENETLENMEYEN: devretme çağrısının giriş noktasındaki YERİ (kayıt sırası); onu karakterizasyon testleri sabitler.
 *
 * Kullanım (depo kökünden):
 *   node scripts/mikro-bolme-karsilastir.mjs --eski-ref <git başvurusu> [--giris <yol>] [--dizin <yol>]
 *   node scripts/mikro-bolme-karsilastir.mjs --eski-dosya <yol>        [--giris <yol>] [--dizin <yol>]
 * Varsayılanlar: giriş `src/server/routes/mikroRoutes.ts`, dizin `src/server/routes/mikro`. Dizin yoksa yalnız giriş noktası
 * (bölünme yok: eski = yeni olmalı). Çıkış kodu: 0 temiz · 1 fark var · 2 kullanım / okuma / ayrıştırma hatası.
 * Yalnız dosya okur ve `git show` çalıştırır; hiçbir şey yazmaz. `typescript` paketini yalnız ayrıştırma için yükler
 * (yüklenemezse çıkış 2).
 */
import { execFileSync } from 'child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'fs';
import { dirname, join, relative, resolve, sep } from 'path';
import { pathToFileURL } from 'url';

const VARSAYILAN_GIRIS = 'src/server/routes/mikroRoutes.ts';
const VARSAYILAN_DIZIN = 'src/server/routes/mikro';

const AD = '[\\w$]+';
const ADLAR = `${AD}(?:,\\s*${AD})*,?`;
// Parametre türünde `:` yok: parametreler tek türlü ayrışır, uzun imzada süre uzunlukla doğru orantılı kalır. Bilinen daralma:
// türünde `:` olan satır içi nesne türlü parametre izinli imza değildir; gerekirse adlı tür kullanılır.
export const IMZA = /^(?:export )?(?:async )?function \w+\((?:app: Express, )?C: MikroRouteCtx(?:, \w+: [^()=:]+)*\)(?:: [^{()=]+)? \{$/;
const KAPANIS = /^\}$/;
const YAPI_BOZUMU_TEK = new RegExp(`^\\s+const \\{\\s*${ADLAR}\\s*\\} = ${AD};$`);
const YAPI_BOZUMU_BAS = /^\s+const \{$/;
const YAPI_BOZUMU_SON = /^\s+\} = [\w$]+;$/;
/** Çok satırlı yapı bozumunun ve dönüş nesnesinin iç satırı: yalın ad. */
const BLOK_UYESI = /^\s+[\w$]+,?$/;
/** Devretme (yalnız en üst düzey: tam iki boşluk). Gruplar: 1 bağlanan tek ad, 2 yapı bozumu adları, 3 çağrılan, 4 ek bağımsız değişkenler. */
const DEVRETME = new RegExp(`^ {2}(?:const (?:(${AD})|\\{\\s*(${ADLAR})\\s*\\}) = )?(${AD})\\((?:app, )?C((?:, ${AD})*)\\);$`);
const DONUS_TEK = new RegExp(`^\\s+return \\{\\s*${ADLAR}\\s*\\};$`);
const DONUS_BAS = /^\s+return \{$/;
const DONUS_SON = /^\s+\};$/;
/** Yalnız fark iletisinde tür adı vermek için gevşek biçimler; izin VERMEZ. */
const BICIM = {
  imza: /^(?:export )?(?:async )?function \w+\([^)]*C: MikroRouteCtx/,
  yapiBozumu: /^\s+const \{[^}]*(?:\} = [\w$]+;)?$/,
  devretme: /^\s*(?:const [^=]+ = )?[\w$]+\((?:app, )?C\b[^;]*\);$/,
  donus: /^\s+return \{/,
};
/** `mikroRoutes()` gövdesinin en üst düzeyi: tam iki boşluk girinti. */
const UST_DUZEY = /^ {2}\S/;
/** Tam yürüyüşün adım sınırı (geri dönüşler dâhil); aşılırsa sıra «doğrulanamadı» sayılır ve fark olarak yazılır. */
const ADIM_SINIRI = 2_000_000;
/** Alt klasör taramasının dışında bırakılan dosyalar (test, düzenek): izinli içe aktarma kaynağı da değildir. */
const TEST_DOSYASI = /\.(?:test|spec|testDuzenegi)(?:\.[jt]sx?)?$/;

/** `export ` önekini atar (yalnız satır başında, girintiden sonra; tür / sabit / işlev bildirimlerinde). */
const onekSiz = (satir) => satir.replace(/^(\s*)export (?=(?:async function|function|const|let|type|interface|enum)\b)/, '$1');
const uzantisiz = (y) => y.replace(/\.(?:js|tsx?)$/, '');

/**
 * Bir kaynak dosyayı ayrıştırır (yalnız sözdizimi). Dönüş:
 *  - `hata`: ilk sözdizimi hatası `{ satir, ileti }` ya da null,
 *  - `icSatirlar`: YALNIZ içe aktarma deyimlerinin kapladığı satır numaraları (deyimin önünde / ardında aynı satırda başka kod
 *    varsa o satırlar buraya girmez: gövde satırı sayılır ve fark olarak görünür),
 *  - `icler`: `[{ ad, modul, satir, kaynakAd }]` (göreli yol dosyanın klasörüne göre mutlak yola çözülür; `kaynakAd` modülden
 *    alınan simgedir: adlı içe aktarmada dışa aktarılan ad, varsayılanda `default`, ad alanında `*`),
 *  - `yanEtkili`: `[{ modul, satir }]` (`import '…';`),
 *  - `islevGovdeleri`: kök düzeydeki işlev bildiriminin başladığı satır → `[gövdenin açıldığı satır, kapandığı satır]`.
 */
export function kaynakCozumle(ts, metin, dosyaYolu) {
  const sf = ts.createSourceFile(dosyaYolu, metin, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const hamSatirlar = metin.split('\n');
  const satirNo = (konum) => sf.getLineAndCharacterOfPosition(konum).line + 1;
  let hata = null;
  const hatalar = sf.parseDiagnostics ?? [];
  if (hatalar.length > 0) {
    hata = { satir: satirNo(hatalar[0].start ?? 0), ileti: ts.flattenDiagnosticMessageText(hatalar[0].messageText, ' ') };
  } else if (sf.getLineStarts().length !== hamSatirlar.length) {
    hata = { satir: 1, ileti: 'satır sonu biçimi desteklenmiyor (yalnız LF ya da CRLF)' };
  }
  const dizin = dirname(dosyaYolu);
  const icSatirlar = new Set();
  const icler = [];
  const yanEtkili = [];
  for (const d of sf.statements) {
    if (!ts.isImportDeclaration(d)) continue;
    const bas = sf.getLineAndCharacterOfPosition(d.getStart(sf));
    const son = sf.getLineAndCharacterOfPosition(d.getEnd());
    const once = (hamSatirlar[bas.line] ?? '').slice(0, bas.character);
    const sonra = (hamSatirlar[son.line] ?? '').slice(son.character).replace(/\r$/, '');
    if (once.trim() === '' && /^\s*(?:\/\/.*)?$/.test(sonra)) {
      for (let n = bas.line + 1; n <= son.line + 1; n++) icSatirlar.add(n);
    }
    const ham = ts.isStringLiteral(d.moduleSpecifier) ? d.moduleSpecifier.text : d.moduleSpecifier.getText(sf);
    const modul = ham.startsWith('.') ? resolve(dizin, ham) : ham;
    const satir = bas.line + 1;
    const c = d.importClause;
    if (!c) { yanEtkili.push({ modul, satir }); continue; }
    if (c.name) icler.push({ ad: c.name.text, modul, satir, kaynakAd: 'default' });
    const b = c.namedBindings;
    if (b && ts.isNamespaceImport(b)) icler.push({ ad: b.name.text, modul, satir, kaynakAd: '*' });
    else if (b) for (const e of b.elements) icler.push({ ad: e.name.text, modul, satir, kaynakAd: (e.propertyName ?? e.name).text });
  }
  const islevGovdeleri = new Map();
  for (const d of sf.statements) {
    if (ts.isFunctionDeclaration(d) && d.body) islevGovdeleri.set(satirNo(d.getStart(sf)), [satirNo(d.body.getStart(sf)), satirNo(d.body.getEnd() - 1)]);
  }
  return { sf, hata, icSatirlar, icler, yanEtkili, islevGovdeleri };
}

/**
 * Eski dosyanın çözümlemesi: `kaynakCozumle` + üst düzey ifadeler + gövdede bildirilen adlar + dosyada geçen bütün adlar.
 *  - `ifadeler`: `[[başSatır, sonSatır], …]` (1'den sayılır). Kök düzeydeki her bildirim (içe aktarmalar hariç) bir ifadedir;
 *    `mikroRoutes` işlevi tek ifade DEĞİLDİR: belge yorumu + imzası bir ifade, gövdesindeki her ifade ayrı bir ifadedir. Bir
 *    ifadenin başı, önündeki yorum bloğunun ilk satırıdır (yorum ifadeyle birlikte gider).
 *  - `ifadeBilgisi`: `ifadeler` ile koşut `[{ govde, tur }]`: ifade `mikroRoutes()` gövdesinde mi, tür bildirimi mi.
 *  - `govdeAdlari`: `mikroRoutes()` gövdesinin en üst düzeyinde bildirilen ad → onu bildiren ifadenin `ifadeler` dizini.
 *  - `degisebilir`: bunlardan `let` ile bildirilenler (yeniden atanabilir: dosyalar arasında aktarılamaz). En üst düzeyde
 *    `var` bildirimi varsa fırlatır (aynı adın iki bildirimi tek değişkendir; bölünürse iki değişken olur); `using` /
 *    `await using` bildirimi varsa da fırlatır.
 *  - `kimlikler`: dosyada tanımlayıcı olarak geçen bütün adlar (yorum ve dizge içi hariç).
 */
export function eskiCozumle(ts, metin, dosyaYolu) {
  const k = kaynakCozumle(ts, metin, dosyaYolu);
  const { sf } = k;
  const satirNo = (konum) => sf.getLineAndCharacterOfPosition(konum).line + 1;
  const bas = (d) => {
    const yorumlar = ts.getLeadingCommentRanges(metin, d.getFullStart()) ?? [];
    return satirNo(yorumlar.length > 0 ? yorumlar[0].pos : d.getStart(sf));
  };
  const baglananAdlar = (ad, liste) => {
    if (ts.isIdentifier(ad)) { liste.push(ad.text); return; }
    for (const e of ad.elements) if (!ts.isOmittedExpression(e)) baglananAdlar(e.name, liste);
  };
  const bildirilenAdlar = (d) => {
    const adlar = [];
    if (ts.isVariableStatement(d)) for (const b of d.declarationList.declarations) baglananAdlar(b.name, adlar);
    else if ((ts.isFunctionDeclaration(d) || ts.isClassDeclaration(d) || ts.isTypeAliasDeclaration(d)
      || ts.isInterfaceDeclaration(d) || ts.isEnumDeclaration(d)) && d.name) adlar.push(d.name.text);
    return adlar;
  };
  const ifadeler = [];
  const ifadeBilgisi = [];
  const turMu = (d) => ts.isTypeAliasDeclaration(d) || ts.isInterfaceDeclaration(d);
  const govdeAdlari = new Map();
  const degisebilir = new Set();
  for (const d of sf.statements) {
    if (ts.isImportDeclaration(d)) continue;
    if (ts.isFunctionDeclaration(d) && d.name?.text === 'mikroRoutes' && d.body) {
      ifadeler.push([bas(d), satirNo(d.body.getStart(sf))]);
      ifadeBilgisi.push({ govde: false, tur: false });
      for (const ic of d.body.statements) {
        if (ts.isVariableStatement(ic)) {
          const bayrak = ic.declarationList.flags;
          // `using` / `await using`: kaynak, bildirildiği işlevin çıkışında kapatılır; başka bir işleve taşınırsa erken kapanır.
          if ((bayrak & ts.NodeFlags.Using) !== 0) {
            throw new Error(`Eski gövdenin en üst düzeyinde \`using\` bildirimi desteklenmiyor (satır ${satirNo(ic.getStart(sf))})`);
          }
          if ((bayrak & ts.NodeFlags.BlockScoped) === 0) {
            throw new Error(`Eski gövdenin en üst düzeyinde \`var\` bildirimi desteklenmiyor (satır ${satirNo(ic.getStart(sf))})`);
          }
          if ((bayrak & ts.NodeFlags.Const) === 0) for (const ad of bildirilenAdlar(ic)) degisebilir.add(ad);
        }
        for (const ad of bildirilenAdlar(ic)) if (!govdeAdlari.has(ad)) govdeAdlari.set(ad, ifadeler.length);
        ifadeler.push([bas(ic), satirNo(ic.getEnd())]);
        ifadeBilgisi.push({ govde: true, tur: turMu(ic) });
      }
      continue;
    }
    ifadeler.push([bas(d), satirNo(d.getEnd())]);
    ifadeBilgisi.push({ govde: false, tur: turMu(d) });
  }
  const kimlikler = new Set();
  (function gez(n) { if (ts.isIdentifier(n)) kimlikler.add(n.text); n.forEachChild(gez); })(sf);
  return { ...k, ifadeler, ifadeBilgisi, govdeAdlari, degisebilir, kimlikler };
}

/** Gövde satırları: içe aktarma satırları (`icSatirlar`) ve boş satırlar dışındaki her satır, numarasıyla. */
export function icerikSatirlari(metin, icSatirlar) {
  const icerik = [];
  metin.split('\n').forEach((ham, i) => {
    const satir = ham.replace(/\r$/, '');
    if (icSatirlar.has(i + 1) || satir.trim() === '') return;
    icerik.push({ n: i + 1, satir: onekSiz(satir) });
  });
  return icerik;
}

function sayac(satirlar) {
  const m = new Map();
  for (const { n, satir } of satirlar) {
    const k = m.get(satir);
    if (k) k.n.push(n); else m.set(satir, { n: [n] });
  }
  return m;
}

/** `yapiBozumuBlogu(satirlar, i)`: i'den başlayan yapı bozumu bloğunun (tek ya da çok satırlı) son satır dizini, yoksa -1. */
function yapiBozumuBlogu(satirlar, i) {
  const s = satirlar[i]?.satir;
  if (s === undefined) return -1;
  if (YAPI_BOZUMU_TEK.test(s)) return i;
  if (!YAPI_BOZUMU_BAS.test(s)) return -1;
  let j = i + 1;
  while (j < satirlar.length && BLOK_UYESI.test(satirlar[j].satir)) j++;
  return j < satirlar.length && YAPI_BOZUMU_SON.test(satirlar[j].satir) ? j : -1;
}

/** `donusBlogu(satirlar, i)`: i'den başlayan dönüş nesnesinin (tek ya da çok satırlı) son satır dizini, yoksa -1. */
function donusBlogu(satirlar, i) {
  const s = satirlar[i]?.satir;
  if (s === undefined) return -1;
  if (DONUS_TEK.test(s)) return i;
  if (!DONUS_BAS.test(s)) return -1;
  let j = i + 1;
  while (j < satirlar.length && BLOK_UYESI.test(satirlar[j].satir)) j++;
  return j < satirlar.length && DONUS_SON.test(satirlar[j].satir) ? j : -1;
}

/** Yapı bozumu / dönüş bloğunun (i..j) yalın adları. */
function blokAdlari(satirlar, i, j) {
  if (i === j) {
    const s = satirlar[i].satir;
    return s.slice(s.indexOf('{') + 1, s.lastIndexOf('}')).split(',').map(x => x.trim()).filter(Boolean);
  }
  return satirlar.slice(i + 1, j).map(x => x.satir.trim().replace(/,$/, ''));
}

/** Yapı bozumu bloğu (i..j) ad kurallarına uyuyor mu: kaynak `kaynaklar` içinde, her ad aktarılabilir. */
function yapiBozumuGecerli(satirlar, i, j, kaynaklar, aktarilabilir) {
  const kaynak = satirlar[j].satir.match(/\} = ([\w$]+);$/)?.[1];
  return kaynak !== undefined && kaynaklar.has(kaynak) && blokAdlari(satirlar, i, j).every(aktarilabilir);
}

/**
 * Bir dosyanın izinli ek satırlarını KONUMA ve AD KURALLARINA göre ayırır (başlıktaki 2. ve 3. kural).
 * `ctx`: `{ eskiSatirlar, devredilebilir, kimlikler, aktarilabilir }`; `aktarilabilir(ad)`: ad eski gövdede bildirilmiş ve
 * yeniden atanabilir (`let`) değil.
 * Dönüş: `tur` (satır dizini → tür), `adet` (tür başına izinli sayı; blok = 1), `donus` (alt dosyanın dönüş nesnesi:
 * `{ adlar, n }` ya da null), `imzaN` (kaydedicinin / `mikroRoutes()`'un imza satırının numarası ya da null).
 */
function izinliTur(satirlar, girisMi, ctx) {
  const tur = new Map();
  const adet = { imza: 0, kapanis: 0, yapiBozumu: 0, devretme: 0, donus: 0 };
  const isaretle = (bas, son, t) => {
    for (let k = bas; k <= son; k++) tur.set(k, t);
    adet[t] += 1;
  };
  if (girisMi) {
    const bas = satirlar.findIndex(x => IMZA.test(x.satir) && /function mikroRoutes\(/.test(x.satir));
    if (bas < 0) return { tur, adet, donus: null, imzaN: null };
    // Gövdenin sonu dosyadaki SON sütun-0 kapanıştır: gövdede girintisi bozuk (sütun 0) bölgeler olabilir ve onların
    // kapanışı işlevin kapanışı değildir.
    let son = satirlar.length;
    for (let k = satirlar.length - 1; k > bas; k--) {
      if (KAPANIS.test(satirlar[k].satir)) { son = k; break; }
    }
    const devredilen = new Set();
    const nesneler = new Set();   // devretmeyle bağlanmış nesne adları (`ortak`, sağlayıcı dönüşleri)
    let ardisik = false;          // bir önceki satır / blok devretme ya da onu izleyen yapı bozumu muydu
    let k = bas + 1;
    while (k < son) {
      const s = satirlar[k].satir;
      const m = ctx.eskiSatirlar.has(s) ? null : s.match(DEVRETME);
      if (m) {
        const [, tekAd, adListesi, cagrilan, ekler] = m;
        const bagimsizlar = ekler.split(',').map(x => x.trim()).filter(Boolean);
        const alinanlar = adListesi ? adListesi.split(',').map(x => x.trim()).filter(Boolean) : [];
        const gecerli = ctx.devredilebilir.has(cagrilan) && !devredilen.has(cagrilan)
          && bagimsizlar.every(a => nesneler.has(a))
          && (tekAd === undefined || (!ctx.kimlikler.has(tekAd) && !nesneler.has(tekAd)))
          && alinanlar.every(ctx.aktarilabilir);
        if (gecerli) {
          devredilen.add(cagrilan);
          if (tekAd !== undefined) nesneler.add(tekAd);
          isaretle(k, k, 'devretme');
          ardisik = true;
          k += 1;
          continue;
        }
      }
      if (ardisik && UST_DUZEY.test(s)) {
        const j = yapiBozumuBlogu(satirlar, k);
        if (j >= 0 && j < son && yapiBozumuGecerli(satirlar, k, j, nesneler, ctx.aktarilabilir)) {
          isaretle(k, j, 'yapiBozumu');
          k = j + 1;
          continue;
        }
      }
      ardisik = false;
      k += 1;
    }
    return { tur, adet, donus: null, imzaN: satirlar[bas].n };
  }
  const imza = satirlar.findIndex(x => IMZA.test(x.satir));
  if (imza < 0) return { tur, adet, donus: null, imzaN: null };
  // Ek parametre adları (app ve C dışındakiler) eski dosyada hiç geçmeyen adlar olmalı; değilse imza izinli değildir.
  const parametreler = [...satirlar[imza].satir.matchAll(/(?:\(|, )([\w$]+): /g)].map(m => m[1]).filter(a => a !== 'app' && a !== 'C');
  if (parametreler.some(a => ctx.kimlikler.has(a))) return { tur, adet, donus: null, imzaN: null };
  isaretle(imza, imza, 'imza');
  let kap = satirlar.length;
  if (satirlar.length - 1 > imza && KAPANIS.test(satirlar[satirlar.length - 1].satir)) {
    kap = satirlar.length - 1;
    isaretle(kap, kap, 'kapanis');
  }
  const kaynaklar = new Set(parametreler);
  let i = imza + 1;
  for (let j = yapiBozumuBlogu(satirlar, i); j >= 0 && j < kap && yapiBozumuGecerli(satirlar, i, j, kaynaklar, ctx.aktarilabilir); j = yapiBozumuBlogu(satirlar, i)) {
    isaretle(i, j, 'yapiBozumu');
    i = j + 1;
  }
  let donus = null;
  if (kap < satirlar.length) {
    for (let k = kap - 1; k >= i; k--) {
      if (donusBlogu(satirlar, k) === kap - 1) {
        const adlar = blokAdlari(satirlar, k, kap - 1);
        if (adlar.every(ctx.aktarilabilir)) {
          isaretle(k, kap - 1, 'donus');
          donus = { adlar, n: satirlar[k].n };
        }
        break;
      }
      if (!BLOK_UYESI.test(satirlar[k].satir) && k < kap - 1) break;
    }
  }
  return { tur, adet, donus, imzaN: satirlar[imza].n };
}

const TUR_ADI = (s) => (BICIM.imza.test(s) ? 'imza'
  : KAPANIS.test(s) ? 'kapanis'
  : BICIM.yapiBozumu.test(s) ? 'yapiBozumu'
  : BICIM.devretme.test(s) ? 'devretme'
  : BICIM.donus.test(s) ? 'donus' : null);

const TUR_KURALI = {
  imza: 'dosya başına en çok bir kaydedici imzası; biçim (app: Express, C: MikroRouteCtx[, ad: Tür…]) ya da (C: MikroRouteCtx); ek parametre adı eski dosyada geçmeyen bir ad',
  kapanis: 'yalnız kaydedicinin kapanışı (dosyanın son satırı)',
  yapiBozumu: 'alt dosyada yalnız imzadan hemen sonraki ardışık blok, giriş noktasında yalnız bir devretmeyi hemen izleyen blok; kaynak bir ek parametre ya da devretmeyle bağlanmış nesne; adlar eski gövdede bildirilmiş, yeniden atanmayan (let olmayan) yalın adlar',
  devretme: 'yalnız giriş noktasında, mikroRoutes() gövdesinin en üst düzeyinde, alt klasörden içe aktarılan kaydediciye, kaydedici başına bir kez; bağlanan tek ad eski dosyada geçmeyen bir ad, yapı bozumuyla alınan adlar eski gövdede bildirilmiş adlar, ek bağımsız değişkenler daha önce devretmeyle bağlanmış nesne adları',
  donus: 'yalnız kapanıştan hemen önceki tek dönüş nesnesi; adlar eski gövdede bildirilmiş, yeniden atanmayan (let olmayan) yalın adlar',
};

/**
 * Tam sıra denetimi: `eski` (gövde satırları), `dosyalar`ın (her biri gövde satırları dizisi) İÇ İÇE GEÇMESİ mi? Her eski satır
 * sırayla, sıradaki satırı ona eşit olan TAM BİR dosyaca tüketilir. Birden çok dosyanın sıradaki satırı aynıysa önce bir önceki
 * satırı tüketen dosya denenir (taşıma bitişik aralıklarla yapılır); çıkmaza girilirse geri dönülür (ölü durumlar anımsanır).
 * `birim` verilirse (eski satır dizini → üst düzey ifade numarası, yoksa -1) aynı ifadenin ardışık satırları AYNI dosyaca
 * tüketilmek zorundadır. Dönüş: `{ tamam, belirsiz, enIleri, atama }`; `enIleri` eşlemenin ulaşabildiği en ileri eski satır
 * dizini, `atama` (başarıda) her eski satırı tüketen dosyanın dizini.
 */
export function icIceGecme(eski, dosyalar, birim = null) {
  const konum = dosyalar.map(() => 0);
  const olu = new Set();
  const yigin = [];
  let i = 0;
  let son = -1;
  let enIleri = 0;
  let adim = 0;
  const ilerle = (f) => { konum[f] += 1; i += 1; son = f; if (i > enIleri) enIleri = i; };
  while (i < eski.length) {
    adim += 1;
    if (adim > ADIM_SINIRI) return { tamam: false, belirsiz: true, enIleri, atama: null };
    // Aynı ifadenin içindeyken yalnız bir önceki satırı tüketen dosya aday olabilir; durum o dosyaya da bağlıdır.
    const bagli = birim !== null && i > 0 && birim[i] >= 0 && birim[i - 1] === birim[i];
    const anahtar = bagli ? `${konum.join(',')}|${son}` : konum.join(',');
    let adaylar = [];
    if (!olu.has(anahtar)) {
      if (bagli) {
        if (dosyalar[son][konum[son]]?.satir === eski[i].satir) adaylar = [son];
      } else {
        dosyalar.forEach((d, f) => { if (d[konum[f]]?.satir === eski[i].satir) adaylar.push(f); });
        if (adaylar.includes(son)) adaylar = [son, ...adaylar.filter(f => f !== son)];
      }
    }
    if (adaylar.length > 0) {
      yigin.push({ adaylar, secim: 0, son, anahtar });
      ilerle(adaylar[0]);
      continue;
    }
    olu.add(anahtar);
    let surdu = false;
    while (yigin.length > 0) {
      const c = yigin[yigin.length - 1];
      konum[c.adaylar[c.secim]] -= 1;
      i -= 1;
      son = c.son;
      c.secim += 1;
      if (c.secim < c.adaylar.length) { ilerle(c.adaylar[c.secim]); surdu = true; break; }
      olu.add(c.anahtar);
      yigin.pop();
    }
    if (!surdu) return { tamam: false, belirsiz: false, enIleri, atama: null };
  }
  const tamam = dosyalar.every((d, f) => konum[f] === d.length);
  return { tamam, belirsiz: false, enIleri, atama: tamam ? yigin.map(c => c.adaylar[c.secim]) : null };
}

/**
 * Karşılaştırma çekirdeği. `ts`: `typescript` paketi; `eski`: metin; `yeni`: `[{ ad, metin, yol }]` (ilki giriş noktası; `yol`
 * mutlak); `secenek.dizin`: alt dosyaların mutlak klasörü; `secenek.eskiAd`: eski dosyanın çıktıdaki adı;
 * `secenek.taranmayan`: alt klasörde bulunan ama taranmayan dosyaların adları. Eski dosya girişin klasöründeymiş gibi
 * çözülür. Eski dosya ayrıştırılamazsa ya da desteklenmeyen bir biçim taşıyorsa fırlatır.
 * Dönüş: `{ temiz, eksik, fazla, sira, adFark, kapsamFark, icFark, sozdizimi, taranmayan, bilgi, ozet }`.
 */
export function karsilastir(ts, eski, yeni, secenek = {}) {
  const girisYol = yeni[0].yol;
  const altDizin = secenek.dizin ? secenek.dizin + sep : null;
  const E = eskiCozumle(ts, eski, girisYol);
  if (E.hata) throw new Error(`Eski dosya ayrıştırılamadı (satır ${E.hata.satir}): ${E.hata.ileti}`);
  const eskiSatirlar = icerikSatirlari(eski, E.icSatirlar);
  const eskiSayac = sayac(eskiSatirlar);
  const eskiKonum = new Map();   // satır → artan eski satır numaraları
  for (const [satir, { n }] of eskiSayac) eskiKonum.set(satir, n);
  const yeniDosyalar = yeni.map(d => {
    const k = kaynakCozumle(ts, d.metin, d.yol);
    return { ad: d.ad, yol: d.yol, k, satirlar: icerikSatirlari(d.metin, k.icSatirlar) };
  });
  const sozdizimi = yeniDosyalar.filter(d => d.k.hata).map(d => ({ dosya: d.ad, n: d.k.hata.satir, neden: d.k.hata.ileti }));

  // Alt klasörden içe aktarma yalnız TARANAN bir alt dosyaya çözülürse geçerlidir (uzantı `.js` ↔ `.ts` eşlenir).
  const tarananAltlar = new Set(yeni.slice(1).map(d => uzantisiz(d.yol)));
  const altKaynak = (modul) => altDizin !== null && modul.startsWith(altDizin) && !TEST_DOSYASI.test(modul) && tarananAltlar.has(uzantisiz(modul));
  // Devredilebilir adlar: giriş noktasının alt klasörden içe aktardıkları (alt klasör verilmediyse hiçbiri).
  const devredilebilir = new Set();
  for (const { ad, modul } of yeniDosyalar[0].k.icler) if (altKaynak(modul)) devredilebilir.add(ad);
  const aktarilabilir = (ad) => E.govdeAdlari.has(ad) && !E.degisebilir.has(ad);
  const ctx = { eskiSatirlar: eskiSayac, devredilebilir, kimlikler: E.kimlikler, aktarilabilir };
  const yeniSayac = new Map();
  const izinliEk = { imza: 0, kapanis: 0, yapiBozumu: 0, devretme: 0, donus: 0 };
  yeniDosyalar.forEach((d, dn) => {
    const { tur, adet, donus, imzaN } = izinliTur(d.satirlar, dn === 0, ctx);
    d.tur = tur;
    d.donus = donus;
    d.govdeAraligi = imzaN === null ? null : (d.k.islevGovdeleri.get(imzaN) ?? null);
    for (const k of Object.keys(izinliEk)) izinliEk[k] += adet[k];
    d.satirlar.forEach(({ n, satir }, i) => {
      if (tur.has(i)) return;   // izinli konumdaki ek satır: gövde karşılaştırmasına girmez
      const k = yeniSayac.get(satir) ?? { yerler: [] };
      k.yerler.push({ ad: d.ad, n, i });
      yeniSayac.set(satir, k);
    });
  });

  const eksik = [];
  const fazla = [];
  for (const [satir, { n }] of eskiSayac) {
    const yeniAdet = yeniSayac.get(satir)?.yerler.length ?? 0;
    if (yeniAdet < n.length) {
      for (const no of n.slice(yeniAdet)) eksik.push({ n: no, satir, kalan: n.length - yeniAdet });
    }
  }
  for (const [satir, { yerler }] of yeniSayac) {
    const eskiAdet = eskiSayac.get(satir)?.n.length ?? 0;
    if (yerler.length <= eskiAdet) continue;
    const t = TUR_ADI(satir);
    for (const y of yerler.slice(eskiAdet)) {
      const neden = t
        ? `izinli ${t} sınırı aşıldı ya da yeri uygun değil (${TUR_KURALI[t]})`
        : 'izinli ek satır türlerinden değil';
      fazla.push({ dosya: y.ad, n: y.n, satir, neden });
    }
  }

  // Sıra: her dosyanın gövde satırları eski dosyada artan konumlara eşlenebilmeli (en erken uygun eşleme).
  const sira = [];
  yeniDosyalar.forEach(d => {
    let onceki = -1;
    d.satirlar.forEach(({ n, satir }, i) => {
      if (d.tur.has(i)) return;
      const konumlar = eskiKonum.get(satir);
      if (!konumlar) return;   // eskide yok: zaten fazla
      const eslesen = konumlar.find(k => k > onceki);
      if (eslesen === undefined) {
        sira.push({ dosya: d.ad, n, satir, neden: `sıra bozulmuş: eski dosyada ${onceki}. satırdan sonra bu satır yok (göreli sıra korunmalı)` });
      } else onceki = eslesen;
    });
  });

  // Tam yürüyüş + ifade bütünlüğü + dönüş nesnesi sahipliği: yalnız öteki satır denetimleri temizken (değilse fark zaten
  // yazıldı ve yürüyüş gürültü üretir).
  const adFark = [];
  const kapsamFark = [];
  if (eksik.length === 0 && fazla.length === 0 && sira.length === 0) {
    const govdeler = yeniDosyalar.map(d => d.satirlar.filter((_, i) => !d.tur.has(i)));
    const birim = eskiSatirlar.map(({ n }) => E.ifadeler.findIndex(([b, s]) => n >= b && n <= s));
    const y = icIceGecme(eskiSatirlar, govdeler, birim);
    if (!y.tamam) {
      const e = eskiSatirlar[Math.min(y.enIleri, eskiSatirlar.length - 1)];
      const neden = y.belirsiz
        ? 'iç içe geçme doğrulanamadı: adım sınırı aşıldı (aynı metinli satır çok; sıra kanıtlanamadı)'
        : 'iç içe geçme bozuk: eşleme eski dosyanın bu satırına kadar kuruldu, buradan sonrası sürmüyor (aynı metinli bir satır yer değiştirmiş ya da bir üst düzey ifadenin satırları birden çok dosyaya dağılmış olabilir; yorum bloğu ifadesiyle birlikte gider)';
      if (e) sira.push({ dosya: secenek.eskiAd ?? 'eski', n: e.n, satir: e.satir, neden });
    } else {
      const ifadeDosyasi = new Map();   // ifade dizini → onu taşıyan dosyanın dizini
      birim.forEach((b, i) => { if (b >= 0 && !ifadeDosyasi.has(b)) ifadeDosyasi.set(b, y.atama[i]); });
      // Kapsam: her eski satırın yeni yeri bulunur; gövde ifadesinin satırı bir kaydedici gövdesinde, kök düzey bildiriminin
      // satırı kök düzeyde olmalı (yalnız tür bildirimi gövdeden kök düzeye çıkabilir). İfade başına ilk aykırı satır yazılır.
      const tuketilen = govdeler.map(() => 0);
      const aykiri = new Set();
      y.atama.forEach((f, i) => {
        const yeniSatir = govdeler[f][tuketilen[f]];
        tuketilen[f] += 1;
        const u = birim[i];
        if (u < 0 || aykiri.has(u)) return;
        const d = yeniDosyalar[f];
        const icinde = d.govdeAraligi !== null && yeniSatir.n > d.govdeAraligi[0] && yeniSatir.n < d.govdeAraligi[1];
        const b = E.ifadeBilgisi[u];
        let neden = null;
        if (b.govde && !icinde && !b.tur) neden = 'gövde ifadesi kök düzeye taşınmış (kök düzeye yalnız tür bildirimi çıkabilir)';
        else if (!b.govde && icinde) neden = 'kök düzey bildirimi bir işlevin gövdesine taşınmış';
        if (neden) { aykiri.add(u); kapsamFark.push({ dosya: d.ad, n: yeniSatir.n, satir: yeniSatir.satir, neden }); }
      });
      yeniDosyalar.forEach((d, dn) => {
        for (const ad of d.donus?.adlar ?? []) {
          const sahip = ifadeDosyasi.get(E.govdeAdlari.get(ad));
          if (sahip !== dn) {
            adFark.push({ dosya: d.ad, n: d.donus.n, ad, neden: `dönüş nesnesindeki adı bildiren ifade bu dosyada değil (${sahip === undefined ? 'bulunamadı' : yeniDosyalar[sahip].ad})` });
          }
        }
      });
    }
  }

  // İçe aktarma kaynağı.
  const icFark = [];
  const bilgi = [];
  const eskiIc = new Map();
  for (const k of E.icler) if (!eskiIc.has(k.ad)) eskiIc.set(k.ad, k);
  const eskiYan = new Set(E.yanEtkili.map(x => x.modul));
  const girisAnahtar = uzantisiz(girisYol);
  const yeniAdlar = new Set();
  for (const d of yeniDosyalar) {
    for (const { ad, modul, satir, kaynakAd } of d.k.icler) {
      yeniAdlar.add(ad);
      const eskiKayit = eskiIc.get(ad);
      if (eskiKayit) {
        if (eskiKayit.modul !== modul) icFark.push({ dosya: d.ad, n: satir, ad, neden: `ad başka modülden: eski ${eskiKayit.modul}, yeni ${modul}` });
        else if (eskiKayit.kaynakAd !== kaynakAd) icFark.push({ dosya: d.ad, n: satir, ad, neden: `ad başka simgeye bağlı: eski ${eskiKayit.kaynakAd}, yeni ${kaynakAd}` });
        continue;
      }
      const izinli = (modul === 'express')
        || (ad === 'MikroRouteCtx' && kaynakAd === 'MikroRouteCtx' && uzantisiz(modul) === girisAnahtar)
        || altKaynak(modul);
      if (!izinli) icFark.push({ dosya: d.ad, n: satir, ad, neden: `eski dosyada olmayan yeni içe aktarma izinli kaynaklardan değil (${modul})` });
    }
    for (const { modul, satir } of d.k.yanEtkili) {
      if (!eskiYan.has(modul)) icFark.push({ dosya: d.ad, n: satir, ad: '(yan etkili)', neden: `eski dosyada olmayan yan etkili içe aktarma (${modul})` });
    }
  }
  const kullanilmayan = [...eskiIc.keys()].filter(ad => !yeniAdlar.has(ad));
  if (kullanilmayan.length) bilgi.push(`Eski dosyada içe aktarılıp yeni kümede hiçbir dosyada içe aktarılmayan (giriş noktasında temizlik beklenir): ${kullanilmayan.join(', ')}`);

  eksik.sort((a, b) => a.n - b.n);
  const dosyaSirasi = (a, b) => (a.dosya < b.dosya ? -1 : a.dosya > b.dosya ? 1 : a.n - b.n);
  fazla.sort(dosyaSirasi);
  sira.sort(dosyaSirasi);
  adFark.sort(dosyaSirasi);
  kapsamFark.sort(dosyaSirasi);
  icFark.sort(dosyaSirasi);
  const taranmayan = secenek.taranmayan ?? [];
  return {
    temiz: [eksik, fazla, sira, adFark, kapsamFark, icFark, sozdizimi, taranmayan].every(l => l.length === 0),
    eksik,
    fazla,
    sira,
    adFark,
    kapsamFark,
    icFark,
    sozdizimi,
    taranmayan,
    bilgi,
    ozet: {
      eskiSatir: eskiSatirlar.length,
      yeniSatir: yeniDosyalar.reduce((t, d) => t + d.satirlar.length, 0),
      dosyalar: yeniDosyalar.map(d => ({ ad: d.ad, satir: d.satirlar.length })),
      izinliEk,
      eskiIcAktarma: { deyim: new Set(E.icler.map(k => k.satir)).size + E.yanEtkili.length, ad: E.icler.length },
    },
  };
}

const kisalt = (s) => (s.length > 160 ? `${s.slice(0, 157)}…` : s);

/** Okunur rapor (çıkış kodu çağırana aittir). */
export function raporla(sonuc) {
  const o = sonuc.ozet;
  const cikti = [];
  cikti.push(`Eski dosya: ${o.eskiSatir} dolu satır (içe aktarmalar hariç) · yeni küme: ${o.yeniSatir} dolu satır, ${o.dosyalar.length} dosya`);
  for (const d of o.dosyalar) cikti.push(`  ${d.ad}: ${d.satir} satır`);
  cikti.push(`Eski dosyanın içe aktarmaları: ${o.eskiIcAktarma.deyim} deyim, ${o.eskiIcAktarma.ad} ad`);
  const ek = Object.entries(o.izinliEk).filter(([, v]) => v > 0).map(([k, v]) => `${k}=${v}`).join(' ');
  cikti.push(`İzinli ek satırlar: ${ek || 'yok'}`);
  for (const b of sonuc.bilgi) cikti.push(`BİLGİ: ${b}`);
  if (sonuc.temiz) {
    cikti.push('SONUÇ: TEMİZ — eski satırların hepsi yenide birebir var; fazla satır yok ya da yalnız izinli türde.');
  } else {
    if (sonuc.taranmayan.length) {
      cikti.push(`TARANMAYAN DOSYA (alt klasörde yalnız .ts / .tsx bulunabilir): ${sonuc.taranmayan.length}`);
      for (const f of sonuc.taranmayan) cikti.push(`  @ ${f}`);
    }
    if (sonuc.sozdizimi.length) {
      cikti.push(`SÖZDİZİMİ (yeni dosya ayrıştırılamadı): ${sonuc.sozdizimi.length}`);
      for (const f of sonuc.sozdizimi) cikti.push(`  # ${f.dosya}:${f.n}   [${f.neden}]`);
    }
    if (sonuc.eksik.length) {
      cikti.push(`EKSİK (eskide var, yenide yok): ${sonuc.eksik.length}`);
      for (const e of sonuc.eksik.slice(0, 40)) cikti.push(`  - eski:${e.n}  ${kisalt(e.satir)}`);
      if (sonuc.eksik.length > 40) cikti.push(`  … ${sonuc.eksik.length - 40} satır daha`);
    }
    if (sonuc.fazla.length) {
      cikti.push(`FAZLA (yenide var, eskide yok, izinli tür değil): ${sonuc.fazla.length}`);
      for (const f of sonuc.fazla.slice(0, 40)) cikti.push(`  + ${f.dosya}:${f.n}  ${kisalt(f.satir)}   [${f.neden}]`);
      if (sonuc.fazla.length > 40) cikti.push(`  … ${sonuc.fazla.length - 40} satır daha`);
    }
    if (sonuc.sira.length) {
      cikti.push(`SIRA (eski dosyadaki göreli sıra bozulmuş): ${sonuc.sira.length}`);
      for (const f of sonuc.sira.slice(0, 40)) cikti.push(`  ~ ${f.dosya}:${f.n}  ${kisalt(f.satir)}   [${f.neden}]`);
      if (sonuc.sira.length > 40) cikti.push(`  … ${sonuc.sira.length - 40} satır daha`);
    }
    if (sonuc.adFark.length) {
      cikti.push(`AD KURALI: ${sonuc.adFark.length}`);
      for (const f of sonuc.adFark.slice(0, 40)) cikti.push(`  ? ${f.dosya}:${f.n}  ${f.ad}   [${f.neden}]`);
    }
    if (sonuc.kapsamFark.length) {
      cikti.push(`KAPSAM: ${sonuc.kapsamFark.length}`);
      for (const f of sonuc.kapsamFark.slice(0, 40)) cikti.push(`  ^ ${f.dosya}:${f.n}  ${kisalt(f.satir)}   [${f.neden}]`);
    }
    if (sonuc.icFark.length) {
      cikti.push(`İÇE AKTARMA FARKI: ${sonuc.icFark.length}`);
      for (const f of sonuc.icFark.slice(0, 40)) cikti.push(`  ! ${f.dosya}:${f.n}  ${f.ad}   [${f.neden}]`);
    }
    cikti.push('SONUÇ: FARK VAR');
  }
  return cikti.join('\n');
}

/** Alt klasörün dosyaları: `taranan` (`.ts` / `.tsx`; test ve düzenek dosyaları hariç) ve `taranmayan` (başka her dosya). */
function altDosyalar(dizin, sonuc = { taranan: [], taranmayan: [] }) {
  if (!existsSync(dizin)) return sonuc;
  for (const ad of readdirSync(dizin).sort()) {
    const yol = join(dizin, ad);
    if (statSync(yol).isDirectory()) { altDosyalar(yol, sonuc); continue; }
    if (/\.(test|spec|testDuzenegi)\.tsx?$/.test(ad)) continue;
    if (/\.tsx?$/.test(ad) && !/\.d\.ts$/.test(ad)) sonuc.taranan.push(yol); else sonuc.taranmayan.push(yol);
  }
  return sonuc;
}

function bayraklar(argv) {
  const b = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--') || i + 1 >= argv.length) throw new Error(`Bilinmeyen ya da değersiz bayrak: ${a}`);
    b[a.slice(2)] = argv[++i];
  }
  return b;
}

async function main(argv) {
  let b;
  try { b = bayraklar(argv); } catch (e) { console.error(String(e.message)); return 2; }
  const izinli = new Set(['eski-ref', 'eski-dosya', 'giris', 'dizin']);
  const bilinmeyen = Object.keys(b).filter(k => !izinli.has(k));
  if (bilinmeyen.length || (!b['eski-ref'] && !b['eski-dosya']) || (b['eski-ref'] && b['eski-dosya'])) {
    console.error('Kullanım: node scripts/mikro-bolme-karsilastir.mjs (--eski-ref <git başvurusu> | --eski-dosya <yol>) [--giris <yol>] [--dizin <yol>]');
    return 2;
  }
  const giris = resolve(b.giris ?? VARSAYILAN_GIRIS);
  const dizin = resolve(b.dizin ?? VARSAYILAN_DIZIN);
  let eski;
  try {
    eski = b['eski-dosya']
      ? readFileSync(resolve(b['eski-dosya']), 'utf8')
      : execFileSync('git', ['show', `${b['eski-ref']}:${VARSAYILAN_GIRIS}`], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    console.error(`Eski dosya okunamadı: ${String(e.message).split('\n')[0]}`);
    return 2;
  }
  if (!existsSync(giris)) { console.error(`Yeni giriş noktası yok: ${giris}`); return 2; }
  const kok = process.cwd();
  const goreli = (y) => relative(kok, y);
  let altlar;
  try {
    altlar = altDosyalar(dizin);
  } catch (e) {
    console.error(`Alt klasör taranamadı: ${String(e.message).split('\n')[0]}`);
    return 2;
  }
  const yeni = [giris, ...altlar.taranan].map(y => ({ ad: goreli(y), metin: readFileSync(y, 'utf8'), yol: y }));
  const eskiAd = b['eski-dosya'] ? goreli(resolve(b['eski-dosya'])) : `${b['eski-ref']}:${VARSAYILAN_GIRIS}`;
  let ts;
  try {
    ts = (await import('typescript')).default;
  } catch (e) {
    console.error(`typescript paketi yüklenemedi (ayrıştırma için gerekli): ${String(e.message).split('\n')[0]}`);
    return 2;
  }
  let sonuc;
  try {
    sonuc = karsilastir(ts, eski, yeni, { dizin, eskiAd, taranmayan: altlar.taranmayan.map(goreli) });
  } catch (e) {
    console.error(String(e.message).split('\n')[0]);
    return 2;
  }
  console.log(raporla(sonuc));
  return sonuc.temiz ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main(process.argv.slice(2)));
}
