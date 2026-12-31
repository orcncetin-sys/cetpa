/**
 * Mikro faturasından türeyen siparişin kalemleri Cetpa'ya aktarılmamışken (2026-09-25 kullanıcı bildirimi: MF-383
 * "sipariş kalemleri gelmemiş") Mikro'dan CANLI okunan kalem tablosu. Tutarlar KDV HARİÇ (ciro kararı K-KALEM); iskonto
 * AYRI sütunda (K-İSKONTO "iskontoları atlama"): liste birim fiyatı → iskonto → net. Satır + fatura altı iskonto
 * lib/stokFiyat.kalemleriCoz ile (fatura detayı ve Fiyat Karşılaştırma ile AYNI hesap). Tablo modeli fişle ORTAK:
 * services/mikroFaturaKalemleri.mikroKalemTablosu. Alt satırda KDV ve siparişin (faturanın) genel toplamı ayrı yazılır.
 */
import { useMemo, type ReactNode } from 'react';
import { mikroKalemTablosu, kayitliKalemTablosu, type KayitliMikroKalem } from '../../services/mikroFaturaKalemleri';
import { ekranTutari } from '../../utils/para';
import { paraYaz } from '../../utils/currency';
import { oc } from '../../i18n/ortak';
import { op } from '../../i18n/orders';
import { isaretRengi } from '../../utils/isaretRengi';
import { siparisFifoKari, karOzeti, type MikroKar } from '../../utils/siparisler/siparisFifoKari';

interface Props {
  durum: 'yukleniyor' | 'hazir' | 'hata';
  kalemler: Record<string, unknown>[];
  hata: string | null;
  /** Fatura genel toplamı (siparişin `totalPrice`, KDV dâhil) — iskonto hakemliği + alt satır. */
  genelToplam: unknown;
  evrakNo: string;
  dil: string;
  /** Faturadan-sipariş importunun YAZDIĞI sürüm-2 kalemler (2026-09-25). Verilirse canlı okuma YOK; tablo bunlardan. */
  kayitli?: readonly KayitliMikroKalem[];
  /** Maliyet ve kâr (şartname «siparis-kar» SK6). Verilmezse çıktı bugünküyle aynı; yalnız EKRAN (modele ve fişe girmez). */
  kar?: MikroKar;
}

const yuzde = (n: number, tr: boolean): string => {
  const g = n.toLocaleString(tr ? 'tr-TR' : 'en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return tr ? `%${g}` : `${g}%`;
};

export default function MikroSiparisKalemleri({ durum, kalemler, hata, genelToplam, evrakNo, dil, kayitli, kar }: Props) {
  const tr = dil === 'tr';
  const tablo = useMemo(
    () => (kayitli ? kayitliKalemTablosu(kayitli, genelToplam, dil) : mikroKalemTablosu(kalemler, genelToplam, dil)),
    [kayitli, kalemler, genelToplam, dil]);
  if (!kayitli && durum === 'yukleniyor') return <p className="text-sm text-gray-400 py-6 text-center">{tr ? 'Kalemler Mikro faturasından yükleniyor…' : 'Loading lines from the Mikro invoice…'}</p>;
  if (!kayitli && durum === 'hata') return <p className="text-sm text-red-600 py-6 text-center">{hata}</p>;
  if (tablo.satirlar.length === 0) return <p className="text-sm text-gray-400 py-6 text-center">{tr ? 'Mikro faturasında kalem bulunamadı.' : 'No lines on the Mikro invoice.'}</p>;
  // Brüt/iskonto alt satırları yalnız BİLİNEN iskonto varken (inceleme 2026-09-25: bilinmeyen kalem varken "−₺0,00"
  // sahte kesinlik basıyordu). Çözülemeyen kalem notta: "brüt, iskonto ve ara toplama girmedi".
  const iskontoVar = tablo.iskonto.toplam > 0;
  const m = op(dil);
  // Durum sırası ve küme kapısı `siparisFifoKari`'de; `eslesme` yalnız veri geldiyse hesaplanır.
  const eslesme = kar?.durum === 'hazir' ? siparisFifoKari(kar.fatura, tablo.satirlar) : null;
  const fatura = eslesme?.durum === 'hazir' ? kar?.fatura ?? null : null;
  const ozet = fatura ? karOzeti(fatura) : null;
  const karIletisi = !kar ? null
    : kar.durum === 'yukleniyor' ? '…'
    : kar.durum === 'hata' || !eslesme ? m.sk_hata
    : eslesme.durum === 'bulunamadi' ? m.sk_bulunamadi
    : eslesme.durum === 'alisIadesi' ? m.sk_alis_iadesi
    : eslesme.durum === 'irsaliyeli' ? m.sk_irsaliyeli
    : eslesme.durum === 'uyusmuyor' ? m.sk_uyusmuyor
    : null;
  const karHucresi = (i: number): ReactNode => {
    const s = eslesme?.durum === 'hazir' ? eslesme.satirlar[i] : null;
    const maliyet = s ? s.maliyet : null;
    const tutar = s && s.net !== null && maliyet !== null ? s.net - maliyet : NaN;
    return (
      <>
        <td className="px-4 py-3 text-right text-gray-500 tabular-nums">{paraYaz(maliyet)}</td>
        <td className="px-4 py-3 text-right font-semibold tabular-nums"><span className={isaretRengi(tutar)}>{paraYaz(tutar)}</span></td>
      </>
    );
  };
  /** Kâr varken alt satırlar iki yeni sütuna boş hücreyle tamamlanır. */
  const bosHucre = kar ? <td colSpan={2} /> : null;
  const karSatiri = (ad: 'net' | 'maliyet' | 'kar' | 'marj', etiket: string, deger: ReactNode) => (
    <tr>
      <td colSpan={4} className="px-4 py-2 text-gray-500">{etiket}</td>
      <td data-kar={ad} className="px-4 py-2 text-right font-semibold tabular-nums">{deger}</td>
      <td colSpan={2} />
    </tr>
  );
  // «Kâr hesabındaki net satış» yalnız tablonun ara toplamından ayrışıyorsa; ayrışma fatura masrafı kadarsa sebebi bellidir.
  const netFarki = fatura && fatura.net !== null && Number.isFinite(tablo.ara.toplam) ? fatura.net - tablo.ara.toplam : 0;
  const netAyrisiyor = Math.abs(netFarki) > 0.02;
  const farkMasraf = !!fatura && fatura.masraf !== null && Math.abs(netFarki - fatura.masraf) <= 0.01 * fatura.satirlar.length + 1e-9;
  const nedenMetni = { kartKapali: m.sk_neden_kart_kapali, hesapDisi: m.sk_neden_hesap_disi, netBilinmiyor: m.sk_neden_net_bilinmiyor, alisYetmiyor: m.sk_neden_alis_yetmiyor };
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-amber-700 bg-amber-50 rounded-lg px-3 py-2">
        {kayitli
          ? (tr
            ? `Kalemler Mikro faturasından (evrak ${evrakNo}) aktarıldı. Tutarlar KDV hariç; iskonto ayrı sütunda, net tutardan düşülmüş.`
            : `Lines imported from the Mikro invoice (doc ${evrakNo}). Amounts excl. VAT; discount shown separately and deducted from the net amount.`)
          : (tr
            ? `Kalemler Cetpa'ya aktarılmamış — Mikro faturasından (evrak ${evrakNo}) canlı okunuyor. Tutarlar KDV hariç; iskonto ayrı sütunda, net tutardan düşülmüş.`
            : `Lines were not imported into Cetpa — read live from the Mikro invoice (doc ${evrakNo}). Amounts excl. VAT; discount shown separately and deducted from the net amount.`)}
      </p>
      <div className="border border-gray-100 rounded-xl overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 border-b border-gray-100">
            <tr className="text-[10px] font-bold text-gray-500 uppercase">
              <th className="px-4 py-2 text-left">{oc(dil).urun}</th>
              <th className="px-4 py-2 text-center">{oc(dil).miktar}</th>
              <th className="px-4 py-2 text-right">{tr ? 'Birim fiyat (KDV hariç)' : 'Unit price (excl. VAT)'}</th>
              <th className="px-4 py-2 text-right">{tr ? 'İskonto' : 'Discount'}</th>
              <th className="px-4 py-2 text-right">{tr ? 'Tutar (net, KDV hariç)' : 'Amount (net, excl. VAT)'}</th>
              {kar && <th className="px-4 py-2 text-right">{m.maliyet}</th>}
              {kar && <th className="px-4 py-2 text-right">{m.sk_kar}</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-50">
            {tablo.satirlar.map((s, i) => (
              <tr key={i}>
                <td className="px-4 py-3">
                  <p className="font-bold text-[#1D2226]">{s.ad}</p>
                  {s.sku !== null && <p className="text-[10px] text-gray-400">{s.sku}</p>}
                </td>
                <td className="px-4 py-3 text-center font-medium">{s.miktarMetni}</td>
                <td className="px-4 py-3 text-right text-gray-500 tabular-nums">{paraYaz(s.birimFiyat)}</td>
                <td className={`px-4 py-3 text-right tabular-nums ${s.iskonto ? 'text-amber-700' : 'text-gray-400'}`}
                  title={!s.iskonto ? undefined
                    : s.faturaAltiKaynagi === 'baslik' ? (tr ? 'Fatura altı iskonto — satırda yazılı değil; fatura toplamından satırlara dağıtıldı' : 'Invoice-level discount — not on the line; allocated from the invoice total')
                    : s.faturaAltiKaynagi === 'kdv' ? (tr ? "Fatura altı iskonto TAHMİNİ — satırda yazılı değil, fatura toplamıyla doğrulanamadı; satırın KDV'sinden türetildi" : 'Estimated invoice-level discount — not on the line, not verifiable via the invoice total; derived from the line VAT')
                    : undefined}>
                  {s.iskonto === null ? '—' : s.iskonto > 0 ? `−${paraYaz(s.iskonto)}` : paraYaz(0)}
                </td>
                <td className="px-4 py-3 text-right font-bold text-[#1D2226] tabular-nums">
                  {/* D6 (2026-09-26, kullanıcı: "net tutar iskontolu halde göstermeli"): Mikro kaydı kendi içinde tutarsız
                      (iskonto brüte bir kez daha eklenmiş) — net satırın KDV'sinden; düzeltme Mikro'da. */}
                  {s.mikroTutarsiz && (() => {
                    const ipucu = tr
                      ? "Mikro kaydı tutarsız: satır tutarında iskonto brüte bir kez daha eklenmiş. Net satırın KDV'sinden (iskontolu); faturayı Mikro'da düzeltin."
                      : 'Mikro record inconsistent: the discount was added to the line gross once more. Net derived from the line VAT (discounted); correct the invoice in Mikro.';
                    return <span className="mr-1 text-amber-600 cursor-help" title={ipucu} aria-label={ipucu} role="img">⚠</span>;
                  })()}
                  {paraYaz(s.net)}
                </td>
                {kar && karHucresi(i)}
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-gray-200 bg-gray-50 text-sm">
            {iskontoVar && (
              <>
                <tr>
                  <td colSpan={4} className="px-4 py-2 text-gray-500">{tr ? 'Brüt toplam (KDV hariç)' : 'Gross total (excl. VAT)'}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{paraYaz(ekranTutari(tablo.brut))}</td>
                  {bosHucre}
                </tr>
                <tr>
                  <td colSpan={4} className="px-4 py-2 text-gray-500">{tr ? 'İskonto' : 'Discount'}</td>
                  <td className="px-4 py-2 text-right tabular-nums text-amber-700">−{paraYaz(ekranTutari(tablo.iskonto))}</td>
                  {bosHucre}
                </tr>
              </>
            )}
            <tr>
              <td colSpan={4} className="px-4 py-2 text-gray-500">{tr ? 'Ara toplam (net, KDV hariç)' : 'Subtotal (net, excl. VAT)'}</td>
              <td className="px-4 py-2 text-right font-semibold tabular-nums">{paraYaz(ekranTutari(tablo.ara))}</td>
              {bosHucre}
            </tr>
            {tablo.masraf !== null && tablo.masraf > 0 && (
              <tr>
                <td colSpan={4} className="px-4 py-2 text-gray-500">{tr ? 'Masraf' : 'Charges'}</td>
                <td className="px-4 py-2 text-right tabular-nums">{paraYaz(tablo.masraf)}</td>
                {bosHucre}
              </tr>
            )}
            <tr>
              <td colSpan={4} className="px-4 py-2 text-gray-500">{oc(dil).kdv}</td>
              <td className="px-4 py-2 text-right tabular-nums">{paraYaz(ekranTutari(tablo.kdv))}</td>
              {bosHucre}
            </tr>
            <tr>
              <td colSpan={4} className="px-4 py-3 font-bold text-gray-600">{tr ? 'Genel toplam (fatura)' : 'Grand total (invoice)'}</td>
              <td className="px-4 py-3 text-right text-lg font-bold text-brand tabular-nums">{paraYaz(genelToplam)}</td>
              {bosHucre}
            </tr>
            {kar && (
              <>
                {netAyrisiyor && karSatiri('net', m.sk_net_satis, paraYaz(fatura?.net))}
                {karSatiri('maliyet', m.sk_maliyet, paraYaz(fatura?.maliyet))}
                {karSatiri('kar', oc(dil).brut_kar, <span className={isaretRengi(ozet ? ozet.kar : NaN)}>{paraYaz(ozet?.kar)}</span>)}
                {karSatiri('marj', oc(dil).kar_marji, ozet && ozet.marj !== null ? yuzde(ozet.marj, tr) : '—')}
              </>
            )}
          </tfoot>
        </table>
      </div>
      {tablo.notlar.map((n, i) => <p key={i} className="text-[11px] text-amber-700">{n}</p>)}
      {kar && (
        <>
          {karIletisi !== null && <p data-kar-durum className="text-[11px] text-amber-700">{karIletisi}</p>}
          {netAyrisiyor && <p className="text-[11px] text-amber-700">{farkMasraf ? m.sk_masraf_dahil : m.sk_fatura_degismis}</p>}
          {fatura && ozet && fatura.karsizSatir > 0 && (
            <p className="text-[11px] text-amber-700">
              {m.sk_karsiz.replace('{n}', String(fatura.karsizSatir))} {ozet.nedenler.map(x => nedenMetni[x]).join(', ')}
            </p>
          )}
          {fatura && ozet && fatura.karsizSatir > 0 && ozet.bilinenSatir > 0 && (
            <p className="text-[11px] text-gray-600">{m.sk_bilinen_toplam.replace('{m}', String(ozet.bilinenSatir))} {paraYaz(ozet.bilinenToplam)}</p>
          )}
          <p className="text-[11px] text-gray-500">{m.sk_not}</p>
        </>
      )}
    </div>
  );
}
