// Gezinti senaryoları (Yönetici): alt sekmeye geçiş adresi değiştirir; Geri / İleri hem adresi hem EKRAN İÇERİĞİNİ değiştirir
// (içerik denetimi önce, adres sonra); alt sekme adresinde yenileme aynı alt sekmeyi açar. Veri yazılmaz.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Page } from 'playwright-core';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { adreseGit, ekranOtur } from './duzenek/oturma';
import { anaBaslik, anaMetin, menuAltOge, menuGrup, gorunurOl } from './duzenek/secici';
import { METIN } from './duzenek/metinler';
import { ekranDenetimi } from './duzenek/ekranDenetimi';

let d: Duzenek;
beforeAll(async () => { d = await duzenekAc(); });
afterAll(async () => { await d?.kapat(); });

const yolu = (s: Page): string => new URL(s.url()).pathname;
const PANO = { isaret: 'Örnek Yapı Ltd.' };
// Yevmiye'de tohumlu kayıt; «120 Alıcılar» her iki sekmede de göründüğü için Mizan'ın işareti başlığıdır.
const YEVMIYE_ISARET = 'Örnek satış kaydı';
const HARITA = [/ERR_BLOCKED_BY_CLIENT/, /tile\.openstreetmap\.org/];

describe('uçtan uca: gezinti (Yönetici)', () => {
  it('alt sekmeye geçiş adresi değiştirir (Yevmiye, Mizan, Lojistik Depo)', async () => {
    const s = await d.sayfaAc();
    const { sayfa } = s;
    await adreseGit(s, '/dashboard', { isaret: PANO.isaret, nerede: 'Pano' });

    await menuGrup(sayfa, METIN.menu.muhasebeFinans).click();
    await menuAltOge(sayfa, METIN.menu.muhasebeFinans, METIN.menu.yevmiye).click();
    await ekranOtur(s, { isaret: YEVMIYE_ISARET, nerede: 'Yevmiye' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.yevmiyeDefteri));
    await expect.poll(() => yolu(sayfa), { message: 'Yevmiye adresi' }).toBe('/muhasebe/yevmiye');

    await menuAltOge(sayfa, METIN.menu.muhasebeFinans, METIN.menu.mizan).click();
    await ekranOtur(s, { nerede: 'Mizan' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.mizan));
    await expect.poll(() => yolu(sayfa), { message: 'Mizan adresi' }).toBe('/muhasebe/mizan');

    await menuGrup(sayfa, METIN.menu.lojistikDepo).click();
    await menuAltOge(sayfa, METIN.menu.lojistikDepo, METIN.menu.depo).click();
    await ekranOtur(s, { isaret: 'Örnek Çivi', nerede: 'Lojistik Depo' });
    await expect.poll(() => yolu(sayfa), { message: 'Depo adresi' }).toBe('/lojistik/depo');

    await ekranDenetimi(d, s, 'lojistik', HARITA);
  });

  it('Geri ve İleri hem ekran içeriğini hem adresi değiştirir (Yevmiye Defteri ↔ Mizan)', async () => {
    const s = await d.sayfaAc();
    const { sayfa } = s;
    await adreseGit(s, '/dashboard', { isaret: PANO.isaret, nerede: 'Pano' });

    await menuGrup(sayfa, METIN.menu.muhasebeFinans).click();
    await menuAltOge(sayfa, METIN.menu.muhasebeFinans, METIN.menu.yevmiye).click();
    await ekranOtur(s, { isaret: YEVMIYE_ISARET, nerede: 'Yevmiye' });
    await menuAltOge(sayfa, METIN.menu.muhasebeFinans, METIN.menu.mizan).click();
    await ekranOtur(s, { nerede: 'Mizan' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.mizan));

    // Geri: içerik önce (Yevmiye Defteri görünür, Mizan başlığı yok), adres sonra.
    await sayfa.goBack();
    await ekranOtur(s, { isaret: YEVMIYE_ISARET, nerede: 'Geri sonrası' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.yevmiyeDefteri));
    expect(await anaBaslik(sayfa, METIN.baslik.mizan).count(), 'Geri: Mizan başlığı kalmamalı').toBe(0);
    await expect.poll(() => yolu(sayfa), { message: 'Geri sonrası adres' }).toBe('/muhasebe/yevmiye');

    // İleri: içerik önce (Mizan görünür, Yevmiye Defteri başlığı yok), adres sonra.
    await sayfa.goForward();
    await ekranOtur(s, { nerede: 'İleri sonrası' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.mizan));
    expect(await anaBaslik(sayfa, METIN.baslik.yevmiyeDefteri).count(), 'İleri: Yevmiye Defteri başlığı kalmamalı').toBe(0);
    await expect.poll(() => yolu(sayfa), { message: 'İleri sonrası adres' }).toBe('/muhasebe/mizan');

    await ekranDenetimi(d, s, 'muhasebe');
  });

  it('alt sekme adresinde yenileme aynı alt sekmeyi açar: /muhasebe/mizan', async () => {
    const s = await d.sayfaAc();
    const { sayfa } = s;
    await adreseGit(s, '/muhasebe/mizan', { isaret: '600 Satışlar', nerede: 'Mizan (adresle)' });
    await sayfa.reload({ waitUntil: 'load' });
    await ekranOtur(s, { isaret: '600 Satışlar', nerede: 'Mizan (yenilemeden sonra)' });
    await gorunurOl(anaBaslik(sayfa, METIN.baslik.mizan));
    expect(await anaBaslik(sayfa, METIN.baslik.yevmiyeDefteri).count(), 'yenileme Yevmiye Defteri açmamalı').toBe(0);
    expect(yolu(sayfa)).toBe('/muhasebe/mizan');
    await ekranDenetimi(d, s, 'muhasebe');
  });

  it('alt sekme adresinde yenileme aynı alt sekmeyi açar: /lojistik/depo', async () => {
    const s = await d.sayfaAc();
    const { sayfa } = s;
    await adreseGit(s, '/lojistik/depo', { isaret: 'Örnek Çivi', nerede: 'Depo (adresle)' });
    await sayfa.reload({ waitUntil: 'load' });
    await ekranOtur(s, { isaret: 'Örnek Çivi', nerede: 'Depo (yenilemeden sonra)' });
    await gorunurOl(anaBaslik(sayfa, 'Depo'));
    await gorunurOl(anaMetin(sayfa, 'ADSIZ-1'));
    expect(yolu(sayfa)).toBe('/lojistik/depo');
    await ekranDenetimi(d, s, 'lojistik', HARITA);
  });

  it('alt sekme geçişinden hemen sonra Geri, ardından İleri: ekran içeriği ve adres aynı alt sekmeyi gösterir', async () => {
    const s = await d.sayfaAc();
    const { sayfa } = s;
    // Adrese yazılan yeni tarihçe kayıtları sayılır (sayfa yüklenmeden önce kurulur).
    await sayfa.addInitScript(() => {
      const w = window as unknown as { __yeniKayit: number };
      w.__yeniKayit = 0;
      const asil = history.pushState.bind(history);
      history.pushState = (durum: unknown, baslik: string, url?: string | URL | null) => { w.__yeniKayit += 1; return asil(durum, baslik, url); };
    });
    await adreseGit(s, '/dashboard', { isaret: PANO.isaret, nerede: 'Pano' });
    await menuGrup(sayfa, METIN.menu.muhasebeFinans).click();

    // Adres + hangi alt sekmenin başlığı görünüyor (tek satırda: tutarsızlık iletide okunur).
    const gorunen = async (): Promise<string> => {
      const yevmiye = await anaBaslik(sayfa, METIN.baslik.yevmiyeDefteri).count();
      const mizan = await anaBaslik(sayfa, METIN.baslik.mizan).count();
      return `${yolu(sayfa)} yevmiye=${yevmiye > 0 ? 1 : 0} mizan=${mizan > 0 ? 1 : 0}`;
    };
    const yeniKayit = (): Promise<number> => sayfa.evaluate(() => (window as unknown as { __yeniKayit: number }).__yeniKayit);
    const YEVMIYEDE = '/muhasebe/yevmiye yevmiye=1 mizan=0';
    const MIZANDA = '/muhasebe/mizan yevmiye=0 mizan=1';
    const mizanOgesi = menuAltOge(sayfa, METIN.menu.muhasebeFinans, METIN.menu.mizan);

    // `geri`: Mizan'a geçer, yeni kayıt sayacını sıfırlar ve ekranın oturmasını BEKLEMEDEN Geri verir; geçişten hemen sonraki yolu döndürür.
    const tur = async (ad: string, geri: () => Promise<string>): Promise<void> => {
      await menuAltOge(sayfa, METIN.menu.muhasebeFinans, METIN.menu.yevmiye).click();
      await ekranOtur(s, { isaret: YEVMIYE_ISARET, nerede: `Yevmiye (${ad})` });
      await expect.poll(gorunen, { message: `${ad}: başlangıç` }).toBe(YEVMIYEDE);
      expect(await geri(), `${ad}: ön koşul (düzenek): geçiş Geri verilmeden önce yeni tarihçe kaydı yazmış olmalı`).toBe('/muhasebe/mizan');
      // Yönlendirici konumu henüz güncellenmemişken tarihçe gezintisi gelebilir: ekran yine adrese uymalı, adrese yeni kayıt yazılmamalı.
      await expect.poll(gorunen, { timeout: 10_000, message: `${ad}: Geri sonrası` }).toBe(YEVMIYEDE);
      expect(await yeniKayit(), `${ad}: Geri sonrası adrese yeni kayıt yazılmamalı`).toBe(0);
      await sayfa.goForward();
      await expect.poll(gorunen, { timeout: 10_000, message: `${ad}: İleri sonrası` }).toBe(MIZANDA);
      expect(await yeniKayit(), `${ad}: İleri sonrası adrese yeni kayıt yazılmamalı`).toBe(0);
    };

    for (let i = 1; i <= 12; i++) {
      await tur(`sayfa içi ${i}`, () => mizanOgesi.evaluate(async el => {
        const w = window as unknown as { __yeniKayit: number };
        const onceki = location.pathname;
        (el as HTMLElement).click();
        // Geçişin çizimi ve adres yazımı mikro görevlerde işlenir; yalnız mikro görevlerle beklenir, Geri yazımdan hemen sonra verilir.
        for (let n = 0; n < 5 && location.pathname === onceki; n++) await Promise.resolve();
        const yol = location.pathname;
        w.__yeniKayit = 0;
        history.back();
        return yol;
      }));
    }
    // Gerileme koruması: ayrı tarayıcı çağrılarıyla (tıklama, sonra Geri).
    for (let i = 1; i <= 4; i++) {
      await tur(`tıklama + Geri ${i}`, async () => {
        await mizanOgesi.click();
        const yol = yolu(sayfa);
        await sayfa.evaluate(() => { (window as unknown as { __yeniKayit: number }).__yeniKayit = 0; });
        await sayfa.goBack();
        return yol;
      });
    }

    await ekranDenetimi(d, s, 'muhasebe');
  });
});
