import { t, onLanguage } from './language.js';
import { PIXEL_FAMILIES, pixelForms } from './pixel-friends.js';
import { WATER_FORMS, GRASS_FORMS } from './pet-family-forms.js';
import { FINDS, FAMILIAR_PLAY, exploreGarden, rememberedFind, validateFinds } from './pet-finds.js';

export let PET_FORM_DETAILS;
onLanguage(() => {
  PET_FORM_DETAILS = {
    egg: { name: t('알'), stage: 0, description: t('정원에 처음 데려온 알이에요.') },
    'fire-pup': {
      name: t('토도콕'), lineage: 'fire', stage: 1, parent: 'egg',
      description: t('공을 보면 냅다 달려가지만, 가까이 가면 사뭇 조심스러워져요.'),
      ballReaction: t('토도콕이 냅다 뛰어가더니 공 코앞에서 멈췄어요. 잠깐 보다가 한쪽 앞발로 콕 건드렸어요.')
    },
    'fire-runner': {
      name: t('타닥이'), lineage: 'fire', stage: 2, parent: 'fire-pup', habit: 'play',
      description: t('기다릴 때도 앞발 하나가 슬쩍 앞서요. 몇 걸음 뛰고 나서야 뒤를 돌아봐요.'),
      ballReaction: t('타닥이가 공을 따라 발부터 내달렸어요. 몇 걸음 가서야 같이 오나 뒤를 봤어요.')
    },
    'fire-runner-runner': {
      name: t('꼬리팡'), lineage: 'fire', stage: 3, parent: 'fire-runner', habit: 'play',
      description: t('달릴 때 꼬리 끝의 두 갈래 불꽃이 활짝 펼쳐져요.'),
      ballReaction: t('꼬리팡이 두 갈래 불꽃을 펼치며 굴러가는 공을 앞질렀어요.')
    },
    'fire-runner-scout': {
      name: t('호롱꼬'), lineage: 'fire', stage: 3, parent: 'fire-runner', habit: 'explore',
      description: t('꼬리 끝의 불을 높이 들어 길을 살펴요.'),
      ballReaction: t('호롱꼬가 멈춰 서서 꼬리 끝을 높이 들고 공이 굴러간 쪽을 살폈어요.')
    },
    'fire-runner-cuddler': {
      name: t('돌돌이'), lineage: 'fire', stage: 3, parent: 'fire-runner', habit: 'affection',
      description: t('자리에 앉으면 기다란 불꼬리를 풀어 두 발에 감아요.'),
      ballReaction: t('돌돌이가 꼬리 끝으로 공을 살살 감아 발치에 놓았어요.')
    },
    'fire-scout': {
      name: t('킁코'), lineage: 'fire', stage: 2, parent: 'fire-pup', habit: 'explore',
      description: t('낯선 냄새가 나면 발끝으로 서요. 고개를 돌리고 한참 코를 킁킁거려요.'),
      ballReaction: t('킁코가 코부터 흙에 대고 공이 지나간 자리를 킁킁 맡았어요. 긴 귀가 뒤늦게 바닥에 닿았어요.')
    },
    'fire-scout-runner': {
      name: t('팔랑이'), lineage: 'fire', stage: 3, parent: 'fire-scout', habit: 'play',
      description: t('달릴 때 귀를 양옆으로 펼치고 앞발부터 뛰어들어요.'),
      ballReaction: t('팔랑이가 귀를 활짝 펴고 앞발로 튀어 오른 공을 잡았어요.')
    },
    'fire-scout-scout': {
      name: t('소라귀'), lineage: 'fire', stage: 3, parent: 'fire-scout', habit: 'explore',
      description: t('발끝으로 서서 귀를 바짝 말아요. 작은 소리가 난 쪽으로 고개가 기울어요.'),
      ballReaction: t('소라귀가 귀 끝을 바닥에 대고 공이 멈춘 곳까지 찾아갔어요.')
    },
    'fire-scout-cuddler': {
      name: t('귀이불'), lineage: 'fire', stage: 3, parent: 'fire-scout', habit: 'affection',
      description: t('넓은 두 귀를 앞으로 늘어뜨려 품처럼 둘러요.'),
      ballReaction: t('귀이불이 굴러온 공을 넓은 두 귀 사이에 살며시 품었어요.')
    },
    'fire-cuddler': {
      name: t('빼꼼이'), lineage: 'fire', stage: 2, parent: 'fire-pup', habit: 'affection',
      description: t('공이 가까이 오면 갈기 아래에서 앞발 하나만 살짝 내밀어요.'),
      ballReaction: t('빼꼼이가 공을 내 쪽으로 살짝 밀었어요. 돌아온 공에 앞발 끝만 가만히 얹었어요.')
    },
    'fire-cuddler-runner': {
      name: t('해뜰이'), lineage: 'fire', stage: 3, parent: 'fire-cuddler', habit: 'play',
      description: t('뛸 때마다 햇살처럼 뻗은 갈기가 들썩여요.'),
      ballReaction: t('해뜰이가 햇살 같은 갈기를 들썩이며 공 너머로 뛰어올랐어요.')
    },
    'fire-cuddler-scout': {
      name: t('촛불이'), lineage: 'fire', stage: 3, parent: 'fire-cuddler', habit: 'explore',
      description: t('이마 위로 솟은 불꽃이 앞길을 밝혀요.'),
      ballReaction: t('촛불이가 이마의 불을 앞세워 그늘 아래 공을 비췄어요.')
    },
    'fire-cuddler-cuddler': {
      name: t('호빵이'), lineage: 'fire', stage: 3, parent: 'fire-cuddler', habit: 'affection',
      description: t('둥글게 퍼진 갈기 속에 앞발을 포개요.'),
      ballReaction: t('호빵이가 둥근 갈기 사이로 앞발을 내밀어 공을 이쪽으로 살살 밀어 줬어요.')
    },
    ...WATER_FORMS,
    ...GRASS_FORMS,
    ...pixelForms()
  };
});
export const PET_FORMS = Object.keys(PET_FORM_DETAILS);
// Older vaults had a single growth step. A grown pet keeps its final stage and preferred activity.
const RETIRED_FORMS = new Map([
  ['baby', 'grass-hamster'], ['runner', 'grass-runner-runner'],
  ['scout', 'grass-scout-scout'], ['cuddler', 'grass-cuddler-cuddler']
]);
const STORED_FORMS = new Set([...PET_FORMS, ...RETIRED_FORMS.keys()]);

function currentForms(forms) {
  return [...new Set(forms.map(form => RETIRED_FORMS.get(form) ?? form))];
}
export const PET_FAMILIES = { fire: 'fire-pup', water: 'water-kitten', grass: 'grass-hamster', ...PIXEL_FAMILIES };
export const PET_TICK_MS = 20 * 60_000;
export const PET_HATCH_MS = 2 * 60_000;
export const PET_FIRST_GROWTH_MS = 24 * 60 * 60_000;
export const PET_SECOND_GROWTH_MS = 48 * 60 * 60_000;
const FINAL_STAGE_MS = 24 * 60 * 60_000;

const FAMILY_KEYS = Object.keys(PET_FAMILIES);
const STAGE_DURATIONS = [PET_HATCH_MS, PET_FIRST_GROWTH_MS, PET_SECOND_GROWTH_MS, FINAL_STAGE_MS];
const SEED_SPACE = 2 ** 32;
const HABIT_SCORE_MAX = Number.MAX_SAFE_INTEGER;
const BRANCHES = { play: 'runner', explore: 'scout', affection: 'cuddler' };
const CARE_ACTIONS = ['feed', 'snack', 'play', 'explore', 'clean', 'sleep', 'heal', 'pet'];
const scores = ['affection', 'play', 'explore'];
const clamp = (value) => Math.min(100, Math.max(0, value));
const validTime = (value) => Number.isSafeInteger(value) && value >= 0 && value <= 8640000000000000;
const range = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
const scoreHabit = (value) => value + Math.min(2, HABIT_SCORE_MAX - value);
const dateLike = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
// Memo care keeps only the last local date each kind applied, so each kind counts once a day.
const MEMO_CARE_DATES = { write: 'wroteOn', found: 'foundOn', revisit: 'repliedOn' };
const DATE_FIELDS = [...Object.values(MEMO_CARE_DATES), 'wishOn'];
const WISHES = ['play', 'explore', 'pet'];
const NEED_ACTIONS = { snack: 'play', explore: 'play', pet: 'play' };
// Care earned during a growth stage that makes the next form a cherished one.
// Measured with tests/pet-visits.cjs: three visits a day reach it on their own, two visits with
// the day's wish, one visit with the wish and a memo.
const CHERISH_CARE = [0, 8, 20];
const CHECK_IN_MS = 2 * 60 * 60_000;
const AWAY_MS = 6 * 60 * 60_000;
let AWAY_PLACES;
onLanguage(() => {
  AWAY_PLACES = { fire: t('볕 드는 자리에서'), water: t('물가에서'), grass: t('풀숲에서'), legacy: t('정원 한쪽에서') };
});

function localDay(now) {
  const date = new Date(now);
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(part => String(part).padStart(2, '0')).join('-');
}

// The day's wish depends only on the pet and the local date, so every tab agrees without storing it.
function wishOf(pet, now) {
  if (pet.form === 'egg') return undefined;
  const date = new Date(now);
  const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  return WISHES[mixSeed(((pet.growthSeed ?? pet.startedAt) ^ day) >>> 0) % WISHES.length];
}

function isNight(now) {
  const hour = new Date(now).getHours();
  return hour < 6 || hour >= 20;
}

function sleepEnd(now) {
  if (!isNight(now)) return now + 3 * PET_TICK_MS;
  const morning = new Date(now);
  if (morning.getHours() >= 20) morning.setDate(morning.getDate() + 1);
  morning.setHours(6, 0, 0, 0);
  return morning.getTime();
}

function newEgg(now, lineage, growthSeed, discovered = ['egg']) {
  return {
    form: 'egg', lineage, growthSeed, startedAt: now, tickAt: now, hunger: 0, happiness: 70, energy: 90,
    health: 100, poop: 0, sleepStartedAt: 0, sleepTickAt: 0, sleepUntil: 0,
    care: 0, play: 0, explore: 0, affection: 0,
    digestion: 0, memoVisits: 0, discovered: [...discovered]
  };
}

// Keep the original three-way draw for classic eggs and existing deterministic seeds.
const classic = FAMILY_KEYS.filter(key => !Object.hasOwn(PIXEL_FAMILIES, key));
function adoptEgg(now, random, discovered, choice) {
  if (Object.hasOwn(PIXEL_FAMILIES, choice)) return newEgg(now, choice, Math.floor(random() * SEED_SPACE), discovered);
  const roll = random() * classic.length;
  const family = Math.floor(roll);
  return newEgg(now, classic[family], Math.floor((roll - family) * SEED_SPACE), discovered);
}

export function validatePet(value) {
  if (!value || !validTime(value.startedAt) || !Array.isArray(value.discovered)
      || value.discovered.length > STORED_FORMS.size || !value.discovered.every(form => STORED_FORMS.has(form))
      || new Set(value.discovered).size !== value.discovered.length || !value.discovered.includes('egg')
      || (value.memorial !== undefined && (PET_FORM_DETAILS[value.memorial]?.stage !== 3 || !value.discovered.includes(value.memorial)))
      || (value.cherished !== undefined && (!Array.isArray(value.cherished)
        || new Set(value.cherished).size !== value.cherished.length
        || !value.cherished.every(form => form !== 'egg' && value.discovered.includes(form))))) {
    throw new Error(t('펫의 돌봄 기록이 올바르지 않습니다.'));
  }
  if (value.form === 'memorial' && value.memorial !== undefined) {
    const grave = { form: 'memorial', memorial: value.memorial, startedAt: value.startedAt, discovered: currentForms(value.discovered) };
    if (value.cherished !== undefined) grave.cherished = currentForms(value.cherished);
    return grave;
  }
  const fields = ['hunger', 'happiness', 'energy', 'health'];
  if (!STORED_FORMS.has(value.form)
      || (value.lineage !== undefined && value.lineage !== 'legacy' && !FAMILY_KEYS.includes(value.lineage))
      || (value.form !== 'egg' && (PET_FORM_DETAILS[value.form]?.lineage ?? 'legacy') !== (value.lineage ?? 'legacy'))
      || (value.growthSeed !== undefined && !range(value.growthSeed, SEED_SPACE - 1))
      || !validTime(value.tickAt)
      || !fields.every(key => range(value[key], 100))
      || !range(value.care, 100)
      || !scores.every(key => range(value[key], HABIT_SCORE_MAX))
      || !range(value.poop, 3) || !range(value.digestion, 1) || !range(value.memoVisits, 2)
      || !validTime(value.sleepStartedAt) || !validTime(value.sleepTickAt) || !validTime(value.sleepUntil)
      || value.sleepStartedAt > value.sleepTickAt || value.sleepTickAt > value.sleepUntil
      || !value.discovered.includes(value.form)
      || !DATE_FIELDS.every(key => value[key] === undefined || dateLike(value[key]))) {
    throw new Error(t('펫의 돌봄 기록이 올바르지 않습니다.'));
  }
  const clean = newEgg(value.startedAt, value.lineage, value.growthSeed, value.discovered);
  for (const key of Object.keys(clean)) {
    if (key !== 'discovered') clean[key] = value[key];
  }
  for (const key of DATE_FIELDS) {
    if (value[key] !== undefined) clean[key] = value[key];
  }
  if (value.cherished !== undefined) clean.cherished = currentForms(value.cherished);
  if (value.lineage === undefined || value.lineage === 'legacy') clean.lineage = 'grass';
  clean.form = RETIRED_FORMS.get(value.form) ?? value.form;
  clean.discovered = currentForms(value.discovered);
  if (value.finds !== undefined) clean.finds = validateFinds(value.finds);
  if (value.familiarFinds !== undefined) {
    const items = value.familiarFinds;
    if (!Array.isArray(items) || items.length > Object.keys(FINDS).length || new Set(items).size !== items.length
        || !items.every(item => typeof item === 'string' && Object.hasOwn(FINDS, item))) {
      throw new Error(t('펫이 기억하는 물건이 올바르지 않습니다.'));
    }
    clean.familiarFinds = [...items];
  }
  if (value.growthSeed === undefined) delete clean.growthSeed;
  return clean;
}

function rest(pet, now) {
  const ticks = Math.floor((Math.min(now, pet.sleepUntil) - pet.sleepTickAt) / PET_TICK_MS);
  if (ticks <= 0) return;
  pet.energy = clamp(pet.energy + ticks * 24);
  pet.sleepTickAt += ticks * PET_TICK_MS;
}

// People open the garden a few times a day and the extension cannot remind them, so the
// rates are tuned for that rhythm (tests/pet-visits.cjs): a visit twice a day finds a hungry
// pet, not a neglected one. A pet that runs out of energy falls asleep on its own.
function advance(pet, now) {
  const elapsed = Math.floor((now - pet.tickAt) / PET_TICK_MS);
  if (pet.form === 'egg') return;
  if (elapsed > 0) pet.tickAt += elapsed * PET_TICK_MS;
  // After a long absence, keep the pet recoverable and bound the catch-up work.
  for (let index = Math.min(elapsed, 72) - 1; index >= 0; index -= 1) {
    const tick = pet.tickAt - index * PET_TICK_MS;
    rest(pet, tick);
    const asleep = tick > pet.sleepStartedAt && tick <= pet.sleepUntil;
    pet.hunger += Math.min(asleep ? 1 : 4, Math.max(-4, 56 - pet.hunger));
    if (!asleep && pet.energy <= 4) {
      pet.sleepStartedAt = pet.sleepTickAt = tick;
      pet.sleepUntil = sleepEnd(tick);
    } else if (!asleep && pet.energy < 76) pet.energy = Math.min(76, pet.energy + 5);
    pet.happiness += Math.min(3, Math.max(-1, 72 - pet.happiness));
    if (pet.digestion > 0) {
      pet.digestion--;
      pet.poop = Math.min(3, pet.poop + 1);
    } else if (pet.poop > 0) pet.poop--;
    if (pet.hunger >= 75) pet.health = Math.max(15, pet.health - 2);
    else pet.health = clamp(pet.health + 3);
  }
  rest(pet, now);
}

function leadingHabits(pet) {
  const best = Math.max(...scores.map(key => pet[key]));
  return scores.filter(key => pet[key] === best);
}

export function dominantPetHabit(pet) {
  const leaders = leadingHabits(pet);
  return leaders.length === 1 && pet[leaders[0]] > 0 ? leaders[0] : undefined;
}

function mixSeed(value) {
  value = Math.imul(value ^ (value >>> 16), 0x7feb352d);
  value = Math.imul(value ^ (value >>> 15), 0x846ca68b);
  return (value ^ (value >>> 16)) >>> 0;
}

function seedForExistingPet(pet) {
  let seed = (pet.startedAt >>> 0) ^ Math.floor(pet.startedAt / SEED_SPACE);
  for (const character of pet.lineage) {
    seed = Math.imul(seed ^ character.charCodeAt(0), 0x01000193);
  }
  return mixSeed(seed);
}

function chooseBranch(pet) {
  const leaders = leadingHabits(pet);
  if (leaders.length === 1) return BRANCHES[leaders[0]];
  const stage = PET_FORM_DETAILS[pet.form].stage;
  let sample = mixSeed(pet.growthSeed ^ Math.imul(stage, 0x9e3779b9));
  const limit = SEED_SPACE - SEED_SPACE % leaders.length;
  // Reject the tail that cannot be split evenly across the tied habits.
  while (sample >= limit) sample = mixSeed((sample + 0x9e3779b9) >>> 0);
  return BRANCHES[leaders[sample % leaders.length]];
}

function growthDeadline(pet) {
  const duration = STAGE_DURATIONS[PET_FORM_DETAILS[pet.form].stage];
  const deadline = pet.startedAt + duration;
  return validTime(deadline) ? deadline : Infinity;
}

function growthProgress(pet, now) {
  const duration = STAGE_DURATIONS[PET_FORM_DETAILS[pet.form].stage];
  return duration ? Math.floor(clamp(100 * (now - pet.startedAt) / duration)) : 100;
}

function startGrowthStage(pet) {
  pet.care = 0;
  for (const key of scores) pet[key] = 0;
}

function mature(pet, now) {
  const previous = pet.form;
  let event;
  if (previous === 'egg') {
    pet.form = PET_FAMILIES[pet.lineage];
    pet.hunger = 32;
    pet.energy = 80;
    startGrowthStage(pet);
    pet.tickAt = Math.max(pet.tickAt, now);
    event = t('알에서 아기 펫이 태어났어요!');
  } else {
    const cherished = pet.care >= CHERISH_CARE[PET_FORM_DETAILS[previous].stage];
    const branch = chooseBranch(pet);
    const prefix = PET_FORM_DETAILS[previous].stage === 1 ? pet.lineage : previous;
    pet.form = prefix + '-' + branch;
    if (PET_FORM_DETAILS[pet.form].stage === 2) {
      startGrowthStage(pet);
      pet.energy = Math.max(pet.energy, 80);
    }
    event = PET_FORM_DETAILS[pet.form].name + t('의 모습으로 성장했어요!');
    if (cherished) {
      pet.cherished = [...new Set([...(pet.cherished ?? []), pet.form])];
      pet.care = 0;
      event = PET_FORM_DETAILS[pet.form].name + t('의 모습으로 반짝이며 성장했어요! 정성껏 돌본 덕분이에요.');
    }
  }
  pet.startedAt = now;
  if (!pet.discovered.includes(pet.form)) pet.discovered.push(pet.form);
  return event;
}

function settle(value, now) {
  if (value.form === 'memorial') return { pet: value, event: null };
  const pet = { ...value, discovered: [...value.discovered] };
  let event = null;
  for (let deadline = growthDeadline(pet); Number.isFinite(deadline) && deadline <= now; deadline = growthDeadline(pet)) {
    pet.growthSeed ??= seedForExistingPet(pet);
    if (PET_FORM_DETAILS[pet.form].stage === 3) {
      const grave = { form: 'memorial', memorial: pet.form, startedAt: deadline, discovered: pet.discovered };
      if (pet.cherished) grave.cherished = [...pet.cherished];
      return { pet: grave, event: t`${PET_FORM_DETAILS[pet.form].name}의 무덤이 정원에 남았어요.` };
    }
    advance(pet, deadline);
    event = mature(pet, deadline);
  }
  advance(pet, now);
  return { pet, event };
}

export function petEvolution(pet, now = Date.now()) {
  if (!pet || pet.form === 'memorial' || growthDeadline(pet) > now) return null;
  return settle(pet, now);
}

function actionList(pet, now) {
  if (pet.form === 'memorial') return ['newEgg'];
  if (pet.form === 'egg') return ['pet'];
  if (pet.sleepUntil > now) return ['wake'];
  const ready = {
    feed: pet.hunger >= 20,
    snack: pet.hunger >= 8 && pet.happiness < 100,
    play: pet.energy >= 18,
    explore: pet.energy >= 10,
    sleep: pet.energy < 100 || isNight(now),
    clean: pet.poop > 0,
    heal: pet.health < 100,
    pet: true
  };
  const actions = CARE_ACTIONS.filter(action => ready[action]);
  if (rememberedFind(pet, now)) actions.push('remember');
  return actions;
}

function needsOf(pet) {
  const needs = [];
  if (pet.hunger >= 55) needs.push('feed');
  if (pet.happiness <= 30) needs.push('play');
  if (pet.poop) needs.push('clean');
  if (pet.energy <= 30) needs.push('sleep');
  if (pet.health < 85) needs.push('heal');
  return needs;
}

// What the pet did while nobody opened the garden: the last saved change is the last visit.
function awayGreeting(saved, pet, now) {
  if (pet.form === 'egg' || now - saved.tickAt < AWAY_MS) return null;
  const hours = Math.floor((now - saved.tickAt) / 3_600_000);
  const name = petSubject(PET_FORM_DETAILS[pet.form].name);
  const lead = hours >= 48 ? t`${Math.floor(hours / 24)}일 만에 왔네요. ` : t`${hours}시간 만에 왔네요. `;
  const sleeping = pet.sleepUntil > now && pet.sleepStartedAt > saved.tickAt;
  const text = sleeping ? t`${name} 기다리다가 혼자 잠들었어요.`
    : pet.hunger >= 75 ? t`${name} 빈 밥그릇 옆에서 기다렸어요.`
      : t`${name} ${AWAY_PLACES[pet.lineage] ?? AWAY_PLACES.legacy} 기다렸어요.`;
  return { hours, text: lead + text };
}

export function petView(pet, now = Date.now()) {
  if (!pet) return null;
  const { pet: next } = settle(pet, now);
  if (next.form === 'memorial') return { ...next, needs: [], available: actionList(next, now), night: isNight(now) };
  const deadline = growthDeadline(next);
  const sleeping = next.sleepUntil > now;
  const wish = !sleeping && next.wishOn !== localDay(now) ? wishOf(next, now) : undefined;
  return {
    ...next, stage: PET_FORM_DETAILS[next.form].stage,
    lineage: next.form === 'egg' ? undefined : next.lineage,
    nextGrowthAt: PET_FORM_DETAILS[next.form].stage < 3 && Number.isFinite(deadline) ? deadline : null,
    farewellAt: PET_FORM_DETAILS[next.form].stage === 3 && Number.isFinite(deadline) ? deadline : null,
    sleeping, night: isNight(now), wish, away: awayGreeting(pet, next, now),
    growth: PET_FORM_DETAILS[next.form].stage === 3 ? 100 : growthProgress(next, now), needs: needsOf(next), available: actionList(next, now)
  };
}

export function applyPetAction(state, action, now = Date.now(), random = Math.random, choice) {
  if (!state.pet) {
    if (action !== 'adopt') return { changed: false, event: '' };
    state.pet = adoptEgg(now, random, undefined, choice);
    return { changed: true, event: t('따뜻한 알을 데려왔어요.') };
  }
  const { pet, event: evolution } = settle(state.pet, now);
  if (!actionList(pet, now).includes(action)) {
    if (evolution) state.pet = pet;
    return { changed: Boolean(evolution), event: evolution || '' };
  }
  let event;
  let discovery;
  if (action === 'newEgg') {
    state.pet = adoptEgg(now, random, pet.discovered, choice);
    if (pet.cherished) state.pet.cherished = [...pet.cherished];
    return { changed: true, event: t('새 알을 데려왔어요. 만난 펫은 도감에 남아요.') };
  }
  const form = PET_FORM_DETAILS[pet.form];
  const subject = petSubject(form.name);
  // Care counts coming back and answering what the pet needed, so pressing buttons at random
  // earns nothing. The last saved change marks the previous visit.
  if (pet.form !== 'egg') {
    if (now - state.pet.tickAt >= CHECK_IN_MS) pet.care = clamp(pet.care + 5);
    if (needsOf(pet).includes(NEED_ACTIONS[action] ?? action)) pet.care = clamp(pet.care + 4);
  }
  const wished = action === wishOf(pet, now) && pet.wishOn !== localDay(now);
  switch (action) {
    case 'feed':
      pet.hunger = clamp(pet.hunger - 32);
      if (pet.digestion > 0) pet.poop = Math.min(3, pet.poop + 1);
      pet.digestion = 1;
      event = pet.hunger >= 40 ? t`${subject} 밥그릇을 싹 비웠어요. 아직 배가 고파 보여요.` : t`${subject} 밥을 다 먹고 입가를 핥았어요.`;
      break;
    case 'snack':
      pet.hunger = clamp(pet.hunger - 8);
      pet.happiness = clamp(pet.happiness + 12);
      event = t`${subject} 간식을 한입씩 오물오물 씹었어요.`;
      break;
    case 'play':
      pet.energy = clamp(pet.energy - 18);
      pet.hunger = clamp(pet.hunger + 8);
      pet.happiness = clamp(pet.happiness + 22);
      pet.play = scoreHabit(pet.play);
      event = PET_FORM_DETAILS[pet.form].ballReaction
        ?? (pet.energy < 18 ? t('펫이 공을 물고 돌아오더니 바닥에 털썩 앉았어요.') : t('펫이 통통 튀는 공을 쫓아갔어요!'));
      break;
    case 'explore': {
      const place = choice ?? 'grass';
      if (place !== 'grass' && place !== 'water') return { changed: false, event: '' };
      pet.energy = clamp(pet.energy - 10);
      pet.happiness = clamp(pet.happiness + 12);
      pet.explore = scoreHabit(pet.explore);
      discovery = exploreGarden(pet, place, now, random);
      const item = FINDS[discovery];
      event = form.lineage === place && form.exploreReaction && pet.explore === 2
        ? t`${form.exploreReaction} 돌아오는 길에 ${item.name} 하나도 챙겼어요.` : `${subject} ${item.found}`;
      break;
    }
    case 'remember': {
      const find = rememberedFind(pet, now);
      if (!find || find.at !== choice?.at || find.item !== choice.item) return { changed: false, event: '' };
      discovery = find.item;
      pet.finds = pet.finds.map(entry => entry.at === find.at && entry.item === find.item
        ? { ...entry, shared: true } : entry);
      const familiar = pet.familiarFinds || [];
      const known = familiar.includes(discovery);
      if (!known) pet.familiarFinds = [...familiar, discovery];
      event = `${subject} ${known ? FAMILIAR_PLAY[discovery] : FINDS[discovery].shared}`;
      break;
    }
    case 'clean':
      pet.poop = 0;
      event = t`${subject} 말끔해진 자리를 한 바퀴 돌고 앞발을 쭉 뻗었어요.`;
      break;
    case 'sleep':
      pet.sleepStartedAt = now;
      pet.sleepTickAt = now;
      pet.sleepUntil = sleepEnd(now);
      event = isNight(now) ? t`${subject} 몸을 동그랗게 말고 아침까지 잠들었어요.` : t`${subject} 눈을 감고 낮잠을 자기 시작했어요.`;
      break;
    case 'wake':
      pet.sleepUntil = Math.max(pet.sleepTickAt, now);
      event = pet.energy <= 30 ? t`${subject} 눈을 비볐어요. 여전히 졸려 보여요.` : t`${subject} 눈을 뜨고 기지개를 켰어요.`;
      break;
    case 'heal':
      pet.health = clamp(pet.health + 35);
      event = t`${subject} 한결 편안해졌어요.`;
      break;
    case 'pet':
      pet.happiness = clamp(pet.happiness + 7);
      pet.affection = scoreHabit(pet.affection);
      if (pet.form === 'egg') event = t('알이 손길에 살짝 흔들렸어요.');
      else if (pet.energy <= 30) event = t`${subject} 손바닥에 턱을 괴고 눈을 반쯤 감았어요.`;
      else if (pet.affection % 4 === 0) event = t`손을 떼자 ${subject} 한 뼘 다가와 손등에 이마를 댔어요.`;
      else event = form.petReaction ?? t`${subject} 손길을 따라 고개를 기울였어요.`;
      break;
  }
  if (wished) {
    pet.wishOn = localDay(now);
    pet.happiness = clamp(pet.happiness + 10);
    pet.care = clamp(pet.care + 8);
  }
  state.pet = pet;
  return { changed: true, event: discovery ? event : evolution || event, discovery, wished };
}

// The care a growing pet needs before its next form counts as cherished, or undefined once grown.
export function cherishGoal(pet) {
  const stage = PET_FORM_DETAILS[pet.form]?.stage;
  return stage === 1 || stage === 2 ? CHERISH_CARE[stage] : undefined;
}

export function petHatched(pet, now = Date.now()) {
  const view = petView(pet, now);
  return view?.stage > 0;
}

// Korean subject particle after a pet name: 이 after a final consonant, 가 otherwise.
export function petSubject(name) {
  const code = name.charCodeAt(name.length - 1) - 0xac00;
  return name + (code >= 0 && code < 11172 && code % 28 ? t('이') : t('가'));
}

// Writing and rereading memos care for a hatched pet. The caller applies this inside the same
// write as the memo or reply, so imports never feed the pet and another tab cannot repeat it.
// 'write' is a new memo, 'found' a reply to the note the pet found today, and 'revisit' a reply
// to a memo from an earlier day. Habit scores stay untouched so memo use never steers growth.
export function applyMemoCare(state, kind, date, now = Date.now()) {
  const key = MEMO_CARE_DATES[kind];
  if (!state.pet || !key) return '';
  const { pet, event: evolution } = settle(state.pet, now);
  if (pet.form === 'memorial' || pet.form === 'egg' || pet[key] === date) {
    if (evolution) state.pet = pet;
    return '';
  }
  pet[key] = date;
  pet.care = clamp(pet.care + 3);
  const name = petSubject(PET_FORM_DETAILS[pet.form].name);
  let event;
  if (kind === 'write') {
    pet.hunger = clamp(pet.hunger - 40);
    pet.happiness = clamp(pet.happiness + 8);
    event = pet.sleepUntil > now ? t`${name} 잠든 사이 머리맡에 새 쪽지를 두었어요.` : t`${name} 새 쪽지를 받아 들고 배가 든든해졌어요.`;
  } else if (kind === 'found') {
    pet.hunger = clamp(pet.hunger - 15);
    pet.happiness = clamp(pet.happiness + 25);
    event = t`${name} 찾아온 쪽지에 답장이 붙자 신이 났어요.`;
  } else {
    pet.happiness = clamp(pet.happiness + 12);
    event = t`${name} 다시 펼친 쪽지를 함께 들여다봤어요.`;
  }
  state.pet = pet;
  return event;
}
