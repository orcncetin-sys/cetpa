// @vitest-environment node
/**
 * isKatalogu.cit.test.ts — YY-1.2 K1 «katalog çiti» (statik kaynak taraması).
 *
 * NEDEN: «yazıldı ama bağlanmadı» sınıfı. Katalog (isKatalogu.ts) doğru olup bir iş koşturucudan GEÇMEZSE ya da çağrı yerindeki cron
 * ifadesi katalogdakinden ayrışırsa bekçi (K5) yanlış takvime göre alarm üretir ya da hiç göremez. Çit şunu kanıtlar:
 *   • `kosturucu('<ad>'` çağrılarının ad kümesi = katalog ad kümesi (ne eksik iş ne katalogda olmayan iş);
 *   • her `zamanla('<ifade>', kosturucu('<ad>', …))` çiftinde ifade katalogdaki takvimle AYNI;
 *   • sunucu kaynağında ikinci argümanı `kosturucu(` ile başlamayan `zamanla('…'` çağrısı YOK (koşturucusuz zamanlanmış iş yok);
 *   • sekiz ifade bugünküyle birebir (takvimler DEĞİŞMEZ) ve her katalog işi bir `zamanla` çiftiyle bağlı.
 * `cron.schedule` yalnız zamanla.ts'tedir (zamanla.degismez.test.ts).
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { IS_KATALOGU } from './isKatalogu';

const KOK = path.resolve(__dirname, '..', '..');
/** Üretim kaynağı: `server.ts` + `src/**` (test, tanım ve katalog dosyaları hariç). */
function kaynakDosyalari(): string[] {
  const cikti: string[] = [path.join(KOK, 'server.ts')];
  const gez = (d: string): void => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') gez(p); }
      else if (/\.tsx?$/.test(e.name) && !/\.test\.tsx?$/.test(e.name)) cikti.push(p);
    }
  };
  gez(path.join(KOK, 'src'));
  return cikti;
}
const okunan = new Map(kaynakDosyalari().map(d => [d, fs.readFileSync(d, 'utf8')]));
const buYer = (d: string): boolean => /[\\/]src[\\/]server[\\/](zamanla|isKosturucu|isKatalogu)\.ts$/.test(d);   // tanım + belge yorumları

function tara(desen: RegExp): Array<{ dosya: string; eslesme: RegExpExecArray }> {
  const sonuc: Array<{ dosya: string; eslesme: RegExpExecArray }> = [];
  for (const [dosya, kaynak] of okunan) {
    if (buYer(dosya)) continue;
    for (const m of kaynak.matchAll(new RegExp(desen.source, 'g'))) sonuc.push({ dosya: path.relative(KOK, dosya), eslesme: m as RegExpExecArray });
  }
  return sonuc;
}

const BUGUNKU_IFADELER = ['0 * * * *', '20 3 * * *', '0 2 1 * *', '0 8 * * 1', '*/30 * * * *', '15 8 * * *', '30 8 * * *', '7 * * * *'];

describe('katalog çiti (YY-1.2 K1)', () => {
  const katalogAdlari = IS_KATALOGU.map(i => i.ad).sort();
  const cagrilar = tara(/\bkosturucu\('([a-z-]+)'/);
  const ciftler = tara(/\bzamanla\(\s*'([^']+)',\s*kosturucu\('([a-z-]+)'/);
  const tumZamanla = tara(/\bzamanla\(\s*'/);

  it("`kosturucu('<ad>'` çağrılarının ad kümesi = katalog ad kümesi", () => {
    expect([...new Set(cagrilar.map(c => c.eslesme[1]))].sort()).toEqual(katalogAdlari);
  });

  it('her zamanla çiftinde cron ifadesi katalogdaki takvimle aynı', () => {
    expect(ciftler.length).toBeGreaterThanOrEqual(katalogAdlari.length);
    for (const c of ciftler) {
      const is = IS_KATALOGU.find(i => i.ad === c.eslesme[2]);
      expect(is, `${c.dosya}: katalogda olmayan iş ${c.eslesme[2]}`).toBeDefined();
      expect(c.eslesme[1], `${c.dosya}: ${c.eslesme[2]} takvimi`).toBe(is?.takvim);
    }
  });

  it("ikinci argümanı `kosturucu(` ile başlamayan `zamanla('…'` çağrısı YOK: koşturucusuz zamanlanmış iş bulunamaz", () => {
    expect(tumZamanla.length).toBe(ciftler.length);
    expect(tumZamanla.length).toBeGreaterThan(0);
  });

  it('her katalog işi bir zamanla çiftiyle bağlı (tam sekiz iş, birer takvim)', () => {
    expect([...new Set(ciftler.map(c => c.eslesme[2]))].sort()).toEqual(katalogAdlari);
    expect(katalogAdlari).toHaveLength(8);
  });

  it('sekiz ifade bugünküyle birebir (takvimler DEĞİŞMEZ)', () => {
    expect(IS_KATALOGU.map(i => i.takvim).sort()).toEqual([...BUGUNKU_IFADELER].sort());
    expect([...new Set(ciftler.map(c => c.eslesme[1]))].sort()).toEqual([...BUGUNKU_IFADELER].sort());
  });

  it("zamanlama kapıları katalog işlevinden gelir: crons.ts'te `process.env.MIKRO_CRON_SYNC` / `WEEKLY_REPORT_ENABLED` karşılaştırması kalmadı", () => {
    // (mikroRoutes.ts ve opsRoutes.ts'teki öteki okuyucular — durum ucu / ops ucu — zamanlama kapısı değildir, bu işin kapsamı dışında.)
    expect(tara(/process\.env\.MIKRO_CRON_SYNC\s*===/).map(x => x.dosya).filter(d => d.endsWith('crons.ts'))).toEqual([]);
    expect(tara(/process\.env\.WEEKLY_REPORT_ENABLED\s*===/).map(x => x.dosya)).toEqual([]);
    expect(tara(/if \(etkinMi\('([a-z-]+)'\)\)/).map(x => x.eslesme[1]).sort()).toEqual(['gece-mikro', 'haftalik-rapor', 'saatlik-kart-senkronu']);
  });
});
