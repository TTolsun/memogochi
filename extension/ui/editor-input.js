import {
  EditorState, EditorSelection, EditorView, Decoration, ViewPlugin, keymap, drawSelection,
  rectangularSelection, crosshairCursor, closeBrackets, closeBracketsKeymap,
  bracketMatching, indentOnInput, copyLineDown, moveLineUp, moveLineDown
} from '../vendor/editor-engine.mjs';

// Leave dragging to CodeMirror's column-aware rectangle calculation. On a
// stationary Alt-click combine the new caret with the pre-gesture selection.
const altClick = ViewPlugin.fromClass(class {
  update(change) {
    if (change.docChanged) this.start = undefined;
  }
}, {
  eventHandlers: {
    mousedown(event, view) {
      this.start = event.button === 0 && event.altKey && !event.ctrlKey && !event.metaKey
        ? { x: event.clientX, y: event.clientY, selection: view.state.selection } : undefined;
    },
    click(event, view) {
      const start = this.start;
      this.start = undefined;
      if (!start || start.x !== event.clientX || start.y !== event.clientY) return;
      const { main } = view.state.selection;
      if (!main.empty) return;
      const ranges = start.selection.ranges.filter(range => range.head !== main.head || !range.empty);
      if (ranges.length === start.selection.ranges.length || !ranges.length) ranges.push(main);
      view.dispatch({ selection: EditorSelection.create(ranges, ranges.length - 1), userEvent: 'select.pointer' });
      return true;
    }
  }
});

function splitSelection(view) {
  const { doc, selection } = view.state;
  const ranges = [];
  for (const range of selection.ranges) {
    const last = doc.lineAt(Math.max(range.from, range.to - 1)).number;
    for (let n = doc.lineAt(range.from).number; n <= last; n++) {
      const line = doc.line(n);
      ranges.push(EditorSelection.range(Math.max(line.from, range.from), Math.min(line.to, range.to)));
    }
  }
  view.dispatch({ selection: EditorSelection.create(ranges), userEvent: 'select' });
  return true;
}

// Separate caret runs so drawing a secondary edit doesn't replace the DOM
// text node in which Chromium is currently composing.
const segment = Decoration.mark({ class: 'cm-caret-run' });
const caretRuns = EditorView.decorations.compute(['selection', 'doc'], state => {
  const { ranges } = state.selection;
  const runs = [];
  for (let i = 1; i < ranges.length; i++) {
    const left = ranges[i - 1], right = ranges[i];
    if (left.to < right.from && state.doc.lineAt(left.to).to >= right.from) {
      runs.push(segment.range(left.to, right.from));
    }
  }
  return Decoration.set(runs);
});

// Chromium composes at the primary range. CodeMirror skips secondary
// ranges in the same DOM node or containing different selected text.
// Mirror the initial replacement and only the identical composing suffix
// at disjoint carets. Keep the native transaction's IME history grouping.
const multiComposition = EditorView.inputHandler.of((view, from, to, text, insert) => {
  const { state } = view;
  const { main, ranges } = state.selection;
  if (!view.compositionStarted || ranges.length < 2 || state.readOnly || to !== main.to) return false;
  let change;
  if (from === main.from) {
    change = state.replaceSelection(text);
  } else {
    if (!main.empty || from >= to) return false;
    const length = to - from;
    const suffix = state.sliceDoc(from, to);
    if (ranges.some((range, i) => !range.empty || range.head - length < (ranges[i - 1]?.head ?? 0)
        || state.sliceDoc(range.head - length, range.head) !== suffix)) return false;
    change = state.changeByRange(range => ({
      changes: { from: range.head - length, to: range.head, insert: text },
      range: EditorSelection.cursor(range.head - length + text.length)
    }));
  }
  const native = insert();
  view.dispatch({ ...change, userEvent: native.isUserEvent('input.type.compose.start')
    ? 'input.type.compose.start' : 'input.type.compose', scrollIntoView: true });
  return true;
});

// Single-range line commands retain the app's special handling of blank
// lines. Multi-range commands must never go through the single-range form.
function multiLine(key, command) {
  return { key, run(view) {
    if (view.state.selection.ranges.length === 1) return false;
    command(view);
    return true;
  } };
}

export function editorInput() {
  return [
    EditorState.allowMultipleSelections.of(true), drawSelection(),
    altClick, rectangularSelection(), crosshairCursor(),
    caretRuns, multiComposition, closeBrackets(), bracketMatching(), indentOnInput(),
    keymap.of([
      { key: 'Mod-Shift-l', run: splitSelection },
      multiLine('Mod-d', copyLineDown),
      multiLine('Alt-ArrowUp', moveLineUp),
      multiLine('Alt-ArrowDown', moveLineDown),
      ...closeBracketsKeymap
    ])
  ];
}
