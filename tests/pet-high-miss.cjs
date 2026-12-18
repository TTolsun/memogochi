const assert = require('node:assert/strict');
const {petAction, petButton} = require('./pet-controls.cjs');

async function checkHighMiss(session) {
  const page = await session.tab(undefined, 'test-vault', 'pet');
  try {
    await page.setViewportSize({width: 320, height: 640});
    await page.clock.setFixedTime(new Date('2050-01-01T12:00:00+09:00'));
    // The first catch unlocks a low target on throw two.
    await page.addInitScript(() => { Math.random = () => 0; });
    const forms = await page.evaluate(async () => {
      const {PET_FORM_DETAILS} = await import('./pet.js');
      return Object.keys(PET_FORM_DETAILS).filter(form => PET_FORM_DETAILS[form].stage > 0);
    });
    for (const form of forms) {
      await page.evaluate(async form => {
        const {applyPetAction, PET_FORM_DETAILS} = await import('./pet.js');
        const {transact} = await import('./vault.js');
        const seed = {};
        applyPetAction(seed, 'adopt', Date.now());
        const discovered = [];
        for (let key = form; key; key = PET_FORM_DETAILS[key].parent) discovered.unshift(key);
        await transact(state => {
          state.pet = {...seed.pet, form, lineage: PET_FORM_DETAILS[form].lineage, discovered};
        });
      }, form);
      await page.reload();
      await petAction(page, 'play');
      await petButton(page, 'b');
      await petButton(page, 'b');
      await petButton(page, 'b');
      await page.locator('#pet-game[data-target="low"] [data-ball-direction="high"]').click();
      await page.emulateMedia({reducedMotion: 'no-preference'});
      await petButton(page, 'b');
      const scene = page.locator('#pet-habitat[data-high-miss]');
      await scene.waitFor();
      await page.locator('#pet-pixels:visible').waitFor();
      const pose = await scene.getAttribute('data-high-miss');
      if (form === 'fire-runner') assert.equal(pose, 'play');
      if (form === 'fire-scout') assert.equal(pose, 'explore');
      assert.ok(!await page.locator('#pet-game-lanes').isVisible());
      const sample = ms => scene.evaluate((habitat, ms) => {
        const stage = habitat.querySelector('.pet-stage');
        const motions = stage.getAnimations({subtree: true});
        for (const motion of motions) { motion.pause(); motion.currentTime = ms; }
        const box = habitat.getBoundingClientRect();
        const panelTop = habitat.querySelector('#pet-game').getBoundingClientRect().top;
        const items = ['#pet-pixels', '#pet-game-ball'].map(id => habitat.querySelector(id).getBoundingClientRect());
        return {
          count: motions.length,
          visible: items.every(r => r.width > 0 && r.height > 0 && r.top >= box.top - 1 && r.bottom <= Math.min(box.bottom, panelTop) + 1
            && r.left >= box.left - 1 && r.right <= box.right + 1),
          facing: getComputedStyle(stage.querySelector('#pet-sprite-button')).transform,
          positions: items.map(r => [r.x, r.y, r.width, r.height])
        };
      }, ms);
      for (const ms of [0, 230, 440, 550, 680]) {
        const frame = await sample(ms);
        assert.ok(frame.count >= 2 && frame.visible, form + ' at ' + ms + 'ms');
      }
      const end = await sample(850);
      await page.emulateMedia({reducedMotion: 'reduce'});
      const still = await sample(0);
      assert.equal(still.count, 0, form);
      assert.ok(still.visible, form);
      assert.equal(still.facing, end.facing, form + ' keeps its orientation with reduced motion');
      assert.deepEqual(still.positions, end.positions, form + ' keeps the final pose with reduced motion');
      await page.emulateMedia({reducedMotion: 'no-preference'});
      await page.keyboard.press('b');
      await page.locator('#pet-game[data-phase="aim"]').waitFor();
      assert.equal(await scene.count(), 0, 'the next throw clears the reaction immediately');
      await page.emulateMedia({reducedMotion: 'reduce'});
    }
    console.log('PASS  high misses for ' + forms.length + ' playable forms at 320px, reduced-motion poses and immediate next throw');
  } finally { await page.close(); }
}

module.exports = {checkHighMiss};
