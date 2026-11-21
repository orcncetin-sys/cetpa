/**
 * yazdirmadaAcikTema.ts — yazdırma süresince koyu temayı kaldırır (2026-11-21).
 *
 * Neden var: `.dark …` kuralları `@media screen` içinde değil, yazdırmada da geçerli. Koyu temadayken `window.print()`
 * (depo / araç QR etiketi, teklif) açık renkli metni beyaz kâğıda basıyordu: QR etiketinde konum adı
 * #a2a2a3, kâğıtta 2.55. `beforeprint`'te `dark` sınıfı kökten kalkar, `afterprint`'te tema koyuysa geri konur.
 *
 * Temanın kendisine dokunmaz (App.tsx'teki `darkMode` eşitlemesi aynı kalır). `koyuMu` GÜNCEL temayı döndürmelidir
 * (ref'ten okunur): yazdırma penceresi açıkken tema başka sekmeden değişirse `afterprint` eski değeri geri koymaz.
 *
 * @returns dinleyicileri kaldıran temizlik işlevi (`useEffect` dönüşü).
 */
export function yazdirmadaAcikTema(koyuMu: () => boolean): () => void {
  const kok = document.documentElement;
  const yazdirmadanOnce = () => kok.classList.remove('dark');
  const yazdirmadanSonra = () => { if (koyuMu()) kok.classList.add('dark'); };
  window.addEventListener('beforeprint', yazdirmadanOnce);
  window.addEventListener('afterprint', yazdirmadanSonra);
  return () => {
    window.removeEventListener('beforeprint', yazdirmadanOnce);
    window.removeEventListener('afterprint', yazdirmadanSonra);
  };
}
