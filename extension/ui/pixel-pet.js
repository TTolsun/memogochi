import { element } from './dom.js';
import { PIXEL_FAMILIES, pixelNames } from '../pixel-friends.js';
import { PIXEL_POSES } from '../pixel-poses.js';
import { PET_FORM_DETAILS } from '../pet.js';

export function bindStarters(adopt) {
  const dialog = element('pet-picker');
  const trait = element('pet-trait');
  let action;
  dialog.addEventListener('close', () => {
    const choice = dialog.returnValue;
    if (choice && action) adopt(action, undefined, choice);
    action = undefined;
  });
  return {
    open(next) {
      if (dialog.open) return;
      action = next;
      dialog.returnValue = '';
      const starters = element('pet-starters');
      starters.replaceChildren();
      for (const [id, name] of Object.entries(pixelNames())) {
        const button = document.createElement('button');
        const img = new Image(64, 64);
        const form = PIXEL_FAMILIES[id];
        img.src = 'art/' + form + '.png';
        img.alt = '';
        button.dataset.family = id;
        button.append(img, name);
        const describe = () => { trait.textContent = PET_FORM_DETAILS[form].description; };
        button.addEventListener('focus', describe);
        button.addEventListener('pointerenter', describe);
        button.addEventListener('click', () => dialog.close(id));
        starters.append(button);
      }
      dialog.showModal();
    },
    reset() {
      action = undefined;
      dialog.close('');
    }
  };
}

export function bindPixelPet() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const atlas = new Image();
  const outputs = ['pet-sprite', 'pet-mini-image'].map(id => {
    const image = element(id);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    canvas.hidden = true;
    canvas.setAttribute('aria-hidden', 'true');
    image.after(canvas);
    return { image, canvas, ctx: canvas.getContext('2d') };
  });
  let form;
  let pose;
  let frame;
  let timer;
  let idleCount = 0;
  let watching = 0;

  function tick() {
    clearTimeout(timer);
    if (!form || document.hidden || !atlas.naturalWidth) return;
    const idle = pose === 'idle';
    const cycle = idleCount % 32;
    const action = !idle ? pose : performance.now() < watching ? 'watch'
      : cycle === 10 || cycle === 25 ? 'blink' : cycle >= 28 ? 'special' : 'idle';
    const row = PIXEL_POSES.indexOf(action);
    for (const { image, canvas, ctx } of outputs) {
      ctx.clearRect(0, 0, 32, 32);
      ctx.drawImage(atlas, frame * 32, row * 32, 32, 32, 0, 0, 32, 32);
      canvas.hidden = false;
      image.classList.add('pixel-source');
    }
    if (reduced.matches) return;
    frame = (frame + 1) % 4;
    if (idle) idleCount++;
    timer = setTimeout(tick, action === 'idle' || action === 'sleep' ? 480 : 165);
  }

  function reset() {
    clearTimeout(timer);
    form = undefined;
    watching = idleCount = 0;
    for (const { image, canvas } of outputs) {
      canvas.hidden = true;
      image.classList.remove('pixel-source');
    }
  }

  atlas.onload = tick;
  reduced.addEventListener('change', tick);
  document.addEventListener('visibilitychange', tick);
  document.addEventListener('input', event => {
    if (form && pose === 'idle' && !reduced.matches && event.target.matches('#memo-input, #reply-input, #edit-input, .cm-content')) {
      watching = performance.now() + 1100;
    }
  });

  function update(next, motion, condition) {
    if (!next) {
      if (form) reset();
      return;
    }
    const action = { explore: 'walk', evolve: 'surprise', wake: 'surprise', snack: 'feed', heal: 'pet', clean: 'pet' }[motion] || motion;
    const nextPose = condition === 'sleep' ? condition : PIXEL_POSES.includes(action) ? action : condition || 'idle';
    if (next !== form) {
      reset();
      form = next;
      pose = nextPose;
      frame = 0;
      atlas.src = 'art/' + form + '-frames.png';
    } else if (pose !== nextPose) {
      pose = nextPose;
      frame = 0;
      tick();
    }
  }
  return { update, reset };
}
