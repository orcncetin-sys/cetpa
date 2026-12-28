// @vitest-environment node
/**
 * hizSayaci.test.ts — hız sayacının saf çekirdeği ve ara katman birimi (sahte istek / yanıt). Zincirdeki «istek 200»
 * iddiası ölçümün isteği düşürmediğini kanıtlamaz (ölçüm yanıt gittikten sonra koşar); o kanıt buradadır.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import type { NextFunction, Request, Response } from 'express';
import {
  ANAHTAR_TAVANI, HizSayaci, KOVA_ORANI, KOVA_SAYISI, KOVA_SURUMU, SONUC_4XX, SONUC_5XX, SONUC_KOPAN,
  hizOlcer, hizSayaci, kovaNo, kovaUstSiniri, sinifla, yuzdelik,
} from './hizSayaci';

describe('kovalar', () => {
  it('sabitler', () => {
    expect([KOVA_ORANI, KOVA_SURUMU, KOVA_SAYISI]).toEqual([1.1, 1, 117]);
    expect([SONUC_4XX, SONUC_5XX, SONUC_KOPAN]).toEqual([-4, -5, -1]);
  });

  it('kovaNo sınırları', () => {
    expect(kovaNo(0)).toBe(0);
    expect(kovaNo(1)).toBe(0);
    expect(kovaNo(1.1)).toBe(1);
    expect(kovaNo(1.1000001)).toBe(2);
    expect(kovaNo(57_565)).toBe(115);
    expect(kovaNo(57_566)).toBe(116);
    expect(kovaNo(63_322)).toBe(116);
    expect(kovaNo(1e9)).toBe(116);
  });

  it('ölçü olmayan süre kovaya girmez', () => {
    for (const x of [NaN, Infinity, -Infinity, -1, -0.001]) expect(kovaNo(x), String(x)).toBeNull();
  });

  it('her kovanın üst sınırı kendi kovasına döner', () => {
    for (let no = 0; no < KOVA_SAYISI; no++) expect(kovaNo(kovaUstSiniri(no)), `kova ${no}`).toBe(no);
  });
});

describe('yuzdelik', () => {
  const dagilim = (sureler: number[]): Map<number, number> => {
    const m = new Map<number, number>();
    for (const s of sureler) {
      const k = kovaNo(s);
      if (k === null) throw new Error(`kovasız süre: ${s}`);
      const onceki = m.get(k);
      m.set(k, onceki === undefined ? 1 : onceki + 1);
    }
    return m;
  };

  it('bilinen dağılımda hata en çok %10', () => {
    const m = dagilim(Array.from({ length: 1000 }, (_, i) => i + 2));
    for (const [p, gercek] of [[0.5, 501], [0.95, 951]]) {
      const olcu = yuzdelik(m, p);
      if (olcu === null) throw new Error('yüzdelik yok');
      expect(Math.abs(olcu - gercek) / gercek, `p${p}`).toBeLessThanOrEqual(0.1);
    }
  });

  it('az örnekte hüküm yok: p50 için 20, p95 için 100', () => {
    expect(yuzdelik(dagilim(Array<number>(19).fill(50)), 0.5)).toBeNull();
    expect(yuzdelik(dagilim(Array<number>(20).fill(50)), 0.5)).not.toBeNull();
    expect(yuzdelik(dagilim(Array<number>(99).fill(50)), 0.95)).toBeNull();
    expect(yuzdelik(dagilim(Array<number>(100).fill(50)), 0.95)).not.toBeNull();
    expect(yuzdelik(new Map(), 0.5)).toBeNull();
  });

  it('özel kodlar (4xx, 5xx, kopan) örnek sayılmaz', () => {
    const m = dagilim(Array<number>(20).fill(50));
    const yalin = yuzdelik(m, 0.5);
    for (const kod of [SONUC_4XX, SONUC_5XX, SONUC_KOPAN]) m.set(kod, 10_000);
    expect(yuzdelik(m, 0.5)).toBe(yalin);
    expect(yuzdelik(m, 0.95)).toBeNull();
  });

  it('son kovada ara değer yok: alt sınır döner', () => {
    expect(yuzdelik(new Map([[116, 100]]), 0.5)).toBe(kovaUstSiniri(115));
    expect(yuzdelik(new Map([[116, 100]]), 0.95)).toBe(kovaUstSiniri(115));
  });
});

describe('sinifla', () => {
  const s = (yontem: string, desen: string | null, koleksiyon?: unknown) => sinifla({ yontem, desen, koleksiyon });

  it('/api/db: okuma / yazma, koleksiyon etiketi, artırma ve koşullu yazma eki', () => {
    expect(s('GET', '/api/db/:coll', 'orders')).toEqual({ sinif: 'db-okuma', etiket: 'GET orders' });
    expect(s('HEAD', '/api/db/:coll/:id', 'orders')).toEqual({ sinif: 'db-okuma', etiket: 'GET orders' });
    expect(s('PUT', '/api/db/:coll/:id', 'orders')).toEqual({ sinif: 'db-yazma', etiket: 'PUT orders' });
    expect(s('PATCH', '/api/db/:coll/:id/increment', 'orders')).toEqual({ sinif: 'db-yazma', etiket: 'PATCH orders+artir' });
    expect(s('PATCH', '/api/db/:coll/:id/cas', 'orders')).toEqual({ sinif: 'db-yazma', etiket: 'PATCH orders+cas' });
  });

  it('gerçek koleksiyonlar tanınır; uydurma, büyük harfli ve tanımsız ad `diger`', () => {
    for (const ad of ['users', 'settings', 'userPrefs', 'notifications', 'orders']) {
      expect(s('GET', '/api/db/:coll', ad)?.etiket, ad).toBe(`GET ${ad}`);
    }
    for (const ad of ['uydurma-koleksiyon', 'Orders', 'x'.repeat(500), undefined, 7, ['orders']]) {
      expect(s('POST', '/api/db/:coll', ad)?.etiket, String(ad)).toBe('POST diger');
    }
  });

  it('akış ölçülmez; rota yoksa `eslesmedi`', () => {
    expect(s('GET', '/api/db/stream')).toBeNull();
    expect(s('GET', null)).toEqual({ sinif: 'eslesmedi', etiket: 'GET' });
    expect(sinifla({ yontem: 'HEAD' })).toEqual({ sinif: 'eslesmedi', etiket: 'GET' });
  });

  it.each([
    ['sistem', 'GET', '/api/health'],
    ['sistem', 'GET', '/api/surum'],
    ['sistem', 'POST', '/api/istemci-hatasi'],
    ['sistem', 'GET', '/api/ops/summary'],
    ['sistem', 'POST', '/api/shopify/webhook'],
    ['sistem', 'POST', '/api/stripe/webhook'],
    ['oturum', 'POST', '/api/db/session'],
    ['oturum', 'POST', '/api/db/session/logout'],
    ['oturum', 'POST', '/api/mfa/verify'],
    ['oturum', 'POST', '/api/magaza/panel/oturum'],
    ['oturum', 'POST', '/api/magaza/bayi/cikis'],
    ['okuma', 'GET', '/api/shopify/baglanti'],
    ['okuma', 'GET', '/api/settings/exchange-rates'],
    ['dis-sistem', 'POST', '/api/settings/exchange-rates'],
    ['dis-sistem', 'GET', '/api/exchange-rates/at'],
    ['dis-sistem', 'POST', '/api/shopify/baglanti'],
    ['toplu-is', 'POST', '/api/mikro/import/stok'],
    ['toplu-is', 'POST', '/api/ops/stok-kod-gocu/uygula'],
    ['toplu-is', 'POST', '/api/shopify/sync'],
    ['toplu-is', 'POST', '/api/superadmin/tenants/:companyId/backup'],
    ['dis-sistem', 'POST', '/api/mikro/fatura/kaydet'],
    ['dis-sistem', 'POST', '/api/shopify/draft-order'],
    ['dis-sistem', 'GET', '/api/integrations/health'],
    ['dis-sistem', 'POST', '/api/admin/invite'],
    ['dis-sistem', 'POST', '/api/superadmin/tenants/:companyId/payment-link'],
    ['okuyan-post', 'POST', '/api/magaza/siparis-durumu'],
    // «Tam desen» girdileri alt yola taşmaz.
    ['dis-sistem', 'GET', '/api/shopify/baglanti/alt'],
    ['ic-yazma', 'POST', '/api/admin/invite/alt'],
    ['okuma', 'GET', '/api/reports/summary'],
    ['okuma', 'GET', '/api/track/:orderId'],
    ['ic-yazma', 'POST', '/api/admin/users'],
    ['ic-yazma', 'POST', '/api/magaza/siparis-talebi'],
    ['ic-yazma', 'POST', '/api/hitler'],
  ] as const)('%s ← %s %s', (sinif, yontem, desen) => {
    expect(s(yontem, desen)).toEqual({ sinif, etiket: `${yontem} ${desen}` });
  });

  it('etiket en çok 120 karakter; aşan `diger`', () => {
    const tam = `/api/${'a'.repeat(111)}`; // «GET » + 116 = 120
    expect(s('GET', tam)?.etiket).toBe(`GET ${tam}`);
    expect(s('GET', `${tam}a`)?.etiket).toBe('diger');
  });
});

describe('HizSayaci', () => {
  it('aynı anahtar toplanır; bosalt boşaltır; geriKoy toplamı korur', () => {
    const h = new HizSayaci();
    h.kaydet('okuma', 'GET /api/x', 3);
    h.kaydet('okuma', 'GET /api/x', 3);
    h.kaydet('okuma', 'GET /api/x', SONUC_4XX);
    const ilk = h.bosalt();
    expect(ilk).toEqual([
      { sinif: 'okuma', etiket: 'GET /api/x', kova: 3, adet: 2 },
      { sinif: 'okuma', etiket: 'GET /api/x', kova: SONUC_4XX, adet: 1 },
    ]);
    expect(h.anahtarSayisi).toBe(0);
    expect(h.bosalt()).toEqual([]);
    h.kaydet('okuma', 'GET /api/x', 3);
    h.geriKoy(ilk);
    expect(h.bosalt().find(r => r.kova === 3)?.adet).toBe(3);
  });

  it('geçersiz süre atılır ve sayılır', () => {
    const h = new HizSayaci();
    h.kaydet('okuma', 'GET /api/x', kovaNo(NaN));
    expect(h.atilan).toBe(1);
    expect(h.bosalt()).toEqual([]);
  });

  it('anahtar tavanı: yeni anahtar `diger`e yazılır, sayı kaybolmaz', () => {
    const h = new HizSayaci();
    for (let i = 0; i < ANAHTAR_TAVANI; i++) h.kaydet('okuma', `e${i}`, 1);
    h.kaydet('okuma', 'tasan-1', 1);
    h.kaydet('okuma', 'tasan-2', 1);
    h.kaydet('okuma', 'e0', 1);
    expect(h.anahtarSayisi).toBe(ANAHTAR_TAVANI + 1);
    const satirlar = h.bosalt();
    expect(satirlar.find(r => r.etiket === 'diger')?.adet).toBe(2);
    expect(satirlar.find(r => r.etiket === 'e0')?.adet).toBe(2);
    expect(satirlar.reduce((t, r) => t + r.adet, 0)).toBe(ANAHTAR_TAVANI + 3);
  });
});

describe('hizOlcer (sahte istek / yanıt)', () => {
  afterEach(() => { vi.restoreAllMocks(); hizSayaci.bosalt(); });

  const kur = (istek: Record<string, unknown>, durum = 200) => {
    const res = Object.assign(new EventEmitter(), { statusCode: durum });
    const next = vi.fn();
    hizOlcer(istek as unknown as Request, res as unknown as Response, next as NextFunction);
    return { res, next };
  };
  const yazma = () => ({ method: 'PATCH', baseUrl: '', route: { path: '/api/db/:coll/:id' }, params: { coll: 'orders', id: 'x' } });

  it('finish → süre kovası', () => {
    vi.spyOn(performance, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1100);
    const { res, next } = kur(yazma());
    expect(next).toHaveBeenCalledTimes(1);
    res.emit('finish');
    expect(hizSayaci.bosalt()).toEqual([{ sinif: 'db-yazma', etiket: 'PATCH orders', kova: kovaNo(100), adet: 1 }]);
  });

  it('durum kodu: 4xx ve 5xx özel koda yazılır', () => {
    for (const [durum, kod] of [[400, SONUC_4XX], [429, SONUC_4XX], [500, SONUC_5XX], [503, SONUC_5XX]]) {
      kur(yazma(), durum).res.emit('finish');
      expect(hizSayaci.bosalt().map(r => r.kova), String(durum)).toEqual([kod]);
    }
  });

  it('finish gelmeden close → kopan', () => {
    kur(yazma()).res.emit('close');
    expect(hizSayaci.bosalt().map(r => r.kova)).toEqual([SONUC_KOPAN]);
  });

  it('ikisi de gelirse TEK kayıt', () => {
    const { res } = kur(yazma());
    res.emit('finish');
    res.emit('close');
    const satirlar = hizSayaci.bosalt();
    expect(satirlar).toHaveLength(1);
    expect(satirlar[0].adet).toBe(1);
    expect(satirlar[0].kova).toBeGreaterThanOrEqual(0);
  });

  it('etiket yanıt sonunda okunur; baseUrl küçük harfe çevrilir; ham yol ve sorgu girmez', () => {
    const istek: Record<string, unknown> = { method: 'POST', baseUrl: '', params: {}, path: '/ham-yol', originalUrl: '/ham-yol?q=1' };
    const { res } = kur(istek);
    istek.baseUrl = '/API/Magaza';
    istek.route = { path: '/siparis-durumu' };
    res.emit('finish');
    expect(hizSayaci.bosalt().map(r => [r.sinif, r.etiket])).toEqual([['okuyan-post', 'POST /api/magaza/siparis-durumu']]);
  });

  it('rota eşleşmediyse `eslesmedi`; akış sayılmaz', () => {
    kur({ method: 'GET', baseUrl: '', path: '/yok/kimlik-123' }, 404).res.emit('finish');
    kur({ method: 'GET', baseUrl: '', route: { path: '/api/db/stream' }, params: {} }).res.emit('close');
    expect(hizSayaci.bosalt()).toEqual([{ sinif: 'eslesmedi', etiket: 'GET', kova: SONUC_4XX, adet: 1 }]);
  });

  it('sayaç fırlatsa da yanıt yolu fırlatmaz ve next çağrılmıştır', () => {
    const casus = vi.spyOn(hizSayaci, 'kaydet').mockImplementation(() => { throw new Error('sayaç bozuk'); });
    const { res, next } = kur(yazma());
    expect(() => res.emit('finish')).not.toThrow();
    expect(() => res.emit('close')).not.toThrow();
    expect(casus).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledTimes(1);
  });

  it('dinleyici kurulamasa da next çağrılır', () => {
    const next = vi.fn();
    const res = { once: () => { throw new Error('bozuk yanıt nesnesi'); } };
    expect(() => hizOlcer(yazma() as unknown as Request, res as unknown as Response, next as NextFunction)).not.toThrow();
    expect(next).toHaveBeenCalledTimes(1);
  });
});
