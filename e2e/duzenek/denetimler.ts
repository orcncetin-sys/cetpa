/**
 * denetimler.ts — ORTAK denetimler (her senaryoda, oturmadan SONRA): sayfa hatası yok; hata sınırı metni yok; tam ekran katman ya
 * da pencere yok; 429 yanıtı yok; `POST /api/istemci-hatasi` gitmedi; izinli gürültü listesi dışında konsol `error` / `warning`,
 * ≥ 400 yanıt, yerel olmayan köken ve sunucu günlüğü satırı yok. Tüm sorunlar TEK iletide toplanır.
 * Hata görünürlüğü senaryosu bu «hata yok» kurallarından muaftır (`hataYok: false`) ve kendi listesini verir.
 */
import { expect } from 'vitest';
import type { E2ESayfa } from './tarayici';
import { HATA_SINIRI } from './metinler';
import { izinliListe, SUNUCU_YASAK_KALIPLAR, type EkranKimligi, type IzinliListe } from './izinliGurultu';

export interface DenetimSecenegi {
  ekran?: EkranKimligi;
  /** Verilirse `izinliListe(ekran)` yerine bu liste kullanılır (hata görünürlüğü dosyasının kendi listesi). */
  izinli?: IzinliListe;
  /** false: hata sınırı / sayfa hatası / istemci hata bildirimi kuralları uygulanmaz. */
  hataYok?: boolean;
  /** true: listede olup hiç kullanılmayan satırlar da kırmızı (liste şişmesin). Ekran bazlı listede ekranın TÜM açılış yollarından sonra. */
  kullanilmayanKirmizi?: boolean;
  /** Sunucu günlüğü ve başlangıç dizini (`DuzenekSayfa.sunucuKonsolBas`); verilmezse sunucu günlüğü denetlenmez. */
  sunucuKonsol?: string[];
  sunucuKonsolBas?: number;
}

/** Görünen, görünümün çoğunu kaplayan sabit konumlu katman / pencere var mı (açıklayıcı iletiyle). */
async function tamEkranKatman(s: E2ESayfa): Promise<string[]> {
  return s.sayfa.evaluate(() => {
    const bulunan: string[] = [];
    const gorunur = (e: Element): boolean => {
      const st = getComputedStyle(e); const r = e.getBoundingClientRect();
      return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0 && r.width > 0 && r.height > 0;
    };
    for (const e of Array.from(document.querySelectorAll('[role="dialog"], [role="alertdialog"], [aria-modal="true"]'))) {
      if (gorunur(e)) bulunan.push(`pencere: <${e.tagName.toLowerCase()} role=${e.getAttribute('role') ?? ''}> «${(e.textContent ?? '').trim().slice(0, 60)}»`);
    }
    for (const e of Array.from(document.body.querySelectorAll('*'))) {
      const st = getComputedStyle(e);
      if (st.position !== 'fixed' || !gorunur(e)) continue;
      const r = e.getBoundingClientRect();
      if (r.width >= innerWidth * 0.9 && r.height >= innerHeight * 0.9) bulunan.push(`tam ekran katman: <${e.tagName.toLowerCase()} class="${String(e.getAttribute('class') ?? '').slice(0, 60)}"> «${(e.textContent ?? '').trim().slice(0, 60)}»`);
    }
    return bulunan;
  });
}

export async function ortakDenetimler(s: E2ESayfa, o: DenetimSecenegi = {}): Promise<{ kullanilmayan: string[] }> {
  const liste = o.izinli ?? izinliListe(o.ekran);
  const sorun: string[] = [];
  const hataYok = o.hataYok !== false;
  const kullanilan = { yanit: new Set<number>(), konsol: new Set<number>(), koken: new Set<number>(), sunucu: new Set<number>() };

  if (hataYok) {
    if (s.sayfaHatalari.length) sorun.push(`sayfa hatası: ${s.sayfaHatalari.join(' | ')}`);
    const sinir = await s.sayfa.getByText(HATA_SINIRI).count();
    if (sinir) sorun.push(`hata sınırı metni görünüyor (${sinir} eşleşme)`);
    const post = s.istekler.filter(i => i.yontem === 'POST' && new URL(i.url).pathname === '/api/istemci-hatasi');
    if (post.length) sorun.push(`POST /api/istemci-hatasi gitti (${post.length} kez): ekran çökmesi bildirildi`);
  }
  for (const k of await tamEkranKatman(s)) sorun.push(k);
  for (const h of s.hataYanitlari) if (h.durum === 429) sorun.push(`429 yanıtı: ${h.yontem} ${h.yol}`);

  s.hataYanitlari.forEach(h => {
    const i = liste.yanit.findIndex(l => l.yontem === h.yontem && l.durum === h.durum && l.yol.test(h.yol));
    if (i < 0) sorun.push(`izinsiz hata yanıtı: ${h.durum} ${h.yontem} ${h.yol}`); else kullanilan.yanit.add(i);
  });
  s.konsol.forEach(k => {
    const i = liste.konsol.findIndex(l => l.tur === k.tur && l.metin.test(k.metin) && (!l.url || l.url.test(k.url)));
    if (i < 0) sorun.push(`izinsiz konsol ${k.tur}: ${k.metin.split('\n')[0].slice(0, 160)} [${k.url.replace(s.yerel, '')}]`); else kullanilan.konsol.add(i);
  });
  for (const koken of s.kokenler.keys()) {
    if (koken === new URL(s.yerel).origin) continue;
    const i = liste.koken.findIndex(l => l.koken === koken);
    if (i < 0) sorun.push(`izinsiz dış köken: ${koken}`); else kullanilan.koken.add(i);
  }
  if (o.sunucuKonsol) {
    o.sunucuKonsol.slice(o.sunucuKonsolBas ?? 0).filter(x => x.startsWith('E ') || x.startsWith('W ')).forEach(x => {
      if (SUNUCU_YASAK_KALIPLAR.some(k => k.test(x))) { sorun.push(`sunucu günlüğü (SQL / işlem bozulması): ${x.slice(0, 200)}`); return; }
      const i = liste.sunucuKonsol.findIndex(l => l.kalip.test(x));
      if (i < 0) sorun.push(`izinsiz sunucu günlüğü: ${x.slice(0, 200)}`); else kullanilan.sunucu.add(i);
    });
  }

  const kullanilmayan = [
    ...liste.yanit.filter((_, i) => !kullanilan.yanit.has(i)).map(l => `yanıt ${l.yontem} ${l.yol} ${l.durum}`),
    ...liste.konsol.filter((_, i) => !kullanilan.konsol.has(i)).map(l => `konsol ${l.tur} ${l.metin}`),
    ...liste.koken.filter((_, i) => !kullanilan.koken.has(i)).map(l => `köken ${l.koken}`),
    ...(o.sunucuKonsol ? liste.sunucuKonsol.filter((_, i) => !kullanilan.sunucu.has(i)).map(l => `sunucu günlüğü ${l.kalip}`) : []),
  ];
  if (o.kullanilmayanKirmizi) for (const u of kullanilmayan) sorun.push(`kullanılmayan izin satırı: ${u}`);

  expect(sorun, `ortak denetimler${o.ekran ? ` (${o.ekran})` : ''}`).toEqual([]);
  return { kullanilmayan };
}
