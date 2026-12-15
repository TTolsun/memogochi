import { t } from '../language.js';
import { element } from './dom.js';

function characters(text) {
  let count = text.length;
  const pairs = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
  while (pairs.test(text)) count--;
  return count;
}

export function bindEditorPosition(button = element('cursor-position'), stats = element('text-stats')) {
  const dialog = element('line-dialog');
  const number = element('line-number');
  let field;
  let doc;
  let line = 1;
  let total = 1;

  function refresh() {
    if (!field || !doc) return;
    const { value, selectionStart, selectionEnd, selectionDirection } = field;
    const caret = selectionDirection === 'backward' ? selectionStart : selectionEnd;
    const row = doc.lineAt(Math.min(caret, doc.length));
    line = row.number;
    const column = characters(value.slice(row.from, caret)) + 1;
    const selected = characters(value.slice(selectionStart, selectionEnd));
    button.textContent = t`${line.toLocaleString()}행 ${column.toLocaleString()}열`
      + (selected ? t` · ${selected.toLocaleString()}자 선택` : '');
  }

  function update(input, text, documentText) {
    if (field !== input) {
      reset();
      field = input;
      field?.addEventListener('selectionchange', refresh);
    }
    doc = documentText;
    total = doc?.lines ?? (text.match(/\n/g)?.length ?? 0) + 1;
    if (stats) stats.textContent = t`${characters(text).toLocaleString()}자 · ${total.toLocaleString()}줄`;
    button.hidden = !field || !doc;
    refresh();
  }

  function reset() {
    field?.removeEventListener('selectionchange', refresh);
    field = null;
    doc = undefined;
    button.hidden = true;
    button.textContent = '';
    if (!ownsDialog) return;
    ownsDialog = false;
    dialog.close();
    number.value = '';
    number.removeAttribute('max');
    element('line-range').textContent = '';
  }

  let ownsDialog = false;
  function open() {
    if (!field || !doc || dialog.open) return;
    ownsDialog = true;
    refresh();
    number.max = total;
    number.value = line;
    element('line-range').textContent = '(1–' + total.toLocaleString() + ')';
    dialog.showModal();
    number.select();
  }

  button.addEventListener('click', open);
  dialog.addEventListener('close', () => {
    if (!ownsDialog || dialog.open) return;
    ownsDialog = false;
    number.value = '';
    number.removeAttribute('max');
    element('line-range').textContent = '';
  });
  element('line-cancel').addEventListener('click', () => { if (ownsDialog) dialog.close(); });
  number.form.addEventListener('submit', event => {
    if (!ownsDialog) return;
    event.preventDefault();
    if (!doc || number.valueAsNumber > doc.lines) return dialog.close();
    const row = doc.line(number.valueAsNumber);
    dialog.close();
    field.focus();
    field.setSelectionRange(row.from, row.from);
    // Chromium can leave a programmatically placed caret off screen.
    const surface = field.closest('.code-surface');
    const height = parseFloat(getComputedStyle(field).lineHeight);
    const top = surface.classList.contains('wrapped')
      ? surface.querySelector('.code-paint').children[row.number - 1]?.offsetTop
      : (row.number - 1) * height;
    if (top !== undefined) field.scrollTo(0, Math.max(0, top - field.clientHeight / 3));
  });

  return { update, open, reset };
}
