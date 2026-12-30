/**
 * faturaEsle / hareketFaturasi — evrak numarasına basınca açılan fatura.
 * 2026-09-25 kullanıcı bildirimi: Fiyat Karşılaştırma → İşlem Detayı'nda "evraka basınca evrak detayları gelmiyor".
 * Eskiden başlık listesinde tekil eşleşme yoksa düğme hiç çıkmıyordu; artık fatura anahtarından başlıksız açılır.
 */
import { describe, it, expect } from 'vitest';
import { evrakFaturasi, faturaEsle, hareketFaturasi } from './faturaEsle';
import type { MikroFatura } from '../hooks/useMikroFaturalar';

const baslik = (p: Partial<MikroFatura>): MikroFatura => ({
  id: 'f1', faturaNo: '116', cariKod: '120.01', tarih: '2025-12-30', oranKarma: false, ebelgeTuru: -1, subeNo: NaN,
  tutar: 6048, kdv: 1008, matrah: 5040, oran: 20, yon: 'giden', seri: '', faturasiz: false, evrakTuru: 'satis', iade: false, ...p,
});

describe('hareketFaturasi', () => {
  it('başlık TEKİL eşleşirse başlıklı döner (tutar/KDV dolu, musteri = cari kodu — eski davranış)', () => {
    const f = hareketFaturasi([baslik({})], { evrakSira: '116', cariKod: '120.01', tarih: '2025-12-30' }, { seri: '', sira: '116', yon: 'giden' });
    expect(f?.tutar).toBe(6048);
    expect(f?.musteri).toBe('120.01');
    expect(f?.baslikYok).toBeUndefined();
  });

  it('başlık YOK (eski fatura, "Faturaları Çek" kapsamamış) → anahtardan başlıksız: kalemler Mikro\'dan, toplamlar bilinmiyor', () => {
    const f = hareketFaturasi([], { evrakSira: '128', cariKod: '320.05', tarih: '2025-11-26' }, { seri: '', sira: '128', yon: 'gelen' });
    expect(f).not.toBeNull();
    expect(f?.faturaNo).toBe('128');
    expect(f?.yon).toBe('gelen');
    expect(f?.baslikYok).toBe(true);
    expect(Number.isNaN(f?.tutar)).toBe(true);           // ₺0 DEĞİL — bilinmiyor
    expect(Number.isNaN(f?.kdv)).toBe(true);
    expect(f?.cariKod).toBe('320.05');
  });

  it('serili evrakta faturaNo "SERİ-SIRA" (MikroFaturaDetay seri/sırayı buradan böler)', () => {
    const f = hareketFaturasi([], { evrakSira: '12' }, { seri: 'F', sira: '12', yon: 'giden' });
    expect(f?.faturaNo).toBe('F-12');
  });

  it('başlık eşleşti ama YÖNÜ hareketin faturasıyla çelişiyor → başlık KULLANILMAZ, anahtardan açılır', () => {
    const f = hareketFaturasi([baslik({ yon: 'gelen' })], { evrakSira: '116', cariKod: '120.01', tarih: '2025-12-30' }, { seri: '', sira: '116', yon: 'giden' });
    expect(f?.baslikYok).toBe(true);
    expect(f?.yon).toBe('giden');
  });

  it('hareket fatura DEĞİL (irsaliye — anahtar null) ve başlık da yok → null (düğme yok)', () => {
    expect(hareketFaturasi([], { evrakSira: '5', cariKod: '120.01' }, null)).toBeNull();
  });

  it('birden çok başlık eşleşirse (belirsiz) başlık seçilmez — anahtar varsa başlıksız açılır', () => {
    const iki = [baslik({ id: 'a' }), baslik({ id: 'b' })];
    expect(faturaEsle(iki, { evrakSira: '116', cariKod: '120.01', tarih: '2025-12-30' })).toBeNull();
    expect(hareketFaturasi(iki, { evrakSira: '116', cariKod: '120.01', tarih: '2025-12-30' }, { seri: '', sira: '116', yon: 'giden' })?.baslikYok).toBe(true);
  });
});

// ── Belge no (2026-10-10: fatura detay penceresinin «Belge No» satırı) ───────────────────────────────────────────────
// `MikroFaturaDetayVerisi.belgeNo` ZORUNLU anahtardır (derleyici çiti): iki dal da alanı AÇIKÇA yazar. Başlıklı dal başlığın
// (mikroFaturalar — `cha_belge_no`) değerini taşır; başlıksız dalda kaynak yok (stok hareketi belge no taşımıyor) → undefined.
describe('hareketFaturasi — belgeNo iki dalda da taşınır', () => {
  const olcut = { evrakSira: '116', cariKod: '120.01', tarih: '2025-12-30' };
  const anahtar = { seri: '', sira: '116', yon: 'giden' as const };

  it('başlıklı dal: başlığın belgeNo\'su aynen geçer', () => {
    const f = hareketFaturasi([baslik({ belgeNo: 'SZN2026000001284' })], olcut, anahtar);
    expect(f?.baslikYok).toBeUndefined();
    expect(f?.belgeNo).toBe('SZN2026000001284');
  });

  it('başlıklı dal, başlıkta belge no yok (eski doküman / Mikro\'da boş): anahtar VAR, değer undefined', () => {
    const f = hareketFaturasi([baslik({})], olcut, anahtar);
    expect(f).not.toBeNull();
    expect(Object.keys(f ?? {})).toContain('belgeNo');
    expect(f?.belgeNo).toBeUndefined();
  });

  it('başlıksız dal: anahtar VAR, değer undefined — başka faturanın belge no\'su SIZMAZ', () => {
    // Listede aynı sıra numaralı ama YÖNÜ ters bir başlık var (alış ve satış aynı evrak numarasını kullanabiliyor): kullanılmaz.
    const f = hareketFaturasi([baslik({ yon: 'gelen', belgeNo: 'TEDARIKCI-9' })], olcut, anahtar);
    expect(f?.baslikYok).toBe(true);
    expect(Object.keys(f ?? {})).toContain('belgeNo');
    expect(f?.belgeNo).toBeUndefined();
  });
});

// ── Kart dökümünden açılan fatura: tam anahtar (seri + sıra + yön) ──────────────────────────────────────────────────
describe('evrakFaturasi', () => {
  const adlar = new Map([['120.01', 'Örnek Cari A']]);
  const b = (p: Partial<MikroFatura> = {}) => baslik({ faturaNo: 'ORN-7', seri: 'ORN', cariKod: '120.01', tarih: '2026-03-09', tutar: 1200, kdv: 200, matrah: 1000, belgeNo: 'ORN-BELGE-1', ...p });
  const anahtar = { seri: 'ORN', sira: '7', yon: 'giden' } as const;
  const ek = { tarih: '2026-03-09' };
  const basliksiz = (f: ReturnType<typeof evrakFaturasi>) => [f?.baslikYok, f?.ortakAnahtar];

  it('tam anahtar, tek başlık → başlıklı: tutar dolu, cari adı, belge no başlıktan', () => {
    const f = evrakFaturasi([b()], anahtar, { ...ek, belgeNo: 'ORN-BASKA' }, adlar);
    expect([f?.id, f?.tutar, f?.musteri, f?.belgeNo, f?.baslikYok, f?.ortakAnahtar]).toEqual(['f1', 1200, 'Örnek Cari A', 'ORN-BELGE-1', undefined, undefined]);
  });
  it('cari adı yoksa cari kodu, o da yoksa «—»; tek başlığın ortak anahtar değeri korunur', () => {
    expect(evrakFaturasi([b({ cariKod: '120.99' })], anahtar, ek, adlar)?.musteri).toBe('120.99');
    expect(evrakFaturasi([b({ cariKod: '' })], anahtar, ek, adlar)?.musteri).toBe('—');
    expect(evrakFaturasi([b({ ortakAnahtar: true })], anahtar, ek, adlar)?.ortakAnahtar).toBe(true);
  });
  it('serisiz evrakta yalnız sıra', () => {
    expect(evrakFaturasi([b({ faturaNo: '7', seri: '' })], { ...anahtar, seri: '' }, ek, adlar)?.tutar).toBe(1200);
  });
  it('aynı sıra ve gün, BAŞKA seri → seçilmez, ortak anahtar yazılmaz', () => {
    expect(basliksiz(evrakFaturasi([b({ faturaNo: 'BSK-7', seri: 'BSK' })], anahtar, ek, adlar))).toEqual([true, undefined]);
  });
  it('aynı anahtar ters yön → seçilmez', () => {
    expect(basliksiz(evrakFaturasi([b({ yon: 'gelen' })], anahtar, ek, adlar))).toEqual([true, undefined]);
  });
  it('aynı anahtar iki yıl → günü tutan başlık, ortak anahtar', () => {
    const f = evrakFaturasi([b({ id: 'eski', tarih: '2025-03-09' }), b({ id: 'yeni' })], anahtar, ek, adlar);
    expect([f?.id, f?.baslikYok, f?.ortakAnahtar]).toEqual(['yeni', undefined, true]);
  });
  it('aynı anahtar aynı gün iki başlık → başlıksız ve ortak anahtar', () => {
    expect(basliksiz(evrakFaturasi([b({ id: 'a' }), b({ id: 'b' })], anahtar, ek, adlar))).toEqual([true, true]);
  });
  it('iki başlık, günü ikisi de tutmuyor, cari yalnız birini tutuyor → o başlık', () => {
    const iki = [b({ id: 'a', tarih: '2026-03-01' }), b({ id: 'b', tarih: '2026-03-02', cariKod: '120.02' })];
    expect(evrakFaturasi(iki, anahtar, { ...ek, cariKod: '120.02' }, adlar)?.id).toBe('b');
  });
  it('tek aday ama cari kodu farklı → başlıksız ve ortak anahtar', () => {
    expect(basliksiz(evrakFaturasi([b()], anahtar, { ...ek, cariKod: '120.02' }, adlar))).toEqual([true, true]);
  });
  it('tek aday ama başka yıl → başlıksız ve ortak anahtar', () => {
    expect(basliksiz(evrakFaturasi([b({ tarih: '2025-03-09' })], anahtar, ek, adlar))).toEqual([true, true]);
  });
  it('başlık yok → başlıksız: belge no, cari adı, tarih ve cari kodu ek bilgiden; tutarlar bilinmiyor', () => {
    const f = evrakFaturasi([], anahtar, { ...ek, cariKod: '120.01', belgeNo: 'ORN-BELGE-2' }, adlar);
    expect([f?.faturaNo, f?.yon, f?.belgeNo, f?.musteri, f?.tarih, f?.cariKod]).toEqual(['ORN-7', 'giden', 'ORN-BELGE-2', 'Örnek Cari A', '2026-03-09', '120.01']);
    expect([f?.tutar, f?.kdv, f?.matrah].map(Number.isNaN)).toEqual([true, true, true]);
    expect(basliksiz(f)).toEqual([true, undefined]);
  });
  it('hareket günü fatura gününden farklı ama aynı yılda ve tek → başlıklı', () => {
    expect(evrakFaturasi([b({ tarih: '2026-04-20' })], anahtar, ek, adlar)?.tutar).toBe(1200);
  });
  it('iki tarihte de yıl yoksa yıl tutmuyor sayılır', () => {
    expect(basliksiz(evrakFaturasi([b({ tarih: '' })], anahtar, { tarih: '' }, adlar))).toEqual([true, true]);
  });
  it('sıra boş → null', () => {
    expect(evrakFaturasi([b()], { ...anahtar, sira: '' }, ek, adlar)).toBeNull();
  });
});
