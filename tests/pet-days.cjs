const assert = require('node:assert/strict');
const {petAction, petButton, liftPet, finishBallGame} = require('./pet-controls.cjs');

async function checkGardenDays(session) {
  const day = 24 * 60 * 60_000;
  const first = Date.parse('2040-04-10T23:50:00+09:00');
  const page = await session.tab();
  const memory = page.locator('#pet-remember');
  let peer;
  const visit = async (elapsed, target = page) => {
    await target.clock.setFixedTime(first + elapsed);
    await target.reload();
    await liftPet(target);
    await target.locator('#pet-device[aria-busy="false"]').waitFor();
  };
  const walk = async place => {
    await petAction(page, 'explore', place);
    const item = await page.locator('#pet-habitat').getAttribute('data-discovery');
    await page.locator('#pet-effect img[src="art/finds/' + item + '.png"]').evaluate(img => img.decode());
    const detail = await page.evaluate(async key => (await import('./pet-finds.js')).FINDS[key], item);
    assert.equal(detail.place, place);
    assert.ok((await page.locator('#pet-status').innerText()).includes(detail.name));
    return detail.name;
  };
  const play = async catches => {
    await petAction(page, 'play');
    const poses = await finishBallGame(page, catches);
    await petButton(page, 'b');
    return poses;
  };
  try {
    await visit(0);
    await petAction(page, 'adopt');
    await visit(2 * 60_000);
    await walk('grass');
    await page.evaluate(() => { Math.random = () => 0; });
    const firstGift = await walk('water');
    assert.equal(await memory.isVisible(), false);
    await play([true, false, true]);

    const skippedDay = await page.evaluate(async now => {
      const {rememberedFind} = await import('./pet-finds.js');
      const {petView} = await import('./pet.js');
      const {pet} = await (await import('./vault.js')).transact();
      return rememberedFind(petView(pet, now), now).when;
    }, first + day + 15 * 60_000);
    assert.equal(skippedDay, '지난번');
    await visit(day / 2);
    assert.match(await memory.innerText(), new RegExp('어제 물가에서 찾은 ' + firstGift));
    await page.locator('#pet-souvenir').waitFor();
    await page.locator('#pet-souvenir').evaluate(img => img.decode());
    const today = [];
    for (let i = 0; i < 5; i++) {
      const item = await walk('grass');
      assert.ok(!today.slice(-2).includes(item));
      today.push(item);
    }
    assert.match(await memory.innerText(), new RegExp(firstGift));
    peer = await session.tab();
    await visit(day / 2, peer);
    await peer.locator('#pet-remember').waitFor();
    await memory.click();
    await page.locator('#pet-status').getByText(new RegExp(firstGift)).waitFor();
    await peer.locator('#pet-remember').waitFor({state: 'hidden'});
    await page.reload();
    await liftPet(page);
    assert.equal(await memory.isVisible(), false);
    await play(true);

    await visit(day + 15 * 60_000);
    assert.match(await memory.innerText(), new RegExp('어제 풀숲에서 찾은 ' + today.at(-1)));
    await memory.click();
    await page.locator('#pet-status').getByText(new RegExp(today.at(-1))).waitFor();
    await page.evaluate(() => { Math.random = () => 0; });
    const thirdGift = await walk('water');
    assert.equal(thirdGift, firstGift);
    await play(false);
    await visit(2 * day + 15 * 60_000);
    assert.match(await memory.innerText(), new RegExp('어제 물가에서 찾은 ' + thirdGift));
    await memory.click();
    await page.locator('#pet-status').getByText(/이번에는 먼저 들어 보래요/).waitFor();
    const snapshot = await page.evaluate(async () => {
      const state = await (await import('./vault.js')).transact();
      const {backupSnapshot, validateBackup} = await import('./store.js');
      const restored = validateBackup(JSON.parse(JSON.stringify(backupSnapshot(state))));
      return [[state.pet.finds, state.pet.familiarFinds], [restored.pet.finds, restored.pet.familiarFinds]];
    });
    assert.deepEqual(snapshot[0], snapshot[1]);
    const farewell = 2 * day + 32 * 60_000;
    await visit(farewell);
    await page.locator('#pet-habitat[data-form="egg"]').waitFor();
    assert.equal(await memory.isVisible(), false);
    await visit(farewell, peer);
    const readPet = target => target.evaluate(async () => (await (await import('./vault.js')).transact()).pet);
    const egg = await readPet(page);
    assert.equal(egg.form, 'egg');
    assert.equal(egg.startedAt, first + farewell);
    assert.deepEqual(await readPet(peer), egg);
    console.log('PASS  four calendar days of shared souvenirs, growth, backups and automatic succession across tabs');
  } finally {
    if (peer) await peer.close();
    await page.close();
  }
}

module.exports = {checkGardenDays};
