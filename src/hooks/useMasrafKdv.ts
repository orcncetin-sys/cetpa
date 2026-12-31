/**
 * useMasrafKdv: KDV sekmesinin masraf / hizmet faturası KDV'si (şartname «masraf-kdv» MK4).
 *
 * Uç yalnız `etkin` (KDV alt sekmesi açık VE okuma yetkisi) ve dönem geçerliyken çağrılır. Dönem değişince yalnız SON isteğin
 * yanıtı kullanılır; önceki dönemin tutarı gösterilmez. Açılış yüküne dinleyici eklemez.
 */
import { useEffect, useState } from 'react';
import { masrafKdvGetir } from '../services/masrafKdvIstemcisi';
import type { MasrafKdvDurumu } from '../utils/muhasebe/masrafKdvGorunumu';

const KAPALI: MasrafKdvDurumu = { tur: 'kapali' };
const YUKLENIYOR: MasrafKdvDurumu = { tur: 'yukleniyor' };

export function useMasrafKdv(etkin: boolean, yil: number, ay: number): MasrafKdvDurumu {
  const gecerli = Number.isInteger(yil) && yil >= 2000 && yil <= new Date().getFullYear() && Number.isInteger(ay) && ay >= 1 && ay <= 12;
  const anahtar = etkin && gecerli ? `${yil}-${ay}` : '';
  const [sonuc, setSonuc] = useState<{ anahtar: string; durum: MasrafKdvDurumu } | null>(null);

  useEffect(() => {
    setSonuc(null);
    if (!anahtar) return;
    let aktif = true;
    const [y, a] = anahtar.split('-').map(Number);
    masrafKdvGetir(y, a).then(
      veri => { if (aktif) setSonuc({ anahtar, durum: { tur: 'veri', veri } }); },
      (e: unknown) => {
        if (!aktif) return;
        console.warn('[masraf-kdv]', e instanceof Error ? e.message : String(e));
        setSonuc({ anahtar, durum: { tur: 'hata' } });
      },
    );
    return () => { aktif = false; };
  }, [anahtar]);

  if (!anahtar) return KAPALI;
  // Etki henüz koşmadan çizilen kare: yeni dönemde eski yanıt görünmesin.
  return sonuc?.anahtar === anahtar ? sonuc.durum : YUKLENIYOR;
}
