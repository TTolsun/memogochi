const assert = require('node:assert/strict');

async function openFromWork(session, work, entry) {
  await work.bringToFront();
  // Headless page key events do not trigger browser-level extension shortcuts.
  const [page] = await Promise.all([
    session.context.waitForEvent('page'),
    session.worker.evaluate(async entry => {
      const [source] = await chrome.tabs.query({active: true, lastFocusedWindow: true});
      await openMemo(source, entry);
    }, entry)
  ]);
  return page;
}

async function checkQuickMemo(session) {
  const journal = await session.tab();
  await journal.locator('#memo-input').fill('메모장에서 이어 쓸 초안');
  await journal.getByText('초안 보관됨', {exact: true}).waitFor();
  await journal.close();
  const work = await session.context.newPage();
  await work.goto('data:text/html,<textarea>abcd</textarea>');
  const report = work.locator('textarea');
  await report.focus();
  await report.press('Home');
  await report.press('ArrowRight');
  try {
    const quick = await openFromWork(session, work, 'quick');
    const input = quick.locator('#memo-input');
    await quick.locator('#memo-input:focus').waitFor();
    assert.equal(await input.inputValue(), '');
    await quick.keyboard.insertText('예산 검토');
    await quick.keyboard.press('Enter');
    await quick.keyboard.insertText('견적서 먼저 확인');
    await quick.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const original = proto.createWritable;
      proto.createWritable = function() {
        proto.createWritable = original;
        throw new DOMException('synthetic write failure', 'QuotaExceededError');
      };
    });
    await input.press('Control+Enter');
    await quick.locator('#home-status').filter({hasText: '저장 공간이 부족'}).waitFor();
    assert.equal(await input.inputValue(), '예산 검토\n견적서 먼저 확인');
    await Promise.all([quick.waitForEvent('close'), input.press('Control+Enter')]);
    await work.waitForFunction(() => document.hasFocus());
    assert.equal(await report.evaluate(n => document.activeElement === n && n.selectionStart), 1);
    await work.keyboard.insertText('X');
    assert.equal(await report.inputValue(), 'aXbcd');

    const toolbar = await openFromWork(session, work, 'toolbar');
    await toolbar.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    assert.equal(await toolbar.locator('#memo-input').inputValue(), '메모장에서 이어 쓸 초안');
    assert.equal(await toolbar.locator('.archive-entry').count(), 1);
    await Promise.all([toolbar.waitForEvent('close'), toolbar.locator('#memo-return').click()]);
    await work.waitForFunction(() => document.hasFocus());
    const reopened = await session.tab();
    await reopened.locator('.archive-entry').filter({hasText: '예산 검토'}).click();
    assert.equal(await reopened.locator('#detail-original').textContent(), '예산 검토\n견적서 먼저 확인');
    assert.equal(await reopened.locator('.archive-entry').count(), 2);
    await reopened.close();

    const unfinished = await openFromWork(session, work, 'quick');
    await unfinished.locator('#memo-input').fill('중단한 빠른 메모');
    await unfinished.locator('#draft-status').getByText('초안 보관됨', {exact: true}).waitFor();
    await unfinished.close();
    const resumed = await openFromWork(session, work, 'quick');
    await resumed.locator('#memo-input:focus').waitFor();
    assert.equal(await resumed.locator('#memo-input').inputValue(), '중단한 빠른 메모');
    await work.close();
    await resumed.keyboard.press('Control+Enter');
    await resumed.locator('#home-status').filter({hasText: '메모를 남겼어요'}).waitFor();
    await resumed.locator('#memo-save:enabled').waitFor();
    assert.equal(await resumed.locator('#memo-input').inputValue(), '');
    await resumed.close();
    assert.deepEqual(session.external, []);
    console.log('PASS  quick capture, failed save and retry, toolbar return, original caret and isolated journal draft');
  } finally { await work.close(); }
}

async function checkCaptureSearchEdit(session, {fileMode}) {
  const work = await session.context.newPage();
  try {
    await work.goto('data:text/html,<textarea>abc</textarea>');
    const report = work.locator('textarea');
    await report.focus();
    await report.press('Home');
    await report.press('ArrowRight');
    const quick = await openFromWork(session, work, 'quick');
    await quick.locator('#memo-input:focus').fill('회의 장소는 4층');
    await Promise.all([quick.waitForEvent('close'), quick.keyboard.press('Control+Enter')]);
    await work.waitForFunction(() => document.hasFocus());
    await work.keyboard.insertText('X');
    assert.equal(await report.inputValue(), 'aXbc');

    const journal = await openFromWork(session, work, 'toolbar');
    await journal.locator('#memo-input:focus').waitFor();
    const search = journal.locator('#archive-search');
    const rows = journal.locator('.archive-entry');
    await journal.keyboard.press('Control+k');
    const includePaths = journal.getByRole('checkbox', {name: '파일 경로 포함'});
    assert.equal(await includePaths.isChecked(), false);
    await journal.keyboard.insertText('4층');
    assert.equal(await rows.count(), 1);
    const id = await rows.getAttribute('data-memo-id');
    await search.press('Enter');
    await journal.locator('#match-edit').click();
    const editor = journal.locator('#edit-input:focus');
    assert.equal(await editor.evaluate(n => n.value.slice(n.selectionStart, n.selectionEnd)), '4층');
    await journal.keyboard.insertText('5층');
    if (fileMode) await editor.press('Control+Enter');
    else await journal.locator('#edit-save').click();
    await journal.locator('#detail-status').getByText('원문을 저장했어요.').waitFor();
    assert.equal(await search.inputValue(), '4층');
    assert.equal(await journal.locator('#detail-original').textContent(), '회의 장소는 5층');
    assert.equal(await journal.locator('#match-tools').isHidden(), true);
    assert.equal(await rows.count(), 0);
    assert.equal(await journal.locator('#memo-count').innerText(), '0');
    assert.equal(await journal.locator('#detail-outside-results').isVisible(), true);
    if (fileMode) {
      assert.equal(await editor.inputValue(), '회의 장소는 5층');
      await includePaths.check();
      await includePaths.uncheck();
      assert.equal(await rows.count(), 0);
      assert.equal(await journal.locator('#edit-input').isVisible(), true);
    } else {
      await includePaths.check();
      assert.equal(await search.inputValue(), '4층');
      assert.equal(await journal.locator('#memo-count').innerText(), '1');
      assert.equal(await rows.getAttribute('data-memo-id'), id);
      assert.equal(await rows.locator('.archive-path .snippet-source').innerText(), '파일 경로만 일치');
      assert.equal(await rows.locator('.archive-path mark').innerText(), '4층');
      await includePaths.uncheck();
      assert.equal(await rows.count(), 0);
      await includePaths.check();
      await journal.locator('#memo-search summary').click();
      await journal.locator('#memo-search summary').click();
      assert.equal(await includePaths.isChecked(), false);
      assert.equal(await search.inputValue(), '');
    }
    await search.fill('회의실에 없는 검색어');
    assert.equal(await journal.locator('#detail-dialog').isHidden(), true);
    await journal.close();

    const reopened = await openFromWork(session, work, 'toolbar');
    await reopened.locator('#memo-input:focus').waitFor();
    await reopened.keyboard.press('Control+k');
    await reopened.keyboard.insertText('5층');
    assert.equal(await reopened.locator('.archive-entry').getAttribute('data-memo-id'), id);
    await reopened.keyboard.press('Enter');
    assert.equal(await reopened.locator('#detail-original').textContent(), '회의 장소는 5층');
    await reopened.close();
    console.log('PASS  quick capture, return to work, find by floor and edit the same memo in ' + (fileMode ? 'file' : 'folder') + ' mode');
  } finally { await work.close(); }
}

module.exports = {checkQuickMemo, checkCaptureSearchEdit};
