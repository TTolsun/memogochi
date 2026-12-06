# Windows 코드 서명

메모고치 Windows 설치 파일은 OV 코드 서명 인증서로 서명할 수 있습니다. 서명하면 설치 창에 게시자 이름이 표시되고, 서명한 뒤 파일이 바뀌면 Windows가 그 변조를 알아챕니다. 인증서가 설정되어 있지 않으면 빌드는 지금처럼 서명 없이 진행됩니다.

서명만으로 SmartScreen 경고가 바로 사라지지는 않습니다. 같은 인증서로 서명한 파일이 여러 번 내려받아져 평판이 쌓이면 경고가 줄어듭니다.

## 1. 인증서 준비

1. 인증 기관(CA)에서 **OV 코드 서명 인증서**를 구매합니다. 개인 개발자도 발급받을 수 있습니다. 2023년 6월부터 개인 키는 하드웨어나 클라우드 HSM에만 둘 수 있으므로, 클라우드 서명 상품을 고르면 USB 토큰이 필요 없습니다.
   - 예: Certum *Standard Code Signing in the Cloud* (SimplySign), SSL.com eSigner, DigiCert KeyLocker
   - 2026년 2월 27일부터 코드 서명 인증서의 최대 유효 기간은 459일입니다.
2. CA의 신원 확인 절차를 마칩니다. 신분증 확인이 필요하고, 며칠이 걸릴 수 있습니다.
3. CA가 제공하는 도구를 설치하고 로그인합니다(Certum은 SimplySign Desktop). 로그인한 동안에는 인증서가 Windows 인증서 저장소에 나타납니다.
4. PowerShell에서 인증서 지문(Thumbprint)을 확인합니다.

```powershell
Get-ChildItem Cert:\CurrentUser\My -CodeSigningCert | Format-List Subject, Thumbprint, NotAfter
```

## 2. 서명하며 빌드

인증서 지문을 환경 변수로 지정하고 빌드합니다. 지문은 비밀 값이 아니지만, 저장소 파일에는 적지 않습니다.

```powershell
$env:MEMOGOCHI_SIGN_SHA1 = '<40자리 인증서 지문>'
cd desktop
npm run dist:win:release
```

`dist:win:release`는 다음을 모두 확인하고, 하나라도 맞지 않으면 실패합니다.

- `win-unpacked`의 모든 `.exe`, 설치 파일, 설치 파일 안에 든 `.exe`(앱과 `elevate.exe`)가 서명되어 있는지
- 서명한 인증서의 지문이 `MEMOGOCHI_SIGN_SHA1`과 같은지
- 타임스탬프가 붙었는지. 타임스탬프가 있으면 인증서가 만료된 뒤에도 서명이 유효합니다.
- Windows가 서명을 `Valid`로 판정하는지

서명 없이 빌드할 때는 `npm run dist:win`을 쓰세요. 인증서가 설정되어 있으면 서명하고, 없으면 경고를 출력한 뒤 서명 없이 빌드합니다. 인증서가 설정되어 있으면 `dist:win`도 서명 상태가 `Valid`가 아닌 파일을 거절합니다. 다만 시험용 자체 서명 인증서에서 나오는 `UnknownError`(신뢰할 수 없는 루트)는 허용합니다.

빌드는 실행마다 별도의 임시 폴더에서 진행합니다. 모든 확인을 통과한 결과물만 `dist/desktop`으로 옮기고, 확인에 실패하면 임시 폴더째 지웁니다. 그래서 실패한 빌드의 파일이 `dist/desktop`에 남지 않고, 이전에 확인을 통과한 결과물이 그대로 유지됩니다. 두 빌드가 동시에 실행되면 나중에 시작한 쪽이 멈춥니다(`dist/desktop/.dist-win.lock`).

제거 프로그램도 electron-builder가 빌드 중에 서명하지만, 설치 파일에 포함된 뒤에는 따로 꺼낼 수 없어서 빌드 후 확인 대상에서는 빠집니다.

## 3. 선택 설정

| 환경 변수 | 용도 |
|---|---|
| `MEMOGOCHI_TIMESTAMP_URL` | RFC 3161 타임스탬프 서버. 기본값은 `http://timestamp.digicert.com`입니다. CA가 권장하는 서버가 있으면 그 주소를 쓰세요(Certum: `http://time.certum.pl`). |
| `CSC_LINK`, `CSC_KEY_PASSWORD` | `.pfx` 파일과 비밀번호로 서명합니다. 새 인증서는 대개 `.pfx`로 내보낼 수 없으므로 시험용으로만 쓰세요. `MEMOGOCHI_SIGN_SHA1`과 함께 지정할 수 없습니다. |

## 4. 릴리즈 확인

GitHub 릴리즈에 올리기 전에 설치 파일의 서명을 직접 확인할 수 있습니다.

```powershell
Get-AuthenticodeSignature .\dist\desktop\memogochi-*-setup-x64.exe | Format-List Status, SignerCertificate, TimeStamperCertificate
```

`Status`가 `Valid`이고, `SignerCertificate`에 본인 이름이 표시되면 됩니다.

Linux 패키지(AppImage, deb)는 이 서명 대상이 아닙니다. Linux 사용자는 릴리즈 본문에 적힌 SHA-256 값으로 파일을 확인합니다.
