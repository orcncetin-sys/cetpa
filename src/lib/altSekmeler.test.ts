// @vitest-environment node
/**
 * altSekmeler.test.ts — YY-1.3 K1 + K2: alt sekme adresi haritası (tablo güdümlü) ve menü çiti.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { TOP_LEVEL_TABS } from './topLevelTabs';
import { MUHASEBE_MENU } from './muhasebeMenu';
import { SATIN_ALMA_MENU } from './satinAlmaMenu';
import {
  ADMIN_SEKMELERI, ADRES_ADLARI, ALT_SEKMELER, ALT_SEKMELI_USTLER, CRM_SEKMELERI, ESKI_ADRESLER, LOJISTIK_SEKMELERI, MUHASEBE_KIMLIKLERI, RAPOR_SEKMELERI,
  adminSekmesiMi, altSekmeMi, altSekmeliUstMu, crmSekmesiMi, kanonikYol, lojistikSekmesiMi, muhasebeDurumunuKimliktenBul,
  muhasebeKimliginiDurumdanBul, raporSekmesiMi, satinAlmaSekmesiMi, sekmedenYol, yoldanSekme,
} from './altSekmeler';
import { kaynakDosyalari, kodSatirlari, SRC_KOK } from '../test/kaynakTarama';

const AYRI_USTLER = ['ebelge', 'vergi', 'finance', 'dunning', 'holding', 'gelirtanima'];
const TUM_CIFTLER = ALT_SEKMELI_USTLER.flatMap(ust => ALT_SEKMELER[ust].kimlikler.map(alt => ({ ust, alt })));

describe('harita: kümeler', () => {
  it('altı alt sekmeli üst sekme; hepsi TOP_LEVEL_TABS üyesi; varsayılan kendi listesinde', () => {
    expect([...ALT_SEKMELI_USTLER].sort()).toEqual(['admin', 'crm', 'lojistik', 'muhasebe', 'reports', 'satin-alma']);
    for (const ust of ALT_SEKMELI_USTLER) {
      expect(TOP_LEVEL_TABS.has(ust), ust).toBe(true);
      expect(ALT_SEKMELER[ust].kimlikler, ust).toContain(ALT_SEKMELER[ust].varsayilan);
    }
  });

  it('boyutlar: CRM 11, Lojistik 12, Muhasebe 45 (tekil), Satın Alma 8, Raporlar 7, Admin 8', () => {
    expect(CRM_SEKMELERI).toHaveLength(11);
    expect(LOJISTIK_SEKMELERI).toHaveLength(12);
    // 2026-12-31 (menü grup 4): «KDV Analizi» ve «KDV Mutabakat» «KDV»nin içine birleşti → 47 − 2.
    expect(MUHASEBE_KIMLIKLERI).toHaveLength(45);
    expect(new Set(MUHASEBE_KIMLIKLERI).size).toBe(45);
    expect(ALT_SEKMELER['satin-alma'].kimlikler).toHaveLength(8);
    expect(RAPOR_SEKMELERI).toHaveLength(7);
    expect(ADMIN_SEKMELERI).toHaveLength(8);
    for (const ust of ALT_SEKMELI_USTLER) expect(new Set(ALT_SEKMELER[ust].kimlikler).size, ust).toBe(ALT_SEKMELER[ust].kimlikler.length);
  });

  it('Muhasebe ve Satın Alma listeleri menü kaynaklarından TÜRER', () => {
    expect([...ALT_SEKMELER.muhasebe.kimlikler]).toEqual(MUHASEBE_MENU.filter(m => m.target.kind !== 'app').map(m => m.id));
    expect([...ALT_SEKMELER['satin-alma'].kimlikler]).toEqual(SATIN_ALMA_MENU.map(m => m.key));
  });

  it('kimliklerde nokta, eğik çizgi, büyük harf, boşluk yok (uzantılı yol sunucuda 404 verir)', () => {
    for (const { ust, alt } of TUM_CIFTLER) expect(alt, `${ust}/${alt}`).toMatch(/^[a-z][a-z0-9_-]*$/);
  });

  it('alt kimlik kümesi TOP_LEVEL_TABS\'e EKLENMEMİŞ (yalnız dört kimlik üst sekmeyle çakışır)', () => {
    const cakisanlar = [...new Set(TUM_CIFTLER.map(c => c.alt))].filter(a => TOP_LEVEL_TABS.has(a)).sort();
    expect(cakisanlar).toEqual(['b2b', 'crm', 'ik', 'lojistik']);   // /crm/b2b, /reports/crm, /reports/ik, /reports/lojistik
    expect(TOP_LEVEL_TABS.has('leads')).toBe(false);
    expect(TOP_LEVEL_TABS.has('mizan')).toBe(false);
  });
});

describe('harita: sekmedenYol → yoldanSekme gidiş-dönüş', () => {
  it.each(TUM_CIFTLER.map(c => [`${c.ust}/${c.alt}`, c.ust, c.alt]))('%s', (_ad, ust, alt) => {
    const yol = sekmedenYol({ ust, alt });
    expect(yoldanSekme(yol)).toEqual({ ust, alt });
    expect(kanonikYol(yol)).toBe(yol);
  });

  it('varsayılan çift ek parça ÜRETMEZ', () => {
    for (const ust of ALT_SEKMELI_USTLER) expect(sekmedenYol({ ust, alt: ALT_SEKMELER[ust].varsayilan }), ust).toBe(`/${ust}`);
    expect(sekmedenYol({ ust: 'crm', alt: 'leads' })).toBe('/crm');
    expect(sekmedenYol({ ust: 'muhasebe', alt: 'faturalar' })).toBe('/muhasebe');
  });

  it('varsayılan dışı çift tek ek parça üretir', () => {
    expect(sekmedenYol({ ust: 'crm', alt: 'musteriler' })).toBe('/crm/musteriler');
    expect(sekmedenYol({ ust: 'lojistik', alt: 'depo' })).toBe('/lojistik/depo');
    expect(sekmedenYol({ ust: 'muhasebe', alt: 'mizan' })).toBe('/muhasebe/mizan');
    expect(sekmedenYol({ ust: 'satin-alma', alt: 'satin-butce' })).toBe('/satin-alma/butce');
    expect(sekmedenYol({ ust: 'reports', alt: 'analitik' })).toBe('/reports/analitik');
    expect(sekmedenYol({ ust: 'admin', alt: 'tenants' })).toBe('/admin/musteri-yonetimi');
  });

  it('bilinmeyen / boş alt ve alt sekmesi olmayan üst sekme ek parça üretmez; pano `/`', () => {
    expect(sekmedenYol({ ust: 'crm', alt: 'yok' })).toBe('/crm');
    expect(sekmedenYol({ ust: 'crm', alt: '' })).toBe('/crm');
    expect(sekmedenYol({ ust: 'orders', alt: 'magaza' })).toBe('/orders');
    expect(sekmedenYol({ ust: 'dashboard', alt: '' })).toBe('/');
  });
});

describe('harita: yoldanSekme / kanonikYol — kurallı biçime indirgeme (K1)', () => {
  it.each([
    ['/', '/'],
    ['/dashboard', '/'],
    ['/dashboard/x', '/'],
    ['/crm', '/crm'],
    ['/crm/', '/crm'],
    ['/crm/leads', '/crm'],                          // açık yazılmış varsayılan
    ['/crm/yok', '/crm'],                            // bilinmeyen alt sekme
    ['/crm/Musteriler', '/crm'],                     // alt kimlik büyük / küçük harf duyarlı
    ['/crm/musteriler/12', '/crm/musteriler'],       // üçüncü parça
    ['/crm/musteriler/', '/crm/musteriler'],
    ['/orders/xyz', '/orders'],                      // alt listesi olmayan üst sekme
    ['/ebelge/e-fatura', '/ebelge'],
    ['/muhasebe/faturalar', '/muhasebe'],
    ['/muhasebe/ebelge', '/muhasebe'],               // ayrı üst sekme alt sekme DEĞİL
    ['/muhasebe/kasa', '/muhasebe/kasa'],            // iç sekme `kasa` menüde VAR (menüde olmayan, `muhasebeTab === 'kasa'` durumudur)
    ['/muhasebe/banka', '/muhasebe/banka'],          // ERP «Banka & Kasa»
    ['/muhasebe/banka-mutabakat', '/muhasebe/banka-mutabakat'],   // rapor
  ])('%s → %s', (yol, beklenen) => {
    expect(kanonikYol(yol)).toBe(beklenen);
  });

  it('üst sekme tanınmıyorsa null (kanca dokunmaz): bilinmeyen, genel sayfa, mağaza yolları, büyük harf', () => {
    for (const yol of ['/xyz', '/xyz/abc', '/privacy', '/privacy/x', '/magaza-panel-baglan', '/magaza-bayi-baglan', '/CRM']) {
      expect(yoldanSekme(yol).ust, yol).toBeNull();
      expect(kanonikYol(yol), yol).toBeNull();
    }
  });

  it('sorgu ve parça yok sayılır', () => {
    expect(yoldanSekme('/muhasebe/mizan?x=1#a')).toEqual({ ust: 'muhasebe', alt: 'mizan' });
    expect(yoldanSekme('/orders?kaynak=magaza')).toEqual({ ust: 'orders', alt: '' });
  });

  it('alt sekme yoksa ya da bilinmiyorsa alt = VARSAYILAN; alt sekmesi olmayan üst sekmede alt boş', () => {
    expect(yoldanSekme('/crm')).toEqual({ ust: 'crm', alt: 'leads' });
    expect(yoldanSekme('/lojistik/yok')).toEqual({ ust: 'lojistik', alt: 'sevkiyat' });
    expect(yoldanSekme('/admin')).toEqual({ ust: 'admin', alt: 'overview' });
    expect(yoldanSekme('/')).toEqual({ ust: 'dashboard', alt: '' });
    expect(yoldanSekme('/orders')).toEqual({ ust: 'orders', alt: '' });
  });

  it('üst kimlikle çakışan dört alt adres doğru çözülür', () => {
    expect(yoldanSekme('/reports/crm')).toEqual({ ust: 'reports', alt: 'crm' });
    expect(yoldanSekme('/reports/lojistik')).toEqual({ ust: 'reports', alt: 'lojistik' });
    expect(yoldanSekme('/reports/ik')).toEqual({ ust: 'reports', alt: 'ik' });
    expect(yoldanSekme('/crm/b2b')).toEqual({ ust: 'crm', alt: 'b2b' });
    // ... ve üst sekme olarak ayrı kalırlar
    expect(yoldanSekme('/ik')).toEqual({ ust: 'ik', alt: '' });
    expect(yoldanSekme('/b2b')).toEqual({ ust: 'b2b', alt: '' });
  });

  it('aynı ekranın iki grupta görünmesi iki ayrı adrestir', () => {
    expect(yoldanSekme('/lojistik/transfer')).toEqual({ ust: 'lojistik', alt: 'transfer' });
    expect(yoldanSekme('/muhasebe/transfer')).toEqual({ ust: 'muhasebe', alt: 'transfer' });
    for (const k of ['transfer', 'giden_irsaliye', 'gelen_irsaliye']) {
      expect(sekmedenYol({ ust: 'lojistik', alt: k })).not.toBe(sekmedenYol({ ust: 'muhasebe', alt: k }));
    }
  });
});

describe('harita: Türkçe adres adları (TA1–TA4)', () => {
  const ADLAR: Array<[string, string, string]> = [
    ['satin-alma', 'suppliers', 'tedarikciler'], ['satin-alma', 'scorecard', 'tedarikci-performansi'], ['satin-alma', 'satin-butce', 'butce'],
    ['crm', 'tickets', 'destek-talepleri'], ['crm', 'pipeline', 'firsatlar'],
    ['muhasebe', 'warehouses', 'depo-tanimlari'], ['muhasebe', 'ar-aging', 'alacak-yaslandirma'],
    ['muhasebe', 'ap', 'borc-yonetimi'],
    ['admin', 'users', 'kullanicilar'], ['admin', 'access', 'erisim-yonetimi'], ['admin', 'auditlog', 'denetim-kaydi'],
    ['admin', 'system', 'sistem'], ['admin', 'company', 'sirket'], ['admin', 'tenants', 'musteri-yonetimi'],
  ];
  const tablo = () => Object.entries(ADRES_ADLARI).flatMap(([ust, adlar]) => Object.entries(adlar ?? {}).map(([kimlik, ad]) => [ust, kimlik, ad]));

  it('tablo şartnamedeki on dört satırdır', () => {
    expect(tablo().sort()).toEqual([...ADLAR].sort());
    expect(ESKI_ADRESLER).toEqual({ muhasebe: {
      'tahsilat-takip': 'tahsilat', 'kar-zarar': 'gelir', pnl: 'gelir', 'kdv-analiz': 'kdv', 'kdv-mutabakat': 'kdv',
    } });
  });

  it.each(ADLAR)('%s/%s → «%s»: yeni ad yazılır ve kimliğe çözülür; eski adres aynı sekmeyi açar, kurallı biçimi yenisidir', (ust, kimlik, ad) => {
    expect(sekmedenYol({ ust, alt: kimlik })).toBe(`/${ust}/${ad}`);
    expect(yoldanSekme(`/${ust}/${ad}`)).toEqual({ ust, alt: kimlik });
    expect(yoldanSekme(`/${ust}/${kimlik}`)).toEqual({ ust, alt: kimlik });
    expect(kanonikYol(`/${ust}/${kimlik}`)).toBe(`/${ust}/${ad}`);
  });

  it('yeni adlar ASCII küçük harf, rakam ve tire; aynı üst sekmede kimlik, başka ad ya da eski adres anahtarıyla çakışmaz', () => {
    for (const [ust, kimlik, ad] of tablo()) {
      const u = ust as keyof typeof ALT_SEKMELER;
      expect(ad, ad).toMatch(/^[a-z][a-z0-9-]*$/);
      expect(altSekmeMi(u, kimlik), `${ust}/${kimlik}`).toBe(true);
      expect(altSekmeMi(u, ad), `${ust}/${ad}`).toBe(false);
      expect(Object.keys(ESKI_ADRESLER[u] ?? {}), `${ust}/${ad}`).not.toContain(ad);
      expect(Object.values(ADRES_ADLARI[u] ?? {}).filter(a => a === ad), `${ust}/${ad}`).toHaveLength(1);
      expect(kimlik).not.toBe(ALT_SEKMELER[u].varsayilan);
    }
  });

  it('çözümleme üst sekmeye göredir: genel ters tablo yok', () => {
    expect(yoldanSekme('/crm/siparisler')).toEqual({ ust: 'crm', alt: 'siparisler' });
    expect(yoldanSekme('/satin-alma/tedarikciler')).toEqual({ ust: 'satin-alma', alt: 'suppliers' });
    expect(yoldanSekme('/reports/genel')).toEqual({ ust: 'reports', alt: 'genel' });
    expect(yoldanSekme('/muhasebe/tedarikciler')).toEqual({ ust: 'muhasebe', alt: 'tedarikciler' });
    expect(yoldanSekme('/crm/tedarikciler')).toEqual({ ust: 'crm', alt: 'leads' });
    expect(yoldanSekme('/crm/butce')).toEqual({ ust: 'crm', alt: 'leads' });
  });

  it('`ESKI_ADRESLER`: artık yazılmayan adres parçası yaşayan kimliği açar; kurallı yol yeni addır', () => {
    const tabloEski = ESKI_ADRESLER as Record<string, Record<string, string>>;
    tabloEski['satin-alma'] = { 'eski-tedarikci': 'suppliers' };
    try {
      expect(yoldanSekme('/satin-alma/eski-tedarikci')).toEqual({ ust: 'satin-alma', alt: 'suppliers' });
      expect(kanonikYol('/satin-alma/eski-tedarikci')).toBe('/satin-alma/tedarikciler');
      expect(yoldanSekme('/crm/eski-tedarikci')).toEqual({ ust: 'crm', alt: 'leads' });
    } finally {
      delete tabloEski['satin-alma'];
    }
  });

  it('nesne ilk örneğinin üyeleri adres sayılmaz', () => {
    for (const p of ['constructor', 'toString', '__proto__']) expect(yoldanSekme(`/satin-alma/${p}`), p).toEqual({ ust: 'satin-alma', alt: 'pos' });
  });
});

describe('harita: Muhasebe eski adres takma adları (menüden kaldırılan kimlik)', () => {
  const takmaAdlar = () => Object.entries(ESKI_ADRESLER.muhasebe ?? {});

  it('tablo boş değil ve `tahsilat-takip → tahsilat` satırını taşır', () => {
    expect(takmaAdlar()).toContainEqual(['tahsilat-takip', 'tahsilat']);
  });

  it('her anahtar menüde YOK (ayrı üst sekmeler dâhil), her değer yaşayan alt kimlik; eski adres yeni kimliği açar', () => {
    for (const [eski, yeni] of takmaAdlar()) {
      expect(MUHASEBE_MENU.map(m => m.id), eski).not.toContain(eski);
      expect(MUHASEBE_KIMLIKLERI, yeni).toContain(yeni);
      expect(yoldanSekme(`/muhasebe/${eski}`).alt, eski).toBe(yeni);
    }
    expect(kanonikYol('/muhasebe/tahsilat-takip')).toBe('/muhasebe/tahsilat');
    expect(kanonikYol('/muhasebe/tahsilat-takip?x=1')).toBe('/muhasebe/tahsilat');
  });

  it('eski kimlik yalnız adres çözümünde tanınır: kimlik olarak bilinmez, adres üretmez, başka üst sekmede geçmez', () => {
    expect(altSekmeMi('muhasebe', 'tahsilat-takip')).toBe(false);
    expect(muhasebeDurumunuKimliktenBul('tahsilat-takip')).toBeNull();
    expect(sekmedenYol({ ust: 'muhasebe', alt: 'tahsilat-takip' })).toBe('/muhasebe');
    expect(yoldanSekme('/crm/tahsilat-takip')).toEqual({ ust: 'crm', alt: 'leads' });
  });

  it('prototip adı takma ad sayılmaz; bilinmeyen kimlik varsayılana düşer', () => {
    for (const p of ['constructor', 'toString', '__proto__', 'yok']) {
      expect(yoldanSekme(`/muhasebe/${p}`), p).toEqual({ ust: 'muhasebe', alt: 'faturalar' });
    }
  });

  it.each(['kar-zarar', 'pnl'])('kalkan «P & L» adresi `/muhasebe/%s` «Gelir/Gider»i açar; menüde P & L yok', (eski) => {
    expect(takmaAdlar()).toContainEqual([eski, 'gelir']);
    expect(yoldanSekme(`/muhasebe/${eski}`)).toEqual({ ust: 'muhasebe', alt: 'gelir' });
    expect(kanonikYol(`/muhasebe/${eski}`)).toBe('/muhasebe/gelir');
    expect(altSekmeMi('muhasebe', eski)).toBe(false);
    expect(muhasebeDurumunuKimliktenBul(eski)).toBeNull();
    expect(MUHASEBE_MENU.filter(m => m.id === 'pnl' || m.tr === 'P & L')).toEqual([]);
    expect(MUHASEBE_MENU.find(m => m.id === 'gelir')).toMatchObject({ target: { kind: 'accounting', tab: 'gelir' } });
  });

  it.each(['kdv-analiz', 'kdv-mutabakat'])('kalkan KDV raporu `/muhasebe/%s` «KDV» iç sekmesini açar; menüde tek KDV girişi', (eski) => {
    expect(takmaAdlar()).toContainEqual([eski, 'kdv']);
    expect(yoldanSekme(`/muhasebe/${eski}`)).toEqual({ ust: 'muhasebe', alt: 'kdv' });
    expect(kanonikYol(`/muhasebe/${eski}`)).toBe('/muhasebe/kdv');
    expect(altSekmeMi('muhasebe', eski)).toBe(false);
    expect(muhasebeDurumunuKimliktenBul(eski)).toBeNull();
    expect(MUHASEBE_MENU.filter(m => m.tr === 'KDV Analizi' || m.tr === 'KDV Mutabakat')).toEqual([]);
    expect(MUHASEBE_MENU.find(m => m.id === 'kdv')).toMatchObject({ target: { kind: 'accounting', tab: 'kdv' } });
  });

  it('menü: «Tahsilat Takibi» girişi yok; «Tahsilat» aynı kimlik, ad, hedef ve yerde', () => {
    expect(MUHASEBE_MENU.filter(m => m.id === 'tahsilat-takip' || m.tr === 'Tahsilat Takibi')).toEqual([]);
    const i = MUHASEBE_MENU.findIndex(m => m.id === 'tahsilat');
    expect(MUHASEBE_MENU[i]).toMatchObject({ tr: 'Tahsilat', en: 'Collections', target: { kind: 'accounting', tab: 'tahsilat' } });
    expect([MUHASEBE_MENU[i - 1]?.id, MUHASEBE_MENU[i + 1]?.id]).toEqual(['cekler', 'kasa']);
  });
});

describe('harita: Muhasebe menü kimliği ↔ durum çifti', () => {
  const MENUDE_OLMAYAN = ['kasa', 'sabit-kiymet', 'maliyet'];

  it('45 kimliğin hepsi durum çiftine çevrilir ve geri aynı kimliği verir', () => {
    for (const kimlik of MUHASEBE_KIMLIKLERI) {
      const d = muhasebeDurumunuKimliktenBul(kimlik);
      expect(d, kimlik).not.toBeNull();
      expect(muhasebeKimliginiDurumdanBul(d!.muhasebeTab, d!.muhasebeAccountingTab ?? 'faturalar'), kimlik).toBe(kimlik);
    }
  });

  it('iç sekme kimliği → (genel, iç sekme); rapor kimliği → (rapor, iç sekmeye dokunmaz)', () => {
    expect(muhasebeDurumunuKimliktenBul('mizan')).toEqual({ muhasebeTab: 'genel', muhasebeAccountingTab: 'mizan' });
    expect(muhasebeDurumunuKimliktenBul('bilanco')).toEqual({ muhasebeTab: 'bilanco' });
  });

  it('`banka` (ERP) ile `banka-mutabakat` (rapor) ayrışır; tahsilat, kdv, butce için de', () => {
    expect(muhasebeDurumunuKimliktenBul('banka')).toEqual({ muhasebeTab: 'genel', muhasebeAccountingTab: 'banka' });
    expect(muhasebeDurumunuKimliktenBul('banka-mutabakat')).toEqual({ muhasebeTab: 'banka' });
    expect(muhasebeKimliginiDurumdanBul('banka', 'faturalar')).toBe('banka-mutabakat');
    expect(muhasebeKimliginiDurumdanBul('genel', 'banka')).toBe('banka');
    expect(muhasebeKimliginiDurumdanBul('tahsilat', '')).toBe('');
    expect(muhasebeKimliginiDurumdanBul('kdv', '')).toBe('');   // «KDV Analizi» rapor girişi kalktı (menü grup 4)
    expect(muhasebeKimliginiDurumdanBul('butce', '')).toBe('butce-plan');
    expect(muhasebeKimliginiDurumdanBul('genel', 'tahsilat')).toBe('tahsilat');
  });

  it('rapor hedefinin TEK sahibi vardır (menüde aynı hedefi gösteren ikinci rapor ögesi yok)', () => {
    const hedefler = MUHASEBE_MENU.filter(m => m.target.kind === 'muhasebe').map(m => m.target.tab);
    expect(new Set(hedefler).size).toBe(hedefler.length);
    expect(hedefler).toHaveLength(21);   // menü grup 4: iki KDV raporu «KDV» iç sekmesine birleşti
  });

  it('menüde olmayan durum ek parça ÜRETMEZ (`/muhasebe`); varsayılan durum da', () => {
    for (const t of MENUDE_OLMAYAN) expect(muhasebeKimliginiDurumdanBul(t, 'faturalar'), t).toBe('');
    expect(muhasebeKimliginiDurumdanBul('genel', 'listede-olmayan')).toBe('');
    expect(muhasebeKimliginiDurumdanBul('genel', '')).toBe('');
    expect(muhasebeKimliginiDurumdanBul('genel', 'faturalar')).toBe('faturalar');
    expect(sekmedenYol({ ust: 'muhasebe', alt: muhasebeKimliginiDurumdanBul('kasa', 'faturalar') })).toBe('/muhasebe');
    expect(sekmedenYol({ ust: 'muhasebe', alt: muhasebeKimliginiDurumdanBul('genel', 'faturalar') })).toBe('/muhasebe');
  });

  it('altı ayrı üst sekme kimliği alt sekme olarak BİLİNMEYENDİR; kendi adreslerinde kalırlar', () => {
    for (const k of AYRI_USTLER) {
      expect(muhasebeDurumunuKimliktenBul(k), k).toBeNull();
      expect(muhasebeKimligiMiKontrol(k), k).toBe(false);
      expect(altSekmeMi('muhasebe', k), k).toBe(false);
      expect(yoldanSekme(`/muhasebe/${k}`), k).toEqual({ ust: 'muhasebe', alt: 'faturalar' });
      expect(yoldanSekme(`/${k}`), k).toEqual({ ust: k, alt: '' });
    }
  });

  it('tanınmayan kimlik null', () => {
    expect(muhasebeDurumunuKimliktenBul('yok')).toBeNull();
    expect(muhasebeDurumunuKimliktenBul('')).toBeNull();
    expect(muhasebeDurumunuKimliktenBul('sabit-kiymet')).toBeNull();   // menü kimliği `sabit_kiymet` (alt çizgi); tireli ad yalnız durum
    expect(muhasebeDurumunuKimliktenBul('maliyet')).toBeNull();
  });
});

function muhasebeKimligiMiKontrol(k: string): boolean { return (MUHASEBE_KIMLIKLERI as readonly string[]).includes(k); }

describe('harita: tip koruyucuları', () => {
  it('birleşim tipi koruyucuları kendi kümesini tanır, ötekini reddeder', () => {
    expect(crmSekmesiMi('leads')).toBe(true);
    expect(crmSekmesiMi('depo')).toBe(false);
    expect(lojistikSekmesiMi('depo')).toBe(true);
    expect(lojistikSekmesiMi('leads')).toBe(false);
    expect(raporSekmesiMi('analitik')).toBe(true);
    expect(raporSekmesiMi('overview')).toBe(false);
    expect(adminSekmesiMi('tenants')).toBe(true);
    expect(adminSekmesiMi('analitik')).toBe(false);
    expect(satinAlmaSekmesiMi('pos')).toBe(true);
    expect(satinAlmaSekmesiMi('leads')).toBe(false);
    expect(altSekmeliUstMu('crm')).toBe(true);
    expect(altSekmeliUstMu('orders')).toBe(false);
    expect(altSekmeliUstMu('constructor')).toBe(false);
    expect(altSekmeliUstMu(undefined)).toBe(false);
    for (const g of [crmSekmesiMi, lojistikSekmesiMi, raporSekmesiMi, adminSekmesiMi, satinAlmaSekmesiMi]) {
      expect(g(null)).toBe(false);
      expect(g(5)).toBe(false);
    }
  });
});

// ── Menü çiti (K2): kaynaktaki sabit alt sekme kimlikleri haritada olmalı ─────────────────────────────────────────────
describe('menü çiti: kaynaktaki sabit kimlikler haritada', () => {
  const KAYNAKLAR = kaynakDosyalari(SRC_KOK).map(yol => ({ yol, satirlar: kodSatirlari(yol) }));
  const CAGRI = /\bset(Crm|Lojistik|Admin|AppReports|PurchasingSub|MuhasebeAccounting|Muhasebe)Tab\(\s*'([^']+)'/g;
  const UST: Record<string, readonly string[] | undefined> = {
    Crm: ALT_SEKMELER.crm.kimlikler, Lojistik: ALT_SEKMELER.lojistik.kimlikler, Admin: ALT_SEKMELER.admin.kimlikler,
    AppReports: ALT_SEKMELER.reports.kimlikler, PurchasingSub: ALT_SEKMELER['satin-alma'].kimlikler,
  };
  /** Menüde olmayan durumlar (çitte adıyla istisna) + `genel` (iç sekmeye geçiş durumu). */
  const MUHASEBE_DURUMLARI = new Set<string>(['genel', 'kasa', 'sabit-kiymet', 'maliyet']);

  const cagrilar = KAYNAKLAR.flatMap(({ yol, satirlar }) => satirlar.flatMap(({ n, kod }) =>
    [...kod.matchAll(CAGRI)].map(m => ({ site: `${yol.slice(SRC_KOK.length + 1)}:${n}`, tur: m[1], kimlik: m[2] }))));

  it('en az 40 çağrı bulunur (tarama kendini kör etmedi)', () => {
    expect(cagrilar.length).toBeGreaterThanOrEqual(40);
  });

  it('setCrmTab / setLojistikTab / setAdminTab / setAppReportsTab / setPurchasingSubTab sabitleri ilgili haritada', () => {
    const eksik = cagrilar.filter(c => UST[c.tur] && !UST[c.tur]!.includes(c.kimlik));
    expect(eksik).toEqual([]);
  });

  it('setMuhasebeAccountingTab sabitleri iç sekme kimliği; setMuhasebeTab sabitleri rapor hedefi ya da adıyla istisna', () => {
    const icSekmeler = new Set(MUHASEBE_MENU.filter(m => m.target.kind === 'accounting').map(m => m.target.tab));
    const raporlar = new Set(MUHASEBE_MENU.filter(m => m.target.kind === 'muhasebe').map(m => m.target.tab));
    expect(cagrilar.filter(c => c.tur === 'MuhasebeAccounting' && !icSekmeler.has(c.kimlik))).toEqual([]);
    expect(cagrilar.filter(c => c.tur === 'Muhasebe' && !raporlar.has(c.kimlik) && !MUHASEBE_DURUMLARI.has(c.kimlik))).toEqual([]);
  });

  /** Dosyada `ilk` kimliğiyle başlayan ardışık `{ id: '…', label:` satırları (mobil çubuk dizisi); kimlik listesi. */
  function dizi(dosya: string, ilk: string): string[] {
    const k = KAYNAKLAR.find(x => x.yol.endsWith(dosya));
    expect(k, dosya).toBeDefined();
    const kimlik = /^\s*\{ id: '([a-z0-9_-]+)', label:/;
    const bas = k!.satirlar.findIndex(s => kimlik.exec(s.kod)?.[1] === ilk);
    expect(bas, `${dosya}: ${ilk}`).toBeGreaterThanOrEqual(0);
    const cikti: string[] = [];
    for (let i = bas; i < k!.satirlar.length; i++) {
      const m = kimlik.exec(k!.satirlar[i].kod);
      if (m) cikti.push(m[1]);
      else if (k!.satirlar[i].kod.trim() !== '') break;
    }
    return cikti;
  }

  it('mobil çubuk dizileri (CRM, Lojistik, Raporlar, Admin) haritadaki kimliklerden oluşur; birleşim haritayı TAMAMEN kapsar', () => {
    const crm = dizi('pages/CRMPage.tsx', 'leads');
    const lojistik = dizi('pages/OrdersPage.tsx', 'sevkiyat');
    const rapor = dizi('components/ReportsDashboard.tsx', 'genel');
    const admin = dizi('pages/AdminPage.tsx', 'overview');
    expect(crm.length).toBeGreaterThanOrEqual(10);
    expect(lojistik.length).toBeGreaterThanOrEqual(8);
    expect(rapor).toHaveLength(7);
    expect(admin.length).toBeGreaterThanOrEqual(7);
    for (const k of crm) expect(CRM_SEKMELERI as readonly string[], k).toContain(k);
    for (const k of lojistik) expect(LOJISTIK_SEKMELERI as readonly string[], k).toContain(k);
    for (const k of rapor) expect(RAPOR_SEKMELERI as readonly string[], k).toContain(k);
    for (const k of admin) expect(ADMIN_SEKMELERI as readonly string[], k).toContain(k);
    // Kenar menüde olup mobil çubukta olmayan iki Lojistik kimliği + öteki liste birleşimi haritayı tamamlar.
    expect([...new Set([...lojistik, 'tedarik-kpi', 'ihracat-gumruk'])].sort()).toEqual([...LOJISTIK_SEKMELERI].sort());
    expect([...crm].sort()).toEqual([...CRM_SEKMELERI].sort());
    expect([...rapor].sort()).toEqual([...RAPOR_SEKMELERI].sort());
    // `tenants` mobil çubuğa yalnız süper yöneticide yayılım (`...(isSuperAdmin ? [...] : [])`) ile girer.
    expect([...new Set([...admin, 'tenants'])].sort()).toEqual([...ADMIN_SEKMELERI].sort());
  });

  it('kaynak yolları: dosya adları beklenen konumda', () => {
    for (const d of ['pages/CRMPage.tsx', 'pages/OrdersPage.tsx', 'components/ReportsDashboard.tsx', 'pages/AdminPage.tsx']) {
      expect(KAYNAKLAR.some(k => k.yol === join(SRC_KOK, d)), d).toBe(true);
    }
  });
});
