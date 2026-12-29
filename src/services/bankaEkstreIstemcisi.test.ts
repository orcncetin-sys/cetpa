/**
 * bankaEkstreIstemcisi.test.ts — ekstre yükleme ve geri alma istekleri (şartname «banka hareketleri ekstreden» BE6).
 * Gerçek `authFetch` ve gerçek `methodTunnel` koşar; yalnız ağ (`fetch`) sahtedir.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { ekstreIceAktar, ekstrePartisiGeriAl, type EkstreGovdesi } from './bankaEkstreIstemcisi';

const GOVDE: EkstreGovdesi = {
  accountId: 'hesap-1',
  dosyaAdi: 'ornek.csv',
  satirlar: [{ tarih: '2026-01-05', tutar: -12.5, bakiye: 87.5, aciklama: 'Örnek ödeme' }],
};
const PARTI = '00000000-0000-4000-8000-000000000000';

const yanit = (durum: number, govde: unknown) =>
  new Response(typeof govde === 'string' ? govde : JSON.stringify(govde), { status: durum });

function ag(sonuc: Response | Error) {
  const sahte = vi.fn((_adres: unknown, _init?: RequestInit) =>
    sonuc instanceof Error ? Promise.reject(sonuc) : Promise.resolve(sonuc));
  vi.stubGlobal('fetch', sahte);
  return sahte;
}

afterEach(() => vi.unstubAllGlobals());

describe('ekstreIceAktar', () => {
  const BASARI = { success: true, eklenen: 1, zatenVar: 0, parti: PARTI, ilkTarih: '2026-01-05', sonTarih: '2026-01-05' };

  it('POST + Content-Type application/json + JSON gövde; başarı alanları döner', async () => {
    const sahte = ag(yanit(200, BASARI));
    const s = await ekstreIceAktar(GOVDE);
    expect(sahte).toHaveBeenCalledTimes(1);
    const [adres, init] = sahte.mock.calls[0];
    expect(adres).toBe('/api/banka/ekstre-ice-aktar');
    expect(init?.method).toBe('POST');
    expect((init?.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual(GOVDE);
    expect(s).toEqual({ ok: true, eklenen: 1, zatenVar: 0, parti: PARTI, ilkTarih: '2026-01-05', sonTarih: '2026-01-05' });
  });

  it('sunucunun hata metni varsa o döner', async () => {
    ag(yanit(422, { success: false, error: 'Banka hesabının para birimi yok.' }));
    expect(await ekstreIceAktar(GOVDE)).toEqual({ ok: false, hata: 'Banka hesabının para birimi yok.', durum: 422 });
  });

  it('413: sabit metin (sunucu / IIS gövdesi ne derse desin), iki dilde', async () => {
    ag(yanit(413, { success: false, error: 'Gövde çok büyük (en çok 4 MB).' }));
    expect(await ekstreIceAktar(GOVDE)).toEqual({ ok: false, hata: 'Dosya çok büyük; ekstreyi döneme bölün.', durum: 413 });
    ag(yanit(413, '<html></html>'));
    expect(await ekstreIceAktar(GOVDE, 'en')).toEqual({ ok: false, hata: 'File too large; split the statement by period.', durum: 413 });
  });

  it('ağ hatasında fırlatmaz', async () => {
    ag(new TypeError('Failed to fetch'));
    const s = await ekstreIceAktar(GOVDE);
    expect(s).toEqual({ ok: false, hata: 'Sunucuya ulaşılamadı; yeniden deneyin.' });
  });

  it('metinsiz ret ve okunamayan 2xx gövdesi başarı sayılmaz', async () => {
    ag(yanit(500, '<html></html>'));
    expect(await ekstreIceAktar(GOVDE)).toEqual({ ok: false, hata: 'Ekstre içe aktarılamadı.', durum: 500 });
    ag(yanit(200, '<html></html>'));
    expect(await ekstreIceAktar(GOVDE, 'en')).toEqual({ ok: false, hata: 'The statement could not be imported.', durum: 200 });
    ag(yanit(200, { success: true }));
    expect((await ekstreIceAktar(GOVDE)).ok).toBe(false);
  });
});

describe('200 + success: false', () => {
  it('bütün alanlar dolu olsa da başarı sayılmaz (iki işlevde de)', async () => {
    ag(yanit(200, { success: false, eklenen: 1, zatenVar: 0, parti: PARTI, ilkTarih: '2026-01-05', sonTarih: '2026-01-05' }));
    expect(await ekstreIceAktar(GOVDE)).toEqual({ ok: false, hata: 'Ekstre içe aktarılamadı.', durum: 200 });
    ag(yanit(200, { success: false, silinen: 3 }));
    expect(await ekstrePartisiGeriAl(PARTI)).toEqual({ ok: false, hata: 'Yükleme geri alınamadı.', durum: 200 });
  });
});

describe('ekstrePartisiGeriAl', () => {
  it('tünelli: POST + X-Cetpa-Method: DELETE, gövde {}', async () => {
    const sahte = ag(yanit(200, { success: true, silinen: 3 }));
    const s = await ekstrePartisiGeriAl(PARTI);
    const [adres, init] = sahte.mock.calls[0];
    expect(adres).toBe(`/api/banka/ekstre-partisi/${PARTI}`);
    expect(init?.method).toBe('POST');
    const basliklar = init?.headers as Record<string, string>;
    expect(basliklar['X-Cetpa-Method']).toBe('DELETE');
    expect(basliklar['Content-Type']).toBe('application/json');
    expect(init?.body).toBe('{}');
    expect(s).toEqual({ ok: true, silinen: 3 });
  });

  it('ret ve ağ hatası: fırlatmaz', async () => {
    ag(yanit(403, { error: 'Yetkiniz yok.' }));
    expect(await ekstrePartisiGeriAl(PARTI)).toEqual({ ok: false, hata: 'Yetkiniz yok.', durum: 403 });
    ag(new TypeError('Failed to fetch'));
    expect(await ekstrePartisiGeriAl(PARTI, 'en')).toEqual({ ok: false, hata: 'Could not reach the server; try again.' });
    ag(yanit(200, {}));
    expect(await ekstrePartisiGeriAl(PARTI)).toEqual({ ok: false, hata: 'Yükleme geri alınamadı.', durum: 200 });
  });
});
