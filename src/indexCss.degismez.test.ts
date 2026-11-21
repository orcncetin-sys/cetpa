/**
 * indexCss.degismez.test.ts — CSS seçici listelerinde KAÇIŞSIZ köşeli parantezli sınıf çiti (2026-10-17).
 *
 * Neden var: `src/index.css`'teki iki koyu tema kuralının seçici listesinde Tailwind'in keyfî değer sınıfı
 * kaçışsız yazılmıştı (`.dark .text-[#1D1D1F]`). `[#1D1D1F]` geçerli bir öznitelik seçicisi değildir ve bir
 * listedeki TEK geçersiz seçici kuralın TAMAMINI düşürür. Ölçüm (2026-10-17): geliştirme sunucusunda tarayıcı
 * `.dark .text-gray-900 …` ve `.dark .text-gray-500 …` kurallarını CSSOM'a almıyordu; üretim paketinde Lightning CSS
 * «No qualified name in attribute selector: Hash("1D1D1F")» uyarısıyla ikisini de paketten atıyordu. Koyu kartta
 * `text-gray-900` başlık gray-900 kalıyordu. Kaçışlı eşi (`.dark .text-\[\#1D1D1F\]`) doğrudur.
 *
 * Çit: `src/` altındaki CSS dosyalarının kural öncüllerinde (yorum, dize ve bildirim hariç — `@apply` gövdesi
 * seçici değildir, orada kaçışsız yazım doğrudur) şunlar KALMAMALI:
 *   - `-[` ya da `.[` biçiminde kaçışsız keyfî değer sınıfı (`.w-[200px]`, `.[mask:x]`),
 *   - içeriği tanımlayıcıyla başlamayan öznitelik seçicisi (`[#1D1D1F]`, `[0.98]`).
 * Öznitelik seçicisi (`input:not([type="checkbox"])`, `a[href^="http"]`) meşrudur.
 *
 * İkinci çit (aynı gün): seçici düzelince koyu temada metin açık renge döndü, ama `.dark .bg-white` yalnız TAM sınıfı
 * eziyordu — `bg-white/80` kaplı Muhasebe modül şeridi beyaz kaldı, kontrast 2.30 → 1.41 düştü. Kodda (yorum hariç)
 * kullanılan her yüksek opaklıklı saydam beyaz (`bg-white/50`…`/99`) ve saydam gri (`bg-gray-50|100|200/N`) zeminin
 * index.css'te `.dark` karşılığı OLMALI; sözde sınıf dışındaki varyant (`md:`, `group-hover:` …) karşılıksız sayılır.
 * Aynı kural keyfî onaltılık AÇIK zeminler (`bg-[#F5F5F7]`, `bg-[#F5F5F7]/60`; parlaklık > 160) için de geçerli —
 * Sabit Kıymet sekme kabı `bg-[#F5F5F7]` koyu temada açık kalıyordu (3.33 → 2.03).
 *
 * Üçüncü çit: lacivert vurgu `text-[#1a3a5c]` koyu temada eşlenmiyordu (Mutabakat tutarı 10.84 → 1.20). Kodda geçen her
 * biçiminin (`hover:`, `disabled:hover:` dâhil) `.dark` karşılığı olmalı ve karşılık rengi koyu `--bg-surface` /
 * `--bg-elevated` belirteçlerine karşı en az 4.5:1 olmalı.
 *
 * Dördüncü çit (aynı gün): renkli açık tonlar (`bg-amber-50` …, ezilen ailelerin -200 / `/N` biçimleri) ve renkli koyu
 * metin (600–900) koyu temada eşlenmiyordu. Açık zemin çiti bütün renk ailelerini kapsar; renkli metin çiti varyantsız
 * her 600–900 metnin karşılığını, bu turda eklenen metin renklerinin ≥ 4.5'i ister.
 *
 * Beşinci tur (2026-11-20, birleşik ağaç incelemesi): metin kuralları canlanınca zemini açık KALAN dört biçim çitin dışında
 * kalmıştı. (a) Opaklıksız, varyantlı beyaz / gri zemin (`hover:bg-white`, `hover:bg-gray-200`, `enabled:hover:bg-gray-50`):
 * fare üstündeyken satır beyaza dönüyor, adı okunmuyordu (1.09). (b) Lacivertin `/N` biçimi (`text-[#1a3a5c]/80`, 1.31).
 * (c) Açık gradyan durakları (`from-gray-50 to-white`): gradyan `background-image`'dır, `.dark` zemin kuralı dokunmaz.
 * (d) En çok kullanılan eşlemeler (`.dark .text-\[\#1D1D1F\]`, `.dark .bg-white:not(.keep-white)` …) hiçbir taramanın
 * kapsamında değildi; listeden silinse çit yeşil kalıyordu — sabit beklenti listesine alındı.
 * Aynı turda iki küçük çit: karşılığı olmayan -300 / -400 zeminle aynı dizede eşlenen koyu metin (RFM hücresi, ABC «C»
 * rozeti) ve Leaflet açılır kutusunun `.dark` kuralı.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'fs';
import { join } from 'path';
import { SRC_KOK, gorece, oku, kaynakDosyalari, kodSatirlari } from './test/kaynakTarama';

interface Oncul { ofset: number; metin: string }

/** Kural öncüllerini (seçici ya da @-kuralı başı) döndürür. Yorum (`/* … *\/`), dize ve kaçışlı karakter
 *  atlanır; `;` ile biten bildirim / deyim (`@apply …;`, `@import …;`) öncül sayılmaz. */
function onculler(css: string): Oncul[] {
  const out: Oncul[] = [];
  let parca = '';
  let bas = -1;
  for (let i = 0; i < css.length; i++) {
    const c = css[i];
    if (c === '/' && css[i + 1] === '*') {
      const son = css.indexOf('*/', i + 2);
      i = son < 0 ? css.length : son + 1;
      parca += ' ';
      continue;
    }
    if (c === '{' || c === ';' || c === '}') {
      if (c === '{' && parca.trim()) out.push({ ofset: bas, metin: parca.trim() });
      parca = '';
      bas = -1;
      continue;
    }
    if (bas < 0 && !/\s/.test(c)) bas = i;
    if (c === '\\') { parca += c + (css[i + 1] ?? ''); i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < css.length && css[j] !== c) j += css[j] === '\\' ? 2 : 1;
      parca += css.slice(i, j + 1);
      i = j;
      continue;
    }
    parca += c;
  }
  return out;
}

const TANIMLAYICI_BASI = /^\s*(?:-?[A-Za-z_ -￿\\]|--|\*?\|)/;

/** Seçici öncülündeki kaçışsız, geçersiz köşeli parantezlerin metin içi konumları. */
function kacissizParantezler(secici: string): number[] {
  const out: number[] = [];
  for (let i = 0; i < secici.length; i++) {
    const c = secici[i];
    if (c === '\\') { i++; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < secici.length && secici[j] !== c) j += secici[j] === '\\' ? 2 : 1;
      i = j;
      continue;
    }
    if (c !== '[') continue;
    const once = secici[i - 1];
    if (once === '-' || once === '.' || !TANIMLAYICI_BASI.test(secici.slice(i + 1))) out.push(i);
  }
  return out;
}

/** Dosyadaki ihlaller `src/…:satır  seçici` biçiminde — hakem siteyi doğrudan açar. */
function ihlaller(yol: string, css: string): string[] {
  const satir = (ofset: number) => css.slice(0, ofset).split('\n').length;
  const out: string[] = [];
  for (const { ofset, metin } of onculler(css)) {
    if (metin.startsWith('@')) continue;
    for (const k of kacissizParantezler(metin)) {
      const parcaBas = metin.lastIndexOf(',', k) + 1;
      const parcaSon = metin.indexOf(',', k);
      const secici = metin.slice(parcaBas, parcaSon < 0 ? undefined : parcaSon).trim();
      out.push(`${gorece(yol)}:${satir(css.indexOf(secici, ofset))}  ${secici}`);
    }
  }
  return out;
}

const cssDosyalari = (dizin: string): string[] => readdirSync(dizin).flatMap(ad => {
  const yol = join(dizin, ad);
  if (statSync(yol).isDirectory()) return cssDosyalari(yol);
  return /\.css$/.test(ad) ? [yol] : [];
});

describe('DEĞİŞMEZ: CSS seçicilerinde kaçışsız köşeli parantezli sınıf yok', () => {
  const dosyalar = cssDosyalari(SRC_KOK);
  const indexCss = join(SRC_KOK, 'index.css');

  it('tarama gerçekten oldu: index.css listede ve koyu tema metin kuralları öncül olarak görülüyor', () => {
    expect(dosyalar).toContain(indexCss);
    const metinler = onculler(oku(indexCss)).map(o => o.metin);
    expect(metinler.length).toBeGreaterThan(50);
    expect(metinler.some(m => m.split(',').map(s => s.trim()).includes('.dark .text-gray-900'))).toBe(true);
    expect(metinler.some(m => m.split(',').map(s => s.trim()).includes('.dark .text-gray-500'))).toBe(true);
    // En çok kullanılan eşlemeler: taramaların (yalnız `/N`, renkli aile, 600–900) kapsamı dışında; biri silinirse
    // yüzlerce kullanım koyu kartta eski rengine döner ve öteki çitler bunu görmez.
    for (const secici of [
      '.dark .text-\\[\\#1D1D1F\\]',
      '.dark .text-\\[\\#86868B\\]',
      '.dark .text-gray-400',
      '.dark .bg-white:not(.keep-white)',
      '.dark .bg-gray-50',
      '.dark .bg-gray-100',
      '.dark .bg-gray-200',
    ]) {
      expect(metinler.some(m => m.split(',').map(s => s.trim()).includes(secici)), secici).toBe(true);
    }
  });

  it('süzgeç bozuk seçiciyi yakalar, meşru yazımı geçirir', () => {
    const fikstur = [
      '/* .dark .text-[#999] { color: red } */',
      '.dark .text-gray-900,',
      '.dark .text-\\[\\#1D1D1F\\],',
      '.dark .text-[#1D1D1F] { color: red; }',
      '.a, .w-[200px] { color: red; }',
      '.[mask:none] { color: red; }',
      '.b[0.98] { color: red; }',
      '.dark input:not([type="checkbox"]):not([type=radio]) { color: red; }',
      'a[href^="http"], .hover\\:bg-gray-50\\/50:hover, [data-x] { color: red; }',
      '.c[data-state="a]b"] { color: red; }',
      '@layer components { .d { @apply text-[#1D1D1F] active:scale-[0.98]; } }',
      '@media (min-width: 640px) { .e { color: red; } }',
    ].join('\n');
    expect(ihlaller(indexCss, fikstur)).toEqual([
      'src/index.css:4  .dark .text-[#1D1D1F]',
      'src/index.css:5  .w-[200px]',
      'src/index.css:6  .[mask:none]',
      'src/index.css:7  .b[0.98]',
    ]);
  });

  it('src altındaki CSS dosyalarında kaçışsız köşeli parantezli sınıf seçicisi KALMADI', () => {
    expect(dosyalar.flatMap(yol => ihlaller(yol, oku(yol)))).toEqual([]);
  });
});

// Açık zemin sınıfı (saydam beyaz / gri ya da keyfî onaltılık), önündeki varyant zinciriyle (`hover:`, `md:`,
// `group-hover:` …) birlikte yakalanır. Onaltılık olanın açık mı koyu mu olduğuna `acikOnaltilik` karar verir.
// Opaklıksız beyaz / gri (`bg-white`, `bg-gray-50|100|200`) yalnız VARYANTLIYSA sayılır (`(?<=:bg-)`): durağan biçimin
// eşlemesi sabit beklenti listesindedir, varyantlısı ise ayrı sınıftır ve ayrı `.dark` karşılığı ister.
const RENK_AILESI = 'slate|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const ACIK_ZEMIN = new RegExp(`(?<![\\w/:-])((?:[a-z0-9-]+:)*)(bg-(?:white\\/(?:5\\d|[6-9]\\d)|gray-(?:50|100|200)\\/\\d+|(?<=:bg-)(?:white|gray-(?:50|100|200))|(?:${RENK_AILESI})-(?:50|100|200)(?:\\/\\d+)?|\\[#([0-9a-fA-F]{6})\\](?:\\/\\d+)?))(?![\\w/-])`, 'g');

/** Rec. 709 parlaklığı 160'tan büyük onaltılık renk «açık» sayılır (`#F5F5F7` 245, `#1a3a5c` 52). */
const acikOnaltilik = (onaltilik: string): boolean => {
  const [r, g, b] = [0, 2, 4].map(i => parseInt(onaltilik.slice(i, i + 2), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 160;
};

/** Koyu temada karşılığı kurulabilen varyantlar: sözde sınıf zinciri (`hover:`, `disabled:hover:` …) ve `group-hover:`.
 *  `md:`, `dark:` gibi varyantın karşılığı kurulmamıştır → null (karşılıksız sayılır). */
const SOZDE_SINIF = new Set(['hover', 'focus', 'active', 'disabled', 'enabled']);

/** `bg-white/80` → `.dark .bg-white\/80`; `hover:bg-[#F5F5F7]/60` → `.dark .hover\:bg-\[\#F5F5F7\]\/60:hover`;
 *  `disabled:hover:text-[#1a3a5c]` → `.dark .disabled\:hover\:text-\[\#1a3a5c\]:disabled:hover`. */
function koyuSecici(varyant: string, sinif: string): string | null {
  const kacisli = (s: string) => s.replace(/[:/[\]#]/g, m => `\\${m}`);
  if (varyant === 'group-hover:') return `.dark .group:hover .${kacisli(varyant + sinif)}`;
  const parcalar = varyant.split(':').filter(Boolean);
  if (!parcalar.every(p => SOZDE_SINIF.has(p))) return null;
  return `.dark .${kacisli(varyant + sinif)}${parcalar.map(p => `:${p}`).join('')}`;
}

// `print:` varyantı sayılmaz: yazdırma süresince `dark` sınıfı kökten kalkar (utils/yazdirmadaAcikTema), `print:`
// sınıfı koyu tema kurallarıyla hiç aynı anda geçerli olmaz.
const acikZeminleri = (kod: string): [string, string][] => [...kod.matchAll(ACIK_ZEMIN)]
  .filter(m => m[3] === undefined || acikOnaltilik(m[3]))
  .filter(m => !m[1].split(':').includes('print'))
  .map(m => [m[1], m[2]]);

// Açık gradyan durağı (`from-gray-50`, `to-white`, `via-amber-100/60` …). Gradyan `background-image`'dır: `.dark`
// zemin kuralları ona dokunmaz, kart açık kalır. Karşılığı durağın değişkenini (`--tw-gradient-from|via|to`) ezen
// `.dark .<sınıf>` kuralıdır.
const ACIK_GRADYAN = new RegExp(`(?<![\\w/:-])((?:[a-z0-9-]+:)*)((?:from|via|to)-(?:white(?:\\/(?:5\\d|[6-9]\\d))?|(?:gray|${RENK_AILESI})-(?:50|100|200)(?:\\/\\d+)?))(?![\\w/-])`, 'g');
const acikGradyanlari = (kod: string): [string, string][] => [...kod.matchAll(ACIK_GRADYAN)].map(m => [m[1], m[2]]);

// Lacivert vurgu metni, varyant zinciriyle ve saydamlık ekiyle (`/80`) birlikte: `/N` biçimi AYRI sınıftır
// (`.text-\[\#1a3a5c\]\/80`), taban sınıfın eşlemesi onu yakalamaz.
const LACIVERT_METIN = /(?<![\w/:-])((?:[a-z0-9-]+:)*)(text-\[#1a3a5c\](?:\/\d+)?)(?![\w/-])/g;
const lacivertMetinleri = (kod: string): [string, string][] => [...kod.matchAll(LACIVERT_METIN)].map(m => [m[1], m[2]]);

const INDEX_CSS = join(SRC_KOK, 'index.css');
const koyuSeciciler = new Set(onculler(oku(INDEX_CSS)).flatMap(o => o.metin.split(',').map(s => s.trim())));
const karsiligiVar = (beklenen: string) =>
  [...koyuSeciciler].some(s => s === beklenen || s.startsWith(`${beklenen}:not(`));

// src kod satırları (yorum hariç) bir kez okunur; iki çit aynı taramayı paylaşır.
let kodOnbellek: { site: string; kod: string }[] | null = null;
const tumKod = () => kodOnbellek ??= kaynakDosyalari(SRC_KOK)
  .flatMap(yol => kodSatirlari(yol).map(({ n, kod }) => ({ site: `${gorece(yol)}:${n}`, kod })));

/** `varyant+sınıf` → ilk görüldüğü site. */
function ilkSiteler(cikar: (kod: string) => [string, string][]): Map<string, string> {
  const out = new Map<string, string>();
  for (const { site, kod } of tumKod()) {
    for (const [varyant, sinif] of cikar(kod)) if (!out.has(varyant + sinif)) out.set(varyant + sinif, site);
  }
  return out;
}

/** Karşılığı olmayan (ya da kurulamayan varyanttaki) sınıflar, ilk siteleriyle. */
const karsiliksizlar = (siteler: Map<string, string>): string[] => [...siteler].filter(([anahtar]) => {
  const varyant = anahtar.slice(0, anahtar.lastIndexOf(':') + 1);
  const beklenen = koyuSecici(varyant, anahtar.slice(varyant.length));
  return beklenen === null || !karsiligiVar(beklenen);
}).map(([anahtar, site]) => `${anahtar}  (ilk: ${site})`);

describe('DEĞİŞMEZ: kullanılan her açık zeminin (saydam beyaz / gri, açık onaltılık) koyu tema karşılığı var', () => {
  it('süzgeç varyantı ayırır; düşük opaklık (`/5`), `/100` ve koyu onaltılık sayılmaz', () => {
    expect(acikZeminleri('"p-1 hover:bg-gray-50/70 bg-white/80 bg-white/5 group-hover:bg-gray-100/50 bg-white/100 md:bg-white/90"'))
      .toEqual([['hover:', 'bg-gray-50/70'], ['', 'bg-white/80'], ['group-hover:', 'bg-gray-100/50'], ['md:', 'bg-white/90']]);
    expect(acikZeminleri('"bg-[#F5F5F7] hover:bg-[#F5F5F7]/60 bg-[#1a3a5c] bg-[#0a0a0a] bg-[#fafafa]"'))
      .toEqual([['', 'bg-[#F5F5F7]'], ['hover:', 'bg-[#F5F5F7]/60'], ['', 'bg-[#fafafa]']]);
    expect(koyuSecici('', 'bg-white/80')).toBe('.dark .bg-white\\/80');
    expect(koyuSecici('hover:', 'bg-gray-50/70')).toBe('.dark .hover\\:bg-gray-50\\/70:hover');
    expect(koyuSecici('', 'bg-[#F5F5F7]')).toBe('.dark .bg-\\[\\#F5F5F7\\]');
    expect(koyuSecici('hover:', 'bg-[#F5F5F7]/60')).toBe('.dark .hover\\:bg-\\[\\#F5F5F7\\]\\/60:hover');
    expect(koyuSecici('disabled:hover:', 'text-[#1a3a5c]')).toBe('.dark .disabled\\:hover\\:text-\\[\\#1a3a5c\\]:disabled:hover');
    expect(koyuSecici('md:', 'bg-white/90')).toBeNull();
    expect(koyuSecici('group-hover:', 'bg-purple-100')).toBe('.dark .group:hover .group-hover\\:bg-purple-100');
    expect(koyuSecici('md:hover:', 'bg-white/90')).toBeNull();
    expect(acikZeminleri('"bg-amber-50 bg-amber-50/30 hover:bg-emerald-200 bg-amber-500 bg-amber-300 bg-red-50"'))
      .toEqual([['', 'bg-amber-50'], ['', 'bg-amber-50/30'], ['hover:', 'bg-emerald-200'], ['', 'bg-red-50']]);
  });

  it('süzgeç opaklıksız beyaz / griyi yalnız varyantlıyken sayar; `enabled:` zinciri kurulur, `print:` sayılmaz', () => {
    expect(acikZeminleri('"bg-white hover:bg-white bg-gray-50 bg-gray-100 bg-gray-200 hover:bg-gray-200 hover:bg-gray-300"'))
      .toEqual([['hover:', 'bg-white'], ['hover:', 'bg-gray-200']]);
    expect(acikZeminleri('"enabled:hover:bg-gray-50 focus:bg-white md:bg-gray-100 print:bg-white print:bg-white/90 hover:bg-white/5"'))
      .toEqual([['enabled:hover:', 'bg-gray-50'], ['focus:', 'bg-white'], ['md:', 'bg-gray-100']]);
    expect(koyuSecici('hover:', 'bg-white')).toBe('.dark .hover\\:bg-white:hover');
    expect(koyuSecici('enabled:hover:', 'bg-gray-50')).toBe('.dark .enabled\\:hover\\:bg-gray-50:enabled:hover');
    expect(koyuSecici('md:', 'bg-gray-100')).toBeNull();
  });

  it('src kodunda (yorum hariç) geçen her açık zeminin index.css\'te `.dark` karşılığı var', () => {
    const siteler = ilkSiteler(acikZeminleri);
    // tarama gerçekten oldu (her sınıf türü görüldü)
    expect(siteler.has('bg-white/80')).toBe(true);
    expect(siteler.has('bg-[#F5F5F7]')).toBe(true);
    expect(siteler.has('bg-amber-50')).toBe(true);
    expect(siteler.has('hover:bg-white')).toBe(true);
    expect(siteler.has('hover:bg-gray-100')).toBe(true);
    expect(siteler.has('hover:bg-gray-200')).toBe(true);
    expect(karsiliksizlar(siteler)).toEqual([]);
  }, 60_000);
});

describe('DEĞİŞMEZ: kullanılan her açık gradyan durağının koyu tema karşılığı var', () => {
  it('süzgeç açık durağı (beyaz, gri ve renkli 50–200) yakalar; koyu / doygun durağı ve düşük opaklıklı beyazı saymaz', () => {
    expect(acikGradyanlari('"bg-gradient-to-br from-gray-50 to-white from-red-50 to-orange-50 via-amber-100/60 hover:to-white/80"'))
      .toEqual([['', 'from-gray-50'], ['', 'to-white'], ['', 'from-red-50'], ['', 'to-orange-50'], ['', 'via-amber-100/60'], ['hover:', 'to-white/80']]);
    expect(acikGradyanlari('"from-purple-600 to-[#ff4000] to-transparent from-gray-800 to-white/5 to-orange-400 from-[#ff4000]/10"')).toEqual([]);
    expect(koyuSecici('', 'from-gray-50')).toBe('.dark .from-gray-50');
    expect(koyuSecici('hover:', 'to-white/80')).toBe('.dark .hover\\:to-white\\/80:hover');
  });

  it('src kodunda (yorum hariç) geçen her açık gradyan durağının index.css\'te `.dark` karşılığı var', () => {
    const siteler = ilkSiteler(acikGradyanlari);
    expect(siteler.size).toBeGreaterThan(0); // tarama gerçekten oldu (bugün dört durak, her biri tek yerde)
    expect(karsiliksizlar(siteler)).toEqual([]);
  }, 60_000);
});

// Koyu temada AÇIK KALAN zemin (karşılığı olmayan -300 / -400 tonu) ile AYNI sınıf dizesinde eşlenen koyu metin: metin açık
// renge döner, zemin açık kalır (RFM hücresi `bg-amber-300 text-gray-800` 1.33; ABC «C» rozeti `bg-gray-300 text-gray-700`
// 1.50). Çözüm iki temada da koyu kalan tondur (`text-amber-950`, `text-gray-950`: -950 eşlenmez). Dize, tırnaklar arasında
// kalan parçadır: üçlü koşulun dalları ayrı parçalara düşer, biri ötekinin metniyle eşleşmez.
const ACIK_KALAN_ZEMIN = new RegExp(`(?<![\\w/:-])bg-(?:gray|${RENK_AILESI})-(?:300|400)(?![\\w/-])`, 'g');
const ESLENEN_KOYU_METIN = /(?<![\w/:-])text-(?:gray-(?:500|600|700|800|900)|\[#1D1D1F\]|\[#1D2226\])(?![\w/-])/;
const acikKalan = (zemin: string): boolean => { const s = koyuSecici('', zemin); return s === null || !karsiligiVar(s); };
const acikKalanZemindeMetin = (kod: string): string[] => kod.split(/['"`]/).filter(parca =>
  ESLENEN_KOYU_METIN.test(parca) && (parca.match(ACIK_KALAN_ZEMIN) ?? []).some(acikKalan));

describe('DEĞİŞMEZ: koyu temada açık kalan zeminde (-300 / -400) eşlenen koyu metin yok', () => {
  it('süzgeç aynı dizedeki çifti yakalar; ayrı dalı, varyantlı zemini, eşlenen zemini ve -950 metni saymaz', () => {
    expect(acikKalanZemindeMetin("x ? 'bg-emerald-400 text-white' : y ? 'bg-amber-300 text-gray-800' : 'bg-red-200 text-gray-700'"))
      .toEqual(['bg-amber-300 text-gray-800']);
    expect(acikKalanZemindeMetin('"w-5 h-5 text-gray-700 rounded bg-gray-300"')).toEqual(['w-5 h-5 text-gray-700 rounded bg-gray-300']);
    expect(acikKalanZemindeMetin("'bg-amber-300 text-amber-950' 'bg-gray-300 text-gray-950' 'bg-gray-100 hover:bg-gray-300 text-gray-700'")).toEqual([]);
    expect(acikKalanZemindeMetin("a ? 'bg-amber-300' : 'text-gray-800'")).toEqual([]);
    expect(acikKalanZemindeMetin('"bg-amber-200 text-gray-800"')).toEqual([]); // -200 eşli: zemin koyulaşır
  });

  it('src kodunda (yorum hariç) böyle bir çift KALMADI', () => {
    const siteler = tumKod().flatMap(({ site, kod }) => acikKalanZemindeMetin(kod).map(parca => `${site}  ${parca.trim()}`));
    expect(siteler).toEqual([]);
  }, 60_000);
});

describe('DEĞİŞMEZ: Leaflet açılır kutusu koyu temada yüzey rengini alır', () => {
  // Leaflet kutuyu kendi stilinde beyaz çizer; içindeki sınıflı metin koyu temada açık renge döner (müşteri adı 1.09).
  it('kutu ve ok ucu için `.dark` kuralı var', () => {
    expect(karsiligiVar('.dark .leaflet-popup-content-wrapper')).toBe(true);
    expect(karsiligiVar('.dark .leaflet-popup-tip')).toBe(true);
  });
  // Kutu koyulaşınca Leaflet'in kapatma düğmesi rengi (#757575 / #585858) 4,5 altına düşer; durağan ve fare üstü / odak kuralı birlikte.
  it('kapatma düğmesi için durağan, fare üstü ve odak kuralı var', () => {
    expect(karsiligiVar('.dark .leaflet-container a.leaflet-popup-close-button')).toBe(true);
    expect(karsiligiVar('.dark .leaflet-container a.leaflet-popup-close-button:hover')).toBe(true);
    expect(karsiligiVar('.dark .leaflet-container a.leaflet-popup-close-button:focus')).toBe(true);
  });
});

/** WCAG göreli parlaklık ve kontrast oranı (`#rrggbb`). */
const goreliParlaklik = (onaltilik: string): number => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(onaltilik.slice(i, i + 2), 16) / 255)
    .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const kontrast = (a: string, b: string): number => {
  const [x, y] = [goreliParlaklik(a), goreliParlaklik(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('DEĞİŞMEZ: lacivert vurgu (`text-[#1a3a5c]`) koyu temada okunur', () => {
  it('süzgeç saydamlık ekli biçimi (`/80`) ayrı sınıf olarak görür', () => {
    expect(lacivertMetinleri('"text-[#1a3a5c] text-[#1a3a5c]/80 hover:text-[#1a3a5c]/70 bg-[#1a3a5c]/5 text-[#1a3a5c]x"'))
      .toEqual([['', 'text-[#1a3a5c]'], ['', 'text-[#1a3a5c]/80'], ['hover:', 'text-[#1a3a5c]/70']]);
    expect(koyuSecici('', 'text-[#1a3a5c]/80')).toBe('.dark .text-\\[\\#1a3a5c\\]\\/80');
  });

  it('src kodunda geçen her biçiminin (varyantlarıyla) index.css\'te `.dark` karşılığı var', () => {
    const siteler = ilkSiteler(lacivertMetinleri);
    expect(siteler.has('text-[#1a3a5c]')).toBe(true); // tarama gerçekten oldu
    expect(karsiliksizlar(siteler)).toEqual([]);
  }, 60_000);

  it('karşılık rengi koyu yüzey ve yükseltilmiş yüzey belirteçlerine karşı en az 4.5:1', () => {
    const css = oku(INDEX_CSS);
    const koyuBelirtecler = /(?:^|\n)\.dark\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const belirtec = (ad: string) => new RegExp(`${ad}:\\s*(#[0-9a-fA-F]{6})`).exec(koyuBelirtecler)?.[1];
    const lacivertKurali = /\.dark \.text-\\\[\\#1a3a5c\\\][^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const renk = /color:\s*(#[0-9a-fA-F]{6})/.exec(lacivertKurali)?.[1];
    expect(renk).toBeDefined();
    for (const ad of ['--bg-surface', '--bg-elevated']) {
      const zemin = belirtec(ad);
      expect(zemin, ad).toBeDefined();
      expect(kontrast(renk!, zemin!), `${renk} / ${ad} ${zemin}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});

// Renkli koyu metin (600–900, isteğe bağlı `/N`). Yalnız VARYANTSIZ biçim zorunlu: `hover:text-red-600` gibi biçimler
// eşlenen taban sınıfın !important'ı altında kalır, onları ayrıca eşlemek hover davranışını değiştirir (kapsam dışı).
const RENKLI_METIN = new RegExp(`(?<![\\w/:-])((?:[a-z0-9-]+:)*)(text-(?:gray|${RENK_AILESI})-(?:600|700|800|900)(?:\\/\\d+)?)(?![\\w/-])`, 'g');
const renkliMetinleri = (kod: string): [string, string][] => [...kod.matchAll(RENKLI_METIN)]
  .filter(m => m[1] === '').map(m => [m[1], m[2]]);
// 2026-10-17 turunda eklenen aileler: bunların (ve her ailenin 800 / 900'ünün) karşılık rengi ≥ 4.5 olmalı.
const YENI_AILELER = ['amber', 'emerald', 'indigo', 'violet', 'teal', 'sky', 'rose', 'cyan', 'slate'];

describe('DEĞİŞMEZ: renkli koyu metin (600–900) koyu temada eşli ve okunur', () => {
  it('süzgeç varyantlıyı ve 500 / 950 tonunu saymaz', () => {
    expect(renkliMetinleri('"text-amber-700 hover:text-red-600 text-amber-500 text-amber-950 text-blue-700/70 text-gray-900"'))
      .toEqual([['', 'text-amber-700'], ['', 'text-blue-700/70'], ['', 'text-gray-900']]);
  });

  it('src kodunda varyantsız geçen her renkli 600–900 metnin index.css\'te `.dark` karşılığı var', () => {
    const siteler = ilkSiteler(renkliMetinleri);
    expect(siteler.has('text-amber-700')).toBe(true); // tarama gerçekten oldu
    expect(karsiliksizlar(siteler)).toEqual([]);
  }, 60_000);

  it('bu turda eklenen metin renkleri ve soluk metin belirteci koyu yüzey ve yükseltilmiş yüzeye karşı en az 4.5:1', () => {
    const css = oku(INDEX_CSS);
    const koyuBelirtecler = /(?:^|\n)\.dark\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const zeminler = ['--bg-surface', '--bg-elevated'].map(ad => new RegExp(`${ad}:\\s*(#[0-9a-fA-F]{6})`).exec(koyuBelirtecler)?.[1]);
    expect(zeminler.every(Boolean)).toBe(true);
    const renkler = [...css.matchAll(/\.dark \.text-([a-z]+)-(\d+)\s*\{\s*color:\s*(#[0-9a-fA-F]{6})/g)]
      .filter(([, aile, ton]) => YENI_AILELER.includes(aile) || ton === '800' || ton === '900')
      .map(([, aile, ton, renk]) => ({ ad: `text-${aile}-${ton}`, renk }));
    expect(renkler.length).toBeGreaterThan(20); // tarama gerçekten oldu
    // Soluk metin belirteci (text-gray-400, yer tutucu, tablo başlığı) da metin: aynı eşik.
    const soluk = /--text-muted:\s*(#[0-9a-fA-F]{6})/.exec(koyuBelirtecler)?.[1];
    expect(soluk).toBeDefined();
    renkler.push({ ad: '--text-muted', renk: soluk! });
    const dusuk = renkler.flatMap(({ ad, renk }) => zeminler
      .map(z => ({ k: `${ad} ${renk} / ${z}`, o: kontrast(renk, z!) }))
      .filter(x => x.o < 4.5).map(x => `${x.k}: ${x.o.toFixed(2)}`));
    expect(dusuk).toEqual([]);
  });
});
