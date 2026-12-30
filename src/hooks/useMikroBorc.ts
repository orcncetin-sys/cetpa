/**
 * useMikroBorc.ts — `mikroCariHareketler`'i dinler, AÇIK BORÇ (Ödeme Takvimi) listesini döndürür (`useMikroTahsilat` örneği).
 * Hesap burada değil, `utils/muhasebe/mikroAcikAlacak.ts`'te.
 *
 * `yuklendi` yalnız koleksiyonun ilk tam görüntüsü geldiyse doğrudur (`isCollectionReady`). Dinleyici hatası «yüklendi»
 * SAYILMAZ: boş liste «Bekleyen ödeme yok» diye okunurdu; ekran süre dolunca «yüklenemedi» yazar.
 */
import { useState, useEffect, useMemo } from 'react';
import { mikroAcikBorclar } from '../utils/muhasebe/mikroAcikAlacak';
import type { CariHareket } from '../utils/muhasebe/faturaOdemeDurumu';
import { collection, onSnapshot, isCollectionReady } from '../lib/dbClient';
import { db } from '../firebase';

export function useMikroBorc(enabled: boolean, iadeKimlikleri: ReadonlySet<string>) {
  const [durum, setDurum] = useState<{ belgeler: CariHareket[]; yuklendi: boolean }>({ belgeler: [], yuklendi: false });

  useEffect(() => {
    if (!enabled) return;
    const unsub = onSnapshot(
      collection(db, 'mikroCariHareketler'),
      (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => {
        setDurum({
          // `id` EN SONDA: veri alanındaki `id` belge kimliğini ezmesin.
          belgeler: snap.docs.map(d => ({ ...d.data(), id: d.id })),
          yuklendi: isCollectionReady('mikroCariHareketler'),
        });
      },
    );
    return () => unsub();
  }, [enabled]);

  const sonuc = useMemo(() => mikroAcikBorclar(durum.belgeler, new Date(), iadeKimlikleri), [durum.belgeler, iadeKimlikleri]);

  return { ...sonuc, yuklendi: durum.yuklendi };
}
