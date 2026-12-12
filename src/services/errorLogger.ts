/**
 * errorLogger.ts — tarayıcı hatalarını sunucuya bildirir (YY-1.1; 12.12.2026). Tek hat, tek yazan: `POST /api/istemci-hatasi`
 * (`src/server/routes/istemciHatasiRoutes.ts`); `clientErrors` koleksiyonuna YALNIZ sunucu yazar (genel `/api/db/clientErrors` yazımı kapalı).
 *
 * KAYNAKLAR (hepsi `hatayiBildir`e iner):
 *  • `window` `error` ve `unhandledrejection` olayları;
 *  • React hata sınırları (`TabErrorBoundary`, üst `ErrorBoundary` — `App.tsx`): `tur: 'react-sinir'`, eksik paket hatasıysa `parca`;
 *  • sessizce yutulan hatalar (`lib/errorSink` → `sessiz`; özgün tür ve koleksiyon `kaynak`ta) ve `utils/firebase.logFirestoreError`.
 *
 * KURALLAR (şartname K3 · K4):
 *  • OTURUM YOKSA HİÇ İSTEK ATILMAZ ve anahtar işaretlenmez (giriş ekranı ve tanıtım sayfası hataları bu adımda toplanmaz); rolsüz hesapta
 *    da gönderilmez (sunucu 403 `ROL_YOK` verirdi) — `App` bağlama `rolsuz` yazar.
 *  • Kişisel veri istemcide de süzülür (`lib/hataSuzgeci`; sunucu ayrıca süzer). Gövdede e-posta, kullanıcı ve kiracı kimliği YOK:
 *    kimliği sunucu damgalar.
 *  • Tekilleştirme: anahtar = süzülmüş iletinin ilk 200 karakteri + sekme (TÜR HARİÇ: aynı hata sınır + küresel yoldan gelirse tek
 *    istek). Anahtar YALNIZ istek 2xx dönünce 5 dk için işaretlenir; 429'da 1 dk (yeniden deneme yok). Başarısız / ağ hatalı gönderim
 *    anahtarı işaretlemez. Uçuştaki anahtar ikinci kez gönderilmez. Kayıt bellektedir (sayfa yenilenince sıfırlanır).
 *  • DÖNGÜ YOK: gönderim, modül düzeyi bayrakla yeniden girilemez; kendi isteğinin hatası yutulur ve `reportSilentError` ÇAĞIRILMAZ.
 *  • Gövde 14 KB'ı aşarsa önce `yigin`, sonra `bilesenYigini` kırpılır (sunucu ayrıştırıcısı 16 KB'ta 413 verir).
 *  • Bağlam (`baglamiAyarla`): alt sekme `AppContent`ten gelir (modül düzeyi tek kayıt; çıkışta temizlenir). Sekme KİMLİĞİ her bildirimde
 *    `location.pathname`den okunur (`lib/hataSekmesi`). Gövde, belirteç beklendikten SONRA kurulur: sınırın `componentDidCatch`i yazımdan
 *    hemen önce koşsa bile bağlam o ana kadar güncellenmiş olur.
 *  • BİLİNEN KAYIP: yayın sonrası açık kalan ESKİ paketli sekmeler eski yola (`/api/db/clientErrors`) yazmaya çalışır ve 403 alır.
 */
import { getAuth } from 'firebase/auth';
import { setErrorReporter } from '../lib/errorSink';
import { suzVeKirp } from '../lib/hataSuzgeci';
import { parcaHatasiMi } from '../lib/hataParcaDeseni';
import { sekmeKimligi } from '../lib/hataSekmesi';
import { gomuluSurumuOku } from '../lib/yeniSurum';
import {
  HATA_ALAN_SINIRLARI, HATA_ISTEMCI_GOVDE_ESIGI_BAYT, ISTEMCI_HATASI_UCU, type GonderilenHataTuru,
} from '../lib/istemciHatasi';

const TEKILLESTIRME_MS = 5 * 60 * 1000;
const SEL_SUSTURMA_MS = 60 * 1000;
const KAYIT_SINIRI = 200;

/** Bir bildirimin girdisi. `ileti` ve `yigin` ikisi de boşsa gönderilmez (sunucu 400 verirdi). */
export interface HataBildirimi {
  tur: GonderilenHataTuru;
  ileti: string;
  yigin?: string;
  bilesenYigini?: string;
  kaynak?: string;
}

/** `AppContent`in yazdığı, bildirimlerin okuduğu bağlam. */
export interface HataBaglami {
  /** Etkin üst sekmenin alt sekmesi (`lib/hataSekmesi.altSekmeKimligi`); yoksa boş. */
  altSekme: string;
  /** Oturum açık ama rol atanmamış: bildirim gönderilmez. */
  rolsuz: boolean;
}

const baglam: HataBaglami = { altSekme: '', rolsuz: false };
const susturulan = new Map<string, number>();
const ucusta = new Set<string>();
let iceride = false;
let dinleyicilerBagli = false;

export function baglamiAyarla(k: Partial<HataBaglami>): void {
  if (typeof k.altSekme === 'string') baglam.altSekme = k.altSekme;
  if (typeof k.rolsuz === 'boolean') baglam.rolsuz = k.rolsuz;
}

/** YALNIZ TEST İÇİN: tekilleştirme kaydını ve uçuştaki anahtarları sıfırlar. */
export function hataKaydiniSifirla(): void {
  susturulan.clear();
  ucusta.clear();
  iceride = false;
}

const baytUzunlugu = (g: Record<string, string>): number => new TextEncoder().encode(JSON.stringify(g)).length;

/** Alanın sonundan karakter atar; bir karakter JSON'da en çok 6 bayt tutar (`\u0001`), bu yüzden adım `fazla / 6`dır ve eşik tutana kadar
 *  döner (en çok birkaç tur). Yüksek vekil çiftin yarısı kalmaz. */
function sondanKirp(g: Record<string, string>, alan: 'yigin' | 'bilesenYigini'): void {
  let metin = g[alan];
  if (metin === undefined) return;
  for (let fazla = baytUzunlugu(g) - HATA_ISTEMCI_GOVDE_ESIGI_BAYT; fazla > 0 && metin.length > 0; fazla = baytUzunlugu(g) - HATA_ISTEMCI_GOVDE_ESIGI_BAYT) {
    let kes = Math.max(0, metin.length - Math.max(1, Math.ceil(fazla / 6)));
    const son = metin.charCodeAt(kes - 1);
    if (kes > 0 && son >= 0xd800 && son <= 0xdbff) kes -= 1;
    metin = metin.slice(0, kes);
    if (metin === '') delete g[alan]; else g[alan] = metin;
  }
}

function govdeyiSigdir(g: Record<string, string>): void {
  sondanKirp(g, 'yigin');
  sondanKirp(g, 'bilesenYigini');
}

async function gonder(b: HataBildirimi): Promise<void> {
  if (baglam.rolsuz) return;
  const kullanici = getAuth().currentUser;
  if (!kullanici) return;                                 // oturum yok: istek yok, anahtar işaretlenmez
  let belirtec: string;
  try { belirtec = await kullanici.getIdToken(); } catch { return; }

  const ileti = suzVeKirp(b.ileti, HATA_ALAN_SINIRLARI.ileti);
  const yigin = suzVeKirp(b.yigin, HATA_ALAN_SINIRLARI.yigin);
  if (ileti === '' && yigin === '') return;
  const sekme = sekmeKimligi(window.location.pathname);
  const anahtar = `${ileti.slice(0, 200)}|${sekme}`;
  const simdi = Date.now();
  const susturmaBitisi = susturulan.get(anahtar);
  if ((susturmaBitisi !== undefined && susturmaBitisi > simdi) || ucusta.has(anahtar)) return;
  for (const [k, bitis] of susturulan) if (bitis <= simdi) susturulan.delete(k);
  if (susturulan.size > KAYIT_SINIRI) susturulan.clear();

  const tur: GonderilenHataTuru = b.tur === 'react-sinir' && parcaHatasiMi(b.ileti) ? 'parca' : b.tur;
  const govde: Record<string, string> = { tur, ileti, sekme, yol: window.location.pathname };
  if (yigin !== '') govde.yigin = yigin;
  const bilesen = suzVeKirp(b.bilesenYigini, HATA_ALAN_SINIRLARI.bilesenYigini);
  if (bilesen !== '') govde.bilesenYigini = bilesen;
  const kaynak = suzVeKirp(b.kaynak, HATA_ALAN_SINIRLARI.kaynak);
  if (kaynak !== '') govde.kaynak = kaynak;
  if (baglam.altSekme !== '') govde.altSekme = baglam.altSekme;
  const surum = gomuluSurumuOku(document);
  if (surum !== null) govde.surum = surum;
  const tarayici = typeof navigator === 'undefined' ? '' : navigator.userAgent.slice(0, HATA_ALAN_SINIRLARI.tarayici);
  if (tarayici !== '') govde.tarayici = tarayici;
  govdeyiSigdir(govde);

  ucusta.add(anahtar);
  try {
    iceride = true;                                       // fetch çağrısı sırasında eşzamanlı yeniden giriş düşer
    let yanit: Promise<Response>;
    try {
      yanit = fetch(ISTEMCI_HATASI_UCU, {
        method: 'POST',
        headers: { Authorization: `Bearer ${belirtec}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(govde),
      });
    } finally { iceride = false; }
    const sonuc = await yanit;
    if (sonuc.ok) susturulan.set(anahtar, Date.now() + TEKILLESTIRME_MS);
    else if (sonuc.status === 429) susturulan.set(anahtar, Date.now() + SEL_SUSTURMA_MS);
  } catch { /* ağ hatası: yutulur, tekrar bildirilmez, anahtar işaretlenmez */ }
  finally { ucusta.delete(anahtar); }
}

/** Hata sınırlarının ve küresel yakalayıcıların ORTAK giriş noktası. Asla fırlatmaz, asla beklenmez. */
export function hatayiBildir(b: HataBildirimi): void {
  if (iceride) return;
  iceride = true;
  try { void gonder(b).catch(() => { /* asla uygulamayı kırma */ }); }
  catch { /* asla uygulamayı kırma */ }
  finally { iceride = false; }
}

export function initErrorLogger(): void {
  // Yutulan hataları da bu hatta bağla (dbClient → errorSink → burası): `sessiz` tür, özgün tür ve koleksiyon `kaynak`ta.
  setErrorReporter((kind, message, stack, extra) => {
    if (kind === 'error' || kind === 'unhandledrejection') {
      hatayiBildir({ tur: kind, ileti: message, yigin: stack });
      return;
    }
    const koleksiyon = typeof extra?.coll === 'string' ? extra.coll : '';
    hatayiBildir({ tur: 'sessiz', ileti: message, yigin: stack, kaynak: `sessiz:${kind}:${koleksiyon}` });
  });
  if (dinleyicilerBagli) return;
  dinleyicilerBagli = true;

  window.addEventListener('error', (e) => {
    hatayiBildir({
      tur: 'error', ileti: e.message || 'Unknown error', yigin: e.error?.stack,
      kaynak: `${e.filename}:${e.lineno}`,
    });
  });

  window.addEventListener('unhandledrejection', (e) => {
    const reason = e.reason;
    hatayiBildir({
      tur: 'unhandledrejection', ileti: reason instanceof Error ? reason.message : String(reason),
      yigin: reason instanceof Error ? reason.stack : undefined,
    });
  });
}
