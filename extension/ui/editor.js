import { editorTab } from './editor-tab.js';
import { t } from '../language.js';
import { element, formatDate, memoExcerpt } from './dom.js';
import { bindEditorFind } from './editor-find.js';
import { bindResultDock } from './result-dock.js';
import { handleLineCommand } from './editor-lines.js';
import { bindEditorPosition } from './editor-position.js';
import { bindCodeEditor, languageNames } from './code-editor.js';
import { bindFileTabs } from './file-tabs.js';
import { bindFolderSearch } from './folder-search.js';
import { occurrences } from './detail-search.js';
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

// Saved memos and standalone files share the same form, EditorView and tab history.
export function bindEditor({ model, resolveMemo, parkMemo, activate, activateNew, startNew, dropNew, discardEdit, save,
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
  let threadChoices = new Map();
  let threadStore;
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
  const dock = bindResultDock(key => {
    if (key !== token || previewing) {
      const target = external.files.find(item => item.key === key);
      if (target) external.select(target);
      else if (order.includes(key) || model().memos.some(memo => memoToken(memo.id) === key)) select(key);
      else return;
    }
    if (token !== key || !input()) return;
    cancelScrollRestore();
    return engines.get(input()).view;
  });
  const finder = bindEditorFind(input, '', searchTabs, (query, hits, offset) => {
    const label = file?.label ?? model().memo?.documentPath ??
      Array.from(tabs.children).find(box => box.dataset.token === token)?.firstElementChild.textContent;
    dock.add(token, label, engines.get(input()).doc, query, hits, offset);
  });
  const position = bindEditorPosition();
  const documents = new Map();
  const engines = new Map([compose, edit].map(field => [field, bindCodeEditor(field, documents, dock.change)]));
  const fileTabs = document.createElement('div');
  fileTabs.id = 'external-tabs';
  const options = element('file-options');
  element('desk-tools').append(options);
  const editForm = element('edit-form');
  let file;
  let previous;
  let switching = false;
  const external = bindFileTabs({
    ready: () => model().ready && !desk.closest('[hidden]'),
    resolveMemo, openMemos, activate: showFile, update: updateFiles,
    forget(key) {
      finder.close();
      engines.get(edit).forget(key);
    }
  });
  bindFolderSearch(() => file, () => external.files, external.checkDisk);

  function captureFile() {
    if (!file || switching) return;
    file.range = [edit.selectionStart, edit.selectionEnd, edit.selectionDirection];
    file.scroll = [edit.scrollLeft, edit.scrollTop];
  }

  function leaveFile() {
    if (!file) return;
    captureFile();
    external.hide();
    file = undefined;
    options.open = false;
    finder.close();
    engines.get(edit).clear();
    edit.value = '';
    editForm.hidden = detail.hidden = true;
    edit.parentElement.removeAttribute('data-file-tab');
    element('external-error').textContent = '';
    for (const id of ['toggle-replies', 'delete-memo', 'pin-memo']) element(id).disabled = false;
  }

  function showFile(next, reset, query) {
    if (!next) {
      leaveFile();
      return select(order.includes(previous) ? previous : order.at(-1));
    }
    if (!reset) captureFile();
    if (!file) {
      previous = token;
      rememberScroll();
    }
    switching = true;
    try {
      finder.close();
      // Park the original edit and replies before the shared form changes value.
      if (model().memo) parkMemo();
      file = next;
      engines.get(edit).clear();
      edit.required = false;
      edit.removeAttribute('maxlength');
      edit.parentElement.setAttribute('data-file-tab', '');
      edit.value = file.text;
      edit.setSelectionRange(...file.range);
      previewing = false;
      setThread(false);
      options.open = false;
    } finally {
      switching = false;
    }
    const offset = file.scroll;
    render();
    edit.focus({ preventScroll: true });
    edit.scrollTo(...offset);
    if (query) {
      const matches = occurrences(file.text, query);
      if (matches.count) edit.setSelectionRange(...matches.range(0));
    }
    if (small.matches) showList(false);
  }

  function updateFiles() {
    if (!model().ready) return;
    fileTabs.replaceChildren(...external.files.map(item => {
      const box = editorTab(item.label, item === file, () => external.select(item), () => external.closeTab(item));
      box.firstElementChild.title = item.file.handle?.nativePath ?? item.label;
      box.toggleAttribute('data-dirty', external.dirty(item));
      return box;
    }));
    element('external-reload').disabled = !file?.file.handle || file.saving || external.busy;
    element('external-save-as').disabled = !file || file.saving || external.busy;
    element('external-recover').setAttribute('aria-pressed', String(external.recoveryEnabled));
    const path = file?.file.handle?.nativePath || file?.file.name;
    element('external-path').textContent = path || element('memo-location').textContent;
    element('external-format').textContent = file ? file.file.encoding + ' · ' + file.file.eol : '';
    const warning = file?.recovered ? t('복구한 사본입니다. 다른 이름으로 저장하세요.')
      : file?.changed ? t('원본이 바뀌었거나 접근할 수 없습니다. 다시 읽거나 다른 이름으로 저장하세요.') : '';
    element('external-status').textContent = warning;
    element('external-error').textContent = file?.error || warning;
    if (file) {
      stats();
      revealTab();
    }
  }

  editForm.addEventListener('submit', event => {
    if (!file) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    external.save();
  }, true);
  edit.addEventListener('selectionchange', captureFile);
  options.addEventListener('click', event => {
    if (event.target.closest('button')) options.open = false;
  });
  document.addEventListener('pointerdown', event => {
    if (!options.contains(event.target)) options.open = false;
  });
  element('external-save-as').onclick = () => external.save(file, true);
  element('external-reload').onclick = () => external.checkDisk(true);
  element('external-recover').onclick = () => external.toggleRecovery();
  const language = element('editor-language');
  language.add(new Option('', 'auto'));
  for (const [mode, label] of Object.entries(languageNames)) language.add(new Option(label, mode));
  language.addEventListener('change', () => {
    engines.get(input())?.setLanguage(language.value);
    input()?.focus({ preventScroll: true });
  });
  const toolbarReturn = !element('memo-return').hidden;

  function input() {
    if (file) return edit;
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

  function restore(location, fromWork, threads) {
    threadStore = threads;
    threadChoices = threads?.values ?? new Map();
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
    threadStore = undefined;
    threadChoices = new Map();
    for (const engine of engines.values()) engine.reset();
    language.value = 'auto';
    language.options[0].textContent = '';
    file = previous = undefined;
    edit.parentElement.removeAttribute('data-file-tab');
    options.open = false;
    external.reset();
    fileTabs.replaceChildren();
    for (const id of ['external-error', 'external-status', 'external-path', 'external-format']) element(id).textContent = '';
    locationHint.reset();
    closed.length = 0;
    pins.clear();
    position.reset();
    previewing = false;
    tabs.replaceChildren();
    for (const id of ['desk-date', 'save-state', 'text-stats', 'toggle-replies']) element(id).textContent = '';
    finder.close();
    dock.clear();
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
    const box = editorTab(name, item === token && !file, () => select(item), () => closeTab(item));
    box.dataset.token = item;
    box.firstElementChild.toggleAttribute('data-dirty', dirty);
    return box;
  }

  function openMemos(ids, selected) {
    const known = new Set(model().memos.map(memo => memo.id));
    for (const id of ids) {
      const key = memoToken(id);
      if (known.has(id) && !order.includes(key)) order.push(key);
    }
    if (known.has(selected)) select(memoToken(selected));
    else renderTabs();
    remember();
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
    const entries = Array.from(tabs.querySelectorAll(':scope > [data-token]'), box => {
      const item = box.dataset.token;
      return {
        label: box.firstElementChild.textContent,
        text: item === token && input() ? input().value : (texts.get(item) ?? '').replace(/\r\n?/g, '\n'),
        activate() {
          if (!order.includes(item)) return;
          if (item !== token || file || previewing) {
            select(item);
            cancelScrollRestore();
          }
          return input();
        }
      };
    });
    return entries.concat(external.files.map(item => ({
      label: item.label, text: item.text,
      activate() {
        if (!external.files.includes(item)) return;
        external.select(item);
        return edit;
      }
    })));
  }

  function renderTabs() {
    const {memos, drafts, dirty, buffers} = model();
    const byId = new Map(memos.map(memo => [memo.id, memo]));
    const unsaved = new Map(buffers.map(buffer => [buffer.key, buffer.text]));
    order = order.filter(item => item.startsWith('id:') ? byId.has(item.slice(3)) : unsaved.has(item.slice(4)));
    for (const key of unsaved.keys()) if (!order.includes(newToken(key))) order.push(newToken(key));
    for (const item of scrollOffsets.keys()) if (!order.includes(item)) scrollOffsets.delete(item);
    const open = new Set([...order, ...external.files.map(item => item.key)]);
    for (const item of documents.keys()) if (!open.has(item)) documents.delete(item);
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
    tabs.replaceChildren(...items, fileTabs);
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
    const {dirty: memoDirty, memo, encrypted} = model();
    const dirty = file ? external.dirty(file) : memoDirty;
    element('desk-footer').hidden = encrypted && !memo && !file;
    const text = input()?.value ?? memo?.text ?? '';
    position.update(previewing ? null : input(), text, engines.get(input())?.doc);
    const status = file?.saving ? t('저장 중…') : dirty ? t('수정 중') : current || file ? t('저장 완료') : t('새 메모');
    if (element('save-state').textContent !== status) element('save-state').textContent = status;
    element('save-state').classList.toggle('modified', dirty);
    return dirty;
  }

  function render() {
    if (switching) return;
    const {memo, encrypted, composeKey} = model();
    const existing = Boolean(memo || file);
    if (file) {
      detail.hidden = editForm.hidden = false;
      element('detail-path').hidden = false;
      element('detail-path').textContent = file.file.name;
      for (const id of ['document-missing', 'relink-document', 'capture-return', 'detail-outside-results', 'memo-markdown']) {
        element(id).hidden = true;
      }
      element('copy-memo').disabled = false;
      locationHint.showFile(file.file);
    } else locationHint.show(memo, encrypted);
    const next = file ? file.key : memo ? memoToken(memo.id) : encrypted ? undefined : newToken(composeKey);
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
      setThread(threadChoices.get(current) ?? Boolean(element('reply-input').value));
      body.scrollTop = 0;
      if (small.matches) showList(false);
      remember();
    }
    if (!element('edit-conflict').hidden) previewing = false;
    const reading = Boolean(existing && (previewing || !input()));
    if (reading && finder.visible) finder.close();
    desk.classList.toggle('is-reading', reading);
    desk.classList.toggle('is-existing', existing);
    const date = file ? new Date(file.file.original.time || Date.now()).toISOString().slice(0, 10) : memo?.createdOn;
    element('desk-date').textContent = date ? formatDate(date) : element('today-date').textContent;
    element('new-memo').disabled = encrypted;
    element('memo-save').hidden = encrypted || existing;
    element('memo-return').hidden = !toolbarReturn || encrypted || existing;
    element('edit-save').hidden = !existing || !input() || !element('edit-conflict').hidden;
    element('pin-memo').hidden = !existing;
    for (const id of ['toggle-replies', 'delete-memo', 'pin-memo']) element(id).disabled = Boolean(file);
    element('pin-memo').setAttribute('aria-pressed', String(pins.has(current)));
    for (const id of ['copy-memo', 'delete-memo', 'desk-thread']) element(id).hidden = !existing;
    element('toggle-replies').textContent = t`답장 ${memo?.replies.length ?? 0}개`;
    element('show-preview').hidden = !existing || memo?.documentMissing || !element('edit-conflict').hidden;
    element('show-preview').textContent = reading ? t('편집') : t('미리보기');
    element('show-preview').setAttribute('aria-pressed', String(reading));
    element('open-find').disabled = !input() && !current || Boolean(memo?.documentMissing);
    if (reading && input()) preview(file);
    const engine = engines.get(input());
    language.hidden = reading || !engine;
    if (engine && token) {
      engine.show(token, file?.file.name ?? memo?.documentPath ?? 'memo.md');
      language.options[0].textContent = t`자동 · ${engine.detected}`;
      language.value = engine.mode;
    }
    renderTabs();
    updateFiles();
    if (!file) stats();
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
    if (file) return captureFile();
    const field = input();
    if (token && field && !previewing && !scrollFrame) scrollOffsets.set(token, [field.scrollLeft, field.scrollTop]);
  }

  function select(item) {
    if (!model().ready) return;
    if (file) leaveFile();
    else rememberScroll();
    if (small.matches) showList(false);
    previewing = false;
    if (item?.startsWith('new:')) activateNew(item.slice(4));
    else activate(item?.slice(3));
    input()?.focus({preventScroll: true});
  }

  function editCurrent() {
    if (file) {
      previewing = false;
      render();
      edit.focus();
    } else if (current) element('edit-memo').click();
  }

  function newMemo() {
    const {ready, encrypted} = model();
    if (!ready || encrypted) return;
    if (file) leaveFile();
    else rememberScroll();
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
    if (file && field === edit) {
      file.text = edit.value;
      captureFile();
      external.checkpoint();
      fileTabs.children[external.files.indexOf(file)]?.toggleAttribute('data-dirty', external.dirty(file));
      finder.refresh();
      stats();
      return;
    }
    finder.refresh();
    const dirty = stats();
    tabs.querySelector('[data-token] [aria-current]')?.toggleAttribute('data-dirty', dirty);
    sidebar.querySelector('.archive-entry[aria-current]')?.toggleAttribute('data-dirty', dirty);
  });
  element('new-memo').addEventListener('click', newMemo);
  tabs.addEventListener('dblclick', event => { if (event.target === tabs) newMemo(); });
  element('toggle-replies').addEventListener('click', () => {
    setThread(thread.hidden);
    if (current) {
      threadChoices.set(current, !thread.hidden);
      threadStore?.save(current, !thread.hidden).catch(() => {});
    }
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
    if (event.key !== 'Escape' && !event.ctrlKey && !event.metaKey && !event.altKey) return;
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || !model().ready ||
        document.querySelector('dialog[open], #pet-popover:not([hidden])')) return;
    const inEditor = input() && input().parentElement.contains(event.target);
    if (inEditor && handleLineCommand(event, input())) return;
    if (!event.ctrlKey && !event.metaKey && event.key !== 'Escape') return;
    if (event.key === 'Escape') {
      if (options.open) { options.open = false; input()?.focus(); }
      else if (finder.visible) { finder.close(); input()?.focus(); }
      else if (document.body.classList.contains('focused-editor')) focusMode(false);
      else if (small.matches) showList(false);
      return;
    }
    const key = event.key.toLowerCase();
    if (key === 'o' && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      external.openFiles();
    } else if (key === 's' && file && !event.altKey) {
      event.preventDefault();
      external.save(file, event.shiftKey);
    } else if (key === 'g' && !event.shiftKey && !event.altKey && inEditor) {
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
      if (file) external.closeTab(file);
      else if (token && order.includes(token)) closeTab(token);
    } else if (key === 't' && event.shiftKey && !event.altKey) {
      event.preventDefault();
      reopenTab();
    } else if (key === 'tab' || (event.altKey && ['arrowleft', 'arrowright'].includes(key))) {
      const count = order.length + external.files.length;
      const index = file ? order.length + external.files.indexOf(file) : order.indexOf(token);
      if (count < 2 || index < 0) return;
      event.preventDefault();
      const delta = event.shiftKey || key === 'arrowleft' ? -1 : 1;
      const next = (index + delta + count) % count;
      if (next < order.length) select(order[next]);
      else external.select(external.files[next - order.length]);
    }
  });
  return {
    pins, restore, reset, render, setThread, refreshFind: finder.refresh,
    restoreThread(id) { setThread(threadChoices.get(id) ?? true); },
    replaceNew(key, id) {
      dock.rename(newToken(key), memoToken(id));
      const index = order.indexOf(newToken(key));
      if (index < 0) return;
      rememberScroll();
      if (scrollOffsets.has(newToken(key))) scrollOffsets.set(memoToken(id), scrollOffsets.get(newToken(key)));
      if (documents.has(newToken(key))) documents.set(memoToken(id), documents.get(newToken(key)));
      if (previous === newToken(key)) previous = memoToken(id);
      order[index] = memoToken(id);
      order = order.filter((item, at) => at === index || item !== memoToken(id));
    },
    get fileKey() { return file?.key; },
    get fileActive() { return Boolean(file); },
    get keepCompose() { return Boolean(file && previous?.startsWith('new:')); },
    openFiles: external.openFiles, showMemo: leaveFile,
    reconcileLinks: external.reconcileLinks, selectLinked: external.selectLinked,
    showEditor() { leaveFile(); previewing = false; render(); },
    showResult() { leaveFile(); previewing = true; setThread(true); render(); }
  };
}
