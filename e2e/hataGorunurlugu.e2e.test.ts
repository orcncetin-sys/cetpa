// Hata görünürlüğü (YY-1.1'in uçtan uca kanıtı): bir ekranın tembel parçası tarayıcıda fırlatan bir modülle değiştirilir (ürün koduna
// dokunulmaz; istek tarayıcı bağlamında karşılanır). Beklenen: hata sınırı metni görünür; tarayıcı hata bildirimi (`POST
// /api/istemci-hatasi`) başarılı döner ve veritabanına DOĞRU KİRACIYLA bir kayıt düşer.
// Bu dosya «hata yok» ortak denetimlerinden MUAFTIR (hataYok: false) ve kendi izinli listesini taşır.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { duzenekAc, type Duzenek } from './duzenek/dosya';
import { ekranOtur } from './duzenek/oturma';
import { ekranDenetimi } from './duzenek/ekranDenetimi';
import { HER_EKRAN, type IzinliListe } from './duzenek/izinliGurultu';
import { KIRACI, YONETICI } from './duzenek/tohum';

let d: Duzenek;
beforeAll(async () => { d = await duzenekAc(); });
afterAll(async () => { await d?.kapat(); });

const ILETI = 'e2e-kasitli-cokme';

/** Her ekranda geçerli satırlar + bu senaryonun kendi (beklenen) hata satırları. */
const IZINLI: IzinliListe = {
  ...HER_EKRAN,
  konsol: [
    ...HER_EKRAN.konsol,
    { tur: 'error', metin: new RegExp(`^Error: ${ILETI}`), url: /\/assets\/vendor-react-[\w-]+\.js$/, gerekce: 'React, çöken ekranın hatasını konsola yazar.' },
    { tur: 'error', metin: new RegExp(`^\\[TabErrorBoundary:[^\\]]+\\] Error: ${ILETI}`), url: /\/assets\/index-[\w-]+\.js$/, gerekce: 'Sekme hata sınırı kendi günlük satırını yazar.' },
  ],
};

describe('uçtan uca: hata görünürlüğü (Yönetici, Satın Alma parçası fırlatır)', () => {
  it('hata sınırı metni görünür; bildirim gider ve kayıt doğru kiracıyla düşer', async () => {
    const s = await d.sayfaAc();
    const { sayfa } = s;
    await s.baglam.route('**/assets/SatinAlmaPage-*.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: `throw new Error(${JSON.stringify(ILETI)});` }));
    const bildirim = sayfa.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/api/istemci-hatasi', { timeout: 15_000 })
      .then(r => r, () => null);

    await sayfa.goto(`${s.yerel}/satin-alma`, { waitUntil: 'load' });
    await ekranOtur(s, { hataBeklenir: true, nerede: 'Satın Alma (kasıtlı çökme)' });
    expect(await sayfa.getByText(/Satın Alma modülünde bir hata oluştu/).count(), 'hata sınırı çöken sekmenin adını söyler').toBeGreaterThan(0);

    const yanit = await bildirim;
    expect(yanit, 'POST /api/istemci-hatasi gitmedi (hata görünür ama bildirilmedi)').not.toBeNull();
    if (yanit === null) return;
    expect(yanit.status(), 'hata bildirimi isteği').toBe(200);
    expect(await yanit.json()).toEqual({ kaydedildi: true });

    const { rows } = await d.sunucu.pg.query("SELECT data FROM docs WHERE coll = 'clientErrors'");
    const kayitlar = rows.map(r => r.data as Record<string, unknown>).filter(k => k.ileti === ILETI);
    expect(kayitlar.length, 'bu çökmenin kaydı').toBeGreaterThanOrEqual(1);
    for (const k of kayitlar) {
      expect(k.companyId, 'kiracı sunucuda damgalanır').toBe(KIRACI);
      expect(k.userId).toBe(YONETICI.uid);
      expect(k.tur).toBe('react-sinir');
      expect(k.sekme).toBe('satin-alma');
    }

    await ekranDenetimi(d, s, undefined, [], { hataYok: false, izinli: IZINLI });
  });
});
