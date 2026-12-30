/**
 * OdemeTakvimi.tsx — Satın Alma → Ödeme Takvimi (şartname «Ödeme Takvimi» OT2–OT6, 2026-12-30).
 *
 * İki kaynak, iki bölüm: Mikro'daki ödenmemiş alış / gider faturaları (kartlar ve liste) ve faturası gelmemiş Cetpa siparişleri
 * (toplamlara GİRMEZ). Fatura başlıkları sayfadan gelir; burada yalnız cari hareketler dinlenir (`useMikroBorc`).
 */
import React, { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Search } from 'lucide-react';
import ModuleHeader from '../ModuleHeader';
import MikroFaturaDetay, { type MikroFaturaDetayVerisi } from '../MikroFaturaDetay';
import { useMikroBorc } from '../../hooks/useMikroBorc';
import type { MikroFatura } from '../../hooks/useMikroFaturalar';
import { VADE_GUNU, type AcikBorc } from '../../utils/muhasebe/mikroAcikAlacak';
import type { AlisSiparisiSatiri } from '../../utils/satinAlma/alisSiparisiSatiri';
import { acikTaahhut, gorunenDurum } from '../../lib/satinAlmaDurumu';
import { satinAlmaDurumMetni, SATIN_ALMA_DURUM_RENGI } from '../../utils/durumEtiketi';
import { isCollectionReady } from '../../lib/dbClient';
import { APP_ROLES, isAllowed } from '../../lib/rbac';
import { gunBasi, tarihYaz } from '../../utils/zaman';
import { eslesir } from '../../utils/arama';
import { cn } from '../../lib/utils';
import { oc } from '../../i18n/ortak';
import { odemeTakvimiMetni } from '../../i18n/odemeTakvimi';

const YUKLEME_SURESI_MS = 60_000;

interface Props {
  currentLanguage: 'tr' | 'en';
  /** Ekrandaki rol (rol simülasyonunda simüle edilen). */
  userRole: string | null;
  siparisler: AlisSiparisiSatiri[];
  /** Alış faturası başlıkları; Fatura Detayı yalnız AYNI belge kimliği burada olan satırda açılır. */
  alisBasliklari: readonly MikroFatura[];
  /** İade işaretli faturaların belge kimlikleri. */
  iadeKimlikleri: ReadonlySet<string>;
  basliklarHazir: boolean;
  /** cari kodu → tedarikçi adı. */
  cariAdlari: ReadonlyMap<string, string>;
  fmtKpi: (value: number, format?: 'full' | 'K', decimals?: number) => string;
}

const toplam = (kalemler: readonly AcikBorc[]) => kalemler.reduce((t, k) => t + Math.round(k.acik * 100), 0) / 100;
const KUTU = 'bg-white border border-gray-100 rounded-2xl shadow-sm overflow-hidden';
const Bilgi = ({ children }: { children: React.ReactNode }) => (
  <div className={cn(KUTU, 'text-center py-10 px-5')}><p className="text-sm text-gray-500">{children}</p></div>
);

export default function OdemeTakvimi({ currentLanguage, userRole, siparisler, alisBasliklari, iadeKimlikleri, basliklarHazir, cariAdlari, fmtKpi }: Props) {
  const m = odemeTakvimiMetni(currentLanguage);
  const yetkili = isAllowed(APP_ROLES.find(r => r === userRole) ?? null, 'mikroCariHareketler', 'read');
  const borc = useMikroBorc(yetkili, iadeKimlikleri);
  const yuklendi = borc.yuklendi && basliklarHazir;
  const [zamanAsimi, setZamanAsimi] = useState(false);
  useEffect(() => {
    if (!yetkili || yuklendi) return;
    const sayac = setTimeout(() => setZamanAsimi(true), YUKLEME_SURESI_MS);
    return () => clearTimeout(sayac);
  }, [yetkili, yuklendi]);
  const [arama, setArama] = useState('');
  const [detay, setDetay] = useState<MikroFaturaDetayVerisi | null>(null);

  const acikSiparisler = siparisler.filter(acikTaahhut);
  // Tahmini tarih = oluşturma + 30 gün. Tarihi çözülemeyen sipariş listeye girmez, adedi yazılır.
  const tarihliSiparisler = acikSiparisler
    .flatMap(po => {
      const tarih = gunBasi(po.createdAt);
      if (!tarih) return [];
      tarih.setDate(tarih.getDate() + VADE_GUNU);
      return [{ po, tarih }];
    })
    .sort((a, b) => a.tarih.getTime() - b.tarih.getTime());
  const tarihsizAdet = acikSiparisler.length - tarihliSiparisler.length;

  const basliklar = new Map(alisBasliklari.map(f => [f.id, f]));
  const cariAdi = (kod: string) => cariAdlari.get(kod) ?? kod;
  const belgeMetni = (k: AcikBorc) => k.tedarikciBelgeNo ?? (k.belgeNo || '—');
  const gorunen = borc.acikBorclar.filter(k => eslesir(arama, cariAdi(k.cariKod), belgeMetni(k)));

  // Liste gecikme günü azalan gelir: geçmişler en çok geciken üstte, kalanlar vade (dolayısıyla ay) artan sırada.
  const gruplar: { anahtar: string; baslik: string; kalemler: AcikBorc[] }[] = [];
  for (const k of gorunen) {
    const anahtar = k.gecikmeGun > 0 ? 'gecmis' : k.vade.slice(0, 7);
    let grup = gruplar.find(g => g.anahtar === anahtar);
    if (!grup) {
      const baslik = anahtar === 'gecmis' ? m.vadesi_gecmis : tarihYaz(gunBasi(k.vade), { month: 'long', year: 'numeric' }, currentLanguage);
      grup = { anahtar, baslik, kalemler: [] };
      gruplar.push(grup);
    }
    grup.kalemler.push(k);
  }

  const gunMetni = (gecikme: number) => gecikme > 0 ? m.gun_gecikti.replace('{n}', String(gecikme))
    : gecikme === 0 ? m.bugun : m.gun_kaldi.replace('{n}', String(-gecikme));

  const satir = (k: AcikBorc) => {
    const baslik = basliklar.get(k.id);
    const icerik = (
      <>
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold text-gray-800 break-words">{cariAdi(k.cariKod)}</p>
          <p className="text-[10px] text-gray-500">
            {belgeMetni(k)} · {k.tur === 'Gider faturası' ? m.gider_faturasi : m.alis_faturasi}
          </p>
          <p className="text-[10px] text-gray-400">
            {m.fatura_tarihi.replace('{t}', tarihYaz(gunBasi(k.tarih), undefined, currentLanguage))}
            {' · '}
            {m.vade.replace('{t}', tarihYaz(gunBasi(k.vade), undefined, currentLanguage))}
          </p>
        </div>
        <div className="text-right flex-shrink-0">
          <p className="text-sm font-bold text-gray-800">{fmtKpi(k.acik, 'full', 2)}</p>
          <p className={cn('text-[10px] font-semibold', k.gecikmeGun > 0 ? 'text-red-600' : 'text-gray-500')}>{gunMetni(k.gecikmeGun)}</p>
          {k.odenen > 0 && <p className="text-[10px] text-gray-400">{m.ilk_tutar.replace('{tutar}', fmtKpi(k.tutar, 'full', 2))}</p>}
        </div>
      </>
    );
    const sinif = 'flex w-full items-center gap-4 px-5 py-3 text-left';
    if (!baslik) return <div key={k.id} data-borc-satiri={k.id} className={sinif}>{icerik}</div>;
    return (
      <button key={k.id} type="button" data-borc-satiri={k.id} title={m.fatura_detayi} className={cn(sinif, 'hover:bg-gray-50 transition-colors')}
        onClick={() => setDetay({ ...baslik, belgeNo: baslik.belgeNo, musteri: cariAdi(baslik.cariKod) })}>
        {icerik}
      </button>
    );
  };

  const borcBolumu = () => {
    if (!yetkili) return <Bilgi>{m.yetki_yok}</Bilgi>;
    if (!yuklendi) return <Bilgi>{zamanAsimi ? m.yuklenemedi : m.yukleniyor}</Bilgi>;
    const notlar = [
      borc.hesaplanamayanCari > 0 ? m.hesaplanamayan.replace('{n}', String(borc.hesaplanamayanCari)) : null,
      borc.disarida.adet > 0
        ? m.disarida.replace('{n}', String(borc.disarida.adet)).replace('{tutar}', fmtKpi(borc.disarida.tutar, 'full', 2))
        : null,
    ].filter((n): n is string => n !== null);
    // «Bekleyen ödeme yok» ancak hiçbir şey dışarıda kalmadıysa: siparişler yüklü ve açık sipariş (tarihsizi dâhil) yok.
    const hicYok = borc.acikBorclar.length === 0 && notlar.length === 0
      && isCollectionReady('purchaseOrders') && acikSiparisler.length === 0;
    if (hicYok) return (
      <div className={cn(KUTU, 'text-center py-16')}>
        <CheckCircle2 size={40} className="mx-auto mb-3 text-emerald-200" />
        <p className="text-sm text-gray-400">{m.bekleyen_odeme_yok}</p>
      </div>
    );
    const kartlar = [
      { ad: 'gecmis', etiket: m.vadesi_gecmis, kalemler: borc.acikBorclar.filter(k => k.gecikmeGun > 0) },
      { ad: 'yakin', etiket: m.onumuzdeki_30_gun, kalemler: borc.acikBorclar.filter(k => k.gecikmeGun <= 0 && k.gecikmeGun >= -30) },
      { ad: 'toplam', etiket: oc(currentLanguage).toplam, kalemler: borc.acikBorclar },
    ];
    return (
      <>
        {notlar.map(n => <p key={n} className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-2">{n}</p>)}
        {borc.acikBorclar.length === 0 ? <Bilgi>{m.listelenecek_fatura_yok}</Bilgi> : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {kartlar.map(k => (
                <div key={k.ad} data-borc-karti={k.ad} className={cn(KUTU, 'px-5 py-4')}>
                  <p className="text-[10px] font-bold text-gray-400">{k.etiket}</p>
                  <p className={cn('text-lg font-black', k.ad === 'gecmis' ? 'text-red-600' : 'text-gray-800')}>{fmtKpi(toplam(k.kalemler), 'full', 0)}</p>
                </div>
              ))}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input type="search" className="apple-input w-full pl-9" placeholder={m.ara} aria-label={m.ara}
                value={arama} onChange={e => setArama(e.target.value)} />
            </div>
            {gorunen.length === 0 && <Bilgi>{m.eslesen_yok}</Bilgi>}
            {gruplar.map(g => (
              <div key={g.anahtar} data-borc-grubu={g.anahtar} className={KUTU}>
                <div className="px-5 py-3 bg-gray-50 border-b border-gray-100 flex items-center justify-between">
                  <h3 className="text-sm font-bold text-gray-700">{g.baslik}</h3>
                  <span className="text-sm font-black text-brand">{fmtKpi(toplam(g.kalemler), 'full', 0)}</span>
                </div>
                <div className="divide-y divide-gray-50">{g.kalemler.map(satir)}</div>
              </div>
            ))}
          </>
        )}
      </>
    );
  };

  return (
    <div className="space-y-4">
      <ModuleHeader title={m.baslik} subtitle={yetkili && yuklendi ? m.vade_notu : undefined} icon={Calendar} />
      {borcBolumu()}
      {acikSiparisler.length > 0 && (
        <div data-siparis-bolumu className={KUTU}>
          <div className="px-5 py-3 bg-gray-50 border-b border-gray-100">
            <h3 className="text-sm font-bold text-gray-700">{m.siparis_bolumu}</h3>
            {tarihsizAdet > 0 && <p className="text-[10px] text-amber-700">{m.tarihsiz_siparis.replace('{n}', String(tarihsizAdet))}</p>}
          </div>
          <div className="divide-y divide-gray-50">
            {tarihliSiparisler.map(({ po, tarih }) => (
              <div key={po.id} className="flex items-center gap-4 px-5 py-3">
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-bold text-gray-800">{po.supplier || '—'}</p>
                  <p className="text-[10px] text-gray-400">{m.tahmini_tarih.replace('{t}', tarihYaz(tarih, undefined, currentLanguage))}</p>
                </div>
                <span className={cn('text-[9px] font-bold px-2 py-0.5 rounded-full flex-shrink-0', SATIN_ALMA_DURUM_RENGI[gorunenDurum(po)])}>
                  {satinAlmaDurumMetni(gorunenDurum(po), po.status, currentLanguage)}
                </span>
                <span className="text-sm font-bold text-gray-800 flex-shrink-0">{fmtKpi(po.totalAmount, 'full', 0)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {detay && <MikroFaturaDetay fatura={detay} currentLanguage={currentLanguage} onClose={() => setDetay(null)} />}
    </div>
  );
}
