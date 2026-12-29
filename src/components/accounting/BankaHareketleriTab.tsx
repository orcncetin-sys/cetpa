/**
 * BankaHareketleriTab — «Banka Hareketleri»: `bankTransactions` satırları (ekstre, Mikro, elle), hesap başına ekstre kapsamı,
 * süzgeçler ve ekstre yüklemelerini geri alma.
 *
 * Kendi dinleyicisi YOKTUR: veri `AccountingModule`'den gelir. `veriAcik` = banka dinleyicileri açık (tam yetki), `hazir` = ikisinin
 * de ilk görüntüsü geldi; bunlar olmadan «hareket yok» ya da «silinmiş hesap» YAZILMAZ. Hesaplar `utils/muhasebe/ekstreHareket`te.
 */
import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Landmark, Settings, BookOpen, Save, Upload, ChevronRight } from 'lucide-react';
import type { AccountingT } from './shared';
import { oc } from '../../i18n/ortak';
import { ac } from '../../i18n/accounting';
import { confirmAction } from '../../lib/confirm';
import { ekstrePartisiGeriAl } from '../../services/bankaEkstreIstemcisi';
import { ekstreKapsami, hareketSirasi, isaretliTutar, tutarMetni, type EksikDonem } from '../../utils/muhasebe/ekstreHareket';
import { eslesir } from '../../utils/arama';
import { gunAnahtari, tarihYaz } from '../../utils/zaman';
import type { BankAccount, BankTransaction } from '../../types';

const SAYFA_BOYU = 50;
const GUN = /^\d{4}-\d{2}-\d{2}$/;
const GIRDI = 'bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]';

/** `YYYY-AA-GG` + n gün (yerel takvimde; gün anahtarı `utils/zaman`dan). */
const gunEkle = (tarih: string, n: number): string => {
  const [yil, ay, gun] = tarih.split('-').map(Number);
  return gunAnahtari(new Date(yil, ay - 1, gun + n)) ?? tarih;
};
/** Satırın para birimi; yoksa `undefined` ('TRY' VARSAYILMAZ). */
const birimi = (h: BankTransaction | undefined): string | undefined => h?.currency || undefined;

interface BankaHareketleriTabProps {
  t: AccountingT;
  currentLanguage: 'tr' | 'en';
  veriAcik: boolean;
  hazir: boolean;
  yukleyebilir: boolean;
  silebilir: boolean;
  bankAccounts: BankAccount[];
  bankTransactions: BankTransaction[];
  onEkstreYukle: () => void;
  toast: (msg: string, type?: 'success' | 'error' | 'info') => void;
  showErpConfig: boolean;
  setShowErpConfig: React.Dispatch<React.SetStateAction<boolean>>;
  mikroEnabled: boolean;
  setMikroEnabled: (v: boolean) => void;
  mikroAccessToken: string;
  setMikroAccessToken: (v: string) => void;
  mikroEndpoint: string;
  setMikroEndpoint: (v: string) => void;
  erpConfigSaving: 'mikro' | 'luca' | null;
  setErpConfigSaving: (v: 'mikro' | 'luca' | null) => void;
  saveMikroConfig: () => Promise<void>;
  lucaEnabled: boolean;
  setLucaEnabled: (v: boolean) => void;
  lucaApiKey: string;
  setLucaApiKey: (v: string) => void;
  lucaCompanyId: string;
  setLucaCompanyId: (v: string) => void;
  lucaBaseUrl: string;
  setLucaBaseUrl: (v: string) => void;
  saveLucaConfig: () => Promise<void>;
}

export default function BankaHareketleriTab({
  t, currentLanguage, veriAcik, hazir, yukleyebilir, silebilir, bankAccounts, bankTransactions, onEkstreYukle, toast,
  showErpConfig, setShowErpConfig,
  mikroEnabled, setMikroEnabled, mikroAccessToken, setMikroAccessToken, mikroEndpoint, setMikroEndpoint,
  erpConfigSaving, setErpConfigSaving, saveMikroConfig,
  lucaEnabled, setLucaEnabled, lucaApiKey, setLucaApiKey, lucaCompanyId, setLucaCompanyId, lucaBaseUrl, setLucaBaseUrl, saveLucaConfig,
}: BankaHareketleriTabProps) {
  const [hesapSecimi, setHesapSecimi] = useState('');
  const [baslangic, setBaslangic] = useState('');
  const [bitis, setBitis] = useState('');
  const [arama, setArama] = useState('');
  const [sayfa, setSayfa] = useState(0);
  const [yuklemelerAcik, setYuklemelerAcik] = useState(false);

  /** Hesap adı: önce hesap listesi; hesap yoksa satırdaki ad + «(silinmiş hesap)». */
  const hesapAdi = useMemo(() => {
    const adlar = new Map(bankAccounts.map(a => [a.id, a.bankName]));
    return (h: BankTransaction): string => {
      if (adlar.has(h.accountId)) return adlar.get(h.accountId) || h.accountName || '—';
      return h.accountName ? `${h.accountName} (${t.silinmis_hesap})` : '—';
    };
  }, [bankAccounts, t]);

  /** Hareketi olan hesaplar, ada göre sıralı; her birinin ekstre kapsamı. */
  const hesaplar = useMemo(() => {
    const kume = new Map<string, BankTransaction[]>();
    for (const h of bankTransactions) {
      const liste = kume.get(h.accountId);
      if (liste) liste.push(h);
      else kume.set(h.accountId, [h]);
    }
    return [...kume].map(([id, liste]) => ({
      id,
      ad: hesapAdi(liste[0]),
      birim: birimi(liste.find(h => h.source === 'import') ?? liste[0]),
      kapsam: ekstreKapsami(liste),
    })).sort((a, b) => a.ad.localeCompare(b.ad, 'tr'));
  }, [bankTransactions, hesapAdi]);

  /** Seçili hesabın satırları gitmişse (yükleme geri alınmış) süzgeç «Tümü»dür. */
  const etkinHesap = hesaplar.some(h => h.id === hesapSecimi) ? hesapSecimi : '';

  const suzulen = useMemo(() => {
    return bankTransactions.filter(h => {
      if (etkinHesap && h.accountId !== etkinHesap) return false;
      const gun = typeof h.date === 'string' ? h.date.slice(0, 10) : '';
      if ((baslangic && (!gun || gun < baslangic)) || (bitis && (!gun || gun > bitis))) return false;
      return eslesir(arama, h.description, hesapAdi(h), h.reference);
    }).sort(hareketSirasi);
  }, [bankTransactions, etkinHesap, baslangic, bitis, arama, hesapAdi]);

  /** Ekstre yüklemeleri (parti başına); girdi sırası korunur. */
  const yuklemeler = useMemo(() => {
    const kume = new Map<string, BankTransaction[]>();
    for (const h of bankTransactions) {
      if (!h.importBatch) continue;
      const liste = kume.get(h.importBatch);
      if (liste) liste.push(h);
      else kume.set(h.importBatch, [h]);
    }
    return [...kume].map(([parti, liste]) => {
      const gunler = liste.map(h => h.date).filter(Boolean).sort();
      return { parti, dosya: liste[0].importFile || '—', hesap: hesapAdi(liste[0]), adet: liste.length, ilk: gunler[0], son: gunler.at(-1) };
    });
  }, [bankTransactions, hesapAdi]);

  const sonSayfa = Math.max(0, Math.ceil(suzulen.length / SAYFA_BOYU) - 1);
  const gecerliSayfa = Math.min(sayfa, sonSayfa);
  const ilkSira = gecerliSayfa * SAYFA_BOYU;
  const sayfadakiler = suzulen.slice(ilkSira, ilkSira + SAYFA_BOYU);

  /** Süzgeç değişince sayfa başa döner. */
  const suz = (ayarla: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    ayarla(e.target.value);
    setSayfa(0);
  };

  const eksikMetni = ({ onceki, sonraki }: EksikDonem): string =>
    GUN.test(onceki) && GUN.test(sonraki) && gunEkle(onceki, 1) < sonraki
      ? t.ekstre_yok_araligi(tarihYaz(gunEkle(onceki, 1)), tarihYaz(gunEkle(sonraki, -1)))
      : t.eksik_hareket_var(tarihYaz(onceki), tarihYaz(sonraki));

  const geriAl = async (parti: string, dosya: string, adet: number) => {
    const onay = await confirmAction({
      title: t.yuklemeyi_geri_al,
      message: t.yukleme_geri_al_onayi(dosya, adet),
      confirmLabel: t.geri_al,
      variant: 'danger',
    });
    if (!onay) return;
    const yanit = await ekstrePartisiGeriAl(parti, currentLanguage);
    if (yanit.ok) toast(t.hareket_silindi(yanit.silinen), 'success');
    else toast(yanit.hata, 'error');
  };

  const yukleDugmesi = yukleyebilir && (
    <button onClick={onEkstreYukle} className="apple-button-primary">
      <Upload className="w-4 h-4" />
      {t.ekstre_yukle}
    </button>
  );
  const durum = (metin: string) => <p className="py-16 text-center text-sm font-medium text-gray-400">{metin}</p>;

  return (
    <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
      <div className="apple-card p-4 sm:p-6 bg-white">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <h3 className="text-xl font-bold text-[#1D1D1F] flex items-center gap-2">
              <Landmark className="text-brand w-5 h-5" />
              {ac(currentLanguage).banka_hesap_hareketleri}
            </h3>
            <p className="text-xs text-gray-500 mt-1">{t.banka_ekstre_alt_baslik}</p>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={() => setShowErpConfig(v => !v)}
              className="apple-button-secondary"
              title={ac(currentLanguage).baglanti_ayarlari}
            >
              <Settings className="w-4 h-4" />
              {ac(currentLanguage).baglanti_ayarlari_2}
            </button>
            {yukleDugmesi}
          </div>
        </div>

        {/* ── ERP Bağlantı Ayarları (Mikro / Luca kimlik bilgileri) ── */}
        {showErpConfig && (
          <div className="mb-6 grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Mikro */}
            <div className="border border-gray-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-gray-800 text-sm flex items-center gap-2"><Landmark className="w-4 h-4 text-brand" /> Mikro ERP</h4>
                <label className="flex items-center gap-2 text-xs font-medium text-gray-600">
                  <input type="checkbox" checked={mikroEnabled} onChange={e => setMikroEnabled(e.target.checked)} className="accent-[#ff4000]" />
                  {ac(currentLanguage).aktif}
                </label>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Access Token</label>
                <input type="password" value={mikroAccessToken} onChange={e => setMikroAccessToken(e.target.value)} placeholder="••••••••" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">Endpoint</label>
                <input type="text" value={mikroEndpoint} onChange={e => setMikroEndpoint(e.target.value)} placeholder="https://jumpbulutapigw.mikro.com.tr/..." className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000] font-mono text-[11px]" />
              </div>
              <button onClick={async () => { setErpConfigSaving('mikro'); try { await saveMikroConfig(); } finally { setErpConfigSaving(null); } }} disabled={erpConfigSaving !== null} className="apple-button-primary w-full justify-center disabled:opacity-50">
                <Save size={14} /> {erpConfigSaving === 'mikro' ? (oc(currentLanguage).kaydediliyor_2) : (ac(currentLanguage).mikro_ayarlarini_kaydet)}
              </button>
              {mikroEnabled && <p className="text-[10px] text-amber-600">{ac(currentLanguage).mikro_aktif_edilince_luca_otomatik_kapanir_karsi}</p>}
            </div>
            {/* Luca */}
            <div className="border border-gray-200 rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h4 className="font-semibold text-gray-800 text-sm flex items-center gap-2"><BookOpen className="w-4 h-4 text-indigo-500" /> Luca</h4>
                <label className="flex items-center gap-2 text-xs font-medium text-gray-600">
                  <input type="checkbox" checked={lucaEnabled} onChange={e => setLucaEnabled(e.target.checked)} className="accent-[#ff4000]" />
                  {ac(currentLanguage).aktif}
                </label>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-600 mb-1">API Key</label>
                <input type="password" value={lucaApiKey} onChange={e => setLucaApiKey(e.target.value)} placeholder="••••••••" className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Company ID</label>
                  <input type="text" value={lucaCompanyId} onChange={e => setLucaCompanyId(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000]" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-600 mb-1">Base URL</label>
                  <input type="text" value={lucaBaseUrl} onChange={e => setLucaBaseUrl(e.target.value)} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-sm outline-none focus:border-[#ff4000] font-mono text-[11px]" />
                </div>
              </div>
              <button onClick={async () => { setErpConfigSaving('luca'); try { await saveLucaConfig(); } finally { setErpConfigSaving(null); } }} disabled={erpConfigSaving !== null} className="apple-button-primary w-full justify-center disabled:opacity-50">
                <Save size={14} /> {erpConfigSaving === 'luca' ? (oc(currentLanguage).kaydediliyor_2) : (ac(currentLanguage).luca_ayarlarini_kaydet)}
              </button>
              {lucaEnabled && <p className="text-[10px] text-amber-600">{ac(currentLanguage).luca_aktif_edilince_mikro_otomatik_kapanir}</p>}
            </div>
          </div>
        )}

        {!veriAcik ? durum(t.banka_tam_yetki_gerekir)
          : !hazir ? durum(t.hareketler_yukleniyor)
          : bankTransactions.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <Landmark className="w-12 h-12 mx-auto mb-3 opacity-20" />
              <p className="text-sm font-medium mb-3">{t.ekstre_hareket_yok}</p>
              {yukleDugmesi}
            </div>
          ) : (
            <div className="space-y-4">
              {/* ── Hesap başına ekstre kapsamı ── */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {hesaplar.filter(h => h.kapsam.adet > 0).map(({ id, ad, birim, kapsam }) => (
                  <div key={id} data-kapsam className="border border-gray-200 rounded-xl p-4 space-y-1">
                    <h4 className="font-semibold text-gray-800 text-sm">{ad}</h4>
                    <p className="text-xs text-gray-500">
                      {t.ekstre_hareketi_sayisi(kapsam.adet)} · {tarihYaz(kapsam.ilkTarih)} – {tarihYaz(kapsam.sonTarih)}
                    </p>
                    <p className="text-sm font-bold text-[#1D1D1F]">{t.son_bakiye}: {tutarMetni(kapsam.sonBakiye, birim)}</p>
                    {kapsam.eksikDonemler.map(d => <p key={d.sonraki} className="text-[11px] text-amber-600">{eksikMetni(d)}</p>)}
                  </div>
                ))}
              </div>

              {/* ── Süzgeçler ── */}
              <div className="flex flex-col sm:flex-row sm:items-end gap-2">
                <select aria-label={oc(currentLanguage).hesap} value={etkinHesap} onChange={suz(setHesapSecimi)} className={GIRDI}>
                  <option value="">{oc(currentLanguage).tumu}</option>
                  {hesaplar.map(h => <option key={h.id} value={h.id}>{h.ad}</option>)}
                </select>
                <label className="text-xs font-medium text-gray-600">
                  {oc(currentLanguage).baslangic}
                  <input type="date" value={baslangic} onChange={suz(setBaslangic)} className={`${GIRDI} block`} />
                </label>
                <label className="text-xs font-medium text-gray-600">
                  {oc(currentLanguage).bitis}
                  <input type="date" value={bitis} onChange={suz(setBitis)} className={`${GIRDI} block`} />
                </label>
                <input type="text" value={arama} onChange={suz(setArama)} placeholder={t.hareket_ara} className={`${GIRDI} flex-1`} />
              </div>

              {suzulen.length === 0 ? durum(t.suzgecle_hareket_yok) : (
                <>
                  <div className="overflow-x-auto -mx-4 sm:mx-0">
                    <table className="apple-table" data-tablo="hareketler">
                      <thead>
                        <tr className="border-b border-gray-100 bg-gray-50/60 sticky top-0">
                          <th className="px-4 py-3 text-left">{oc(currentLanguage).tarih}</th>
                          <th className="px-4 py-3 text-left">{oc(currentLanguage).banka}</th>
                          <th className="px-4 py-3 text-left">{oc(currentLanguage).aciklama}</th>
                          <th className="px-4 py-3 text-right">{oc(currentLanguage).borc}</th>
                          <th className="px-4 py-3 text-right">{oc(currentLanguage).alacak}</th>
                          <th className="px-4 py-3 text-right">{oc(currentLanguage).bakiye}</th>
                          <th className="px-4 py-3 text-center">{t.kaynak}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sayfadakiler.map(h => {
                          const tutar = isaretliTutar(h);
                          return (
                            <tr key={h.id} className="border-b border-gray-50 hover:bg-gray-50/80 transition-all group">
                              <td className="px-4 py-3 text-gray-600 font-mono text-xs">
                                {tarihYaz(h.date)}
                                {h.time && <div className="text-[10px] text-gray-400">{h.time}</div>}
                              </td>
                              <td className="px-4 py-3">
                                <div className="font-semibold text-[#1D1D1F] text-xs uppercase">{hesapAdi(h)}</div>
                              </td>
                              <td className="px-4 py-3 text-gray-600 text-xs">{h.description || '—'}</td>
                              <td className="px-4 py-3 text-right font-medium text-red-600">
                                {tutar !== null && tutar < 0 ? tutarMetni(-tutar, birimi(h)) : '—'}
                              </td>
                              <td className="px-4 py-3 text-right font-medium text-green-600">
                                {tutar !== null && tutar > 0 ? tutarMetni(tutar, birimi(h)) : '—'}
                              </td>
                              <td className="px-4 py-3 text-right font-medium text-gray-700">{tutarMetni(h.balance, birimi(h))}</td>
                              <td className="px-4 py-3 text-center">
                                <span className="bg-gray-100 text-gray-500 text-[10px] font-bold px-2 py-0.5 rounded-full">
                                  {h.source === 'import' ? t.kaynak_ekstre : h.source === 'mikro' ? 'Mikro' : t.kaynak_elle}
                                </span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="flex items-center justify-end gap-3 text-xs text-gray-500">
                    <span>{`${ilkSira + 1}–${ilkSira + sayfadakiler.length} / ${suzulen.length}`}</span>
                    <button onClick={() => setSayfa(gecerliSayfa - 1)} disabled={gecerliSayfa === 0} className="apple-button-secondary disabled:opacity-40">{t.onceki_sayfa}</button>
                    <button onClick={() => setSayfa(gecerliSayfa + 1)} disabled={gecerliSayfa >= sonSayfa} className="apple-button-secondary disabled:opacity-40">{t.sonraki_sayfa}</button>
                  </div>
                </>
              )}

              {/* ── Yüklemeler (geri alma) ── */}
              {yuklemeler.length > 0 && (
                <div className="border border-gray-200 rounded-xl">
                  <button onClick={() => setYuklemelerAcik(v => !v)} aria-expanded={yuklemelerAcik} className="w-full flex items-center gap-2 px-4 py-3 text-sm font-semibold text-gray-800">
                    <ChevronRight className={`w-4 h-4 transition-transform ${yuklemelerAcik ? 'rotate-90' : ''}`} />
                    {t.yuklemeler} ({yuklemeler.length})
                  </button>
                  {yuklemelerAcik && (
                    <ul className="divide-y divide-gray-100 border-t border-gray-100">
                      {yuklemeler.map(y => (
                        <li key={y.parti} data-parti className="flex items-center justify-between gap-3 px-4 py-3 text-xs text-gray-600">
                          <span>
                            <span className="font-semibold text-gray-800">{y.dosya}</span> · {y.hesap} · {t.hareket_sayisi(y.adet)} · {tarihYaz(y.ilk)} – {tarihYaz(y.son)}
                          </span>
                          {silebilir && (
                            <button onClick={() => void geriAl(y.parti, y.dosya, y.adet)} className="text-red-600 font-bold hover:underline shrink-0">{t.geri_al}</button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
      </div>
    </motion.div>
  );
}
