const assert = require('node:assert/strict');
const { launch } = require('./browser.cjs');
const { liftPet } = require('./pet-controls.cjs');

async function checkPixels() {
  const { PET_FORMS } = await import('../extension/pet.js');
  const { PIXEL_POSES } = await import('../extension/pixel-poses.js');
  const { readFileSync } = require('node:fs');
  const portraits = new Set();
  for (const form of PET_FORMS.slice(1)) {
    const base = __dirname + '/../extension/art/' + form;
    const portrait = readFileSync(base + '.png');
    assert.equal(portrait.readUInt32BE(16), 32);
    assert.equal(portrait.readUInt32BE(20), 32);
    portraits.add(portrait.toString('base64'));
    const atlas = readFileSync(base + '-frames.png');
    assert.equal(atlas.readUInt32BE(16), 128);
    assert.equal(atlas.readUInt32BE(20), 32 * PIXEL_POSES.length);
  }
  assert.equal(portraits.size, 156);
  const { context, tab, external } = await launch('');
  try {
    const page = await tab();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    const now = Date.UTC(2050, 1, 1, 4);
    await page.clock.setFixedTime(now);
    await liftPet(page);
    const egg = page.locator('[data-pet-menu="egg"]');
    const picker = page.locator('#pet-picker');
    await egg.click();
    await picker.waitFor();
    assert.equal(await picker.locator('[data-family]').count(), 9);
    for (const colorScheme of ['light', 'dark']) {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize({ width: colorScheme === 'light' ? 1280 : 320, height: 760 });
      await picker.evaluate(async dialog => {
        await Promise.all([...dialog.querySelectorAll('img')].map(img => img.decode()));
        if (dialog.scrollWidth > dialog.clientWidth) throw new Error('Starter picker overflow');
      });
      if (process.env.PIXEL_SHOTS) await picker.screenshot({ path: 'docs/evolution/picker-' + colorScheme + '.png' });
    }
    await page.keyboard.press('Escape');
    await picker.waitFor({state: 'hidden'});
    assert.ok(!await page.evaluate(async () => (await (await import('./vault.js')).transact()).pet));
    await page.setViewportSize({ width: 1280, height: 840 });
    await egg.click();
    await picker.locator('[data-family="fold"]').click();
    await page.locator('#pet-status').getByText(/알을 데려왔어요/).waitFor();
    await page.clock.setFixedTime(now + 120100);
    await page.reload();
    await liftPet(page);
    await page.locator('[data-form="fold-baby"] canvas:visible').waitFor();
    assert.equal(await page.locator('#pet-lcd-name').innerText(), '꼬깃이');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const canvas = page.locator('#pet-sprite-button canvas');
    const frame = await canvas.evaluate(el => el.toDataURL());
    await page.waitForFunction(before => document.querySelector('#pet-sprite-button canvas').toDataURL() !== before, frame);
    if (process.env.PIXEL_SHOTS) await page.locator('#pet-device').screenshot({ path: 'docs/evolution/pixel-device.png' });
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log('PASS  nine starters, picker cancellation, light/dark fit, hatch, animated sprite and offline use');
  } finally {
    await context.close();
  }
}

module.exports = { checkPixels };
if (require.main === module) checkPixels();
