/**
 * SettingsPage.postaKarti.test.tsx — ekranlarda eski posta sağlayıcısının adı kalmadı (26.12.2026, şartname «Resend kaldırılır»
 * K6): Ayarlar'daki kart kalktı (posta ayarı sunucu ortamından), modül nabzının etiketi «E-posta (SMTP)». Kaynağa bakar.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';

const kod = (yol: string) => kodSatirlari(join(SRC_KOK, yol)).map(s => s.kod).join('\n');

describe('istemcide posta yüzeyleri', () => {
  it('Ayarlar ekranı `settings/email` belgesine yazmaz ve sağlayıcı kartı çizmez', () => {
    const s = kod('pages/SettingsPage.tsx');
    expect(s).not.toMatch(/'settings', 'email'/);
    expect(s).not.toMatch(/resend/i);
  });
  it('modül nabzı etiketi «E-posta (SMTP)»', () => {
    expect(kod('components/ModuleStatusBoard.tsx')).toContain("label: 'E-posta (SMTP)'");
  });
});
