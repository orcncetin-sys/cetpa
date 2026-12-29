import { useState, useEffect } from 'react';
import { authFetch } from '../services/authFetch';
import { isAllowed, type AppRole } from '../lib/rbac';
import type { FaturaOdemeDurumu } from '../utils/muhasebe/faturaOdemeDurumu';

/**
 * useFaturaOdemeDurumu — Faturalar sekmesindeki Mikro satırlarının ödeme durumu (şartname «Faturalar ödeme durumu» OD14, 29.12.2026).
 *
 * Değer sunucuda hesaplanır (`GET /api/muhasebe/fatura-odeme-durumu`, Mikro cari hareketlerinden); hiçbir yerde saklanmaz. `etkin`
 * her doğru olduğunda yeniden istenir. Yeni istek başlarken ve hatada harita BOŞTUR: eski durum yeni hâlin yanında görünmez.
 */
const UC = '/api/muhasebe/fatura-odeme-durumu';

export type OdemeDurumuHali = 'yok' | 'yukleniyor' | 'hazir' | 'hata';
type Durumlar = ReadonlyMap<string, FaturaOdemeDurumu>;
interface Sonuc { hal: OdemeDurumuHali; durumlar: Durumlar }

const BOS: Durumlar = new Map();
const YOK: Sonuc = { hal: 'yok', durumlar: BOS };

const duzNesne = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Uç yanıtını çözer; `null` = hata. Bozuk girişler tek tek elenir. */
export function odemeDurumuYanitiCoz(basarili: boolean, govde: unknown): Durumlar | null {
  if (!basarili || !duzNesne(govde) || govde.success !== true || !duzNesne(govde.durumlar)) return null;
  const sonuc = new Map<string, FaturaOdemeDurumu>();
  for (const [id, giris] of Object.entries(govde.durumlar)) {
    if (!duzNesne(giris)) continue;
    const { durum, acik } = giris;
    if (durum !== 'odendi' && durum !== 'kismi' && durum !== 'odenmedi') continue;
    if (typeof acik !== 'number' || !Number.isFinite(acik) || acik < 0) continue;
    sonuc.set(id, { durum, acik });
  }
  return sonuc;
}

export function useFaturaOdemeDurumu(etkin: boolean, rol: AppRole | null): Sonuc {
  const istenir = etkin && isAllowed(rol, 'mikroCariHareketler', 'read');   // sunucu ucunun kapısıyla AYNI soru
  const [sonuc, setSonuc] = useState<Sonuc>(YOK);

  useEffect(() => {
    if (!istenir) { setSonuc(YOK); return; }
    let aktif = true;
    setSonuc({ hal: 'yukleniyor', durumlar: BOS });
    void (async () => {
      let durumlar: Durumlar | null;
      try {
        const r = await authFetch(UC);
        durumlar = odemeDurumuYanitiCoz(r.ok, await r.json());
      } catch { durumlar = null; }
      if (!aktif) return;
      setSonuc(durumlar === null ? { hal: 'hata', durumlar: BOS } : { hal: 'hazir', durumlar });
    })();
    return () => { aktif = false; };
  }, [istenir, rol]);

  // Kapanışta etki henüz koşmadan çizilen karede eski harita görünmesin.
  return istenir ? sonuc : YOK;
}
