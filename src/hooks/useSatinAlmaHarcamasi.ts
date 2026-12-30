/**
 * useSatinAlmaHarcamasi: bütçe aylarının harcaması (şartname BE2 / BE6).
 *
 * Uç yalnız `etkin` (bütçe alt sekmesi açık VE bütçeler yüklendi), okuma yetkisi ve en az bir ay varken çağrılır; ay kümesi
 * değişince yeniden, yalnız SON isteğin yanıtı kullanılır. İstek sürerken bir önceki yanıt elde kalır (yanıtta olmayan ay ekranda
 * «…»); istek düşerse elde veri KALMAZ («—»).
 */
import { useEffect, useState } from 'react';
import { satinAlmaHarcamasiGetir } from '../services/satinAlmaHarcamasiIstemcisi';
import { isAllowed, type AppRole } from '../lib/rbac';
import type { Harcama } from '../server/rapor/satinAlmaHarcamasi';

export interface HarcamaSonucu { hal: 'yok' | 'yukleniyor' | 'hazir' | 'hata'; harcama: Harcama | null }

const YOK: HarcamaSonucu = { hal: 'yok', harcama: null };
type Durum = HarcamaSonucu & { anahtar: string };
const BOS: Durum = { ...YOK, anahtar: '' };

export function useSatinAlmaHarcamasi(etkin: boolean, rol: AppRole | null, aylar: readonly string[]): HarcamaSonucu {
  // Sunucu ucunun kapısıyla AYNI soru.
  const anahtar = etkin && isAllowed(rol, 'purchaseBudgets', 'read') ? aylar.join(',') : '';
  const [durum, setDurum] = useState<Durum>(BOS);

  useEffect(() => {
    if (!anahtar) { setDurum(BOS); return; }
    let aktif = true;
    setDurum(o => ({ anahtar, hal: 'yukleniyor', harcama: o.harcama }));
    satinAlmaHarcamasiGetir(anahtar.split(',')).then(
      harcama => { if (aktif) setDurum({ anahtar, hal: 'hazir', harcama }); },
      (e: unknown) => {
        if (!aktif) return;
        console.warn('[satin-alma-harcamasi]', e instanceof Error ? e.message : String(e));
        setDurum({ anahtar, hal: 'hata', harcama: null });
      },
    );
    return () => { aktif = false; };
  }, [anahtar]);

  if (!anahtar) return YOK;
  // Etki henüz koşmadan çizilen kare: yeni ay kümesi «hazır» görünmesin.
  return durum.anahtar === anahtar ? { hal: durum.hal, harcama: durum.harcama } : { hal: 'yukleniyor', harcama: durum.harcama };
}
