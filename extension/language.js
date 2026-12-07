import { english } from './english.js';

const preference = 'memogochi.language';
const listeners = [];
export let language = 'en';
try {
  if (globalThis.localStorage?.getItem(preference) === 'ko') language = 'ko';
} catch {
  // Storage can be unavailable in a restricted browser profile.
}

export function onLanguage(update) {
  listeners.push(update);
  update();
}

export function setLanguage(value) {
  language = value === 'ko' ? 'ko' : 'en';
  for (const update of listeners) update();
}

// Tagged templates keep file names, counts and other values out of the dictionary.
export function t(message, ...values) {
  const key = typeof message === 'string' ? message : message.join('{}');
  const text = language === 'en' ? english[key] ?? key : key;
  let index = 0;
  return values.length ? text.replaceAll('{}', () => values[index++]) : text;
}

export function bindLanguage(refresh) {
  // Capture only the original markup, before any user content is rendered.
  const labels = [];
  const controls = document.querySelectorAll('[data-language]');
  const roots = [document, ...Array.from(document.querySelectorAll('template'), node => node.content)];
  for (const root of roots) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const original = node.data;
      const key = original.trim();
      if (Object.hasOwn(english, key)) labels.push(() => { node.data = original.replace(key, () => t(key)); });
    }
    for (const element of root.querySelectorAll('[aria-label], [title], [placeholder], [alt]')) {
      for (const name of ['aria-label', 'title', 'placeholder', 'alt']) {
        const key = element.getAttribute(name);
        if (Object.hasOwn(english, key)) labels.push(() => element.setAttribute(name, t(key)));
      }
    }
  }
  onLanguage(() => {
    document.documentElement.lang = language;
    for (const update of labels) update();
    for (const control of controls) control.value = language;
  });
  for (const control of controls) control.addEventListener('change', () => {
    setLanguage(control.value);
    try { localStorage.setItem(preference, language); } catch { /* Apply in this tab only. */ }
    refresh();
  });
}
