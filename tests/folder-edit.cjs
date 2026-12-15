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
    await page.locator('#external-dialog .cm-content:focus').waitFor();
    assert.equal(await page.inputValue('#external-input'), 'const a = 1;\n');
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('// 수정');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(async () => await readSource() === 'const a = 1;\r\n// 수정');
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  folder source files open and save directly, preserving memo and binary routes');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkFolderEdit };
