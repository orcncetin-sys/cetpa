/**
 * guvenliDisIstek — adresini kullanıcının / ayarın belirlediği dış istekler için gönderici ve adres denetimi.
 *
 * Adres metni (`genelAdresKati`) ve bağlanılacak IP ayrı ayrı denetlenir: ad çözümü isteğin `lookup` işlevinin
 * İÇİNDE yapılır, böylece denetlenen adres ile bağlanılan adres aynıdır.
 * Yönlendirme izlenmez. İzin listesi ya da denetimi kapatan bir anahtar yoktur.
 * Sunucunun kendi arayüz adresleri de genel ağın dışı sayılır.
 */
import dns from 'node:dns';
import http, { type ClientRequest, type IncomingHttpHeaders, type IncomingMessage } from 'node:http';
import https from 'node:https';
import os from 'node:os';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { genelAdresMi } from '../lib/guvenliTaban.js';
// Bu modülde ortam okunmaz; tek istisna çalışma kipidir: yalnız kapatır, açmaz.
import { denemeMi } from './calismaKipi.js';

// İKİ AYRI liste: `::ffff:0:0/96` kuralı IPv4 aralıklarıyla aynı listede olursa bütün genel IPv4 kapanır.
const v4Liste = new BlockList();
for (const [ag, onEk] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) v4Liste.addSubnet(ag, onEk, 'ipv4');

// `::ffff:0:0/96` (IPv4 eşlemeli) bilerek TAMAMEN özel: gömülü adrese bakılmaz.
const v6Liste = new BlockList();
for (const [ag, onEk] of [
  ['::', 128], ['::1', 128], ['::', 96], ['::ffff:0:0', 96], ['::ffff:0:0:0', 96], ['64:ff9b::', 96],
  ['64:ff9b:1::', 48], ['100::', 64], ['2001::', 32], ['2001:db8::', 32], ['2002::', 16], ['fc00::', 7],
  ['fe80::', 10], ['fec0::', 10], ['ff00::', 8],
] as const) v6Liste.addSubnet(ag, onEk, 'ipv6');

/** IP adresi genel ağın dışında mı. IP olmayan / tanınmayan biçim güvenli sayılmaz. */
export function ozelAdresMi(ip: string): boolean {
  const aile = isIP(ip);
  if (aile === 4) return v4Liste.check(ip, 'ipv4');
  if (aile === 6) return v6Liste.check(ip, 'ipv6');
  return true;
}

/** `hostname` IPv6'yı köşeli ayraçla verir ve sondaki noktaları korur: ikisi de denetimden önce atılır. */
const anaMakine = (u: URL) => u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');

/** Metin kapısı: `genelAdresMi` + IP değişmezi denetimi, tek etiketli ad, kullanıcı bilgisi ve kapı kuralları. */
export function genelAdresKati(ham: string): boolean {
  if (!genelAdresMi(ham)) return false;
  const u = new URL(ham);
  if (u.username || u.password) return false;
  if (u.port !== '') {
    const kapi = Number(u.port);
    if (kapi !== 80 && kapi !== 443 && kapi < 1024) return false;
  }
  const h = anaMakine(u);
  if (isIP(h)) return !ozelAdresMi(h);
  return h.includes('.') && !h.endsWith('.localhost') && !h.endsWith('.internal') && !h.endsWith('.local');
}

export type DisIstekNedeni = 'adres' | 'ic-ag' | 'cozum' | 'baglanti' | 'tls' | 'zaman' | 'govde' | 'kip';

/** İletisi yalnız neden kodudur: adres, kapı ya da alttaki hata taşınmaz. */
export class DisIstekHatasi extends Error {
  readonly neden: DisIstekNedeni;
  constructor(neden: DisIstekNedeni) {
    super(neden);
    this.name = 'DisIstekHatasi';
    this.neden = neden;
  }
}

export interface DisIstekSecenegi {
  yontem: 'GET' | 'POST';
  basliklar?: Record<string, string>;
  govde?: string;
  /** Ad çözümü dâhil toplam süre. */
  sureSiniriMs: number;
  /** 0: yanıt gövdesi okunmaz. */
  enCokYanitBayt: number;
}

/** YALNIZ TEST içindir: üretim kodu `guvenliIstek`'e üçüncü argüman vermez. */
export interface DisIstekBagimliligi {
  cozumle?: (ad: string) => Promise<{ address: string; family: number }[]>;
  istek?: (
    protokol: 'http:' | 'https:', url: URL, secenekler: https.RequestOptions, yanitIsleyici: (y: IncomingMessage) => void,
  ) => ClientRequest;
}

export interface DisIstekYaniti { durum: number; basliklar: IncomingHttpHeaders; govde: Buffer }

const gercekCozumle: NonNullable<DisIstekBagimliligi['cozumle']> = (ad) => new Promise((coz, reddet) => {
  dns.lookup(ad, { all: true }, (hata, adresler) => (hata ? reddet(hata) : coz(adresler)));
});

const gercekIstek: NonNullable<DisIstekBagimliligi['istek']> = (protokol, url, secenekler, yanitIsleyici) =>
  (protokol === 'https:' ? https : http).request(url, secenekler, yanitIsleyici);

/**
 * IP'lerden biri sunucunun kendi arayüz adresi mi. Arayüz kaydı her çağrıda yeniden okunur; karşılaştırmayı
 * `BlockList` yapar (IPv6'nın farklı yazımları eşittir). Kayıt okunamazsa boş liste sayılmaz: `baglanti`.
 */
function kendiAdresVarMi(ipler: string[]): boolean {
  try {
    const v4 = new BlockList();
    const v6 = new BlockList();
    for (const kayitlar of Object.values(os.networkInterfaces())) {
      for (const { address } of kayitlar ?? []) {
        const aile = isIP(address);
        if (aile === 4) v4.addAddress(address, 'ipv4');
        else if (aile === 6) v6.addAddress(address, 'ipv6');
      }
    }
    return ipler.some((ip) => (isIP(ip) === 6 ? v6.check(ip, 'ipv6') : v4.check(ip, 'ipv4')));
  } catch {
    throw new DisIstekHatasi('baglanti');
  }
}

/** Adı çözer; adreslerden biri bile özelse ya da sunucunun kendi adresiyse hiçbirini vermez. */
async function denetliCozum(ad: string, cozumle: NonNullable<DisIstekBagimliligi['cozumle']>) {
  try {
    const adresler = await cozumle(ad);
    // Boş dizi `lookup` geri çağrısına verilirse süreç yakalanmamış istisnayla düşer.
    if (adresler.length === 0) throw new DisIstekHatasi('cozum');
    if (adresler.some((a) => ozelAdresMi(a.address))) throw new DisIstekHatasi('ic-ag');
    if (kendiAdresVarMi(adresler.map((a) => a.address))) throw new DisIstekHatasi('ic-ag');
    return adresler;
  } catch (e) {
    throw e instanceof DisIstekHatasi ? e : new DisIstekHatasi('cozum');
  }
}

/** Soket / istek hatasını neden koduna çevirir. `lookup`'un verdiği hata aynen kalır (kalıcı ret yeniden denenmesin). */
function siniflandir(e: unknown): DisIstekHatasi {
  if (e instanceof DisIstekHatasi) return e;
  const kod = e instanceof Error && 'code' in e ? String(e.code) : '';
  const tls = kod.startsWith('ERR_TLS_') || kod.startsWith('UNABLE_TO_VERIFY_') || kod.includes('CERT');
  return new DisIstekHatasi(tls ? 'tls' : 'baglanti');
}

export function guvenliIstek(
  ham: string, secenek: DisIstekSecenegi, bagimlilik: DisIstekBagimliligi = {},
): Promise<DisIstekYaniti> {
  return new Promise((coz, reddet) => {
    if (denemeMi()) { reddet(new DisIstekHatasi('kip')); return; }
    if (!genelAdresKati(ham)) { reddet(new DisIstekHatasi('adres')); return; }
    const url = new URL(ham);
    // IP değişmezi ad çözümünden geçmez: burada denetlenir. Fırlatılan `DisIstekHatasi` sözü aynen reddeder.
    const ana = anaMakine(url);
    if (isIP(ana) && kendiAdresVarMi([ana])) { reddet(new DisIstekHatasi('ic-ag')); return; }
    const protokol = url.protocol === 'https:' ? 'https:' : 'http:';
    const cozumle = bagimlilik.cozumle ?? gercekCozumle;
    const istek = bagimlilik.istek ?? gercekIstek;

    const basliklar: Record<string, string> = { ...secenek.basliklar };
    const verilen = Object.keys(basliklar).map((k) => k.toLowerCase());
    if (!verilen.includes('user-agent')) basliklar['User-Agent'] = 'cetpa';
    if (!verilen.includes('accept')) basliklar.Accept = '*/*';

    // IP değişmezinde çağrılmaz; o durum yukarıda denetlendi.
    const lookup: LookupFunction = (ad, secenekler, cb) => {
      denetliCozum(ad, cozumle).then(
        (adresler) => (secenekler.all ? cb(null, adresler) : cb(null, adresler[0].address, adresler[0].family)),
        (hata: DisIstekHatasi) => cb(hata, []),
      );
    };

    let bitti = false;
    let req: ClientRequest | undefined;
    const sayac = setTimeout(() => dus(new DisIstekHatasi('zaman')), secenek.sureSiniriMs);
    /** İlk sonuç geçerlidir; sayaç temizlenir, soket kapatılır. */
    const kapat = (): boolean => {
      if (bitti) return false;
      bitti = true;
      clearTimeout(sayac);
      req?.destroy();
      return true;
    };
    const dus = (hata: DisIstekHatasi) => { if (kapat()) reddet(hata); };
    const basar = (yanit: DisIstekYaniti) => { if (kapat()) coz(yanit); };

    const yanitGeldi = (y: IncomingMessage) => {
      const durum = y.statusCode;
      y.on('error', () => dus(new DisIstekHatasi('baglanti')));
      if (durum === undefined) { dus(new DisIstekHatasi('baglanti')); return; }
      if (secenek.enCokYanitBayt === 0) { basar({ durum, basliklar: y.headers, govde: Buffer.alloc(0) }); return; }
      const parcalar: Buffer[] = [];
      let boyut = 0;
      y.on('data', (parca: Buffer) => {
        boyut += parca.length;
        if (boyut > secenek.enCokYanitBayt) dus(new DisIstekHatasi('govde'));
        else parcalar.push(parca);
      });
      y.on('end', () => basar({ durum, basliklar: y.headers, govde: Buffer.concat(parcalar) }));
      // `end`'den önce kapanma: yanıt yarım kaldı.
      y.on('close', () => dus(new DisIstekHatasi('baglanti')));
    };

    let yanitBasladi = false;
    try {
      req = istek(protokol, url, { method: secenek.yontem, headers: basliklar, agent: false, lookup }, (y) => {
        yanitBasladi = true;
        yanitGeldi(y);
      });
      req.on('error', (e) => dus(siniflandir(e)));
      req.on('upgrade', (_y, soket) => { soket.destroy(); dus(new DisIstekHatasi('baglanti')); });
      req.on('close', () => { if (!yanitBasladi) dus(new DisIstekHatasi('baglanti')); });
      req.end(secenek.govde);
    } catch {
      dus(new DisIstekHatasi('baglanti'));
    }
  });
}
