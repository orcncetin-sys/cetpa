import type { Express, Request, Response } from 'express';
import { getMikroCreds, mikroBugun, mikroHata, mikroSatirlar, sqlTarih } from '../../mikroClient.js';
import {
  gelenFaturalar,
  eIrsaliyeListesi,
  eBelgeDurumSorgulama,
  eBelgeXml,
  eMukellefSorgulama,
  gelenFaturaPdf,
  faturaPdf,
  type GelenFaturalarGovdesi,
  type EIrsaliyeListesiGovdesi,
} from '../../mikro/okuyanIstemci.js';
import { pgServerTimestamp } from '../../pgShim.js';
import { AYAR_AYRACI } from '../../../lib/tenantErisim.js';
import { MF_KAYNAGI, mfKaynaksizMi } from '../../../lib/mfKaynagi.js';
import { faturasizSeriMi } from '../../../lib/faturasizSeri.js';
import { ALIS_IADESI_NEDENI, alisIadesiBasligiMi, yalnizIadedenIptalMi } from '../../../lib/alisIadesi.js';
import { yaziciyiIstegeBagla } from '../../bakimKilidi.js';
import { arkaPlanIsiKosan } from '../../mikro/arkaPlanIsi.js';
import { guidAnahtari } from '../../mikro/faturaTani.js';
import { guidParantezsiz } from '../../../lib/ettn.js';
import { bekletmeKarari, cariAnahtari, cetpaBaglariniKur } from '../../mikro/faturaBekletme.js';
import { gibDurumTara, taramaNotu, type TaramaFaturasi } from '../../mikro/gibDurumTarama.js';
import { gibDurumCoz, gibRedMi, gibReddedildi, faturaEttn } from '../../../lib/gibDurum.js';
import {
  faturaYonu,
  faturadanSiparis,
  siparisTuretmeNotu,
  satisFaturasiHareketleri,
  mfKalemleri,
  kalemYenilenmeli,
  okumaArizasiUyarisi,
  OKUMA_ARIZASI_ESIK,
} from '../../mikro/eslemeFatura.js';
import { eBelgeleriNormalize } from '../../mikro/eBelge.js';
import { ebelgeGovdesi, GOVDE_ESIGI, govdeYokIletisi } from '../../mikro/ebelgeGovde.js';
import { ilkBes, kaynaksizNotu, kaynaksizIsaretNotu, kaynaksizEsikNotu } from '../../mikro/faturadanSiparisNotu.js';
import { MF_KAYNAKSIZ_ESIGI, mfKaynaksizIsaretle } from '../../mikro/mfKaynaksizIsareti.js';
import type { MikroRouteCtx } from '../mikroRoutes.js';
import type { EBelgeCekimSonucu } from './turler.js';

export function ebelgeRoutes(app: Express, C: MikroRouteCtx) {
  /** GİB / alıcı durumu taraması — gece cron'u ve `POST /api/mikro/import/gib-durum` AYNI gövdeyi koşar (mikro/gibDurumTarama.ts,
   *  kural lib/gibDurum.ts). Yalnız kiracının kendi `mikroFaturalar` dokümanlarını okur ve yalnız `gibDurum` + `gibRed` yazar;
   *  `update` var olmayan dokümanı diriltmez (pgShim). Mikro'ya YAZMAZ (durum sorgusu salt okuma). */
  async function gibDurumTaramasi(companyId: string, butceMs: number, actor: { uid: string; email: string }, denetimKiracisi?: string) {
    const t0 = Date.now();
    const faturalar = (await C.loadCompanyDocs('mikroFaturalar', companyId)) as unknown as TaramaFaturasi[];
    const s = await gibDurumTara({
      faturalar, simdi: () => Date.now(), butceMs,
      sorgula: (ettn, eBelgeTipi, ms) => eBelgeDurumSorgulama({ EBelge: { EFaturaTipi: 0, EBelgeTipi: eBelgeTipi, UUID: ettn } }, { zamanAsimiMs: ms }),
      yaz: async (id, alanlar) => { await C.getAdminDb().collection('mikroFaturalar').doc(id).update(alanlar); },
    });
    let not = taramaNotu(s);
    // Red durumu DEĞİŞTİYSE ya da koleksiyonda reddedilmiş fatura VARSA MF siparişleri eşlenir (faturadan-sipariş'in iptal eşlemesiyle
    // AYNI gövde): gece taraması bayrağı yazıp siparişi 'Teslim edildi' bırakırsa sipariş tabanlı ciro, "Faturadan Sipariş Türet" elle
    // koşulana kadar reddedilen faturayı saymaya devam ederdi (şartname kapısı 2026-10-02). Tetik OLAYA değil DURUMA bağlı (inceleme
    // 2026-10-02): eşleme reddin ilk görüldüğü koşuda atlanır / hata alırsa, fatura 'kesin' olduğu için bir daha aday olmaz ve olay
    // bir daha doğmazdı. `mfIptalEsle` idempotent (işaretli siparişe ikinci yazım yok). Yönü okunamayan fatura varsa eşleme ATLANIR
    // (belirsiz koruması — aynı kural). Kalıcı uyarılar (belirsiz başlık, Cetpa siparişli red) her gece nota YIĞILMAZ: ek not yalnız
    // red değiştiğinde ya da bir sipariş gerçekten değiştiğinde yazılır.
    const degisti = s.yeniRed > 0 || s.redKalkti > 0;
    if (degisti || faturalar.some(f => gibReddedildi(f))) {
      try {
        const guncel = await C.loadCompanyDocs('mikroFaturalar', companyId);
        if (guncel.some(f => faturaYonu(f as Record<string, unknown>) === null)) { if (degisti) not += ' · sipariş eşlemesi ATLANDI (yönü okunamayan fatura var)'; }
        else {
          const iptal = await mfIptalEsle(companyId, guncel as Record<string, unknown>[], await C.loadCompanyDocs('orders', companyId), false);
          const ek = iptalNotlari(iptal);
          if (ek.length && (degisti || iptal.iptalEdilen > 0 || iptal.iptalGeriAlinan > 0 || (iptal.kaynaksizIsaret !== null && iptal.kaynaksizIsaret.kaldirilan > 0))) not += ` · ${ek.join(' · ')}`;
        }
      } catch (e) { not += ` · ⚠ sipariş eşlemesi başarısız: ${e instanceof Error ? e.message : String(e)}`; }
    }
    // Hiç yanıt alınamadıysa (aday var, hepsi hata) koşu BAŞARISIZ yazılır — Senkronizasyon Geçmişi yeşil görünmesin.
    const basarisiz = s.aday > 0 && s.soruldu === 0 && s.hata > 0;
    // `denetimKiracisi` YALNIZ gece çağrısında verilir (YY-1.2 K4): sistem aktörünün kullanıcı belgesi yok, denetim satırı `'system'`
    // kiracısına düşüp hedef kiracının Denetim Kaydı'nda görünmüyordu. Elle uçta çağrı biçimi DEĞİŞMEZ.
    if (denetimKiracisi) await C.writeSyncLog('EBelgeDurumSorgulamaV2', 'mikroFaturalar', `GİB durum taraması: ${not}`, !basarisiz, null, basarisiz ? s.ilkHata : null, Date.now() - t0, actor, undefined, { denetimKiracisi });
    else await C.writeSyncLog('EBelgeDurumSorgulamaV2', 'mikroFaturalar', `GİB durum taraması: ${not}`, !basarisiz, null, basarisiz ? s.ilkHata : null, Date.now() - t0, actor);
    return { s, not, basarisiz };
  }
  /** Tarama + e-Belge durum belgesinin `durumSorgu` bloğu (şartname «e-belge gece» EG4, 08.12.2026): Pano E-Belge kartı ve e-Belge
   *  Merkezi rozeti bu bloğu okur (eskiden elle tıklanan `settings/gib.connected`). TEK yerde, gece ve elle uç için AYNI ölçüt:
   *    • Mikro en az bir belgeye durum döndü (`soruldu > 0`) → başarılı (kısmi hata ve kalan sayısı notta);
   *    • aday var, hiçbiri yanıt almadı (`basarisiz`: syncLog ile aynı ölçüt) → başarısız;
   *    • ikisi de değilse (aday yok) blok YAZILMAZ: sorgu yapılmadan «GİB bağlı» denmez, önceki kayıt kendi zamanıyla kalır;
   *    • istisna → başarısız yazılır, istisna çağırana AYNEN ulaşır (gece adımının ve ucun `catch` davranışı değişmez). */
  async function gibDurumCalistir(companyId: string, butceMs: number, actor: { uid: string; email: string }, denetimKiracisi?: string) {
    try {
      const r = await gibDurumTaramasi(companyId, butceMs, actor, denetimKiracisi);
      if (r.s.soruldu > 0) await eBelgeDurumYaz(companyId, 'durumSorgu', true, r.not);
      else if (r.basarisiz) await eBelgeDurumYaz(companyId, 'durumSorgu', false, r.not);
      return r;
    } catch (e) {
      await eBelgeDurumYaz(companyId, 'durumSorgu', false, (e instanceof Error ? e.message : String(e)).slice(0, 200));
      throw e;
    }
  }
  /** POST /api/mikro/import/gib-durum — satış e-belgelerinin GİB / alıcı durumunu şimdi sorgula (Entegrasyon ekranı düğmesi).
   *  Senkron: bütçe 90 sn (IIS/ARR ~120 sn); yetmezse `note` kaç belgenin kaldığını söyler, yeniden basılır (sorulanlar yazıldı).
   *  KAPI = eşdeğer işlemin kapısı (fatura-listesi importu): MFA + `mikroFaturalar` YAZMA rolü + hız sınırı + bakım kilidi.
   *  Arka plan importu koşarken 409: pgShim'de merge/update atomik değil (oku → tüm JSON'u geri yaz) — tarama ile fatura-listesi
   *  aynı dokümana eşzamanlı yazarsa biri ötekinin alanlarını (gibRed ya da cha_*) ezerdi. Aynı anda ikinci tarama da 409. */
  let gibTaramasiKosuyor = false;
  app.post('/api/mikro/import/gib-durum', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-import:gib-durum:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }
    const kosan = arkaPlanIsiKosan();
    if (kosan || gibTaramasiKosuyor) {
      return res.status(409).json({ success: false, error: kosan ? `Şu an bir Mikro importu çalışıyor (${kosan}) — bitince tekrar deneyin.` : 'GİB durum taraması zaten çalışıyor.' });
    }
    gibTaramasiKosuyor = true;
    const t0 = Date.now();
    try {
      const cid = await C.reqCompanyId(req);
      const { s, not, basarisiz } = await gibDurumCalistir(cid, 90_000, C.reqActor(req));
      await C.writeAuditLog(C.reqActor(req), 'GİB Durum Taraması', not);
      // Hiç yanıt alınamadıysa BAŞARILI denmez (inceleme 2026-10-02: kart yeşil "0 kayıt" basıyor, Tümünü Çek adımı "tamam" sayıyordu).
      // HTTP 200 kalır: 5xx, IIS/ARR hata sayfasına dönüşüp istemcinin `r.json()`'unu patlatabilir; istemci `success`'e bakar.
      if (basarisiz) return res.json({ success: false, error: `GİB durumları sorgulanamadı — ${not}`, total: 0, kalan: s.kalan, hata: s.hata });
      // `eksik`: tarama yarım (süre doldu / bazı sorgular düştü) — sorulanlar yazıldı ama adım "tamam" DEĞİL.
      res.json({ success: true, eksik: s.kalan > 0 || s.hata > 0, total: s.soruldu, note: not, red: s.red, yeniRed: s.yeniRed, kalan: s.kalan, hata: s.hata, duration: Date.now() - t0 });
    } catch (err) {
      console.error('[mikro/import/gib-durum]', err);
      res.status(500).json({ success: false, error: 'GİB durumları sorgulanamadı.' });
    } finally { gibTaramasiKosuyor = false; }
  });
  // ── e-Belge Merkezi: listeleme / durum / mükellef / PDF ─────────────────────
  //
  // 2026-07-30'da eklendi. Buraya kadar EBelgeMerkezi ekranı TAMAMEN ELLE
  // giriliyordu (belge no/alıcı/tutar kullanıcı yazıyordu, "gönder" yalnız
  // yerel bir alanı 'Gönderildi' yapıyordu) — Mikro/GİB ile hiç konuşmuyordu.
  //
  // V17'de yön başına farklı yol var:
  //   GELEN e-fatura  → GelenFaturalarV2 (GİB listesi, resmi metot)
  //   GİDEN e-fatura/e-arşiv → liste metodu YOK, SqlVeriOkuV2 ile
  //                            EBELGE_EVRAK_HAREKETLERI tablosundan
  //   e-irsaliye (iki yön) → EIrsaliyeListesiV2
  // Hepsi `eBelgeler` koleksiyonuna yazılır; `yon` ve `tur` alanlarıyla ayrışır.

  // İPTAL EDİLEN SATIŞ FATURASI (2026-09-25 kullanıcı isteği + şartname v2 D2, VARSAYILAN): kaynağı Mikro'da iptal
  // edilen MF siparişi 'Cancelled' olur ("başka bir hesaplamaya dahil olmasın" — K2 iptal hariç: pano ciro grafikleri,
  // /api/reports/summary ve haftalık e-posta iptali DIŞLAR, 2026-09-25; `utils/siparis.siparisIptalMi`); önceki durum
  // saklanır, iptal GERİ ALINIRSA (fatura yeniden geçerli listede, iptal listesinde değil) o duruma döner. Yalnız
  // SATIŞ (cha_tip 0) eşlenir; aynı anahtar hem geçerli hem iptal listesindeyse DOKUNULMAZ, sayılır. İşaret alanı
  // (`iptalKaynagi:'mikro'`) tekrar koşuda durumu yeniden yazmayı önler. Kalem modunda koşmaz. Hiç geçerli satış
  // faturası kalmasa da (erken dönüş) KOŞAR — hepsi iptal edildiyse de siparişler 'İptal' olmalı (inceleme 2026-09-25).
  // ALICI REDDİ (2026-10-02, fatura 389 — lib/gibDurum): reddedilen satış faturası İPTAL kümesine katılır; yalnız SATIŞ
  // başlıklarından kurulur (aynı sıra numarasında alış başlıkları var: 389). Aynı anahtarda hem reddedilmiş/iptal hem
  // geçerli başlık varsa (aynı numaralı iki başlık — 246) siparişe DOKUNULMAZ, sayılır.
  // KAYNAKSIZ: MF siparişinin faturası ne geçerli ne iptal/red listesinde (Mikro'dan silinmiş fatura — 325). Bu turda durum
  // DEĞİŞTİRİLMEZ, yalnız sayılır (kaç tane ve neden ölçülmedi). CETPA SİPARİŞLİ RED: reddedilen fatura Cetpa'dan kesilmiş
  // (kaynağı 'mikro-fatura' olmayan, `ettn`'si reddedilen faturanın ETTN'siyle eşleşen) siparişe bağlıysa sipariş durumu DEĞİŞMEZ
  // (elle açılmış siparişi kendiliğinden iptal etmek kullanıcı kararı ister) — sayılır ve notta söylenir.
  // KAYNAKSIZ İŞARETİ (şartname «Mikro bağlantı B» B2, 05.11.2026; kullanıcı kararı «Rozet + ciro dışı»): kaynaksız MF siparişine
  // sunucunun türettiği `mfKaynaksiz` işareti yazılır (ciro / KDV okuyucuları onu dışlar: lib/mfKaynagi.mfKaynaksizMi); kaynak geri
  // gelirse (geçerli YA DA iptal listesinde, belirsiz dal dâhil) işaret kalkar. Kaldırma `kaynaksizSay` false iken de (GİB taraması)
  // yapılır: listede görünen fatura kanıttır. Yazıcı doğrudan SQL, olağandışılık eşiği ve kiracı / kaynak koşulları:
  // server/mikro/mfKaynaksizIsareti. Durum, silme, iptal YOK.
  // ALIŞ İADESİ (kullanıcı kararı 31.12.2026 — lib/alisIadesi): tedarikçiye kesilen iade faturası (satış başlığı + `cha_normal_Iade` 1)
  // sipariş / ciro SAYILMAZ: ondan MF türetilmez, mevcut MF siparişi silinmeden aynı düzenekle iptal olur (işaret Mikro'da kalkarsa
  // geri alınır). Neden `iptalNedeni` alanındadır ('alisIadesi' | null); Vergi Takvimi KDV önerisi ve Satışlar bunu okur. İade
  // başlığı geçerli kümeye SATIR süzgeciyle girmez: aynı numarada iade olmayan geçerli başlık varsa anahtar geçerlide kalır ve
  // siparişe dokunulmaz (her koşuda belirsiz notu — bilinen sınır).
  type IptalSonucu = {
    iptalEdilen: number; iptalGeriAlinan: number; iptalBelirsiz: number; redIptal: number; iadeIptal: number; kaynaksiz: string[]; cetpaSiparisliRed: string[];
    /** İşaret sonucu; havuz yoksa (lokal) ya da koşmadıysa `null`. */
    kaynaksizIsaret: { isaretlenen: number; kaldirilan: number; esikAsildi: number | null } | null;
  };
  const BOS_IPTAL: IptalSonucu = { iptalEdilen: 0, iptalGeriAlinan: 0, iptalBelirsiz: 0, redIptal: 0, iadeIptal: 0, kaynaksiz: [], cetpaSiparisliRed: [], kaynaksizIsaret: null };
  /** Notta siparişin adı: sipariş numarası, yoksa kimliği (`mfIptalEsle` ve faturadan-sipariş G3a ortak). */
  const siparisAdi = (o: Record<string, unknown>) => (typeof o.orderNumber === 'string' && o.orderNumber ? o.orderNumber : String(o.id));
  async function mfIptalEsle(
    cid: string, hamFaturalar: readonly Record<string, unknown>[], mevcutSip: readonly Record<string, unknown>[], kaynaksizSay: boolean,
  ): Promise<IptalSonucu> {
    let iptalEdilen = 0, iptalGeriAlinan = 0, iptalBelirsiz = 0, redIptal = 0, iadeIptal = 0;
    const anahtarOf = (seri: unknown, sira: unknown) => `${String(seri ?? '').trim()}|${String(sira ?? '').trim()}`;
    const faturaAnahtari = (f: Record<string, unknown>) => anahtarOf(f.cha_evrakno_seri, f.cha_evrakno_sira);
    const satis = hamFaturalar.filter(f => faturaYonu(f) === 'satis');
    const reddedilen = satis.filter(gibReddedildi);
    const mikroIptal = (await C.loadCompanyDocs('mikroIptalFaturalar', cid)).filter(f => faturaYonu(f as Record<string, unknown>) === 'satis');
    const redAnahtarlari = new Set(reddedilen.map(faturaAnahtari));
    const mikroIptalAnahtarlari = new Set(mikroIptal.map(f => faturaAnahtari(f as Record<string, unknown>)));
    const iadeAnahtarlari = new Set(satis.filter(f => alisIadesiBasligiMi(f) && !gibReddedildi(f)).map(faturaAnahtari));
    const iptalSatis = new Set([...mikroIptalAnahtarlari, ...redAnahtarlari, ...iadeAnahtarlari]);
    const gecerliSatis = new Set(satis.filter(f => !gibReddedildi(f) && !alisIadesiBasligiMi(f)).map(faturaAnahtari));
    // Cetpa'dan kesilmiş faturanın siparişi ETTN ile eşlenir (`/api/mikro/fatura/kaydet` siparişe `ettn` yazar). Numara alanları
    // KULLANILMAZ (inceleme 2026-10-02): `mikroEvrakNo` SİPARİŞ evrakının numarasıdır (fatura sayacından bağımsız) ve
    // `mikroFaturaNo`'nun seri/sıra biçimi ölçülmedi — numarayla eşlemek ilgisiz, geçerli bir siparişi "elle iptal edin" diye gösterebilirdi.
    // Anahtar `guidAnahtari` (mikro/faturaTani — süslü parantez + küçük harf); burada duran yerel kopya G3a'da (2026-10-18) kaldırıldı:
    // faturadan-sipariş'in «Cetpa siparişine bağlı» dışlaması AYNI işlevi çağırır, iki eşleme ayrışamaz.
    const redEttnleri = new Set(reddedilen.map(f => guidAnahtari(faturaEttn(f))).filter(Boolean));
    const kaynaksiz: string[] = [], cetpaSiparisliRed: string[] = [];
    const isaretAdaylari: string[] = [], isaretKaldir: string[] = [];
    let iBatch = C.getAdminDb().batch(); let iOps = 0;
    for (const o of mevcutSip) {
      if (o.source !== MF_KAYNAGI) {
        const ettn = guidAnahtari(o.ettn);
        if (ettn && redEttnleri.has(ettn) && o.status !== 'Cancelled') {
          cetpaSiparisliRed.push(`${siparisAdi(o)}${typeof o.mikroFaturaNo === 'string' && o.mikroFaturaNo ? ` (fatura ${o.mikroFaturaNo})` : ''}`);
        }
        continue;
      }
      const ev = (o.mikroEvrak ?? {}) as { seri?: unknown; sira?: unknown };
      if (ev.sira == null) continue;
      const k = anahtarOf(ev.seri, ev.sira);
      const iptalde = iptalSatis.has(k), gecerlide = gecerliSatis.has(k);
      // Kaynağı listede görünen işaretli sipariş: işaret kalkar (belirsiz dal dâhil; `kaynaksizSay`'dan bağımsız).
      if ((iptalde || gecerlide) && mfKaynaksizMi(o)) isaretKaldir.push(String(o.id));
      if (iptalde && gecerlide) { iptalBelirsiz++; continue; }
      // Zaten iptal edilmiş sipariş hesaplara girmiyor — her koşuda yeniden uyarı üretmesin (inceleme 2026-10-02). İstisna: iade
      // yüzünden iptal olan sipariş KDV önerisinde kalır; faturası Mikro'dan silindiyse öteki siparişler gibi kaynaksız sayılır.
      if (!iptalde && !gecerlide) {
        if (kaynaksizSay && (o.status !== 'Cancelled' || yalnizIadedenIptalMi(o))) { kaynaksiz.push(siparisAdi(o)); isaretAdaylari.push(String(o.id)); }
        continue;
      }
      const ref = C.getAdminDb().collection('orders').doc(String(o.id));
      const neden = iadeAnahtarlari.has(k) ? ALIS_IADESI_NEDENI : null;
      if (iptalde && o.iptalKaynagi !== 'mikro') {
        iBatch.update(ref, { status: 'Cancelled', iptalKaynagi: 'mikro', iptalNedeni: neden,
          iptalOncekiDurum: typeof o.status === 'string' ? o.status : null, mikroIptalGoruldu: pgServerTimestamp() });
        iptalEdilen++;
        // Sayaç önceliği: red → Mikro iptal listesi → iade (bir sipariş bir kez sayılır).
        if (redAnahtarlari.has(k)) redIptal++;
        else if (!mikroIptalAnahtarlari.has(k)) iadeIptal++;
      } else if (iptalde && (o.iptalNedeni ?? null) !== neden) {
        // Zaten iptalli: yalnız neden tazelenir (iade faturası sonradan Mikro'da iptal / red edilirse bayat kalmasın).
        iBatch.update(ref, { iptalNedeni: neden });
      } else if (!iptalde && gecerlide && o.iptalKaynagi === 'mikro') {
        // Önceki durum bilinmiyorsa MF siparişinin OLUŞTURMA durumu ('Delivered', eslemeFatura.faturadanSiparis).
        iBatch.update(ref, { status: typeof o.iptalOncekiDurum === 'string' ? o.iptalOncekiDurum : 'Delivered',
          iptalKaynagi: null, iptalOncekiDurum: null, iptalNedeni: null, mikroIptalGoruldu: null });
        iptalGeriAlinan++;
      } else continue;
      if (++iOps >= 450) { await iBatch.commit(); iBatch = C.getAdminDb().batch(); iOps = 0; }
    }
    if (iOps > 0) await iBatch.commit();
    const kaynaksizIsaret = await mfKaynaksizIsaretle(C.getPgPool?.() ?? null, cid,
      { adaylar: isaretAdaylari, kaldirilacak: isaretKaldir, simdiIso: new Date().toISOString() },
      (id, data) => C.broadcastDocChange('orders', 'set', id, data));
    return { iptalEdilen, iptalGeriAlinan, iptalBelirsiz, redIptal, iadeIptal, kaynaksiz, cetpaSiparisliRed, kaynaksizIsaret };
  }
  const iptalNotlari = (r: IptalSonucu) => [
    r.iptalEdilen - r.redIptal - r.iadeIptal > 0 ? `${r.iptalEdilen - r.redIptal - r.iadeIptal} MF siparişi Mikro'da faturası iptal edildiği için 'İptal' yapıldı` : null,
    r.redIptal > 0 ? `${r.redIptal} MF siparişi faturasını alıcı reddettiği (GİB 2002) için 'İptal' yapıldı` : null,
    r.iadeIptal > 0 ? `${r.iadeIptal} MF siparişi tedarikçiye kesilen iade faturası olduğu için 'İptal' yapıldı` : null,
    r.iptalGeriAlinan > 0 ? `${r.iptalGeriAlinan} MF siparişinin iptali geri alındı (fatura yeniden geçerli)` : null,
    r.iptalBelirsiz > 0 ? `${r.iptalBelirsiz} evrak numarasında hem geçerli hem iptal/reddedilmiş/iade başlık var — sipariş durumuna DOKUNULMADI (faturaları yeniden çekin, GİB taramasını yeniden çalıştırın; aynı numarada iade ve satış başlığı varsa bu not kalıcıdır)` : null,
    r.cetpaSiparisliRed.length > 0 ? `⚠ ${r.cetpaSiparisliRed.length} reddedilen fatura Cetpa'dan kesilmiş siparişe bağlı: ${ilkBes(r.cetpaSiparisliRed)} — siparişi elle iptal edin` : null,
    // Üretici + açılış tanısının ayrıştırıcısı TEK modülde (mikro/faturadanSiparisNotu; şartname «Mikro bağlantı A» A8).
    r.kaynaksiz.length > 0 ? kaynaksizNotu(r.kaynaksiz.length, r.kaynaksiz) : null,
    // B2 işaret notları (aynı modül; BH21): eşik aşıldıysa ⚠, işaret değiştiyse sayılar. Ayrı syncLog satırı açılmaz.
    r.kaynaksizIsaret?.esikAsildi != null ? kaynaksizEsikNotu(r.kaynaksizIsaret.esikAsildi, MF_KAYNAKSIZ_ESIGI) : null,
    r.kaynaksizIsaret && (r.kaynaksizIsaret.isaretlenen > 0 || r.kaynaksizIsaret.kaldirilan > 0)
      ? kaynaksizIsaretNotu(r.kaynaksizIsaret.isaretlenen, r.kaynaksizIsaret.kaldirilan) : null,
  ].filter((x): x is string => x !== null);
  // ── Faturadan sipariş türetme — TEK GÖVDE, İKİ ÇAĞIRAN (şartname «fatura gövde + gece MF» G3 / § 3, 2026-10-18) ──────────
  // Panel ucu (`MikroSyncPanel` «Faturadan Sipariş Türet» / «Tümünü Çek») ve 03:20 gece işi AYNI işlevi koşar (`gibDurumCalistir`
  // deseni). Gövdenin ayrıntısı yukarıdaki `POST /api/mikro/import/faturadan-siparis` belgesinde. İşlev HTTP'ye, bakım kilidine,
  // syncLog'a ve denetim kaydına DOKUNMAZ — onlar çağıranın sözleşmesi: uçta mevcut davranış aynen (423 kilidi, başarıda denetim +
  // syncLog), gecede `yaziciOlarakCalistir` + her koşuda TAM BİR sistem syncLog satırı (tek denetim, hedef kiracıya). Kalem yenileme
  // (`kalemYenile: 'onizle' | 'uygula'`) yalnız uçtan gelir; gece verilmez.
  type FaturadanSiparisSonucu =
    /** Geçerli satış faturası yok (erken dönüş). `yonsuz` > 0: faturalar var ama yönü okunamadı. */
    | { tur: 'faturaYok'; yonsuz: number; note: string | null; message: string }
    | { tur: 'onizleme'; govde: Record<string, unknown> }
    | { tur: 'tamam'; created: number; denetimOzeti: string; govde: Record<string, unknown> };
  async function faturadanSiparisCalistir(cid: string, secenek: { kalemYenile?: unknown }): Promise<FaturadanSiparisSonucu> {
    const pool = C.getPgPool();
    const ham = await C.loadCompanyDocs('mikroFaturalar', cid);
    // Yönü okunamayan fatura SATIŞ SAYILMAZ: eski `?? 0` bir ALIŞ faturasından
    // sipariş türetip ciroyu şişiriyordu (server/mikro/eslemeFatura.faturaYonu).
    const yonlu = ham.map(f => ({ f, yon: faturaYonu(f as Record<string, unknown>) }));
    // ALICININ REDDETTİĞİ satış e-Faturası (GİB 2002, lib/gibDurum — fatura 389, 2026-10-02) Mikro'da iptal bayrağı TAŞIMAZ ve
    // fatura-listesi'nde geçerli görünür. Kullanıcı kararı (2026-09-25): hesaplara girmez → yeni MF siparişi TÜRETİLMEZ, mevcut
    // MF siparişi iptal eşlemesinde iptal edilen faturayla AYNI muameleyi görür.
    // Alış iadesinden de (31.12.2026, lib/alisIadesi) MF türetilmez.
    const satisFaturalari = yonlu.filter(y => y.yon === 'satis' && !gibReddedildi(y.f as Record<string, unknown>)
      && !alisIadesiBasligiMi(y.f as Record<string, unknown>)).map(y => y.f);
    const yonsuz = yonlu.filter(y => y.yon === null).length;
    const kalemYenile = secenek.kalemYenile;
    const onizleme = kalemYenile === 'onizle';
    // KALEM MODU (önizle/uygula): YALNIZ mevcut MF siparişinin kalemi — yeni sipariş oluşturulmaz, eski alan onarımı
    // yapılmaz (inceleme 2026-09-25: 'uygula' tüm importu koşturuyor, önizleme ise yalnız kalem sayısını gösteriyordu).
    const yalnizKalem = kalemYenile === 'onizle' || kalemYenile === 'uygula';
    // İptal / red eşlemesi üst düzey `mfIptalEsle`'de (gece GİB taraması da aynı gövdeyi koşar). Kaynaksız sayımı yalnız geçerli
    // satış faturası VARKEN: hiç fatura çekilmemişken tüm MF siparişleri "kaynaksız" görünürdü (şartname kapısı 2026-10-02).
    const iptalEsle = (mevcutSip: readonly Record<string, unknown>[]) => mfIptalEsle(cid, ham, mevcutSip, satisFaturalari.length > 0);
    if (!satisFaturalari.length) {
      // ERKEN DÖNÜŞ SAYACI YUTMAZ (2026-09-19 hakem bulgusu): yönü okunamayan N fatura
      // tek iz bırakmadan "Satış faturası bulunamadı — önce Faturaları Çek çalıştırın"
      // mesajına dönüşüyordu; kullanıcı ZATEN yaptığı adıma geri yollanıyor, gerçek
      // neden (cha_tip okunamıyor) hiçbir yerde görünmüyordu. Üstelik MikroSyncPanel
      // .handleExtraPull yalnız `note`u basar — `message` ekranda HİÇ görünmez.
      const erkenNot: string[] = [];
      // Faturaların TAMAMI yönsüz ve yeterince satır varsa bu veri değil okuma arızasıdır.
      if (yonsuz === ham.length && ham.length >= OKUMA_ARIZASI_ESIK) {
        const uyari = okumaArizasiUyarisi(['cha_tip']);
        if (uyari) { console.warn('[faturadan-siparis]', uyari); erkenNot.push(uyari); }
      }
      const sayac = siparisTuretmeNotu({ turetilen: 0, tutarsiz: 0, yonsuz,
        miktarsizKalem: 0, tutarsizKalem: 0, kalemKaynagiYok: 0, pgYok: !pool });
      if (sayac) erkenNot.push(sayac);
      // Yalnız GERÇEKTEN geçerli satış faturası yoksa: yön okunamadığı için buraya düşüldüyse (yonsuz > 0) geçerli küme
      // boş görünür ve "hem geçerli hem iptal → dokunma" koruması devre dışı kalır (delta hakem 2026-09-25).
      if (!yalnizKalem && yonsuz === 0) erkenNot.push(...iptalNotlari(await iptalEsle(await C.loadCompanyDocs('orders', cid))));
      return { tur: 'faturaYok', yonsuz,
        note: erkenNot.join(' · ') || null,
        message: yonsuz > 0
          ? `${yonsuz} faturanın yönü okunamadı — satış faturası ayırt edilemedi.`
          : 'Satış faturası bulunamadı — önce "Faturaları Çek" çalıştırın.' };
    }

    const mevcutSiparisler = await C.loadCompanyDocs('orders', cid);
    const mevcutIdler = new Set(mevcutSiparisler.map(o => String(o.id ?? '')));
    // BACKFILL (2026-09-03 code review): `faturali`/`mikroFaturaNo` alanları bu uca
    // sonradan eklendi; idempotent atlama yüzünden ÖNCEKİ koşuların yazdığı kayıtlara
    // hiç ulaşmıyordu. Sonuç: aynı listede kimi sipariş "MİKRO FATURA", kimi
    // "FATURASIZ" görünüyor ve zaten Mikro'da kesilmiş faturada "Mikro'ya e-Fatura
    // gönder" düğmesi duruyordu. Eksik alanı olan eski kayıtları onar.
    // HEDEF SERİDEN (şartname q-serisi v3 QH5, 2026-11-05): seri Q MF faturasızdır (`false`), diğeri `true` — `faturadanSiparis`
    // ile AYNI kural (lib/faturasizSeri). Seçim de hedefle karşılaştırır: yalnız `faturali !== true` kalsaydı yeni Q MF'si `false`
    // doğar, ertesi gece `true`'ya çevrilirdi (her yeni Q bir gece faturasız, sonra kalıcı faturalı; MF-Q1 hiç dönmezdi).
    // `mikroEvrak` yoksa hedef bugünkü gibi `true` (parite). Hedefiyle aynı kayda yazılmaz (iki ardışık koşu: ikincisi 0 yazım).
    const faturaliHedefi = (x: Record<string, unknown>): boolean => {
      const ev = x.mikroEvrak;
      return ev && typeof ev === 'object' ? !faturasizSeriMi((ev as { seri?: unknown }).seri) : true;
    };
    const backfillGerekli = mevcutSiparisler.filter(o => {
      const x = o as Record<string, unknown>;
      return x.source === MF_KAYNAGI && (x.faturali !== faturaliHedefi(x) || !x.mikroFaturaNo);
    });

    // Cari adları: PG aynası (tek sorgu). Kalemler: kiracının stok hareketleri + stok adları (fatura başına sorgu YOK).
    const cariAd = new Map<string, string>();
    if (pool) {
      const cr = await pool.query(`SELECT cari_kod, COALESCE(cari_unvan1, '') AS unvan FROM mikro_cari_hesaplar`);
      for (const row of cr.rows) cariAd.set(String(row.cari_kod), String(row.unvan));
    }
    const hareketler = satisFaturasiHareketleri(await C.loadCompanyDocs('inventoryMovements', cid));
    const stokAdlari = new Map<string, string>();
    for (const u of await C.loadCompanyDocs('inventory', cid)) {
      const sku = String((u as Record<string, unknown>).sku ?? '').trim();
      const ad = String((u as Record<string, unknown>).name ?? '').trim();
      if (sku && ad && !stokAdlari.has(sku)) stokAdlari.set(sku, ad);
    }
    const mevcutMf = new Map(mevcutSiparisler
      .filter(o => (o as Record<string, unknown>).source === MF_KAYNAGI)
      .map(o => [String(o.id ?? ''), o as Record<string, unknown>]));
    // Kalem sayaçları YAZILAN kalemler için (yeni sipariş + otomatik doldurulan); yenileme adayları AYRI sayılır.
    let miktarsizKalem = 0, tutarsizKalem = 0, kalemKaynagiYok = 0, bosDoldurulan = 0;
    let kalemYenilenecek = 0, kalemYenilenen = 0, yenileMiktarsiz = 0, yenileTutarsiz = 0, kalemAzalan = 0, kaynaksizBekleyen = 0;
    // K-MF-SİL: Cetpa'da silinmiş MF siparişlerinin mezarları — yeniden yaratılırken not düşülür (kalem modunda okunmaz).
    const mezarlar = yalnizKalem ? new Map<string, Record<string, unknown>>()
      : new Map((await C.loadCompanyDocs('siparisMezarlari', cid)).map(m => [String(m.id ?? ''), m as Record<string, unknown>]));
    let geriGelen = 0;
    const kalemOrnek: Array<{ orderNumber: string; eski: number; yeni: number }> = [];

    let batch = C.getAdminDb().batch();
    let ops = 0, created = 0, skipped = 0, onarilan = 0, tutarsizSiparis = 0;
    for (const o of yalnizKalem ? [] : backfillGerekli) {
      const x = o as Record<string, unknown>;
      const ev = (x.mikroEvrak ?? {}) as { seri?: unknown; sira?: unknown };
      // Evrak no yalnız mikroEvrak'tan türetilir; yoksa alan yazılmaz (uydurma yok).
      const evrakNo = ev.sira != null ? `${String(ev.seri ?? '')}${String(ev.sira)}` : null;
      batch.update(C.getAdminDb().collection('orders').doc(String(x.id)), {
        faturali: faturaliHedefi(x),
        ...(evrakNo ? { mikroFaturaNo: evrakNo } : {}),
      });
      onarilan++;
      if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    }
    // G3a — CETPA'DAN KESİLMİŞ FATURA TÜRETİLMEZ (şartname «fatura gövde + gece MF» § 4, 2026-10-18; kapı bulgusu gece-isi-1).
    // `/api/mikro/fatura/kaydet` Cetpa siparişine `ettn` yazar; o fatura gece fatura-listesiyle `mikroFaturalar`'a düşer. Dışlama
    // yokken aynı satış için ikinci (MF) sipariş türüyor, silinse mezar notuyla ertesi koşuda geri geliyordu (çift ciro, çift sevkiyat).
    // Eşleme YALNIZ ETTN ile — `mfIptalEsle`'nin «Cetpa siparişli red» eşlemesiyle AYNI anahtar (`guidAnahtari`: süslü parantez ve
    // harf büyüklüğü farkı tutmayı bozmaz). `mikroFaturaNo` / `mikroEvrak` KULLANILMAZ: biçimi ölçülmedi / sipariş evrakının numarası.
    // `hasInvoice: true` ama geçerli ETTN'si olmayan Cetpa siparişi (kaydet yolu ETTN okuyamadı) tahminle EŞLENMEZ — ayrı sayılır,
    // nota örnekle düşer. Cetpa kümesine yalnız GEÇERLİ ETTN girer (`cetpaEttnAnahtari`; § 8 H4 — sıfır ETTN'li tek sipariş `cha_uuid`'i
    // sıfır olan TÜM faturaları bastırırdı). Küme ETTN → { işaretteki cari, sipariş } (§ 9.B B3): ETTN tutuyor ama iki cari de
    // biliniyor ve FARKLIYSA fatura bastırılmaz (bağ kurulmaz, nota düşer), bekletme kuralından geçer.
    //
    // H1 — BEKLETME (§ 8 İ-1 + § 9.A A1–A6, 2026-10-19): Mikro'ya gönderilmiş ama hangi faturaya karşılık geldiği BİLİNMEYEN Cetpa
    // siparişi (işaret `gonderiliyor` / `belirsiz`, ya da `gonderildi` + geçerli ETTN yok) varken aynı carinin talep gününden sonraki
    // YENİ faturası türetilmez — o sipariş Mikro'da kesildiyse ikinci (MF) sipariş türerdi. Tahminle eşleme YOK; bekletme geçicidir:
    // sonuç çözülünce («Mikro'da var» + ETTN, «ETTN ekle», «Mikro'da yok») sonraki koşuda türer ya da G3a ile bağlanır. Kural ve
    // kümeler server/mikro/faturaBekletme (saf). Küme yalnız varsayılan modda kurulur; mevcut MF siparişlerine (kalem doldurma, iptal
    // eşlemesi) dokunmaz; mezarlı fatura da bekletilir (geri getirilmez). Sayaç `skipped`'e KATILMAZ. Değişmez (varsayılan mod):
    // created + skipped + cetpaSiparisineBagli + bekletilen === satisFaturalari.length. Yanıt sözleşmesi DEĞİŞMEZ (A6): sayı yalnız
    // `not`a girer (denetim özetine ve gece syncLog'una kendiliğinden düşer).
    const baglar = cetpaBaglariniKur(mevcutSiparisler, siparisAdi, { bekletme: !yalnizKalem, simdi: new Date() });
    // § 9.A A7 — ETTN'si GEÇERLİ ama hiçbir Mikro faturasıyla tutmayan yeni Cetpa siparişi: ne bekletilir ne bağlanır (ayna 90
    // günlük pencere — bekletme kuralına çevrilseydi eski siparişler kalıcı bekletmeye düşerdi). Yalnız sayılır. Küme GİB reddi
    // süzgecinden ÖNCEKİ tüm satış faturalarından (reddedilen fatura da «tutar»).
    const satisEttnleri = new Set(yonlu.filter(y => y.yon === 'satis').map(y => guidAnahtari(faturaEttn(y.f as Record<string, unknown>))).filter(Boolean));
    const ettnTutmayan = yalnizKalem ? [] : baglar.yakinGonderilen.filter(g => !satisEttnleri.has(g.ettn)).map(g => g.siparis);
    let cetpaSiparisineBagli = 0;
    const bekletilen = { cari: 0, carisiBilinmeyen: 0 };
    const bekletenSiparisler = { cari: new Set<string>(), carisiBilinmeyen: new Set<string>() };
    const cariCeliskili: string[] = [];
    for (const f of satisFaturalari) {
      const x = f as Record<string, unknown>;
      const anahtar = `${String(x.cha_evrakno_seri ?? '').trim()}|${String(x.cha_evrakno_sira ?? '').trim()}`;
      // Gövde tek kaynakta (server/mikro/eslemeFatura.faturadanSiparis): doküman id
      // biçimi ve tüm alanlar BİREBİR aynı; tek fark tutar bilinmiyorsa totalPrice
      // alanının HİÇ YAZILMAMASI. Okuyan tarafın durumu (hangi yüzey `siparisTutari`
      // kullanıyor, hangisi hâlâ ham topluyor) eslemeFatura.ts'teki uyarıda.
      const hareket = hareketler.get(anahtar) ?? [];
      const k = mfKalemleri(hareket, x.cha_meblag, sku => stokAdlari.get(sku));
      const t = faturadanSiparis(x, k.kalemler,
        { companyId: cid, cariUnvan: cariAd.get(String(x.cha_kod ?? '').trim()) });
      if (!t) { skipped++; continue; }                  // evrak sıra no yok
      if (mevcutIdler.has(t.id)) {
        skipped++;
        const mevcut = mevcutMf.get(t.id);
        if (!mevcut) continue;
        // Kaynak BOŞSA kıyas yapılamaz: yalnız sürüme bakılır (kaynaksız bekleyen sayılır).
        if (!kalemYenilenmeli(mevcut.lineItems, k.kalemler.length > 0 ? k.kalemler : undefined)) continue;
        const eskiSayi = Array.isArray(mevcut.lineItems) ? mevcut.lineItems.length : 0;
        // Kaynak yok: yazılacak kalem yok — sessiz kalmaz, sayılır ("önce Stok Hareketleri").
        if (k.kalemler.length === 0) { kaynaksizBekleyen++; continue; }
        if (!yalnizKalem && eskiSayi === 0) {
          // VARSAYILAN MOD: BOŞ kalemi doldurmak ekleme — kullanıcı verisini değiştirmez; Tümünü Çek'in ana yolu
          // (inceleme 2026-09-25, CONFIRMED: sipariş stok hareketinden önce türediyse bir daha hiç dolmuyordu).
          batch.update(C.getAdminDb().collection('orders').doc(t.id), { lineItems: k.kalemler });
          bosDoldurulan++;
          miktarsizKalem += k.miktarsiz; tutarsizKalem += k.tutarsiz;
          if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
          continue;
        }
        // Mevcut kalemi DEĞİŞTİRMEK (eski biçim → sürüm 2) ya da kalem modunda boşu doldurmak: yalnız açık
        // önizle → uygula ile; satır eşleme yok, kalemler kaynaktan BÜTÜNÜYLE yazılır.
        kalemYenilenecek++;
        yenileMiktarsiz += k.miktarsiz; yenileTutarsiz += k.tutarsiz;
        if (k.kalemler.length < eskiSayi) kalemAzalan++;
        if (kalemOrnek.length < 10) kalemOrnek.push({ orderNumber: String(mevcut.orderNumber ?? t.id), eski: eskiSayi, yeni: k.kalemler.length });
        if (kalemYenile === 'uygula') {
          batch.update(C.getAdminDb().collection('orders').doc(t.id), { lineItems: k.kalemler });
          kalemYenilenen++;
          if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
        }
        continue;
      }
      if (yalnizKalem) continue;                        // kalem modunda yeni sipariş OLUŞTURULMAZ
      // G3a (yukarıda): fatura bir Cetpa siparişine ETTN ile bağlıysa MF siparişi YARATILMAZ — mezarlı olsa da geri getirilmez.
      // Cari çelişkisi (B3): iki cari de biliniyor ve farklı → bağ KURULMAZ, fatura bekletme kuralından geçer.
      const faturaEttnKimligi = guidAnahtari(faturaEttn(x));
      const bag = faturaEttnKimligi ? baglar.ettnler.get(faturaEttnKimligi) : undefined;
      if (bag) {
        const faturaCarisi = cariAnahtari(t.doc.mikroCariKod), siparisCarisi = cariAnahtari(bag.cariKod);
        if (faturaCarisi && siparisCarisi && faturaCarisi !== siparisCarisi) cariCeliskili.push(bag.siparis);
        else { cetpaSiparisineBagli++; continue; }
      }
      // H1 bekletme (yukarıda) — G3a'nın hemen ardında, kalem sayaçlarından / `created`'dan / mezar bloğundan ÖNCE.
      const bekleten = bekletmeKarari(baglar, t.doc.mikroCariKod, t.doc.orderDate);
      if (bekleten) {
        bekletilen[bekleten.neden]++;
        for (const ad of bekleten.siparisler) bekletenSiparisler[bekleten.neden].add(ad);
        continue;
      }
      if (hareket.length === 0) kalemKaynagiYok++;
      miktarsizKalem += k.miktarsiz; tutarsizKalem += k.tutarsiz;
      if (t.tutarBilinmiyor) tutarsizSiparis++;
      created++;
      // Cetpa'da silinmişti → notla geri gelir (sistem notu AYRI alan; kullanıcının iç notu `notes`a geri konur).
      const mezar = mezarlar.get(t.id);
      const geriGelis = mezar && mezar.geriGeldi !== true ? {
        sistemNotu: `Cetpa'da ${typeof mezar.silinmeGunu === 'string' ? mezar.silinmeGunu : 'bilinmeyen bir tarihte'} `
          + `${typeof mezar.silenAd === 'string' && mezar.silenAd ? mezar.silenAd : 'bir kullanıcı'} tarafından silinmişti — Mikro'dan yeniden geldi.`,
        ...(typeof mezar.silinenNot === 'string' && mezar.silinenNot ? { notes: mezar.silinenNot } : {}),
      } : {};
      batch.set(C.getAdminDb().collection('orders').doc(t.id), {
        ...t.doc,
        ...geriGelis,
        // Fatura tarihi sipariş tarihi olarak işlenir (kullanıcının isteği).
        createdAt: t.olusturmaTarihi ?? pgServerTimestamp(),
      });
      if (mezar && mezar.geriGeldi !== true) {
        batch.update(C.getAdminDb().collection('siparisMezarlari').doc(t.id), { geriGeldi: true, geriGelmeZamani: pgServerTimestamp() });
        geriGelen++;
        if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
      }
      if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    }
    if (ops > 0) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    // Yönü okunamayan fatura varken (yonsuz > 0) iptal eşlemesi KOŞMAZ: o fatura geçerli kümede görünmez, "hem geçerli hem
    // iptal → dokunma" koruması onun için devre dışı kalırdı (son hakem 2026-09-25, PLAUSIBLE). Not bunu söyler.
    const iptalAtlandi = !yalnizKalem && yonsuz > 0;
    const iptal: IptalSonucu = yalnizKalem || iptalAtlandi ? BOS_IPTAL : await iptalEsle(mevcutSiparisler);
    const { iptalEdilen, iptalGeriAlinan, iptalBelirsiz } = iptal;
    if (ops > 0) await batch.commit();

    // (Ad `kalemKaynaksizNotu`: içe aktarılan `kaynaksizNotu` (fatura kaynağı yok) ile karışmasın; bu not KALEM kaynağı içindir.)
    const kalemKaynaksizNotu = kaynaksizBekleyen > 0
      ? `${kaynaksizBekleyen} MF siparişinin kalemi boş/eski ama stok hareketi yok — önce "Stok Hareketleri"ni çekin` : null;
    const not = (yalnizKalem
      ? [
          yenileTutarsiz > 0 ? `${yenileTutarsiz} kalemin tutarı çözülemiyor — yenilenirse '—' görünür` : null,
          yenileMiktarsiz > 0 ? `${yenileMiktarsiz} kalemin miktarı bilinmiyor` : null,
          kalemAzalan > 0 ? `${kalemAzalan} siparişte kalem sayısı AZALIYOR — örnekleri kontrol edin` : null,
          kalemKaynaksizNotu,
        ]
      : [
          siparisTuretmeNotu({ turetilen: created, tutarsiz: tutarsizSiparis, yonsuz,
            miktarsizKalem, tutarsizKalem, kalemKaynagiYok, pgYok: !pool }),
          cetpaSiparisineBagli > 0 ? `${cetpaSiparisineBagli} fatura Cetpa siparişine bağlı (ETTN) — türetilmedi` : null,
          // İki dal AYNI «N fatura bekletildi» alt dizesiyle ve `⚠` ile başlar (§ 9.A A6 — açılış tanısı satırı uyarılı gösterir).
          bekletilen.cari > 0
            ? `⚠ ${bekletilen.cari} fatura bekletildi: aynı müşterinin Mikro'ya gönderilmiş ama hangi faturaya karşılık geldiği bilinmeyen Cetpa siparişi var (${ilkBes([...bekletenSiparisler.cari])}) — Siparişler'de sonucu çözün ya da ETTN ekleyin; çözülünce sonraki koşuda türer`
            : null,
          bekletilen.carisiBilinmeyen > 0
            ? `⚠ ${bekletilen.carisiBilinmeyen} fatura bekletildi: carisi okunamayan, Mikro'ya gönderilmiş ve sonucu bilinmeyen Cetpa siparişi var (${ilkBes([...bekletenSiparisler.carisiBilinmeyen])}) — bu yüzden tarih koşulunu sağlayan TÜM yeni faturalar bekletildi; Siparişler'de sonucu çözün ya da ETTN ekleyin; çözülünce sonraki koşuda türer`
            : null,
          cariCeliskili.length > 0
            ? `⚠ ${cariCeliskili.length} fatura: ETTN bir Cetpa siparişiyle tutuyor ama carisi farklı (${ilkBes(cariCeliskili)}) — bağ kurulmadı; siparişin ETTN'sini denetleyin`
            : null,
          ettnTutmayan.length > 0 ? `ETTN'si hiçbir Mikro faturasıyla tutmayan Cetpa siparişi: ${ettnTutmayan.length} (${ilkBes(ettnTutmayan)})` : null,
          baglar.ettnsizFaturali.length > 0
            ? `ETTN'siz Cetpa faturalı sipariş: ${baglar.ettnsizFaturali.length} (${ilkBes(baglar.ettnsizFaturali)}) — hiçbir faturayla eşlenmedi (tahmin edilmez); faturası Mikro'da hangisi, kontrol edin`
            : null,
          bosDoldurulan > 0 ? `${bosDoldurulan} kalemsiz MF siparişinin kalemi dolduruldu` : null,
          geriGelen > 0 ? `${geriGelen} silinmiş MF siparişi Mikro'dan notla yeniden geldi` : null,
          ...iptalNotlari(iptal),
          iptalAtlandi ? `${yonsuz} faturanın yönü okunamadığı için iptal eşlemesi ATLANDI — faturaları yeniden çekin` : null,
          kalemYenilenecek > 0 ? `${kalemYenilenecek} MF siparişinin kalemi eski biçimde ya da Mikro'daki satırlarla TUTMUYOR (eksik/değişmiş) — Entegrasyon → "MF Sipariş Kalemlerini Yenile"` : null,
          kalemKaynaksizNotu,
        ]).filter(Boolean).join(' · ') || null;
    if (not?.startsWith('UYARI:')) console.warn('[faturadan-siparis]', not);
    if (onizleme) {
      return { tur: 'onizleme', govde: { kalemYenilenecek, kalemOrnek, yenileTutarsiz, yenileMiktarsiz,
        kalemAzalan, kaynaksizBekleyen, total: satisFaturalari.length, note: not } };
    }
    return {
      tur: 'tamam', created,
      denetimOzeti: `${created} sipariş türetildi, ${skipped} atlandı, ${onarilan} eski kayıt onarıldı, ${bosDoldurulan} kalemsiz sipariş dolduruldu, ${kalemYenilenen} siparişin kalemi yenilendi, ${iptalEdilen} iptal edildi, ${iptalGeriAlinan} iptali geri alındı (${satisFaturalari.length} satış faturası)${not ? ` — ${not}` : ''}`,
      govde: { created, skipped, onarilan, bosDoldurulan, iptalEdilen, iptalGeriAlinan, iptalBelirsiz, kalemYenilenecek, kalemYenilenen, kalemOrnek,
        yenileTutarsiz, yenileMiktarsiz, kalemAzalan, kaynaksizBekleyen, total: satisFaturalari.length,
        // `kalemsiz` alanı KALDIRILDI: MikroSyncPanel jenerik kartı yalnız `note`u basıyor
        // (handleExtraPull, MikroSyncPanel.tsx 328-333) — bu uyarı ekranda HİÇ GÖRÜNMÜYORDU.
        // Artık aynı cümle `note` içinde, diğer sayaçlarla birlikte.
        note: not },
    };
  }
  // requireStaff (2026-10-02, sipariş satır süzgeci): yalnız requireAuth'tu — dış rol (B2B / Bayi) /api/db süzgecini bu uçtan aşıyordu.
  // Rol kapısı (2026-10-10): iç personel şartına `orders` yazma eklendi (kural dış rol içerdiği için `requireStaff` KALIR) — uç `orders` yazar; çağıran yalnız Ayarlar paneli.
  app.post('/api/mikro/import/faturadan-siparis', C.requireAuth, C.requireMfaVerified, C.requireStaff, C.requireCollectionAccess('orders', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    { const kilit = await yaziciyiIstegeBagla(C.getPgPool?.(), `mikro-import:${Date.now().toString(36)}`, res); if (kilit) return res.status(423).json({ success: false, error: `Bakım kilidi: ${kilit.aciklama} (${kilit.baslangic}) — veri bakımı bitince tekrar deneyin.` }); }   // lead yazıcısı: bakım scripti bunun bitmesini bekler (bakimKilidi.ts)
    const t0 = Date.now();
    try {
      const cid = await C.reqCompanyId(req);
      const r = await faturadanSiparisCalistir(cid, { kalemYenile: (req.body as { kalemYenile?: unknown } | undefined)?.kalemYenile });
      if (r.tur === 'faturaYok') return res.json({ success: true, created: 0, skipped: 0, total: 0, note: r.note, message: r.message });
      if (r.tur === 'onizleme') return res.json({ success: true, onizleme: true, ...r.govde, duration: Date.now() - t0 });
      await C.writeAuditLog(C.reqActor(req), 'Faturadan Sipariş', r.denetimOzeti);
      await C.writeSyncLog('faturadan-siparis', 'orders', String(r.created), true, null, null, Date.now() - t0, C.reqActor(req));
      res.json({ success: true, ...r.govde, duration: Date.now() - t0 });
    } catch (err) {
      console.error('[faturadan-siparis]', err);
      res.status(500).json({ success: false, error: err instanceof Error ? err.message : String(err) });
    }
  });
  // e-belge satırı → `eBelgeler` şeması: tek kaynak server/mikro/eBelge.ts (eBelgeNormalize/eBelgeleriNormalize).
  // Eski yerel işlev tutarı GEVŞEK regex'le (`/tutar|meblag|toplam/` — kdv_tutar / tutar_Guid de eşleşir) arayıp
  // okunamayan tutara ₺0 yazıyordu; artık ödenecek tutar en-spesifikten-genele seçilir, okunamazsa `tutar`
  // HİÇ yazılmaz ve yanıtın `note`una sayaç / okuma arızası uyarısı düşer.

  /** e-Belge durum belgesi (şartname «e-belge gece» EG4, 08.12.2026): kiracıya ait `settings/<cid>__gib`. DÖRT DÜZ blok, her biri
   *  `{ basarili, zaman, not }`; iç içe nesne YOK (`mergeDocData` sığ birleştirir: iç içe blokta tek yön yazımı öteki yönü silerdi).
   *  Her yazıcı YALNIZ kendi bloğunu yazar. Belgedeki eski `connected` / `lastCheck` alanları (ekrandan elle tıklanan anahtar)
   *  okunmaz ve yazılmaz. `settings` yalnız Yönetici / Müdür'e açık olduğu için ekranlar bu belgeyi `/api/db` ile DEĞİL,
   *  `GET /api/mikro/ebelge/ozet` ile okur (Muhasebe de görsün). */
  type EBelgeDurumBlogu = 'durumSorgu' | 'gelen' | 'eIrsaliyeGiden' | 'eIrsaliyeGelen';
  const EBELGE_DURUM_BLOKLARI: readonly EBelgeDurumBlogu[] = ['durumSorgu', 'gelen', 'eIrsaliyeGiden', 'eIrsaliyeGelen'];
  const eBelgeDurumBelgesi = (companyId: string) => C.getAdminDb().collection('settings').doc(`${companyId}${AYAR_AYRACI}gib`);
  /** Durum bloğunu yaz. Yazılamazsa çağıran DÜŞMEZ (uyarı basılır). Kiracı boşsa YAZILMAZ: `__gib` kimliği kiracısız sayılır
   *  (`ayarSahibi`) ve akış olayı bütün kiracılara giderdi. */
  async function eBelgeDurumYaz(companyId: string, blok: EBelgeDurumBlogu, basarili: boolean, not: string): Promise<void> {
    if (!companyId || !C.getAdminDb()) return;
    try {
      await eBelgeDurumBelgesi(companyId).set({ [blok]: { basarili, zaman: new Date().toISOString(), not: not.slice(0, 500) } }, { merge: true });
    } catch (e) { console.warn(`[ebelge/durum-kaydi] ${blok} yazılamadı:`, e instanceof Error ? e.message : String(e)); }
  }
  /** Belgenin kalıcı kimliği var mı: GİB UUID'si ya da belge numarası. */
  const eBelgeKimlikli = (k: Record<string, unknown>): boolean => !!(String(k.uuid || '').trim() || String(k.belgeNo || '').trim());
  /** Normalize edilmiş belgeleri eBelgeler'e yaz. UUID varsa doc id olur
   *  (idempotent — aynı belge tekrar çekilince kopyalanmaz).
   *  KİMLİKSİZ SATIR YAZILMAZ (EG2, 08.12.2026): UUID'si de belge numarası da okunamayan satıra eskiden RASTGELE kimlik veriliyordu;
   *  aynı satır her çekimde yeni belge oluyordu (gece çekiminde her gece birikirdi). Çağıran kimliksizleri `eBelgeKimlikli` ile sayar. */
  async function eBelgeYaz(
    kayitlar: Record<string, unknown>[], companyId: string,
  ): Promise<number> {
    if (!C.getAdminDb() || !kayitlar.length) return 0;
    let batch = C.getAdminDb().batch(); let ops = 0, n = 0;
    for (const k of kayitlar) {
      const uuid = String(k.uuid || '').trim();
      const belgeNo = String(k.belgeNo || '').trim();
      if (!uuid && !belgeNo) continue;
      // UUID (GİB ETTN) küresel benzersizdir, doğrudan id olabilir. belgeNo
      // DEĞİLDİR ("EF-2026-0001" her firmada olabilir) — docs tablosunun PK'sı
      // (coll,id) olduğu için kiracı öneki olmadan iki firma birbirinin
      // belgesini ezer. Bu, recurringBilling'de bir kez yaşandı.
      // UUID'siz kimlik: `<kiracı>__<yön>-<tür>-<vergiNo>-<belgeNo>`. Belge numarası yalnız DÜZENLEYENE özgüdür: farklı
      // tedarikçilerin aynı numarası ya da aynı numaralı e-fatura ile e-irsaliye `merge: true` ile tek belgeye ezilirdi.
      // `vergiNo` yalnız 10 / 11 haneli rakamsa kimliğe girer (kayıttaki alan değişmez); değilse kimlik vergi no'suz kurulur.
      const vergiNo = String(k.vergiNo ?? '').trim();
      const vergiParcasi = /^\d{10,11}$/.test(vergiNo) ? `${vergiNo}-` : '';
      const id = uuid || `${companyId}__${k.yon}-${k.tur}-${vergiParcasi}${belgeNo}`;
      batch.set(C.getAdminDb().collection('eBelgeler').doc(id.replace(/[/\\]/g, '_')), {
        ...k, companyId, syncedAt: pgServerTimestamp(),
      }, { merge: true });
      n++;
      if (++ops >= 450) { await batch.commit(); batch = C.getAdminDb().batch(); ops = 0; }
    }
    if (ops > 0) await batch.commit();
    return n;
  }
  const EBELGE_SAYFA = 100;
  const EBELGE_SAYFA_TAVANI = 50;
  /** Mikro'nun boş liste için verdiği reddin metni (HTTP 200 + `IsError: true`; giden e-irsaliyede 13.12.2026'da ölçüldü).
   *  Meşru boş sayfadır: hata değil. Eşleşme baş / son boşluk dışında TAM metindir. */
  const VERI_YOK_METNI = 'Listelenecek veri bulunamadı!';
  const VERI_YOK_NOTU = 'Mikro: listelenecek veri yok';
  async function eBelgeListeCek(p: {
    tur: 'e-fatura' | 'e-irsaliye'; yon: 'gelen' | 'giden';
    companyId: string; blok: EBelgeDurumBlogu; hataOneki: string; etiket: string; sonZaman?: number;
  } & ({ yontem: 'GelenFaturalarV2'; govde: GelenFaturalarGovdesi } | { yontem: 'EIrsaliyeListesiV2'; govde: EIrsaliyeListesiGovdesi })): Promise<EBelgeCekimSonucu> {
    const bitir = async (s: EBelgeCekimSonucu): Promise<EBelgeCekimSonucu> => {
      await eBelgeDurumYaz(p.companyId, p.blok, s.tur === 'tamam', s.tur === 'tamam' ? `${s.yazilan} kayıt${s.not ? ` — ${s.not}` : ''}` : s.mesaj);
      return s;
    };
    try {
      const tumu: Record<string, unknown>[] = [];
      let tavanaCarpti = false;
      for (let index = 0; index < EBELGE_SAYFA_TAVANI; index++) {
        if (p.sonZaman !== undefined && Date.now() >= p.sonZaman) return await bitir({ tur: 'mikroHata', mesaj: `süre bütçesi doldu (${index} sayfa okundu)` });
        // ZARF İÇİ (EG12, 08.12.2026): Mikro API belgesinde bu iki liste yönteminin parametreleri (IlkTarih, SonTarih, Size, Index …)
        // `Mikro` nesnesinin İÇİNDEDİR. 30.07.2026'dan beri zarfın DIŞINDA gönderiliyordu: Mikro tarih aralığını görmüyor, her
        // çağrıya «İstenilen aralıktaki kayıtlar getirilirken hata oluştu» diyordu (e-Belge Merkezi «Gelen» hiç çalışmadı).
        const sayfa = { Size: EBELGE_SAYFA, Index: index };
        const { ok, data } = p.yontem === 'GelenFaturalarV2' ? await gelenFaturalar(p.govde, sayfa) : await eIrsaliyeListesi(p.govde, sayfa);
        const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
        // «Veri yok» yanıtı hata değil, meşru boş sayfadır (K5). İlk sayfada: erken dönüş; sonraki sayfada: döngü biter, toplananlar yazılır.
        if (ok === true && r0 && r0.IsError === true && typeof r0.ErrorMessage === 'string' && r0.ErrorMessage.trim() === VERI_YOK_METNI) {
          if (index === 0) return await bitir({ tur: 'tamam', yazilan: 0, kimliksiz: 0, not: VERI_YOK_NOTU });
          break;
        }
        // Hiçbir şey yazma — yarım liste "tam liste" gibi görünmesin.
        if (!ok || !r0 || r0.IsError) return await bitir({ tur: 'mikroHata', mesaj: `${p.hataOneki}: ${mikroHata(data)}` });
        const rows = mikroSatirlar(data);
        if (!rows.length) {
          // «Satır dizisi boş» (meşru 0 kayıt) ≠ «yanıt dolu, satır dizisi bulunamadı» (EK1): bu iki yöntemin BAŞARILI yanıt şekli
          // 13.12.2026'da gelen yönde ölçüldü: `Data = { list: [...] }`. Satırlar sarmalsız düz dizi gelirse (`Data: [{UUID…}, …]`)
          // `mikroSatirlar` dış diziyi sarmal sayıp [] döner; koruma olmasa çekim sessizce «0 kayıt, başarılı» yazardı. Boş dizi / boş nesne meşru 0'dır.
          const d = (r0.Data ?? r0.data ?? {}) as unknown;
          const parcalar = (Array.isArray(d) ? d : [d]).filter((x): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x));
          const diziVar = (Array.isArray(d) && d.some(Array.isArray)) || parcalar.some(x => Object.values(x).some(Array.isArray));
          const anahtarlar = [...new Set(parcalar.flatMap(x => Object.keys(x)))];
          if (!diziVar && anahtarlar.length) return await bitir({ tur: 'okumaArizasi', satir: 0, mesaj: `Mikro yanıtında satır dizisi bulunamadı (Data anahtarları: ${anahtarlar.slice(0, 8).join(', ')})` });
          break;
        }
        tumu.push(...rows);
        if (rows.length < EBELGE_SAYFA) break;
        if (index === EBELGE_SAYFA_TAVANI - 1) tavanaCarpti = true;
      }
      const n = eBelgeleriNormalize(tumu, p.tur, p.yon);
      if (n.okumaArizasi) console.warn(`[${p.etiket}] okuma arızası:`, n.not);
      const kimlikli = n.kayitlar.filter(eBelgeKimlikli);
      const kimliksiz = n.kayitlar.length - kimlikli.length;
      if (n.kayitlar.length > 0 && kimlikli.length === 0) {
        const mesaj = `${n.kayitlar.length} satırın hiçbirinde UUID / belge no okunamadı — Mikro alan adlarını kontrol edin`;
        console.warn(`[${p.etiket}] okuma arızası:`, mesaj);
        return await bitir({ tur: 'okumaArizasi', satir: n.kayitlar.length, mesaj });
      }
      const yazilan = await eBelgeYaz(kimlikli, p.companyId);
      // Sayfa tavanı (EK2): 50 sayfanın hepsi dolu geldiyse liste kesilmiş olabilir; koşu başarılı kalır, not uyarır (dosyadaki `tavanaCarpti` deseni).
      const notlar = [n.not, kimliksiz > 0 ? `⚠ ${kimliksiz} satır kimliksiz, yazılmadı` : null, tavanaCarpti ? '⚠ SAYFA TAVANINA ÇARPTI, veri eksik olabilir' : null].filter((x): x is string => !!x);
      return await bitir({ tur: 'tamam', yazilan, kimliksiz, not: notlar.length ? notlar.join(' · ') : null });
    } catch (e) {
      await eBelgeDurumYaz(p.companyId, p.blok, false, (e instanceof Error ? e.message : String(e)).slice(0, 200));
      throw e;
    }
  }
  /** Gelen e-fatura listesi (GİB gelen kutusu, `GelenFaturalarV2`). */
  const eBelgeGelenCek = (companyId: string, ilk: string, son: string, vkn: string, sonZaman?: number): Promise<EBelgeCekimSonucu> =>
    eBelgeListeCek({ yontem: 'GelenFaturalarV2', govde: { IlkTarih: ilk, SonTarih: son, GIBFaturaNo: '', VKNo: vkn }, tur: 'e-fatura', yon: 'gelen',
      companyId, blok: 'gelen', hataOneki: 'Gelen e-fatura listesi alınamadı', etiket: 'ebelge/gelen', sonZaman });
  /** e-İrsaliye listesi (`EIrsaliyeListesiV2`; EIrsaliyeTipi 0 = giden, 1 = gelen). Her yön KENDİ durum bloğunu yazar. */
  const eBelgeIrsaliyeCek = (companyId: string, ilk: string, son: string, yon: 'gelen' | 'giden', sonZaman?: number): Promise<EBelgeCekimSonucu> =>
    eBelgeListeCek({ yontem: 'EIrsaliyeListesiV2', govde: { IlkTarih: ilk, SonTarih: son, EIrsaliyeTipi: yon === 'gelen' ? 1 : 0 }, tur: 'e-irsaliye', yon,
      companyId, blok: yon === 'gelen' ? 'eIrsaliyeGelen' : 'eIrsaliyeGiden', hataOneki: 'e-İrsaliye listesi alınamadı', etiket: 'ebelge/eirsaliye', sonZaman });
  /** POST /api/mikro/ebelge/gelen — GİB'den gelen e-faturaları listele → eBelgeler
   *  Body: { ilkTarih?: 'YYYY-MM-DD', sonTarih?: 'YYYY-MM-DD', vkn?: string } */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K6): İ1 — uç `eBelgeler`'e yazar → yazma kapısı; kilitlenen: Satış, Lojistik (bilerek — İ5: gelen e-fatura tedarikçi fatura numarasını taşır).
  app.post('/api/mikro/ebelge/gelen', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    const ilk = sqlTarih(req.body?.ilkTarih, `${new Date().getFullYear()}-01-01`);
    const son = sqlTarih(req.body?.sonTarih, mikroBugun());
    const vkn = String(req.body?.vkn ?? '').replace(/\D/g, '').slice(0, 11);
    try {
      const s = await eBelgeGelenCek(await C.reqCompanyId(req), ilk, son, vkn);
      if (s.tur !== 'tamam') return res.status(502).json({ success: false, error: s.mesaj });
      await C.writeAuditLog(C.reqActor(req), 'Gelen e-Fatura Listesi', `${s.yazilan} belge (${ilk} → ${son})${s.not ? ' — ' + s.not : ''}`);
      res.json({ success: true, total: s.yazilan, ilkTarih: ilk, sonTarih: son, ...(s.not ? { note: s.not } : {}), duration: Date.now() - t0 });
    } catch (err) {
      console.error('[ebelge/gelen]', err);
      res.status(500).json({ success: false, error: 'Gelen e-fatura listesi alınamadı.' });
    }
  });
  // GİDEN e-fatura / e-arşiv ÇEKME UCU KALDIRILDI (şartname «e-belge gece» EG3, 08.12.2026). `/api/mikro/ebelge/giden`
  // `EBELGE_EVRAK_HAREKETLERI` tablosunu okuyordu; o tablo giden belge listesi DEĞİL, e-belgenin ödeme / sevk ek bilgisidir (canlıda
  // 40 satır, `ebh_*` kolonları) ve uç tarih süzgecini `ebh_gonderi_tarihi` üstünden kurduğu için hiç satır dönmüyordu. Giden
  // e-Fatura / e-Arşiv'in kaynağı fatura aynasıdır (`mikroFaturalar`; her gece çekilir, GİB durumu gece taramasıyla işlenir):
  // e-Belge Merkezi onu doğrudan okur (istemci `utils/ebelge/gidenBelgeler`), kopya yazılmaz.

  /** POST /api/mikro/ebelge/eirsaliye — e-irsaliye listesi → eBelgeler
   *  Body: { ilkTarih?, sonTarih?, yon?: 'gelen'|'giden' }  (EIrsaliyeTipi 0=giden, 1=gelen) */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K6): İ1 — uç `eBelgeler`'e yazar → yazma kapısı; kilitlenen: Satış, Lojistik (bilerek).
  app.post('/api/mikro/ebelge/eirsaliye', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    const t0 = Date.now();
    const ilk = sqlTarih(req.body?.ilkTarih, `${new Date().getFullYear()}-01-01`);
    const son = sqlTarih(req.body?.sonTarih, mikroBugun());
    const yon: 'gelen' | 'giden' = req.body?.yon === 'gelen' ? 'gelen' : 'giden';
    try {
      const s = await eBelgeIrsaliyeCek(await C.reqCompanyId(req), ilk, son, yon);
      if (s.tur !== 'tamam') return res.status(502).json({ success: false, error: s.mesaj });
      await C.writeAuditLog(C.reqActor(req), 'e-İrsaliye Listesi', `${s.yazilan} belge (${yon}, ${ilk} → ${son})${s.not ? ' — ' + s.not : ''}`);
      res.json({ success: true, total: s.yazilan, yon, ...(s.not ? { note: s.not } : {}), duration: Date.now() - t0 });
    } catch (err) {
      console.error('[ebelge/eirsaliye]', err);
      res.status(500).json({ success: false, error: 'e-İrsaliye listesi alınamadı.' });
    }
  });
  /** GET /api/mikro/ebelge/ozet — e-belge durum belgesinin dört bloğu (EG5, 08.12.2026): Pano E-Belge kartı ve e-Belge Merkezi
   *  rozeti buradan okur. Çağıranın kiracısının belgesinden YALNIZ blokları döner (yoksa `null`); eski `connected` alanı DÖNMEZ.
   *  ZİNCİR: kimlik + `eBelgeler` OKUMA (Yönetici, Müdür, Muhasebe = e-Belge sekmesini gören roller). MFA halkası ve hız sınırı
   *  YOK (bilerek): salt okuma, yalnız PostgreSQL, Mikro'ya istek yok (emsal `GET /api/mikro/tablolar`). */
  app.get('/api/mikro/ebelge/ozet', C.requireAuth, C.requireCollectionAccess('eBelgeler', 'read'), async (req: Request, res: Response) => {
    if (!C.getAdminDb()) return res.status(503).json({ success: false, error: 'Firebase Admin başlatılamadı.' });
    try {
      const cid = await C.reqCompanyId(req);
      const snap = cid ? await eBelgeDurumBelgesi(cid).get() : null;
      const d = (snap?.exists ? snap.data() : undefined) ?? {};
      const blok = (v: unknown): { basarili: boolean; zaman: string; not: string } | null => {
        if (!v || typeof v !== 'object') return null;
        const o = v as Record<string, unknown>;
        if (typeof o.basarili !== 'boolean' || typeof o.zaman !== 'string') return null;
        return { basarili: o.basarili, zaman: o.zaman, not: typeof o.not === 'string' ? o.not : '' };
      };
      res.json({ success: true, ...Object.fromEntries(EBELGE_DURUM_BLOKLARI.map(b => [b, blok((d as Record<string, unknown>)[b])])) });
    } catch (err) {
      console.error('[ebelge/ozet]', err);
      res.status(500).json({ success: false, error: 'e-Belge durumu okunamadı.' });
    }
  });
  /** POST /api/mikro/ebelge/durum — GİB durum sorgusu (EBelgeDurumSorgulamaV2)
   *  Body: { uuid: string, tur?: 'e-fatura'|'e-arsiv', yon?: 'gelen'|'giden' } */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı. Uç `eBelgeler` yazar → `eBelgeler` yazma.
  app.post('/api/mikro/ebelge/durum', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('eBelgeler', 'write'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const uuid = String(req.body?.uuid ?? '').trim();
    if (!/^[0-9a-fA-F-]{36}$/.test(uuid)) return res.status(400).json({ success: false, error: 'Geçerli bir UUID gerekli.' });
    try {
      const { ok, data } = await eBelgeDurumSorgulama({
        EBelge: {
          EFaturaTipi: req.body?.yon === 'gelen' ? 1 : 0,   // 0 gönderilen, 1 gelen
          EBelgeTipi:  req.body?.tur === 'e-arsiv' ? 1 : 0, // 0 e-fatura, 1 e-arşiv
          UUID: uuid,
        },
      });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      const d = (r0.Data ?? {}) as Record<string, unknown>;
      // Durumu belgeye işle — GERÇEK alanlarla (ölçüm 2026-09-28/10-02: BelgeDurumKodu / BelgeDurumAciklamasi / GIBDurumKodu …;
      // eskiden aranan `Durum` / `DurumKodu` yanıtta YOK, yani bu yazım hiç çalışmıyordu). Alan yoksa UYDURMA: hiçbir şey yazılmaz.
      const durum = gibDurumCoz(d, req.body?.tur === 'e-arsiv' ? 1 : 0);
      if (C.getAdminDb() && durum) {
        // SAHİPLİK: doc id ham UUID olduğu için başka bir kiracının belgesinin
        // UUID'sini bilen biri onun kaydını değiştirebilirdi. Var olan kaydın
        // companyId'si farklıysa yerel yazmayı ATLA (Mikro yanıtı yine döner).
        const mevcut = await C.getAdminDb().collection('eBelgeler').doc(uuid).get().catch(() => null);
        const sahibi = mevcut?.exists ? (mevcut.data()?.companyId as string | undefined) : undefined;
        const cid = await C.reqCompanyId(req);
        if (!sahibi || sahibi === cid) {
          await C.getAdminDb().collection('eBelgeler').doc(uuid).set({
            companyId: cid,
            gibDurumu: durum.belgeAciklama,
            gibDurumKodu: durum.belgeKodu,
            gibRed: gibRedMi(durum),
            gibSorguZamani: pgServerTimestamp(),
          }, { merge: true }).catch(() => { /* yazamazsak sorgu sonucu yine döner */ });
        }
      }
      res.json({ success: true, data: d });
    } catch (err) {
      console.error('[ebelge/durum]', err);
      res.status(500).json({ success: false, error: 'Durum sorgulanamadı.' });
    }
  });
  /** GET /api/mikro/ebelge/mukellef/:vkn — VKN e-fatura mükellefi mi?
   *  Fatura kesilirken e-fatura mı e-arşiv mi seçileceğini belirler. */
  // Rol kapısı (2026-10-10): yalnız kimlikti — dış rol Cetpa'nın Mikro kimliğiyle mükellef sorgulayabiliyordu.
  app.get('/api/mikro/ebelge/mukellef/:vkn', C.requireAuth, C.requireStaff, C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const vkn = String(req.params.vkn ?? '').replace(/\D/g, '');
    if (vkn.length !== 10 && vkn.length !== 11) {
      return res.status(400).json({ success: false, error: 'VKN 10, TCKN 11 haneli olmalı.' });
    }
    try {
      const { ok, data } = await eMukellefSorgulama({ EMukellef: { VKN_TCKN: vkn } });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      res.json({ success: true, vkn, data: r0.Data ?? {} });
    } catch (err) {
      console.error('[ebelge/mukellef]', err);
      res.status(500).json({ success: false, error: 'Mükellef sorgulanamadı.' });
    }
  });
  /** POST /api/mikro/ebelge/pdf — belgenin RESMİ PDF'i (base64)
   *  Body: { uuid?: string, faturaGuid?: string }
   *  uuid → GelenFaturaPdfV2 (gelen), faturaGuid → FaturaPdfV2 (giden).
   *  Not: uygulamanın jsPDF çıktısı resmi nüsha DEĞİLDİR; bu uç gerçek olanı verir. */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K7 / H1 / İ5): alış belgesi muhasebenindir → İKİ YÖNDE de tek sabit `mikroFaturalar` okuma kapısı; kilitlenen: Satış, Lojistik, Satın Alma (bilerek).
  // «Giden belge Satış'a açık» dalı BİLEREK yazılmadı: sunucu belgenin yönünü bilemez (bu gövdede yön alanı yok; `uuid` giden belgede de gelir). Doğrulanmış yönle Satış'a satış faturası PDF'i ayrı iş.
  app.post('/api/mikro/ebelge/pdf', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'read'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    // Kimlik soyularak okunur: Mikro `cha_Guid`'i süslü parantezli (38 karakter) verir; dizi / nesne gibi dizgi olmayan değer boş sayılır.
    const uuid = typeof req.body?.uuid === 'string' ? guidParantezsiz(req.body.uuid) : '';
    const guid = typeof req.body?.faturaGuid === 'string' ? guidParantezsiz(req.body.faturaGuid) : '';
    const gecerli = (v: string) => /^[0-9a-fA-F-]{36}$/.test(v);
    if (!gecerli(uuid) && !gecerli(guid)) {
      return res.status(400).json({ success: false, error: 'uuid (gelen) veya faturaGuid (giden) gerekli.' });
    }
    try {
      const yontem = gecerli(uuid) ? 'GelenFaturaPdfV2' : 'FaturaPdfV2';
      const { ok, data } = gecerli(uuid)
        ? await gelenFaturaPdf({ UUID: uuid })
        : await faturaPdf({ Fatura_Guid: guid });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      const govde = ebelgeGovdesi(r0.Data, GOVDE_ESIGI.pdf, 'pdf');
      if (govde === null) return res.status(502).json({ success: false, error: govdeYokIletisi(yontem, r0) });
      res.json({ success: true, data: govde });
    } catch (err) {
      console.error('[ebelge/pdf]', err);
      res.status(500).json({ success: false, error: 'PDF alınamadı.' });
    }
  });
  /** POST /api/mikro/ebelge/xml — belgenin resmi UBL/XML'i (EBelgeXMLV2)
   *  Body: { uuid, tur?: 'e-fatura'|'e-arsiv'|'e-irsaliye', yon?: 'gelen'|'giden' }
   *
   *  XML, e-belgenin YASAL aslıdır (PDF yalnız görüntüsüdür). Mali müşavire
   *  gönderirken veya arşivlerken istenen budur.
   *  Spec: EFaturaTipi 0=gönderilen 1=gelen · EBelgeTipi 0=EFatura 1=EArsiv 2=EIrsaliye
   */
  // Rol kapısı (2026-10-10): yalnız kimlik + MFA idi — dış rol (B2B / Bayi) ve rolsüz hesap dâhil oturum açmış herkese açıktı.
  // Karar turu (2026-10-11, K7 / H1 / İ5): alış belgesi muhasebenindir → İKİ YÖNDE de tek sabit `mikroFaturalar` okuma kapısı; kilitlenen: Satış, Lojistik, Satın Alma (bilerek).
  // Gövdedeki `yon` istemci BEYANIDIR (Mikro'ya `EFaturaTipi` olarak gider) — kapı kararına GİRMEZ.
  app.post('/api/mikro/ebelge/xml', C.requireAuth, C.requireMfaVerified, C.requireCollectionAccess('mikroFaturalar', 'read'), C.mikroLimiter, async (req: Request, res: Response) => {
    if (!(await getMikroCreds())) return res.status(503).json({ success: false, notConfigured: true });
    const uuid = typeof req.body?.uuid === 'string' ? guidParantezsiz(req.body.uuid) : '';
    if (!/^[0-9a-fA-F-]{36}$/.test(uuid)) return res.status(400).json({ success: false, error: 'Geçerli bir UUID gerekli.' });
    const belgeTipi = req.body?.tur === 'e-arsiv' ? 1 : req.body?.tur === 'e-irsaliye' ? 2 : 0;
    try {
      const { ok, data } = await eBelgeXml({
        EBelge: {
          EFaturaTipi: req.body?.yon === 'gelen' ? 1 : 0,
          EBelgeTipi:  belgeTipi,
          UUID: uuid,
        },
      });
      const r0 = ((data as Record<string, unknown>)?.result as Record<string, unknown>[])?.[0];
      if (!ok || !r0 || r0.IsError) return res.status(502).json({ success: false, error: mikroHata(data) });
      const govde = ebelgeGovdesi(r0.Data, GOVDE_ESIGI.xml, 'xml');
      if (govde === null) return res.status(502).json({ success: false, error: govdeYokIletisi('EBelgeXMLV2', r0) });
      res.json({ success: true, data: govde });
    } catch (err) {
      console.error('[ebelge/xml]', err);
      res.status(500).json({ success: false, error: 'XML alınamadı.' });
    }
  });
  return { gibDurumCalistir, faturadanSiparisCalistir, eBelgeGelenCek, eBelgeIrsaliyeCek };
}
