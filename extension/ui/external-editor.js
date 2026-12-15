import { occurrences } from './detail-search.js';
import { editorTab } from './editor-tab.js';
import { standaloneHandle } from '../native-fs.js';
import { bindFolderSearch } from './folder-search.js';
import { bindComparison } from './compare.js';
import { t, onLanguage, language as locale } from '../language.js';
import { readExternalFile, saveExternalFile, saveFileAs } from '../external-file.js';
import { createRecovery } from '../external-session.js';
import { element } from './dom.js';
import { bindCodeEditor, languageNames } from './code-editor.js';
import { bindEditorFind } from './editor-find.js';
import { handleLineCommand } from './editor-lines.js';
import { bindEditorPosition } from './editor-position.js';

// Handles and history belong to this window. Opt-in recovery stores only
// detached copies, separate from the memo workspace and its draft writer.
export function bindExternalEditor({ ready, switchView, resolveMemo, openMemos, searchTabs, invalidateSearch }) {
  function add(parent, tag, name) {
    const node = document.createElement(tag);
    node.id = 'external-' + name;
    parent.append(node);
    return node;
  }

  const desk = element('desk');
  const workspace = add(desk, 'section', 'workspace');
  workspace.hidden = true;
  const tools = add(workspace, 'div', 'tools');
  const reload = add(tools, 'button', 'reload');
  const recover = add(tools, 'button', 'recover');
  const search = add(tools, 'button', 'open-find');
  search.setAttribute('aria-expanded', 'false');
  const split = add(tools, 'button', 'split');
  const tabs = add(element('memo-tabs'), 'div', 'tabs');
  const panel = element('editor-find').cloneNode(true);
  panel.id = 'external-editor-find';
  for (const node of panel.querySelectorAll('[id]')) node.id = 'external-' + node.id;
  workspace.append(panel);
  const documents = new Map();
  const bar = add(workspace, 'div', 'compare-bar');
  const first = add(bar, 'button', 'left-name');
  add(bar, 'button', 'compare');
  const prev = add(bar, 'button', 'previous');
  add(bar, 'output', 'difference');
  const next = add(bar, 'button', 'next');
  prev.className = next.className = 'compare-step';
  prev.textContent = '↑';
  next.textContent = '↓';
  const second = add(bar, 'button', 'right-name');
  bar.hidden = true;
  const panes = add(workspace, 'div', 'panes');
  function pane(id, name) {
    const input = add(panes, 'textarea', id);
    input.spellcheck = false;
    const editor = bindCodeEditor(input, documents);
    const item = { input, editor, name, surface: input.parentElement };
    name.onclick = () => input.focus();
    item.surface.addEventListener('focusin', () => {
      if (item !== current && item.tab) activatePane(item);
    });
    return item;
  }
  const left = pane('input', first);
  const right = pane('secondary', second);
  right.surface.remove();
  const comparison = bindComparison(bar, left.editor.view, right.editor.view);
  let current = left, field = left.input, engine = left.editor;
  const other = () => current === left ? right : left;
  const finder = bindEditorFind(() => active ? field : null, 'external-', searchTabs);
  const error = add(workspace, 'div', 'error');
  error.setAttribute('role', 'alert');
  const footer = add(workspace, 'div', 'footer');
  const status = add(footer, 'span', 'status');
  status.setAttribute('role', 'status');
  const path = add(footer, 'span', 'path');
  const cursor = add(footer, 'button', 'position');
  cursor.hidden = true;
  const position = bindEditorPosition(cursor, null);
  const format = add(footer, 'span', 'format');
  const language = add(footer, 'select', 'language');
  const saveAs = add(footer, 'button', 'save-as');
  const saveButton = add(footer, 'button', 'save');
  const confirm = add(document.body, 'dialog', 'confirm');
  const question = add(confirm, 'h2', 'question');
  confirm.setAttribute('aria-labelledby', question.id);
  const target = add(confirm, 'p', 'target');
  const actions = add(confirm, 'form', 'actions');
  actions.className = 'confirm-actions';
  actions.method = 'dialog';
  const cancel = add(actions, 'button', 'cancel');
  const discard = add(actions, 'button', 'discard');
  const keep = add(actions, 'button', 'keep');
  cancel.value = '';
  discard.value = 'discard';
  keep.value = 'save';

  const files = [];
  const dirty = tab => tab.recovered || tab.text !== tab.file.text;
  let active;
  let opening = false;
  let generation = 0;
  let choosing = false;
  const recovery = createRecovery(() => {
    error.textContent = t('복구 사본을 관리할 수 없습니다. 다른 창의 복구 설정과 저장 공간을 확인하세요.');
  });

  function restore(snapshot) {
    if (snapshot?.tabs.length) {
      for (const tab of snapshot.tabs) {
        tab.label = uniqueLabel(tab.label);
        files.push(tab);
      }
      active ??= snapshot.selected ?? snapshot.tabs[0];
      if (!workspace.hidden) select(active);
      else { renderTabs(); update(); }
    }
    recover.setAttribute('aria-pressed', String(recovery.enabled));
  }

  const initial = recovery.claim(true).then(restore);

  onLanguage(() => {
    workspace.setAttribute('aria-label', t('파일 본문'));
    reload.textContent = t('다시 읽기');
    recover.textContent = t('복구 사본');
    recover.title = t('이 기기에 외부 파일의 복구 사본을 보관합니다.');
    saveAs.textContent = t('다른 이름으로 저장');
    saveAs.title = saveAs.textContent + ' (Ctrl+Shift+S)';
    search.textContent = t('찾기 및 바꾸기');
    split.title = locale === 'ko' ? '두 파일 나란히 편집 · 비교' : 'Edit and compare two files';
    split.textContent = locale === 'ko' ? '분할' : 'Split';
    split.setAttribute('aria-pressed', String(!bar.hidden));
    left.input.setAttribute('aria-label', t('파일 본문'));
    right.input.setAttribute('aria-label', locale === 'ko' ? '오른쪽 파일 본문' : 'Right file contents');
    language.setAttribute('aria-label', t('구문 강조'));
    cursor.title = t('줄로 이동 (Ctrl+G)');
    saveButton.textContent = t('원본에 저장');
    question.textContent = t('저장하고 닫을까요?');
    cancel.textContent = t('취소');
    discard.textContent = t('저장하지 않음');
    keep.textContent = t('저장');
    for (const node of panel.querySelectorAll('[id]')) {
      const source = element(node.id.slice('external-'.length));
      if (node.tagName === 'BUTTON') node.textContent = source.textContent;
      for (const attr of ['aria-label', 'title', 'placeholder']) {
        if (source.hasAttribute(attr)) node.setAttribute(attr, source.getAttribute(attr));
      }
    }
  });

  function update() {
    reload.disabled = !active?.file.handle || active.saving || opening || choosing;
    saveAs.disabled = !active || active.saving || opening || choosing;
    split.hidden = files.length < 2;
    split.disabled = !active || opening || choosing;
    for (const side of [left, right]) {
      const tab = side.tab;
      side.name.textContent = tab ? (dirty(tab) ? '● ' : '') + tab.label : '';
      side.name.title = tab?.file.handle?.nativePath ?? tab?.label ?? '';
      side.name.setAttribute('aria-pressed', String(side === current));
      side.surface.toggleAttribute('data-active', side === current);
    }
    if (workspace.hidden || !active) return;
    saveButton.disabled = active.saving || choosing || (!dirty(active) && Boolean(active.file.handle));
    saveButton.textContent = active.file.handle ? t('원본에 저장') : t('저장');
    status.textContent = active.saving ? t('저장 중…') : dirty(active) ? t('수정 중')
      : active.file.handle ? t('원본에 저장') : t('새 파일');
    if (active.recovered) status.textContent = t('복구한 사본입니다. 다른 이름으로 저장하세요.');
    else if (active.changed) status.textContent = t('원본이 바뀌었거나 접근할 수 없습니다. 다시 읽거나 다른 이름으로 저장하세요.');
    path.textContent = active.file.handle?.nativePath || (active.file.handle ? active.file.name
      : locale === 'ko' ? '저장 위치 미지정' : 'No save location');
    path.title = path.textContent;
    format.textContent = active.file.encoding + ' · ' + active.file.eol;
    for (const [index, tab] of files.entries()) {
      tabs.children[index]?.toggleAttribute('data-dirty', dirty(tab));
    }
  }

  function remember() {
    if (!active || workspace.hidden) return;
    active.range = [field.selectionStart, field.selectionEnd, field.selectionDirection];
    active.scroll = [field.scrollLeft, field.scrollTop];
  }

  function pointTo(side) {
    current = side;
    field = side.input;
    engine = side.editor;
    active = side.tab;
  }

  function activatePane(side) {
    remember();
    finder.close();
    pointTo(side);
    error.textContent = active.error ?? '';
    for (const [index, tab] of files.entries()) {
      const button = tabs.children[index]?.firstElementChild;
      if (tab === active) button?.setAttribute('aria-current', 'page');
      else button?.removeAttribute('aria-current');
    }
    syncFooter();
    update();
  }

  function collapse(keep = active) {
    if (bar.hidden) return;
    remember();
    finder.close();
    comparison.close();
    bar.hidden = true;
    split.setAttribute('aria-pressed', 'false');
    right.editor.clear();
    right.input.value = '';
    right.surface.remove();
    right.tab = undefined;
    pointTo(left);
    if (keep && keep !== active) select(keep);
    else update();
  }

  split.onclick = () => {
    if (!bar.hidden) {
      collapse();
      field.focus();
      return;
    }
    remember();
    finder.close();
    bar.hidden = false;
    split.setAttribute('aria-pressed', 'true');
    panes.append(right.surface);
    const target = files[(files.indexOf(active) + 1) % files.length];
    pointTo(right);
    select(target);
  };

  function renderTabs() {
    tabs.replaceChildren();
    for (const item of files) {
      const box = editorTab(item.label, item === active && !workspace.hidden, () => select(item), () => closeTab(item));
      box.firstElementChild.title = item.file.handle?.nativePath ?? item.label;
      box.toggleAttribute('data-dirty', dirty(item));
      tabs.append(box);
    }
    tabs.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  function select(tab) {
    if (tab === other().tab) {
      activatePane(other());
      field.focus();
      return;
    }
    remember();
    finder.close();
    error.textContent = tab.error ?? '';
    // Restore from the tab's EditorState after populating the single-range
    // form, even when reselecting the same file after Save As.
    engine.clear();
    active = current.tab = tab;
    field.disabled = false;
    workspace.hidden = false;
    switchView(true);
    renderTabs();
    field.parentElement.toggleAttribute('data-large', tab.text.length >= 1024 * 1024);
    field.value = tab.text;
    field.setSelectionRange(...tab.range);
    engine.show(tab.key, tab.file.name);
    syncFooter();
    comparison.refresh(true);
    field.focus({ preventScroll: true });
    field.scrollTo(...tab.scroll);
    update();
    recovery.save(files, active);
    checkDisk();
  }

  function syncFooter() {
    position.update(field, active.text, engine.doc);
    language.replaceChildren(new Option(t`자동 · ${engine.detected}`, 'auto'));
    for (const [mode, label] of Object.entries(languageNames)) language.add(new Option(label, mode));
    language.value = engine.mode;
  }

  function hide() {
    collapse();
    generation++;
    remember();
    recovery.save(files, active, true);
    workspace.hidden = true;
    switchView(false);
    finder.close();
    engine.clear();
    position.reset();
    field.value = '';
    error.textContent = '';
    renderTabs();
  }

  function reset() {
    for (const tab of files) delete tab.linkedMemoId;
    confirm.close();
    target.textContent = '';
    hide();
    status.textContent = path.textContent = path.title = format.textContent = '';
  }

  function uniqueLabel(name, pending = [], except) {
    const labels = new Set([...files, ...pending].filter(item => item !== except).map(item => item.label));
    let label = name;
    for (let i = 2; labels.has(label); i++) label = '(' + i + ') ' + name;
    return label;
  }

  async function pick(handlesFromDrop) {
    if (!ready() || opening || choosing) return;
    const revision = generation;
    opening = true;
    update();
    const failures = [];
    const newTabs = [];
    const memoIds = new Set();
    let selected;
    try {
      const handles = handlesFromDrop ? (await handlesFromDrop).map(handle => standaloneHandle(handle)) : await window.showOpenFilePicker({ multiple: true, id: 'external-editor' });
      if (!handles.length) failures.push(t('파일을 열 수 없습니다. Ctrl+O로 다시 선택하세요.'));
      for (const handle of handles) {
        if (revision !== generation) return;
        try {
          let found;
          for (const tab of [...files, ...newTabs]) {
            if (tab.file.handle && await handle.isSameEntry(tab.file.handle)) { found = tab; break; }
          }
          if (revision !== generation) return;
          if (!found) {
            // Resolve by file identity before reading. A memo's open draft may
            // be newer than the bytes on disk, regardless of how it was opened.
            const id = await resolveMemo(handle);
            if (revision !== generation) return;
            if (id) {
              memoIds.add(id);
              selected ??= { memoId: id };
              continue;
            }
            const file = await readExternalFile(handle);
            if (revision !== generation) return;
            // Chrome only exposes the basename. Keep each label stable even
            // when another tab with the same basename is later closed.
            const label = uniqueLabel(file.name, newTabs);
            found = { file, label, text: file.text, key: crypto.randomUUID(), range: [0, 0], scroll: [0, 0] };
            newTabs.push(found);
          }
          selected ??= found;
        } catch (reason) {
          failures.push(handle.name + ' · ' + reason.message);
        }
      }
    } catch (reason) {
      if (reason.name !== 'AbortError') failures.push(t('파일을 열 수 없습니다.'));
    } finally {
      opening = false;
      update();
    }
    if (revision !== generation || !ready()) return;
    files.push(...newTabs);
    if (memoIds.size) {
      renderTabs();
      openMemos(memoIds, selected.memoId);
      if (selected.memoId && newTabs.length) recovery.save(files, active, true);
    }
    if (selected && !selected.memoId) select(selected);
    if (failures.length) {
      if (workspace.hidden) {
        window.alert(failures.join('\n'));
        return;
      }
      error.textContent = failures.join('\n');
      field.disabled = !active;
      saveButton.disabled = !active || !dirty(active);
    }
  }

  async function save(tab, as = false) {
    if (!tab || tab.saving || choosing || opening) return;
    as ||= !tab.file.handle;
    if (!as && !dirty(tab)) return;
    const revision = generation;
    if (as) choosing = true;
    tab.saving = true;
    tab.error = '';
    error.textContent = '';
    update();
    try {
      tab.file = as ? await saveFileAs(tab.file, tab.text, files, () => revision === generation)
        : await saveExternalFile(tab.file, tab.text);
      tab.recovered = tab.changed = false;
      if (as) {
        delete tab.linkedMemoId;
        tab.label = uniqueLabel(tab.file.name, [], tab);
        if (!workspace.hidden && active) select(active);
      }
      recovery.save(files, active, true);
    } catch (reason) {
      if (reason.name === 'AbortError') return;
      tab.error = tab.label + ' · ' + reason.message;
      if (!workspace.hidden) error.textContent = tab.error;
    } finally {
      if (as) choosing = false;
      tab.saving = false;
      update();
    }
  }

  async function closeTab(tab) {
    if (!tab || opening || tab.saving || confirm.open) return;
    const revision = generation;
    if (dirty(tab)) {
      const destination = tab.file.handle?.nativePath ?? tab.label;
      target.textContent = t`“${destination}”에 저장하지 않은 변경 사항이 있습니다.`;
      confirm.returnValue = '';
      confirm.showModal();
      const choice = await new Promise(resolve => confirm.addEventListener('close', () => resolve(confirm.returnValue), { once: true }));
      target.textContent = '';
      if (!choice || revision !== generation) return;
      if (choice === 'save') {
        await save(tab);
        if (dirty(tab) || revision !== generation || opening) return;
      }
    }
    if (!bar.hidden && (tab === active || tab === other().tab)) {
      collapse(tab === active ? other().tab : active);
    }
    const index = files.indexOf(tab);
    invalidateSearch();
    if (finder.visible) finder.close();
    files.splice(index, 1);
    engine.forget(tab.key);
    if (active === tab) active = left.tab = undefined;
    if (workspace.hidden) {
      active ??= files[index] ?? files.at(-1);
      renderTabs();
    } else if (files.length) select(active ?? files[index] ?? files.at(-1));
    else {
      hide();
      status.textContent = path.textContent = path.title = format.textContent = '';
    }
    recovery.save(files, active, true);
    update();
  }

  async function openFiles(handles) {
    const revision = generation;
    await initial;
    if (revision === generation && ready()) await pick(handles);
  }

  // Never discard edits automatically, even when a change arrives while the
  // reader is waiting for IO. Recheck the captured tab and text on completion.
  async function checkDisk(replace = false) {
    if (!replace && !bar.hidden) await Promise.all([inspectTab(left.tab, false), inspectTab(right.tab, false)]);
    else await inspectTab(active, replace);
  }

  async function inspectTab(tab, replace) {
    if (workspace.hidden || !tab?.file.handle || tab.saving || choosing || opening) return;
    if (replace && dirty(tab) && !window.confirm(t('작성 중인 내용을 버리고 원본을 다시 읽을까요?'))) return;
    const { file, text } = tab;
    const revision = generation;
    const valid = () => revision === generation && (active === tab || (!replace && other().tab === tab)) && file === tab.file && !tab.saving;
    try {
      if (!replace && file.text.length > 1024 * 1024) {
        const info = await (file.handle.getMetadata?.() ?? file.handle.getFile());
        if (!valid()) return;
        tab.changed = info.lastModified !== file.original.time;
        update();
        return;
      }
      const disk = await readExternalFile(file.handle);
      if (!valid()) return;
      tab.changed = disk.original.hash !== file.original.hash || disk.original.time !== file.original.time;
      if (replace && text === tab.text) {
        engine.forget(tab.key);
        Object.assign(tab, { file: disk, text: disk.text, changed: false, error: '' });
        select(tab);
      }
    } catch (reason) {
      if (!valid()) return;
      tab.changed = true;
      if (replace) error.textContent = reason.message;
    }
    update();
  }

  reload.addEventListener('click', () => checkDisk(true));
  window.addEventListener('focus', () => checkDisk());
  recover.addEventListener('click', async () => {
    recover.disabled = true;
    try {
      if (recovery.enabled) {
        if (!window.confirm(t('이 기기에 저장한 외부 파일 복구 사본을 모두 지울까요?'))) return;
        await recovery.disable();
      } else {
        if (!window.confirm(t('열린 외부 파일의 이름과 내용을 이 기기에 암호화 없이 보관할까요? 다음 실행 때 사본 탭으로 복구합니다.'))) return;
        remember();
        restore(await recovery.claim(false));
        recovery.save(files, active, true);
      }
      recover.setAttribute('aria-pressed', String(recovery.enabled));
    } finally {
      recover.disabled = false;
    }
  });
  function checkpoint() {
    if (workspace.hidden || !recovery.enabled) return;
    remember();
    recovery.save(files, active, true);
  }
  window.addEventListener('pagehide', checkpoint);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) checkpoint();
  });
  for (const item of [left, right]) item.input.addEventListener('selectionchange', () => {
    if (item !== current) return;
    if (workspace.hidden || !recovery.enabled) return;
    remember();
    recovery.save(files, active);
  });
  saveAs.addEventListener('click', () => save(active, true));
  document.addEventListener('edit-folder-file', event => openFiles([event.detail]));
  saveButton.addEventListener('click', () => save(active));
  language.addEventListener('change', () => engine.setLanguage(language.value));
  for (const item of [left, right]) item.input.addEventListener('input', () => {
    if (!item.tab) return;
    item.tab.text = item.input.value;
    comparison.refresh();
    if (item !== current) {
      recovery.save(files, active);
      update();
      return;
    }
    remember();
    recovery.save(files, active);
    position.update(field, active.text, engine.doc);
    finder.refresh();
    update();
  });
  document.addEventListener('keydown', event => {
    if (!ready() || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        document.querySelector('dialog[open], #pet-popover:not([hidden])')) return;
    if (!workspace.hidden && event.key === 'Escape' && finder.visible) {
      event.preventDefault();
      finder.close();
      field.focus();
      return;
    }
    if (!workspace.hidden && field.parentElement.contains(event.target) && handleLineCommand(event, field)) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (event.shiftKey && !['tab', 's'].includes(key)) return;
    if (key === 'o' && !event.shiftKey) { event.preventDefault(); openFiles(); return; }
    if (workspace.hidden || !active || !['w', 's', 'f', 'h', 'g'].includes(key)) return;
    event.preventDefault();
    if (key === 'w') closeTab(active);
    else if (key === 'g') position.open();
    else if (key === 's') save(active, event.shiftKey);
    else finder.open(key === 'h');
  });
  window.addEventListener('beforeunload', event => {
    if (!files.some(tab => dirty(tab) || tab.saving)) return;
    event.preventDefault();
    event.returnValue = true;
  });
  bindFolderSearch(() => active, () => files, checkDisk);
  return {
    reset, tabs, openFiles,
    // Linking a file from the picker must not create another editable copy
    // while its original tab still owns the draft and undo history.
    async reconcileLinks() {
      const revision = generation;
      for (const tab of files) {
        const handle = tab.file.handle;
        if (!handle) continue;
        const id = await resolveMemo(handle);
        if (revision !== generation) return;
        if (tab.file.handle === handle) tab.linkedMemoId = id;
      }
    },
    selectLinked(id, query) {
      const tab = files.find(item => item.linkedMemoId === id);
      if (!tab) return false;
      select(tab);
      if (query) {
        const matches = occurrences(tab.text, query);
        if (matches.count) field.setSelectionRange(...matches.range(0));
      }
      return true;
    },
    invalidateSearch() { if (finder.visible) finder.close(); },
    searchTabs() {
      return files.map(tab => ({
        label: tab.label, text: tab.text,
        activate() {
          if (!files.includes(tab)) return;
          select(tab);
          return field;
        }
      }));
    },
    get visible() { return !workspace.hidden; },
    get index() { return workspace.hidden ? -1 : files.indexOf(active); },
    get count() { return files.length; },
    focus() { field.focus({ preventScroll: true }); },
    select(index) { select(files[index]); },
    hide() { if (!workspace.hidden) hide(); }
  };
}
