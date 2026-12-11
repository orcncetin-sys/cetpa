/**
 * EBelgeMerkezi.giden.test.tsx — e-Belge Merkezi'nin GİDEN belgeleri Mikro fatura aynasından TÜRETİR, GİB rozeti gerçek durumu
 * gösterir (şartname «e-belge gece» EG10 / EG11, 08.12.2026).
 *
 * Bulgu: «Giden» çekme düğmesi yanlış tabloyu (`EBELGE_EVRAK_HAREKETLERI`) okuyordu, canlıda ekran BOŞTU; GİB rozeti ekrandan
 * elle tıklanan bir anahtardı (`settings/gib.connected`), «Yeniden Gönder» yalnız yerel alanı «Gönderildi» yapıyordu (sahte başarı).
 * Artık: giden e-Fatura / e-Arşiv `mikroFaturalar`'dan türetilir (kopya yazılmaz), rozet sunucunun son GİB sorgusunu okur ve
 * tıklanamaz, başarısız çekim blokları ayrı uyarı satırıdır, «Giden» çekme ve «Yeniden Gönder» düğmeleri yoktur.
 *
 * Bileşen GERÇEKTEN çizilir: rol gerçek depodan, kapılar gerçek ortak tablodan, fatura eşlemesi gerçek `useMikroFaturalar` /
 * `gidenEBelgeler`'den, özet gerçek `useEBelgeOzeti`'nden, indirme gerçek servisten geçer (servis çağrısı ayrıca İZLENİR).
 * Yalnız ağ (`authFetch`), veri katmanı (`dbClient`), onay penceresi ve Mikro durum ucu sahte; saat sabit (yalnız `Date`).
 * Rol × düğme tablosu: EBelgeMerkezi.rol.test.tsx. Türetme kuralının saf işlev tablosu: utils/ebelge/gidenBelgeler.
 */
import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within, cleanup } from '@testing-library/react';
import EBelgeMerkezi from './EBelgeMerkezi';
import { useAppStore } from '../store/appStore';
import { UserRole, type Lead } from '../types';
import { eBelgeIndir } from '../services/ebelgeIndir';
import { koleksiyonAyarla, sifirla, dinleyiciSayisi } from '../hooks/useArkaPlanIsi.testDuzenegi';

const h = vi.hoisted(() => ({
  authFetch: vi.fn(),
  addDoc: vi.fn(() => Promise.resolve({ id: 'yeni' })),
  updateDoc: vi.fn(() => Promise.resolve()),
  setDoc: vi.fn(() => Promise.resolve()),
  deleteDoc: vi.fn((_ref: unknown) => Promise.resolve()),
  onay: vi.fn(() => Promise.resolve(true)),
}));
vi.mock('../services/authFetch', () => ({ authFetch: (...a: unknown[]) => h.authFetch(...a) }));
vi.mock('../lib/dbClient', async () => ({
  ...(await import('../hooks/useArkaPlanIsi.testDuzenegi')).dbClientSahtesi,
  addDoc: h.addDoc, updateDoc: h.updateDoc, deleteDoc: h.deleteDoc, setDoc: h.setDoc, serverTimestamp: () => 'TS',
}));
vi.mock('../lib/confirm', async (asil) => ({ ...(await asil<typeof import('../lib/confirm')>()), confirmDelete: h.onay }));
vi.mock('../services/mikroService', () => ({
  getMikroStatus: vi.fn(() => Promise.resolve({ configured: true, connected: true, mode: 'local' })),
}));
// İndirme servisi GERÇEK koşar (istek gövdesi de sınanır); çağrı argümanı görülsün diye sarılır.
vi.mock('../services/ebelgeIndir', async (asil) => {
  const a = await asil<typeof import('../services/ebelgeIndir')>();
  return { ...a, eBelgeIndir: vi.fn(a.eBelgeIndir) };
});

// ── Sabitler ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const OZET_YOLU = '/api/mikro/ebelge/ozet';
const GELEN_IPUCU = "GİB'den gelen e-faturaları çek";
const EIRSALIYE_IPUCU = 'e-İrsaliye listesini çek';
const ESKI_GIDEN_IPUCU = "Mikro'dan giden e-fatura ve e-arşiv belgelerini çek";
const PDF_IPUCU = "Resmi PDF'i indir (Mikro/GİB)";
const XML_IPUCU = 'XML indir — e-belgenin yasal aslı (PDF yalnız görüntüsüdür)';
const BILGI = 'Giden e-Fatura ve e-Arşiv Mikro fatura aynasından gelir, her gece güncellenir. İptal edilen ve alıcının reddettiği faturalar İptal & İade listesindedir.';

/** «Şimdi»: 08.12.2026 12:00 İstanbul. */
const SIMDI = new Date('2026-12-08T09:00:00.000Z');
/** 08.12.2026 03:21 İstanbul: gece GİB sorgusu. */
const GECE = '2026-12-08T00:21:00.000Z';
/** 08.12.2026 03:31 İstanbul: gece e-belge çekimi. */
const CEKIM_SAATI = '2026-12-08T00:31:00.000Z';
/** 05.12.2026 03:21 İstanbul: 80 saat önce → bayat (3 gün). */
const UC_GUN_ONCE = '2026-12-05T00:21:00.000Z';
const MIKRO_METNI = 'İstenilen aralıktaki kayıtlar getirilirken hata oluştu. Lütfen tekrar deneyin.';

/** Mikro fatura kimlikleri (doküman kimliği = `Fatura_Guid`) ve GİB numaraları (ETTN). Aynada SÜSLÜ PARANTEZLİ ve büyük harf durur. */
const KIMLIK = {
  kabul: 'F0000401-0000-4000-8000-00000000F401', arsiv: 'F0000402-0000-4000-8000-00000000F402', kodsuz: 'F0000403-0000-4000-8000-00000000F403',
  gelen: 'F0009001-0000-4000-8000-00000000F901', q: 'F0000007-0000-4000-8000-00000000F007', tursuz: 'F0000405-0000-4000-8000-00000000F405',
  uuidsiz: 'F0000406-0000-4000-8000-00000000F406', sifir: 'F0000407-0000-4000-8000-00000000F407', cift: 'F0000360-0000-4000-8000-00000000F360',
  iptal: 'F0000408-0000-4000-8000-00000000F408', red: 'F0000409-0000-4000-8000-00000000F409',
} as const;
const ETTN = {
  kabul: 'E0000401-AAAA-4BBB-8CCC-00000000E401', arsiv: 'E0000402-AAAA-4BBB-8CCC-00000000E402', kodsuz: 'E0000403-AAAA-4BBB-8CCC-00000000E403',
  kimliksiz: 'E0000404-AAAA-4BBB-8CCC-00000000E404', gelen: 'E0009001-AAAA-4BBB-8CCC-00000000E901', q: 'E0000007-AAAA-4BBB-8CCC-00000000E007',
  tursuz: 'E0000405-AAAA-4BBB-8CCC-00000000E405', cift: 'E0000360-AAAA-4BBB-8CCC-00000000E360', iptal: 'E0000408-AAAA-4BBB-8CCC-00000000E408',
  red: 'E0000409-AAAA-4BBB-8CCC-00000000E409',
} as const;
const sus = (g: string): string => `{${g}}`;

type Satir = { id: string; veri: Record<string, unknown> };
/** Ham `mikroFaturalar` dokümanı (fatura-listesi importunun yazdığı `cha_*` biçimi): varsayılan GİDEN e-Fatura, seri CTP. */
const mf = (id: string, sira: number, x: Record<string, unknown> = {}): Satir => ({
  id,
  veri: { cha_tip: 0, cha_evrakno_seri: 'CTP', cha_evrakno_sira: sira, cha_kod: '120.01.001', cha_tarihi: '2026-12-01T00:00:00.000', cha_meblag: 1000, cha_ebelge_Islemturu: 1, oranSayisi: 1, ...x },
});
const MF = {
  /** e-Fatura, GİB kodu var (kabul) → «Gönderildi». */
  kabul: mf(sus(KIMLIK.kabul), 401, { cha_meblag: 4270.01, cha_uuid: sus(ETTN.kabul), gibDurum: { belgeKodu: '2001', belgeAciklama: 'Fatura kabul edildi', ettn: ETTN.kabul.toLowerCase() } }),
  /** e-Arşiv, GİB kodu yok, CRM'de olmayan cari, tutarı okunamamış. */
  arsiv: mf(sus(KIMLIK.arsiv), 402, { cha_kod: '120.09.999', cha_tarihi: '2026-12-02T00:00:00.000', cha_meblag: null, cha_ebelge_Islemturu: 2, cha_uuid: sus(ETTN.arsiv) }),
  /** e-Fatura, GİB kodu yok → «GİB durumu bilinmiyor». */
  kodsuz: mf(sus(KIMLIK.kodsuz), 403, { cha_uuid: sus(ETTN.kodsuz) }),
  /** e-Fatura, GİB kodu var; doküman kimliği GUID DEĞİL → PDF istenemez. */
  kimliksiz: mf('kiraci__CTP-404', 404, { cha_uuid: ETTN.kimliksiz, gibDurum: { belgeKodu: '1002', belgeAciklama: 'Fatura zarflandı' } }),
  /** ALIŞ faturası: e-Belge Merkezi'ne «gelen e-fatura» diye taşınmaz. */
  gelen: mf(sus(KIMLIK.gelen), 9001, { cha_tip: 1, cha_uuid: sus(ETTN.gelen) }),
  /** Seri Q (faturasız satış): e-belge değildir, sayılmaz. */
  q: mf(sus(KIMLIK.q), 7, { cha_evrakno_seri: 'Q', cha_uuid: sus(ETTN.q) }),
  /** UUID'li ama e-belge türü okunamıyor → listede yok, SAYILIR. */
  tursuz: mf(sus(KIMLIK.tursuz), 405, { cha_ebelge_Islemturu: 0, cha_uuid: sus(ETTN.tursuz) }),
  /** UUID yok / sıfır GUID → listede yok, SAYILIR. */
  uuidsiz: mf(sus(KIMLIK.uuidsiz), 406),
  sifirUuid: mf(sus(KIMLIK.sifir), 407, { cha_uuid: '{00000000-0000-0000-0000-000000000000}' }),
  /** Aynı UUID `eBelgeler`'de de var (orada küçük harf, parantezsiz) → türetilmiş satır üretilmez. */
  cift: mf(sus(KIMLIK.cift), 360, { cha_uuid: sus(ETTN.cift) }),
  /** İptal edilen ve alıcının reddettiği fatura kancada düşer: listede de sayımda da yok. */
  iptal: mf(sus(KIMLIK.iptal), 408, { cha_iptal: 1, cha_uuid: sus(ETTN.iptal) }),
  red: mf(sus(KIMLIK.red), 409, { gibRed: true, cha_uuid: sus(ETTN.red), gibDurum: { belgeKodu: '2002', belgeAciklama: 'Fatura red edildi', ettn: ETTN.red.toLowerCase() } }),
} as const;
const TUM_FATURALAR: Satir[] = Object.values(MF);

const UUID_GELEN = '11111111-2222-3333-4444-555555555555';
/** `eBelgeler` belgeleri: elle girilen, Mikro'dan çekilen gelen e-fatura, ve `MF.cift` ile AYNI UUID'yi taşıyan giden belge. */
const EB = {
  elle: { id: 'elle-1', veri: { belgeNo: 'EF-2026-0001', alici: 'ELLE GİRİLEN ALICI', vergiNo: '', tutar: 500, belgeDate: '2026-09-05', tur: 'e-fatura', durum: 'Bekliyor', notes: '' } },
  gelen: { id: UUID_GELEN, veri: { belgeNo: 'SZN2026000001284', alici: 'SİZGEN YAPI', vergiNo: '1234567890', tutar: 202419, belgeDate: '2026-08-31', tur: 'e-fatura', durum: 'Gönderildi', notes: '', kaynak: 'mikro', yon: 'gelen', uuid: UUID_GELEN } },
  ciftinEsi: { id: ETTN.cift.toLowerCase(), veri: { belgeNo: 'CTP2026000000360', alici: 'ÇİMSA İNŞAAT', vergiNo: '', tutar: 1200, belgeDate: '2026-09-04', tur: 'e-fatura', durum: 'Hata', notes: '', kaynak: 'mikro', yon: 'giden', uuid: ETTN.cift.toLowerCase() } },
} as const;
const TUM_EBELGELER: Satir[] = Object.values(EB);

const LEADS: Lead[] = [
  { id: 'lead-1', name: 'Accado', company: 'ACCADO KİLİT SİSTEMLERİ', email: '', phone: '', status: 'Closed Won', assignedTo: '', customerType: 'B2B', mikroCariKod: '120.01.001' },
];

// ── Sahte ağ ────────────────────────────────────────────────────────────────────────────────────────────────────────────
interface Blok { basarili: boolean; zaman: string; not: string }
interface Ozet { durumSorgu: Blok | null; gelen: Blok | null; eIrsaliyeGiden: Blok | null; eIrsaliyeGelen: Blok | null }
const iyi = (zaman: string, not = ''): Blok => ({ basarili: true, zaman, not });
const kotu = (zaman: string, not: string): Blok => ({ basarili: false, zaman, not });
const ozet = (x: Partial<Ozet> = {}) => ({ success: true, durumSorgu: iyi(GECE, '12 belge soruldu'), gelen: null, eIrsaliyeGiden: null, eIrsaliyeGelen: null, ...x });
const json = (govde: unknown, ok = true) => Promise.resolve({ ok, json: () => Promise.resolve(govde) });

/** Özet ucunun yanıtı (her istekte çağrılır) ve çekme uçlarının yanıtı: test kendi senaryosunu atar. */
let ozetCevabi: () => Promise<unknown>;
let cekimCevabi: (yol: string) => Promise<unknown>;
const PDF_B64 = btoa('%PDF-1.4 '.repeat(80));
const XML_DUZ = `<?xml version="1.0" encoding="UTF-8"?><Invoice>${'<Satir>ÇİMENTO</Satir>'.repeat(20)}</Invoice>`;
function yonlendir() {
  h.authFetch.mockImplementation((url: string) => {
    if (url === '/api/luca/kontor') return json({ success: false, notConfigured: true });
    if (url === OZET_YOLU) return ozetCevabi();
    if (url === '/api/mikro/ebelge/gelen' || url === '/api/mikro/ebelge/eirsaliye') return cekimCevabi(url);
    if (url === '/api/mikro/ebelge/pdf') return json({ success: true, data: PDF_B64 });
    if (url === '/api/mikro/ebelge/xml') return json({ success: true, data: XML_DUZ });
    return json({ success: false, error: `beklenmeyen istek ${url}` }, false);
  });
}
/** Mikro uçlarına atılan isteklerin yolları, sırayla (Luca kontör hariç). */
const mikroYollari = (): string[] => h.authFetch.mock.calls.map(c => String(c[0])).filter(u => u.startsWith('/api/mikro/'));
const ozetIstekSayisi = (): number => mikroYollari().filter(u => u === OZET_YOLU).length;
/** İndirme isteklerinin yolu + çözülmüş gövdesi. */
const indirmeIstekleri = () => h.authFetch.mock.calls
  .filter(c => /^\/api\/mikro\/ebelge\/(pdf|xml)$/.test(String(c[0])))
  .map(c => ({ yol: String(c[0]), govde: JSON.parse(String((c[1] as { body?: string } | undefined)?.body)) as Record<string, unknown> }));

// ── Ekran okuyucuları ───────────────────────────────────────────────────────────────────────────────────────────────────
async function ciz(o: { bekle?: string; leads?: Lead[] } = {}) {
  useAppStore.setState({ userRole: UserRole.Accounting });
  const r = render(<EBelgeMerkezi currentLanguage="tr" isAuthenticated={true} leads={o.leads ?? []} />);
  await screen.findByText('Mikro Bağlı');
  await screen.findByText('e-Fatura entegrasyonu aktif değil');
  if (o.bekle) await screen.findByText(o.bekle);
  return r;
}
const satirOf = (belgeNo: string): HTMLTableRowElement => {
  const tr = screen.getByText(belgeNo).closest('tr');
  if (!tr) throw new Error(`"${belgeNo}" bir <tr> içinde değil`);
  return tr;
};
/** Tablodaki belge numaraları (ilk hücre), sıralı; boş listede `[]`. */
const belgeNolari = (): string[] => [...document.querySelectorAll('tbody tr')]
  .filter(tr => tr.querySelectorAll('td').length > 1)
  .map(tr => tr.querySelector('td')?.textContent ?? '')
  .sort();
/** Satırın hücre metinleri: belge no, alıcı, vergi no, tutar, tarih, tür, yön (durum ve işlemler hariç). */
const hucreler = (belgeNo: string): string[] => [...satirOf(belgeNo).querySelectorAll('td')].slice(0, 7).map(td => (td.textContent ?? '').trim());
/** Özet kartının sayısı: etiketin hemen üstündeki satır. */
const kpiSayisi = (etiket: string): string => screen.getByText(etiket).previousElementSibling?.textContent ?? '(yok)';
const kpi = () => ({ toplam: kpiSayisi('Toplam Belge'), gonderilen: kpiSayisi('Gönderilen'), hata: kpiSayisi('Hata / Red'), bekleyen: kpiSayisi('Bekleyen') });
const sekme = (ad: 'E-Fatura' | 'E-Arşiv' | 'E-İrsaliye' | 'E-SMM') => fireEvent.click(screen.getByRole('button', { name: ad }));
/** Yön süzgeci düğmesi: aynı adı taşıyan «Gelen» ÇEKME düğmesinden ipucu (title) yokluğuyla ayrılır. */
const yonDugmeleri = (ad: 'Hepsi' | 'Gelen' | 'Giden'): HTMLElement[] => screen.getAllByRole('button', { name: ad }).filter(b => !b.getAttribute('title'));
const yon = (ad: 'Hepsi' | 'Gelen' | 'Giden') => fireEvent.click(yonDugmeleri(ad)[0]);
const rozet = (): HTMLElement => screen.getByTestId('gib-rozeti');
/** Başlık altındaki bilgi / uyarı satırları (paragraf paragraf, boşluklar tekilleştirilmiş). */
const bilgiSatirlari = (): string[] => [...screen.getByTestId('ebelge-bilgi').querySelectorAll('p')].map(p => (p.textContent ?? '').replace(/\s+/g, ' ').trim());
/** Satırdaki düğmelerin ipuçları; ipucusuz düğme (çöp kutusu) `''`. */
const dugmeIpuclari = (belgeNo: string): string[] => within(satirOf(belgeNo)).queryAllByRole('button').map(b => b.getAttribute('title') ?? '');

// Makinenin saat dilimi İstanbul olduğunda «İstanbul saatiyle» iddiası kendiliğinden geçerdi: süreç dilimi bu dosya boyunca başka
// bir dilime çekilir (çatallanmış süreçte etkir; etkimeyen havuzda iddialar yine doğru beklentiyle koşar).
const ASIL_TZ = process.env.TZ;
beforeAll(() => { process.env.TZ = 'America/New_York'; });
afterAll(() => { if (ASIL_TZ === undefined) delete process.env.TZ; else process.env.TZ = ASIL_TZ; });

const asilAdres = { olustur: URL.createObjectURL, birak: URL.revokeObjectURL };
let indirilen: string[] = [];

beforeEach(() => {
  sifirla();
  koleksiyonAyarla('eBelgeler', TUM_EBELGELER);
  koleksiyonAyarla('mikroFaturalar', TUM_FATURALAR);
  // Cari adları kiracı geneli `leads` dinleyicisinden gelir (EK4); `leads` niteliği (rol kapsamlı) bilerek BOŞ verilir.
  koleksiyonAyarla('leads', LEADS.map(({ id, ...veri }) => ({ id, veri })));
  for (const m of [h.authFetch, h.addDoc, h.updateDoc, h.setDoc, h.deleteDoc, h.onay, vi.mocked(eBelgeIndir)]) m.mockClear();
  ozetCevabi = () => json(ozet());
  cekimCevabi = () => json({ success: true, total: 3 });
  yonlendir();
  indirilen = [];
  URL.createObjectURL = vi.fn(() => 'blob:sahte');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { indirilen.push(this.download); });
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(SIMDI);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  URL.createObjectURL = asilAdres.olustur;
  URL.revokeObjectURL = asilAdres.birak;
  useAppStore.setState(useAppStore.getInitialState(), true);
});

// ── (a) Liste: sekme ve yön ─────────────────────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — giden belgeler fatura aynasından türetilir (EG11)', () => {
  it('giden e-Fatura «E-Fatura», e-Arşiv «E-Arşiv» sekmesinde; alış faturası, seri Q, türü okunamayan, UUID\'siz, iptal ve reddedilen fatura HİÇBİR sekmede yok', async () => {
    await ciz({ bekle: 'CTP-401' });
    expect(belgeNolari()).toEqual(['CTP-401', 'CTP-403', 'CTP-404', 'CTP2026000000360', 'EF-2026-0001', 'SZN2026000001284']);
    expect(screen.getByText('6 kayıt')).toBeTruthy();
    sekme('E-Arşiv');
    expect(belgeNolari()).toEqual(['CTP-402']);
    expect(screen.getByText('1 kayıt')).toBeTruthy();
    sekme('E-İrsaliye');
    expect(belgeNolari()).toEqual([]);
    expect(screen.getByText('Bu kategoride henüz belge yok.')).toBeTruthy();
    sekme('E-SMM');
    expect(belgeNolari()).toEqual([]);
    expect(screen.getByText('0 kayıt')).toBeTruthy();
  });

  it('türetilmiş satırın hücreleri: fatura no, CRM adı (yoksa cari kodu), vergi no «—», tutar (okunamadıysa «—»), tarih, tür, yön «Giden»', async () => {
    await ciz({ bekle: 'CTP-401' });
    expect(hucreler('CTP-401')).toEqual(['CTP-401', 'ACCADO KİLİT SİSTEMLERİ', '—', '₺4.270,01', '2026-12-01', 'E-Fatura', 'Giden']);
    sekme('E-Arşiv');
    expect(hucreler('CTP-402')).toEqual(['CTP-402', '120.09.999', '—', '—', '2026-12-02', 'E-Arşiv', 'Giden']);
  });

  it('yön süzgeci: türetilmiş satır «Giden»de görünür, «Gelen»de görünmez; elle girilen (yönsüz) belge ikisinde de yok', async () => {
    await ciz({ bekle: 'CTP-401' });
    yon('Giden');
    expect(belgeNolari()).toEqual(['CTP-401', 'CTP-403', 'CTP-404', 'CTP2026000000360']);
    expect(screen.getByText('4 kayıt')).toBeTruthy();
    yon('Gelen');
    expect(belgeNolari()).toEqual(['SZN2026000001284']);
    expect(screen.getByText('1 kayıt')).toBeTruthy();
    sekme('E-Arşiv');
    expect(belgeNolari()).toEqual([]);                    // «Gelen» süzgecinde türetilmiş e-Arşiv de yok
    yon('Giden');
    expect(belgeNolari()).toEqual(['CTP-402']);
    yon('Hepsi');
    sekme('E-Fatura');
    expect(belgeNolari()).toHaveLength(6);
  });

  // ── (e) Çift satır ──
  it('aynı UUID `eBelgeler`\'de de varsa TEK satır (harf büyüklüğü ve süslü parantez farkı eşleşmeyi bozmaz); `eBelgeler` kaydı yoksa türetilmiş satır görünür', async () => {
    await ciz({ bekle: 'CTP-401' });
    expect(screen.getAllByText('CTP2026000000360')).toHaveLength(1);
    expect(screen.queryByText('CTP-360')).toBeNull();
    expect(kpi().toplam).toBe('7');                       // 3 `eBelgeler` + 4 türetilmiş; çift sayım yok
    cleanup();

    koleksiyonAyarla('eBelgeler', [EB.elle, EB.gelen]);
    await ciz({ bekle: 'CTP-360' });
    expect(screen.queryByText('CTP2026000000360')).toBeNull();
    expect(hucreler('CTP-360').slice(5)).toEqual(['E-Fatura', 'Giden']);
    expect(kpi().toplam).toBe('7');                       // 2 `eBelgeler` + 5 türetilmiş
  });
});

// ── (b) Özet kartları ───────────────────────────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — özet kartları birleşik listeden; UUID + tür gönderim kanıtı sayılmaz (EG11)', () => {
  it('Toplam / Gönderilen / Hata-Red / Bekleyen: `eBelgeler` ∪ türetilmiş; listeye girmeyen fatura sayılmaz', async () => {
    await ciz({ bekle: 'CTP-401' });
    // Gönderilen 3 = gelen kutusu belgesi + GİB kodu olan iki türetilmiş (CTP-401, CTP-404); kodsuz CTP-402 / CTP-403 girmez.
    expect(kpi()).toEqual({ toplam: '7', gonderilen: '3', hata: '1', bekleyen: '1' });
  });

  it('GİB kodu olan türetilmiş satır «Gönderilen»i artırır ve GİB\'in metnini gösterir', async () => {
    koleksiyonAyarla('eBelgeler', []);
    koleksiyonAyarla('mikroFaturalar', [MF.kabul]);
    await ciz({ bekle: 'CTP-401' });
    expect(kpi()).toEqual({ toplam: '1', gonderilen: '1', hata: '0', bekleyen: '0' });
    const satir = within(satirOf('CTP-401'));
    expect(satir.getByText('Gönderildi').className).toContain('bg-green-100');
    expect(satir.getByText('2001 — Fatura kabul edildi')).toBeTruthy();
    expect(satir.queryByText('GİB durumu bilinmiyor')).toBeNull();
  });

  it('GİB kodu olmayan türetilmiş satır «Gönderilen»i ARTIRMAZ, gri «GİB durumu bilinmiyor» rozetiyle görünür (kod başka bir ETTN için yazılmışsa da)', async () => {
    const baskaEttnli = mf(sus(KIMLIK.kodsuz), 403, { cha_uuid: sus(ETTN.kodsuz), gibDurum: { belgeKodu: '2001', belgeAciklama: 'Fatura kabul edildi', ettn: ETTN.kabul.toLowerCase() } });
    for (const fatura of [MF.kodsuz, baskaEttnli]) {
      koleksiyonAyarla('eBelgeler', []);
      koleksiyonAyarla('mikroFaturalar', [fatura]);
      await ciz({ bekle: 'CTP-403' });
      expect(kpi()).toEqual({ toplam: '1', gonderilen: '0', hata: '0', bekleyen: '0' });
      const satir = within(satirOf('CTP-403'));
      expect(satir.getByText('GİB durumu bilinmiyor').className).toContain('bg-gray-100');
      expect(satir.queryByText('Gönderildi')).toBeNull();
      expect(satir.queryByText(/Fatura kabul edildi/)).toBeNull();
      cleanup();
    }
  });
});

describe('e-Belge Merkezi — arama Türkçe kuralla (EK6)', () => {
  it('küçük harfli «kilit» büyük harfli «KİLİT SİSTEMLERİ» alıcısını bulur (ortak yardımcı ASCII yazımı da bağışlar: «KILIT» de bulur)', async () => {
    await ciz({ bekle: 'CTP-401' });
    const kutu = screen.getByPlaceholderText('Belge no, alıcı veya vergi no ara...');
    fireEvent.change(kutu, { target: { value: 'kilit' } });
    expect(belgeNolari()).toEqual(['CTP-401', 'CTP-403', 'CTP-404']);   // E-Fatura sekmesinde Accado carisine bağlı üç satır
    fireEvent.change(kutu, { target: { value: 'KİLİT' } });
    expect(belgeNolari()).toEqual(['CTP-401', 'CTP-403', 'CTP-404']);
    fireEvent.change(kutu, { target: { value: 'KILIT' } });
    expect(belgeNolari()).toEqual(['CTP-401', 'CTP-403', 'CTP-404']);
    fireEvent.change(kutu, { target: { value: 'yoktur' } });
    expect(belgeNolari()).toEqual([]);
  });
});

// ── (c) Sil / yeniden gönder ────────────────────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — türetilmiş satır silinemez; «Yeniden Gönder» hiçbir satırda yok (EG10 / EG11)', () => {
  it('türetilmiş satırda yalnız indirme düğmeleri (sil YOK); `eBelgeler` belgesinde sil VAR ve `eBelgeler` kaydını siler', async () => {
    await ciz({ bekle: 'CTP-401' });
    expect(dugmeIpuclari('CTP-401')).toEqual([PDF_IPUCU, XML_IPUCU]);
    expect(dugmeIpuclari('CTP-403')).toEqual([PDF_IPUCU, XML_IPUCU]);
    expect(dugmeIpuclari('CTP-404')).toEqual([XML_IPUCU]);
    // `eBelgeler` belgeleri: elle girilende yalnız sil; Mikro'dan çekilende indirme + sil.
    expect(dugmeIpuclari('EF-2026-0001')).toEqual(['']);
    expect(dugmeIpuclari('CTP2026000000360')).toEqual([PDF_IPUCU, XML_IPUCU, '']);

    // İpucusuz düğme gerçekten SİL: onay satırı açılır, «Evet» `eBelgeler/elle-1` kaydını siler.
    fireEvent.click(within(satirOf('EF-2026-0001')).getByRole('button'));
    fireEvent.click(within(satirOf('EF-2026-0001')).getByRole('button', { name: 'Evet' }));
    await waitFor(() => expect(h.deleteDoc).toHaveBeenCalledTimes(1));
    expect(h.deleteDoc.mock.calls[0][0]).toMatchObject({ coll: 'eBelgeler', id: 'elle-1' });
    expect(await screen.findByText('Belge silindi.')).toBeTruthy();
  });

  it('«Yeniden Gönder» düğmesi dört sekmenin HİÇBİR satırında yok (elle girilmiş «Bekliyor» ve «Hata» belgesinde de); yerel alan «Gönderildi» yapılmaz', async () => {
    koleksiyonAyarla('eBelgeler', [...TUM_EBELGELER,
      { id: 'elle-2', veri: { belgeNo: 'EA-2026-0001', alici: 'HATALI ELLE BELGE', vergiNo: '', tutar: 75, belgeDate: '2026-09-06', tur: 'e-arsiv', durum: 'Hata', notes: '' } }]);
    await ciz({ bekle: 'CTP-401' });
    for (const ad of ['E-Fatura', 'E-Arşiv', 'E-İrsaliye', 'E-SMM'] as const) {
      sekme(ad);
      expect(screen.queryByTitle('Yeniden Gönder'), ad).toBeNull();
      expect(screen.queryByRole('button', { name: /yeniden gönder/i }), ad).toBeNull();
    }
    sekme('E-Arşiv');
    expect(dugmeIpuclari('EA-2026-0001')).toEqual(['']);  // eskiden burada ikinci (yeniden gönder) düğmesi vardı
    sekme('E-Fatura');
    expect(dugmeIpuclari('EF-2026-0001')).toEqual(['']);
    expect(h.updateDoc).not.toHaveBeenCalled();
  });
});

// ── (d) PDF / XML ───────────────────────────────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — türetilmiş satırda indirme (EG11)', () => {
  it('PDF: `eBelgeIndir` fatura kimliğiyle (soyulmuş `Fatura_Guid`) ve uuid OLMADAN çağrılır; istek gövdesi yalnız `faturaGuid`', async () => {
    await ciz({ bekle: 'CTP-401' });
    fireEvent.click(within(satirOf('CTP-401')).getByTitle(PDF_IPUCU));
    await waitFor(() => expect(indirilen).toEqual(['CTP-401.pdf']));
    const cagrilar = vi.mocked(eBelgeIndir).mock.calls;
    expect(cagrilar).toHaveLength(1);
    expect(cagrilar[0][0]).toEqual({ tur: 'pdf', faturaGuid: KIMLIK.kabul, dosyaAdi: 'CTP-401' });
    expect(cagrilar[0][0].uuid).toBeUndefined();          // uuid giderse sunucu GELEN belge yöntemine çevirir
    expect(indirmeIstekleri()).toEqual([{ yol: '/api/mikro/ebelge/pdf', govde: { faturaGuid: KIMLIK.kabul } }]);
  });

  it('karşılaştırma: `eBelgeler`\'den gelen Mikro kaynaklı belgede PDF uuid ile istenir (ayrım `turetilmis` bayrağında)', async () => {
    await ciz({ bekle: 'CTP-401' });
    fireEvent.click(within(satirOf('SZN2026000001284')).getByTitle(PDF_IPUCU));
    await waitFor(() => expect(indirilen).toEqual(['SZN2026000001284.pdf']));
    expect(vi.mocked(eBelgeIndir).mock.calls[0][0]).toMatchObject({ tur: 'pdf', uuid: UUID_GELEN });
    expect(indirmeIstekleri()).toEqual([{ yol: '/api/mikro/ebelge/pdf', govde: { uuid: UUID_GELEN } }]);
  });

  it('fatura kimliği GUID biçimli değilse PDF düğmesi ÇİZİLMEZ (XML çizilir); GUID biçimliyse çizilir', async () => {
    await ciz({ bekle: 'CTP-404' });
    expect(within(satirOf('CTP-404')).queryByTitle(PDF_IPUCU)).toBeNull();
    expect(within(satirOf('CTP-404')).queryByTitle(XML_IPUCU)).not.toBeNull();
    expect(within(satirOf('CTP-401')).queryByTitle(PDF_IPUCU)).not.toBeNull();
    expect(within(satirOf('CTP-403')).queryByTitle(PDF_IPUCU)).not.toBeNull();   // GİB kodu olmasa da PDF kimlikle istenebilir
  });

  it('XML: uuid (soyulmuş GİB numarası) + belge türü + yön «giden»; e-Arşiv satırında tür `e-arsiv`', async () => {
    await ciz({ bekle: 'CTP-401' });
    fireEvent.click(within(satirOf('CTP-401')).getByTitle(XML_IPUCU));
    await waitFor(() => expect(indirilen).toEqual(['CTP-401.xml']));
    sekme('E-Arşiv');
    fireEvent.click(within(satirOf('CTP-402')).getByTitle(XML_IPUCU));
    await waitFor(() => expect(indirilen).toEqual(['CTP-401.xml', 'CTP-402.xml']));
    expect(vi.mocked(eBelgeIndir).mock.calls.map(c => c[0])).toEqual([
      { tur: 'xml', uuid: ETTN.kabul, belgeTuru: 'e-fatura', yon: 'giden', dosyaAdi: 'CTP-401' },
      { tur: 'xml', uuid: ETTN.arsiv, belgeTuru: 'e-arsiv', yon: 'giden', dosyaAdi: 'CTP-402' },
    ]);
    expect(indirmeIstekleri()).toEqual([
      { yol: '/api/mikro/ebelge/xml', govde: { uuid: ETTN.kabul, tur: 'e-fatura', yon: 'giden' } },
      { yol: '/api/mikro/ebelge/xml', govde: { uuid: ETTN.arsiv, tur: 'e-arsiv', yon: 'giden' } },
    ]);
  });
});

// ── (f) GİB rozeti ──────────────────────────────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — GİB rozeti sunucunun son sorgusunu gösterir, TIKLANAMAZ (EG10)', () => {
  const DURUMLAR: Array<{ ad: string; cevap: () => Promise<unknown>; metin: string; zaman: string | null; ton: string; ipucu: string | null }> = [
    { ad: 'başarılı ve taze', cevap: () => json(ozet()), metin: 'GİB bağlı', zaman: '08.12 03:21', ton: 'green', ipucu: '12 belge soruldu' },
    { ad: 'başarılı ama 36 saatten eski', cevap: () => json(ozet({ durumSorgu: iyi(UC_GUN_ONCE, '') })), metin: 'GİB: son sorgu 3 gün önce', zaman: '05.12 03:21', ton: 'amber', ipucu: null },
    { ad: 'başarısız', cevap: () => json(ozet({ durumSorgu: kotu(GECE, 'Mikro yanıt vermedi') })), metin: 'GİB: son sorgu başarısız', zaman: '08.12 03:21', ton: 'red', ipucu: 'Mikro yanıt vermedi' },
    { ad: 'hiç sorgulanmadı', cevap: () => json(ozet({ durumSorgu: null })), metin: 'GİB: henüz sorgulanmadı', zaman: null, ton: 'gray', ipucu: null },
    { ad: 'özet alınamadı (500)', cevap: () => json({ error: 'sunucu hatası' }, false), metin: 'GİB durumu —', zaman: null, ton: 'gray', ipucu: null },
    { ad: 'özet alınamadı (ağ)', cevap: () => Promise.reject(new Error('ağ yok')), metin: 'GİB durumu —', zaman: null, ton: 'gray', ipucu: null },
    { ad: 'yükleniyor (yanıt yok)', cevap: () => new Promise<never>(() => {}), metin: 'GİB durumu —', zaman: null, ton: 'gray', ipucu: null },
  ];

  it.each(DURUMLAR)('$ad → «$metin»; rozet düğme DEĞİL, tıklamak hiçbir şey yazmaz ve istemez', async (d) => {
    ozetCevabi = d.cevap;
    await ciz({ bekle: 'CTP-401' });
    const metin = await within(rozet()).findByText(d.metin);
    expect(metin.className).toContain(`text-${d.ton}-`);
    expect(rozet().className).toContain(`bg-${d.ton}-50`);
    // Sorgu zamanı: yalnız sorgu varsa, İstanbul saatiyle; rozette başka metin yok.
    expect(rozet().textContent).toBe(d.zaman === null ? d.metin : `${d.metin}${d.zaman}`);
    expect(rozet().getAttribute('title')).toBe(d.ipucu);
    expect((rozet().textContent ?? '').toLocaleLowerCase('tr-TR')).not.toMatch(/bağlı değil|bagli degil/);

    // Tıklanamaz: düğme değil, düğme içinde değil, içinde düğme yok; eski anahtarın ipuçları yok.
    expect(rozet().tagName).toBe('SPAN');
    expect(rozet().closest('button')).toBeNull();
    expect(rozet().querySelector('button')).toBeNull();
    expect(screen.queryByTitle('Bağlantıyı kes')).toBeNull();
    expect(screen.queryByTitle('GIB bağlantısını etkinleştir')).toBeNull();
    const once = h.authFetch.mock.calls.length;
    fireEvent.click(rozet());
    fireEvent.click(metin);
    await Promise.resolve();
    expect(rozet().textContent).toBe(d.zaman === null ? d.metin : `${d.metin}${d.zaman}`);
    expect(h.authFetch.mock.calls.length).toBe(once);
    // `settings/gib`'e YAZILMAZ (ve dinlenmez): durumun tek kaynağı sunucunun özet ucu.
    expect(h.setDoc).not.toHaveBeenCalled();
    expect(h.updateDoc).not.toHaveBeenCalled();
    expect(h.addDoc).not.toHaveBeenCalled();
    expect(dinleyiciSayisi('gib')).toBe(0);
    expect(dinleyiciSayisi('luca')).toBe(1);              // sayaç çalışıyor: `settings/luca` dinleniyor
  });
});

// ── (g) Çekim uyarıları + (i) bilgi satırı ──────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — bilgi satırı ve başarısız çekim uyarıları (EG10 / EG11)', () => {
  it('bilgi satırı: kaynak notu + listeye girmeyen fatura sayıları (türü okunamayan 1, UUID\'siz 2); iptal / red / seri Q / alış sayılmaz', async () => {
    await ciz({ bekle: 'CTP-401' });
    expect(bilgiSatirlari()).toEqual([
      BILGI,
      '1 giden faturanın e-belge türü okunamadı · 2 giden faturada GİB numarası (UUID) yok: bu faturalar listede yok.',
    ]);
  });

  it('sayı satırı yalnız sayılan fatura varken ve yalnız sıfır olmayan kalemle: tek tür / tek UUID / hiç', async () => {
    koleksiyonAyarla('mikroFaturalar', [MF.kabul, MF.tursuz]);
    await ciz({ bekle: 'CTP-401' });
    expect(bilgiSatirlari()).toEqual([BILGI, '1 giden faturanın e-belge türü okunamadı: bu faturalar listede yok.']);
    cleanup();

    koleksiyonAyarla('mikroFaturalar', [MF.kabul, MF.uuidsiz]);
    await ciz({ bekle: 'CTP-401' });
    expect(bilgiSatirlari()).toEqual([BILGI, '1 giden faturada GİB numarası (UUID) yok: bu faturalar listede yok.']);
    cleanup();

    koleksiyonAyarla('mikroFaturalar', [MF.kabul, MF.gelen, MF.q, MF.iptal, MF.red]);
    await ciz({ bekle: 'CTP-401' });
    expect(bilgiSatirlari()).toEqual([BILGI]);
  });

  it('başarısız HER çekim bloğu ayrı uyarı satırı (ad + İstanbul saati + Mikro\'nun metni); başarılı blokta ve GİB sorgusu için satır yok', async () => {
    ozetCevabi = () => json(ozet({
      durumSorgu: kotu(GECE, 'GİB sorgusu düştü'),
      gelen: kotu(CEKIM_SAATI, MIKRO_METNI),
      eIrsaliyeGiden: iyi(CEKIM_SAATI, '4 kayıt'),
      eIrsaliyeGelen: kotu('2026-12-07T22:30:00.000Z', 'süre bütçesi doldu (3 sayfa okundu)'),
    }));
    await ciz({ bekle: 'CTP-401' });
    await within(rozet()).findByText('GİB: son sorgu başarısız');
    expect(bilgiSatirlari().slice(2)).toEqual([
      `Gelen kutusu son çekimi başarısız (08.12 03:31): ${MIKRO_METNI}`,
      'e-İrsaliye (gelen) son çekimi başarısız (08.12 01:30): süre bütçesi doldu (3 sayfa okundu)',
    ]);
    expect(bilgiSatirlari().join(' | ')).not.toContain('e-İrsaliye (giden)');
    expect(bilgiSatirlari().join(' | ')).not.toContain('GİB sorgusu düştü');
    // Uyarı satırı kırmızı; bilgi satırı değil.
    const uyari = screen.getByText(new RegExp('^Gelen kutusu son çekimi başarısız')).closest('p');
    expect(uyari?.className).toContain('text-red-600');
  });

  it('üç blok da başarısızsa üç satır (e-İrsaliye giden dâhil); notu boş blokta iki nokta, zamanı okunamayan blokta parantez basılmaz', async () => {
    ozetCevabi = () => json(ozet({
      gelen: kotu(CEKIM_SAATI, ''),
      eIrsaliyeGiden: kotu('bozuk-zaman', 'bakım kilidi: yedek alınıyor'),
      eIrsaliyeGelen: kotu(CEKIM_SAATI, 'Mikro yanıt vermedi'),
    }));
    await ciz({ bekle: 'CTP-401' });
    await screen.findByText(/^Gelen kutusu son çekimi başarısız/);
    expect(bilgiSatirlari().slice(2)).toEqual([
      'Gelen kutusu son çekimi başarısız (08.12 03:31)',
      'e-İrsaliye (giden) son çekimi başarısız: bakım kilidi: yedek alınıyor',
      'e-İrsaliye (gelen) son çekimi başarısız (08.12 03:31): Mikro yanıt vermedi',
    ]);
  });

  it('bloklar başarılıyken, hiç yazılmamışken ve özet alınamamışken uyarı satırı YOK (bilinmeyen durum «başarısız» sayılmaz)', async () => {
    const SENARYOLAR: Array<{ cevap: () => Promise<unknown>; rozet: string }> = [
      { cevap: () => json(ozet({ gelen: iyi(CEKIM_SAATI, '12 kayıt'), eIrsaliyeGiden: iyi(CEKIM_SAATI, '4 kayıt'), eIrsaliyeGelen: iyi(CEKIM_SAATI, '0 kayıt') })), rozet: 'GİB bağlı' },
      { cevap: () => json(ozet()), rozet: 'GİB bağlı' },
      { cevap: () => json({ error: 'sunucu hatası' }, false), rozet: 'GİB durumu —' },
    ];
    for (const s of SENARYOLAR) {
      ozetCevabi = s.cevap;
      await ciz({ bekle: 'CTP-401' });
      await within(rozet()).findByText(s.rozet);
      expect(bilgiSatirlari().slice(2)).toEqual([]);
      expect(screen.queryByText(/son çekimi başarısız/)).toBeNull();
      cleanup();
    }
  });
});

// ── (h) Çekme düğmeleri ─────────────────────────────────────────────────────────────────────────────────────────────────
describe('e-Belge Merkezi — «Giden» çekme düğmesi yok; çekimden sonra özet yeniden istenir (EG10 / EG11)', () => {
  it('«Giden» adlı tek düğme yön süzgecidir: çekme düğmesi yok, kalkan uca istek atılmaz', async () => {
    await ciz({ bekle: 'CTP-401' });
    expect(screen.queryByTitle(ESKI_GIDEN_IPUCU)).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Giden' })).toHaveLength(1);
    expect(yonDugmeleri('Giden')).toHaveLength(1);
    // «Gelen» adında iki düğme: yön süzgeci + çekme (ipuçlu).
    expect(screen.getAllByRole('button', { name: 'Gelen' })).toHaveLength(2);
    expect(screen.queryByTitle(GELEN_IPUCU)).not.toBeNull();
    expect(screen.queryByTitle(EIRSALIYE_IPUCU)).not.toBeNull();
    yon('Giden');
    expect(mikroYollari()).toEqual([OZET_YOLU]);          // yön süzgeci istek atmaz; `/api/mikro/ebelge/giden` yok
  });

  it('«Gelen» çekimi BİTİNCE özet ikinci kez istenir (bitmeden değil) ve uyarı satırı yeni duruma göre çizilir; Mikro\'nun hatası bildirimde', async () => {
    // İlk özet: gelen kutusu için kayıt yok. Çekim Mikro hatasıyla (502) döner; sunucu bloğu «başarısız» yazmıştır.
    let ozetSayaci = 0;
    ozetCevabi = () => json(ozet(++ozetSayaci === 1 ? {} : { gelen: kotu(CEKIM_SAATI, MIKRO_METNI) }));
    let cekimiBitir: (v: unknown) => void = () => {};
    cekimCevabi = () => new Promise(coz => { cekimiBitir = coz; });
    await ciz({ bekle: 'CTP-401' });
    await within(rozet()).findByText('GİB bağlı');
    expect(mikroYollari()).toEqual([OZET_YOLU]);
    expect(bilgiSatirlari().slice(2)).toEqual([]);

    fireEvent.click(screen.getByTitle(GELEN_IPUCU));
    await waitFor(() => expect(mikroYollari()).toEqual([OZET_YOLU, '/api/mikro/ebelge/gelen']));
    expect(await screen.findByText('Çekiliyor…')).toBeTruthy();
    expect(ozetIstekSayisi()).toBe(1);                    // çekim sürerken özet yeniden istenmez

    cekimiBitir({ ok: false, json: () => Promise.resolve({ success: false, error: MIKRO_METNI }) });
    await waitFor(() => expect(mikroYollari()).toEqual([OZET_YOLU, '/api/mikro/ebelge/gelen', OZET_YOLU]));
    expect(await screen.findByText(`Gelen kutusu son çekimi başarısız (08.12 03:31): ${MIKRO_METNI}`)).toBeTruthy();
    expect(screen.getAllByText(MIKRO_METNI).length).toBeGreaterThan(0);   // kırmızı bildirim (Mikro'nun metni)
    await waitFor(() => expect((screen.getByTitle(GELEN_IPUCU) as HTMLButtonElement).disabled).toBe(false));
  });

  it('başarılı çekimden ve e-İrsaliye çekiminden sonra da özet yeniden istenir (her çekim bir kez)', async () => {
    await ciz({ bekle: 'CTP-401' });
    await within(rozet()).findByText('GİB bağlı');
    fireEvent.click(screen.getByTitle(GELEN_IPUCU));
    expect(await screen.findByText('Gelen e-Fatura: 3 belge alındı.')).toBeTruthy();
    await waitFor(() => expect(ozetIstekSayisi()).toBe(2));
    await waitFor(() => expect((screen.getByTitle(EIRSALIYE_IPUCU) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getByTitle(EIRSALIYE_IPUCU));
    await waitFor(() => expect(ozetIstekSayisi()).toBe(3));
    expect(mikroYollari()).toEqual([OZET_YOLU, '/api/mikro/ebelge/gelen', OZET_YOLU, '/api/mikro/ebelge/eirsaliye', OZET_YOLU]);
  });

  it('çekim isteği fırlatsa da (sunucuya ulaşılamadı) özet yeniden istenir', async () => {
    cekimCevabi = () => Promise.reject(new Error('ağ yok'));
    await ciz({ bekle: 'CTP-401' });
    await within(rozet()).findByText('GİB bağlı');
    fireEvent.click(screen.getByTitle(GELEN_IPUCU));
    expect(await screen.findByText('Gelen e-Fatura çekilemedi — sunucuya ulaşılamadı.')).toBeTruthy();
    await waitFor(() => expect(ozetIstekSayisi()).toBe(2));
  });
});
