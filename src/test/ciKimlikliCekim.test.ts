// @vitest-environment node
/**
 * Dağıtım: iş akışı commit'i sunucuya işin kısa ömürlü belirteciyle getirir («kimlikli ön çekim»).
 *
 * Sunucu kodu kendisi çeker (`deploy/windows/deploy.ps1`). Depo kimliksiz okunamıyorsa o çekim başarısız olur; `ci.yml`'deki yeni
 * adım commit'i önceden getirir. Bu dosya üç şeyi sabitler:
 *   1. METİN ÇİTİ: adımın yeri, koşulu, süre sınırı; belirtecin yalnız `env:` ile verilmesi; satır içi PowerShell'in içeriği;
 *      `deploy.ps1`'in çekim bloğu. (YAML ayrıştırılmaz: depoda ayrıştırıcı yok, metin dilimlenir.)
 *   2. KOŞUCU BETİĞİ: adımın `run:` gövdesi gerçekten koşturulur; `ssh` ve `git` PATH'e konan sahteleriyle değiştirilir.
 *   3. POWERSHELL (yalnız `pwsh` varsa): `deploy.ps1` ve satır içi betik ayrıştırıcıdan geçer; satır içi betik sahte `git` ile koşar.
 *      GitHub koşucusunda `pwsh` vardır; `CI` ortamında yoksa test KIRMIZI olur (sessizce atlanmaz).
 * Sunucuya / GitHub'a istek yok.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { spawnSync } from 'child_process';
import { mkdtempSync, writeFileSync, readFileSync, chmodSync, rmSync, mkdirSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join, delimiter } from 'path';

const KOK = join(__dirname, '..', '..');
const CI = readFileSync(join(KOK, '.github', 'workflows', 'ci.yml'), 'utf8');
const DEPLOY_PS1_YOLU = join(KOK, 'deploy', 'windows', 'deploy.ps1');
const DEPLOY_PS1 = readFileSync(DEPLOY_PS1_YOLU, 'utf8');

const ADIM_ADI = 'Kodu sunucuya getir (kimlikli ön çekim)';
const YAYIN_ADIMI = 'Deploy (SSH → PowerShell)';

/** `deploy` işinin metni (`deploy-staging` başlığına kadar). */
function isDilimi(): string {
  const bas = CI.indexOf('\n  deploy:\n');
  const son = CI.indexOf('\n  deploy-staging:\n');
  if (bas < 0 || son < bas) throw new Error('ci.yml: deploy işi bulunamadı');
  return CI.slice(bas, son);
}
/** Adı verilen adımın metni (bir sonraki `- name:` satırına kadar). */
function adimDilimi(ad: string): string {
  const is = isDilimi();
  const bas = is.indexOf(`      - name: ${ad}\n`);
  if (bas < 0) throw new Error(`ci.yml: «${ad}» adımı deploy işinde yok`);
  const sonraki = is.indexOf('\n      - name: ', bas + 1);
  return sonraki < 0 ? is.slice(bas) : is.slice(bas, sonraki + 1);
}
/** Adımın `run: |` gövdesi, YAML girintisi (10 boşluk) atılmış hâliyle. */
function runGovdesi(ad: string): string {
  const adim = adimDilimi(ad);
  const isaret = '        run: |\n';
  const bas = adim.indexOf(isaret);
  if (bas < 0) throw new Error(`«${ad}»: run gövdesi yok`);
  return adim.slice(bas + isaret.length).split('\n').map(s => (s.startsWith('          ') ? s.slice(10) : s.trimEnd())).join('\n');
}
/** Satır içi PowerShell şablonu: `<<'PS'` ile `PS` satırı arası. */
function psSablonu(): string {
  const govde = runGovdesi(ADIM_ADI);
  const bas = govde.indexOf("<<'PS'\n");
  const son = govde.indexOf('\nPS\n', bas);
  if (bas < 0 || son < 0) throw new Error("satır içi PowerShell (<<'PS' … PS) bulunamadı");
  return govde.slice(bas + "<<'PS'\n".length, son);
}
const psKodSatirlari = (): string[] => psSablonu().split('\n').map(s => s.trim()).filter(s => s !== '' && !s.startsWith('#'));

const ISARETLER = ['DEPO=yok', 'GIT=', 'OLUMSUZ=gecti', 'OLUMSUZ=reddedildi', 'OLUMSUZ=atlandi', 'CEKIM=hata', 'CEKIM=tamam', 'UC=', 'ATA=hayir', 'ATA=evet', 'BETIK=yeni', 'BETIK=eski', 'HATA='];

describe('ci.yml — kimlikli ön çekim adımı (metin çiti)', () => {
  it('adım Setup SSH\'den SONRA, yayın adımından ÖNCE; yayın adımının adı, koşulu ve komutu aynen', () => {
    const is = isDilimi();
    const ssh = is.indexOf('      - name: Setup SSH\n');
    const yeni = is.indexOf(`      - name: ${ADIM_ADI}\n`);
    const yayin = is.indexOf(`      - name: ${YAYIN_ADIMI}\n`);
    expect(ssh).toBeGreaterThan(0);
    expect(yeni).toBeGreaterThan(ssh);
    expect(yayin).toBeGreaterThan(yeni);
    expect(ADIM_ADI.startsWith('Deploy')).toBe(false);   // `verify-deploy.sh` yayın adımını ADIYLA arar
    const yayinAdimi = adimDilimi(YAYIN_ADIMI);
    expect(yayinAdimi).toContain("        if: steps.check.outputs.enabled == 'true'\n");
    expect(yayinAdimi).toContain('"powershell -ExecutionPolicy Bypass -File C:\\\\cetpa\\\\deploy\\\\windows\\\\deploy.ps1"');
    expect(yayinAdimi).toMatch(/\n {8}timeout-minutes: 30\n/);
  });

  it('adımın koşulu öteki adımlarla aynı; süre sınırı 5 dk; `continue-on-error` YOK (deneme kipi kabuk mantığındadır)', () => {
    const adim = adimDilimi(ADIM_ADI);
    expect(adim).toContain("        if: steps.check.outputs.enabled == 'true'\n");
    expect(adim).toMatch(/\n {8}timeout-minutes: 5\n/);
    expect(isDilimi()).not.toContain('continue-on-error');
  });

  it('belirteç ve sunucu bilgisi yalnız `env:` altında; kabuk metninde ifade yok; `set -x` yok', () => {
    const adim = adimDilimi(ADIM_ADI);
    const envBas = adim.indexOf('        env:\n');
    const runBas = adim.indexOf('        run: |\n');
    expect(envBas).toBeGreaterThan(0);
    expect(runBas).toBeGreaterThan(envBas);
    const env = adim.slice(envBas, runBas);
    for (const satir of ['JETON: ${{ github.token }}', 'DEPO: ${{ github.repository }}', 'COMMIT: ${{ github.sha }}', 'SUNUCU: ${{ secrets.VDS_HOST }}', 'KULLANICI: ${{ secrets.VDS_USER }}']) {
      expect(env, satir).toContain(`          ${satir}\n`);
    }
    const govde = adim.slice(runBas);
    expect(govde).not.toContain('${{');
    expect(govde).not.toMatch(/set -[a-z]*x/);
    expect(CI.match(/github\.token/g)).toHaveLength(1);
  });

  it('üst düzey izin yalnız `contents: read`', () => {
    expect(CI).toMatch(/\npermissions:\n {2}contents: read\n\njobs:\n/);
  });

  it('türetilen iki değer maskelenir; komut bayrakları; her base64 tek satıra iner (`-w0` kullanılmaz)', () => {
    const govde = runGovdesi(ADIM_ADI);
    expect(govde.match(/^echo "::add-mask::\$\{(BASLIK|KOD)\}"$/gm)).toEqual(['echo "::add-mask::${BASLIK}"', 'echo "::add-mask::${KOD}"']);
    expect(govde).toContain('ssh -n -i ~/.ssh/deploy_key "${KULLANICI}@${SUNUCU}" "powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand ${KOD}"');
    expect(govde).not.toContain('base64 -w');
    expect(govde.match(/\| base64 \| tr -d '\\n'/g)).toHaveLength(3);
    expect(govde).toContain('iconv -f UTF-8 -t UTF-16LE');
    // Depo açık mı: olay yükünden değil, koşu anında kimliksiz ölçülür; ölçülemeyen her durum «hayır».
    expect(govde).toMatch(/^ACIK=hayir\nif GIT_TERMINAL_PROMPT=0 git -c credential\.helper= ls-remote "https:\/\/github\.com\/\$\{DEPO\}\.git" HEAD >\/dev\/null 2>&1; then ACIK=evet; fi$/m);
    expect(govde).not.toContain('repository.private');
  });
});

describe('satır içi PowerShell (metin çiti)', () => {
  it('salt ASCII; yönlendirme, çalışma kopyasına / servise dokunan komut, `throw`, hata akışı yok', () => {
    const ps = psSablonu();
    expect([...ps].filter(k => k.charCodeAt(0) > 0x7e || (k.charCodeAt(0) < 0x20 && k !== '\n'))).toEqual([]);
    expect(ps).not.toMatch(/[^-]>|2>|\*>/);                      // `->` yok; `>` yalnız yönlendirme olurdu
    for (const yasak of ['reset', 'checkout', 'clean', 'Stop-Service', 'Restart-Service', 'Start-Service', 'throw', 'Write-Error', 'Write-Warning', "credential.helper=''", 'Remove-Item']) {
      expect(ps, yasak).not.toContain(yasak);
    }
    // PowerShell 5.1'de olmayan sözdizimi.
    expect(ps).not.toMatch(/\?\?|\?\.|&&|\|\|/);
    expect(ps).not.toMatch(/\$\{/);
  });

  it('klasöre ilk git çağrısından önce geçilir; istem kapalı; son satır açık `exit 0`; çıkış kodu yalnız 0 / 1', () => {
    const satirlar = psKodSatirlari();
    const ilkGit = satirlar.findIndex(s => /(^|\()git /.test(s));
    const klasor = satirlar.findIndex(s => s === 'Set-Location $dizin');
    expect(klasor).toBeGreaterThan(0);
    expect(klasor).toBeLessThan(ilkGit);
    expect(satirlar).toContain("$dizin = 'C:\\cetpa'");
    for (const satir of ["$env:GIT_TERMINAL_PROMPT = '0'", "$env:GCM_INTERACTIVE = 'never'", "$env:GIT_ASKPASS = ''", "$env:SSH_ASKPASS = ''", "$ErrorActionPreference = 'Continue'"]) {
      expect(satirlar.indexOf(satir), satir).toBeGreaterThanOrEqual(0);
      expect(satirlar.indexOf(satir), satir).toBeLessThan(ilkGit);
    }
    expect(satirlar[satirlar.length - 1]).toBe('exit 0');
    expect([...new Set(psSablonu().match(/\bexit \S+/g))].sort()).toEqual(['exit 0', 'exit 1']);
  });

  it('çekim ve olumsuz denetim AYNI biçimde kurulur; çekim açık adresten uzak izleme başvurusuna; ata denetimi koşunun commit\'iyle', () => {
    const satirlar = psKodSatirlari();
    const ortak = "git -c credential.helper= -c core.askPass= -c ($anahtar + '";
    const cekim = satirlar.filter(s => s.includes(' fetch '));
    const olumsuz = satirlar.filter(s => s.includes(' ls-remote '));
    expect(cekim).toEqual([`${ortak}@@BASLIK@@') fetch --quiet $adres '+refs/heads/main:refs/remotes/origin/main'`]);
    expect(olumsuz).toEqual([`${ortak}@@BOZUK@@') ls-remote --quiet $adres refs/heads/main`]);
    expect(satirlar).toContain("$adres = 'https://github.com/@@DEPO@@.git'");
    expect(satirlar).toContain("$anahtar = 'http.https://github.com/.extraheader=AUTHORIZATION: basic '");
    expect(satirlar).toContain("git merge-base --is-ancestor '@@COMMIT@@' refs/remotes/origin/main");
    // Çekimin kodu HEMEN ardından değişkene alınır (araya giren komut `$LASTEXITCODE`'u ezer).
    expect(satirlar[satirlar.indexOf(cekim[0]) + 1]).toBe('$cekim = $LASTEXITCODE');
    expect(satirlar[satirlar.indexOf("git merge-base --is-ancestor '@@COMMIT@@' refs/remotes/origin/main") + 1]).toBe('$ata = $LASTEXITCODE');
    for (const isaret of ISARETLER) expect(psSablonu(), isaret).toContain(`ON-CEKIM ${isaret}`);
    expect(psSablonu().match(/@@[A-Z]+@@/g)?.sort()).toEqual(['@@ACIK@@', '@@ACIK@@', '@@BASLIK@@', '@@BOZUK@@', '@@COMMIT@@', '@@DEPO@@']);
  });
});

describe('satır içi PowerShell — tuzak ve betik denetimi (metin çiti)', () => {
  const TUZAK = "trap { Write-Host ('ON-CEKIM HATA=' + $_.Exception.GetType().Name); exit 1 }";

  it('ilk ifade TAM olarak tuzak satırıdır; ileti / `ToString(` yazılmaz; şablonda yorum satırı yok', () => {
    const ps = psSablonu();
    expect(psKodSatirlari()[0]).toBe(TUZAK);
    expect(ps).not.toContain('.Message');
    expect(ps).not.toContain('ToString(');
    expect(ps.split('\n').filter(s => s.trim().startsWith('#'))).toEqual([]);
  });

  it('BETIK bölümü: `-ErrorAction` yok; `Test-Path -LiteralPath` `Select-String -LiteralPath`\'ten ÖNCE', () => {
    const satirlar = psKodSatirlari();
    const bas = satirlar.findIndex(s => s.startsWith('$betik = Join-Path'));
    const son = satirlar.lastIndexOf('exit 0');
    expect(bas).toBeGreaterThan(0);
    expect(son).toBeGreaterThan(bas);
    const bolum = satirlar.slice(bas, son + 1).join('\n');
    expect(bolum).not.toContain('-ErrorAction');
    const testPath = bolum.indexOf('Test-Path -LiteralPath $betik');
    const secim = bolum.indexOf('Select-String -LiteralPath $betik');
    expect(testPath).toBeGreaterThanOrEqual(0);
    expect(secim).toBeGreaterThan(testPath);
  });
});

describe('deploy.ps1 — kendi çekimi etkileşimsiz, başarısızlığı görünür (metin çiti)', () => {
  const satirlar = DEPLOY_PS1.split('\n').map(s => s.trimEnd());
  const cekim = satirlar.findIndex(s => s === 'git -c credential.helper= -c core.askPass= fetch origin $Branch --quiet');
  const sifirla = satirlar.findIndex(s => s === 'git reset --hard "origin/$Branch"');

  it('salt ASCII; çekim satırı yeni biçimde ve TEK; `git reset --hard` yerinde ve çekimden sonra', () => {
    expect([...DEPLOY_PS1].filter(k => k.charCodeAt(0) > 0x7e)).toEqual([]);
    expect(cekim).toBeGreaterThan(0);
    expect(sifirla).toBeGreaterThan(cekim);
    expect(satirlar.filter(s => /^\s*git\b.*\bfetch\b/.test(s))).toHaveLength(1);
    expect(satirlar.filter(s => /^\s*git reset\b/.test(s))).toHaveLength(1);
  });

  it('istem çekimden ÖNCE kapatılır; çıkış kodu denetimi çekim ile sıfırlama ARASINDA; bu aralıkta betik durdurulmaz', () => {
    for (const satir of ["$env:GIT_TERMINAL_PROMPT = '0'", "$env:GCM_INTERACTIVE = 'never'", "$env:GIT_ASKPASS = ''", "$env:SSH_ASKPASS = ''"]) {
      const yer = satirlar.indexOf(satir);
      expect(yer, satir).toBeGreaterThan(0);
      expect(yer, satir).toBeLessThan(cekim);
    }
    expect(satirlar[cekim + 1]).toBe('if ($LASTEXITCODE -ne 0) {');
    const aralik = satirlar.slice(cekim + 1, sifirla).join('\n');
    expect(aralik).toMatch(/Write-Host "\s+git fetch FAILED \(exit \$LASTEXITCODE\)\./);
    expect(aralik).toContain('-ForegroundColor Yellow');
    expect(aralik).not.toMatch(/\b(throw|exit)\b(?! \$LASTEXITCODE\))/);
    // PowerShell 5.1'de olmayan sözdizimi bu blokta yok.
    expect(satirlar.slice(cekim - 8, sifirla + 1).join('\n')).not.toMatch(/\?\?|\?\.|&&|\|\|/);
  });
});

// ── Koşucu betiği: gerçek bash, sahte ssh + sahte git ────────────────────────────────────────────────────────────────
const SAHTE_SSH = '#!/bin/bash\nprintf \'%s\\n\' "$@" > "$SAHTE_KLASOR/ssh-bagimsiz.txt"\nexit "${SAHTE_SSH_CIKIS:-0}"\n';
const SAHTE_GIT_KOSUCU = '#!/bin/bash\nprintf \'%s\\n\' "$*" >> "$SAHTE_KLASOR/git-cagri.txt"\nexit "${SAHTE_GIT_CIKIS:-0}"\n';

interface KosuSonucu { cikis: number | null; cikti: string; sshBagimsiz: string[]; gitCagrilari: string[]; cozulen: string; kod: string }

describe.skipIf(process.platform === 'win32')('koşucu betiği — adımın `run:` gövdesi gerçekten koşar (sahte ssh, sahte git)', () => {
  const klasorler: string[] = [];
  afterEach(() => { for (const k of klasorler.splice(0)) rmSync(k, { recursive: true, force: true }); });

  function kos(o: { acik: boolean; sshCikis: number; jeton?: string }): KosuSonucu {
    const klasor = mkdtempSync(join(tmpdir(), 'cetpa-on-cekim-'));
    klasorler.push(klasor);
    const sahte = join(klasor, 'sahte');
    mkdirSync(sahte);
    for (const [ad, icerik] of [['ssh', SAHTE_SSH], ['git', SAHTE_GIT_KOSUCU]] as const) {
      writeFileSync(join(sahte, ad), icerik);
      chmodSync(join(sahte, ad), 0o755);
    }
    const betik = join(klasor, 'adim.sh');
    writeFileSync(betik, runGovdesi(ADIM_ADI));
    const r = spawnSync('bash', ['-e', betik], {
      encoding: 'utf8',
      env: {
        PATH: `${sahte}${delimiter}${process.env.PATH ?? ''}`, HOME: klasor, SAHTE_KLASOR: klasor,
        SAHTE_GIT_CIKIS: o.acik ? '0' : '1', SAHTE_SSH_CIKIS: String(o.sshCikis),
        JETON: o.jeton ?? JETON_40, DEPO: 'ornek-sahip/ornek-depo', COMMIT: COMMIT, SUNUCU: 'sunucu.test', KULLANICI: 'kullanici',
      },
    });
    const oku = (ad: string): string[] => (existsSync(join(klasor, ad)) ? readFileSync(join(klasor, ad), 'utf8').split('\n').filter(Boolean) : []);
    const sshBagimsiz = oku('ssh-bagimsiz.txt');
    const kod = (sshBagimsiz[sshBagimsiz.length - 1] ?? '').split(' ').pop() ?? '';
    return { cikis: r.status, cikti: `${r.stdout}${r.stderr}`, sshBagimsiz, gitCagrilari: oku('git-cagri.txt'), cozulen: Buffer.from(kod, 'base64').toString('utf16le'), kod };
  }

  const JETON_40 = `ghs_${'a1B2c3D4e5'.repeat(4).slice(0, 36)}`;
  const JETON_120 = `ghs_${'Zy9Xw8Vu7T'.repeat(12).slice(0, 116)}`;
  const COMMIT = '0123456789abcdef0123456789abcdef01234567';
  const baslik = (jeton: string): string => Buffer.from(`x-access-token:${jeton}`).toString('base64');

  it('depo AÇIK + ssh başarılı: çıkış 0; kimliksiz ölçüm koşucuda; ssh çağrısı beklenen biçimde', () => {
    const r = kos({ acik: true, sshCikis: 0 });
    expect(r.cikis).toBe(0);
    expect(r.cikti).toContain('ON-CEKIM ACIK=evet\n');
    expect(r.cikti).not.toContain('::warning');
    expect(r.cikti).not.toContain('::error');
    expect(r.gitCagrilari).toEqual(['-c credential.helper= ls-remote https://github.com/ornek-sahip/ornek-depo.git HEAD']);
    expect(r.sshBagimsiz.slice(0, 4)).toEqual(['-n', '-i', expect.stringMatching(/\/\.ssh\/deploy_key$/), 'kullanici@sunucu.test']);
    expect(r.sshBagimsiz[4]).toMatch(/^powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -EncodedCommand [A-Za-z0-9+/=]+$/);
    expect(r.sshBagimsiz).toHaveLength(5);
  });

  it('depo AÇIK + ssh başarısız: uyarı satırı, çıkış 0 (yayın sürer; sunucunun kendi çekimi çalışır)', () => {
    const r = kos({ acik: true, sshCikis: 7 });
    expect(r.cikis).toBe(0);
    expect(r.cikti).toMatch(/^::warning title=Kimlikli ön çekim::Ön çekim başarısız \(çıkış 7\); depo kimliksiz okunabildiği için yayın sürüyor\.$/m);
    expect(r.cikti).not.toContain('::error');
  });

  it('depo KAPALI + ssh başarılı: çıkış 0', () => {
    const r = kos({ acik: false, sshCikis: 0 });
    expect(r.cikis).toBe(0);
    expect(r.cikti).toContain('ON-CEKIM ACIK=hayir\n');
    expect(r.cikti).not.toContain('::warning');
  });

  it('depo KAPALI + ssh başarısız: hata satırı, çıkış 1 (yayın durur); ölçülemeyen görünürlük «kapalı» sayılır', () => {
    const r = kos({ acik: false, sshCikis: 1 });
    expect(r.cikis).toBe(1);
    expect(r.cikti).toMatch(/^::error title=Kimlikli ön çekim::Ön çekim başarısız \(çıkış 1\); depo kimliksiz okunamıyor, yayın durduruldu\.$/m);
    expect(r.cikti).not.toContain('::warning');
  });

  it.each([['40 karakterlik', JETON_40], ['120 karakterlik', JETON_120]])('%s belirteç: kodlanmış komut tek satır, ≤ 6.000 karakter; çözülen betikte yer tutucu yok, değerler yerinde', (_ad, jeton) => {
    const r = kos({ acik: true, sshCikis: 0, jeton });
    expect(r.kod).not.toMatch(/\s/);
    expect(r.kod.length).toBeLessThanOrEqual(6_000);
    expect(r.cozulen).not.toContain('@@');
    expect(r.cozulen).toContain("$adres = 'https://github.com/ornek-sahip/ornek-depo.git'");
    expect(r.cozulen).toContain(`git merge-base --is-ancestor '${COMMIT}' refs/remotes/origin/main`);
    expect(r.cozulen).toContain(`-c ($anahtar + '${baslik(jeton)}') fetch --quiet $adres '+refs/heads/main:refs/remotes/origin/main'`);
    expect(r.cozulen).toContain(`-c ($anahtar + '${baslik('gecersiz')}') ls-remote --quiet $adres refs/heads/main`);
    expect(r.cozulen).toContain("if ('evet' -eq 'evet') {");
    expect(r.cozulen).toContain("if ('evet' -ne 'evet') { exit 1 }");
    // PowerShell'in `$` işaretleri bash'e bırakılmadı.
    for (const parca of ['$LASTEXITCODE', '$env:GIT_TERMINAL_PROMPT', '$dizin', '$cekim', '$ata']) expect(r.cozulen, parca).toContain(parca);
    expect(r.cozulen.split('\n').pop()).toBe('exit 0');
    // Çözülen metin, şablonun yer tutucuları doldurulmuş hâlidir (bash başka hiçbir şeyi değiştirmedi).
    const beklenen = psSablonu().replace(/@@DEPO@@/g, 'ornek-sahip/ornek-depo').replace(/@@COMMIT@@/g, COMMIT).replace(/@@ACIK@@/g, 'evet')
      .replace(/@@BOZUK@@/g, baslik('gecersiz')).replace(/@@BASLIK@@/g, baslik(jeton));
    expect(r.cozulen).toBe(beklenen);
  });

  it.each([['40 karakterlik', JETON_40], ['120 karakterlik', JETON_120]])('%s belirteç: maske satırları dışında belirteç, başlık ve kodlanmış komut çıktıda GÖRÜNMEZ', (_ad, jeton) => {
    for (const sshCikis of [0, 9]) {
      const r = kos({ acik: sshCikis === 0, sshCikis, jeton });
      const maskeler = r.cikti.split('\n').filter(s => s.startsWith('::add-mask::'));
      expect(maskeler).toEqual([`::add-mask::${baslik(jeton)}`, `::add-mask::${r.kod}`]);
      const kalan = r.cikti.split('\n').filter(s => !s.startsWith('::add-mask::')).join('\n');
      for (const sir of [jeton, baslik(jeton), r.kod]) expect(kalan.includes(sir)).toBe(false);
    }
  });
});

// ── PowerShell ile: ayrıştırma + satır içi betiğin sahte git ile koşusu ──────────────────────────────────────────────
const PWSH_VAR = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', 'exit 0'], { encoding: 'utf8' }).status === 0;

describe('PowerShell — koşucuda bulunmalı', () => {
  it('`CI` ortamında `pwsh` yoksa bu dosyanın PowerShell sınamaları atlanmış olur: kırmızı', () => {
    if (process.env.CI) expect(PWSH_VAR).toBe(true);
  });
});

/** Aldığı bağımsız değişkenleri (çağrı başına bir blok, her biri kendi satırında) yazar; alt komuta göre çıkış kodu ortamdan gelir. */
const SAHTE_GIT_PS = `#!/bin/bash
{ echo '--- cagri'; printf '%s\\n' "$@"; } >> "$SAHTE_KLASOR/git-cagri.txt"
for b in "$@"; do
  case "$b" in
    --version) echo 'git version 0.0.0-sahte'; exit 0 ;;
    ls-remote) exit "\${SAHTE_LSREMOTE_CIKIS:-1}" ;;
    fetch) exit "\${SAHTE_FETCH_CIKIS:-0}" ;;
    rev-parse) echo 'fedcba9876543210fedcba9876543210fedcba98'; exit 0 ;;
    merge-base) exit "\${SAHTE_ATA_CIKIS:-0}" ;;
  esac
done
exit 0
`;

describe.skipIf(!PWSH_VAR)('PowerShell — ayrıştırma ve satır içi betiğin koşusu (sahte git)', () => {
  const klasorler: string[] = [];
  afterEach(() => { for (const k of klasorler.splice(0)) rmSync(k, { recursive: true, force: true }); });

  const ayristir = (yol: string): { cikis: number | null; cikti: string } => {
    const komut = `$t = $null; $h = $null; [System.Management.Automation.Language.Parser]::ParseFile('${yol.replace(/'/g, "''")}', [ref]$t, [ref]$h) | Out-Null; `
      + 'if ($h.Count -gt 0) { $h | ForEach-Object { Write-Host $_.ToString() }; exit 1 }; exit 0';
    const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-Command', komut], { encoding: 'utf8' });
    return { cikis: r.status, cikti: `${r.stdout}${r.stderr}` };
  };

  it('`deploy/windows/deploy.ps1` ayrıştırıcıdan hatasız geçer (bozuk betik sunucuya inerse sonraki her dağıtım düşer)', () => {
    expect(ayristir(DEPLOY_PS1_YOLU)).toEqual({ cikis: 0, cikti: '' });
  });

  it('satır içi şablon ayrıştırıcıdan hatasız geçer; ayrıştırıcı bozuk betiği GERÇEKTEN yakalar', () => {
    const klasor = mkdtempSync(join(tmpdir(), 'cetpa-on-cekim-ps-'));
    klasorler.push(klasor);
    writeFileSync(join(klasor, 'sablon.ps1'), psSablonu());
    expect(ayristir(join(klasor, 'sablon.ps1'))).toEqual({ cikis: 0, cikti: '' });
    writeFileSync(join(klasor, 'bozuk.ps1'), `${psSablonu()}\nif ($x -eq 1 {\n`);
    expect(ayristir(join(klasor, 'bozuk.ps1')).cikis).toBe(1);
  });

  const COMMIT = '0123456789abcdef0123456789abcdef01234567';
  const BASLIK = Buffer.from('x-access-token:ghs_ornekBelirtec').toString('base64');
  const BOZUK = Buffer.from('x-access-token:gecersiz').toString('base64');

  function kos(o: { acik: boolean; fetch?: number; ata?: number; lsRemote?: number; betik?: 'yeni' | 'eski' | 'yok'; depoVar?: boolean; sablon?: (m: string) => string }): { cikis: number | null; isaretler: string[]; cagrilar: string[][] } {
    const klasor = mkdtempSync(join(tmpdir(), 'cetpa-on-cekim-ps-'));
    klasorler.push(klasor);
    const depo = join(klasor, 'depo');
    mkdirSync(depo);
    if (o.depoVar !== false) mkdirSync(join(depo, '.git'));
    // `yeni`: sunucudaki betik istem işaretini taşır; `eski`: taşımaz (sunucudaki gerçek durum); `yok`: dosya hiç yok.
    if (o.betik === 'yeni' || o.betik === 'eski') {
      mkdirSync(join(depo, 'deploy', 'windows'), { recursive: true });
      writeFileSync(join(depo, 'deploy', 'windows', 'deploy.ps1'), o.betik === 'yeni' ? "$env:GIT_TERMINAL_PROMPT = '0'\n" : "Write-Host 'eski betik'\n");
    }
    const sahte = join(klasor, 'sahte');
    mkdirSync(sahte);
    writeFileSync(join(sahte, 'git'), SAHTE_GIT_PS);
    chmodSync(join(sahte, 'git'), 0o755);
    const metin = (o.sablon ? o.sablon(psSablonu()) : psSablonu()).replace("$dizin = 'C:\\cetpa'", `$dizin = '${depo.replace(/'/g, "''")}'`)
      .replace(/@@DEPO@@/g, 'ornek-sahip/ornek-depo').replace(/@@COMMIT@@/g, COMMIT).replace(/@@ACIK@@/g, o.acik ? 'evet' : 'hayir')
      .replace(/@@BOZUK@@/g, BOZUK).replace(/@@BASLIK@@/g, BASLIK);
    expect(metin).toContain(depo);
    const kod = Buffer.from(metin, 'utf16le').toString('base64');
    const r = spawnSync('pwsh', ['-NoProfile', '-NonInteractive', '-EncodedCommand', kod], {
      encoding: 'utf8',
      env: {
        PATH: `${sahte}${delimiter}${process.env.PATH ?? ''}`, HOME: klasor, SAHTE_KLASOR: klasor,
        SAHTE_FETCH_CIKIS: String(o.fetch ?? 0), SAHTE_ATA_CIKIS: String(o.ata ?? 0), SAHTE_LSREMOTE_CIKIS: String(o.lsRemote ?? 1),
      },
    });
    const gunluk = existsSync(join(klasor, 'git-cagri.txt')) ? readFileSync(join(klasor, 'git-cagri.txt'), 'utf8') : '';
    return {
      cikis: r.status,
      isaretler: r.stdout.split('\n').map(s => s.trim()).filter(s => s.startsWith('ON-CEKIM ')).map(s => s.slice('ON-CEKIM '.length)),
      cagrilar: gunluk.split('--- cagri\n').filter(Boolean).map(blok => blok.split('\n').filter(Boolean)),
    };
  }

  it('hepsi başarılı, depo açık: çıkış 0; işaretler sırayla; başlık TEK bağımsız değişken, başvuru aynen', () => {
    const r = kos({ acik: true });
    expect(r.cikis).toBe(0);
    expect(r.isaretler).toEqual(['GIT=git version 0.0.0-sahte', 'OLUMSUZ=reddedildi', 'CEKIM=tamam', 'UC=fedcba9876543210fedcba9876543210fedcba98', 'ATA=evet', 'BETIK=eski']);
    const ortak = ['-c', 'credential.helper=', '-c', 'core.askPass=', '-c'];
    expect(r.cagrilar).toEqual([
      ['--version'],
      [...ortak, `http.https://github.com/.extraheader=AUTHORIZATION: basic ${BOZUK}`, 'ls-remote', '--quiet', 'https://github.com/ornek-sahip/ornek-depo.git', 'refs/heads/main'],
      [...ortak, `http.https://github.com/.extraheader=AUTHORIZATION: basic ${BASLIK}`, 'fetch', '--quiet', 'https://github.com/ornek-sahip/ornek-depo.git', '+refs/heads/main:refs/remotes/origin/main'],
      ['rev-parse', 'refs/remotes/origin/main'],
      ['merge-base', '--is-ancestor', COMMIT, 'refs/remotes/origin/main'],
    ]);
  });

  it('olumsuz denetimin sonucu çıkışı ETKİLEMEZ: bozuk başlık kabul edilse de çıkış 0, işaret «gecti»', () => {
    const r = kos({ acik: true, lsRemote: 0 });
    expect(r.cikis).toBe(0);
    expect(r.isaretler).toContain('OLUMSUZ=gecti');
  });

  it('çekim başarısız: çıkış 1, `CEKIM=hata`; ata denetimine geçilmez', () => {
    const r = kos({ acik: true, fetch: 128 });
    expect(r.cikis).toBe(1);
    expect(r.isaretler).toEqual(['GIT=git version 0.0.0-sahte', 'OLUMSUZ=reddedildi', 'CEKIM=hata']);
    expect(r.cagrilar.some(c => c[0] === 'merge-base')).toBe(false);
  });

  it('ata denetimi başarısız: çıkış 1, `ATA=hayir`', () => {
    const r = kos({ acik: true, ata: 1 });
    expect(r.cikis).toBe(1);
    expect(r.isaretler.slice(-1)).toEqual(['ATA=hayir']);
  });

  it('depo kapalı: olumsuz denetim ATLANIR (ls-remote çağrılmaz); eski betikle çıkış 1, yeni betikle çıkış 0', () => {
    const eski = kos({ acik: false });
    expect(eski.cikis).toBe(1);
    expect(eski.isaretler).toEqual(['GIT=git version 0.0.0-sahte', 'OLUMSUZ=atlandi', 'CEKIM=tamam', 'UC=fedcba9876543210fedcba9876543210fedcba98', 'ATA=evet', 'BETIK=eski']);
    expect(eski.cagrilar.some(c => c.includes('ls-remote'))).toBe(false);
    const yeni = kos({ acik: false, betik: 'yeni' });
    expect(yeni.cikis).toBe(0);
    expect(yeni.isaretler.slice(-1)).toEqual(['BETIK=yeni']);
  });

  it.each([
    [true, 'yeni', 'BETIK=yeni', 0], [true, 'eski', 'BETIK=eski', 0], [true, 'yok', 'BETIK=eski', 0],
    [false, 'yeni', 'BETIK=yeni', 0], [false, 'eski', 'BETIK=eski', 1], [false, 'yok', 'BETIK=eski', 1],
  ] as const)('betik tablosu: depo açık=%s, betik %s → son işaret %s, çıkış %s', (acik, betik, son, cikis) => {
    const r = kos({ acik, betik });
    expect(r.isaretler.slice(-1)).toEqual([son]);
    expect(r.cikis).toBe(cikis);
  });

  const ATA_ANCAPA = "Write-Host 'ON-CEKIM ATA=evet'\n";
  const ataSonrasi = (m: string): string => {
    expect(m).toContain(ATA_ANCAPA);
    return m.replace(ATA_ANCAPA, `${ATA_ANCAPA}Yok-Komut-Xyz\n`);
  };

  it.each([[true], [false]])('ata sonrası beklenmeyen sonlandırıcı hata (depo açık=%s): tuzak `HATA=` yazar, çıkış 1, `BETIK=` yazılmaz', (acik) => {
    const r = kos({ acik, sablon: ataSonrasi });
    expect(r.cikis).toBe(1);
    expect(r.isaretler).toEqual(['GIT=git version 0.0.0-sahte', acik ? 'OLUMSUZ=reddedildi' : 'OLUMSUZ=atlandi', 'CEKIM=tamam', 'UC=fedcba9876543210fedcba9876543210fedcba98', 'ATA=evet', 'HATA=CommandNotFoundException']);
    expect(r.isaretler.some(i => i.startsWith('BETIK='))).toBe(false);
  });

  it('`Write-Host` içindeki alt ifade fırlatırsa: yalnız `HATA=CommandNotFoundException`, çıkış 1', () => {
    const r = kos({ acik: true, sablon: m => { expect(m).toContain('(git --version)'); return m.replace('(git --version)', '(Yok-Komut-Xyz)'); } });
    expect(r.cikis).toBe(1);
    expect(r.isaretler).toEqual(['HATA=CommandNotFoundException']);
  });

  it('iç içe blokta (olumsuz denetim kolu) fırlatma: `HATA=`, çıkış 1', () => {
    const kapi = "if ('@@ACIK@@' -eq 'evet') {\n";
    const r = kos({ acik: true, sablon: m => { expect(m).toContain(kapi); return m.replace(kapi, `${kapi}Yok-Komut-Xyz\n`); } });
    expect(r.cikis).toBe(1);
    expect(r.isaretler).toEqual(['GIT=git version 0.0.0-sahte', 'HATA=CommandNotFoundException']);
  });

  it('depo klasörü yok: `DEPO=yok`, çıkış 1; git hiç çağrılmaz', () => {
    const r = kos({ acik: true, depoVar: false });
    expect(r.cikis).toBe(1);
    expect(r.isaretler).toEqual(['DEPO=yok']);
    expect(r.cagrilar).toEqual([]);
  });
});

describe('yayın öncesi denetim: PowerShell yokken dağıtım betiği değişikliği geçmez (metin çiti)', () => {
  const BETIK = readFileSync(join(KOK, 'scripts', 'verify-deploy.sh'), 'utf8');
  const pre = BETIK.slice(BETIK.indexOf('elif [ "$PHASE" = pre ]; then'));
  const psBlogu = pre.indexOf('PS1_FILES=$(');
  const serverDenetimi = pre.indexOf("grep -q '^server\\.ts$'");
  const blokBasi = pre.indexOf('command -v pwsh');
  const blok = pre.slice(pre.lastIndexOf('\n  if printf', blokBasi), pre.indexOf('\n  fi\n', blokBasi + 200) + 6);

  it('blok `pre` dalında: iki desen ve `command -v pwsh` geçer', () => {
    expect(pre.startsWith('elif')).toBe(true);
    expect(blokBasi).toBeGreaterThan(-1);
    expect(blok).toContain("grep -q -e '^\\.github/workflows/ci\\.yml$' -e '^deploy/windows/deploy\\.ps1$'");
    expect(blok).toContain('printf \'%s\\n\' "$CHANGED"');
    expect(blok).toContain('command -v pwsh');
    expect(blok).not.toContain('command -v git');
  });

  it('`fail` ve `pass` satırları var; ileti «koşabilir» der, «koştu» demez', () => {
    expect(blok).toMatch(/pass "pwsh var \(PowerShell sınamaları koşabilir\)"/);
    expect(blok).toMatch(/fail "pwsh yok: dağıtım betiği \/ iş akışı değişti ama PowerShell sınamaları bu makinede koşamaz; pwsh kurun ya da değişikliği çekme isteğiyle sınayın"/);
  });

  it('blok `PS1_FILES` bloğundan sonra ve `server.ts` denetiminden önce', () => {
    expect(psBlogu).toBeGreaterThan(-1);
    expect(serverDenetimi).toBeGreaterThan(-1);
    expect(blokBasi).toBeGreaterThan(psBlogu);
    expect(blokBasi).toBeLessThan(serverDenetimi);
    expect(pre.slice(psBlogu, blokBasi)).toContain('ps1 salt-ASCII: degisen .ps1 yok, atlandi');
  });

  it('bloktaki her `if` / `else` / `elif` en az iki boşluk girintili', () => {
    const satirlar = blok.split('\n').filter(s => /^\s*(if|else|elif)\b/.test(s));
    expect(satirlar.length).toBeGreaterThanOrEqual(3);
    for (const s of satirlar) expect(s).toMatch(/^ {2,}\S/);
  });
});
