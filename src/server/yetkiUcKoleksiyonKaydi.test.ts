// @vitest-environment node
/**
 * Yetki kaydı: uç koleksiyon kapısı. `requireCollectionAccess` çağrıları TypeScript sözdizimi ağacıyla taranır:
 * rota bağımsız değişkeni, gövde içi çağrı ve fabrika çağrı yeri. Kayıt: `kayit/yetki-uc-koleksiyon.json`;
 * yazma `YETKI_KAYIT_YAZ=1` ile. Koleksiyon evreni `src/lib/kayit/yetki-koleksiyon.json` kaydının ilk sütunundan okunur.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { SRC_KOK, kaynakDosyalari } from '../test/kaynakTarama';
import { kayitDogrula, dilBilgisiniSina, kodSirasi } from '../test/yetkiKaydi.testDuzenegi';

const BU_DIZIN = dirname(fileURLToPath(import.meta.url));
const KAYIT = join(BU_DIZIN, 'kayit', 'yetki-uc-koleksiyon.json');
const KOLEKSIYON_KAYDI = join(BU_DIZIN, '..', 'lib', 'kayit', 'yetki-koleksiyon.json');
const KOK = join(SRC_KOK, '..');
const ACIKLAMA = '# requireCollectionAccess çağrıları: rota bağımsız değişkeni, gövde içi çağrı, fabrika çağrı yeri.';
const OLMAYAN = 'olmayan_koleksiyon';
const ISLEMLER = ['read', 'write', 'delete'];
const YONTEMLER: ReadonlyMap<string, string> = new Map([
  ['get', 'GET'], ['post', 'POST'], ['put', 'PUT'], ['patch', 'PATCH'], ['delete', 'DELETE'],
]);

const dizeDizisiMi = (v: unknown): v is string[] => Array.isArray(v) && v.every(o => typeof o === 'string');

/** Koleksiyon kaydının ilk sütunu = evren (açıklama satırı hariç). */
function evrenOku(): string[] {
  const kayit: unknown = JSON.parse(readFileSync(KOLEKSIYON_KAYDI, 'utf8'));
  if (!dizeDizisiMi(kayit)) throw new Error('koleksiyon kaydı dize dizisi değil');
  return kayit.slice(1).map(s => s.split(' :: ')[0]);
}

/** Dize sabiti ise `.text`, değilse null. */
const sabit = (n: ts.Node | undefined): string | null =>
  n && (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) ? n.text : null;

/** Kaynak metni: ardışık boşluk tek boşluk. */
const metin = (n: ts.Node): string => n.getText().replace(/\s+/g, ' ');

/** Değer: dize sabiti ise tırnaksız, değilse `«kaynak metni»`. */
const deger = (n: ts.Node | undefined): string => {
  if (!n) throw new Error('bağımsız değişken yok');
  const s = sabit(n);
  return s !== null ? s : `«${metin(n)}»`;
};

/** En içteki adlı işlev: işlev bildiriminin adı ya da `const ad = (…) =>` içindeki `ad`; yoksa `[adsız]`. */
function kapsayanAd(n: ts.Node): string {
  for (let p: ts.Node | undefined = n.parent; p; p = p.parent) {
    if (ts.isFunctionDeclaration(p) && p.name) return p.name.text;
    if ((ts.isArrowFunction(p) || ts.isFunctionExpression(p)) && ts.isVariableDeclaration(p.parent) && ts.isIdentifier(p.parent.name)) {
      return p.parent.name.text;
    }
  }
  return '[adsız]';
}

/** Sarmalayıcıları (parantez, `as`, `satisfies`, `!`, dizi sabiti) aşarak çağrının bağımsız değişken olduğu çağrıyı bulur. */
function sarmalayanCagri(n: ts.Node): ts.CallExpression | null {
  let alt: ts.Node = n;
  for (let p = n.parent; p; alt = p, p = p.parent) {
    if (ts.isParenthesizedExpression(p) || ts.isAsExpression(p) || ts.isSatisfiesExpression(p)
      || ts.isNonNullExpression(p) || ts.isArrayLiteralExpression(p)) continue;
    return ts.isCallExpression(p) && p.arguments.some(a => a === alt) ? p : null;
  }
  return null;
}

const kapiCagrisiMi = (c: ts.CallExpression): boolean =>
  (ts.isIdentifier(c.expression) && c.expression.text === 'requireCollectionAccess')
  || (ts.isPropertyAccessExpression(c.expression) && c.expression.name.text === 'requireCollectionAccess');

interface Kayit { tur: 1 | 2 | 3; satir: string; koleksiyon: string | null; islem: string | null }

const KAPI_ADI = 'requireCollectionAccess';

/** Kapı adının her geçişi: kayda giren çağrının çağrılanı mı (`cagri`), değilse düğümün ebeveynine göre türü. */
interface AdGecisi { cagri: boolean; tur: string }

const adGecisiMi = (n: ts.Node): boolean =>
  (ts.isIdentifier(n) && n.text === KAPI_ADI)
  || ((ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n)) && n.text === KAPI_ADI);

/** Çağrı dışı geçişin türü; bilinmeyen biçim `başka` olur ve iddiayı kırar. */
function gecisTuru(n: ts.Node): string {
  const p = n.parent;
  if (ts.isFunctionDeclaration(p)) return 'işlev bildirimi';
  if (ts.isShorthandPropertyAssignment(p) || ts.isPropertyAssignment(p)) return 'bağlam nesnesi alanı';
  if (ts.isPropertySignature(p) || ts.isMethodSignature(p)) return 'tür üyesi';
  if (ts.isImportSpecifier(p) || ts.isExportSpecifier(p)) return 'içe / dışa aktarma';
  if (ts.isBindingElement(p)) return 'yapı bozumu';
  return 'başka';
}

function adGecisiSinifla(n: ts.Node): AdGecisi {
  const p = n.parent;
  const cagri = (ts.isCallExpression(p) && p.expression === n)
    || (ts.isPropertyAccessExpression(p) && p.name === n && ts.isCallExpression(p.parent) && p.parent.expression === p);
  return { cagri, tur: cagri ? 'çağrı' : gecisTuru(n) };
}

function tara(): { kayitlar: Kayit[]; gecisler: AdGecisi[] } {
  const dosyalar = [join(KOK, 'server.ts'), ...kaynakDosyalari(join(SRC_KOK, 'server'))];
  const cikti: Kayit[] = [];
  const gecisler: AdGecisi[] = [];
  for (const yol of dosyalar) {
    const sf = ts.createSourceFile(yol, readFileSync(yol, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    const gez = (n: ts.Node): void => {
      if (adGecisiMi(n)) gecisler.push(adGecisiSinifla(n));
      if (ts.isCallExpression(n)) {
        if (kapiCagrisiMi(n)) {
          const kol = n.arguments[0];
          const isl = n.arguments[1];
          const kolMetin = deger(kol);
          const islMetin = deger(isl);
          const kolSabit = sabit(kol);
          const islSabit = sabit(isl);
          const rota = sarmalayanCagri(n);
          const yontem = rota && ts.isPropertyAccessExpression(rota.expression) ? YONTEMLER.get(rota.expression.name.text) : undefined;
          if (rota && yontem) {
            const yolSabit = sabit(rota.arguments[0]);
            const bas = yolSabit !== null ? `${yontem} ${yolSabit}` : `${yontem} «${metin(rota.arguments[0])}» [${kapsayanAd(n)}]`;
            cikti.push({ tur: 1, satir: `${bas} :: ${kolMetin}:${islMetin}`, koleksiyon: kolSabit, islem: islSabit });
          } else {
            cikti.push({ tur: 2, satir: `gövde [${kapsayanAd(n)}] :: ${kolMetin}:${islMetin}`, koleksiyon: kolSabit, islem: islSabit });
          }
        }
        const tek = n.arguments.length === 1 ? n.arguments[0] : undefined;
        if (tek && ts.isObjectLiteralExpression(tek)) {
          const alan = (ad: string): string | null => {
            for (const o of tek.properties) {
              if (ts.isPropertyAssignment(o) && ts.isIdentifier(o.name) && o.name.text === ad) return sabit(o.initializer);
            }
            return null;
          };
          const route = alan('route');
          const collection = alan('collection');
          if (route !== null && collection !== null) {
            cikti.push({ tur: 3, satir: `fabrika ${metin(n.expression)} :: ${route} :: ${collection}`, koleksiyon: collection, islem: null });
          }
        }
      }
      ts.forEachChild(n, gez);
    };
    gez(sf);
  }
  return { kayitlar: cikti, gecisler };
}

const KOL = `(?:[A-Za-z0-9_]+|«[A-Za-z0-9_.,'()\\[\\] ]{1,80}»)`;
const ISL = `(?:read|write|delete|«[A-Za-z0-9_.,'()\\[\\] ]{1,80}»)`;
const AD = `(?:[A-Za-z0-9_]+|adsız)`;
const YOL = `/[A-Za-z0-9_/:.\\-]*`;
const METIN = `«[A-Za-z0-9_.,'()\\[\\] ]{1,80}»`;
const DIL_BILGISI = new RegExp(
  `^(?:(?:GET|POST|PUT|PATCH|DELETE) (?:${YOL}|${METIN} \\[${AD}\\]) :: ${KOL}:${ISL}`
  + `|gövde \\[${AD}\\] :: ${KOL}:${ISL}`
  + `|fabrika [A-Za-z0-9_.]+ :: ${YOL} :: [A-Za-z0-9_]+)$`,
);

describe('yetki kaydı: uç koleksiyon kapısı', () => {
  it('çağrı sayıları, evren ve dil bilgisi iddiaları; kayıt bugünkü kapıları taşır', () => {
    const evren = evrenOku();
    const { kayitlar, gecisler } = tara();
    const tur = (t: number): Kayit[] => kayitlar.filter(k => k.tur === t);
    expect(tur(1)).toHaveLength(69);
    expect(tur(2)).toHaveLength(2);
    expect(tur(3)).toHaveLength(13);
    expect(tur(1).filter(k => k.koleksiyon !== null)).toHaveLength(67);
    for (const k of kayitlar) {
      if (k.koleksiyon !== null) {
        expect(evren, k.satir).toContain(k.koleksiyon);
        expect(k.koleksiyon, k.satir).not.toBe(OLMAYAN);
      }
      if (k.islem !== null) expect(ISLEMLER, k.satir).toContain(k.islem);
    }
    expect(kayitlar.some(k => k.tur !== 3 && k.koleksiyon === 'orders' && k.islem === 'read')).toBe(true);
    // Ad geçişi sayımı: kapı adı başka adla (takma ad, yeniden adlandırma, köşeli erişim, `.call` / `.bind`) kullanılırsa
    // çağrı dışı geçişlerin sayısı ya da türü değişir. Sınırlar: kapının zincirdeki sırası bu kayıtta yoktur.
    const gecisCagri = gecisler.filter(g => g.cagri);
    expect(gecisCagri, 'kayda giren çağrının çağrılanı = tür 1 + tür 2').toHaveLength(tur(1).length + tur(2).length);
    expect(gecisCagri).toHaveLength(71);
    const cagriDisi = gecisler.filter(g => !g.cagri);
    const turSayilari: Record<string, number> = {};
    for (const g of cagriDisi) turSayilari[g.tur] = Object.hasOwn(turSayilari, g.tur) ? turSayilari[g.tur] + 1 : 1;
    // Bugünkü çağrı dışı geçişler: kapının işlev bildirimi, bağlam nesnesine verilen alanlar ve rota modüllerinin bağlam türündeki üyeler.
    expect(turSayilari, 'çağrı dışı ad geçişleri (tür: sayı)').toEqual({
      'işlev bildirimi': 1,
      'bağlam nesnesi alanı': 10,
      'tür üyesi': 10,
    });
    expect(cagriDisi, 'çağrı dışı geçiş toplamı').toHaveLength(21);
    expect(cagriDisi.filter(g => g.tur === 'başka'), 'tanınmayan geçiş biçimi').toHaveLength(0);
    const satirlar = [ACIKLAMA, ...kayitlar.map(k => k.satir).sort(kodSirasi)];
    dilBilgisiniSina(satirlar, ACIKLAMA, DIL_BILGISI);
    kayitDogrula(KAYIT, satirlar);
  }, 60_000);
});
