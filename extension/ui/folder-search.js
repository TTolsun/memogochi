import { standaloneHandle } from '../native-fs.js';
import { language, onLanguage } from '../language.js';
import { readExternalFile, saveExternalFile } from '../external-file.js';
import { MAX_DOCUMENT_BYTES } from '../documents.js';
import { VAULT_FILE } from '../folder.js';

const label = (ko, en) => language === 'ko' ? ko : en;
const supported = /\.(?:txt|log|md|markdown|mmd|mermaid|puml|plantuml|csv|tsv|json|jsonc|xml|html?|css|scss|js|jsx|mjs|cjs|ts|tsx|py|rb|sh|bat|ps1|java|kt|c|cc|cpp|h|hpp|cs|go|rs|php|sql|ya?ml|toml|ini|conf|vue|svelte|dart|swift|lua|tex|rst)$/i;

function node(parent, tag, id) {
  const child = document.createElement(tag);
  if (id) child.id = 'folder-' + id;
  parent.append(child);
  return child;
}

// Retain only the version guard and a short sample, never a folder's worth of text.
function matches(text, query) {
  const first = text.indexOf(query);
  if (first < 0) return;
  let count = 0;
  for (let i = first; i >= 0; i = text.indexOf(query, i + query.length)) count++;
  let line = 1;
  for (let i = 0; i < first; i++) if (text[i] === '\n') line++;
  const before = text.slice(Math.max(0, first - 55), first).split('\n').at(-1);
  const after = text.slice(first + query.length, first + query.length + 55).split('\n')[0];
  return { count, line, before, after };
}

export function bindFolderSearch(active, tabs, checkDisk) {
  const editor = document.getElementById('external-workspace');
  const trigger = node(document.getElementById('external-tools'), 'button', 'launch');
  const memoTrigger = node(document.getElementById('desk-tools'), 'button', 'memo-launch');
  const dialog = node(document.body, 'dialog', 'search');
  const title = node(dialog, 'h2', 'heading');
  dialog.setAttribute('aria-labelledby', title.id);
  const controls = node(dialog, 'form', 'controls');
  const choose = node(controls, 'button', 'choose');
  choose.type = 'button';
  const query = node(controls, 'input', 'query');
  const replacement = node(controls, 'input', 'replacement');
  const find = node(controls, 'button', 'find');
  const largeLabel = node(dialog, 'label', 'large-label');
  const large = node(largeLabel, 'input', 'large');
  large.type = 'checkbox';
  const largeText = node(largeLabel, 'span');
  const hint = node(dialog, 'p', 'hint');
  const status = node(dialog, 'p', 'summary');
  status.setAttribute('role', 'status');
  const results = node(dialog, 'div', 'results');
  const actions = node(dialog, 'div', 'actions');
  const all = node(actions, 'button', 'all');
  const apply = node(actions, 'button', 'apply');
  const close = node(actions, 'button', 'close');
  let root;
  let controller;
  let writing = false;
  let rows = [];
  let checking = false;

  // Focus and tab changes are handled by the editor. Also notice edits by
  // background tools while the user stays in the same visible window.
  setInterval(async () => {
    if (checking || editor.hidden || document.hidden || !active() || !tabs().some(tab => tab.file.handle)) return;
    checking = true;
    try { await checkDisk(); }
    finally { checking = false; }
  }, 5000);

  function refresh() {
    const busy = Boolean(controller) || writing;
    for (const row of rows) row.open.disabled = busy;
    large.disabled = choose.disabled = query.disabled = replacement.disabled = busy;
    find.disabled = busy || !root || !query.value;
    close.disabled = writing;
    all.disabled = busy || !rows.some(row => !row.box.disabled);
    const selected = rows.filter(row => row.box.checked);
    apply.disabled = busy || !selected.length || query.value === replacement.value;
    apply.textContent = label('선택 파일 바꾸기', 'Replace in selected files') + ' (' + selected.length + ')';
    all.textContent = selected.length ? label('선택 해제', 'Clear selection') : label('전체 선택', 'Select all');
  }

  onLanguage(() => {
    memoTrigger.textContent = trigger.textContent = title.textContent = label('폴더 검색', 'Find in folder');
    choose.textContent = label('폴더 선택', 'Choose folder');
    query.placeholder = label('찾을 문구', 'Find text');
    replacement.placeholder = label('바꿀 문구 (비우면 삭제)', 'Replace with (empty deletes)');
    for (const field of [query, replacement]) {
      field.setAttribute('aria-label', field.placeholder);
      field.maxLength = 512;
    }
    find.textContent = label('미리보기', 'Preview');
    close.textContent = label('닫기', 'Close');
    largeText.textContent = label('4 MiB 초과 파일 포함', 'Include files over 4 MiB');
    hint.textContent = label(
      '하위 폴더 포함 · 대소문자 구분 · 첫 일치 줄 미리보기 · 열린 파일은 치환 제외',
      'Subfolders included · Case sensitive · First match shown · Open files excluded from replacement');
    refresh();
  });

  async function isOpen(handle) {
    for (const tab of tabs()) {
      if (tab.file.handle && await handle.isSameEntry(tab.file.handle)) return true;
    }
    return false;
  }

  function clear() {
    results.replaceChildren();
    rows = [];
    status.textContent = '';
    refresh();
  }

  function preview(path, file, sample, locked) {
    const handle = file.handle;
    const row = node(results, 'div');
    const item = node(row, 'label');
    const box = node(item, 'input');
    box.type = 'checkbox';
    box.disabled = locked;
    box.onchange = refresh;
    const body = node(item, 'span');
    node(body, 'strong').textContent = path + ' · L' + sample.line + ' × ' + sample.count;
    const code = node(body, 'code');
    code.append(sample.before);
    node(code, 'mark').textContent = query.value;
    code.append(sample.after);
    if (!locked) {
      const next = node(body, 'code');
      next.append('→ ' + sample.before);
      node(next, 'ins').textContent = replacement.value || label('〈삭제〉', '〈delete〉');
      next.append(sample.after);
    }
    const outcome = node(body, 'small');
    if (locked) outcome.textContent = label('열린 파일', 'Open file');
    const open = node(row, 'button');
    open.textContent = label('열기', 'Open');
    open.disabled = true;
    open.onclick = () => {
      dialog.close();
      document.dispatchEvent(new CustomEvent('edit-folder-file', { detail: handle }));
    };
    rows.push({ box, open, outcome, handle: file.handle, original: file.original, count: sample.count });
  }

  controls.onsubmit = async event => {
    event.preventDefault();
    if (find.disabled) return;
    controller = new AbortController();
    const { signal } = controller;
    clear();
    const pending = [{ dir: root, prefix: '' }];
    let scanned = 0, skipped = 0, total = 0;
    status.textContent = label('검색 중…', 'Searching…');
    try {
      while (pending.length) {
        const { dir, prefix } = pending.pop();
        try {
          for await (const [name, handle] of dir.entries()) {
            if (signal.aborted) return;
            if (name.startsWith('.') || name === 'node_modules') { skipped++; continue; }
            if (handle.kind === 'directory') {
              pending.push({ dir: handle, prefix: prefix + name + '/' });
              continue;
            }
            if (!supported.test(name) || name.toLowerCase() === VAULT_FILE) { skipped++; continue; }
            try {
              const file = large.checked ? await readExternalFile(standaloneHandle(handle, true))
                : await readExternalFile(handle, MAX_DOCUMENT_BYTES);
              if (signal.aborted) return;
              const sample = matches(file.text, query.value);
              if (sample) {
                const locked = await isOpen(handle);
                if (signal.aborted) return;
                preview(prefix + name, file, sample, locked);
                total += sample.count;
              }
              scanned++;
            } catch { skipped++; }
            if (signal.aborted) return;
            status.textContent = label('검색한 파일 ', 'Files searched ') + scanned;
          }
        } catch { skipped++; }
        if (signal.aborted) return;
      }
      status.textContent = label(
        scanned + '개 파일 중 ' + rows.length + '개에서 ' + total + '건 일치 · 건너뜀 ' + skipped,
        total + ' matches in ' + rows.length + ' of ' + scanned + ' files · skipped ' + skipped);
    } finally {
      if (!signal.aborted) { controller = undefined; refresh(); }
    }
  };

  apply.onclick = async () => {
    const from = query.value, to = replacement.value;
    const selected = rows.filter(row => row.box.checked);
    const count = selected.reduce((sum, row) => sum + row.count, 0);
    if (!window.confirm(label(
      selected.length + '개 파일에서 ' + count + '곳을 바꿀까요? 원본에 바로 저장되며 실행 취소할 수 없습니다.',
      'Replace ' + count + ' matches in ' + selected.length + ' files? This writes to disk and cannot be undone.'))) return;
    writing = true;
    for (const row of rows) row.box.disabled = true;
    refresh();
    let saved = 0;
    try {
      for (const { handle, original, count, outcome } of selected) {
        try {
          const limit = large.checked ? Infinity : MAX_DOCUMENT_BYTES;
          const file = await readExternalFile(handle, limit);
          if (file.original.hash !== original.hash || file.original.time !== original.time || await isOpen(handle)) {
            throw new Error(label('파일이 변경되었거나 열려 있습니다.', 'File changed or open.'));
          }
          // Bound expansion before allocating the replacement string.
          if (file.text.length + count * (to.length - from.length) > Math.min(limit, file.text.length + 32 * 1024 * 1024)) {
            throw new Error(label('결과가 너무 큽니다.', 'Result too large.'));
          }
          if (!dialog.open) return;
          await saveExternalFile(file, file.text.replaceAll(from, () => to), limit);
          outcome.textContent = label('저장됨', 'Saved');
          saved++;
        } catch (error) {
          outcome.textContent = label('건너뜀 · ', 'Skipped · ') + error.message;
        }
      }
      if (dialog.open) status.textContent = label('저장한 파일 ', 'Saved files ') + saved + ' / ' + selected.length;
    } finally {
      writing = false;
      for (const row of rows) row.box.checked = false;
      refresh();
    }
  };
  all.onclick = () => {
    const select = !rows.some(row => row.box.checked);
    for (const row of rows) row.box.checked = select && !row.box.disabled;
    refresh();
  };
  choose.onclick = async () => {
    try {
      const directory = await window.showDirectoryPicker({ id: 'folder-search', mode: 'readwrite' });
      if (!dialog.open) return;
      root = directory;
      choose.textContent = directory.name;
      clear();
      query.focus();
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = error.message;
    }
  };
  large.onchange = query.oninput = replacement.oninput = clear;
  memoTrigger.onclick = trigger.onclick = () => dialog.showModal();
  close.onclick = () => dialog.close();
  dialog.oncancel = event => { if (writing) event.preventDefault(); };
  dialog.onclose = () => {
    controller?.abort();
    controller = root = undefined;
    large.checked = false;
    query.value = replacement.value = '';
    choose.textContent = label('폴더 선택', 'Choose folder');
    clear();
  };
}
