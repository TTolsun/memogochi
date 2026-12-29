const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkReplyEdit() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    await page.fill('#memo-input', '여행 계획');
    await page.click('#memo-save');
    await page.click('#toggle-replies');
    const rows = page.locator('#detail-replies article');
    for (const text of ['첫 답장', '두 번째 답장']) {
      await page.fill('#reply-input', text);
      await page.press('#reply-input', 'Enter');
      await rows.filter({hasText: text}).waitFor();
    }
    const toggle = page.locator('#toggle-replies');
    const switchMemo = async (title, open) => {
      await page.locator('#memo-tabs button').filter({hasText: title}).click();
      assert.equal(await toggle.getAttribute('aria-expanded'), String(open));
      assert.equal(await page.locator('#thread-content').isVisible(), open);
    };
    await page.click('#new-memo');
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.keyboard.insertText('준비 목록');
    await page.click('#memo-save');
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await switchMemo('여행 계획', true);
    await switchMemo('준비 목록', false);
    await toggle.click();
    await page.fill('#reply-input', '챙길 물건');
    await toggle.click();
    await page.getByText('초안 보관됨', {exact: true}).waitFor();
    await page.reload();
    await toggle.waitFor();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await switchMemo('여행 계획', true);
    await switchMemo('준비 목록', false);
    await toggle.click();
    assert.equal(await page.inputValue('#reply-input'), '챙길 물건');
    await page.fill('#reply-input', '');
    await switchMemo('여행 계획', true);
    const edit = index => rows.nth(index).locator('[data-action="edit"]').click();
    const input = page.locator('#reply-edit-input');
    const selection = () => input.evaluate(node => [node.selectionStart, node.selectionEnd, node.selectionDirection]);
    await edit(0);
    assert.ok(await rows.first().locator('#reply-edit-input:focus').isVisible());
    assert.equal(await rows.first().locator('.reply-body').isVisible(), false);
    const short = await input.boundingBox();
    const long = '산책 코스와 준비물\n'.repeat(100).trim();
    await input.fill(long);
    assert.ok((await input.boundingBox()).height > short.height);
    await input.evaluate(node => node.setSelectionRange(20, 26, 'backward'));
    await page.click('#reply-expand');
    assert.ok(await page.locator('#reply-modal:modal #reply-edit-input:focus').isVisible());
    assert.deepEqual(await selection(), [20, 26, 'backward']);
    assert.ok((await input.boundingBox()).height > 420);
    await page.setViewportSize({width: 390, height: 540});
    for (const id of ['reply-expand', 'reply-dialog-confirm', 'reply-dialog-cancel']) {
      const box = await page.locator('#' + id).boundingBox();
      assert.ok(box.y >= 0 && box.y + box.height <= 540 && box.x + box.width <= 390);
    }
    await input.press('Escape');
    assert.ok(await rows.first().locator('#reply-edit-input:focus').isVisible());
    assert.deepEqual(await selection(), [20, 26, 'backward']);
    await edit(1);
    await input.fill('다른 초안');
    await edit(0);
    assert.equal(await input.inputValue(), long);
    await page.getByText('초안 보관됨', {exact: true}).waitFor();
    await page.reload();
    await rows.first().locator('#reply-edit-input:focus').waitFor();
    assert.equal(await input.inputValue(), long);
    await page.click('#reply-expand');
    await page.click('#reply-dialog-confirm');
    await page.locator('#reply-dialog').waitFor({state: 'hidden'});
    assert.equal(await rows.first().locator('.reply-original').textContent(), long);
    await edit(1);
    assert.equal(await input.inputValue(), '다른 초안');
    await input.press('Escape');
    assert.equal(await rows.last().locator('.reply-original').textContent(), '두 번째 답장');
    await edit(1);
    await input.fill('바로 저장한 답장');
    await input.press('Control+End');
    await input.press('x');
    await page.click('#reply-expand');
    await input.press('Control+z');
    assert.equal(await input.inputValue(), '바로 저장한 답장');
    await page.click('#reply-expand');
    await input.press('Control+s');
    await page.locator('#reply-dialog').waitFor({state: 'hidden'});
    assert.equal(await rows.last().locator('.reply-original').textContent(), '바로 저장한 답장');
    assert.deepEqual(session.external, []);
    console.log('PASS  inline and expanded replies preserve selection, drafts and mobile actions');
  } finally {
    await session.context.close();
  }
}

async function checkThreadRestart(profile) {
  const { seedEncryptedVault } = require('./legacy-vault.cjs');
  const password = 'test thread restart 731';
  const title = '다시 열어 볼 메모';
  async function unlock(page) {
    await page.fill('#unlock-password', password);
    await page.click('#unlock-submit');
    await page.locator('.archive-entry').filter({hasText: title}).click();
  }
  let session = await launch(profile);
  try {
    const page = await session.tab(null);
    await page.locator('#memo-form .cm-content:focus').waitFor();
    await page.keyboard.insertText(title);
    await page.click('#memo-save');
    await page.click('#toggle-replies');
  } finally { await session.context.close(); }

  session = await launch(profile);
  try {
    const page = await session.tab(null);
    await page.locator('#thread-content').waitFor();
    await page.click('#toggle-replies');
    await seedEncryptedVault(page, password);
    await page.reload();
    await unlock(page);
    assert.equal(await page.isVisible('#thread-content'), false);
    await page.click('#toggle-replies');
    await page.waitForFunction(() => Object.keys(localStorage).some(key =>
      key.endsWith('.threads') && JSON.parse(localStorage[key])?.ciphertext));
  } finally { await session.context.close(); }

  session = await launch(profile);
  try {
    const page = await session.tab(null, null);
    await unlock(page);
    await page.locator('#thread-content').waitFor();
    assert.deepEqual(session.external, []);
    console.log('PASS  reply visibility survives browser restarts and encrypted vault unlock');
  } finally { await session.context.close(); }
}

module.exports = { checkReplyEdit, checkThreadRestart };
