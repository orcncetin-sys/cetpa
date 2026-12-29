/**
 * BankaHareketleriTab.test.tsx — «Banka Hareketleri» sekmesi GERÇEKTEN çizilir (şartname «Banka hareketleri ekstreden» BE8).
 * Sahte olanlar yalnız onay penceresi ve sunucu istemcisi. Veri uydurmadır. Modüle bağlanışı
 * `AccountingModule.bankaHareketleri.test.tsx` ölçer.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import BankaHareketleriTab from './BankaHareketleriTab';
import { ac } from '../../i18n/accounting';
import { confirmAction } from '../../lib/confirm';
import { ekstrePartisiGeriAl } from '../../services/bankaEkstreIstemcisi';
import type { BankAccount, BankTransaction } from '../../types';

vi.mock('../../lib/confirm', () => ({ confirmAction: vi.fn() }));
vi.mock('../../services/bankaEkstreIstemcisi', () => ({ ekstrePartisiGeriAl: vi.fn() }));

const hesap = (id: string, bankName: string): BankAccount => ({
  id, bankName, branch: '', accountHolder: '', accountNumber: '', iban: '', currency: 'TRY', balance: 0, accountType: 'Vadesiz',
});
const HESAPLAR = [hesap('a', 'Örnek Banka'), hesap('b', 'İkinci Örnek Banka')];

let no = 0;
const hareket = (ek: Record<string, unknown> = {}): BankTransaction => ({
  id: `h${++no}`, accountId: 'a', accountName: 'Örnek Banka', date: '2026-03-02', description: 'Uydurma açıklama',
  amount: 100, type: 'credit', balance: 1100, currency: 'TRY', reference: '', source: 'import', ...ek,
} as BankTransaction);

interface Secenek {
  dil?: 'tr' | 'en'; veriAcik?: boolean; hazir?: boolean; yukleyebilir?: boolean; silebilir?: boolean;
  hesaplar?: BankAccount[]; hareketler?: BankTransaction[]; toast?: (m: string, t?: string) => void; onEkstreYukle?: () => void;
}
function oge(s: Secenek) {
  const bos = vi.fn();
  const bosKayit = vi.fn(() => Promise.resolve());
  const dil = s.dil ?? 'tr';
  return (
    <BankaHareketleriTab
      t={ac(dil)} currentLanguage={dil}
      veriAcik={s.veriAcik ?? true} hazir={s.hazir ?? true} yukleyebilir={s.yukleyebilir ?? true} silebilir={s.silebilir ?? true}
      bankAccounts={s.hesaplar ?? HESAPLAR} bankTransactions={s.hareketler ?? []}
      onEkstreYukle={s.onEkstreYukle ?? bos} toast={s.toast ?? bos}
      showErpConfig={false} setShowErpConfig={bos}
      mikroEnabled={false} setMikroEnabled={bos} mikroAccessToken="" setMikroAccessToken={bos}
      mikroEndpoint="" setMikroEndpoint={bos} erpConfigSaving={null} setErpConfigSaving={bos} saveMikroConfig={bosKayit}
      lucaEnabled={false} setLucaEnabled={bos} lucaApiKey="" setLucaApiKey={bos} lucaCompanyId="" setLucaCompanyId={bos}
      lucaBaseUrl="" setLucaBaseUrl={bos} saveLucaConfig={bosKayit}
    />
  );
}
const ciz = (s: Secenek = {}) => render(oge(s));

const metin = () => document.body.textContent ?? '';
/** Hareket tablosunun gövde satırları (hücre metinleri). */
const satirlar = () => Array.from(document.querySelectorAll('table[data-tablo="hareketler"] tbody tr'))
  .map(tr => Array.from(tr.querySelectorAll('td')).map(td => td.textContent ?? ''));
/** Sütunlar: Tarih, Banka, Açıklama, Borç, Alacak, Bakiye, Kaynak. */
const sutun = (i: number) => satirlar().map(s => s[i]);
const kartlar = () => Array.from(document.querySelectorAll('[data-kapsam]')).map(k => k.textContent ?? '');
const dugme = (ad: string | RegExp) => screen.queryByRole('button', { name: ad });
const ara = (q: string) => fireEvent.change(screen.getByPlaceholderText(ac('tr').hareket_ara), { target: { value: q } });

beforeEach(() => {
  no = 0;
  vi.mocked(confirmAction).mockReset();
  vi.mocked(ekstrePartisiGeriAl).mockReset();
});

describe('Durumlar', () => {
  it('veriAcik yanlışken yalnız yetki notu: tablo, «Henüz hareket yok» ve yükleme düğmeleri yok', () => {
    ciz({ veriAcik: false, yukleyebilir: false, silebilir: false, hareketler: [hareket({ importBatch: 'p1' })] });
    expect(screen.getByText('Banka hareketlerini görmek için Muhasebe\'de tam yetki gerekir.')).toBeInTheDocument();
    expect(document.querySelector('table')).toBeNull();
    expect(kartlar()).toEqual([]);
    expect(metin()).not.toContain('Henüz hareket yok');
    expect(metin()).not.toContain('Yüklemeler');
    expect(dugme('Ekstre Yükle')).toBeNull();
    expect(dugme('Geri al')).toBeNull();
  });

  it('veriAcik yanlışken veri gelmiş olsa bile çizilmez (hazir yanlışken de yetki notu)', () => {
    ciz({ veriAcik: false, hazir: false });
    expect(metin()).toContain('tam yetki gerekir');
    expect(metin()).not.toContain('Hareketler yükleniyor');
  });

  it('hazir yanlışken yükleniyor metni; tablo, kart ve «Henüz hareket yok» yok', () => {
    ciz({ hazir: false, hareketler: [hareket()], hesaplar: [] });
    expect(screen.getByText('Hareketler yükleniyor… Uzun sürerse sayfayı yenileyin.')).toBeInTheDocument();
    expect(document.querySelector('table')).toBeNull();
    expect(metin()).not.toContain('Henüz hareket yok');
    expect(metin()).not.toContain('silinmiş hesap');
  });

  it('hazır ve boş: çağrı metni ve «Ekstre Yükle»; «Mikro\'dan Çek» yok', () => {
    const onEkstreYukle = vi.fn();
    ciz({ onEkstreYukle });
    expect(screen.getByText('Henüz hareket yok. Bankadan indirdiğiniz ekstreyi yükleyin.')).toBeInTheDocument();
    expect(document.querySelector('table')).toBeNull();
    const dugmeler = screen.getAllByRole('button', { name: 'Ekstre Yükle' });
    dugmeler.forEach(d => fireEvent.click(d));
    expect(onEkstreYukle).toHaveBeenCalledTimes(dugmeler.length);
    expect(metin()).not.toContain('Mikro\'dan Çek');
    expect(metin()).not.toContain('Senkronizasyon başlat');
  });

  it('«Ekstre Yükle» yalnız yukleyebilir iken (boş ve dolu durumda)', () => {
    const { unmount } = ciz({ yukleyebilir: false });
    expect(dugme('Ekstre Yükle')).toBeNull();
    unmount();
    ciz({ yukleyebilir: false, hareketler: [hareket()] });
    expect(dugme('Ekstre Yükle')).toBeNull();
    expect(satirlar()).toHaveLength(1);
  });

  it('alt başlık ekstreyi anlatır; Bağlantı Ayarları kalır', () => {
    ciz();
    expect(screen.getByText('Banka ekstrelerinden yüklenen hareketler. Mikro banka entegrasyonu kurulunca hareketler oradan gelecek.')).toBeInTheDocument();
    expect(dugme(/Bağlantı Ayarları|Ayarlar/)).not.toBeNull();
  });
});

describe('Tablo', () => {
  it('mutlak yazılmış Mikro borç satırı ile işaretli ekstre borç satırı aynı görünür', () => {
    ciz({ hareketler: [
      hareket({ source: 'mikro', type: 'debit', amount: 250, balance: 900 }),
      hareket({ source: 'import', type: 'debit', amount: -250, balance: 900 }),
    ] });
    expect(sutun(3)).toEqual(['₺250,00', '₺250,00']);
    expect(sutun(4)).toEqual(['—', '—']);
    expect(sutun(5)).toEqual(['₺900,00', '₺900,00']);
  });

  it('alacak Alacak sütununda; tutar ya da tür bilinmiyorsa ikisi de «—»', () => {
    ciz({ hareketler: [hareket({ date: '2026-03-03' }), hareket({ type: undefined, amount: 5 })] });
    expect(satirlar()[0].slice(3, 5)).toEqual(['—', '₺100,00']);
    expect(satirlar()[1].slice(3, 5)).toEqual(['—', '—']);
  });

  it('USD satırı dolar simgesiyle; birimsiz satır birimsiz sayıyla (TRY varsayılmaz)', () => {
    ciz({ hareketler: [hareket({ date: '2026-03-03', currency: 'USD' }), hareket({ currency: undefined })] });
    expect(satirlar()[0][4]).toBe('$100.00');
    expect(satirlar()[1][4]).toBe('100,00');
    expect(satirlar()[1][5]).toBe('1.100,00');
  });

  it('eksik alanlı satır ekranı düşürmez; hücreler «—»', () => {
    ciz({ hareketler: [hareket({ date: undefined, description: undefined, reference: undefined, balance: undefined, accountId: 'yok', accountName: undefined })] });
    expect(satirlar()).toEqual([['—', '—', '—', '—', '₺100,00', '—', 'Ekstre']]);
  });

  it('saat tarihin altında; sıra tarih azalan, aynı günde daySeq azalan', () => {
    ciz({ hareketler: [
      hareket({ date: '2026-03-01', description: 'eski' }),
      hareket({ date: '2026-03-05', daySeq: 0, description: 'ilk', time: '09:15' }),
      hareket({ date: '2026-03-05', daySeq: 1, description: 'sonraki' }),
    ] });
    expect(sutun(2)).toEqual(['sonraki', 'ilk', 'eski']);
    expect(sutun(0)).toEqual(['05.03.2026', '05.03.202609:15', '01.03.2026']);
  });

  it('kaynak sütunu: Ekstre / Mikro / Elle', () => {
    ciz({ hareketler: [hareket({ source: 'import' }), hareket({ source: 'mikro' }), hareket({ source: 'manual' })] });
    expect(sutun(6)).toEqual(['Ekstre', 'Mikro', 'Elle']);
  });

  it('İngilizce arayüzde tarih GG.AA.YYYY, kaynak adları İngilizce', () => {
    ciz({ dil: 'en', hareketler: [hareket({ date: '2026-03-12' }), hareket({ date: '2026-03-11', source: 'manual' })] });
    expect(sutun(0)).toEqual(['12.03.2026', '11.03.2026']);
    expect(sutun(6)).toEqual(['Statement', 'Manual']);
    expect(metin()).toContain('Upload statement');
  });

  it('hesap adı hesap listesinden; hesap yoksa satırdaki ad + «(silinmiş hesap)»', () => {
    ciz({ hareketler: [hareket({ date: '2026-03-03', accountName: 'Eski Ad' }), hareket({ accountId: 'z', accountName: 'Kapanan Örnek' })] });
    expect(sutun(1)).toEqual(['Örnek Banka', 'Kapanan Örnek (silinmiş hesap)']);
  });
});

describe('Kapsam kartları', () => {
  it('hesap adı, ekstre hareketi sayısı, ilk / son tarih ve son bakiye', () => {
    ciz({ hareketler: [
      hareket({ date: '2026-03-02', amount: 100, balance: 1100 }),
      hareket({ date: '2026-03-04', amount: 50, balance: 1150 }),
    ] });
    expect(kartlar()).toHaveLength(1);
    expect(kartlar()[0]).toContain('Örnek Banka');
    expect(kartlar()[0]).toContain('2 ekstre hareketi');
    expect(kartlar()[0]).toContain('02.03.2026 – 04.03.2026');
    expect(kartlar()[0]).toContain('₺1.150,00');
    expect(kartlar()[0]).not.toContain('ekstre yok');
    expect(kartlar()[0]).not.toContain('eksik hareket');
  });

  it('bir günden uzun eksik dönem: aradaki günlerin aralığı', () => {
    ciz({ hareketler: [
      hareket({ date: '2026-02-27', amount: 100, balance: 1100 }),
      hareket({ date: '2026-03-05', amount: 50, balance: 9000 }),
    ] });
    expect(kartlar()[0]).toContain('28.02.2026 – 04.03.2026 arası ekstre yok');
  });

  it('ardışık günlerde kopukluk: «arasında eksik hareket var»', () => {
    ciz({ hareketler: [
      hareket({ date: '2026-03-02', amount: 100, balance: 1100 }),
      hareket({ date: '2026-03-03', amount: 50, balance: 9000 }),
    ] });
    expect(kartlar()[0]).toContain('02.03.2026 ile 03.03.2026 arasında eksik hareket var');
  });

  it('son bakiye bilinmiyorsa «—»', () => {
    ciz({ hareketler: [hareket({ type: undefined })] });
    expect(kartlar()[0]).toContain('Son bakiye: —');
  });
});

describe('Kapsam kartı ve birim', () => {
  it('yalnız Mikro / elle satırı olan hesabın kartı yok; satırları tabloda ve hesap süzgecinde kalır', () => {
    ciz({ hareketler: [
      hareket({ date: '2026-03-03' }),
      hareket({ accountId: 'b', accountName: 'İkinci Örnek Banka', source: 'mikro', description: 'mikro satırı' }),
      hareket({ accountId: 'b', accountName: 'İkinci Örnek Banka', source: 'manual', description: 'elle satır' }),
    ] });
    expect(kartlar()).toHaveLength(1);
    expect(kartlar()[0]).toContain('Örnek Banka');
    expect(kartlar()[0]).not.toContain('İkinci');
    expect(satirlar()).toHaveLength(3);
    expect(within(screen.getByRole('combobox')).getAllByRole('option').map(o => o.textContent))
      .toEqual(['Tümü', 'İkinci Örnek Banka', 'Örnek Banka']);
  });

  it('ilk satırı elle ve birimsiz olan hesabın kartı birimi ekstre satırından alır', () => {
    ciz({ hareketler: [
      hareket({ source: 'manual', currency: undefined, balance: undefined }),
      hareket({ currency: 'USD', balance: 500 }),
    ] });
    expect(kartlar()[0]).toContain('Son bakiye: $500.00');
  });

  it('arada TAM BİR gün eksikken aralık biçimi', () => {
    ciz({ hareketler: [
      hareket({ date: '2026-03-02', amount: 100, balance: 1100 }),
      hareket({ date: '2026-03-04', amount: 50, balance: 9000 }),
    ] });
    expect(kartlar()[0]).toContain('03.03.2026 – 03.03.2026 arası ekstre yok');
  });
});

describe('Süzgeçler ve sayfalama', () => {
  const VERI = () => [
    hareket({ date: '2026-03-01', description: 'IŞIK faturası' }),
    hareket({ date: '2026-03-10', description: 'İpek ödemesi', reference: 'DKN-77' }),
    hareket({ date: '2026-03-20', description: 'kira', accountId: 'b', accountName: 'İkinci Örnek Banka' }),
  ];

  it('hesap süzgeci: Tümü + hareketi olan hesaplar', () => {
    ciz({ hareketler: VERI(), hesaplar: [...HESAPLAR, hesap('c', 'Boş Örnek')] });
    const secim = screen.getByRole('combobox');
    expect(within(secim).getAllByRole('option').map(o => o.textContent)).toEqual(['Tümü', 'İkinci Örnek Banka', 'Örnek Banka']);
    fireEvent.change(secim, { target: { value: 'b' } });
    expect(sutun(2)).toEqual(['kira']);
  });

  it('tarih aralığı iki uçta kapsayıcıdır', () => {
    ciz({ hareketler: VERI() });
    fireEvent.change(screen.getByLabelText('Başlangıç'), { target: { value: '2026-03-10' } });
    expect(sutun(2)).toEqual(['kira', 'İpek ödemesi']);
    fireEvent.change(screen.getByLabelText('Bitiş'), { target: { value: '2026-03-10' } });
    expect(sutun(2)).toEqual(['İpek ödemesi']);
  });

  it('arama Türkçe küçültür (İ / ı); açıklama, hesap adı ve referansta arar', () => {
    ciz({ hareketler: VERI() });
    ara('ışık');
    expect(sutun(2)).toEqual(['IŞIK faturası']);
    ara('ipek');
    expect(sutun(2)).toEqual(['İpek ödemesi']);
    ara('dkn-77');
    expect(sutun(2)).toEqual(['İpek ödemesi']);
    ara('İKİNCİ');
    expect(sutun(2)).toEqual(['kira']);
    ara('yok böyle bir şey');
    expect(metin()).toContain('Bu süzgeçle hareket yok.');
    expect(metin()).not.toContain('Henüz hareket yok');
  });

  it('ASCII büyük harfli banka açıklaması «virman» ve «inşaat» aramasında bulunur', () => {
    ciz({ hareketler: [hareket({ description: 'VIRMAN ORNEK INSAAT' }), hareket({ description: 'kira' })] });
    for (const q of ['virman', 'inşaat']) {
      ara(q);
      expect(sutun(2), q).toEqual(['VIRMAN ORNEK INSAAT']);
    }
  });

  it('seçili hesabın satırları gidince süzgeç «Tümü» gibi davranır', () => {
    const veri = VERI();
    const { rerender } = ciz({ hareketler: veri });
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'b' } });
    expect(sutun(2)).toEqual(['kira']);
    rerender(oge({ hareketler: veri.filter(h => h.accountId !== 'b') }));
    expect(metin()).not.toContain('Bu süzgeçle hareket yok.');
    expect(sutun(2)).toEqual(['İpek ödemesi', 'IŞIK faturası']);
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('');
  });

  it('son sayfadayken satır sayısı azalınca tablo boş kalmaz', () => {
    const cok = Array.from({ length: 51 }, (_, i) => hareket({ description: `satır ${i}`, daySeq: i }));
    const { rerender } = ciz({ hareketler: cok });
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki' }));
    expect(sutun(2)).toEqual(['satır 0']);
    rerender(oge({ hareketler: cok.slice(0, 10) }));
    expect(satirlar()).toHaveLength(10);
    expect(screen.getByText('1–10 / 10')).toBeInTheDocument();
  });

  it('51 satırda iki sayfa: «1–50 / 51», «51–51 / 51»; süzgeç değişince başa döner', () => {
    const cok = Array.from({ length: 51 }, (_, i) => hareket({ description: `satır ${i}`, date: '2026-03-02', daySeq: i }));
    ciz({ hareketler: cok });
    expect(satirlar()).toHaveLength(50);
    expect(screen.getByText('1–50 / 51')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Önceki' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Sonraki' }));
    expect(sutun(2)).toEqual(['satır 0']);
    expect(screen.getByText('51–51 / 51')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sonraki' })).toBeDisabled();
    ara('satır');
    expect(screen.getByText('1–50 / 51')).toBeInTheDocument();
  });
});

describe('Yüklemeler', () => {
  const PARTI = () => [
    hareket({ date: '2026-03-01', importBatch: 'parti-1', importFile: 'mart.csv' }),
    hareket({ date: '2026-03-09', importBatch: 'parti-1', importFile: 'mart.csv' }),
    hareket({ date: '2026-03-12', importBatch: 'parti-2' }),
  ];
  const ac_ = () => fireEvent.click(screen.getByRole('button', { name: /^Yüklemeler/ }));
  const yuklemeler = () => Array.from(document.querySelectorAll('[data-parti]')).map(e => e.textContent ?? '');

  it('varsayılan kapalı; açılınca parti başına dosya, hesap, satır sayısı ve tarih aralığı', () => {
    ciz({ hareketler: PARTI() });
    expect(yuklemeler()).toEqual([]);
    ac_();
    expect(yuklemeler()).toHaveLength(2);
    expect(yuklemeler()[0]).toContain('mart.csv');
    expect(yuklemeler()[0]).toContain('Örnek Banka');
    expect(yuklemeler()[0]).toContain('2 hareket');
    expect(yuklemeler()[0]).toContain('01.03.2026 – 09.03.2026');
    expect(yuklemeler()[1]).toContain('—');
    expect(yuklemeler()[1]).toContain('1 hareket');
  });

  it('parti yoksa bölüm çizilmez', () => {
    ciz({ hareketler: [hareket()] });
    expect(screen.queryByRole('button', { name: /^Yüklemeler/ })).toBeNull();
  });

  it('«Geri al» yalnız silebilir iken', () => {
    ciz({ hareketler: PARTI(), silebilir: false });
    ac_();
    expect(yuklemeler()).toHaveLength(2);
    expect(dugme('Geri al')).toBeNull();
  });

  it('onaylanınca istemci çağrılır ve sonuç bildirilir', async () => {
    vi.mocked(confirmAction).mockResolvedValue(true);
    vi.mocked(ekstrePartisiGeriAl).mockResolvedValue({ ok: true, silinen: 2 });
    const toast = vi.fn();
    ciz({ hareketler: PARTI(), toast });
    ac_();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Geri al' })[0]); });
    expect(confirmAction).toHaveBeenCalledWith(expect.objectContaining({
      message: 'mart.csv yüklemesinin eklediği 2 hareket silinecek. Emin misiniz?', variant: 'danger', confirmLabel: 'Geri al',
    }));
    expect(ekstrePartisiGeriAl).toHaveBeenCalledWith('parti-1', 'tr');
    expect(toast).toHaveBeenCalledWith('2 hareket silindi.', 'success');
  });

  it('onay reddedilince istemci çağrılmaz', async () => {
    vi.mocked(confirmAction).mockResolvedValue(false);
    const toast = vi.fn();
    ciz({ hareketler: PARTI(), toast });
    ac_();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Geri al' })[0]); });
    expect(ekstrePartisiGeriAl).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
  });

  it('sunucu hatası metniyle bildirilir', async () => {
    vi.mocked(confirmAction).mockResolvedValue(true);
    vi.mocked(ekstrePartisiGeriAl).mockResolvedValue({ ok: false, hata: 'Yükleme geri alınamadı.' });
    const toast = vi.fn();
    ciz({ hareketler: PARTI(), toast });
    ac_();
    await act(async () => { fireEvent.click(screen.getAllByRole('button', { name: 'Geri al' })[0]); });
    expect(toast).toHaveBeenCalledWith('Yükleme geri alınamadı.', 'error');
  });
});
