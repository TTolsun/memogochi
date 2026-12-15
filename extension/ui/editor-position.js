import { t } from '../language.js';
import { element } from './dom.js';

// Keep a sparse index so cursor moves only scan a small group of lines.
const STRIDE = 128;

function characters(text) {
  let count = text.length;
  const pairs = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
  while (pairs.test(text)) count--;
  return count;
}

export function bindEditorPosition() {
  const button = element('cursor-position');
  const dialog = element('line-dialog');
  const number = element('line-number');
  let field;
  let starts = [];
  let line = 1;
  let total = 1;

  function refresh() {
    if (!field) return;
    const { value, selectionStart, selectionEnd, selectionDirection } = field;
    const caret = selectionDirection === 'backward' ? selectionStart : selectionEnd;
    const group = starts.findLastIndex(offset => offset <= caret);
    line = group * STRIDE + 1;
    let start = starts[group];
    while (start < caret) {
      const next = value.indexOf('\n', start);
      if (next < 0 || next >= caret) break;
      start = next + 1;
      line++;
    }
    const column = characters(value.slice(start, caret)) + 1;
    const selected = characters(value.slice(selectionStart, selectionEnd));
    button.textContent = t`${line.toLocaleString()}행 ${column.toLocaleString()}열`
      + (selected ? t` · ${selected.toLocaleString()}자 선택` : '');
  }

  function update(input, text) {
    if (field !== input) {
      reset();
      field = input;
      field?.addEventListener('selectionchange', refresh);
    }
    starts = [0];
    total = 1;
    for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) {
      if (total % STRIDE === 0) starts.push(i + 1);
      total++;
    }
    element('text-stats').textContent = t`${characters(text).toLocaleString()}자 · ${total.toLocaleString()}줄`;
    button.hidden = !field;
    refresh();
  }

  function reset() {
    field?.removeEventListener('selectionchange', refresh);
    field = null;
    starts = [];
    button.hidden = true;
    button.textContent = '';
    dialog.close();
    number.value = '';
    number.removeAttribute('max');
    element('line-range').textContent = '';
  }

  function open() {
    if (!field || dialog.open) return;
    refresh();
    number.max = total;
    number.value = line;
    element('line-range').textContent = '(1–' + total.toLocaleString() + ')';
    dialog.showModal();
    number.select();
  }

  button.addEventListener('click', open);
  element('line-cancel').addEventListener('click', () => dialog.close());
  number.form.addEventListener('submit', event => {
    event.preventDefault();
    const target = number.valueAsNumber - 1;
    const group = Math.floor(target / STRIDE);
    let offset = starts[group];
    const text = field.value;
    for (let i = group * STRIDE; i < target; i++) offset = text.indexOf('\n', offset) + 1;
    dialog.close();
    field.focus();
    field.setSelectionRange(offset, offset);
  });

  return { update, open, reset };
}
