const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorMarkers() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const press = key => page.keyboard.press(key);
    const memo = page.locator('#memo-input');
    const marks = page.locator('#memo-form .cm-bookmark');
    const source = 'function greet() {\n  return "안녕";\n}\nlast';
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.keyboard.insertText(source);
    await page.selectOption('#editor-language', 'javascript');
    await press('Control+Home');
    await press('Control+F2');
    assert.equal(await marks.count(), 1);
    await page.locator('#memo-form .cm-bookmarks .cm-gutterElement').nth(3).click();
    assert.equal(await marks.count(), 2);
    await press('F2');
    assert.equal(await memo.evaluate(node => node.selectionStart), source.indexOf('last'));
    await press('Shift+F2');
    assert.equal(await memo.evaluate(node => node.selectionStart), 0);
    const arrow = page.locator('#memo-form .cm-foldGutter span:visible').first();
    await arrow.click();
    const placeholder = page.locator('#memo-form .cm-foldPlaceholder');
    await placeholder.waitFor();
    assert.equal(await memo.inputValue(), source);
    await page.click('#new-memo');
    assert.equal(await marks.count(), 0);
    await page.keyboard.insertText('다른 메모');
    await press('Control+Alt+ArrowLeft');
    await placeholder.waitFor();
    assert.equal(await marks.count(), 2);
    await press('Control+Alt+f');
    await placeholder.waitFor({ state: 'hidden' });
    await press('Control+Home');
    await press('Enter');
    await press('Control+Home');
    await press('F2');
    assert.equal(await memo.evaluate(node => node.selectionStart), 1);
    await press('Control+s');
    await page.locator('#edit-form .cm-content:focus').waitFor();
    assert.equal(await page.locator('#edit-form .cm-bookmark').count(), 2);
    await press('Control+Shift+F2');
    assert.equal(await page.locator('#edit-form .cm-bookmark').count(), 0);

    await require('./file-tab.cjs').openTestFile(page);
    await page.keyboard.insertText(source);
    await page.selectOption('#external-language', 'javascript');
    await page.locator('#external-workspace .cm-content').click();
    await press('Control+Home');
    await press('Control+F2');
    await press('Control+Alt+[');
    await page.locator('#external-workspace .cm-foldPlaceholder').waitFor();
    assert.equal(await page.locator('#external-workspace .cm-bookmark').count(), 1);
    await press('Control+Alt+]');
    assert.equal(await page.locator('#external-workspace .cm-foldPlaceholder').count(), 0);
    assert.equal(await page.inputValue('#external-input'), source);
    await page.locator('#external-workspace .cm-bookmarks .cm-gutterElement').nth(1).click();
    await page.locator('#external-workspace .cm-bookmarks .cm-gutterElement').nth(3).click();
    await press('Control+h');
    await page.fill('#external-find-text', 't');
    await page.fill('#external-replace-text', 'tt');
    await page.click('#external-replace-all');
    await press('Escape');
    assert.equal(await page.inputValue('#external-input'), source.replaceAll('t', 'tt'));
    assert.equal(await page.locator('#external-workspace .cm-bookmark').count(), 3);
    await press('Control+Home');
    await press('F2');
    assert.equal(await page.locator('#external-input').evaluate(node => node.selectionStart),
      source.replaceAll('t', 'tt').indexOf('  rett'));
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  code folding, line bookmark navigation, edit remapping and per-tab state');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorMarkers };
