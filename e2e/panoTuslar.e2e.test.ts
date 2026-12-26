// Pano «Sipariş Durumu» kartı: siparişler sekmesini açabilen rolde «Tümünü gör» ekrana götürür; açamayan rolde kartta düğme
// çizilmez (sayılar görünür, adres panoda kalır).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Locator, Page } from 'playwright-core';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { anaBaslik, gorunurOl } from './duzenek/secici';
import { adreseGit, ekranOtur } from './duzenek/oturma';
import { ekranDenetimi } from './duzenek/ekranDenetimi';
import { METIN } from './duzenek/metinler';
import { YONETICI, LOJISTIK, kimligiTohumla, ekranVerileriniTohumla } from './duzenek/tohum';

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
    await ekranVerileriniTohumla(pg);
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
