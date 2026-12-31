/**
 * TahsilatMakbuzlari.tsx: Muhasebe > Tahsilat > «Makbuzlar» görünümü (şartname «Tahsilat makbuzu» MK13).
 *
 * Yalnız görünüm seçilince kurulur; dinleyici burada açılır. Listeleme ve indirme okuma yetkisiyle
 * (`tahsilatMakbuzlari`), verme düğmeleri yalnız `tahsilatMakbuzuVermeYetkisi` ile. Numara YALNIZ sunucuda, onaylanan
 * önizlemeyle verilir.
 */
import { useEffect, useState } from 'react';
import { Download, FileText, RefreshCw, Search, X } from 'lucide-react';
import { collection, isCollectionReady, onSnapshot } from '../../lib/dbClient';
import { db } from '../../firebase';
import { useAppStore } from '../../store/appStore';
import { rolMu, tahsilatMakbuzuVermeYetkisi } from '../../lib/rbac';
import { tahsilatMakbuzuMetni } from '../../i18n/tahsilatMakbuzu';
import { basimOku, makbuzIndir, makbuzVer, onizlemeOku, type Makbuz, type MakbuzOnizleme } from '../../services/makbuzIstemcisi';
import type { MakbuzBasim } from '../../utils/tahsilatMakbuzuPdf';
import { exportCSV } from '../accounting/shared';
import ConfirmModal from '../ConfirmModal';
import { paraYaz } from '../../utils/currency';
import { eslesir } from '../../utils/arama';
import { cn } from '../../lib/utils';

const KOLEKSIYON = 'tahsilatMakbuzlari';
const gunMetni = (gun: string | null): string => (gun ? gun.split('-').reverse().join('.') : '');
const doldur = (metin: string, degerler: Record<string, string | number>): string =>
  metin.replace(/\{(\w+)\}/g, (tam, ad: string) => String(degerler[ad] ?? tam));
const hataMetni = (e: unknown): string => (e instanceof Error ? e.message : String(e));

type Pencere =
  | { tur: 'kapali' }
  | { tur: 'yukleniyor' }
  | { tur: 'hata'; hata: string }
  | { tur: 'hazir'; o: MakbuzOnizleme; basim: MakbuzBasim };

const FIRMA_ALANLARI = ['unvan', 'adres', 'telefon', 'eposta', 'web', 'vergiDairesi', 'vergiNo'] as const;

export default function TahsilatMakbuzlari({ currentLanguage }: { currentLanguage: 'tr' | 'en' }) {
  const m = tahsilatMakbuzuMetni(currentLanguage);
  const rol = useAppStore(s => s.userRole);
  const verebilir = tahsilatMakbuzuVermeYetkisi(rolMu(rol) ? rol : null);

  const [makbuzlar, setMakbuzlar] = useState<Makbuz[]>([]);
  const [hazir, setHazir] = useState(false);
  const [bas, setBas] = useState('');
  const [bit, setBit] = useState('');
  const [arama, setArama] = useState('');
  const [secili, setSecili] = useState<ReadonlySet<string>>(new Set());
  const [hata, setHata] = useState<string | null>(null);
  const [bilgi, setBilgi] = useState<string | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [pencere, setPencere] = useState<Pencere>({ tur: 'kapali' });
  const [onayAcik, setOnayAcik] = useState(false);

  useEffect(() => onSnapshot(
    collection(db, KOLEKSIYON),
    snap => {
      setMakbuzlar(snap.docs.map(d => ({ ...(d.data() as unknown as Omit<Makbuz, 'id'>), id: d.id })));
      // Yarım liste «boş» ya da «tamamı» gibi gösterilmez.
      setHazir(isCollectionReady(KOLEKSIYON));
    },
    e => setHata(hataMetni(e)),
  ), []);

  const gorunen = makbuzlar
    .filter(x => (!bas || x.tarih >= bas) && (!bit || x.tarih <= bit) && eslesir(arama, x.cariAd, x.no))
    .sort((a, b) => b.sira - a.sira);
  // «Seçilenleri indir» yalnız ekranda görünen seçimi alır: süzgecin gizlediği makbuz sessizce inmez.
  const seciliGorunen = gorunen.filter(x => secili.has(x.id));
  const hepsiSecili = gorunen.length > 0 && seciliGorunen.length === gorunen.length;

  const yontemMetni = (x: Makbuz) => (x.yontem ? m[x.yontem] : m.yontemsiz);
  const durumMetni = (x: Makbuz) => (x.durum === 'iptal' ? m.iptalDurumu : m.gecerli);

  const indir = async (liste: Makbuz[] | null) => {
    setHata(null);
    setMesgul(true);
    try { await makbuzIndir(currentLanguage, liste); }
    catch (e) { setHata(hataMetni(e)); }
    finally { setMesgul(false); }
  };

  const csvIndir = () => exportCSV(
    'tahsilat-makbuzlari.csv',
    [m.tarih, m.no, m.musteri, m.vkn, m.yontem, m.banka, m.odenenFirma, m.tutar, m.durum],
    gorunen.map(x => [gunMetni(x.tarih), x.no, x.cariAd, x.vergiNo, yontemMetni(x), x.banka, x.odenenFirma, x.tutar.toFixed(2), durumMetni(x)]),
  );

  const onizlemeAc = async () => {
    setHata(null);
    setBilgi(null);
    setPencere({ tur: 'yukleniyor' });
    try {
      const [o, basim] = await Promise.all([onizlemeOku(currentLanguage), basimOku(currentLanguage)]);
      // Pencere bu arada kapatıldıysa yeniden açılmaz.
      setPencere(p => (p.tur === 'yukleniyor' ? { tur: 'hazir', o, basim } : p));
    } catch (e) {
      setPencere(p => (p.tur === 'yukleniyor' ? { tur: 'hata', hata: hataMetni(e) } : p));
    }
  };

  const ver = async (o: MakbuzOnizleme) => {
    setMesgul(true);
    try {
      const s = await makbuzVer(currentLanguage, o);
      setPencere({ tur: 'kapali' });
      const aralik = s.ilkNo ? ` ${s.ilkNo} - ${s.sonNo}` : '';
      setBilgi(doldur(m.sonuc, { verilen: s.verilen, tasinan: s.tasinan, iptal: s.iptalEdilen }) + aralik);
    } catch (e) {
      setPencere({ tur: 'hata', hata: hataMetni(e) });
    } finally {
      setMesgul(false);
    }
  };

  const hazirPencere = pencere.tur === 'hazir' ? pencere : null;
  const yapilacak = hazirPencere
    ? hazirPencere.o.adet + hazirPencere.o.tasinacak.length + hazirPencere.o.iptalEdilecek.length > 0
    : false;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-[11px] text-[#86868B]">
          {m.basTarih}
          <input type="date" value={bas} onChange={e => setBas(e.target.value)} className="apple-input block text-sm" />
        </label>
        <label className="text-[11px] text-[#86868B]">
          {m.bitTarih}
          <input type="date" value={bit} onChange={e => setBit(e.target.value)} className="apple-input block text-sm" />
        </label>
        <div className="relative flex-1 min-w-[220px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#86868B]" />
          <input value={arama} onChange={e => setArama(e.target.value)} placeholder={m.ara} aria-label={m.ara} className="apple-input w-full pl-9 text-sm" />
        </div>
        <button type="button" disabled={!seciliGorunen.length || mesgul} onClick={() => void indir(seciliGorunen)} className="apple-button-secondary text-sm px-4 py-2 disabled:opacity-50">
          <Download className="w-4 h-4" />{m.seciliIndir}{seciliGorunen.length ? ` (${seciliGorunen.length})` : ''}
        </button>
        <button type="button" disabled={!gorunen.length} onClick={csvIndir} className="apple-button-secondary text-sm px-4 py-2 disabled:opacity-50">{m.csv}</button>
        <button type="button" disabled={mesgul} onClick={() => void indir(null)} className="apple-button-secondary text-sm px-4 py-2 disabled:opacity-50">
          <FileText className="w-4 h-4" />{m.bosForm}
        </button>
        {verebilir && hazir && (
          <button type="button" onClick={() => void onizlemeAc()} className="apple-button-primary text-sm px-4 py-2">
            <RefreshCw className="w-4 h-4" />{makbuzlar.length ? m.denetle : m.olustur}
          </button>
        )}
      </div>

      {hata && <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{hata}</p>}
      {bilgi && <p role="status" className="rounded-xl border border-green-100 bg-green-50 px-3 py-2 text-xs font-medium text-green-700">{bilgi}</p>}

      <div className="apple-card overflow-hidden">
        {!hazir ? (
          <p className="py-10 text-center text-sm text-gray-500">{m.yukleniyor}</p>
        ) : gorunen.length === 0 ? (
          <p className="py-10 text-center text-sm text-gray-500">{makbuzlar.length ? m.eslesenYok : m.bos}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-gray-50 border-b border-gray-100 text-[10px] font-bold uppercase text-gray-400">
                <tr>
                  <th className="px-4 py-2.5">
                    <input
                      type="checkbox" aria-label={m.tumunuSec} checked={hepsiSecili}
                      onChange={() => setSecili(hepsiSecili ? new Set() : new Set(gorunen.map(x => x.id)))}
                    />
                  </th>
                  <th className="px-4 py-2.5">{m.tarih}</th>
                  <th className="px-4 py-2.5">{m.no}</th>
                  <th className="px-4 py-2.5">{m.musteri}</th>
                  <th className="px-4 py-2.5">{m.yontem}</th>
                  <th className="px-4 py-2.5 text-right">{m.tutar}</th>
                  <th className="px-4 py-2.5">{m.durum}</th>
                  <th className="px-4 py-2.5" />
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-50">
                {gorunen.map(x => (
                  <tr key={x.id}>
                    <td className="px-4 py-2.5">
                      <input
                        type="checkbox" aria-label={doldur(m.sec, { no: x.no })} checked={secili.has(x.id)}
                        onChange={() => setSecili(s => { const y = new Set(s); if (!y.delete(x.id)) y.add(x.id); return y; })}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-gray-500">{gunMetni(x.tarih)}</td>
                    <td className="px-4 py-2.5 font-bold text-gray-800 whitespace-nowrap">{x.no}</td>
                    <td className="px-4 py-2.5 text-gray-800">{x.cariAd}</td>
                    <td className="px-4 py-2.5 text-gray-500">{yontemMetni(x)}</td>
                    <td className="px-4 py-2.5 text-right font-bold text-gray-800">{paraYaz(x.tutar)}</td>
                    <td className="px-4 py-2.5">
                      <span className={cn('text-[10px] font-bold px-1.5 py-0.5 rounded', x.durum === 'iptal' ? 'bg-red-100 text-red-700' : 'bg-green-100 text-green-700')}>
                        {durumMetni(x)}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" disabled={mesgul} onClick={() => void indir([x])} className="text-[11px] font-bold text-brand hover:underline disabled:opacity-50">{m.indir}</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pencere.tur !== 'kapali' && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40">
          <div role="dialog" aria-label={m.onizlemeBaslik} className="apple-card w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4 text-sm">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-[#1D1D1F]">{m.onizlemeBaslik}</h2>
              <button type="button" aria-label={m.kapat} disabled={mesgul} onClick={() => setPencere({ tur: 'kapali' })}><X className="w-5 h-5 text-gray-400" /></button>
            </div>
            {pencere.tur === 'yukleniyor' && <p className="text-gray-500">{m.onizlemeHazirlaniyor}</p>}
            {pencere.tur === 'hata' && (
              <>
                <p role="alert" className="text-red-700">{pencere.hata}</p>
                <button type="button" onClick={() => void onizlemeAc()} className="apple-button-secondary text-sm px-4 py-2">{m.yenidenDene}</button>
              </>
            )}
            {hazirPencere && <Onizleme o={hazirPencere.o} basim={hazirPencere.basim} currentLanguage={currentLanguage} />}
            {hazirPencere && !yapilacak && <p className="font-medium text-gray-700">{m.yapilacakYok}</p>}
            {hazirPencere && yapilacak && (
              <button type="button" disabled={mesgul} onClick={() => setOnayAcik(true)} className="apple-button-primary w-full justify-center disabled:opacity-50">
                {m.uygula}
              </button>
            )}
          </div>
        </div>
      )}

      {hazirPencere && (
        <ConfirmModal
          isOpen={onayAcik}
          onClose={() => setOnayAcik(false)}
          onConfirm={() => void ver(hazirPencere.o)}
          title={m.onayBaslik}
          message={doldur(m.onayMetni, {
            adet: hazirPencere.o.adet, toplam: paraYaz(hazirPencere.o.toplamKurus / 100),
            tasinan: hazirPencere.o.tasinacak.length, iptal: hazirPencere.o.iptalEdilecek.length,
          })}
          confirmText={m.onayla}
          cancelText={m.vazgec}
          variant="warning"
        />
      )}
    </div>
  );
}

/** Önizlemenin içeriği: ne verilecek, ne taşınacak / iptal edilecek, ne dışarıda kalıyor, ne basılacak. */
function Onizleme({ o, basim, currentLanguage }: { o: MakbuzOnizleme; basim: MakbuzBasim; currentLanguage: 'tr' | 'en' }) {
  const m = tahsilatMakbuzuMetni(currentLanguage);
  const satir = (ad: string, deger: string | number) => (
    <div className="flex justify-between gap-3"><span className="text-gray-500">{ad}</span><span className="font-bold text-gray-800 text-right">{deger}</span></div>
  );
  return (
    <>
      <div className="space-y-1">
        {satir(m.adet, o.adet)}
        {satir(m.toplam, paraYaz(o.toplamKurus / 100))}
        {o.ilkTarih && satir(m.aralik, `${gunMetni(o.ilkTarih)} - ${gunMetni(o.sonTarih)}`)}
        {(['havale', 'kart', 'cek', 'yontemsiz'] as const).map(y => <div key={y}>{satir(m[y], o.yontem[y])}</div>)}
        {satir(m.olasiYineleme, o.olasiYineleme)}
        {o.olasiYineleme > 0 && <p className="text-[11px] text-orange-700">{m.olasiYinelemeNotu}</p>}
      </div>

      {([[m.tasinacak, o.tasinacak], [m.iptalEdilecek, o.iptalEdilecek]] as const).map(([baslik, liste]) => liste.length > 0 && (
        <div key={baslik}>
          <h3 className="font-bold text-gray-800">{baslik} ({liste.length})</h3>
          <ul className="max-h-32 overflow-y-auto text-xs text-gray-600">
            {liste.map(x => <li key={x.no}>{x.no}: {m[x.neden]}</li>)}
          </ul>
        </div>
      ))}

      {o.disarida.length > 0 && (
        <div>
          <h3 className="font-bold text-gray-800">{m.disarida} ({o.disarida.length})</h3>
          <ul className="max-h-40 overflow-y-auto text-xs text-gray-600">
            {o.disarida.map((x, i) => (
              <li key={i}>
                {[
                  gunMetni(x.tarih), x.cariAd, x.tutar === null ? '' : paraYaz(x.tutar), m[x.neden],
                  x.neden === 'turTaninmiyor' ? doldur(m.hareketTuru, { tip: x.evrakTipi ?? '?', cinsi: x.cinsi ?? '?' }) : '',
                  x.virmanCariAd ? doldur(m.virmanCari, { ad: x.virmanCariAd }) : '',
                ].filter(Boolean).join(' · ')}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div>
        <h3 className="font-bold text-gray-800">{m.firmaBilgisi}</h3>
        <div className="text-xs space-y-0.5">
          {FIRMA_ALANLARI.map(alan => (
            <div key={alan} className="flex justify-between gap-3">
              <span className="text-gray-500">{m[alan]}</span>
              {basim.firma[alan]
                ? <span className="text-gray-800 text-right">{basim.firma[alan]}</span>
                : <span className="text-orange-700">{m.bosBasilacak}</span>}
            </div>
          ))}
          <div className="flex justify-between gap-3 items-center">
            <span className="text-gray-500">{m.kase}</span>
            {basim.ek.kase
              ? <img src={basim.ek.kase} alt={m.kase} className="max-h-16 bg-white" />
              : <span className="text-orange-700">{m.kaseYok}</span>}
          </div>
        </div>
      </div>
    </>
  );
}
