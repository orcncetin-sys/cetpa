// Dış rol (bayi) duman testi: abonelikli olmayan bayi hesabı pano adresiyle girer. Bayi ekranı başlığı görünür, kenar menü çizilmez,
// veri akışı (SSE) açılmaz, çıkış düğmesi vardır; kullanıcı kaydındaki rol açılış yazısıyla ezilmez. Yönetici ekranı hiç çizilmez.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { ana } from './duzenek/secici';
import { ekranDenetimi } from './duzenek/ekranDenetimi';
import { kimligiTohumla, type Kimlik } from './duzenek/tohum';
import { disRolMetni } from '../src/i18n/disRol';

/** Bayi hesabı: kullanıcı kaydı var, ABONELİK YOK (dış rol abonelik kapısından önce çizilir). */
const BAYI: Kimlik = { uid: 'e2e-bayi', email: 'bayi@ornek.test', ad: 'E2E Bayi', rol: 'B2B', abonelik: false };

let d: Duzenek;
beforeAll(async () => { d = await duzenekAc(async pg => { await kimligiTohumla(pg, BAYI); }); });
afterAll(async () => { await d?.kapat(); });

describe('uçtan uca: dış rol (bayi)', () => {
  it('pano adresiyle girer: bayi ekranı, menü yok, veri akışı yok, çıkış düğmesi var', async () => {
    const t = disRolMetni('tr');
    expect(t.bu_hesap_bayi_hesabidir).toBe('Bu hesap bayi hesabıdır');
    const s = await d.sayfaAc(BAYI);
    const { sayfa } = s;
    await sayfa.goto(`${s.yerel}/dashboard`, { waitUntil: 'load' });
    await ana(sayfa).getByRole('heading', { name: t.bu_hesap_bayi_hesabidir, exact: true }).waitFor({ state: 'visible', timeout: 15_000 });
    // Dış rolde veri akışı hiç açılmaz: «ağ boşta» burada güvenilir (periyodik yoklama ve açık akış yok); yokluk denetimleri bundan sonra.
    await sayfa.waitForLoadState('networkidle');

    expect(await sayfa.locator('aside').count(), 'kenar menü çizilmemeli').toBe(0);
    expect(await sayfa.locator('nav').count(), 'gezinti çizilmemeli').toBe(0);
    await ana(sayfa).getByRole('button', { name: t.cikis, exact: true }).waitFor({ state: 'visible' });
    expect(await ana(sayfa).getByRole('button', { name: 'Çıkış', exact: true }).count(), 'çıkış düğmesi (elle yazılmış dize)').toBe(1);

    const akis = s.istekler.filter(i => i.tur === 'eventsource' || new URL(i.url).pathname === '/api/db/stream');
    expect(akis.map(i => i.url), 'veri akışı açılmamalı').toEqual([]);
    expect(s.akis.initSayisi, 'akıştan veri gelmemeli').toBe(0);

    const { rows } = await d.sunucu.pg.query("SELECT data->>'role' AS rol FROM docs WHERE coll = 'users' AND id = $1", [BAYI.uid]);
    expect(rows[0]?.rol, 'açılış yazısı rolü ezmemeli').toBe('B2B');

    await ekranDenetimi(d, s, undefined);
  });
});
