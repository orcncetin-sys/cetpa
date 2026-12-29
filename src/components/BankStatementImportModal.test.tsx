/**
 * BankStatementImportModal.test.tsx — ekstre içe aktarma penceresi (şartname «banka hareketleri ekstreden» BE7).
 * Pencere ve okuyucu GERÇEK koşar; yalnız sunucu çağrısı ve maliyet merkezi okuması sahtedir. Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup, act, waitFor } from '@testing-library/react';
import { join } from 'node:path';
import BankStatementImportModal from './BankStatementImportModal';
import { EkstreIceAktarGovdesi } from '../server/schemas';
import { kodSatirlari } from '../test/kaynakTarama';

const h = vi.hoisted(() => ({ iceAktar: vi.fn(), merkezler: [] as Array<{ id: string; kod: string; ad: string }> }));
vi.mock('../services/bankaEkstreIstemcisi', () => ({ ekstreIceAktar: h.iceAktar }));
vi.mock('../lib/dbClient', () => ({
  collection: () => ({}),
  getDocs: () => Promise.resolve({ docs: h.merkezler.map(m => ({ id: m.id, data: () => ({ kod: m.kod, ad: m.ad }) })) }),
}));

const HESAPLAR = [
  { id: 'a', bankName: 'Örnek Banka', currency: 'TRY' },
  { id: 'b', bankName: 'Deneme Bankası', currency: 'USD' },
  { id: 'c', bankName: 'Birimsiz Banka' },
];
const BASARI = { ok: true, eklenen: 2, zatenVar: 1, parti: 'p', ilkTarih: '2026-01-05', sonTarih: '2026-01-06' };

/** Yeniden eskiye sıralı iki hareket. */
const IYI = [
  'Tarih;Tutar;Bakiye;Açıklama',
  '06.01.2026;-40,00;160,00;Örnek Yapı A.Ş. ödemesi',
  '05.01.2026;100,00;200,00;Ayşe Örnek tahsilatı',
].join('\n');

const toast = vi.fn<(msg: string, type?: 'success' | 'error' | 'info') => void>();
const onClose = vi.fn();

function ciz(dil: 'tr' | 'en' = 'tr') {
  const oge = (acik: boolean) => (
    <BankStatementImportModal isOpen={acik} onClose={onClose} currentLanguage={dil} bankAccounts={HESAPLAR} toast={toast} />
  );
  const r = render(oge(true));
  return { ...r, ac: (acik: boolean) => r.rerender(oge(acik)) };
}

const dosya = (icerik: string, ad = 'ornek.csv') => new File([icerik], ad, { type: 'text/csv' });
/** Okuması elle bitirilen dosya. */
function bekleyenDosya(icerik: string, ad: string) {
  const f = dosya(icerik, ad);
  let bitir = () => {};
  const soz = new Promise<ArrayBuffer>(coz => { bitir = () => coz(new TextEncoder().encode(icerik).buffer as ArrayBuffer); });
  Object.defineProperty(f, 'arrayBuffer', { value: () => soz });
  return { f, bitir: () => act(async () => { bitir(); await soz; }) };
}

const dosyaKutusu = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const hesapKutusu = () => screen.getAllByRole('combobox')[0] as HTMLSelectElement;
const dugme = () => screen.getByRole('button', { name: /İçe Aktar|^Import$/ }) as HTMLButtonElement;
const hesapSec = (id: string) => fireEvent.change(hesapKutusu(), { target: { value: id } });
async function yukle(f: File) {
  await act(async () => { fireEvent.change(dosyaKutusu(), { target: { files: [f] } }); });
  await waitFor(() => expect(screen.queryByText(/Okunuyor|Reading/)).toBeNull());
}
/** Hesap seç + dosya oku; dosya adı ekranda görünene dek bekler. */
async function hazirla(icerik: string, hesap = 'a') {
  hesapSec(hesap);
  await yukle(dosya(icerik));
  await screen.findByText(/ornek\.csv/);
}

beforeEach(() => { h.iceAktar.mockReset(); h.iceAktar.mockResolvedValue(BASARI); h.merkezler = []; toast.mockReset(); onClose.mockReset(); });
afterEach(() => cleanup());

describe('önizleme', () => {
  it('sayılar, toplamlar, birim cümlesi ve ilk satırlar; düğme etkin', async () => {
    ciz();
    expect(dugme().disabled).toBe(true);
    await hazirla(IYI);
    expect(await screen.findByText('2 hareket · 05.01.2026 – 06.01.2026')).toBeTruthy();
    expect(screen.getByText('Giriş: ₺100,00 · Çıkış: ₺40,00')).toBeTruthy();
    expect(screen.getByText('Bu dosya TRY hesabı olarak yüklenecek.')).toBeTruthy();
    expect(screen.getByText('Ayşe Örnek tahsilatı')).toBeTruthy();
    expect(screen.getByText('-₺40,00')).toBeTruthy();
    expect(screen.getByText('₺160,00')).toBeTruthy();
    expect(dugme().disabled).toBe(false);
    expect(screen.queryByText(/kopuk|sıfır tutarlı/)).toBeNull();
  });

  it('yalnız ilk beş satır', async () => {
    const satirlar = Array.from({ length: 7 }, (_, i) => `0${i + 1}.01.2026;1,00;${i + 1},00;satır-${i + 1}`);
    ciz();
    await hazirla(['Tarih;Tutar;Bakiye;Açıklama', ...satirlar].join('\n'));
    expect(await screen.findByText('satır-5')).toBeTruthy();
    expect(screen.queryByText('satır-6')).toBeNull();
  });

  it('sıfır tutarlı satır ve kopuk zincir uyarıları (yükleme açık)', async () => {
    ciz();
    await hazirla(['Tarih;Tutar;Bakiye', '05.01.2026;10,00;10,00', '06.01.2026;0,00;10,00', '07.01.2026;5,00;50,00'].join('\n'));
    expect(await screen.findByText('1 sıfır tutarlı satır alınmadı')).toBeTruthy();
    expect(screen.getByText('Dosyada bakiye zinciri 1 yerde kopuk: arada eksik hareket olabilir.')).toBeTruthy();
    expect(dugme().disabled).toBe(false);
  });

  it('birimsiz hesap: uyarı, birim listede yok, tutarlar birimsiz, düğme pasif', async () => {
    ciz();
    await hazirla(IYI, 'c');
    expect(await screen.findByText('Banka hesabının para birimi yok; Banka & Kasa\'dan girin.')).toBeTruthy();
    expect(screen.getByText('Giriş: 100,00 · Çıkış: 40,00')).toBeTruthy();
    expect(screen.getByText('-40,00')).toBeTruthy();
    expect(screen.queryByText(/hesabı olarak yüklenecek/)).toBeNull();
    expect(screen.getByRole('option', { name: 'Birimsiz Banka' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Örnek Banka (TRY)' })).toBeTruthy();
    expect(dugme().disabled).toBe(true);
  });
});

describe('düğmenin pasif kaldığı durumlar', () => {
  const durum = async (icerik: string, ileti: string, hesap = 'a') => {
    ciz();
    await hazirla(icerik, hesap);
    expect(await screen.findByText(ileti)).toBeTruthy();
    expect(dugme().disabled).toBe(true);
  };

  it('sütunlar bulunamadı', () => durum('a;b;c\n1;2;3', 'Bu dosyada Tarih, Tutar ve Bakiye sütunları bulunamadı.'));
  it('borç / alacak ayrı sütunda', () => durum('Tarih;Borç Tutarı;Alacak Tutarı;Bakiye\n05.01.2026;1,00;;1,00',
    'Borç ve alacağı ayrı sütunda veren ekstre desteklenmiyor; tutarı tek sütunda (eksi / artı) veren dökümü indirin.'));
  it('işaret şüpheli', () => durum('Tarih;Tutar;Bakiye\n05.01.2026;10,00;100,00\n06.01.2026;10,00;90,00',
    'Tutarların işareti bakiyeyle uyuşmuyor.'));
  it('gün içi sıra belirsiz', () => durum('Tarih;Tutar;Bakiye\n05.01.2026;10,00;100,00\n05.01.2026;-10,00;90,00',
    'Gün içi sıra belirlenemiyor; ekstreyi birden çok günü kapsayacak biçimde indirin.'));
  it('para birimi uyuşmazlığı', () => durum('Tarih;Tutar;Bakiye\n05.01.2026;10,00 TL;100,00 TL',
    'Dosyadaki para birimi hesapla uyuşmuyor.', 'b'));
  it('boş dosya (yalnız başlık)', () => durum('Tarih;Tutar;Bakiye\n\n', 'Dosyada yüklenecek hareket yok.'));
  it('5.000 üstü', () => durum(
    ['Tarih;Tutar;Bakiye', ...Array.from({ length: 5001 }, (_, i) => `05.01.2026;1,00;${i + 1},00`)].join('\n'),
    'En çok 5.000 hareket yüklenir; ekstreyi döneme bölün.'));

  it('hatalı satırlar: ilk on hata numara ve nedenle, fazlası sayıyla', async () => {
    const bozuk = Array.from({ length: 12 }, () => '05.01.2026;abc;1,00');
    await durum(['Tarih;Tutar;Bakiye', '05.01.2026;1,00;1,00', ...bozuk].join('\n'), 'Satır 3: tutar okunamadı');
    expect(screen.getByText('Satır 12: tutar okunamadı')).toBeTruthy();
    expect(screen.queryByText('Satır 13: tutar okunamadı')).toBeNull();
    expect(screen.getByText('ve 2 satır daha')).toBeTruthy();
  });

  it('hesap seçilmeden', async () => {
    ciz();
    await yukle(dosya(IYI));
    await screen.findByText(/ornek\.csv/);
    expect(dugme().disabled).toBe(true);
  });

  it('İngilizce arayüzde hata nedeni ve iletiler İngilizce', async () => {
    ciz('en');
    await hazirla('Tarih;Tutar;Bakiye\n05.01.2026;abc;1,00');
    expect(await screen.findByText('Line 2: amount could not be read')).toBeTruthy();
    expect(screen.getByText('There are no movements to load in this file.')).toBeTruthy();
  });
});

describe('içe aktarma', () => {
  it('gövde: satırlar zaman sırasında, dosya adı ve maliyet merkezi 200 karaktere kesik; sunucu şemasından geçer', async () => {
    h.merkezler = [{ id: 'm1', kod: 'M01', ad: 'x'.repeat(300) }];
    ciz();
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(2));
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'm1' } });
    hesapSec('a');
    await yukle(dosya(IYI, `${'d'.repeat(300)}.csv`));
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    expect(h.iceAktar).toHaveBeenCalledTimes(1);
    const [govde, dil] = h.iceAktar.mock.calls[0];
    expect(dil).toBe('tr');
    expect(govde).toEqual({
      accountId: 'a', dosyaAdi: 'd'.repeat(200), costCenterId: 'm1', costCenterName: `M01 ${'x'.repeat(196)}`,
      satirlar: [
        { tarih: '2026-01-05', tutar: 100, bakiye: 200, aciklama: 'Ayşe Örnek tahsilatı' },
        { tarih: '2026-01-06', tutar: -40, bakiye: 160, aciklama: 'Örnek Yapı A.Ş. ödemesi' },
      ],
    });
    expect(EkstreIceAktarGovdesi.safeParse(govde).success).toBe(true);
  });

  it('uzun ve emojili dosya adı: kesimde yarım vekil kalmaz, gövde sunucu şemasından geçer', async () => {
    ciz();
    hesapSec('a');
    await yukle(dosya(IYI, `${'d'.repeat(199)}😀.csv`));
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    const [govde] = h.iceAktar.mock.calls[0];
    expect(govde.dosyaAdi).toBe('d'.repeat(199));
    expect(EkstreIceAktarGovdesi.safeParse(govde).success).toBe(true);
  });

  it('emojili maliyet merkezi adı: kesimde yarım vekil kalmaz, gövde sunucu şemasından geçer', async () => {
    // `kod + boşluk + ad` dizgesinin 200. UTF-16 birimine emojinin İLK yarısı düşer: düz `slice` yarım vekil bırakırdı ve sunucu 400 verirdi.
    h.merkezler = [{ id: 'm1', kod: 'M01', ad: `${'x'.repeat(195)}😀` }];
    ciz();
    await waitFor(() => expect(screen.getAllByRole('combobox')).toHaveLength(2));
    fireEvent.change(screen.getAllByRole('combobox')[1], { target: { value: 'm1' } });
    hesapSec('a');
    await yukle(dosya(IYI));
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    const [govde] = h.iceAktar.mock.calls[0];
    expect(govde.costCenterName).toBe(`M01 ${'x'.repeat(195)}`);
    expect(EkstreIceAktarGovdesi.safeParse(govde).success).toBe(true);
  });

  it('TAM 5.000 satırlık dosya kabul edilir', async () => {
    ciz();
    await hazirla(['Tarih;Tutar;Bakiye', ...Array.from({ length: 5000 }, (_, i) => `05.01.2026;1,00;${i + 1},00`)].join('\n'));
    await waitFor(() => expect(dugme().disabled).toBe(false));
    expect(screen.queryByText(/En çok 5\.000 hareket/)).toBeNull();
  });

  it('başarı: ileti, pencere açık, aynı seçimle düğme pasif; hesap değişince sonuç satırı silinir', async () => {
    ciz();
    await hazirla(IYI);
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    expect(screen.getByText('2 hareket eklendi, 1 zaten vardı.')).toBeTruthy();
    expect(toast).toHaveBeenCalledWith('2 hareket eklendi, 1 zaten vardı.', 'success');
    expect(onClose).not.toHaveBeenCalled();
    expect(dugme().disabled).toBe(true);
    hesapSec('b');
    expect(screen.queryByText('2 hareket eklendi, 1 zaten vardı.')).toBeNull();
    expect(dugme().disabled).toBe(false);
  });

  it('başarıdan sonra yeni dosya seçilince düğme yeniden etkin, sonuç satırı silinir', async () => {
    ciz();
    await hazirla(IYI);
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    await yukle(dosya(IYI, 'ikinci.csv'));
    await screen.findByText(/ikinci\.csv/);
    await waitFor(() => expect(dugme().disabled).toBe(false));
    expect(screen.queryByText('2 hareket eklendi, 1 zaten vardı.')).toBeNull();
  });

  it('hata: istemcinin metni görünür, yeniden denenebilir', async () => {
    h.iceAktar.mockResolvedValue({ ok: false, hata: 'Banka hesabı bulunamadı.', durum: 404 });
    ciz();
    await hazirla(IYI);
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    expect(screen.getByText('Banka hesabı bulunamadı.')).toBeTruthy();
    expect(toast).toHaveBeenCalledWith('Banka hesabı bulunamadı.', 'error');
    expect(dugme().disabled).toBe(false);
  });

  it('yükleme sürerken kapatma ve seçimler pasif', async () => {
    let bitir: (v: unknown) => void = () => {};
    h.iceAktar.mockReturnValue(new Promise(coz => { bitir = coz; }));
    const { container } = ciz();
    await hazirla(IYI);
    await waitFor(() => expect(dugme().disabled).toBe(false));
    const gonder = dugme();
    fireEvent.click(gonder);
    const kapat = screen.getByRole('button', { name: 'Kapat' }) as HTMLButtonElement;
    expect(gonder.disabled).toBe(true);
    expect(kapat.disabled).toBe(true);
    expect(hesapKutusu().disabled).toBe(true);
    expect(dosyaKutusu().disabled).toBe(true);
    fireEvent.click(container.firstElementChild as Element);
    fireEvent.click(kapat);
    fireEvent.click(gonder);
    expect(onClose).not.toHaveBeenCalled();
    expect(h.iceAktar).toHaveBeenCalledTimes(1);
    await act(async () => { bitir(BASARI); });
    fireEvent.click(container.firstElementChild as Element);
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(hesapKutusu().disabled).toBe(false);
  });
});

describe('durum sıfırlama ve yarış', () => {
  it('A hesabına yükle → kapat → aç: hesap ve dosya yok, düğme pasif', async () => {
    const p = ciz();
    await hazirla(IYI);
    await waitFor(() => expect(dugme().disabled).toBe(false));
    await act(async () => { fireEvent.click(dugme()); });
    p.ac(false);
    expect(screen.queryByRole('combobox')).toBeNull();
    p.ac(true);
    expect(hesapKutusu().value).toBe('');
    expect(screen.queryByText(/ornek\.csv|zaten vardı|hareket ·/)).toBeNull();
    expect(dugme().disabled).toBe(true);
    hesapSec('a');
    expect(dugme().disabled).toBe(true);
  });

  it('art arda iki dosya: geç dönen ESKİ okuma yok sayılır', async () => {
    const eski = bekleyenDosya(IYI, 'eski.csv');
    const yeni = bekleyenDosya('Tarih;Tutar;Bakiye\n08.01.2026;7,00;7,00', 'yeni.csv');
    ciz();
    hesapSec('a');
    fireEvent.change(dosyaKutusu(), { target: { files: [eski.f] } });
    fireEvent.change(dosyaKutusu(), { target: { files: [yeni.f] } });
    await yeni.bitir();
    expect(screen.getByText('1 hareket · 08.01.2026 – 08.01.2026')).toBeTruthy();
    await eski.bitir();
    expect(screen.getByText('1 hareket · 08.01.2026 – 08.01.2026')).toBeTruthy();
    expect(screen.queryByText(/eski\.csv/)).toBeNull();
  });

  it('pencere kapandıktan sonra dönen okuma atılır', async () => {
    const gec = bekleyenDosya(IYI, 'gec.csv');
    const p = ciz();
    fireEvent.change(dosyaKutusu(), { target: { files: [gec.f] } });
    p.ac(false);
    p.ac(true);
    await gec.bitir();
    expect(screen.queryByText(/gec\.csv|hareket ·/)).toBeNull();
  });

  it('pencere kapandıktan sonra BAŞARISIZ olan okuma ileti basmaz', async () => {
    const f = dosya(IYI);
    let reddet = () => {};
    const soz = new Promise<ArrayBuffer>((_, red) => { reddet = () => red(new Error('okuma')); });
    Object.defineProperty(f, 'arrayBuffer', { value: () => soz });
    const p = ciz();
    fireEvent.change(dosyaKutusu(), { target: { files: [f] } });
    p.ac(false);
    await act(async () => { reddet(); await soz.catch(() => {}); });
    expect(toast).not.toHaveBeenCalled();
  });

  it('okunamayan dosya: ileti ve pasif düğme', async () => {
    const f = dosya(IYI);
    Object.defineProperty(f, 'arrayBuffer', { value: () => Promise.reject(new Error('okuma')) });
    ciz();
    hesapSec('a');
    await yukle(f);
    expect(toast).toHaveBeenCalledWith('CSV okunamadı.', 'error');
    expect(dugme().disabled).toBe(true);
  });
});

describe('kaynak çiti', () => {
  it('pencere belge yazmaz: `addDoc` kod satırlarında YOK', () => {
    const kod = kodSatirlari(join(__dirname, 'BankStatementImportModal.tsx')).map(s => s.kod).join('\n');
    expect(kod).toContain('ekstreIceAktar(');
    expect(kod).not.toMatch(/\baddDoc\b/);
  });
});
