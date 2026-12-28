// @vitest-environment node
/**
 * DEĞİŞMEZ — dış istek göndericisinin bağlanışı, TypeScript sözdizimi ağacından (satır deseni çok satırlı çağrıyı göremez):
 *  - adresini kullanıcının / ayarın belirlediği dört yer `guvenliIstek` çağırır;
 *  - üretim kodu `guvenliIstek`'i yalnız adıyla içe aktarır ve TAM 2 argümanla doğrudan çağırır (üçüncü argüman yalnız test içindir).
 * Davranış: disIstekBaglama.zincir.test.ts.
 */
import { describe, it, expect } from 'vitest';
import ts from 'typescript';
import { join } from 'node:path';
import { SRC_KOK, kaynakDosyalari, gorece, oku } from '../test/kaynakTarama';

const SERVER = join(SRC_KOK, '..', 'server.ts');
const ERP = join(SRC_KOK, 'server', 'routes', 'erpRoutes.ts');
const MODUL = join(SRC_KOK, 'server', 'guvenliDisIstek.ts');

const agac = (ad: string, metin: string): ts.SourceFile =>
  ts.createSourceFile(ad, metin, ts.ScriptTarget.Latest, true, ad.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
function dugumler(kok: ts.Node): ts.Node[] {
  const hepsi: ts.Node[] = [];
  const gez = (d: ts.Node): void => { hepsi.push(d); ts.forEachChild(d, gez); };
  gez(kok);
  return hepsi;
}

/** Kurala uymayan kullanımlar ve doğru çağrı sayısı. */
function kullanimlar(ad: string, metin: string): { suclu: string[]; cagri: number } {
  const suclu: string[] = [];
  let cagri = 0;
  for (const d of dugumler(agac(ad, metin))) {
    if ((ts.isImportDeclaration(d) || ts.isExportDeclaration(d)) && d.moduleSpecifier && ts.isStringLiteral(d.moduleSpecifier) && d.moduleSpecifier.text.includes('guvenliDisIstek')) {
      const adli = ts.isImportDeclaration(d) && !!d.importClause && !d.importClause.name && !!d.importClause.namedBindings && ts.isNamedImports(d.importClause.namedBindings);
      if (!adli) suclu.push('modül yalnız adlı içe aktarılır');
    }
    if (ts.isCallExpression(d) && d.expression.kind === ts.SyntaxKind.ImportKeyword && d.arguments[0]?.getText().includes('guvenliDisIstek')) suclu.push('dinamik içe aktarma');
    if (ts.isStringLiteralLike(d) && d.text === 'guvenliIstek') suclu.push('adıyla erişim');
    if (!ts.isIdentifier(d) || d.text !== 'guvenliIstek') continue;
    const ust = d.parent;
    if (ts.isImportSpecifier(ust)) { if (ust.propertyName) suclu.push('takma ad'); continue; }
    if (ts.isCallExpression(ust) && ust.expression === d) {
      if (ust.arguments.length !== 2 || ust.arguments.some(ts.isSpreadElement)) suclu.push(`argüman sayısı / yayma (${ust.arguments.length})`);
      else cagri++;
      continue;
    }
    suclu.push('doğrudan çağrı değil');
  }
  return { suclu, cagri };
}

describe('`guvenliIstek` üretim kodunda yalnız iki argümanla doğrudan çağrılır', () => {
  it('çit ihlalleri görüyor (kâhin)', () => {
    const ithal = "import { guvenliIstek } from './guvenliDisIstek.js';\n";
    expect(kullanimlar('a.ts', `${ithal}guvenliIstek(u, s);`)).toEqual({ suclu: [], cagri: 1 });
    for (const kotu of [
      `${ithal}guvenliIstek(\n  u,\n  s,\n  { istek },\n);`,
      `${ithal}guvenliIstek(...a);`,
      `${ithal}guvenliIstek(u, ...a);`,
      `${ithal}const g = guvenliIstek;`,
      "import { guvenliIstek as g } from './guvenliDisIstek.js';",
      "import * as d from './guvenliDisIstek.js';",
      "export * from './guvenliDisIstek.js';",
      "await import('./guvenliDisIstek.js');",
    ]) expect(kullanimlar('a.ts', kotu).suclu, kotu).not.toEqual([]);
  });

  it('server.ts ve src/**: ihlal yok; dört çağrı', () => {
    const suclu: string[] = [];
    const cagrilar: Record<string, number> = {};
    for (const yol of [SERVER, ...kaynakDosyalari(SRC_KOK)].filter(y => y !== MODUL)) {
      const r = kullanimlar(yol, oku(yol));
      suclu.push(...r.suclu.map(s => `${gorece(yol)}: ${s}`));
      if (r.cagri) cagrilar[gorece(yol)] = r.cagri;
    }
    expect(suclu).toEqual([]);
    expect(cagrilar).toEqual({ 'server.ts': 3, 'src/server/routes/erpRoutes.ts': 1 });
  });
});

// ── Bağlanan bloklar ────────────────────────────────────────────────────────────────────────────────────────────────────────
/** `kok` altındaki çağrıların çağrılan metni (yorumlar sayılmaz). */
const cagrilanlar = (kok: ts.Node): string[] => dugumler(kok).filter(ts.isCallExpression).map(c => c.expression.getText());
const gonderir = (kok: ts.Node) => ({
  guvenli: cagrilanlar(kok).includes('guvenliIstek'),
  fetch: cagrilanlar(kok).some(c => /(^|\.)fetch$/.test(c)),
});
function tek<T>(dizi: T[], ne: string): T {
  expect(dizi, `${ne} tam bir kez bulunmalı`).toHaveLength(1);
  return dizi[0];
}
const islev = (kok: ts.Node, ad: string) => tek(dugumler(kok).filter((d): d is ts.FunctionDeclaration => ts.isFunctionDeclaration(d) && d.name?.text === ad), ad);
const rota = (kok: ts.Node, yontem: string, yol: string) => tek(dugumler(kok).filter((d): d is ts.CallExpression =>
  ts.isCallExpression(d) && d.expression.getText() === `app.${yontem}` && !!d.arguments[0] && ts.isStringLiteral(d.arguments[0]) && d.arguments[0].text === yol), yol);
const kosul = (kok: ts.Node, ad: string) => tek(dugumler(kok).filter((d): d is ts.IfStatement => ts.isIfStatement(d) && d.expression.getText() === ad && !!d.elseStatement), `if (${ad}) … else`);

describe('dört bağlanan yer', () => {
  const server = () => agac(SERVER, oku(SERVER));
  const erp = () => agac(ERP, oku(ERP));

  it('webhook sınama ucu: gönderici; `fetch` yok; yanıtta ham ileti yok', () => {
    const blok = rota(server(), 'post', '/api/webhooks/test');
    expect(gonderir(blok)).toEqual({ guvenli: true, fetch: false });
    expect(dugumler(blok).filter(d => ts.isPropertyAccessExpression(d) && d.name.text === 'message')).toEqual([]);
  });

  it('giden webhook: gönderici; `fetch` yok', () => {
    expect(gonderir(islev(server(), 'processOutboundWebhook'))).toEqual({ guvenli: true, fetch: false });
  });

  it('SAP Login: ortam kimliği `fetch`, ayar kimliği gönderici; gönderici hatası yakalanmaz', () => {
    const blok = islev(server(), 'getSAPSession');
    const k = kosul(blok, 'ortamdan');
    expect(gonderir(k.thenStatement)).toEqual({ guvenli: false, fetch: true });
    expect(gonderir(k.elseStatement as ts.Statement)).toEqual({ guvenli: true, fetch: false });
    expect(dugumler(blok).filter(ts.isTryStatement)).toEqual([]);
    expect(cagrilanlar(blok).filter(c => c.endsWith('.catch'))).toEqual([]);
  });

  it('SAP CompanyInfo: ortam kimliği `fetch`, ayar kimliği gönderici', () => {
    const k = kosul(rota(erp(), 'get', '/api/sap/status'), 'hasEnvCreds');
    expect(gonderir(k.thenStatement)).toEqual({ guvenli: false, fetch: true });
    expect(gonderir(k.elseStatement as ts.Statement)).toEqual({ guvenli: true, fetch: false });
  });
});

describe('gönderici modülü ortam okumaz', () => {
  it('metninde `process.env` geçmez', () => {
    expect(oku(MODUL)).not.toContain('process.env');
  });
});
