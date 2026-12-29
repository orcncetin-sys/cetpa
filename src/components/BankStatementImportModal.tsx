/**
 * BankStatementImportModal.tsx — banka hesap ekstresi (CSV) içe aktarma penceresi.
 *
 * Akış: hesap seç → CSV seç → önizleme → içe aktar. Dosyayı `utils/muhasebe/ekstreOku` okur (Tarih / işaretli Tutar / Bakiye
 * sütunları kendiliğinden bulunur); yazma sunucudadır (`services/bankaEkstreIstemcisi`: tek işlem, yinelenebilir).
 * Okunamayan ya da kuşkulu dosyada (hatalı satır, ters işaret, belirsiz sıra, birim uyuşmazlığı) yükleme KAPALIDIR.
 *
 * Kapanınca içerik SÖKÜLÜR: hesap, dosya, okuma ve sonuç bir sonraki açılışa taşınmaz.
 */
import { useState, useEffect, useRef, type ReactNode } from 'react';
import { motion } from 'motion/react';
import { X, Upload, Check, AlertCircle, Landmark } from 'lucide-react';
import { db } from '../firebase';
import { collection, getDocs } from '../lib/dbClient';
import { ekstreMetni, ekstreOku, metniKes, type EkstreHataNedeni, type EkstreOkuma } from '../utils/muhasebe/ekstreOku';
import { ekstreIceAktar } from '../services/bankaEkstreIstemcisi';
import { tutarMetni } from '../utils/muhasebe/ekstreHareket';
import { tarihYaz } from '../utils/zaman';
import { oc } from '../i18n/ortak';

interface CostCenter { id: string; kod: string; ad: string }

interface BankAccountLite { id: string; bankName: string; currency?: string }

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentLanguage: 'tr' | 'en';
  bankAccounts: BankAccountLite[];
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

/** Tek istekte en çok bu kadar hareket (sunucu şemasıyla aynı). */
const EN_COK_SATIR = 5000;

const NEDEN_EN: Record<EkstreHataNedeni, string> = {
  'tarih takvimde yok': 'date does not exist',
  'tutar okunamadı': 'amount could not be read',
  'bakiye okunamadı': 'balance could not be read',
  'tarih okunamadı': 'date could not be read',
  'tırnak işareti kapanmıyor': 'quotation mark is not closed',
};

export default function BankStatementImportModal({ isOpen, ...props }: Props) {
  return isOpen ? <EkstrePenceresi {...props} /> : null;
}

function EkstrePenceresi({ onClose, currentLanguage, bankAccounts, toast }: Omit<Props, 'isOpen'>) {
  const tr = currentLanguage === 'tr';
  const [accountId, setAccountId] = useState('');
  const [dosyaAdi, setDosyaAdi] = useState('');
  const [okuma, setOkuma] = useState<EkstreOkuma | null>(null);
  const [okunuyor, setOkunuyor] = useState(false);
  const [yukleniyor, setYukleniyor] = useState(false);
  const [sonuc, setSonuc] = useState<{ ok: boolean; metin: string } | null>(null);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [costCenterId, setCostCenterId] = useState('');
  /** Dosya okuması eşzamansız: yalnız SON seçilen dosyanın sonucu uygulanır. */
  const istek = useRef(0);

  useEffect(() => {
    getDocs(collection(db, 'maliyetMerkezleri'))
      .then(s => setCostCenters(s.docs.map(d => ({ id: d.id, ...(d.data() as { kod: string; ad: string }) }))))
      .catch(() => { /* maliyet merkezi opsiyonel */ });
    // Pencere kapandıktan sonra dönen okuma atılır.
    return () => { istek.current++; };
  }, []);

  const selectedAccount = bankAccounts.find(a => a.id === accountId);
  const selectedCostCenter = costCenters.find(c => c.id === costCenterId);
  const birim = selectedAccount?.currency || undefined;

  const handleFile = async (file: File | undefined) => {
    if (!file) return;
    const no = ++istek.current;
    setSonuc(null);
    setOkuma(null);
    setDosyaAdi(file.name);
    setOkunuyor(true);
    try {
      const okunan = ekstreOku(ekstreMetni(await file.arrayBuffer()));
      if (no !== istek.current) return;
      setOkuma(okunan);
    } catch {
      if (no !== istek.current) return;
      toast(tr ? 'CSV okunamadı.' : 'Could not read CSV.', 'error');
    }
    setOkunuyor(false);
  };

  const dosya = okuma && !okuma.taninmadi ? okuma : null;

  /** Yüklemeyi kapatan nedenler; her biri kendi iletisiyle. */
  const engeller: string[] = [];
  if (selectedAccount && !birim) {
    engeller.push(tr ? 'Banka hesabının para birimi yok; Banka & Kasa\'dan girin.' : 'This bank account has no currency; enter it under Bank & Cash.');
  }
  if (okuma?.taninmadi) {
    engeller.push(okuma.neden === 'sutun'
      ? (tr ? 'Bu dosyada Tarih, Tutar ve Bakiye sütunları bulunamadı.' : 'Date, Amount and Balance columns were not found in this file.')
      : (tr ? 'Borç ve alacağı ayrı sütunda veren ekstre desteklenmiyor; tutarı tek sütunda (eksi / artı) veren dökümü indirin.'
        : 'Statements with separate debit and credit columns are not supported; download one with a single signed amount column.'));
  }
  if (dosya) {
    if (dosya.isaretSupheli) engeller.push(tr ? 'Tutarların işareti bakiyeyle uyuşmuyor.' : 'Amount signs do not match the balance.');
    if (dosya.yonBelirsiz) {
      engeller.push(tr ? 'Gün içi sıra belirlenemiyor; ekstreyi birden çok günü kapsayacak biçimde indirin.'
        : 'The order within a day cannot be determined; download a statement that covers more than one day.');
    }
    if (birim && dosya.birimler.some(b => b !== birim)) {
      engeller.push(tr ? 'Dosyadaki para birimi hesapla uyuşmuyor.' : 'The currency in the file does not match the account.');
    }
    if (dosya.satirlar.length === 0) engeller.push(tr ? 'Dosyada yüklenecek hareket yok.' : 'There are no movements to load in this file.');
    if (dosya.satirlar.length > EN_COK_SATIR) {
      engeller.push(tr ? 'En çok 5.000 hareket yüklenir; ekstreyi döneme bölün.' : 'At most 5,000 movements can be loaded; split the statement by period.');
    }
  }

  const canImport = !!selectedAccount && !!dosya && engeller.length === 0 && dosya.hatalar.length === 0
    && !yukleniyor && !sonuc?.ok;

  const handleImport = async () => {
    if (!selectedAccount || !dosya || !canImport) return;
    setYukleniyor(true);
    setSonuc(null);
    const yanit = await ekstreIceAktar({
      accountId,
      dosyaAdi: metniKes(dosyaAdi, 200),
      costCenterId,
      costCenterName: selectedCostCenter ? metniKes(`${selectedCostCenter.kod} ${selectedCostCenter.ad}`, 200) : '',
      satirlar: dosya.satirlar,
    }, currentLanguage);
    const metin = !yanit.ok ? yanit.hata
      : tr ? `${yanit.eklenen} hareket eklendi, ${yanit.zatenVar} zaten vardı.`
        : `${yanit.eklenen} movements added, ${yanit.zatenVar} already existed.`;
    setSonuc({ ok: yanit.ok, metin });
    setYukleniyor(false);
    toast(metin, yanit.ok ? 'success' : 'error');
  };

  const kapat = () => { if (!yukleniyor) onClose(); };

  const uyari = (metin: ReactNode) => (
    <p className="text-[11px] text-amber-600 flex items-center gap-1"><AlertCircle className="w-3 h-3 shrink-0" />{metin}</p>
  );

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={kapat}>
      <motion.div initial={{ opacity: 0, scale: 0.97 }} animate={{ opacity: 1, scale: 1 }}
        className="apple-card w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between mb-5">
          <h3 className="text-lg font-bold flex items-center gap-2"><Landmark className="w-5 h-5 text-brand" />{tr ? 'Banka Ekstresi İçe Aktar' : 'Import Bank Statement'}</h3>
          <button onClick={kapat} disabled={yukleniyor} aria-label={oc(tr).kapat} className="p-1.5 rounded-full hover:bg-gray-100 text-gray-400 disabled:opacity-40"><X className="w-4 h-4" /></button>
        </div>

        <div className="space-y-4">
          {/* 1) Hesap */}
          <div>
            <label className="text-[11px] font-bold text-[#86868B] uppercase mb-1.5 block">{tr ? '1. Banka Hesabı' : '1. Bank Account'}</label>
            <select value={accountId} disabled={yukleniyor} onChange={e => { setAccountId(e.target.value); setSonuc(null); }} className="apple-input w-full">
              <option value="">{tr ? 'Hesap seçin…' : 'Select account…'}</option>
              {bankAccounts.map(a => <option key={a.id} value={a.id}>{a.bankName}{a.currency ? ` (${a.currency})` : ''}</option>)}
            </select>
            {bankAccounts.length === 0 && <p className="text-[11px] text-amber-600 mt-1">{tr ? 'Önce Muhasebe → Banka Hesapları bölümünden hesap ekleyin.' : 'Add a bank account first under Accounting → Bank Accounts.'}</p>}
          </div>

          {/* Maliyet merkezi (opsiyonel) — tüm import hareketlerine atanır */}
          {costCenters.length > 0 && (
            <div>
              <label className="text-[11px] font-bold text-[#86868B] uppercase mb-1.5 block">{tr ? 'Maliyet Merkezi (opsiyonel)' : 'Cost Center (optional)'}</label>
              <select value={costCenterId} onChange={e => setCostCenterId(e.target.value)} className="apple-input w-full">
                <option value="">{tr ? 'Yok / genel' : 'None / general'}</option>
                {costCenters.map(c => <option key={c.id} value={c.id}>{c.kod} — {c.ad}</option>)}
              </select>
            </div>
          )}

          {/* 2) CSV */}
          <div>
            <label className="text-[11px] font-bold text-[#86868B] uppercase mb-1.5 block">{tr ? '2. CSV Dosyası' : '2. CSV File'}</label>
            <label className="flex items-center justify-center gap-2 py-3 rounded-xl border-2 border-dashed border-gray-200 text-sm font-semibold text-gray-500 hover:border-brand hover:text-brand cursor-pointer transition-colors">
              <Upload className="w-4 h-4" />
              {okunuyor ? (tr ? 'Okunuyor…' : 'Reading…') : dosyaAdi || (tr ? 'CSV Seç (bankadan indirdiğiniz ekstre)' : 'Choose CSV (bank statement export)')}
              <input type="file" accept=".csv,text/csv" className="hidden" disabled={yukleniyor} onChange={e => { void handleFile(e.target.files?.[0]); e.target.value = ''; }} />
            </label>
          </div>

          {engeller.map(e => <div key={e}>{uyari(e)}</div>)}

          {/* Okunamayan satırlar: ilk on tanesi */}
          {dosya && dosya.hatalar.length > 0 && (
            <ul className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">
              {dosya.hatalar.slice(0, 10).map(h => (
                <li key={h.satirNo}>{tr ? `Satır ${h.satirNo}: ${h.neden}` : `Line ${h.satirNo}: ${NEDEN_EN[h.neden]}`}</li>
              ))}
              {dosya.hatalar.length > 10 && (
                <li>{tr ? `ve ${dosya.hatalar.length - 10} satır daha` : `and ${dosya.hatalar.length - 10} more lines`}</li>
              )}
            </ul>
          )}

          {/* 3) Önizleme */}
          {dosya && dosya.satirlar.length > 0 && (
            <div className="space-y-1">
              <label className="text-[11px] font-bold text-[#86868B] uppercase mb-1.5 block">{tr ? '3. Önizleme (ilk 5)' : '3. Preview (first 5)'}</label>
              <p className="text-xs font-bold">{dosya.satirlar.length} {tr ? 'hareket' : 'movements'} · {tarihYaz(dosya.ilkTarih)} – {tarihYaz(dosya.sonTarih)}</p>
              <p className="text-xs text-gray-500">{oc(tr).giris}: {tutarMetni(dosya.girisToplami, birim)} · {oc(tr).cikis}: {tutarMetni(dosya.cikisToplami, birim)}</p>
              {birim && <p className="text-xs text-gray-500">{tr ? `Bu dosya ${birim} hesabı olarak yüklenecek.` : `This file will be loaded as a ${birim} account.`}</p>}
              {dosya.sifirTutarli > 0 && uyari(tr ? `${dosya.sifirTutarli} sıfır tutarlı satır alınmadı` : `${dosya.sifirTutarli} zero-amount row(s) were not taken`)}
              {dosya.zincirKirigi > 0 && uyari(tr ? `Dosyada bakiye zinciri ${dosya.zincirKirigi} yerde kopuk: arada eksik hareket olabilir.`
                : `The balance chain is broken in ${dosya.zincirKirigi} place(s): movements may be missing in between.`)}
              <div className="border border-gray-100 rounded-xl overflow-hidden text-xs">
                <table className="w-full">
                  <thead className="bg-gray-50 text-gray-400"><tr>
                    <th className="px-2 py-1.5 text-left">{oc(tr).tarih}</th>
                    <th className="px-2 py-1.5 text-left">{oc(tr).aciklama}</th>
                    <th className="px-2 py-1.5 text-right">{oc(tr).tutar}</th>
                    <th className="px-2 py-1.5 text-right">{oc(tr).bakiye}</th>
                  </tr></thead>
                  <tbody className="divide-y divide-gray-50">
                    {dosya.satirlar.slice(0, 5).map((p, i) => (
                      <tr key={i}>
                        <td className="px-2 py-1.5 tabular-nums">{tarihYaz(p.tarih)}</td>
                        <td className="px-2 py-1.5 truncate max-w-[240px]">{p.aciklama}</td>
                        <td className={`px-2 py-1.5 text-right tabular-nums font-bold ${p.tutar > 0 ? 'text-emerald-600' : 'text-red-600'}`}>{tutarMetni(p.tutar, birim)}</td>
                        <td className="px-2 py-1.5 text-right tabular-nums">{tutarMetni(p.bakiye, birim)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {sonuc && (
            <div className={`border rounded-xl px-3 py-2 text-sm flex items-center gap-2 ${sonuc.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-red-50 border-red-200 text-red-700'}`}>
              {sonuc.ok ? <Check className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}{sonuc.metin}
            </div>
          )}

          <button onClick={() => void handleImport()} disabled={!canImport} className="apple-button-primary w-full py-3 flex items-center justify-center gap-2 disabled:opacity-40">
            {yukleniyor ? '…' : <><Check className="w-4 h-4" />{oc(tr).ice_aktar}</>}
          </button>
        </div>
      </motion.div>
    </div>
  );
}
