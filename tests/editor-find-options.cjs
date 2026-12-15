const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorFindOptions() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const input = page.locator('#memo-input');
    const text = 'Log log Log_id Log2\n메모장 메모, 메모_2 (메모) 새메모';
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    await input.fill(text);
    await input.press('Control+h');
    await page.fill('#find-text', 'Log');
    assert.equal(await page.innerText('#find-count'), '4곳');
    await page.getByRole('button', { name: '대소문자 구분' }).click();
    assert.equal(await page.innerText('#find-count'), '3곳');
    await page.getByRole('button', { name: '단어 단위로 찾기' }).click();
    assert.equal(await page.innerText('#find-count'), '1곳');
    await page.fill('#replace-text', '$1');
    await page.click('#replace-all');
    assert.equal(await input.inputValue(), '$1' + text.slice(3));
    await input.press('Control+z');
    assert.equal(await input.inputValue(), text);

    await page.fill('#find-text', '메모');
    assert.equal(await page.innerText('#find-count'), '2곳');
    await page.click('#replace-all');
    assert.equal(await input.inputValue(), 'Log log Log_id Log2\n메모장 $1, 메모_2 ($1) 새메모');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), text);
    console.log('PASS  case-sensitive and whole-word replacement, Korean boundaries and undo');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorFindOptions };
