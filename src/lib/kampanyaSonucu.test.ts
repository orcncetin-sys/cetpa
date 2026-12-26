/**
 * kampanyaSonucu.test.ts — toplu kampanya yanıtından ekran kararı (26.12.2026, şartname «Resend kaldırılır» K6).
 */
import { describe, expect, it } from 'vitest';
import { kampanyaSonucu } from './kampanyaSonucu';
import { postaNedeniMetni } from './postaNedeni';

const BILINMIYOR = 'Sonuç alınamadı; bir kısım posta gitmiş olabilir, yeniden göndermeden önce kontrol edin.';

describe('kampanyaSonucu — sonuç alınamadı', () => {
  it.each([
    ['ağ hatası (yanıt yok)', null, null],
    ['okunamayan yanıt (vekilin HTML sayfası)', 200, null],
    ['okunamayan 4xx', 413, null],
    ['okunamayan 409', 409, null],
    ['500 JSON', 500, { error: 'x' }],
    ['502 HTML', 502, null],
    ['200 ama sayaç yok', 200, {}],
    ['200 ama sayaç sayı değil', 200, { sent: '2', failed: 0 }],
    ['200 dizi gövde', 200, []],
  ])('%s: «gönderilemedi» denmez, kayda ve forma dokunulmaz, şerit yok', (_ad, durum, govde) => {
    expect(kampanyaSonucu(durum as number | null, govde, 'tr')).toEqual({
      bildirim: { mesaj: BILINMIYOR, tur: 'error' }, serit: null, formuTemizle: false, kayitDurumu: null,
    });
  });
});

describe('kampanyaSonucu — ret yanıtları', () => {
  it('409: sunucu metni; kayda dokunulmaz', () => {
    expect(kampanyaSonucu(409, { error: 'Bu kampanya zaten gönderildi ya da gönderiliyor.' }, 'tr')).toEqual({
      bildirim: { mesaj: 'Bu kampanya zaten gönderildi ya da gönderiliyor.', tur: 'error' }, serit: null, formuTemizle: false, kayitDurumu: null,
    });
  });
  it.each([400, 403, 404, 429])('%i: `error` gösterilir, kayıt «failed», form temizlenmez', durum => {
    expect(kampanyaSonucu(durum, { error: 'Ret metni' }, 'tr')).toEqual({
      bildirim: { mesaj: 'Ret metni', tur: 'error' }, serit: null, formuTemizle: false, kayitDurumu: 'failed',
    });
  });
  it('`error` taşımayan ret: HTTP koduyla', () => {
    expect(kampanyaSonucu(403, {}, 'tr').bildirim.mesaj).toBe('Gönderilemedi (HTTP 403)');
    expect(kampanyaSonucu(403, {}, 'en').bildirim.mesaj).toBe('Send failed (HTTP 403)');
  });
});

describe('kampanyaSonucu — 200', () => {
  it('hepsi gitti: başarı bildirimi, yeşil şerit (count = sent), form temizlenir', () => {
    expect(kampanyaSonucu(200, { sent: 3, failed: 0, nedenler: {} }, 'tr')).toEqual({
      bildirim: { mesaj: '3 e-posta gönderildi ✓', tur: 'success' },
      serit: { count: 3, tur: 'basari', metin: 'Kampanya gönderildi! 3 müşteriye e-posta iletildi.' },
      formuTemizle: true, kayitDurumu: null,
    });
  });
  it('kısmî: sayılar + neden metinleri, uyarı şeridi, form temizlenir', () => {
    const mesaj = `2 gönderildi, 3 gönderilemedi. ${postaNedeniMetni('dis-alici', 'tr')} ${postaNedeniMetni('sure-doldu', 'tr')}`;
    expect(kampanyaSonucu(200, { sent: 2, failed: 3, nedenler: { 'dis-alici': 2, 'sure-doldu': 1 } }, 'tr')).toEqual({
      bildirim: { mesaj, tur: 'warning' }, serit: { count: 2, tur: 'uyari', metin: mesaj }, formuTemizle: true, kayitDurumu: null,
    });
  });
  it('hiçbiri gitmedi: hata + neden metni; şerit yok, form temizlenmez', () => {
    expect(kampanyaSonucu(200, { sent: 0, failed: 2, nedenler: { kapali: 2 } }, 'en')).toEqual({
      bildirim: { mesaj: postaNedeniMetni('kapali', 'en'), tur: 'error' }, serit: null, formuTemizle: false, kayitDurumu: null,
    });
  });
  it('hiçbiri gitmedi ve `belirsiz` var: «Sonuç alınamadı» metni', () => {
    expect(kampanyaSonucu(200, { sent: 0, failed: 3, nedenler: { belirsiz: 1, durduruldu: 2 } }, 'tr')).toEqual({
      bildirim: { mesaj: BILINMIYOR, tur: 'error' }, serit: null, formuTemizle: false, kayitDurumu: null,
    });
  });
});
