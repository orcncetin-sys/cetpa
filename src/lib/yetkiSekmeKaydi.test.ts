// @vitest-environment node
/**
 * Yetki kaydı: sekme. `TAB_PERMISSIONS` tablosunun dökümü (rol listeleri `APP_ROLES` sırasıyla); tablo doğrudan okunur.
 * Kayıt: `kayit/yetki-sekme.json`; yazma `YETKI_KAYIT_YAZ=1` ile. Ek çit: `hasFullAccess` gövdesinin dört satırı.
 */
import { describe, it, expect } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { APP_ROLES } from './rbac';
import { TAB_PERMISSIONS } from './sekmeYetkileri';
import { TOP_LEVEL_TABS } from './topLevelTabs';
import { kayitDogrula, dilBilgisiniSina, kodSirasi } from '../test/yetkiKaydi.testDuzenegi';
import { kodSatirlari, SRC_KOK } from '../test/kaynakTarama';

const KAYIT = join(dirname(fileURLToPath(import.meta.url)), 'kayit', 'yetki-sekme.json');
const ACIKLAMA = '# TAB_PERMISSIONS dökümü. Satırı olmayan sekmenin kuralı ve ek çizim koşulları uygulama bileşenindedir.';

const evren = (): string[] => [...new Set<string>([...TOP_LEVEL_TABS, ...Object.keys(TAB_PERMISSIONS)])].sort(kodSirasi);

const liste = (kume: readonly string[]): string => {
  const l = APP_ROLES.filter(r => kume.includes(r));
  return l.length ? l.join(',') : '-';
};

function satir(sekme: string): string {
  const perms = Object.hasOwn(TAB_PERMISSIONS, sekme) ? TAB_PERMISSIONS[sekme] : undefined;
  const ust = TOP_LEVEL_TABS.has(sekme) ? 'evet' : 'hayır';
  if (!perms) return `${sekme} :: üst=${ust} :: satır=yok :: tam=- :: salt=-`;
  return `${sekme} :: üst=${ust} :: satır=var :: tam=${liste(perms.full.map(String))} :: salt=${liste(perms.readonly.map(String))}`;
}

const ROL = `(?:${APP_ROLES.join('|')})`;
const LISTE = `(?:-|${ROL}(?:,${ROL})*)`;
const DIL_BILGISI = new RegExp(`^[a-z0-9-]+ :: üst=(?:evet|hayır) :: satır=(?:var|yok) :: tam=${LISTE} :: salt=${LISTE}$`);

describe('yetki kaydı: sekme', () => {
  it('evren, sayım ve dil bilgisi iddiaları; kayıt bugünkü tabloyu taşır', () => {
    const adlar = evren();
    const satirlar = [ACIKLAMA, ...adlar.map(satir)];
    const govde = satirlar.slice(1);
    expect(adlar).toHaveLength(43);
    expect(new Set(adlar).size).toBe(adlar.length);
    expect(govde.filter(s => s.includes(' :: üst=hayır ::'))).toHaveLength(2);
    expect(govde.filter(s => s.includes(' :: satır=var ::'))).toHaveLength(28);
    expect(Object.keys(TAB_PERMISSIONS)).toHaveLength(28);
    expect(govde.filter(s => s.includes(' :: satır=yok ::'))).toHaveLength(15);
    for (const t of TOP_LEVEL_TABS) expect(adlar, t).toContain(t);
    dilBilgisiniSina(satirlar, ACIKLAMA, DIL_BILGISI);
    kayitDogrula(KAYIT, satirlar);
  });

  it('kaynak çiti: uygulama bileşenindeki `hasFullAccess` gövdesi dört satırdır', () => {
    const kod = kodSatirlari(join(SRC_KOK, 'App.tsx')).map(s => s.kod.trim());
    const i = kod.indexOf('const hasFullAccess = (tab: string) => {');
    expect(i).toBeGreaterThanOrEqual(0);
    expect(kod.slice(i + 1, i + 5)).toEqual([
      'if (disRol) return false;',
      'const perms = TAB_PERMISSIONS[tab];',
      'if (!perms) return true;',
      'return perms.full.includes(userRole);',
    ]);
  });
});
