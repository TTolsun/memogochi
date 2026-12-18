import { t, onLanguage, language } from '../language.js';
import { createBallGame, pressBallGame, throwOptions } from '../ball-game.js';
import { PET_FORM_DETAILS } from '../pet.js';
import { isArchiveSearchShortcut } from './archive.js';
import { element } from './dom.js';

let MENUS;
onLanguage(() => {
  MENUS = {
    egg: { title: t('알 돌보기'), actions: ['adopt', 'pet'] },
    food: { title: t('먹이 주기'), actions: ['feed', 'snack'] },
    activity: { title: t('함께 놀기'), actions: ['play', 'explore', 'pet'] },
    trail: { title: t('어디를 살필까요?'), actions: ['grass', 'water'] },
    clean: { title: t('정원 청소'), actions: ['clean'] },
    lamp: { title: t('조명'), actions: ['sleep', 'wake'] },
    heal: { title: t('치료'), actions: ['heal'] },
    status: { title: t('펫 상태') },
    restart: { title: t('새 알'), actions: ['newEgg'] }
  };
});
const PANELS = { clock: 'pet-clock', status: 'pet-state', menu: 'pet-menu', confirm: 'pet-confirm', game: 'pet-game' };
const KEYS = { a: 'a', b: 'b', c: 'c', ArrowRight: 'a' };
let DIRECTION_NAMES;
onLanguage(() => {
  DIRECTION_NAMES = { left: t('왼쪽'), center: t('가운데'), right: t('오른쪽'), low: t('굴리기'), high: t('띄우기') };
});
let BALL_CUES;
onLanguage(() => {
  BALL_CUES = {
    left: t('왼쪽으로 몸을 기울였어요.'), center: t('가운데에서 몸을 곧추세웠어요.'), right: t('오른쪽으로 몸을 기울였어요.'),
    low: t('배를 땅에 붙이고 앞발을 내밀었어요.'), high: t('몸을 길게 펴고 위로 뛰어올랐어요.')
  };
});
let BALL_BUTTON;
onLanguage(() => {
  BALL_BUTTON = { ready: t('시작'), aim: t('던지기'), result: t('다음'), complete: t('정원') };
});
const STARTER_MISS_HABITS = { fire: 'play', water: 'explore', grass: 'affection' };
let HIGH_MISS_TEXT;
onLanguage(() => {
  HIGH_MISS_TEXT = {
    play: t('공을 지나쳐서 뒤를 돌아봐요.'),
    explore: t('공이 떨어진 자리를 살펴봐요.'),
    affection: t('한 발 물러나 공을 바라봐요.')
  };
});
let FORMAT_TIME;
onLanguage(() => { FORMAT_TIME = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit', hour12: false }); });
let FORMAT_DAY;
onLanguage(() => { FORMAT_DAY = new Intl.DateTimeFormat(language, { month: 'long', day: 'numeric', weekday: 'long' }); });

function keysFor(pet) {
  if (!pet) return ['egg'];
  if (pet.form === 'memorial') return ['restart'];
  if (pet.form === 'egg') return ['egg', 'status'];
  return ['food', 'activity', 'clean', 'lamp', 'heal', 'status'];
}

// Both sprites use object-fit: contain. The miniature centers the art; the full sprite rests on the floor.
function faceY(box, image, bottomAligned) {
  const height = image.naturalWidth
    ? Math.min(box.height, box.width * image.naturalHeight / image.naturalWidth)
    : box.height;
  return box.top + (box.height - height) * (bottomAligned ? 1 : 0.5) + height * 0.4;
}

export function bindPetDevice(act, editorReturn, startGame, showCatch) {
  const shell = element('pet-device');
  const trigger = element('pet-expand');
  const popover = element('pet-popover');
  const dock = element('pet-dock');
  const garden = element('pet');
  const notes = popover.querySelector('.pet-popover-notes');
  const habitat = element('pet-habitat');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const buttonB = element('pet-b');
  const previousPage = element('pet-state-prev');
  const nextPage = element('pet-state-next');
  const icons = [...shell.querySelectorAll('[data-pet-menu]')];
  const actions = [...shell.querySelectorAll('[data-pet-action]')];
  const confirmButtons = [shell.querySelector('[data-pet-keep]'), shell.querySelector('[data-pet-confirm]')];
  const lanes = [...shell.querySelectorAll('[data-ball-direction]')];
  let pet;
  let working = false;
  let active = false;
  let expanded = false;
  let motion;
  let faceHeightFraction;
  let mode = 'idle';
  let menuKey;
  let selectedAction;
  let confirm = 0;
  let statusPage = 0;
  let game;
  let gameOwner;

  function choices() {
    if (menuKey === 'egg') return [pet ? 'pet' : 'adopt', 'back'];
    if (menuKey === 'lamp') return [pet?.sleeping ? 'wake' : 'sleep', 'back'];
    return [...(MENUS[menuKey]?.actions || []), 'back'];
  }

  function available(action) {
    if (action === 'grass' || action === 'water') return pet?.available.includes('explore');
    return action === 'back' || (pet?.available || ['adopt']).includes(action);
  }

  // Say why a menu is closed instead of a bare refusal.
  function blockedReason() {
    if (pet?.sleeping) return t('자고 있어요. 조명에서 깨울 수 있어요.');
    if (menuKey === 'food' && pet?.hunger < 8) return t('배가 불러요. 조금 있다가 다시 챙겨 주세요.');
    if (menuKey === 'activity' && pet?.energy < 10) return t('기력이 없어요. 조명에서 재워 주세요.');
    if (menuKey === 'clean' && !pet?.poop) return t('정원이 깨끗해요.');
    if (menuKey === 'heal' && pet?.health >= 100) return t('아픈 곳이 없어요.');
    return t('지금은 할 수 없어요.');
  }

  function measureView() {
    const viewport = window.visualViewport;
    const width = viewport?.width ?? window.innerWidth;
    const height = viewport?.height ?? window.innerHeight;
    garden.style.setProperty('--pet-view-width', `${width}px`);
    garden.style.setProperty('--pet-view-height', `${height}px`);
    return { viewport, width, height };
  }

  function place(lifting = false) {
    if (!expanded || motion) return;
    const margin = 10;
    const { viewport, width, height } = measureView();
    const viewLeft = (viewport?.offsetLeft ?? 0) + margin;
    const viewTop = (viewport?.offsetTop ?? 0) + margin;
    const box = popover.getBoundingClientRect();
    const screen = habitat.getBoundingClientRect();
    if (lifting) {
      // Remember the idle pose so the overlay stays put while the pet plays or changes panels.
      faceHeightFraction = (gardenFocus().y - screen.top) / (screen.height || 1);
    }
    const faceX = screen.left + screen.width / 2;
    const faceTop = screen.top + screen.height * faceHeightFraction;
    // The docked device is this device scaled down, so the same face sits at the same fraction of the dock.
    const mini = trigger.getBoundingClientRect();
    const full = shell.getBoundingClientRect();
    const scale = mini.width / (full.width || 1);
    const anchorX = mini.left + (faceX - full.left) * scale;
    const anchorY = mini.top + (faceTop - full.top) * scale;
    const originX = faceX - box.left;
    const originY = faceTop - box.top;
    const lastLeft = width + viewLeft - box.width - 2 * margin;
    const lastTop = height + viewTop - box.height - 2 * margin;
    const left = Math.max(viewLeft, Math.min(anchorX - originX, lastLeft));
    const top = Math.max(viewTop, Math.min(anchorY - originY, lastTop));
    popover.style.left = `${left}px`;
    popover.style.top = `${top}px`;
  }

  function gardenFocus() {
    const memorial = pet?.form === 'memorial';
    const image = element(memorial ? 'pet-memorial' : 'pet-sprite');
    const box = (memorial ? image : element('pet-sprite-button')).getBoundingClientRect();
    return { x: box.left + box.width / 2, y: faceY(box, image, true) };
  }

  function animateDevice(direction) {
    const mini = trigger.getBoundingClientRect();
    const full = shell.getBoundingClientRect();
    const box = popover.getBoundingClientRect();
    const { x, y } = gardenFocus();
    popover.style.transformOrigin = `${x - box.left}px ${y - box.top}px`;
    const scale = mini.width / full.width;
    // Scaling around the face moves the shell edges. Land them on the miniature.
    const dx = mini.left - (x + (full.left - x) * scale);
    const dy = mini.top - (y + (full.top - y) * scale);
    const dock = `translate(${dx}px, ${dy}px) scale(${scale})`;
    return popover.animate([{ transform: dock }, { transform: 'none' }], {
      duration: 180, easing: 'cubic-bezier(.2, .7, .2, 1)', direction, fill: 'both'
    });
  }

  function fitDock() {
    if (shell.parentElement !== dock || !shell.offsetWidth) return;
    dock.style.setProperty('--pet-mini-scale', String(trigger.clientWidth / shell.offsetWidth));
  }

  // One device serves both sizes: docked it only shows the screen, lifted it takes input.
  function dockDevice() {
    shell.inert = true;
    shell.setAttribute('aria-hidden', 'true');
    if (shell.parentElement !== dock) dock.prepend(shell);
    measureView();
    fitDock();
  }

  function liftDevice() {
    if (shell.parentElement !== popover) popover.insertBefore(shell, notes);
    shell.inert = false;
    shell.removeAttribute('aria-hidden');
  }

  function open() {
    if (!active || !popover.hidden) return;
    editorReturn.capture();
    expanded = true;
    trigger.setAttribute('aria-expanded', 'true');
    liftDevice();
    popover.hidden = false;
    popover.inert = false;
    popover.showPopover();
    popover.scrollTop = 0;
    place(true);
    if (!reducedMotion.matches) {
      motion = animateDevice('normal');
      motion.onfinish = () => {
        motion.cancel();
        motion = undefined;
        place();
      };
    }
    element('pet-a').focus({ preventScroll: true });
  }

  function finishClose(restoreFocus) {
    if (motion) {
      motion.onfinish = null;
      motion.cancel();
      motion = undefined;
    }
    // A finished game has nothing left to resume; anything else stays on screen while docked.
    if (game?.phase === 'complete') {
      game = gameOwner = undefined;
      idle();
    }
    popover.hidePopover();
    popover.hidden = true;
    dockDevice();
    trigger.setAttribute('aria-expanded', 'false');
    render();
    if (restoreFocus) {
      if (!editorReturn.restore()) trigger.focus({ preventScroll: true });
    } else {
      editorReturn.reset();
    }
  }

  function close(restoreFocus = true) {
    if (popover.hidden || (!expanded && restoreFocus)) {
      if (!restoreFocus) editorReturn.reset();
      return;
    }
    expanded = false;
    if (!restoreFocus || reducedMotion.matches) {
      finishClose(restoreFocus);
      return;
    }
    popover.inert = true;
    if (motion) {
      // A quick Escape retraces the lift from the currently visible frame.
      motion.reverse();
    } else {
      motion = animateDevice('reverse');
    }
    motion.onfinish = () => {
      const focus = document.activeElement;
      finishClose(focus === document.body || popover.contains(focus) || focus === trigger);
    };
  }

  function renderGame() {
    const panel = element('pet-game');
    const ball = element('pet-game-ball');
    const cue = element('pet-game-cue');
    showCatch(mode === 'game' && game?.phase === 'result' ? game.lastHit : undefined);
    if (!game || mode !== 'game') {
      delete habitat.dataset.highMiss;
      delete panel.dataset.phase;
      delete panel.dataset.target;
      delete panel.dataset.direction;
      element('pet-game-message').textContent = '';
      cue.textContent = '';
      element('pet-game-score').textContent = '';
      ball.hidden = true;
      delete ball.dataset.direction;
      delete ball.dataset.hit;
      return;
    }
    const { phase, turn, turns, target, direction, hits, lastHit } = game;
    let highMiss;
    if (phase === 'result' && !lastHit && direction === 'high') {
      const form = PET_FORM_DETAILS[pet.form];
      highMiss = form.habit || STARTER_MISS_HABITS[form.lineage] || 'play';
      habitat.dataset.highMiss = highMiss;
    } else {
      delete habitat.dataset.highMiss;
    }
    const options = throwOptions(game);
    const height = options.length === 2;
    panel.dataset.phase = phase;
    panel.dataset.target = target || '';
    panel.dataset.direction = phase === 'ready' ? '' : direction;
    element('pet-game-lanes').hidden = phase !== 'aim';
    ball.hidden = phase !== 'result';
    ball.dataset.direction = direction;
    ball.dataset.hit = String(lastHit === true);
    // The same pose remains readable after the movement ends, including without animation.
    const description = phase === 'aim' ? t`${turn}번째. ${BALL_CUES[target]}` : '';
    if (cue.textContent !== description) cue.textContent = description;
    const caught = { low: t('몸을 낮춰 굴러온 공을 품었어요!'), high: t('폴짝 뛰어 공을 낚아챘어요!') };
    const missed = { low: t('공이 발밑을 지나갔어요!'), high: HIGH_MISS_TEXT[highMiss] };
    const text = phase === 'ready' ? t('펫의 자세를 보고 던져요. B로 시작!')
      : phase === 'aim' ? height ? t('어느 높이로 줄까요?') : t('어디로 뛰려고 할까요?')
        : phase === 'result' ? lastHit ? caught[target] || t('앞발로 공을 받았어요!') : missed[direction] || t('앗, 빗나갔어요! 뒤따라가요.')
          : working ? t('저장 중') : hits === turns ? t('세 번 다 받았어요!') : hits ? t('함께 공을 주고받았어요.') : t('공을 주워 돌아왔어요.');
    const message = element('pet-game-message');
    if (message.textContent !== text) message.textContent = text;
    element('pet-game-score').textContent = phase === 'complete' ? t`${turns}번 중 ${hits}번 받았어요` : t`${turn || 1} / ${turns}회 · 성공 ${hits}`;
    element('pet-game-lanes').setAttribute('aria-label', height ? t('공 던질 높이') : t('공 던질 방향'));
    for (const [index, lane] of lanes.entries()) {
      const key = options[index];
      lane.hidden = !key;
      if (!key) continue;
      lane.dataset.ballDirection = key;
      lane.textContent = DIRECTION_NAMES[key];
      lane.setAttribute('aria-pressed', String(key === direction));
      lane.disabled = phase !== 'aim';
      lane.setAttribute('aria-label', DIRECTION_NAMES[key]);
    }
  }

  function render() {
    const focus = document.activeElement;
    const keys = keysFor(pet);
    shell.dataset.mode = mode;
    shell.setAttribute('aria-busy', String(working));
    buttonB.querySelector('span').textContent = mode === 'game' ? BALL_BUTTON[game.phase] : mode === 'idle' ? t('시계') : t('결정');
    const spriteButton = element('pet-sprite-button');
    spriteButton.tabIndex = mode === 'game' ? -1 : 0;
    spriteButton.setAttribute('aria-hidden', String(mode === 'game'));
    element('pet-screen-label').textContent = mode === 'clock' ? t('시계') : mode === 'game' ? t('미니게임')
      : mode === 'status' ? t`상태 ${statusPage + 1}/2` : mode === 'confirm' ? t('새 알') : mode === 'idle' ? '' : MENUS[menuKey]?.title || t('돌봄');
    element('pet-state').dataset.page = statusPage ? 'overview' : 'meters';
    previousPage.disabled = statusPage === 0;
    nextPage.disabled = statusPage === 1;
    element('pet-attention').hidden = !pet || pet.sleeping || !pet.needs.length;
    element('pet-attention-label').textContent = pet?.needs.length === 1 && pet.needs[0] === 'feed'
      ? t('밥 먹을 때예요') : t('돌봄이 필요해요');
    for (const [panelMode, id] of Object.entries(PANELS)) element(id).hidden = mode !== panelMode;
    for (const icon of icons) {
      const key = icon.dataset.petMenu;
      icon.hidden = !keys.includes(key);
      icon.disabled = working;
      icon.setAttribute('aria-pressed', String(mode !== 'idle' && (menuKey === 'trail' ? 'activity' : menuKey) === key));
    }
    const options = mode === 'menu' ? choices() : [];
    if (!options.includes(selectedAction) || !available(selectedAction)) {
      selectedAction = options.find(available) || options[0];
    }
    for (const button of actions) {
      const action = button.dataset.petAction;
      if (action === 'play') button.textContent = game && game.phase !== 'complete' ? t('공놀이 계속') : t('공놀이');
      button.hidden = !options.includes(action);
      button.setAttribute('aria-disabled', String(working || !available(action)));
      button.setAttribute('aria-pressed', String(action === selectedAction));
      button.dataset.wish = String(Boolean(pet?.wish) && pet.wish === action);
    }
    if (mode === 'menu') {
      element('pet-menu-title').textContent = MENUS[menuKey].title;
      element('pet-menu-help').textContent = working ? t('저장 중')
        : !options.some(action => action !== 'back' && available(action)) ? blockedReason()
          : options.includes(pet?.wish) ? t('✦ 표시는 오늘의 바람이에요.') : '';
    }
    confirmButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(confirm === index)));
    if (mode === 'clock') {
      const now = new Date();
      const time = element('pet-clock-time');
      time.dateTime = now.toISOString();
      time.textContent = FORMAT_TIME.format(now);
      element('pet-clock-date').textContent = FORMAT_DAY.format(now);
      element('pet-time').textContent = (pet?.night ?? (now.getHours() < 6 || now.getHours() >= 20)) ? t('밤') : t('낮');
    }
    renderGame();
    if (shell.contains(focus) && (focus.closest('[hidden]') || focus.matches(':disabled'))) {
      const target = mode === 'status' && (focus === previousPage || focus === nextPage)
        ? (statusPage ? previousPage : nextPage) : buttonB;
      target.focus({ preventScroll: true });
    }
  }

  function openMenu(key) {
    if (!active || !expanded || working || !keysFor(pet).includes(key)) return;
    if (game?.phase === 'complete') game = gameOwner = undefined;
    menuKey = key;
    selectedAction = undefined;
    statusPage = 0;
    mode = key === 'status' ? 'status' : 'menu';
    render();
    element('pet-menu').scrollTop = 0;
  }

  function selectMenu() {
    const keys = keysFor(pet);
    menuKey = keys[(keys.indexOf(menuKey) + 1) % keys.length];
    mode = 'select';
  }

  function idle() {
    mode = 'idle';
    menuKey = selectedAction = undefined;
  }

  function choose(action) {
    if (!active || !expanded || working || !available(action)) return;
    if (action === 'back') {
      if (menuKey === 'trail') {
        openMenu('activity');
        return;
      }
      mode = 'select';
      render();
      return;
    }
    if (action === 'newEgg') {
      mode = 'confirm';
      confirm = 0;
      render();
      return;
    }
    if (action === 'explore') {
      menuKey = 'trail';
      selectedAction = undefined;
      render();
      element('pet-menu').scrollTop = 0;
      return;
    }
    if (action === 'play') {
      if (!game) {
        game = createBallGame();
        gameOwner = { form: pet.form, startedAt: pet.startedAt };
        startGame();
      }
      mode = 'game';
      render();
      return;
    }
    idle();
    render();
    if (action === 'grass' || action === 'water') void act('explore', undefined, action);
    else void act(action);
  }

  function sendBall(button) {
    if (game.phase === 'complete') {
      if (working || button === 'a') return;
      game = gameOwner = undefined;
      idle();
      render();
      return;
    }
    const next = pressBallGame(game, button);
    if (!next) idle();
    else {
      game = next;
      if (next.phase === 'complete') void act('play', { ...gameOwner, hits: next.hits });
    }
    render();
  }

  function press(button) {
    if (!active || !expanded) return;
    if (button === 'c') {
      close();
      return;
    }
    if (mode === 'game') {
      sendBall(button);
      return;
    }
    if (mode === 'confirm') {
      if (button === 'a') confirm = 1 - confirm;
      else if (!working) {
        if (confirm) {
          idle();
          void act('newEgg');
        } else mode = 'menu';
      }
    } else if (mode === 'menu') {
      if (button === 'a') {
        const options = choices().filter(available);
        selectedAction = options[(options.indexOf(selectedAction) + 1) % options.length];
        const row = actions.find(item => item.dataset.petAction === selectedAction);
        const panel = element('pet-menu');
        const bounds = panel.getBoundingClientRect();
        const position = row?.getBoundingClientRect();
        if (position && position.bottom > bounds.bottom) panel.scrollTop += position.bottom - bounds.bottom;
        if (position && position.top < bounds.top) panel.scrollTop -= bounds.top - position.top;
      } else choose(selectedAction);
    } else if (mode === 'idle' || mode === 'select') {
      if (button === 'a') selectMenu();
      else if (mode === 'idle') mode = 'clock';
      else openMenu(menuKey);
    } else if (mode === 'status' && button === 'a') statusPage = 1 - statusPage;
    else if (mode === 'clock' || mode === 'status') idle();
    render();
  }

  trigger.addEventListener('click', open);
  previousPage.addEventListener('click', () => press('a'));
  element('pet-state-back').addEventListener('click', () => press('b'));
  nextPage.addEventListener('click', () => press('a'));
  const reposition = () => {
    if (expanded) place();
    else {
      measureView();
      fitDock();
    }
  };
  window.addEventListener('scroll', reposition, { passive: true });
  window.addEventListener('resize', reposition);
  window.visualViewport?.addEventListener('scroll', reposition);
  window.visualViewport?.addEventListener('resize', reposition);
  const geometry = new ResizeObserver(reposition);
  const docking = new ResizeObserver(fitDock);
  docking.observe(trigger);
  docking.observe(shell);
  measureView();
  geometry.observe(popover);
  geometry.observe(document.querySelector('.workspace'));

  for (const key of ['a', 'b', 'c']) {
    element('pet-' + key).addEventListener('click', () => press(key));
  }
  // Bringing an egg, cleaning and healing are the only thing their menus offer, so a tap on the icon
  // does it instead of asking again; when it cannot run, the menu opens so its message says why.
  // The lamp keeps its menu so a stray tap does not put the pet to sleep. The A/B buttons keep every menu.
  const ONE_TAP = new Set(['adopt', 'clean', 'heal']);
  for (const icon of icons) icon.addEventListener('click', () => {
    openMenu(icon.dataset.petMenu);
    if (mode !== 'menu') return;
    const [only, ...rest] = choices().filter(action => action !== 'back');
    if (!rest.length && ONE_TAP.has(only) && available(only)) choose(only);
  });
  for (const button of actions) button.addEventListener('click', () => choose(button.dataset.petAction));
  confirmButtons.forEach((button, index) => button.addEventListener('click', () => {
    confirm = index;
    press('b');
  }));
  for (const lane of lanes) lane.addEventListener('click', () => {
    if (game?.phase !== 'aim' || lane.hidden) return;
    while (game.direction !== lane.dataset.ballDirection) game = pressBallGame(game, 'a');
    render();
  });
  document.addEventListener('keydown', event => {
    if (active && !popover.hidden && isArchiveSearchShortcut(event)) {
      close(false);
      return;
    }
    if (!active || !expanded || event.defaultPrevented || event.repeat || event.isComposing
      || event.ctrlKey || event.metaKey || event.altKey || document.querySelector('dialog[open]')
      || event.target.closest?.('#pet-collection-guide[open]')) return;
    const character = event.key.length === 1 ? event.key.toLowerCase() : event.key;
    if (character === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.target !== document.body && !popover.contains(event.target)) return;
    const key = KEYS[character] || (character === 'Enter' && !event.target.closest?.('button, summary, a') ? 'b' : undefined);
    if (!key) return;
    event.preventDefault();
    press(key);
  }, { capture: true });

  function update(value, pending) {
    active = true;
    pet = value;
    working = pending;
    if (game && (!pet || gameOwner.form !== pet.form || gameOwner.startedAt !== pet.startedAt)) {
      game = gameOwner = undefined;
      idle();
    }
    if (menuKey && !keysFor(pet).includes(menuKey === 'trail' ? 'activity' : menuKey) && mode !== 'game') idle();
    render();
  }

  function reset() {
    active = false;
    pet = undefined;
    working = false;
    game = gameOwner = undefined;
    idle();
    close(false);
    render();
    for (const id of ['pet-clock-time', 'pet-clock-date', 'pet-time', 'pet-menu-title', 'pet-menu-help']) element(id).textContent = '';
    element('pet-clock-time').removeAttribute('datetime');
  }

  return { update, reset, isIdle: () => mode === 'idle' || mode === 'select' };
}
