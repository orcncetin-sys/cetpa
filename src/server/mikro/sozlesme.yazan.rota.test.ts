/**
 * sozlesme.yazan.rota.test.ts — ROTA İÇİNDE kurulan üç yazan gövdenin ALAN SÖZLEŞMESİ testi (YY-2.2b dilim 2, şartname K2 / K4; 13.12.2026). Ağa çıkmaz.
 * Gövdeler `altin/kayit/yazanlar-rota.json`dan okunur: kaydı `altin/yazan.rota.altin.test.ts` rota üzerinden yakalar ve bayt bayt doğrular.
 * Karşılaştırıcı ve defter işlevleri dilim 1'in düzeneğinden (`sozlesme.yazan.testDuzenegi.ts`) gelir; defter AYRIDIR (`ROTA_ICI_SAPMALARI`).
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { BelgeOzeti } from './belge/ozetUret.js';
import { YONTEM_TABLOSU } from './yontemler.js';
import { MIKRO_YAZIM_SECENEGI } from './yazimSecenegi.js';
import { BILINEN_SAPMALAR } from './sozlesme.testDuzenegi.js';
import {
  YAZAN_SAPMALARI, gonderilmeyenAlanlar, senaryoTuru, yazanDefterFarki, yazanDefterHatalari, yazanSapmalari, type YazanGovdesi,
} from './sozlesme.yazan.testDuzenegi.js';
import { ROTA_ICI_SAPMALARI, ROTA_SENARYOLARI } from './sozlesme.yazan.rota.testDuzenegi.js';

const dosya = (g: string): string => readFileSync(fileURLToPath(new URL(g, import.meta.url)), 'utf-8');
const OZET: BelgeOzeti = JSON.parse(dosya('./belge/mikroBelgeOzeti.json'));
const YONTEMLER = ['EArsivIptalV2', 'GelenFaturalarKabulV2', 'GelenFaturalarRedV2'] as const;

interface KayitCagri { yontem: string; govde: string; zarf: boolean; secenek: string | null }
const KAYIT_DOSYASI = JSON.parse(dosya('./altin/kayit/yazanlar-rota.json')) as Record<string, { mikroPost: KayitCagri[] }>;
const cagrilar = Object.entries(KAYIT_DOSYASI).flatMap(([senaryo, v]) => v.mikroPost.map(c => ({ senaryo, ...c })));
const GOVDELER: ReadonlyMap<string, readonly YazanGovdesi[]> = (() => {
  const harita = new Map<string, YazanGovdesi[]>();
  for (const c of cagrilar) {
    const liste = harita.get(c.yontem) ?? [];
    liste.push({ etiket: c.senaryo, govde: JSON.parse(c.govde) });
    harita.set(c.yontem, liste);
  }
  return harita;
})();

describe('rota içi gövdeler (kayıttan) — belge sözleşmesi ve defter', () => {
  const sonuc = yazanSapmalari(YONTEM_TABLOSU, OZET, GOVDELER);

  it('kayıt: her senaryo adı `normal-*` / `kusur-*`; her senaryoda tam bir çağrı; yöntemler yalnız bu üçü; senaryo listesiyle birebir', () => {
    expect(Object.keys(KAYIT_DOSYASI).sort()).toEqual(ROTA_SENARYOLARI.map(s => `rota/${s.ad}`).sort());
    for (const [ad, v] of Object.entries(KAYIT_DOSYASI)) {
      expect(senaryoTuru(ad), ad).not.toBeNull();
      expect(v.mikroPost.length, ad).toBe(1);
    }
    expect([...new Set(cagrilar.map(c => c.yontem))].sort()).toEqual([...YONTEMLER]);
    for (const y of YONTEMLER) expect(YONTEM_TABLOSU.get(y)?.tur).toBe('yazan');
  });

  it('kayıt gövdeleri kanonik JSON; zarf bayrağı tablodaki zarfla, seçenek `MIKRO_YAZIM_SECENEGI` ile aynı (iptal İÇİNDE, kabul / ret DIŞINDA)', () => {
    for (const c of cagrilar) {
      expect(JSON.stringify(JSON.parse(c.govde)), c.senaryo).toBe(c.govde);
      expect(c.zarf, `${c.senaryo} / ${c.yontem}`).toBe(YONTEM_TABLOSU.get(c.yontem)?.zarf === 'icinde');
      expect(c.secenek, c.senaryo).toBe(JSON.stringify(MIKRO_YAZIM_SECENEGI));
    }
    expect(new Set(cagrilar.filter(c => c.yontem === 'EArsivIptalV2').map(c => c.zarf))).toEqual(new Set([true]));
    expect(new Set(cagrilar.filter(c => c.yontem !== 'EArsivIptalV2').map(c => c.zarf))).toEqual(new Set([false]));
  });

  it('gövdelerin kökünde `Mikro` ya da bağlam adı yoktur; sonlu olmayan sayı yoktur (deftere yazılamayan sert hata)', () => {
    expect(sonuc.sertHatalar).toEqual([]);
  });

  it('hesaplanan sapma kümesi = ROTA_ICI_SAPMALARI (eksik, bayat ve yinelenen boş)', () => {
    expect(yazanDefterFarki(sonuc.sapmalar, ROTA_ICI_SAPMALARI)).toEqual({ eksik: [], bayat: [], yinelenen: [] });
  });

  it('defter satırları geçerli ve yalnız bu üç yönteme ait; zarf satırı içermez', () => {
    expect(yazanDefterHatalari(ROTA_ICI_SAPMALARI, new Set(YONTEMLER))).toEqual([]);
    for (const s of ROTA_ICI_SAPMALARI) expect(s.id.split(':')[1], s.id).not.toBe('zarf');
  });

  it('ÇAKIŞMA yok: aynı sapma iki defterde yazılmaz (okuyanların `BILINEN_SAPMALAR`ı ve dilim 1 defteri ile kesişim boş)', () => {
    const diger = new Set([...BILINEN_SAPMALAR, ...YAZAN_SAPMALARI].map(s => s.id));
    expect(ROTA_ICI_SAPMALARI.map(s => s.id).filter(id => diger.has(id))).toEqual([]);
    // Okuyanların defterindeki zarf satırları bu üç yöntemden yalnız kabul ve ret içindir.
    expect(BILINEN_SAPMALAR.filter(s => s.id.endsWith(':zarf') && (YONTEMLER as readonly string[]).includes(s.id.split(':')[0])).map(s => s.id).sort())
      .toEqual(['GelenFaturalarKabulV2:zarf', 'GelenFaturalarRedV2:zarf']);
  });

  it('ondalık değerin `integer` yola gitmesi: bu üç yöntemde bilgi listesi boş', () => {
    expect(sonuc.ondalikIntegerBilgisi).toEqual([]);
  });

  it('iptal gövdesi belgeyle tam uyumlu: e-arşiv iptalinde hiç sapma yok (dört tarih × silme birleşimi dâhil)', () => {
    expect(sonuc.sapmalar.filter(s => s.yontem === 'EArsivIptalV2')).toEqual([]);
  });

  it('gönderilmeyen alanlar (yalnız rapor; sayı sabitlenmez): kabul ve ret belgedeki dizi öğesi yolunu hiç göndermez', () => {
    const eksik = (y: string): string[] => {
      const k = YONTEM_TABLOSU.get(y); const o = OZET.yontemler.find(x => x.ad === y);
      return k && o ? gonderilmeyenAlanlar(k, o, GOVDELER.get(y) ?? []) : ['(yöntem yok)'];
    };
    expect(eksik('EArsivIptalV2')).toEqual([]);
    expect(eksik('GelenFaturalarKabulV2')).toEqual(['EBelge', 'EBelge[]', 'EBelge[].UUID']);
    expect(eksik('GelenFaturalarRedV2').sort()).toEqual(['EBelge', 'EBelge[]', 'EBelge[].RedNedeni', 'EBelge[].UUID']);
  });
});
