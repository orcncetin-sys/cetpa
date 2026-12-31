/** Kâr / zarar tutarının rengi: bilinmeyen gri, artı (ve sıfır) yeşil, eksi kırmızı. Muhasebe raporları ve siparişteki kâr aynı kuralı okur. */
export const isaretRengi = (n: number): string => (!Number.isFinite(n) ? 'text-gray-400' : n >= 0 ? 'text-green-600' : 'text-red-600');
