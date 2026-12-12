import { t } from '../language.js';
import { element, formatDate, memoExcerpt } from './dom.js';
import { bindEditorFind } from './editor-find.js';

export function editorLayout() {
  const choice = element('workspace-layout');
  try { choice.value = localStorage.getItem('memogochi.layout') === 'journal' ? 'journal' : 'editor'; } catch {}
  choice.addEventListener('change', () => {
    try { localStorage.setItem('memogochi.layout', choice.value); } catch {}
  });
  return choice.value === 'editor';
}

// Reuse the journal's real forms, dialogs, draft writer and storage transactions.
// There is one visible writing surface and at most one uncommitted new note.
export function bindEditor({ model, activate, refreshArchive, preview, clearMatches }) {
  document.body.classList.add('editor-layout');
  const desk = element('desk');
  const sidebar = element('memo-archive');
  const body = element('desk-body');
  const detail = element('detail-dialog');
  const tabs = element('memo-tabs');
  const compose = element('memo-input');
  const edit = element('edit-input');
  const thread = element('thread-content');
  const search = element('archive-search');
  const small = matchMedia('(max-width: 720px)');
  const pins = new Set();
  let ids = [];
  let current;
  let preferences;
  let previewing = false;

  element('desk-search').append(element('memo-search'));
  sidebar.querySelector('.archive-toolbar').after(document.querySelector('.search-scope'));
  element('memo-search').open = true;
  element('desk-page').append(document.querySelector('.writing'), detail);
  detail.append(element('desk-thread'));
  thread.append(element('detail-replies'), element('reply-form'));
  sidebar.prepend(element('found-note'));
  element('desk-files').append(element('file-import'), element('refresh-documents'), element('capture-drop'));
  element('desk-tools').append(element('copy-memo'), element('delete-memo'));
  const footer = element('desk-footer');
  for (const id of ['memo-return', 'memo-save', 'edit-save']) {
    const button = element(id);
    button.setAttribute('form', button.form.id);
    footer.append(button);
  }
  footer.before(element('home-status'), element('detail-status'));
  element('save-state').after(element('draft-status'));
  const finder = bindEditorFind(input);
  const toolbarReturn = !element('memo-return').hidden;

  function input() {
    if (!current) return element('memo-form').hidden ? null : compose;
    return element('edit-form').hidden ? null : edit;
  }

  function remember() {
    if (!preferences) return;
    try {
      // Only local, non-encrypted note identifiers, never titles or text.
      const open = ids.slice(-30);
      if (current && !open.includes(current)) open[0] = current;
      localStorage.setItem(preferences + '.tabs', JSON.stringify({ids: open, current}));
    } catch {}
  }

  function read(key) {
    try { return JSON.parse(localStorage.getItem(preferences + key)); } catch { return null; }
  }

  function restore(location, fromWork) {
    const {memos, encrypted} = model();
    if (!location || encrypted) return;
    preferences = 'memogochi.editor.' + location;
    const pinned = read('.pins');
    if (Array.isArray(pinned)) for (const id of pinned) pins.add(id);
    const previous = read('.tabs');
    if (!Array.isArray(previous?.ids)) return;
    const known = new Set(memos.map(memo => memo.id));
    ids = previous.ids.filter(id => known.has(id));
    if (!fromWork && ids.includes(previous.current)) return previous.current;
  }

  function reset() {
    ids = [];
    current = preferences = undefined;
    pins.clear();
    previewing = false;
    tabs.replaceChildren();
    for (const id of ['desk-date', 'save-state', 'text-stats', 'toggle-replies']) element(id).textContent = '';
    finder.close();
    setThread(false);
    showList(!small.matches);
    focusMode(false);
  }

  function showList(show) {
    document.body.classList.toggle('list-hidden', !show);
    element('sidebar-toggle').setAttribute('aria-expanded', String(show));
  }

  function focusMode(on) {
    document.body.classList.toggle('focused-editor', on);
    element('focus-mode').setAttribute('aria-pressed', String(on));
    element('sidebar-toggle').setAttribute('aria-expanded', String(!on && !document.body.classList.contains('list-hidden')));
  }

  function setThread(open) {
    thread.hidden = !open;
    element('toggle-replies').setAttribute('aria-expanded', String(open));
  }

  function tab(id, name, dirty) {
    const item = document.createElement('div');
    item.className = 'memo-tab';
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.title = name;
    if (id === current) button.setAttribute('aria-current', 'page');
    if (dirty) button.dataset.dirty = '';
    button.addEventListener('click', () => select(id));
    item.append(button);
    if (id) {
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '×';
      close.setAttribute('aria-label', t`${name} 탭 닫기`);
      close.addEventListener('click', () => {
        const index = ids.indexOf(id);
        ids.splice(index, 1);
        if (id === current) select(ids[index] ?? ids.at(-1));
        else { renderTabs(); remember(); }
      });
      item.append(close);
    }
    return item;
  }

  function renderTabs() {
    const {memos, drafts, dirty, encrypted} = model();
    const byId = new Map(memos.map(memo => [memo.id, memo]));
    ids = ids.filter(id => byId.has(id));
    const items = ids.map(id => {
      const memo = byId.get(id);
      const title = memoExcerpt(memo, 70).trim().split(/[\r\n]/, 1)[0] || t('빈 문서');
      return tab(id, title, id === current ? dirty : drafts.has(id));
    });
    if (!encrypted && (!current || compose.value)) items.push(tab(undefined, t('새 메모'), Boolean(compose.value)));
    tabs.replaceChildren(...items);
    revealTab();
    for (const row of element('archive-list').children) {
      const id = row.dataset.memoId;
      row.toggleAttribute('data-dirty', id === current ? dirty : drafts.has(id));
    }
  }

  function revealTab() {
    const selected = tabs.querySelector('[aria-current]')?.parentElement;
    if (selected) {
      const box = selected.getBoundingClientRect();
      const rail = tabs.getBoundingClientRect();
      if (box.left < rail.left) tabs.scrollLeft += box.left - rail.left;
      if (box.right > rail.right) tabs.scrollLeft += box.right - rail.right;
    }
  }
  new ResizeObserver(revealTab).observe(tabs);

  function stats() {
    const {dirty, memo, encrypted} = model();
    element('desk-footer').hidden = encrypted && !memo;
    const text = input()?.value ?? memo?.text ?? '';
    let lines = 1;
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) lines++;
    element('text-stats').textContent = t`${text.length.toLocaleString()}자 · ${lines.toLocaleString()}줄`;
    const status = dirty ? t('수정 중') : current ? t('저장 완료') : t('새 메모');
    if (element('save-state').textContent !== status) element('save-state').textContent = status;
    element('save-state').classList.toggle('modified', dirty);
    return dirty;
  }

  function render() {
    const {memo, encrypted} = model();
    const changed = current !== memo?.id;
    if (changed) {
      current = memo?.id;
      if (current && !ids.includes(current)) ids.push(current);
      previewing = false;
      finder.close();
      setThread(Boolean(element('reply-input').value));
      body.scrollTop = 0;
      if (small.matches) showList(false);
      remember();
    }
    if (!element('edit-conflict').hidden) previewing = false;
    const reading = Boolean(current && (previewing || !input()));
    if (reading && finder.visible) finder.close();
    desk.classList.toggle('is-reading', reading);
    desk.classList.toggle('is-existing', Boolean(current));
    element('desk-date').textContent = memo ? formatDate(memo.createdOn) : element('today-date').textContent;
    element('new-memo').disabled = encrypted;
    element('memo-save').hidden = encrypted || Boolean(current);
    element('memo-return').hidden = !toolbarReturn || encrypted || Boolean(current);
    element('edit-save').hidden = !current || !input() || !element('edit-conflict').hidden;
    element('pin-memo').hidden = !current;
    element('pin-memo').setAttribute('aria-pressed', String(pins.has(current)));
    for (const id of ['copy-memo', 'delete-memo', 'desk-thread']) element(id).hidden = !current;
    element('toggle-replies').textContent = t`답장 ${memo?.replies.length ?? 0}개`;
    element('show-preview').hidden = !current || memo.documentMissing || !element('edit-conflict').hidden;
    element('show-preview').textContent = reading ? t('편집') : t('미리보기');
    element('show-preview').setAttribute('aria-pressed', String(reading));
    element('open-find').disabled = !input() && !current || Boolean(memo?.documentMissing);
    if (reading && input()) preview();
    renderTabs();
    stats();
  }

  function select(id) {
    if (!model().ready) return;
    if (small.matches) showList(false);
    previewing = false;
    activate(id);
    input()?.focus({preventScroll: true});
  }

  function editCurrent() {
    if (current) element('edit-memo').click();
  }

  function newMemo() {
    if (model().encrypted) return;
    search.value = '';
    search.dispatchEvent(new Event('input'));
    select(undefined);
  }

  for (const field of [compose, edit]) field.addEventListener('input', () => {
    finder.refresh();
    const dirty = stats();
    tabs.querySelector('[aria-current]')?.toggleAttribute('data-dirty', dirty);
    sidebar.querySelector('.archive-entry[aria-current]')?.toggleAttribute('data-dirty', dirty);
  });
  element('new-memo').addEventListener('click', newMemo);
  element('toggle-replies').addEventListener('click', () => {
    setThread(thread.hidden);
    if (!thread.hidden) thread.scrollIntoView({block: 'nearest'});
  });
  element('pin-memo').addEventListener('click', () => {
    if (!current) return;
    if (!pins.delete(current)) pins.add(current);
    if (preferences) {
      try { localStorage.setItem(preferences + '.pins', JSON.stringify([...pins])); } catch {}
    }
    refreshArchive();
    render();
  });
  element('show-preview').addEventListener('click', () => {
    if (desk.classList.contains('is-reading')) editCurrent();
    else {
      finder.close();
      clearMatches();
      previewing = true;
      render();
    }
  });
  element('open-find').addEventListener('click', () => {
    if (desk.classList.contains('is-reading')) editCurrent();
  }, true);
  element('sidebar-toggle').addEventListener('click', () => {
    const hidden = document.body.matches('.list-hidden, .focused-editor');
    focusMode(false);
    showList(hidden);
  });
  element('focus-mode').addEventListener('click', () => {
    focusMode(!document.body.classList.contains('focused-editor'));
    input()?.focus({preventScroll: true});
  });
  small.addEventListener('change', () => showList(!small.matches));
  showList(!small.matches);
  search.addEventListener('focus', () => { focusMode(false); showList(true); });
  search.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.isComposing) {
      event.preventDefault();
      search.value = '';
      search.dispatchEvent(new Event('input'));
      if (small.matches) showList(false);
      input()?.focus();
    }
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' && !event.ctrlKey && !event.metaKey) return;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !model().ready ||
        document.querySelector('dialog[open], #pet-popover:not([hidden])')) return;
    if (event.key === 'Escape') {
      if (finder.visible) { finder.close(); input()?.focus(); }
      else if (document.body.classList.contains('focused-editor')) focusMode(false);
      else if (small.matches) showList(false);
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 's' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      const target = event.target === element('reply-input') ? event.target : input();
      if (target && !target.readOnly && (target !== edit || element('edit-conflict').hidden)) target.form.requestSubmit();
    } else if (['f', 'h'].includes(key) && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (desk.classList.contains('is-reading')) editCurrent();
      finder.open(key === 'h');
    } else if ((key === 'n' || (event.altKey && key === 'm')) && !event.shiftKey) {
      event.preventDefault();
      newMemo();
    } else if (key === 'tab' || (event.altKey && ['arrowleft', 'arrowright'].includes(key))) {
      const order = [...ids];
      if (!model().encrypted && (!current || compose.value)) order.push(undefined);
      if (order.length < 2) return;
      event.preventDefault();
      const delta = event.shiftKey || key === 'arrowleft' ? -1 : 1;
      select(order[(order.indexOf(current) + delta + order.length) % order.length]);
    }
  });
  return {
    pins, restore, reset, render, setThread, refreshFind: finder.refresh,
    showEditor() { previewing = false; render(); },
    showResult() { previewing = true; setThread(true); render(); }
  };
}
