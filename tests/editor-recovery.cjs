const assert = require('node:assert/strict');
const {seedEncryptedVault} = require('./legacy-vault.cjs');

async function checkContinuousEdit(session) {
  const page = await session.tab('2031-05-12');
  try {
    await page.setViewportSize({width: 390, height: 720});
    await page.locator('#archive-toggle').click();
    const input = page.locator('#memo-input');
    const editor = page.locator('#edit-input');
    await input.fill('금요일 회의 준비');
    await input.press('Enter');
    await page.keyboard.insertText('장소는 3층');

    // Hold the first write so typing another character crosses the composer/editor handoff.
    await page.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const original = proto.createWritable;
      proto.createWritable = async function(...args) {
        proto.createWritable = original;
        await new Promise(resolve => { window.finishMemoWrite = resolve; });
        return original.apply(this, args);
      };
    });
    await input.press('Control+Enter');
    await page.waitForFunction(() => Boolean(window.finishMemoWrite));
    await input.press('ArrowLeft');
    await input.press('Shift+ArrowLeft');
    await page.keyboard.insertText('4');
    const caret = await input.evaluate(node => node.selectionStart);
    await page.evaluate(() => window.finishMemoWrite());
    await page.locator('#edit-input:focus').waitFor();
    assert.equal(await input.inputValue(), '');
    assert.equal(await editor.inputValue(), '금요일 회의 준비\n장소는 4층');
    assert.equal(await editor.evaluate(node => node.selectionStart), caret);
    assert.equal(await page.locator('#detail-preview').innerText(), '금요일 회의 준비\n장소는 3층');
    await editor.press('Control+Enter');
    await page.waitForFunction(() => document.querySelector('#detail-preview').innerText.endsWith('4층'));
    assert.equal(await editor.evaluate(node => document.activeElement === node && node.selectionStart), caret);
    assert.equal(await page.locator('#memo-count').textContent(), '1');
    console.log('PASS  Enter inserts a line, a slow first save preserves ongoing edits, and Ctrl+Enter keeps the same memo and caret');
  } finally { await page.close(); }
}

async function checkEditorRecovery(session) {
  await checkContinuousEdit(session);
  const date = '2031-05-12';
  let page = await session.tab(date);
  const first = '책방 입구\n책방 창가\n책방 뒤뜰';
  const second = '내일 도착할 책';
  const row = text => page.locator('.archive-entry').filter({hasText: text});
  async function saveMemo(text) {
    await page.locator('#memo-input').fill(text);
    await page.locator('#memo-save').click();
    await page.waitForFunction(value => document.getElementById('detail-original').textContent === value, text);
  }
  async function stored() {
    await page.locator('#draft-status').getByText('초안 보관됨', {exact: true}).waitFor();
  }
  try {
    await saveMemo(first);
    await saveMemo(second);
    const pathOnly = await page.locator('#detail-path').innerText();
    await page.keyboard.press('Control+k');
    await page.locator('#archive-search').fill(pathOnly);
    await page.getByRole('checkbox', {name: '파일 경로 포함'}).check();
    await page.locator('#archive-search').press('Enter');
    await page.locator('#detail-dialog:visible').waitFor();
    assert.equal(await page.locator('#match-tools').isVisible(), false);
    await page.locator('.archive-entry').click();
    await page.locator('#detail-dialog').waitFor({state: 'hidden'});
    await page.locator('#archive-search').fill('');
    await row(second).click();
    await page.locator('#reply-input').fill('주문 번호를 확인하자');
    await stored();
    await row('책방 입구').click();
    await page.locator('#reply-input').fill('창가 쪽 자리');
    await stored();
    await page.locator('#memo-input').fill('작성 중인 새 메모');
    await stored();
    await page.locator('#edit-memo').click();
    await page.locator('#edit-input').fill(first + '\n돌아오는 길');
    await page.locator('#edit-input').evaluate(input => input.setSelectionRange(2, 5, 'backward'));
    await stored();
    const before = await page.evaluate(async () => (await import('./vault.js')).transact());
    assert.equal(before.memos.find(m => m.text === first).replies.length, 0);
    // Another tab sharing this location must never take the active tab's drafts.
    const other = await session.tab(date);
    assert.equal(await other.locator('#memo-input').inputValue(), '');
    await other.close();
    await page.close();
    page = await session.tab(date);
    await page.locator('#edit-input:focus').waitFor();
    assert.deepEqual(await page.locator('#edit-input').evaluate(input =>
      [input.value, input.selectionStart, input.selectionEnd, input.selectionDirection]), [first + '\n돌아오는 길', 2, 5, 'backward']);
    assert.equal(await page.locator('#memo-input').inputValue(), '작성 중인 새 메모');
    assert.equal(await page.locator('#reply-input').inputValue(), '창가 쪽 자리');
    assert.equal(await page.locator('#detail-original').textContent(), first);
    await row(second).click();
    assert.equal(await page.locator('#reply-input').inputValue(), '주문 번호를 확인하자');
    await page.locator('#reply-save').click();
    await page.locator('#detail-replies').getByText('주문 번호를 확인하자').waitFor();
    await stored();
    console.log('PASS  drafts survive tab closure with their cursor, location, original text and separate reply targets');
    await page.keyboard.press('Control+k');
    await page.locator('#archive-search').fill('책방');
    await page.locator('#archive-search').press('Enter');
    await page.locator('#match-count').getByText('원문 1/3').waitFor();
    await page.locator('#match-next').click();
    await page.locator('#match-count').getByText('원문 2/3').waitFor();
    assert.equal(await page.evaluate(() => [...CSS.highlights.get('memo-match')][0].toString()), '책방');
    await page.locator('#match-edit').click();
    const input = page.locator('#edit-input');
    assert.deepEqual(await input.evaluate(node => [node.selectionStart, node.selectionEnd]), [6, 8]);
    assert.ok((await input.inputValue()).endsWith('돌아오는 길'));
    await page.keyboard.insertText('서점');
    await page.locator('#match-edit').click();
    await page.locator('#draft-find-status').getByText(/원문과 초안이 달라요/).waitFor();
    assert.equal(await input.evaluate(node => node.selectionStart === node.selectionEnd), true);
    await page.locator('#draft-find-query').fill('서점');
    await page.locator('#draft-find-next').click();
    assert.equal(await input.evaluate(node => node.value.slice(node.selectionStart, node.selectionEnd)), '서점');
    await page.locator('#edit-save').click();
    const edited = first.replace('책방 창가', '서점 창가') + '\n돌아오는 길';
    await page.waitForFunction(text => document.getElementById('detail-original').textContent === text, edited);
    assert.equal(await page.locator('#reply-input').inputValue(), '창가 쪽 자리');
    await page.locator('#archive-search').fill('주문');
    await page.locator('#archive-search').press('Enter');
    await page.locator('#match-count').getByText('답장 1/1').waitFor();
    await page.locator('#match-edit').click();
    assert.equal(await page.locator('#reply-edit-input').evaluate(node => node.value.slice(node.selectionStart, node.selectionEnd)), '주문');
    console.log('PASS  search selects the second source match, maps into a draft, and targets an individual reply');
    await page.locator('#reply-dialog-cancel').click();
    await page.locator('#archive-search').fill('');
    await page.locator('#edit-memo').click();
    await input.fill('복원할 수정 초안');
    await stored();
    const path = await page.locator('#detail-path').textContent();
    await page.evaluate(async path => {
      const {directory} = (await import('./vault.js')).folderConnection();
      const file = await directory.getFileHandle(path);
      const writable = await file.createWritable();
      await writable.write('외부에서 고친 내용');
      await writable.close();
    }, path);
    await page.reload();
    await page.locator('#edit-conflict').waitFor();
    assert.equal(await input.inputValue(), '복원할 수정 초안');
    assert.equal(await page.locator('#edit-conflict-disk').textContent(), '외부에서 고친 내용');

    const password = 'encrypted draft recovery 754';
    await seedEncryptedVault(page, password);
    await page.reload();
    async function unlock() {
      await page.locator('#unlock-password').fill(password);
      await page.locator('#unlock-submit').click();
      await page.locator('#lock-screen').waitFor({state: 'hidden'});
    }
    await unlock();
    await row('책방 입구').click();
    const secret = '잠금 뒤에 복원할 답장 527';
    await page.locator('#reply-input').fill(secret);
    await stored();
    await page.locator('#open-settings').click();
    await page.locator('#lock-vault').click();
    await page.locator('#lock-screen').waitFor();
    assert.equal(await page.locator('#reply-input').inputValue(), '');
    const sessions = await page.evaluate(() => new Promise((resolve, reject) => {
      const open = indexedDB.open('memogochi-editor-drafts');
      open.onsuccess = () => {
        const db = open.result;
        const get = db.transaction('sessions').objectStore('sessions').getAll();
        get.onsuccess = () => {db.close(); resolve(get.result);};
        get.onerror = () => reject(get.error);
      };
      open.onerror = () => reject(open.error);
    }));
    assert.ok(sessions.some(row => row.mode === 'encrypted' && row.contents.ciphertext));
    assert.ok(!JSON.stringify(sessions).includes(secret));
    await page.close();
    page = await session.tab(date);
    await unlock();
    await page.locator('#reply-input:focus').waitFor();
    assert.equal(await page.locator('#reply-input').inputValue(), secret);
    console.log('PASS  restored edits detect external changes and encrypted drafts reopen only after unlock');
  } finally { await page.close(); }
}

async function checkRestartedEditor(session) {
  const page = await session.tab('2031-05-12');
  await page.locator('#lock-screen').waitFor();
  assert.equal(await page.locator('#reply-input').inputValue(), '');
  await page.locator('#unlock-password').fill('encrypted draft recovery 754');
  await page.locator('#unlock-submit').click();
  await page.locator('#reply-input:focus').waitFor();
  assert.equal(await page.locator('#reply-input').inputValue(), '잠금 뒤에 복원할 답장 527');
  console.log('PASS  reopening the browser profile restores the encrypted editor after unlocking');
}

module.exports = {checkEditorRecovery, checkRestartedEditor};
