/**
 * AccountingModule.masrafKdv.test.tsx: masraf KDV'sinin GERÇEK modüldeki bağlantısı ve gerçek indirme akışı (şartname «masraf-kdv»
 * MK4 / MK6). Sahte olan yalnız veri istemcisi (`dbClient`) ve ağ (`authFetch`). Veri uydurmadır.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import AccountingModule from './AccountingModule';
import { authFetch } from '../services/authFetch';
import { koleksiyonAyarla, sifirla } from '../hooks/useArkaPlanIsi.testDuzenegi';
import { kayit, basilanMetin, raporPdfKaydiKur, ornekLogoTaklidi } from '../test/raporPdfKaydi';

vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn(() => Promise.resolve()),
  getDocs: vi.fn(() => Promise.resolve({ docs: [] })),
  serverTimestamp: vi.fn(() => 'şimdi'),
}));
vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));

const simdi = new Date();
const [AY, YIL] = [simdi.getMonth() + 1, simdi.getFullYear()];
const TARIH = `${YIL}-${String(AY).padStart(2, '0')}-10`;
const fis = (id: string, veri: Record<string, unknown>) => ({ id, veri: { date: TARIH, aciklama: id, borc: 0, alacak: 0, ...veri } });
const HESAPLANAN = fis('hesaplanan', { alacakHesap: '391 - Hesaplanan KDV', alacak: 2000 });
const INDIRILECEK = fis('indirilecek', { debitHesap: '191 - İndirilecek KDV', borc: 750.5 });

const tutar = (toplam: number, bilinen = 1, bilinmeyen = 0) => ({ toplam, bilinen, bilinmeyen });
const VERI = {
  success: true, kdv: tutar(2000, 2), adet: 2, alanYok: 0, tarihsiz: 1, ayna: { cariHareketSayisi: 4 },
  kirilim: [{ tur: 5, kod: 'M-1', adet: 2, kdv: tutar(2000, 2) }],
};
const NOT_TARIHSIZ = '1 masraf faturasının tarihi okunamadı, hiçbir döneme girmedi.';
const NOT_ELLE = "Bu dönemde elle girilmiş 1 adet 191 fişi var; masraf KDV'si onlarda da varsa iki kez düşülür.";

/** Masraf KDV ucunun yanıtı; öteki bütün istekler boş 200. */
let masrafYaniti: () => Promise<Response>;
const json = (g: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(g), { status }));
const masrafIstekleri = () => vi.mocked(authFetch).mock.calls.map(c => String(c[0])).filter(u => u.includes('/api/reports/masraf-kdv'));

let csv: Blob | null = null;
raporPdfKaydiKur();
beforeEach(() => {
  sifirla();
  csv = null;
  masrafYaniti = () => json(VERI);
  vi.mocked(authFetch).mockReset();
  vi.mocked(authFetch).mockImplementation(u => String(u).includes('/api/reports/masraf-kdv') ? masrafYaniti() : json({}));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

interface Secenek { dil?: 'tr' | 'en'; rol?: string; oturum?: boolean; sekme?: string }
async function ac({ dil = 'tr', rol = 'Admin', oturum = true, sekme = 'kdv' }: Secenek = {}) {
  koleksiyonAyarla('journalEntries', [HESAPLANAN, INDIRILECEK]);
  const r = render(<AccountingModule orders={[]} currentLanguage={dil} isAuthenticated={oturum} userRole={rol} initialTab={sekme} />);
  await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); });
  return r;
}
const kart = () => document.querySelector('[data-masraf-kdv]');
async function pdf() {
  ornekLogoTaklidi();
  fireEvent.click(screen.getByRole('button', { name: /Beyanname PDF|Declaration PDF|Return PDF|PDF/ }));
  await waitFor(() => expect(kayit.ad).not.toBe(''), { timeout: 15_000 });
  return kayit.yazilar.map(y => y.metin);
}
async function csvIndir() {
  URL.createObjectURL = vi.fn((b: Blob) => { csv = b; return 'blob:deneme'; });
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  fireEvent.click(screen.getByRole('button', { name: /Excel \(CSV\)/ }));
  return (await csv!.text()).replace(/^﻿/, '').split('\n').map(s => s.replace(/"/g, ''));
}

describe('istek kapısı (MK4)', () => {
  it('KDV sekmesinde seçili yıl / ayla tek istek; kart veriyle çizilir', async () => {
    await ac();
    expect(masrafIstekleri()).toEqual([`/api/reports/masraf-kdv?yil=${YIL}&ay=${AY}`]);
    expect(kart()?.textContent).toContain('Hepsi indirilirse devreden KDV');
  });
  it('başka sekmede istek yok', async () => {
    await ac({ sekme: 'yevmiye' });
    expect(masrafIstekleri()).toEqual([]);
  });
  it('salt okunur Müdür (`isAuthenticated={false}`): istek yok, kart yok, belgede masraf satırı yok', async () => {
    await ac({ rol: 'Manager', oturum: false });
    expect(masrafIstekleri()).toEqual([]);
    expect(kart()).toBeNull();
    expect((await csvIndir()).join('\n')).not.toMatch(/Masraf|Hepsi/);
  });
  it('koleksiyonu okuyamayan rol: istek yok, kart yok', async () => {
    await ac({ rol: 'Sales' });
    expect(masrafIstekleri()).toEqual([]);
    expect(kart()).toBeNull();
  });
  it('oturumu açık Müdür: istek atılır', async () => {
    await ac({ rol: 'Manager' });
    expect(masrafIstekleri()).toHaveLength(1);
  });
});

const ESKI_CSV = [
  'KDV Beyannamesi Özeti', `Dönem;${AY}/${YIL}`, '', 'Kalem;Tutar',
  'Hesaplanan KDV;2000', 'İndirilecek KDV;750.5', 'Ödenecek/İade KDV;1249.5', '', 'Oran (%);Matrah;KDV',
];

describe('üç kart (MK5b)', () => {
  it('Hesaplanan, İndirilecek ve Ödenecek kartları masraf verisi gelince DEĞİŞMEZ', async () => {
    const ucKart = () => kart()!.previousElementSibling!.textContent;
    masrafYaniti = () => new Promise<Response>(() => {});
    await ac();
    const once = ucKart();
    expect(once).toContain('750,50');
    cleanup();
    masrafYaniti = () => json(VERI);
    await ac();
    expect(kart()?.textContent).toContain('Hepsi indirilirse devreden KDV');
    expect(ucKart()).toBe(once);
  });
});

describe('PDF ve CSV (MK6)', () => {
  it('kapalı: CSV bugünkü satır sırası ve değerleriyle aynı, etiketler Türkçe; PDF\'te masraf satırı ve notu yok', async () => {
    await ac({ rol: 'Sales' });
    const satirlar = await csvIndir();
    expect(satirlar.slice(0, ESKI_CSV.length)).toEqual(ESKI_CSV);
    expect(satirlar.join('\n')).not.toMatch(/Ozeti|Donem|Indirilecek|Odenecek|Iade|Masraf|Hepsi/);
    await pdf();
    expect(basilanMetin()).not.toMatch(/Masraf|Hepsi|191/);
  });
  it('tutarsız kayıt notu CSV\'de «kayıt tutarsız»', async () => {
    koleksiyonAyarla('journalEntries', [fis('okunamaz', { debitHesap: '191 - İndirilecek KDV', borc: 'bilinmez' })]);
    render(<AccountingModule orders={[]} currentLanguage="tr" isAuthenticated userRole="Sales" initialTab="kdv" />);
    await act(async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); });
    expect(await csvIndir()).toContain('Not;1 kayıt tutarsız');
  });
  it('veri: iki özet satırı (işaretli) ve notlar; arayüz EN iken belge Türkçe, ekran İngilizce', async () => {
    await ac({ dil: 'en' });
    expect(kart()?.textContent).toContain('Date could not be read for 1 expense invoice; it is in no period.');
    const satirlar = await csvIndir();
    const i = satirlar.indexOf('Ödenecek/İade KDV;1249.5');
    expect(satirlar.slice(i + 1, i + 6)).toEqual([
      "Masraf ve hizmet faturalarının KDV'si (toplama eklenmedi);2000",
      'Hepsi indirilirse ödenecek/iade KDV;-750.5',
      `Not;${NOT_TARIHSIZ}`, `Not;${NOT_ELLE}`, '',
    ]);
    const sira = await pdf();
    const j = sira.indexOf('Ödenecek/İade KDV');
    expect(sira.indexOf("Masraf ve hizmet faturalarının KDV'si (toplama eklenmedi)")).toBeGreaterThan(j);
    expect(sira).toContain('2.000,00 TL');
    expect(sira).toContain('-750,50 TL');
    expect(basilanMetin().replace(/\n/g, ' ')).toContain('tarihi okunamadı');
    expect(basilanMetin()).not.toMatch(/expense|invoice|VAT/);
  });
  it.each<[string, () => Promise<Response>, string]>([
    ['yukleniyor', () => new Promise<Response>(() => {}), "Masraf faturalarının KDV'si hesaplanıyor."],
    ['hata', () => json({}, 500), "Masraf faturalarının KDV'si alınamadı."],
    ['aynaBos', () => json({ ...VERI, ayna: { cariHareketSayisi: 0 } }), 'Mikro cari hareketleri henüz gelmedi.'],
  ])('%s: PDF\'te «—», CSV\'de boş hücre; 0 basılmaz', async (_hal, yanit, not) => {
    masrafYaniti = yanit;
    await ac();
    const satirlar = await csvIndir();
    expect(satirlar).toContain("Masraf ve hizmet faturalarının KDV'si (toplama eklenmedi);");
    expect(satirlar).toContain('Hepsi indirilirse ödenecek/iade KDV;');
    expect(satirlar).toContain(`Not;${not}`);
    const sira = await pdf();
    for (const etiket of ["Masraf ve hizmet faturalarının KDV'si (toplama eklenmedi)", 'Hepsi indirilirse ödenecek/iade KDV']) {
      expect(sira[sira.indexOf(etiket) + 1]).toBe('—');
    }
    expect(sira).toContain(not);
    expect(sira).not.toContain('0,00 TL');
  });
  it('kayıt yok: «Hepsi indirilirse» satırı yazılmaz, notu yazılır', async () => {
    masrafYaniti = () => json({ ...VERI, adet: 0, kdv: tutar(0, 0), kirilim: [], tarihsiz: 0 });
    await ac();
    const satirlar = await csvIndir();
    expect(satirlar).toContain("Masraf ve hizmet faturalarının KDV'si (toplama eklenmedi);0");
    expect(satirlar.join('\n')).not.toContain('Hepsi indirilirse');
    expect(satirlar).toContain('Not;Bu dönemde masraf ya da hizmet faturası yok.');
    expect(await pdf()).not.toContain('Hepsi indirilirse ödenecek/iade KDV');
  });
});
