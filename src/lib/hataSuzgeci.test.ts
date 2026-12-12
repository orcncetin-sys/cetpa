// @vitest-environment node
/**
 * hataSuzgeci.test.ts — tarayıcı hata bildiriminin kişisel veri süzgeci (YY-1.1, K3).
 *
 * Asıl tehlike iki yönlüdür: (1) süzgeç kaçırırsa e-posta / jeton / kimlik numarası sunucuya yazılır; (2) süzgeç fazla
 * eşleşirse yığın izindeki dosya yolu, paket adı ve `satır:sütun` bozulur ve hata artık teşhis edilemez. Bu yüzden testlerin
 * yarısı «bozulmaz» girdileridir (gerçek Vite çıktısı, geliştirme yığını, paket yolları, sürüm karması, zaman damgası).
 */
import { describe, it, expect } from 'vitest';
import { kisiselVeriSuz, suzVeKirp } from './hataSuzgeci';

const sureOlc = <T,>(f: () => T): { sonuc: T; ms: number } => { const b = performance.now(); const sonuc = f(); return { sonuc, ms: performance.now() - b }; };

describe('bozulmaz: yığın izinin teşhis değeri taşıyan parçaları AYNEN çıkar', () => {
  const AYNEN = [
    // Gerçek Vite çıktısı biçimli yığın (parça adı + karma + satır:sütun)
    'at x (https://app.cetpa.com.tr/assets/MuhasebePage-DXcj3p0a.js:1701:32)',
    'at Object.renderWithHooks (https://app.cetpa.com.tr/assets/AccountingModule-DkF3a9b2.js:1701:32)',
    'TypeError: Cannot read properties of undefined (reading \'localeCompare\')\n    at Array.sort (<anonymous>)\n    at x (https://app.cetpa.com.tr/assets/MuhasebePage-DXcj3p0a.js:1701:32)',
    // node_modules/@scope/paket yolu e-posta DEĞİL
    'at ye (node_modules/@firebase/auth/dist/esm/index-2f2ffe41.js:55:9)',
    'webpack-internal:///./node_modules/@scope/pkg/dist/index.js:5:3',
    // 40 karakterli paket parça adı (Vite parça adı + karma): `/` ve `.` komşusu olduğu için jeton sayılmaz
    'https://app.cetpa.com.tr/assets/PurchasingModuleSupplierComparisonView-Ab3dE9fG.js:10:20',
    'https://app.cetpa.com.tr/assets/abcdefghijklmnopqrstuvwxyz0123456789ABCD.js:1:1',
    // sayılar: 13 haneli zaman damgası, 16 hanelik sürüm karması, harf komşulu kimlikler
    'olay 1765500000000 geldi',
    'surum 0123456789abcdef yüklü',
    'FTR2026000000123 numaralı fatura',
    'CTP-12345678901 kodlu ürün',
    // 9 ve 12 haneli öbek bu adımda süzülmez (sınırlama: yorumda yazılı)
    '123456789 ve 123456789012',
    // uzun ama rakamsız tanımlayıcı (yalnız harf: jeton kuralı rakam ister)
    'renderWithHooksAndTraceUpdatesAndMoreStuffHere is not a function',
    // paket sürümü e-posta değil
    'lodash@4.17.21 yüklenemedi',
    // düz Türkçe cümle
    'Siparişler yüklenirken bir sorun oluştu: şu alan boş olamaz.',
  ];
  for (const girdi of AYNEN) {
    it(JSON.stringify(girdi.slice(0, 70)), () => { expect(kisiselVeriSuz(girdi)).toBe(girdi); });
  }

  it('geliştirme yığını: sorgu atılır ama `:satır:sütun` KALIR', () => {
    expect(kisiselVeriSuz('at App (http://localhost:5173/src/App.tsx?t=1765500000000:431:10)'))
      .toBe('at App (http://localhost:5173/src/App.tsx:431:10)');
    // şemasız yol da (yığın satırı kırpılmış gelebilir)
    expect(kisiselVeriSuz('at App (/src/App.tsx?t=1765500000000:431:10)')).toBe('at App (/src/App.tsx:431:10)');
    // satır:sütunsuz sorgu tümüyle düşer
    expect(kisiselVeriSuz('Failed to fetch dynamically imported module: https://x.cetpa.com.tr/assets/a-1b2c3d4e.js?v=abc&k=1'))
      .toBe('Failed to fetch dynamically imported module: https://x.cetpa.com.tr/assets/a-1b2c3d4e.js');
    // parça (#) da düşer, yol aynen kalır
    expect(kisiselVeriSuz('https://app.cetpa.com.tr/orders#/siparis/ab')).toBe('https://app.cetpa.com.tr/orders');
  });
});

describe('süzülür', () => {
  it('e-posta → «e-posta» (Türkçe harfli yerel kısım ve alt alan adı dâhil)', () => {
    expect(kisiselVeriSuz('Kullanıcı ali.veli@firma.com.tr için izin yok')).toBe('Kullanıcı «e-posta» için izin yok');
    expect(kisiselVeriSuz('{"email":"çağrı+test@mail.cetpa.com.tr","userId":"abc"}')).toBe('{"email":"«e-posta»","userId":"abc"}');
    expect(kisiselVeriSuz('a@b.co ve c_d@e-f.org')).toBe('«e-posta» ve «e-posta»');
  });

  it('jeton → «gizli»: 33+ karakterlik karışık öbek, JWT, Bearer ve Authorization değeri', () => {
    const anahtar = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2a3b4c5d6a7b8c9d0e1f2';           // 64 hane
    expect(anahtar).toHaveLength(64);
    expect(kisiselVeriSuz(`anahtar ${anahtar} geçersiz`)).toBe('anahtar «gizli» geçersiz');
    expect(kisiselVeriSuz(`key=${anahtar}`)).toBe('key=«gizli»');
    const jwt = 'eyJhbGciOiJSUzI1NiIsImtpZCI6IjEyMyJ9.eyJzdWIiOiJ1aWQxMjMiLCJlbWFpbCI6ImFAYi5jb20ifQ.c2lnbmF0dXJlLXZhbHVl';
    expect(kisiselVeriSuz(`token ${jwt} süresi doldu`)).toBe('token «gizli» süresi doldu');
    expect(kisiselVeriSuz('Authorization: Bearer abc.def-ghi_jkl')).toBe('Authorization: «gizli»');
    expect(kisiselVeriSuz('header Bearer kisa-ama-gizli-1234 gitti')).toBe('header Bearer «gizli» gitti');
    // yalnız rakamdan ya da yalnız harften oluşan uzun öbek jeton sayılmaz
    expect(kisiselVeriSuz('x'.repeat(40))).toBe('x'.repeat(40));
    expect(kisiselVeriSuz('9'.repeat(40))).toBe('9'.repeat(40));
  });

  it('10 ve 11 haneli sayı → «numara»; kenarında harf / rakam / tire / ondalık olan bozulmaz', () => {
    expect(kisiselVeriSuz('TC 12345678901 ile')).toBe('TC «numara» ile');
    expect(kisiselVeriSuz('VKN 1234567890.')).toBe('VKN «numara».');
    expect(kisiselVeriSuz('"vkn":"1234567890"')).toBe('"vkn":"«numara»"');
    expect(kisiselVeriSuz('(12345678901)')).toBe('(«numara»)');
    expect(kisiselVeriSuz('süre 1765500000.123 sn')).toBe('süre 1765500000.123 sn');
  });

  it('kullanıcı bilgili adres temizlenir (parola ve kullanıcı adı düşer, adres kalır)', () => {
    expect(kisiselVeriSuz('bağlantı https://kullanici:parola@db.cetpa.com.tr/yol hata')).toBe('bağlantı https://db.cetpa.com.tr/yol hata');
    expect(kisiselVeriSuz('https://tek@host.example/yol')).toBe('https://host.example/yol');
    // yolda geçen @ kullanıcı bilgisi değildir
    expect(kisiselVeriSuz('https://cdn.example/@scope/pkg/index.js:1:2')).toBe('https://cdn.example/@scope/pkg/index.js:1:2');
  });

  it('süzgeç idempotent: ikinci geçiş sonucu değiştirmez', () => {
    const g = 'ali@firma.com 12345678901 Bearer abcdef123456 https://u:p@h.example/x?k=1:2:3';
    const bir = kisiselVeriSuz(g);
    expect(kisiselVeriSuz(bir)).toBe(bir);
    expect(bir).not.toMatch(/ali@|12345678901|abcdef123456|u:p@|k=1/);
  });
});

describe('girdi türü ve sınır', () => {
  it('metin olmayan ve boş girdi → boş dizge', () => {
    for (const g of [undefined, null, 0, 12345678901, true, {}, [], ['a@b.co'], () => 'a@b.co', Symbol('x')]) expect(kisiselVeriSuz(g)).toBe('');
    expect(kisiselVeriSuz('')).toBe('');
  });

  it('suzVeKirp: ÖNCE süzer SONRA kırpar — sınırda kesilen e-posta / jeton süzgeçten kaçmaz', () => {
    const e = 'ali.veli@firma.com';
    const ham = 'x'.repeat(10) + ' ' + e;
    // Sınır e-postanın ortasına düşer: önce kırpılsaydı `…ali.veli@fir` kalırdı.
    const sonuc = suzVeKirp(ham, 18);
    expect(sonuc).not.toContain('@');
    expect(sonuc).toBe(('x'.repeat(10) + ' «e-posta»').slice(0, 18));
    // jeton için aynı
    const anahtar = 'a1'.repeat(20);
    expect(suzVeKirp(`k ${anahtar}`, 10)).toBe('k «gizli»');
  });

  it('suzVeKirp: yüksek vekil çiftin yarısı bırakılmaz; metin olmayan → boş', () => {
    const emoji = '😀';                                                // 2 kod birimi
    expect(suzVeKirp('ab' + emoji, 3)).toBe('ab');
    expect(suzVeKirp('ab' + emoji, 4)).toBe('ab' + emoji);
    expect(suzVeKirp(undefined, 10)).toBe('');
    expect(suzVeKirp('abc', 0)).toBe('');
  });
});

describe('doğrusal zamanlı: 16 KB\'lık en kötü girdilerde 50 ms altında', () => {
  const KB16 = 16 * 1024;
  const girdiler: Record<string, string> = {
    'tek harf': 'a'.repeat(KB16),
    'tek rakam': '1'.repeat(KB16),
    'rakam+harf karışık': 'a1'.repeat(KB16 / 2),
    'at işareti seli': 'a@'.repeat(KB16 / 2),
    'nokta ve at': 'a.b@'.repeat(KB16 / 4),
    'e-posta benzeri uzun': ('x'.repeat(60) + '@' + 'y.'.repeat(30)).repeat(Math.ceil(KB16 / 120)).slice(0, KB16),
    'adres seli': 'http://a:b@'.repeat(KB16 / 11),
    'sorgu seli': ('https://h.example/a.js?' + 'q=1&'.repeat(20)).repeat(Math.ceil(KB16 / 100)).slice(0, KB16),
    'tire ve alt çizgi öbeği': ('ab-_'.repeat(8) + '/').repeat(KB16 / 33),
    'bearer seli': 'Bearer '.repeat(KB16 / 7),
    'eyJ seli': 'eyJ.'.repeat(KB16 / 4),
    'rakam ve nokta': '12345678901.'.repeat(KB16 / 12),
    'tek uzun öbek (dosya sorgusu taraması her konumdan başlamasın)': 'a'.repeat(KB16),
    'uzantılı öbek seli': 'a.js '.repeat(KB16 / 5),
    'uzantı + soru işareti seli': 'a.js?'.repeat(KB16 / 5),
    'yalnız nokta': '.'.repeat(KB16),
  };
  for (const [ad, g] of Object.entries(girdiler)) {
    it(ad, () => {
      expect(g.length).toBeLessThanOrEqual(KB16);
      const { ms } = sureOlc(() => kisiselVeriSuz(g));
      expect(ms, `${ad}: ${ms.toFixed(1)} ms`).toBeLessThan(50);
    });
  }
  it('girdi çok büyükse (1 MB) süzgeç ilk bölümle sınırlıdır ve yine hızlıdır', () => {
    const { ms } = sureOlc(() => kisiselVeriSuz('a@b.co '.repeat(150_000)));
    expect(ms).toBeLessThan(100);
  });
});
