// Ekran senaryoları (Yönetici): yedi ekran, tablodan. Her ekran kenar menüden VE doğrudan adresle açılır; tohumlu pozitif işaret ve
// ekrana özgü başlıklar görünür; ortak denetimler (izinli gürültü listesi dışında hata yok) geçer; bir ANA OKUMA eylemi görünür bir
// değişiklikle doğrulanır. Senaryolar kendi eylemleriyle veri yazmaz (yalnız arama / süzgeç / kaynak / para birimi seçimi).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Locator, Page } from 'playwright-core';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { adreseGit, ekranOtur } from './duzenek/oturma';
import { ana, anaBaslik, anaMetin, menuAltOge, menuGrup, gorunurOl } from './duzenek/secici';
import { METIN } from './duzenek/metinler';
import { ekranDenetimi } from './duzenek/ekranDenetimi';
import type { EkranKimligi } from './duzenek/izinliGurultu';
import { translations } from '../src/translations';

let d: Duzenek;
beforeAll(async () => { d = await duzenekAc(); });
afterAll(async () => { await d?.kapat(); });

/** Görünmez olmasını (ya da hiç çizilmemiş olmasını) bekler. */
const kaybolsun = (l: Locator, ms = 10_000): Promise<void> => l.first().waitFor({ state: 'hidden', timeout: ms });
const yolu = (s: Page): string => new URL(s.url()).pathname;

interface Baslik { rol: 'heading' | 'text'; metin: string }
interface Satir {
  ad: string;
  kimlik: EkranKimligi;
  /** Menü yolunun başladığı ekran (açılış yazıları için ekranın kendisi hariç: menüyle gelinen ekran, çıkış ekranı olamaz). */
  cikis: { yol: string; isaret: string };
  menu: { grup: string; alt?: string };
  /** Doğrudan adres ve açıldıktan sonra tarayıcı adresinin yolu (Pano `/` olur). */
  adres: string; adresSonrasi: string;
  /** Menüyle açıldığında adres yolu. */
  menuYolu: string;
  /** `main` içinde tohumlu, adlı kayıt. */
  isaret: string;
  /** Biri çeviri modülünden, biri elle yazılmış (kaynak satırı `metinler.ts` yorumlarında) başlıklar. */
  basliklar: Baslik[];
  eylem: { ad: string; yap: (sayfa: Page) => Promise<void> };
}

const DASH = { yol: '/dashboard', isaret: 'Örnek Yapı Ltd.' };

const EKRANLAR: Satir[] = [
  {
    ad: 'Pano', kimlik: 'pano', cikis: { yol: '/orders', isaret: 'SIP-1001' }, menu: { grup: METIN.menu.pano },
    adres: '/dashboard', adresSonrasi: '/', menuYolu: '/', isaret: 'Örnek Yapı Ltd.',
    basliklar: [{ rol: 'text', metin: METIN.baslik.pano }, { rol: 'heading', metin: 'Hızlı Erişim' }],
    eylem: {
      // Kur yoksa tutar UYDURULMAZ («—»): düzenekte kur ucu 404 verir. Para birimi $ seçilince ₺ tutarı kalkar, ₺'ye dönünce geri gelir.
      ad: 'KPI para birimi $ seçilince ₺ tutarı kalkar, ₺ ile döner',
      yap: async sayfa => {
        const tl = ana(sayfa).getByText(/siparişte ₺1\.500 ödeme bekliyor/);
        const kursuz = ana(sayfa).getByText(/siparişte — ödeme bekliyor/);
        await gorunurOl(tl);
        await ana(sayfa).getByRole('button', { name: '$', exact: true }).first().click();
        await gorunurOl(kursuz);
        await kaybolsun(tl);
        await ana(sayfa).getByRole('button', { name: '₺', exact: true }).first().click();
        await gorunurOl(tl);
        await kaybolsun(kursuz);
      },
    },
  },
  {
    ad: 'CRM', kimlik: 'crm', cikis: DASH, menu: { grup: METIN.menu.crmSatis },
    adres: '/crm', adresSonrasi: '/crm', menuYolu: '/crm', isaret: 'Ayşe Örnek',
    basliklar: [{ rol: 'heading', metin: METIN.baslik.crm }, { rol: 'heading', metin: 'Satış Hunisi' }],
    eylem: {
      ad: 'aday araması eşleşmeyince boş durum çıkar, eşleşince kalkar',
      yap: async sayfa => {
        const kutu = ana(sayfa).getByPlaceholder(METIN.ara.adaylar);
        await kutu.fill('zzzz');
        await gorunurOl(anaMetin(sayfa, METIN.sonuc.adayYok));
        await kutu.fill('Ayşe');
        await kaybolsun(anaMetin(sayfa, METIN.sonuc.adayYok));
        await gorunurOl(anaMetin(sayfa, 'Ayşe Örnek'));
      },
    },
  },
  {
    ad: 'Siparişler', kimlik: 'siparisler', cikis: DASH, menu: { grup: METIN.menu.crmSatis, alt: METIN.menu.siparisler },
    adres: '/orders', adresSonrasi: '/orders', menuYolu: '/orders', isaret: 'SIP-1001',
    basliklar: [{ rol: 'heading', metin: METIN.baslik.siparisler }, { rol: 'heading', metin: 'Tekrarlayan Siparişler' }],
    eylem: {
      ad: 'kaynak «Mikro Siparişleri» olunca Cetpa siparişi kalkar, boş durum çıkar; Cetpa kaynağı geri getirir',
      yap: async sayfa => {
        await ana(sayfa).getByRole('button', { name: METIN.sonuc.mikroSiparisleri, exact: true }).click();
        await gorunurOl(anaMetin(sayfa, METIN.sonuc.mikroFisYok));
        await kaybolsun(anaMetin(sayfa, 'SIP-1001'));
        await ana(sayfa).getByRole('button', { name: METIN.sonuc.cetpaSiparisleri, exact: true }).click();
        await gorunurOl(anaMetin(sayfa, 'SIP-1001'));
        await kaybolsun(anaMetin(sayfa, METIN.sonuc.mikroFisYok));
      },
    },
  },
  {
    ad: 'Stok', kimlik: 'stok', cikis: DASH, menu: { grup: METIN.menu.envanterGrubu, alt: METIN.menu.stokYonetimi },
    adres: '/inventory', adresSonrasi: '/inventory', menuYolu: '/inventory', isaret: 'Örnek Boru 20mm',
    basliklar: [{ rol: 'heading', metin: METIN.baslik.stok }, { rol: 'heading', metin: 'Stok Hareketleri' }],
    eylem: {
      // Aynı ürün ekranın başka tablolarında da (maliyet analizi, devir hızı) geçer: yalnız ürün listesi tablosuna bakılır.
      ad: 'ürün araması eşleşmeyince listeden ürün kalkar, eşleşince döner',
      yap: async sayfa => {
        const liste = ana(sayfa).locator('table').filter({ hasText: METIN.sonuc.stokTablosu });
        const urun = liste.getByText('Örnek Boru 20mm', { exact: true });
        await gorunurOl(urun);
        const kutu = ana(sayfa).getByPlaceholder(METIN.ara.stok).first();
        await kutu.fill('zzzz');
        await kaybolsun(urun);
        await kutu.fill('Boru');
        await gorunurOl(urun);
      },
    },
  },
  {
    ad: 'Lojistik', kimlik: 'lojistik', cikis: DASH, menu: { grup: METIN.menu.lojistikDepo, alt: METIN.menu.depo },
    adres: '/lojistik/depo', adresSonrasi: '/lojistik/depo', menuYolu: '/lojistik/depo', isaret: 'Örnek Çivi',
    basliklar: [{ rol: 'heading', metin: METIN.baslik.lojistik }, { rol: 'heading', metin: 'Depo' }],
    eylem: {
      // Depo listesinde ADI OLMAYAN tohumlu satır da var (SKU ile görünür): ad korumasının ekranda çökmeden çalıştığını da gösterir.
      ad: 'depo araması «ADSIZ» olunca adlı satır kalkar, adsız satır (SKU ile) kalır',
      yap: async sayfa => {
        const kutu = ana(sayfa).getByPlaceholder(METIN.ara.depo);
        await kutu.fill('ADSIZ');
        await kaybolsun(anaMetin(sayfa, 'Örnek Çivi'));
        await gorunurOl(anaMetin(sayfa, 'ADSIZ-1'));
        await kutu.fill('');
        await gorunurOl(anaMetin(sayfa, 'Örnek Çivi'));
      },
    },
  },
  {
    ad: 'Muhasebe', kimlik: 'muhasebe', cikis: DASH, menu: { grup: METIN.menu.muhasebeFinans, alt: METIN.menu.mizan },
    adres: '/muhasebe/mizan', adresSonrasi: '/muhasebe/mizan', menuYolu: '/muhasebe/mizan', isaret: '600 Satışlar',
    basliklar: [{ rol: 'heading', metin: METIN.baslik.muhasebe }, { rol: 'heading', metin: METIN.baslik.mizan }, { rol: 'heading', metin: 'Muhasebe & Finans' }],
    eylem: {
      ad: 'Mizan hesap araması «120» olunca 600 hesabı kalkar, 120 kalır',
      yap: async sayfa => {
        const kutu = ana(sayfa).getByPlaceholder(METIN.ara.mizan);
        await kutu.fill('120');
        await kaybolsun(anaMetin(sayfa, '600 Satışlar'));
        await gorunurOl(anaMetin(sayfa, '120 Alıcılar'));
        await kutu.fill('');
        await gorunurOl(anaMetin(sayfa, '600 Satışlar'));
      },
    },
  },
  {
    ad: 'Satın Alma', kimlik: 'satinAlma', cikis: DASH, menu: { grup: METIN.menu.satinAlma },
    adres: '/satin-alma', adresSonrasi: '/satin-alma', menuYolu: '/satin-alma', isaret: '#SAS-2001',
    basliklar: [{ rol: 'heading', metin: METIN.baslik.satinAlma }, { rol: 'heading', metin: '3-Yönlü Eşleştirme (SAS→Teslimat→Fatura)' }],
    eylem: {
      ad: 'sipariş araması eşleşmeyince sipariş satırı kalkar, eşleşince döner',
      yap: async sayfa => {
        const kutu = ana(sayfa).getByPlaceholder(METIN.ara.satinAlma);
        await kutu.fill('zzzz');
        await kaybolsun(anaMetin(sayfa, '#SAS-2001'));
        await kutu.fill('SAS');
        await gorunurOl(anaMetin(sayfa, '#SAS-2001'));
      },
    },
  },
];

const baslikBul = (sayfa: Page, b: Baslik): Locator => (b.rol === 'heading' ? anaBaslik(sayfa, b.metin) : anaMetin(sayfa, b.metin));

describe('uçtan uca: ekranlar (Yönetici)', () => {
  it('ekran tablosunun metinleri dolu ve elle yazılan sözlükle çelişmiyor', () => {
    expect(translations.tr.search_leads).toBe('Müşteri adayı ara...');
    expect(METIN.ara.depo).toBe('Ürün...');
    expect(METIN.sonuc.mikroSiparisleri).toBe('Mikro Siparişleri');
    for (const e of EKRANLAR) {
      expect(e.isaret, e.ad).not.toBe('');
      expect(e.basliklar.length, e.ad).toBeGreaterThanOrEqual(2);
      for (const b of e.basliklar) expect(b.metin.trim(), `${e.ad} başlığı`).not.toBe('');
    }
  });

  it.each(EKRANLAR)('$ad: menüden ve doğrudan adresle açılır; işaret ve başlıklar görünür; $eylem.ad', async satir => {
    const s = await d.sayfaAc();
    const { sayfa } = s;

    // 1) Kenar menü: önce başka bir ekrandan başla, sonra menüyle git.
    await adreseGit(s, satir.cikis.yol, { isaret: satir.cikis.isaret, nerede: `${satir.ad} (çıkış ekranı)` });
    await menuGrup(sayfa, satir.menu.grup).click();
    if (satir.menu.alt !== undefined) await menuAltOge(sayfa, satir.menu.grup, satir.menu.alt).click();
    await ekranOtur(s, { isaret: satir.isaret, nerede: `${satir.ad} (menüyle)` });
    for (const b of satir.basliklar) await gorunurOl(baslikBul(sayfa, b));
    await expect.poll(() => yolu(sayfa), { message: `${satir.ad}: menüden sonra adres` }).toBe(satir.menuYolu);

    // 2) Doğrudan adres (tam sayfa yüklemesi).
    await adreseGit(s, satir.adres, { isaret: satir.isaret, nerede: `${satir.ad} (adresle)` });
    for (const b of satir.basliklar) await gorunurOl(baslikBul(sayfa, b));
    expect(yolu(sayfa), `${satir.ad}: adresle açılınca adres`).toBe(satir.adresSonrasi);

    // 3) Ana okuma eylemi.
    await satir.eylem.yap(sayfa);

    // 4) Ortak denetimler (oturmadan sonra).
    await ekranDenetimi(d, s, satir.kimlik, satir.kimlik === 'lojistik' ? [/ERR_BLOCKED_BY_CLIENT/, /tile\.openstreetmap\.org/] : []);
  });
});
