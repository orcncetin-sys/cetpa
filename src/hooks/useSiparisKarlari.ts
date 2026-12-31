/**
 * useSiparisKarlari: açılan Mikro faturası siparişinin kâr verisi (şartname «siparis-kar» SK4). Test: useSiparisKarlari.test.ts.
 *
 * Tek uç bütün faturaları döndürür; sonuç sayfa açık kaldıkça kullanılır. İlk istek bir olaya değil KOŞULA bağlıdır (yetki, açılan MF,
 * elde sonuç yok). Yeniden istek yalnız açılan sipariş KİMLİĞİ değiştiğinde: önceki istek düştüyse ya da siparişin faturası yanıtta
 * yoksa (sipariş başına bir kez). Uçan isteğin sonucu panel kapansa da saklanır.
 */
import { useEffect, useRef, useState } from 'react';
import { siparisKarlariGetir } from '../services/siparisKarIstemcisi';
import { siparisFaturasi, type KarEvrakli, type MikroKar } from '../utils/siparisler/siparisFifoKari';
import { isAllowed, APP_ROLES } from '../lib/rbac';
import type { SiparisFaturaKari } from '../server/rapor/siparisKarlari';

export interface KarSiparisi extends KarEvrakli { id: string; source?: string }

export function useSiparisKarlari(userRole: string, acilan: KarSiparisi | null) {
  // Sunucu ucunun kapısıyla AYNI soru; her çizimde okunur (rol simülatörü sayfa açıkken değişebilir).
  const yetkili = isAllowed(APP_ROLES.find(r => r === userRole) ?? null, 'mikroFaturalar', 'read');
  const mf = acilan?.source === 'mikro-fatura' ? acilan : null;
  const kimlik = mf?.id ?? null;

  const [sonuc, setSonuc] = useState<SiparisFaturaKari[] | null>(null);
  const [ucuyor, setUcuyor] = useState(false);
  /** Son isteği düşen siparişin kimliği; son istek başarılıysa `null`. */
  const [dusen, setDusen] = useState<string | null>(null);
  const bagli = useRef(true);
  const oncekiKimlik = useRef<string | null>(null);
  const ucanRef = useRef(false);
  const yenidenIstenen = useRef(new Set<string>());

  useEffect(() => { bagli.current = true; return () => { bagli.current = false; }; }, []);

  useEffect(() => {
    const degisti = oncekiKimlik.current !== kimlik;
    oncekiKimlik.current = kimlik;
    if (!yetkili || !mf || ucanRef.current) return;
    if (dusen !== null) {
      if (!degisti && (sonuc !== null || dusen === mf.id)) return;
    } else if (sonuc !== null) {
      if (!degisti || siparisFaturasi(sonuc, mf) !== null || yenidenIstenen.current.has(mf.id)) return;
      yenidenIstenen.current.add(mf.id);
    }
    const isteyen = mf.id;
    ucanRef.current = true;
    setUcuyor(true);
    siparisKarlariGetir().then(
      faturalar => {
        ucanRef.current = false;
        if (!bagli.current) return;
        setSonuc(faturalar); setDusen(null); setUcuyor(false);
      },
      (e: unknown) => {
        ucanRef.current = false;
        if (!bagli.current) return;
        console.warn('[siparis-karlari]', e instanceof Error ? e.message : String(e));
        setDusen(isteyen); setUcuyor(false);
      },
    );
    // `mf` her çizimde yeni nesne olabilir: istek kararı yalnız kimlik, yetki ve isteğin sonucuyla değişir.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yetkili, kimlik, sonuc, dusen]);

  /** Yetkisiz rolde ve MF olmayan siparişte `undefined`: eldeki sonuç VERİLMEZ. */
  const kar = (o: KarSiparisi): MikroKar | undefined => {
    if (!yetkili || o.source !== 'mikro-fatura') return undefined;
    const fatura = sonuc ? siparisFaturasi(sonuc, o) : null;
    if (fatura) return { durum: 'hazir', fatura };
    if (ucuyor) return { durum: 'yukleniyor', fatura: null };
    if (dusen !== null) return { durum: 'hata', fatura: null };
    return { durum: sonuc ? 'hazir' : 'yukleniyor', fatura: null };
  };

  return { yetkili, kar };
}
