/**
 * hataParcaDeseni.ts — «eksik paket / tembel yükleme hatası» tanımının TEK yeri (YY-1.1, K2 `parca` türü; 12.12.2026).
 *
 * Yeni sürüm yayınlanınca açık kalan eski sekmeler, artık sunucuda olmayan paket parçalarını isteyip bu hatayı alır. Hata kodda değil
 * sürüm uyuşmazlığındadır: kullanıcıya «sayfayı yenile» denir, bekçiyi şişirmesin diye `tur: 'parca'` (gürültü kovası) ile bildirilir.
 * `TabErrorBoundary` ve hata bildirimi AYNI tanımı kullanır (eskiden `App.tsx` içinde satır içi düzenli ifadeydi).
 *
 * `Failed to fetch` da burada: dinamik `import()` ağ hatasında tarayıcı (Chromium) bu iletiyi verir; sunucu tarafı fetch hatalarından
 * ayrılamaz — bilinçli kabul (aynı tanım `TabErrorBoundary`'deki «Sayfayı Yenile» düğmesini zaten tetikliyordu).
 */
export const PARCA_HATASI_DESENI = /dynamically imported module|Loading chunk|Importing a module script failed|Failed to fetch/i;

/** İleti eksik paket / tembel yükleme hatasına mı ait? Metin olmayan girdi → false. */
export function parcaHatasiMi(ileti: unknown): boolean {
  return typeof ileti === 'string' && PARCA_HATASI_DESENI.test(ileti);
}
