// Kaynak çiti (26.12.2026, Resend kaldırıldı): giden posta yalnız kendi posta sunucumuzdan. Sağlayıcının adresi,
// ortam anahtarları, sunucu işlevleri ve ekrandaki adı geri gelmesin.
//
// Taranan: `server.ts`, `src/**` (TypeScript dosyaları yorumsuz), `scripts/**`, `deploy/**`, `firebase.json`.
// `*.test.ts(x)` TARANMAZ (bu dosyanın örnekleri dâhil); `docs/` ve kök belge dosyaları kapsam dışıdır.
// Desen harfe duyarlıdır: «resend» fiilinin geçtiği ilgisiz metinler (yeniden gönder) serbesttir.
import { describe, it, expect } from 'vitest';
import { readdirSync, statSync } from 'fs';
import { join, relative } from 'path';
import { kodSatirlari, oku, SRC_KOK } from './kaynakTarama';

const YASAK = /api\.resend\.com|resend\.(com|dev)|RESEND_|getResendKey|resend(Gonderici|Sagligi|SagligiOnbellekten|AlanAdi|ApiKey)|ResendDurum|Resend (API|anahtar|\(E-posta\))|\(Resend\)|>Resend<|['"`]Resend \(/;

const KOK = join(SRC_KOK, '..');

const agac = (dizin: string): string[] => readdirSync(join(KOK, dizin), { recursive: true, encoding: 'utf8' })
  .map((ad) => join(KOK, dizin, ad))
  .filter((yol) => statSync(yol).isFile() && !/\.test\.tsx?$/.test(yol));

const DOSYALAR = [join(KOK, 'server.ts'), ...agac('src'), ...agac('scripts'), ...agac('deploy'), join(KOK, 'firebase.json')];

/** Uygulama kodunda (server.ts + src) yorum taranmaz; betik, dağıtım dosyası ve ayar dosyası ham okunur. */
const satirlar = (yol: string): string[] => {
  const ad = relative(KOK, yol);
  return ad === 'server.ts' || (ad.startsWith('src') && /\.tsx?$/.test(ad))
    ? kodSatirlari(yol).map((s) => s.kod)
    : oku(yol).split('\n');
};

describe('ÇİT: Resend kaynakta yok', () => {
  it.each([
    "fetch('https://api.resend.com/emails')",
    'https://resend.com/api-keys',
    "from: 'onboarding@resend.dev'",
    'RESEND_API_KEY=',
    'const k = await getResendKey();',
    'resendGonderici()',
    'resendSagligi(k)',
    'resendSagligiOnbellekten(k)',
    'resendAlanAdi()',
    'resendApiKey: string',
    'let d: ResendDurum;',
    'Resend API yanit vermedi',
    'Resend anahtari',
    "name: 'Resend (E-posta)'",
    '# E-posta (Resend) ve uyarilar',
    '<h3>Resend</h3>',
    "label: 'Resend (mail)'",
  ])('yasak örnek yakalanır: %s', (ornek) => {
    expect(YASAK.test(ornek)).toBe(true);
  });

  it.each([
    "{tr ? 'Yeniden gönder' : 'Resend'}",
    "{tr ? 'Revizeyi yeniden gönder' : 'Resend revision notice'}",
    'DO NOT resend, refresh the page.',
    'it can be retried with Resend.',
    'const handleResend = async () => {};',
    'smtpIletiGonder({ alici, konu, metin })',
  ])('ilgisiz metin serbest: %s', (ornek) => {
    expect(YASAK.test(ornek)).toBe(false);
  });

  it('kapsam boş değil: her kökten dosya taranır, test dosyası taranmaz', () => {
    const adlar = DOSYALAR.map((y) => relative(KOK, y));
    for (const ad of ['server.ts', 'firebase.json', join('src', 'server', 'smtpPosta.ts'), join('src', 'App.tsx'),
      join('scripts', 'verify-deploy.sh'), join('deploy', 'windows', 'env.example')]) {
      expect(adlar, ad).toContain(ad);
    }
    expect(adlar.filter((a) => /\.test\.tsx?$/.test(a))).toEqual([]);
  });

  it('taranan hiçbir satır yasak desene uymaz', () => {
    const suclu = DOSYALAR.flatMap((yol) => satirlar(yol)
      .flatMap((s, i) => (YASAK.test(s) ? [`${relative(KOK, yol)}:${i + 1}`] : [])));
    expect(suclu).toEqual([]);
  });
});
