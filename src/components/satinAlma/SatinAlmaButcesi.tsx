/**
 * SatinAlmaButcesi.tsx — Satın Alma → Satın Alma Bütçesi (şartname «Satın Alma Bütçesi» BE1–BE6, 30.12.2026).
 *
 * Kategori stok kartlarından seçilir; «Harcanan» elle girilmez, Mikro alışlarından gelir (`useSatinAlmaHarcamasi`). Eşleme ve
 * toplamlar `utils/satinAlma/butce`dedir. Form durumu App'te (sekme değişince korunan diğer taslaklar gibi), düzenlenen kaydın
 * kimliği burada; bu yüzden ekrandan çıkınca form kapanır (kimliksiz kalan düzenleme taslağı ikinci kayıt açmasın).
 */
import React, { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { Edit2, Plus, ShoppingCart, Trash2 } from 'lucide-react';
import ModuleHeader from '../ModuleHeader';
import { db } from '../../firebase';
import { doc, addDoc, updateDoc, deleteDoc, collection, serverTimestamp } from '../../lib/dbClient';
import { useSatinAlmaHarcamasi } from '../../hooks/useSatinAlmaHarcamasi';
import {
  AY_DESENI, ayNotlari, butceAylari, harcananDurumu, kullanimYuzdesi, ustToplamlar, type ButceBaglami, type HarcananDurumu,
} from '../../utils/satinAlma/butce';
import { genelKategoriMi } from '../../lib/genelKategori';
import { APP_ROLES, isAllowed } from '../../lib/rbac';
import { confirmDelete } from '../../lib/confirm';
import { paraYaz } from '../../utils/currency';
import { bugunAnahtari } from '../../utils/zaman';
import { cn } from '../../lib/utils';
import { oc } from '../../i18n/ortak';
import { satinAlmaButcesiMetni } from '../../i18n/satinAlmaButcesi';

export interface ButceTaslagi { category: string; allocated: string; period: string }
export interface Butce { id: string; category: string; allocated: number; period: string }

interface Props {
  currentLanguage: 'tr' | 'en';
  /** Ekrandaki rol (rol simülasyonunda simüle edilen). */
  userRole: string | null;
  /** `hasFullAccess('satin-alma')` */
  tamYetki: boolean;
  butceler: Butce[];
  /** Bütçe dinleyicisinin ilk görüntüsü geldi mi. */
  yuklendi: boolean;
  /** `inventory` boş değil. */
  kartVar: boolean;
  /** App'in `inventoryCategories`'i (ikinci türetme yok). */
  kategoriler: readonly string[];
  showForm: boolean;
  setShowForm: React.Dispatch<React.SetStateAction<boolean>>;
  draft: ButceTaslagi;
  setDraft: React.Dispatch<React.SetStateAction<ButceTaslagi>>;
  toast: (msg: string, type?: string) => void;
}

const metin = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');
const Not = ({ children }: { children: React.ReactNode }) => (
  <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-4 py-2">{children}</p>
);

export default function SatinAlmaButcesi({
  currentLanguage, userRole, tamYetki, butceler, yuklendi, kartVar, kategoriler, showForm, setShowForm, draft, setDraft, toast,
}: Props) {
  const m = satinAlmaButcesiMetni(currentLanguage);
  const o = oc(currentLanguage);
  const rol = APP_ROLES.find(r => r === userRole) ?? null;
  const okuyabilir = isAllowed(rol, 'purchaseBudgets', 'read');
  const yazabilir = tamYetki && isAllowed(rol, 'purchaseBudgets', 'write');
  const silebilir = yazabilir && isAllowed(rol, 'purchaseBudgets', 'delete');
  const [duzenlenenId, setDuzenlenenId] = useState<string | null>(null);
  const [kaydediliyor, setKaydediliyor] = useState(false);
  useEffect(() => () => setShowForm(false), [setShowForm]);

  const { aylar, dahaEskiVar, gecersizSayisi } = butceAylari(butceler);
  const { hal, harcama } = useSatinAlmaHarcamasi(yuklendi, rol, aylar);

  const hataMetni = (e: unknown) => (e instanceof Error ? e.message : String(e));
  const baslik = (dugme?: React.ReactNode) => (
    <ModuleHeader title={o.satin_alma_butcesi} subtitle={m.alt_baslik} icon={ShoppingCart} actionButton={dugme} />
  );
  // Yetki denetimi yükleme denetiminden ÖNCE (BE6).
  if (!okuyabilir) return <p className="apple-card text-center py-10 px-5 text-sm text-gray-500">{m.yetki_yok}</p>;

  // Seçenekler: kartlardaki kategoriler; düzenlenen kaydın listede olmayan kategorisi de eklenir («Genel» hiçbir yoldan girmez).
  const kayitli = metin(butceler.find(b => b.id === duzenlenenId)?.category);
  const secenekler = [...new Set([...kategoriler, kayitli].map(k => k.trim()).filter(k => k && !genelKategoriMi(k)))]
    .sort((a, b) => a.localeCompare(b, 'tr'));
  const secili = secenekler.includes(draft.category) ? draft.category : '';
  const kategoriUyarisi = !kartVar ? m.kartlar_okunamadi
    : kategoriler.every(k => !k.trim() || genelKategoriMi(k)) ? m.kartlarda_kategori_yok : null;

  const ekleDugmesi = () => {
    if (showForm) { setShowForm(false); return; }
    setDuzenlenenId(null);
    setDraft({ category: '', allocated: '', period: bugunAnahtari().slice(0, 7) });
    setShowForm(true);
  };

  const kaydet = async () => {
    if (!yuklendi || kaydediliyor) return;
    // Düzenlenen kayıt başka oturumda silinmiş: `updateDoc` yoksa YARATIR.
    if (duzenlenenId && !butceler.some(b => b.id === duzenlenenId)) {
      setShowForm(false);
      setDuzenlenenId(null);
      toast(m.butce_silinmis, 'error');
      return;
    }
    const tutar = Number(draft.allocated);
    const neden = !secili ? m.kategori_secin
      : !AY_DESENI.test(draft.period) ? m.ay_secin
      : !(Number.isFinite(tutar) && tutar > 0) ? m.butce_pozitif
      : butceler.some(b => b.id !== duzenlenenId && b.period === draft.period && metin(b.category) === secili) ? m.butce_var
      : null;
    if (neden) { toast(neden, 'error'); return; }
    const govde = { category: secili, allocated: tutar, period: draft.period };
    setKaydediliyor(true);
    try {
      if (duzenlenenId) await updateDoc(doc(db, 'purchaseBudgets', duzenlenenId), govde);
      else await addDoc(collection(db, 'purchaseBudgets'), { ...govde, createdAt: serverTimestamp() });
      setShowForm(false);
      setDuzenlenenId(null);
      toast(duzenlenenId ? m.guncellendi : m.eklendi, 'success');
    } catch (e) {
      toast(o.kaydedilemedi + hataMetni(e), 'error');
    } finally {
      setKaydediliyor(false);
    }
  };

  const duzenle = (b: Butce) => {
    const kategori = metin(b.category);
    setDraft({
      category: genelKategoriMi(kategori) ? '' : kategori,
      allocated: Number.isFinite(b.allocated) ? String(b.allocated) : '',
      period: metin(b.period),
    });
    setDuzenlenenId(b.id);
    setShowForm(true);
  };

  const sil = async (b: Butce) => {
    if (!await confirmDelete(`${metin(b.category) || '—'} · ${metin(b.period) || '—'}`, currentLanguage)) return;
    try {
      await deleteDoc(doc(db, 'purchaseBudgets', b.id));
      // Silinen kayıt düzenleniyorsa form kapanır: `updateDoc` yoksa YARATIR.
      if (b.id === duzenlenenId) { setShowForm(false); setDuzenlenenId(null); }
    } catch (e) {
      toast(o.silinemedi + hataMetni(e), 'error');
    }
  };

  const baglam: ButceBaglami = { kartVar, kategoriler, aylar, harcama, yukleniyor: hal === 'yukleniyor' };
  const tutarMetni = (d: HarcananDurumu) =>
    d.tur === 'tutar' ? paraYaz(d.tutar, { ondalik: 0 }) : d.tur === 'yukleniyor' ? '…' : '—';
  const yuzdeMetni = (yuzde: number | null, d: HarcananDurumu) =>
    yuzde !== null ? `%${yuzde.toFixed(1)}` : d.tur === 'yukleniyor' ? '…' : '—';

  const ustKartlar = () => {
    const ust = ustToplamlar(butceler, baglam);
    const y = ust.yuzde;
    const renk = y === null ? ['bg-gray-50', 'text-gray-500'] : y > 90 ? ['bg-red-50', 'text-red-600']
      : y > 70 ? ['bg-orange-50', 'text-orange-600'] : ['bg-emerald-50', 'text-emerald-600'];
    const kartlar = [
      // Stok kartları okunamadıysa üç kart da «—» (BE2).
      { ad: 'butce', etiket: o.toplam_butce, deger: kartVar ? paraYaz(ust.toplamButce, { ondalik: 0 }) : '—', zemin: 'bg-blue-50', yazi: 'text-blue-600' },
      { ad: 'harcanan', etiket: o.harcanan, deger: tutarMetni(ust.harcanan), zemin: 'bg-amber-50', yazi: 'text-amber-600' },
      { ad: 'kullanim', etiket: o.kullanim, deger: yuzdeMetni(y, ust.harcanan), zemin: renk[0], yazi: renk[1] },
    ];
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {kartlar.map(k => (
          <div key={k.ad} data-butce-karti={k.ad} className={cn('apple-card p-4', k.zemin)}>
            <p className="text-[10px] font-bold text-gray-400 uppercase">{k.etiket}</p>
            <p className={cn('text-xl font-black', k.yazi)}>{k.deger}</p>
          </div>
        ))}
      </div>
    );
  };

  const satir = (b: Butce) => {
    const durum = harcananDurumu(b, baglam);
    const yuzde = kullanimYuzdesi(durum, b.allocated);
    const asildi = yuzde !== null && yuzde > 100;
    return (
      <div key={b.id} data-butce-satiri={b.id} className="apple-card p-4">
        <div className="flex items-center justify-between mb-2">
          <div><p className="font-semibold text-gray-800 text-sm">{b.category}</p><p className="text-[10px] text-gray-400">{b.period}</p></div>
          <div className="flex items-center gap-3">
            <div className="text-right">
              <p className={cn('text-sm font-bold', asildi ? 'text-red-600' : 'text-gray-700')}>{tutarMetni(durum)} / {paraYaz(b.allocated, { ondalik: 0 })}</p>
              <p className={cn('text-xs', asildi ? 'text-red-500' : 'text-gray-400')}>{yuzdeMetni(yuzde, durum)}</p>
            </div>
            {yazabilir && (
              <button type="button" onClick={() => duzenle(b)} title={o.duzenle} aria-label={o.duzenle} className="text-gray-300 hover:text-blue-600 transition-colors"><Edit2 className="w-3.5 h-3.5" /></button>
            )}
            {silebilir && (
              <button type="button" onClick={() => sil(b)} title={o.sil} aria-label={o.sil} className="text-gray-300 hover:text-red-600 transition-colors"><Trash2 className="w-3.5 h-3.5" /></button>
            )}
          </div>
        </div>
        <div className="h-2 bg-gray-100 rounded-full overflow-hidden">
          {yuzde !== null && (
            <div data-butce-cubugu className={cn('h-full rounded-full transition-all', asildi ? 'bg-red-400' : yuzde > 70 ? 'bg-amber-400' : 'bg-emerald-400')}
              style={{ width: `${Math.min(Math.max(yuzde, 0), 100)}%` }} />
          )}
        </div>
        {durum.tur === 'kategoriYok' && <p className="text-[10px] text-amber-700 mt-2">{m.kategori_kartlarda_yok}</p>}
      </div>
    );
  };

  const notlar = () => [
    dahaEskiVar ? m.son_24_ay : null,
    gecersizSayisi > 0 ? m.gecersiz_kayit.replace('{n}', String(gecersizSayisi)) : null,
    ...ayNotlari(butceler, baglam).flatMap(n => [
      n.kategorisiz ? m.kategorisiz_alis.replace('{ay}', n.ay).replace('{tutar}', paraYaz(n.kategorisiz.tutar)) : null,
      n.netiBilinmeyenSatir > 0 ? m.neti_bilinmeyen.replace('{ay}', n.ay).replace('{n}', String(n.netiBilinmeyenSatir)) : null,
      n.faturasizGirisSatiri > 0 ? m.faturasiz_giris.replace('{ay}', n.ay).replace('{n}', String(n.faturasizGirisSatiri)) : null,
    ]),
    harcama && harcama.gunuOkunamayanSatir > 0 ? m.tarihi_okunamayan.replace('{n}', String(harcama.gunuOkunamayanSatir)) : null,
  ].filter((n): n is string => n !== null).map(n => <Not key={n}>{n}</Not>);

  return (
    <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      {baslik(yazabilir && (
        <button type="button" onClick={ekleDugmesi} className="apple-button-primary flex items-center gap-2 text-sm"><Plus className="w-4 h-4" />{m.butce_ekle}</button>
      ))}
      {yazabilir && showForm && (
        <div className="apple-card p-5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <select className="apple-input w-full" aria-label={o.kategori} disabled={!kartVar} value={secili}
                onChange={e => setDraft(d => ({ ...d, category: e.target.value }))}>
                <option value="">{o.kategori}</option>
                {secenekler.map(k => <option key={k} value={k}>{k}</option>)}
              </select>
              {kategoriUyarisi && <p className="text-[10px] text-amber-700 mt-1">{kategoriUyarisi}</p>}
            </div>
            <input type="number" className="apple-input" aria-label={o.butce_2} placeholder={o.butce_2} value={draft.allocated}
              onChange={e => setDraft(d => ({ ...d, allocated: e.target.value }))} />
            <input type="month" className="apple-input" aria-label={m.ay} value={draft.period}
              onChange={e => setDraft(d => ({ ...d, period: e.target.value }))} />
          </div>
          <button type="button" onClick={kaydet} disabled={!yuklendi || kaydediliyor} className="apple-button-primary text-xs px-6 disabled:opacity-50">{o.kaydet}</button>
        </div>
      )}
      {!yuklendi ? (
        <p className="text-center text-gray-400 text-sm py-12">{m.yukleniyor}</p>
      ) : (
        <>
          {butceler.length > 0 ? (
            <>
              {ustKartlar()}
              {notlar()}
              <div className="space-y-3">{butceler.map(satir)}</div>
            </>
          ) : (
            <div className="text-center py-12"><ShoppingCart className="w-10 h-10 text-gray-200 mx-auto mb-3" /><p className="text-gray-400 text-sm">{m.bos_liste}</p></div>
          )}
          <p className="text-[10px] text-gray-400">{m.kaynak_notu}</p>
        </>
      )}
    </motion.div>
  );
}
