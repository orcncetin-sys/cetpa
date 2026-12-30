import { motion, AnimatePresence } from 'motion/react';
import { Download, Search, Plus, Eye, Edit2, Trash2, X, Save } from 'lucide-react';
import { type Check } from '../../types';
import CariSecici, { type CariKaynagi } from '../ortak/CariSecici';
import { SortHeader, formatTRY, exportCSV, type AccountingT } from './shared';
import { alanMetni } from '../../utils/eksikAlan';
import { gunBasi, tarihYaz } from '../../utils/zaman';
import {
  belgeTuruEtiketi, bilinenDurum, bosCekFormu, cekCsvSatiri, cekDurumEtiketi, durumSecenekleri, kayittanForma, turDegistir,
  type BelgeTuru, type CekDurumu, type CekFormu, type CekTuru,
} from '../../utils/muhasebe/cekler';

/** 'GG.AA.YYYY'; çözülemeyen değer olduğu gibi, boş / eksik «—». */
function tarihMetni(v: unknown): string {
  const gun = gunBasi(v);
  if (gun) return tarihYaz(gun);
  const ham = alanMetni(v);
  return ham.trim() ? ham : '—';
}

/** Durum rozetinin altındaki «→ kime, tarih»: yalnız bilinen durum «Ciro Edildi» iken ve yalnız dolu parçalarla. */
function ciroSatiri(c: Check): string {
  if (bilinenDurum(c.type, c.status) !== 'Ciro Edildi') return '';
  const parcalar = [alanMetni(c.ciroEdilen).trim(), alanMetni(c.ciroTarihi).trim() ? tarihMetni(c.ciroTarihi) : ''].filter(Boolean);
  return parcalar.length ? `→ ${parcalar.join(', ')}` : '';
}

interface CeklerTabProps {
  t: AccountingT;
  checks: Check[];
  displayedCekler: Check[];
  checkSearch: string;
  setCheckSearch: (v: string) => void;
  cekSortKey: 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer';
  cekSortDir: 'asc' | 'desc';
  toggleCekSort: (key: 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer') => void;
  showCheckModal: boolean;
  setShowCheckModal: (v: boolean) => void;
  editingCheck: Check | null;
  setEditingCheck: (c: Check | null) => void;
  checkForm: CekFormu;
  setCheckForm: React.Dispatch<React.SetStateAction<CekFormu>>;
  saveCheck: () => void;
  deleteCheck: (id: string) => void;
  /** Müşteriler + Mikro tedarikçileri + elle girilen tedarikçiler (seçici birleştirir). */
  cariler: readonly CariKaynagi[];
  currentLanguage: 'tr' | 'en';
}

export default function CeklerTab({
  t, checks, displayedCekler, checkSearch, setCheckSearch, cekSortKey, cekSortDir, toggleCekSort,
  showCheckModal, setShowCheckModal, editingCheck, setEditingCheck, checkForm, setCheckForm, saveCheck, deleteCheck,
  cariler, currentLanguage,
}: CeklerTabProps) {
  return (
    <>
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
        <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-4">
          <div className="flex items-center justify-between mb-3 flex-wrap gap-2">
            <h3 className="font-semibold text-gray-800">{t.cekler}</h3>
            <div className="flex items-center gap-2">
              <button
                onClick={() => exportCSV('cekler.csv',
                  [t.checkNo, t.bank2, t.amount2, t.dueDate, t.drawer, t.checkType,
                    t.cek_belge_turu, t.cek_durum, t.cek_kimden_alindi, t.cek_ciro_edilen, t.cek_ciro_tarihi, t.cek_not],
                  checks.map(c => cekCsvSatiri(t, c))
                )}
                className="flex items-center gap-1 bg-gray-100 hover:bg-gray-200 rounded-full px-3 py-1.5 text-xs font-semibold"
              >
                <Download size={12} /> CSV
              </button>
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 rounded-full px-3 py-1.5">
                <Search size={12} className="text-gray-400" />
                <input value={checkSearch} onChange={e => setCheckSearch(e.target.value)} placeholder={t.checkNo + '...'} className="text-xs outline-none bg-transparent w-32" />
              </div>
              <button onClick={() => { setEditingCheck(null); setCheckForm(bosCekFormu()); setShowCheckModal(true); }} className="apple-button-primary">
                <Plus size={14} /> {t.add}
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="apple-table">
              <thead>
                <tr className="border-b border-gray-100">
                  <SortHeader
                    label={t.checkNo}
                    sortKey="checkNo"
                    currentSort={{ key: cekSortKey, direction: cekSortDir }}
                    onSort={(key) => toggleCekSort(key as 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer')}
                  />
                  <SortHeader
                    label={t.bank2}
                    sortKey="bankName"
                    currentSort={{ key: cekSortKey, direction: cekSortDir }}
                    onSort={(key) => toggleCekSort(key as 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer')}
                    className="hidden sm:table-cell"
                  />
                  <SortHeader
                    label={t.amount2}
                    sortKey="amount"
                    currentSort={{ key: cekSortKey, direction: cekSortDir }}
                    onSort={(key) => toggleCekSort(key as 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer')}
                    className="text-right"
                  />
                  <SortHeader
                    label={t.dueDate}
                    sortKey="dueDate"
                    currentSort={{ key: cekSortKey, direction: cekSortDir }}
                    onSort={(key) => toggleCekSort(key as 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer')}
                    className="hidden md:table-cell"
                  />
                  <SortHeader
                    label={t.drawer}
                    sortKey="drawer"
                    currentSort={{ key: cekSortKey, direction: cekSortDir }}
                    onSort={(key) => toggleCekSort(key as 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer')}
                    className="hidden lg:table-cell"
                  />
                  <SortHeader
                    label={t.checkType}
                    sortKey="type"
                    currentSort={{ key: cekSortKey, direction: cekSortDir }}
                    onSort={(key) => toggleCekSort(key as 'checkNo' | 'amount' | 'dueDate' | 'type' | 'bankName' | 'drawer')}
                    className="text-center"
                  />
                  <th className="py-3 px-4 text-center">{t.cek_durum}</th>
                  <th className="py-3 px-4"></th>
                </tr>
              </thead>
              <tbody>
                {displayedCekler.length === 0 && (
                  <tr><td colSpan={8} className="text-center py-8 text-gray-400">{t.noRecords}</td></tr>
                )}
                {displayedCekler.map(c => {
                  const not = alanMetni(c.not).trim();
                  const kimden = alanMetni(c.alinanKisi).trim();
                  const ciro = ciroSatiri(c);
                  const duzenle = () => { setEditingCheck(c); setCheckForm(kayittanForma(c)); setShowCheckModal(true); };
                  return (
                  <tr key={c.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="py-2.5 px-3 font-mono text-xs text-gray-800" title={not || undefined}>
                      {c.checkNo}
                      {c.belgeTuru === 'senet' && <span className="ml-1.5 font-sans text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-600">{belgeTuruEtiketi(t, c.belgeTuru)}</span>}
                      {not && <div className="max-w-[10rem] truncate font-sans text-[10px] text-gray-400">{not}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-gray-500 hidden sm:table-cell">{c.bankName}</td>
                    <td className="py-2.5 px-3 text-right font-semibold">{formatTRY(c.amount)}</td>
                    <td className="py-2.5 px-3 text-xs text-gray-500 hidden md:table-cell">{tarihMetni(c.dueDate)}</td>
                    <td className="py-2.5 px-3 text-xs text-gray-500 hidden lg:table-cell">
                      {c.drawer}
                      {kimden && <div className="text-[10px] text-gray-400">{t.cek_kimden}: {kimden}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-center"><span className={`text-[10px] font-bold px-1.5 py-0.5 rounded-full ${c.type === 'Alınan' ? 'bg-green-100 text-green-600' : 'bg-orange-100 text-orange-600'}`}>{c.type}</span></td>
                    <td className="py-2.5 px-3 text-center">
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-600">{cekDurumEtiketi(t, c.type, c.status)}</span>
                      {ciro && <div className="mt-0.5 text-[10px] text-gray-400">{ciro}</div>}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="flex items-center justify-end gap-2">
                        <button onClick={duzenle} className="p-1.5 hover:bg-blue-50 rounded-lg transition-colors text-blue-500"><Eye size={13} /></button>
                        <button onClick={duzenle} className="p-1.5 hover:bg-gray-100 rounded-lg transition-colors text-gray-500"><Edit2 size={13} /></button>
                        <button onClick={() => deleteCheck(c.id)} className="p-1.5 hover:bg-red-50 rounded-lg transition-colors text-red-500"><Trash2 size={13} /></button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </motion.div>

      {/* CHECK MODAL */}
      <AnimatePresence>
        {showCheckModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={() => setShowCheckModal(false)} />
            <motion.div initial={{ opacity: 0, scale: 0.95 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.95 }} className="bg-white rounded-2xl shadow-2xl w-full max-w-md relative z-10 overflow-hidden">
              <div className="flex items-center justify-between p-5 border-b border-gray-100">
                <h3 className="font-semibold text-gray-800">{editingCheck ? t.cek_baslik_duzenle : t.cek_baslik_ekle}</h3>
                <button onClick={() => setShowCheckModal(false)} className="p-1.5 rounded-lg hover:bg-gray-100 transition-colors"><X size={16} /></button>
              </div>
              <div className="p-5 space-y-3 max-h-[70vh] overflow-y-auto">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">{t.checkNo}</label>
                    <input type="text" value={checkForm.checkNo} onChange={e => setCheckForm(prev => ({ ...prev, checkNo: e.target.value }))} placeholder="ÇEK-001" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                  </div>
                  <div>
                    <label htmlFor="cek-turu" className="block text-xs font-medium text-gray-600 mb-1">{t.checkType}</label>
                    <select id="cek-turu" value={checkForm.type} onChange={e => setCheckForm(prev => turDegistir(prev, e.target.value as CekTuru))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]">
                      {checkForm.type === '' && <option value="" disabled>—</option>}
                      <option value="Alınan">{t.received}</option>
                      <option value="Verilen">{t.given}</option>
                    </select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="cek-belge-turu" className="block text-xs font-medium text-gray-600 mb-1">{t.cek_belge_turu}</label>
                    <select id="cek-belge-turu" value={checkForm.belgeTuru} onChange={e => setCheckForm(prev => ({ ...prev, belgeTuru: e.target.value as BelgeTuru }))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]">
                      <option value="cek">{t.cek_belge_cek}</option>
                      <option value="senet">{t.cek_belge_senet}</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor="cek-durum" className="block text-xs font-medium text-gray-600 mb-1">{t.cek_durum}</label>
                    <select id="cek-durum" value={checkForm.status} onChange={e => setCheckForm(prev => ({ ...prev, status: e.target.value as CekDurumu }))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]">
                      {checkForm.status === '' && <option value="" disabled>—</option>}
                      {durumSecenekleri(checkForm.type).map(d => <option key={d} value={d}>{cekDurumEtiketi(t, checkForm.type, d)}</option>)}
                    </select>
                  </div>
                </div>
                {checkForm.status === 'Ciro Edildi' && (
                  <>
                    <div>
                      <label htmlFor="cek-ciro-edilen" className="block text-xs font-medium text-gray-600 mb-1">{t.cek_ciro_edilen}</label>
                      <CariSecici id="cek-ciro-edilen" ad={checkForm.ciroEdilen} kod={checkForm.ciroEdilenCariKod} cariler={cariler} dil={currentLanguage}
                        onSec={(ciroEdilen, ciroEdilenCariKod) => setCheckForm(prev => ({ ...prev, ciroEdilen, ciroEdilenCariKod }))}
                        kodsuzNotu={t.cek_cari_kodsuz} dahaFazlaMetni={t.cek_cari_daha_fazla} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                    </div>
                    <div>
                      <label htmlFor="cek-ciro-tarihi" className="block text-xs font-medium text-gray-600 mb-1">{t.cek_ciro_tarihi}</label>
                      <input id="cek-ciro-tarihi" type="date" value={checkForm.ciroTarihi} onChange={e => setCheckForm(prev => ({ ...prev, ciroTarihi: e.target.value }))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                    </div>
                  </>
                )}
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">{t.bank2}</label>
                  <input type="text" value={checkForm.bankName} onChange={e => setCheckForm(prev => ({ ...prev, bankName: e.target.value }))} placeholder="Ziraat Bankası" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-gray-600 mb-1">{t.amount2}</label>
                    <input type="number" value={checkForm.amount} onChange={e => setCheckForm(prev => ({ ...prev, amount: Number(e.target.value) }))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                  </div>
                  <div>
                    <label htmlFor="cek-vade" className="block text-xs font-medium text-gray-600 mb-1">{t.dueDate}</label>
                    <input id="cek-vade" type="date" value={checkForm.dueDate} onChange={e => setCheckForm(prev => ({ ...prev, dueDate: e.target.value }))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">{t.drawer}</label>
                  <input type="text" value={checkForm.drawer} onChange={e => setCheckForm(prev => ({ ...prev, drawer: e.target.value }))} placeholder="Lehtar / Borçlu adı" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                </div>
                <div>
                  <label htmlFor="cek-kimden" className="block text-xs font-medium text-gray-600 mb-1">{t.cek_kimden_alindi}</label>
                  <CariSecici id="cek-kimden" ad={checkForm.alinanKisi} kod={checkForm.alinanKisiCariKod} cariler={cariler} dil={currentLanguage}
                    onSec={(alinanKisi, alinanKisiCariKod) => setCheckForm(prev => ({ ...prev, alinanKisi, alinanKisiCariKod }))}
                    kodsuzNotu={t.cek_cari_kodsuz} dahaFazlaMetni={t.cek_cari_daha_fazla} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                </div>
                <div>
                  <label htmlFor="cek-not" className="block text-xs font-medium text-gray-600 mb-1">{t.cek_not}</label>
                  <textarea id="cek-not" rows={2} maxLength={500} value={checkForm.not} onChange={e => setCheckForm(prev => ({ ...prev, not: e.target.value }))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                </div>
              </div>
              <div className="flex justify-end gap-2 p-5 border-t border-gray-100">
                <button onClick={() => setShowCheckModal(false)} className="bg-gray-100 hover:bg-gray-200 rounded-full px-4 py-2 text-sm font-semibold transition-colors">{t.cancel}</button>
                <button onClick={saveCheck} className="apple-button-primary"><Save size={14} /> {t.save}</button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
