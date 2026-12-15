const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkCodeEditor() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', message => {
      if (/Content Security Policy/i.test(message.text())) errors.push(message.text());
    });
    const memo = page.locator('#memo-input');
    const view = page.locator('#memo-form .cm-content');
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    assert.equal(await view.getAttribute('contenteditable'), 'true');
    const viewport = page.locator('#memo-form .cm-scroller');
    const original = await viewport.boundingBox();
    await page.click('#sidebar-toggle');
    const collapsed = await viewport.boundingBox();
    assert.ok(collapsed.width > original.width);
    assert.ok(await page.isVisible('#desk-tools'));
    await page.click('#focus-mode');
    const focused = await viewport.boundingBox();
    assert.ok(focused.width > collapsed.width && focused.height > collapsed.height);
    assert.equal(await page.isVisible('#desk-tools'), false);
    await page.keyboard.press('Escape');
    assert.deepEqual(await viewport.boundingBox(), collapsed);
    await page.click('#sidebar-toggle');
    assert.deepEqual(await viewport.boundingBox(), original);
    await view.click();
    const client = await session.context.newCDPSession(page);
    for (const text of ['ㅎ', '하', '한']) {
      await client.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
    }
    await client.send('Input.insertText', { text: '한' });
    assert.equal(await memo.inputValue(), '한');
    await page.keyboard.press('Control+z');
    assert.equal(await memo.inputValue(), '');
    await page.keyboard.press('Control+y');
    assert.equal(await memo.inputValue(), '한');

    const source = 'const title = "메모 🌱";\n// 기록\nconsole.log(title);\n';
    await page.keyboard.press('Control+a');
    await page.keyboard.insertText(source);
    await page.selectOption('#editor-language', 'javascript');
    const numbers = page.locator('#memo-form .cm-lineNumbers > .cm-gutterElement:not([style*="visibility: hidden"])');
    await view.locator('.tok-keyword').waitFor();
    assert.equal(await view.locator('.tok-keyword').innerText(), 'const');
    assert.equal(await view.locator('.tok-comment').innerText(), '// 기록');
    assert.equal(await view.locator('.tok-string').innerText(), '"메모 🌱"');
    assert.deepEqual(await numbers.allTextContents(), ['1', '2', '3', '4']);
    assert.equal(await memo.inputValue(), source);
    await memo.press('Control+End');
    await memo.press('Control+d');
    await memo.press('Control+Alt+m');
    await memo.fill('# 둘째 문서');
    await view.locator('.tok-heading').first().waitFor();
    await memo.press('Control+Alt+ArrowLeft');
    assert.equal(await page.inputValue('#editor-language'), 'javascript');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), source);
    await memo.press('Control+Shift+z');
    assert.equal(await memo.inputValue(), source + '\n');
    await memo.press('Control+s');
    const edit = page.locator('#edit-input');
    await page.locator('.code-surface:has(#edit-input) .cm-content:focus').waitFor();
    await page.keyboard.press('Control+z');
    assert.equal(await edit.inputValue(), source);
    await page.keyboard.press('Control+Alt+ArrowRight');
    assert.equal(await memo.inputValue(), '# 둘째 문서');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), '');
    await page.selectOption('#editor-language', 'javascript');
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    const large = 'const value = 1;\n'.repeat(3000) + 'return value;';
    const started = performance.now();
    await view.evaluate((node, text) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      node.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, large);
    await page.keyboard.press('Control+g');
    await page.fill('#line-number', '3001');
    await page.press('#line-number', 'Enter');
    await page.locator('#memo-form .cm-lineNumbers').getByText('3001', { exact: true }).waitFor();
    await view.locator('.tok-keyword').filter({ hasText: 'return' }).waitFor();
    console.log('INFO  3001 lines inserted and end rendered in ' + Math.round(performance.now() - started) + ' ms');
    assert.ok(await numbers.count() < 100);
    assert.ok(await view.locator('.cm-line').count() < 200);
    await page.keyboard.insertText('// 한글 🌱 ');
    const changed = large.replace('return value;', '// 한글 🌱 return value;');
    assert.equal(await memo.inputValue(), changed);
    await page.keyboard.press('Control+s');
    await page.locator('.code-surface:has(#edit-input) .cm-content:focus').waitFor();
    assert.equal(await edit.inputValue(), changed);
    await page.reload();
    await page.locator('.archive-entry').filter({ hasText: 'const value' }).click();
    await page.waitForFunction(expected => document.querySelector('#edit-input').value === expected, changed);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  CodeMirror syntax, logical lines, IME, per-tab undo/redo across first save');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkCodeEditor };
