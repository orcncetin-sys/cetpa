/**
 * CeklerTab.test.tsx — Çekler sekmesi GERÇEKTEN çizilir (şartname `.wf/SARTNAME-cekler-senet-ve-ciro.md` CK1–CK6, CK9, CK10, CK12):
 * senet rozeti, «Durum» sütunu ve ciro satırı, «Kimden», not, tarih biçimi, form seçenekleri, düzenle / «Ekle», CSV.
 * Örnek veri uydurmadır.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import CeklerTab from './CeklerTab';
import { formatTRY } from './shared';
import { ac } from '../../i18n/accounting';
import { bosCekFormu, type CekFormu } from '../../utils/muhasebe/cekler';
import type { Check } from '../../types';

const TEMEL = { checkNo: 'ORN-1', bankName: 'Örnek Banka', amount: 100, dueDate: '2026-03-05', drawer: 'Örnek Borçlu', type: 'Alınan', status: 'Aktif' };
/** Eski / bozuk biçimli kayıtlar da sınandığı için tip bilerek gevşek kurulur. */
const kayit = (ek: Record<string, unknown> = {}, id = 'k1') => ({ id, ...TEMEL, ...ek }) as unknown as Check;

function Duzenek({ kayitlar, dil }: { kayitlar: Check[]; dil: 'tr' | 'en' }) {
  const [form, setForm] = useState<CekFormu>(() => bosCekFormu());
  const [acik, setAcik] = useState(false);
  const [duzenlenen, setDuzenlenen] = useState<Check | null>(null);
  const bos = () => {};
  return (
    <CeklerTab
      t={ac(dil)} checks={kayitlar} displayedCekler={kayitlar} checkSearch="" setCheckSearch={bos}
      cekSortKey="dueDate" cekSortDir="asc" toggleCekSort={bos}
      showCheckModal={acik} setShowCheckModal={setAcik} editingCheck={duzenlenen} setEditingCheck={setDuzenlenen}
      checkForm={form} setCheckForm={setForm} saveCheck={bos} deleteCheck={bos} cariler={[]} currentLanguage={dil}
    />
  );
}
const ciz = (kayitlar: Check[], dil: 'tr' | 'en' = 'tr') => render(<Duzenek kayitlar={kayitlar} dil={dil} />);

const satirlar = () => Array.from(document.querySelectorAll('tbody tr'));
const hucre = (satir: number, kolon: number) => satirlar()[satir].querySelectorAll('td')[kolon] as HTMLElement;
const [NO, , , VADE, BORCLU, TUR, DURUM, ISLEM] = [0, 1, 2, 3, 4, 5, 6, 7];
/** `satir`daki göz (0) ya da kalem (1) düğmesi. */
const duzenle = (satir: number, dugme: number) => fireEvent.click(within(hucre(satir, ISLEM)).getAllByRole('button')[dugme]);
const ekle = () => fireEvent.click(screen.getByRole('button', { name: 'Ekle' }));
const alan = (etiket: string) => screen.getByLabelText(etiket) as HTMLInputElement;
const secenekler = (etiket: string) => Array.from((screen.getByLabelText(etiket) as HTMLSelectElement).options).map(o => o.textContent);
const sec = (etiket: string, deger: string) => fireEvent.change(alan(etiket), { target: { value: deger } });

afterEach(() => { vi.restoreAllMocks(); });

describe('tablo', () => {
  it('senet rozeti yalnız senette; çekte ve eski kayıtta numara hücresi yalnız numara', () => {
    ciz([kayit({ belgeTuru: 'senet' }, 's'), kayit({ belgeTuru: 'cek' }, 'c'), kayit({}, 'e')]);
    expect(hucre(0, NO).textContent).toBe('ORN-1Senet');
    expect(hucre(1, NO).textContent).toBe('ORN-1');
    expect(hucre(2, NO).textContent).toBe('ORN-1');
  });

  it('«Durum» sütunu «Çek Türü»nden sonra, gizleme sınıfı ve sıralaması yok; boş tablo 8 sütun', () => {
    ciz([]);
    const basliklar = screen.getAllByRole('columnheader');
    expect(basliklar).toHaveLength(8);
    expect(basliklar[TUR].textContent).toContain('Çek Türü');
    expect(basliklar[DURUM].textContent).toBe('Durum');
    expect(basliklar[DURUM].className).not.toContain('hidden');
    expect(basliklar[DURUM].querySelector('button, svg')).toBeNull();
    expect(satirlar()[0].querySelector('td')?.getAttribute('colspan')).toBe('8');
  });

  it('durum etiketi türe göre; bilinmeyen / eksik durum «—»; bilinmeyen tür «Alınan» kümesi', () => {
    ciz([
      kayit({}, '1'), kayit({ status: 'Bankada' }, '2'), kayit({ status: 'Tahsil Edildi' }, '3'), kayit({ status: 'İade' }, '4'),
      kayit({ type: 'Verilen' }, '5'), kayit({ type: 'Verilen', status: 'Tahsil Edildi' }, '6'),
      kayit({ status: 'Yolda' }, '7'), kayit({ status: undefined }, '8'), kayit({ type: 'Teminat' }, '9'),
    ]);
    expect(satirlar().map((_, i) => hucre(i, DURUM).textContent))
      .toEqual(['Elde', 'Bankada (tahsilde)', 'Tahsil Edildi', 'İade', 'Açık', 'Ödendi', '—', '—', 'Elde']);
  });

  it('ciro satırı yalnız «Ciro Edildi» iken ve yalnız dolu parçalarla', () => {
    ciz([
      kayit({ status: 'Ciro Edildi', ciroEdilen: 'Örnek Satıcı', ciroTarihi: '2026-02-09' }, '1'),
      kayit({ status: 'Ciro Edildi', ciroEdilen: 'Örnek Satıcı', ciroTarihi: null }, '2'),
      kayit({ status: 'Ciro Edildi', ciroTarihi: '2026-02-09' }, '3'),
      kayit({ status: 'Ciro Edildi', ciroEdilen: '  ', ciroTarihi: '' }, '4'),
      kayit({ status: 'Aktif', ciroEdilen: 'Örnek Satıcı', ciroTarihi: '2026-02-09' }, '5'),
    ]);
    expect(satirlar().map((_, i) => hucre(i, DURUM).textContent)).toEqual([
      'Ciro Edildi→ Örnek Satıcı, 09.02.2026', 'Ciro Edildi→ Örnek Satıcı', 'Ciro Edildi→ 09.02.2026', 'Ciro Edildi', 'Elde',
    ]);
    expect(document.body.textContent).not.toContain('undefined');
    expect(document.body.textContent).not.toContain('null');
  });

  it('«Verilen» + saklı «Ciro Edildi»: durum «—», ciro satırı yok, «Çek Türü» hücresi ham tür', () => {
    ciz([kayit({ type: 'Verilen', status: 'Ciro Edildi', ciroEdilen: 'Örnek Satıcı', ciroTarihi: '2026-02-09' })]);
    expect(hucre(0, DURUM).textContent).toBe('—');
    expect(hucre(0, TUR).textContent).toBe('Verilen');
  });

  it('bilinmeyen türde «Çek Türü» hücresi bugünkü gibi (ham metin, turuncu)', () => {
    ciz([kayit({ type: 'Teminat' })]);
    expect(hucre(0, TUR).textContent).toBe('Teminat');
    expect(hucre(0, TUR).querySelector('span')?.className).toContain('text-orange-600');
  });

  it('«Kimden» alt satırı yalnız doluysa ve borçlu hücresiyle birlikte gizlenir', () => {
    ciz([kayit({ alinanKisi: 'Örnek Veren' }, '1'), kayit({ alinanKisi: null }, '2')]);
    expect(hucre(0, BORCLU).textContent).toBe('Örnek BorçluKimden: Örnek Veren');
    expect(hucre(0, BORCLU).className).toContain('hidden lg:table-cell');
    // «Durum» hücresi (başlığı gibi) her genişlikte görünür.
    expect(hucre(0, DURUM).className).not.toContain('hidden');
    expect(hucre(1, BORCLU).textContent).toBe('Örnek Borçlu');
  });

  it('not numaranın altında tek satır, tam metin hücre ipucunda; boşsa ipucu yok', () => {
    ciz([kayit({ not: 'Uzun açıklama' }, '1'), kayit({ not: null }, '2')]);
    expect(hucre(0, NO).textContent).toBe('ORN-1Uzun açıklama');
    expect(hucre(0, NO).getAttribute('title')).toBe('Uzun açıklama');
    expect(within(hucre(0, NO)).getByText('Uzun açıklama').className).toContain('truncate');
    expect(hucre(1, NO).hasAttribute('title')).toBe(false);
  });

  it('vade GG.AA.YYYY; çözülemeyen olduğu gibi; boş / eksik «—» (iki dilde aynı)', () => {
    const veri = [kayit({}, '1'), kayit({ dueDate: 'belirsiz' }, '2'), kayit({ dueDate: '' }, '3'), kayit({ dueDate: undefined }, '4')];
    for (const dil of ['tr', 'en'] as const) {
      const { unmount } = ciz(veri, dil);
      expect(satirlar().map((_, i) => hucre(i, VADE).textContent)).toEqual(['05.03.2026', 'belirsiz', '—', '—']);
      unmount();
    }
  });

  it('eski biçimli kayıt: mevcut hücreler bugünkü gibi, yeni alt satır yok', () => {
    ciz([kayit()]);
    expect([NO, 1, 2, BORCLU, TUR].map(k => hucre(0, k).textContent?.replace(/\s/g, ' ')))
      .toEqual(['ORN-1', 'Örnek Banka', formatTRY(100).replace(/\s/g, ' '), 'Örnek Borçlu', 'Alınan']);
    expect(hucre(0, NO).querySelector('div, span')).toBeNull();
    expect(hucre(0, DURUM).textContent).toBe('Elde');
    expect(within(hucre(0, ISLEM)).getAllByRole('button')).toHaveLength(3);
  });

  it('İngilizce etiketler sözlükten', () => {
    ciz([kayit({ belgeTuru: 'senet', status: 'Ciro Edildi', alinanKisi: 'Sample' })], 'en');
    expect(hucre(0, NO).textContent).toBe('ORN-1Promissory note');
    expect(hucre(0, DURUM).textContent).toBe('Endorsed');
    expect(hucre(0, BORCLU).textContent).toBe('Örnek BorçluFrom: Sample');
  });
});

describe('form', () => {
  it('yeni kayıt: varsayılanlar, «—» seçeneği yok, ciro girdisi yok; not en çok 500 karakter', () => {
    ciz([]);
    ekle();
    expect(alan('Belge Türü').value).toBe('cek');
    expect(alan('Çek Türü').value).toBe('Alınan');
    expect(alan('Durum').value).toBe('Aktif');
    expect(secenekler('Belge Türü')).toEqual(['Çek', 'Senet']);
    expect(secenekler('Çek Türü')).toEqual(['Alınan', 'Verilen']);
    expect(secenekler('Durum')).toEqual(['Elde', 'Bankada (tahsilde)', 'Ciro Edildi', 'Tahsil Edildi', 'İade']);
    expect(screen.queryByLabelText('Ciro Edilen')).toBeNull();
    expect(screen.queryByLabelText('Ciro Tarihi')).toBeNull();
    expect(alan('Kimden Alındı').value).toBe('');
    expect(alan('Not').tagName).toBe('TEXTAREA');
    expect(alan('Not').getAttribute('maxlength')).toBe('500');
  });

  it('ciro girdileri yalnız «Ciro Edildi» iken; tür «Verilen» olunca durum «Açık»a döner ve seçenekler daralır', () => {
    ciz([]);
    ekle();
    sec('Durum', 'Ciro Edildi');
    expect(alan('Ciro Edilen').value).toBe('');
    expect(alan('Ciro Tarihi').type).toBe('date');
    sec('Durum', 'Bankada');
    expect(screen.queryByLabelText('Ciro Edilen')).toBeNull();
    sec('Durum', 'Ciro Edildi');
    sec('Çek Türü', 'Verilen');
    expect(alan('Durum').value).toBe('Aktif');
    expect(secenekler('Durum')).toEqual(['Açık', 'Ödendi', 'İade']);
    expect(screen.queryByLabelText('Ciro Edilen')).toBeNull();
  });

  it('bilinmeyen tür ve durumlu kayıt: «—» seçili ve seçilemez', () => {
    ciz([kayit({ type: 'Teminat', status: 'Yolda' })]);
    duzenle(0, 1);
    for (const etiket of ['Çek Türü', 'Durum']) {
      const s = screen.getByLabelText(etiket) as HTMLSelectElement;
      expect(s.value).toBe('');
      expect(s.options[0].textContent).toBe('—');
      expect(s.options[0].disabled).toBe(true);
    }
    sec('Durum', 'Aktif');
    expect(secenekler('Durum')).not.toContain('—');
  });

  it.each([['göz', 0], ['kalem', 1]])('%s düğmesi bütün alanları forma taşır', (_ad, dugme) => {
    ciz([kayit({ belgeTuru: 'senet', status: 'Ciro Edildi', alinanKisi: 'Örnek Veren', not: 'Örnek not', ciroEdilen: 'Örnek Satıcı', ciroTarihi: '2026-02-09' })]);
    duzenle(0, dugme as number);
    expect(alan('Belge Türü').value).toBe('senet');
    expect(alan('Durum').value).toBe('Ciro Edildi');
    expect(alan('Kimden Alındı').value).toBe('Örnek Veren');
    expect(alan('Not').value).toBe('Örnek not');
    expect(alan('Ciro Edilen').value).toBe('Örnek Satıcı');
    expect(alan('Ciro Tarihi').value).toBe('2026-02-09');
  });

  it('«Ekle» düzenlenen kaydı bırakır ve boş formla açar', async () => {
    ciz([kayit({ belgeTuru: 'senet', not: 'Örnek not' })]);
    duzenle(0, 1);
    expect(screen.getByRole('heading', { name: 'Çeki / Senedi Düzenle' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'İptal' }));
    await waitFor(() => expect(screen.queryByLabelText('Not')).toBeNull());
    ekle();
    expect(screen.getByRole('heading', { name: 'Çek / Senet Ekle' })).toBeInTheDocument();
    expect(alan('Not').value).toBe('');
    expect(alan('Belge Türü').value).toBe('cek');
  });
});

describe('CSV', () => {
  it('altı eski sütunun ardından yeni sütunlar; eksik / null alan boş hücre; etiketler', async () => {
    let dosya: Blob | undefined;
    URL.createObjectURL = vi.fn((b: Blob) => { dosya = b; return 'blob:ornek'; });
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    ciz([
      kayit({ belgeTuru: 'senet', status: 'Ciro Edildi', alinanKisi: 'Örnek Veren', ciroEdilen: 'Örnek Satıcı', ciroTarihi: '2026-02-09', not: 'Örnek not' }, '1'),
      { id: '2', checkNo: 'ORN-2', status: 'Yolda', alinanKisi: null } as unknown as Check,
    ]);
    fireEvent.click(screen.getByRole('button', { name: /CSV/ }));
    if (!dosya) throw new Error('CSV üretilmedi');
    const okunan = dosya;
    const metin = await new Promise<string>(coz => { const r = new FileReader(); r.onload = () => coz(String(r.result)); r.readAsText(okunan); });
    expect(metin.replace(/^\uFEFF/, '').split('\n')).toEqual([
      '"Çek No","Banka","Tutar","Vade Tarihi","Lehtar/Borçlu","Çek Türü","Belge Türü","Durum","Kimden Alındı","Ciro Edilen","Ciro Tarihi","Not"',
      '"ORN-1","Örnek Banka","100","2026-03-05","Örnek Borçlu","Alınan","Senet","Ciro Edildi","Örnek Veren","Örnek Satıcı","2026-02-09","Örnek not"',
      '"ORN-2","","","","","","Çek","","","","",""',
    ]);
  });
});
