/**
 * CariSecici.tsx — cari adı alanı: yazdıkça süzer, YALNIZ listeden seçtirir (şartname `.wf/SARTNAME-cek-cari-secimi.md`).
 * Klavye, `aria-*`, yerel Escape dinleyicisi, odak kaybı ve `onMouseDown` seçimi `ortak/IlSecici.tsx` desenindedir.
 * Fark: kutuyu boşaltıp çıkmak seçimi SİLMEZ (son seçim döner); silme yalnız «Temizle» ile.
 * Kutu adı listeden aramaz: formdaki `ad` değerini gösterir (listeler yüklenmemiş ya da cari silinmiş olabilir).
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { oc } from '../../i18n/ortak';
import { cariKimligi } from '../../utils/muhasebe/cariImport';
import { eslesir } from '../../utils/arama';
import { vknAnahtari } from '../../lib/leadBirlestir';

export interface CariKaynagi {
  name?: unknown; company?: unknown; unvan2?: unknown; taxNo?: unknown; mikroCariKod?: unknown;
}

export interface CariSecenegi {
  /** İlk kaydın tam adı — görünen ve kaydedilen ad. */
  tamAd: string;
  vergiNo: string;
  cariKod: string;
  /** Bu satırda birleşen kayıtlar (kaynak sırasıyla); arama hepsine bakar. */
  kayitlar: CariKaynagi[];
}

export const EN_COK_SONUC = 20;

/**
 * Kaynak listeler → tekil seçenekler. Cari kodu olan kayıtlar YALNIZ kodla tekilleşir. Kodsuz kayıt, vergi nosu kodlu
 * TEK bir satırla eşleşiyorsa ona katılır; birden çok kodlu satırla eşleşiyorsa ayrı kalır; kodsuzlar kendi aralarında
 * vergi noyla birleşir. Kodu da vergi nosu da olmayan kayıt hiç birleştirilmez. Adsız («—») kayıt listeye girmez.
 * Vergi no birleştirmede `vknAnahtari`'ndan geçer: yer tutucu numara (11111111111) farklı kişileri tek satıra indirmesin.
 */
export function cariSecenekleri(kaynak: readonly CariKaynagi[]): CariSecenegi[] {
  const kayitlar = kaynak
    .map((kayit, sira) => ({ kayit, sira, kimlik: cariKimligi(kayit) }))
    .filter(k => k.kimlik.tamAd !== '—');
  type Uye = (typeof kayitlar)[number];

  const kodlu = new Map<string, Uye[]>();
  /** Vergi no → o numarayı taşıyan kodlu satırların kodları. */
  const vergidenKod = new Map<string, Set<string>>();
  for (const k of kayitlar) {
    const { cariKod } = k.kimlik;
    if (!cariKod) continue;
    const vergiNo = vknAnahtari(k.kimlik.vergiNo);
    const grup = kodlu.get(cariKod);
    if (grup) grup.push(k); else kodlu.set(cariKod, [k]);
    if (vergiNo) vergidenKod.set(vergiNo, (vergidenKod.get(vergiNo) ?? new Set()).add(cariKod));
  }

  const kodsuz = new Map<string, Uye[]>();
  const tekler: Uye[][] = [];
  for (const k of kayitlar) {
    if (k.kimlik.cariKod) continue;
    const vergiNo = vknAnahtari(k.kimlik.vergiNo);
    if (!vergiNo) { tekler.push([k]); continue; }
    const kodlar = vergidenKod.get(vergiNo);
    const hedef = kodlar?.size === 1 ? kodlu.get([...kodlar][0]) : undefined;
    if (hedef) { hedef.push(k); continue; }
    const grup = kodsuz.get(vergiNo);
    if (grup) grup.push(k); else kodsuz.set(vergiNo, [k]);
  }

  return [...kodlu.values(), ...kodsuz.values(), ...tekler]
    .map(grup => [...grup].sort((a, b) => a.sira - b.sira))
    .sort((a, b) => a[0].sira - b[0].sira)
    .map(grup => ({
      tamAd: grup[0].kimlik.tamAd,
      vergiNo: grup.find(k => k.kimlik.vergiNo)?.kimlik.vergiNo ?? '',
      cariKod: grup.find(k => k.kimlik.cariKod)?.kimlik.cariKod ?? '',
      kayitlar: grup.map(k => k.kayit),
    }));
}

/** Arama: birleşen kayıtların hepsinde ad, firma, ikinci unvan, vergi no, cari kodu ve birleşik ad. */
export function cariSuz(secenekler: readonly CariSecenegi[], arama: string): CariSecenegi[] {
  return secenekler.filter(s => s.kayitlar.some(c =>
    eslesir(arama, c.name, c.company, c.unvan2, c.taxNo, c.mikroCariKod, cariKimligi(c).tamAd)));
}

/** Alt satır: firma (yalnız adın içinde geçmiyorsa; elle girilen müşteride ad kişinindir), vergi no, cari kodu. */
export function cariAltSatiri(s: CariSecenegi): string {
  const ham = s.kayitlar[0]?.company;
  const firma = typeof ham === 'string' ? ham.trim() : '';
  const adda = s.tamAd.toLocaleLowerCase('tr-TR').includes(firma.toLocaleLowerCase('tr-TR'));
  return [adda ? '' : firma, s.vergiNo, s.cariKod].filter(Boolean).join(' · ');
}

export interface CariSeciciProps {
  id: string;
  /** Formdaki ad ve cari kodu. */
  ad: string;
  kod: string;
  cariler: readonly CariKaynagi[];
  /** Seçim ve temizleme ad ile kodu TEK çağrıda verir. */
  onSec: (ad: string, kod: string) => void;
  dil: 'tr' | 'en';
  /** «Mikro cari koduna bağlı değil.» */
  kodsuzNotu: string;
  /** `{n}` yerine gösterilmeyen sonuç sayısı yazılır. */
  dahaFazlaMetni: string;
  className: string;
}

const secenekKimligi = (id: string, sira: number): string => `${id}-secenek-${sira}`;

export default function CariSecici({ id, ad, kod, cariler, onSec, dil, kodsuzNotu, dahaFazlaMetni, className }: CariSeciciProps) {
  const [acik, setAcik] = useState(false);
  /** Kutuya YAZILAN metin; `null` = kullanıcı yazmıyor, kutu formdaki adı gösterir. */
  const [yazilan, setYazilan] = useState<string | null>(null);
  const [etkin, setEtkin] = useState(-1);
  const kutuRef = useRef<HTMLInputElement>(null);
  const listeRef = useRef<HTMLDivElement>(null);
  const tumuSeciliRef = useRef(false);

  const hepsi = useMemo(() => cariSecenekleri(cariler), [cariler]);
  const bulunan = acik ? cariSuz(hepsi, yazilan ?? '') : [];
  const gorunen = bulunan.slice(0, EN_COK_SONUC);
  const listeKimligi = `${id}-liste`;
  const notKimligi = `${id}-not`;
  const kodsuz = ad.trim() !== '' && kod.trim() === '';

  const kapat = useCallback(() => { setAcik(false); setYazilan(null); setEtkin(-1); }, []);
  const sec = (s: CariSecenegi) => { kapat(); onSec(s.tamAd, s.cariKod); };

  // Escape — YEREL dinleyici: liste açıkken yalnız listeyi kapatır; kapalıyken olaya dokunulmaz.
  useEffect(() => {
    const kutu = kutuRef.current;
    if (!kutu || !acik) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      kapat();
    };
    kutu.addEventListener('keydown', escape);
    return () => kutu.removeEventListener('keydown', escape);
  }, [acik, kapat]);

  // Liste pencerenin kaydırma alanında tıklanabilir kalsın. `scrollIntoView` jsdom'da yoktur → isteğe bağlı çağrı.
  useEffect(() => {
    if (acik) listeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [acik, gorunen.length]);
  useEffect(() => {
    if (acik && etkin >= 0) document.getElementById(secenekKimligi(id, etkin))?.scrollIntoView?.({ block: 'nearest' });
  }, [acik, etkin, id]);

  const tus = (e: React.KeyboardEvent<HTMLInputElement>) => {
    tumuSeciliRef.current = false;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!acik) { setAcik(true); return; }
      setEtkin(sira => Math.min(sira + 1, gorunen.length - 1));
    } else if (e.key === 'ArrowUp') {
      if (!acik) return;
      e.preventDefault();
      setEtkin(sira => (sira > 0 ? sira - 1 : sira));
    } else if (e.key === 'Enter') {
      if (!acik) return;
      e.preventDefault();
      if (etkin >= 0 && etkin < gorunen.length) sec(gorunen[etkin]);
    }
  };

  return (
    <>
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <input
            ref={kutuRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={acik}
            aria-controls={listeKimligi}
            aria-autocomplete="list"
            aria-activedescendant={acik && etkin >= 0 ? secenekKimligi(id, etkin) : undefined}
            aria-describedby={kodsuz ? notKimligi : undefined}
            autoComplete="off"
            value={yazilan ?? ad}
            className={className}
            onFocus={e => { setAcik(true); e.target.select(); tumuSeciliRef.current = true; }}
            onMouseUp={e => { if (tumuSeciliRef.current) { e.preventDefault(); tumuSeciliRef.current = false; } }}
            onClick={() => setAcik(true)}
            onChange={e => {
              const metin = e.target.value;
              setYazilan(metin);
              setAcik(true);
              setEtkin(metin.trim() !== '' && cariSuz(hepsi, metin).length > 0 ? 0 : -1);
            }}
            onKeyDown={tus}
            onBlur={() => { tumuSeciliRef.current = false; kapat(); }}
          />
          {acik && (
            // Kabın kendisinde de `preventDefault`: kaydırma çubuğuna / boşluğa basmak kutunun odağını düşürmesin.
            <div
              ref={listeRef}
              id={listeKimligi}
              role="listbox"
              // Kaydırılabilir kabı Chromium klavyeyle odaklanabilir sayar: Tab ona düşer, kutunun odak kaybı listeyi kaldırır,
              // odak sayfanın gövdesinde kalırdı. -1 ile Tab doğrudan sonraki alana geçer.
              tabIndex={-1}
              onMouseDown={e => e.preventDefault()}
              className="absolute top-full left-0 right-0 mt-1 bg-white border border-gray-100 rounded-xl shadow-xl z-20 max-h-48 overflow-y-auto"
            >
              {gorunen.map((s, sira) => (
                <div
                  key={sira}
                  id={secenekKimligi(id, sira)}
                  role="option"
                  aria-selected={sira === etkin}
                  onMouseDown={e => { e.preventDefault(); sec(s); }}
                  className={`px-4 py-2 cursor-pointer border-b border-gray-50 last:border-0 ${sira === etkin ? 'bg-gray-100' : 'hover:bg-gray-50'}`}
                >
                  <div className="text-sm text-[#1D1D1F] break-words">{s.tamAd}</div>
                  {cariAltSatiri(s) && <div className="text-[11px] text-[#86868B] break-words">{cariAltSatiri(s)}</div>}
                </div>
              ))}
              {bulunan.length > gorunen.length && (
                <div role="option" aria-disabled="true" aria-selected={false} className="px-4 py-2 text-xs text-[#86868B]">
                  {dahaFazlaMetni.replace('{n}', String(bulunan.length - gorunen.length))}
                </div>
              )}
              {bulunan.length === 0 && (
                <div role="option" aria-disabled="true" aria-selected={false} className="px-4 py-3 text-xs text-[#86868B]">
                  {oc(dil).arama_sonucu_bulunamadi}
                </div>
              )}
            </div>
          )}
        </div>
        {ad !== '' && (
          <button type="button" onClick={() => { kapat(); onSec('', ''); }} className="shrink-0 text-xs font-semibold text-gray-500 hover:text-gray-800">
            {oc(dil).temizle}
          </button>
        )}
      </div>
      {kodsuz && <p id={notKimligi} className="mt-1 text-[11px] text-gray-500">{kodsuzNotu}</p>}
    </>
  );
}
