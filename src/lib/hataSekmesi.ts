/**
 * hataSekmesi.ts — tarayıcı hata bildiriminin SEKME KİMLİKLERİ (YY-1.1, K4; 12.12.2026). Saf modül; `TabErrorBoundary` etiketi
 * (`tabName`) yerelleştirilmiş ADdır, kimlik değildir — bildirim kimlik taşır.
 *
 *  • `sekmeKimligi`      — `location.pathname`in ilk parçası, `TOP_LEVEL_TABS` ile doğrulanmış (`/` = `dashboard`; bilinmeyen `diger`).
 *                          Üst `ErrorBoundary`, `TabErrorBoundary`, küresel yakalayıcılar ve sessiz yol AYNI işlevi kullanır.
 *  • `altSekmeKimligi`   — etkin üst sekmeye göre ilgili alt sekme durumu. Muhasebe'de adresteki MENÜ kimliği (`altSekmeler.ts`:
 *                          iç sekme ya da rapor hedefi; menüde karşılığı olmayan durumda boş; YY-1.3 K5), öbür üst sekmelerde ham durum.
 */
import { ALT_SEKME_DESENI } from './istemciHatasi';
import { TOP_LEVEL_TABS } from './topLevelTabs';
import { muhasebeKimliginiDurumdanBul } from './altSekmeler';

export function sekmeKimligi(pathname: unknown): string {
  if (typeof pathname !== 'string' || pathname === '') return 'diger';
  if (pathname === '/') return 'dashboard';
  const parca = pathname.replace(/^\//, '').split('/')[0] ?? '';
  return TOP_LEVEL_TABS.has(parca) ? parca : 'diger';
}

export interface AltSekmeDurumlari {
  lojistikTab: string;
  crmTab: string;
  adminTab: string;
  purchasingSubTab: string;
  appReportsTab: string;
  muhasebeTab: string;
  muhasebeAccountingTab: string;
}

export function altSekmeKimligi(ustSekme: string, d: AltSekmeDurumlari): string {
  let ham = '';
  switch (ustSekme) {
    case 'lojistik': ham = d.lojistikTab; break;
    case 'crm': ham = d.crmTab; break;
    case 'admin': ham = d.adminTab; break;
    case 'satin-alma': ham = d.purchasingSubTab; break;
    case 'reports': ham = d.appReportsTab; break;
    case 'muhasebe': ham = muhasebeKimliginiDurumdanBul(d.muhasebeTab, d.muhasebeAccountingTab); break;
    default: ham = '';
  }
  return ALT_SEKME_DESENI.test(ham) ? ham : '';
}
