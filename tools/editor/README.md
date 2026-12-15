# 편집 엔진 번들

Chrome 확장판과 데스크톱 앱은 저장소에 포함된 [editor-engine.mjs](../../extension/vendor/editor-engine.mjs)를 오프라인으로 불러옵니다. 일반 실행이나 앱 패키징을 위해 이 폴더의 의존성을 설치할 필요는 없습니다.

번들을 변경할 때는 Node.js 24에서 이 폴더로 이동해 아래 명령을 실행하세요.

```powershell
npm ci --ignore-scripts
npm run build
npm test
```

`engine.js`에서 CodeMirror 상태 관리와 실행 취소, Lezer 기반 언어별 구문 분석과 강조 기능을 내보냅니다. EditorView의 줄 번호와 화면 렌더링도 이 번들에 포함됩니다. 기존 확장 프로그램의 보안 정책에 맞춰 style-mod가 CSSStyleSheet로 스타일을 적용합니다. `build.cjs`는 esbuild가 읽은 각 패키지의 버전과 MIT 라이선스 전문을 번들 앞부분에 포함합니다. 버전과 무결성 해시는 `package-lock.json`에 고정합니다.

`npm test`는 다시 빌드한 결과가 저장소의 파일과 완전히 일치하는지 비교하고, 언어 전환과 토큰 강조, 한글과 이모지가 포함된 문서의 실행 취소 및 재실행을 확인합니다.
