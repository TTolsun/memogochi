# 메모고치

메모고치는 메모를 쓰고 답장을 남기며 곁의 펫을 돌보는 오프라인 앱입니다. Windows·Linux 앱과 Chrome 확장 프로그램에서 같은 저장 폴더를 열 수 있습니다.

## 설치 및 다운로드

| 환경 | 설치 방법 |
| --- | --- |
| Chrome | [Chrome 웹스토어에서 설치](https://chromewebstore.google.com/detail/kbhcemlnhapaeoomlnmkoigcknnkipjk) |
| Windows x64 | [설치 파일 (.exe)](https://github.com/TTolsun/memogochi/releases/download/v1.16.0/memogochi-1.16.0-setup-x64.exe) · [휴대용 ZIP](https://github.com/TTolsun/memogochi/releases/download/v1.16.0/memogochi-1.16.0-win-x64.zip) |
| Linux x86_64 | [Debian·Ubuntu 패키지 (.deb)](https://github.com/TTolsun/memogochi/releases/download/v1.16.0/memogochi-1.16.0-amd64.deb) · [AppImage](https://github.com/TTolsun/memogochi/releases/download/v1.16.0/memogochi-1.16.0-x86_64.AppImage) |

위 데스크톱 파일은 1.16.0 버전입니다. 이후 버전의 다운로드와 변경 사항은 [GitHub 최신 릴리스](https://github.com/TTolsun/memogochi/releases/latest)에서 확인하세요.

## 시작하기

메모 화면에서 **Ctrl**을 누른 채 마우스 휠을 위로 돌리면 확대되고 아래로 돌리면 축소됩니다. **Ctrl+0**을 누르면 100%로 돌아갑니다.

처음에는 영어로 열립니다. 첫 화면의 **Language** 또는 **Settings → Language**에서 **한국어**를 선택하면 다음에 열 때도 한국어로 표시됩니다.

Chrome 확장판은 처음 열면 바로 메모를 쓸 수 있습니다. 기록은 이 기기의 Chrome 프로필에 저장됩니다. 데스크톱 앱과 같은 메모를 편집하려면 확장판에서 **설정 → 공유 폴더로 옮기기**를 누른 뒤 데스크톱 앱에서 그 폴더를 여세요. 기존에 지정한 저장 폴더나 파일은 업데이트 후에도 다시 열립니다.

작은 정원 기기를 클릭하거나 Enter를 누르면 들어 올려 조작할 수 있습니다. **A**로 메뉴를 고르고 **B**로 실행하며 **C**로 내려놓습니다.

다른 Chrome 탭에서 **Ctrl+Shift+Y**로 빠른 메모를 열고 생각을 적으세요. **Ctrl+Enter**를 누르면 메모가 저장되고 작업하던 탭으로 돌아갑니다. macOS에서는 두 단축키 모두 Ctrl 대신 ⌘를 사용합니다.

알을 데려오면 2분 뒤 불 강아지, 물 고양이, 풀 햄스터 중 하나가 같은 확률로 태어납니다. 부화하고 24시간 뒤 첫 진화를 하고, 그로부터 48시간 뒤 마지막 모습으로 자랍니다. 마지막 모습으로 하루를 보내면 정원에 무덤만 남습니다. 무덤에서 **새 알**을 선택하면 다음 알을 데려옵니다. 앱을 닫은 동안에도 시간은 흐르고, 각 성장기에서 즐긴 공놀이·탐색·쓰다듬기가 다음 모습을 결정합니다. **성장 도감**에는 공통 알과 세 계열의 39가지 모습이 있으며, 만난 계열과 모습을 확인할 수 있습니다.

![세 버튼 정원 기기 옆에서 메모를 쓰고 읽는 메모고치 화면](docs/preview.png)

계열별로 아기와 진화한 모습을 나란히 볼 수 있습니다. [불 강아지](docs/evolution/fire.png) · [물 고양이](docs/evolution/water.png) · [풀 햄스터](docs/evolution/grass.png)

놀이를 좋아하는 펫은 두 번 폴짝 뛰고, 탐색을 좋아하는 펫은 발끝을 세워 양옆을 살핍니다. 쓰다듬기를 좋아하는 펫은 앞발에 볼을 기대고 잠시 머뭅니다. [정원에서 세 동작 비교하기](docs/evolution/preferences.gif)

이전 버전의 예전 정원 펫은 저장 파일이나 백업을 열면 같은 성장 단계와 취향의 풀 햄스터로 이어집니다.

**메모장**에서 새 메모를 쓰고 이전 메모에 답장을 남길 수 있습니다. 최근 메모를 누르면 목록 아래에 본문과 답장이 펼쳐집니다. 넓은 화면에서는 메모장이 오른쪽에 크게 표시됩니다. 좁은 화면에서는 메모장이 먼저 표시되고, 아래에 정원이 이어집니다. **최근 메모**에서는 선택한 폴더와 하위 폴더의 문서를 열고 편집할 수 있습니다. Markdown 문서의 제목과 표를 표시하며 Mermaid와 PlantUML 다이어그램도 기기에서 그립니다. 일반 저장소에서 새로 쓰는 메모는 Markdown 파일로 저장됩니다.

새 탭을 열거나 새로고침하면 마지막으로 연 폴더에 자동으로 연결합니다. Chrome이 권한을 요청하면 **다시 연결**을 눌러 허용하세요.

선택한 문장이나 메모 파일을 메모장의 점선 영역에 놓으면 바로 등록할 수 있습니다. 메모를 쓸 때 `[[`와 제목 일부를 입력하면 다른 메모를 인용할 수 있고, 인용된 메모에서는 **이 메모를 참조한 글**로 돌아갈 수 있습니다.

## 데스크톱 앱 (Windows·Linux)

데스크톱 앱은 `extension` 폴더의 화면을 그대로 쓰고, 저장 폴더는 운영체제의 파일 시스템으로 직접 읽고 씁니다. 처음 고른 폴더는 앱이 기억하므로 다시 실행해도 권한을 다시 묻지 않습니다. 앱은 네트워크에 연결하지 않으며, 메모에 있는 웹 링크를 누르면 기본 브라우저로 엽니다.

- 저장 파일은 임시 파일에 먼저 쓴 뒤 한 번에 교체하므로, 저장 중에 앱이 꺼져도 파일이 반쯤 쓰인 상태로 남지 않습니다.
- 이 창이 파일을 읽은 뒤 다른 프로그램(편집기, 동기화 프로그램, Chrome 확장)이 같은 파일을 바꿨다면 덮어쓰지 않고 저장을 거절합니다. 화면을 새로 고친 뒤 다시 저장하세요.
- **Ctrl+N**은 새 창, **Ctrl+W**는 창 닫기, **Ctrl+R**은 새로고침입니다. 창끼리는 확장 프로그램의 탭처럼 변경 내용을 바로 주고받습니다.

개발 중에 실행하거나 설치 파일을 만들려면 PowerShell에서 다음을 실행하세요.

```powershell
cd desktop
npm install
npm start            # 개발 실행
npm test             # 데스크톱 회귀 테스트 (tests 폴더에서 npm install이 먼저 필요합니다)
npm run dist:win     # dist/desktop에 Windows 설치 파일(NSIS)과 zip 생성 (인증서가 있으면 서명)
npm run dist:win:release   # 서명이 유효해야만 끝나는 배포용 빌드
npm run dist:linux   # Linux에서 실행: AppImage와 deb 생성
```

코드 서명 인증서를 설정하는 방법은 [Windows 코드 서명](docs/code-signing.md)에 있습니다. 서명하지 않은 설치 파일은 Windows SmartScreen 경고가 표시될 수 있습니다. 앱 설정과 기억한 폴더 목록은 `%APPDATA%\memogochi`(Linux는 `~/.config/memogochi`)에 있습니다.

Windows에서 `dist:win` 또는 `dist:win:release` 빌드가 끝나면 바탕 화면의 **메모고치 (portable)** 아이콘을 더블클릭하세요. 빌드할 때마다 배포용 ZIP을 `%USERPROFILE%\Memogochi` 아래의 새 폴더에 풀고 바로 가기를 갱신합니다. 이전 빌드가 열려 있다면 창을 모두 닫은 뒤 실행하세요. 배포 파일만 만들려면 빌드 명령 뒤에 `-- --no-local`을 붙이세요.

## 확장 프로그램 설치와 업데이트

[Chrome 웹스토어에서 메모고치를 설치](https://chromewebstore.google.com/detail/kbhcemlnhapaeoomlnmkoigcknnkipjk)하면 Chrome이 자동으로 업데이트합니다.

소스 코드로 직접 설치하려면 `chrome://extensions`에서 개발자 모드를 켜고 **압축해제된 확장 프로그램 로드**에서 이 저장소의 `extension` 폴더를 선택하세요.

소스 코드를 업데이트한 뒤에는 기존 메모고치 탭을 모두 닫고 `chrome://extensions`에서 사용 중인 확장 카드를 새로고침하세요. 메모고치를 다시 열면 마지막에 사용한 저장 폴더에 자동으로 연결합니다. 폴더를 선택하라는 안내가 표시되면 기존 저장 폴더를 여세요. 예전 버전에서 Chrome 프로필에만 기록을 저장했다면 메모고치 저장 파일이 없는 폴더를 선택해 이전하세요.

기존 암호화 저장소를 일반 폴더로 옮기는 방법과 암호화 백업·복원 절차는 [확장 사용 안내](extension/README.md)에 있습니다.

## 브라우저 회귀 테스트

Node.js 24와 Chrome for Testing을 사용합니다. PowerShell에서 이 저장소를 기준으로 실행하세요.

```powershell
cd tests
npm install
npx playwright-core install chromium
npm test
```

이미 Chrome for Testing이 있다면 브라우저 설치 단계 대신 환경 변수 `MEMO_CHROME_PATH`에 실행 파일 경로를 지정할 수 있습니다. 테스트는 임시 Chrome 프로필에서 펫 돌봄과 메모, 백업, 잠금을 검증합니다. 네트워크 차단은 루프백 서버로 확인합니다.
