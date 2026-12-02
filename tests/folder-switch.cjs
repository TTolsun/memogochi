const assert = require('node:assert/strict');
const {openSection} = require('./browser.cjs');

const date = '2031-05-12';
const source = '개인 기록';
const target = '공유 기록';
const copy = '기록 사본';
const original = '개인 폴더의 원문';
const shared = '공유 폴더의 원문\r\n둘째 줄\r\n';
const newDraft = '개인 폴더에 저장할 새 메모';
const replyDraft = '개인 원문에 달 답장';
const editDraft = '개인 폴더에서 다듬은 원문';
const vaultFile = 'jjokmun-vault.json';

async function writeFile(page, directory, name, text) {
  await page.evaluate(async ({directory, name, text}) => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle(directory, {create: true});
    const file = await folder.getFileHandle(name, {create: true});
    const writer = await file.createWritable();
    await writer.write(text);
    await writer.close();
  }, {directory, name, text});
}

async function filesOnDisk(page, name) {
  return page.evaluate(async name => {
    const root = await navigator.storage.getDirectory();
    const folder = await root.getDirectoryHandle(name);
    const files = {};
    async function readEntries(directory, prefix = '') {
      for await (const [name, handle] of directory.entries()) {
        const path = prefix + name;
        if (handle.kind === 'directory') await readEntries(handle, path + '/');
        else files[path] = Array.from(new Uint8Array(await (await handle.getFile()).arrayBuffer()));
      }
    }
    await readEntries(folder);
    return files;
  }, name);
}

function memoRow(page, text) {
  return page.locator('#archive-list button').filter({hasText: text});
}

async function chooseFolder(page, name) {
  await page.evaluate(name => {
    window.showDirectoryPicker = async () => {
      if (!name) throw new DOMException('테스트 선택 취소', 'AbortError');
      const root = await navigator.storage.getDirectory();
      return root.getDirectoryHandle(name, {create: true});
    };
  }, name);
  if (!await page.locator('#settings-dialog').isVisible()) await page.locator('#open-settings').click();
  await page.locator('#choose-folder').click();
}

async function expectConnection(page, name) {
  await page.waitForFunction(name => document.querySelector('#storage-location').textContent === name + ' / jjokmun-vault.json', name);
  const active = await page.evaluate(async () => {
    const {folderConnection} = await import('./vault.js');
    const {readLastFolder} = await import('./last-folder.js');
    const {directory} = folderConnection();
    return {name: directory.name, remembered: await directory.isSameEntry(await readLastFolder())};
  });
  assert.deepEqual(active, {name, remembered: true});
}

async function fillDrafts(page) {
  await page.locator('#memo-input').fill(newDraft);
  await page.locator('#reply-input').fill(replyDraft);
  await page.locator('#edit-memo').click();
  const edit = page.locator('#edit-input');
  await edit.fill(editDraft);
  await edit.evaluate(input => {
    input.focus();
    input.setSelectionRange(2, 8, 'backward');
  });
}

async function expectDrafts(page) {
  await page.locator('#edit-input:focus').waitFor();
  assert.equal(await page.locator('#memo-input').inputValue(), newDraft);
  assert.equal(await page.locator('#reply-input').inputValue(), replyDraft);
  assert.deepEqual(await page.locator('#edit-input').evaluate(input => [
    input.value, input.selectionStart, input.selectionEnd, input.selectionDirection
  ]), [editDraft, 2, 8, 'backward']);
}

async function failNextVaultWrite(page, directory) {
  await page.evaluate(({directory, vaultFile}) => {
    const getFileHandle = FileSystemDirectoryHandle.prototype.getFileHandle;
    const createWritable = FileSystemFileHandle.prototype.createWritable;
    const handles = new WeakSet();
    FileSystemDirectoryHandle.prototype.getFileHandle = async function(name, options) {
      const handle = await getFileHandle.call(this, name, options);
      if (this.name === directory && name === vaultFile) handles.add(handle);
      return handle;
    };
    FileSystemFileHandle.prototype.createWritable = function(...args) {
      if (!handles.has(this)) return createWritable.apply(this, args);
      FileSystemDirectoryHandle.prototype.getFileHandle = getFileHandle;
      FileSystemFileHandle.prototype.createWritable = createWritable;
      throw new DOMException('테스트 저장 공간 부족', 'QuotaExceededError');
    };
  }, {directory, vaultFile});
}

async function checkUnloadWarning(page) {
  // A durable draft can be reopened. Exercise the warning when the browser cannot store one.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function(...args) {
      if (this.name === 'sessions') throw new DOMException('용량 부족', 'QuotaExceededError');
      return put.apply(this, args);
    };
    window.restoreDraftWrites = () => { IDBObjectStore.prototype.put = put; };
    document.getElementById('edit-input').dispatchEvent(new Event('input', {bubbles: true}));
  });
  await page.locator('#draft-status').getByText(/보관하지 못했어요/).waitFor();
  for (const leave of [
    () => page.evaluate(() => { setTimeout(() => location.reload(), 0); }),
    () => page.close({runBeforeUnload: true})
  ]) {
    const pending = page.waitForEvent('dialog');
    await leave();
    const dialog = await pending;
    assert.equal(dialog.type(), 'beforeunload');
    await dialog.dismiss();
    assert.equal(page.isClosed(), false);
    assert.equal(await page.locator('#edit-input').inputValue(), editDraft);
  }
  await page.evaluate(() => {
    window.restoreDraftWrites();
    document.getElementById('edit-input').dispatchEvent(new Event('input', {bubbles: true}));
  });
  await page.locator('#draft-status').getByText('초안 보관됨').waitFor();
}

async function checkFilePagination(page) {
  await page.evaluate(async () => {
    const {directory} = (await import('./vault.js')).folderConnection();
    for (let index = 1; index <= 101; index++) {
      await directory.getFileHandle('페이지 확인 ' + index + '.bin', {create: true});
    }
  });
  await openSection(page, 'folder-files');
  await page.locator('#scan-files').click();
  await page.locator('#file-search').fill('페이지 확인');
  await page.locator('#more-files').waitFor();
  const list = page.locator('#file-list button');
  assert.equal(await list.count(), 100);
  await page.locator('#more-files').focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', {name: '페이지 확인 101.bin', exact: true}).and(page.locator(':focus')).waitFor();
  assert.equal(await list.count(), 101);
}

async function checkFolderSwitch(session) {
  const page = await session.tab(date, source);
  try {
    await page.bringToFront();
    await page.locator('#memo-input').fill(original);
    await page.locator('#memo-save').click();
    await page.locator(':is(#detail-original, #detail-preview):visible').getByText(original, {exact: true}).waitFor();
    const originalPath = await page.locator('#detail-path').innerText();
    await writeFile(page, target, originalPath, shared);
    const sourceBefore = await filesOnDisk(page, source);
    const targetBefore = await filesOnDisk(page, target);
    assert.deepEqual(sourceBefore[originalPath], [...Buffer.from(original)]);
    assert.deepEqual(targetBefore, {[originalPath]: [...Buffer.from(shared)]});

    await fillDrafts(page);
    await chooseFolder(page, source);
    await expectDrafts(page);
    await expectConnection(page, source);
    assert.deepEqual(await filesOnDisk(page, source), sourceBefore);
    await chooseFolder(page, null);
    await expectDrafts(page);
    await checkUnloadWarning(page);

    await chooseFolder(page, target);
    await page.locator('#folder-switch-dialog').waitFor();
    assert.equal(await page.locator('#folder-switch-legacy').isVisible(), false);
    await page.locator('#folder-switch-cancel').click();
    await expectDrafts(page);
    assert.deepEqual(await filesOnDisk(page, target), targetBefore);
    await chooseFolder(page, target);
    await page.locator('#folder-switch-copy').click();
    await page.locator('#folder-drafts-description').getByText(/3건/).waitFor();
    await page.locator('#folder-drafts-return').click();
    await expectDrafts(page);
    await expectConnection(page, source);
    assert.deepEqual(await filesOnDisk(page, target), targetBefore);

    await page.evaluate(target => {
      const query = FileSystemDirectoryHandle.prototype.queryPermission;
      FileSystemDirectoryHandle.prototype.queryPermission = function(options) {
        if (this.name === target) {
          FileSystemDirectoryHandle.prototype.queryPermission = query;
          return Promise.resolve('denied');
        }
        return query.call(this, options);
      };
    }, target);
    await chooseFolder(page, target);
    await page.locator('#settings-status').getByText(/읽기와 쓰기/).waitFor();
    await page.locator('#settings-close').click();
    await expectDrafts(page);
    await expectConnection(page, source);
    assert.deepEqual(await filesOnDisk(page, target), targetBefore);

    await failNextVaultWrite(page, source);
    await chooseFolder(page, target);
    await page.locator('#folder-switch-fresh').click();
    await page.locator('#folder-drafts-save').click();
    await expectDrafts(page);
    await page.locator('#detail-status').getByText(/저장 공간이 부족/).waitFor();
    await expectConnection(page, source);
    assert.deepEqual(await filesOnDisk(page, source), sourceBefore);
    assert.deepEqual(await filesOnDisk(page, target), targetBefore);

    await failNextVaultWrite(page, target);
    await chooseFolder(page, target);
    await page.locator('#folder-switch-fresh').click();
    await page.locator('#folder-drafts-save').click();
    await expectDrafts(page);
    await page.locator('#detail-status').getByText(/테스트 저장 공간 부족/).waitFor();
    await expectConnection(page, source);
    assert.deepEqual(await filesOnDisk(page, target), targetBefore);
    // Saving in the source succeeded. New text entered after the destination failed
    // must get a fresh ID even though the same inputs are still on screen.
    await page.locator('#reply-input').fill('전환 실패 뒤에 쓴 두 번째 답장');
    await page.locator('#reply-save').click();
    await page.locator('#detail-replies').getByText('전환 실패 뒤에 쓴 두 번째 답장').waitFor();
    await page.locator('#memo-input').fill('전환 실패 뒤에 쓴 두 번째 메모');
    await page.locator('#memo-save').click();
    await memoRow(page, '전환 실패 뒤에 쓴 두 번째 메모').waitFor();
    const records = await page.evaluate(async () => (await import('./vault.js')).transact());
    assert.equal(new Set(records.memos.map(memo => memo.id)).size, records.memos.length);
    const replies = records.memos.find(memo => memo.text === editDraft).replies;
    assert.equal(new Set(replies.map(reply => reply.id)).size, 2);
    const sourceSaved = await filesOnDisk(page, source);
    assert.deepEqual(sourceSaved[originalPath], [...Buffer.from(editDraft)]);
    assert.equal(Object.entries(sourceSaved).filter(([file, bytes]) => file !== vaultFile && Buffer.from(bytes).toString() === newDraft).length, 1);

    await chooseFolder(page, target);
    await page.locator('#folder-switch-fresh').click();
    await expectConnection(page, target);
    assert.deepEqual(await filesOnDisk(page, source), sourceSaved);
    await memoRow(page, '공유 폴더의 원문').waitFor();
    assert.equal(await memoRow(page, newDraft).count(), 0);
    const targetSaved = await filesOnDisk(page, target);
    assert.deepEqual(Object.keys(targetSaved).sort(), [originalPath, vaultFile].sort());
    assert.deepEqual(targetSaved[originalPath], targetBefore[originalPath]);

    await memoRow(page, '공유 폴더의 원문').click();
    await fillDrafts(page);
    await chooseFolder(page, source);
    await page.locator('#folder-drafts-discard').click();
    await expectConnection(page, source);
    assert.deepEqual(await filesOnDisk(page, target), targetSaved);
    await memoRow(page, editDraft).click();
    await page.locator('#detail-replies').getByText(replyDraft, {exact: true}).waitFor();
    assert.equal(await page.locator('#detail-replies').getByText(replyDraft, {exact: true}).count(), 1);
    assert.equal(await memoRow(page, newDraft).count(), 1);
    assert.equal(await page.locator('#memo-input').inputValue(), '');
    assert.equal(await page.locator('#reply-input').inputValue(), '');
    await checkFilePagination(page);

    const externalEdit = '메모고치 밖에서 편집한 내용';
    await fillDrafts(page);
    await page.locator('#edit-input').fill('외부 편집과 충돌하는 원문 초안');
    await page.locator('#edit-input').evaluate(input => input.setSelectionRange(2, 8, 'backward'));
    await writeFile(page, source, originalPath, externalEdit);
    await chooseFolder(page, target);
    await page.locator('#folder-drafts-save').click();
    await page.locator('#edit-input:focus').waitFor();
    await page.locator('#detail-status').getByText(/다른|바뀌/).waitFor();
    await expectConnection(page, source);
    assert.equal(await page.locator('#edit-input').inputValue(), '외부 편집과 충돌하는 원문 초안');
    assert.equal(await page.locator('#memo-input').inputValue(), newDraft);
    assert.equal(await page.locator('#reply-input').inputValue(), replyDraft);
    assert.deepEqual((await filesOnDisk(page, source))[originalPath], [...Buffer.from(externalEdit)]);
    assert.deepEqual(await filesOnDisk(page, target), targetSaved);
    assert.equal(await memoRow(page, newDraft).count(), 1);
    await page.locator('#edit-cancel').click();
    await page.locator('#memo-input').fill('');
    await page.locator('#reply-input').fill('');
    console.log('PASS  same-folder selection, draft return/discard/save, unload warnings, denied permission, edit conflict and retry without duplicate writes');

    await writeFile(page, copy, originalPath, '사본 폴더에 이미 있던 문서');
    const copyBefore = await filesOnDisk(page, copy);
    const beforeCopy = await filesOnDisk(page, source);
    await chooseFolder(page, copy);
    await page.locator('#folder-switch-copy').click();
    await expectConnection(page, copy);
    await memoRow(page, newDraft).waitFor();
    await memoRow(page, externalEdit).waitFor();
    await memoRow(page, '사본 폴더에 이미 있던 문서').waitFor();
    assert.deepEqual((await filesOnDisk(page, copy))[originalPath], copyBefore[originalPath]);
    assert.deepEqual(await filesOnDisk(page, source), beforeCopy);

    await chooseFolder(page, target);
    await expectConnection(page, target);
    assert.deepEqual(await filesOnDisk(page, target), targetSaved);
    console.log('PASS  fresh and existing folders keep separate files, cancelled copy writes nothing and explicit copy preserves documents');
  } finally {
    await page.close();
  }
}

async function checkReopenedFolderSwitch(session) {
  const page = await session.tab(date, null);
  try {
    await expectConnection(page, target);
    await memoRow(page, '공유 폴더의 원문').waitFor();
    assert.equal(await memoRow(page, editDraft).count(), 0);
    assert.equal(await memoRow(page, newDraft).count(), 0);
    console.log('PASS  browser restart reopens the last selected folder');
  } finally {
    await page.close();
  }
}

module.exports = {checkFolderSwitch, checkReopenedFolderSwitch};
