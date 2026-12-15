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
      await seed('memo.md', '# memo');
      await seed('binary.bin', new Uint8Array([0, 255, 3]));
      window.readSource = async () => (await source.getFile()).text();
      window.showOpenFilePicker = () => { throw new Error('Unexpected picker'); };
    });
    await selectFolder(page, 'test-project');
    await openSection(page, 'folder-files');
    const preview = async name => {
      await page.locator('#file-list').getByText('src/' + name, { exact: true }).click();
      await page.locator('#file-download[href]').waitFor();
    };
    const edit = page.locator('#edit-folder-file');
    const memo = page.locator('#open-file-memo');
    await preview('memo.md');
    assert.ok(await memo.isVisible());
    assert.ok(await edit.isHidden());
    await page.click('#file-close');
    await preview('binary.bin');
    assert.ok(await memo.isHidden());
    assert.ok(await edit.isHidden());
    await page.click('#file-close');
    await preview('test.js');
    assert.ok(await memo.isHidden());
    await edit.click();
    await page.locator('#external-workspace .cm-content:focus').waitFor();
    assert.equal(await page.inputValue('#external-input'), 'const a = 1;\n');
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('// 수정');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(async () => await readSource() === 'const a = 1;\r\n// 수정');
    await page.click('#memo-tabs > [data-token] button:first-child');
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
    await preview('memo.md');
    assert.ok(await memo.isHidden());
    await edit.click();
    await page.locator('#external-workspace .cm-content:focus').waitFor();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' updated');
    await page.click('#external-save');
    await page.locator('#external-tabs [data-dirty]').waitFor({ state: 'detached' });
    assert.equal(await page.evaluate(async () => {
      const { folderConnection } = await import('./vault.js');
      const folder = await folderConnection().directory.getDirectoryHandle('src');
      return (await (await folder.getFileHandle('memo.md')).getFile()).text();
    }), '# memo updated');
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  folder source files open and save directly, preserving memo and binary routes');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkFolderEdit };
