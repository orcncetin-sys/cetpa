/**
 * raporPdfKaydi.ts — CETPA rapor PDF'i testlerinin ORTAK kayıt düzeneği (`utils/pdf.test.ts` düzeneğiyle aynı yol: jsPDF'in
 * `initialized` olayı). Gerçek jsPDF + autoTable + Roboto çalışır; `text` çağrıları sayfa ve Y ile kaydedilir, `save` indirmez.
 *
 * Göz denetimi: `ORNEK_RAPOR_DIZINI` ortam değişkeni verilirse ve test `kayit.ornek` adını koymuşsa PDF o dizine yazılır;
 * değişken yokken hiçbir dosya yazılmaz. `ornekLogoTaklidi` da yalnız o durumda tarayıcının logo yolunu taklit eder.
 */
import { beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { jsPDF } from 'jspdf';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

export interface Yazi { metin: string; sayfa: number; y: number }
export const kayit = { yazilar: [] as Yazi[], ad: '', ornek: '' };
/** Belgeye basılan her şey, satır satır (sarılmış metnin satırları da ayrı satırdır). */
export const basilanMetin = (): string => kayit.yazilar.map(y => y.metin).join('\n');

const ornekDizini = (): string => process.env.ORNEK_RAPOR_DIZINI ?? '';

type OlayKaydi = [string, (this: jsPDF) => void];
const olaylar = (jsPDF.API as unknown as { events: OlayKaydi[] }).events;
const dinleyici: OlayKaydi = ['initialized', function (this: jsPDF) {
  const gercekText = this.text.bind(this);
  this.text = ((...a: Parameters<jsPDF['text']>) => {
    const t = a[0];
    kayit.yazilar.push({ metin: Array.isArray(t) ? t.join('\n') : String(t), sayfa: this.getCurrentPageInfo().pageNumber, y: Number(a[2]) });
    return gercekText(...a);
  }) as jsPDF['text'];
  this.save = ((ad: string) => {
    kayit.ad = ad;
    if (ornekDizini() && kayit.ornek) {
      mkdirSync(ornekDizini(), { recursive: true });
      writeFileSync(join(ornekDizini(), kayit.ornek), Buffer.from(this.output('arraybuffer')));
    }
    return this;
  }) as jsPDF['save'];
}];

/** Test dosyasının üst düzeyinde bir kez çağrılır. */
export function raporPdfKaydiKur(): void {
  beforeAll(() => { olaylar.push(dinleyici); });
  afterAll(() => { const i = olaylar.indexOf(dinleyici); if (i >= 0) olaylar.splice(i, 1); });
  beforeEach(() => { kayit.yazilar = []; kayit.ad = ''; kayit.ornek = ''; });
}

/**
 * Örnek PDF'te logo görünsün diye (jsdom AVIF çözemez): `public/cetpalogo.avif` macOS `sips` ile PNG'ye çevrilir ve
 * `pdfLogoHazirla`nın kullandığı `fetch` / `createImageBitmap` / canvas onu döndürecek biçimde taklit edilir.
 * Düğmeye basmadan önce çağrılır; örnek istenmiyorsa hiçbir şeye dokunmaz.
 */
export function ornekLogoTaklidi(): void {
  if (!ornekDizini()) return;
  const gecici = mkdtempSync(join(tmpdir(), 'rapor-logo-'));
  const png = join(gecici, 'logo.png');
  execFileSync('sips', ['-s', 'format', 'png', resolve(__dirname, '../../public/cetpalogo.avif'), '--out', png], { stdio: 'ignore' });
  const veri = readFileSync(png);
  rmSync(gecici, { recursive: true, force: true });
  const boyut = { width: veri.readUInt32BE(16), height: veri.readUInt32BE(20) };   // PNG IHDR
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => ({}), blob: async () => new Blob() })));
  vi.stubGlobal('createImageBitmap', vi.fn(async () => boyut));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as unknown as CanvasRenderingContext2D);
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue(`data:image/png;base64,${veri.toString('base64')}`);
}
