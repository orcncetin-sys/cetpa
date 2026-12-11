/**
 * beyanDonemi.ts: Vergi Takvimi'nde aylık beyanın dönemi (onarım turu 3, O3-3, 08.12.2026).
 *
 * Aylık beyan (KDV, Muhtasar, Damga, SGK, Ba-Bs) son tarihinden BİR ÖNCEKİ ayın beyanıdır: Ocak'ta verilen KDV, önceki yılın Aralık
 * ayınındır. Kayıtlı `donem` alanı ödeme ayıyla yazılmış durumda (canlıda 65 satır); o alan bu turda değişmez, yalnız ekrandaki
 * etiket ve KDV önerisi bu yardımcıdan beslenir. Kalıcı düzeltme ve satırların göçü ayrı karardır.
 */

/** Aylık ve yıl içi şablonlar: hangi türün aylık olduğunun TEK kaynağı (`generateDeadlines` de bunu kullanır). */
export const RECURRING_TEMPLATES = [
  { vergiTuru: 'KDV Beyannamesi', gunOfMonth: 26, monthly: true },
  { vergiTuru: 'Muhtasar ve Prim Hizmet Beyannamesi', gunOfMonth: 26, monthly: true },
  { vergiTuru: 'Damga Vergisi', gunOfMonth: 26, monthly: true },
  { vergiTuru: 'SGK Bildirimi', gunOfMonth: 23, monthly: true },
  { vergiTuru: 'Ba-Bs Formu', gunOfMonth: 31, monthly: true },
];

/**
 * Aylık tür + okunabilir `sonTarih` → 'YYYY/AA' (bir önceki ay). Aylık olmayan tür ya da okunamayan tarih → kayıtlı `donem` aynen.
 */
export function beyanDonemi(satir: { vergiTuru: string; sonTarih: string; donem: string }): string {
  if (!RECURRING_TEMPLATES.some(t => t.monthly && t.vergiTuru === satir.vergiTuru)) return satir.donem;
  const m = /^(\d{4})-(\d{2})-\d{2}/.exec(satir.sonTarih);
  if (!m) return satir.donem;
  const yil = Number(m[1]);
  const ay = Number(m[2]);
  if (ay < 1 || ay > 12) return satir.donem;
  const oncekiYil = ay === 1 ? yil - 1 : yil;
  const oncekiAy = ay === 1 ? 12 : ay - 1;
  return `${oncekiYil}/${String(oncekiAy).padStart(2, '0')}`;
}
