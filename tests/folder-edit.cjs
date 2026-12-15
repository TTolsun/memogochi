const assert = require('node:assert/strict');
const { launch, openSection, selectFolder } = require('./browser.cjs');

async function checkFolderEdit() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const folder = await root.getDirectoryHandle('test-project', { create: true });
      const sub = await folder.getDirectoryHandle('src', { create: true });
      async function seed(name, text) {
        const file = await sub.getFileHandle(name, { create: true });
        const writer = await file.createWritable();
        await writer.write(text);
        await writer.close();
        return file;
      }
      const source = await seed('test.js', 'const a = 1;\r\n');
      const memo = await seed('memo.md', '# memo');
      await seed('binary.bin', new Uint8Array([0, 255, 3]));
      window.readSource = async () => (await source.getFile()).text();
      window.readMemo = async () => (await memo.getFile()).text();
      window.showOpenFilePicker = async () => [memo];
    });
    await selectFolder(page, 'test-project');
    await openSection(page, 'folder-files');
    const row = name => page.locator('#file-list').getByRole('button', { name: 'src/' + name, exact: true });
    const preview = async name => {
      await row(name).click();
      await page.locator('#file-download[href]').waitFor();
      assert.ok(await page.isVisible('#file-open'));
      assert.equal(await page.locator('#open-file-memo, #edit-folder-file').count(), 0);
      await page.click('#file-close');
    };
    await preview('memo.md');
    await preview('test.js');
    await row('binary.bin').dblclick();
    await page.locator('#file-download[href]').waitFor();
    assert.ok(await page.isHidden('#file-open'));
    await page.click('#file-close');

    const memoEditor = page.locator('#edit-form .cm-content:focus');
    const fileEditor = page.locator('#external-tabs [aria-current]');
    await row('memo.md').dblclick();
    await memoEditor.waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.inputValue('#edit-input'), '# memo');
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' draft');
    await row('test.js').dblclick();
    await fileEditor.waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.inputValue('#edit-input'), 'const a = 1;\n');
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('// 수정');
    // Open the same memo through the picker while both tabs have unsaved edits.
    const tabs = page.locator('#memo-tabs .memo-tab');
    const count = await tabs.count();
    await page.keyboard.press('Control+o');
    await page.locator('#memo-tabs > [data-token] [aria-current]').waitFor();
    await memoEditor.waitFor();
    assert.equal(await tabs.count(), count);
    assert.equal(await page.inputValue('#edit-input'), '# memo draft');
    assert.equal(await page.evaluate(() => readMemo()), '# memo');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(async () => await readMemo() === '# memo draft');
    await row('test.js').press('Enter');
    await fileEditor.waitFor();
    assert.equal(await tabs.count(), count);
    assert.equal(await page.inputValue('#edit-input'), 'const a = 1;\n// 수정');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(async () => await readSource() === 'const a = 1;\r\n// 수정');
    await page.keyboard.press('Control+n');
    await page.locator('#memo-form .cm-content:focus').waitFor();
    // A deleted memo's old binding suppresses automatic reimport. The file
    // must still have an independent edit route without reviving that memo.
    await page.evaluate(async () => {
      const { transact } = await import('./vault.js');
      await transact(state => {
        state.memos = state.memos.filter(memo => memo.documentPath !== 'src/memo.md');
      });
    });
    await page.reload();
    await page.locator('#memo-form .cm-content').waitFor();
    await openSection(page, 'folder-files');
    await row('memo.md').dblclick();
    await fileEditor.waitFor();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' updated');
    await page.click('#edit-save');
    await page.locator('#external-tabs [data-dirty]').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(async () => {
      const { folderConnection } = await import('./vault.js');
      const folder = await folderConnection().directory.getDirectoryHandle('src');
      return (await (await folder.getFileHandle('memo.md')).getFile()).text();
    }), '# memo draft updated');
    assert.equal(await page.locator('.archive-entry').count(), 0);
    // A file created by another program may appear in the tree first.
    await page.evaluate(async () => {
      const { folderConnection } = await import('./vault.js');
      const sub = await folderConnection().directory.getDirectoryHandle('src');
      const file = await sub.getFileHandle('late.md', { create: true });
      const writer = await file.createWritable();
      await writer.write('# discovered');
      await writer.close();
    });
    await page.click('#scan-files');
    await row('late.md').dblclick();
    await page.locator('#memo-tabs > [data-token] [aria-current]').waitFor();
    await memoEditor.waitFor();
    assert.equal(await page.inputValue('#edit-input'), '# discovered');
    assert.equal(await page.locator('#external-tabs .memo-tab').count(), 1);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  folder double-click, Enter and picker reuse drafts and save originals without reviving deleted memos');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkFolderEdit };
