const assert = require('node:assert/strict');

async function checkMemoZoom(page) {
  const input = page.locator('#memo-input');
  const draft = '배율을 바꿔도 남는 초안';
  await input.fill(draft);
  await input.evaluate(node => node.setSelectionRange(2, 5));
  const initial = await page.evaluate(() => devicePixelRatio);
  const waitForZoom = factor => page.waitForFunction(expected =>
    Math.abs(devicePixelRatio - expected) < 0.01, initial * factor);

  const view = page.locator('.code-surface:has(#memo-input) .cm-content');
  await (await view.count() ? view : input).hover();
  await page.keyboard.down('Control');
  try {
    await page.mouse.wheel(0, -120);
    await waitForZoom(1.1);
    await page.mouse.wheel(0, 120);
    await page.mouse.wheel(0, 120);
    await waitForZoom(0.9);
  } finally {
    await page.keyboard.up('Control');
  }
  for (const [deltaY, factor] of [[-120, 2], [120, 0.5]]) {
    await page.locator('.site-header').evaluate((header, deltaY) => {
      for (let i = 0; i < 12; i++) {
        header.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, ctrlKey: true, deltaY }));
      }
    }, deltaY);
    await waitForZoom(factor);
  }
  await page.keyboard.press('Control+0');
  await waitForZoom(1);
  assert.deepEqual(await input.evaluate(node =>
    [node.value, node.selectionStart, node.selectionEnd, (document.activeElement === node || node.closest('.code-surface')?.matches(':has(.cm-content:focus)'))]), [draft, 2, 5, true]);
  assert.ok(await input.evaluate(node => node.dispatchEvent(
    new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 120 })
  )), 'ordinary scrolling stays available');
  await input.fill('');
  console.log('PASS  Ctrl+wheel zoom and Ctrl+0 preserve the memo draft and selection');
}

module.exports = { checkMemoZoom };
