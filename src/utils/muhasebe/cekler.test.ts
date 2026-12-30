/**
 * cekler.test.ts — Çekler sekmesinin saf yardımcıları: form tipi, etiketler, form ↔ kayıt, kayıt gövdesi, CSV satırı.
 * ÖNCE YAZILDI. Test verisi uydurmadır.
 *
 * Sözleşmenin özü: güncelleme BİRLEŞTİREREK yazdığı için alan yalnız açık `null` ile silinir; bilinmeyen tür / durum
 * yazılmaz (eski değer korunur); ciro alanları yalnız «Ciro Edildi» durumunda dolu olabilir.
 */
import { describe, it, expect } from 'vitest';
import {
  belgeTuruEtiketi, bilinenDurum, bosCekFormu, cekCsvSatiri, cekDurumEtiketi, cekKayitGovdesi, durumSecenekleri,
  kayittanForma, turDegistir, type CekFormu,
} from './cekler';
import { ac } from '../../i18n/accounting';
import type { Check } from '../../types';

const tr = ac('tr');
const en = ac('en');
const SIMDI = new Date(2026, 2, 5, 0, 30); // yerel 05.03.2026 00:30 (UTC gününe kaymamalı)

/** Yeni alanları olmayan eski biçimli kayıt. */
const ESKI: Check = {
  id: 'k1', checkNo: 'ORN-1', bankName: 'Örnek Banka', amount: 100, dueDate: '2026-04-10', drawer: 'Örnek Borçlu',
  type: 'Alınan', status: 'Aktif',
};
/** Tip dışı ham kayıt (canlıda `null` / eksik / yabancı değer gelebilir). */
const ham = (alanlar: Record<string, unknown>) => alanlar as unknown as Partial<Check>;
const form = (ustune: Partial<CekFormu> = {}): CekFormu => ({ ...bosCekFormu(SIMDI), checkNo: 'ORN-1', amount: 100, ...ustune });
const CIRO = { status: 'Ciro Edildi', ciroEdilen: 'Örnek Tedarikçi', ciroTarihi: '2026-03-01' } as const;
const YENI = false;
const DUZENLEME = true;

describe('bosCekFormu', () => {
  it('bugünkü başlangıç değerleri; yalnız yeni metin alanları boş', () => {
    expect(bosCekFormu(SIMDI)).toEqual({
      checkNo: '', bankName: '', amount: 0, dueDate: '2026-03-05', drawer: '', type: 'Alınan', status: 'Aktif',
      belgeTuru: 'cek', alinanKisi: '', not: '', ciroEdilen: '', ciroTarihi: '', alinanKisiCariKod: '', ciroEdilenCariKod: '',
    });
  });
  it('saat verilmezse bugünün tarihi', () => {
    expect(bosCekFormu().dueDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('durum kümesi ve etiketi (tür × durum)', () => {
  it('«Alınan» beş durum', () => {
    expect(durumSecenekleri('Alınan')).toEqual(['Aktif', 'Bankada', 'Ciro Edildi', 'Tahsil Edildi', 'İade']);
    expect(durumSecenekleri('Alınan').map(d => cekDurumEtiketi(tr, 'Alınan', d)))
      .toEqual(['Elde', 'Bankada (tahsilde)', 'Ciro Edildi', 'Tahsil Edildi', 'İade']);
  });
  it('«Verilen» yalnız üç durum', () => {
    expect(durumSecenekleri('Verilen')).toEqual(['Aktif', 'Tahsil Edildi', 'İade']);
    expect(durumSecenekleri('Verilen').map(d => cekDurumEtiketi(tr, 'Verilen', d))).toEqual(['Açık', 'Ödendi', 'İade']);
  });
  it('bilinmeyen / eksik tür «Alınan» kümesini kullanır', () => {
    for (const tur of ['Teminat', '', undefined, null]) {
      expect(durumSecenekleri(tur)).toEqual(durumSecenekleri('Alınan'));
      expect(cekDurumEtiketi(tr, tur, 'Aktif')).toBe('Elde');
    }
  });
  it('bilinmeyen / eksik durum ve türün kümesinde olmayan durum «—»', () => {
    for (const durum of ['Protesto', '', undefined, null]) expect(cekDurumEtiketi(tr, 'Alınan', durum)).toBe('—');
    expect(cekDurumEtiketi(tr, 'Verilen', 'Ciro Edildi')).toBe('—');
    expect(cekDurumEtiketi(tr, 'Verilen', 'Bankada')).toBe('—');
    expect(bilinenDurum('Verilen', 'Ciro Edildi')).toBe('');
    expect(bilinenDurum('Alınan', 'Ciro Edildi')).toBe('Ciro Edildi');
  });
  it('İngilizce etiketler sözlükten gelir', () => {
    expect(cekDurumEtiketi(en, 'Alınan', 'Aktif')).toBe('On hand');
    expect(cekDurumEtiketi(en, 'Verilen', 'Tahsil Edildi')).toBe('Paid');
  });
  it('belge türü etiketi: alan yoksa ya da yabancıysa çek', () => {
    expect(belgeTuruEtiketi(tr, 'senet')).toBe('Senet');
    for (const v of ['cek', undefined, null, 'x']) expect(belgeTuruEtiketi(tr, v)).toBe('Çek');
    expect(belgeTuruEtiketi(en, 'senet')).toBe('Promissory note');
  });
});

describe('kayittanForma', () => {
  it('eski biçimli kayıt: mevcut alanlar aynen, yeni alanlar boş, belge türü çek', () => {
    expect(kayittanForma(ESKI)).toEqual({
      checkNo: 'ORN-1', bankName: 'Örnek Banka', amount: 100, dueDate: '2026-04-10', drawer: 'Örnek Borçlu',
      type: 'Alınan', status: 'Aktif', belgeTuru: 'cek', alinanKisi: '', not: '', ciroEdilen: '', ciroTarihi: '',
      alinanKisiCariKod: '', ciroEdilenCariKod: '',
    });
  });
  it('yeni alanlar forma taşınır; `null` boş sayılır', () => {
    const dolu = kayittanForma({ ...ESKI, ...CIRO, belgeTuru: 'senet', alinanKisi: 'Örnek Kişi', not: 'Örnek not' });
    expect(dolu).toMatchObject({ ...CIRO, belgeTuru: 'senet', alinanKisi: 'Örnek Kişi', not: 'Örnek not' });
    const bos = kayittanForma(ham({ ...ESKI, belgeTuru: null, alinanKisi: null, not: null, ciroEdilen: null, ciroTarihi: null }));
    expect(bos).toMatchObject({ belgeTuru: 'cek', alinanKisi: '', not: '', ciroEdilen: '', ciroTarihi: '' });
  });
  it('bilinmeyen / eksik tür ve durum boş değer olur', () => {
    expect(kayittanForma(ham({ id: 'k', type: 'Teminat', status: 'Protesto' }))).toMatchObject({ type: '', status: '' });
    expect(kayittanForma(ham({ id: 'k' }))).toMatchObject({ type: '', status: '', checkNo: '', bankName: '', dueDate: '', drawer: '' });
  });
  it('tutarı olmayan / sayı olmayan kayıt formda BOŞ tutar (0 değil)', () => {
    for (const amount of [undefined, null, NaN, Infinity, '100']) {
      expect(kayittanForma(ham({ id: 'k', amount })).amount).toBe('');
    }
    expect(kayittanForma(ham({ id: 'k', amount: 0 })).amount).toBe(0);
  });
  it('(h) «Verilen» + saklı «Ciro Edildi» bilinmeyen sayılır', () => {
    expect(kayittanForma({ ...ESKI, type: 'Verilen', ...CIRO })).toMatchObject({ type: 'Verilen', status: '' });
  });
});

describe('cekKayitGovdesi', () => {
  it('(a) yeni kayıtta boş yeni metin alanları yok, `belgeTuru` var', () => {
    const g = cekKayitGovdesi(form({ alinanKisi: '   ', not: '' }), YENI);
    expect(Object.keys(g).sort()).toEqual(['amount', 'bankName', 'belgeTuru', 'checkNo', 'drawer', 'dueDate', 'status', 'type']);
    expect(g.belgeTuru).toBe('cek');
    expect(cekKayitGovdesi(form({ belgeTuru: 'senet' }), YENI).belgeTuru).toBe('senet');
  });
  it('dolu yeni metin alanları kırpılarak yazılır', () => {
    const g = cekKayitGovdesi(form({ ...CIRO, alinanKisi: '  Örnek Kişi ', not: ' Örnek not\n', ciroEdilen: ' Örnek Tedarikçi ' }), YENI);
    expect(g).toMatchObject({ alinanKisi: 'Örnek Kişi', not: 'Örnek not', ciroEdilen: 'Örnek Tedarikçi', ciroTarihi: '2026-03-01' });
  });
  it('(b) düzenlemede boş not ve «kimden» açık `null` (alan kayıtta hiç yokken de)', () => {
    const g = cekKayitGovdesi(kayittanForma(ESKI), DUZENLEME);
    expect(g).toEqual({
      checkNo: 'ORN-1', bankName: 'Örnek Banka', amount: 100, dueDate: '2026-04-10', drawer: 'Örnek Borçlu',
      type: 'Alınan', status: 'Aktif', belgeTuru: 'cek', alinanKisi: null, not: null, ciroEdilen: null, ciroTarihi: null,
      alinanKisiCariKod: null, ciroEdilenCariKod: null,
    });
    expect(cekKayitGovdesi(form({ not: '  ' }), DUZENLEME).not).toBeNull();
  });
  it('(c) düzenlemede durum «Ciro Edildi»den çıkınca ciro alanları `null`', () => {
    const f: CekFormu = { ...kayittanForma({ ...ESKI, ...CIRO }), status: 'Tahsil Edildi' };
    expect(cekKayitGovdesi(f, DUZENLEME)).toMatchObject({ status: 'Tahsil Edildi', ciroEdilen: null, ciroTarihi: null });
  });
  it('«Ciro Edildi» iken boş parça: yeni kayıtta yok, düzenlemede `null`', () => {
    const f = form({ status: 'Ciro Edildi', ciroEdilen: 'Örnek Tedarikçi', ciroTarihi: '' });
    const yeni = cekKayitGovdesi(f, YENI);
    expect(yeni.ciroEdilen).toBe('Örnek Tedarikçi');
    expect(yeni).not.toHaveProperty('ciroTarihi');
    expect(cekKayitGovdesi(f, DUZENLEME)).toMatchObject({ ciroEdilen: 'Örnek Tedarikçi', ciroTarihi: null });
  });
  it('(d) YENİ kayıtta ciro girdisi doldurulup durum «Elde»ye çevrilirse ciro alanı YOK', () => {
    const g = cekKayitGovdesi(form({ ...CIRO, status: 'Aktif' }), YENI);
    expect(g).not.toHaveProperty('ciroEdilen');
    expect(g).not.toHaveProperty('ciroTarihi');
  });
  it('(e) bilinmeyen durum seçilmeden: `status` yok, ciro alanlarına dokunulmaz', () => {
    const f = kayittanForma(ham({ ...ESKI, ...CIRO, status: 'Protesto' }));
    for (const duzenleme of [YENI, DUZENLEME]) {
      const g = cekKayitGovdesi(f, duzenleme);
      expect(g).not.toHaveProperty('status');
      expect(g).not.toHaveProperty('ciroEdilen');
      expect(g).not.toHaveProperty('ciroTarihi');
    }
  });
  it('(f) bilinmeyen / eksik tür seçilmeden: `type` yok', () => {
    for (const type of ['Teminat', undefined]) {
      expect(cekKayitGovdesi(kayittanForma(ham({ ...ESKI, type })), DUZENLEME)).not.toHaveProperty('type');
    }
  });
  it('(g) tür «Verilen»e çevrilince durum «Açık»a döner, ciro alanları `null` / yok', () => {
    for (const status of ['Bankada', 'Ciro Edildi'] as const) {
      const f = turDegistir(form({ ...CIRO, status }), 'Verilen');
      expect(f).toMatchObject({ type: 'Verilen', status: 'Aktif' });
      expect(cekKayitGovdesi(f, DUZENLEME)).toMatchObject({ type: 'Verilen', status: 'Aktif', ciroEdilen: null, ciroTarihi: null });
      expect(cekKayitGovdesi(f, YENI)).not.toHaveProperty('ciroEdilen');
    }
  });
  it('tür değişimi öteki durumlara dokunmaz', () => {
    for (const status of ['Aktif', 'Tahsil Edildi', 'İade', ''] as const) {
      expect(turDegistir(form({ status }), 'Verilen').status).toBe(status);
    }
    expect(turDegistir(form({ type: 'Verilen', status: 'Aktif' }), 'Alınan')).toMatchObject({ type: 'Alınan', status: 'Aktif' });
  });
  it('(h) «Verilen» + saklı «Ciro Edildi» kaydı değiştirilmeden: durum ve ciro alanları gövdede yok', () => {
    const g = cekKayitGovdesi(kayittanForma({ ...ESKI, type: 'Verilen', ...CIRO }), DUZENLEME);
    expect(g.type).toBe('Verilen');
    expect(g).not.toHaveProperty('status');
    expect(g).not.toHaveProperty('ciroEdilen');
    expect(g).not.toHaveProperty('ciroTarihi');
  });
  it('(i) mevcut yedi alan bugünkü biçimde: kırpılmaz, boş metin yazılır', () => {
    const g = cekKayitGovdesi(form({ checkNo: ' ORN-1 ', bankName: '', drawer: '  ', dueDate: '' }), YENI);
    expect(g).toMatchObject({ checkNo: ' ORN-1 ', bankName: '', amount: 100, dueDate: '', drawer: '  ', type: 'Alınan', status: 'Aktif' });
  });
});

describe('(j) cekCsvSatiri', () => {
  it('eski altı sütunun ardından altı yeni sütun; etiketlerle', () => {
    const c: Check = { ...ESKI, ...CIRO, belgeTuru: 'senet', alinanKisi: 'Örnek Kişi', not: 'Örnek not' };
    expect(cekCsvSatiri(tr, c)).toEqual([
      'ORN-1', 'Örnek Banka', 100, '2026-04-10', 'Örnek Borçlu', 'Alınan',
      'Senet', 'Ciro Edildi', 'Örnek Kişi', 'Örnek Tedarikçi', '2026-03-01', 'Örnek not',
    ]);
  });
  it('eksik / `null` değer boş hücre; alan yoksa «Çek», bilinmeyen durum boş', () => {
    const satir = cekCsvSatiri(tr, ham({ id: 'k', amount: null, alinanKisi: null, not: null }) as Check);
    expect(satir).toEqual(['', '', '', '', '', '', 'Çek', '', '', '', '', '']);
  });
});
