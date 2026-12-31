import { useMemo } from 'react';
import { motion } from 'motion/react';
import { Search, FileText } from 'lucide-react';
import { type JournalEntry, type Order } from '../../types';
import { SortHeader, formatTRY, type AccountingT } from './shared';
import { oc } from '../../i18n/ortak';
import { ekranTutari, sayiSirala } from '../../utils/para';
import { efektifKdvOrani, kdvYili, type KdvDonemi, type OranKovasi } from '../../utils/muhasebe/kdvBeyan';
import { kdvMutabakat } from '../../utils/muhasebe/butceVaryans';
import { faturasizDisiNotu, faturasizMi } from '../../utils/muhasebe/faturasizDisi';
import { alisIadesiMi } from '../../lib/alisIadesi';
import { siparisFisiNotu } from '../../lib/siparisFisi';
import { tarihYaz } from '../../utils/zaman';
import type { MikroFatura } from '../../hooks/useMikroFaturalar';
import type { MikroFaturaDetayVerisi } from '../MikroFaturaDetay';
import { giderEtiketi } from '../../utils/muhasebe/donemKari';
import { masrafKdvGorunumu, masrafKdvNotMetni, type MasrafKdvDurumu } from '../../utils/muhasebe/masrafKdvGorunumu';

type DrillDown = { title: string; rows: { label: string; value: string; sub?: string; badge?: string; badgeColor?: string; onClick?: () => void }[]; total?: string };
type KdvSortKey = 'ay' | 'hesaplanan' | 'indirilecek' | 'odenecek' | 'oran' | 'matrah' | 'kdv' | 'adet';

interface KdvTabProps {
  t: AccountingT;
  currentLanguage: string;
  MONTHS: string[];
  kdvMonth: number;
  setKdvMonth: (v: number) => void;
  kdvYear: number;
  setKdvYear: (v: number) => void;
  hesaplananKDV: number;
  indirilecekKDV: number;
  odenecekKDV: number;
  /** Dönemin tüm KDV hesabı (drill-down listeleri + bilinmeyen/tarihsiz sayaçları) — tek kaynak: utils/muhasebe/kdvBeyan. */
  kdvDonem: KdvDonemi<JournalEntry, MikroFatura>;
  /** Satış özeti (seçili ay) ve ay ay tablo (seçili yıl) bu üçünden hesaplanır. */
  journalEntries: readonly JournalEntry[];
  mikroFaturalar: readonly MikroFatura[];
  orders: readonly Order[];
  /** Mikro cari kodu → ad (pencerenin fatura satırları). */
  cariAdlari: ReadonlyMap<string, string>;
  onFaturaAc: (f: MikroFaturaDetayVerisi) => void;
  setDrillDown: (d: DrillDown | null) => void;
  kdvSearch: string;
  setKdvSearch: (v: string) => void;
  kdvSortBy: KdvSortKey;
  kdvSortDir2: 'asc' | 'desc';
  setKdvSortBy: (v: KdvSortKey) => void;
  setKdvSortDir2: React.Dispatch<React.SetStateAction<'asc' | 'desc'>>;
  // 'karma': Mikro'da hem %10 hem %20'li ürün taşıyan faturalar (code-review
  // bulgusu, task #27) — kdvBeyan bu anahtarı üretiyor, burada da
  // ele alınmalı, aksi halde ekranda "%karma" gibi anlamsız bir etiket çıkar.
  // 'bilinmiyor' anahtarı da gelebilir: journal fişinin kdvOran'ı ya da Mikro faturasının oranı çözülemeyen kayıtlar.
  kdvOranBreakdown: Record<string, OranKovasi>;   // matrah/kdv: Tutar (bilinmeyen sayılır); adet; tutarsiz
  downloadVatDeclaration: () => void;
  downloadVatDeclarationCSV: () => void;
  /** Masraf / hizmet faturalarının KDV'si (hooks/useMasrafKdv); üstteki üç karta KATILMAZ. */
  masrafKdv: MasrafKdvDurumu;
}

export default function KdvTab({
  t, currentLanguage, MONTHS, kdvMonth, setKdvMonth, kdvYear, setKdvYear,
  hesaplananKDV, indirilecekKDV, odenecekKDV, kdvDonem, setDrillDown,
  kdvSearch, setKdvSearch, kdvSortBy, kdvSortDir2, setKdvSortBy, setKdvSortDir2,
  kdvOranBreakdown, downloadVatDeclaration, downloadVatDeclarationCSV, masrafKdv,
  journalEntries, mikroFaturalar, orders, cariAdlari, onFaturaAc,
}: KdvTabProps) {
  const onSort = (key: string) => {
    if (kdvSortBy === key) setKdvSortDir2(d => d === 'asc' ? 'desc' : 'asc');
    else { setKdvSortBy(key as KdvSortKey); setKdvSortDir2('asc'); }
  };
  // Net TÜRETMEDİR: bir taraf bir kayıt bile bilinmiyorsa NaN gelir. Guard'sız bırakılırsa
  // `NaN >= 0` false olur ve bilinmeyen net ekranda yeşil "Devreden" gibi görünür (sahte kesinlik).
  const kdvTutarsiz = kdvDonem.hesaplanan.bilinmeyen + kdvDonem.indirilecek.bilinmeyen;
  const odenecekBilinmiyor = !Number.isFinite(odenecekKDV);
  const tutarsizNotu = (n: number) => currentLanguage === 'tr' ? `${n} kayıt tutarsız` : `${n} records without amount`;
  // Kova etiketi TEK yerde: hem satırda hem arama süzgecinde aynı metin görünür
  // ('%bilinmiyor' diye aranmasın). Türkçe eşleştirme locale-duyarlı küçültmeyle.
  const oranEtiketi = (oran: string) => oran === 'karma' ? oc(currentLanguage).karma : oran === 'bilinmiyor' ? oc(currentLanguage).bilinmiyor : `%${oran}`;

  // Pencerenin toplamını açıklayan fatura satırları (KG3): fişlerin ardından; tıklayınca Fatura Detayı.
  const faturaSatirlari = (faturalar: readonly MikroFatura[]) => faturalar.map(f => {
    const musteri = cariAdlari.get(f.cariKod) || f.cariKod || '—';
    return {
      label: f.faturaNo || '—',
      sub: `${tarihYaz(f.tarih)} · ${musteri}${f.iade ? ` · ${t.kdv_iade}` : ''}`,
      value: formatTRY(f.kdv),
      onClick: () => onFaturaAc({ ...f, musteri, belgeNo: f.belgeNo }),
    };
  });

  // Satış özeti (KG4): tedarikçiye kesilen iade satış değildir (kullanıcı kararı 31.12.2026); KDV'si Hesaplanan KDV'de kalır.
  const ozet = useMemo(
    () => kdvMutabakat(mikroFaturalar.filter(f => !alisIadesiMi(f)), orders, `${kdvYear}-${String(kdvMonth).padStart(2, '0')}`),
    [mikroFaturalar, orders, kdvYear, kdvMonth]);
  const ozetIadeAdedi = kdvDonem.hesaplananFaturalari.filter(f => alisIadesiMi(f) && !faturasizMi(f)).length;
  const efektifOran = efektifKdvOrani(ozet);
  const oranYazisi = efektifOran === null ? '—' : (() => {
    const s = efektifOran.toLocaleString(currentLanguage === 'tr' ? 'tr-TR' : 'en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
    return currentLanguage === 'tr' ? `%${s}` : `${s}%`;
  })();
  const faturasizTutarsiz = Math.max(ozet.faturasizMatrah.bilinmeyen, ozet.faturasizTutar.bilinmeyen);

  // Ay ay KDV (KG5): yıl kutusuna yazarken ara değer (2, 20, 202) için hesap yapılmaz, kart çizilmez.
  const yil = useMemo(
    () => (kdvYear >= 2000 && kdvYear <= 2100 ? kdvYili(journalEntries, mikroFaturalar, kdvYear) : null),
    [journalEntries, mikroFaturalar, kdvYear]);
  // Ölçek iki dizinin en büyüğü; bilinmeyen (NaN) ve eksi değer 0 yükseklik.
  const cubukDegeri = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
  const tavan = yil ? Math.max(0, ...yil.aylar.flatMap(a => [cubukDegeri(ekranTutari(a.hesaplanan)), cubukDegeri(ekranTutari(a.indirilecek))])) : 0;
  const yukseklik = (n: number) => (tavan > 0 ? `${(cubukDegeri(n) / tavan) * 100}%` : '0%');
  // Oran azalan; 'karma' ve 'bilinmiyor' Number()'da NaN verir, sonda kalır.
  const yilOranlari = yil ? Object.entries(yil.oranDagilimi).sort(([a], [b]) => sayiSirala(Number(a), Number(b), true)
    || Number(a === 'bilinmiyor') - Number(b === 'bilinmiyor')) : [];

  const masraf = masrafKdvGorunumu(masrafKdv, odenecekKDV, kdvDonem.indirilecekListesi.length);
  const masrafDokumu = () => {
    if (masrafKdv.tur !== 'veri' || !masraf) return;
    const turAdi = { hizmet: oc(currentLanguage).hizmet, masraf: t.masraf_kdv_tur_masraf, diger: oc(currentLanguage).diger };
    setDrillDown({
      title: t.masraf_kdv_baslik,
      rows: masrafKdv.veri.kirilim.map(k => ({
        label: k.kod,
        sub: `${turAdi[giderEtiketi(k.tur)]} · ${t.masraf_kdv_fatura_sayisi(k.adet)}`,
        value: formatTRY(ekranTutari(k.kdv)),
      })),
      total: formatTRY(masraf.tutar),
    });
  };

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {/* Filters */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-wrap gap-3 items-center">
        <span className="text-sm font-medium text-gray-600">{t.period}</span>
        <select value={kdvMonth} onChange={e => setKdvMonth(Number(e.target.value))} className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]">
          {MONTHS.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
        </select>
        <input type="number" value={kdvYear} onChange={e => setKdvYear(Number(e.target.value))} className="bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000] w-24" />
        {kdvDonem.tarihsiz > 0 && (
          <span className="text-xs text-amber-600">
            {currentLanguage === 'tr'
              ? `${kdvDonem.tarihsiz} tarihsiz KDV kaydı hiçbir döneme dahil değil`
              : `${kdvDonem.tarihsiz} undated VAT records are in no period`}
          </span>
        )}
        {/* Faturasız (seri Q) satış resmî KDV beyanına girmez (K3; şartname q-serisi v3 Q9) — seçili ayda dışlanan. */}
        {faturasizDisiNotu(kdvDonem.faturasizDisi, currentLanguage) && (
          <span data-faturasiz-notu="kdv-donemi" className="text-xs text-gray-500">{faturasizDisiNotu(kdvDonem.faturasizDisi, currentLanguage)}</span>
        )}
        {siparisFisiNotu(kdvDonem.siparisFisiDisi, currentLanguage) && (
          <span data-siparis-fisi-notu="kdv-donemi" className="text-xs text-gray-500">{siparisFisiNotu(kdvDonem.siparisFisiDisi, currentLanguage)}</span>
        )}
      </div>
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          onClick={() => setDrillDown({
            title: t.calculatedVat,
            // Liste KPI ile AYNI süzgeçten gelir (kdvBeyan) — kart ile drill-down ayrışamaz;
            // tutarı bilinmeyen fiş ₺0 değil '—' basar (satır tutarı NaN).
            rows: [
              ...kdvDonem.hesaplananListesi.map(r => ({ label: r.kayit.alacakHesap, sub: r.kayit.aciklama, value: formatTRY(r.tutar) })),
              ...faturaSatirlari(kdvDonem.hesaplananFaturalari),
            ],
            total: formatTRY(hesaplananKDV)
          })}
          className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left hover:shadow-md hover:border-gray-200 transition-all cursor-pointer group"
        >
          <div className="text-xs text-gray-500 font-medium mb-1">{t.calculatedVat}</div>
          <div className="text-2xl font-bold text-[#ff4000]">{formatTRY(hesaplananKDV)}</div>
          <div className="text-[10px] text-gray-400 mt-1 group-hover:text-gray-500 transition-colors">391 - Hesaplanan KDV</div>
          {kdvDonem.hesaplanan.bilinmeyen > 0 && <div className="text-[10px] text-amber-600 mt-0.5">{tutarsizNotu(kdvDonem.hesaplanan.bilinmeyen)}</div>}
        </button>
        <button
          onClick={() => setDrillDown({
            title: t.deductibleVat,
            rows: [
              ...kdvDonem.indirilecekListesi.map(r => ({ label: r.kayit.debitHesap, sub: r.kayit.aciklama, value: formatTRY(r.tutar) })),
              ...faturaSatirlari(kdvDonem.indirilecekFaturalari),
            ],
            total: formatTRY(indirilecekKDV)
          })}
          className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left hover:shadow-md hover:border-gray-200 transition-all cursor-pointer group"
        >
          <div className="text-xs text-gray-500 font-medium mb-1">{t.deductibleVat}</div>
          <div className="text-2xl font-bold text-blue-600">{formatTRY(indirilecekKDV)}</div>
          <div className="text-[10px] text-gray-400 mt-1 group-hover:text-gray-500 transition-colors">191 - İndirilecek KDV</div>
          {kdvDonem.indirilecek.bilinmeyen > 0 && <div className="text-[10px] text-amber-600 mt-0.5">{tutarsizNotu(kdvDonem.indirilecek.bilinmeyen)}</div>}
        </button>
        <button
          onClick={() => setDrillDown({
            title: t.vatPayable,
            rows: [
              { label: t.calculatedVat, value: formatTRY(hesaplananKDV) },
              { label: t.deductibleVat, value: formatTRY(indirilecekKDV) },
              {
                label: 'Net',
                badge: odenecekBilinmiyor ? oc(currentLanguage).bilinmiyor : odenecekKDV >= 0 ? t.kdv_odenecek : t.kdv_devreden,
                badgeColor: odenecekBilinmiyor ? 'bg-gray-100 text-gray-500' : odenecekKDV >= 0 ? 'bg-red-100 text-red-600' : 'bg-green-100 text-green-600',
                value: formatTRY(Math.abs(odenecekKDV))
              }
            ]
          })}
          className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 text-left hover:shadow-md hover:border-gray-200 transition-all cursor-pointer group"
        >
          <div className="text-xs text-gray-500 font-medium mb-1">{t.vatPayable}</div>
          <div className={`text-2xl font-bold ${odenecekBilinmiyor ? 'text-gray-400' : odenecekKDV >= 0 ? 'text-red-600' : 'text-green-600'}`}>{formatTRY(odenecekKDV)}</div>
          <div className="text-[10px] text-gray-400 mt-1 group-hover:text-gray-500 transition-colors">
            {odenecekBilinmiyor
              ? (currentLanguage === 'tr' ? `${kdvTutarsiz} kayıt tutarsız — net hesaplanamadı` : `${kdvTutarsiz} records without amount — net not derived`)
              : odenecekKDV >= 0 ? t.vatPayableDesc : t.vatRefundDesc}
          </div>
        </button>
      </div>
      {masraf && (
        <div data-masraf-kdv className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4 flex flex-col sm:flex-row sm:justify-between gap-3">
          <div>
            <h3 className="font-semibold text-gray-800">{t.masraf_kdv_baslik}</h3>
            {masraf.hal === 'veri' && <p className="text-xs text-gray-500 mt-1">{t.masraf_kdv_aciklama(masraf.adet)}</p>}
            {masraf.notlar.map(not => <p key={not.tur} className="text-xs text-gray-500 mt-1">{masrafKdvNotMetni(not, currentLanguage)}</p>)}
          </div>
          <div className="sm:text-right shrink-0">
            {masraf.hal === 'veri'
              ? <button data-masraf-kdv-tutar onClick={masrafDokumu} className="text-2xl font-bold text-blue-600 hover:underline cursor-pointer">{formatTRY(masraf.tutar)}</button>
              : <div data-masraf-kdv-tutar className="text-2xl font-bold text-gray-400">{formatTRY(masraf.tutar)}</div>}
            {masraf.hal === 'veri' && (
              <div className="text-xs text-gray-500 mt-1">
                <span>{masraf.hepsiInerse < 0 ? t.masraf_kdv_hepsi_devreden : t.masraf_kdv_hepsi_odenecek}</span>
                <span className="block text-sm font-semibold text-gray-800">{formatTRY(Math.abs(masraf.hepsiInerse))}</span>
              </div>
            )}
          </div>
        </div>
      )}
      <div className="apple-card p-4">
        <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
          <h3 className="font-semibold text-gray-800">{t.vatBreakdown}</h3>
          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input
                type="text"
                placeholder={currentLanguage === 'en' ? 'Filter rates...' : 'Oran ara...'}
                value={kdvSearch}
                onChange={e => setKdvSearch(e.target.value)}
                className="apple-input pl-7 pr-3 py-1.5 w-32"
              />
            </div>
            <button onClick={downloadVatDeclaration} className="apple-button-primary py-2 px-4 text-sm">
              <FileText size={14} /> {t.vatDeclaration}
            </button>
            <button onClick={downloadVatDeclarationCSV} className="apple-button-secondary py-2 px-4 text-sm">
              <FileText size={14} /> {currentLanguage === 'tr' ? 'Excel (CSV)' : 'Excel (CSV)'}
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="apple-table">
            <thead>
              <tr className="border-b border-gray-100">
                <SortHeader
                  label={t.vatRate}
                  sortKey="oran"
                  currentSort={{ key: kdvSortBy, direction: kdvSortDir2 }}
                  onSort={onSort}
                />
                <SortHeader
                  label={t.vatBase}
                  sortKey="matrah"
                  currentSort={{ key: kdvSortBy, direction: kdvSortDir2 }}
                  onSort={onSort}
                  className="text-right"
                />
                <SortHeader
                  label={t.vatAmount}
                  sortKey="kdv"
                  currentSort={{ key: kdvSortBy, direction: kdvSortDir2 }}
                  onSort={onSort}
                  className="text-right"
                />
                <SortHeader
                  label={t.kdv_kayit}
                  sortKey="adet"
                  currentSort={{ key: kdvSortBy, direction: kdvSortDir2 }}
                  onSort={onSort}
                  className="text-right"
                />
              </tr>
            </thead>
            <tbody>
              {Object.keys(kdvOranBreakdown).length === 0 && (
                <tr><td colSpan={4} className="text-center py-8 text-gray-400">{t.noVatEntries}</td></tr>
              )}
              {Object.entries(kdvOranBreakdown)
                .filter(([oran]) => !kdvSearch || oranEtiketi(oran).toLocaleLowerCase('tr-TR').includes(kdvSearch.toLocaleLowerCase('tr-TR')))
                .sort(([oranA, dataA], [oranB, dataB]) => {
                  const azalan = kdvSortDir2 === 'desc';
                  // 'karma'/'bilinmiyor' Number()'da NaN verir — `sayiSirala` bilinmeyeni iki yönde de
                  // SONA atar (yönü `-` ile çevirme, yoksa bilinmeyenler başa gelir).
                  if (kdvSortBy === 'oran') return sayiSirala(Number(oranA), Number(oranB), azalan);
                  if (kdvSortBy === 'matrah') return sayiSirala(ekranTutari(dataA.matrah), ekranTutari(dataB.matrah), azalan);
                  if (kdvSortBy === 'adet') return sayiSirala(dataA.adet, dataB.adet, azalan);
                  return sayiSirala(ekranTutari(dataA.kdv), ekranTutari(dataB.kdv), azalan);
                })
                .map(([oran, data]) => (
                  <tr key={oran} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="py-2.5 px-3"><span className="bg-blue-50 text-blue-600 px-2 py-0.5 rounded-full text-xs font-semibold">{oranEtiketi(oran)}</span></td>
                    <td className="py-2.5 px-3 text-right text-gray-700 font-medium">{formatTRY(ekranTutari(data.matrah))}</td>
                    <td className="py-2.5 px-3 text-right font-semibold text-[#ff4000]">
                      {formatTRY(ekranTutari(data.kdv))}
                      {data.tutarsiz > 0 && <span className="block text-[10px] text-amber-600 font-normal">{tutarsizNotu(data.tutarsiz)}</span>}
                    </td>
                    <td className="py-2.5 px-3 text-right text-gray-700">{data.adet}</td>
                  </tr>
                ))
              }
            </tbody>
          </table>
        </div>
      </div>
      <div data-kdv-satis-ozeti className="apple-card p-4">
        <h3 className="font-semibold text-gray-800 mb-3">{t.kdv_satis_ozeti}</h3>
        {ozet.faturaAdedi === 0 && ozet.faturasizAdedi === 0 ? (
          <p className="text-sm text-gray-500">{t.kdv_satis_yok(`${MONTHS[kdvMonth - 1]} ${kdvYear}`)}</p>
        ) : (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { ad: 'ciro', etiket: t.kdv_ciro_dahil, deger: formatTRY(ekranTutari(ozet.ciro)), tutarsiz: ozet.ciro.bilinmeyen },
                { ad: 'matrah', etiket: t.kdv_matrah, deger: formatTRY(ekranTutari(ozet.matrah)), tutarsiz: ozet.matrah.bilinmeyen },
                { ad: 'adet', etiket: t.kdv_fatura_sayisi, deger: String(ozet.faturaAdedi), tutarsiz: 0 },
                { ad: 'oran', etiket: t.kdv_efektif_oran, deger: oranYazisi, tutarsiz: ozet.bantlar.reduce((s, b) => s + b.tutarsiz, 0) },
              ].map(k => (
                <div key={k.ad} data-kdv-kutu={k.ad} className="bg-gray-50 rounded-xl p-3">
                  <p className="text-xs text-gray-500">{k.etiket}</p>
                  <p className="text-sm sm:text-lg font-bold text-gray-800 break-words">{k.deger}</p>
                  {k.tutarsiz > 0 && <p className="text-[10px] text-amber-600">{tutarsizNotu(k.tutarsiz)}</p>}
                </div>
              ))}
            </div>
            {ozet.faturasizAdedi > 0 && (
              <p data-kdv-faturasiz className="text-xs text-gray-600 mt-2">
                {t.kdv_faturasiz_satiri(formatTRY(ekranTutari(ozet.faturasizMatrah)), ozet.faturasizAdedi)}
                {faturasizTutarsiz > 0 && <span className="text-amber-600"> · {tutarsizNotu(faturasizTutarsiz)}</span>}
              </p>
            )}
            {(ozet.faturasizKdv.toplam !== 0 || ozet.faturasizKdv.bilinmeyen > 0) && (
              <p className="text-xs text-amber-600 mt-1">{t.faturasiz_q_kdv_notu(formatTRY(ekranTutari(ozet.faturasizKdv)))}</p>
            )}
          </>
        )}
        <p className="text-xs text-gray-500 mt-3">{t.kdv_satis_aciklama}</p>
        {ozetIadeAdedi > 0 && <p data-kdv-iade-notu className="text-xs text-gray-500 mt-1">{t.kdv_satis_iade_notu(ozetIadeAdedi)}</p>}
      </div>
      {yil && (
        <div data-kdv-yil className="apple-card p-4 space-y-4">
          <h3 className="font-semibold text-gray-800">{t.kdv_yil_baslik(kdvYear)}</h3>
          {yil.bos ? (
            <p className="text-sm text-gray-500">{t.kdv_yil_bos(kdvYear)}</p>
          ) : (
            <>
              <div>
                <div className="flex gap-4 mb-2 text-xs text-gray-500">
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-brand" />{t.calculatedVat}</span>
                  <span className="flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-sm bg-blue-600" />{t.deductibleVat}</span>
                </div>
                <div aria-hidden="true" data-kdv-grafik className="flex gap-1">
                  {yil.aylar.map(a => (
                    <div key={a.ay} className="flex-1 min-w-0">
                      <div className="h-28 flex items-end justify-center gap-px">
                        <div data-cubuk={`hesaplanan-${a.ay}`} className="flex-1 bg-brand rounded-t" style={{ height: yukseklik(ekranTutari(a.hesaplanan)) }} />
                        <div data-cubuk={`indirilecek-${a.ay}`} className="flex-1 bg-blue-600 rounded-t" style={{ height: yukseklik(ekranTutari(a.indirilecek)) }} />
                      </div>
                      <div className="text-center text-[9px] text-gray-400 truncate">{MONTHS[a.ay - 1]?.slice(0, 3)}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="apple-table">
                  <thead>
                    <tr className="border-b border-gray-100">
                      <th scope="col" className="py-2 px-3 text-left">{t.kdv_ay}</th>
                      <th scope="col" className="py-2 px-3 text-right">{t.calculatedVat}</th>
                      <th scope="col" className="py-2 px-3 text-right">{t.deductibleVat}</th>
                      <th scope="col" className="py-2 px-3 text-right">{t.kdv_net_sutunu}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {yil.aylar.map(a => {
                      const tutarsiz = a.hesaplanan.bilinmeyen + a.indirilecek.bilinmeyen;
                      return (
                        <tr key={a.ay} data-kdv-ay={a.ay} className="border-b border-gray-100">
                          <td className="py-2 px-3">
                            <button type="button" onClick={() => setKdvMonth(a.ay)} aria-current={a.ay === kdvMonth ? 'true' : undefined}
                              className={`hover:underline cursor-pointer ${a.ay === kdvMonth ? 'font-bold text-brand' : 'text-gray-700'}`}>
                              {MONTHS[a.ay - 1]}
                            </button>
                            {tutarsiz > 0 && <span className="block text-[10px] text-amber-600">{tutarsizNotu(tutarsiz)}</span>}
                          </td>
                          <td className="py-2 px-3 text-right tabular-nums">{a.bos ? '—' : formatTRY(ekranTutari(a.hesaplanan))}</td>
                          <td className="py-2 px-3 text-right tabular-nums">{a.bos ? '—' : formatTRY(ekranTutari(a.indirilecek))}</td>
                          <td className="py-2 px-3 text-right tabular-nums font-semibold">{a.bos ? '—' : formatTRY(a.net)}</td>
                        </tr>
                      );
                    })}
                    <tr data-kdv-ay="toplam" className="bg-gray-50 font-bold">
                      <td className="py-2 px-3">
                        {t.kdv_yil_toplami}
                        {yil.toplamHesaplanan.bilinmeyen + yil.toplamIndirilecek.bilinmeyen > 0 && (
                          <span className="block text-[10px] text-amber-600 font-normal">{tutarsizNotu(yil.toplamHesaplanan.bilinmeyen + yil.toplamIndirilecek.bilinmeyen)}</span>
                        )}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatTRY(ekranTutari(yil.toplamHesaplanan))}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatTRY(ekranTutari(yil.toplamIndirilecek))}</td>
                      <td className="py-2 px-3 text-right tabular-nums">{formatTRY(yil.toplamNet)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {yilOranlari.length > 0 && (
                <div data-kdv-yil-oran>
                  <h4 className="text-sm font-semibold text-gray-700 mb-2">{t.kdv_yil_orani}</h4>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    {yilOranlari.map(([oran, kdv]) => (
                      <div key={oran} data-kdv-kova={oran} className="bg-gray-50 rounded-xl p-3">
                        <p className="text-xs text-gray-500">{oranEtiketi(oran)}</p>
                        <p className="text-sm font-bold text-gray-800">{formatTRY(ekranTutari(kdv))}</p>
                        {kdv.bilinmeyen > 0 && <p className="text-[10px] text-amber-600">{tutarsizNotu(kdv.bilinmeyen)}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {faturasizDisiNotu(yil.faturasizDisi, currentLanguage) && (
            <p data-faturasiz-notu="kdv-yili" className="text-xs text-gray-500">{faturasizDisiNotu(yil.faturasizDisi, currentLanguage)}</p>
          )}
          {siparisFisiNotu(yil.siparisFisiDisi, currentLanguage) && (
            <p data-siparis-fisi-notu="kdv-yili" className="text-xs text-gray-500">{siparisFisiNotu(yil.siparisFisiDisi, currentLanguage)}</p>
          )}
          <p className="text-xs text-gray-500">{t.kdv_yil_masraf_dipnotu}</p>
        </div>
      )}
    </motion.div>
  );
}
