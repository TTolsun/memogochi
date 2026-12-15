const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorPosition() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const field = page.locator('#memo-input');
    const number = page.locator('#line-number');
    const position = page.locator('#cursor-position');
    const waitPosition = text => page.waitForFunction(expected =>
      document.querySelector('#cursor-position').textContent === expected, text);
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    const text = '한🌱글\n' + '다음\n'.repeat(255);
    await field.fill(text);
    await field.evaluate(node => node.setSelectionRange(1, 4, 'backward'));
    await waitPosition('1행 2열 · 2자 선택');
    await field.press('Control+g');
    assert.equal(await number.inputValue(), '1');
    await number.fill('258');
    await number.press('Enter');
    assert.ok(await number.isVisible());
    await number.fill('257');
    await number.press('Enter');
    await waitPosition('257행 1열');
    assert.equal(await field.evaluate(node => node.selectionStart), text.length);
    await page.waitForFunction(() => document.querySelector('#memo-input').scrollTop > 0);
    await position.click();
    await number.fill('129');
    await number.press('Enter');
    await waitPosition('129행 1열');
    assert.equal(await field.evaluate(node => node.selectionStart), 5 + 127 * 3);
    const scroll = async (selector, offset) => {
      await page.locator(selector).evaluate((node, y) => node.scrollTo(0, y), offset);
      await checkScroll(selector, offset);
    };
    const checkScroll = async (selector, offset) => {
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      const scroller = page.locator('.code-surface:has(' + selector + ') .cm-scroller');
      assert.equal(await scroller.evaluate(node => node.scrollTop), offset);
    };
    await scroll('#memo-input', 320);
    await field.press('Control+Alt+m');
    await field.fill('새 글\n' + text);
    // Switch before Chromium delivers the queued scroll event.
    await field.evaluate(node => {
      node.scrollTop = 670;
      document.querySelector('.memo-tab button').click();
    });
    await checkScroll('#memo-input', 320);
    await field.press('Control+s');
    await page.locator('.code-surface:has(#edit-input) .cm-content:focus').waitFor();
    await checkScroll('#edit-input', 320);
    await scroll('#edit-input', 510);
    await page.keyboard.press('Control+Alt+ArrowRight');
    await checkScroll('#memo-input', 670);
    await page.keyboard.press('Control+Alt+ArrowLeft');
    await checkScroll('#edit-input', 510);
    await page.click('#show-preview');
    assert.equal(await position.isVisible(), false);
    await page.click('#show-preview');
    await position.click();
    await number.fill('1');
    await number.press('Enter');
    await waitPosition('1행 1열');
    assert.equal(await page.innerText('#save-state'), '저장 완료');
    console.log('PASS  editor position, Unicode selection, line navigation and preview');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorPosition };
