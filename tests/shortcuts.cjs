const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkShortcuts() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const press = key => page.keyboard.press(key);
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.keyboard.insertText('한글');
    await press('F1');
    await page.locator('#shortcut-query:focus').waitFor();
    await page.fill('#shortcut-query', 'ctrl f2');
    assert.equal(await page.locator('#shortcut-list kbd').innerText(), 'Ctrl+F2');
    await page.fill('#shortcut-query', 'Ctrl+Alt+]');
    assert.equal(await page.locator('#shortcut-list kbd').innerText(), 'Ctrl+Alt+[ / ]');
    await press('F1');
    await page.locator('#memo-form .cm-content:focus').waitFor();
    assert.equal(await page.inputValue('#memo-input'), '한글');
    await page.click('#open-settings');
    await page.click('#open-shortcuts');
    await page.fill('#shortcut-query', '사각형');
    assert.equal(await page.locator('#shortcut-list kbd').count(), 1);
    await press('Escape');
    await page.locator('#settings-dialog[open]').waitFor();
    await page.click('#settings-close');
    await require('./file-tab.cjs').openTestFile(page);
    await press('F1');
    await page.locator('#shortcut-query:focus').waitFor();
    await press('Escape');
    await page.locator('#external-workspace .cm-content:focus').waitFor();
    assert.deepEqual(session.external, []);
    console.log('PASS  shortcut lookup from settings, memo and external editor with focus restoration');
  } finally {
    await session.context.close();
  }
}
module.exports = { checkShortcuts };
