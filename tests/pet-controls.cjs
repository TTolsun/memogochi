const assert = require('node:assert/strict');

const menus = {
  adopt: 'egg', pet: 'activity', feed: 'food', snack: 'food',
  play: 'activity', explore: 'activity', sleep: 'lamp', newEgg: 'restart'
};

function petButton(page, letter) {
  return page.locator('#pet-' + letter).click();
}

async function liftPet(page) {
  const popover = page.locator('#pet-popover');
  if (await popover.isVisible()) return;
  await page.locator('#pet-expand').click();
  await popover.waitFor();
}

async function layPet(page) {
  await petButton(page, 'c');
  await page.locator('#pet-popover').waitFor({state:'hidden'});
}

async function petAction(page, action, place = 'grass') {
  await liftPet(page);
  const ready = page.locator('#pet-device[aria-busy="false"]');
  const option = page.locator('#pet-menu [data-pet-action="' + action + '"]');
  await ready.waitFor();
  if (await option.isVisible()) await option.click();
  else {
    const category = action === 'pet' && await page.locator('#pet-habitat[data-form="egg"]').count()
      ? 'egg' : menus[action];
    await page.locator('#pet-icon-strip [data-pet-menu="' + category + '"]').click();
    // Bringing an egg runs on the icon tap itself; petting an egg still goes through its menu.
    if (action !== 'adopt') await option.click();
  }
  if (action === 'adopt') {
    await page.locator('#pet-picker [value="classic"]').click();
    await page.locator('#pet-status').getByText(/알을 데려왔어요/).waitFor();
  }
  if (action === 'explore') await page.locator('[data-pet-action="' + place + '"]').click();
  await ready.waitFor();
}

async function finishBallGame(page, catchBall = true) {
  const game = page.locator('#pet-game');
  const poses = [];
  let hits = 0;
  await page.locator('#pet-game[data-phase="ready"]').waitFor();
  await petButton(page, 'b');
  for (let turn = 1; turn <= 3; turn++) {
    await page.locator('#pet-game[data-phase="aim"]').waitFor();
    const direction = await page.locator('#pet-sprite-button').evaluate(async sprite => {
      await Promise.allSettled(sprite.getAnimations().filter(animation => animation instanceof CSSTransition)
        .map(animation => animation.finished));
      const scale = getComputedStyle(sprite).scale;
      if (scale !== 'none') return parseFloat(scale) > 1 ? 'low' : 'high';
      const angle = parseFloat(getComputedStyle(sprite).rotate) || 0;
      return angle < 0 ? 'left' : angle > 0 ? 'right' : 'center';
    });
    poses.push(direction);
    assert.doesNotMatch(await page.locator('#pet-game-message').innerText(), /왼쪽|가운데|오른쪽/);
    let aligned = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      aligned = await game.evaluate((node, pose) => node.dataset.direction === pose, direction);
      if (aligned) break;
      await petButton(page, 'a');
    }
    assert.ok(aligned, 'A cycles through all three directions');
    const catchTurn = Array.isArray(catchBall) ? catchBall[turn - 1] : catchBall;
    if (catchTurn) hits++;
    else await petButton(page, 'a');
    await petButton(page, 'b');
    await page.locator('#pet-habitat:has(#pet-game[data-phase="result"]) #pet-game-ball[data-hit="' + catchTurn + '"]').waitFor();
    await petButton(page, 'b');
  }
  if (hits === 3) assert.ok(poses.some(pose => pose === 'low' || pose === 'high'));
  await page.locator('#pet-game[data-phase="complete"]').waitFor();
  await page.locator('#pet-game-score').getByText('3번 중 ' + hits + '번 받았어요').waitFor();
  await page.locator('#pet-game-message').getByText(hits === 3 ? '세 번 다 받았어요!' : hits ? '함께 공을 주고받았어요.' : '공을 주워 돌아왔어요.').waitFor();
  return poses;
}

async function confirmNewEgg(page) {
  await page.locator('#pet-device[data-mode="confirm"]').waitFor();
  await petButton(page, 'a');
  await petButton(page, 'b');
  await page.locator('#pet-picker [value="classic"]').click();
}

module.exports = {petAction, petButton, liftPet, layPet, finishBallGame, confirmNewEgg};
