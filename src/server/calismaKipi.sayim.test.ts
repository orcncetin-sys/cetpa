// @vitest-environment node
/**
 * SAYIM ÇİTİ (şartname G1 deneme yalıtımı § 4): dış dünyaya ulaşabilen modüllerin İÇE AKTARILDIĞI her yer dosya başına
 * listelidir; her satırda ya deneme kipinde o yolu kapatan boğaz ya da neden kapatılmadığı yazar. Listede olmayan yeni bir
 * içe aktarma (statik, dinamik, `require`; takma adlı dâhil) testi kırmızı yapar. Sayım çağrı deseniyle değil sözdizimi
 * ağacıyla yapılır; `import type` ve `import('x').T` tür kullanımları sayılmaz.
 *
 * Ayrıca adla sayılır: kimlik deposuna yazan çağrılar ve `scripts/**` içinde küresel `fetch` çağıran dosyalar (sunucudaki
 * sarmal onları görmez).
 *
 * Yeni bir satır eklemeden önce: yol deneme kipinde dışarıya yazıyor ya da dışarıdan okuyorsa `denemeMi()` ile kapatılır
 * (`calismaKipi.ts`) ve iki yönü de sınanır; gerekçe sonra buraya yazılır.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const KOK = path.resolve(__dirname, '../..');
const SAYILAN = /^(?:(?:node:)?(?:http|https|http2|net|tls|dns|dgram|child_process)(?:\/.*)?|(?:nodemailer|stripe|@google\/genai|@anthropic-ai\/sdk|ws|pg|pg-boss)(?:\/.*)?|firebase-admin(?:\/.*)?)$/;
const KIMLIK_YAZAN: ReadonlySet<string> = new Set([
  'createUser', 'updateUser', 'deleteUser', 'deleteUsers', 'importUsers', 'setCustomUserClaims', 'revokeRefreshTokens',
  'generatePasswordResetLink', 'generateEmailVerificationLink', 'generateSignInWithEmailLink', 'generateVerifyAndChangeEmailLink',
  'createSessionCookie', 'createCustomToken',
]);

interface Bulgu { moduller: string[]; dinamik: string[]; kimlik: string[]; fetch: number }

/** Tür-yalnız içe aktarma: `import type …` ya da bütün adları `type` olan `import { type X }`. */
function yalnizTur(d: ts.ImportDeclaration): boolean {
  const c = d.importClause;
  if (!c) return false;                                    // `import 'x'` yan etki içindir: sayılır
  if (c.isTypeOnly) return true;
  if (c.name || !c.namedBindings || !ts.isNamedImports(c.namedBindings)) return false;
  const adlar = c.namedBindings.elements;
  return adlar.length > 0 && adlar.every(a => a.isTypeOnly);
}

function tara(dosyaAdi: string, kaynak: string): Bulgu {
  const b: Bulgu = { moduller: [], dinamik: [], kimlik: [], fetch: 0 };
  const agac = ts.createSourceFile(dosyaAdi, kaynak, ts.ScriptTarget.Latest, true);
  const modul = (n: ts.Node | undefined): void => {
    if (n && ts.isStringLiteralLike(n) && SAYILAN.test(n.text)) b.moduller.push(n.text.replace(/^node:/, ''));
  };
  const gez = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n)) { if (!yalnizTur(n)) modul(n.moduleSpecifier); }
    else if (ts.isExportDeclaration(n)) { if (!n.isTypeOnly) modul(n.moduleSpecifier); }
    else if (ts.isExternalModuleReference(n)) modul(n.expression);
    else if (ts.isCallExpression(n)) {
      const f = n.expression;
      if (f.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(f) && f.text === 'require')) {
        const arg = n.arguments[0];
        // Adı çalışırken kurulan içe aktarma sayılamaz: ayrıca listelenir (beklenen: hiç).
        if (arg && !ts.isStringLiteralLike(arg)) b.dinamik.push(arg.getText(agac));
        modul(arg);
      }
      const ad = ts.isIdentifier(f) ? f.text
        : ts.isPropertyAccessExpression(f) ? f.name.text
        : ts.isElementAccessExpression(f) && ts.isStringLiteralLike(f.argumentExpression) ? f.argumentExpression.text : '';
      if (KIMLIK_YAZAN.has(ad)) b.kimlik.push(ad);
      if (ad === 'fetch' && (ts.isIdentifier(f) || (ts.isPropertyAccessExpression(f) && f.expression.getText(agac) === 'globalThis'))) b.fetch++;
    }
    ts.forEachChild(n, gez);
  };
  gez(agac);
  b.moduller.sort();
  b.kimlik.sort();
  return b;
}

const altDosyalar = (dizin: string): string[] => fs.readdirSync(path.join(KOK, dizin), { withFileTypes: true })
  .flatMap(g => {
    const yol = `${dizin}/${g.name}`;
    if (g.isDirectory()) return altDosyalar(yol);
    return /\.(ts|tsx|mts|cts|mjs|cjs|js)$/.test(g.name) && !/\.test\./.test(g.name) ? [yol] : [];
  });

// Kapsam: `server.ts`, `src/server/**`, `scripts/**/*.{mjs,ts}` (testler hariç).
const DOSYALAR = ['server.ts', ...altDosyalar('src/server'), ...altDosyalar('scripts').filter(d => /\.(mjs|ts)$/.test(d))];
const BULGULAR = new Map(DOSYALAR.map(d => [d, tara(d, fs.readFileSync(path.join(KOK, d), 'utf8'))]));
const dolu = <T,>(al: (b: Bulgu) => T[]): Record<string, T[]> =>
  Object.fromEntries([...BULGULAR].map(([d, b]) => [d, al(b)] as const).filter(([, l]) => l.length > 0));

const YEREL_DB = 'KAPATILMIYOR (kendi veritabanı)';
const AGSIZ = 'KAPATILMIYOR (ağ açmaz)';
const ARAC = 'KAPATILMIYOR (elle koşulan araç)';

/** Dosya → [modül, kapatan boğaz ya da gerekçe]. Aynı modül iki kez içe aktarılıyorsa iki satır yazılır. */
const IZINLI: Record<string, ReadonlyArray<readonly [string, string]>> = {
  'server.ts': [
    ['@google/genai', 'BOĞAZ A3.7: `resolveGeminiClient` ilk satırda null'],
    ['firebase-admin/app', `${AGSIZ}: yalnız başlatma`],
    ['firebase-admin/auth', 'BOĞAZ A3.6: yazan çağrılar kapalı; belirteç doğrulama bilerek açık (tek istisna)'],
    ['firebase-admin/firestore', 'BOĞAZ A1: yalnız veritabanı adresi yokken yedek; deneme kipinde adres zorunlu'],
    ['pg', YEREL_DB],
    ['pg-boss', YEREL_DB],
    ['stripe', 'BOĞAZ A3.7: `getStripeClient` null verir'],
  ],
  'scripts/backfill-tenant-companyid.ts': [['pg', `${ARAC}: kendi veritabanı`]],
  'scripts/backup-db-offsite.mjs': [
    ['child_process', 'BOĞAZ A3.9: betik girişinde çıkış'],
    ['firebase-admin/app', 'BOĞAZ A3.9: betik girişinde çıkış'],
    ['firebase-admin/storage', 'BOĞAZ A3.9: betik girişinde çıkış'],
  ],
  'scripts/backup-db.mjs': [['pg', `${ARAC}: kendi veritabanı`]],
  'scripts/backup-firestore.mjs': [
    ['firebase-admin/app', `${ARAC}: ortak depoyu OKUR`],
    ['firebase-admin/firestore', `${ARAC}: ortak depoyu OKUR`],
  ],
  'scripts/backup-setup.mjs': [
    ['child_process', 'BOĞAZ A3.9: betik girişinde çıkış'],
    ['pg', 'BOĞAZ A3.9: betik girişinde çıkış'],
  ],
  'scripts/backup-tenants.mjs': [
    ['child_process', 'BOĞAZ A3.9: betik girişinde çıkış'],
    ['pg', 'BOĞAZ A3.9: betik girişinde çıkış'],
  ],
  'scripts/import-firestore-to-pg.mjs': [
    ['firebase-admin/app', `${ARAC}: ortak depoyu OKUR`],
    ['firebase-admin/firestore', `${ARAC}: ortak depoyu OKUR`],
    ['pg', `${ARAC}: kendi veritabanı`],
  ],
  'scripts/lead-birlestir.ts': [['pg', `${ARAC}: kendi veritabanı`]],
  'scripts/migrate-customers-to-leads.mjs': [
    ['firebase-admin/app', `${ARAC}: ortak depoya YAZAR`],
    ['firebase-admin/firestore', `${ARAC}: ortak depoya YAZAR`],
  ],
  'scripts/mikro-bolme-karsilastir.mjs': [['child_process', 'KAPATILMIYOR (yalnız yerel): sürüm geçmişinden dosya okur']],
  'scripts/restore-drill.mjs': [
    ['child_process', `${ARAC}: geri yükleme tatbikatı`],
    ['pg', `${ARAC}: kendi veritabanı`],
  ],
  'src/server/guvenliDisIstek.ts': [
    ['dns', 'BOĞAZ A3.5: `guvenliIstek` ilk adımda `kip`'],
    ['http', 'BOĞAZ A3.5: `guvenliIstek` ilk adımda `kip`'],
    ['https', 'BOĞAZ A3.5: `guvenliIstek` ilk adımda `kip`'],
    ['net', 'BOĞAZ A3.5: `guvenliIstek` ilk adımda `kip`'],
  ],
  'src/server/istemciIp.ts': [['net', `${AGSIZ}: yalnız adres biçimi denetimi`]],
  'src/server/opsWatchdog.ts': [
    ['pg', 'BOĞAZ A3.8: bekçi deneme kipinde koşmaz'],
    ['tls', 'BOĞAZ A3.8: bekçi deneme kipinde koşmaz'],
  ],
  'src/server/pgShim.ts': [
    ['firebase-admin/firestore', `${AGSIZ}: yalnız alan değeri işaretleri`],
    ['pg', YEREL_DB],
  ],
  'src/server/routes/aiRoutes.ts': [['@google/genai', 'BOĞAZ A3.7: istemci `resolveGeminiClient` üzerinden gelir']],
  'src/server/routes/ticaretAjaniRoutes.ts': [
    ['@anthropic-ai/sdk', 'BOĞAZ A3.7: `istemci()` null'],
    ['@anthropic-ai/sdk/helpers/zod', `${AGSIZ}: yalnız şema yardımcısı`],
    ['@google/genai', 'BOĞAZ A3.7: istemci `resolveGeminiClient` üzerinden gelir'],
  ],
  'src/server/smtpPosta.ts': [
    ['net', 'BOĞAZ A3.3: `kipOku` kapalı'],
    ['nodemailer', 'BOĞAZ A3.3: `kipOku` kapalı'],
  ],
};

/** Kimlik deposuna yazan çağrılar, adla. */
const KIMLIK_IZINLI: Record<string, string[]> = {
  // Tanım satırı (çıkışta iptal) ve `authYonetimi` ikinci katı: ikisi de kipi çağrı anında okur (A3.6).
  'server.ts': ['createUser', 'deleteUser', 'generatePasswordResetLink', 'revokeRefreshTokens'],
  // Uçlar `authYonetimi` üzerinden çağırır; birinci kat 503 ile öncesinde döner (A3.6).
  'src/server/routes/epostaRoutes.ts': ['createUser', 'deleteUser', 'generatePasswordResetLink'],
};

/** `scripts/**` içinde küresel `fetch` çağıranlar (dosya → çağrı sayısı). */
const FETCH_IZINLI: Record<string, number> = {
  // Elle koşulan araç: uygulamanın kendi yayın ucunu (ortamdaki adres) çağırır.
  'scripts/lead-birlestir.ts': 1,
};

describe('SAYIM ÇİTİ — dış dünyaya ulaşabilen içe aktarmalar', () => {
  it('kapsam boş değil (üç kök de taranır)', () => {
    expect(DOSYALAR).toContain('server.ts');
    expect(DOSYALAR.filter(d => d.startsWith('src/server/')).length).toBeGreaterThan(40);
    expect(DOSYALAR.filter(d => d.startsWith('scripts/')).length).toBeGreaterThan(8);
  });

  it('dosya başına içe aktarma listesi TAM olarak izin listesi', () => {
    expect(dolu(b => b.moduller)).toEqual(Object.fromEntries(
      Object.entries(IZINLI).map(([d, satirlar]) => [d, satirlar.map(s => s[0]).sort()]),
    ));
  });

  it('her satırda kapatan boğaz ya da gerekçe sınıfı yazılı', () => {
    for (const [dosya, satirlar] of Object.entries(IZINLI)) {
      for (const [ad, gerekce] of satirlar) {
        expect(gerekce, `${dosya} → ${ad}`).toMatch(/^(BOĞAZ A(1|3\.\d): |KAPATILMIYOR \((kendi veritabanı|ağ açmaz|yalnız yerel|elle koşulan araç)\))/);
      }
    }
  });

  it('adı çalışırken kurulan `import()` / `require()` yok', () => {
    expect(dolu(b => b.dinamik)).toEqual({});
  });

  it('kimlik deposuna yazan çağrılar adla sayılır', () => {
    expect(dolu(b => b.kimlik)).toEqual(KIMLIK_IZINLI);
  });

  it('`scripts/**` içinde küresel `fetch` çağıran dosyalar adla sayılır', () => {
    const sayim = Object.fromEntries([...BULGULAR].filter(([d, b]) => d.startsWith('scripts/') && b.fetch > 0).map(([d, b]) => [d, b.fetch]));
    expect(sayim).toEqual(FETCH_IZINLI);
  });
});

describe('SAYIM ÇİTİ — tarayıcının kendisi', () => {
  it.each<[string, string, string[]]>([
    ['statik, takma adlı', "import { request as r } from 'node:http';", ['http']],
    ['ad alanı', "import * as s from 'https';", ['https']],
    ['yan etki', "import 'ws';", ['ws']],
    ['yeniden dışa aktarma', "export * from 'node:dgram';", ['dgram']],
    ['dinamik', "const h = await import('node:http2');", ['http2']],
    ['require', "const c = require('child_process');", ['child_process']],
    ['import =', "import t = require('tls');", ['tls']],
    ['alt yol', "import { lookup } from 'node:dns/promises';\nimport { getAuth } from 'firebase-admin/auth';", ['dns/promises', 'firebase-admin/auth']],
    ['değer + tür adı birlikte', "import { Type, type GoogleGenAI } from '@google/genai';", ['@google/genai']],
    ['`import type`', "import type Stripe from 'stripe';", []],
    ['bütün adlar `type`', "import { type Pool } from 'pg';", []],
    ['tür kullanımı', "let c: import('pg').PoolClient;", []],
    ['yorum ve dizge', "// import 'pg'\nconst s = \"require('ws')\";", []],
    ['listede olmayan modül', "import fs from 'node:fs'; import x from 'pg-connection-string';", []],
  ])('%s', (_ad, kaynak, beklenen) => {
    expect(tara('ornek.ts', kaynak).moduller).toEqual(beklenen);
  });

  it('kimlik yazımı, küresel `fetch` ve değişken adlı içe aktarma yakalanır', () => {
    const b = tara('ornek.ts', "getAuth().updateUser(u, {}); a['deleteUsers']([]); await fetch(x); globalThis.fetch(x); o.fetch(x); await import(ad);");
    expect([b.kimlik, b.fetch, b.dinamik]).toEqual([['deleteUsers', 'updateUser'], 2, ['ad']]);
  });
});
