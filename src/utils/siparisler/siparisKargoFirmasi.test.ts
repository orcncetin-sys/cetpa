/**
 * siparisKargoFirmasi.test.ts: kargo firması girildiği yerden okunur (onarım turu 3, O3-1, 08.12.2026).
 *
 * Kargo firması sevkiyat kaydına (`shipments.cargoFirm`) giriliyor; siparişteki `cargoCompany` alanını yalnız Shopify eşlemesi
 * yazıyor. Ekranlar yalnız siparişteki alanı okuyordu: «Kargo Firması Performansı» kartı görünmüyor, KPI'da tek satır
 * «Bilinmiyor», dışa aktarımda sütun boş.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { siparisKargoFirmasi } from './siparisKargoFirmasi';

const sevk = (ek: Record<string, unknown>) => ({ id: 's', orderId: 'o1', cargoFirm: '', status: 'Pending', date: '2026-12-01', ...ek });

describe('siparisKargoFirmasi', () => {
  it('Shopify siparişi: siparişin kendi `cargoCompany` değeri (sevkiyat varsa da önce o)', () => {
    expect(siparisKargoFirmasi({ id: 'o1', cargoCompany: 'Yurtiçi Kargo' }, [sevk({ cargoFirm: 'Aras Kargo' })])).toBe('Yurtiçi Kargo');
  });
  it('yalnız sevkiyatta firma var: o siparişe bağlı sevkiyatın firması', () => {
    expect(siparisKargoFirmasi({ id: 'o1' }, [sevk({ cargoFirm: 'Aras Kargo' }), sevk({ orderId: 'o2', cargoFirm: 'MNG Kargo' })])).toBe('Aras Kargo');
  });
  it('ikisi de boş: boş metin (ad uydurulmaz)', () => {
    expect(siparisKargoFirmasi({ id: 'o1' }, [])).toBe('');
    expect(siparisKargoFirmasi({ id: 'o1', cargoCompany: '  ' }, [sevk({ cargoFirm: '' }), sevk({ orderId: 'o2', cargoFirm: 'MNG Kargo' })])).toBe('');
  });
  it('birden çok sevkiyat: en yeni sevkiyatın DOLU değeri', () => {
    const s = [
      sevk({ id: 'a', cargoFirm: 'Aras Kargo', createdAt: new Date(2026, 10, 1) }),
      sevk({ id: 'b', cargoFirm: 'MNG Kargo', createdAt: new Date(2026, 10, 5) }),
      sevk({ id: 'c', cargoFirm: '', createdAt: new Date(2026, 10, 9) }),
    ];
    expect(siparisKargoFirmasi({ id: 'o1' }, s)).toBe('MNG Kargo');
  });
  it('en yeni sevkiyat iptalse sayılmaz', () => {
    const s = [
      sevk({ id: 'a', cargoFirm: 'Aras Kargo', date: '2026-11-01' }),
      sevk({ id: 'b', cargoFirm: 'MNG Kargo', date: '2026-11-09', status: 'Cancelled' }),
    ];
    expect(siparisKargoFirmasi({ id: 'o1' }, s)).toBe('Aras Kargo');
  });
  it('`createdAt` okunamıyorsa `date` ile sıralanır; tarih hiç okunamıyorsa dolu ilk değer', () => {
    expect(siparisKargoFirmasi({ id: 'o1' }, [
      sevk({ id: 'a', cargoFirm: 'Aras Kargo', date: '2026-11-01' }),
      sevk({ id: 'b', cargoFirm: 'MNG Kargo', date: '2026-11-09' }),
    ])).toBe('MNG Kargo');
    expect(siparisKargoFirmasi({ id: 'o1' }, [
      sevk({ id: 'a', cargoFirm: '', date: 'x' }),
      sevk({ id: 'b', cargoFirm: 'PTT Kargo', date: 'x' }),
      sevk({ id: 'c', cargoFirm: 'Aras Kargo', date: 'y' }),
    ])).toBe('PTT Kargo');
  });
  it('sipariş kimliği yoksa sevkiyata bakılmaz; firma adı kırpılır', () => {
    expect(siparisKargoFirmasi({}, [sevk({ orderId: undefined, cargoFirm: 'Aras Kargo' })])).toBe('');
    expect(siparisKargoFirmasi({ id: 'o1' }, [sevk({ cargoFirm: ' Aras Kargo ' })])).toBe('Aras Kargo');
  });
});

// «Yazıldı ama bağlanmadı» çiti: yardımcıyı çağıran her yer sevkiyat listesini GERÇEKTEN veriyor; e-İrsaliye gövdesi DEĞİŞMEDİ.
describe('çağıranlar sevkiyat listesini geçirir', () => {
  const oku = (g: string): string => readFileSync(join(process.cwd(), 'src', g), 'utf8');
  it('OrdersPage (3 yer), LojistikRapor (4 yer), dışa aktarım ve Raporlar zinciri', () => {
    expect(oku('pages/OrdersPage.tsx').match(/siparisKargoFirmasi\(o, shipments\)/g)).toHaveLength(2);
    expect(oku('pages/OrdersPage.tsx')).toContain('exportOrdersCSV(filtered, currentLanguage, shipments)');
    expect(oku('components/reports/LojistikRapor.tsx').match(/siparisKargoFirmasi\(o, shipments\)/g)).toHaveLength(6);
    expect(oku('utils/export.ts')).toContain('siparisKargoFirmasi(o, sevkiyatlar)');
    expect(oku('pages/RaporlarPage.tsx')).toContain('exportOrdersCSV(tumSiparisler, currentLanguage, shipments)');
    expect(oku('pages/RaporlarPage.tsx')).toContain('shipments={shipments}');
    expect(oku('App.tsx')).toMatch(/<RaporlarPage[\s\S]{0,900}shipments=\{shipments\}/);
  });
  it('e-İrsaliye gövdesi (`irsaliyeGonder.ts`) yardımcıyı KULLANMAZ: taşıyıcı alanı kullanıcı kararını bekliyor', () => {
    expect(oku('utils/siparisler/irsaliyeGonder.ts')).not.toContain('siparisKargoFirmasi');
    expect(oku('utils/siparisler/irsaliyeGonder.ts')).toContain('cargoFirm:    serbestMetin(siparis.cargoCompany)');
  });
});
