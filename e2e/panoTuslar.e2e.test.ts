// Pano «Sipariş Durumu» kartı: siparişler sekmesini açabilen rolde «Tümünü gör» ekrana götürür; açamayan rolde kartta düğme
// çizilmez (sayılar görünür, adres panoda kalır).
// Pano gezinmesi: hedef sayfa baştan açılır; durum etiketi siparişleri o durumla açar; «Yeni Sipariş» pencereyi açar.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Locator, Page } from 'playwright-core';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { ana, anaBaslik, anaMetin, menuAltOge, menuGrup, gorunurOl } from './duzenek/secici';
import { adreseGit, ekranOtur } from './duzenek/oturma';
import { ekranDenetimi } from './duzenek/ekranDenetimi';
import { METIN } from './duzenek/metinler';
import { KIRACI, YONETICI, LOJISTIK, MUHASEBE, belgeKoy, kimligiTohumla, ekranVerileriniTohumla, ikinciSiparisiTohumla } from './duzenek/tohum';

/** Son sipariş satırındaki tohumlu müşteri adı. */
const PANO = { yol: '/dashboard', isaret: 'Örnek Yapı Ltd.' };

/** Başlığı taşıyan en yakın kart. */
const durumKarti = (s: Page): Locator => anaBaslik(s, METIN.siparisDurumu.baslik)
  .locator('xpath=ancestor::div[contains(concat(" ", normalize-space(@class), " "), " rounded-2xl ")][1]');

const yolu = (s: Page): string => new URL(s.url()).pathname;

let d: Duzenek;
beforeAll(async () => {
  d = await duzenekAc(async pg => {
    await kimligiTohumla(pg, YONETICI);
    await kimligiTohumla(pg, LOJISTIK);
    await kimligiTohumla(pg, MUHASEBE);
    await ekranVerileriniTohumla(pg);
    await ikinciSiparisiTohumla(pg);
  });
});
afterAll(async () => { await d?.kapat(); });

describe('uçtan uca: pano «Sipariş Durumu» kartı', () => {
  it('Yönetici: «Tümünü gör» siparişler ekranını açar', async () => {
    const s = await d.sayfaAc(YONETICI);
    const { sayfa } = s;
    await adreseGit(s, PANO.yol, { isaret: PANO.isaret, nerede: 'Pano (Yönetici)' });

    await durumKarti(sayfa).getByRole('button', { name: METIN.siparisDurumu.tumunuGor, exact: true }).click();
    await ekranOtur(s, { isaret: 'SIP-1001', nerede: 'Siparişler' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.siparisler));
    await expect.poll(() => yolu(sayfa), { message: 'Siparişler adresi' }).toBe('/orders');

    await ekranDenetimi(d, s, 'siparisler');
  });

  // Ortak ekran denetimi burada koşmaz: izinli gürültü listesi yalnız Yönetici için ölçülüdür.
  it('Lojistik: kart sayıları gösterir, düğme çizilmez, adres panoda kalır', async () => {
    const s = await d.sayfaAc(LOJISTIK);
    const { sayfa } = s;
    await adreseGit(s, PANO.yol, { isaret: PANO.isaret, nerede: 'Pano (Lojistik)' });

    const kart = durumKarti(sayfa);
    await gorunurOl(kart);
    await gorunurOl(kart.getByText(METIN.siparisDurumu.bekliyor, { exact: true }));
    await gorunurOl(kart.getByText('1', { exact: true }));
    expect(await kart.locator('button, a, [role="button"]').count(), 'kartta düğme olmamalı').toBe(0);
    expect(yolu(sayfa), 'adres panoda kalmalı').toBe('/');
    expect(s.sayfaHatalari, 'sayfa hatası olmamalı').toEqual([]);
  });
});

/** Sipariş listesinde ETKİN (`aria-pressed`) durum çipi; çipin adı etiket + sayıdır. */
const etkinCip = (s: Page, etiket: string): Locator => ana(s).getByRole('button', { name: new RegExp(`^${etiket}`), pressed: true });
const durumEtiketi = (s: Page, etiket: string): Locator => durumKarti(s).getByRole('button', { name: new RegExp(`^${etiket}`) });
const hizliErisim = (s: Page): Locator => anaBaslik(s, METIN.hizliErisim.baslik).locator('xpath=..');
const pencereBasligi = (s: Page): Locator => s.getByRole('heading', { name: METIN.hizliErisim.pencereBasligi, exact: true });

describe('uçtan uca: pano gezinmesi', () => {
  it('«Tümünü gör»: aşağı kaydırılmış panodan gidilen sipariş sayfası baştan açılır', async () => {
    // Uzun liste: hedef sayfa, panodaki kaydırma konumundan daha uzağa kaydırılabilsin (aksi hâlde denetim boş geçer).
    // Yalnız bu senaryonun verisi; sonunda silinir.
    const ekler = Array.from({ length: 40 }, (_, i) => `ord-ek-${i}`);
    for (const [i, id] of ekler.entries()) {
      await belgeKoy(d.sunucu.pg, 'orders', id, { orderNumber: `SIP-${3000 + i}`, customerName: 'Uzun Liste Ltd.', totalPrice: 10, status: 'Delivered', orderDate: '2026-10-01', createdAt: '2026-10-01T09:00:00.000Z', companyId: KIRACI });
    }
    try {
      const s = await d.sayfaAc(YONETICI);
      const { sayfa } = s;
      await adreseGit(s, PANO.yol, { isaret: PANO.isaret, nerede: 'Pano (Yönetici)' });
      // Sipariş ekranı bir kez açılır: parçası yüklü olmazsa yükleniyor görünümü sayfayı kısaltır ve konum kendiliğinden başa düşer.
      await sayfa.keyboard.press('o');
      await ekranOtur(s, { isaret: 'SIP-1001', nerede: 'Siparişler (ön yükleme)' });
      await sayfa.keyboard.press('d');
      await ekranOtur(s, { isaret: PANO.isaret, nerede: 'Pano (kısayolla)' });

      const dugme = durumKarti(sayfa).getByRole('button', { name: METIN.siparisDurumu.tumunuGor, exact: true });
      await dugme.evaluate(e => e.scrollIntoView({ block: 'center', behavior: 'instant' }));
      const eskiKonum = await sayfa.evaluate(() => window.scrollY);
      expect(eskiKonum, 'tıklamadan önce pano kaydırılmış olmalı').toBeGreaterThan(0);

      await dugme.click();
      await ekranOtur(s, { isaret: 'SIP-1001', nerede: 'Siparişler' });
      await expect.poll(() => yolu(sayfa), { message: 'Siparişler adresi' }).toBe('/orders');
      const enCok = await sayfa.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
      expect(enCok, 'hedef sayfa eski konumdan uzağa kaydırılabilmeli').toBeGreaterThan(eskiKonum);
      expect(await sayfa.evaluate(() => window.scrollY), 'hedef sayfa baştan açılmalı').toBe(0);

      await ekranDenetimi(d, s, 'siparisler');
    } finally {
      await d.sunucu.pg.query("DELETE FROM docs WHERE coll = 'orders' AND id = ANY($1)", [ekler]);
    }
  });

  it('durum etiketi siparişleri o durumla açar; menüden yeniden girince «Tümü»dür', async () => {
    const s = await d.sayfaAc(YONETICI);
    const { sayfa } = s;
    await adreseGit(s, PANO.yol, { isaret: PANO.isaret, nerede: 'Pano (Yönetici)' });

    await durumEtiketi(sayfa, METIN.siparisDurumu.kargoda).click();
    await ekranOtur(s, { isaret: 'SIP-1002', nerede: 'Siparişler (Kargoda)' });
    await expect.poll(() => yolu(sayfa), { message: 'Siparişler adresi' }).toBe('/orders');
    await gorunurOl(etkinCip(sayfa, METIN.siparisDurumu.kargoda));
    expect(await anaMetin(sayfa, 'SIP-1001').count(), 'öteki durumdaki sipariş görünmemeli').toBe(0);

    await menuGrup(sayfa, METIN.menu.pano).click();
    await ekranOtur(s, { isaret: PANO.isaret, nerede: 'Pano (menüden)' });
    await menuGrup(sayfa, METIN.menu.crmSatis).click();
    await menuAltOge(sayfa, METIN.menu.crmSatis, METIN.menu.siparisler).click();
    await ekranOtur(s, { isaret: 'SIP-1002', nerede: 'Siparişler (menüden)' });
    await gorunurOl(etkinCip(sayfa, METIN.tumuCipi));
    await gorunurOl(anaMetin(sayfa, 'SIP-1001'));
    await gorunurOl(anaMetin(sayfa, 'SIP-1002'));

    await ekranDenetimi(d, s, 'siparisler');
  });

  it('açık kalmış sipariş ayrıntısından sonra durum etiketi LİSTEYİ açar', async () => {
    const s = await d.sayfaAc(YONETICI);
    const { sayfa } = s;
    await adreseGit(s, '/orders', { isaret: 'SIP-1001', nerede: 'Siparişler' });

    await anaMetin(sayfa, 'SIP-1001').first().click();
    await etkinCip(sayfa, METIN.tumuCipi).waitFor({ state: 'detached' });
    // Menü seçili siparişi temizler: panoya kısayolla dönülür.
    await sayfa.keyboard.press('d');
    await ekranOtur(s, { isaret: PANO.isaret, nerede: 'Pano (kısayolla)' });

    await durumEtiketi(sayfa, METIN.siparisDurumu.kargoda).click();
    await ekranOtur(s, { nerede: 'Siparişler (ayrıntıdan sonra)' });
    await gorunurOl(etkinCip(sayfa, METIN.siparisDurumu.kargoda));
    await gorunurOl(anaMetin(sayfa, 'SIP-1002'));
  });

  it('hızlı erişimde «Yeni Sipariş» pencereyi açar; kapatınca liste kalır', async () => {
    const s = await d.sayfaAc(YONETICI);
    const { sayfa } = s;
    await adreseGit(s, PANO.yol, { isaret: PANO.isaret, nerede: 'Pano (Yönetici)' });

    await hizliErisim(sayfa).getByRole('button', { name: METIN.hizliErisim.yeniSiparis, exact: true }).click();
    await gorunurOl(pencereBasligi(sayfa));
    await expect.poll(() => yolu(sayfa), { message: 'Siparişler adresi' }).toBe('/orders');

    // Kapatma düğmesinin adı yoktur: başlık bloğunun yanındaki düğme.
    await pencereBasligi(sayfa).locator('xpath=../following-sibling::button[1]').click();
    await pencereBasligi(sayfa).waitFor({ state: 'detached' });
    await ekranOtur(s, { isaret: 'SIP-1001', nerede: 'Siparişler (pencere kapandı)' });

    await sayfa.keyboard.press('d');
    await ekranOtur(s, { isaret: PANO.isaret, nerede: 'Pano (kısayolla)' });
    await sayfa.keyboard.press('o');
    await ekranOtur(s, { isaret: 'SIP-1001', nerede: 'Siparişler (yeniden)' });
    expect(await pencereBasligi(sayfa).count(), 'pencere yeniden açılmamalı').toBe(0);

    await ekranDenetimi(d, s, 'siparisler');
  });

  // Ortak ekran denetimi burada koşmaz: izinli gürültü listesi yalnız Yönetici için ölçülüdür.
  it('Muhasebe: hızlı erişimde «Yeni Sipariş» yok', async () => {
    const s = await d.sayfaAc(MUHASEBE);
    const { sayfa } = s;
    await adreseGit(s, PANO.yol, { isaret: PANO.isaret, nerede: 'Pano (Muhasebe)' });

    const kap = hizliErisim(sayfa);
    await gorunurOl(kap.getByRole('button', { name: METIN.hizliErisim.muhasebe, exact: true }));
    expect(await kap.getByRole('button', { name: METIN.hizliErisim.yeniSiparis, exact: true }).count(), '«Yeni Sipariş» çizilmemeli').toBe(0);
    expect(s.sayfaHatalari, 'sayfa hatası olmamalı').toEqual([]);
  });
});
