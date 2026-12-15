import { t, onLanguage } from '../language.js';
import { readExternalFile, saveExternalFile } from '../external-file.js';
import { element } from './dom.js';
import { bindCodeEditor, languageNames } from './code-editor.js';
import { bindEditorFind } from './editor-find.js';
import { handleLineCommand } from './editor-lines.js';
import { bindEditorPosition } from './editor-position.js';

// File contents, handles and undo stacks belong to this window, never to a memo
// or its draft writer. Returning to the memo workspace does not close the files.
export function bindExternalEditor(ready) {
  function add(parent, tag, name) {
    const node = document.createElement(tag);
    node.id = 'external-' + name;
    parent.append(node);
    return node;
  }

  const launch = element('open-external');
  const start = element('start-external');
  const dialog = add(document.body, 'dialog', 'dialog');
  dialog.setAttribute('aria-labelledby', 'external-title');
  const tools = add(dialog, 'div', 'tools');
  const title = add(tools, 'h2', 'title');
  const open = add(tools, 'button', 'open');
  const search = add(tools, 'button', 'open-find');
  search.setAttribute('aria-expanded', 'false');
  const back = add(tools, 'button', 'back');
  const tabs = add(dialog, 'div', 'tabs');
  const panel = element('editor-find').cloneNode(true);
  panel.id = 'external-editor-find';
  for (const node of panel.querySelectorAll('[id]')) node.id = 'external-' + node.id;
  dialog.append(panel);
  const field = add(dialog, 'textarea', 'input');
  field.spellcheck = false;
  const engine = bindCodeEditor(field);
  const finder = bindEditorFind(() => active ? field : null, 'external-');
  const error = add(dialog, 'div', 'error');
  error.setAttribute('role', 'alert');
  const footer = add(dialog, 'div', 'footer');
  const status = add(footer, 'span', 'status');
  status.setAttribute('role', 'status');
  const cursor = add(footer, 'button', 'position');
  cursor.hidden = true;
  const position = bindEditorPosition(cursor, null);
  const format = add(footer, 'span', 'format');
  const language = add(footer, 'select', 'language');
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
  const dirty = tab => tab.text !== tab.file.text;
  let active;
  let opening = false;
  let generation = 0;
  let returnTo;

  onLanguage(() => {
    title.textContent = t('외부 파일');
    open.textContent = t('파일 열기');
    back.textContent = t('메모로 돌아가기');
    search.textContent = t('찾기 및 바꾸기');
    field.setAttribute('aria-label', t('파일 본문'));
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
    const modified = files.some(dirty);
    launch.toggleAttribute('data-dirty', modified);
    start.toggleAttribute('data-dirty', modified);
    if (!dialog.open || !active) return;
    saveButton.disabled = active.saving || !dirty(active);
    status.textContent = active.saving ? t('저장 중…') : dirty(active) ? t('수정 중')
      : t('원본 파일을 직접 편집합니다. 저장하지 않은 변경은 이 창에서만 유지됩니다.');
    format.textContent = active.file.encoding + ' · ' + active.file.eol;
    for (const [index, tab] of files.entries()) {
      tabs.children[index]?.toggleAttribute('data-dirty', dirty(tab));
    }
  }

  function remember() {
    if (!active || !dialog.open) return;
    active.range = [field.selectionStart, field.selectionEnd, field.selectionDirection];
    active.scroll = [field.scrollLeft, field.scrollTop];
  }

  function select(tab) {
    remember();
    finder.close();
    error.textContent = tab.error ?? '';
    active = tab;
    field.disabled = false;
    if (!dialog.open) dialog.showModal();
    tabs.replaceChildren();
    for (const item of files) {
      const box = document.createElement('div');
      const name = document.createElement('button');
      name.textContent = item.label;
      name.title = item.file.handle.nativePath ?? item.label;
      if (item === active) name.setAttribute('aria-current', 'page');
      name.addEventListener('click', () => select(item));
      const close = document.createElement('button');
      close.textContent = '×';
      close.setAttribute('aria-label', t`${item.label} 탭 닫기`);
      close.addEventListener('click', () => closeTab(item));
      box.append(name, close);
      tabs.append(box);
    }
    tabs.querySelector('[aria-current]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    field.value = tab.text;
    field.setSelectionRange(...tab.range);
    engine.show(tab.key, tab.file.name);
    position.update(field, tab.text, engine.doc);
    language.replaceChildren(new Option(t`자동 · ${engine.detected}`, 'auto'));
    for (const [mode, label] of Object.entries(languageNames)) language.add(new Option(label, mode));
    language.value = engine.mode;
    field.focus({ preventScroll: true });
    field.scrollTo(...tab.scroll);
    update();
  }

  function hide() {
    generation++;
    remember();
    dialog.close();
    finder.close();
    engine.clear();
    position.reset();
    field.value = '';
    error.textContent = '';
    tabs.replaceChildren();
    if (ready() && returnTo?.node.getClientRects().length) {
      returnTo.node.focus({ preventScroll: true });
      returnTo.node.setSelectionRange(...returnTo.range);
      returnTo.node.scrollTo(...returnTo.scroll);
    } else if (ready()) (element('storage-start').hidden ? launch : start).focus({ preventScroll: true });
    returnTo = undefined;
  }

  function reset() {
    returnTo = undefined;
    confirm.close();
    target.textContent = '';
    hide();
    status.textContent = format.textContent = '';
  }

  async function pick() {
    if (!ready() || opening) return;
    const revision = generation;
    opening = true;
    const failures = [];
    const newTabs = [];
    let selected;
    try {
      const handles = await window.showOpenFilePicker({ multiple: true, id: 'external-editor' });
      for (const handle of handles) {
        if (revision !== generation) return;
        try {
          let found;
          for (const tab of [...files, ...newTabs]) {
            if (await handle.isSameEntry(tab.file.handle)) { found = tab; break; }
          }
          if (revision !== generation) return;
          if (!found) {
            const file = await readExternalFile(handle);
            if (revision !== generation) return;
            // Chrome only exposes the basename. Keep each label stable even
            // when another tab with the same basename is later closed.
            const labels = new Set([...files, ...newTabs].map(item => item.label));
            let label = file.name;
            for (let i = 2; labels.has(label); i++) label = '(' + i + ') ' + file.name;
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
    }
    if (revision !== generation || !ready()) return;
    files.push(...newTabs);
    if (selected) select(selected);
    if (failures.length) {
      if (!dialog.open) dialog.showModal();
      error.textContent = failures.join('\n');
      field.disabled = !active;
      saveButton.disabled = !active || !dirty(active);
    }
  }

  async function save(tab) {
    if (!tab || tab.saving || !dirty(tab)) return;
    tab.saving = true;
    tab.error = '';
    error.textContent = '';
    update();
    try {
      tab.file = await saveExternalFile(tab.file, tab.text);
    } catch (reason) {
      tab.error = tab.label + ' · ' + reason.message;
      if (dialog.open) error.textContent = tab.error;
    } finally {
      tab.saving = false;
      update();
    }
  }

  async function closeTab(tab) {
    if (!tab || opening || tab.saving || confirm.open) return;
    const revision = generation;
    if (dirty(tab)) {
      const destination = tab.file.handle.nativePath ?? tab.label;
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
    const index = files.indexOf(tab);
    files.splice(index, 1);
    engine.forget(tab.key);
    if (active === tab) active = undefined;
    if (files.length) select(active ?? files[index] ?? files.at(-1));
    else {
      hide();
      status.textContent = format.textContent = '';
    }
    update();
  }

  function resume() {
    if (!dialog.open) {
      back.textContent = element('storage-start').hidden ? t('메모로 돌아가기') : t('시작 화면으로');
      const node = document.querySelector('#desk textarea:focus')
        ?? [...document.querySelectorAll('#memo-input, #edit-input')].find(node => node.getClientRects().length);
      returnTo = node && {
        node, range: [node.selectionStart, node.selectionEnd, node.selectionDirection],
        scroll: [node.scrollLeft, node.scrollTop]
      };
    }
    if (active && !dialog.open) select(active);
    else pick();
  }

  launch.addEventListener('click', resume);
  start.addEventListener('click', resume);
  open.addEventListener('click', pick);
  back.addEventListener('click', hide);
  saveButton.addEventListener('click', () => save(active));
  language.addEventListener('change', () => engine.setLanguage(language.value));
  field.addEventListener('input', () => {
    active.text = field.value;
    position.update(field, active.text, engine.doc);
    finder.refresh();
    update();
  });
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    if (finder.visible) { finder.close(); field.focus(); }
    else hide();
  });
  document.addEventListener('keydown', event => {
    if (!ready() || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        document.querySelector('dialog[open]:not(#external-dialog), #pet-popover:not([hidden])')) return;
    if (dialog.open && event.target === field && handleLineCommand(event, field)) return;
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
    const key = event.key.toLowerCase();
    if (event.shiftKey && key !== 'tab') return;
    if (key === 'o' && !event.shiftKey) { event.preventDefault(); resume(); return; }
    if (!dialog.open || !active || !['w', 's', 'tab', 'f', 'h', 'g'].includes(key)) return;
    event.preventDefault();
    if (key === 'w') closeTab(active);
    else if (key === 'g') position.open();
    else if (key === 's') save(active);
    else if (key === 'tab') select(files[(files.indexOf(active) + (event.shiftKey ? -1 : 1) + files.length) % files.length]);
    else finder.open(key === 'h');
  });
  window.addEventListener('beforeunload', event => {
    if (!files.some(tab => dirty(tab) || tab.saving)) return;
    event.preventDefault();
    event.returnValue = true;
  });
  return { reset };
}
