const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');

async function checkExternalWorkspace() {
  const session = await launch('');
  try {
    const page = await session.tab(null, null);
    const errors = [];
    page.on('pageerror', error => errors.push(error.stack));
    page.on('dialog', dialog => dialog.accept());
    await require('./file-tab.cjs').openTestFile(page);
    const field = page.locator('#edit-input');
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      window.testTarget = await root.getFileHandle('copy.js', { create: true });
      window.showSaveFilePicker = async () => window.testTarget;
    });
    await field.fill('const n = 1;');
    await page.click('#file-options > summary');
    await page.click('#external-save-as');
    await page.locator('#external-tabs [aria-current]', { hasText: 'copy.js' }).waitFor();
    assert.equal(await page.evaluate(async () => (await window.testTarget.getFile()).text()), 'const n = 1;');
    await field.fill('const n = 2;');
    await page.evaluate(async () => {
      const writer = await window.testTarget.createWritable();
      await writer.write('const n = 3;');
      await writer.close();
      window.dispatchEvent(new Event('focus'));
    });
    await page.waitForFunction(() => document.querySelector('#external-status').textContent.includes('원본이'));
    assert.equal(await field.inputValue(), 'const n = 2;');
    await page.click('#file-options > summary');
    await page.click('#external-save-as');
    await page.locator('#external-error:not(:empty)').waitFor();
    assert.equal(await page.evaluate(async () => (await window.testTarget.getFile()).text()), 'const n = 3;');
    // Returning to the original text does not make an externally changed file safe.
    await field.fill('const n = 1;');
    await page.click('#file-options > summary');
    await page.click('#external-save-as');
    await page.locator('#external-save-as:enabled').waitFor({ state: 'attached' });
    assert.match(await page.innerText('#external-error'), /달라졌습니다/);
    await page.click('#file-options > summary');
    await page.click('#external-reload');
    await page.waitForFunction(() => document.querySelector('#edit-input').value === 'const n = 3;');
    await page.evaluate(async () => {
      const root = await navigator.storage.getDirectory();
      window.copy = await root.getFileHandle('renamed.js', { create: true });
      window.showSaveFilePicker = async () => window.copy;
    });
    await field.fill('const n = 4;');
    await page.keyboard.press('Control+Shift+s');
    await page.locator('#external-tabs [aria-current]', { hasText: 'renamed.js' }).waitFor();
    assert.equal(await page.evaluate(async () => (await window.testTarget.getFile()).text()), 'const n = 3;');
    assert.equal(await page.evaluate(async () => (await window.copy.getFile()).text()), 'const n = 4;');
    await require('./file-tab.cjs').openTestFile(page, 'second.md');
    await page.waitForFunction(() => document.querySelectorAll('#external-tabs > div').length === 2);
    await field.fill('복구 대상');
    await page.click('#file-options > summary');
    await page.click('#external-recover');
    await page.locator('#external-recover[aria-pressed=true]').waitFor({ state: 'attached' });
    await page.click('#memo-tabs > [data-token] button:first-child');
    await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.open('memogochi-external-session');
      req.onsuccess = () => {
        const read = req.result.transaction('session').objectStore('session').get(1);
        read.onsuccess = () => read.result?.tabs[1]?.text === '복구 대상' && !read.result.tabs[0].handle
          ? resolve() : reject(new Error('Unexpected snapshot'));
      };
    }));
    await page.close();
    const next = await session.tab(null, null);
    next.on('dialog', dialog => dialog.accept());
    await next.click('#external-tabs > div:last-child button:first-child');
    await next.locator('#edit-form').waitFor();
    assert.equal(await next.inputValue('#edit-input'), '복구 대상');
    assert.equal(await next.locator('#external-tabs [data-dirty]').count(), 2);
    await next.click('#file-options > summary');
    await next.click('#external-recover');
    await next.locator('#external-recover[aria-pressed=false]').waitFor({ state: 'attached' });
    assert.deepEqual(session.external, []);
    assert.deepEqual(errors, []);
    console.log('PASS  file tabs, Save As, external changes and opt-in recovery');
  } finally {
    await session.context.close();
  }
}

module.exports = { checkExternalWorkspace };
