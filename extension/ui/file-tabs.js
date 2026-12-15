import { t, onLanguage } from '../language.js';
import { standaloneHandle } from '../native-fs.js';
import { readExternalFile, saveExternalFile, saveFileAs } from '../external-file.js';
import { createRecovery } from '../external-session.js';

function closePrompt() {
  function add(parent, tag, name) {
    const node = document.createElement(tag);
    node.id = 'external-' + name;
    parent.append(node);
    return node;
  }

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

  onLanguage(() => {
    question.textContent = t('저장하고 닫을까요?');
    cancel.textContent = t('취소');
    discard.textContent = t('저장하지 않음');
    keep.textContent = t('저장');
  });
  return {
    get open() { return confirm.open; },
    reset() {
      confirm.close();
      target.textContent = '';
    },
    async ask(destination) {
      target.textContent = t`“${destination}”에 저장하지 않은 변경 사항이 있습니다.`;
      confirm.returnValue = '';
      confirm.showModal();
      const choice = await new Promise(resolve => {
        confirm.addEventListener('close', () => resolve(confirm.returnValue), { once: true });
      });
      target.textContent = '';
      return choice;
    }
  };
}

// The main editor owns the writing surface and history. File tabs retain only
// their buffers, identity and the disk version used for conflict checks.
export function bindFileTabs({ ready, resolveMemo, openMemos, activate, update, forget }) {
  const prompt = closePrompt();
  const files = [];
  const dirty = tab => Boolean(tab && (tab.recovered || tab.text !== tab.file.text));
  let active;
  let generation = 0;
  let opening = false;
  let choosing = false;
  let recovering = false;
  const recovery = createRecovery(() => {
    if (active || recovering) report(t('복구 사본을 관리할 수 없습니다. 다른 창의 복구 설정과 저장 공간을 확인하세요.'));
  });

  function report(message) {
    if (active) {
      active.error = message;
      update();
    } else window.alert(message);
  }

  function restore(snapshot) {
    for (const tab of snapshot?.tabs ?? []) {
      tab.label = uniqueLabel(tab.label);
      files.push(tab);
    }
    update();
  }

  const initial = recovery.claim(true).then(restore);

  function checkpoint(immediate = false) {
    if (recovery.enabled) recovery.save(files, active, immediate);
  }

  function select(tab, query) {
    if (!files.includes(tab) || !ready()) return;
    active = tab;
    activate(tab, false, query);
    update();
    checkpoint();
    checkDisk();
  }

  function hide() {
    if (active) checkpoint(true);
    active = undefined;
  }

  function reset() {
    generation++;
    prompt.reset();
    for (const tab of files) delete tab.linkedMemoId;
    hide();
  }

  function uniqueLabel(name, pending = [], except) {
    const labels = new Set([...files, ...pending].filter(item => item !== except).map(item => item.label));
    let label = name;
    for (let i = 2; labels.has(label); i++) label = '(' + i + ') ' + name;
    return label;
  }

  async function openFiles(handlesFromDrop) {
    const revision = generation;
    await initial;
    if (revision !== generation || !ready() || opening || choosing) return;
    opening = true;
    update();
    const failures = [];
    const newTabs = [];
    const memoIds = new Set();
    let selected;
    try {
      const handles = handlesFromDrop
        ? (await handlesFromDrop).map(handle => standaloneHandle(handle))
        : await window.showOpenFilePicker({ multiple: true, id: 'external-editor' });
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
    if (memoIds.size) openMemos(memoIds, selected.memoId);
    if (selected && !selected.memoId) select(selected);
    else if (newTabs.length) {
      update();
      checkpoint(true);
    }
    if (failures.length) report(failures.join('\n'));
  }

  async function save(tab = active, as = false) {
    if (!files.includes(tab) || tab.saving || choosing || opening) return;
    as ||= !tab.file.handle;
    if (!as && !dirty(tab)) return;
    const revision = generation;
    if (as) choosing = true;
    tab.saving = true;
    tab.error = '';
    update();
    try {
      tab.file = as ? await saveFileAs(tab.file, tab.text, files, () => revision === generation)
        : await saveExternalFile(tab.file, tab.text);
      tab.recovered = tab.changed = false;
      if (as) {
        delete tab.linkedMemoId;
        tab.label = uniqueLabel(tab.file.name, [], tab);
        if (tab === active) activate(tab);
      }
      checkpoint(true);
    } catch (reason) {
      if (reason.name === 'AbortError') return;
      tab.error = tab.label + ' · ' + reason.message;
      if (tab !== active) window.alert(tab.error);
    } finally {
      if (as) choosing = false;
      tab.saving = false;
      update();
    }
  }

  async function closeTab(tab = active) {
    if (!files.includes(tab) || opening || tab.saving || prompt.open) return;
    const revision = generation;
    if (dirty(tab)) {
      const choice = await prompt.ask(tab.file.handle?.nativePath ?? tab.label);
      if (!choice || revision !== generation) return;
      if (choice === 'save') {
        await save(tab);
        if (dirty(tab) || revision !== generation || opening) return;
      }
    }
    const index = files.indexOf(tab);
    files.splice(index, 1);
    if (active === tab) {
      active = files[index] ?? files.at(-1);
      activate(active ?? null);
      if (active) checkDisk();
    }
    forget(tab.key);
    checkpoint(true);
    update();
  }

  // Never discard edits automatically. Recheck the tab and its contents
  // after asynchronous disk access, even if the user requested a reload.
  async function checkDisk(replace = false) {
    const tab = active;
    if (!tab?.file.handle || tab.saving || choosing || opening) return;
    if (replace && dirty(tab) && !window.confirm(t('작성 중인 내용을 버리고 원본을 다시 읽을까요?'))) return;
    const { file, text } = tab;
    const revision = generation;
    const valid = () => revision === generation && active === tab && file === tab.file && !tab.saving;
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
        forget(tab.key);
        Object.assign(tab, { file: disk, text: disk.text, changed: false, error: '' });
        activate(tab, true);
        checkpoint(true);
      }
    } catch (reason) {
      if (!valid()) return;
      tab.changed = true;
      if (replace) tab.error = reason.message;
    }
    update();
  }

  async function toggleRecovery() {
    if (recovering) return;
    recovering = true;
    try {
      if (recovery.enabled) {
        if (!window.confirm(t('이 기기에 저장한 외부 파일 복구 사본을 모두 지울까요?'))) return;
        await recovery.disable();
      } else {
        if (!window.confirm(t('열린 외부 파일의 이름과 내용을 이 기기에 암호화 없이 보관할까요? 다음 실행 때 사본 탭으로 복구합니다.'))) return;
        restore(await recovery.claim(false));
        checkpoint(true);
      }
    } finally {
      recovering = false;
      update();
    }
  }

  document.addEventListener('edit-folder-file', event => openFiles([event.detail]));
  window.addEventListener('focus', () => checkDisk());
  window.addEventListener('pagehide', () => checkpoint(true));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) checkpoint(true);
  });
  window.addEventListener('beforeunload', event => {
    if (!files.some(tab => dirty(tab) || tab.saving)) return;
    event.preventDefault();
    event.returnValue = true;
  });

  return {
    files, dirty, select, hide, reset, openFiles, save, closeTab, checkDisk, toggleRecovery, checkpoint,
    get active() { return active; },
    get busy() { return opening || choosing || recovering; },
    get recoveryEnabled() { return recovery.enabled; },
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
      select(tab, query);
      return true;
    }
  };
}
