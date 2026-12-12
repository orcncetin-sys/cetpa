// @vitest-environment node
/**
 * MagazaPanelBaglanPage.baglama.degismez.test.ts — «yazıldı ama bağlanmadı» çiti (şartname v6 § 5.3, § 7): onay sayfası
 * App.tsx'e DÖRT dokunuşla bağlıdır ve sırası sabittir.
 *
 *   1. yol sabiti STATİK içe aktarılır (doğrulama betiğinin 7. sondası metni ana betikte arar), sayfa TEMBEL yüklenir;
 *   2. `baglanSayfasi` ilk yoldan türer;
 *   3. pazarlama sayfası koşulu `&& !baglanSayfasi` taşır → OTURUMSUZ kullanıcı doğrudan giriş sayfasına düşer;
 *   4. sayfanın dönüşü giriş bloğundan SONRA, Onboarding kapısından ÖNCE → OTURUMLU kullanıcı onay sayfasını görür.
 *
 * App.tsx testte çizilemez (Firebase + 6 bin satır); bu yüzden «oturumsuz → giriş, oturumlu → onay» burada dönüş
 * ifadelerinin SIRASIYLA kilitlenir. Sayfanın kendi davranışı `MagazaPanelBaglanPage.test.tsx`'te, adresin yerinde kalması
 * `src/hooks/useRouteSync.magazaPanelBaglan.test.tsx`'te, statik içe aktarım kapanışı `src/test/verifyDeployMagaza.test.ts`'te.
 */
import { describe, expect, it } from 'vitest';
import { join } from 'node:path';
import { gorece, kaynakDosyalari, kodSatirlari, SRC_KOK } from '../test/kaynakTarama';
import { MAGAZA_BAYI_BAGLAN_YOLU, MAGAZA_PANEL_BAGLAN_YOLU } from '../lib/magazaPanelBaglan';
import { yoldanSekme } from '../lib/altSekmeler';

const APP = kodSatirlari(join(SRC_KOK, 'App.tsx'));
const KANCA = kodSatirlari(join(SRC_KOK, 'hooks', 'useRouteSync.ts'));
/** Desene uyan kod satırlarının 1 tabanlı numaraları. */
const satirNo = (satirlar: typeof APP, desen: RegExp): number[] => satirlar.filter(s => desen.test(s.kod)).map(s => s.n);
/** Desen TAM bir satırda geçer; numarasını verir (0 ya da birden çok eşleşme çiti kırar). */
const tek = (satirlar: typeof APP, desen: RegExp): number => {
  const bulunan = satirNo(satirlar, desen);
  expect(bulunan, String(desen)).toHaveLength(1);
  return bulunan[0];
};

describe('onay sayfası App.tsx\'e bağlı — dört dokunuş (§ 5.3)', () => {
  it('1. dokunuş: yol sabiti STATİK, sayfa TEMBEL içe aktarılır (sayfanın statik içe aktarımı yok)', () => {
    tek(APP, /^import \{ MAGAZA_PANEL_BAGLAN_YOLU \} from '\.\/lib\/magazaPanelBaglan';$/);
    tek(APP, /^const MagazaPanelBaglanPage = React\.lazy\(\(\) => import\('\.\/pages\/MagazaPanelBaglanPage'\)\);$/);
    expect(satirNo(APP, /from ['"]\.\/pages\/MagazaPanelBaglanPage['"]/)).toEqual([]);
    // Sabit App.tsx'te yalnız iki yerde: içe aktarım + `baglanSayfasi` türetimi. Yol metni elle YAZILMAZ.
    expect(satirNo(APP, /\bMAGAZA_PANEL_BAGLAN_YOLU\b/)).toHaveLength(2);
    expect(satirNo(APP, /magaza-panel-baglan/)).toEqual([]);
  });

  it('2. dokunuş: `baglanSayfasi` İLK yoldan türer (kanca değil), koşullu dönüşlerden önce', () => {
    const ilkYol = tek(APP, /^\s*const \[ilkYol\] = useState\(\(\) => window\.location\.pathname\);$/);
    const sabit = tek(APP, /^\s*const baglanSayfasi = ilkYol === MAGAZA_PANEL_BAGLAN_YOLU;$/);
    expect(sabit).toBeGreaterThan(ilkYol);
    expect(sabit).toBeLessThan(tek(APP, /^\s*if \(!isAuthReady\) return \($/));
    // Üç kullanım: türetim, pazarlama koşulu, sayfanın dönüşü.
    expect(satirNo(APP, /\bbaglanSayfasi\b/)).toHaveLength(3);
  });

  it('3. dokunuş — OTURUMSUZ → giriş sayfası: pazarlama sayfası koşulu `&& !baglanSayfasi` taşır; giriş bloğu hemen ardındaki dönüştür', () => {
    // 2026-10-21 (H16, bilerek değişti): koşul bayi onay sayfasını da taşır (`&& !bayiBaglanSayfasi`); panel kuralı aynen.
    const kosul = tek(APP, /^\s*if \(\(!showLoginPage \|\| user\) && !baglanSayfasi && !bayiBaglanSayfasi\) \{$/);
    expect(satirNo(APP, /^\s*if \(!showLoginPage \|\| user\) \{$/)).toEqual([]);   // eski koşul kalmadı
    expect(satirNo(APP, /^\s*if \(\(!showLoginPage \|\| user\) && !baglanSayfasi\) \{$/)).toEqual([]);
    const pazarlama = tek(APP, /^\s*<LandingPage$/);
    const giris = tek(APP, /^\s*if \(!user && !isGuestMode\) \{$/);
    expect(kosul).toBeGreaterThan(tek(APP, /^\s*if \(!isAuthReady\) return \($/));
    expect(pazarlama).toBeGreaterThan(kosul);
    expect(giris).toBeGreaterThan(pazarlama);
  });

  it('4. dokunuş — OTURUMLU → onay: sayfanın dönüşü giriş bloğundan SONRA, Onboarding kapısından ÖNCE; istemci rol kapısı yok', () => {
    const giris = tek(APP, /^\s*if \(!user && !isGuestMode\) \{$/);
    const kapi = tek(APP, /^\s*if \(baglanSayfasi && user\) \{$/);
    const sayfa = tek(APP, /<MagazaPanelBaglanPage\b/);
    const onboarding = tek(APP, /^\s*if \(user && subscriptionLoaded && !userSubscription && !isGuestMode && !showPricingPage && !isOwnerAdmin\) \{$/);
    expect(kapi).toBeGreaterThan(giris);
    expect(sayfa).toBeGreaterThan(kapi);
    expect(sayfa).toBeLessThan(kapi + 5);
    expect(onboarding).toBeGreaterThan(sayfa);
    expect(tek(APP, /^\s*<OnboardingFlow$/)).toBeGreaterThan(onboarding);
    // Sayfa yalnız dil + GÖSTERİM kimliği alır: rol / yetki / koleksiyon verisi geçmez (hüküm sunucuda).
    expect(APP[sayfa - 1].kod.trim()).toBe("<MagazaPanelBaglanPage currentLanguage={currentLanguage} ad={user.displayName ?? ''} eposta={user.email ?? ''} />");
    // Kapı ile Onboarding arasında başka koşul yok: `if (` yalnız kapının kendisi.
    expect(satirNo(APP, /^\s*if \(/).filter(n => n >= kapi && n < onboarding)).toEqual([kapi]);
  });

  it('yol metni üretim kaynağında TEK yerde yazılır (sabit); App.tsx ve useRouteSync sabiti okur', () => {
    const tasiyanlar = kaynakDosyalari(SRC_KOK).filter(yol => kodSatirlari(yol).some(s => s.kod.includes(MAGAZA_PANEL_BAGLAN_YOLU)));
    expect(tasiyanlar.map(gorece)).toEqual(['src/lib/magazaPanelBaglan.ts']);
  }, 60_000);   // `src/`in tamamı tek testte taranır: yük altında 5 sn'lik varsayılan süre yetmez (depo kalıbı)
});

describe('useRouteSync onay sayfası yolunda adrese dokunmaz — koruma «durum → adres» yolunda, adres yazımından ÖNCE', () => {
  // YY-1.3: adresi değiştiren TEK yer `adresYaz` yardımcısıdır (içinde tek `navigate(`); durum kaynaklı yazım çağrısı korumaların ardında.
  // Adres kaynaklı yolun (Geri / İleri) yazım çağrısı korumalardan ÖNCE gelir ama yalnız `yoldanSekme(...).ust !== null` iken koşar:
  // genel sayfalar ve `/magaza-*` yolları için `ust === null` olduğundan oraya hiç girilmez (aşağıdaki ikinci sınama).
  it('sabit STATİK içe aktarılır; koruma genel sayfa korumasının hemen ardında ve sekme denetiminden önce', () => {
    tek(KANCA, /^import \{ MAGAZA_PANEL_BAGLAN_YOLU \} from '\.\.\/lib\/magazaPanelBaglan';$/);
    const genel = tek(KANCA, /^\s*if \(publicPageKey\(location\.pathname\)\) return;$/);
    const koruma = tek(KANCA, /^\s*if \(location\.pathname === MAGAZA_PANEL_BAGLAN_YOLU\) return;$/);
    const sekme = tek(KANCA, /^\s*if \(durumYolu === null\) return;/);
    const yardimci = tek(KANCA, /^\s*const adresYaz = \(hedef: string, replace: boolean\): void => \{$/);
    const gezin = tek(KANCA, /^\s*navigate\(\{ pathname: hedef, search \}, \{ replace \}\);$/);
    const cagrilar = satirNo(KANCA, /\badresYaz\(/).filter(n => n !== yardimci);
    expect(cagrilar).toHaveLength(2);
    const [adresKaynakli, durumKaynakli] = cagrilar;
    expect(koruma).toBeGreaterThan(genel);
    expect(koruma).toBeLessThan(sekme);
    expect(sekme).toBeLessThan(durumKaynakli);
    expect(gezin).toBeGreaterThan(yardimci);
    expect(gezin).toBeLessThan(yardimci + 8);
    expect(satirNo(KANCA, /\bnavigate\(/)).toEqual([gezin]);   // adresi değiştiren TEK çağrı, tek yardımcının içinde
    // Adres kaynaklı çağrı yalnız tanınan üst sekmede koşar ve korumalardan önce, `yoldanSekme` denetiminin İÇİNDE.
    expect(adresKaynakli).toBeLessThan(genel);
    expect(satirNo(KANCA, /^\s*if \(c\.ust !== null\) \{$/)).toHaveLength(1);
    expect(tek(KANCA, /^\s*if \(c\.ust !== null\) \{$/)).toBeLessThan(adresKaynakli);
  });

  it('korunan yollarda `yoldanSekme` üst sekme DÖNMEZ → adres kaynaklı yazım dalına girilmez', () => {
    for (const yol of [MAGAZA_PANEL_BAGLAN_YOLU, MAGAZA_BAYI_BAGLAN_YOLU, '/privacy', '/terms', '/blog', '/careers', '/developers']) {
      expect(yoldanSekme(yol).ust, yol).toBeNull();
    }
  });
});

// ── Müşteri / bayi ekranı onay sayfası (2026-10-21, şartname «müşteri siparişlerim» H16) — panelin eşi, kendi kapısıyla ───────────────
// Panelden FARKI: kapı giriş bloğundan sonra değil, ROL BLOĞUNDAN SONRA ve DIŞ ROL DALINDAN ÖNCE (dış rol hesabı bu yolda kilit ekranı
// yerine onay sayfasını görür; rol çözülmeden çizilmez). Uygulama düzeyi davranış GERÇEK App ile `components/DisRolEkrani.uygulama.test.tsx`.
describe('bayi onay sayfası App.tsx\'e bağlı (H16)', () => {
  it('yol sabiti STATİK, sayfa TEMBEL; `bayiBaglanSayfasi` ilk yoldan türer ve üç kez geçer (türetim, pazarlama koşulu, kapı)', () => {
    tek(APP, /^import \{ MAGAZA_BAYI_BAGLAN_YOLU \} from '\.\/lib\/magazaPanelBaglan';$/);
    tek(APP, /^const MagazaBayiBaglanPage = React\.lazy\(\(\) => import\('\.\/pages\/MagazaBayiBaglanPage'\)\);$/);
    expect(satirNo(APP, /from ['"]\.\/pages\/MagazaBayiBaglanPage['"]/)).toEqual([]);
    expect(satirNo(APP, /\bMAGAZA_BAYI_BAGLAN_YOLU\b/)).toHaveLength(2);
    expect(satirNo(APP, /magaza-bayi-baglan/)).toEqual([]);
    const ilkYol = tek(APP, /^\s*const \[ilkYol\] = useState\(\(\) => window\.location\.pathname\);$/);
    const sabit = tek(APP, /^\s*const bayiBaglanSayfasi = ilkYol === MAGAZA_BAYI_BAGLAN_YOLU;$/);
    expect(sabit).toBeGreaterThan(ilkYol);
    expect(sabit).toBeLessThan(tek(APP, /^\s*if \(!isAuthReady\) return \($/));
    expect(satirNo(APP, /\bbayiBaglanSayfasi\b/)).toHaveLength(3);
  });

  it('kapı rol bloğundan SONRA, dış rol dalından ÖNCE; iki adımlı doğrulama beklerken çizilmez; sayfa yalnız dil + e-posta + çıkış işleyicisi alır', () => {
    const rolBlogu = tek(APP, /^\s*if \(user && rolDurumu !== 'cozuldu'\) \{$/);
    const kapi = tek(APP, /^\s*if \(bayiBaglanSayfasi && user && !mfaChallenge\) \{$/);
    const sayfa = tek(APP, /<MagazaBayiBaglanPage\b/);
    const disRol = tek(APP, /^\s*if \(disRolEkraniGosterilir\(/);
    expect(kapi).toBeGreaterThan(rolBlogu);
    expect(kapi).toBeLessThan(disRol);
    expect(sayfa).toBeGreaterThan(kapi);
    expect(sayfa).toBeLessThan(kapi + 5);
    expect(APP[sayfa - 1].kod.trim()).toBe("<MagazaBayiBaglanPage currentLanguage={currentLanguage} eposta={user.email ?? ''} onCikis={handleLogout} davetHatasi={inviteError} />");
    // Kapı ile dış rol dalı arasında başka koşul yok.
    expect(satirNo(APP, /^\s*if \(/).filter(n => n >= kapi && n < disRol)).toEqual([kapi]);
    expect(satirNo(APP, /disRolEkraniGosterilir\(/)).toHaveLength(1);
  });

  it('yol metni üretim kaynağında TEK yerde yazılır (sabit)', () => {
    const tasiyanlar = kaynakDosyalari(SRC_KOK).filter(yol => kodSatirlari(yol).some(s => s.kod.includes(MAGAZA_BAYI_BAGLAN_YOLU)));
    expect(tasiyanlar.map(gorece)).toEqual(['src/lib/magazaPanelBaglan.ts']);
  }, 60_000);

  it('useRouteSync bayi yolunda da adrese dokunmaz: koruma panel korumasının hemen ardında, sekme denetiminden önce', () => {
    tek(KANCA, /^import \{ MAGAZA_BAYI_BAGLAN_YOLU \} from '\.\.\/lib\/magazaPanelBaglan';$/);
    const panel = tek(KANCA, /^\s*if \(location\.pathname === MAGAZA_PANEL_BAGLAN_YOLU\) return;$/);
    const bayi = tek(KANCA, /^\s*if \(location\.pathname === MAGAZA_BAYI_BAGLAN_YOLU\) return;$/);
    const sekme = tek(KANCA, /^\s*if \(durumYolu === null\) return;/);
    expect(bayi).toBeGreaterThan(panel);
    expect(bayi).toBeLessThan(sekme);
  });
});
