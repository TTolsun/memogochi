import { editorAutomation } from './editor-automation.js';
import { editorInput } from './editor-input.js';
import { editorMarkers } from './editor-markers.js';
import { editorHighlights } from './editor-highlights.js';
import {
  EditorState, EditorSelection, Compartment, history, undo, redo, isolateHistory,
  languageSupport, languageNames, EditorView, lineNumbers, syntaxHighlighting, classHighlighter,
  keymap, defaultKeymap, historyKeymap, placeholder
} from '../vendor/editor-engine.mjs';

export { languageNames };

const suffixes = new Map(Object.entries({
  md: 'markdown', markdown: 'markdown', js: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', jsx: 'jsx', tsx: 'tsx', json: 'json', css: 'css', htm: 'html', html: 'html',
  py: 'python', c: 'cpp', h: 'cpp', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', java: 'java',
  xml: 'xml', svg: 'xml', yml: 'yaml', yaml: 'yaml', sql: 'sql'
}));
const syntax = new Compartment();
const access = new Compartment();
const listener = new Compartment();
const hint = new Compartment();
const languageFor = name => suffixes.get(name.split('.').at(-1).toLowerCase()) ?? 'text';

function selection(field) {
  const { selectionStart: start, selectionEnd: end, selectionDirection } = field;
  return selectionDirection === 'backward' ? EditorSelection.single(end, start) : EditorSelection.single(start, end);
}

// Programmatic changes from the form (find, links and line commands) are
// applied as a single undoable transaction.
function difference(before, after) {
  let from = 0;
  let to = before.length;
  let end = after.length;
  while (from < to && from < end && before[from] === after[from]) from++;
  while (to > from && end > from && before[to - 1] === after[end - 1]) {
    to--;
    end--;
  }
  return { from, to, insert: after.slice(from, end) };
}

export function bindCodeEditor(field, documents = new Map(), onChange) {
  const surface = document.createElement('div');
  surface.className = 'code-surface';
  field.before(surface);
  surface.append(field);
  field.tabIndex = -1;
  field.setAttribute('aria-hidden', 'true');
  let active;
  let restoreFrame;
  const range = field.setSelectionRange.bind(field);
  const idle = () => EditorState.create({ extensions: [EditorView.editable.of(false), EditorState.readOnly.of(true)] });
  const view = new EditorView({ parent: surface, state: idle() });
  // File drops belong to the app's document-level importer. Don't also
  // let CodeMirror asynchronously paste the file into the current draft.
  surface.addEventListener('drop', event => {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  }, true);
  const keys = defaultKeymap.filter(binding =>
    !['Mod-Enter', 'Alt-ArrowUp', 'Alt-ArrowDown'].includes(binding.key));
  const writable = () => [
    EditorState.readOnly.of(field.readOnly || field.disabled),
    EditorView.editable.of(!field.readOnly && !field.disabled)
  ];
  function attributes() {
    return [
      EditorView.contentAttributes.of({
        'aria-label': field.getAttribute('aria-label') || field.labels?.[0]?.innerText || field.placeholder || '본문',
        spellcheck: String(field.spellcheck)
      }),
      field.placeholder ? placeholder(field.placeholder) : []
    ];
  }
  function language(id) {
    return [languageSupport(id), id === 'markdown' || id === 'text' ? EditorView.lineWrapping : []];
  }

  // The view owns input, composition, selection and history. Mirror its changes
  // into the existing form so draft writers and submit handlers stay synchronous.
  function mirrorSelection(state) {
    const { main, ranges } = state.selection;
    range(main.from, main.to, main.anchor > main.head ? 'backward' : 'forward');
    if (surface.dataset.cursors !== String(ranges.length)) {
      surface.dataset.cursors = ranges.length;
      field.dispatchEvent(new Event('cursorcountchange'));
    }
  }

  function update(change) {
    if (!active) return;
    active.state = change.state;
    if (change.docChanged) {
      onChange?.(change);
      active.text = change.state.doc.toString();
      surface.toggleAttribute('data-large', active.text.length >= 1024 * 1024);
      if (field.value !== active.text) field.value = active.text;
    }
    if (change.selectionSet || change.docChanged) {
      mirrorSelection(change.state);
    }
    if (change.docChanged && !fromForm) field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function show(token, name = '') {
    const detected = languageFor(name);
    active = documents.get(token);
    if (!active || active.text !== field.value) {
      const mode = active?.mode ?? 'auto';
      const id = mode === 'auto' ? detected : mode;
      active = {
        mode, detected, id, text: field.value,
        state: EditorState.create({
          doc: field.value, selection: selection(field),
          extensions: [
            history(), editorAutomation(), editorInput(), lineNumbers(), editorMarkers(), editorHighlights(),
            syntaxHighlighting(classHighlighter),
            keymap.of([...historyKeymap, ...keys]), syntax.of(language(id)),
            access.of(writable()), hint.of(attributes()), listener.of(EditorView.updateListener.of(update))
          ]
        })
      };
      documents.set(token, active);
    }
    surface.toggleAttribute('data-large', active.text.length >= 1024 * 1024);
    active.detected = detected;
    if (view.state !== active.state) {
      // Saved states can move from the compose view to the existing memo view.
      active.state = active.state.update({
        selection: active.state.selection.ranges.length > 1 ? active.state.selection : selection(field),
        effects: [
          access.reconfigure(writable()), hint.reconfigure(attributes()),
          listener.reconfigure(EditorView.updateListener.of(update))
        ]
      }).state;
      view.setState(active.state);
      if (view.state.selection.ranges.length > 1) mirrorSelection(view.state);
      else surface.dataset.cursors = 1;
    } else if (view.state.selection.ranges.length === 1) syncSelection();
    setLanguage(active.mode);
  }

  function setLanguage(mode) {
    if (!active) return;
    const id = mode === 'auto' ? active.detected : mode;
    if (active.id !== id) {
      active.id = id;
      view.dispatch({ effects: syntax.reconfigure(language(id)) });
    }
    active.mode = mode;
    surface.dataset.language = id;
  }

  new MutationObserver(() => {
    if (active) view.dispatch({ effects: [access.reconfigure(writable()), hint.reconfigure(attributes())] });
  }).observe(field, { attributes: true, attributeFilter: ['readonly', 'disabled', 'aria-label', 'placeholder'] });

  function syncSelection() {
    if (!active || field.value !== active.text) return;
    const next = selection(field);
    if (!view.state.selection.eq(next)) {
      cancelAnimationFrame(restoreFrame);
      view.dispatch({ selection: next, scrollIntoView: true });
    }
  }
  field.setSelectionRange = (...args) => {
    range(...args);
    syncSelection();
  };
  // A restored tab may already have the correct primary range before
  // focus arrives. Record the active draft even if the caret never moves.
  view.contentDOM.addEventListener('focus', () => {
    if (!active) return;
    field.dispatchEvent(new Event('selectionchange'));
  });
  field.focus = options => {
    if (field.disabled) return;
    if (view.state.selection.ranges.length > 1 && field.value === active?.text) mirrorSelection(view.state);
    view.focus();
    if (!options?.preventScroll) surface.scrollIntoView({ block: 'nearest' });
  };
  for (const key of ['scrollLeft', 'scrollTop']) {
    Object.defineProperty(field, key, {
      get: () => view.scrollDOM[key],
      set: value => { view.scrollDOM[key] = value; }
    });
  }
  // CodeMirror refines estimated line heights during the first measure
  // after setState. Reapply saved offsets once that layout has settled.
  field.scrollTo = (...args) => {
    const doc = view.state.doc;
    cancelAnimationFrame(restoreFrame);
    view.scrollDOM.scrollTo(...args);
    restoreFrame = requestAnimationFrame(() => {
      if (view.state.doc === doc) view.scrollDOM.scrollTo(...args);
    });
  };
  view.scrollDOM.addEventListener('scroll', () => field.dispatchEvent(new Event('scroll')));

  // Existing form commands and link suggestions get first refusal at shortcuts.
  for (const type of ['keydown', 'keyup', 'blur', 'click', 'pointerdown', 'compositionstart', 'compositionend']) {
    view.contentDOM.addEventListener(type, event => {
      const forwarded = type.startsWith('key') ? new KeyboardEvent(type, {
        key: event.key, code: event.code, keyCode: event.keyCode, isComposing: event.isComposing,
        ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
        cancelable: true
      }) : new Event(type);
      if (!field.dispatchEvent(forwarded)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, true);
  }
  field.addEventListener('keydown', event => {
    if (!active || event.defaultPrevented || event.isComposing || event.keyCode === 229 ||
        !(event.ctrlKey || event.metaKey) || event.altKey || field.readOnly || field.disabled) return;
    const key = event.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    event.preventDefault();
    (key === 'y' || event.shiftKey ? redo : undo)(view);
  });

  let fromForm = false;
  field.addEventListener('input', () => {
    if (!active || field.value === active.text) return;
    fromForm = true;
    try {
      view.dispatch({
        changes: difference(active.text, field.value), selection: selection(field),
        annotations: isolateHistory.of('full'), scrollIntoView: true
      });
    } finally {
      fromForm = false;
    }
  }, true);

  function clear() {
    active = undefined;
    cancelAnimationFrame(restoreFrame);
    view.setState(idle());
    delete surface.dataset.large;
    delete surface.dataset.language;
    delete surface.dataset.cursors;
  }
  return {
    show, setLanguage, clear, view,
    get doc() { return active?.state.doc; },
    get mode() { return active?.mode ?? 'auto'; },
    get language() { return languageNames[active?.id ?? 'text']; },
    get detected() { return languageNames[active?.detected ?? 'text']; },
    forget(token) {
      if (active && active === documents.get(token)) clear();
      documents.delete(token);
    },
    reset() { clear(); documents.clear(); }
  };
}
