import { t, onLanguage, language } from '../language.js';
import { PIXEL_FAMILIES } from '../pixel-friends.js';
import { PET_FORM_DETAILS } from '../pet.js';
import { element } from './dom.js';
import { FAMILY_NAMES } from './pet-family-motion.js';

let GROUP_NAMES;
onLanguage(() => {
  GROUP_NAMES = { egg: t('알'), ...FAMILY_NAMES };
});
export let STAGE_NAMES;
onLanguage(() => {
  STAGE_NAMES = [t('알'), t('아기'), t('첫 번째 진화'), t('두 번째 진화')];
});
const forms = Object.keys(PET_FORM_DETAILS);

function groupOf(form) {
  return PET_FORM_DETAILS[form]?.lineage || 'egg';
}

function growthForms(form) {
  const path = [];
  for (let key = form; PET_FORM_DETAILS[key]?.stage > 0; key = PET_FORM_DETAILS[key].parent) {
    path.unshift(key);
  }
  return path;
}

export function familyPath(form, discovered) {
  return growthForms(form).map(key => !discovered || discovered.includes(key) ? PET_FORM_DETAILS[key].name : t('미발견')).join(' → ');
}

function node(tag, className, text) {
  const item = document.createElement(tag);
  item.className = className;
  item.textContent = text;
  return item;
}

function portraitOf(form) {
  const portrait = document.createElement('img');
  portrait.src = `art/${PIXEL_FAMILIES[PET_FORM_DETAILS[form].lineage] || form}.png`;
  portrait.alt = '';
  return portrait;
}

function entry(form, current, discovered, cherished) {
  const details = PET_FORM_DETAILS[form];
  const card = document.createElement('li');
  card.dataset.discoveredForm = form;
  const copy = document.createElement('div');
  const title = node('h4', 'collection-name', details.name);
  if (form === current) title.append(node('span', 'collection-current', t('돌보는 중')));
  if (cherished.includes(form)) {
    card.dataset.cherished = 'true';
    title.append(node('span', 'collection-cherished', t('✦ 정성')));
  }
  copy.append(title);
  if (details.stage > 1) {
    card.className = 'collection-evolution';
    const trail = node('div', 'collection-portraits', '');
    trail.setAttribute('aria-hidden', 'true');
    for (const key of growthForms(form)) {
      if (trail.childElementCount) trail.append(node('span', 'collection-arrow', '→'));
      trail.append(discovered.includes(key) ? portraitOf(key) : node('span', 'collection-unknown', '?'));
    }
    copy.append(trail, node('p', 'collection-path', familyPath(form, discovered)));
  } else {
    card.append(portraitOf(form));
  }
  copy.append(node('p', 'collection-description', details.description));
  card.append(copy);
  return card;
}

export function bindPetCollection() {
  const guide = element('pet-collection-guide');
  const filters = element('pet-collection-families');
  const book = element('pet-collection');
  const progress = element('pet-discovery-progress');
  let discovered = [];
  let cherished = [];
  let current;
  let selected;
  let lastKey;

  function renderGroup() {
    for (const button of filters.children) {
      button.setAttribute('aria-pressed', String(button.dataset.group === selected));
    }
    book.replaceChildren();
    if (!discovered.length) {
      book.append(node('p', 'collection-empty', t('정원에서 알을 데려오면 첫 모습이 도감에 기록돼요.')));
      return;
    }
    const family = forms.filter(form => groupOf(form) === selected);
    for (const [stage, label] of STAGE_NAMES.entries()) {
      const members = family.filter(form => PET_FORM_DETAILS[form].stage === stage);
      if (!members.length) continue;
      const seen = members.filter(form => discovered.includes(form));
      const section = document.createElement('section');
      const heading = node('h3', 'collection-stage', label);
      heading.append(node('span', 'collection-stage-count', t`${seen.length} / ${members.length} 발견`));
      section.append(heading);
      if (seen.length) {
        const list = document.createElement('ul');
        list.append(...seen.map(form => entry(form, current, discovered, cherished)));
        section.append(list);
      } else {
        section.append(node('p', 'collection-unseen', t('아직 만나지 못한 모습이에요.')));
      }
      book.append(section);
    }
    if (selected === 'egg' && discovered.length === 1) {
      book.append(node('p', 'collection-tip', t('알이 부화하면 아기 펫의 계열이 도감에 나타나요.')));
    }
  }

  for (const [key, name] of Object.entries(GROUP_NAMES)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.dataset.group = key;
    button.addEventListener('click', () => {
      selected = key;
      renderGroup();
      book.scrollTop = 0;
    });
    filters.append(button);
  }

  guide.addEventListener('toggle', () => {
    if (!guide.open) return;
    selected = groupOf(current);
    renderGroup();
    book.scrollTop = 0;
  });
  guide.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !guide.open) return;
    event.preventDefault();
    guide.open = false;
    element('pet-collection-open').focus();
  });

  function update(nextDiscovered, activeForm, nextCherished = []) {
    const key = [language, activeForm, ...nextDiscovered, '/', ...nextCherished].join('|');
    if (key === lastKey) return;
    lastKey = key;
    const followingCurrent = selected === groupOf(current);
    current = activeForm;
    discovered = nextDiscovered;
    cherished = nextCherished;
    const groups = new Set(discovered.map(groupOf));
    const total = forms.length;
    const count = t`${discovered.length} / ${total} 발견`;
    element('pet-collection-count').textContent = count;
    element('pet-discovery-total').textContent = t`전체 ${total}종 중 ${discovered.length}종 발견`
      + (cherished.length ? t` · 정성 ${cherished.length}종` : '');
    progress.max = total;
    progress.value = discovered.length;
    filters.hidden = groups.size < 2;
    for (const button of filters.children) {
      button.textContent = GROUP_NAMES[button.dataset.group];
      button.hidden = !groups.has(button.dataset.group);
    }
    if (guide.open) {
      if (followingCurrent || !groups.has(selected)) selected = groupOf(current);
      renderGroup();
    }
  }

  function reset() {
    guide.open = false;
    lastKey = current = selected = undefined;
    discovered = [];
    cherished = [];
    book.replaceChildren();
    filters.hidden = true;
    for (const button of filters.children) {
      button.hidden = true;
      button.removeAttribute('aria-pressed');
    }
    element('pet-collection-count').textContent = '';
    element('pet-discovery-total').textContent = '';
    progress.removeAttribute('value');
    progress.removeAttribute('max');
  }

  return { update, reset };
}
