// @vitest-environment node
/**
 * istemciHatasiBelgesi.test.ts — tarayıcı hata bildiriminin sunucu tarafı gövde kuralları (YY-1.1, K2) ve eski şema eşlemesi (K6).
 * Saf işlevler: HTTP yok. Gerçek zincirdeki karşılığı `istemciHatasi.zincir.test.ts`.
 */
import { describe, it, expect } from 'vitest';
import { istemciHatasiBelgesi, eskiSemayiEsle, turKovasi, bildirimKovasi, DIS_ROL_KAYDI_SQL, BEKCI_CEKIRDEK_SQL } from './istemciHatasiBelgesi';
import { EXTERNAL_ROLES, STAFF_ROLES } from '../lib/rbac';
import { HATA_ALAN_SINIRLARI } from '../lib/istemciHatasi';
import { TOP_LEVEL_TABS } from '../lib/topLevelTabs';

const KIMLIK = { companyId: 'CETPA', userId: 'uid-1', rol: 'Admin' };
const gecerli = { tur: 'react-sinir', ileti: 'boom', yigin: 'at x (https://h.example/a.js:1:2)', sekme: 'muhasebe', altSekme: 'mizan', surum: '0123456789abcdef', yol: '/muhasebe', tarayici: 'UA/1' };
const kur = (govde: unknown) => istemciHatasiBelgesi(govde, KIMLIK);
const belge = (govde: unknown) => { const r = kur(govde); if (!r.ok) throw new Error(`beklenmedik ret: ${r.hata}`); return r.belge; };

describe('gövde kuralları', () => {
  it('düz nesne değilse ret: dizi, null, metin, sayı, undefined', () => {
    for (const g of [[], [1], null, undefined, 'metin', 7, true, () => ({})]) {
      const r = kur(g);
      expect(r.ok, String(g)).toBe(false);
    }
  });

  it('ileti ve yigin ikisi de boşsa ret (yalnızca boşluk, yalnızca süzülünce boşalan değil, metin olmayan dâhil)', () => {
    for (const g of [{}, { tur: 'error' }, { ileti: '', yigin: '' }, { ileti: '   ', yigin: '\n\t' }, { ileti: 5, yigin: {} }, { ileti: null, yigin: [] }]) {
      expect(kur(g).ok, JSON.stringify(g)).toBe(false);
    }
    // biri doluysa geçer
    expect(kur({ ileti: 'x' }).ok).toBe(true);
    expect(kur({ yigin: 'x' }).ok).toBe(true);
  });

  it('meşru kayıt: alanlar olduğu gibi, kimlik sunucudan damgalanır, e-posta alanı yok', () => {
    const b = belge(gecerli);
    expect(b).toMatchObject({ ...gecerli, bilesenYigini: '', kaynak: '', companyId: 'CETPA', userId: 'uid-1', rol: 'Admin' });
    expect(Object.keys(b).sort()).toEqual(['altSekme', 'bilesenYigini', 'companyId', 'ileti', 'kaynak', 'rol', 'sekme', 'surum', 'tarayici', 'tur', 'timestamp', 'userId', 'yigin', 'yol'].sort());
    expect(b.timestamp).toEqual({ _seconds: expect.any(Number), _nanoseconds: expect.any(Number) });
  });

  it('istemcinin gönderdiği companyId / userId / rol / userEmail / timestamp yok sayılır; beyaz liste dışı alan yazılmaz', () => {
    const b = belge({ ...gecerli, companyId: 'BASKA', userId: 'baska-uid', rol: 'Admin2', userEmail: 'a@b.co', email: 'a@b.co', timestamp: 'x', extra: { a: 1 }, __proto__: { x: 1 }, kind: 'error', message: 'm' });
    expect(b).toMatchObject({ companyId: 'CETPA', userId: 'uid-1', rol: 'Admin' });
    expect(JSON.stringify(b)).not.toMatch(/BASKA|baska-uid|a@b\.co|Admin2|"extra"|"kind"|"message"|"email"/);
    expect(b.timestamp).not.toBe('x');
  });
});

describe('alan kuralları', () => {
  it('tur: kapalı küme; bilinmeyen ve metin olmayan `diger`', () => {
    for (const t of ['error', 'unhandledrejection', 'react-sinir', 'sessiz', 'parca']) expect(belge({ ...gecerli, tur: t }).tur).toBe(t);
    for (const t of ['sse-stream-down', 'ERROR', '', undefined, 5, null, {}, 'react-sinir ']) expect(belge({ ...gecerli, tur: t }).tur, String(t)).toBe('diger');
  });

  it('sekme: TOP_LEVEL_TABS üyesi ya da `diger` (kimlik, etiket değil)', () => {
    for (const t of TOP_LEVEL_TABS) expect(belge({ ...gecerli, sekme: t }).sekme).toBe(t);
    for (const t of ['Muhasebe', 'muhasebe/mizan', '', undefined, 3, '<script>', 'a'.repeat(500)]) expect(belge({ ...gecerli, sekme: t }).sekme, String(t)).toBe('diger');
  });

  it('altSekme: yalnız [a-z0-9_-], en çok 64; uymayan boş', () => {
    expect(belge({ ...gecerli, altSekme: 'e-fatura_2' }).altSekme).toBe('e-fatura_2');
    expect(belge({ ...gecerli, altSekme: 'a'.repeat(64) }).altSekme).toHaveLength(64);
    for (const a of ['a'.repeat(65), 'Mizan', 'mi zan', 'mizan!', 'şirket', '', 3, null, undefined, '../x']) expect(belge({ ...gecerli, altSekme: a }).altSekme, String(a)).toBe('');
  });

  it('surum: yalnız 16 haneli küçük harfli onaltılık; değilse boş, uydurulmaz', () => {
    expect(belge({ ...gecerli, surum: 'abcdef0123456789' }).surum).toBe('abcdef0123456789');
    for (const s of ['ABCDEF0123456789', '0123456789abcde', '0123456789abcdef0', 'xyz', '', 5, null, undefined]) expect(belge({ ...gecerli, surum: s }).surum, String(s)).toBe('');
  });

  it('yol: yalnız pathname — sorgu ve parça atılır, tam adres pathname\'e iner, ≤ 200', () => {
    expect(belge({ ...gecerli, yol: '/muhasebe?invite=ABC123#x' }).yol).toBe('/muhasebe');
    // YY-1.3: alt sekme parçası taşınır (Muhasebe'de menü kimliği).
    expect(belge({ ...gecerli, yol: '/muhasebe/banka-mutabakat' }).yol).toBe('/muhasebe/banka-mutabakat');
    expect(belge({ ...gecerli, yol: '/crm/musteriler?x=1' }).yol).toBe('/crm/musteriler');
    expect(belge({ ...gecerli, yol: 'https://app.cetpa.com.tr/orders?track=T1' }).yol).toBe('/orders');
    expect(belge({ ...gecerli, yol: '/' + 'a'.repeat(400) }).yol).toHaveLength(HATA_ALAN_SINIRLARI.yol);
    for (const y of ['', 'muhasebe', 5, null, undefined, '?x=1']) expect(belge({ ...gecerli, yol: y }).yol, String(y)).toBe('');
  });

  it('alanlar kırpılır (sınırlar paylaşılan sabitten)', () => {
    const b = belge({ ileti: 'i'.repeat(5000), yigin: 'y'.repeat(9000), bilesenYigini: 'b'.repeat(9000), kaynak: 'k'.repeat(900), tarayici: 't'.repeat(900) });
    expect([b.ileti.length, b.yigin.length, b.bilesenYigini.length, b.kaynak.length, b.tarayici.length])
      .toEqual([HATA_ALAN_SINIRLARI.ileti, HATA_ALAN_SINIRLARI.yigin, HATA_ALAN_SINIRLARI.bilesenYigini, HATA_ALAN_SINIRLARI.kaynak, HATA_ALAN_SINIRLARI.tarayici]);
    expect(HATA_ALAN_SINIRLARI).toMatchObject({ ileti: 1000, yigin: 3000, bilesenYigini: 2000, altSekme: 64, yol: 200, kaynak: 200, tarayici: 300 });
  });

  it('metin olmayan metin alanları boş kalır, kaydı düşürmez', () => {
    const b = belge({ ileti: 'var', yigin: 5, bilesenYigini: {}, kaynak: ['x'], tarayici: null });
    expect(b).toMatchObject({ ileti: 'var', yigin: '', bilesenYigini: '', kaynak: '', tarayici: '' });
  });
});

describe('süz → kırp sırası ve kişisel veri', () => {
  it('ileti / yığın / bileşen yığını / kaynak / yol süzülür; tarayıcı kimliği süzgeçten geçmez', () => {
    const b = belge({
      ileti: 'izin yok: ali@firma.com', yigin: 'at x (https://a:b@h.example/x.js?k=1:5:6)', bilesenYigini: 'in Foo 12345678901',
      kaynak: 'https://h.example/a.js?t=9:1:2', tarayici: 'UA ali@firma.com', yol: '/orders/12345678901',
    });
    expect(b.ileti).toBe('izin yok: «e-posta»');
    expect(b.yigin).toBe('at x (https://h.example/x.js:5:6)');
    expect(b.bilesenYigini).toBe('in Foo «numara»');
    expect(b.kaynak).toBe('https://h.example/a.js:1:2');
    expect(b.yol).toBe('/orders/«numara»');
    expect(b.tarayici).toBe('UA ali@firma.com');           // tarayıcı kimliği olduğu gibi (süzgeç iletiler içindir)
  });

  it('sınırda kesilecek e-posta önce süzülür (kırpmadan sonra yarım e-posta kalmaz)', () => {
    const ileti = 'x'.repeat(HATA_ALAN_SINIRLARI.ileti - 5) + ' ali.veli@firma.com';
    const b = belge({ ileti });
    expect(b.ileti).not.toContain('@');
    expect(b.ileti).toBe(('x'.repeat(HATA_ALAN_SINIRLARI.ileti - 5) + ' «e-posta»').slice(0, HATA_ALAN_SINIRLARI.ileti));
  });

  it('süzülünce boşalan ileti yine de yazılır (yığın doluysa) — yalnız ham boşluk reddedilir', () => {
    expect(kur({ ileti: 'ali@firma.com', yigin: '' }).ok).toBe(true);
  });
});

describe('turKovasi: günlük tavan kovası', () => {
  it('çekirdek = error, unhandledrejection, react-sinir; gürültü = sessiz, parca, diger', () => {
    expect(['error', 'unhandledrejection', 'react-sinir'].map(turKovasi)).toEqual(['cekirdek', 'cekirdek', 'cekirdek']);
    expect(['sessiz', 'parca', 'diger'].map(turKovasi)).toEqual(['gurultu', 'gurultu', 'gurultu']);
    expect(turKovasi('bilinmeyen')).toBe('gurultu');
    expect(turKovasi(undefined)).toBe('gurultu');
  });
});

describe('bildirimKovasi + dış rol SQL (D1-a): dış rol tek kaynaktan', () => {
  it('iç rolde tür belirler; dış rolde `tur` ne olursa olsun gürültü', () => {
    for (const rol of STAFF_ROLES) {
      expect(bildirimKovasi('error', rol), rol).toBe('cekirdek');
      expect(bildirimKovasi('sessiz', rol), rol).toBe('gurultu');
    }
    for (const rol of EXTERNAL_ROLES) for (const tur of ['error', 'unhandledrejection', 'react-sinir', 'sessiz']) {
      expect(bildirimKovasi(tur, rol), `${rol}/${tur}`).toBe('gurultu');
    }
    expect(bildirimKovasi('error', '')).toBe('cekirdek');                  // rolsüz / eski kayıt: türe göre
    expect(bildirimKovasi('error', undefined)).toBe('cekirdek');
  });
  it('SQL dış rol listesi EXTERNAL_ROLES\'tan türer (elle liste yok) ve bekçi çekirdeği bunu dışlar', () => {
    for (const rol of EXTERNAL_ROLES) expect(DIS_ROL_KAYDI_SQL).toContain(`'${rol}'`);
    for (const rol of STAFF_ROLES) expect(DIS_ROL_KAYDI_SQL).not.toContain(`'${rol}'`);
    expect(BEKCI_CEKIRDEK_SQL).toContain(`NOT ${DIS_ROL_KAYDI_SQL}`);
  });
});

describe('eskiSemayiEsle: eski kayıtlar (kind / message / url / userEmail) geriye dönük okunur, e-posta ASLA dönmez', () => {
  const ESKI = {
    kind: 'error', message: 'Bir hata: ali@firma.com', stack: 'at x (https://app.cetpa.com.tr/assets/a-1b2c3d4e.js:1:2)', url: 'https://app.cetpa.com.tr/muhasebe',
    userAgent: 'Mozilla/5.0', userId: 'u1', userEmail: 'ali@firma.com', source: 'https://app.cetpa.com.tr/assets/a-1b2c3d4e.js:1:2', companyId: 'CETPA',
    timestamp: { _seconds: 1765500000, _nanoseconds: 0 },
  };
  it('kind → tur, message → ileti, stack → yigin, url → yol (yalnız pathname), userAgent → tarayici, source → kaynak', () => {
    const k = eskiSemayiEsle('id1', ESKI, '2026-12-12T08:00:00.000Z');
    expect(k).toEqual({
      id: 'id1', zaman: '2026-12-12T08:00:00.000Z', tur: 'error', ileti: 'Bir hata: «e-posta»', yigin: ESKI.stack, bilesenYigini: '',
      sekme: 'bilinmiyor', altSekme: '', surum: 'bilinmiyor', yol: '/muhasebe', kaynak: ESKI.source, tarayici: 'Mozilla/5.0',
    });
    expect(JSON.stringify(k)).not.toMatch(/ali@|userEmail|u1/);
  });
  it('bilinen eski kind değerleri: sse-stream-down / firestore-listener → sessiz; tanınmayan → diger', () => {
    expect(eskiSemayiEsle('a', { ...ESKI, kind: 'unhandledrejection' }, 'z').tur).toBe('unhandledrejection');
    expect(eskiSemayiEsle('a', { ...ESKI, kind: 'sse-stream-down' }, 'z').tur).toBe('sessiz');
    expect(eskiSemayiEsle('a', { ...ESKI, kind: 'firestore-listener' }, 'z').tur).toBe('sessiz');
    expect(eskiSemayiEsle('a', { ...ESKI, kind: 'garip' }, 'z').tur).toBe('diger');
    expect(eskiSemayiEsle('a', { ...ESKI, kind: undefined }, 'z').tur).toBe('diger');
  });
  it('yeni şemalı kayıt olduğu gibi okunur (sekme / sürüm doluysa kendisi, boşsa `bilinmiyor`); e-posta alanı varsa atılır', () => {
    const yeni = { ...gecerli, bilesenYigini: 'in X', kaynak: '', companyId: 'CETPA', userId: 'u', rol: 'Admin', userEmail: 'a@b.co' };
    const k = eskiSemayiEsle('n1', yeni, 'z');
    expect(k).toMatchObject({ tur: 'react-sinir', ileti: 'boom', sekme: 'muhasebe', altSekme: 'mizan', surum: '0123456789abcdef', yol: '/muhasebe', bilesenYigini: 'in X' });
    expect(JSON.stringify(k)).not.toMatch(/a@b\.co|userEmail|companyId/);
    expect(eskiSemayiEsle('n2', { ...yeni, surum: '', sekme: '' }, 'z')).toMatchObject({ sekme: 'bilinmiyor', surum: 'bilinmiyor' });
  });
  it('bozuk / eksik veri düşürmez: metin olmayan alanlar boş, url ayrıştırılamazsa boş yol', () => {
    expect(eskiSemayiEsle('b', { kind: 5, message: {}, stack: [], url: 'bozuk adres' }, 'z')).toMatchObject({ tur: 'diger', ileti: '', yigin: '', yol: '' });
    expect(eskiSemayiEsle('b', null as unknown as Record<string, unknown>, 'z')).toMatchObject({ tur: 'diger', ileti: '' });
  });
});
