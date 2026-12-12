/**
 * ozetUret.ts — Mikro belgesinden (OpenAPI) istek-şeması ÖZETİ üreten SAF işlev (YY-2.2a, şartname K2; 12.12.2026).
 *
 * NEDEN: Mikro belgesi 678 KB ve depo DIŞINDA durur. Sözleşme testi (`sozlesme.test.ts`) belgeye karşı yöntem / zarf / alan
 * denetimi yapar; bunun için gereken yalnız İSTEK şemasıdır. Özet depoya girer (`mikroBelgeOzeti.json`), belgenin kendisi girmez.
 * KAPSAM: özet YALNIZ kodun kullandığı yöntemleri (`yontemler.ts` tablosu) içerir. Belge üçüncü tarafındır ve bu depo herkese
 * açıktır: sözleşme testinin ihtiyacından geniş bir döküm depoya konmaz. Belge yolu da depoya yazılmaz (argüman ya da ortam değişkeni).
 * Üretim kodu özeti içe AKTARMAZ; yalnız test okur.
 *
 * ÖZET BİÇİMİ (TARİH YOK: aynı belge → aynı bayt):
 *   { kaynakSha256, yontemSayisi, ozetSha256, yontemler: [ { ad, http, zarfBelirsiz, baglam, dis, ici } … ] }
 *   - `ad`   : yolun SON parçası, olduğu gibi (yol önekinin beş farklı yazımı sözleşmenin parçası DEĞİL).
 *   - `http` : belgedeki yöntem (`post` / `get`).
 *   - `dis`  : `Mikro` DIŞINDAKİ üst düzey istek alanları; `ici`: `Mikro` nesnesinin içindeki alanlar (BAĞLAM alanları hariç);
 *   - `baglam`: `Mikro` içinde bulunan bağlam alan adları (sıralı).
 *   - `zarfBelirsiz`: `Mikro` yok ya da nesne değil (APILogin, SiparisDuzeltV2, gövdesiz GET'ler …); ayrıştırıcı çökmez.
 *   - `dis` / `ici` DÜZ haritadır: alan YOLU → tür. Nesne özelliği `.` ile, dizi öğesi `[]` ile yazılır (`EBelge[].UUID`).
 *     Ara düğümler de yazılır (`EBelge` → `array`, `EBelge[]` → `object`): nesne ↔ dizi farkı türden görülür.
 * Kaynak YALNIZ `schema`dır: açıklama, örnek değer ve `required` alınmaz (kimlik bilgisi içeren örnekler özete girmez).
 * Anahtarlar İKİLİ karşılaştırmayla sıralıdır (`localeCompare` / `toLowerCase` YOK: Türkçe harfte sıra makineye bağlı olmasın).
 */
import { hash } from 'node:crypto';

/** `Mikro` nesnesinin bağlam alanları: sözleşmenin DIŞINDA (`ici`ye girmez). Son üçü (`Alias`, `FirmaNo`, `SubeNo`) bağlamın ek alanlarıdır. */
export const BAGLAM_ADLARI: readonly string[] = ['Alias', 'ApiKey', 'CalismaYili', 'FirmaKodu', 'FirmaNo', 'KullaniciKodu', 'Sifre', 'SubeNo'];

export interface YontemOzeti {
  ad: string;
  http: string;
  zarfBelirsiz: boolean;
  baglam: string[];
  dis: Record<string, string>;
  ici: Record<string, string>;
}
export interface BelgeOzeti {
  kaynakSha256: string;
  yontemSayisi: number;
  ozetSha256: string;
  yontemler: YontemOzeti[];
}

type Sema = { type?: unknown; properties?: unknown; items?: unknown };
const nesneMi = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** İkili (kod birimi) karşılaştırma — dil ve makineden bağımsız. */
export const ikiliSira = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

// `crypto.hash` (Node ≥ 21.7; engines ≥ 22): tek çağrılık sağlama. Belge özeti gönderim özeti DEĞİLDİR (`gonderimOzeti.ts` çiti ayrı konu).
export const sha256 = (metin: string): string => hash('sha256', Buffer.from(metin, 'utf8'), 'hex');

/** Şema düğümünü düz haritaya yazar (özyinelemeli; dizi öğesi `[]`). Türü olmayan düğüm `belirsiz`. */
function dugumYaz(cikti: Record<string, string>, yol: string, sema: unknown): void {
  const s: Sema = nesneMi(sema) ? sema : {};
  const tip = typeof s.type === 'string' ? s.type : 'belirsiz';
  cikti[yol] = tip;
  if (tip === 'object' && nesneMi(s.properties)) ozellikleriYaz(cikti, yol, s.properties);
  if (tip === 'array') dugumYaz(cikti, `${yol}[]`, s.items);
}
function ozellikleriYaz(cikti: Record<string, string>, onek: string, ozellikler: Record<string, unknown>): void {
  for (const ad of Object.keys(ozellikler)) dugumYaz(cikti, onek === '' ? ad : `${onek}.${ad}`, ozellikler[ad]);
}
const sirala = (h: Record<string, string>): Record<string, string> =>
  Object.fromEntries(Object.keys(h).sort(ikiliSira).map(k => [k, h[k]]));

function yontemOzeti(ad: string, islemler: Record<string, unknown>): YontemOzeti {
  const http = Object.keys(islemler).sort(ikiliSira)[0] ?? 'belirsiz';
  const islem = nesneMi(islemler[http]) ? islemler[http] : {};
  const icerik = nesneMi(islem.requestBody) && nesneMi(islem.requestBody.content) ? islem.requestBody.content : {};
  const json = nesneMi(icerik['application/json']) ? icerik['application/json'] : {};
  const sema = nesneMi(json.schema) ? json.schema : {};
  const ust = nesneMi(sema.properties) ? sema.properties : {};
  const mikro = ust.Mikro;
  const zarfVar = nesneMi(mikro) && mikro.type === 'object' && nesneMi(mikro.properties);
  const mikroOzellikleri = zarfVar ? (mikro.properties as Record<string, unknown>) : {};
  const dis: Record<string, string> = {};
  ozellikleriYaz(dis, '', Object.fromEntries(Object.entries(ust).filter(([k]) => k !== 'Mikro')));
  const ici: Record<string, string> = {};
  ozellikleriYaz(ici, '', Object.fromEntries(Object.entries(mikroOzellikleri).filter(([k]) => !BAGLAM_ADLARI.includes(k))));
  return {
    ad, http, zarfBelirsiz: !zarfVar,
    baglam: Object.keys(mikroOzellikleri).filter(k => BAGLAM_ADLARI.includes(k)).sort(ikiliSira),
    dis: sirala(dis), ici: sirala(ici),
  };
}

/** Yöntem listesinin sağlama toplamı girdisi: sıkı (boşluksuz) JSON — dosyadaki biçimden bağımsız. */
export const govdeMetni = (yontemler: readonly YontemOzeti[]): string => JSON.stringify(yontemler);

/**
 * SAF: belge metni → özet. Aynı metin (+ aynı ad kümesi) → aynı özet. Tekrarlanan yöntem adı belge kusurudur → hata.
 * `yalnizAdlar` verilirse özet YALNIZ o adlardaki yöntemleri içerir (belgede olmayan ad sessizce atlanır: tablo «belge: yok» der).
 */
export function belgedenOzet(metin: string, yalnizAdlar?: ReadonlySet<string>): BelgeOzeti {
  const belge: unknown = JSON.parse(metin.replace(/^﻿/, ''));
  const yollar = nesneMi(belge) && nesneMi(belge.paths) ? belge.paths : {};
  const yontemler: YontemOzeti[] = [];
  const gorulen = new Set<string>();
  for (const yol of Object.keys(yollar)) {
    const ad = yol.slice(yol.lastIndexOf('/') + 1);
    if (gorulen.has(ad)) throw new Error(`belgede '${ad}' yöntem adı birden çok yolda geçiyor`);
    gorulen.add(ad);
    if (yalnizAdlar && !yalnizAdlar.has(ad)) continue;
    const islemler = yollar[yol];
    yontemler.push(yontemOzeti(ad, nesneMi(islemler) ? islemler : {}));
  }
  yontemler.sort((a, b) => ikiliSira(a.ad, b.ad));
  return { kaynakSha256: sha256(metin), yontemSayisi: yontemler.length, ozetSha256: sha256(govdeMetni(yontemler)), yontemler };
}

/** Özetin dosya metni: başlık satırları + yöntem başına TEK satır (okunur fark). UTF-8, LF, sonda yeni satır. */
export function ozetMetni(ozet: BelgeOzeti): string {
  const satirlar = ozet.yontemler.map(y => JSON.stringify(y));
  return [
    '{',
    `"kaynakSha256": ${JSON.stringify(ozet.kaynakSha256)},`,
    `"yontemSayisi": ${ozet.yontemSayisi},`,
    `"ozetSha256": ${JSON.stringify(ozet.ozetSha256)},`,
    '"yontemler": [',
    satirlar.join(',\n'),
    ']',
    '}',
    '',
  ].join('\n');
}
