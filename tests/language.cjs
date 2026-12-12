const assert = require('node:assert/strict');
const { launch, selectFolder } = require('./browser.cjs');

async function checkLanguage() {
  const session = await launch('', undefined, null);
  try {
    const page = await session.tab(undefined, null);
    await page.locator('#open-settings').click();
    assert.equal(await page.title(), 'Memogochi');
    assert.equal(await page.locator('#settings-language').inputValue(), 'en');
    await page.selectOption('#settings-language', 'ko');
    await page.click('#settings-close');
    assert.equal(await page.title(), '메모고치');
    await selectFolder(page, '설정');
    await page.fill('#memo-input', '설정');
    await page.click('#memo-save');
    await page.click('#toggle-replies');
    await page.locator('#reply-input').waitFor();
    await page.fill('#reply-input', '저장');
    await page.click('#open-settings');
    await page.selectOption('#settings-language', 'en');
    assert.equal(await page.locator('#settings-title').textContent(), 'Settings');
    assert.equal(await page.locator('#storage-location').textContent(), '설정 / jjokmun-vault.json');
    assert.equal(await page.locator('#detail-original').textContent(), '설정');
    assert.equal(await page.locator('#reply-input').inputValue(), '저장');
    assert.equal(await page.locator('#memo-input').getAttribute('placeholder'), 'Write a memo');
    await page.click('#export-backup');
    assert.equal(await page.locator('#password-title').textContent(), 'Export encrypted backup');
    await page.click('#backup-password-cancel');
    await page.click('#settings-close');
    await page.click('#reply-save');
    await page.locator('#detail-replies article').waitFor();
    await page.reload();
    await page.locator('#open-settings').waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'), 'en');
    await page.click('#open-settings');
    await page.selectOption('#settings-language', 'ko');
    await page.reload();
    await page.locator('#open-settings').waitFor();
    assert.equal(await page.locator('#open-settings').innerText(), '설정');
    assert.deepEqual(session.external, []);
    console.log('PASS  English default, live language changes, content preservation and saved preference');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkLanguage };
