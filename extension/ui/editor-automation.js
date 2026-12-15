import { EditorSelection, ViewPlugin, isolateHistory } from '../vendor/editor-engine.mjs';
import { language, onLanguage } from '../language.js';
import { MAX_DOCUMENT_BYTES } from '../documents.js';

const commands = {
  ascend: ['줄 오름차순 정렬', 'Sort lines ascending'],
  descend: ['줄 내림차순 정렬', 'Sort lines descending'],
  unique: ['중복 줄 제거', 'Remove duplicate lines'],
  trim: ['줄 끝 공백 제거', 'Trim trailing spaces'],
  record: ['매크로 녹화 시작', 'Record macro'],
  stop: ['매크로 녹화 중지', 'Stop recording'],
  play: ['매크로 재생', 'Play macro'],
  clear: ['매크로 지우기', 'Clear macro']
};
const label = (ko, en) => language === 'ko' ? ko : en;
const menus = new WeakMap();

function lineEdit(state, command) {
  const { doc, selection: { main } } = state;
  const from = main.empty ? 0 : doc.lineAt(main.from).from;
  const end = main.empty ? doc.length : main.to;
  // A selection through column one excludes that last row. Keep a terminal
  // newline outside the sorted range so it isn't moved to the beginning.
  const to = doc.lineAt(Math.max(0, end - 1)).to;
  const text = state.sliceDoc(from, to);
  let lines = text.split('\n');
  if (command === 'trim') lines = lines.map(line => {
    let i = line.length;
    while (i && (line[i - 1] === ' ' || line[i - 1] === '\t')) i--;
    return line.slice(0, i);
  });
  else if (command === 'unique') lines = [...new Set(lines)];
  else {
    const collator = new Intl.Collator(language, { numeric: true });
    const direction = command === 'ascend' ? 1 : -1;
    lines.sort((a, b) => collator.compare(a, b) * direction);
  }
  const insert = lines.join('\n');
  if (text === insert) return {};
  const cursor = doc.lineAt(main.head);
  const n = Math.min(cursor.number, lines.length);
  let pos = Math.min(main.head - cursor.from, lines[n - 1].length);
  if (main.empty) {
    for (let i = 0; i < n - 1; i++) pos += lines[i].length + 1;
    pos = main.head === doc.length ? insert.length + end - to : Math.min(pos, insert.length);
    if (/[\uDC00-\uDFFF]/.test(insert[pos])) pos--;
  }
  return {
    changes: { from, to, insert },
    selection: main.empty ? EditorSelection.single(pos) : EditorSelection.single(from, from + insert.length + end - to)
  };
}

// Store relative changes, never keyboard events, file handles or clipboard
// access. A replacement targets the new selection even if its length differs.
function capture(tr) {
  const before = tr.startState.selection.main;
  const after = tr.newSelection.main;
  const changes = [];
  tr.changes.iterChanges((from, to, _a, _b, inserted) => {
    changes.push({ start: from - before.from, end: to - before.to, insert: inserted.toString() });
  });
  const base = tr.changes.mapPos(before.from, -1);
  return { changes, anchor: after.anchor - base, head: after.head - base };
}

function boundary(doc, pos) {
  return pos >= 0 && pos <= doc.length && !/[\uDC00-\uDFFF]/.test(doc.sliceString(pos, pos + 1));
}

// Simulate on immutable states. A failed step leaves the original document
// untouched, and dispatching the composition once gives one undo boundary.
function replay(state, steps, external) {
  let changes = state.changes([]);
  for (const step of steps) {
    let spec;
    if (typeof step === 'string') spec = lineEdit(state, step);
    else {
      const main = state.selection.main;
      const edits = step.changes.map(edit => ({
        from: main.from + edit.start, to: main.to + edit.end, insert: edit.insert
      }));
      if (edits.some(({ from, to }, i) => from > to || (i && from < edits[i - 1].to)
          || !boundary(state.doc, from) || !boundary(state.doc, to))) return;
      const patch = state.changes(edits);
      const base = patch.mapPos(main.from, -1);
      const doc = patch.apply(state.doc);
      if (!boundary(doc, base + step.anchor) || !boundary(doc, base + step.head)) return;
      spec = { changes: patch, selection: EditorSelection.single(base + step.anchor, base + step.head) };
    }
    const tr = state.update({ ...spec, filter: false });
    changes = changes.compose(tr.changes);
    state = tr.state;
  }
  if (!external && new TextEncoder().encode(state.doc.toString()).length > MAX_DOCUMENT_BYTES) return;
  return { changes, selection: state.selection };
}

function menuFor(toolbar) {
  if (menus.has(toolbar)) return menus.get(toolbar);
  const select = document.createElement('select');
  select.className = 'editor-automation';
  toolbar.append(select);
  const menu = {
    active: null,
    editors: new Set(),
    render() {
      const editor = menu.active;
      select.hidden = !editor;
      if (!editor) return;
      const { recording, steps } = editor;
      const title = recording ? label('● 녹화 중', '● REC') : label('편집', 'Edit');
      select.dataset.recording = String(recording);
      select.title = label('선택한 줄 또는 문서 전체 · 매크로는 탭 전환 시 초기화',
        'Selected lines or entire document · Switching tabs clears the macro');
      select.setAttribute('aria-label', label('편집 자동화', 'Edit automation'));
      select.replaceChildren(new Option(title, ''));
      select.options[0].disabled = true;
      for (const [id, labels] of Object.entries(commands)) {
        if (id === (recording ? 'record' : 'stop')) continue;
        const option = new Option(label(...labels), id);
        if (id === 'play' || id === 'clear') option.disabled = recording || !steps.length;
        select.add(option);
      }
      select.value = '';
    }
  };
  select.addEventListener('change', () => {
    const command = select.value;
    select.value = '';
    if (command) menu.active?.run(command);
  });
  onLanguage(menu.render);
  menus.set(toolbar, menu);
  return menu;
}

const automation = ViewPlugin.fromClass(class {
  constructor(view) {
    this.view = view;
    this.steps = [];
    this.recording = false;
    this.size = 0;
    const toolbar = document.getElementById(view.dom.closest('#external-workspace') ? 'external-tools' : 'desk-tools');
    this.menu = menuFor(toolbar);
    this.menu.editors.add(this);
    if (!this.menu.active || view.hasFocus) this.activate();
  }

  activate() {
    this.menu.active = this;
    this.menu.render();
  }

  destroy() {
    const { menu } = this;
    menu.editors.delete(this);
    if (menu.active === this) {
      menu.active = menu.editors.values().next().value;
      menu.render();
    }
  }

  append(step) {
    if (typeof step !== 'string') {
      for (const edit of step.changes) this.size += edit.insert.length;
    }
    if (step && this.steps.length < 500 && this.size <= MAX_DOCUMENT_BYTES) {
      this.steps.push(step);
      return true;
    }
    this.steps = [];
    this.recording = false;
    this.menu.render();
    queueMicrotask(() => alert(label('다중 선택, 실행 취소 또는 녹화 한도 초과로 녹화를 취소했습니다.',
      'Recording cancelled on multiple selections, undo/redo or reaching the recording limit.')));
    return false;
  }

  update(update) {
    if (update.focusChanged && this.view.hasFocus && this.menu.active !== this) this.activate();
    if (!this.recording || this.running) return;
    for (const tr of update.transactions) {
      if (!tr.docChanged && (!tr.selection || tr.selection.eq(tr.startState.selection))) continue;
      const valid = tr.newSelection.ranges.length === 1 && !tr.isUserEvent('undo') && !tr.isUserEvent('redo');
      if (!this.append(valid ? capture(tr) : '')) return;
    }
  }

  run(command) {
    const { view } = this;
    const { state } = view;
    if (state.readOnly || !view.dom.getClientRects().length) return;
    if (command === 'stop') this.recording = false;
    else if (command === 'clear') this.steps = [];
    else if (state.selection.ranges.length !== 1) {
      alert(label('커서나 선택 영역을 하나만 남겨 주세요.', 'Use one cursor or selection.'));
    } else if (command === 'record') {
      this.steps = [];
      this.size = 0;
      this.recording = true;
    } else {
      const spec = command === 'play' ? replay(state, this.steps, view.dom.closest('#external-workspace')) : lineEdit(state, command);
      if (!spec) alert(label('현재 위치나 문서 크기로는 매크로를 실행할 수 없습니다.',
        'Cannot replay at this position or document size.'));
      else {
        if (this.recording) this.append(command);
        this.running = true;
        try {
          view.dispatch({ ...spec, annotations: isolateHistory.of('full'), scrollIntoView: true });
        } finally {
          this.running = false;
        }
      }
    }
    this.menu.render();
    view.focus();
  }
});

export function editorAutomation() {
  return automation;
}
