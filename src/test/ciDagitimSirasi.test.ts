// @vitest-environment node
/**
 * İş akışı: canlı ve deneme dağıtımları TEK sırada koşar; deneme dağıtımı dal adını doğrular ve deneme kipini yanıttan okur.
 *
 *   1. METİN ÇİTİ: iş düzeyindeki ortak grup, süre sınırları, kök blok; canlı işinin adımları bayt bayt sabit.
 *      (YAML ayrıştırılmaz: depoda ayrıştırıcı yok, metin dilimlenir.)
 *   2. KOŞUCU BETİĞİ: deneme adımlarının `run:` gövdesi gerçekten koşturulur; `ssh` ve `sleep` PATH'e konan sahteleriyle değişir.
 * Sunucuya / GitHub'a istek yok. GitHub'ın iş akışı dosyasını (`queue` anahtarını) kabul edip etmediği burada ÖLÇÜLMEZ.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync, mkdirSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, delimiter } from 'path';

const CI = readFileSync(join(__dirname, '..', '..', '.github', 'workflows', 'ci.yml'), 'utf8');

/** İşin metni: başlığından bir sonraki iş başlığına (ya da dosya sonuna) kadar; yorum satırları atılır. */
function isMetni(ad: string): string {
  const bas = CI.indexOf(`\n  ${ad}:\n`);
  if (bas < 0) throw new Error(`ci.yml: «${ad}» işi yok`);
  const kalan = CI.slice(bas + 1);
  const sonraki = kalan.slice(1).search(/\n {2}[a-z][a-z-]*:\n/);
  return (sonraki < 0 ? kalan : kalan.slice(0, sonraki + 2)).split('\n').filter(s => !s.trim().startsWith('#')).join('\n');
}
/** İşin `steps:` ÖNCESİ (iş düzeyi anahtarlar). */
const isBasligi = (ad: string): string => isMetni(ad).split('\n    steps:\n')[0];

function adimMetni(is: string, ad: string): string {
  const metin = isMetni(is);
  const bas = metin.indexOf(`      - name: ${ad}\n`);
  if (bas < 0) throw new Error(`ci.yml: «${ad}» adımı «${is}» işinde yok`);
  const sonraki = metin.indexOf('\n      - name: ', bas + 1);
  return sonraki < 0 ? metin.slice(bas) : metin.slice(bas, sonraki + 1);
}
function runGovdesi(adim: string): string {
  const isaret = '        run: |\n';
  const bas = adim.indexOf(isaret);
  if (bas < 0) throw new Error('run gövdesi yok');
  return adim.slice(bas + isaret.length).split('\n').map(s => (s.startsWith('          ') ? s.slice(10) : s.trimEnd())).join('\n');
}

const GRUP_BLOGU = '    concurrency:\n      group: sunucu-dagitimi\n      queue: max\n      cancel-in-progress: false';
const DENEME_YAYIN = 'Deploy (SSH -> PowerShell)';
const DENEME_SAGLIK = 'Health check (sunucu icinden localhost)';

describe('ci.yml — dağıtım sırası (metin çiti)', () => {
  it.each(['deploy', 'deploy-staging'])('«%s» işi ortak sabit grupta, `queue: max` ile ve iptalsiz', is => {
    expect(isBasligi(is)).toContain(GRUP_BLOGU);
    expect(isBasligi(is).match(/^ *concurrency:$/gm)).toHaveLength(1);
  });

  it('kök blok aynen dala bağlı; grup adı kökte yok; `cancel-in-progress: true` hiçbir yerde yok', () => {
    expect(CI).toContain('\nconcurrency:\n  group: deploy-${{ github.ref }}\n  cancel-in-progress: false\n');
    expect(CI.match(/^ *group: sunucu-dagitimi$/gm)).toHaveLength(2);
    expect(CI.match(/^ *queue: max$/gm)).toHaveLength(2);
    expect(CI).not.toMatch(/cancel-in-progress: true/);
  });

  it('derleme işi sıraya girmez', () => {
    expect(isMetni('build')).toContain('run: npm run build');
    expect(isMetni('build')).not.toContain('concurrency');
  });

  it('deneme işinde 45, dağıtım adımında 30 dakikalık süre sınırı', () => {
    expect(isBasligi('deploy-staging')).toMatch(/\n {4}timeout-minutes: 45(\n|$)/);
    expect(adimMetni('deploy-staging', DENEME_YAYIN)).toMatch(/\n {8}timeout-minutes: 30\n/);
  });

  it('deneme dağıtım adımı: dal, sunucu ve kullanıcı `env:` altında; kabuk metninde ifade yok', () => {
    const adim = adimMetni('deploy-staging', DENEME_YAYIN);
    for (const satir of ['DAL: ${{ github.ref_name }}', 'SUNUCU: ${{ secrets.VDS_HOST }}', 'KULLANICI: ${{ secrets.VDS_USER }}']) {
      expect(adim, satir).toContain(`          ${satir}\n`);
    }
    expect(adim.indexOf('        env:\n')).toBeLessThan(adim.indexOf('        run: |\n'));
    expect(runGovdesi(adim)).not.toContain('${{');
    // Metinle sabitlenir: koşulan makinelerde bu satır olmadan da aynı sonuç çıkar.
    expect(runGovdesi(adim)).toMatch(/^LC_ALL=C$/m);
  });

  it('canlı işinin adımları değişmedi (bayt bayt); bilerek değiştirilirse bu özet de güncellenir', () => {
    const bas = CI.indexOf('    steps:\n', CI.indexOf('\n  deploy:\n'));
    const son = CI.indexOf('\n  # ── STAGING', bas);
    expect(bas).toBeGreaterThan(0);
    expect(son).toBeGreaterThan(bas);
    expect(createHash('sha256').update(CI.slice(bas, son)).digest('hex')).toBe('56101740a5d952a458b0b46c3415b7bc53dcb87f8be0e865bb8fa71fb9614659');
  });
});

/** Bağımsız değişkenlerini yazar (çağrı başına bir blok); gövde ve çıkış kodu ortamdan gelir. */
const SAHTE_SSH = '#!/bin/bash\n{ echo "--- cagri"; printf \'%s\\n\' "$@"; } >> "$SAHTE_KLASOR/ssh.txt"\nprintf \'%s\' "${SAHTE_GOVDE:-}"\nexit "${SAHTE_SSH_CIKIS:-0}"\n';

describe.skipIf(process.platform === 'win32')('deneme adımlarının `run:` gövdesi gerçekten koşar (sahte ssh)', () => {
  const klasorler: string[] = [];
  afterEach(() => { for (const k of klasorler.splice(0)) rmSync(k, { recursive: true, force: true }); });

  function kos(govde: string, ortam: Record<string, string>): { cikis: number | null; cikti: string; cagrilar: string[][] } {
    const klasor = mkdtempSync(join(tmpdir(), 'cetpa-dagitim-sirasi-'));
    klasorler.push(klasor);
    const sahte = join(klasor, 'sahte');
    mkdirSync(sahte);
    for (const [ad, icerik] of [['ssh', SAHTE_SSH], ['sleep', '#!/bin/bash\nexit 0\n']] as const) {
      writeFileSync(join(sahte, ad), icerik);
      chmodSync(join(sahte, ad), 0o755);
    }
    const betik = join(klasor, 'adim.sh');
    writeFileSync(betik, govde);
    // GitHub'ın `run:` için varsayılan kabuğu: `bash -e`.
    const r = spawnSync('bash', ['-e', betik], {
      encoding: 'utf8', cwd: klasor,
      env: { PATH: `${sahte}${delimiter}${process.env.PATH ?? ''}`, HOME: klasor, SAHTE_KLASOR: klasor, ...ortam },
    });
    const gunluk = existsSync(join(klasor, 'ssh.txt')) ? readFileSync(join(klasor, 'ssh.txt'), 'utf8') : '';
    return { cikis: r.status, cikti: `${r.stdout}${r.stderr}`, cagrilar: gunluk.split('--- cagri\n').filter(Boolean).map(b => b.split('\n').filter(Boolean)) };
  }

  const yayin = (dal: string) => kos(runGovdesi(adimMetni('deploy-staging', DENEME_YAYIN)), { DAL: dal, SUNUCU: 'sunucu.test', KULLANICI: 'kullanici' });

  it.each(['staging/deneme', 'staging/yeni-ozellik_2.1', 'staging/a/b'])('geçerli dal «%s»: ssh TAM bir kez ve dal adıyla', dal => {
    const r = yayin(dal);
    expect(r.cikis).toBe(0);
    expect(r.cagrilar).toEqual([[
      '-i', expect.stringMatching(/\/\.ssh\/deploy_key$/), 'kullanici@sunucu.test',
      `powershell -ExecutionPolicy Bypass -File C:\\cetpa\\deploy\\windows\\deploy.ps1 -AppDir C:\\cetpa-staging -AppPort 5174 -ServiceName cetpa-staging -Branch ${dal} -SkipIis`,
    ]]);
  });

  it.each([
    'staging/a b', 'staging/a;whoami', 'staging/$(whoami)', 'staging/`whoami`', 'staging/a&b', 'staging/a|b', 'staging/a(b)', "staging/a'b",
    'staging/a"b', 'staging/a\nb', 'staging/ö', 'staging/', 'stagingdeneme', 'main', 'x/staging/a', '',
  ])('geçersiz dal %j: ssh hiç çağrılmaz, adım hata verir', dal => {
    const r = yayin(dal);
    expect(r.cikis).toBe(1);
    expect(r.cagrilar).toEqual([]);
    expect(r.cikti).toContain('::error title=Deneme dağıtımı::');
  });

  // Sağlık adımının ssh satırı ifadeyi metinde taşır; koşturmak için yerine uydurma değer konur.
  const saglikGovdesi = () => runGovdesi(adimMetni('deploy-staging', DENEME_SAGLIK))
    .replace('${{ secrets.VDS_USER }}', 'kullanici').replace('${{ secrets.VDS_HOST }}', 'sunucu.test');
  const saglik = (govde: string, sshCikis = 0) => kos(saglikGovdesi(), { SAHTE_GOVDE: govde, SAHTE_SSH_CIKIS: String(sshCikis) });

  it('sağlık: uzak komut gövdeyi ister (durum kodunu değil); `kip: deneme` → çıkış 0', () => {
    const r = saglik('{"status":"ok","kip":"deneme"}\r\n');
    expect(r.cikis).toBe(0);
    expect(r.cagrilar).toHaveLength(1);
    const komut = r.cagrilar[0][r.cagrilar[0].length - 1];
    expect(komut).toContain("http://localhost:5174/api/health).Content } catch { '' }");
    expect(komut).not.toContain('StatusCode');
  });

  it.each([
    ['kip canlı', '{"status":"ok","kip":"canli"}', 0],
    ['kip alanı yok', '{"status":"ok"}', 0],
    ['gövde boş', '', 0],
    ['gövde JSON değil', '200', 0],
    ['değer yalnız önek', '{"kip":"deneme-degil"}', 0],
    ['ssh başarısız', '', 255],
  ])('sağlık: %s → çıkış 1', (_ad, govde, sshCikis) => {
    const r = saglik(govde, sshCikis);
    expect(r.cikis).toBe(1);
    expect(r.cikti).toContain('::error title=Deneme sağlığı::');
  });
});
