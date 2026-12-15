const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorSearch() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const memo = page.locator('#memo-input');
    const matches = page.locator('#memo-form .cm-content .find-hit');
    const original = 'ID:123 ID:4\nID:56';
    const selected = node => node.value.slice(node.selectionStart, node.selectionEnd);
    await memo.waitFor();
    await memo.fill(original);
    await memo.evaluate(node => node.setSelectionRange(0, 11));
    await page.click('#open-find');
    await page.click('#find-selection');
    await page.click('#find-regex');
    await page.fill('#find-text', '(');
    await page.locator('#find-count').filter({ hasText: '정규식을 확인하세요.' }).waitFor();
    assert.equal(await page.isDisabled('#replace-all'), true);
    assert.equal(await matches.count(), 0);
    await page.fill('#find-text', '^');
    await page.locator('#memo-form .cm-content .find-anchor').waitFor();
    await page.fill('#find-text', 'ID:(\\d+)');
    await page.fill('#replace-text', '[$1]');
    await page.click('#find-next');
    assert.equal(await memo.evaluate(selected), 'ID:123');
    assert.deepEqual(await matches.allTextContents(), ['ID:123', 'ID:4']);
    assert.equal(await page.textContent('#memo-form .find-current'), 'ID:123');
    const colors = await matches.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor));
    assert.notEqual(colors[0], colors[1]);
    await page.click('#replace-all');
    await page.waitForFunction(() => document.querySelector('#memo-input').value === '[123] [4]\nID:56');
    assert.equal(await matches.count(), 0);
    await page.keyboard.press('Escape');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), original);

    await page.click('#new-memo');
    await memo.fill('ID:42');
    await page.click('#open-find');
    await page.fill('#find-text', 'ID:(\\d+)');
    await page.click('#find-tabs');
    await page.locator('#find-results button').nth(3).waitFor();
    assert.equal(await page.locator('#find-results mark').count(), 4);
    assert.equal(await page.innerText('#find-tabs'), '현재 문서로 돌아가기');
    await page.fill('#replace-text', 'item-$1');
    await page.click('#find-tabs');
    await page.locator('#find-next:enabled').waitFor();
    assert.equal(await page.innerText('#find-tabs'), '열린 탭 검색');
    assert.equal(await page.inputValue('#replace-text'), 'item-$1');
    assert.deepEqual(await matches.allTextContents(), ['ID:42']);
    await page.click('#find-tabs');
    await page.locator('#find-results button').filter({ hasText: 'ID:56' }).click();
    assert.equal(await memo.evaluate(selected), 'ID:56');
    assert.equal(await page.locator('#find-results button').count(), 0);

    await page.click('#open-find');
    await page.fill('#find-text', 'ID:42');
    await page.click('#find-tabs');
    await page.locator('#find-results button').waitFor();
    await page.click('.memo-tab:not(:has([aria-current])) button:last-child');
    await page.click('#close-tab-discard');
    await page.locator('#find-results button').waitFor({ state: 'detached' });

    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const handles = [];
      for (const name of ['a.txt', 'b.txt']) {
        const handle = await root.getFileHandle(name, { create: true });
        const writer = await handle.createWritable();
        await writer.write('ID:1');
        await writer.close();
        handles.push(handle);
      }
      window.showOpenFilePicker = async () => handles;
    });
    await page.keyboard.press('Control+o');
    const field = page.locator('#edit-input');
    await field.fill('ID:234');
    await page.locator('#external-tabs').getByText('b.txt').click();
    await page.click('#open-find');
    // The same finder carries options across memo and file tabs.
    assert.equal(await page.getAttribute('#find-regex', 'aria-pressed'), 'true');
    await page.click('#find-regex');
    await page.fill('#find-text', 'ID');
    const externalHits = page.locator('#edit-form .cm-content .find-hit');
    await externalHits.waitFor();
    await page.locator('#edit-form .cm-content').focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' ID');
    assert.deepEqual(await externalHits.allTextContents(), ['ID', 'ID']);
    await page.keyboard.press('Control+z');
    assert.deepEqual(await externalHits.allTextContents(), ['ID']);
    await page.click('#close-find');
    assert.equal(await page.locator('#edit-form .find-hit').count(), 0);
    await page.click('#open-find');
    await page.fill('#find-text', 'ID:234');
    await page.click('#find-tabs');
    await page.locator('#find-results button').waitFor();
    await page.click('#find-tabs');
    assert.equal(await page.textContent('#find-count'), '일치 없음');
    await page.click('#find-tabs');
    await page.locator('#find-results button').click();
    assert.equal(await field.evaluate(selected), 'ID:234');
    // The shared search panel must find and select unsaved text in the other kind of tab.
    await page.click('#open-find');
    await page.fill('#find-text', 'ID:56');
    await page.click('#find-tabs');
    await page.locator('#find-results button').click();
    assert.equal(await memo.evaluate(selected), 'ID:56');
    await page.click('#open-find');
    await page.fill('#find-text', 'ID:234');
    await page.click('#find-tabs');
    await page.locator('#find-results button').click();
    assert.equal(await field.evaluate(selected), 'ID:234');
    await page.evaluate(async () => (await navigator.storage.getDirectory()).removeEntry('a.txt'));
    page.once('dialog', prompt => prompt.accept());
    await page.click('#file-options > summary');
    await page.click('#external-reload');
    await page.locator('#external-error').filter({ hasText: '원본 파일을 찾을 수 없습니다.' }).waitFor();
    assert.equal(await field.inputValue(), 'ID:234');
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  regex captures, selection scope, undo and navigation across unsaved memo and file tabs');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorSearch };
