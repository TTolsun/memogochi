const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkExternalEditor() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    const memo = page.locator('#memo-input');
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    await memo.fill('원래 초안');
    await memo.evaluate(node => node.setSelectionRange(1, 3));
    // Use siblings of the vault, so the folder scanner cannot import either file.
    await page.evaluate(async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('external', { create: true });
      const files = [];
      for (const [name, text] of [['example.js', 'const a = 1;\r\n'], ['values.json', '{"a":1}']]) {
        const handle = await folder.getFileHandle(name, { create: true });
        const writer = await handle.createWritable();
        await writer.write(text);
        await writer.close();
        files.push(handle);
      }
      window.showOpenFilePicker = async options => options.id === 'external-editor' ? files : [];
    });
    const field = page.locator('#external-input');
    const tabs = page.locator('#external-tabs > div');
    const read = () => page.evaluate(async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('external');
      return (await (await folder.getFileHandle('example.js')).getFile()).text();
    });
    await memo.press('Control+o');
    await field.waitFor();
    assert.equal(await tabs.count(), 2);
    assert.equal(await page.locator('#memo-tabs [aria-current]').count(), 1);
    assert.equal(await page.locator('#open-external, #external-create, dialog[open]').count(), 0);
    await page.keyboard.press('Control+Alt+ArrowLeft');
    assert.equal(await memo.inputValue(), '원래 초안');
    assert.equal(await page.isVisible('#desk-body'), true);
    await page.keyboard.press('Control+Alt+ArrowRight');
    assert.equal(await field.inputValue(), 'const a = 1;\n');
    await page.locator('#external-workspace .cm-content .tok-keyword').waitFor();
    await page.locator('#external-workspace .cm-lineNumbers > .cm-gutterElement:not([style*="visibility: hidden"])').first().waitFor();
    assert.match(await page.innerText('#external-format'), /UTF-8.*CRLF/);
    await field.press('Control+g');
    await page.fill('#line-number', '2');
    await page.press('#line-number', 'Enter');
    assert.equal(await field.evaluate(node => node.selectionStart), 13);
    await field.fill('const a = 2;\n');
    await field.evaluate(node => node.setSelectionRange(6, 7));
    await tabs.last().locator('button').first().click();
    assert.equal(await field.inputValue(), '{"a":1}');
    await page.keyboard.press('Control+o');
    await page.waitForFunction(() => document.querySelector('#external-input').value === 'const a = 2;\n');
    assert.equal(await tabs.count(), 2);
    assert.deepEqual(await field.evaluate(node => [node.selectionStart, node.selectionEnd]), [6, 7]);
    await field.press('Control+z');
    assert.equal(await field.inputValue(), 'const a = 1;\n');
    await field.press('Control+y');
    assert.equal(await field.inputValue(), 'const a = 2;\n');
    await field.press('Control+h');
    await page.fill('#external-find-text', '2');
    await page.fill('#external-replace-text', '3');
    await page.click('#external-replace-all');
    assert.equal(await field.inputValue(), 'const a = 3;\n');
    await page.keyboard.press('Escape');
    assert.equal(await read(), 'const a = 1;\r\n');
    await page.click('#memo-tabs > [data-token] button:first-child');
    assert.equal(await memo.inputValue(), '원래 초안');
    assert.equal(await page.locator('.archive-entry').count(), 0);
    assert.deepEqual(await memo.evaluate(node => [node.selectionStart, node.selectionEnd]), [1, 3]);
    assert.equal(await page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true }))), true);
    await page.click('#external-tabs > div:first-child button:first-child');
    assert.equal(await field.inputValue(), 'const a = 3;\n');
    await field.press('Control+s');
    await page.waitForFunction(() => !document.querySelector('#external-tabs [data-dirty]'));
    assert.equal(await read(), 'const a = 3;\r\n');
    await field.fill('수정 중');
    await tabs.first().locator('button').last().click();
    await page.click('#external-cancel');
    assert.equal(await field.inputValue(), '수정 중');
    await tabs.first().locator('button').last().click();
    await page.click('#external-discard');
    await page.waitForFunction(() => document.querySelectorAll('#external-tabs > div').length === 1);
    assert.equal(await read(), 'const a = 3;\r\n');
    assert.equal(await field.inputValue(), '{"a":1}');
    await tabs.first().locator('button').last().click();
    await page.locator('#external-workspace').waitFor({ state: 'hidden' });
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    assert.equal(await memo.inputValue(), '원래 초안');
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const files = [];
      for (const dir of ['left', 'right']) {
        const folder = await root.getDirectoryHandle(dir, { create: true });
        const handle = await folder.getFileHandle('settings.js', { create: true });
        const writer = await handle.createWritable();
        await writer.write('// ' + dir.repeat(300));
        await writer.close();
        files.push(handle);
      }
      window.showOpenFilePicker = async () => files;
    });
    await page.keyboard.press('Control+o');
    await field.waitFor();
    assert.deepEqual(await page.locator('#external-tabs div button:first-child').allTextContents(),
      ['settings.js', '(2) settings.js']);
    await field.evaluate(node => { node.scrollLeft = 1000; });
    await tabs.last().locator('button').first().click();
    await page.selectOption('#external-language', 'markdown');
    await field.fill('다른 설정');
    await tabs.first().locator('button').first().click();
    assert.equal(await field.evaluate(node => node.scrollLeft), 1000);
    await tabs.last().locator('button').last().click();
    assert.match(await page.innerText('#external-target'), /\(2\) settings\.js/);
    await page.click('#external-discard');
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  independent external tabs, deduplication, find, save, discard and memo isolation');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkExternalEditor };
