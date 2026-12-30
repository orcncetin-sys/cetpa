import { beforeEach, describe, expect, it, vi } from 'vitest';

const authFetch = vi.hoisted(() => vi.fn());
vi.mock('./authFetch', () => ({ authFetch }));

import { kararVer, talepAc, talepleriAl } from './onayIstemcisi';

const yanit = (kod: number, govde: unknown): Response => new Response(typeof govde === 'string' ? govde : JSON.stringify(govde), { status: kod });
const TALEP = { type: 'other' as const, title: 'Uydurma talep', description: '' };
const KAYIT = { id: 't1', type: 'other', title: 'Uydurma talep', status: 'pending' };
/** İsteğin `(adres, seçenekler)` çifti. */
const istek = (i = 0): [string, RequestInit | undefined] => authFetch.mock.calls[i] as [string, RequestInit | undefined];

beforeEach(() => { authFetch.mockReset(); });

describe('istek biçimi', () => {
  it('talepAc: POST, `Content-Type`, gövde verildiği gibi', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, id: 't1' }));
    await expect(talepAc(TALEP)).resolves.toEqual({ ok: true, id: 't1' });
    expect(istek()[0]).toBe('/api/onay/talep');
    expect(istek()[1]?.method).toBe('POST');
    expect(istek()[1]?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(istek()[1]?.body))).toEqual(TALEP);
  });

  it.each([
    ['notlu', 'Uydurma not', { karar: 'approved', not: 'Uydurma not' }],
    ['notsuz', undefined, { karar: 'approved' }],
    ['boş not', '', { karar: 'approved' }],
    ['yalnız boşluk', '  \n ', { karar: 'approved' }],
  ])('kararVer (%s): gövde TAM `{ karar, not? }`', async (_ad, not, govde) => {
    authFetch.mockResolvedValue(yanit(200, { success: true, status: 'approved' }));
    await expect(kararVer('t1', 'approved', not)).resolves.toEqual({ ok: true, status: 'approved' });
    expect(istek()[0]).toBe('/api/onay/t1/karar');
    expect(istek()[1]?.method).toBe('POST');
    expect(istek()[1]?.headers).toEqual({ 'Content-Type': 'application/json' });
    expect(JSON.parse(String(istek()[1]?.body))).toStrictEqual(govde);
  });

  it('kararVer: kimlik adrese kodlanarak girer', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, status: 'rejected' }));
    await kararVer('a/b?c', 'rejected');
    expect(istek()[0]).toBe('/api/onay/a%2Fb%3Fc/karar');
  });

  it('talepleriAl: gövdesiz GET; kayıtlar olduğu gibi döner', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, talepler: [KAYIT] }));
    await expect(talepleriAl()).resolves.toEqual({ ok: true, talepler: [KAYIT] });
    expect(authFetch.mock.calls).toEqual([['/api/onay/talepler']]);
  });
});

const ISLEVLER = [
  ['talepAc', () => talepAc(TALEP), 'Onay talebi açılamadı.'],
  ['kararVer', () => kararVer('t1', 'approved'), 'Karar kaydedilemedi.'],
  ['talepleriAl', () => talepleriAl(), 'Talepler alınamadı.'],
] as const;

describe.each(ISLEVLER)('%s — hata yolları (asla fırlatmaz)', (_ad, cagir, sabit) => {
  it('sunucunun `error` metni ve HTTP durumu taşınır', async () => {
    authFetch.mockResolvedValue(yanit(409, { success: false, error: 'Talep bu duruma geçirilemez.' }));
    await expect(cagir()).resolves.toEqual({ ok: false, hata: 'Talep bu duruma geçirilemez.', durum: 409 });
  });
  it.each([
    ['boş gövde', 403, '{}'],
    ['JSON olmayan gövde', 502, '<html>'],
    ['`error` metin değil', 500, '{"error":{"a":1}}'],
    ['2xx ama JSON değil', 200, '<html>'],
    ['2xx ama `null`', 200, 'null'],
    ['2xx ama `success` yok', 200, '{"id":"t1","status":"approved","talepler":[]}'],
    ['2xx ama beklenen alan yok', 200, '{"success":true}'],
  ])('%s → sabit metin, başarı değil', async (_d, kod, govde) => {
    authFetch.mockResolvedValue(yanit(kod, govde));
    await expect(cagir()).resolves.toEqual({ ok: false, hata: sabit, durum: kod });
  });
  it('2xx dışı durumda başarı biçimli gövde de başarı sayılmaz', async () => {
    authFetch.mockResolvedValue(yanit(500, { success: true, id: 't1', status: 'approved', talepler: [] }));
    await expect(cagir()).resolves.toEqual({ ok: false, hata: sabit, durum: 500 });
  });
  it('ağ hatası: fırlatmaz, `durum` yok', async () => {
    authFetch.mockRejectedValue(new TypeError('ağ yok'));
    await expect(cagir()).resolves.toStrictEqual({ ok: false, hata: 'Sunucuya ulaşılamadı; yeniden deneyin.' });
  });
});

describe('biçimsiz 2xx alanları', () => {
  it('talepAc: boş ya da metin olmayan `id` başarı değil', async () => {
    for (const id of ['', 5, null]) {
      authFetch.mockResolvedValueOnce(yanit(200, { success: true, id }));
      expect((await talepAc(TALEP)).ok, String(id)).toBe(false);
    }
  });
  it('kararVer: karar kümesi dışındaki `status` başarı değil', async () => {
    authFetch.mockResolvedValue(yanit(200, { success: true, status: 'pending' }));
    expect((await kararVer('t1', 'approved')).ok).toBe(false);
  });
  it('talepleriAl: dizi olmayan ya da kimliksiz kayıt taşıyan yanıt başarı değil', async () => {
    for (const talepler of [{}, [null], [{ title: 'kimliksiz' }]]) {
      authFetch.mockResolvedValueOnce(yanit(200, { success: true, talepler }));
      expect((await talepleriAl()).ok, JSON.stringify(talepler)).toBe(false);
    }
  });
});
