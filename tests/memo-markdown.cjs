const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkMemoMarkdown() {
  for (const fileMode of [false, true]) {
    const session = await launch('');
    try {
      const page = await session.tab(null, fileMode ? null : 'plain-folder');
      const errors = [];
      page.on('pageerror', error => errors.push(error.stack));
      const convert = page.locator('#memo-markdown');
      await page.locator('#memo-form .cm-content').waitFor();
      assert.ok(await convert.isHidden());
      if (fileMode) {
        // Local profile memos must not expose an unencrypted conversion route.
        await page.fill('#memo-input', '프로필');
        await page.click('#memo-save');
        await page.locator('#edit-form .cm-content').waitFor();
        assert.ok(await convert.isHidden());
        await page.evaluate(async () => {
          window.root = await navigator.storage.getDirectory();
          window.destination = 'vault.json';
          window.showSaveFilePicker = async () => root.getFileHandle(destination, { create: true });
        });
        await page.click('#open-settings');
        await page.click('#settings-create-vault-file');
        await page.click('#folder-switch-fresh');
        await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
      }
      const id = await page.evaluate(async () => {
        const { transact, folderConnection } = await import('./vault.js');
        const id = crypto.randomUUID();
        const { directory } = folderConnection();
        const vault = await directory.getFileHandle('jjokmun-vault.json');
        window.record = async () => JSON.parse(await (await vault.getFile()).text()).payload;
        await transact(state => {
          const now = Date.now();
          const date = '2025-04-04';
          state.memos.push({ id, text: '원문', createdAt: now, updatedAt: now, createdOn: date,
            replies: [{ id: crypto.randomUUID(), text: '답장', createdOn: date, createdAt: now }] });
        });
        return id;
      });
      await page.click('#refresh-documents');
      await page.locator('#archive-list button').filter({ hasText: '원문' }).first().click();
      await convert.waitFor();
      await page.fill('#edit-input', '# 변경한 본문');
      if (fileMode) {
        await page.evaluate(async () => {
          window.destination = 'exists.md';
          const writer = await (await showSaveFilePicker()).createWritable();
          await writer.write('다른 원본');
          await writer.close();
        });
        await convert.click();
        await page.waitForFunction(() => document.querySelector('#detail-status').textContent.includes('이미'));
        assert.equal(await page.evaluate(async () => (await (await showSaveFilePicker()).getFile()).text()), '다른 원본');
        assert.equal(await page.evaluate(async () => (await record()).state.memos[0].text), '원문');
        await page.evaluate(() => { window.destination = 'linked.md'; });
      }
      await page.evaluate(() => {
        const prototype = FileSystemFileHandle.prototype;
        const original = prototype.createWritable;
        prototype.createWritable = function (...args) {
          if (!this.name.endsWith('.md')) return original.apply(this, args);
          prototype.createWritable = original;
          return Promise.reject(new DOMException('', 'QuotaExceededError'));
        };
      });
      await convert.click();
      await page.waitForFunction(() => document.querySelector('#detail-status').textContent.includes('저장 공간'));
      assert.equal(await page.evaluate(async () => (await record()).state.memos[0].text), '원문');
      assert.equal(await page.inputValue('#edit-input'), '# 변경한 본문');
      await convert.click();
      await convert.waitFor({ state: 'hidden' });
      const result = await page.evaluate(async id => {
        const { folderConnection, transact } = await import('./vault.js');
        const { directory } = folderConnection();
        const payload = await record();
        const path = payload.documents[id].path;
        const file = await directory.getFileHandle(path);
        window.raw = async () => (await file.getFile()).text();
        return { path, memos: (await transact()).memos, body: payload.state.memos[0].text, file: await raw() };
      }, id);
      assert.match(result.path, /\.md$/);
      assert.equal(result.body, '');
      assert.equal(result.memos.length, 1);
      assert.equal(result.memos[0].id, id);
      assert.equal(result.memos[0].replies[0].text, '답장');
      assert.equal(result.file, '# 변경한 본문');
      await page.fill('#edit-input', '추가 수정');
      await page.click('#edit-save');
      await page.waitForFunction(async () => await raw() === '추가 수정');
      assert.deepEqual(errors, []);
      assert.deepEqual(session.external, []);
      console.log('PASS  vault memo becomes a Markdown original preserving identity, replies and edits in ' + (fileMode ? 'file mode' : 'folder mode'));
    } finally {
      await session.context.close();
    }
  }
}

module.exports = { checkMemoMarkdown };
