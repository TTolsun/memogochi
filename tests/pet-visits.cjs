// Simulates people who open the garden on a fixed daily rhythm and reports
// what the pet looks like each time they come back. Run directly to print a
// table: node pet-visits.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const {extension} = require('./browser.cjs');

const HOUR = 60 * 60_000;
const SCHEDULES = {
  '하루 세 번': [8.5, 13, 22],
  '하루 두 번': [8.5, 22],
  '하루 한 번': [21],
  '사흘에 한 번': [21]
};

function load() {
  return import(pathToFileURL(path.join(extension, 'pet.js')).href);
}

// A caring but unhurried visitor: answers each visible need once, plays a
// little, and puts the pet to bed on evening visits.
function careFor(pet, view, state, now) {
  const actions = [];
  const run = action => {
    if (!pet.petView(state.pet, now).available.includes(action)) return false;
    pet.applyPetAction(state, action, now, () => 0);
    actions.push(action);
    return true;
  };
  const current = () => pet.petView(state.pet, now);
  if (current().sleeping && new Date(now).getHours() >= 8) run('wake');
  while (current().hunger >= 40 && run('feed'));
  if (current().poop) run('clean');
  if (current().health < 85) run('heal');
  if (current().wish) run(current().wish);
  if (current().happiness < 60) run(current().energy >= 30 ? 'play' : 'pet');
  run('pet');
  const hour = new Date(now).getHours();
  if (hour >= 20 || current().energy <= 30) run('sleep');
  return actions;
}

async function simulate(name, days = 4, start = new Date(2050, 0, 3, 7).getTime()) {
  const pet = await load();
  const state = {};
  // The first sitting: adopt, watch it hatch, and look after the baby for a while.
  const adopted = start - 3 * HOUR;
  pet.applyPetAction(state, 'adopt', adopted, () => 0);
  pet.applyPetAction(state, 'pet', adopted + 60_000);
  for (const minutes of [3, 12, 25]) careFor(pet, null, state, adopted + minutes * 60_000);
  const hours = SCHEDULES[name];
  const step = name === '사흘에 한 번' ? 3 : 1;
  const visits = [];
  const growthCare = [];
  let last = adopted + 25 * 60_000;
  for (let day = 0; day < days * step; day += step) {
    for (const hour of hours) {
      const now = start + (day * 24 + hour - 7) * HOUR;
      const due = pet.petView(state.pet, last).nextGrowthAt;
      if (due && due <= now) growthCare.push(pet.petView(state.pet, due - 1).care);
      last = now;
      const view = pet.petView(state.pet, now);
      visits.push({
        at: `D${day + 1} ${String(Math.floor(hour)).padStart(2, '0')}:${hour % 1 ? '30' : '00'}`,
        form: view.form, hunger: view.hunger, happiness: view.happiness, energy: view.energy,
        health: view.health, poop: view.poop, sleeping: view.sleeping, needs: view.needs.join(','),
        greeting: view.away?.text ?? '', care: view.care,
        did: careFor(pet, view, state, now).join(',')
      });
    }
  }
  return {visits, growthCare, discovered: state.pet.discovered, cherished: state.pet.cherished ?? []};
}

// Ordinary rhythms must not meet a neglected pet: the default experience
// decides whether people keep coming back.
async function checkVisitRhythm() {
  for (const name of ['하루 세 번', '하루 두 번', '하루 한 번']) {
    const {visits} = await simulate(name);
    for (const visit of visits.slice(1)) {
      assert.ok(visit.health >= 70, `${name} ${visit.at}: health ${visit.health}`);
      assert.ok(visit.hunger <= 85, `${name} ${visit.at}: hunger ${visit.hunger}`);
    }
  }
  console.log('PASS  daily visit rhythms keep the pet recoverable between visits');
}

async function checkCareGrowth() {
  const pet = await load();
  const noon = new Date(2050, 0, 1, 12).getTime();
  const hatch = noon + 2 * 60_000;
  const state = {};
  pet.applyPetAction(state, 'adopt', noon, () => 0);
  const view = pet.petView(state.pet, hatch);
  assert.ok(['play', 'explore', 'pet'].includes(view.wish), 'a hatched pet has a wish for the day');
  assert.equal(pet.petView(state.pet, noon).wish, undefined, 'eggs have no wish');
  assert.equal(pet.petView(state.pet, hatch + 60_000).wish, view.wish, 'the wish holds for the whole day');
  const before = pet.petView(state.pet, hatch).happiness;
  const granted = pet.applyPetAction(state, view.wish, hatch);
  assert.equal(granted.wished, true);
  assert.equal(state.pet.wishOn, '2050-01-01');
  assert.ok(state.pet.happiness >= Math.min(100, before + 10));
  assert.equal(pet.petView(state.pet, hatch).wish, undefined, 'a granted wish waits for the next day');
  assert.equal(pet.applyPetAction(state, view.wish, hatch + 60_000).wished, false);
  assert.ok(pet.petView(state.pet, new Date(2050, 0, 2, 9).getTime()).wish, 'a new day brings a new wish');

  // The wish alone reaches the first stage's goal, so the next form is cherished.
  assert.ok(state.pet.care >= pet.cherishGoal(pet.petView(state.pet, hatch)));
  const firstGrowth = hatch + pet.PET_FIRST_GROWTH_MS;
  const grown = pet.petView(state.pet, firstGrowth);
  assert.equal(grown.stage, 2);
  assert.deepEqual(grown.cherished, [grown.form]);
  const evolved = pet.petEvolution(state.pet, firstGrowth);
  assert.match(evolved.event, /반짝이며 성장했어요/);
  assert.equal(evolved.pet.care, 0, 'each growth stage starts its care again');

  // A pet nobody looks after grows on schedule but without the cherished mark.
  const lonely = {};
  pet.applyPetAction(lonely, 'adopt', noon, () => 0);
  const plain = pet.petView(lonely.pet, firstGrowth);
  assert.equal(plain.stage, 2);
  assert.equal(plain.cherished, undefined);

  // Coming back after a while and answering needs both count; idle presses do not.
  const visit = {pet: evolved.pet};
  const later = firstGrowth + 3 * HOUR;
  pet.applyPetAction(visit, 'pet', later);
  assert.equal(visit.pet.care, 5 + (pet.petView(evolved.pet, later).needs.includes('play') ? 4 : 0));
  const careAfterVisit = visit.pet.care;
  pet.applyPetAction(visit, 'pet', later + 60_000);
  assert.equal(visit.pet.care, careAfterVisit, 'petting a content pet again earns no care');

  const finalTime = firstGrowth + pet.PET_SECOND_GROWTH_MS;
  const final = pet.petEvolution(evolved.pet, finalTime).pet;
  const finalView = pet.petView(final, finalTime);
  assert.equal(finalView.growth, 100);
  const grave = pet.petEvolution(final, finalView.farewellAt).pet;
  const nextVisit = {pet: pet.validatePet(JSON.parse(JSON.stringify(grave)))};
  assert.deepEqual(nextVisit.pet.cherished, evolved.pet.cherished);
  assert.equal(pet.applyMemoCare(nextVisit, 'write', '2050-01-10', finalView.farewellAt), '');
  assert.deepEqual(nextVisit.pet, grave);
  pet.applyPetAction(nextVisit, 'newEgg', finalView.farewellAt + HOUR);
  assert.deepEqual(nextVisit.pet.cherished, evolved.pet.cherished);

  // Records written before these fields still validate without gaining them.
  const old = {...evolved.pet};
  delete old.cherished;
  delete old.wishOn;
  assert.deepEqual(Object.keys(pet.validatePet(old)).filter(key => ['cherished', 'wishOn'].includes(key)), []);
  assert.deepEqual(pet.validatePet(evolved.pet).cherished, evolved.pet.cherished);
  assert.throws(() => pet.validatePet({...evolved.pet, cherished: ['egg']}));
  assert.throws(() => pet.validatePet({...evolved.pet, cherished: ['grass-hamster']}), 'cherished forms must be discovered');
  assert.throws(() => pet.validatePet({...evolved.pet, wishOn: 'tomorrow'}));

  // A long absence greets the visitor; a tired pet falls asleep on its own meanwhile.
  assert.equal(pet.petView(evolved.pet, firstGrowth + 5 * HOUR).away, null);
  const away = pet.petView(evolved.pet, firstGrowth + 20 * HOUR);
  assert.match(away.away.text, /^20시간 만에 왔네요\. /);
  const tired = {...evolved.pet, energy: 4, tickAt: firstGrowth, sleepStartedAt: 0, sleepTickAt: 0, sleepUntil: 0};
  const napping = pet.petView(tired, firstGrowth + 2 * 20 * 60_000);
  assert.equal(napping.sleeping, true, 'a pet out of energy naps by itself');
  console.log('PASS  daily wish, care from visits and needs, cherished growth, away greeting and naps');
}

if (require.main === module) {
  (async () => {
    for (const name of Object.keys(SCHEDULES)) {
      const {visits, discovered, cherished} = await simulate(name);
      console.log('\n## ' + name);
      console.table(visits);
      console.log('발견:', discovered.join(' '), cherished.length ? '| 정성: ' + cherished.join(' ') : '');
    }
  })();
}

module.exports = {simulate, checkVisitRhythm, checkCareGrowth};
