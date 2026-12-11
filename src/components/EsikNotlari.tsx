import { mc } from '../i18n/muhasebe';

/** Muhasebe eşik kutularının yanındaki notlar (D1): okuma düştüyse «varsayılan kullanılıyor», yazma yetkisi yoksa kimin değiştirebileceği. */
export function EsikNotlari({ yazabilir, okunamadi, dil }: { yazabilir: boolean; okunamadi: boolean; dil: string }) {
  const s = mc(dil);
  return (
    <>
      {okunamadi && <span role="status" className="text-[10px] text-amber-600">{s.esik_kayitli_deger_okunamadi}</span>}
      {!yazabilir && <span className="text-[10px] text-gray-500">{s.esik_yalniz_yonetici_ve_mudur_degistirir}</span>}
    </>
  );
}
