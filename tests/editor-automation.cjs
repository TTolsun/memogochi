const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function exercise(page, external) {
  const menu = page.locator((external ? '#external-tools' : '#desk-tools') + ' .editor-automation');
  const input = page.locator(external ? '#external-input' : '#memo-input');
  const run = value => menu.selectOption(value);
  const key = value => page.keyboard.press(value);
  const value = async expected => assert.equal(await input.inputValue(), expected);
  const body = 'x10 \nx2\t\nx10\n';
  await page.keyboard.insertText(body);
  await run('record');
  await run('trim');
  await run('unique');
  await run('ascend');
  await run('stop');
  await value('x2\nx10\n');

  await key('Control+a');
  await page.keyboard.insertText('keep\nb  \nb\na\nend');
  await key('Control+Home');
  await key('ArrowDown');
  for (let i = 0; i < 3; i++) await key('Shift+ArrowDown');
  await run('play');
  await value('keep\na\nb\nend');
  await key('Control+z');
  await value('keep\nb  \nb\na\nend');
  await key('Control+y');
  await run('descend');
  await value('keep\nb\na\nend');

  await key('Control+Home');
  await run('record');
  await page.keyboard.insertText('한');
  await key('!');
  await run('stop');
  await key('Control+End');
  await run('play');
  await value('한!keep\nb\na\nend한!');
  await key('Control+z');
  await value('한!keep\nb\na\nend');

  // A failed deletion must also roll back earlier edits in this replay.
  await key('Control+Home');
  await run('record');
  await key('x');
  await key('Delete');
  await run('stop');
  await value('x!keep\nb\na\nend');
  await key('Control+End');
  let rejected = false;
  page.once('dialog', async dialog => {
    rejected = dialog.message().includes('매크로');
    await dialog.dismiss();
  });
  await run('play');
  assert.ok(rejected);
  await value('x!keep\nb\na\nend');
  await run('clear');
  assert.ok(await menu.locator('[value=play]').isDisabled());
}

async function checkEditorAutomation() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await exercise(page, false);
    await require('./file-tab.cjs').openTestFile(page);
    await page.locator('#external-workspace .cm-content:focus').waitFor();
    await exercise(page, true);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  scoped sort, dedupe, trim and atomic macro replay on memos and external files');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorAutomation };
