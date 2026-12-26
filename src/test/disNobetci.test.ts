// @vitest-environment node
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * Dış nöbetçi (`.github/workflows/uptime.yml`). İş akışı yerelde koşturulamadığı için dosyadaki bloklar AYNEN çıkarılıp koşulur:
 * kabuk işlevleri GitHub'ın kabuk bayraklarıyla ve sahte `curl` ile, `script:` blokları sahte `github` / `core` / `process` ile.
 */
const AKIS = readFileSync(path.resolve(__dirname, '../../.github/workflows/uptime.yml'), 'utf8');
const E2E = readFileSync(path.resolve(__dirname, '../../.github/workflows/e2e.yml'), 'utf8');

const girinti = (s: string): number => s.length - s.trimStart().length;

/** `anahtar: |` bloklarını ortak girintisi silinmiş olarak verir. */
function bloklar(metin: string, anahtar: string): string[] {
  const satirlar = metin.split('\n');
  const sonuc: string[] = [];
  satirlar.forEach((satir, i) => {
    const m = satir.match(new RegExp(`^(\\s*(?:- )?)${anahtar}: \\|\\s*$`));
    if (!m) return;
    const govde: string[] = [];
    for (const s of satirlar.slice(i + 1)) {
      if (s.trim() !== '' && girinti(s) <= m[1].length) break;
      govde.push(s);
    }
    const ortak = Math.min(...govde.filter(s => s.trim() !== '').map(girinti));
    sonuc.push(govde.map(s => s.slice(ortak)).join('\n'));
  });
  return sonuc;
}

const yorumsuz = (metin: string): string => metin.split('\n').filter(s => !/^\s*(#|\/\/)/.test(s)).join('\n');

/** Adımlar: `- name:` satırından bir sonrakine kadar. */
const ADIMLAR = yorumsuz(AKIS).split(/^ {6}- name: /m).slice(1).map(metin => ({
  ad: metin.split('\n')[0].trim(),
  metin,
  kosul: metin.match(/^ {8}if: (.+)$/m)?.[1].trim(),
  run: bloklar(metin, 'run')[0] ?? metin.match(/^ {8}run: (?!\|)(.+)$/m)?.[1],
  script: bloklar(metin, 'script')[0],
}));
const adim = (ad: string) => {
  const a = ADIMLAR.find(x => x.ad === ad);
  if (!a) throw new Error(`adım yok: ${ad}`);
  return a;
};
const kabuk = (): string => {
  const b = bloklar(AKIS, 'NOBETCI_KABUK');
  if (b.length !== 1) throw new Error('NOBETCI_KABUK bloku tek olmalı');
  return b[0];
};

const SAHTE_CURL = `#!/usr/bin/env bash
n=0
[ -f "$SAHTE_DIZIN/sayac" ] && read -r n < "$SAHTE_DIZIN/sayac"
n=$((n + 1))
echo "$n" > "$SAHTE_DIZIN/sayac"
printf '%s\\n' "$@" > "$SAHTE_DIZIN/arg"
satir=$(sed -n "\${n}p" "$SAHTE_DIZIN/dizi")
[ -n "$satir" ] || satir=$(tail -n 1 "$SAHTE_DIZIN/dizi")
rc="\${satir%% *}"
cikti="\${satir#* }"
[ "$rc" = 0 ] || echo "curl: ($rc) SAHTE-HATA-METNI" >&2
printf '%s' "$cikti"
exit "$rc"
`;

// Belgeleme için ayrılmış örnek adres (gerçek bir sunucu değil).
const ADRES = '203.0.113.7';
const BASARILI = `0 200|0.010000|0.020000|0.030000|0.040000|${ADRES}`;
const SURE_ASIMI = '28 000|0.000000|0.000000|0.000000|0.000000|';
const RED = '7 000|0.000101|0.000000|0.000000|0.000000|';

describe.skipIf(process.platform === 'win32')('dış nöbetçi: kabuk işlevleri', () => {
  let dizin: string;
  beforeEach(() => {
    dizin = mkdtempSync(path.join(tmpdir(), 'nobetci-'));
    writeFileSync(path.join(dizin, 'curl'), SAHTE_CURL);
    chmodSync(path.join(dizin, 'curl'), 0o755);
  });
  afterEach(() => rmSync(dizin, { recursive: true, force: true }));

  const sahte = (...dizi: string[]) => writeFileSync(path.join(dizin, 'dizi'), dizi.join('\n') + '\n');
  const sayi = () => (existsSync(path.join(dizin, 'sayac')) ? Number(readFileSync(path.join(dizin, 'sayac'), 'utf8')) : 0);
  /** GitHub'ın `run:` kabuğu gibi: `-e` açık. */
  const kos = (komut: string, env: Record<string, string> = {}) =>
    spawnSync('bash', ['--noprofile', '--norc', '-eo', 'pipefail', '-c', komut], {
      encoding: 'utf8',
      timeout: 60_000,
      env: {
        ...process.env,
        PATH: `${dizin}:${process.env.PATH}`,
        SAHTE_DIZIN: dizin,
        URL: 'https://ornek.invalid/api/health',
        NOBETCI_KABUK: kabuk(),
        GITHUB_OUTPUT: path.join(dizin, 'cikti'),
        ...env,
      },
    });
  const ciktiDosyasi = () => readFileSync(path.join(dizin, 'cikti'), 'utf8').trim().split('\n');

  it.each([
    ['0|200|0.010000|0.020000|0.030000|0.040000|x', 'tamam'],
    ['6|000|0.000000|0.000000|0.000000|0.000000|', 'dns'],
    ['28|000|0.000000|0.000000|0.000000|0.000000|', 'baglanti-yok'],
    ['28|000|0.004000|0.000000|0.000000|0.000000|', 'tcp'],
    ['7|000|0.004000|0.000000|0.000000|0.000000|', 'tcp'],
    ['28|000|0.000001|0.000000|0.000000|0.000000|', 'tcp'],
    [`28|000|0.004000|0.000000|0.000000|0.000000|${ADRES}`, 'tls'],
    ['35|000|0.004000|0.020000|0.000000|0.000000|', 'tls'],
    [`35|000|0.004000|0.000001|0.000000|0.000000|${ADRES}`, 'tls'],
    [`28|000|0.004000|0.020000|0.030000|0.000000|${ADRES}`, 'yanit-yok'],
    [`28|000|0.004000|0.020000|0.000001|0.000000|${ADRES}`, 'yanit-yok'],
    [`0|503|0.004000|0.020000|0.030000|0.040000|${ADRES}`, 'http'],
    [`0|301|0.004000|0.020000|0.030000|0.040000|${ADRES}`, 'http'],
  ])('sinifla %s → %s', (satir, beklenen) => {
    const r = kos('eval "$NOBETCI_KABUK"\nsinifla "$SATIR"\necho SONRA', { SATIR: satir });
    expect(r.stdout).toBe(`${beklenen}\nSONRA\n`);
    expect(r.status).toBe(0);
  });

  it.each([['7', RED], ['28', SURE_ASIMI]])('olc: curl %s dönerken adım düşmez, tek satır yedi alan', (kod, yanit) => {
    sahte(yanit);
    const satir = `${kod}|${yanit.slice(yanit.indexOf(' ') + 1)}`;
    const dogrudan = kos('eval "$NOBETCI_KABUK"\nolc\necho SONRA');
    expect(dogrudan.stdout).toBe(`${satir}\nSONRA\n`);
    expect(dogrudan.status).toBe(0);
    expect(dogrudan.stderr).toContain('SAHTE-HATA-METNI');
    const icinde = kos('eval "$NOBETCI_KABUK"\nx=$(olc)\necho "[$x]"\necho SONRA');
    expect(icinde.stdout).toBe(`[${satir}]\nSONRA\n`);
    expect(satir.split('|')).toHaveLength(7);
  });

  it('olc: curl argümanları (25 sn sınır, yedi alanlı biçim, sertifika denetimi açık)', () => {
    sahte(BASARILI);
    const r = kos('eval "$NOBETCI_KABUK"\nolc');
    expect(r.stdout).toBe(`0|${BASARILI.slice(2)}\n`);
    const arg = readFileSync(path.join(dizin, 'arg'), 'utf8').trim().split('\n');
    expect(arg).toEqual([
      '-sS', '-o', '/dev/null', '--max-time', '25', '-w',
      '%{http_code}|%{time_namelookup}|%{time_connect}|%{time_appconnect}|%{time_starttransfer}|%{remote_ip}',
      'https://ornek.invalid/api/health',
    ]);
  });

  it('izle: art arda iki başarı gerekir; araya giren başarısızlık sayacı sıfırlar; ikinciden sonra curl çağrılmaz', () => {
    sahte(SURE_ASIMI, BASARILI, SURE_ASIMI, BASARILI, BASARILI, SURE_ASIMI);
    const r = kos('eval "$NOBETCI_KABUK"\nsleep() { echo "uyku $1" >&2; }\nizle 60 0');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(`duzeldi=1\ndakika=0\nolcum=0|${BASARILI.slice(2)}\n`);
    expect(sayi()).toBe(5);
    expect(r.stderr.match(/^uyku 0$/gm)).toHaveLength(5);
    expect(r.stderr).toContain('baglanti-yok');
    expect(r.stderr).toContain('tamam');
  });

  it('izle: hep başarısızken süre dolunca duzeldi=0', () => {
    sahte(RED);
    const r = kos('eval "$NOBETCI_KABUK"\nizle 2 1\necho SONRA');
    expect(r.status).toBe(0);
    expect(r.stdout).toBe(`duzeldi=0\ndakika=0\nolcum=7|${RED.slice(2)}\nSONRA\n`);
    expect(sayi()).toBeGreaterThan(0);
  });

  it('izle: geçen dakika süreden hesaplanır', () => {
    sahte(RED);
    // Sahte saat: her `date` çağrısı 100 sn ilerler.
    writeFileSync(path.join(dizin, 'date'), '#!/usr/bin/env bash\nn=0\n[ -f "$SAHTE_DIZIN/saat" ] && read -r n < "$SAHTE_DIZIN/saat"\necho $((n + 100)) > "$SAHTE_DIZIN/saat"\necho "$n"\n');
    chmodSync(path.join(dizin, 'date'), 0o755);
    const r = kos('eval "$NOBETCI_KABUK"\nsleep() { :; }\nizle 250 60');
    expect(r.stdout).toMatch(/^duzeldi=0\ndakika=6\n/);
  });

  describe('adım blokları', () => {
    const adimiKos = (ad: string, env: Record<string, string> = {}) =>
      kos(`sleep() { echo "uyku $1" >&2; }\n${adim(ad).run}`, env);

    it('ölçüm: erişim varsa tek deneme, UP', () => {
      sahte(BASARILI);
      const r = adimiKos('Sağlığı ölç');
      expect(r.status).toBe(0);
      expect(sayi()).toBe(1);
      expect(ciktiDosyasi()).toEqual(['durum=UP', 'sinif=tamam', `olcum=0|${BASARILI.slice(2)}`]);
      expect(r.stderr).not.toContain('uyku');
    });

    it('ölçüm: iki başarısız deneme, arada 20 sn, DOWN; her deneme günlükte', () => {
      sahte(SURE_ASIMI, RED);
      const r = adimiKos('Sağlığı ölç');
      expect(r.status).toBe(0);
      expect(sayi()).toBe(2);
      expect(r.stderr.match(/^uyku 20$/gm)).toHaveLength(1);
      expect(r.stdout).toContain(`baglanti-yok (28|${SURE_ASIMI.slice(3)})`);
      expect(r.stdout).toContain(`tcp (7|${RED.slice(2)})`);
      expect(ciktiDosyasi()).toEqual(['durum=DOWN', 'sinif=tcp', `olcum=7|${RED.slice(2)}`]);
    });

    it('ölçüm: ikinci denemede düzelirse UP', () => {
      sahte(RED, BASARILI);
      adimiKos('Sağlığı ölç');
      expect(ciktiDosyasi()[0]).toBe('durum=UP');
    });

    it('izleme: sonuç GITHUB_OUTPUT’a gider, 60 sn aralıkla', () => {
      sahte(BASARILI);
      const r = adimiKos('Düzelene kadar izle', { IZLEME_DK: '1' });
      expect(r.status).toBe(0);
      expect(r.stderr.match(/^uyku 60$/gm)).toHaveLength(2);
      expect(ciktiDosyasi()).toEqual(['duzeldi=1', 'dakika=0', `olcum=0|${BASARILI.slice(2)}`]);
    });
  });
});

type Kayit = { number: number; title: string; user: { login: string }; pull_request?: object };
const BOT = 'github-actions[bot]';
const botKaydi = (number: number, title = 'KESİNTİ: app.cetpa.com.tr yanıt vermiyor'): Kayit => ({ number, title, user: { login: BOT } });
const insanKaydi: Kayit = { number: 30, title: 'Barındırıcı görüşmesi', user: { login: 'biri' } };
const cekmeIstegi: Kayit = { number: 31, title: 'KESINTI notu', user: { login: BOT }, pull_request: {} };

async function betik(ad: string, kayitlar: Kayit[], env: Record<string, string>) {
  const github = {
    rest: {
      issues: {
        listForRepo: vi.fn(async (_p: Record<string, unknown>) => ({ data: kayitlar })),
        create: vi.fn(async (_p: { title: string; body: string; labels: string[]; assignees: string[] }) => ({ data: { number: 99 } })),
        createComment: vi.fn(async (_p: { issue_number: number; body: string }) => ({})),
        update: vi.fn(async (_p: { issue_number: number; state: string }) => ({})),
      },
    },
  };
  const core = { setFailed: vi.fn(), info: vi.fn() };
  const govde = adim(ad).script;
  if (!govde) throw new Error(`betik yok: ${ad}`);
  const AsyncIslev = Object.getPrototypeOf(async () => {}).constructor as new (...a: string[]) => (...a: unknown[]) => Promise<void>;
  await new AsyncIslev('github', 'context', 'core', 'process', govde)(github, { repo: { owner: 'o', repo: 'r' } }, core, { env });
  const i = github.rest.issues;
  return {
    core,
    liste: i.listForRepo,
    acilan: i.create.mock.calls.map(c => c[0]),
    yorumlar: i.createComment.mock.calls.map(c => c[0]),
    kapanan: i.update.mock.calls.map(c => c[0]),
  };
}

const KAYIT_ADIMI = 'Kesintiyi bildir / kapat';
const KAPATMA_ADIMI = 'Düzeldiyse kaydı kapat';
const down = (sinif: string, olcum: string) => ({ DURUM: 'DOWN', SINIF: sinif, OLCUM: olcum });

describe('dış nöbetçi: kayıt betiği', () => {
  const tcp = down('tcp', '28|000|0.004000|0.000000|0.000000|0.000000|');

  it('DOWN + kayıt yok: açar (etiket, atama), setFailed çağırmaz', async () => {
    const s = await betik(KAYIT_ADIMI, [], tcp);
    expect(s.acilan).toHaveLength(1);
    expect(s.acilan[0]).toMatchObject({
      owner: 'o', repo: 'r', title: 'KESİNTİ: app.cetpa.com.tr yanıt vermiyor', labels: ['kesinti'], assignees: ['orcncetin-sys'],
    });
    expect(s.yorumlar).toHaveLength(0);
    expect(s.kapanan).toHaveLength(0);
    expect(s.core.setFailed).not.toHaveBeenCalled();
    expect(s.liste.mock.calls[0][0]).toMatchObject({ state: 'open', labels: 'kesinti' });
  });

  it('DOWN + eski ASCII başlıklı bot kaydı: yeni kayıt açmaz, en yenisine yorum düşer', async () => {
    const eski = 'KESINTI: app.cetpa.com.tr yanit vermiyor';
    const s = await betik(KAYIT_ADIMI, [botKaydi(12, eski), botKaydi(14, eski)], tcp);
    expect(s.acilan).toHaveLength(0);
    expect(s.yorumlar.map(y => y.issue_number)).toEqual([14]);
    expect(s.kapanan).toHaveLength(0);
    expect(s.core.setFailed).not.toHaveBeenCalled();
  });

  it.each([['insanın açtığı kayıt', insanKaydi], ['çekme isteği', cekmeIstegi]])('DOWN + yalnız %s: yok sayılır', async (_ad, kayit) => {
    const s = await betik(KAYIT_ADIMI, [kayit], tcp);
    expect(s.acilan).toHaveLength(1);
    expect(s.yorumlar).toHaveLength(0);
  });

  it('UP: eşleşen kayıtların hepsi yorumlanıp kapatılır, ötekilere dokunulmaz', async () => {
    const s = await betik(KAYIT_ADIMI, [insanKaydi, botKaydi(12), cekmeIstegi, botKaydi(14)],
      { DURUM: 'UP', SINIF: 'tamam', OLCUM: `0|${BASARILI.slice(2)}` });
    expect(s.kapanan).toEqual([
      { owner: 'o', repo: 'r', issue_number: 14, state: 'closed' },
      { owner: 'o', repo: 'r', issue_number: 12, state: 'closed' },
    ]);
    expect(s.yorumlar.map(y => y.issue_number)).toEqual([14, 12]);
    expect(s.yorumlar[0].body).toContain('Erişim geri geldi');
    expect(s.yorumlar[0].body).toContain('0.040000');
    expect(s.yorumlar[0].body).not.toContain(ADRES);
    expect(s.acilan).toHaveLength(0);
  });

  it.each([[''], ['up'], ['BİLİNMİYOR']])('durum «%s»: kayda dokunulmaz, setFailed', async durum => {
    const s = await betik(KAYIT_ADIMI, [botKaydi(12)], { DURUM: durum, SINIF: '', OLCUM: '' });
    expect([s.acilan, s.yorumlar, s.kapanan]).toEqual([[], [], []]);
    expect(s.core.setFailed).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['dns', '6|000|0.000000|0.000000|0.000000|0.000000|', 'Ad çözümlenemedi (DNS).'],
    ['baglanti-yok', '28|000|0.000000|0.000000|0.000000|0.000000|', '25 saniyede bağlantı kurulamadı; ad çözümü de tamamlanmadı.'],
    ['tcp', '7|000|0.004000|0.000000|0.000000|0.000000|',
      'TCP bağlantısı reddedildi ya da yol yok. Sunucuda 443 dinlemiyor olabilir; IIS ve güvenlik duvarı kontrol edilmeli.'],
    ['tcp', '28|000|0.004000|0.000000|0.000000|0.000000|',
      '25 saniyede TCP bağlantısı kurulamadı. GitHub koşucusundan sunucuya ağ yolu ya da sunucu tarafı olabilir; yurt içinden erişim ayrıca denenmeli.'],
    ['tls', `35|000|0.004000|0.020000|0.000000|0.000000|${ADRES}`, 'TCP açıldı, TLS tamamlanmadı (sertifika, vekil ya da süre aşımı).'],
    ['yanit-yok', `28|000|0.004000|0.020000|0.030000|0.000000|${ADRES}`,
      'Bağlantı ve TLS açıldı ama yanıt gelmedi: uygulama tıkanmış olabilir (disk dolu / süreç asılı sınıfı).'],
    ['http', `0|503|0.004000|0.020000|0.030000|0.040000|${ADRES}`, 'Sunucu HTTP 503 döndürdü.'],
  ])('%s (%s): gövde ve yorum nedeni doğru adlandırır, adres yazılmaz', async (sinif, olcum, metin) => {
    const [rc, , dns, con, tls, ttfb, ip] = olcum.split('|');
    const govde = (await betik(KAYIT_ADIMI, [], down(sinif, olcum))).acilan[0].body;
    const yorum = (await betik(KAYIT_ADIMI, [botKaydi(12)], down(sinif, olcum))).yorumlar[0].body;
    for (const g of [govde, yorum]) {
      expect(g).toContain(metin);
      expect(g).toContain(`DNS: \`${dns} sn\``);
      expect(g).toContain(`bağlantı: \`${con} sn\``);
      expect(g).toContain(`TLS: \`${tls} sn\``);
      expect(g).toContain(`ilk bayt: \`${ttfb} sn\``);
      expect(g).toContain(`curl çıkış kodu: \`${rc}\``);
      expect(g).toContain(ip ? 'adres ailesi: IPv4' : 'adres ailesi: bilinmiyor (bağlantı kurulmadı)');
      expect(g).not.toContain(ADRES);
    }
  });

  it('IPv6 adresi: aile yazılır, adres yazılmaz', async () => {
    const govde = (await betik(KAYIT_ADIMI, [], down('tls', '35|000|0.004000|0.020000|0.000000|0.000000|2001:db8::7'))).acilan[0].body;
    expect(govde).toContain('adres ailesi: IPv6');
    expect(govde).not.toContain('2001:db8');
  });

  const duzelme = { DAKIKA: '17', OLCUM: `0|${BASARILI.slice(2)}` };

  it('kapatma adımı: kayıtları yeniden listeler, eşleşenlerin hepsini kapatır', async () => {
    const s = await betik(KAPATMA_ADIMI, [insanKaydi, botKaydi(12), cekmeIstegi, botKaydi(14)], duzelme);
    expect(s.liste.mock.calls[0][0]).toMatchObject({ state: 'open', labels: 'kesinti' });
    expect(s.kapanan.map(k => [k.issue_number, k.state])).toEqual([[14, 'closed'], [12, 'closed']]);
    expect(s.yorumlar[0].body).toBe('Erişim geri geldi (17 dakika sonra; HTTP 200, ilk bayt 0.040000 sn). Otomatik kapatılıyor.');
    expect(s.acilan).toHaveLength(0);
  });

  it('kapatma adımı: açık kayıt yoksa yorum da kapatma da yok, günlüğe yazar', async () => {
    const s = await betik(KAPATMA_ADIMI, [insanKaydi, cekmeIstegi], duzelme);
    expect([s.yorumlar, s.kapanan]).toEqual([[], []]);
    expect(s.core.info).toHaveBeenCalled();
  });
});

describe('dış nöbetçi: metin çitleri', () => {
  const temiz = yorumsuz(AKIS);
  const kabukMetinleri = () => [yorumsuz(kabuk()), ...ADIMLAR.flatMap(a => (a.run ? [a.run] : []))];

  it('betik bloklarında ifade gömülmez; değerler ortamdan', () => {
    const betikler = ADIMLAR.flatMap(a => (a.script ? [a.script] : []));
    expect(betikler).toHaveLength(2);
    for (const b of betikler) expect(b).not.toContain('${{');
    expect(adim(KAYIT_ADIMI).metin).toContain('DURUM: ${{ steps.olc.outputs.durum }}');
    expect(adim(KAYIT_ADIMI).metin).toContain('SINIF: ${{ steps.olc.outputs.sinif }}');
    expect(adim(KAYIT_ADIMI).metin).toContain('OLCUM: ${{ steps.olc.outputs.olcum }}');
    expect(adim(KAPATMA_ADIMI).metin).toContain('DAKIKA: ${{ steps.izle.outputs.dakika }}');
    expect(adim(KAPATMA_ADIMI).metin).toContain('OLCUM: ${{ steps.izle.outputs.olcum }}');
  });

  it('kabukta hata yutma, stderr karıştırma, sertifika atlatma yok', () => {
    for (const m of kabukMetinleri()) {
      expect(m).not.toMatch(/\|\|\s*true/);
      expect(m).not.toContain('2>&1');
      expect(m).not.toMatch(/(^|\s)-[a-zA-Z]*k[a-zA-Z]*(\s|$)/);
      expect(m).not.toContain('--insecure');
    }
  });

  it('işlevler tek yerde; kullanan her run bloku önce yükler', () => {
    for (const ad of ['olc', 'sinifla', 'izle']) {
      expect(temiz.match(new RegExp(`(^|\\s)${ad}\\(\\)`, 'gm'))).toHaveLength(1);
    }
    const kullanan = ADIMLAR.flatMap(a => (a.run && /(^|[\s(])(olc|izle|sinifla)([\s)]|$)/m.test(a.run) ? [a.run] : []));
    expect(kullanan).toHaveLength(2);
    for (const r of kullanan) expect(r.split('\n')[0]).toBe('eval "$NOBETCI_KABUK"');
  });

  it('adım sırası ve koşulları', () => {
    expect(ADIMLAR.map(a => [a.ad, a.kosul])).toEqual([
      ['Sağlığı ölç', undefined],
      [KAYIT_ADIMI, undefined],
      ['Düzelene kadar izle', "${{ !cancelled() && steps.olc.outputs.durum == 'DOWN' }}"],
      [KAPATMA_ADIMI, "${{ !cancelled() && steps.izle.outputs.duzeldi == '1' }}"],
      ['Sonuç', "${{ steps.olc.outputs.durum == 'DOWN' && steps.izle.outputs.duzeldi != '1' }}"],
    ]);
    expect(adim('Sağlığı ölç').metin).toMatch(/^ {8}id: olc$/m);
    expect(adim('Düzelene kadar izle').metin).toMatch(/^ {8}id: izle$/m);
    expect(adim('Sonuç').run).toBe('exit 1');
    expect(ADIMLAR.filter(a => /\bexit 1\b/.test(a.metin)).map(a => a.ad)).toEqual(['Sonuç']);
  });

  it('süreler: izleme süresi ve iş süre sınırı', () => {
    const izleme = temiz.match(/^\s+IZLEME_DK: (\d+)$/m);
    const sinir = temiz.match(/^\s+timeout-minutes: (\d+)$/m);
    expect(izleme).not.toBeNull();
    expect(sinir).not.toBeNull();
    expect(Number(sinir![1])).toBeGreaterThanOrEqual(Number(izleme![1]) + 10);
    expect(temiz).toMatch(/^\s+URL: https:\/\/app\.cetpa\.com\.tr\/api\/health$/m);
    expect(temiz).toContain("- cron: '*/10 * * * *'");
    expect(temiz).toMatch(/group: uptime\n\s+cancel-in-progress: false/);
  });

  it('izinler dar, depo çekilmez, eylem sürümleri', () => {
    expect(temiz.match(/permissions:/g)).toHaveLength(1);
    const izinler = temiz.match(/^permissions:\n((?:  .+\n)+)/m)?.[1].trim().split('\n').map(s => s.replace(/\s*#.*$/, '').trim());
    expect(izinler).toEqual(['issues: write', 'contents: read']);
    expect(temiz).not.toContain('actions/checkout');
    expect(temiz).not.toContain('secrets.');
    expect(temiz.match(/uses: .+/g)).toEqual(['uses: actions/github-script@v8', 'uses: actions/github-script@v8']);
    expect(E2E).toContain('uses: actions/cache@v5');
    expect(E2E).not.toContain('actions/cache@v4');
  });
});
