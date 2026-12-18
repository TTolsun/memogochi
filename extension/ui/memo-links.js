import { editorField } from './dom.js';
import { memoFormat, detectFormat } from '../documents.js';
import { t } from '../language.js';
import { markdown, wikiPattern } from './markdown.js';
import { memoName } from '../memo-title.js';

const fold = text => text.trim().normalize('NFC').toLowerCase();

export function plainLinkTokens(text) {
  const tokens = [];
  let start = 0;
  for (const match of text.matchAll(wikiPattern)) {
    tokens.push({ type: 'text', content: text.slice(start, match.index) });
    tokens.push({ type: 'memo_link', content: match[0], meta: { target: match[1].trim(), label: (match[2] ?? match[1]).trim() } });
    start = match.index + match[0].length;
  }
  tokens.push({ type: 'text', content: text.slice(start) });
  return tokens;
}

function outgoing(memo) {
  if (!memo.text.includes('[[')) return [];
  const format = memoFormat(memo);
  let tokens;
  if (format === 'text') tokens = plainLinkTokens(memo.text);
  else if (format === 'markdown' && detectFormat(memo.text) === 'markdown') {
    tokens = markdown.parse(memo.text, { memoLinks: true }).flatMap(block => block.children ?? []);
  } else return [];
  return tokens.filter(token => token.type === 'memo_link').map(token => token.meta.target);
}

function describeMemo(memo) {
  const path = memo.documentPath;
  const basename = path?.split('/').pop().replace(/\.[^.]+$/, '');
  const excerpt = memo.text.trimStart().slice(0, 200);
  const firstLine = excerpt.split(/\r?\n/, 1)[0].trim();
  const title = memoName(memo).slice(0, 80);
  const target = path && !/[\[\]|\r\n]/.test(path) ? path : 'memo:' + memo.id;
  const label = title.replace(/[\[\]|]/g, ' ').trim() || t('메모');
  const detail = path || excerpt.split(/\r?\n/).slice(1).join(' ').trim().slice(0, 80) || memo.createdOn;
  return {
    id: memo.id, title, detail, markup: '[[' + target + '|' + label + ']]',
    search: fold(title + '\n' + detail), targets: outgoing(memo),
    // The raw first line keeps resolving links written before titles dropped Markdown markup.
    names: new Set([title, firstLine, basename, path?.replace(/\.[^./]+$/, '')].filter(Boolean).map(fold))
  };
}

export function indexMemoLinks(memos, cache = new Map()) {
  const entries = [];
  const paths = new Map();
  const names = new Map();
  const byId = new Map();
  const incoming = new Map();
  for (const memo of memos) {
    if (memo.documentMissing) continue;
    let cached = cache.get(memo.id);
    if (!cached || cached.text !== memo.text || cached.path !== memo.documentPath || cached.format !== memoFormat(memo)
      || cached.date !== memo.createdOn) {
      cached = { text: memo.text, path: memo.documentPath, format: memoFormat(memo), date: memo.createdOn, entry: describeMemo(memo) };
      cache.set(memo.id, cached);
    }
    const entry = cached.entry;
    entries.push(entry);
    byId.set(memo.id, entry);
    if (memo.documentPath) paths.set(memo.documentPath, entry);
    for (const name of entry.names) {
      names.set(name, names.has(name) ? null : entry);
    }
  }
  function resolve(target) {
    return paths.get(target) ?? (target.startsWith('memo:') ? byId.get(target.slice(5)) : names.get(fold(target)));
  }
  for (const id of cache.keys()) if (!byId.has(id)) cache.delete(id);
  for (const entry of entries) {
    const targets = new Set(entry.targets.map(target => resolve(target)?.id));
    for (const id of targets) {
      if (!id || id === entry.id) continue;
      if (!incoming.has(id)) incoming.set(id, []);
      incoming.get(id).push(entry);
    }
  }
  return { entries: entries.reverse(), resolve, incoming };
}

export function bindLinkSuggestions(input, list, getIndex) {
  let choices = [];
  let selected = 0;
  let start;
  let composing = false;
  input.setAttribute('aria-controls', list.id);
  input.setAttribute('aria-autocomplete', 'list');
  function close() {
    choices = [];
    list.replaceChildren();
    list.hidden = true;
    input.removeAttribute('aria-activedescendant');
  }
  function highlight() {
    list.querySelector('[aria-selected="true"]')?.setAttribute('aria-selected', 'false');
    const option = list.children[selected];
    option.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', option.id);
  }
  function choose(i) {
    const end = input.selectionStart;
    // When editing an existing link, replace the remaining target and its optional alias too.
    const suffix = /^[^\[\]|\r\n]*(?:\|[^\[\]|\r\n]*)?\]\]/.exec(input.value.slice(end));
    input.setRangeText(choices[i].markup, start, end + (suffix?.[0].length ?? 0), 'end');
    close();
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }
  function appendOptions() {
    const startIndex = list.childElementCount;
    for (const [offset, entry] of choices.slice(startIndex, startIndex + 24).entries()) {
      const i = startIndex + offset;
      const option = document.createElement('div');
      option.id = list.id + '-' + i;
      option.setAttribute('role', 'option');
      option.setAttribute('aria-selected', 'false');
      const detail = document.createElement('small');
      detail.textContent = entry.detail;
      option.append(entry.title, detail);
      option.addEventListener('mousedown', event => event.preventDefault());
      option.addEventListener('click', () => choose(i));
      list.append(option);
    }
  }
  list.addEventListener('scroll', () => {
    if (list.scrollTop + list.clientHeight >= list.scrollHeight - 2) appendOptions();
  });
  function update() {
    if (composing || Number(input.parentElement.dataset.cursors) > 1 || input !== editorField() || input.selectionStart !== input.selectionEnd) return close();
    const end = input.selectionStart;
    const query = /\[\[([^\[\]|\r\n]*)$/.exec(input.value.slice(0, end));
    if (!query) return close();
    start = query.index;
    const term = fold(query[1]);
    choices = getIndex()?.entries.filter(entry => entry.search.includes(term)) ?? [];
    if (!choices.length) return close();
    list.replaceChildren();
    appendOptions();
    selected = 0;
    list.hidden = false;
    list.scrollTop = 0;
    highlight();
  }
  input.addEventListener('input', update);
  input.addEventListener('click', update);
  input.addEventListener('blur', close);
  input.addEventListener('select', () => {
    if (input.selectionStart !== input.selectionEnd) close();
  });
  input.addEventListener('compositionstart', () => { composing = true; close(); });
  input.addEventListener('compositionend', () => { composing = false; update(); });
  input.addEventListener('keyup', event => {
    if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) update();
  });
  input.addEventListener('keydown', event => {
    if (!choices.length || composing || event.isComposing || event.keyCode === 229
      || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Enter', 'Escape'].includes(event.key)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.key === 'Enter') choose(selected);
    else if (event.key === 'Escape') close();
    else {
      selected = Math.max(0, Math.min(choices.length - 1, selected + (event.key === 'ArrowDown' ? 1 : -1)));
      if (!list.children[selected]) appendOptions();
      highlight();
      list.children[selected].scrollIntoView({ block: 'nearest' });
    }
  }, true);
  return close;
}
