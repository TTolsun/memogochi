import { t, onLanguage } from '../language.js';
import { petView, applyPetAction, petEvolution, dominantPetHabit, cherishGoal, PET_FORM_DETAILS } from '../pet.js';
import { element } from './dom.js';
import { FINDS, rememberedFind } from '../pet-finds.js';
import { bindPetCollection } from './pet-collection.js';
import { bindStarters, bindPixelPet } from './pixel-pet.js';
import { PIXEL_FAMILIES } from '../pixel-friends.js';
import { bindPetDevice } from './pet-device.js';
import { FAMILY_NAMES, familyHabit, familyPrecursor, familyReaction } from './pet-family-motion.js';

const METERS = ['hunger', 'happiness', 'energy', 'health', 'growth'];
const MAX_TIMEOUT_DELAY = 2_147_483_647;
const EFFECTS = { feed: '🍚', snack: '♪', play: '✦', explore: '✧', clean: '✧', sleep: 'z z', wake: '☀', heal: '✚', pet: '♥', memo: '♥' };
const BABY_POSES = { feed: 'feed', snack: 'feed', play: 'play', explore: 'explore', pet: 'pet', memo: 'pet' };
const FIRE_PUP_HABITS = {
  play: { action: 'play', reaction: 'pup-tap' },
  explore: { action: 'explore', reaction: 'sniff' },
  affection: { action: 'pet', reaction: 'nestle' }
};
let ACTIVE_HABITS;
onLanguage(() => {
  ACTIVE_HABITS = {
    play: t('자주 한 활동 · 공놀이'),
    explore: t('자주 한 활동 · 정원 탐색'),
    affection: t('자주 한 활동 · 쓰다듬기')
  };
});
const FIRE_MOTIONS = {
  'fire-runner': ['play', 'look-back'],
  'fire-scout': ['explore', 'nose-first'],
  'fire-cuddler': ['pet', 'nestle'],
  'fire-runner-runner': ['play', 'dash'],
  'fire-runner-scout': ['explore', 'beacon'],
  'fire-runner-cuddler': ['pet', 'nestle'],
  'fire-scout-runner': ['play', 'flutter'],
  'fire-scout-scout': ['explore', 'sniff'],
  'fire-scout-cuddler': ['pet', 'nestle'],
  'fire-cuddler-runner': ['play', 'flutter'],
  'fire-cuddler-scout': ['explore', 'beacon'],
  'fire-cuddler-cuddler': ['pet', 'nestle']
};
const PLAY_MOTIONS = {
  'fire-pup': 'pup-tap', 'fire-runner': 'look-back', 'fire-scout': 'nose-first', 'fire-cuddler': 'paw-rest',
  'fire-scout-runner': 'flutter', 'fire-runner-scout': 'beacon',
  'fire-scout-scout': 'sniff', 'fire-cuddler-scout': 'beacon', 'fire-scout-cuddler': 'nestle',
  'fire-cuddler-cuddler': 'nestle', 'fire-runner-cuddler': 'nestle',
  'fire-cuddler-runner': 'flutter'
};
const HABIT_ACTIONS = { play: 'play', explore: 'explore', affection: 'pet' };
const FIRE_PRECURSORS = {
  'fire-runner': {
    play: 'dash',
    explore: 'beacon',
    affection: 'nestle'
  },
  'fire-scout': {
    play: 'flutter',
    explore: 'sniff',
    affection: 'nestle'
  },
  'fire-cuddler': {
    play: 'flutter',
    explore: 'beacon',
    affection: 'nestle'
  }
};
let NEEDS;
onLanguage(() => {
  NEEDS = {
    feed: t('빈 그릇을 바라보고 있어요. 배가 고픈가 봐요.'), play: t('같이 놀고 싶어요.'), clean: t('정원을 청소해 주세요.'),
    sleep: t('자꾸 눈을 비비네요. 졸린가 봐요.'), heal: t('몸이 아파요.'), pet: t('곁에서 돌봐 주세요.')
  };
});
let ADULT_NEEDS;
onLanguage(() => {
  ADULT_NEEDS = { feed: t('배가 고파 보여요.'), sleep: t('기력이 떨어졌어요.') };
});
const ADULT_NEED_SYMBOLS = { feed: '🍎', sleep: '🌙', heal: '🩹', clean: '🧹', play: '🎾' };
let WISHES;
onLanguage(() => {
  WISHES = {
    play: ['🎾', t('오늘은 공놀이를 하고 싶어 해요.')],
    explore: ['🍃', t('오늘은 정원을 둘러보고 싶어 해요.')],
    pet: ['💗', t('오늘은 쓰다듬어 주길 바라요.')]
  };
});

function formName(form) {
  return PET_FORM_DETAILS[form]?.name;
}

function precursor(form, habit) {
  const next = FIRE_PRECURSORS[form]?.[habit];
  if (next) return { action: HABIT_ACTIONS[habit], reaction: next, preview: true };
  return familyPrecursor(form, habit);
}

function growthHint(pet) {
  if (!FAMILY_NAMES[pet?.lineage] || pet.stage < 1 || pet.stage >= 3) return '';
  return ACTIVE_HABITS[dominantPetHabit(pet)] || '';
}

// Shows how close this growth stage is to a cherished evolution, so care has a visible goal.
function careHint(pet) {
  const goal = pet && cherishGoal(pet);
  if (!goal) return '';
  return pet.care >= goal ? t`정성 ${goal}/${goal} · 반짝일 준비 완료`
    : t`정성 ${pet.care}/${goal} · 바람을 들어주세요`;
}

function growthTime(pet, now) {
  if (!Number.isFinite(pet?.nextGrowthAt)) return t('완료');
  const remaining = Math.max(0, pet.nextGrowthAt - now);
  if (remaining < 60000) return t('1분 미만');
  const minutes = Math.ceil(remaining / 60000);
  if (minutes >= 60) return t`${Math.floor(minutes / 60)}시간${minutes % 60 ? ' ' + (minutes % 60) + t('분') : ''} 남음`;
  return t`${minutes}분 남음`;
}

export function bindPet(change, saveError, editorReturn) {
  const garden = element('pet');
  const habitat = element('pet-habitat');
  const sprite = element('pet-sprite');
  const spriteButton = element('pet-sprite-button');
  const picker = bindStarters(act);
  const pixel = bindPixelPet();
  const device = bindPetDevice(act, editorReturn, () => {
    rest = undefined;
    clearEffect();
    status.textContent = '';
    render(current);
  }, pixel.showCatch);
  const collection = bindPetCollection();
  const status = element('pet-status');
  const meters = METERS.map(key => [key, element('pet-' + key)]);
  let current;
  let pending;
  let active = false;
  let effectTimer;
  let growthTimer;
  let scheduledGrowth;
  let habit;
  let lastHabit = 0;
  let retryGrowthAt = 0;
  let greeted;
  // The pose of the last care action stays on screen until the next action or a change in the pet's state.
  let rest;
  let offeredFind;

  function scheduleGrowth(at, now) {
    if (at === scheduledGrowth) return;
    clearTimeout(growthTimer);
    scheduledGrowth = Number.isFinite(at) ? at : undefined;
    if (scheduledGrowth === undefined) return;
    const delay = Math.min(MAX_TIMEOUT_DELAY, Math.max(0, scheduledGrowth - now));
    growthTimer = setTimeout(() => {
      scheduledGrowth = undefined;
      if (active) render(current);
    }, delay);
  }

  function habitOf(pet) {
    const next = pet?.stage === 2 && precursor(pet.form, dominantPetHabit(pet));
    if (next) return next;
    const fire = FIRE_MOTIONS[pet?.form];
    if (fire) {
      const [action, reaction] = fire;
      return { action, reaction };
    }
    const details = PET_FORM_DETAILS[pet?.form];
    const leading = details?.stage === 1 ? dominantPetHabit(pet) : undefined;
    if (pet?.form === 'fire-pup') return FIRE_PUP_HABITS[leading];
    if (details?.lineage) return familyHabit(pet, leading);
  }

  function render(value) {
    active = true;
    current = value;
    const now = Date.now();
    const pet = petView(current, now);
    const evolved = pet?.form !== current?.form;
    if (evolved && !pending && now >= retryGrowthAt) void saveGrowth();
    scheduleGrowth(evolved && !pending ? retryGrowthAt : pet?.nextGrowthAt ?? pet?.farewellAt, now);
    const form = pet?.form || 'egg';
    const atGrave = form === 'memorial';
    if (atGrave) clearEffect();
    const stage = pet?.stage ?? 0;
    const motion = habitat.dataset.motion;
    const available = pet?.available || ['adopt'];
    const conditions = pet?.needs.map(need => (stage > 1 || motion) && ADULT_NEEDS[need] || NEEDS[need]).filter(Boolean).slice(0, 2).join(' ');
    const needSymbol = element('pet-need-symbol');
    needSymbol.textContent = !pet || pet.sleeping ? ''
      : stage > 1 && ADULT_NEED_SYMBOLS[pet.needs[0]] || (stage > 0 && WISHES[pet.wish]?.[0]) || '';
    needSymbol.dataset.wish = String(Boolean(pet?.wish) && !(stage > 1 && ADULT_NEED_SYMBOLS[pet.needs[0]]));
    needSymbol.hidden = !needSymbol.textContent;
    const grave = element('pet-memorial');
    grave.hidden = !atGrave;
    const name = atGrave ? formName(pet.memorial) + t('의 무덤') : pet ? formName(form) : t('낯선 알');
    grave.alt = atGrave ? name : '';
    offeredFind = !pet?.sleeping && rememberedFind(pet, now);
    const souvenir = element('pet-souvenir');
    const remember = element('pet-remember');
    souvenir.hidden = remember.hidden = !offeredFind;
    remember.disabled = Boolean(pending);
    if (offeredFind) {
      const item = FINDS[offeredFind.item];
      const art = `art/finds/${offeredFind.item}.png`;
      if (souvenir.getAttribute('src') !== art) souvenir.setAttribute('src', art);
      const place = item.place === 'water' ? t('물가') : t('풀숲');
      remember.textContent = t`${offeredFind.when} ${place}에서 찾은 ${item.name} · 함께 보기`;
    } else {
      souvenir.removeAttribute('src');
      remember.textContent = '';
    }
    element('pet-lcd-name').textContent = name;
    element('pet-name').textContent = name;
    const nextGrowth = element('pet-growth-hint');
    nextGrowth.textContent = [growthHint(pet), careHint(pet)].filter(Boolean).join('\n');
    nextGrowth.hidden = !nextGrowth.textContent;
    const condition = element('pet-condition');
    condition.textContent = pet?.sleeping ? t('잠들었어요.') : conditions || WISHES[pet?.wish]?.[1] || '';
    if (pet?.away && greeted !== current.tickAt && !pending && !status.textContent) {
      greeted = current.tickAt;
      status.textContent = pet.away.text;
    }
    condition.hidden = !condition.textContent;
    habit = pet?.sleeping || pet?.needs.includes('heal') ? undefined : habitOf(pet);
    if (stage > 1 && habit) garden.dataset.preference = PET_FORM_DETAILS[form].habit;
    else delete garden.dataset.preference;
    habitat.dataset.form = form;
    habitat.dataset.stage = stage;
    habitat.classList.toggle('pet-night', Boolean(pet?.night));
    habitat.classList.toggle('pet-sleeping', Boolean(pet?.sleeping));
    habitat.classList.toggle('pet-sick', Boolean(pet?.needs.includes('heal')));
    const idlePose = pet?.needs.includes('heal') ? 'sick' : pet?.needs.includes('feed') ? 'hungry' : pet?.needs.includes('sleep') ? 'tired' : '';
    const modern = stage > 0 && Boolean(FAMILY_NAMES[pet?.lineage]);
    const restState = pet ? `${Boolean(pet.sleeping)}|${pet.needs.join()}` : '';
    if (rest && (rest.form !== form || (rest.state !== undefined && rest.state !== restState))) rest = undefined;
    // Compare later states with the one the action left behind, not the one it started from.
    if (rest && !motion && rest.state === undefined) rest.state = restState;
    const shown = motion || rest?.motion;
    const preview = motion ? habitat.dataset.preview === 'true' : Boolean(rest?.preview);
    const actionPose = modern && shown === 'wake' ? 'wake' : BABY_POSES[shown];
    const pose = stage === 1 ? (pet.sleeping ? 'sleep' : actionPose || idlePose)
      : stage === 2 && preview ? 'habit-' + shown
        : modern && shown === 'play' ? 'play' : '';
    const pixelForm = PIXEL_FAMILIES[pet?.lineage] ? form : '';
    pixel.update(stage > 0 ? form : '', motion, pet?.sleeping ? 'sleep' : idlePose, pet?.away);
    spriteButton.hidden = atGrave;
    if (atGrave) sprite.removeAttribute('src');
    else {
      const source = pixelForm ? 'art/' + pixelForm + '.png' : `art/${form}${pose ? '-' + pose : ''}.png`;
      if (sprite.getAttribute('src') !== source) sprite.src = source;
    }
    sprite.alt = name;
    if (document.body.classList.contains('editor-layout')) {
      const mini = element('pet-mini-image');
      const source = atGrave ? 'art/memorial.png' : sprite.getAttribute('src');
      if (mini.getAttribute('src') !== source) mini.src = source;
      element('pet-mini-name').textContent = name;
    }
    spriteButton.disabled = !available.includes('pet');
    spriteButton.setAttribute('aria-disabled', String(Boolean(pending) || spriteButton.disabled));
    spriteButton.setAttribute('aria-label', form === 'egg' ? t('알 쓰다듬기') : name + t(' 쓰다듬기'));
    element('pet-poop').hidden = !pet?.poop;
    element('pet-meters').hidden = !pet || atGrave;
    for (const [key, meter] of meters) {
      const score = Math.round(pet?.[key] ?? 0);
      meter.closest('div').hidden = form === 'egg' && key !== 'growth';
      meter.value = score;
      if (key === 'growth') {
        const time = pet ? growthTime(pet, now) : '';
        meter.nextElementSibling.textContent = time;
        meter.setAttribute('aria-valuetext', time);
      } else {
        meter.nextElementSibling.textContent = score;
      }
    }
    device.update(pet, Boolean(pending));
    collection.update(pet?.discovered || [], pet?.form, pet?.cherished || []);
  }

  function clearEffect() {
    clearTimeout(effectTimer);
    delete habitat.dataset.motion;
    delete habitat.dataset.reaction;
    delete habitat.dataset.preview;
    delete habitat.dataset.discovery;
    element('pet-effect').textContent = '';
  }

  function showEffect(action, reaction, preview = false, followUp, discovery) {
    clearEffect();
    lastHabit = Date.now();
    // Restart the animation when the same action was just used.
    void sprite.offsetWidth;
    habitat.dataset.motion = action;
    if (reaction) habitat.dataset.reaction = reaction;
    if (preview) habitat.dataset.preview = 'true';
    if (discovery) habitat.dataset.discovery = discovery;
    const characterPlay = action === 'play' && FAMILY_NAMES[PET_FORM_DETAILS[current?.form]?.lineage];
    const effect = element('pet-effect');
    if (discovery) {
      const art = new Image();
      art.alt = '';
      art.src = `art/finds/${discovery}.png`;
      effect.replaceChildren(art);
    } else effect.textContent = characterPlay || preview ? '' : EFFECTS[action] || '✦';
    render(current);
    effectTimer = setTimeout(() => {
      clearEffect();
      render(current);
      if (followUp && current && device.isIdle() && !pending && !document.hidden) {
        const next = precursor(current.form, dominantPetHabit(current));
        if (next?.action === 'play') showEffect(next.action, next.reaction, true);
      }
    }, action === 'evolve' ? 1750 : 1300);
  }

  async function saveGrowth() {
    const request = {};
    pending = request;
    try {
      let evolution;
      let previousForm;
      let previousCherished;
      await change(state => {
        previousForm = state.pet?.form;
        previousCherished = state.pet?.cherished?.length ?? 0;
        evolution = petEvolution(state.pet);
        if (!evolution) return false;
        state.pet = evolution.pet;
        return true;
      });
      if (pending === request && evolution) {
        showEvolution(previousForm, evolution.event, (evolution.pet.cherished?.length ?? 0) > previousCherished);
      }
    } catch (error) {
      if (pending === request) {
        retryGrowthAt = Date.now() + 15000;
        status.textContent = saveError(error);
      }
    } finally {
      if (pending === request) {
        pending = undefined;
        render(current);
      }
    }
  }

  function showEvolution(previousForm, event, cherished) {
    const form = current?.form;
    if (form === 'memorial') {
      status.textContent = event;
      return;
    }
    status.textContent = FAMILY_NAMES[PET_FORM_DETAILS[form]?.lineage] && FAMILY_NAMES[PET_FORM_DETAILS[previousForm]?.lineage]
      ? t`${formName(previousForm)}에서 ${formName(form)} 모습으로 ${cherished ? t('반짝이며 ') : ''}자랐어요. `
        + (cherished ? t('정성껏 돌본 덕분에 도감에 정성 표시가 남았어요.') : t('앞서 함께 지낸 날들은 그대로 이어져요.'))
      : event;
    if (!document.hidden && device.isIdle()) showEffect('evolve');
  }

  async function act(action, gameOwner, choice) {
    if (!active || pending) return;
    if (!choice && (action === 'adopt' || action === 'newEgg')) {
      picker.open(action);
      return;
    }
    const request = {};
    pending = request;
    render(current);
    const roll = ['adopt', 'newEgg', 'explore'].includes(action) ? Math.random() : undefined;
    try {
      let result;
      let previousForm;
      let previousCherished;
      await change(state => {
        previousForm = state.pet?.form;
        previousCherished = state.pet?.cherished?.length ?? 0;
        const now = Date.now();
        const playable = gameOwner && petView(state.pet, now);
        if (gameOwner && (playable?.form !== gameOwner.form || playable?.startedAt !== gameOwner.startedAt)) {
          result = { changed: false, event: t('펫 상태가 바뀌어 이번 공놀이를 기록하지 못했어요.') };
          return false;
        }
        result = applyPetAction(state, action, now, roll === undefined ? undefined : () => roll, choice);
        return result.changed;
      });
      if (pending !== request) return;
      if (result.changed && !result.discovery && previousForm && current?.form !== previousForm && action !== 'newEgg') {
        showEvolution(previousForm, result.event, (current?.cherished?.length ?? 0) > previousCherished);
      } else {
        if (result.changed) {
          const reactionText = gameOwner?.hits === 0
            ? t('공을 주워 와서 손등에 툭 밀어 줬어요. 한 번 더 던져 줄까요?') : result.event;
          status.textContent = (result.wished ? t('오늘의 바람을 들어줬어요. ') : '') + reactionText;
          const [habitAction, motion] = FIRE_MOTIONS[current?.form] || [];
          const next = action === 'explore' || action === 'pet'
            ? precursor(current?.form, action === 'pet' ? 'affection' : action) : undefined;
          const reaction = familyReaction(current?.form, action) || (action === 'play'
            ? PLAY_MOTIONS[current?.form] || (motion && 'dash') : action === habitAction ? motion : undefined);
          const cueAfterPlay = action === 'play' && PET_FORM_DETAILS[current?.form]?.stage === 2;
          rest = { motion: action, preview: Boolean(next), form: current?.form };
          showEffect(action, next?.reaction || reaction, Boolean(next), cueAfterPlay, result.discovery);
        } else {
          status.textContent = result.event || t('펫 상태가 바뀌었어요. 지금 할 수 있는 행동을 골라 주세요.');
        }
      }
    } catch (error) {
      if (pending === request) status.textContent = saveError(error);
    } finally {
      if (pending === request) {
        pending = undefined;
        render(current);
      }
    }
  }

  spriteButton.addEventListener('click', () => {
    if (device.isIdle()) act('pet');
  });
  element('pet-remember').addEventListener('click', () => {
    if (device.isIdle() && offeredFind) void act('remember', undefined, offeredFind);
  });
  document.addEventListener('visibilitychange', () => {
    if (active && !document.hidden) render(current);
  });
  setInterval(() => {
    if (!active || document.hidden) return;
    render(current);
    const now = Date.now();
    if (device.isIdle() && habit && !pending && !habitat.dataset.motion && now - lastHabit >= 15000) {
      lastHabit = now;
      showEffect(habit.action, habit.reaction, habit.preview);
    }
  }, 5000);

  function reset() {
    active = false;
    picker.reset();
    pixel.reset();
    offeredFind = undefined;
    element('pet-souvenir').removeAttribute('src');
    for (const id of ['pet-remember', 'pet-souvenir']) {
      element(id).hidden = true;
      element(id).textContent = '';
    }
    current = pending = undefined;
    scheduleGrowth(undefined, Date.now());
    device.reset();
    status.textContent = '';
    clearEffect();
    collection.reset();
    element('pet-lcd-name').textContent = '';
    element('pet-mini-name').textContent = '';
    element('pet-mini-image').removeAttribute('src');
    element('pet-name').textContent = '';
    element('pet-condition').textContent = '';
    const hint = element('pet-growth-hint');
    hint.textContent = '';
    hint.hidden = true;
    habit = undefined;
    rest = undefined;
    lastHabit = 0;
    retryGrowthAt = 0;
    greeted = undefined;
    element('pet-need-symbol').textContent = '';
    element('pet-need-symbol').hidden = true;
    element('pet-poop').hidden = true;
    element('pet-memorial').hidden = true;
    element('pet-memorial').alt = '';
    element('pet-meters').hidden = true;
    for (const [, meter] of meters) {
      meter.removeAttribute('value');
      meter.removeAttribute('aria-valuetext');
      meter.nextElementSibling.textContent = '';
    }
    habitat.classList.remove('pet-night', 'pet-sleeping', 'pet-sick');
    delete habitat.dataset.form;
    delete habitat.dataset.stage;
    delete garden.dataset.preference;
    sprite.removeAttribute('src');
    sprite.alt = '';
  }

  function readMemo(message) {
    status.textContent = message;
    if (device.isIdle()) showEffect('memo');
  }

  function reactToSave() {
    const pet = petView(current);
    if (pet?.stage > 0 && !pet.sleeping && !pending && !habitat.dataset.motion) pixel.celebrate();
  }

  function reactToReading() {
    const pet = petView(current);
    if (pet?.stage > 0 && !pet.sleeping && device.isIdle() && !pending && habitat.dataset.motion !== 'evolve') {
      showEffect('memo');
    }
  }

  return { render, reset, readMemo, reactToReading, reactToSave };
}
