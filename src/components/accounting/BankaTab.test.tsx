/**
 * BankaTab.test.tsx: Banka sekmesi GERÇEKTEN çizilir (şartname «Mikro bağlantı A» A5.3, 2026-11-05). Saf sayım
 * `utils/muhasebe/bankaHesap.test.ts`'te (`dovizBakiyeleri` null'u bilinmeyen sayar); burada «yazıldı ama bağlanmadı» çiti:
 * bakiyesi bilinmeyen hesap sayısı KPI kartının altında «N hesabın bakiyesi bilinmiyor · toplama girmedi» olarak görünür
 * (eski metin «N hesap tutarsız»: Mikro'nun açtığı yeni hesap `balance: null` yazar, tutarsızlık değil bilinmezlik), bilinmeyen
 * yoksa not yok; hiç bilinen yoksa tutar «—» (0 değil).
 */
import { describe, it, expect, vi } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import BankaTab from './BankaTab';
import { ac } from '../../i18n/accounting';
import { oc } from '../../i18n/ortak';
import { paraYaz } from '../../utils/currency';
import type { BankAccount, BankTransaction } from '../../types';

const HESAP: BankAccount = {
  id: 'g-yeni', bankName: 'İŞ BANKASI', branch: '', accountHolder: '', accountNumber: '', iban: '',
  currency: 'TRY', balance: Number.NaN, accountType: 'Vadesiz',
};

function ciz(dil: 'tr' | 'en', bilinmeyen: Record<'TRY' | 'USD' | 'EUR', number>, tryBalance: number, modal: { duzenlenen: BankAccount | null } | null = null, hareketler: BankTransaction[] = [],
  baglanti: { mikroEnabled: boolean; mikroConnected: boolean; bankTxLastPull: string | null } = { mikroEnabled: false, mikroConnected: false, bankTxLastPull: null }) {
  const bos = vi.fn();
  return render(
    <BankaTab
      t={ac(dil)} currentLanguage={dil} bankAccounts={[HESAP]}
      tryBalance={tryBalance} usdBalance={0} eurBalance={0} bakiyeBilinmeyen={bilinmeyen}
      setDrillDown={bos} handleBankFileImport={bos} openAddBank={bos}
      bankSearch="" setBankSearch={bos} bankImportStatus={null} setBankImportStatus={bos}
      bankSortKey="bankName" bankSortDir="asc" toggleBankSort={bos} displayedAccounts={[HESAP]}
      openEditBank={bos} deleteBank={bos} mikroEnabled={baglanti.mikroEnabled} mikroConnected={baglanti.mikroConnected}
      bankTxLastPull={baglanti.bankTxLastPull} pullBankTransactions={bos}
      bankTxPulling={false} bankTxSearch="" setBankTxSearch={bos} bankTxFilter="all" setBankTxFilter={bos}
      bankTransactions={hareketler} bankTxSort={{ key: 'date', dir: 'desc' }} setBankTxSort={bos}
      showBankModal={modal !== null} setShowBankModal={bos} editingBank={modal?.duzenlenen ?? null}
      bankForm={{ bankName: '', branch: '', accountHolder: '', accountNumber: '', iban: '', currency: 'TRY', balance: '', accountType: 'Vadesiz' }}
      setBankForm={bos} saveBank={bos}
    />,
  );
}

describe('BankaTab · bakiyesi bilinmeyen hesap notu (A5.3)', () => {
  it('TRY\'de 1 bilinmeyen → «1 hesabın bakiyesi bilinmiyor · toplama girmedi»; eski «tutarsız» metni YOK; tutar «—»', () => {
    ciz('tr', { TRY: 1, USD: 0, EUR: 0 }, Number.NaN);
    expect(screen.getByText('1 hesabın bakiyesi bilinmiyor · toplama girmedi')).toBeInTheDocument();
    expect(screen.queryByText(/tutarsız/)).toBeNull();
    expect(screen.getByText(ac('tr').tryBalance).closest('button')?.textContent).toContain('—');
  });

  it('en: «1 account(s) with unknown balance · excluded from total»', () => {
    ciz('en', { TRY: 0, USD: 1, EUR: 0 }, 0);
    expect(screen.getByText('1 account(s) with unknown balance · excluded from total')).toBeInTheDocument();
  });

  it('bilinmeyen yoksa not çizilmez', () => {
    ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0);
    expect(screen.queryByText(/bakiyesi bilinmiyor/)).toBeNull();
  });
});

// Şartname «Mikro bağlantı B» § 3.6 / T-B1-5: Mikro hesabının bakiye girdisi SALT OKUNUR (bakiye gece Mikro'dan gelir); elle hesapta
// sayı girdisi bugünkü gibi. Mutasyon: koşul kaldırılırsa (her hesapta sayı girdisi) birinci test kırmızı.
describe('BankaTab · hesap formu · Mikro hesabında bakiye kilitli (T-B1-5)', () => {
  it('Mikro hesabı düzenlenirken bakiye alanı salt okunur, «—» ve açıklama; sayı girdisi YOK', () => {
    ciz('tr', { TRY: 1, USD: 0, EUR: 0 }, Number.NaN, { duzenlenen: { ...HESAP, source: 'mikro', balance: null } });
    const alan = screen.getByLabelText(oc('tr').bakiye);
    expect(alan).toHaveAttribute('readonly');
    expect(alan).toHaveValue('—');
    expect(screen.getByText(ac('tr').mikro_hesabi_bakiye_geceden)).toBeInTheDocument();
    expect(document.querySelector('input[type="number"]')).toBeNull();
  });
  it('elle hesap (ve yeni hesap) düzenlenirken bakiye sayı girdisi; kilit notu yok', () => {
    ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0, { duzenlenen: { ...HESAP, balance: 500 } });
    expect(document.querySelector('input[type="number"]')).not.toBeNull();
    expect(screen.queryByText(ac('tr').mikro_hesabi_bakiye_geceden)).toBeNull();
    ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0, { duzenlenen: null });
    expect(screen.queryAllByText(ac('tr').mikro_hesabi_bakiye_geceden)).toEqual([]);
  });
});

// Onarım turu 3, O3-2 (08.12.2026): «Oto Sync» düğmesi tıklanınca yeşile dönüyor, simgesi dönüyordu; hiçbir şey eşitlemiyordu
// (durumu okuyan etki yoktu). Düğme, durumu ve niteliği kalktı; «Şimdi Çek» yerinde.
describe('BankaTab · «Oto Sync» düğmesi kalktı (O3-2)', () => {
  it('Banka hareketleri başlığında «Oto Sync» / «Auto Sync» yok; «Şimdi Çek» yerinde', () => {
    ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0);
    expect(screen.queryByText('Oto Sync')).toBeNull();
    expect(screen.queryByTitle('Otomatik Senkronizasyon')).toBeNull();
    expect(screen.getByRole('button', { name: ac('tr').simdi_cek })).toBeInTheDocument();
  });
  it('kaynak çiti: `bankTxAutoSync` ve `oto_sync` kaynakta (test dosyaları hariç) geçmiyor', () => {
    const kok = join(process.cwd(), 'src');
    const gez = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap(e =>
      e.isDirectory() ? gez(join(d, e.name)) : /\.(ts|tsx)$/.test(e.name) && !/\.test\.tsx?$/.test(e.name) ? [join(d, e.name)] : []);
    const bulunan = gez(kok).filter(f => /bankTxAutoSync|setBankTxAutoSync|oto_sync|otomatik_senkronizasyon/.test(readFileSync(f, 'utf8')));
    expect(bulunan).toEqual([]);
  });
});

// Şartname «Banka hareketleri ekstreden» BE9: ekstre satırı tutarı İŞARETLİ yazar; işaret `type`'tan, tutar mutlak basılır.
describe('BankaTab · hareket tutarı tek işaretle (BE9)', () => {
  const hareket = (id: string, amount: number, type: BankTransaction['type']): BankTransaction => ({
    id, accountId: 'g-yeni', accountName: 'Örnek Banka', date: '2026-03-02', description: id, amount, type, currency: 'TRY', source: 'import',
  });
  const tutarHucresi = (aciklama: string) => screen.getByText(aciklama, { selector: 'td' }).closest('tr')?.querySelectorAll('td')[4]?.textContent;

  it('işaretli borç ve mutlak borç «−₺…» (çift eksi yok); alacak «+₺…»; tutarı bilinmeyen «—»', () => {
    ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0, null, [
      hareket('isaretli-borc', -250, 'debit'),
      hareket('mutlak-borc', 250, 'debit'),
      hareket('alacak', 250, 'credit'),
      hareket('tutarsiz', Number.NaN, 'debit'),
    ]);
    expect(tutarHucresi('isaretli-borc')).toBe(`−${paraYaz(250)}`);
    expect(tutarHucresi('mutlak-borc')).toBe(`−${paraYaz(250)}`);
    expect(tutarHucresi('alacak')).toBe(`+${paraYaz(250)}`);
    expect(tutarHucresi('tutarsiz')).toBe('—');
  });
});

// Şartname «Faturalar sıralama ve ödeme kalemi» SC1: Mikro'dan banka hareketi çekimi taslaktır (hiçbir istek atmaz); düğme
// her bağlantı durumunda devre dışı, kart ekstre yüklemeyi söyler.
describe('BankaTab · «Şimdi Çek» devre dışı (SC1)', () => {
  const METIN = {
    tr: {
      aciklama: 'Mikro\'dan banka hareketi çekilemiyor. Hareketler için Banka Hareketleri sekmesinden ekstre yükleyin.',
      bos: 'Henüz banka hareketi yok. Banka Hareketleri sekmesinden ekstre yükleyin.',
    },
    en: {
      aciklama: 'Bank transactions cannot be pulled from Mikro. Upload a statement on the Bank Movements tab.',
      bos: 'No bank transactions yet. Upload a statement on the Bank Movements tab.',
    },
  };
  const DURUMLAR = [
    ['kapalı', false, false], ['etkin, bağlı değil (erişim anahtarı boş)', true, false], ['etkin ve bağlı', true, true],
  ] as const;

  it.each(DURUMLAR)('%s: düğme devre dışı, tek açıklama, turuncu kutu yok, boş tablo ekstre der', (_ad, mikroEnabled, mikroConnected) => {
    const { container } = ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0, null, [], { mikroEnabled, mikroConnected, bankTxLastPull: null });
    expect(screen.getByRole('button', { name: ac('tr').simdi_cek })).toBeDisabled();
    expect(screen.getByText(METIN.tr.aciklama)).toBeInTheDocument();
    expect(screen.getByText(METIN.tr.bos)).toBeInTheDocument();
    expect(screen.queryByText(/bağlantı kurun/)).toBeNull();
    expect(container.querySelector('.bg-orange-50')).toBeNull();
    expect(container.textContent).not.toContain(ac('tr').mikro_erp_uzerinden_otomatik_cekilir);
    expect(container.textContent).not.toContain(ac('tr').mikro_entegrasyonu_etkinlestirilerek_otomatik_ce);
  });

  it('en: aynı iki metin İngilizce', () => {
    const { container } = ciz('en', { TRY: 0, USD: 0, EUR: 0 }, 0);
    expect(screen.getByRole('button', { name: ac('en').simdi_cek })).toBeDisabled();
    expect(screen.getByText(METIN.en.aciklama)).toBeInTheDocument();
    expect(screen.getByText(METIN.en.bos)).toBeInTheDocument();
    expect(container.textContent).not.toContain('Connect via Integrations');
  });

  it('«Son çekim» eki korunur', () => {
    ciz('tr', { TRY: 0, USD: 0, EUR: 0 }, 0, null, [], { mikroEnabled: true, mikroConnected: true, bankTxLastPull: '02.03.2026 10:00' });
    expect(screen.getByText(`· ${ac('tr').son_cekim}: 02.03.2026 10:00`, { normalizer: s => s.replace(/\s+/g, ' ').trim() })).toBeInTheDocument();
  });
});

// Şartname «Muhasebe · Banka & Kasa bakiyesi ekstreden» BK2, BK4 (ayrıntı listesi), BK5: görünen bakiye ekstreden gelir.
describe('BankaTab · bakiye ekstreden', () => {
  const hesap = (id: string, balance: number | null, ek: Partial<BankAccount> = {}): BankAccount =>
    ({ ...HESAP, id, bankName: `Örnek Banka ${id}`, balance, ...ek });
  const satir = (id: string, accountId: string, bakiye: number, currency: BankTransaction['currency'] = 'TRY'): BankTransaction => ({
    id, accountId, accountName: 'uydurma', date: '2026-03-02', description: id, amount: 100, type: 'credit', balance: bakiye, currency, source: 'import',
  });
  const HESAPLAR = [hesap('kayit', 111), hesap('ekstre', 222), hesap('belirsiz', 333), hesap('birim', 444)];
  const HAREKETLER = [
    satir('h1', 'ekstre', 5000),
    satir('h2', 'belirsiz', 1100), satir('h3', 'belirsiz', 7000),
    satir('h4', 'birim', 800, 'USD'),
  ];
  function cizEkstre(dil: 'tr' | 'en' = 'tr', duzenlenen: BankAccount | null = null, hesaplar = HESAPLAR, hareketler = HAREKETLER) {
    const bos = vi.fn();
    const setDrillDown = vi.fn();
    const form = { bankName: '', branch: '', accountHolder: '', accountNumber: '', iban: '', currency: 'TRY' as const,
      balance: duzenlenen?.balance ?? '' as const, accountType: 'Vadesiz' as const };
    render(
      <BankaTab
        t={ac(dil)} currentLanguage={dil} bankAccounts={hesaplar}
        tryBalance={0} usdBalance={0} eurBalance={0} bakiyeBilinmeyen={{ TRY: 0, USD: 0, EUR: 0 }}
        setDrillDown={setDrillDown} handleBankFileImport={bos} openAddBank={bos}
        bankSearch="" setBankSearch={bos} bankImportStatus={null} setBankImportStatus={bos}
        bankSortKey="bankName" bankSortDir="asc" toggleBankSort={bos} displayedAccounts={hesaplar}
        openEditBank={bos} deleteBank={bos} mikroEnabled={false} mikroConnected={false}
        bankTxLastPull={null} pullBankTransactions={bos}
        bankTxPulling={false} bankTxSearch="" setBankTxSearch={bos} bankTxFilter="all" setBankTxFilter={bos}
        bankTransactions={hareketler} bankTxSort={{ key: 'date', dir: 'desc' }} setBankTxSort={bos}
        showBankModal={duzenlenen !== null} setShowBankModal={bos} editingBank={duzenlenen}
        bankForm={form} setBankForm={bos} saveBank={bos}
      />,
    );
    return { setDrillDown };
  }
  const hucre = (id: string) => screen.getByText(`Örnek Banka ${id}`).closest('tr')?.querySelectorAll('td')[3]?.textContent;

  it('tablo: dört durumda hücre ve alt satır; durum 3 ve 4\'te kayıttaki bakiye hiçbir yerde yok', () => {
    cizEkstre();
    expect(hucre('kayit')).toBe(paraYaz(111));
    expect(hucre('ekstre')).toBe(`${paraYaz(5000)}ekstre bakiyesi · son hareket 02.03.2026`);
    expect(hucre('belirsiz')).toBe('—ekstre bakiyesi belirlenemedi');
    expect(hucre('birim')).toBe('—ekstrenin para birimi hesapla uyuşmuyor');
    for (const eski of [222, 333, 444]) expect(document.body.textContent).not.toContain(paraYaz(eski));
  });

  it('tablo, en: alt satırlar İngilizce', () => {
    cizEkstre('en');
    expect(hucre('ekstre')).toBe(`${paraYaz(5000)}statement balance · last movement 02.03.2026`);
    expect(hucre('belirsiz')).toBe('—statement balance could not be determined');
    expect(hucre('birim')).toBe('—statement currency does not match the account');
  });

  it('dört kartın ayrıntı listesi görünen değeri taşır', () => {
    const doviz = [
      hesap('usd', 222, { currency: 'USD' }), hesap('eur', 333, { currency: 'EUR' }),
    ];
    const { setDrillDown } = cizEkstre('tr', null, [...HESAPLAR, ...doviz],
      [...HAREKETLER, satir('h5', 'usd', 600, 'USD'), satir('h6', 'eur', 700, 'EUR')]);
    const liste = (kart: string) => {
      fireEvent.click(screen.getByText(kart).closest('button') as HTMLButtonElement);
      return (setDrillDown.mock.lastCall?.[0] as { rows: { value: string }[] }).rows.map(r => r.value);
    };
    const tryDegerleri = [paraYaz(111), paraYaz(5000), '—', '—'];
    expect(liste(ac('tr').tryBalance)).toEqual(tryDegerleri);
    expect(liste(ac('tr').usdBalance)).toEqual([paraYaz(600, { birim: 'USD' })]);
    expect(liste(ac('tr').eurBalance)).toEqual([paraYaz(700, { birim: 'EUR' })]);
    expect(liste(ac('tr').accountCount)).toEqual([...tryDegerleri, paraYaz(600, { birim: 'USD' }), paraYaz(700, { birim: 'EUR' })]);
  });

  const NOT = 'Bu hesabın bakiyesi yüklenen ekstrelerden gelir; bu alandaki değer tabloda ve kartlarda kullanılmaz.';
  it.each(['ekstre', 'belirsiz', 'birim'])('form (%s): kayıttaki bakiyeyle açılır, ekstre notu var', id => {
    const h = HESAPLAR.find(x => x.id === id) as BankAccount;
    cizEkstre('tr', h);
    expect(screen.getByLabelText(oc('tr').bakiye)).toHaveValue(h.balance);
    expect(screen.getByText(NOT)).toBeInTheDocument();
  });
  it('form: ekstresi olan Mikro hesabında Mikro notu yerine ekstre notu', () => {
    cizEkstre('tr', { ...HESAPLAR[1], source: 'mikro' });
    expect(screen.getByLabelText(oc('tr').bakiye)).toHaveValue(paraYaz(222));
    expect(screen.getByText(NOT)).toBeInTheDocument();
    expect(screen.queryByText(ac('tr').mikro_hesabi_bakiye_geceden)).toBeNull();
  });
  it('form: ekstresi olmayan Mikro hesabında bugünkü not, ekstre notu yok', () => {
    cizEkstre('tr', { ...HESAPLAR[0], source: 'mikro' });
    expect(screen.getByText(ac('tr').mikro_hesabi_bakiye_geceden)).toBeInTheDocument();
    expect(screen.queryByText(NOT)).toBeNull();
  });
  it('form: ekstresi olmayan elle hesapta not yok', () => {
    cizEkstre('tr', HESAPLAR[0]);
    expect(screen.queryByText(NOT)).toBeNull();
  });
});

// Şartname «küçük istekler 3» Bölüm B (BG2, BG5): Mikro hesabında «Gizle», elle hesapta «Sil»; gizli hesap satırı.
describe('BankaTab · hesabı gizleme', () => {
  const MIKRO: BankAccount = { ...HESAP, id: 'm', bankName: 'Örnek Banka A', source: 'mikro' };
  const ELLE: BankAccount = { ...HESAP, id: 'e', bankName: 'Örnek Banka B' };
  const GIZLI: BankAccount = { ...HESAP, id: 'g', bankName: 'Örnek Banka C', source: 'mikro', gizli: true };
  function cizGizle(ek: { onGizle?: (a: BankAccount) => void; onGeriGetir?: (id: string) => void; gizliHesaplar?: BankAccount[]; gorunen?: BankAccount[]; arama?: string; dil?: 'tr' | 'en' }) {
    const bos = vi.fn();
    const deleteBank = vi.fn();
    const hesaplar = ek.gorunen ?? [MIKRO, ELLE];
    const dil = ek.dil ?? 'tr';
    render(
      <BankaTab
        t={ac(dil)} currentLanguage={dil} bankAccounts={hesaplar}
        tryBalance={0} usdBalance={0} eurBalance={0} bakiyeBilinmeyen={{ TRY: 0, USD: 0, EUR: 0 }}
        setDrillDown={bos} handleBankFileImport={bos} openAddBank={bos}
        bankSearch={ek.arama ?? ''} setBankSearch={bos} bankImportStatus={null} setBankImportStatus={bos}
        bankSortKey="bankName" bankSortDir="asc" toggleBankSort={bos} displayedAccounts={ek.arama ? [] : hesaplar}
        openEditBank={bos} deleteBank={deleteBank} mikroEnabled={false} mikroConnected={false}
        bankTxLastPull={null} pullBankTransactions={bos}
        bankTxPulling={false} bankTxSearch="" setBankTxSearch={bos} bankTxFilter="all" setBankTxFilter={bos}
        bankTransactions={[]} bankTxSort={{ key: 'date', dir: 'desc' }} setBankTxSort={bos}
        showBankModal={false} setShowBankModal={bos} editingBank={null}
        bankForm={{ bankName: '', branch: '', accountHolder: '', accountNumber: '', iban: '', currency: 'TRY', balance: '', accountType: 'Vadesiz' }}
        setBankForm={bos} saveBank={bos}
        onGizle={ek.onGizle} onGeriGetir={ek.onGeriGetir} gizliHesaplar={ek.gizliHesaplar}
      />,
    );
    return { deleteBank };
  }
  const satirDugmeleri = (ad: string) => Array.from(screen.getByText(ad).closest('tr')?.querySelectorAll('button') ?? []);
  const silVar = (ad: string) => satirDugmeleri(ad).some(b => b.classList.contains('action-btn-delete'));
  const gizleDugmesi = (ad: string) => satirDugmeleri(ad).find(b => b.title === 'Gizle');

  it('Mikro hesabında «Gizle» (Sil yok), elle hesapta «Sil» (Gizle yok)', () => {
    const onGizle = vi.fn();
    const { deleteBank } = cizGizle({ onGizle });
    expect(silVar('Örnek Banka A')).toBe(false);
    expect(gizleDugmesi('Örnek Banka B')).toBeUndefined();
    expect(silVar('Örnek Banka B')).toBe(true);
    fireEvent.click(gizleDugmesi('Örnek Banka A') as HTMLButtonElement);
    expect(onGizle).toHaveBeenCalledWith(MIKRO);
    expect(deleteBank).not.toHaveBeenCalled();
  });

  it('yazma yetkisi yoksa (prop verilmez) Mikro hesabında ne «Gizle» ne «Sil»', () => {
    cizGizle({});
    expect(silVar('Örnek Banka A')).toBe(false);
    expect(gizleDugmesi('Örnek Banka A')).toBeUndefined();
    expect(silVar('Örnek Banka B')).toBe(true);
  });

  it('gizli hesap yokken satır çizilmez', () => {
    cizGizle({ gizliHesaplar: [] });
    expect(screen.queryByText(/gizli hesap/)).toBeNull();
  });

  it('«N gizli hesap» → «Göster» → ad ve «Geri getir»; arama ve boş tablo etkilemez', () => {
    const onGeriGetir = vi.fn();
    cizGizle({ gorunen: [], arama: 'eşleşmeyen', gizliHesaplar: [GIZLI], onGeriGetir });
    expect(screen.getByText('1 gizli hesap')).toBeInTheDocument();
    expect(screen.queryByText('Örnek Banka C')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Göster' }));
    expect(screen.getByText('Örnek Banka C')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Geri getir' }));
    expect(onGeriGetir).toHaveBeenCalledWith('g');
  });

  it('yetki yoksa liste açılır ama «Geri getir» yok; İngilizce metinler', () => {
    cizGizle({ gizliHesaplar: [GIZLI], dil: 'en' });
    expect(screen.getByText('1 hidden account(s)')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Show' }));
    expect(screen.getByText('Örnek Banka C')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
  });
});
