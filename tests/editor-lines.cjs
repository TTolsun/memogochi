const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkEditorLines() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const memo = page.locator('#memo-input');
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    const select = (start, end = start) => memo.evaluate((input, [a, b]) =>
      input.setSelectionRange(a, b, 'backward'), [start, end]);
    const range = () => memo.evaluate(input => [input.selectionStart, input.selectionEnd]);

    const original = '가\n나\n다\n라';
    await memo.fill(original);
    await select(2, 6);
    await memo.press('Control+d');
    assert.equal(await memo.inputValue(), '가\n나\n다\n나\n다\n라');
    assert.deepEqual(await range(), [6, 10]);
    assert.equal(await memo.evaluate(input => input.selectionDirection), 'backward');
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), original);

    await select(2, 6);
    await memo.press('Alt+ArrowDown');
    assert.equal(await memo.inputValue(), '가\n라\n나\n다');
    assert.deepEqual(await range(), [4, 7]);
    await memo.press('Alt+ArrowDown');
    assert.equal(await memo.inputValue(), '가\n라\n나\n다');
    await memo.press('Alt+ArrowUp');
    assert.equal(await memo.inputValue(), original);
    await memo.press('Control+z');
    assert.equal(await memo.inputValue(), '가\n라\n나\n다');

    await memo.fill('가\n\n나');
    await select(0, 3);
    await memo.press('Alt+ArrowDown');
    assert.equal(await memo.inputValue(), '나\n가\n');
    await memo.press('Alt+ArrowUp');
    assert.equal(await memo.inputValue(), '가\n\n나');
    assert.deepEqual(await range(), [0, 3]);

    await memo.fill('가\n나\n');
    await select(2, 4);
    await memo.press('Alt+ArrowUp');
    assert.equal(await memo.inputValue(), '나\n가\n');

    await memo.fill('한글🌱\n');
    await select(5);
    await memo.press('Alt+ArrowUp');
    assert.equal(await memo.inputValue(), '\n한글🌱');
    assert.deepEqual(await range(), [0, 0]);
    await memo.press('Control+d');
    assert.equal(await memo.inputValue(), '\n\n한글🌱');
    assert.deepEqual(await range(), [1, 1]);
    await memo.dispatchEvent('keydown', { key: 'd', ctrlKey: true, isComposing: true });
    assert.equal(await memo.inputValue(), '\n\n한글🌱');

    await memo.fill('저장');
    await memo.press('Control+s');
    const edit = page.locator('#edit-input');
    await page.locator('.code-surface:has(#edit-input) .cm-content:focus').waitFor();
    await page.keyboard.press('Control+d');
    assert.equal(await edit.inputValue(), '저장\n저장');
    assert.equal(await page.innerText('#save-state'), '수정 중');
    await page.keyboard.press('Control+z');
    assert.equal(await edit.inputValue(), '저장');
    console.log('PASS  editor duplicates and moves lines, preserving selection, Korean input and undo');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkEditorLines };
