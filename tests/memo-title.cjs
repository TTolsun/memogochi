const assert = require('node:assert/strict');
const { selectFolder } = require('./browser.cjs');

const flowchart = 'graph TD\n  A[아이디어] --> B[메모]\n  B --> C[정리]';

// One title rule serves new file names, the memo list and memo links (#71, #72), and task list
// items render as read-only checkboxes (#74).
async function checkMemoTitle(session) {
  const folder = '제목 규칙';
  const page = await session.context.newPage();
  try {
    await page.goto(session.home + '?date=2031-05-12#journal');
    await page.locator('#memo-input').waitFor();
    await page.evaluate(async ({ folder, files }) => {
      const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, { create: true });
      for (const [name, text] of Object.entries(files)) {
        const writer = await (await directory.getFileHandle(name, { create: true })).createWritable();
        await writer.write(text);
        await writer.close();
      }
    }, { folder, files: {
      '흐름 정리.mmd': flowchart,
      '로그인.puml': '@startuml\ntitle 로그인 흐름\nA -> B : 요청\n@enduml',
      // Named by an earlier version, which kept the heading marker in the file name.
      '# 예전 메모-0a1b2c3d.md': '# 예전 메모\n본문'
    } });
    await selectFolder(page, folder);

    const rules = await page.evaluate(async flowchart => {
      const { documentStem, memoName } = await import('./memo-title.js');
      const { namedAfterText } = await import('./documents.js');
      return {
        stems: [
          ['# 장보기\n- 우유'], ['#장보기'], ['- [ ] 계란'], ['> 인용 **굵게**'], ['1. 첫째'],
          ['`npm` 설치 [지도](https://example.invalid)'], ['@startuml\ntitle 로그인 흐름\nA -> B\n@enduml', 'plantuml'],
          ['graph TD\n  A --> B', 'mermaid'], ['# 원문 그대로', 'text'], ['']
        ].map(([text, format]) => documentStem(text, format)),
        named: [
          { text: '# 장보기', documentPath: '# 장보기-0a1b2c3d.md' },
          { text: '# 장보기', documentPath: '장보기-0a1b2c3d.md' },
          { text: '@startuml\ntitle 로그인\n@enduml', documentFormat: 'plantuml', documentPath: '다이어그램-0a1b2c3d.puml' },
          { text: '@startuml\ntitle 로그인\n@enduml', documentFormat: 'plantuml', documentPath: '로그인-0a1b2c3d.puml' },
          { text: '# 장보기', documentPath: '장보기 목록-0a1b2c3d.md' }
        ].map(namedAfterText),
        names: [{ text: '- [x] 끝난 일' }, { text: '# 제목\n본문' }, { text: '', documentPath: '폴더/빈 파일.md' },
          { text: flowchart, documentPath: '그림/흐름.mmd' }].map(memoName)
      };
    }, flowchart);
    assert.deepEqual(rules.stems, ['장보기', '장보기', '계란', '인용 굵게', '첫째', 'npm 설치 지도', '로그인 흐름',
      '다이어그램', '# 원문 그대로', '메모']);
    assert.deepEqual(rules.named, [true, true, true, true, false], 'names from earlier versions still count as titles');
    assert.deepEqual(rules.names, ['끝난 일', '제목', '빈 파일', '흐름']);

    await page.locator('#memo-input').fill('# 장보기\n- 우유\n- [ ] 계란\n- [x] 두부');
    await page.locator('#memo-save').click();
    const preview = page.locator('#detail-preview');
    await preview.getByRole('heading', { name: '장보기', level: 1 }).waitFor();
    assert.match(await page.locator('#detail-path').innerText(), /^장보기-[0-9a-f]{8}\.md$/);
    assert.deepEqual(await preview.locator('li').allTextContents(), ['우유', '계란', '두부']);
    assert.deepEqual(await preview.locator('input[type=checkbox]').evaluateAll(boxes =>
      boxes.map(box => [box.checked, box.disabled, box.closest('li').classList.contains('markdown-task-item')])),
    [[false, true, true], [true, true, true]]);
    console.log('PASS  heading memos get clean file names and task items render as read-only checkboxes');

    const row = path => page.locator(`#archive-list button[data-path=${JSON.stringify(path)}]`);
    await row('흐름 정리.mmd').waitFor();
    assert.equal(await row('흐름 정리.mmd').locator('.archive-text').innerText(), '흐름 정리');
    assert.equal(await row('흐름 정리.mmd').locator('.archive-path').count(), 0, 'a title taken from the file name is not repeated');
    assert.equal(await row('로그인.puml').locator('.archive-text').innerText(), '로그인 흐름');
    assert.equal(await row('로그인.puml').locator('.archive-path').count(), 1);
    assert.equal(await row('# 예전 메모-0a1b2c3d.md').locator('.archive-text').innerText(), '예전 메모');
    assert.equal(await row('# 예전 메모-0a1b2c3d.md').locator('.archive-path').count(), 0);
    console.log('PASS  diagram memos list by title or file name, and earlier generated names stay hidden');
  } finally {
    await page.close();
  }
}

module.exports = { checkMemoTitle };
