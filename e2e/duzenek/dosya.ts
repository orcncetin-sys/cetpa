/**
 * dosya.ts — bir `*.e2e.test.ts` dosyasının ömrü: dosya = sunucu ömrü. `beforeAll`da `duzenekAc()`, `afterAll`da `d.kapat()`.
 * Her test `d.sayfaAc(kimlik)` ile KENDİ bağlamını ve sayfasını açar (temiz depo / önbellek). Aynı dosyada rol / kiracı değişen
 * senaryolar FARKLI kimlik (uid) kullanır: sunucu rol / kiracı / abonelik önbellekleri kimlik anahtarlıdır ve 60 sn tutulur.
 * Dosya başına sayfa yüklemesi 40'ı aşmamalı (hız sınırı kovaları süreç belleğindedir).
 *
 * Sıra: ön denetimler (tarayıcı, dist) → sunucu → tohum (ilk istekten ÖNCE). Kapanış: bağlamlar, tarayıcı, sunucu.
 */
import type { Browser } from 'playwright-core';
import { onDenetimler } from './onDenetim';
import { sunucuBaslat, type Sunucu, type Pg } from './sunucu';
import { sayfaAc, type E2ESayfa } from './tarayici';
import { belirtecUret } from './belirtec';
import { YONETICI, kimligiTohumla, ekranVerileriniTohumla, type Kimlik } from './tohum';

/** Sayfa + sunucu günlüğünün sayfa açıldığı andaki uzunluğu (ortak denetimler yalnız bu testin günlüğünü inceler). */
export interface DuzenekSayfa extends E2ESayfa { sunucuKonsolBas: number }

export interface Duzenek {
  sunucu: Sunucu;
  tarayici: Browser;
  /** Verilen kimlikle (varsayılan: Yönetici) yeni bağlam + sayfa açar; kimlik `tohumla` ile ÖNCEDEN yazılmış olmalıdır. */
  sayfaAc: (kimlik?: Kimlik) => Promise<DuzenekSayfa>;
  kapat: () => Promise<void>;
}

/** Bir dosyanın (= bir sunucunun) açabileceği en çok sayfa yüklemesi: aşılırsa hız sınırı kovası 429 üretebilir. */
export const SAYFA_YUKLEME_SINIRI = 40;

export async function duzenekAc(tohumla?: (pg: Pg) => Promise<void>): Promise<Duzenek> {
  const tarayici = await onDenetimler();
  let sunucu: Sunucu | undefined;
  const acik: E2ESayfa[] = [];
  const kapat = async (): Promise<void> => {
    const yukleme = acik.reduce((n, s) => n + s.istekler.filter(i => i.tur === 'document' && new URL(i.url).origin === s.yerel).length, 0);
    for (const s of acik) await s.kapat().catch(() => undefined);
    await tarayici.close().catch(() => undefined);
    if (sunucu) await sunucu.kapat();
    if (yukleme > SAYFA_YUKLEME_SINIRI) {
      throw new Error(`Dosya başına sayfa yüklemesi ${SAYFA_YUKLEME_SINIRI}'ı aştı: ${yukleme} (hız sınırı kovaları süreç belleğindedir; senaryoyu böl)`);
    }
  };
  try {
    sunucu = await sunucuBaslat();
    await (tohumla ?? (async pg => { await kimligiTohumla(pg, YONETICI); await ekranVerileriniTohumla(pg); }))(sunucu.pg);
  } catch (e) { await kapat(); throw e; }
  const s = sunucu;
  return {
    sunucu: s, tarayici, kapat,
    sayfaAc: async (kimlik = YONETICI) => {
      const sayfa = await sayfaAc(tarayici, `http://127.0.0.1:${s.port}`, {
        uid: kimlik.uid, email: kimlik.email, ad: kimlik.ad, belirtec: belirtecUret(kimlik.uid, kimlik.email, s.sir),
      });
      acik.push(sayfa);
      return Object.assign(sayfa, { sunucuKonsolBas: s.konsol.length });
    },
  };
}
