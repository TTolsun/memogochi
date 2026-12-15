const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');
const { seedEncryptedVault } = require('./legacy-vault.cjs');

async function saved(page, text) {
  await page.waitForFunction(value => document.querySelector('#detail-original').textContent === value
    && !document.querySelector('#edit-save').disabled && !document.querySelector('#memo-save').disabled, text);
  assert.equal(await page.locator('#save-state').textContent(), '저장 완료');
}

async function fileText(page) {
  return page.evaluate(async () => {
    const { directory } = (await import('./vault.js')).folderConnection();
    const file = await directory.getFileHandle(document.querySelector('#detail-path').textContent);
    return (await file.getFile()).text();
  });
}

async function checkWorkspace() {
  const session = await launch('');
  const errors = [];
  try {
    const page = await session.tab(null, null);
    page.on('pageerror', error => errors.push(error.message));
    const edit = page.locator('#edit-input');
    const first = '기획 회의\n회의실 4층\nA.B A.B AxB';
    const other = '다음 주에 다시 읽어 볼 문장';
    const tabs = page.locator('.memo-tab');
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    await page.fill('#memo-input', first);
    await page.keyboard.press('Control+s');
    await saved(page, first);
    await page.locator('.code-surface:has(#edit-input) .cm-content:focus').waitFor();
    assert.equal(await fileText(page), first);
    // Returning to the old text while a save is pending is itself an edit.
    await page.evaluate(() => {
      const proto = FileSystemFileHandle.prototype;
      const original = proto.createWritable;
      proto.createWritable = async function(...args) {
        proto.createWritable = original;
        await new Promise(resolve => { window.resumeSave = resolve; });
        return original.apply(this, args);
      };
    });
    await edit.fill(first + ' 변경');
    await edit.press('Control+s');
    await page.waitForFunction(() => Boolean(window.resumeSave));
    await edit.fill(first);
    await page.evaluate(() => window.resumeSave());
    await page.locator('#edit-save:enabled').waitFor();
    assert.equal(await fileText(page), first + ' 변경');
    assert.equal(await edit.inputValue(), first);
    assert.equal(await page.innerText('#save-state'), '수정 중');
    await edit.press('Control+s');
    await saved(page, first);
    console.log('PASS  reverting the text while a write is pending keeps the unsaved edit');
    assert.equal(await page.locator('#memo-input').isVisible(), false);
    assert.match(await page.innerText('#text-stats'), /3줄/);
    await page.click('#pin-memo');
    await page.keyboard.press('Control+Alt+m');
    await page.fill('#memo-input', other);
    await page.keyboard.press('Control+Enter');
    await saved(page, other);
    assert.equal(await tabs.count(), 2);
    assert.equal(await page.locator('.archive-entry').first().locator('.archive-text').innerText(), '기획 회의');
    await page.keyboard.press('Control+Alt+ArrowLeft');
    assert.equal(await edit.inputValue(), first);
    await edit.fill(first + ' 초안');
    await edit.evaluate(input => input.setSelectionRange(3, 5));
    await tabs.last().locator('button').first().click();
    assert.equal(await edit.inputValue(), other);
    await page.locator('.memo-tab [data-dirty]').click();
    assert.deepEqual(await edit.evaluate(input => [input.selectionStart, input.selectionEnd]), [3, 5]);
    // Closing an unsaved tab asks first; cancelling keeps the tab and its text.
    await page.locator('.memo-tab [aria-current] + button').click();
    await page.locator('#close-tab-dialog[open]').waitFor();
    await page.click('#close-tab-cancel');
    assert.equal(await tabs.count(), 2);
    assert.equal(await edit.inputValue(), first + ' 초안');
    await tabs.last().locator('button').first().click();
    assert.equal(await edit.inputValue(), other);
    await page.locator('.archive-entry[data-pinned]').click();
    assert.equal(await edit.inputValue(), first + ' 초안');
    assert.equal(await fileText(page), first);
    await page.click('#focus-mode');
    assert.equal(await page.locator('#memo-archive').isVisible(), false);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#memo-archive').isVisible());
    console.log('PASS  single editor, pinned order, tab switching, close and reopen with an unsaved selection, focus mode');

    await page.keyboard.press('Control+h');
    await page.fill('#find-text', 'A.B');
    await page.fill('#replace-text', '$1');
    await page.click('#find-next');
    await page.click('#replace-one');
    assert.equal(await edit.inputValue(), first.replace('A.B', '$1') + ' 초안');
    await page.click('#replace-all');
    assert.equal(await edit.inputValue(), first.replaceAll('A.B', '$1') + ' 초안');
    await page.keyboard.press('Control+z');
    const updated = first.replace('A.B', '$1') + ' 초안';
    assert.equal(await edit.inputValue(), updated);
    await page.keyboard.press('Escape');
    await edit.press('Control+s');
    await saved(page, updated);
    assert.equal(await fileText(page), updated);
    await page.click('#toggle-replies');
    await page.fill('#reply-input', '금요일 오전 열 시');
    await page.click('#reply-save');
    await page.locator('#detail-replies article').waitFor();
    await page.click('#toggle-replies');
    await page.keyboard.press('Control+k');
    const query = page.locator('#archive-search');
    await query.fill('"회의 4층"');
    assert.equal(await page.locator('.archive-entry').count(), 0);
    await query.fill('회의 4층 금요일');
    assert.equal(await page.locator('.archive-entry').count(), 1);
    await edit.press('Control+h');
    await page.fill('#find-text', '회의');
    await query.press('Enter');
    assert.equal(await page.isVisible('#editor-find'), false);
    await page.click('#match-edit');
    assert.equal(await edit.evaluate(input => input.value.slice(input.selectionStart, input.selectionEnd)), '회의');
    await page.click('#match-next');
    assert.equal(await page.innerText('#match-count'), '원문 2/2');
    assert.ok(await page.isVisible('#detail-original'));
    await page.click('#match-edit');
    assert.equal(await edit.evaluate(input => input.selectionStart), updated.lastIndexOf('회의'));
    await query.fill('');
    await page.click('#show-preview');
    assert.ok(await page.locator('#detail-preview:visible, #detail-original:visible').count());
    await page.click('#open-find');
    await page.locator('#find-text:focus').waitFor();
    await page.click('#close-find');
    await page.reload();
    await edit.waitFor();
    assert.equal(await tabs.count(), 2);
    assert.equal(await edit.inputValue(), updated);
    assert.equal(await page.getAttribute('#pin-memo', 'aria-pressed'), 'true');
    console.log('PASS  literal replace, native undo, disk contents, multi-word body and reply search, preview and reopening');

    const peer = await session.tab(null, null);
    const external = updated + ' 다른 창 수정';
    await peer.fill('#edit-input', external);
    await peer.keyboard.press('Control+s');
    await saved(peer, external);
    await page.waitForFunction(value => document.querySelector('#edit-input').value === value, external);
    await edit.fill('이 창에서 작성 중');
    await peer.fill('#edit-input', external + ' 2');
    await peer.keyboard.press('Control+s');
    await saved(peer, external + ' 2');
    await page.waitForFunction(value => document.querySelector('#detail-original').textContent === value, external + ' 2');
    assert.equal(await edit.inputValue(), '이 창에서 작성 중');
    await edit.press('Control+s');
    await page.locator('#edit-conflict').waitFor();
    assert.equal(await fileText(page), external + ' 2');
    await page.click('#use-disk-edit');
    assert.equal(await edit.inputValue(), external + ' 2');
    await page.setViewportSize({width: 360, height: 710});
    await page.locator('body.list-hidden').waitFor();
    await page.click('#sidebar-toggle');
    await page.locator('.archive-entry').last().click();
    assert.equal(await edit.inputValue(), other);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.setViewportSize({width: 1280, height: 800});
    const long = '긴 메모\n' + '행복한 하루\n'.repeat(100) + '마지막 줄';
    await edit.fill(long);
    await edit.press('Control+Home');
    await edit.press('Control+f');
    await page.fill('#find-text', '마지막');
    await page.click('#find-next');
    await page.waitForFunction(() => document.querySelector('#edit-input').scrollTop > 0);
    await page.keyboard.press('Escape');
    await page.getByText('초안 보관됨', {exact: true}).waitFor();
    await page.reload();
    await edit.waitFor();
    assert.equal(await edit.inputValue(), long);
    assert.equal(await fileText(page), other);
    await edit.press('Control+s');
    await saved(page, long);
    await peer.close();
    await seedEncryptedVault(page, 'test-only-password');
    await page.locator('#new-memo').waitFor({state: 'hidden'});
    await page.locator('.archive-entry').first().click();
    await page.click('#pin-memo');
    await edit.fill('암호화한 비공개 초안');
    await edit.press('Control+f');
    await page.fill('#find-text', '비공개');
    await page.getByText('초안 보관됨', {exact: true}).waitFor();
    await page.click('#open-settings');
    await page.click('#lock-vault');
    await page.locator('#lock-screen').waitFor();
    assert.equal(await tabs.count(), 0);
    assert.equal(await page.inputValue('#find-text'), '');
    assert.equal(await page.inputValue('#edit-input'), '');
    assert.equal(await page.evaluate(() => JSON.stringify(localStorage).includes('비공개')), false);
    await page.fill('#unlock-password', 'test-only-password');
    await page.click('#unlock-submit');
    await edit.waitFor();
    assert.equal(await edit.inputValue(), '암호화한 비공개 초안');
    assert.equal(await page.getAttribute('#pin-memo', 'aria-pressed'), 'false');
    console.log('PASS  long memo find, draft recovery, encrypted locking clears tabs, pins, query and editor');
    await page.click('#open-settings');
    await page.selectOption('#workspace-layout', 'journal');
    await page.reload();
    await page.locator('#unlock-password').waitFor();
    await page.fill('#unlock-password', 'test-only-password');
    await page.click('#unlock-submit');
    await page.locator('#edit-input').waitFor();
    assert.equal(await page.isVisible('#desk'), false);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  clean editor refresh, concurrent draft conflict, mobile sidebar and optional journal');
  } finally {
    await session.context.close();
  }
}

async function tabNames(page) {
  return page.locator('.memo-tab button:first-child').allInnerTexts();
}

// The dialog's close event, and so the tab change, arrives in a later task than the click.
async function expectTabs(page, names) {
  await page.waitForFunction(expected => JSON.stringify(Array.from(
    document.querySelectorAll('.memo-tab button:first-child'), button => button.textContent)) === expected,
  JSON.stringify(names));
}

async function closeWith(page, choice) {
  await page.locator('#close-tab-dialog[open]').waitFor();
  await page.click('#close-tab-' + choice);
}

// New memos behave like Notepad++ buffers: several can be open, each survives a reload,
// and closing an unsaved one asks to save, discard or cancel.
async function checkEditorTabs() {
  const session = await launch('');
  const errors = [];
  try {
    const page = await session.tab(null, null);
    page.on('pageerror', error => errors.push(error.message));
    const compose = page.locator('#memo-input');
    const edit = page.locator('#edit-input');
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    await compose.fill('첫 번째 새 메모');
    await page.keyboard.press('Control+n');
    assert.equal(await compose.inputValue(), '');
    assert.deepEqual(await tabNames(page), ['새 메모', '새 메모 2']);
    await page.keyboard.press('Control+n');
    assert.deepEqual(await tabNames(page), ['새 메모', '새 메모 2'], 'an empty new memo is reused');
    await compose.fill('두 번째 새 메모');
    await page.locator('.memo-tab button').first().click();
    assert.equal(await compose.inputValue(), '첫 번째 새 메모');
    assert.equal(await page.locator('.memo-tab [data-dirty]').count(), 2);
    await page.getByText('초안 보관됨', {exact: true}).waitFor();
    await page.reload();
    await compose.waitFor();
    assert.deepEqual(await tabNames(page), ['새 메모', '새 메모 2']);
    assert.equal(await compose.inputValue(), '첫 번째 새 메모');
    console.log('PASS  several new-memo tabs, reuse of an empty one, draft recovery of each');

    await page.locator('.memo-tab [aria-current] + button').click();
    await closeWith(page, 'discard');
    await expectTabs(page, ['새 메모 2']);
    assert.equal(await compose.inputValue(), '두 번째 새 메모');
    await page.locator('.memo-tab').first().click({button: 'middle'});
    await closeWith(page, 'save');
    await page.locator('.archive-entry').first().waitFor();
    assert.equal(await page.locator('.archive-entry').count(), 1);
    assert.match(await page.locator('.archive-entry .archive-text').innerText(), /두 번째 새 메모/);
    await expectTabs(page, ['새 메모']);
    assert.equal(await compose.inputValue(), '');
    console.log('PASS  closing an unsaved new memo discards it or saves it as a memo');

    await page.locator('.archive-entry').first().click();
    assert.equal(await edit.inputValue(), '두 번째 새 메모');
    await edit.fill('두 번째 새 메모 고침');
    await page.keyboard.press('Control+w');
    await closeWith(page, 'discard');
    await expectTabs(page, ['새 메모']);
    await page.keyboard.press('Control+Shift+T');
    assert.equal(await edit.inputValue(), '두 번째 새 메모');
    assert.equal(await page.innerText('#save-state'), '저장 완료');
    const strip = await page.locator('#memo-tabs').boundingBox();
    await page.mouse.dblclick(strip.x + strip.width - 4, strip.y + strip.height / 2);
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    assert.equal(await page.locator('.memo-tab').count(), 2);
    assert.deepEqual(errors, []);
    assert.deepEqual(session.external, []);
    console.log('PASS  Ctrl+W discards an edit, Ctrl+Shift+T reopens the tab, double-click opens a new memo');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkWorkspace, checkEditorTabs };
if (require.main === module) {
  checkWorkspace().then(checkEditorTabs).catch(error => { console.error(error); process.exitCode = 1; });
}
