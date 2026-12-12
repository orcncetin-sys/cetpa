/**
 * oturma.ts — «ekran oturdu» yardımcısı. Sabit bekleme YOK (`waitForTimeout` yasak); iki olay temelli ölçüt:
 *
 *  1. POZİTİF İŞARET (ekranın tohumlu, adlı kaydı `main` içinde görünür) ile HATA SINIRI metni YARIŞTIRILIR; hangisi önce gelirse.
 *     Hata önce gelirse neyin çöktüğünü yazan iletiyle KIRMIZI.
 *  2. AKIŞ OTURUMU: veri `/api/db/stream` (SSE) `init` olaylarıyla gelir ve akış hiç kapanmaz. «Bekleyen istek kalmadı» ölçütü veri
 *     gelmeden «oturdu» der (ölçüldü: açılışta ~220–890 ms arası bekleyen istek yok ama veri henüz gelmemiş; istemcinin ikinci akışı
 *     400 ms ertelemeyle bağlanır). Bu yüzden: en az bir `init` alınmış VE uçuşta SSE-dışı belge / betik / stil / fetch isteği yok VE
 *     son akış etkinliğinden bu yana `SESSIZLIK_PENCERESI_MS` geçmiş VE sonlu süreli (geçiş) animasyon sürmüyor: geçiş
 *     animasyonu sürerken ekran oturmuş sayılmaz. Bu pencere TEK izinli süredir (dbClient'in 400 ms yeniden
 *     bağlanma ertelemesi + oturum denetimi payı). Pozitif işareti OLMAYAN ekranda oturma yalnız bu ölçüttür.
 *     İşaretli ekranda da akış oturumu beklenir: veri çökmesi (adsız kayıt gibi) ikinci koleksiyonun gelişiyle de çıkabilir;
 *     işaret göründüğü anda «hata yok» demek onu kaçırırdı. Yokluk denetimleri oturmadan SONRA yapılır.
 * Üst sınır aşılırsa neyin beklendiğini yazan iletiyle KIRMIZI.
 */
import type { E2ESayfa } from './tarayici';
import { anaMetin } from './secici';
import { HATA_SINIRI } from './metinler';

/** Tek izinli süre: son akış etkinliğinden (akış isteği, `init`, istek bitişi) beri sessizlik. */
export const SESSIZLIK_PENCERESI_MS = 700;
export const OTURMA_USTSINIR_MS = 15_000;

export interface OturmaSecenegi {
  /** `main` içinde TAM eşleşen, tohumlu pozitif işaret (yoksa yalnız akış oturumu beklenir). */
  isaret?: string;
  /** İletide görünen ad: hangi ekran / adım. */
  nerede: string;
  /** true: hata sınırının ÇIKMASI beklenir (hata görünürlüğü senaryosu); çıkınca döner, çıkmazsa kırmızı. */
  hataBeklenir?: boolean;
  ustSinirMs?: number;
}

/** Sonlu (süreli) çalışan animasyon sayısı: geçiş animasyonu sürerken ekran «oturmuş» sayılmaz; sonsuz döngüler (yükleme dönmesi, nabız) sayılmaz. */
const suruyorAnimasyon = (s: E2ESayfa): Promise<number> => s.sayfa.evaluate(() =>
  document.getAnimations().filter(a => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming().endTime ?? Infinity)).length);

const uyu = (ms: number): Promise<void> => new Promise(r => setTimeout(r, ms));

export async function ekranOtur(s: E2ESayfa, o: OturmaSecenegi): Promise<void> {
  const ust = o.ustSinirMs ?? OTURMA_USTSINIR_MS;
  const hata = s.sayfa.getByText(HATA_SINIRI).first();
  const hataVar = async (): Promise<boolean> => (await s.sayfa.getByText(HATA_SINIRI).count()) > 0;

  if (o.hataBeklenir) {
    try { await hata.waitFor({ state: 'visible', timeout: ust }); }
    catch { throw new Error(`[${o.nerede}] hata sınırı metni beklendi ama ${ust} ms içinde çıkmadı`); }
    return;
  }

  if (o.isaret !== undefined) {
    const isaret = anaMetin(s.sayfa, o.isaret).first();
    const ilk = await Promise.race([
      isaret.waitFor({ state: 'visible', timeout: ust }).then(() => 'isaret' as const, () => 'zaman' as const),
      hata.waitFor({ state: 'visible', timeout: ust }).then(() => 'hata' as const, () => 'zaman' as const),
    ]);
    if (ilk === 'hata') throw new Error(`[${o.nerede}] «${o.isaret}» yerine hata sınırı çıktı (ekran çöktü)`);
    if (ilk === 'zaman') throw new Error(`[${o.nerede}] «${o.isaret}» ${ust} ms içinde \`main\` içinde görünmedi (ne işaret ne hata sınırı geldi)`);
  }

  const son = Date.now() + ust;
  for (;;) {
    if (await hataVar()) throw new Error(`[${o.nerede}] akış oturumu beklenirken hata sınırı çıktı (ekran çöktü)`);
    const a = s.akis;
    const sessiz = Date.now() - a.sonEtkinlik;
    if (a.initSayisi >= 1 && a.ucustaki === 0 && sessiz >= SESSIZLIK_PENCERESI_MS && (await suruyorAnimasyon(s)) === 0) return;
    if (Date.now() > son) {
      throw new Error(`[${o.nerede}] akış ${ust} ms içinde oturmadı: init sayısı=${a.initSayisi} (≥ 1 beklenir), uçuştaki istek=${a.ucustaki} (0 beklenir), son etkinlikten beri=${sessiz} ms (≥ ${SESSIZLIK_PENCERESI_MS} beklenir)`);
    }
    await uyu(50);
  }
}

/** Adrese gider (belge yüklemesi) ve ekranın oturmasını bekler. */
export async function adreseGit(s: E2ESayfa, yol: string, o: OturmaSecenegi): Promise<void> {
  await s.sayfa.goto(`${s.yerel}${yol}`, { waitUntil: 'load' });
  await ekranOtur(s, o);
}
