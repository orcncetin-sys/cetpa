/**
 * CariSecici.test.tsx — çek formunun cari seçicisi (şartname `.wf/SARTNAME-cek-cari-secimi.md` CC1, CC4).
 * Örnek veri uydurmadır.
 */
import { describe, it, expect, vi } from 'vitest';
import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import CariSecici, { cariAltSatiri, cariSecenekleri, cariSuz, type CariKaynagi } from './CariSecici';
import { ac } from '../../i18n/accounting';

const CARILER: CariKaynagi[] = [
  { name: 'İmge Örnek Yapı', taxNo: '1111111111', mikroCariKod: 'ORN.001' },
  { name: 'Deneme İnşaat', company: 'Deneme Grubu' },
  { name: 'Uydurma Boya' },
];

const degisti = vi.fn();
function Duzenek({ cariler = CARILER, ad: ilkAd = '', kod: ilkKod = '', dil = 'tr' }:
  { cariler?: CariKaynagi[]; ad?: string; kod?: string; dil?: 'tr' | 'en' }) {
  const [deger, setDeger] = useState({ ad: ilkAd, kod: ilkKod });
  const t = ac(dil);
  return (
    <>
      <label htmlFor="cari">Cari</label>
      <CariSecici id="cari" ad={deger.ad} kod={deger.kod} cariler={cariler} dil={dil} className=""
        kodsuzNotu={t.cek_cari_kodsuz} dahaFazlaMetni={t.cek_cari_daha_fazla}
        onSec={(ad, kod) => { degisti(ad, kod); setDeger({ ad, kod }); }} />
      <button type="button">dışarı</button>
    </>
  );
}
const kutu = () => screen.getByRole('combobox') as HTMLInputElement;
const yaz = (v: string) => { fireEvent.focus(kutu()); fireEvent.change(kutu(), { target: { value: v } }); };
const adlar = () => screen.queryAllByRole('option').map(o => o.firstElementChild?.textContent ?? o.textContent);
const tus = (key: string) => fireEvent.keyDown(kutu(), { key });

describe('cariAltSatiri — kişi adıyla girilmiş müşteride firma görünür', () => {
  const alt = (c: CariKaynagi) => cariAltSatiri(cariSecenekleri([c])[0]);
  it('firma, vergi no ve cari kodu sırayla; kodu ve vergi nosu olmayanda yalnız firma', () => {
    expect(alt({ name: 'Örnek Kişi', company: ' Örnek Yapı ', taxNo: '1111111111', mikroCariKod: 'ORN.001' }))
      .toBe('Örnek Yapı · 1111111111 · ORN.001');
    expect(alt({ name: 'Örnek Kişi', company: 'Örnek Yapı' })).toBe('Örnek Yapı');
  });
  it('firma adın içinde geçiyorsa (Türkçe küçük harfle) yinelenmez; hiçbiri yoksa boş', () => {
    expect(alt({ name: 'İMGE ISI', unvan2: 'SANAYİ', company: 'İmge Isı', mikroCariKod: 'K1' })).toBe('K1');
    expect(alt({ name: 'Uydurma Boya' })).toBe('');
  });
  it('listede basılır', () => {
    render(<Duzenek cariler={[{ name: 'Örnek Kişi', company: 'Örnek Yapı' }]} />);
    fireEvent.focus(kutu());
    expect(screen.getByRole('option')).toHaveTextContent('Örnek KişiÖrnek Yapı');
  });
});

describe('cariSecenekleri — tekilleştirme', () => {
  const ozet = (k: CariKaynagi[]) => cariSecenekleri(k).map(s => [s.tamAd, s.cariKod, s.kayitlar.length]);

  it('aynı cari kodu tek satır; ad ilk kaydın', () => {
    expect(ozet([{ name: 'Örnek A', mikroCariKod: 'K1' }, { name: 'Örnek A Eski', mikroCariKod: 'K1' }]))
      .toEqual([['Örnek A', 'K1', 2]]);
  });
  it('aynı vergi nolu iki ayrı kod iki satır', () => {
    expect(ozet([{ name: 'Örnek A', taxNo: '1234567890', mikroCariKod: 'K1' }, { name: 'Örnek A', taxNo: '1234567890', mikroCariKod: 'K2' }]))
      .toEqual([['Örnek A', 'K1', 1], ['Örnek A', 'K2', 1]]);
  });
  it('kodsuz kayıt, vergi nosu TEK kodlu satırla eşleşirse ona katılır; görünen ad ilk kaydın', () => {
    expect(ozet([{ name: 'Elle Ad', taxNo: '1234567890' }, { name: 'Mikro Ad', taxNo: '1234567890', mikroCariKod: 'K1' }]))
      .toEqual([['Elle Ad', 'K1', 2]]);
  });
  it('kodlu carinin vergi nosu boşluklu yazılmış olsa da kodsuz kayıt ona katılır', () => {
    expect(ozet([{ name: 'Mikro Ad', taxNo: '123 456 7890', mikroCariKod: 'K1' }, { name: 'Elle Ad', taxNo: '1234567890' }]))
      .toEqual([['Mikro Ad', 'K1', 2]]);
  });
  it('birden çok kodlu satırla eşleşen kodsuz ayrı kalır; kodsuzlar kendi aralarında birleşir', () => {
    expect(ozet([
      { name: 'A', taxNo: '1234567890', mikroCariKod: 'K1' }, { name: 'B', taxNo: '1234567890', mikroCariKod: 'K2' },
      { name: 'C', taxNo: '1234567890' }, { name: 'D', taxNo: '1234567890' },
    ])).toEqual([['A', 'K1', 1], ['B', 'K2', 1], ['C', '', 2]]);
  });
  it('kodsuzlar vergi noyla birleşir; kodu da vergi nosu da olmayan birleşmez', () => {
    expect(ozet([{ name: 'A', taxNo: '2345678901' }, { name: 'B', taxNo: '2345678901' }, { name: 'C' }, { name: 'C' }]))
      .toEqual([['A', '', 2], ['C', '', 1], ['C', '', 1]]);
  });
  it.each(['11111111111', '0000000000', '12345'])('yer tutucu ya da eksik vergi no («%s») farklı kişileri birleştirmez', taxNo => {
    expect(ozet([{ name: 'A', taxNo, mikroCariKod: 'K1' }, { name: 'B', taxNo }, { name: 'C', taxNo }]))
      .toEqual([['A', 'K1', 1], ['B', '', 1], ['C', '', 1]]);
  });
  it('adsız cari («—» / boş) listede yok', () => {
    expect(cariSecenekleri([{ name: '—', mikroCariKod: 'K1' }, { name: '  ' }])).toEqual([]);
  });
  it('arama birleşen kayıtların hepsine bakar', () => {
    const s = cariSecenekleri([{ name: 'İlk Ad', mikroCariKod: 'K1' }, { name: 'Öteki Ad', mikroCariKod: 'K1' }]);
    expect(cariSuz(s, 'oteki').map(x => x.tamAd)).toEqual(['İlk Ad']);
  });
});

describe('arama', () => {
  it.each(['imge', 'İMGE', 'İmge', 'yapi', '1111111111', 'orn.001'])('«%s» bulur', sorgu => {
    render(<Duzenek />);
    yaz(sorgu);
    expect(adlar()).toEqual(['İmge Örnek Yapı']);
  });
  it('firma adından da bulur; sonuç yoksa iletisi var', () => {
    render(<Duzenek />);
    yaz('grubu');
    expect(adlar()).toEqual(['Deneme İnşaat']);
    yaz('yokboyle');
    expect(adlar()).toEqual(['Arama sonucu bulunamadı.']);
  });
  it('açık liste klavye odağı almaz (Tab sonraki alana geçer)', () => {
    render(<Duzenek />);
    yaz('imge');
    expect(screen.getByRole('listbox').getAttribute('tabindex')).toBe('-1');
  });
  it('satırda ad, altında vergi no ve cari kodu', () => {
    render(<Duzenek />);
    yaz('imge');
    expect(screen.getByRole('option').textContent).toBe('İmge Örnek Yapı1111111111 · ORN.001');
  });
  it.each([['tr', '+ 1 cari daha, aramayı daraltın'], ['en', '+ 1 more accounts, narrow your search']] as const)(
    '%s: en çok 20 sonuç, fazlası not', (dil, not) => {
      render(<Duzenek dil={dil} cariler={Array.from({ length: 21 }, (_, i) => ({ name: `Örnek ${i}` }))} />);
      fireEvent.focus(kutu());
      const secenekler = screen.getAllByRole('option');
      expect(secenekler).toHaveLength(21);
      expect(secenekler[20].textContent).toBe(not);
    });
});

describe('yalnız listeden', () => {
  it('serbest metin değeri değiştirmez; odak çıkınca son seçim döner', () => {
    degisti.mockClear();
    render(<Duzenek ad="Eski Serbest Ad" />);
    yaz('başka bir şey');
    tus('Enter');
    fireEvent.blur(kutu());
    expect(kutu().value).toBe('Eski Serbest Ad');
    expect(degisti).not.toHaveBeenCalled();
  });
  it('kutuyu boşaltıp çıkmak seçimi silmez', () => {
    degisti.mockClear();
    render(<Duzenek ad="Uydurma Boya" />);
    yaz('');
    fireEvent.blur(kutu());
    expect(kutu().value).toBe('Uydurma Boya');
    expect(degisti).not.toHaveBeenCalled();
  });
  it('seçim ad ile kodu birlikte verir; «Temizle» ikisini de boşaltır', () => {
    degisti.mockClear();
    render(<Duzenek />);
    expect(screen.queryByRole('button', { name: 'Temizle' })).toBeNull();
    yaz('imge');
    fireEvent.mouseDown(screen.getByRole('option'));
    expect(degisti).toHaveBeenLastCalledWith('İmge Örnek Yapı', 'ORN.001');
    expect(kutu().value).toBe('İmge Örnek Yapı');
    expect(screen.queryByRole('listbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Temizle' }));
    expect(degisti).toHaveBeenLastCalledWith('', '');
    expect(kutu().value).toBe('');
  });
  it.each([['tr', 'Mikro cari koduna bağlı değil.'], ['en', 'Not linked to a Mikro account code.']] as const)(
    '%s: dolu ad + boş kodda not var, kodluda yok', (dil, not) => {
      render(<Duzenek dil={dil} />);
      expect(screen.queryByText(not)).toBeNull();
      yaz('uydurma');
      fireEvent.mouseDown(screen.getByRole('option'));
      expect(screen.getByText(not)).toBeInTheDocument();
      expect(kutu()).toHaveAccessibleDescription(not);
      yaz('imge');
      fireEvent.mouseDown(screen.getByRole('option'));
      expect(screen.queryByText(not)).toBeNull();
    });
  it('EN «Clear» düğmesi', () => {
    render(<Duzenek dil="en" ad="Uydurma Boya" />);
    expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
  });
});

describe('klavye', () => {
  it('↓ / ↑ / Enter seçer; aria etkin seçeneği gösterir', () => {
    degisti.mockClear();
    render(<Duzenek />);
    fireEvent.focus(kutu());
    expect(kutu()).toHaveAttribute('aria-expanded', 'true');
    expect(kutu()).not.toHaveAttribute('aria-activedescendant');
    tus('ArrowDown'); tus('ArrowDown'); tus('ArrowUp');
    expect(kutu()).toHaveAttribute('aria-activedescendant', 'cari-secenek-0');
    tus('ArrowDown');
    tus('Enter');
    expect(degisti).toHaveBeenCalledWith('Deneme İnşaat', '');
    expect(kutu()).toHaveAttribute('aria-expanded', 'false');
  });
  it('Escape yalnız listeyi kapatır; kapalıyken olay dışarı geçer', () => {
    const disari = vi.fn();
    render(<div ref={el => el?.addEventListener('keydown', disari)}><Duzenek ad="Uydurma Boya" /></div>);
    yaz('imge');
    tus('Escape');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(kutu().value).toBe('Uydurma Boya');
    expect(disari).not.toHaveBeenCalled();
    tus('Escape');
    expect(disari).toHaveBeenCalledTimes(1);
  });
});
