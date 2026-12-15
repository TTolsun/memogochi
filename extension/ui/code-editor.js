import {
  EditorState, EditorSelection, Compartment, Transaction, history, undo, redo, isolateHistory,
  languageSupport, languageNames, ensureSyntaxTree, syntaxTree, highlightTree, classHighlighter
} from '../vendor/editor-engine.mjs';

export { languageNames };

const suffixes = new Map(Object.entries({
  md: 'markdown', markdown: 'markdown', js: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', jsx: 'jsx', tsx: 'tsx', json: 'json', css: 'css', htm: 'html', html: 'html',
  py: 'python', c: 'cpp', h: 'cpp', cpp: 'cpp', cc: 'cpp', hpp: 'cpp', java: 'java',
  xml: 'xml', svg: 'xml', yml: 'yaml', yaml: 'yaml', sql: 'sql'
}));
const syntax = new Compartment();
const languageFor = name => suffixes.get(name.split('.').at(-1).toLowerCase()) ?? 'text';

function selection(field) {
  const { selectionStart: start, selectionEnd: end, selectionDirection } = field;
  return selectionDirection === 'backward' ? EditorSelection.single(end, start) : EditorSelection.single(start, end);
}

// The input method owns composition and platform selection. Keep a minimal
// CodeMirror change so the parser and history can reuse unaffected text.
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

export function bindCodeEditor(field, documents = new Map()) {
  const surface = document.createElement('div');
  surface.className = 'code-surface';
  const paint = document.createElement('div');
  paint.className = 'code-paint';
  paint.setAttribute('aria-hidden', 'true');
  const gutter = document.createElement('div');
  gutter.className = 'code-gutter';
  gutter.setAttribute('aria-hidden', 'true');
  field.before(surface);
  surface.append(gutter, paint, field);
  let active;
  let pending;
  let frame;
  let parseTimer;
  let composing = false;
  let compositionChanged = false;
  let wrapped = false;

  function show(token, name = '') {
    active = documents.get(token);
    const detected = languageFor(name);
    if (!active || active.text !== field.value) {
      const mode = active?.mode ?? 'auto';
      const id = mode === 'auto' ? detected : mode;
      active = {
        mode, detected, id, text: field.value,
        state: EditorState.create({
          doc: field.value, selection: selection(field),
          extensions: [history(), syntax.of(languageSupport(id))]
        })
      };
      documents.set(token, active);
    }
    active.detected = detected;
    pending = undefined;
    setLanguage(active.mode);
  }

  function setLanguage(mode) {
    if (!active) return;
    const id = mode === 'auto' ? active.detected : mode;
    if (active.id !== id) {
      active.state = active.state.update({ effects: syntax.reconfigure(languageSupport(id)) }).state;
      active.id = id;
    }
    active.mode = mode;
    surface.dataset.language = id;
    // Set wrapping before a tab restores scrollLeft. A wrapped previous
    // document would otherwise clamp the new horizontal offset to zero.
    updateLayout();
    schedule();
  }

  function updateLayout() {
    const { state: { doc }, id } = active;
    wrapped = (id === 'markdown' || id === 'text') && doc.lines <= 2000 && doc.length <= 100000;
    surface.classList.toggle('wrapped', wrapped);
    surface.style.setProperty('--digits', Math.max(3, String(doc.lines).length));
  }

  function apply(transaction) {
    active.state = transaction.state;
    active.text = active.state.doc.toString();
    field.value = active.text;
    const { from, to, anchor } = active.state.selection.main;
    field.setSelectionRange(from, to, anchor === to ? 'backward' : 'forward');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  }

  function navigate(event, forward) {
    if (!active || field.readOnly || field.disabled || composing || event.isComposing) return;
    event.preventDefault();
    if (active.text !== field.value) return;
    (forward ? redo : undo)({ state: active.state, dispatch: apply });
  }

  field.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.defaultPrevented || event.keyCode === 229) return;
    const key = event.key.toLowerCase();
    if (key === 'z' || key === 'y') navigate(event, key === 'y' || event.shiftKey);
  });
  field.addEventListener('beforeinput', event => {
    if (event.inputType === 'historyUndo' || event.inputType === 'historyRedo') {
      navigate(event, event.inputType === 'historyRedo');
    } else pending = selection(field);
  });
  field.addEventListener('compositionstart', () => {
    composing = true;
    compositionChanged = false;
    surface.classList.remove('painted');
  });
  field.addEventListener('compositionend', () => {
    composing = false;
    if (active && compositionChanged) {
      active.state = active.state.update({ annotations: isolateHistory.of('after') }).state;
    }
    schedule();
  });
  field.addEventListener('input', event => {
    if (!active) return;
    const value = field.value;
    if (value !== active.text) {
      if (pending && (!composing || !compositionChanged) && pending.main.to <= active.text.length &&
          !active.state.selection.eq(pending)) {
        active.state = active.state.update({ selection: pending }).state;
      }
      let annotations = isolateHistory.of('full');
      if (composing) {
        annotations = compositionChanged ? Transaction.userEvent.of('input.type.compose')
          : [isolateHistory.of('before'), Transaction.userEvent.of('input.type.compose.start')];
        compositionChanged = true;
      } else if (pending && /^(insertText|deleteContentBackward|deleteContentForward)$/.test(event.inputType)) {
        annotations = Transaction.userEvent.of(event.inputType.startsWith('delete') ? 'delete' : 'input.type');
      }
      active.state = active.state.update({
        changes: difference(active.text, value),
        selection: selection(field),
        annotations
      }).state;
      active.text = value;
    }
    pending = undefined;
    updateLayout();
    schedule();
  });

  function schedule() {
    clearTimeout(parseTimer);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(render);
  }

  function align(start) {
    const top = start - field.scrollTop;
    gutter.style.transform = 'translateY(' + top + 'px)';
    paint.style.transform = 'translate(' + -field.scrollLeft + 'px,' + top + 'px)';
  }

  // Render only visible lines for unwrapped code. Prose wraps with the
  // textarea, so its line numbers follow the measured height of each row.
  function render() {
    if (!active || !field.clientWidth || active.text !== field.value) return;
    const { state, id } = active;
    const { doc } = state;
    const height = parseFloat(getComputedStyle(field).lineHeight);
    const first = wrapped ? 1 : Math.max(1, Math.floor(field.scrollTop / height) - 3);
    const last = wrapped ? doc.lines : Math.min(doc.lines, first + Math.ceil(field.clientHeight / height) + 8);
    if (first > last) return;
    const start = doc.line(first).from;
    const end = doc.line(last).to;
    const spans = [];
    if (id !== 'text' && end - start <= 100000) {
      const parsed = ensureSyntaxTree(state, end, 8);
      const tree = parsed ?? syntaxTree(state);
      if (!parsed) {
        // After a jump far down a file, finish parsing in bounded chunks.
        // A new edit, scroll or tab switch cancels this work.
        function resume() {
          if (active?.state !== state || !field.clientWidth) return;
          if (ensureSyntaxTree(state, end, 8)) schedule();
          else parseTimer = setTimeout(resume, 24);
        }
        parseTimer = setTimeout(resume, 24);
      }
      highlightTree(tree, classHighlighter, (from, to, cls) => spans.push({ from, to, cls }), start, end);
    }
    const rows = document.createDocumentFragment();
    const numbers = document.createDocumentFragment();
    let index = 0;
    for (let n = first; n <= last; n++) {
      const line = doc.line(n);
      const row = document.createElement('div');
      const number = document.createElement('div');
      number.textContent = n;
      let at = line.from;
      while (index < spans.length && spans[index].from < line.to) {
        const { from, to, cls } = spans[index];
        if (from > at) row.append(active.text.slice(at, from));
        if (to > at) {
          const span = document.createElement('span');
          span.className = cls;
          span.textContent = active.text.slice(Math.max(at, from), Math.min(to, line.to));
          row.append(span);
          at = Math.min(to, line.to);
        }
        if (to > line.to) break;
        index++;
      }
      if (at < line.to) row.append(active.text.slice(at, line.to));
      rows.append(row);
      numbers.append(number);
    }
    paint.style.width = field.clientWidth + 'px';
    paint.replaceChildren(rows);
    gutter.replaceChildren(numbers);
    if (wrapped) {
      const heights = Array.from(paint.children, row => row.offsetHeight);
      heights.forEach((size, i) => { gutter.children[i].style.height = size + 'px'; });
    }
    align((first - 1) * height);
    surface.classList.toggle('painted', !composing && spans.length > 0);
  }

  field.addEventListener('scroll', () => wrapped ? align(0) : schedule());
  new ResizeObserver(schedule).observe(field);

  function clear() {
    clearTimeout(parseTimer);
    cancelAnimationFrame(frame);
    active = pending = undefined;
    composing = false;
    paint.replaceChildren();
    gutter.replaceChildren();
    surface.classList.remove('painted');
    delete surface.dataset.language;
  }
  return {
    show, setLanguage, clear,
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
