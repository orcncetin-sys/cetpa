// Düzeneğin kendi sınamaları: güvenlik (kimliksiz / yanlış sırlı / sabit sırla imzalı çerez reddedilir; yalnız yerel adres),
// ön denetimler (dist yok / bayat) ve metin tablosu. Ürün senaryosu değildir.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHmac } from 'node:crypto';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { belirtecUret, belirtecCoz } from './duzenek/belirtec';
import { distiDenetle } from './duzenek/onDenetim';
import { metinleriDenetle } from './duzenek/metinler';
import { ortakDenetimler } from './duzenek/denetimler';
import { adreseGit } from './duzenek/oturma';
import { YONETICI } from './duzenek/tohum';
import { JWT_BICIMI } from '../src/server/istemciIp';

/** `fetch` süreç içinde sahteyle değişir (sunucu düzeneği): gerçek HTTP için `node:http`. */
const al = (port: number, yol: string, basliklar: Record<string, string> = {}): Promise<number> =>
  new Promise((coz, red) => {
    const q = http.get({ host: '127.0.0.1', port, path: yol, headers: basliklar }, r => { r.resume(); coz(r.statusCode ?? 0); q.destroy(); });
    q.on('error', red);
  });

describe('düzenek: güvenlik', () => {
  let d: Duzenek;
  beforeAll(async () => { d = await duzenekAc(); });
  afterAll(async () => { await d?.kapat(); });

  it('sunucu yalnız 127.0.0.1 adresini dinler', () => {
    expect(d.sunucu.adres).toBe('127.0.0.1');
  });

  it('sahte belirteç gerçek belirteç biçimindedir (üç parça) ve yükü ayrıştırılır', () => {
    const b = belirtecUret('u1', 'u1@ornek.test', d.sunucu.sir);
    expect(JWT_BICIMI.test(b)).toBe(true);
    expect(belirtecCoz(b)).toMatchObject({ uid: 'u1', email: 'u1@ornek.test', sir: d.sunucu.sir });
    expect(belirtecCoz('uid|eposta|1|sir')).toBeNull();
  });

  it('belirteçsiz, sırsız ve yanlış sırlı belirteç 401; doğru sırlı 200', async () => {
    const yol = '/api/db/warehouseItems';
    expect(await al(d.sunucu.port, yol)).toBe(401);
    expect(await al(d.sunucu.port, yol, { authorization: `Bearer ${belirtecUret(YONETICI.uid, YONETICI.email, '')}` })).toBe(401);
    expect(await al(d.sunucu.port, yol, { authorization: `Bearer ${belirtecUret(YONETICI.uid, YONETICI.email, 'yanlis-sir')}` })).toBe(401);
    expect(await al(d.sunucu.port, yol, { authorization: `Bearer ${belirtecUret(YONETICI.uid, YONETICI.email, d.sunucu.sir)}` })).toBe(200);
  });

  it('bilinen bir sırla imzalanmış oturum çerezi akış ucundan 401 alır', async () => {
    const yuk = Buffer.from(`${YONETICI.uid}|${Date.now() + 3_600_000}`).toString('base64url');
    const imza = createHmac('sha256', 'yanlis-sir').update(yuk).digest('base64url');
    expect(await al(d.sunucu.port, '/api/db/stream?colls=users', { cookie: `__cetpa_session=${yuk}.${imza}` })).toBe(401);
  });

  it('izinli liste dışında konsol hatası, dış köken ve hata yanıtı tek iletide kırmızıdır; dış istek tarayıcıdan çıkmaz', async () => {
    const s = await d.sayfaAc();
    await adreseGit(s, '/dashboard', { isaret: 'Örnek Yapı Ltd.', nerede: 'Pano (kırmızı denetim)' });
    await s.sayfa.evaluate(async () => {
      console.error('e2e-beklenmeyen-konsol-hatasi');
      // Güvenlik başlığı `fetch` ile dış bağlantıyı zaten engeller; görsel isteği başlığı geçer ve düzenek katmanında kesilir.
      await new Promise<void>(coz => { const g = new Image(); g.onload = () => coz(); g.onerror = () => coz(); g.src = 'https://dis.ornek.test/x.png'; });
      await fetch('/api/e2e-olmayan-uc').catch(() => undefined);
    });
    let ileti = '';
    // Vitest ileti metnini kısaltır; sorun listesi AssertionError'ın `actual` alanındadır.
    try { await ortakDenetimler(s, { ekran: 'pano' }); } catch (e) {
      ileti = e instanceof Error && 'actual' in e && Array.isArray(e.actual) ? e.actual.join('\n') : String(e);
    }
    expect(ileti, 'denetim kırmızı vermeli').not.toBe('');
    expect(ileti).toContain('izinsiz konsol error: e2e-beklenmeyen-konsol-hatasi');
    expect(ileti).toContain('izinsiz dış köken: https://dis.ornek.test');
    expect(ileti).toMatch(/izinsiz hata yanıtı: \d{3} GET \/api\/e2e-olmayan-uc/);
    expect(s.kesilenler.some(k => k.includes('dis.ornek.test')), 'dış istek kesilmeli').toBe(true);
    // Kesme düzenek katmanında GERÇEKTEN yapılmış olmalı: istek «istemci engelledi» hatasıyla biter (çözümleyici hatasıyla değil).
    expect(s.basarisizIstekler.filter(b => b.includes('dis.ornek.test')), 'dış istek düzenek katmanında kesilmeli').toEqual([expect.stringMatching(/ERR_BLOCKED_BY_CLIENT/)]);
  });
});

describe('düzenek: ön denetimler ve metinler', () => {
  const gecici = (): string => fs.mkdtempSync(path.join(os.tmpdir(), 'e2e-dist-'));

  it('dist yoksa açık iletiyle kırmızı', () => {
    const k = gecici();
    try { expect(() => distiDenetle(k)).toThrow(/dist yok.*npm run build/); } finally { fs.rmSync(k, { recursive: true, force: true }); }
  });

  it('dist kaynaktan eskiyse «bayat» der; kaynak eskiyse geçer; test dosyaları sayılmaz', () => {
    const k = gecici();
    try {
      fs.mkdirSync(path.join(k, 'src')); fs.mkdirSync(path.join(k, 'dist'));
      for (const f of ['index.html', 'vite.config.ts']) fs.writeFileSync(path.join(k, f), 'x');
      fs.writeFileSync(path.join(k, 'src', 'a.ts'), 'x');
      fs.writeFileSync(path.join(k, 'dist', 'index.html'), 'x'); fs.writeFileSync(path.join(k, 'dist', 'surum.json'), '{}');
      const eski = new Date(Date.now() - 60_000); const yeni = new Date();
      for (const f of ['index.html', 'vite.config.ts', 'src/a.ts']) fs.utimesSync(path.join(k, f), eski, eski);
      fs.utimesSync(path.join(k, 'dist', 'index.html'), yeni, yeni);
      expect(() => distiDenetle(k)).not.toThrow();
      fs.writeFileSync(path.join(k, 'src', 'a.test.ts'), 'x'); // yeni ama test dosyası
      expect(() => distiDenetle(k)).not.toThrow();
      fs.utimesSync(path.join(k, 'src', 'a.ts'), new Date(Date.now() + 5_000), new Date(Date.now() + 5_000));
      expect(() => distiDenetle(k)).toThrow(/dist bayat.*a\.ts.*npm run build/);
    } finally { fs.rmSync(k, { recursive: true, force: true }); }
  });

  it('metin tablosundaki her metin boş olmayan dizedir', () => {
    expect(metinleriDenetle()).toEqual([]);
  });
});
