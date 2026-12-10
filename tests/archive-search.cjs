const assert = require('node:assert/strict');

async function checkArchiveSearch(session) {
  const page = await session.tab('2026-10-23');
  const title = '금요일 회의 준비';
  const line = '예산 검토 회의실을 본관 4층으로 변경했다.';
  async function write(text, reply) {
    await page.locator('#memo-input').fill(text);
    await page.locator('#memo-save').click();
    await page.waitForFunction(value => document.querySelector('#detail-original').textContent === value, text);
    if (reply) {
      await page.locator('#reply-input').fill(reply);
      await page.locator('#reply-save').click();
      await page.locator('#detail-replies').getByText(reply, {exact: true}).waitFor();
    }
  }
  try {
    await write('# ' + title + '\n' + '지난주 진행 사항. '.repeat(35) + '\n' + line, '4층 엘리베이터 공사 중.');
    await write('반납할 책', '도서관 4층 데스크에서 반납한다.');
    await write('건강검진 예약\n접수는 별관 4층에서 한다.');
    await write('출장비 정산');
    await page.reload();
    const input = page.locator('#archive-search');
    const rows = page.locator('.archive-entry');
    await page.locator('#memo-search summary').click();
    await page.keyboard.insertText('4층');
    assert.equal(await input.inputValue(), '4층');
    assert.equal(await page.locator('#memo-count').innerText(), '3');
    assert.equal(await rows.count(), 3);
    const meeting = rows.filter({hasText: line});
    assert.equal(await meeting.locator('.archive-text').innerText(), title);
    await meeting.click();
    assert.equal(await page.locator('#match-count').innerText(), '원문 1/2');
    const highlightedText = () => page.evaluate(() => [...CSS.highlights.get('memo-match')][0].toString());
    assert.equal(await highlightedText(), '4층');
    await page.locator('#match-next').click();
    assert.equal(await page.locator('#match-count').innerText(), '답장 2/2');
    const includePaths = page.getByRole('checkbox', {name: '파일 경로 포함'});
    await includePaths.check();
    assert.equal(await rows.count(), 3);
    await includePaths.uncheck();
    assert.equal(await page.locator('#match-count').innerText(), '답장 2/2');
    assert.equal(await highlightedText(), '4층');
    await page.locator('#detail-close').click();
    assert.equal(await input.inputValue(), '4층');
    await rows.filter({hasText: '도서관 4층 데스크'}).click();
    assert.equal(await page.locator('#match-count').innerText(), '답장 1/1');
    assert.equal(await highlightedText(), '4층');
    await input.fill('없는 층');
    assert.equal(await page.locator('#memo-count').innerText(), '0');
    await page.locator('#memo-search summary').click();
    await page.waitForFunction(() => document.querySelector('#memo-count').textContent === '4');
    assert.equal(await page.locator('#archive-title').innerText(), '최근 메모');
    console.log('PASS  immediate archive search, matching lines, distinct memo count, source and reply navigation');
  } finally { await page.close(); }
}

module.exports = {checkArchiveSearch};
