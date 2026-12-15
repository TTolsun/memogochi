const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkFolderSearch() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    await page.evaluate(async () => {
      const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle('project', { create: true });
      const sub = await folder.getDirectoryHandle('sub', { create: true });
      window.seed = async (name, value, dir = folder) => {
        const file = await dir.getFileHandle(name, { create: true });
        const writer = await file.createWritable();
        await writer.write(value);
        await writer.close();
        return file;
      };
      const file = await seed('already-open.txt', 'find');
      await seed('conflict.md', 'find');
      await seed('unchanged.txt', 'FIND');
      await seed('large.txt', 'a'.repeat(4 * 1024 * 1024) + 'find');
      await seed('binary.txt', 'find\0');
      await seed('jjokmun-vault.json', 'find');
      await seed('renamed.json', JSON.stringify({ format: 2, mode: 'plain', epoch: 0, revision: 1, note: 'find' }));
      const nested = await seed('source.js', '\uFEFFhello\r\nfind find\r\n', sub);
      window.readNested = async () => Array.from(new Uint8Array(await (await nested.getFile()).arrayBuffer()));
      window.readProject = async name => (await (await folder.getFileHandle(name)).getFile()).text();
      window.showOpenFilePicker = async () => [file];
      window.showDirectoryPicker = async () => folder;
    });
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.keyboard.press('Control+o');
    await page.locator('#external-tabs [aria-current]').waitFor();
    await page.click('#folder-launch');
    await page.click('#folder-choose');
    await page.fill('#folder-query', 'find');
    await page.fill('#folder-replacement', '$&한');
    await page.click('#folder-find');
    await page.waitForFunction(() => !document.querySelector('#folder-find').disabled);
    assert.equal(await page.locator('#folder-results label').count(), 3);
    assert.equal(await page.locator('#folder-results input:disabled').count(), 1);
    assert.match(await page.innerText('#folder-results'), /sub\/source.js · L2 × 2/);
    assert.equal(await page.locator('#folder-apply').isDisabled(), true);
    await page.click('#folder-all');
    await page.evaluate(() => seed('conflict.md', 'other').then(() => {}));
    page.once('dialog', prompt => prompt.dismiss());
    await page.click('#folder-apply');
    assert.deepEqual(await page.evaluate(() => readNested()), [...Buffer.from('\uFEFFhello\r\nfind find\r\n')]);
    page.once('dialog', prompt => prompt.accept());
    await page.click('#folder-apply');
    await page.waitForFunction(() => document.querySelector('#folder-summary').textContent.includes('1 / 2'));
    assert.deepEqual(await page.evaluate(() => readNested()), [...Buffer.from('\uFEFFhello\r\n$&한 $&한\r\n')]);
    assert.equal(await page.evaluate(() => readProject('conflict.md')), 'other');
    assert.equal(await page.evaluate(() => readProject('already-open.txt')), 'find');
    await page.click('#folder-close');
    await page.evaluate(() => seed('already-open.txt', 'other').then(() => {}));
    await page.waitForFunction(() => document.querySelector('#external-status').textContent.includes('원본이 바뀌'));
    assert.equal(await page.inputValue('#edit-input'), 'find');
    await page.click('#folder-launch');
    await page.click('#folder-choose');
    await page.check('#folder-large');
    await page.fill('#folder-query', 'find');
    await page.fill('#folder-replacement', 'done');
    await page.click('#folder-find');
    const row = page.locator('#folder-results > div').filter({ hasText: 'large.txt' });
    await row.locator('input').check();
    page.once('dialog', prompt => prompt.accept());
    await page.click('#folder-apply');
    await row.getByText('저장됨').waitFor();
    await row.locator('button').click();
    await page.waitForFunction(() => document.querySelector('#edit-input').value.endsWith('done'));
    assert.equal(await page.locator('#external-tabs > div').count(), 2);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  folder preview, conflicts, vault exclusions, literal replacements, BOM, CRLF and external change detection');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkFolderSearch };
