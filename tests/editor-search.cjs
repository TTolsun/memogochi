const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorSearch() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const memo = page.locator('#memo-input');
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
    await page.fill('#find-text', 'ID:(\\d+)');
    await page.fill('#replace-text', '[$1]');
    await page.click('#find-next');
    assert.equal(await memo.evaluate(selected), 'ID:123');
    await page.click('#replace-all');
    await page.waitForFunction(() => document.querySelector('#memo-input').value === '[123] [4]\nID:56');
    await page.keyboard.press('Escape');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), original);

    await page.click('#new-memo');
    await memo.fill('ID:42');
    await page.click('#open-find');
    await page.fill('#find-text', 'ID:(\\d+)');
    await page.click('#find-tabs');
    await page.locator('#find-results button').nth(3).waitFor();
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
    await page.click('#open-external');
    const field = page.locator('#external-input');
    await field.fill('ID:234');
    await page.locator('#external-tabs').getByText('b.txt').click();
    await page.click('#external-open-find');
    await page.fill('#external-find-text', 'ID:234');
    await page.click('#external-find-tabs');
    await page.locator('#external-find-results button').click();
    assert.equal(await field.evaluate(selected), 'ID:234');
    assert.deepEqual(session.external, []);
    console.log('PASS  regex captures, selection scope, undo and navigation across unsaved memo and file tabs');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorSearch };
