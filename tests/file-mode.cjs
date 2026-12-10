const assert = require('node:assert/strict');

// File mode keeps the vault in one picked file and links document files where they are.
// OPFS stands in for the user's disk: separate OPFS folders play the roles of unrelated
// locations, and the pickers return handles from them.

function disk(page, action, folder, filename, value) {
  return page.evaluate(async ({folder, action, filename, value}) => {
    const directory = await (await navigator.storage.getDirectory()).getDirectoryHandle(folder, {create: true});
    if (action === 'list') return Array.fromAsync(directory.keys());
    const handle = await directory.getFileHandle(filename, {create: action === 'write'});
    if (action === 'read') return (await handle.getFile()).text();
    const stream = await handle.createWritable();
    await stream.write(value);
    await stream.close();
  }, {folder, action, filename, value});
}

function stubPickers(page, picks) {
  return page.evaluate(picks => {
    const handle = async ([folder, name], create) => (await (await navigator.storage.getDirectory())
      .getDirectoryHandle(folder, {create: true})).getFileHandle(name, {create});
    window.showSaveFilePicker = async () => handle(picks.save, true);
    window.showOpenFilePicker = async () => Promise.all(picks.open.map(entry => handle(entry, false)));
  }, picks);
}

async function memos(page) {
  return page.evaluate(async () => (await (await import('./vault.js')).transact()).memos);
}

async function checkFileMode(session) {
  const page = await session.tab('2031-06-01', null);
  try {
    await page.locator('#open-settings').click();
    await disk(page, 'write', '문서', '계획.md', '# 계획\n\n첫 계획\n');
    await disk(page, 'write', '문서', '연결 안 함.md', '이 파일은 고르지 않았습니다\n');
    await disk(page, 'write', '다른 곳', '계획.md', '# 다른 계획\n');
    await stubPickers(page, {save: ['저장', '메모고치.json'], open: []});
    await page.locator('#settings-create-vault-file').click();
    await page.locator('#folder-switch-fresh').click();
    await page.locator('#settings-dialog').waitFor({state:'hidden'});
    await page.locator('.workspace:visible').waitFor();
    assert.equal(await page.evaluate(async () => (await import('./vault.js')).folderConnection().directory.fileSet), true);
    assert.equal(JSON.parse(await disk(page, 'read', '저장', '메모고치.json')).format, 2);

    // A new memo stays inside the vault file; file mode never creates files on its own.
    await page.locator('#memo-input').fill('저장 파일 안의 메모');
    await page.locator('#memo-save').click();
    await page.waitForFunction(async () => (await (await import('./vault.js')).transact()).memos.length === 1);
    assert.deepEqual(await disk(page, 'list', '저장'), ['메모고치.json']);
    assert.match(await disk(page, 'read', '저장', '메모고치.json'), /저장 파일 안의 메모/);
    await page.locator('#edit-input:focus').waitFor();
    const extra = '가'.repeat(2001);
    await page.keyboard.insertText(extra);
    assert.equal(await page.locator('#edit-input').inputValue(), '저장 파일 안의 메모' + extra);
    await page.locator('#edit-cancel').click();
    console.log('PASS  file mode creates a vault file and keeps new memos inside it');

    await stubPickers(page, {save: ['저장', '메모고치.json'], open: [['문서', '계획.md'], ['다른 곳', '계획.md']]});
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({hasText: '파일 2개를 연결해'}).waitFor();
    let current = await memos(page);
    const plan = current.find(memo => memo.documentPath === '계획.md');
    assert.equal(plan.text, '# 계획\n\n첫 계획\n');
    assert.equal(current.find(memo => memo.documentPath === '계획 (2).md').text, '# 다른 계획\n');
    assert.ok(!current.some(memo => memo.text.includes('고르지 않았습니다')));
    assert.deepEqual((await disk(page, 'list', '문서')).sort(), ['계획.md', '연결 안 함.md']);

    await page.locator('#home-status').evaluate(node => { node.textContent = ''; });
    await stubPickers(page, {save: ['저장', '메모고치.json'], open: [['문서', '계획.md']]});
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({hasText: '이미 연결됨'}).waitFor();
    assert.equal((await memos(page)).length, 3);
    // File mode always offers the access button: a linked file may be readable but not writable.
    assert.equal(await page.locator('#grant-file-access').isVisible(), true);
    console.log('PASS  linked files open in place, names stay unique, and relinking is refused');

    // A name that is only an extension keeps the extension when it is made unique.
    await disk(page, 'write', '문서', '.md', '확장자만 있는 이름\n');
    await disk(page, 'write', '다른 곳', '.md', '또 하나\n');
    await page.locator('#home-status').evaluate(node => { node.textContent = ''; });
    await stubPickers(page, {save: ['저장', '메모고치.json'], open: [['문서', '.md'], ['다른 곳', '.md']]});
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({hasText: '파일 2개를 연결해'}).waitFor();
    current = await memos(page);
    assert.equal(current.find(memo => memo.documentPath === '.md').text, '확장자만 있는 이름\n');
    assert.equal(current.find(memo => memo.documentPath === '(2).md').text, '또 하나\n');
    await page.evaluate(async () => (await import('./vault.js')).transact(state => {
      state.memos = state.memos.filter(memo => !['.md', '(2).md'].includes(memo.documentPath));
    }));
    await page.evaluate(async () => {
      const set = (await import('./vault.js')).folderConnection().directory;
      await set.removeEntry('.md');
      await set.removeEntry('(2).md');
    });
    console.log('PASS  extension-only file names stay recognizable when made unique');

    await page.evaluate(async id => {
      await (await import('./vault.js')).readPayload(state => {
        state.memos.find(memo => memo.id === id).text = '# 계획\n\n고친 계획\n';
      });
    }, plan.id);
    assert.equal(await disk(page, 'read', '문서', '계획.md'), '# 계획\n\n고친 계획\n');
    assert.doesNotMatch(await disk(page, 'read', '저장', '메모고치.json'), /고친 계획/);
    console.log('PASS  edits to a linked memo are written back to the original file');
  } finally { await page.close(); }

  // A new tab reopens the vault file and its links. Simulate Chrome forgetting one file's access:
  // the memo is listed as unreadable until the user grants access again.
  const reopened = await session.context.newPage();
  try {
    await reopened.addInitScript(() => {
      const denied = new Set(['계획.md']);
      const getFile = FileSystemFileHandle.prototype.getFile;
      const query = FileSystemHandle.prototype.queryPermission;
      FileSystemFileHandle.prototype.getFile = function () {
        if (denied.has(this.name) && this.name !== '메모고치.json') return Promise.reject(new DOMException('denied', 'NotAllowedError'));
        return getFile.call(this);
      };
      FileSystemHandle.prototype.queryPermission = function (options) {
        return denied.has(this.name) ? Promise.resolve('prompt') : query.call(this, options);
      };
      FileSystemHandle.prototype.requestPermission = function () {
        denied.delete(this.name);
        return Promise.resolve('granted');
      };
    });
    await reopened.goto(session.home + '?date=2031-06-02#journal');
    await reopened.locator('.workspace:visible').waitFor();
    await reopened.locator('#grant-file-access:visible').waitFor();
    assert.match(await reopened.locator('#document-problem-list').textContent(), /계획\.md/);
    // Both linked files are named 계획.md, so the simulated denial covers both of them.
    let current = await memos(reopened);
    assert.equal(current.find(memo => memo.documentPath === '계획 (2).md').documentMissing, true);
    assert.equal(current.find(memo => memo.documentPath === '계획.md').documentMissing, true);
    assert.equal(current.find(memo => !memo.documentPath).text, '저장 파일 안의 메모');
    await reopened.locator('#grant-file-access').click();
    await reopened.locator('#home-status').filter({hasText: '권한을 다시 허용했습니다'}).waitFor();
    assert.equal(await reopened.locator('#document-problems').isHidden(), true);
    current = await memos(reopened);
    assert.equal(current.find(memo => memo.documentPath === '계획.md').text, '# 계획\n\n고친 계획\n');
    assert.equal(current.find(memo => memo.documentPath === '계획 (2).md').text, '# 다른 계획\n');
    assert.equal(current.length, 3);
    console.log('PASS  a reopened file mode vault keeps its links and restores access with one click');

    await session.context.setOffline(true);
    const input = reopened.locator('#memo-input');
    await input.fill('후속 기록\n[[저장 파일 안의');
    await input.press('Enter');
    assert.match(await input.inputValue(), /\[\[memo:[\w-]+\|저장 파일 안의 메모\]\]/);
    await reopened.locator('#memo-save').click();
    const citation = reopened.locator('#detail-preview button.markdown-link');
    await citation.click();
    assert.equal(await reopened.locator('#detail-original').textContent(), '저장 파일 안의 메모');
    await reopened.reload();
    await reopened.locator('#archive-list button').filter({ hasText: '후속 기록' }).click();
    await citation.click();
    await reopened.locator('#backlink-list button').click();
    assert.match(await reopened.locator('#detail-original').textContent(), /^후속 기록/);
    console.log('PASS  offline links and backlinks survive reload for memos without file paths');
  } finally { await reopened.close(); }
}

module.exports = {checkFileMode};
