// @vitest-environment node
/**
 * scripts/mikro-bolme-karsilastir.mjs — taşıma karşılaştırması (YY-2.3 K4). Betik GERÇEKTEN koşturulur (`node`); sahte küçük
 * dosyalarla: aynı / tek karakter değişmiş / fazladan satır / eksik satır / izinli ek satırlar; gerçek ağaçta «bölünme yok» = 0.
 * Yalnız geçici klasörde dosya yazar; git'e, ağa ya da depodaki üretim dosyalarına yazmaz.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, symlinkSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { IMZA } from '../../scripts/mikro-bolme-karsilastir.mjs';

const KOK = join(__dirname, '..', '..');
const BETIK = join(KOK, 'scripts', 'mikro-bolme-karsilastir.mjs');

const ESKI = [
  "import { a } from './a.js';",
  'import {',
  '  b,',
  "} from './b.js';",
  '',
  'type T = number;',
  '',
  'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
  '  const x = 1;',
  "  app.get('/a', (req, res) => {",
  '    res.json(x);',
  '  });',
  "  app.get('/b', (req, res) => {",
  '    res.json(2);',
  '  });',
  '}',
  '',
].join('\n');

const GIRIS_BOLUNMUS = [
  "import { a } from './a.js';",
  "import { bRoutes } from './mikro/b.js';",
  '',
  'type T = number;',
  '',
  'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
  '  const x = 1;',
  "  app.get('/a', (req, res) => {",
  '    res.json(x);',
  '  });',
  '  bRoutes(app, C);',
  '}',
  '',
].join('\n');

const ALT_BOLUNMUS = [
  "import type { Express } from 'express';",
  'export function bRoutes(app: Express, C: MikroRouteCtx): void {',
  "  app.get('/b', (req, res) => {",
  '    res.json(2);',
  '  });',
  '}',
  '',
].join('\n');

const gecici: string[] = [];
afterEach(() => { for (const d of gecici.splice(0)) rmSync(d, { recursive: true, force: true }); });

interface Kosu { kod: number | null; cikti: string }

/** `eski`, yeni giriş noktası ve (varsa) alt dosyalar geçici klasörde kurulur; betik o klasörde koşar (göreli adlar kısa kalır). */
function kos(eski: string, giris: string, altlar: Record<string, string> = {}): Kosu {
  const dizin = mkdtempSync(join(tmpdir(), 'mikro-bolme-'));
  gecici.push(dizin);
  writeFileSync(join(dizin, 'eski.ts'), eski);
  writeFileSync(join(dizin, 'giris.ts'), giris);
  mkdirSync(join(dizin, 'mikro'));
  for (const [ad, metin] of Object.entries(altlar)) writeFileSync(join(dizin, 'mikro', ad), metin);
  return calistir(dizin, ['--eski-dosya', 'eski.ts', '--giris', 'giris.ts', '--dizin', 'mikro']);
}

function calistir(cwd: string, arg: string[]): Kosu {
  const r = spawnSync('node', [BETIK, ...arg], { cwd, encoding: 'utf8' });
  return { kod: r.status, cikti: `${r.stdout}${r.stderr}` };
}

describe('mikro-bolme-karsilastir.mjs', () => {
  it('bölünme yok (eski = yeni): 0, fazla satır yok', () => {
    const k = kos(ESKI, ESKI);
    expect(k.kod, k.cikti).toBe(0);
    expect(k.cikti).toContain('SONUÇ: TEMİZ');
    expect(k.cikti).toContain('İzinli ek satırlar: yok');
  });

  it('doğru bölünme: giriş noktası + alt dosya = eski; yalnız izinli ek satırlar (imza, kapanış, devretme) → 0', () => {
    const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS });
    expect(k.kod, k.cikti).toBe(0);
    expect(k.cikti).toMatch(/imza=1/);
    expect(k.cikti).toMatch(/kapanis=1/);
    expect(k.cikti).toMatch(/devretme=1/);
  });

  it('izinli ek satırlar: baştaki yapı bozumu (tek ve çok satırlı), dönüş nesnesi (tek ve çok satırlı), export öneki → 0', () => {
    // Fikstür gerçekçi: yapı bozumuyla alınan ve dönüş nesnesiyle verilen her ad eski gövdede BİLDİRİLMİŞ bir addır ve
    // onu bildiren ifade veren dosyadadır (ad kuralları); beklentiler aynıdır.
    const eski = [
      "import { a } from './a.js';", '', 'export type T = number;', '',
      'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
      '  const yardimci1 = 1;', '  const yardimci2 = 2;', '  const yardimci3 = 3;', '  const yardimci4 = 4;',
      '  function saglanan1() {', '    return yardimci1 + yardimci2;', '  }',
      '  function saglanan3() {', '    return yardimci3 + yardimci4;', '  }',
      "  app.get('/b', (req, res) => {", '    res.json(saglanan1() + saglanan3());', '  });', '}', '',
    ].join('\n');
    const giris = [
      "import { ortakKur } from './mikro/a-ortak.js';", "import { bRoutes } from './mikro/b.js';", '', 'type T = number;', '',
      'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {', '  const ortak = ortakKur(C);', '  const b = bRoutes(app, C, ortak);', '}', '',
    ].join('\n');
    const ortak = [
      "import type { MikroRouteCtx } from '../giris.js';", 'export function ortakKur(C: MikroRouteCtx) {',
      '  const yardimci1 = 1;', '  const yardimci2 = 2;', '  const yardimci3 = 3;', '  const yardimci4 = 4;',
      '  return {', '    yardimci1,', '    yardimci2,', '    yardimci3,', '    yardimci4,', '  };', '}', '',
    ].join('\n');
    const alt = [
      "import type { Express } from 'express';", "import type { ortakKur } from './a-ortak.js';",
      'export function bRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>) {',
      '  const { yardimci1, yardimci2 } = ortak;',
      '  const {', '    yardimci3,', '    yardimci4,', '  } = ortak;',
      '  function saglanan1() {', '    return yardimci1 + yardimci2;', '  }',
      '  function saglanan3() {', '    return yardimci3 + yardimci4;', '  }',
      "  app.get('/b', (req, res) => {", '    res.json(saglanan1() + saglanan3());', '  });',
      '  return { saglanan1, saglanan3 };', '}', '',
    ].join('\n');
    const k = kos(eski, giris, { 'a-ortak.ts': ortak, 'b.ts': alt });
    expect(k.kod, k.cikti).toBe(0);
    expect(k.cikti).toMatch(/yapiBozumu=\d+/);
    expect(k.cikti).toMatch(/donus=\d+/);
  });

  it('tek karakter değişmiş satır: 1 ve fark okunur (hem eksik eski satır hem fazla yeni satır)', () => {
    const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('res.json(2);', 'res.json(3);') });
    expect(k.kod).toBe(1);
    expect(k.cikti).toContain('SONUÇ: FARK VAR');
    expect(k.cikti).toMatch(/- eski:14\s+ {4}res\.json\(2\);/);
    expect(k.cikti).toMatch(/\+ mikro\/b\.ts:\d+\s+ {4}res\.json\(3\);/);
  });

  it('girintisi bozulmuş satır da fark sayılır (girinti birebir)', () => {
    const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('    res.json(2);', '  res.json(2);') });
    expect(k.kod).toBe(1);
    expect(k.cikti).toContain('SONUÇ: FARK VAR');
  });

  it('fazladan satır: 1 ve satır dosya:numara ile gösterilir', () => {
    const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace("  app.get('/b'", "  console.log('ek');\n  app.get('/b'") });
    expect(k.kod).toBe(1);
    expect(k.cikti).toMatch(/\+ mikro\/b\.ts:3\s+ {2}console\.log\('ek'\);\s+\[izinli ek satır türlerinden değil\]/);
  });

  it('eksik satır (taşınırken düşmüş): 1 ve eski satır numarasıyla gösterilir', () => {
    const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('    res.json(2);\n', '') });
    expect(k.kod).toBe(1);
    expect(k.cikti).toContain('EKSİK (eskide var, yenide yok): 1');
    expect(k.cikti).toMatch(/- eski:14\s+ {4}res\.json\(2\);/);
  });

  it('izinli türün sınırı: alt dosya başına birden fazla imza / dönüş nesnesi ek satır sayılmaz', () => {
    const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': `${ALT_BOLUNMUS}export function ikinci(app: Express, C: MikroRouteCtx): void {\n}\n` });
    expect(k.kod).toBe(1);
    expect(k.cikti).toContain('sınırı aşıldı');
  });

  it('kullanım hatası ve okunamayan eski dosya: 2', () => {
    const dizin = mkdtempSync(join(tmpdir(), 'mikro-bolme-'));
    gecici.push(dizin);
    expect(calistir(dizin, []).kod).toBe(2);
    expect(calistir(dizin, ['--eski-dosya', 'yok.ts']).kod).toBe(2);
    expect(calistir(dizin, ['--bilinmeyen', 'x']).kod).toBe(2);
  });

  it('GERÇEK ağaç: giriş noktası kendisiyle, alt klasörsüz karşılaştırılınca 0 (alt dosyalar bilerek taranmaz: taban karşılaştırması CI\'da koşmaz)', () => {
    const r = spawnSync('node', [BETIK, '--eski-dosya', 'src/server/routes/mikroRoutes.ts', '--dizin', join(tmpdir(), 'mikro-bolme-olmayan-klasor')], { cwd: KOK, encoding: 'utf8' });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toContain('SONUÇ: TEMİZ');
    expect(r.stdout).toContain('İzinli ek satırlar: yok');
  });

  it('--eski-ref: eski dosya geçici bir git deposunun başvurusundan okunur (bölünme yok → 0; çalışma dosyası değişince → 1)', () => {
    const dizin = mkdtempSync(join(tmpdir(), 'mikro-bolme-git-'));
    gecici.push(dizin);
    const git = (...a: string[]) => spawnSync('git', ['-c', 'user.name=deneme', '-c', 'user.email=deneme@example.invalid', '-c', 'commit.gpgsign=false', ...a], { cwd: dizin, encoding: 'utf8' });
    const yol = join(dizin, 'src', 'server', 'routes');
    mkdirSync(yol, { recursive: true });
    writeFileSync(join(yol, 'mikroRoutes.ts'), ESKI);
    expect(git('init', '-q').status).toBe(0);
    expect(git('add', '.').status).toBe(0);
    expect(git('commit', '-q', '-m', 'deneme').status).toBe(0);
    const temiz = calistir(dizin, ['--eski-ref', 'HEAD']);
    expect(temiz.kod, temiz.cikti).toBe(0);
    writeFileSync(join(yol, 'mikroRoutes.ts'), ESKI.replace('res.json(2);', 'res.json(9);'));
    const fark = calistir(dizin, ['--eski-ref', 'HEAD']);
    expect(fark.kod, fark.cikti).toBe(1);
    expect(calistir(dizin, ['--eski-ref', 'yok-boyle-bir-ref']).kod).toBe(2);
  });
  describe('konum, sayı ve sıra sınırı (A0 inceleme düzeltmesi)', () => {
    const govdeyeEkle = (ek: string) => ALT_BOLUNMUS.replace('    res.json(2);', `${ek}\n    res.json(2);`);

    it('(a) gövde ortasında yapı bozumu görünümlü satır: fark', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': govdeyeEkle('  const { mikroPost } = ortak;') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ mikro\/b\.ts:4\s+ {2}const \{ mikroPost \} = ortak;\s+\[izinli yapiBozumu sınırı aşıldı ya da yeri uygun değil/);
    });

    it('(b) gövde ortasında dönüş nesnesi görünümlü satır: fark', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': govdeyeEkle('  return { ok: true };') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ mikro\/b\.ts:4\s+ {2}return \{ ok: true \};\s+\[izinli donus/);
    });

    it('(c) alt dosyada devretme görünümlü çağrı: fark (devretme yalnız giriş noktasında)', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': govdeyeEkle('  yardimci(app, C);') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ mikro\/b\.ts:4\s+ {2}yardimci\(app, C\);\s+\[izinli devretme/);
    });

    it('devretme giriş noktasında ama mikroRoutes() gövdesinin dışında: fark', () => {
      const giris = `${GIRIS_BOLUNMUS}cSonra(app, C);\n`;
      const k = kos(ESKI, giris, { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ giris\.ts:\d+\s+cSonra\(app, C\);/);
    });

    it('(d) ardışık iki ifadenin yer değiştirmesi: sıra farkı ve bozulan satır yazılır', () => {
      const eski = ESKI.replace("  app.get('/b'", "  app.get('/c', (req, res) => {\n    res.json(3);\n  });\n  app.get('/b'");
      const giris = GIRIS_BOLUNMUS;
      const dogru = [
        "import type { Express } from 'express';",
        'export function bRoutes(app: Express, C: MikroRouteCtx): void {',
        "  app.get('/c', (req, res) => {", '    res.json(3);', '  });',
        "  app.get('/b', (req, res) => {", '    res.json(2);', '  });',
        '}', '',
      ];
      const ok = kos(eski.replace(/(  app\.get\('\/c'[\s\S]*?\n  \}\);\n)(  app\.get\('\/b'[\s\S]*?\n  \}\);\n)/, '$1$2'), giris, { 'b.ts': dogru.join('\n') });
      expect(ok.kod, ok.cikti).toBe(0);
      const ters = [dogru[0], dogru[1], dogru[5], dogru[6], dogru[7], dogru[2], dogru[3], dogru[4], dogru[8], ''];
      const k = kos(eski, giris, { 'b.ts': ters.join('\n') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/SIRA/);
      expect(k.cikti).toMatch(/~ mikro\/b\.ts:6\s+ {2}app\.get\('\/c', \(req, res\) => \{\s+\[sıra bozulmuş/);
    });

    it('(e) aynı izinli tür bir dosyada birden çok kez: iki imza, iki dönüş nesnesi, iki yapı bozumu bloğu (ikincisi araya kod girince)', () => {
      const ikiImza = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': `${ALT_BOLUNMUS}export function ikinci(app: Express, C: MikroRouteCtx): void {\n}\n` });
      expect(ikiImza.kod, ikiImza.cikti).toBe(1);
      expect(ikiImza.cikti).toContain('izinli imza sınırı aşıldı');
      const ikiDonus = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('\n}\n', '\n  return { a };\n  return { b };\n}\n') });
      expect(ikiDonus.kod, ikiDonus.cikti).toBe(1);
      expect(ikiDonus.cikti).toContain('izinli donus sınırı aşıldı');
      const araya = ALT_BOLUNMUS.replace("  app.get('/b'", "  const { p } = ortak;\n  app.get('/b'");
      const arayaKod = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': araya.replace('(app: Express, C: MikroRouteCtx): void {\n', '(app: Express, C: MikroRouteCtx): void {\n  const { q } = ortak;\n  ara();\n') });
      expect(arayaKod.kod, arayaKod.cikti).toBe(1);
      expect(arayaKod.cikti).toMatch(/\+ mikro\/b\.ts:\d+\s+ {2}const \{ p \} = ortak;/);
    });
  });

  describe('aralık sınırında sıra ve devretme sınırı', () => {
    // Taşınan aralığın SON iki satırı yer değiştirirse (`  });` ile `  son();`) dosya başına sıra eşlemesi bunu göremez:
    // kapanış satırı eski dosyanın daha sonraki eşiyle eşlenir. Tam yürüyüş her eski satırı tam bir yeni satırla eşler.
    const eskiUc = ESKI.replace("  app.get('/b', (req, res) => {\n    res.json(2);\n  });\n",
      "  app.get('/b', (req, res) => {\n    res.json(2);\n  });\n  son();\n  app.get('/c', (req, res) => {\n    res.json(3);\n  });\n");
    const girisUc = GIRIS_BOLUNMUS.replace('  bRoutes(app, C);\n', "  bRoutes(app, C);\n  app.get('/c', (req, res) => {\n    res.json(3);\n  });\n");
    const altUc = (govde: string[]) => ["import type { Express } from 'express';", 'export function bRoutes(app: Express, C: MikroRouteCtx): void {', ...govde, '}', ''].join('\n');

    it('aralığın son iki satırı yer değiştirince fark (aynı metinli kapanış satırı başka yerdeki eşiyle eşlenemez)', () => {
      const dogru = kos(eskiUc, girisUc, { 'b.ts': altUc(["  app.get('/b', (req, res) => {", '    res.json(2);', '  });', '  son();']) });
      expect(dogru.kod, dogru.cikti).toBe(0);
      const k = kos(eskiUc, girisUc, { 'b.ts': altUc(["  app.get('/b', (req, res) => {", '    res.json(2);', '  son();', '  });']) });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/SIRA/);
      expect(k.cikti).toMatch(/~ eski\.ts:\d+\s+ {2}\}\);\s+\[iç içe geçme bozuk/);
    });

    it('devretme yalnız alt klasörden içe aktarılan kaydediciye yapılabilir', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);\n', '  bRoutes(app, C);\n  baska(app, C);\n'), { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ giris\.ts:\d+\s+ {2}baska\(app, C\);\s+\[izinli devretme/);
    });

    it('devretme mikroRoutes() gövdesinin en üst düzeyinde olmalı (bir işleyicinin içinde değil)', () => {
      const giris = GIRIS_BOLUNMUS.replace('  bRoutes(app, C);\n', '').replace('    res.json(x);\n', '    res.json(x);\n    bRoutes(app, C);\n');
      const k = kos(ESKI, giris, { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ giris\.ts:\d+\s+ {4}bRoutes\(app, C\);/);
    });

    it('aynı kaydedici iki kez devredilemez', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);\n', '  bRoutes(app, C);\n  bRoutes(app, C);\n'), { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ giris\.ts:\d+\s+ {2}bRoutes\(app, C\);\s+\[izinli devretme/);
    });
  });

  describe('gerçek dosyanın biçimi ve ek satırların içeriği', () => {
    const IMZA_B = 'export function bRoutes(app: Express, C: MikroRouteCtx): void {';

    it('giriş noktasında girintisi bozuk (sütun 0) bölge varken ondan SONRAKİ devretme de izinlidir', () => {
      const eski = ['export function mikroRoutes(app: Express, C: MikroRouteCtx): void {', '  const x = 1;', 'async function bozuk() {', '  return x;', '}',
        "  app.get('/b', (req, res) => {", '    res.json(2);', '  });', '}', ''].join('\n');
      const giris = ["import { bRoutes } from './mikro/b.js';", 'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {', '  const x = 1;',
        'async function bozuk() {', '  return x;', '}', '  bRoutes(app, C);', '}', ''].join('\n');
      const k = kos(eski, giris, { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(0);
      expect(k.cikti).toMatch(/devretme=1/);
    });

    it('ortak kurucu `(C: MikroRouteCtx)` imzalıdır; sağlayıcının dönüş nesnesi tüketiciye bağımsız değişkenle verilir → 0', () => {
      const eski = ["import { a } from './a.js';", '', 'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
        '  const yardimci = () => a(C);', '  function saglanan() {', '    return yardimci();', '  }',
        "  app.get('/b', (req, res) => {", '    res.json(saglanan());', '  });',
        "  app.get('/c', (req, res) => {", '    res.json(saglanan() + yardimci());', '  });', '}', ''].join('\n');
      const giris = ["import { ortakKur } from './mikro/ortak.js';", "import { bRoutes } from './mikro/b.js';", "import { cRoutes } from './mikro/c.js';", '',
        'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {', '  const ortak = ortakKur(C);', '  const b = bRoutes(app, C, ortak);',
        '  cRoutes(app, C, ortak, b);', '}', ''].join('\n');
      const ortak = ["import { a } from '../a.js';", "import type { MikroRouteCtx } from '../giris.js';", '', 'export function ortakKur(C: MikroRouteCtx) {',
        '  const yardimci = () => a(C);', '  return {', '    yardimci,', '  };', '}', ''].join('\n');
      const b = ["import type { Express } from 'express';", "import type { MikroRouteCtx } from '../giris.js';", "import type { ortakKur } from './ortak.js';", '',
        'export function bRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>) {', '  const { yardimci } = ortak;',
        '  function saglanan() {', '    return yardimci();', '  }', "  app.get('/b', (req, res) => {", '    res.json(saglanan());', '  });',
        '  return { saglanan };', '}', ''].join('\n');
      const c = ["import type { Express } from 'express';", "import type { MikroRouteCtx } from '../giris.js';", "import type { ortakKur } from './ortak.js';",
        "import type { bRoutes } from './b.js';", '',
        'export function cRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>, b: ReturnType<typeof bRoutes>): void {',
        '  const { yardimci } = ortak;', '  const { saglanan } = b;', "  app.get('/c', (req, res) => {", '    res.json(saglanan() + yardimci());', '  });', '}', ''].join('\n');
      const k = kos(eski, giris, { 'ortak.ts': ortak, 'b.ts': b, 'c.ts': c });
      expect(k.kod, k.cikti).toBe(0);
      expect(k.cikti).toMatch(/imza=3/);
      expect(k.cikti).toMatch(/devretme=3/);
    });

    it('dönüş nesnesi ve yapı bozumu yalnız yalın adlardan oluşur (çağrı, varsayılan değer, yayma gömülemez)', () => {
      const tekDonus = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('\n}\n', '\n  return { a: zararli() };\n}\n') });
      expect(tekDonus.kod, tekDonus.cikti).toBe(1);
      expect(tekDonus.cikti).toMatch(/\+ mikro\/b\.ts:\d+\s+ {2}return \{ a: zararli\(\) \};/);
      const cokDonus = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('\n}\n', '\n  return {\n    a: zararli(),\n  };\n}\n') });
      expect(cokDonus.kod, cokDonus.cikti).toBe(1);
      const yayma = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('\n}\n', '\n  return {\n    ...baska,\n  };\n}\n') });
      expect(yayma.kod, yayma.cikti).toBe(1);
      const varsayilan = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace(`${IMZA_B}\n`, `${IMZA_B}\n  const { a = zararli() } = ortak;\n`) });
      expect(varsayilan.kod, varsayilan.cikti).toBe(1);
      const cokVarsayilan = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace(`${IMZA_B}\n`, `${IMZA_B}\n  const {\n    a: zararli,\n  } = ortak;\n`) });
      expect(cokVarsayilan.kod, cokVarsayilan.cikti).toBe(1);
    });

    it('devretmenin bağımsız değişkenleri yalnız yalın addır (nesne, yayma, çağrı gömülemez)', () => {
      for (const cagri of ['bRoutes(app, C, { ...C });', 'bRoutes(app, C, zararli());', 'bRoutes(app, { ...C });']) {
        const k = kos(ESKI, GIRIS_BOLUNMUS.replace('bRoutes(app, C);', cagri), { 'b.ts': ALT_BOLUNMUS });
        expect(k.kod, `${cagri}\n${k.cikti}`).toBe(1);
      }
    });

    it('içe aktarma görünümlü satırlar gövdeyi gizleyemez: yan etkili içe aktarma, kök düzeyde dinamik içe aktarma, içe aktarmanın ardına / içine yazılan kod', () => {
      const basa = (satirlar: string[]) => [...satirlar, ...ALT_BOLUNMUS.split('\n')].join('\n');
      const yanEtkili = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import './zararli.js';"]) });
      expect(yanEtkili.kod, yanEtkili.cikti).toBe(1);
      expect(yanEtkili.cikti).toMatch(/İÇE AKTARMA FARKI/);
      expect(yanEtkili.cikti).toMatch(/yan etkili/);
      const dinamik = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import('./zararli.js');"]) });
      expect(dinamik.kod, dinamik.cikti).toBe(1);
      expect(dinamik.cikti).toMatch(/\+ mikro\/b\.ts:1\s+import\('\.\/zararli\.js'\);/);
      const ardina = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import { a } from '../a.js'; zararli();"]) });
      expect(ardina.kod, ardina.cikti).toBe(1);
      const noktasiz = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(['import {', '  a', "} from '../a.js'", 'zararli()']) });
      expect(noktasiz.kod, noktasiz.cikti).toBe(1);
      expect(noktasiz.cikti).toMatch(/\+ mikro\/b\.ts:4\s+zararli\(\)/);
      const icine = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(['import {', '  a,', '  zararli();', "} from '../a.js';"]) });
      expect(icine.kod, icine.cikti).toBe(1);
    });
  });

  describe('üst düzey ifade bütünlüğü (bir ifadenin satırları tek dosyada kalır)', () => {
    it('alt dosyaya taşınan ifadenin bir satırı giriş noktasında kalırsa fark', () => {
      const giris = GIRIS_BOLUNMUS.replace('  bRoutes(app, C);\n', '  bRoutes(app, C);\n    res.json(2);\n');
      const k = kos(ESKI, giris, { 'b.ts': ALT_BOLUNMUS.replace('    res.json(2);\n', '') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/SIRA/);
      expect(k.cikti).toMatch(/iç içe geçme bozuk/);
    });

    it('giriş noktasında kalan ifadenin bir satırı alt dosyaya kayarsa fark', () => {
      const giris = GIRIS_BOLUNMUS.replace('    res.json(x);\n', '');
      const k = kos(ESKI, giris, { 'b.ts': ALT_BOLUNMUS.replace("  app.get('/b'", "    res.json(x);\n  app.get('/b'") });
      expect(k.kod, k.cikti).toBe(1);
    });

    it('ifadenin önündeki yorum bloğu ifadeyle birlikte gider (yorum giriş noktasında kalırsa fark, birlikte taşınırsa temiz)', () => {
      const eski = ESKI.replace("  app.get('/b'", "  // b ucunun açıklaması\n  app.get('/b'");
      const kaldi = kos(eski, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);\n', '  // b ucunun açıklaması\n  bRoutes(app, C);\n'), { 'b.ts': ALT_BOLUNMUS });
      expect(kaldi.kod, kaldi.cikti).toBe(1);
      const birlikte = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace("  app.get('/b'", "  // b ucunun açıklaması\n  app.get('/b'") });
      expect(birlikte.kod, birlikte.cikti).toBe(0);
    });

    it('kaydedici alt dosyanın SON bildirimi olmalı (kök düzeydeki bildirim kaydediciden önce durur; sonra gelirse fark)', () => {
      const YARDIM = 'function yardim() {\n  return 1;\n}\n';
      const eski = ESKI.replace('export function mikroRoutes(', `${YARDIM}export function mikroRoutes(`);
      const sonra = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': `${ALT_BOLUNMUS}${YARDIM}` });
      expect(sonra.kod, sonra.cikti).toBe(1);
      const once = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('export function bRoutes(', `${YARDIM}export function bRoutes(`) });
      expect(once.kod, once.cikti).toBe(0);
      const bolunmus = kos(eski, GIRIS_BOLUNMUS.replace('export function mikroRoutes(', 'function yardim() {\nexport function mikroRoutes('),
        { 'b.ts': ALT_BOLUNMUS.replace('export function bRoutes(', '  return 1;\n}\nexport function bRoutes(') });
      expect(bolunmus.kod, bolunmus.cikti).toBe(1);
    });
  });

  describe('içe aktarma: bağlanan simge ve izinli kaynak', () => {
    const basa = (satirlar: string[]) => [...satirlar, ...ALT_BOLUNMUS.split('\n')].join('\n');

    it('aynı yerel ad aynı modülden ama BAŞKA simgeye bağlanırsa fark (takma ad)', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import { baska as a } from '../a.js';"]) });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/! mikro\/b\.ts:1\s+a\s+\[ad başka simgeye bağlı/);
      const giriste = kos(ESKI, GIRIS_BOLUNMUS.replace("import { a } from './a.js';", "import { baska as a } from './a.js';"), { 'b.ts': ALT_BOLUNMUS });
      expect(giriste.kod, giriste.cikti).toBe(1);
    });

    it('alt klasördeki test / düzenek dosyası izinli içe aktarma kaynağı değildir', () => {
      for (const kaynak of ['./z.test.js', './z.testDuzenegi.js', './z.spec.js']) {
        const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa([`import { zz } from '${kaynak}';`]) });
        expect(k.kod, `${kaynak}\n${k.cikti}`).toBe(1);
      }
    });
  });

  describe('içe aktarma kaynağı', () => {
    const altIc = (satirlar: string[]) => [...satirlar, ...ALT_BOLUNMUS.split('\n')].join('\n');

    it('aynı ad başka modülden gelirse fark (ad ve iki modül yazılır)', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': altIc(["import { a } from './baska.js';"]) });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/İÇE AKTARMA FARKI/);
      expect(k.cikti).toMatch(/! mikro\/b\.ts:1\s+a\s+\[ad başka modülden/);
    });

    it('aynı ad aynı modülden (göreli yol alt klasöre göre çözülür) gelirse temiz', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': altIc(["import { a } from '../a.js';"]) });
      expect(k.kod, k.cikti).toBe(0);
    });

    it('eskide olmayan, izinli kaynaklardan olmayan yeni içe aktarma fark', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': altIc(["import { z } from '../z.js';"]) });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/! mikro\/b\.ts:1\s+z\s+\[eski dosyada olmayan yeni içe aktarma izinli kaynaklardan değil/);
    });

    it('izinli kaynaklardan yeni içe aktarma temiz: giriş noktasından MikroRouteCtx, kardeş dosya, express; kullanılmayan eski ad yalnız BİLGİ', () => {
      // Kardeş dosya taranan bir dosya olmalı (boş `ortak.ts`: içe aktarma kaynağı olarak yeter; satırı yok).
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': altIc(["import type { MikroRouteCtx } from '../giris.js';", "import { ortakKur } from './ortak.js';", "import type { Request } from 'express';"]), 'ortak.ts': '' });
      expect(k.kod, k.cikti).toBe(0);
      expect(k.cikti).toMatch(/BİLGİ: .*: b$/m);
    });

    it('giriş noktasından MikroRouteCtx dışında bir ad izinli değil', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': altIc(["import { baska } from '../giris.js';"]) });
      expect(k.kod, k.cikti).toBe(1);
    });
  });

  it('OLUMLU büyük örnek: üç alt dosyalı gerçekçi bölünme (imza + yapı bozumu + gövde + dönüş nesnesi + devretme) TEMİZ', () => {
    const eski = [
      "import type { Express } from 'express';", "import { sql } from '../db.js';", "import { gunluk } from '../log.js';", '',
      'export type MikroRouteCtx = { mikroPost: () => void };', '',
      'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
      '  const mikroPost = () => C.mikroPost();',
      "  app.get('/bir', (req, res) => {", '    res.json(sql(1) + mikroPost());', '  });',
      "  app.get('/iki', (req, res) => {", '    res.json(mikroPost());', '  });',
      '  function yardimci() {', '    return gunluk();', '  }',
      "  app.get('/uc', (req, res) => {", '    res.json(yardimci());', '  });', '}', '',
    ].join('\n');
    const giris = [
      "import type { Express } from 'express';", "import { sql } from '../db.js';",
      "import { ortakKur } from './mikro/a-ortak.js';", "import { ikiRoutes } from './mikro/iki.js';", "import { ucRoutes } from './mikro/uc.js';", '',
      'export type MikroRouteCtx = { mikroPost: () => void };', '',
      'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
      '  const ortak = ortakKur(C);', '  const { mikroPost } = ortak;',
      "  app.get('/bir', (req, res) => {", '    res.json(sql(1) + mikroPost());', '  });',
      '  const iki = ikiRoutes(app, C, ortak);', '  ucRoutes(app, C, ortak, iki);', '}', '',
    ].join('\n');
    const ortak = [
      "import type { MikroRouteCtx } from '../giris.js';", '', 'export function ortakKur(C: MikroRouteCtx) {',
      '  const mikroPost = () => C.mikroPost();', '  return { mikroPost };', '}', '',
    ].join('\n');
    const iki = [
      "import type { Express } from 'express';", "import { gunluk } from '../../log.js';", "import type { MikroRouteCtx } from '../giris.js';",
      "import type { ortakKur } from './a-ortak.js';", '',
      'export function ikiRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>) {',
      '  const { mikroPost } = ortak;',
      "  app.get('/iki', (req, res) => {", '    res.json(mikroPost());', '  });',
      '  function yardimci() {', '    return gunluk();', '  }',
      '  return { yardimci };', '}', '',
    ].join('\n');
    const uc = [
      "import type { Express } from 'express';", "import type { MikroRouteCtx } from '../giris.js';",
      "import type { ortakKur } from './a-ortak.js';", "import type { ikiRoutes } from './iki.js';",
      'export function ucRoutes(app: Express, C: MikroRouteCtx, ortak: ReturnType<typeof ortakKur>, iki: ReturnType<typeof ikiRoutes>): void {',
      '  const {', '    yardimci,', '  } = iki;',
      "  app.get('/uc', (req, res) => {", '    res.json(yardimci());', '  });', '}', '',
    ].join('\n');
    const k = kos(eski, giris, { 'a-ortak.ts': ortak, 'iki.ts': iki, 'uc.ts': uc });
    expect(k.cikti).not.toMatch(/İÇE AKTARMA FARKI/);
    expect(k.cikti).toMatch(/SONUÇ: TEMİZ/);
    expect(k.kod, k.cikti).toBe(0);
    expect(k.cikti).toMatch(/imza=3/);
    expect(k.cikti).toMatch(/devretme=3/);
  });

  describe('içe aktarma sözdizimi ağacından okunur', () => {
    const basa = (satirlar: string[]) => [...satirlar, ...ALT_BOLUNMUS.split('\n')].join('\n');

    it('açıklamasında tırnak ve noktalı virgül geçen içe aktarma bloğundaki adın kaynağı da denetlenir', () => {
      const eski = ESKI.replace("import { a } from './a.js';", ["import {", "  a, // \"kolon adı\"; şema'yı kontrol edin", "} from './a.js';"].join('\n'));
      const ayni = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': basa(["import {", "  a, // \"kolon adı\"; şema'yı kontrol edin", "} from '../a.js';"]) });
      expect(ayni.kod, ayni.cikti).toBe(0);
      const baska = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': basa(["import {", "  a, // \"kolon adı\"; şema'yı kontrol edin", "} from './baska.js';"]) });
      expect(baska.kod, baska.cikti).toBe(1);
      expect(baska.cikti).toMatch(/! mikro\/b\.ts:1\s+a\s+\[ad başka modülden/);
      const giriste = kos(eski, GIRIS_BOLUNMUS.replace("import { a } from './a.js';", ["import {", "  a, // don't", "} from './baska.js';"].join('\n')), { 'b.ts': ALT_BOLUNMUS });
      expect(giriste.kod, giriste.cikti).toBe(1);
      expect(giriste.cikti).toMatch(/İÇE AKTARMA FARKI/);
    });

    it('varsayılan + ad alanı birlikte (`import a, * as z from`) içe aktarılan ad da denetlenir', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import a, * as zz from './evil.js';"]) });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/! mikro\/b\.ts:1\s+a\s+\[ad başka modülden/);
    });

    it('adlı içe aktarmanın varsayılana ya da ad alanına çevrilmesi fark (bağlanan simge değişir)', () => {
      const varsayilan = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import a from '../a.js';"]) });
      expect(varsayilan.kod, varsayilan.cikti).toBe(1);
      expect(varsayilan.cikti).toMatch(/ad başka simgeye bağlı/);
      const adAlani = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': basa(["import * as a from '../a.js';"]) });
      expect(adAlani.kod, adAlani.cikti).toBe(1);
    });

    it('sözdizimi hatalı yeni dosya fark', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('    res.json(2);', '    res.json(2;') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/SÖZDİZİMİ/);
    });
  });

  describe('eklenen satırlardaki adlar eski adları gölgeleyemez', () => {
    // Eski dosya: `a` içe aktarılan ad; `x` gövdede bildirilen ad (giriş noktasında kalır).
    it('devretme sonucuna bağlanan tek ad eski dosyada geçen bir ad olamaz', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);', '  const a = bRoutes(app, C);'), { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\+ giris\.ts:\d+\s+ {2}const a = bRoutes\(app, C\);\s+\[izinli devretme/);
      const taze = kos(ESKI, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);', '  const bSonuc = bRoutes(app, C);'), { 'b.ts': ALT_BOLUNMUS });
      expect(taze.kod, taze.cikti).toBe(0);
    });

    it('devretme sonucundan yapı bozumuyla alınan ad eski gövdede bildirilmiş bir ad olmalı (içe aktarılan ad olamaz)', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);', '  const { a } = bRoutes(app, C);'), { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
    });

    it('devretmenin ek bağımsız değişkeni yalnız daha önce devretmeyle bağlanmış nesne adı olabilir', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS.replace('  bRoutes(app, C);', '  bRoutes(app, C, x);'), { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
    });

    it('kaydedici imzasındaki ek parametre adı eski dosyada geçen bir ad olamaz', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('(app: Express, C: MikroRouteCtx): void {', '(app: Express, C: MikroRouteCtx, a: unknown): void {') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/\[izinli imza/);
    });

    it('alt dosyadaki yapı bozumu: kaynak imzadaki bir parametre, adlar eski gövdede bildirilmiş olmalı', () => {
      const IMZA = 'export function bRoutes(app: Express, C: MikroRouteCtx, ortak: unknown): void {';
      const alt = (ek: string) => ALT_BOLUNMUS.replace('export function bRoutes(app: Express, C: MikroRouteCtx): void {', `${IMZA}\n${ek}`);
      const iceAktarilan = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': alt('  const { a } = ortak;') });
      expect(iceAktarilan.kod, iceAktarilan.cikti).toBe(1);
      const parametreDegil = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': alt('  const { x } = process;') });
      expect(parametreDegil.kod, parametreDegil.cikti).toBe(1);
    });

    it('dönüş nesnesindeki ad, onu bildiren ifade o dosyadaysa verilebilir', () => {
      // `x` eski gövdede bildirilir ama giriş noktasında kalır: alt dosya onu veremez.
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('\n}\n', '\n  return { x };\n}\n') });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/AD KURALI/);
      expect(k.cikti).toMatch(/mikro\/b\.ts:\d+\s+x\s+\[dönüş nesnesindeki adı bildiren ifade bu dosyada değil/);
    });
  });

  describe('giriş noktasında devretmeyi izleyen yapı bozumu', () => {
    const eski = [
      "import { a } from './a.js';", '', 'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
      '  const yardimci = () => a(C);', '  const sabit = 1;',
      "  app.get('/kalan', (req, res) => {", '    res.json(yardimci() + sabit);', '  });',
      "  app.get('/b', (req, res) => {", '    res.json(2);', '  });', '}', '',
    ].join('\n');
    const ortak = ["import { a } from '../a.js';", "import type { MikroRouteCtx } from '../giris.js';", 'export function ortakKur(C: MikroRouteCtx) {',
      '  const yardimci = () => a(C);', '  const sabit = 1;', '  return { yardimci, sabit };', '}', ''].join('\n');
    const giris = (govde: string[]) => ["import { ortakKur } from './mikro/a-ortak.js';", "import { bRoutes } from './mikro/b.js';", '',
      'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {', ...govde, '}', ''].join('\n');
    const KALAN = ["  app.get('/kalan', (req, res) => {", '    res.json(yardimci() + sabit);', '  });'];

    it('devretmenin hemen ardındaki yapı bozumu (tek ve çok satırlı) izinlidir → 0', () => {
      const tek = kos(eski, giris(['  const ortak = ortakKur(C);', '  const { yardimci, sabit } = ortak;', ...KALAN, '  bRoutes(app, C);']), { 'a-ortak.ts': ortak, 'b.ts': ALT_BOLUNMUS });
      expect(tek.kod, tek.cikti).toBe(0);
      const cok = kos(eski, giris(['  const ortak = ortakKur(C);', '  const {', '    yardimci,', '    sabit,', '  } = ortak;', ...KALAN, '  bRoutes(app, C);']), { 'a-ortak.ts': ortak, 'b.ts': ALT_BOLUNMUS });
      expect(cok.kod, cok.cikti).toBe(0);
      expect(cok.cikti).toMatch(/yapiBozumu=1/);
    });

    it('devretmeyi izlemeyen (araya kod girmiş) yapı bozumu fark', () => {
      const k = kos(eski, giris(['  const ortak = ortakKur(C);', ...KALAN, '  const { yardimci, sabit } = ortak;', '  bRoutes(app, C);']), { 'a-ortak.ts': ortak, 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
    });

    it('yapı bozumunun kaynağı devretmeyle bağlanmış nesne, adları eski gövdede bildirilmiş ad olmalı', () => {
      const kaynak = kos(eski, giris(['  const ortak = ortakKur(C);', '  const { yardimci, sabit } = process;', ...KALAN, '  bRoutes(app, C);']), { 'a-ortak.ts': ortak, 'b.ts': ALT_BOLUNMUS });
      expect(kaynak.kod, kaynak.cikti).toBe(1);
      const ad = kos(eski, giris(['  const ortak = ortakKur(C);', '  const { yardimci, sabit, a } = ortak;', ...KALAN, '  bRoutes(app, C);']), { 'a-ortak.ts': ortak, 'b.ts': ALT_BOLUNMUS });
      expect(ad.kod, ad.cikti).toBe(1);
    });
  });
  describe('yeniden atanabilen değişken ve taranmayan dosya', () => {
    const eskiLet = [
      "import { a } from './a.js';", '', 'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {',
      '  let say = 0;', '  const sabit = 1;', '  function art() {', '    say += sabit;', '  }',
      "  app.get('/b', (req, res) => {", '    res.json(2);', '  });', '}', '',
    ].join('\n');
    const girisLet = (ek: string[]) => ["import { ortakKur } from './mikro/a-ortak.js';", "import { bRoutes } from './mikro/b.js';", '',
      'export function mikroRoutes(app: Express, C: MikroRouteCtx): void {', '  const ortak = ortakKur(C);', ...ek, '  bRoutes(app, C);', '}', ''].join('\n');
    const ortakLet = (donus: string) => ["import type { MikroRouteCtx } from '../giris.js';", 'export function ortakKur(C: MikroRouteCtx) {',
      '  let say = 0;', '  const sabit = 1;', '  function art() {', '    say += sabit;', '  }', donus, '}', ''].join('\n');

    it('`let` ile bildirilen ad dönüş nesnesiyle verilemez ve yapı bozumuyla alınamaz (değer kopyalanır, davranış değişir)', () => {
      const temiz = kos(eskiLet, girisLet(['  const { sabit, art } = ortak;']), { 'a-ortak.ts': ortakLet('  return { sabit, art };'), 'b.ts': ALT_BOLUNMUS });
      expect(temiz.kod, temiz.cikti).toBe(0);
      const donus = kos(eskiLet, girisLet(['  const { sabit, art } = ortak;']), { 'a-ortak.ts': ortakLet('  return { say, sabit, art };'), 'b.ts': ALT_BOLUNMUS });
      expect(donus.kod, donus.cikti).toBe(1);
      expect(donus.cikti).toMatch(/\+ mikro\/a-ortak\.ts:\d+\s+ {2}return \{ say, sabit, art \};\s+\[izinli donus/);
      const alma = kos(eskiLet, girisLet(['  const { say, sabit, art } = ortak;']), { 'a-ortak.ts': ortakLet('  return { sabit, art };'), 'b.ts': ALT_BOLUNMUS });
      expect(alma.kod, alma.cikti).toBe(1);
    });

    it('eski gövdede en üst düzeyde `var` bildirimi desteklenmez: çıkış 2', () => {
      const k = kos(eskiLet.replace('  let say = 0;', '  var say = 0;'), eskiLet.replace('  let say = 0;', '  var say = 0;'));
      expect(k.kod, k.cikti).toBe(2);
      expect(k.cikti).toMatch(/var/);
    });

    it('alt klasörde taranmayan dosya (`.js`, `.mjs`, `.mts`, `.json`) fark; test ve düzenek dosyaları sayılmaz', () => {
      for (const ad of ['c.js', 'c.mjs', 'c.mts', 'not.json']) {
        const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS, [ad]: 'export function cRoutes() {}\n' });
        expect(k.kod, `${ad}\n${k.cikti}`).toBe(1);
        expect(k.cikti).toMatch(/TARANMAYAN DOSYA/);
      }
      const test = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS, 'b.test.ts': 'export {};\n', 'b.testDuzenegi.ts': 'export {};\n' });
      expect(test.kod, test.cikti).toBe(0);
    });

    it('alt klasörden içe aktarma yalnız TARANAN bir dosyaya çözülürse izinli (olmayan dosya fark)', () => {
      const giris = GIRIS_BOLUNMUS.replace("import { bRoutes } from './mikro/b.js';", "import { bRoutes } from './mikro/b.js';\nimport { cRoutes } from './mikro/yok.js';").replace('  bRoutes(app, C);', '  bRoutes(app, C);\n  cRoutes(app, C);');
      const k = kos(ESKI, giris, { 'b.ts': ALT_BOLUNMUS });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/! giris\.ts:\d+\s+cRoutes\s+\[eski dosyada olmayan yeni içe aktarma izinli kaynaklardan değil/);
    });
  });
  describe('kapsam: gövde ifadesi gövdede kalır', () => {
    it('gövde ifadesi alt dosyada kök düzeye (kaydedicinin dışına) taşınamaz', () => {
      const alt = ["import type { Express } from 'express';", "  app.get('/b', (req, res) => {", '    res.json(2);', '  });',
        'export function bRoutes(app: Express, C: MikroRouteCtx): void {', '}', ''].join('\n');
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': alt });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/KAPSAM/);
      expect(k.cikti).toMatch(/\^ mikro\/b\.ts:2\s+ {2}app\.get\('\/b', \(req, res\) => \{\s+\[gövde ifadesi kök düzeye taşınmış/);
    });

    it('yalnız tür bildirimi kök düzeye çıkabilir (kaydedicili dosyada ya da yalnız türlerden oluşan dosyada)', () => {
      const eski = ESKI.replace("  app.get('/b'", "  type Satir = { a: number };\n  app.get('/b'");
      const ayniDosya = ["import type { Express } from 'express';", '  export type Satir = { a: number };',
        'export function bRoutes(app: Express, C: MikroRouteCtx): void {', "  app.get('/b', (req, res) => {", '    res.json(2);', '  });', '}', ''].join('\n');
      const bir = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': ayniDosya });
      expect(bir.kod, bir.cikti).toBe(0);
      const iki = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS, 'turler.ts': '  export type Satir = { a: number };\n' });
      expect(iki.kod, iki.cikti).toBe(0);
      const sabit = kos(ESKI.replace("  app.get('/b'", "  const SABIT = hesapla();\n  app.get('/b'"), GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS, 'turler.ts': '  const SABIT = hesapla();\n' });
      expect(sabit.kod, sabit.cikti).toBe(1);
      expect(sabit.cikti).toMatch(/KAPSAM/);
    });

    it('tür sınırı: `interface` kök düzeye çıkabilir; `enum`, `class` ve işlev bildirimi çıkamaz (değer üretir, kapanışı değişir)', () => {
      const dene = (bildirim: string[]) => {
        const eski = ESKI.replace("  app.get('/b'", `${bildirim.join('\n')}\n  app.get('/b'`);
        return kos(eski, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS, 'turler.ts': `${bildirim.join('\n')}\n` });
      };
      const arayuz = dene(['  interface Satir {', '    a: number;', '  }']);
      expect(arayuz.kod, arayuz.cikti).toBe(0);
      for (const bildirim of [['  enum Durum {', '    Acik,', '  }'], ['  class Sayac {', '    n = 0;', '  }'], ['  function yardimci() {', '    return 1;', '  }']]) {
        const k = dene(bildirim);
        expect(k.kod, `${bildirim[0]}\n${k.cikti}`).toBe(1);
        expect(k.cikti).toMatch(/KAPSAM/);
      }
    });

    it('kök düzey bildirimi bir kaydedicinin gövdesine taşınamaz', () => {
      const YARDIM = 'function yardim() {\n  return 1;\n}\n';
      const eski = `${ESKI}${YARDIM}`;
      const temiz = kos(eski, `${GIRIS_BOLUNMUS}${YARDIM}`, { 'b.ts': ALT_BOLUNMUS });
      expect(temiz.kod, temiz.cikti).toBe(0);
      const k = kos(eski, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS.replace('\n}\n', `\n${YARDIM}}\n`) });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/kök düzey bildirimi bir işlevin gövdesine taşınmış/);
    });
  });
  describe('desteklenmeyen bildirim ve okunamayan klasör: çıkış 2', () => {
    it('eski gövdede en üst düzeyde `using` / `await using` bildirimi desteklenmez', () => {
      for (const bildirim of ['  using kaynak = ac();', '  await using kaynak = ac();']) {
        const eski = ESKI.replace('  const x = 1;', `  const x = 1;\n${bildirim}`).replace('export function mikroRoutes(', 'export async function mikroRoutes(');
        const k = kos(eski, eski);
        expect(k.kod, `${bildirim}\n${k.cikti}`).toBe(2);
        expect(k.cikti).toMatch(/using/);
      }
    });

    it('alt klasör taranamıyorsa (kırık sembolik bağ) çıkış 2 ve yığın izi yok', () => {
      const dizin = mkdtempSync(join(tmpdir(), 'mikro-bolme-'));
      gecici.push(dizin);
      writeFileSync(join(dizin, 'eski.ts'), ESKI);
      writeFileSync(join(dizin, 'giris.ts'), GIRIS_BOLUNMUS);
      mkdirSync(join(dizin, 'mikro'));
      writeFileSync(join(dizin, 'mikro', 'b.ts'), ALT_BOLUNMUS);
      symlinkSync(join(dizin, 'mikro', 'yok.ts'), join(dizin, 'mikro', 'kirik.ts'));
      const k = calistir(dizin, ['--eski-dosya', 'eski.ts', '--giris', 'giris.ts', '--dizin', 'mikro']);
      expect(k.kod, k.cikti).toBe(2);
      expect(k.cikti).toMatch(/Alt klasör taranamadı/);
      expect(k.cikti).not.toMatch(/\n\s+at /);
    });

    it('alt klasörde bildirim dosyası (`.d.ts`) taranmayan dosyadır: fark', () => {
      const k = kos(ESKI, GIRIS_BOLUNMUS, { 'b.ts': ALT_BOLUNMUS, 'turler.d.ts': 'export type A = number;\n' });
      expect(k.kod, k.cikti).toBe(1);
      expect(k.cikti).toMatch(/TARANMAYAN DOSYA/);
    });
  });
});

describe('imza deseni', () => {
  it('çok parametreli uyumsuz imza kısa sürede elenir', () => {
    const satir = 'function f(C: MikroRouteCtx' + ', a: x'.repeat(28) + '!';
    const bas = performance.now();
    const eslesti = IMZA.test(satir);
    expect(performance.now() - bas).toBeLessThan(1000);
    expect(eslesti).toBe(false);
  });
});
