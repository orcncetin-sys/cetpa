/**
 * MakbuzEkleri.tsx: Yönetim > Şirket Bilgileri içinde «Makbuz ekleri» (şartname «Tahsilat makbuzu» MK15): kaşe ve imza
 * görseli, ticaret sicil no, slogan, kısa ad. Şirket Bilgileri formunun kaydından BAĞIMSIZ. Yalnız Yönetici için KURULUR
 * (çağıran `yalnizYoneticiMi` ile çizer). Yalnız değişen alanlar gönderilir; okunamayan kayıt üstüne yazılmaz.
 */
import { useEffect, useState } from 'react';
import ConfirmModal from '../ConfirmModal';
import { tahsilatMakbuzuMetni } from '../../i18n/tahsilatMakbuzu';
import { ekleriKaydet, ekleriOku, gorseliHazirla } from '../../services/makbuzIstemcisi';
import type { MakbuzBasim } from '../../utils/tahsilatMakbuzuPdf';

const METIN_ALANLARI = [['sicilNo', 40], ['slogan', 80], ['kisaAd', 40]] as const;
type MetinAlani = (typeof METIN_ALANLARI)[number][0];
const hataMetni = (e: unknown): string => (e instanceof Error ? e.message : String(e));
const formu = (ek: MakbuzBasim['ek']): Record<MetinAlani, string> =>
  ({ sicilNo: ek.sicilNo ?? '', slogan: ek.slogan ?? '', kisaAd: ek.kisaAd ?? '' });

export default function MakbuzEkleri({ currentLanguage }: { currentLanguage: 'tr' | 'en' }) {
  const m = tahsilatMakbuzuMetni(currentLanguage);
  const [kayitli, setKayitli] = useState<MakbuzBasim['ek'] | null>(null);
  const [form, setForm] = useState<Record<MetinAlani, string>>({ sicilNo: '', slogan: '', kisaAd: '' });
  /** Seçilmiş ama henüz kaydedilmemiş görsel (veri adresi). */
  const [yeniKase, setYeniKase] = useState<string | null>(null);
  const [mesaj, setMesaj] = useState<{ tip: 'ok' | 'hata'; metin: string } | null>(null);
  const [mesgul, setMesgul] = useState(false);
  const [kaldirOnayi, setKaldirOnayi] = useState(false);

  useEffect(() => {
    let iptal = false;
    ekleriOku(currentLanguage)
      .then(ek => { if (!iptal) { setKayitli(ek); setForm(formu(ek)); } })
      .catch((e: unknown) => { if (!iptal) setMesaj({ tip: 'hata', metin: `${tahsilatMakbuzuMetni(currentLanguage).eklerOkunamadi} ${hataMetni(e)}` }); });
    return () => { iptal = true; };
  }, [currentLanguage]);

  const gorselSec = async (dosya: File | undefined) => {
    if (!dosya) return;
    setMesaj(null);
    try { setYeniKase(await gorseliHazirla(currentLanguage, dosya)); }
    catch (e) { setMesaj({ tip: 'hata', metin: hataMetni(e) }); }
  };

  const gonder = async (yama: Partial<MakbuzBasim['ek']>, sonra: (ek: MakbuzBasim['ek']) => void) => {
    setMesgul(true);
    setMesaj(null);
    try {
      const ek = await ekleriKaydet(currentLanguage, yama);
      setKayitli(ek);
      sonra(ek);
      setMesaj({ tip: 'ok', metin: m.kaydedildi });
    } catch (e) {
      setMesaj({ tip: 'hata', metin: hataMetni(e) });
    } finally {
      setMesgul(false);
    }
  };

  const kaydet = () => {
    if (!kayitli) return;
    const yama: Partial<MakbuzBasim['ek']> = {};
    for (const [alan] of METIN_ALANLARI) {
      const deger = form[alan].trim();
      if (deger !== (kayitli[alan] ?? '')) yama[alan] = deger || null;
    }
    if (yeniKase) yama.kase = yeniKase.slice(yeniKase.indexOf(',') + 1);
    if (!Object.keys(yama).length) { setMesaj({ tip: 'ok', metin: m.degisiklikYok }); return; }
    void gonder(yama, ek => { setForm(formu(ek)); setYeniKase(null); });
  };

  const onizleme = yeniKase ?? kayitli?.kase ?? null;
  return (
    <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 space-y-3">
      <div>
        <h3 className="font-bold text-gray-800">{m.eklerBaslik}</h3>
        <p className="text-xs text-gray-400">{m.eklerNotu}</p>
      </div>
      <div>
        <span className="block text-xs font-medium text-gray-600 mb-1">{m.kase}</span>
        <div className="flex flex-wrap items-center gap-3">
          {onizleme
            ? <img src={onizleme} alt={m.kase} className="max-h-24 max-w-[220px] border border-gray-200 rounded-xl bg-white" />
            : <span className="text-xs text-orange-700">{kayitli ? m.kaseYok : m.yukleniyor}</span>}
          <label className="text-xs text-gray-600">
            {m.gorselSec}
            <input
              type="file" accept="image/png,image/jpeg" disabled={!kayitli || mesgul} className="block text-xs"
              onChange={e => { void gorselSec(e.target.files?.[0]); e.target.value = ''; }}
            />
          </label>
          {kayitli?.kase && (
            <button type="button" disabled={mesgul} onClick={() => setKaldirOnayi(true)} className="text-xs font-bold text-red-600">{m.kaldir}</button>
          )}
        </div>
      </div>
      {METIN_ALANLARI.map(([alan, enCok]) => (
        <label key={alan} className="block text-xs font-medium text-gray-600">
          {m[alan]}
          <input
            type="text" maxLength={enCok} value={form[alan]} disabled={!kayitli}
            onChange={e => setForm(f => ({ ...f, [alan]: e.target.value }))}
            className="mt-1 w-full bg-gray-50 border border-gray-200 rounded-xl px-3 py-2.5 text-sm outline-none focus:border-brand transition-colors"
          />
        </label>
      ))}
      {mesaj && <p role={mesaj.tip === 'hata' ? 'alert' : 'status'} className={mesaj.tip === 'hata' ? 'text-xs text-red-600' : 'text-xs text-green-700'}>{mesaj.metin}</p>}
      <button type="button" disabled={!kayitli || mesgul} onClick={kaydet} className="apple-button-primary w-full disabled:opacity-50">{m.kaydet}</button>
      <ConfirmModal
        isOpen={kaldirOnayi}
        onClose={() => setKaldirOnayi(false)}
        // Yalnız görsel silinir: metin alanlarındaki kaydedilmemiş yazı durur.
        onConfirm={() => void gonder({ kase: null }, () => setYeniKase(null))}
        title={m.kaldirBaslik}
        message={m.kaldirMetni}
        confirmText={m.kaldir}
        cancelText={m.vazgec}
      />
    </div>
  );
}
