const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { launch } = require('./browser.cjs');
const { petAction, layPet } = require('./pet-controls.cjs');

// Supply a real directory handle without opening a native chooser in headless Chromium.
async function setDirectoryPicker(page, folder) {
  await page.evaluate(() => {
    window.testDirectoryHandle = undefined;
    const accept = e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      e.dataTransfer.dropEffect = 'copy';
    };
    window.addEventListener('dragover', accept, true);
    window.addEventListener('drop', e => {
      window.removeEventListener('dragover', accept, true);
      e.preventDefault();
      e.stopImmediatePropagation();
      window.testDirectoryHandle = e.dataTransfer.items[0].getAsFileSystemHandle();
      window.showDirectoryPicker = () => window.testDirectoryHandle;
    }, { capture: true, once: true });
  });
  const cdp = await page.context().newCDPSession(page);
  try {
    await page.locator('#move-profile').scrollIntoViewIfNeeded();
    const box = await page.locator('#move-profile').boundingBox();
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await cdp.send('Input.dispatchDragEvent', { type, x: box.x + 8, y: box.y + 8, data: { items: [], files: [folder], dragOperationsMask: 1 } }, {timeout: 5000});
    }
  } finally { await cdp.detach(); }
  await page.waitForFunction(() => Boolean(window.testDirectoryHandle));
  await page.waitForFunction(async () => (await window.testDirectoryHandle)?.kind === 'directory');
  assert.equal(await page.evaluate(async () => (await window.testDirectoryHandle).queryPermission({mode: 'readwrite'})), 'granted');
}

async function checkProfileStorage(temporary, editInDesktop) {
  const profile = path.join(temporary, 'chrome-profile');
  // Windows temp and private checkout directories can be protected picker locations.
  const parent = process.platform === 'win32' ? os.homedir() : temporary;
  const folder = await fs.mkdtemp(path.join(parent, 'memogochi-shared-test-'));
  let session;
  try {
    session = await launch(profile);
    let page = await session.tab(undefined, null);
    const note = '프로필에서 쓴 메모';
    const reply = '같은 메모의 답장';
    const draft = '재시작 후 이어 쓸 초안';
    const updated = '공유 폴더에서 수정한 원문';
    await page.fill('#memo-input', note);
    await page.click('#memo-save');
    await page.click('#toggle-replies');
    await page.fill('#reply-input', reply);
    await page.click('#reply-save');
    await page.locator('#detail-replies').getByText(reply).waitFor();
    await petAction(page, 'adopt');
    await layPet(page);
    const pet = await page.evaluate(async () => (await (await import('./vault.js')).transact()).pet);
    await page.click('#new-memo');
    await page.fill('#memo-input', draft);
    await page.locator('#draft-status').getByText('초안 보관됨').waitFor();
    console.log('PASS  fresh Chrome profile accepts a memo, reply, pet and recoverable draft');
    const origin = new URL(session.home).host;
    await session.context.close();

    // Only this extension in the temporary test profile can write to the dropped test directory.
    const preferences = path.join(profile, 'Default', 'Preferences');
    const prefs = JSON.parse(await fs.readFile(preferences, 'utf8'));
    const exceptions = prefs.profile.content_settings.exceptions;
    exceptions.file_system_write_guard = { ['chrome-extension://' + origin + ',*']: { setting: 1 } };
    await fs.writeFile(preferences, JSON.stringify(prefs));
    session = await launch(profile);
    page = await session.tab(undefined, null);
    await page.waitForFunction(value => document.querySelector('#memo-input').value === value, draft);
    await page.fill('#memo-input', '');
    const peer = await session.tab(undefined, null);
    await peer.fill('#memo-input', '다른 탭에서 작성 중');
    await peer.locator('#draft-status').getByText('초안 보관됨').waitFor();
    await page.bringToFront();
    await page.click('#open-settings');
    await setDirectoryPicker(page, folder);
    console.log('PASS  browser restart restored drafts and the shared directory is writable');
    const unrelated = path.join(folder, 'existing.txt');
    await fs.writeFile(unrelated, '기존 문서');
    await page.click('#move-profile');
    await page.locator('#settings-status').getByText(/existing.txt/).waitFor();
    assert.equal(await fs.readFile(unrelated, 'utf8'), '기존 문서');
    await fs.unlink(unrelated);
    await page.click('#move-profile');
    await page.locator('#vault-copy-description').getByText(/shared/).waitFor();
    assert.deepEqual(await fs.readdir(folder), []);
    await page.evaluate(() => {
      const write = FileSystemFileHandle.prototype.createWritable;
      FileSystemFileHandle.prototype.createWritable = function(...args) {
        if (this.name.endsWith('.md')) {
          FileSystemFileHandle.prototype.createWritable = write;
          throw new DOMException('Synthetic full disk', 'QuotaExceededError');
        }
        return write.apply(this, args);
      };
    });
    await page.click('#vault-copy-confirm');
    await page.locator('#vault-copy-status').getByText(/복사를 마치지 못했습니다/).waitFor();
    assert.equal(await page.evaluate(async () => (await import('./vault.js')).folderConnection().profile), true);
    // The target has been verified and the last-folder write has been queued when this fails.
    await page.evaluate(() => {
      const put = IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put = function(value, key) {
        if (key === 'profile-move') {
          IDBObjectStore.prototype.put = put;
          throw new Error('Synthetic preference write failure');
        }
        return put.apply(this, arguments);
      };
    });
    await page.click('#vault-copy-confirm');
    await page.locator('#vault-copy-status').getByText(/Synthetic preference write failure/).waitFor();
    assert.equal(await page.evaluate(async () => {
      const { readLastFolder, readProfileFolder } = await import('./last-folder.js');
      return (await readLastFolder()).isSameEntry(await readProfileFolder());
    }), true);
    await page.click('#vault-copy-confirm');
    await page.locator('#home-status').getByText(/데스크톱 앱에서도/).waitFor();
    const record = JSON.parse(await fs.readFile(path.join(folder, 'jjokmun-vault.json'), 'utf8'));
    assert.equal(record.payload.state.memos.length, 1);
    const [memo] = record.payload.state.memos;
    assert.deepEqual(memo.replies.map(item => item.text), [reply]);
    assert.deepEqual(record.payload.state.pet, pet);
    assert.equal(await peer.evaluate(async () => {
      try { await (await import('./vault.js')).transact(() => {}); }
      catch (error) { return error.constructor.name; }
    }), 'ProfileMovedError');
    await peer.reload();
    await peer.waitForFunction(() => document.querySelector('#memo-input').value === '다른 탭에서 작성 중');
    const document = path.join(folder, record.payload.documents[memo.id].path);
    assert.equal(await fs.readFile(document, 'utf8'), note);
    if (editInDesktop) await editInDesktop(folder, note, updated);
    else await fs.writeFile(document, updated);
    await page.reload();
    await page.locator('[data-memo-id="' + memo.id + '"]').first().click();
    await page.click('#show-preview');
    if (await page.locator('#thread-content').isHidden()) await page.click('#toggle-replies');
    await page.locator(':is(#detail-original, #detail-preview):visible').getByText(updated).waitFor();
    await page.locator('#detail-replies').getByText(reply).waitFor();
    assert.deepEqual(session.external, []);
    console.log('PASS  profile restart, drafts, verified move to disk, interrupted retry, peer tabs and shared edits');
  } finally {
    await session?.context.close();
    await fs.rm(folder, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function checkLargeProfile() {
  const session = await launch('');
  try {
    const page = await session.tab(undefined, null);
    await page.locator('#memo-input').waitFor();
    await page.evaluate(async () => {
      const source = (await import('./vault.js')).folderConnection().directory;
      const body = 'large memo\n' + 'a'.repeat(4 * 1024 * 1024 - 11);
      for (let i = 0; i < 8; i++) {
        const file = await source.getFileHandle('large-' + i + '.md', { create: true });
        const writer = await file.createWritable();
        await writer.write(body);
        await writer.close();
      }
      window.showDirectoryPicker = async () => (await navigator.storage.getDirectory()).getDirectoryHandle('large-copy', {create:true});
    });
    await page.click('#open-settings');
    await page.click('#export-backup');
    await page.fill('#backup-password', 'test-only-large-backup');
    await page.fill('#backup-password-confirm', 'test-only-large-backup');
    await page.click('#backup-password-submit');
    await page.locator('#password-status').getByText(/32 MiB.*공유 폴더로 옮기기/).waitFor({ timeout: 30000 });
    await page.click('#backup-password-cancel');
    await page.click('#move-profile');
    await page.click('#vault-copy-confirm');
    await page.locator('#home-status').getByText(/large-copy/).waitFor({ timeout: 60000 });
    const sizes = await page.evaluate(async () => {
      const state = await (await import('./vault.js')).transact();
      return state.memos.map(memo => memo.text.length);
    });
    assert.deepEqual(sizes, Array(8).fill(4 * 1024 * 1024));
    console.log('PASS  full folder transfer preserves all eight 4 MiB documents after encrypted backup exceeds its limit');
  } finally { await session.context.close(); }
}

module.exports = { checkProfileStorage, checkLargeProfile };

if (require.main === module) {
  (async () => {
    const temporary = await fs.mkdtemp(path.join(os.tmpdir(), 'memogochi-profile-move-'));
    try {
      const { editSharedMemo } = require('./desktop.cjs');
      await checkProfileStorage(temporary, (...args) => editSharedMemo(path.join(temporary, 'desktop-profile'), ...args));
    } finally { await fs.rm(temporary, { recursive: true, force: true, maxRetries: 3 }); }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
