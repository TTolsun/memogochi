const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

// Measure glyphs in the editor itself so the test is independent of installed
// fonts, gutter width, and the layout of the two different toolbars.
async function point(view, row, column) {
  return view.locator('.cm-line').nth(row).evaluate((line, offset) => {
    const text = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode();
    const range = document.createRange();
    range.setStart(text, offset);
    range.collapse(true);
    const rect = range.getBoundingClientRect();
    return [rect.left, rect.top + rect.height / 2];
  }, column);
}

async function exercise(page, external) {
  const field = page.locator(external ? '#external-input' : '#memo-input');
  const view = page.locator(external ? '#external-workspace .cm-content' : '#memo-form .cm-content');
  const press = key => page.keyboard.press(key);
  const cursors = () => field.evaluate(node => Number(node.closest('.code-surface').dataset.cursors));
  const source = 'abcd\nefgh\nijkl';
  await page.selectOption(external ? '#external-language' : '#editor-language', 'javascript');
  await view.focus();
  await page.keyboard.insertText(source);
  await page.mouse.click(...await point(view, 0, 1));
  await page.keyboard.down('Alt');
  await page.mouse.click(...await point(view, 2, 1));
  await page.keyboard.up('Alt');
  assert.equal(await cursors(), 2);
  await press('x');
  assert.equal(await field.inputValue(), 'axbcd\nefgh\nixjkl');
  await press('Control+z');
  assert.equal(await field.inputValue(), source);

  await press('Escape');
  assert.ok(await view.isVisible());
  assert.equal(await cursors(), 1);
  await press('y');
  assert.equal(await field.inputValue(), 'abcd\nefgh\niyjkl');
  await press('Control+z');
  await press('Control+End');

  await page.keyboard.down('Alt');
  await page.mouse.move(...await point(view, 0, 1));
  await page.mouse.down();
  await page.mouse.move(...await point(view, 2, 3), { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Alt');
  assert.equal(await cursors(), 3);
  await press('z');
  assert.equal(await field.inputValue(), 'azd\nezh\nizl');
  await press('Control+z');
  assert.equal(await field.inputValue(), source);

  await press('Control+a');
  await press('Control+Shift+l');
  if (external) await require('./file-tab.cjs').openTestFile(page, 'second.txt');
  else await press('Control+Alt+m');
  assert.equal(await field.inputValue(), '');
  assert.equal(await cursors(), 1);
  await press(external ? 'Control+Shift+Tab' : 'Control+Alt+ArrowLeft');
  assert.equal(await field.inputValue(), source);
  assert.equal(await cursors(), 3);
  if (external) await page.click('#external-tabs [aria-current]');
  assert.equal(await cursors(), 3);
  await press('w');
  assert.equal(await field.inputValue(), 'w\nw\nw');
  await press('Control+z');
  assert.equal(await field.inputValue(), source);

  await press('Control+a');
  await page.keyboard.insertText('if (true) ');
  await page.keyboard.type('(');
  assert.equal(await field.inputValue(), 'if (true) ()');
  await press('Backspace');
  assert.equal(await field.inputValue(), 'if (true) ');
  await page.keyboard.type('{');
  assert.equal(await field.inputValue(), 'if (true) {}');
  await press('Enter');
  await press('x');
  assert.equal(await field.inputValue(), 'if (true) {\n  x\n}');
}

async function checkComposition(page, client) {
  const view = page.locator('#memo-form .cm-content');
  const field = page.locator('#memo-input');
  const press = key => page.keyboard.press(key);
  async function compose(original, expected) {
    for (const text of ['ㅎ', '하', '한']) {
      await client.send('Input.imeSetComposition', { text, selectionStart: 1, selectionEnd: 1 });
    }
    await client.send('Input.insertText', { text: '한' });
    assert.equal(await field.inputValue(), expected);
    await press('Control+z');
    assert.equal(await field.inputValue(), original);
  }
  await page.keyboard.insertText('abcdefghijklm');
  await page.mouse.click(...await point(view, 0, 2));
  await page.keyboard.down('Alt');
  await page.mouse.click(...await point(view, 0, 9));
  await page.keyboard.up('Alt');
  await compose('abcdefghijklm', 'ab한cdefghi한jklm');
  await press('Control+a');
  await page.keyboard.insertText('a\nb\nc\nd');
  await press('Control+a');
  await press('Control+Shift+l');
  await compose('a\nb\nc\nd', '한\n한\n한\n한');
  await press('Control+a');
  await press('Backspace');
}

async function checkEditorMulti() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await checkComposition(page, await session.context.newCDPSession(page));
    await exercise(page, false);
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Control+Shift+l');
    await page.keyboard.press('Control+s');
    await page.locator('#edit-form .cm-content:focus').waitFor();
    await page.keyboard.press('w');
    assert.equal(await page.inputValue('#edit-input'), 'w\nw\nw');
    await require('./file-tab.cjs').openTestFile(page);
    await exercise(page, true);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  multiple cursors, rectangular editing, split selection, tab restore, brackets and indentation in memos and files');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorMulti };
