const assert = require('node:assert/strict');

const folder = '오프라인 메모 연결';
const quote = '출시 결정\n금요일에 출시하기로 했다.';
const draft = '# 후속 회의\n지난 결정 참고';
const source = '# 후속 회의';

async function dragText(page, target, text) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  const client = await page.context().newCDPSession(page);
  try {
    for (const type of ['dragEnter', 'dragOver', 'drop']) {
      await client.send('Input.dispatchDragEvent', { type, x: box.x + 8, y: box.y + box.height / 2,
        data: { items: [{ mimeType: 'text/plain', data: text }], dragOperationsMask: 1 } });
    }
  } finally { await client.detach(); }
}

async function checkCapture(session) {
  await session.context.setOffline(true);
  const page = await session.tab('2031-05-12', folder);
  try {
    const input = page.locator('#memo-input');
    await dragText(page, input, '입력란에는 이 문장만 삽입');
    assert.equal(await input.inputValue(), '입력란에는 이 문장만 삽입');
    assert.equal(await page.locator('#memo-count').textContent(), '0');
    await input.fill(draft);
    await input.evaluate(node => node.setSelectionRange(2, 5, 'backward'));
    await dragText(page, page.locator('#capture-drop'), quote);
    const open = page.locator('#home-status button');
    await open.click();
    assert.equal(await page.locator('#detail-original').textContent(), quote);
    const quotePath = await page.locator('#detail-path').textContent();
    assert.ok(quotePath.endsWith('.md'));
    await page.locator('#capture-return').click();
    assert.deepEqual(await input.evaluate(node => [document.activeElement === node, node.value,
      node.selectionStart, node.selectionEnd, node.selectionDirection]), [true, draft, 2, 5, 'backward']);

    // Give another memo the same title, and import an old file while editing the first draft.
    await page.locator('#capture-drop').evaluate(node => {
      const transfer = new DataTransfer();
      transfer.items.add(new File(['# 출시 결정\n지난해에는 보류했다.'], '예전 결정.md', { lastModified: Date.UTC(2020, 2, 2, 3) }));
      transfer.items.add(new File(['추가 안건'], '안건.md'));
      node.dispatchEvent(new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true }));
    });
    await open.filter({ hasText: '예전 결정.md' }).click();
    assert.equal(await page.locator('#detail-date').getAttribute('datetime'), '2020-03-02');
    await page.locator('#capture-return').click();
    await open.filter({ hasText: '안건.md' }).click();
    assert.equal(await page.locator('#detail-original').textContent(), '추가 안건');
    await page.locator('#capture-return').click();
    await input.press('Control+End');
    await input.press('End');
    await page.keyboard.insertText(' [[출시');
    const choices = page.locator('#memo-link-options [role="option"]');
    assert.equal(await choices.count(), 2);
    assert.ok((await choices.allTextContents()).some(text => text.includes('예전 결정.md')));
    await input.press('Control+a');
    await page.locator('#memo-link-options').waitFor({ state: 'hidden' });
    await input.press('ArrowRight');
    await choices.first().waitFor();
    await choices.filter({ hasNotText: '예전 결정.md' }).click();
    assert.ok((await input.inputValue()).endsWith('[[' + quotePath + '|출시 결정]]'));
    await page.locator('#memo-save').click();
    const link = page.locator('#detail-preview button.markdown-link');
    await link.waitFor();
    const body = await page.locator('#detail-original').textContent();
    assert.ok(body.startsWith(draft));
    await link.click();
    assert.equal(await page.locator('#detail-original').textContent(), quote);
    assert.equal(await page.locator('#backlink-list button').textContent(), '후속 회의');
    await page.locator('#backlink-list button').click();
    assert.equal(await page.locator('#detail-original').textContent(), body);
    await page.locator('#edit-memo').click();
    const edit = page.locator('#edit-input');
    await edit.fill(body + '\n편집 중');
    await edit.evaluate(node => node.setSelectionRange(1, 4));
    await dragText(page, page.locator('#capture-drop'), '별도 자료');
    await open.click();
    await page.locator('#capture-return').click();
    assert.deepEqual(await edit.evaluate(node => [document.activeElement === node, node.value, node.selectionStart, node.selectionEnd]),
      [true, body + '\n편집 중', 1, 4]);
    await page.locator('#edit-cancel').click();
    await page.waitForFunction(() => document.querySelector('#draft-status').textContent === '');
    assert.deepEqual(session.external, []);
    console.log('PASS  offline text and file drops, preserved cursors and drafts, same-title suggestions and two-way navigation');
  } finally { await page.close(); }
}

async function checkReopenedLinks(session) {
  await session.context.setOffline(true);
  const page = await session.tab('2031-05-13', folder);
  try {
    const sourceRow = page.locator('#archive-list button').filter({ has: page.getByText('후속 회의', { exact: true }) });
    if (await sourceRow.getAttribute('aria-expanded') !== 'true') await sourceRow.click();
    await page.locator('#detail-preview button.markdown-link').click();
    assert.equal(await page.locator('#detail-original').textContent(), quote);
    const targetId = await page.locator('#archive-list [aria-current]').getAttribute('data-memo-id');
    await page.locator('#backlink-list button').click();
    await page.locator('#edit-memo').click();
    const edit = page.locator('#edit-input');
    await edit.fill(source + '\n[[예전 결정.md|이전 표시 이름]] 뒤의 문장');
    await edit.press('Control+End');
    await edit.evaluate(node => {
      const caret = node.value.indexOf(' 결정.md');
      node.setSelectionRange(caret, caret);
    });
    await edit.press('ArrowRight');
    await page.locator('#edit-link-options [role="option"]').first().waitFor();
    await edit.press('Enter');
    assert.equal(await edit.inputValue(), source + '\n[[예전 결정.md|출시 결정]] 뒤의 문장');
    await page.locator('#edit-save').click();
    await page.locator('#edit-form').waitFor({ state: 'hidden' });
    await page.locator('#detail-preview button.markdown-link').click();
    assert.equal(await page.locator('#detail-path').textContent(), '예전 결정.md');
    assert.equal(await page.locator('#backlink-list button').textContent(), '후속 회의');
    await page.locator('#archive-list [data-memo-id="' + targetId + '"]').click();
    assert.equal(await page.locator('#backlinks').isVisible(), false);
    await sourceRow.click();
    await page.locator('#edit-memo').click();
    await edit.fill(source + '\n`[[예전 결정]]`\n\n```\n[[예전 결정]]\n```\n[[출시 결정]]');
    await page.locator('#edit-save').click();
    await page.locator('#edit-form').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#detail-preview button.markdown-link').count(), 0);
    await page.locator('#archive-list button').filter({ has: page.getByText('예전 결정.md', { exact: true }) }).click();
    assert.equal(await page.locator('#backlinks').isVisible(), false);
    assert.deepEqual(session.external, []);
    console.log('PASS  offline restart preserves links, and editing a reference moves the backlink to the new target');
  } finally { await page.close(); }
}

module.exports = { checkCapture, checkReopenedLinks };
