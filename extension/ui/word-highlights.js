import { Decoration, StateEffect, StateField, ViewPlugin } from '../vendor/editor-engine.mjs';
import { t } from '../language.js';

const palette = [
  ['yellow', '노랑'], ['green', '초록'], ['blue', '파랑'],
  ['purple', '보라'], ['pink', '분홍'], ['orange', '주황']
];
const paint = StateEffect.define();
// Document state travels with the tab, without changing its text or history.
const colors = StateField.define({
  create: () => new Map(),
  update(previous, tr) {
    for (const effect of tr.effects) {
      if (!effect.is(paint)) continue;
      const { word, color } = effect.value;
      previous = new Map(previous);
      if (!word) previous.clear();
      else if (color) previous.set(word, color);
      else previous.delete(word);
    }
    return previous;
  }
});

function selected(state) {
  const { main, ranges } = state.selection;
  if (ranges.length !== 1 || main.empty || main.to - main.from > 256) return '';
  const text = state.sliceDoc(main.from, main.to);
  return text.includes('\n') ? '' : text.trim();
}

const wordChar = /[\p{L}\p{M}\p{N}_]/u;
function visibleWords(view) {
  const { state } = view;
  const { main } = state.selection;
  if (main.from === 0 && main.to === state.doc.length) return Decoration.none;
  const terms = new Map(state.field(colors));
  const selection = selected(state);
  if (selection && !terms.has(selection)) terms.set(selection, 'auto');
  if (!terms.size) return Decoration.none;
  const spans = [];
  // Include neighbors outside the viewport to avoid false word boundaries.
  let padding = 0;
  for (const word of terms.keys()) padding = Math.max(padding, word.length + 2);
  for (const { from, to } of view.visibleRanges) {
    const base = Math.max(0, from - padding);
    const text = state.sliceDoc(base, Math.min(state.doc.length, to + padding));
    for (const [word, color] of terms) {
      const mark = Decoration.mark({ class: 'word-hit word-' + color });
      const matchStart = wordChar.test(word[0]);
      const matchEnd = wordChar.test(word.at(-1));
      for (let i = text.indexOf(word); i !== -1; i = text.indexOf(word, i + word.length)) {
        const end = i + word.length;
        // Leave the native selection intact when typing over the selected word.
        if (color === 'auto' && base + i >= main.from && base + end <= main.to) continue;
        if (matchStart && i && wordChar.test(text[i - 1])) continue;
        if (matchEnd && end < text.length && wordChar.test(text[end])) continue;
        const left = Math.max(from, base + i);
        const right = Math.min(to, base + end);
        if (left < right) spans.push(mark.range(left, right));
      }
    }
  }
  return Decoration.set(spans, true);
}

function openPalette(view, event, word) {
  const menu = document.createElement('div');
  menu.className = 'word-menu';
  menu.popover = 'auto';
  menu.setAttribute('role', 'group');
  menu.setAttribute('aria-label', t('같은 단어 강조'));
  const heading = document.createElement('strong');
  heading.textContent = t('같은 단어 강조');
  const row = document.createElement('div');
  menu.append(heading, row);
  const current = view.state.field(colors);
  function button(parent, label, action) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = t(label);
    item.onclick = () => {
      menu.hidePopover();
      view.focus();
      action();
    };
    parent.append(item);
    return item;
  }
  const apply = value => view.dispatch({
    effects: paint.of(value),
    selection: { anchor: view.state.selection.main.head }
  });
  for (const [color, label] of palette) {
    const item = button(row, label, () => apply({ word, color }));
    item.className = 'word-' + color;
    item.title = t(label);
    item.setAttribute('aria-pressed', String(current.get(word) === color));
  }
  if (current.has(word)) button(menu, '이 단어 강조 지우기', () => apply({ word }));
  if (current.size) button(menu, '모든 강조 지우기', () => apply({}));
  button(menu, '복사', () => document.execCommand('copy'));
  if (!view.state.readOnly) button(menu, '잘라내기', () => document.execCommand('cut'));
  menu.onmousedown = e => e.preventDefault();
  menu.addEventListener('toggle', () => {
    if (!menu.matches(':popover-open')) menu.remove();
  });
  document.body.append(menu);
  menu.showPopover();
  const point = event.clientX || event.clientY ? event : view.coordsAtPos(view.state.selection.main.head);
  const x = point?.clientX ?? point?.left ?? 8;
  const y = point?.clientY ?? point?.bottom ?? 8;
  menu.style.left = Math.max(6, Math.min(x, innerWidth - menu.offsetWidth - 6)) + 'px';
  menu.style.top = Math.max(6, Math.min(y, innerHeight - menu.offsetHeight - 6)) + 'px';
  row.firstChild.focus({ preventScroll: true });
  return menu;
}

const matches = ViewPlugin.fromClass(class {
  constructor(view) {
    this.decorations = visibleWords(view);
  }
  update(update) {
    const changed = update.selectionSet || update.docChanged ||
      update.startState.field(colors) !== update.state.field(colors);
    if (changed) this.menu?.remove();
    if (changed || update.viewportChanged) this.decorations = visibleWords(update.view);
  }
  destroy() {
    this.menu?.remove();
  }
}, {
  decorations: plugin => plugin.decorations,
  eventHandlers: {
    contextmenu(event, view) {
      const word = selected(view.state);
      if (!word || event.shiftKey || view.composing) return false;
      event.preventDefault();
      this.menu?.remove();
      this.menu = openPalette(view, event, word);
      return true;
    }
  }
});

export const wordHighlights = [colors, matches];
