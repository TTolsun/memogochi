const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorSplit() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    const click = id => page.click('#external-' + id);
    const press = key => page.keyboard.press(key);
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const handles = [];
      for (const [name, text] of [['a.txt', 'abxdef\nsame\nold'], ['b.txt', 'abydef\nsame\nnew']]) {
        const handle = await root.getFileHandle(name, { create: true });
        const writer = await handle.createWritable();
        await writer.write(text);
        await writer.close();
        handles.push(handle);
      }
      window.showOpenFilePicker = async () => handles;
      window.readSplit = async () => Promise.all(handles.map(async handle => (await handle.getFile()).text()));
    });
    await page.keyboard.press('Control+o');
    await click('split');
    await click('compare');
    const change = page.locator('#external-panes .compare-change');
    await change.first().waitFor();
    assert.deepEqual(await change.allTextContents(), ['x', 'old', 'y', 'new']);
    await click('next');
    assert.match(await page.innerText('#external-difference'), /^2 /);
    await click('previous');
    await click('right-name');
    await press('Control+End');
    await page.keyboard.insertText('!');
    await press('Control+s');
    await page.locator('#external-tabs [data-dirty]').waitFor({ state: 'detached' });
    await click('left-name');
    await press('Control+End');
    await page.keyboard.insertText('?');
    await click('save');
    await page.locator('#external-tabs [data-dirty]').waitFor({ state: 'detached' });
    assert.deepEqual(await page.evaluate(() => window.readSplit()), ['abxdef\nsame\nold?', 'abydef\nsame\nnew!']);
    await click('right-name');
    await press('Control+a');
    await page.keyboard.insertText('abxdef\nsame\nold?');
    await page.locator('#external-difference').filter({ hasText: '동일함' }).waitFor();
    await press('Control+z');
    await change.first().waitFor();
    await page.setViewportSize({ width: 360, height: 680 });
    assert.ok(await page.locator('#external-panes .cm-editor').evaluateAll(nodes =>
      nodes.length === 2 && nodes.every(n => n.clientHeight > 70 && n.getBoundingClientRect().right <= 360)));
    await click('split');
    assert.equal(await page.inputValue('#external-input'), 'abydef\nsame\nnew!');
    assert.equal(await change.count(), 0);
    await click('split');
    await page.locator('#external-tabs > div').first().locator('button').last().click();
    await page.locator('#external-compare-bar').waitFor({ state: 'hidden' });
    assert.equal(await page.inputValue('#external-input'), 'abydef\nsame\nnew!');
    assert.equal(await page.isVisible('#external-split'), false);
    await press('Control+n');
    await page.locator('#memo-input').waitFor();
    await page.click('#external-tabs button:first-child');
    await page.locator('#external-workspace .cm-content:focus').waitFor();
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  editable split, live character and line differences, navigation, independent saves, undo and collapse');
  } finally {
    await session.context.close();
  }
}
module.exports = { checkEditorSplit };
