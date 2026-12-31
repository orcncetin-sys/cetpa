// KVKK onayı kullanıcı başına bir kez sorulur: kabul sunucudaki kullanıcı kaydına yazılır, aynı hesabın yeni oturumunda (boş tarayıcı
// deposu) pencere çıkmaz. Yokluk ölçüsü süre değil: yapay zekâ onayı bilerek tohumlanmaz, onun penceresi KVKK'nınkinden SONRA açılır;
// o görünürken KVKK penceresi yoksa hiç açılmamıştır (aynı işaret ilk oturumda KVKK penceresini görür).
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Page } from 'playwright-core';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { KIRACI, belgeKoy, kimligiTohumla, ekranVerileriniTohumla, type Kimlik } from './duzenek/tohum';
import { adreseGit } from './duzenek/oturma';

const ONAYSIZ: Kimlik = { uid: 'e2e-onaysiz', email: 'onaysiz@ornek.test', ad: 'E2E Onaysız', rol: 'Admin', abonelik: true };
const PANO = { isaret: 'Örnek Yapı Ltd.', nerede: 'Pano (onaysız)' };

const kvkk = (s: Page) => s.getByRole('heading', { name: 'KVKK Veri İşleme Bildirimi', exact: true });
const yapayZeka = (s: Page) => s.getByRole('heading', { name: 'Yapay Zeka Destek Modülü', exact: true });

let d: Duzenek;
beforeAll(async () => {
  d = await duzenekAc(async pg => {
    await kimligiTohumla(pg, ONAYSIZ);
    await belgeKoy(pg, 'users', ONAYSIZ.uid, { email: ONAYSIZ.email, role: ONAYSIZ.rol, companyId: KIRACI, name: ONAYSIZ.ad });
    await pg.query("DELETE FROM docs WHERE coll = 'aiConsents' AND id = $1", [ONAYSIZ.uid]);
    await ekranVerileriniTohumla(pg);
  });
});
afterAll(async () => { await d?.kapat(); });

const kayit = async (): Promise<Record<string, unknown> | undefined> => (await d.sunucu.pg.query(
  "SELECT data->>'kvkkOnaySurumu' AS surum, data->>'kvkkOnayTarihi' AS tarih, data->>'role' AS rol, data->>'companyId' AS kiraci FROM docs WHERE coll = 'users' AND id = $1",
  [ONAYSIZ.uid])).rows[0];

describe('uçtan uca: KVKK onayı', () => {
  it('kabul kullanıcı kaydında kalır; yeni oturumda yeniden sorulmaz', async () => {
    const ilk = await d.sayfaAc(ONAYSIZ);
    await adreseGit(ilk, '/dashboard', PANO);
    await yapayZeka(ilk.sayfa).waitFor({ state: 'visible', timeout: 15_000 });
    expect(await kvkk(ilk.sayfa).count(), 'onayı olmayan kullanıcıya sorulmalı').toBe(1);
    expect((await kayit())?.surum, 'kabulden önce onay yok').toBeNull();

    const yazim = ilk.sayfa.waitForResponse(r => new URL(r.url()).pathname === `/api/db/users/${ONAYSIZ.uid}`
      && (r.request().postData() ?? '').includes('kvkkOnaySurumu'));
    // Üstteki yapay zekâ penceresi tıklamayı keser: düğme olayla basılır.
    await ilk.sayfa.getByRole('button', { name: 'Okudum, Kabul Ediyorum', exact: true }).dispatchEvent('click');
    expect((await yazim).status()).toBe(200);
    await kvkk(ilk.sayfa).waitFor({ state: 'hidden' });
    const k = await kayit();
    expect(k).toMatchObject({ surum: '1', rol: 'Admin', kiraci: KIRACI });
    expect(String(k?.tarih)).toMatch(/\d{4}|seconds/);

    const ikinci = await d.sayfaAc(ONAYSIZ);
    await adreseGit(ikinci, '/dashboard', PANO);
    await yapayZeka(ikinci.sayfa).waitFor({ state: 'visible', timeout: 15_000 });
    expect(await kvkk(ikinci.sayfa).count(), 'onay verilmiş: yeniden sorulmamalı').toBe(0);
  });
});
