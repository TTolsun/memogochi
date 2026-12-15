import { language, onLanguage, t } from '../language.js';
import { element as byId } from './dom.js';
import { MAX_DOCUMENT_BYTES } from '../documents.js';
import { patternFor, ranges, substitute } from './editor-search.js';
import { highlightMatches } from './editor-highlights.js';

export function bindEditorFind(activeInput, prefix = '', openTabs, saveResults) {
  const element = id => byId(prefix + id);
  const panel = element('editor-find');
  const toggle = element('open-find');
  const query = element('find-text');
  const replacement = element('replace-text');
  const count = element('find-count');
  const results = element('find-results');
  const matchCase = element('find-case');
  const wholeWord = element('find-word');
  const regex = element('find-regex');
  const selection = element('find-selection');
  const tabs = element('find-tabs');
  const actions = ['find-next', 'find-prev', 'find-all', 'replace-one', 'replace-all'].map(element);
  const pressed = button => button.getAttribute('aria-pressed') === 'true';
  let scope;
  let index = -2;
  let hits = [];
  let job;
  let replacing = false;
  let debounce;
  let afterScan;

  function tabLabel() {
    tabs.textContent = pressed(tabs)
      ? (language === 'ko' ? '현재 문서로 돌아가기' : 'Back to current document')
      : t('열린 탭 검색');
  }
  onLanguage(tabLabel);

  function clear() {
    if (pressed(tabs)) {
      tabs.setAttribute('aria-pressed', 'false');
      tabLabel();
    }
    if (hits.length) highlightMatches(activeInput());
    clearTimeout(debounce);
    afterScan = undefined;
    job?.cancel();
    results.hidden = true;
    results.replaceChildren();
    count.textContent = '';
    hits = [];
    index = -2;
    for (const button of actions) button.disabled = true;
  }

  function request(data, show) {
    const worker = new Worker(new URL('./editor-search-worker.js', import.meta.url), { type: 'module' });
    count.textContent = t('검색 중…');
    const timer = setTimeout(() => fail('timeout'), data.regex ? 2000 : 15000);
    const current = job = {
      cancel() {
        clearTimeout(timer);
        worker.terminate();
        job = undefined;
      }
    };
    function fail(code) {
      if (job !== current) return;
      current.cancel();
      if (code === 'syntax') count.textContent = t('정규식을 확인하세요.');
      else if (code === 'limit') count.textContent = data.replacement !== undefined
        ? t('바꿀 내용이 너무 깁니다.') : t('검색 결과가 너무 많습니다.');
      else count.textContent = t('검색을 중단했습니다. 검색식을 줄여 주세요.');
    }
    worker.onerror = () => fail('timeout');
    worker.onmessage = event => {
      if (job !== current) return;
      if (event.data.error) return fail(event.data.error);
      current.cancel();
      show(event.data);
    };
    worker.postMessage(data);
  }

  function options() {
    return { query: query.value, regex: pressed(regex), whole: pressed(wholeWord), exact: pressed(matchCase) };
  }

  function scan(after, typing = false) {
    clear();
    const input = activeInput();
    if (!input || !query.value) return;
    if (pressed(selection) && !scope) {
      count.textContent = t('본문에서 범위를 선택하세요.');
      return;
    }
    const text = scope ? input.value.slice(...scope) : input.value;
    function show(data) {
      hits = data.hits;
      if (hits.length) highlightMatches(input, hits, scope?.[0] ?? 0);
      count.textContent = hits.length ? t`${hits.length / 2}곳` : t('일치 없음');
      for (const button of actions) button.disabled = !hits.length;
      const run = afterScan ?? after;
      afterScan = undefined;
      run?.();
    }
    if (pressed(regex) || text.length > 256 * 1024) {
      count.textContent = t('검색 중…');
      debounce = setTimeout(() => request({ ...options(), text }, show), typing ? 90 : 0);
      return;
    }
    let matches;
    try { matches = ranges(patternFor(options()), text); }
    catch { count.textContent = t('검색 결과가 너무 많습니다.'); return; }
    show({ hits: matches });
  }

  function jump(input, start, end) {
    input.focus();
    input.setSelectionRange(start, end);
  }

  function step(direction, skipEmpty = false) {
    const input = activeInput();
    if (!hits.length || !input) return;
    const offset = scope?.[0] ?? 0;
    if (index < 0) {
      const cursor = input.selectionStart - offset;
      index = direction > 0
        ? hits.findIndex((i, n) => !(n % 2) && (skipEmpty ? i > cursor : i >= cursor))
        : hits.findLastIndex((i, n) => !(n % 2) && i < cursor);
      if (index < 0) index = direction > 0 ? 0 : hits.length - 2;
    } else index = (index + 2 * direction + hits.length) % hits.length;
    jump(input, offset + hits[index], offset + hits[index + 1]);
    highlightMatches(input, hits, offset, index);
    count.textContent = (index / 2 + 1) + '/' + (hits.length / 2);
  }

  function replace(all) {
    const input = activeInput();
    if (!hits.length || !input || input.readOnly || input.disabled) return;
    const original = input.value;
    const [from, to] = scope ?? [0, original.length];
    if (!all && (input.selectionStart !== from + hits[index] || input.selectionEnd !== from + hits[index + 1])) step(1);
    const limit = prefix ? original.length + 32 * 1024 * 1024 : input.maxLength < 0 ? MAX_DOCUMENT_BYTES : input.maxLength;
    const data = {
      ...options(), text: original.slice(from, to), at: all ? undefined : hits[index],
      replacement: replacement.value, budget: limit - (original.length - (to - from))
    };
    const empty = !all && hits[index] === hits[index + 1];
    function apply({ text, next }) {
      if (input !== activeInput() || input.value !== original || input.readOnly || input.disabled) return;
      input.setRangeText(text, from, to, 'end');
      if (scope) scope[1] = from + text.length;
      if (!all) input.setSelectionRange(from + next, from + next);
      input.focus();
      replacing = true;
      try { input.dispatchEvent(new Event('input', { bubbles: true })); }
      finally { replacing = false; }
      scan(() => { if (!all) step(1, empty); });
    }
    if (data.regex || data.text.length > 256 * 1024) {
      clear();
      return request(data, apply);
    }
    let change;
    try { change = substitute(patternFor(data), data.text, data); }
    catch { count.textContent = t('바꿀 내용이 너무 깁니다.'); return; }
    apply(change);
  }

  function findTabs() {
    if (pressed(tabs)) return scan();
    if (!query.value) return query.focus();
    clear();
    tabs.setAttribute('aria-pressed', 'true');
    tabLabel();
    const docs = openTabs();
    request({ ...options(), tabs: docs.map(doc => doc.text) }, ({ rows, truncated }) => {
      count.textContent = truncated ? t('처음 300곳 표시') : rows.length ? t`${rows.length}곳` : t('일치 없음');
      results.hidden = !rows.length;
      for (const { tab, line, from, to } of rows) {
        const doc = docs[tab];
        const button = document.createElement('button');
        button.type = 'button';
        const before = doc.text.slice(Math.max(0, from - 36), from).split('\n').at(-1);
        const after = doc.text.slice(from, from + 96).split('\n')[0];
        const mark = document.createElement('mark');
        mark.className = 'find-hit' + (from === to ? ' find-anchor' : '');
        mark.textContent = after.slice(0, to - from);
        button.append(doc.label + ' · ' + line + '  ' + before, mark, after.slice(to - from));
        button.addEventListener('click', () => {
          close();
          const input = doc.activate();
          if (input && input.value === doc.text) jump(input, from, to);
        });
        results.append(button);
      }
    });
  }

  function setScope(enabled) {
    const input = activeInput();
    selection.setAttribute('aria-pressed', String(enabled));
    scope = enabled && input && input.selectionEnd > input.selectionStart
      ? [input.selectionStart, input.selectionEnd] : undefined;
    tabs.disabled = enabled;
  }

  function close() {
    clear();
    setScope(false);
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    query.value = replacement.value = '';
  }

  function open(withReplacement = false) {
    const input = activeInput();
    if (!input) return;
    const selected = input.value.slice(input.selectionStart, input.selectionEnd);
    if (selected && !selected.includes('\n') && selected.length < 500 && !pressed(regex)) query.value = selected;
    if (pressed(selection)) setScope(true);
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    if (!prefix) element('desk-body').scrollTop = 0;
    scan();
    (withReplacement && query.value ? replacement : query).select();
  }

  for (const button of [matchCase, wholeWord, regex, selection]) {
    button.addEventListener('click', () => {
      if (button === selection) setScope(!pressed(selection));
      else button.setAttribute('aria-pressed', String(!pressed(button)));
      scan();
    });
  }
  toggle.addEventListener('click', () => panel.hidden ? open() : close());
  element('close-find').addEventListener('click', () => { close(); activeInput()?.focus(); });
  element('find-next').addEventListener('click', () => step(1));
  element('find-prev').addEventListener('click', () => step(-1));
  element('find-all').addEventListener('click', () => {
    if (hits.length) saveResults(query.value, hits, scope?.[0] ?? 0);
  });
  element('replace-one').addEventListener('click', () => replace(false));
  element('replace-all').addEventListener('click', () => replace(true));
  tabs.addEventListener('click', findTabs);
  panel.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229 || event.key !== 'Enter' || event.target.tagName !== 'INPUT') return;
    event.preventDefault();
    const action = event.target === replacement ? () => replace(false) : () => step(event.shiftKey ? -1 : 1);
    if (hits.length) action();
    else afterScan = action;
  });
  query.addEventListener('input', () => scan(undefined, true));
  function refresh() {
    if (panel.hidden || replacing) return;
    if (pressed(selection)) setScope(true);
    scan(undefined, true);
  }
  return { open, close, refresh, get visible() { return !panel.hidden; } };
}
