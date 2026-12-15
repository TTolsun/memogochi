import {
  EditorView, GutterMarker, StateEffect, StateField, foldGutter, foldKeymap, gutter, keymap, toggleFold
} from '../vendor/editor-engine.mjs';
import { language } from '../language.js';

const toggle = StateEffect.define();
const clear = StateEffect.define();

function mapMarks(marks, tr) {
  // Replace All can arrive as a single edit spanning several marked rows.
  // Keep their relative line numbers within the replacement, dropping only
  // fully deleted rows. A pure insertion shifts the old line to the right.
  const starts = [...marks].sort((a, b) => a - b);
  const mapped = new Set();
  let i = 0;
  let delta = 0;
  function unchanged(until) {
    while (starts[i] < until) mapped.add(tr.newDoc.lineAt(starts[i++] + delta).from);
  }
  tr.changes.iterChangedRanges((from, to, next, end) => {
    unchanged(from);
    if (starts[i] < to) {
      const first = tr.startState.doc.lineAt(from).number;
      const replacement = tr.newDoc.lineAt(next).number;
      const last = tr.newDoc.lineAt(end).number;
      while (starts[i] < to) {
        const line = tr.startState.doc.lineAt(starts[i++]);
        const target = replacement + line.number - first;
        if (target < last) mapped.add(tr.newDoc.line(target).from);
        else if (line.to >= to) mapped.add(tr.newDoc.line(last).from);
      }
    }
    delta = end - to;
  });
  unchanged(Infinity);
  return mapped;
}

// Store line starts in the document's state. Moving a tab to another view
// keeps its markers, while releasing the document releases them too.
const bookmarks = StateField.define({
  create: () => new Set(),
  update(marks, tr) {
    if (tr.docChanged && marks.size) marks = mapMarks(marks, tr);
    for (const effect of tr.effects) {
      if (effect.is(clear)) marks = new Set();
      if (effect.is(toggle)) {
        marks = new Set(marks);
        if (!marks.delete(effect.value)) marks.add(effect.value);
      }
    }
    return marks;
  }
});

function currentLine(view) {
  return view.state.doc.lineAt(view.state.selection.main.head).from;
}

function toggleMark(view, pos = currentLine(view)) {
  view.dispatch({ effects: toggle.of(pos) });
  return true;
}

function jump(view, direction) {
  const current = currentLine(view);
  const ordered = [...view.state.field(bookmarks)].sort((a, b) => direction * (a - b));
  if (ordered.length) {
    const anchor = ordered.find(pos => direction * (pos - current) > 0) ?? ordered[0];
    view.dispatch({ selection: { anchor }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
  }
  return true;
}

class Bookmark extends GutterMarker {
  constructor(marked) {
    super();
    this.marked = marked;
  }

  toDOM() {
    const span = document.createElement('span');
    span.className = this.marked ? 'cm-bookmark' : 'cm-bookmark-empty';
    span.textContent = this.marked ? '◆' : '◇';
    span.title = language === 'ko'
      ? '줄 북마크 (Ctrl+F2) · 다음 F2 · 이전 Shift+F2 · 모두 지우기 Ctrl+Shift+F2'
      : 'Bookmark (Ctrl+F2) · Next F2 · Previous Shift+F2 · Clear all Ctrl+Shift+F2';
    return span;
  }
}

const filled = new Bookmark(true);
const empty = new Bookmark(false);
const rail = gutter({
  class: 'cm-bookmarks',
  lineMarker: (view, line) => view.state.field(bookmarks).has(line.from) ? filled : empty,
  lineMarkerChange: change => change.startState.field(bookmarks) !== change.state.field(bookmarks),
  domEventHandlers: {
    click(view, line) {
      view.focus();
      return toggleMark(view, line.from);
    }
  }
});

export function editorMarkers() {
  return [
    bookmarks, rail,
    foldGutter({
      markerDOM(open) {
        const span = document.createElement('span');
        span.textContent = open ? '⌄' : '›';
        const label = language === 'ko' ? (open ? '접기' : '펼치기') : (open ? 'Fold' : 'Unfold');
        span.title = label + ' (Ctrl+Alt+F)';
        return span;
      }
    }),
    keymap.of([
      ...foldKeymap,
      { key: 'Ctrl-Alt-f', run: toggleFold, preventDefault: true },
      { key: 'Mod-F2', run: toggleMark },
      { key: 'F2', run: view => jump(view, 1) },
      { key: 'Shift-F2', run: view => jump(view, -1) },
      { key: 'Mod-Shift-F2', run(view) {
        view.dispatch({ effects: clear.of(null) });
        return true;
      } }
    ])
  ];
}
