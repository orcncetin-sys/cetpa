/**
 * useEBelgeOzeti — e-belge durum özeti (`GET /api/mikro/ebelge/ozet`): GİB durum sorgusunun, gelen kutusu ve e-irsaliye çekimlerinin
 * SON sonucu (şartname «e-belge gece» EG8, 08.12.2026). Okuyanlar: Pano E-Belge kartı, e-Belge Merkezi rozeti.
 *
 * ROL KAPISI (İ3 «ölü düğme yok», İ4 «tek kaynak»): kanca parametre almaz; rolü depodan okur ve isteğin koşulunu ORTAK TABLODAN
 * (`lib/mikroUcKapilari`) sorar. Kapıdan geçmeyen rolde istek HİÇ atılmaz («yetki yok»). Rol depoya açılıştan sonra geldiği için
 * (deponun varsayılan rolü kapıdan geçmez) etki `[yetkili]` bağımlılığıyla kurulur: rol kapıdan geçtiği an istek BİR kez atılır.
 *
 * SAHTE KESİNLİK YOK: istek düşerse durum «alınamadı»dır; çağıran «bağlı değil» DEMEZ, «—» basar.
 * Tek seferlik istek, canlı dinleyici DEĞİL: durum gecede bir (ve elle çekimde) değişir. Elle çekimden sonra ekran `yenile()` ile
 * özeti yeniden ister (ikinci dönüş değeri); kart yalnız durumu okur.
 */
import { useCallback, useEffect, useState } from 'react';
import { authFetch } from '../services/authFetch';
import { useAppStore } from '../store/appStore';
import { ucKapisindanGecer, type MikroKapiliUc } from '../lib/mikroUcKapilari';
import { ozetCoz, type EBelgeOzeti } from '../utils/ebelge/ebelgeOzeti';

const OZET_UCU = 'GET /api/mikro/ebelge/ozet' as const satisfies MikroKapiliUc;
/** Ortak tablo anahtarının yol parçası (`'GET /api/…'` → `'/api/…'`). */
const OZET_YOLU = OZET_UCU.slice(OZET_UCU.indexOf(' ') + 1);

export type EBelgeOzetDurumu =
  | { tur: 'yetkiYok' }
  | { tur: 'yukleniyor' }
  | { tur: 'alinamadi' }
  | { tur: 'geldi'; ozet: EBelgeOzeti };

export function useEBelgeOzeti(): readonly [EBelgeOzetDurumu, () => void] {
  const yetkili = ucKapisindanGecer(useAppStore(s => s.userRole), OZET_UCU);
  const [sonuc, setSonuc] = useState<{ tur: 'alinamadi' } | { tur: 'geldi'; ozet: EBelgeOzeti } | null>(null);
  const [surum, setSurum] = useState(0);
  const yenile = useCallback(() => setSurum(s => s + 1), []);

  useEffect(() => {
    if (!yetkili) return;
    let aktif = true;
    void (async () => {
      let ozet: EBelgeOzeti | null = null;
      try {
        const r = await authFetch(OZET_YOLU);
        const j: unknown = await r.json();
        ozet = r.ok ? ozetCoz(j) : null;
      } catch { ozet = null; }
      if (aktif) setSonuc(ozet ? { tur: 'geldi', ozet } : { tur: 'alinamadi' });
    })();
    return () => { aktif = false; };
  }, [yetkili, surum]);

  if (!yetkili) return [{ tur: 'yetkiYok' }, yenile];
  return [sonuc ?? { tur: 'yukleniyor' }, yenile];
}
