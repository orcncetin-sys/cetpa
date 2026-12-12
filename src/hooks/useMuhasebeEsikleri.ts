import { useState, useEffect, useRef, useCallback } from 'react';
// dbClient SHIM'inden (PostgreSQL'e giden); `firebase/firestore` değil — bkz. useSekmeVerileri.ts başlığı. Yalnız YAZMA için.
import { doc, setDoc, serverTimestamp } from '../lib/dbClient';
import { db } from '../firebase';
import { authFetch } from '../services/authFetch';
import { isAllowed, yalnizYoneticiMi, type AppRole } from '../lib/rbac';
import {
  ONAY_LIMITI_VARSAYILAN, HATIRLATMA_GUNLERI_VARSAYILAN, ESIK_AYAR_ANAHTARI,
  esikSayisiGecerli as sayiGecerli, esikGunleriGecerli as gunlerGecerli, esikleriCoz,
} from '../lib/muhasebeEsikleri';

export { ONAY_LIMITI_VARSAYILAN, HATIRLATMA_GUNLERI_VARSAYILAN };

/**
 * useMuhasebeEsikleri — Muhasebe'deki iki eşik KALICI (onarım 4, O4-B3, 08.12.2026):
 *   • sipariş onay limiti (Phase 560, varsayılan 50.000 ₺),
 *   • tahsilat hatırlatma günleri (Phase 607, varsayılan 7 / 14 / 30).
 *
 * Saklama: `settings/muhasebeEsikleri`. Anahtar sunucuda `PER_COMPANY_SETTINGS`'te (server.ts) olduğundan gerçek belge kimliği
 * `<kiracı>__muhasebeEsikleri` olur; istemci düz anahtarı kullanır.
 *
 * OKUMA (D1, 08.12.2026): `settings` koleksiyonunu yalnız Yönetici / Müdür okur (rbac `ADMIN_ONLY_COLLECTIONS`, DEĞİŞMEDİ); Muhasebe
 * sekmesinin tam yetkili rolü Muhasebe ise kayıtlı eşiği göremiyordu. Bu yüzden okuma BÜTÜN roller için tek yoldan, rol kapılı salt
 * okuma ucundan yapılır: `GET /api/muhasebe/esikler` (istemci dinleyicisi YOK). Uç düşerse varsayılanlar kalır VE `okunamadi` true
 * olur (ekran notu gösterir; sessiz varsayılan yok). Kapıdan geçmeyen rolde istek hiç atılmaz.
 * YAZMA: `settings`'e yalnız `isAllowed(rol, 'settings', 'write')` olan rol yazar. Yazamayan rolde `yazabilir`
 * false, ayarlayıcılar hiçbir şey yapmaz (istek atılmaz, ekran değişmez); ekran kutuları devre dışı çizer. ONAY LİMİTİ ayrıca yalnız Yönetici'ye
 * açıktır (`limitYazabilir`; Müdür yalnız hatırlatma günlerini yazar). Yazım reddedilirse
 * bildirim görünür ve ekran eski değere döner.
 *
 * Geçersiz değer (sayı değil, eksi, boş / bozuk liste) hem yazılmaz hem de uçtan okunurken yok sayılır (kural: lib/muhasebeEsikleri).
 * Yazım 600 ms geciktirilir: Muhasebe'deki sayı kutuları her tuşta değer üretir.
 */
const OKUMA_UCU = '/api/muhasebe/esikler';

const YAZIM_GECIKMESI_MS = 600;

export function useMuhasebeEsikleri(enabled: boolean, dil: string, bildir: (mesaj: string, tur?: string) => void, rol: AppRole | null) {
  const okuyabilir = isAllowed(rol, 'mikroFaturalar', 'read');   // sunucu ucunun kapısıyla AYNI soru
  const yazabilir = isAllowed(rol, 'settings', 'write');
  const limitYazabilir = yalnizYoneticiMi(rol, false);   // onay limitini yalnız Yönetici değiştirir (sunucu: onayLimitiEngeli); hatırlatma günleri `yazabilir`'de
  const [okunamadi, setOkunamadi] = useState(false);
  const [onayLimiti, setOnayLimiti] = useState<number>(ONAY_LIMITI_VARSAYILAN);
  const [hatirlatmaGunleri, setHatirlatmaGunleri] = useState<number[]>([...HATIRLATMA_GUNLERI_VARSAYILAN]);
  // Son DOĞRULANMIŞ (belgeden okunan ya da başarıyla yazılan) değerler: yazım reddedilirse buraya dönülür.
  const onayli = useRef<{ onayLimiti: number; hatirlatmaGunleri: number[] }>({
    onayLimiti: ONAY_LIMITI_VARSAYILAN, hatirlatmaGunleri: [...HATIRLATMA_GUNLERI_VARSAYILAN],
  });
  const zamanlayici = useRef<{ onayLimiti?: ReturnType<typeof setTimeout>; hatirlatmaGunleri?: ReturnType<typeof setTimeout> }>({});
  const bildirRef = useRef(bildir);
  bildirRef.current = bildir;
  const dilRef = useRef(dil);
  dilRef.current = dil;

  useEffect(() => {
    if (!enabled || !okuyabilir) return;
    let aktif = true;
    void (async () => {
      let okunan: ReturnType<typeof esikleriCoz> | null = null;
      try {
        const r = await authFetch(OKUMA_UCU);
        const j: unknown = await r.json();
        okunan = r.ok && j && typeof j === 'object' && (j as { success?: unknown }).success === true ? esikleriCoz(j) : null;
      } catch { okunan = null; }
      if (!aktif) return;
      setOkunamadi(okunan === null);
      if (okunan === null) return;
      onayli.current = { onayLimiti: okunan.onayLimiti, hatirlatmaGunleri: okunan.hatirlatmaGunleri };
      setOnayLimiti(okunan.onayLimiti);
      setHatirlatmaGunleri(okunan.hatirlatmaGunleri);
    })();
    return () => { aktif = false; };
  }, [enabled, okuyabilir]);

  useEffect(() => () => {
    Object.values(zamanlayici.current).forEach(t => t && clearTimeout(t));
  }, []);

  const yaz = useCallback(<K extends 'onayLimiti' | 'hatirlatmaGunleri'>(
    alan: K, deger: { onayLimiti: number; hatirlatmaGunleri: number[] }[K],
    geriDon: (v: { onayLimiti: number; hatirlatmaGunleri: number[] }[K]) => void,
  ) => {
    const onceki = zamanlayici.current[alan];
    if (onceki) clearTimeout(onceki);
    zamanlayici.current[alan] = setTimeout(() => {
      setDoc(doc(db, 'settings', ESIK_AYAR_ANAHTARI), { [alan]: deger, updatedAt: serverTimestamp() }, { merge: true })
        .then(() => { onayli.current[alan] = deger as never; })
        .catch(() => {
          geriDon(onayli.current[alan] as { onayLimiti: number; hatirlatmaGunleri: number[] }[K]);
          bildirRef.current(dilRef.current === 'tr' ? 'Eşik kaydedilemedi.' : 'Threshold could not be saved.', 'error');
        });
    }, YAZIM_GECIKMESI_MS);
  }, []);

  const onayLimitiAyarla = useCallback((n: number) => {
    if (!limitYazabilir || !sayiGecerli(n)) return;
    setOnayLimiti(n);
    yaz('onayLimiti', n, setOnayLimiti);
  }, [yaz, limitYazabilir]);

  const hatirlatmaGunleriAyarla = useCallback((g: number[]) => {
    if (!yazabilir || !gunlerGecerli(g)) return;
    setHatirlatmaGunleri(g);
    yaz('hatirlatmaGunleri', g, setHatirlatmaGunleri);
  }, [yaz, yazabilir]);

  return { onayLimiti, hatirlatmaGunleri, onayLimitiAyarla, hatirlatmaGunleriAyarla, yazabilir, limitYazabilir, okunamadi };
}
