'use strict';

// Builds the Windows installer and zip, signing them when a code signing certificate is set up,
// then checks the Authenticode signature of every executable that was built.
//
//   npm run dist:win           signs if a certificate is configured, otherwise builds unsigned
//   npm run dist:win:release   refuses to finish unless every executable carries a valid signature
//
// Certificate (one of):
//   MEMOGOCHI_SIGN_SHA1         thumbprint of a certificate in the Windows certificate store.
//                               Cloud HSM certificates (Certum SimplySign, SSL.com eSigner,
//                               DigiCert KeyLocker, ...) appear there once the vendor's tool runs.
//   CSC_LINK, CSC_KEY_PASSWORD  a .pfx file and its password (electron-builder's own variables).
// Optional:
//   MEMOGOCHI_TIMESTAMP_URL     RFC 3161 time stamp server (default: DigiCert). Time stamping keeps
//                               signatures valid after the certificate expires.
//
// Each run builds into its own staging folder and moves the results into dist/desktop only after
// every check passes, so a failed or concurrent run never leaves unchecked files there.
// See docs/code-signing.md.

const { execFileSync } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { Arch, build, Platform } = require('electron-builder');
const { getPath7za } = require('app-builder-lib/out/toolsets/7zip.js');

const desktop = path.resolve(__dirname, '..');
const release = process.argv.includes('--release');
const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const output = path.resolve(desktop, pkg.build.directories.output);
const installerName = `memogochi-${pkg.version}-setup-x64.exe`;
const zipName = `memogochi-${pkg.version}-win-x64.zip`;
// A self-signed test certificate is untrusted (UnknownError); anything else must be Valid.
const ACCEPTED = release ? new Set(['Valid']) : new Set(['Valid', 'UnknownError']);

function signing() {
  const sha1 = process.env.MEMOGOCHI_SIGN_SHA1?.replace(/\s+/g, '').toUpperCase();
  const pfx = process.env.CSC_LINK || process.env.WIN_CSC_LINK;
  if (sha1 && !/^[0-9A-F]{40}$/.test(sha1)) throw new Error('MEMOGOCHI_SIGN_SHA1은 40자리 16진수 인증서 지문이어야 합니다.');
  if (sha1 && pfx) throw new Error('MEMOGOCHI_SIGN_SHA1과 CSC_LINK 중 하나만 지정해 주세요.');
  if (!sha1 && !pfx) return null;
  return {
    ...(sha1 ? { certificateSha1: sha1 } : {}),
    signingHashAlgorithms: ['sha256'],
    rfc3161TimeStampServer: process.env.MEMOGOCHI_TIMESTAMP_URL || 'http://timestamp.digicert.com'
  };
}

// Only one packaging run may use dist/desktop at a time.
function acquireLock() {
  fs.mkdirSync(output, { recursive: true });
  const lock = path.join(output, '.dist-win.lock');
  try { fs.writeFileSync(lock, String(process.pid), { flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    throw new Error('다른 Windows 패키지 빌드가 실행 중입니다. 끝난 뒤 다시 실행해 주세요. 실행 중인 빌드가 없다면 '
      + lock + ' 파일을 지워 주세요.');
  }
  return () => fs.rmSync(lock, { force: true });
}

function executables(directory) {
  return fs.readdirSync(directory, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile() && /\.exe$/i.test(entry.name))
    .map(entry => path.join(entry.parentPath, entry.name));
}

// Reads Authenticode signatures with PowerShell, which uses the same trust store as Windows.
function signaturesOf(files) {
  // PowerShell 7 can pass its own module path to this Windows PowerShell 5.1 child.
  const script = "$ErrorActionPreference = 'Stop'; [Console]::OutputEncoding = [Text.Encoding]::UTF8;"
    + " Import-Module (Join-Path $PSHOME 'Modules/Microsoft.PowerShell.Security/Microsoft.PowerShell.Security.psd1');"
    + ' $env:TARGETS -split "`n" | Where-Object { $_ } | ForEach-Object {'
    + ' $s = Get-AuthenticodeSignature -LiteralPath $_; [pscustomobject]@{ file = $_; status = [string]$s.Status;'
    + ' signer = $s.SignerCertificate.Subject; thumbprint = $s.SignerCertificate.Thumbprint;'
    + ' timestamped = [bool]$s.TimeStamperCertificate } } | ConvertTo-Json -Compress';
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, TARGETS: files.join('\n') }, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024
  });
  // Windows PowerShell 5.1 has no -AsArray; a single result comes back as an object.
  const parsed = JSON.parse(text);
  return Array.isArray(parsed) ? parsed : [parsed];
}

// The installer carries the uninstaller and helpers such as elevate.exe; unpack it to check them.
async function installerContents(installer, scratch) {
  const target = path.join(scratch, 'installer');
  execFileSync(await getPath7za(), ['x', '-y', '-bd', '-o' + target, installer], { stdio: 'ignore' });
  return executables(target);
}

async function updateDesktopShortcut() {
  const ps = ['-NoProfile', '-NonInteractive', '-Command'];
  const desktopPath = execFileSync('powershell.exe', [...ps,
    "[Console]::OutputEncoding = [Text.Encoding]::UTF8; [Environment]::GetFolderPath('DesktopDirectory')"
  ], { encoding: 'utf8' }).trim();
  if (!path.isAbsolute(desktopPath)) throw new Error('Windows 바탕 화면 폴더를 찾을 수 없습니다.');
  const shortcut = path.join(desktopPath, '메모고치 (portable).lnk');
  const tempLink = path.join(desktopPath, `Memogochi-${randomUUID()}.lnk`);
  const root = path.join(os.homedir(), 'Memogochi');
  fs.mkdirSync(root, { recursive: true });
  // A running copy can keep its files locked, even when rebuilding the same version.
  const folder = fs.mkdtempSync(path.join(root, pkg.version + '-'));
  const exe = path.join(folder, 'Memogochi.exe');
  try {
    execFileSync(await getPath7za(), ['x', '-bd', '-o' + folder, path.join(output, zipName)], { stdio: 'ignore' });
    for (const name of ['Memogochi.exe', 'resources/app.asar', 'resources/extension/index.html', 'resources/extension/manifest.json']) {
      if (!fs.statSync(path.join(folder, name), { throwIfNoEntry: false })?.isFile()) {
        throw new Error(`휴대용 ZIP에서 ${name} 파일을 찾을 수 없습니다.`);
      }
    }
    const script = "$ErrorActionPreference = 'Stop'; $link = (New-Object -ComObject WScript.Shell).CreateShortcut($env:MEMOGOCHI_LINK);"
      + ' $link.TargetPath = $env:MEMOGOCHI_EXE; $link.WorkingDirectory = $env:MEMOGOCHI_DIR; $link.Save()';
    execFileSync('powershell.exe', [...ps, script], {
      env: { ...process.env, MEMOGOCHI_LINK: tempLink, MEMOGOCHI_EXE: exe, MEMOGOCHI_DIR: folder }
    });
    fs.renameSync(tempLink, shortcut);
  } catch (error) {
    fs.rmSync(folder, { recursive: true, force: true });
    throw error;
  } finally {
    fs.rmSync(tempLink, { force: true });
  }
  console.log(`바탕 화면 바로 가기: ${shortcut}\n실행 파일: ${exe}`);
}

function check(signatures, signtoolOptions, label) {
  let problems = 0;
  for (const signature of signatures) {
    const signed = signature.status !== 'NotSigned';
    const name = label(signature.file);
    const reasons = [];
    if (signtoolOptions || release) {
      if (!ACCEPTED.has(signature.status)) reasons.push('서명 상태 ' + signature.status);
      if (signtoolOptions?.certificateSha1 && signed && signature.thumbprint !== signtoolOptions.certificateSha1) reasons.push('다른 인증서');
      if (signed && !signature.timestamped) reasons.push('타임스탬프 없음');
    }
    problems += reasons.length;
    console.log(`${reasons.length ? '실패' : '확인'}  ${name}: ${signature.status}`
      + (signed ? ` · ${signature.signer} · ${signature.thumbprint}` : '') + (reasons.length ? ' — ' + reasons.join(', ') : ''));
  }
  return problems;
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Windows 패키지는 Windows에서 빌드해 주세요.');
  const signtoolOptions = signing();
  if (!signtoolOptions) {
    if (release) throw new Error('서명용 인증서가 없습니다. MEMOGOCHI_SIGN_SHA1을 설정해 주세요 (docs/code-signing.md).');
    console.warn('주의: 서명용 인증서가 설정되지 않아 서명 없이 빌드합니다. Windows SmartScreen이 경고를 표시합니다.');
  }
  const unlock = acquireLock();
  const staging = fs.mkdtempSync(path.join(output, '.staging-'));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'memogochi-sign-check-'));
  try {
    const config = {
      directories: { output: staging },
      ...(signtoolOptions ? { win: { signtoolOptions } } : {})
    };
    await build({ projectDir: desktop, targets: Platform.WINDOWS.createTarget(['nsis', 'zip'], Arch.x64), config });

    // An older ZIP of the same version may already exist in the output directory.
    if (!fs.statSync(path.join(staging, zipName), { throwIfNoEntry: false })?.isFile()) {
      throw new Error(`이번 빌드에서 ${zipName} 파일을 만들지 못했습니다.`);
    }
    const installer = path.join(staging, installerName);
    const files = [...executables(path.join(staging, 'win-unpacked')), installer, ...await installerContents(installer, scratch)];
    const label = file => file.startsWith(scratch) ? '설치 파일 안: ' + path.relative(path.join(scratch, 'installer'), file)
      : path.relative(staging, file);
    const problems = check(signaturesOf(files), signtoolOptions, label);
    if (problems) throw new Error('서명 확인에 실패했습니다. 결과물은 dist/desktop에 옮기지 않고 지웠습니다.');

    // Every check passed: replace the published outputs with this run's files.
    for (const name of fs.readdirSync(staging)) {
      if (name === 'builder-debug.yml' || name === 'builder-effective-config.yaml') continue;
      fs.rmSync(path.join(output, name), { recursive: true, force: true });
      fs.renameSync(path.join(staging, name), path.join(output, name));
    }
    console.log('완료: 확인한 결과물을 ' + output + '에 두었습니다.');
    if (!process.argv.includes('--no-local')) await updateDesktopShortcut();
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
    fs.rmSync(scratch, { recursive: true, force: true });
    unlock();
  }
}

main().then(() => process.exit(0), error => {
  console.error(error.message || error);
  // electron-builder can reset process.exitCode on its way out, so exit explicitly.
  process.exit(1);
});
