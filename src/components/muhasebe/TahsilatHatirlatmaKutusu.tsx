/**
 * TahsilatHatirlatmaKutusu — uygulamadan açılan ödenmemiş siparişlerin yaş sırasıyla hatırlatma listesi (gönderim yapmaz).
 * Muhasebe → Tahsilat iç sekmesinde, Tahsilat modülünün altında çizilir (MuhasebePage). Hatırlatılacak sipariş yoksa hiçbir şey çizmez.
 */
import { tahsilatHatirlatma, yaslandirmaSeviyesi } from '../../utils/muhasebe/kdvAylik';
import { ekranTutari } from '../../utils/para';
import { paraYaz } from '../../utils/currency';
import { oc } from '../../i18n/ortak';
import { mc } from '../../i18n/muhasebe';
import { EsikNotlari } from '../EsikNotlari';
import type { Order } from '../../types';

interface Props {
  orders: Order[];
  p607ReminderDays: number[];
  setP607ReminderDays: (gunler: number[]) => void;
  /** D1: eşiği değiştirme yetkisi ve «kayıtlı değer okunamadı» durumu (useMuhasebeEsikleri). */
  esikYazabilir: boolean;
  esikOkunamadi: boolean;
  currentLanguage: 'tr' | 'en';
}

export default function TahsilatHatirlatmaKutusu({ orders, p607ReminderDays, setP607ReminderDays, esikYazabilir, esikOkunamadi, currentLanguage }: Props) {
  // Phase 607: Tahsilat Hatırlatma Otomasyonu
  const tr607 = currentLanguage === 'tr';
  const h607 = tahsilatHatirlatma(orders, p607ReminderDays, new Date());
  const withDays = h607.satirlar;
  if (withDays.length === 0) return null;
  const getBucket = (days: number) => {
    const s = yaslandirmaSeviyesi(days, p607ReminderDays);
    if (s === 3) return {label:tr607?`${p607ReminderDays[2]}+ gün`:`${p607ReminderDays[2]}+ days`,color:'text-red-600',bg:'bg-red-50 border-red-200'};
    if (s === 2) return {label:tr607?`${p607ReminderDays[1]}+ gün`:`${p607ReminderDays[1]}+ days`,color:'text-orange-600',bg:'bg-orange-50 border-orange-200'};
    if (s === 1) return {label:tr607?`${p607ReminderDays[0]}+ gün`:`${p607ReminderDays[0]}+ days`,color:'text-amber-600',bg:'bg-amber-50 border-amber-200'};
    return {label:mc(tr607).normal,color:'text-gray-500',bg:'bg-gray-50 border-gray-100'};
  };
  const criticalCount = h607.kritik;
  return (
    <div className="apple-card p-5 space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h3 className="font-bold text-gray-900 text-sm">🔔 {mc(tr607).odenmemis_siparisler_hatirlatma_listesi}</h3>
        <div className="flex items-center gap-2 text-xs text-gray-500">
          {mc(tr607).esikler_gun}
          {p607ReminderDays.map((d,i)=>(
            <input key={i} type="number" value={d} disabled={!esikYazabilir} onChange={e=>{
              const next=[...p607ReminderDays]; next[i]=Number(e.target.value); setP607ReminderDays(next);
            }} className="apple-input px-2 py-0.5 text-xs w-12 text-center disabled:opacity-60"/>
          ))}
          <EsikNotlari yazabilir={esikYazabilir} okunamadi={esikOkunamadi} dil={currentLanguage} />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="bg-red-50 rounded-xl p-3"><p className="text-[10px] font-bold text-gray-400 uppercase">{oc(tr607).kritik}</p><p className="text-xl font-black text-red-600">{criticalCount}</p></div>
        <div className="bg-amber-50 rounded-xl p-3"><p className="text-[10px] font-bold text-gray-400 uppercase">{mc(tr607).acik_siparis}</p><p className="text-xl font-black text-amber-600">{withDays.length}</p>{h607.tarihsiz > 0 && <p className="text-[10px] text-amber-600">{h607.tarihsiz} {mc(tr607).kaydin_tarihi_yok}</p>}</div>
        <div className="bg-orange-50 rounded-xl p-3"><p className="text-[10px] font-bold text-gray-400 uppercase">{mc(tr607).toplam_bakiye}</p><p className="text-lg font-black text-orange-600">{paraYaz(ekranTutari(h607.bakiye), { ondalik: 0 })}</p>{h607.bakiye.bilinmeyen > 0 && <p className="text-[10px] text-amber-600">{h607.bakiye.bilinmeyen} {mc(tr607).siparisin_tutari_bilinmiyor}</p>}</div>
      </div>
      <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
        {withDays.slice(0,20).map(o=>{
          const bucket = getBucket(o.gunGecti);
          return (
            <div key={o.id} className={`flex items-center justify-between border rounded-xl px-4 py-2.5 ${bucket.bg}`}>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-gray-800 truncate">{o.customerName}</p>
                <p className="text-[10px] text-gray-400">{oc(tr607).siparis_3} #{o.id.slice(-6)} · {o.gunGecti}g</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className={`text-xs font-bold ${bucket.color}`}>{bucket.label}</span>
                <span className="text-xs font-mono text-gray-700">{paraYaz(o.totalPrice, { ondalik: 0 })}</span>
              </div>
            </div>
          );
        })}
      </div>
      {withDays.length > 20 && <p className="text-[10px] text-gray-500">{mc(tr607).n_siparis_daha.replace('{n}', String(withDays.length - 20))}</p>}
      <p className="text-[10px] text-gray-400">* {mc(tr607).odenmemis_siparisler_gun_sirasina_gore_listeleni}</p>
    </div>
  );
}
