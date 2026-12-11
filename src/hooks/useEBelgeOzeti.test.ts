/**
 * useEBelgeOzeti.test.ts — e-belge durum özeti kancasının ROL KAPISI ve «sahte kesinlik yok» sözleşmesi
 * (şartname «e-belge gece» § 6 EG8, EH3 / EH4; 08.12.2026). Emsal: `useMikroPersonel.test.ts`.
 *
 * KİLİTLENEN DEĞİŞMEZLER:
 *   1. İstek, rol `GET /api/mikro/ebelge/ozet` ucunun kapısından geçemiyorsa HİÇ atılmaz (12 rolün hepsi); durum «yetki yok».
 *      Geçen küme ELLE yazılı (Yönetici, Müdür, Muhasebe = `eBelgeler` okuma kümesi) ve ortak tabloyla ayrıca karşılaştırılır.
 *   2. Geçen rolde tam BİR istek, yol `/api/mikro/ebelge/ozet`, seçeneksiz (GET). Rol depoya açılıştan SONRA gelirse istek o an
 *      bir kez atılır; yeniden çizim ve geçen rolden geçen role geçiş yenisini atmaz.
 *   3. Sahte kesinlik yok: HTTP hata, `success: false`, JSON olmayan gövde ve istisna «alınamadı»dır — «geldi» de değil,
 *      «yetki yok» da değil. HTTP hata gövdesi başarılı GÖRÜNSE de alınamadı.
 *   4. `yenile()` yeni isteği atar ve yeni yanıt durumu günceller.
 *   5. Kapanan etkinin geç gelen yanıtı durumu değiştirmez (bileşen kapandı ya da istek yenilendi).
 *
 * SAHTE: yalnız `authFetch` (süreç dışına çıkan tek şey). Rol gerçek depodan (`useAppStore`), kapı gerçek tablodan okunur.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { useEBelgeOzeti } from './useEBelgeOzeti';
import { useAppStore } from '../store/appStore';
import { UserRole } from '../types';
import { APP_ROLES } from '../lib/rbac';
import { ucKapisindanGecer } from '../lib/mikroUcKapilari';
import { authFetch } from '../services/authFetch';

vi.mock('../services/authFetch', () => ({ authFetch: vi.fn() }));

const istek = vi.mocked(authFetch);
const ROLLER = Object.values(UserRole);
/** EG5 / EH3 — e-Belge sekmesini gören roller. ELLE: kapı genişler ya da daralırsa bu test BİLEREK kırılır. */
const GECEN: UserRole[] = [UserRole.Admin, UserRole.Manager, UserRole.Accounting];
const OZET_YOLU = '/api/mikro/ebelge/ozet';

const GECE = '2026-12-08T00:21:00.000Z';
const MIKRO_HATASI = 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu. Lütfen tekrar deneyin.';
/** Sunucunun gövdesi: GİB sorgusu başarılı, gelen kutusu Mikro hatası, e-irsaliye blokları henüz yazılmamış. */
const GOVDE = {
  success: true,
  durumSorgu: { basarili: true, zaman: GECE, not: '12 belge soruldu' },
  gelen: { basarili: false, zaman: '2026-12-08T00:31:00.000Z', not: MIKRO_HATASI },
  eIrsaliyeGiden: null,
  eIrsaliyeGelen: null,
};
const OZET = {
  durumSorgu: { basarili: true, zaman: GECE, not: '12 belge soruldu' },
  gelen: { basarili: false, zaman: '2026-12-08T00:31:00.000Z', not: MIKRO_HATASI },
  eIrsaliyeGiden: null,
  eIrsaliyeGelen: null,
};

const yanit = (govde: unknown, durum = 200): Response => new Response(JSON.stringify(govde), { status: durum, headers: { 'Content-Type': 'application/json' } });
const bekle = async () => { await act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }); };

/** Elle çözülen istek: yanıtın NE ZAMAN geldiğini test belirler. (Yürütücü eşzamanlı koşar; kollar dönüşten önce bağlanır.) */
function ertele(): { soz: Promise<Response>; coz: (r: Response) => void; reddet: (e: unknown) => void } {
  const kol: { coz: (r: Response) => void; reddet: (e: unknown) => void } = { coz: () => {}, reddet: () => {} };
  const soz = new Promise<Response>((coz, reddet) => { kol.coz = coz; kol.reddet = reddet; });
  return { soz, coz: kol.coz, reddet: kol.reddet };
}

let hataGunlugu: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  istek.mockReset();
  istek.mockImplementation(() => Promise.resolve(yanit(GOVDE)));
  hataGunlugu = vi.spyOn(console, 'error').mockImplementation(() => {});
  useAppStore.setState({ userRole: UserRole.Sales });
});
afterEach(() => {
  hataGunlugu.mockRestore();
  useAppStore.setState({ userRole: UserRole.Sales });
});

describe('useEBelgeOzeti — rol kapısı (EG8): geçemeyen rolde istek HİÇ atılmaz', () => {
  it('rol listesi rbac ile aynı küme (test rollerin TAMAMINI dolaşıyor)', () => {
    expect([...ROLLER].sort()).toEqual([...APP_ROLES].sort());
  });

  it.each(ROLLER)('%s — istek yalnız kapıdan geçen rolde, tam BİR kez ve doğru yola atılır', async rol => {
    useAppStore.setState({ userRole: rol });
    const { result } = renderHook(() => useEBelgeOzeti());
    await bekle();
    const gecer = GECEN.includes(rol);
    expect(ucKapisindanGecer(rol, 'GET /api/mikro/ebelge/ozet'), 'elle yazılan küme ortak tabloyla aynı').toBe(gecer);
    if (gecer) {
      await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET }));
      // Tek çağrı, TEK bağımsız değişken: yol. Seçenek yok (GET; gövde / yöntem eklenirse kırılır).
      expect(istek.mock.calls).toEqual([[OZET_YOLU]]);
    } else {
      expect(istek).not.toHaveBeenCalled();
      expect(result.current[0]).toEqual({ tur: 'yetkiYok' });
    }
    expect(hataGunlugu).not.toHaveBeenCalled();
  });

  it('kapıdan geçmeyen rolde `yenile()` de istek atmaz; durum «yetki yok» kalır', async () => {
    useAppStore.setState({ userRole: UserRole.Logistics });
    const { result } = renderHook(() => useEBelgeOzeti());
    await bekle();
    act(() => { result.current[1](); });
    await bekle();
    expect(istek).not.toHaveBeenCalled();
    expect(result.current[0]).toEqual({ tur: 'yetkiYok' });
  });

  it('rol sonradan gelirse (depo varsayılanı Satış → Muhasebe) istek O AN bir kez atılır', async () => {
    const { result } = renderHook(() => useEBelgeOzeti());
    await bekle();
    expect(istek).not.toHaveBeenCalled();
    expect(result.current[0]).toEqual({ tur: 'yetkiYok' });
    act(() => { useAppStore.setState({ userRole: UserRole.Accounting }); });
    await waitFor(() => expect(istek).toHaveBeenCalledTimes(1));
    expect(istek.mock.calls).toEqual([[OZET_YOLU]]);
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET }));
    await bekle();
    expect(istek).toHaveBeenCalledTimes(1);
  });

  it('yeniden çizim ve geçen rolden geçen role geçiş (Yönetici → Müdür) YENİ istek atmaz', async () => {
    useAppStore.setState({ userRole: UserRole.Admin });
    const { result, rerender } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0].tur).toBe('geldi'));
    rerender();
    rerender();
    act(() => { useAppStore.setState({ userRole: UserRole.Manager }); });
    await bekle();
    expect(istek).toHaveBeenCalledTimes(1);
    expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET });
  });

  it('yetkisi kalkan rolde (Yönetici → Satış) eski özet GÖSTERİLMEZ: durum «yetki yok», yeni istek yok', async () => {
    useAppStore.setState({ userRole: UserRole.Admin });
    const { result } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0].tur).toBe('geldi'));
    act(() => { useAppStore.setState({ userRole: UserRole.Sales }); });
    expect(result.current[0]).toEqual({ tur: 'yetkiYok' });
    await bekle();
    expect(istek).toHaveBeenCalledTimes(1);
  });
});

describe('useEBelgeOzeti — yanıt → durum (EH4: alınamayan «bağlı değil» sayılmaz, ayrı durumdur)', () => {
  beforeEach(() => { useAppStore.setState({ userRole: UserRole.Accounting }); });

  it('yanıt gelene kadar «yükleniyor»; 200 + `success` gelince «geldi» ve özet dört blokla', async () => {
    const e = ertele();
    istek.mockImplementation(() => e.soz);
    const { result } = renderHook(() => useEBelgeOzeti());
    await bekle();
    expect(result.current[0]).toEqual({ tur: 'yukleniyor' });
    expect(istek).toHaveBeenCalledTimes(1);
    await act(async () => { e.coz(yanit(GOVDE)); });
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET }));
  });

  it('başarılı yanıtta hiç blok yoksa da «geldi»dir (dört blok `null`): «henüz sorgulanmadı» ≠ «alınamadı»', async () => {
    istek.mockImplementation(() => Promise.resolve(yanit({ success: true })));
    const { result } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0]).toEqual({
      tur: 'geldi', ozet: { durumSorgu: null, gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null },
    }));
  });

  it('özet `ozetCoz` kuralıyla çözülür: biçimi bozuk blok `null`, notu olmayan blokta not boş metin', async () => {
    istek.mockImplementation(() => Promise.resolve(yanit({
      success: true, connected: true,
      durumSorgu: { basarili: 'true', zaman: GECE },
      gelen: { basarili: true, zaman: GECE },
    })));
    const { result } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0]).toEqual({
      tur: 'geldi', ozet: { durumSorgu: null, gelen: { basarili: true, zaman: GECE, not: '' }, eIrsaliyeGiden: null, eIrsaliyeGelen: null },
    }));
  });

  it.each<[string, () => Promise<Response>]>([
    ['HTTP 403 (istemcideki rol bayat)', () => Promise.resolve(yanit({ error: 'Bu veri için yetkiniz yok.' }, 403))],
    ['HTTP 500, gövde başarılı GÖRÜNSE de', () => Promise.resolve(yanit(GOVDE, 500))],
    ['HTTP 401, gövde başarılı GÖRÜNSE de', () => Promise.resolve(yanit(GOVDE, 401))],
    ['HTTP 502, gövde JSON değil (IIS hata sayfası)', () => Promise.resolve(new Response('<html>Bad Gateway</html>', { status: 502 }))],
    ['200 + `success: false`', () => Promise.resolve(yanit({ ...GOVDE, success: false }))],
    ['200 + `success` alanı yok', () => Promise.resolve(yanit({ durumSorgu: GOVDE.durumSorgu }))],
    ['200 + gövde JSON değil', () => Promise.resolve(new Response('tamam', { status: 200 }))],
    ['200 + gövde `null`', () => Promise.resolve(yanit(null))],
    ['istisna (ağ hatası)', () => Promise.reject(new TypeError('Failed to fetch'))],
  ])('%s → «alınamadı» («geldi» de «yetki yok» da DEĞİL)', async (_ad, uret) => {
    istek.mockImplementation(uret);
    const { result } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'alinamadi' }));
    expect(istek).toHaveBeenCalledTimes(1);
    // Kanca kendi kendine yeniden DENEMEZ (alınamayan durum ekranda «—» olarak kalır; yenileme çağıranın işi).
    await bekle();
    expect(istek).toHaveBeenCalledTimes(1);
    expect(result.current[0]).toEqual({ tur: 'alinamadi' });
  });
});

describe('useEBelgeOzeti — `yenile()` (elle çekimden sonra ekran özeti yeniden ister)', () => {
  beforeEach(() => { useAppStore.setState({ userRole: UserRole.Manager }); });

  it('ikinci isteği AYNI yola atar; yeni yanıt durumu günceller (alınamadı → geldi)', async () => {
    istek.mockImplementationOnce(() => Promise.resolve(yanit({ error: 'Sunucu hatası' }, 500)));
    const { result } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'alinamadi' }));
    expect(istek).toHaveBeenCalledTimes(1);
    act(() => { result.current[1](); });
    await waitFor(() => expect(istek).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET }));
    expect(istek.mock.calls).toEqual([[OZET_YOLU], [OZET_YOLU]]);
  });

  it('yeni yanıt eskisinin YERİNE geçer (geldi → yeni içerikle geldi; geldi → alınamadı)', async () => {
    const { result } = renderHook(() => useEBelgeOzeti());
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET }));
    const yeniGelen = { basarili: true, zaman: '2026-12-08T09:05:00.000Z', not: '3 kayıt' };
    istek.mockImplementationOnce(() => Promise.resolve(yanit({ ...GOVDE, gelen: yeniGelen })));
    act(() => { result.current[1](); });
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: { ...OZET, gelen: yeniGelen } }));
    istek.mockImplementationOnce(() => Promise.reject(new TypeError('Failed to fetch')));
    act(() => { result.current[1](); });
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'alinamadi' }));
    expect(istek).toHaveBeenCalledTimes(3);
  });
});

describe('useEBelgeOzeti — kapanan etkinin geç gelen yanıtı durumu değiştirmez', () => {
  beforeEach(() => { useAppStore.setState({ userRole: UserRole.Admin }); });

  // DÜRÜST NOT (elle mutasyon, 08.12.2026): React 19 kapanmış bileşene `setState`'i sessizce yok sayar; bu yüzden aşağıdaki iki
  // «kapandıktan sonra» iddiası kancadaki `aktif` korumasını TEK BAŞINA ayırt etmez (koruma silinince yeşil kalır). Sınadıkları:
  // kapanıştan sonra konsola hata / yakalanmamış ret düşmez, yeni istek atılmaz. Korumayı KİLİTLEYEN iki YARIŞ testidir.
  it('bileşen kapandıktan sonra gelen yanıt: durum kapanıştaki hâlinde kalır, konsola hata düşmez', async () => {
    const e = ertele();
    istek.mockImplementation(() => e.soz);
    const { result, unmount } = renderHook(() => useEBelgeOzeti());
    await bekle();
    expect(result.current[0]).toEqual({ tur: 'yukleniyor' });
    unmount();
    await act(async () => { e.coz(yanit(GOVDE)); });
    await bekle();
    expect(result.current[0]).toEqual({ tur: 'yukleniyor' });
    expect(istek).toHaveBeenCalledTimes(1);
    expect(hataGunlugu).not.toHaveBeenCalled();
  });

  it('bileşen kapandıktan sonra DÜŞEN istek de (ağ hatası) sessiz kalır: yakalanmamış ret yok', async () => {
    const e = ertele();
    istek.mockImplementation(() => e.soz);
    const { result, unmount } = renderHook(() => useEBelgeOzeti());
    await bekle();
    unmount();
    await act(async () => { e.reddet(new TypeError('Failed to fetch')); });
    await bekle();
    expect(result.current[0]).toEqual({ tur: 'yukleniyor' });
    expect(hataGunlugu).not.toHaveBeenCalled();
  });

  it('YARIŞ: `yenile()` ile yenilenen isteğin ESKİ yanıtı geç gelirse yenisinin üstüne YAZMAZ', async () => {
    const eski = ertele();
    const yeni = ertele();
    istek.mockImplementationOnce(() => eski.soz).mockImplementationOnce(() => yeni.soz);
    const { result } = renderHook(() => useEBelgeOzeti());
    await bekle();
    expect(istek).toHaveBeenCalledTimes(1);
    act(() => { result.current[1](); });
    await waitFor(() => expect(istek).toHaveBeenCalledTimes(2));
    // Önce YENİ isteğin yanıtı gelir…
    await act(async () => { yeni.coz(yanit(GOVDE)); });
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET }));
    // …sonra eski isteğin (bayat, başarısız) yanıtı: ekrandaki güncel özet «alınamadı»ya DÖNMEZ.
    await act(async () => { eski.coz(yanit({ error: 'Sunucu hatası' }, 500)); });
    await bekle();
    await new Promise(r => setTimeout(r, 20));
    await bekle();
    expect(result.current[0]).toEqual({ tur: 'geldi', ozet: OZET });
  });

  it('YARIŞ (ters içerik): eski isteğin geç gelen BAŞARILI yanıtı, yeninin «alınamadı»sını «geldi»ye çevirmez', async () => {
    const eski = ertele();
    const yeni = ertele();
    istek.mockImplementationOnce(() => eski.soz).mockImplementationOnce(() => yeni.soz);
    const { result } = renderHook(() => useEBelgeOzeti());
    await bekle();
    act(() => { result.current[1](); });
    await waitFor(() => expect(istek).toHaveBeenCalledTimes(2));
    await act(async () => { yeni.reddet(new TypeError('Failed to fetch')); });
    await waitFor(() => expect(result.current[0]).toEqual({ tur: 'alinamadi' }));
    await act(async () => { eski.coz(yanit(GOVDE)); });
    await bekle();
    await new Promise(r => setTimeout(r, 20));
    await bekle();
    expect(result.current[0]).toEqual({ tur: 'alinamadi' });
  });
});
