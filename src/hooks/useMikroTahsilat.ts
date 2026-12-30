/**
 * useMikroTahsilat.ts — `mikroCariHareketler`'i dinler, AÇIK ALACAK (tahsilat) listesini döndürür.
 *
 * Neden var: Muhasebe → Tahsilat ekranı yalnız elle girilen `tahsilatKayitlari`
 * koleksiyonunu okuyordu; Mikro'daki gerçek borç/alacak hareketleri ekrana hiç
 * düşmüyordu (KPI'lar ve yaşlandırma sıfır görünüyordu).
 *
 * Hesap burada değil, `utils/muhasebe/mikroAcikAlacak.ts`'te: ödemeler Faturalar ve Cari Ekstre ile aynı çekirdekle kapanır.
 */
import { useState, useEffect, useMemo } from 'react';
import { mikroAcikAlacaklar, type AcikAlacak } from '../utils/muhasebe/mikroAcikAlacak';
import type { CariHareket } from '../utils/muhasebe/faturaOdemeDurumu';
import { collection, onSnapshot } from '../lib/dbClient';
import { db } from '../firebase';

export type { AcikAlacak };

/** mikroCariHareketler'i dinleyip açık alacakları döndür. `hesaplanamayanCari`: listeye ve toplamlara girmeyen cari sayısı. */
export function useMikroTahsilat(enabled: boolean): {
  acikAlacaklar: AcikAlacak[];
  hesaplanamayanCari: number;
  yuklendi: boolean;
} {
  const [belgeler, setBelgeler] = useState<CariHareket[]>([]);
  const [yuklendi, setYuklendi] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    const unsub = onSnapshot(
      collection(db, 'mikroCariHareketler'),
      (snap: { docs: Array<{ id: string; data: () => Record<string, unknown> }> }) => {
        // `id` EN SONDA: veri alanındaki `id` belge kimliğini ezmesin (iki belge aynı alanı taşıyabilir).
        setBelgeler(snap.docs.map(d => ({ ...d.data(), id: d.id })));
        setYuklendi(true);
      },
      () => { setBelgeler([]); setYuklendi(true); },
    );
    return () => unsub();
  }, [enabled]);

  const sonuc = useMemo(() => mikroAcikAlacaklar(belgeler, new Date()), [belgeler]);

  return { ...sonuc, yuklendi };
}
