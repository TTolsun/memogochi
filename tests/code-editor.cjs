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
    await page.locator('#memo-input:focus').waitFor();
    const client = await session.context.newCDPSession(page);
    for (const text of ['ㅎ', '하', '한']) {
      await client.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
    }
    await client.send('Input.insertText', { text: '한' });
    assert.equal(await memo.inputValue(), '한');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), '');
    await memo.press('Control+y');
    assert.equal(await memo.inputValue(), '한');

    const source = 'const title = "메모 🌱";\n// 기록\nconsole.log(title);\n';
    await memo.fill(source);
    await page.selectOption('#editor-language', 'javascript');
    const paint = page.locator('#memo-form .code-paint');
    await paint.locator('.tok-keyword').waitFor();
    assert.equal(await paint.locator('.tok-keyword').innerText(), 'const');
    assert.equal(await paint.locator('.tok-comment').innerText(), '// 기록');
    assert.equal(await paint.locator('.tok-string').innerText(), '"메모 🌱"');
    assert.deepEqual(await page.locator('#memo-form .code-gutter > div').allTextContents(), ['1', '2', '3', '4']);
    assert.equal(await memo.inputValue(), source);
    await memo.press('Control+End');
    await memo.press('Control+d');
    await memo.press('Control+Alt+m');
    await memo.fill('# 둘째 문서');
    await paint.locator('.tok-heading').first().waitFor();
    await memo.press('Control+Alt+ArrowLeft');
    assert.equal(await page.inputValue('#editor-language'), 'javascript');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), source);
    await memo.press('Control+Shift+z');
    assert.equal(await memo.inputValue(), source + '\n');
    await memo.press('Control+s');
    const edit = page.locator('#edit-input:focus');
    await edit.waitFor();
    await edit.press('Control+z');
    assert.equal(await edit.inputValue(), source);
    await edit.press('Control+Alt+ArrowRight');
    assert.equal(await memo.inputValue(), '# 둘째 문서');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), '');
    await page.selectOption('#editor-language', 'javascript');
    await page.locator('#memo-input:focus').waitFor();
    await memo.evaluate(node => {
      node.value = 'const value = 1;\n'.repeat(3000) + 'return value;';
      node.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await memo.press('Control+g');
    await page.fill('#line-number', '3001');
    await page.press('#line-number', 'Enter');
    await page.locator('#memo-form .code-gutter').getByText('3001', { exact: true }).waitFor();
    await paint.locator('.tok-keyword').filter({ hasText: 'return' }).waitFor();
    assert.ok(await page.locator('#memo-form .code-gutter > div').count() < 100);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  CodeMirror syntax, logical lines, IME, per-tab undo/redo across first save');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkCodeEditor };
