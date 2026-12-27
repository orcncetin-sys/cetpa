// @vitest-environment node
/**
 * Yetki kaydı: sekme okuma. Sekmeye bağlı koleksiyon okumaları (tablo, kanca, uygulama) ve her okumada sekmeyi gören rollerden
 * `isAllowed(rol, koleksiyon, 'read')` kuralı dışında kalanlar. Kayıt: `kayit/yetki-sekme-okuma.json`; yazma `YETKI_KAYIT_YAZ=1` ile.
 * Kanca ve uygulama kaynağı TypeScript sözdizimi ağacından okunur: çağrılanın adı `useEffect` ya da `useLayoutEffect` olan her
 * çağrının ilk bağımsız değişkeni gövdedir; ad yalın tanımlayıcı ya da üye erişiminin son adıdır (`React.useEffect`).
 * Sınır: `useCallback`, `useMemo` ve kanca dışındaki işlevler taranmaz.
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isAllowed, APP_ROLES, STAFF_ROLES, KURALLI_KOLEKSIYONLAR, ADMIN_ONLY_COLLECTIONS, APPEND_ONLY_COLLECTIONS,
  PUBLIC_WRITE_COLLECTIONS, SUNUCU_YAZAR_COLLECTIONS,
} from './rbac';
import { TENANT_COLLECTIONS, USER_SCOPED_COLLECTIONS, SERVER_ONLY_COLLECTIONS, DELIBERATELY_UNSCOPED_COLLECTIONS } from './collections';
import { TAB_PERMISSIONS } from './sekmeYetkileri';
import { TOP_LEVEL_TABS } from './topLevelTabs';
import { LAZY_COLLECTION_TABS } from './lazyCollections';
import { kayitDogrula, dilBilgisiniSina, kodSirasi } from '../test/yetkiKaydi.testDuzenegi';
import { kodSatirlari, oku, SRC_KOK } from '../test/kaynakTarama';

const KAYIT = join(dirname(fileURLToPath(import.meta.url)), 'kayit', 'yetki-sekme-okuma.json');
const ACIKLAMA = '# Sekmeye bağlı okumalar (tablo, kanca, uygulama) ve sekmeyi gören rollerden okuma kuralı dışında kalanlar. Genel dinleyiciler, sayfa ve bileşen içi okumalar, kanca ve REST okumaları ile yazmalar bu kayıtta yoktur.';
const KANCA = join(SRC_KOK, 'hooks', 'useSekmeVerileri.ts');
const UYGULAMA = join(SRC_KOK, 'App.tsx');

interface Okuma { sekme: string; koleksiyon: string; kaynak: 'tablo' | 'kanca' | 'uygulama' }

const KOLEKSIYON_ARAMA = /collection\(db, '([A-Za-z0-9_]+)'\)/g;
const KOLEKSIYON_ONEK = /collection\(db, /g;
const SEKME_ESIT_DEGIL = /activeTab !== '([a-z0-9-]+)'/;
const SEKME_LISTE = /\[((?:\s*'[a-z0-9-]+'(?:\s*,)?)+)\s*\]\.includes\(activeTab\)/;

/** Çağrılanın adı (yalın tanımlayıcı ya da üye erişiminin son adı) `useEffect` / `useLayoutEffect` olan her çağrının ilk bağımsız değişkeninin metni. */
function etkiGovdeleri(yol: string, tur: ts.ScriptKind): string[] {
  const kaynak = ts.createSourceFile(yol, oku(yol), ts.ScriptTarget.Latest, true, tur);
  const govdeler: string[] = [];
  const gez = (d: ts.Node): void => {
    const cagrilan = ts.isCallExpression(d) ? d.expression : undefined;
    const ad = cagrilan === undefined ? '' : ts.isIdentifier(cagrilan) ? cagrilan.text : ts.isPropertyAccessExpression(cagrilan) ? cagrilan.name.text : '';
    if (ts.isCallExpression(d) && (ad === 'useEffect' || ad === 'useLayoutEffect') && d.arguments.length > 0) {
      govdeler.push(d.arguments[0].getText(kaynak));
    }
    ts.forEachChild(d, gez);
  };
  gez(kaynak);
  return govdeler;
}

/**
 * Gövdedeki sekmeler: önce `activeTab !== '<sekme>'`, yoksa `[ '<a>', … ].includes(activeTab)`; bulunamazsa boş.
 * Bir gövdede birden çok FARKLI `activeTab !== '…'` sekmesi tanınan kalıp değildir (boş döner; iddia bunu gösterir).
 */
function sekmeler(govde: string): string[] {
  const hepsi = new Set([...govde.matchAll(new RegExp(SEKME_ESIT_DEGIL.source, 'g'))].map(m => m[1]));
  if (hepsi.size > 1) return [];
  const tek = SEKME_ESIT_DEGIL.exec(govde);
  if (tek) return [tek[1]];
  const liste = SEKME_LISTE.exec(govde);
  return liste ? [...liste[1].matchAll(/'([a-z0-9-]+)'/g)].map(m => m[1]) : [];
}

const koleksiyonlar = (govde: string): string[] => [...govde.matchAll(KOLEKSIYON_ARAMA)].map(m => m[1]);
const onekSayisi = (metin: string): number => [...metin.matchAll(KOLEKSIYON_ONEK)].length;

function tablodan(): Okuma[] {
  return Object.entries(LAZY_COLLECTION_TABS).flatMap(([koleksiyon, sekmeListesi]) =>
    sekmeListesi.map((sekme): Okuma => ({ sekme, koleksiyon, kaynak: 'tablo' })));
}

/** Atama sayısı ve gövdede görünen toplam `collection(db, ` geçişi birlikte döner: iddia bunları karşılaştırır. */
function kancadan(): { okumalar: Okuma[]; atanamayan: string[]; dosyaGecisi: number } {
  const okumalar: Okuma[] = [];
  const atanamayan: string[] = [];
  for (const govde of etkiGovdeleri(KANCA, ts.ScriptKind.TS)) {
    const onek = onekSayisi(govde);
    if (onek === 0) continue;
    const adlar = koleksiyonlar(govde);
    const sek = sekmeler(govde);
    if (adlar.length !== onek || sek.length === 0) { atanamayan.push(govde.split('\n')[0]); continue; }
    for (const s of sek) for (const k of adlar) okumalar.push({ sekme: s, koleksiyon: k, kaynak: 'kanca' });
  }
  const dosyaGecisi = kodSatirlari(KANCA).reduce((t, s) => t + onekSayisi(s.kod), 0);
  return { okumalar, atanamayan, dosyaGecisi };
}

function uygulamadan(): { okumalar: Okuma[]; atanamayan: string[]; etkiSayisi: number; sekmeliOkumaEtkisi: number } {
  const okumalar: Okuma[] = [];
  const atanamayan: string[] = [];
  let etkiSayisi = 0;
  let sekmeliOkumaEtkisi = 0;
  for (const govde of etkiGovdeleri(UYGULAMA, ts.ScriptKind.TSX)) {
    // Sekme adı geçen ve koleksiyon çağıran her etki sayılır (ad dize sabiti olsun olmasın); dize sabitli olanlar kayda girer.
    if (govde.includes('activeTab') && onekSayisi(govde) > 0) sekmeliOkumaEtkisi += 1;
    if (!govde.includes('activeTab') || !govde.includes("collection(db, '")) continue;
    etkiSayisi += 1;
    const adlar = koleksiyonlar(govde);
    const sek = sekmeler(govde);
    if (adlar.length === 0 || sek.length === 0) { atanamayan.push(govde.split('\n')[0]); continue; }
    for (const s of sek) for (const k of adlar) okumalar.push({ sekme: s, koleksiyon: k, kaynak: 'uygulama' });
  }
  return { okumalar, atanamayan, etkiSayisi, sekmeliOkumaEtkisi };
}

const koleksiyonEvreni = (): Set<string> => new Set<string>([
  ...KURALLI_KOLEKSIYONLAR, ...ADMIN_ONLY_COLLECTIONS, ...APPEND_ONLY_COLLECTIONS, ...PUBLIC_WRITE_COLLECTIONS,
  ...SUNUCU_YAZAR_COLLECTIONS, ...TENANT_COLLECTIONS, ...USER_SCOPED_COLLECTIONS, ...SERVER_ONLY_COLLECTIONS,
  ...DELIBERATELY_UNSCOPED_COLLECTIONS, 'olmayan_koleksiyon',
]);
const sekmeEvreni = (): Set<string> => new Set<string>([...TOP_LEVEL_TABS, ...Object.keys(TAB_PERMISSIONS)]);

const satirliMi = (sekme: string): boolean => Object.hasOwn(TAB_PERMISSIONS, sekme);

/** Sekmeyi gören roller: satırlı sekmede tam ∪ salt; satırsız sekmede `STAFF_ROLES`. */
function goren(sekme: string): string[] {
  if (!satirliMi(sekme)) return [...STAFF_ROLES];
  const p = TAB_PERMISSIONS[sekme];
  return [...p.full, ...p.readonly].map(String);
}

function satir(o: Okuma): string {
  const gorenler = goren(o.sekme);
  const okuyamaz = APP_ROLES.filter(r => gorenler.includes(r) && !isAllowed(r, o.koleksiyon, 'read'));
  return `${o.sekme} :: ${o.koleksiyon} :: ${o.kaynak} :: satır=${satirliMi(o.sekme) ? 'var' : 'yok'} :: okuyamaz=${okuyamaz.length ? okuyamaz.join(',') : '-'}`;
}

const ROL = `(?:${APP_ROLES.join('|')})`;
const LISTE = `(?:-|${ROL}(?:,${ROL})*)`;
const DIL_BILGISI = new RegExp(`^[a-z0-9-]+ :: [A-Za-z0-9_]+ :: (?:tablo|kanca|uygulama) :: satır=(?:var|yok) :: okuyamaz=${LISTE}$`);

describe('yetki kaydı: sekme okuma', () => {
  it('kaynak bütünlüğü, evren ve dil bilgisi iddiaları; kayıt bugünkü okumaları taşır', () => {
    const tablo = tablodan();
    const kanca = kancadan();
    const uygulama = uygulamadan();
    expect(tablo).toHaveLength(9);
    expect(kanca.atanamayan, 'kancada sekmeye atanamayan gövde').toEqual([]);
    expect(kanca.dosyaGecisi, 'kanca dosyasındaki `collection(db, ` geçişi').toBe(20);
    expect(kanca.okumalar, 'kancada sekmeye atanan çağrı').toHaveLength(20);
    expect(kanca.okumalar.length, 'kancadaki her çağrı bir sekmeye atanır').toBe(kanca.dosyaGecisi);
    expect(uygulama.atanamayan, 'uygulamada sekmeye bağlanamayan gövde').toEqual([]);
    expect(uygulama.etkiSayisi, 'uygulamada sekmeye bağlı okuma etkisi').toBe(3);
    // Dördüncü etki koleksiyon adını değişkenden alır ve sekmesini tablodan (`LAZY_COLLECTION_TABS`) okur: `tablo` kaynağıyla kayıttadır.
    expect(uygulama.sekmeliOkumaEtkisi, 'uygulamada sekme adı geçen ve koleksiyon çağıran etki').toBe(4);
    expect(uygulama.okumalar, 'uygulamada sekmeye atanan çağrı').toHaveLength(5);

    const okumalar = [...tablo, ...kanca.okumalar, ...uygulama.okumalar]
      .sort((a, b) => kodSirasi(a.sekme, b.sekme) || kodSirasi(a.koleksiyon, b.koleksiyon) || kodSirasi(a.kaynak, b.kaynak));
    const satirlar = [ACIKLAMA, ...okumalar.map(satir)];
    expect(satirlar.slice(1)).toHaveLength(34);
    expect(new Set(satirlar).size, 'satırlar benzersiz').toBe(satirlar.length);
    const koleksiyonlarK3 = koleksiyonEvreni();
    const sekmelerK4 = sekmeEvreni();
    for (const o of okumalar) {
      expect(koleksiyonlarK3.has(o.koleksiyon), `koleksiyon evrende: ${o.koleksiyon}`).toBe(true);
      expect(sekmelerK4.has(o.sekme), `sekme evrende: ${o.sekme}`).toBe(true);
    }
    dilBilgisiniSina(satirlar, ACIKLAMA, DIL_BILGISI);
    kayitDogrula(KAYIT, satirlar);
  });
});
