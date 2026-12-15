import { t } from '../language.js';
import { element, formatDate, memoExcerpt } from './dom.js';
import { bindEditorFind } from './editor-find.js';
import { handleLineCommand } from './editor-lines.js';
import { bindEditorPosition } from './editor-position.js';
import { bindCodeEditor, languageNames } from './code-editor.js';
import { bindExternalEditor } from './external-editor.js';
import { bindMemoLocation } from './memo-location.js';

export function editorLayout() {
  const choice = element('workspace-layout');
  try { choice.value = localStorage.getItem('memogochi.layout') === 'journal' ? 'journal' : 'editor'; } catch {}
  choice.addEventListener('change', () => {
    try { localStorage.setItem('memogochi.layout', choice.value); } catch {}
  });
  return choice.value === 'editor';
}

const memoToken = id => 'id:' + id;
const newToken = key => 'new:' + key;

// Reuse the journal's real forms, dialogs, draft writer and storage transactions.
// There is one visible writing surface. Each tab is either a saved memo ('id:' token) or an
// unsaved new memo ('new:' token) whose text app.js keeps until it is saved or discarded.
export function bindEditor({ model, activate, activateNew, startNew, dropNew, discardEdit, save,
  refreshArchive, preview, clearMatches }) {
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
  const closeDialog = element('close-tab-dialog');
  const pins = new Set();
  // Tab tokens in display order, the visible tab's token and the memo id it shows.
  let order = [];
  let token;
  let current;
  const numbers = new Map();
  const scrollOffsets = new Map();
  let scrollFrame;
  const closed = [];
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
  const locationHint = bindMemoLocation(footer);
  for (const id of ['memo-return', 'memo-save', 'edit-save']) {
    const button = element(id);
    button.setAttribute('form', button.form.id);
    footer.append(button);
  }
  footer.before(element('home-status'), element('detail-status'));
  element('save-state').after(element('draft-status'));
  const finder = bindEditorFind(input, '', searchTabs);
  const position = bindEditorPosition();
  const documents = new Map();
  const engines = new Map([compose, edit].map(field => [field, bindCodeEditor(field, documents)]));
  const external = bindExternalEditor(() => model().ready && !desk.closest('[hidden]'), visible => {
    desk.classList.toggle('file-active', visible);
    if (visible) {
      finder.close();
      if (small.matches) showList(false);
    } else if (model().ready) input()?.focus({ preventScroll: true });
    if (model().ready) renderTabs();
  });
  const language = element('editor-language');
  language.add(new Option('', 'auto'));
  for (const [mode, label] of Object.entries(languageNames)) language.add(new Option(label, mode));
  language.addEventListener('change', () => {
    engines.get(input())?.setLanguage(language.value);
    input()?.focus({ preventScroll: true });
  });
  const toolbarReturn = !element('memo-return').hidden;

  function input() {
    if (!current) return element('memo-form').hidden ? null : compose;
    return element('edit-form').hidden ? null : edit;
  }

  function remember() {
    if (!preferences) return;
    try {
      // Only local, non-encrypted note identifiers, never titles or text.
      const open = order.filter(item => item.startsWith('id:')).map(item => item.slice(3)).slice(-30);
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
    order = previous.ids.filter(id => known.has(id)).map(memoToken);
    if (!fromWork && known.has(previous.current) && previous.ids.includes(previous.current)) return previous.current;
  }

  function cancelScrollRestore() {
    cancelAnimationFrame(scrollFrame);
    scrollFrame = undefined;
  }

  function reset() {
    order = [];
    token = current = preferences = undefined;
    numbers.clear();
    cancelScrollRestore();
    scrollOffsets.clear();
    for (const engine of engines.values()) engine.reset();
    language.value = 'auto';
    language.options[0].textContent = '';
    external.reset();
    locationHint.reset();
    closed.length = 0;
    pins.clear();
    position.reset();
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

  function tab(item, name, dirty) {
    const box = document.createElement('div');
    box.className = 'memo-tab';
    box.dataset.token = item;
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = name;
    button.title = name;
    if (item === token && !external.visible) button.setAttribute('aria-current', 'page');
    if (dirty) button.dataset.dirty = '';
    button.addEventListener('click', () => select(item));
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = '×';
    close.setAttribute('aria-label', t`${name} 탭 닫기`);
    close.addEventListener('click', () => closeTab(item));
    box.append(button, close);
    // Middle click closes a tab, as in most tabbed editors; stop the autoscroll cursor.
    box.addEventListener('mousedown', event => { if (event.button === 1) event.preventDefault(); });
    box.addEventListener('auxclick', event => {
      if (event.button !== 1) return;
      event.preventDefault();
      closeTab(item);
    });
    return box;
  }

  function newNumber() {
    const used = new Set(numbers.values());
    let number = 1;
    while (used.has(number)) number++;
    return number;
  }

  function searchTabs() {
    const { memos, drafts, buffers } = model();
    const texts = new Map(memos.map(memo => [memoToken(memo.id), drafts.get(memo.id)?.text ?? memo.text]));
    for (const buffer of buffers) texts.set(newToken(buffer.key), buffer.text);
    return Array.from(tabs.querySelectorAll(':scope > [data-token]'), box => {
      const item = box.dataset.token;
      return {
        label: box.firstElementChild.textContent,
        text: item === token ? input().value : (texts.get(item) ?? '').replace(/\r\n?/g, '\n'),
        activate() {
          if (item !== token && order.includes(item)) {
            select(item);
            cancelScrollRestore();
          }
        }
      };
    });
  }

  function renderTabs() {
    const {memos, drafts, dirty, buffers} = model();
    const byId = new Map(memos.map(memo => [memo.id, memo]));
    const unsaved = new Map(buffers.map(buffer => [buffer.key, buffer.text]));
    order = order.filter(item => item.startsWith('id:') ? byId.has(item.slice(3)) : unsaved.has(item.slice(4)));
    for (const key of unsaved.keys()) if (!order.includes(newToken(key))) order.push(newToken(key));
    for (const item of scrollOffsets.keys()) if (!order.includes(item)) scrollOffsets.delete(item);
    for (const item of documents.keys()) if (!order.includes(item)) documents.delete(item);
    for (const key of numbers.keys()) if (!unsaved.has(key)) numbers.delete(key);
    for (const key of unsaved.keys()) if (!numbers.has(key)) numbers.set(key, newNumber());
    const items = order.map(item => {
      if (item.startsWith('new:')) {
        const key = item.slice(4);
        const number = numbers.get(key);
        return tab(item, number > 1 ? t`새 메모 ${number}` : t('새 메모'), Boolean(unsaved.get(key)));
      }
      const id = item.slice(3);
      const title = memoExcerpt(byId.get(id), 70).trim().split(/[\r\n]/, 1)[0] || t('빈 문서');
      return tab(item, title, id === current ? dirty : drafts.has(id));
    });
    tabs.replaceChildren(...items, external.tabs);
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
    position.update(previewing ? null : input(), text, engines.get(input())?.doc);
    const status = dirty ? t('수정 중') : current ? t('저장 완료') : t('새 메모');
    if (element('save-state').textContent !== status) element('save-state').textContent = status;
    element('save-state').classList.toggle('modified', dirty);
    return dirty;
  }

  function render() {
    const {memo, encrypted, composeKey} = model();
    locationHint.show(memo, encrypted);
    const next = memo ? memoToken(memo.id) : encrypted ? undefined : newToken(composeKey);
    const changed = token !== next;
    if (changed) {
      for (const engine of engines.values()) engine.clear();
      cancelScrollRestore();
      position.reset();
      token = next;
      current = memo?.id;
      if (current && !order.includes(token)) order.push(token);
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
    const engine = engines.get(input());
    language.hidden = reading || !engine;
    if (engine && token) {
      engine.show(token, memo?.documentPath ?? 'memo.md');
      language.options[0].textContent = t`자동 · ${engine.detected}`;
      language.value = engine.mode;
    }
    renderTabs();
    stats();
    if (changed && !reading && scrollOffsets.has(token)) {
      const offset = scrollOffsets.get(token);
      // Focus and restoring the selection can scroll the caret into view first.
      scrollFrame = requestAnimationFrame(() => {
        scrollFrame = undefined;
        if (token === next && !previewing) input()?.scrollTo(...offset);
      });
    }
  }

  function rememberScroll() {
    const field = input();
    if (token && field && !previewing && !scrollFrame) scrollOffsets.set(token, [field.scrollLeft, field.scrollTop]);
  }

  function select(item) {
    if (!model().ready) return;
    external.hide();
    rememberScroll();
    if (small.matches) showList(false);
    previewing = false;
    if (item?.startsWith('new:')) activateNew(item.slice(4));
    else activate(item?.slice(3));
    input()?.focus({preventScroll: true});
  }

  function editCurrent() {
    if (current) element('edit-memo').click();
  }

  function newMemo() {
    const {ready, encrypted} = model();
    if (!ready || encrypted) return;
    external.hide();
    rememberScroll();
    search.value = '';
    search.dispatchEvent(new Event('input'));
    if (small.matches) showList(false);
    previewing = false;
    startNew();
  }

  function unsavedTab(item) {
    const {buffers, drafts, dirty} = model();
    if (item.startsWith('new:')) return Boolean(buffers.find(buffer => newToken(buffer.key) === item)?.text);
    return item === token ? dirty : drafts.has(item.slice(3));
  }

  function askClose(name) {
    element('close-tab-target').textContent = t`“${name}”에 저장하지 않은 변경 사항이 있습니다.`;
    closeDialog.returnValue = '';
    closeDialog.showModal();
    return new Promise(resolve => {
      closeDialog.addEventListener('close', () => resolve(closeDialog.returnValue), {once: true});
    });
  }

  // Like Notepad++: an unsaved tab asks to save, discard or keep it open before it closes.
  async function closeTab(item) {
    if (!model().ready || closeDialog.open) return;
    let target = item;
    if (unsavedTab(target)) {
      const name = tabs.querySelector(`[data-token="${CSS.escape(target)}"] button`)?.textContent ?? '';
      const choice = await askClose(name);
      if (!choice || !model().ready || !order.includes(target)) {
        if (target === token) input()?.focus({preventScroll: true});
        return;
      }
      if (choice === 'save') {
        if (target !== token) select(target);
        if (!await save() || model().dirty) {
          input()?.focus({preventScroll: true});
          return;
        }
        // Saving a new memo can turn its tab into the saved memo's tab.
        target = token;
      } else if (target.startsWith('new:')) dropNew(target.slice(4));
      else discardEdit(target.slice(3));
    }
    // Cancel any worker that still holds a snapshot of the closed tab.
    if (finder.visible) finder.close();
    const index = order.indexOf(target);
    if (index < 0) return render();
    order.splice(index, 1);
    if (target.startsWith('id:')) closed.push(target.slice(3));
    if (closed.length > 30) closed.shift();
    if (target === token) {
      const {encrypted, composeKey} = model();
      select(order[index] ?? order.at(-1) ?? (encrypted ? undefined : newToken(composeKey)));
    } else {
      renderTabs();
      remember();
    }
  }

  function reopenTab() {
    const {memos} = model();
    while (closed.length) {
      const id = closed.pop();
      if (memos.some(memo => memo.id === id)) return select(memoToken(id));
    }
  }

  for (const field of [compose, edit]) field.addEventListener('scroll', () => {
    if (field === input()) rememberScroll();
  });
  for (const field of [compose, edit]) field.addEventListener('input', () => {
    cancelScrollRestore();
    finder.refresh();
    const dirty = stats();
    tabs.querySelector('[data-token] [aria-current]')?.toggleAttribute('data-dirty', dirty);
    sidebar.querySelector('.archive-entry[aria-current]')?.toggleAttribute('data-dirty', dirty);
  });
  element('new-memo').addEventListener('click', newMemo);
  tabs.addEventListener('dblclick', event => { if (event.target === tabs) newMemo(); });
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
    if (external.visible) external.focus();
    else input()?.focus({preventScroll: true});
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
    if (event.key !== 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) return;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !model().ready ||
        document.querySelector('dialog[open], #pet-popover:not([hidden])')) return;
    const inEditor = input() && input().parentElement.contains(event.target);
    if (inEditor && handleLineCommand(event, input())) return;
    if (!event.ctrlKey && !event.metaKey && event.key !== 'Escape') return;
    if (event.key === 'Escape') {
      if (finder.visible) { finder.close(); input()?.focus(); }
      else if (document.body.classList.contains('focused-editor')) focusMode(false);
      else if (small.matches) showList(false);
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'g' && !event.shiftKey && !event.altKey && inEditor) {
      event.preventDefault();
      position.open();
    } else if (key === 's' && !event.shiftKey && !event.altKey) {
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
    } else if (key === 'w' && !event.shiftKey && !event.altKey) {
      // Chrome keeps Ctrl+W for itself; the desktop app passes it here instead of closing the window.
      event.preventDefault();
      if (token && order.includes(token)) closeTab(token);
    } else if (key === 't' && event.shiftKey && !event.altKey) {
      event.preventDefault();
      reopenTab();
    } else if (key === 'tab' || (event.altKey && ['arrowleft', 'arrowright'].includes(key))) {
      const count = order.length + external.count;
      const index = external.visible ? order.length + external.index : order.indexOf(token);
      if (count < 2 || index < 0) return;
      event.preventDefault();
      const delta = event.shiftKey || key === 'arrowleft' ? -1 : 1;
      const next = (index + delta + count) % count;
      if (next < order.length) select(order[next]);
      else external.select(next - order.length);
    }
  });
  return {
    pins, restore, reset, render, setThread, refreshFind: finder.refresh,
    replaceNew(key, id) {
      const index = order.indexOf(newToken(key));
      if (index < 0) return;
      rememberScroll();
      if (scrollOffsets.has(newToken(key))) scrollOffsets.set(memoToken(id), scrollOffsets.get(newToken(key)));
      if (documents.has(newToken(key))) documents.set(memoToken(id), documents.get(newToken(key)));
      order[index] = memoToken(id);
      order = order.filter((item, at) => at === index || item !== memoToken(id));
    },
    openFiles: external.openFiles, showMemo: external.hide,
    showEditor() { external.hide(); previewing = false; render(); },
    showResult() { external.hide(); previewing = true; setThread(true); render(); }
  };
}
