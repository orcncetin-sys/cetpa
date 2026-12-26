import { describe, it, expect } from 'vitest';
import { postaNedeniMetni, type KampanyaNedeni } from './postaNedeni';
import { MAGAZA_BILDIRIM_HATA_SINIFLARI } from './magazaTalep';

const METINLER: ReadonlyArray<[KampanyaNedeni, string, string]> = [
  ['yapilandirilmamis', 'Posta sunucusu ayarı eksik.', 'Mail server settings are incomplete.'],
  ['kapali', 'Posta gönderimi bu ortamda kapalı.', 'Mail sending is turned off in this environment.'],
  ['dis-alici', 'Bu adres şirket alan adının dışında. Dış alıcıya posta için sunucuda posta kutusu kimliği tanımlı olmalı.',
    'This address is outside the company domain. External recipients need mailbox credentials on the server.'],
  ['gecersiz-alici', 'E-posta adresi geçersiz.', 'Invalid email address.'],
  ['belirsiz', 'Posta sunucusu zamanında yanıt vermedi; ileti gitmiş olabilir. Yeniden göndermeden önce alıcıya sorun.',
    'The mail server did not answer in time; the message may have been sent. Check with the recipient first.'],
  ['sure-doldu', 'Süre doldu; bu alıcıya gönderim denenmedi.', 'Time limit reached; this recipient was not attempted.'],
  ['durduruldu', 'Art arda bağlantı hatası; bu alıcıya gönderim denenmedi.', 'Repeated connection failures; not attempted.'],
];

describe('postaNedeniMetni', () => {
  it.each(METINLER)('%s: tr ve en', (neden, tr, en) => {
    expect(postaNedeniMetni(neden, 'tr')).toBe(tr);
    expect(postaNedeniMetni(neden, 'en')).toBe(en);
  });

  it.each(MAGAZA_BILDIRIM_HATA_SINIFLARI)('SMTP sınıfı %s kodla birlikte yazılır', (sinif) => {
    expect(postaNedeniMetni(sinif, 'tr')).toBe(`Posta sunucusu iletiyi kabul etmedi (${sinif}).`);
    expect(postaNedeniMetni(sinif, 'en')).toBe(`The mail server did not accept the message (${sinif}).`);
  });

  it('kümede olmayan değer ekrana aynen basılmaz', () => {
    const disi = '<b>uydurma-kod</b>' as unknown as Parameters<typeof postaNedeniMetni>[0];
    expect(postaNedeniMetni(disi, 'tr')).toBe('Posta gönderilemedi.');
    expect(postaNedeniMetni(disi, 'en')).toBe('The message could not be sent.');
  });

  it('yeni nedenler SMTP sınıf kümesine EKLENMEDİ', () => {
    expect([...MAGAZA_BILDIRIM_HATA_SINIFLARI]).toEqual(['kimlik', 'tls', 'baglanti', 'gonderen-reddi', 'alici-reddi', 'diger']);
  });
});
