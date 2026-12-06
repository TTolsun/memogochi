'use strict';

// Builds the Windows installer and zip, signing them when a code signing certificate is set up,
// then checks the Authenticode signature of what was built.
//
//   npm run dist:win           signs if a certificate is configured, otherwise builds unsigned
//   npm run dist:win:release   refuses to finish unless every file carries a valid signature
//
// Certificate (one of):
//   MEMOGOCHI_SIGN_SHA1         thumbprint of a certificate in the Windows certificate store.
//                               Cloud HSM certificates (Certum SimplySign, SSL.com eSigner,
//                               DigiCert KeyLocker, ...) appear there once the vendor's tool runs.
//   CSC_LINK, CSC_KEY_PASSWORD  a .pfx file and its password (electron-builder's own variables).
// Optional:
//   MEMOGOCHI_TIMESTAMP_URL     RFC 3161 time stamp server (default: DigiCert). Time stamping keeps
//                               signatures valid after the certificate expires.
// See docs/code-signing.md.

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { build, Platform } = require('electron-builder');

const desktop = path.resolve(__dirname, '..');
const release = process.argv.includes('--release');
const pkg = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
const output = path.resolve(desktop, pkg.build.directories.output);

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

// Reads the Authenticode signature with PowerShell, which uses the same trust store as Windows.
function signatureOf(file) {
  const script = '$s = Get-AuthenticodeSignature -LiteralPath $env:TARGET; [pscustomobject]@{'
    + ' status = [string]$s.Status; signer = $s.SignerCertificate.Subject;'
    + ' thumbprint = $s.SignerCertificate.Thumbprint; timestamped = [bool]$s.TimeStamperCertificate } | ConvertTo-Json -Compress';
  const text = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
    env: { ...process.env, TARGET: file }, encoding: 'utf8'
  });
  return JSON.parse(text);
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Windows 패키지는 Windows에서 빌드해 주세요.');
  const signtoolOptions = signing();
  if (!signtoolOptions) {
    if (release) throw new Error('서명용 인증서가 없습니다. MEMOGOCHI_SIGN_SHA1을 설정해 주세요 (docs/code-signing.md).');
    console.warn('주의: 서명용 인증서가 설정되지 않아 서명 없이 빌드합니다. Windows SmartScreen이 경고를 표시합니다.');
  }
  const config = { ...pkg.build, win: { ...pkg.build.win, ...(signtoolOptions ? { signtoolOptions } : {}) } };
  await build({ projectDir: desktop, targets: Platform.WINDOWS.createTarget(['nsis', 'zip']), config });

  const files = [
    path.join(output, 'win-unpacked', pkg.build.productName + '.exe'),
    path.join(output, `memogochi-${pkg.version}-setup-x64.exe`)
  ];
  let problems = 0;
  for (const file of files) {
    const signature = signatureOf(file);
    const signed = signature.status !== 'NotSigned';
    console.log(`${path.basename(file)}: ${signature.status}${signed ? ` · ${signature.signer} · ${signature.thumbprint}`
      + (signature.timestamped ? ' · 타임스탬프 있음' : ' · 타임스탬프 없음') : ''}`);
    if (signtoolOptions && !signed) problems++;
    if (signtoolOptions?.certificateSha1 && signed && signature.thumbprint !== signtoolOptions.certificateSha1) problems++;
    if (signtoolOptions && signed && !signature.timestamped) problems++;
    if (release && signature.status !== 'Valid') problems++;
  }
  if (problems) throw new Error('서명 확인에 실패했습니다. 위의 결과를 확인해 주세요.');
}

main().catch(error => {
  console.error(error.message || error);
  process.exitCode = 1;
});
