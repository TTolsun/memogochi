const assert = require('node:assert/strict');
const { launch, selectFolder } = require('./browser.cjs');

async function checkMemoLocation() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const location = page.locator('#memo-location');
    const save = async text => {
      await page.fill('#memo-input', text);
      await page.keyboard.press('Control+s');
      await page.locator('#save-state').filter({ hasText: '저장 완료' }).waitFor();
    };
    await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
    assert.equal(await location.textContent(), '아직 저장하지 않음');
    assert.ok(await location.isDisabled());
    await save('기기 안의 메모');
    assert.equal(await location.textContent(), '이 기기 프로필');
    assert.ok(await location.isDisabled());

    await selectFolder(page, 'location-test');
    await save('저장 문서');
    const expected = 'location-test/' + await page.textContent('#detail-path');
    assert.equal(await location.textContent(), expected);
    assert.match(expected, /\.md$/);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async value => { window.copied = value; } } });
    });
    await location.click();
    assert.equal(await page.evaluate(() => window.copied), expected);
    await page.click('#new-memo');
    await location.filter({ hasText: '아직 저장하지 않음' }).waitFor();
    assert.ok(!(await location.getAttribute('title')).includes(expected));
    await page.locator('.memo-tab button').first().click();
    await location.filter({ hasText: expected }).waitFor();

    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      const file = await root.getFileHandle('location-vault.json', { create: true });
      window.showSaveFilePicker = async () => file;
    });
    await page.click('#open-settings');
    await page.click('#settings-create-vault-file');
    await page.click('#folder-switch-fresh');
    await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
    await save('저장소 안에 둔 메모');
    assert.equal(await location.textContent(), '저장소 · location-vault.json');
    await location.click();
    assert.equal(await page.evaluate(() => window.copied), 'location-vault.json');
    console.log('PASS  memo location follows profile, folder, unsaved tabs and standalone vault');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkMemoLocation };
