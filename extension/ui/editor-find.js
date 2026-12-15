import { t } from '../language.js';
import { element as byId } from './dom.js';
import { MAX_DOCUMENT_BYTES } from '../documents.js';

// Work only on the visible textarea. No automatic writes or cross-file replacements.
export function bindEditorFind(activeInput, prefix = '') {
  const element = id => byId(prefix + id);
  const panel = element('editor-find');
  const toggle = element('open-find');
  const query = element('find-text');
  const replacement = element('replace-text');
  const count = element('find-count');
  let index = -1;
  let hits = [];
  const matchCase = element('find-case');
  const wholeWord = element('find-word');
  for (const button of [matchCase, wholeWord]) {
    button.addEventListener('click', () => {
      button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true'));
      scan();
    });
  }

  function searchPattern() {
    // JS \b misses Hangul. Treat combining marks and identifier characters as part of a word.
    const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
    const literal = RegExp.escape(query.value);
    const source = wholeWord.getAttribute('aria-pressed') === 'true'
      ? '(?<!' + word + ')' + literal + '(?!' + word + ')' : literal;
    return new RegExp(source, matchCase.getAttribute('aria-pressed') === 'true' ? 'gu' : 'giu');
  }

  function scan() {
    index = -1;
    hits = [];
    const input = activeInput();
    if (!input || !query.value) {
      count.textContent = '';
      return;
    }
    const pattern = searchPattern();
    for (const match of input.value.matchAll(pattern)) hits.push(match.index);
    count.textContent = hits.length ? t`${hits.length}곳` : t('일치 없음');
  }

  function step(direction) {
    if (!hits.length) return;
    const input = activeInput();
    if (index < 0) {
      index = direction > 0 ? hits.findIndex(i => i >= input.selectionStart)
        : hits.findLastIndex(i => i < input.selectionStart);
      if (index < 0) index = direction > 0 ? 0 : hits.length - 1;
    } else index = (index + direction + hits.length) % hits.length;
    input.focus();
    input.setSelectionRange(hits[index], hits[index] + query.value.length);
    count.textContent = (index + 1) + '/' + hits.length;
  }

  function replace(all) {
    const input = activeInput();
    if (!hits.length || !input || input.readOnly) return;
    const limit = input.maxLength < 0 ? MAX_DOCUMENT_BYTES : input.maxLength;
    const length = input.value.length + (all ? hits.length : 1) * (replacement.value.length - query.value.length);
    if (length > limit) {
      count.textContent = t('바꿀 내용이 너무 깁니다.');
      return;
    }
    if (!all && (hits[index] !== input.selectionStart || input.selectionEnd !== input.selectionStart + query.value.length)) step(1);
    const value = all ? input.value.replace(searchPattern(), () => replacement.value)
      : replacement.value;
    input.focus();
    if (all) input.select();
    // Native insertText preserves Ctrl+Z and dispatches input, including for an empty replacement.
    document.execCommand('insertText', false, value);
    scan();
    if (!all) step(1);
  }

  function close() {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    query.value = replacement.value = count.textContent = '';
    hits = [];
    index = -1;
  }

  function open(withReplacement = false) {
    const input = activeInput();
    if (!input) return;
    const selected = input.value.slice(input.selectionStart, input.selectionEnd);
    if (selected && !selected.includes('\n') && selected.length < 500) query.value = selected;
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    if (!prefix) element('desk-body').scrollTop = 0;
    scan();
    (withReplacement && query.value ? replacement : query).select();
  }

  toggle.addEventListener('click', () => panel.hidden ? open() : close());
  element('close-find').addEventListener('click', () => { close(); activeInput()?.focus(); });
  element('find-next').addEventListener('click', () => step(1));
  element('find-prev').addEventListener('click', () => step(-1));
  element('replace-one').addEventListener('click', () => replace(false));
  element('replace-all').addEventListener('click', () => replace(true));
  panel.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
    event.preventDefault();
    if (event.target === replacement) replace(false);
    else step(event.shiftKey ? -1 : 1);
  });
  query.addEventListener('input', scan);
  return { open, close, refresh() { if (!panel.hidden) scan(); }, get visible() { return !panel.hidden; } };
}
