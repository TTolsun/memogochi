const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {extension} = require('./browser.cjs');
const {petAction, petButton, liftPet, layPet, finishBallGame, confirmNewEgg} = require('./pet-controls.cjs');

const families = [['fire', 0], ['water', 0.4], ['grass', 0.8]];
const stages = [['runner', 'play'], ['scout', 'explore'], ['cuddler', 'pet']];
const clock = '2050-01-01T12:00:00+09:00';
const MINUTE = 60_000;
const HATCH_MS = 2 * MINUTE;
const FIRST_GROWTH_MS = 24 * 60 * MINUTE;
const SECOND_GROWTH_MS = 48 * 60 * MINUTE;

function legacyPet(now, form = 'egg', discovered = ['egg']) {
  return {
    form, startedAt: now, tickAt: now, hunger: 32, happiness: 70, energy: 80,
    health: 100, poop: 0, sleepStartedAt: 0, sleepTickAt: 0, sleepUntil: 0,
    care: 0, play: 0, explore: 0, affection: 0, digestion: 0, memoVisits: 0,
    discovered
  };
}

async function checkPetClock() {
  const {PET_TICK_MS, applyPetAction, petView} = await import(pathToFileURL(path.join(extension, 'pet.js')).href);
  const noon = new Date(2050, 0, 1, 12).getTime();
  const state = {};
  applyPetAction(state, 'adopt', noon, () => 0);
  assert.equal(petView(state.pet, noon).nextGrowthAt, noon + HATCH_MS);
  assert.equal(petView(state.pet, noon + HATCH_MS - 1).form, 'egg');
  assert.equal(petView(state.pet, noon + HATCH_MS).form, 'fire-pup');
  assert.equal(state.pet.form, 'egg', 'view should not mutate persisted state');
  applyPetAction(state, 'feed', noon + HATCH_MS);
  const afterMeal = noon + HATCH_MS + PET_TICK_MS;
  assert.equal(petView(state.pet, afterMeal).poop, 1);
  applyPetAction(state, 'clean', afterMeal);
  assert.equal(petView(state.pet, afterMeal).poop, 0);

  const evening = new Date(2050, 0, 1, 22).getTime();
  const morning = new Date(2050, 0, 2, 6).getTime();
  applyPetAction(state, 'sleep', evening);
  assert.equal(petView(state.pet, evening + PET_TICK_MS).sleeping, true);
  assert.equal(petView(state.pet, morning).sleeping, false);
  assert.ok(petView(state.pet, evening + PET_TICK_MS).energy > state.pet.energy);
  const tired = {...legacyPet(noon, 'grass-runner-runner', ['egg', 'grass-runner-runner']), lineage: 'grass'};
  Object.assign(tired, {energy: 0, hunger: 100, health: 15, happiness: 0, poop: 3, digestion: 1});
  const farewell = noon + 24 * 60 * MINUTE;
  for (const later of [noon + 18 * 60 * MINUTE, farewell - 1]) {
    const rested = petView(tired, later);
    assert.equal(rested.form, tired.form);
    assert.deepEqual(rested.needs, ['feed']);
    assert.ok(rested.available.includes('play'));
    assert.equal(rested.health, 100);
    const returned = {pet: tired};
    assert.ok(applyPetAction(returned, 'feed', later).changed);
    assert.deepEqual(petView(returned.pet, later).needs, []);
  }
  for (const later of [farewell, noon + 7 * 24 * 60 * MINUTE]) {
    const successor = petView(tired, later);
    assert.equal(successor.form, 'memorial');
    assert.deepEqual(successor.needs, []);
    assert.deepEqual(successor.available, ['newEgg']);
  }
  console.log('PASS  automatic two-minute hatching, digestion, cleaning and overnight sleep');
}

async function checkGrowthPaths() {
  const {PET_FAMILIES, PET_FORM_DETAILS, applyPetAction, petEvolution, petView} =
    await import(pathToFileURL(path.join(extension, 'pet.js')).href);
  const noon = new Date(clock).getTime();
  const hatchedAt = noon + HATCH_MS;
  const firstAt = hatchedAt + FIRST_GROWTH_MS;
  const finalAt = firstAt + SECOND_GROWTH_MS;
  const act = (state, action, time) => assert.ok(applyPetAction(state, action, time).changed, action);
  const { PIXEL_FAMILIES } = await import('../extension/pixel-friends.js');
  const { emptyState, validateBackup } = await import('../extension/store.js');
  const starters = [...families, ...Object.keys(PIXEL_FAMILIES).map(id => [id, 0.25])];
  for (const [index, [family, draw]] of starters.entries()) {
    const child = PET_FAMILIES[family];
    for (const [first, firstAction] of stages) {
      for (const [second, secondAction] of stages) {
        const state = {};
        assert.ok(applyPetAction(state, 'adopt', noon, () => draw, family).changed);
        assert.equal(state.pet.lineage, family);
        assert.equal(petView(state.pet, noon).lineage, undefined);
        assert.equal(petView(state.pet, hatchedAt - 1).form, 'egg');
        state.pet = petEvolution(state.pet, hatchedAt).pet;
        assert.equal(state.pet.form, child);
        assert.equal(state.pet.startedAt, hatchedAt);

        for (let i = 0; i < 3; i++) act(state, firstAction, hatchedAt);
        const firstForm = family + '-' + first;
        assert.equal(petView(state.pet, firstAt - 1).form, child);
        assert.equal(petView(state.pet, firstAt).form, firstForm);
        state.pet = petEvolution(state.pet, firstAt).pet;
        assert.equal(state.pet.startedAt, firstAt);
        assert.deepEqual([state.pet.play, state.pet.explore, state.pet.affection], [0, 0, 0]);

        for (let i = 0; i < 3; i++) act(state, secondAction, firstAt);
        assert.equal(petView(state.pet, finalAt - 1).form, firstForm);
        state.pet = petEvolution(state.pet, finalAt).pet;
        const evolved = family + '-' + first + '-' + second;
        assert.equal(state.pet.form, evolved);
        const backup = JSON.parse(JSON.stringify({ ...emptyState(), pet: state.pet }));
        assert.deepEqual(validateBackup(backup).pet.discovered, state.pet.discovered);
        assert.equal(state.pet.startedAt, finalAt);
        assert.equal(petView(state.pet, finalAt).nextGrowthAt, null);
        const farewell = finalAt + 24 * 60 * MINUTE;
        assert.equal(petView(state.pet, finalAt).farewellAt, farewell);
        assert.equal(petEvolution(state.pet, farewell - 1), null);
        const grave = petEvolution(state.pet, farewell).pet;
        assert.equal(grave.form, 'memorial');
        assert.equal(grave.memorial, evolved);
        assert.deepEqual(grave.discovered, state.pet.discovered);
        assert.equal(petEvolution(grave, farewell + HATCH_MS), null);
        assert.equal(PET_FORM_DETAILS[evolved].parent, firstForm);
        assert.deepEqual(state.pet.discovered, ['egg', child, firstForm, evolved]);
        const rested = {pet: {...state.pet, energy: 100}};
        assert.equal(applyPetAction(rested, 'play', finalAt).event, PET_FORM_DETAILS[evolved].ballReaction);

        const [nextFamily, nextDraw] = families[(index + 1) % families.length];
        const discovered = [...state.pet.discovered];
        assert.equal(applyPetAction(state, 'newEgg', farewell - 1).changed, false);
        state.pet = grave;
        assert.ok(applyPetAction(state, 'newEgg', farewell, () => nextDraw).changed);
        assert.equal(applyPetAction(state, 'newEgg', farewell).changed, false);
        assert.equal(state.pet.lineage, nextFamily);
        assert.deepEqual(state.pet.discovered, discovered);
      }
    }
  }

  const clean = {pet: {...legacyPet(hatchedAt, 'fire-pup', ['egg', 'fire-pup']), lineage: 'fire', hunger: 90, poop: 1, health: 50}};
  for (const action of ['feed', 'snack', 'clean', 'heal', 'sleep', 'wake']) act(clean, action, hatchedAt);
  assert.deepEqual([clean.pet.play, clean.pet.explore, clean.pet.affection], [0, 0, 0]);
  assert.equal(petView(clean.pet, firstAt - 1).form, 'fire-pup');
  assert.equal(PET_FORM_DETAILS[petView(clean.pet, firstAt).form].stage, 2);
  assert.equal(Object.keys(PET_FORM_DETAILS).length, 157);
  assert.equal(Object.values(PET_FORM_DETAILS).filter(form => form.stage === 3).length, 108);
  console.log('PASS  exact growth boundaries for all 157 forms and 108 ordered final paths');
}

async function checkGrowthStability() {
  const {PET_FORM_DETAILS, applyPetAction, petEvolution, petView, validatePet} =
    await import(pathToFileURL(path.join(extension, 'pet.js')).href);
  const noon = new Date(clock).getTime();
  const hatchedAt = noon + HATCH_MS;
  const firstAt = hatchedAt + FIRST_GROWTH_MS;
  const finalAt = firstAt + SECOND_GROWTH_MS;
  const fast = {};
  applyPetAction(fast, 'adopt', noon, () => 0);
  for (let i = 0; i < 25; i++) applyPetAction(fast, 'pet', hatchedAt - 1);
  assert.equal(fast.pet.form, 'egg');
  for (let i = 0; i < 25; i++) applyPetAction(fast, 'pet', firstAt - 1);
  assert.equal(fast.pet.form, 'fire-pup');
  for (let i = 0; i < 25; i++) applyPetAction(fast, 'pet', finalAt - 1);
  assert.equal(fast.pet.form, 'fire-cuddler');
  assert.equal(petView(fast.pet, finalAt).form, 'fire-cuddler-cuddler');

  const boundary = {};
  applyPetAction(boundary, 'adopt', noon, () => 0);
  applyPetAction(boundary, 'play', firstAt - 1);
  applyPetAction(boundary, 'explore', firstAt);
  assert.equal(boundary.pet.form, 'fire-runner');
  assert.deepEqual([boundary.pet.play, boundary.pet.explore, boundary.pet.affection], [0, 2, 0]);
  applyPetAction(boundary, 'pet', finalAt);
  assert.equal(boundary.pet.form, 'fire-runner-scout');

  const firstTies = new Set();
  const finalTies = new Set();
  const absentFirst = new Set();
  const absentFinal = new Set();
  for (let i = 0; i < 30; i++) {
    const state = {};
    applyPetAction(state, 'adopt', noon, () => i / 90);
    const egg = structuredClone(state.pet);
    const absentUntil = finalAt + 23 * 60 * MINUTE;
    const absent = petEvolution(egg, absentUntil).pet;
    const warm = petEvolution(petEvolution(petEvolution(egg, hatchedAt).pet, firstAt).pet, finalAt).pet;
    assert.equal(absent.form, warm.form);
    assert.equal(absent.startedAt, finalAt);
    assert.equal(absent.growthSeed, egg.growthSeed);
    assert.deepEqual(absent.discovered, warm.discovered);
    assert.equal(absent.discovered.length, 4);
    assert.equal(PET_FORM_DETAILS[absent.form].stage, 3);
    absentFirst.add(absent.discovered[2]);
    absentFinal.add(absent.form.split('-').at(-1));
    assert.equal(state.pet.form, 'egg', 'projecting a long absence leaves the original record intact');
    const returnAt = finalAt + 7 * SECOND_GROWTH_MS;
    const successor = petEvolution(egg, returnAt).pet;
    assert.equal(successor.form, 'memorial');
    assert.equal(successor.startedAt, finalAt + 24 * 60 * MINUTE);
    assert.equal(successor.memorial, warm.form);
    assert.deepEqual(successor.discovered, warm.discovered);
    assert.deepEqual(validatePet(JSON.parse(JSON.stringify(successor))), successor);
    assert.deepEqual(petEvolution(warm, returnAt).pet, successor);

    applyPetAction(state, 'play', hatchedAt);
    applyPetAction(state, 'explore', hatchedAt);
    state.pet = petEvolution(state.pet, firstAt).pet;
    assert.ok(['fire-runner', 'fire-scout'].includes(state.pet.form));
    firstTies.add(state.pet.form);
    applyPetAction(state, 'play', firstAt);
    applyPetAction(state, 'pet', firstAt);
    const final = petEvolution(state.pet, finalAt).pet;
    assert.ok(['runner', 'cuddler'].includes(final.form.split('-').at(-1)));
    finalTies.add(final.form.split('-').at(-1));
    assert.deepEqual(petEvolution(JSON.parse(JSON.stringify(state.pet)), finalAt).pet, final);
  }
  assert.equal(firstTies.size, 2);
  assert.equal(finalTies.size, 2);
  assert.equal(absentFirst.size, 3);
  assert.equal(absentFinal.size, 3);
  const {emptyState, validateBackup} = await import(pathToFileURL(path.join(extension, 'store.js')).href);
  const busy = emptyState();
  busy.pet = {
    ...legacyPet(firstAt, 'fire-runner', ['egg', 'fire-pup', 'fire-runner']),
    lineage: 'fire', growthSeed: 0, play: 102
  };
  for (let i = 0; i < 60; i++) applyPetAction(busy, 'pet', firstAt + 1);
  assert.equal(busy.pet.affection, 120);
  assert.equal(busy.pet.play, 102);
  assert.equal(petView(busy.pet, finalAt - 1).form, 'fire-runner');
  assert.equal(petView(busy.pet, finalAt).form, 'fire-runner-cuddler');
  assert.deepEqual(validateBackup(JSON.parse(JSON.stringify(busy))).pet, validatePet(busy.pet));
  assert.throws(() => validatePet({...busy.pet, play: Number.MAX_SAFE_INTEGER + 1}));
  console.log('PASS  more than 50 activities preserve exact scores through backup without early growth');
  console.log('PASS  no instant growth from repeated care, exact-boundary action ordering, seeded ties and long absence catch-up');
}

async function checkAdoptionBackups() {
  const {PET_FAMILIES, applyPetAction, petView} = await import(pathToFileURL(path.join(extension, 'pet.js')).href);
  const {emptyState, validateBackup} = await import(pathToFileURL(path.join(extension, 'store.js')).href);
  const {mergeImport} = await import(pathToFileURL(path.join(extension, 'imports.js')).href);
  const now = Date.now() - 1000;
  const day = '2031-05-13';
  const noRedraw = () => { throw new Error('a stored egg should not draw its lineage again'); };
  const edges = [
    ['fire', 1 / 3 - Number.EPSILON], ['water', 1 / 3],
    ['water', 2 / 3 - Number.EPSILON], ['grass', 2 / 3]
  ];
  for (const [family, draw] of [...families, ...edges]) {
    const source = emptyState();
    let draws = 0;
    applyPetAction(source, 'adopt', now, () => { draws += 1; return draw; });
    assert.equal(draws, 1);
    assert.equal(source.pet.lineage, family);
    assert.equal(petView(source.pet, now).lineage, undefined);
    applyPetAction(source, 'pet', now, noRedraw);
    const restored = emptyState();
    mergeImport(restored, validateBackup(JSON.parse(JSON.stringify(source))), day);
    assert.deepEqual(restored.pet, source.pet);
    assert.equal(restored.pet.growthSeed, source.pet.growthSeed);
    applyPetAction(restored, 'pet', now + HATCH_MS, noRedraw);
    assert.equal(restored.pet.form, PET_FAMILIES[family]);
    assert.deepEqual(restored.pet.discovered, ['egg', PET_FAMILIES[family]]);
  }
  console.log('PASS  equal-sized adoption buckets, hidden egg lineage and stable hatch through backup restore');
}

async function checkLegacyPetBackups() {
  const {emptyState, validateBackup} = await import(pathToFileURL(path.join(extension, 'store.js')).href);
  const {mergeImport, undoImport} = await import(pathToFileURL(path.join(extension, 'imports.js')).href);
  const {applyPetAction} = await import(pathToFileURL(path.join(extension, 'pet.js')).href);
  const now = Date.now();
  const day = '2031-05-13';
  const seed = emptyState();
  seed.pet = legacyPet(now, 'baby', ['egg', 'baby', 'runner']);
  seed.memos.push({id: 'old-pet-note', text: '예전 새싹이 기록', createdOn: day, updatedAt: 1, replies: []});
  const legacy = validateBackup(seed);
  const discoveries = ['egg', 'grass-hamster', 'grass-runner-runner'];
  assert.equal(legacy.pet.form, 'grass-hamster');
  assert.equal(legacy.pet.lineage, 'grass');
  assert.deepEqual(validateBackup(legacy), legacy);
  const overlap = {...seed.pet, discovered: [...seed.pet.discovered, 'grass-hamster', 'grass-runner-runner']};
  assert.deepEqual(validateBackup({...seed, pet: overlap}).pet.discovered, discoveries);
  for (const key of ['runner', 'scout', 'cuddler']) {
    const old = {...seed.pet, form: key, lineage: 'legacy', discovered: ['egg', 'baby', key]};
    assert.equal(validateBackup({...seed, pet: old}).pet.form, 'grass-' + key + '-' + key);
  }
  const empty = emptyState();
  const restored = mergeImport(empty, legacy, day);
  assert.equal(empty.pet.form, 'grass-hamster');
  assert.deepEqual(empty.memos, seed.memos);
  assert.deepEqual(empty.pet.discovered, discoveries);
  assert.equal(undoImport(empty, restored.undo, day).conflicts, 0);
  assert.equal(empty.pet, undefined);
  assert.deepEqual(empty.memos, []);

  const active = emptyState();
  applyPetAction(active, 'adopt', now, () => 0);
  const original = structuredClone(active.pet);
  const merged = mergeImport(active, legacy, day);
  assert.equal(active.pet.form, 'egg');
  assert.equal(active.pet.lineage, 'fire');
  assert.deepEqual(active.pet.discovered, discoveries);
  assert.ok(merged.undo);
  undoImport(active, merged.undo, day);
  assert.deepEqual(active.pet, original);

  // Cherished marks travel with the collection when a backup is merged into a living pet.
  const cherishedSeed = emptyState();
  cherishedSeed.pet = {...legacyPet(now, 'baby', ['egg', 'baby', 'runner']), cherished: ['runner']};
  const cherishedMerge = mergeImport(active, validateBackup(cherishedSeed), day);
  assert.deepEqual(active.pet.cherished, ['grass-runner-runner']);
  assert.deepEqual(active.pet.discovered, discoveries);
  assert.deepEqual(validateBackup(active).pet, active.pet);
  undoImport(active, cherishedMerge.undo, day);
  assert.deepEqual(active.pet, original);

  const grass = emptyState();
  applyPetAction(grass, 'adopt', now, () => 0.8);
  applyPetAction(grass, 'pet', now + HATCH_MS);
  mergeImport(grass, legacy, day);
  assert.equal(grass.pet.form, 'grass-hamster');
  assert.deepEqual(grass.pet.discovered, discoveries);

  const egg = validateBackup({...emptyState(), pet: legacyPet(now)});
  applyPetAction(egg, 'play', now + HATCH_MS);
  assert.equal(egg.pet.form, 'grass-hamster');
  assert.equal(egg.pet.play, 2);
  applyPetAction(egg, 'pet', now + HATCH_MS + FIRST_GROWTH_MS);
  assert.equal(egg.pet.form, 'grass-runner');
  console.log('PASS  retired forms migrate once to grass pets, including eggs, mixed discoveries and backup undo');
}

async function checkPet(session) {
  const page = await session.tab(undefined, 'test-vault', 'pet');
  const peer = await session.tab(undefined, 'test-vault', 'pet');
  await page.bringToFront();
  const startedAt = new Date(clock).getTime();
  await page.addInitScript(() => { Math.random = () => 0; });
  await page.evaluate(() => { Math.random = () => 0; });
  const action = name => petAction(page, name);
  const idle = page.locator('#pet-device[data-mode="idle"]');
  const play = async () => {
    await action('play');
    await finishBallGame(page);
  };
  const collapsed = page.locator('#pet-expand[aria-expanded="false"]');
  const closeGame = () => layPet(page);
  const readPet = target => target.evaluate(async () => (await (await import('./vault.js')).transact()).pet);
  const showForm = async form => {
    const selector = '#pet-habitat[data-form="' + form + '"]';
    await page.locator(selector).waitFor({state:'attached'});
    await peer.locator(selector).waitFor({state:'attached'});
  };
  const firstGrowth = HATCH_MS + FIRST_GROWTH_MS;
  const finalGrowth = firstGrowth + SECOND_GROWTH_MS;
  const later = async elapsed => {
    await page.clock.setFixedTime(startedAt + elapsed);
    await page.reload();
    await page.locator('.workspace:visible').waitFor();
  };
  const collection = page.locator('#pet-collection');
  const openCollection = page.locator('#pet-collection-open');
  const memo = '창가에서 불 강아지를 만난 날';
  try {
    await page.clock.setFixedTime(startedAt);
    await peer.clock.setFixedTime(startedAt);
    await page.locator('#pet').waitFor();
    await collapsed.waitFor();
    await openCollection.click();
    await collection.getByText(/알을 데려오면/).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await openCollection.evaluate(button => button === document.activeElement), true);
    await action('adopt');
    await page.locator('#pet-status').getByText(/알을 데려왔어요/).waitFor();
    await idle.waitFor();
    await peer.locator('#pet-lcd-name').getByText('알', {exact: true}).waitFor({state:'attached'});
    const egg = await readPet(page);
    assert.equal(egg.form, 'egg');
    assert.equal(egg.lineage, 'fire');
    assert.deepEqual(await readPet(peer), egg);

    await later(HATCH_MS - 1);
    await showForm('egg');
    assert.deepEqual(await readPet(page), egg);
    await later(HATCH_MS);
    await showForm('fire-pup');
    assert.equal((await readPet(peer)).form, 'fire-pup');

    const hatched = await readPet(page);
    await liftPet(page);
    await idle.waitFor();
    await page.keyboard.press('b');
    await page.locator('#pet-device[data-mode="clock"] #pet-clock').waitFor();
    assert.equal(await page.locator('#pet-clock-time').getAttribute('datetime'), new Date(startedAt + HATCH_MS).toISOString());
    await page.keyboard.press('Escape');
    await collapsed.waitFor();
    // The docked device keeps showing the screen that was open, without taking input.
    await page.locator('#pet-dock > #pet-device[data-mode="clock"][inert] #pet-clock').waitFor();
    await page.keyboard.press('b');
    assert.equal(await page.locator('#pet-device').getAttribute('data-mode'), 'clock');
    await liftPet(page);
    await page.locator('#pet-popover > #pet-device[data-mode="clock"]:not([inert])').waitFor();
    await page.keyboard.press('b');
    await idle.waitFor();
    await page.keyboard.press('a');
    const selected = page.locator('#pet-icon-strip [aria-pressed="true"]');
    const first = await selected.getAttribute('data-pet-menu');
    await page.keyboard.press('ArrowRight');
    assert.notEqual(await selected.getAttribute('data-pet-menu'), first);
    await page.keyboard.press('b');
    await page.locator('#pet-device[data-mode="menu"]').waitFor();
    await page.keyboard.press('c');
    await collapsed.waitFor();

    await action('feed');
    await page.waitForFunction(hunger => document.querySelector('#pet-hunger').value < hunger, hatched.hunger, {timeout: 10000});
    const beforeGame = await readPet(page);
    await action('play');
    await page.keyboard.press('b');
    await page.locator('#pet-game[data-phase="aim"]').waitFor();
    await page.keyboard.press('b');
    await page.locator('#pet-game[data-phase="result"]').waitFor();
    const score = await page.locator('#pet-game-score').textContent();
    await page.locator('[data-pet-menu="status"]').click();
    await page.setViewportSize({width:320,height:640});
    await page.locator('[data-pet-menu="activity"]').click();
    const actions = page.locator('#pet-menu .pet-menu-actions button:visible');
    assert.equal(await actions.count(), 4);
    assert.equal(await actions.evaluateAll(buttons => {
      const panel = document.querySelector('#pet-menu').getBoundingClientRect();
      return buttons.every(button => {
        const rect = button.getBoundingClientRect();
        return rect.top >= panel.top && rect.bottom <= panel.bottom && rect.left >= panel.left && rect.right <= panel.right;
      });
    }), true);
    await page.getByRole('button', {name:'공놀이 계속'}).click();
    await page.setViewportSize({width:1280,height:840});
    await page.locator('#memo-input').click();
    await page.locator('#memo-input:focus').waitFor();
    await page.keyboard.type('abc');
    assert.equal(await page.locator('#memo-input').inputValue(), 'abc');
    assert.equal(await page.locator('#pet-game').getAttribute('data-phase'), 'result');
    assert.equal(await page.locator('#pet-game-score').textContent(), score);
    await page.locator('#pet-c').focus();
    await page.locator('#pet-c:focus').waitFor();
    await page.keyboard.press('c');
    await collapsed.waitFor();
    // An unfinished game stays paused on the docked screen and resumes where it stopped.
    await page.locator('#pet-dock #pet-device[data-mode="game"] #pet-game[data-phase="result"]').waitFor();
    assert.equal(await page.locator('#pet-game-score').textContent(), score);
    assert.deepEqual(await readPet(page), beforeGame);
    assert.deepEqual(await readPet(peer), beforeGame);

    await liftPet(page);
    await page.locator('#pet-popover #pet-game[data-phase="result"]').waitFor();
    for (let step = 0; step < 12 && await page.locator('#pet-game').getAttribute('data-phase') !== 'complete'; step++) {
      await petButton(page, 'b');
    }
    await page.locator('#pet-game[data-phase="complete"]').waitFor();
    await page.locator('#pet-status').getByText(/공/).waitFor();
    const fed = await readPet(page);
    assert.ok(fed.hunger < hatched.hunger);
    assert.equal(fed.play, beforeGame.play + 2, 'a completed game counts as one play action');
    await closeGame();
    assert.deepEqual(await readPet(page), fed);
    await page.reload();
    await collapsed.waitFor();
    assert.deepEqual(await readPet(page), fed);
    // Habit events play on the docked screen too.
    await page.locator('#pet-dock #pet-habitat[data-motion]').waitFor({state:'attached', timeout: 8000});
    assert.equal(await page.locator('#pet-popover').isVisible(), false);

    await page.locator('#memo-input').fill(memo);
    await page.locator('#memo-save').click();
    await page.locator(':is(#detail-original, #detail-preview):visible').getByText(memo).waitFor();
    await liftPet(page);
    await page.locator('#detail-dialog:visible').waitFor();
    await page.locator('#reply-input').fill('같은 화면에 답장을 남겼다.');
    await page.locator('#reply-save').click();
    await page.locator('#detail-replies').getByText('같은 화면에 답장을 남겼다.').waitFor();

    for (const catchBall of [false, true]) {
      await action('play');
      await finishBallGame(page, catchBall);
      if (!catchBall) await page.locator('#pet-status').getByText(/손등에 툭/).waitFor();
      await closeGame();
    }
    assert.equal((await readPet(page)).play, 6);
    await later(firstGrowth - 1);
    await showForm('fire-pup');
    await action('play');
    await petButton(page, 'b');
    await page.locator('#pet-game[data-phase="aim"]').waitFor();
    await page.clock.setFixedTime(startedAt + firstGrowth);
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await showForm('fire-runner');
    assert.equal(await page.locator('#pet').getAttribute('data-preference'), 'play');
    await page.locator('#pet-game').waitFor({state:'hidden'});
    assert.equal(await page.locator('#pet-game').getAttribute('data-phase'), null);
    assert.equal((await readPet(page)).play, 0);
    assert.ok((await readPet(peer)).discovered.includes('fire-runner'));
    for (let i = 0; i < 3; i++) await action('explore');
    const lastFind = (await readPet(page)).finds.at(-1);
    await page.locator('#pet-habitat[data-discovery="' + lastFind.item + '"]').waitFor();
    await page.locator('#pet-habitat[data-preview="true"]').waitFor();
    await page.locator('#pet-sprite[src$="fire-runner-habit-explore.png"]').evaluate(img => img.decode());
    assert.equal((await readPet(page)).explore, 6);
    await page.setViewportSize({width: 320, height: 640});
    await liftPet(page);
    await page.locator('[data-pet-menu="status"]').click();
    const panel = page.locator('#pet-state');
    const next = panel.getByRole('button', {name: '다음 페이지'});
    const previous = panel.getByRole('button', {name: '이전 페이지'});
    const back = panel.getByRole('button', {name: '뒤로', exact: true});
    const fitsPanel = () => panel.evaluate(node => node.scrollHeight === node.clientHeight && node.scrollWidth === node.clientWidth);
    assert.ok(await previous.isDisabled());
    assert.ok(await fitsPanel(), 'the meters and page controls fit on the narrow screen');
    await back.click();
    await page.locator('#pet-popover #pet-device[data-mode="idle"] #pet-b:focus').waitFor();
    await page.locator('[data-pet-menu="status"]').click();
    await next.click();
    await panel.getByRole('heading', {name: '타닥이', exact: true}).waitFor();
    assert.doesNotMatch(await panel.innerText(), /첫 번째 진화|→/);
    assert.match(await panel.innerText(), /자주 한 활동 · 정원 탐색/);
    assert.match(await panel.innerText(), /정성 \d+\/\d+/);
    assert.ok(await fitsPanel(), 'the name, habit, care and page controls fit on the narrow screen');
    assert.ok(await next.isDisabled());
    assert.ok(await previous.evaluate(button => document.activeElement === button));
    await page.keyboard.press('Enter');
    await panel.locator('#pet-hunger').waitFor();
    assert.ok(await previous.isDisabled());
    await next.click();
    await back.press('Enter');
    await page.locator('#pet-popover #pet-device[data-mode="idle"] #pet-b:focus').waitFor();
    await layPet(page);
    await later(finalGrowth - 1);
    await showForm('fire-runner');
    await later(finalGrowth);
    await showForm('fire-runner-scout');
    assert.equal(await page.locator('#pet').getAttribute('data-preference'), 'explore');
    assert.ok((await readPet(peer)).discovered.includes('fire-runner-scout'));
    assert.match(await page.locator('#pet-collection-count').innerText(), /4 \/ 157/);

    await liftPet(page);
    await page.locator('#pet-icon-strip [data-pet-menu="status"]').click();
    await page.locator('#pet-state[data-page="meters"] progress#pet-hunger').waitFor();
    await petButton(page, 'a');
    await panel.getByRole('heading', {name: '호롱꼬', exact: true}).waitFor();
    await layPet(page);
    await openCollection.click();
    await collection.locator('[data-discovered-form="fire-runner-scout"]').getByText('돌보는 중').waitFor();
    await collection.getByText('토도콕 → 타닥이 → 호롱꼬').waitFor();
    const portraits = collection.locator('[data-discovered-form="fire-runner-scout"] img');
    assert.deepEqual(await portraits.evaluateAll(images => images.map(img => img.getAttribute('src'))),
      ['art/fire-pup.png', 'art/fire-runner.png', 'art/fire-runner-scout.png']);
    const bounds = await portraits.evaluateAll(images => images.map(img => img.getBoundingClientRect().toJSON()));
    assert.ok(bounds.every(box => box.width >= 40 && box.y === bounds[0].y));
    assert.ok(bounds[0].right <= bounds[1].left && bounds[1].right <= bounds[2].left);
    await collection.getByText('꼬리 끝의 불을 높이 들어 길을 살펴요.', {exact: true}).waitFor();
    assert.equal(await collection.locator('li').count(), 3);
    const filters = page.getByRole('group', {name: '계열 선택'});
    await filters.getByRole('button', {name: '알', exact: true}).click();
    assert.equal(await collection.locator('li[data-discovered-form="egg"]').count(), 1);
    await page.setViewportSize({width: 320, height: 520});
    await filters.getByRole('button', {name: '불 강아지'}).click();
    for (const width of [320, 861, 1280]) {
      await page.setViewportSize({width, height: 840});
      const entry = collection.locator('[data-discovered-form="fire-runner-scout"]');
      const singleLine = node => node.getBoundingClientRect().height <= parseFloat(getComputedStyle(node).lineHeight) + 1;
      assert.ok(await entry.locator('.collection-path').evaluate(singleLine), 'growth path fits at ' + width);
      assert.equal(await entry.locator('img').evaluateAll(images => new Set(images.map(img => img.getBoundingClientRect().top)).size), 1);
      if (width === 1280) assert.ok(await entry.locator('.collection-description').evaluate(singleLine));
      assert.ok(await collection.evaluate(book => book.scrollWidth <= book.clientWidth));
    }
    await openCollection.click();
    assert.equal(await collection.isVisible(), false);
    await page.setViewportSize({width: 1280, height: 840});
    await action('sleep');
    const wake = (await readPet(page)).sleepUntil;
    assert.ok(wake > startedAt + finalGrowth);
    await later(wake - startedAt);
    await play();
    await page.locator('#pet-status').getByText(/호롱꼬가 멈춰 서서/).waitFor();
    await page.locator('#pet-habitat[data-reaction="beacon"]').waitFor();
    await page.locator('#pet-sprite[src$="fire-runner-scout-play.png"]').evaluate(img => img.decode());
    await closeGame();
    for (const width of [320, 640, 1280]) {
      await page.setViewportSize({width, height: 720});
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width, 'pet fits the viewport');
    }

    const recorded = (await readPet(page)).discovered;
    await liftPet(page);
    assert.equal(await page.locator('[data-pet-menu="restart"]').isVisible(), false);
    await later(finalGrowth + 24 * 60 * MINUTE);
    await action('newEgg');
    await layPet(page);
    assert.deepEqual((await readPet(page)).discovered, recorded);
    await action('newEgg');
    await confirmNewEgg(page);
    await showForm('egg');
    assert.equal((await readPet(page)).lineage, 'fire');
    assert.deepEqual((await readPet(page)).discovered, recorded);

    await later(wake - startedAt);
    const reversed = {
      ...legacyPet(wake, 'fire-scout-runner', ['egg', 'fire-pup', 'fire-scout', 'fire-scout-runner']),
      lineage: 'fire'
    };
    await page.evaluate(async pet => {
      const {transact} = await import('./vault.js');
      await transact(state => { state.pet = pet; });
    }, reversed);
    await page.reload();
    await liftPet(page);
    await page.locator('#pet-icon-strip [data-pet-menu="status"]').click();
    await petButton(page, 'a');
    await panel.getByRole('heading', {name: '팔랑이', exact: true}).waitFor();
    await petButton(page, 'c');
    await play();
    await page.locator('#pet-status').getByText(/팔랑이가 귀를 활짝/).waitFor();
    await page.locator('#pet-habitat[data-reaction="flutter"]').waitFor();
    await page.locator('#pet-sprite[src$="fire-scout-runner-play.png"]').evaluate(img => img.decode());
    await closeGame();

    const old = legacyPet(wake, 'cuddler', ['egg', 'baby', 'cuddler']);
    await page.evaluate(async oldPet => {
      const {transact} = await import('./vault.js');
      await transact(state => { state.pet = oldPet; });
    }, old);
    await page.reload();
    await page.locator('#pet-dock #pet-habitat[data-form="grass-cuddler-cuddler"] #pet-sprite').evaluate(img => img.decode());
    assert.equal(await page.locator('#pet').getAttribute('data-preference'), 'affection');
    const migrated = ['egg', 'grass-hamster', 'grass-cuddler-cuddler'];
    assert.deepEqual((await readPet(page)).discovered, migrated);
    assert.match(await page.locator('#pet-collection-count').innerText(), /3 \/ 157/);
    await openCollection.click();
    await collection.locator('[data-discovered-form="grass-cuddler-cuddler"]').getByText('돌보는 중').waitFor();
    assert.equal(await collection.locator('[data-discovered-form="grass-cuddler-cuddler"] img').count(), 2);
    assert.equal(await page.locator('[data-group="legacy"]').count(), 0);
    await page.keyboard.press('Escape');
    await later(wake - startedAt + 24 * 60 * MINUTE);
    await action('newEgg');
    await confirmNewEgg(page);
    await page.locator('#pet-habitat[data-form="egg"]').waitFor({state:'attached'});
    assert.equal((await readPet(page)).lineage, 'fire');
    assert.deepEqual((await readPet(page)).discovered, migrated);
    console.log('PASS  three-button menus, cancel and commit ball game, fire pet care, two timed stages, reaction image, cross-tab persistence, legacy pets, collection and responsive layout');
  } finally {
    await peer.close();
    await page.close();
  }
}

async function checkFamilyCollection(session) {
  const page = await session.tab(undefined, 'test-vault', 'pet');
  const now = new Date(clock).getTime();
  const collection = page.locator('#pet-collection');
  try {
    for (const [family, draw] of families.slice(1)) {
      const child = family === 'water' ? 'water-kitten' : 'grass-hamster';
      await page.evaluate(async () => {
        const {transact} = await import('./vault.js');
        await transact(state => { delete state.pet; });
      });
      await page.clock.setFixedTime(now);
      await page.reload();
      await page.evaluate(draw => { Math.random = () => draw; }, draw);
      await petAction(page, 'adopt');
      await page.locator('#pet-status').getByText(/알을 데려왔어요/).waitFor();
      await page.locator('#pet-lcd-name').getByText('알', {exact: true}).waitFor();
      await page.locator('#pet-sprite[src$="/egg.png"]').waitFor();
      assert.match(await page.locator('#pet-collection-count').textContent(), /1 \/ 157/);
      await layPet(page);
      await page.locator('#pet-collection-open').click();
      await collection.locator('[data-discovered-form="egg"]').waitFor();
      assert.equal(await collection.locator('img[src*="' + family + '-"]').count(), 0);
      assert.equal(await collection.locator('[data-discovered-form]').count(), 1);
      assert.doesNotMatch(await collection.textContent(), /불 강아지|물 고양이|풀 햄스터/);
      await page.clock.setFixedTime(now + HATCH_MS);
      await page.locator('#pet-habitat[data-form="' + child + '"]').waitFor({state:'attached'});
      await page.locator('#pet-dock #pet-sprite[src*="/' + child + '"]').evaluate(img => img.decode());
      await collection.locator('[data-discovered-form="' + child + '"]').getByText('돌보는 중').waitFor();
      assert.match(await page.locator('#pet-collection-count').textContent(), /2 \/ 157/);
      for (const [other] of families) {
        if (family !== other) assert.equal(await collection.locator('img[src*="' + other + '-"]').count(), 0);
      }
      await page.keyboard.press('Escape');

      await petAction(page, 'play');
      await finishBallGame(page);
      await page.locator('#pet-status').getByText(/공/).waitFor();
      await page.locator('#pet-sprite[src$="' + child + '-play.png"]').evaluate(img => img.decode());
      await layPet(page);
      // The last care pose outlasts the effect and the collapse.
      await page.locator('#pet-dock #pet-habitat:not([data-motion])').waitFor({state:'attached'});
      await page.waitForTimeout(1500);
      assert.match(await page.locator('#pet-dock #pet-sprite').getAttribute('src'), new RegExp(child + '-play\.png$'));
    }
    console.log('PASS  seeded water and grass hatches, unrevealed collections, sprites and play reactions');
  } finally {
    await page.close();
  }
}

async function checkPetDeviceGeometry(session) {
  const page = await session.tab(undefined, 'test-vault', 'pet');
  const widths = [320, 768, 1280, 1600];
  const parts = ['#pet-device', '#pet-device .pet-lcd', '#pet-habitat'];
  const baselines = new Map();
  const size = () => page.evaluate(selectors => selectors.map(selector => {
    const {width, height} = document.querySelector(selector).getBoundingClientRect();
    return [width, height];
  }), parts);
  const mode = async expected => {
    await page.locator('#pet-device[data-mode="' + expected + '"]').waitFor();
  };
  const compare = async (width, state) => {
    const before = baselines.get(width);
    const after = await size();
    for (const [index, [w, h]] of after.entries()) {
      assert.ok(Math.abs(w - before[index][0]) <= 1 && Math.abs(h - before[index][1]) <= 1,
        parts[index] + ' changes shape at ' + width + 'px in ' + state + ': ' + before[index] + ' → ' + after[index]);
    }
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
  };

  try {
    for (const width of widths) {
      await page.setViewportSize({width, height: 800});
      await page.locator('#pet-expand').scrollIntoViewIfNeeded();
      const miniature = await page.locator('#pet-expand').boundingBox();
      const garden = await page.locator('#pet').boundingBox();
      const offset = miniature.x + miniature.width / 2 - garden.x - garden.width / 2;
      assert.ok(Math.abs(offset) <= 1, 'the miniature is centered in the garden');
      assert.deepEqual([miniature.width, miniature.height], [150, 187.5]);
      const guide = page.locator('#pet-collection-guide');
      const guideOffset = () => guide.evaluate(node => {
        const box = node.getBoundingClientRect();
        const mini = document.getElementById('pet-expand').getBoundingClientRect();
        return [box.top - mini.bottom, (box.left + box.right - mini.left - mini.right) / 2];
      });
      assert.deepEqual(await guideOffset(), [12, 0]);
      await page.locator('#pet-collection-open').focus();
      await page.keyboard.press('Enter');
      await page.locator('#pet-collection').waitFor();
      assert.deepEqual(await guideOffset(), [12, 0]);
      await page.locator('#pet-dock #pet-sprite').evaluate(image => image.decode());
      const small = await page.evaluate(() => {
        const image = document.getElementById('pet-sprite');
        const rect = image.getBoundingClientRect();
        const height = Math.min(rect.height, rect.width * image.naturalHeight / image.naturalWidth);
        const dock = document.getElementById('pet-expand').getBoundingClientRect();
        return [rect.left + rect.width / 2 - dock.left, rect.top + rect.height - height + height * .4 - dock.top];
      });
      await liftPet(page);
      await mode('idle');
      assert.ok(await guide.evaluate(node => node.open));
      assert.deepEqual(await guideOffset(), [12, 0]);
      await page.evaluate(() => scrollBy(0, 80));
      assert.deepEqual(await guideOffset(), [12, 0]);
      await page.locator('#pet').evaluate(node => node.scrollIntoView({block: 'center'}));
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await page.locator('#pet-sprite').evaluate(image => image.decode());
      const positions = await page.evaluate(() => {
        function face(id, atBottom) {
          const image = document.getElementById(id);
          const rect = image.getBoundingClientRect();
          const height = Math.min(rect.height, rect.width * image.naturalHeight / image.naturalWidth);
          return [rect.left + rect.width / 2, rect.top + (rect.height - height) * (atBottom ? 1 : .5) + height * .4];
        }
        const box = document.getElementById('pet-popover').getBoundingClientRect();
        return {
          large: face('pet-sprite', true), dock: document.getElementById('pet-expand').getBoundingClientRect().toJSON(),
          leading: [box.left, box.top], trailing: [innerWidth - box.right, innerHeight - box.bottom],
          animations: document.getElementById('pet-popover').getAnimations().length
        };
      });
      assert.equal(positions.animations, 0, 'reduced motion opens directly at the final position');
      for (const axis of [0, 1]) {
        const drift = positions.large[axis] - small[axis] - (axis ? positions.dock.top : positions.dock.left);
        assert.ok(Math.min(positions.leading[axis], positions.trailing[axis]) >= 9);
        if (Math.abs(drift) > 1) {
          const edge = drift > 0 ? positions.leading[axis] : positions.trailing[axis];
          assert.ok(Math.abs(edge - 10) <= 1, 'only a viewport edge may displace the face at ' + width);
        }
      }
      const baseline = await size();
      baselines.set(width, baseline);
      const [[shellWidth, shellHeight], [lcdWidth, lcdHeight]] = baseline;
      const [firstWidth, firstHeight] = baselines.get(widths[0])[0];
      assert.ok(Math.abs(shellWidth / shellHeight - firstWidth / firstHeight) < 0.02,
        'the shell keeps its shape when resized');
      assert.ok(shellWidth > miniature.width && shellHeight > miniature.height, 'the device enlarges');
      assert.ok(Math.abs(shellWidth / shellHeight - miniature.width / miniature.height) < 0.02,
        'the shell keeps its shape when lifted');
      assert.ok(lcdWidth < shellWidth && lcdHeight < shellHeight, 'LCD stays inset within the device');
      await petButton(page, 'b');
      await mode('clock');
      await compare(width, 'clock');
      await layPet(page);
      await page.locator('#pet-collection-open').click();
      await liftPet(page);
      await page.locator('[data-pet-menu="status"]').click();
      await mode('status');
      await compare(width, 'status meters');
      await petButton(page, 'a');
      await page.locator('#pet-state[data-page="overview"]').waitFor();
      await compare(width, 'status overview');
      await layPet(page);
      await liftPet(page);
      await page.locator('[data-pet-menu="food"]').click();
      await mode('menu');
      await compare(width, 'food menu');
      await petAction(page, 'play');
      await mode('game');
      await compare(width, 'game ready');
      await petButton(page, 'b');
      await page.locator('#pet-game[data-phase="aim"]').waitFor();
      await compare(width, 'game aim');
      await petButton(page, 'b');
      await page.locator('#pet-game[data-phase="result"]').waitFor();
      await compare(width, 'game result');
      await layPet(page);
      // Closing keeps an unfinished game; a reload starts the next width from the idle screen.
      await page.locator('#pet-dock #pet-device[data-mode="game"]').waitFor();
      await page.reload();
      await page.locator('#pet-dock #pet-device[data-mode="idle"]').waitFor();
    }

    await page.evaluate(async () => {
      const {transact} = await import('./vault.js');
      await transact(state => { state.pet.hunger = 80; });
    });
    await page.reload();
    await liftPet(page);
    await page.locator('#pet-attention').waitFor();
    for (const width of widths) {
      await page.setViewportSize({width, height: 800});
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
      await compare(width, 'attention indicator');
    }
    await layPet(page);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    const frame = await page.evaluate(() => {
      const trigger = document.getElementById('pet-expand');
      const popover = document.getElementById('pet-popover');
      const mini = trigger.getBoundingClientRect();
      trigger.click();
      const [lift] = popover.getAnimations();
      lift.pause();
      lift.currentTime = 0;
      const start = document.getElementById('pet-device').getBoundingClientRect();
      lift.finish();
      return ['left', 'top', 'width', 'height'].map(key => start[key] - mini[key]);
    });
    assert.ok(frame.every(delta => Math.abs(delta) < 1), 'the lift starts at the exact miniature shell bounds');
    await page.waitForFunction(() => !document.getElementById('pet-popover').getAnimations().length);
    const landing = await page.evaluate(() => {
      const shell = document.getElementById('pet-device');
      const mini = document.getElementById('pet-expand').getBoundingClientRect();
      const fullWidth = shell.getBoundingClientRect().width;
      document.getElementById('pet-c').click();
      const [shrink] = document.getElementById('pet-popover').getAnimations();
      shrink.pause();
      const duration = shrink.effect.getTiming().duration;
      shrink.currentTime = duration / 2;
      const midpoint = shell.getBoundingClientRect().width;
      shrink.currentTime = duration;
      const last = shell.getBoundingClientRect();
      shrink.finish();
      return {
        shrinking: mini.width < midpoint && midpoint < fullWidth,
        error: ['left', 'top', 'right', 'bottom'].map(side => Math.abs(mini[side] - last[side]))
      };
    });
    assert.ok(landing.shrinking && landing.error.every(px => px < 1), 'C shrinks the shell onto the miniature');
    await page.locator('#pet-expand:focus').waitFor();
    await page.evaluate(() => {
      document.getElementById('pet-expand').click();
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    await page.locator('#pet-expand:focus').waitFor();
    assert.equal(await page.locator('#pet-popover').isVisible(), false);
    console.log('PASS  face-centered lift and return, viewport bounds, reduced motion and stable device dimensions at 320–1600px');
  } finally {
    await page.close();
  }
}

module.exports = {
  checkPet, checkPetClock, checkGrowthPaths, checkGrowthStability, checkAdoptionBackups, checkLegacyPetBackups,
  checkFamilyCollection, checkPetDeviceGeometry
};
