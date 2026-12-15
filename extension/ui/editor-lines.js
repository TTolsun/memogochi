import { editorField } from './dom.js';
import { MAX_DOCUMENT_BYTES } from '../documents.js';

// Moving a block ending in a blank line to EOF clips its selected final
// newline. Only the immediately continued selection should carry that line.
const clipped = new WeakMap();

function trackClippedSelection(input) {
  const { selectionStart, selectionEnd } = input;
  const controller = new AbortController();
  const options = { signal: controller.signal };
  function clear() {
    controller.abort();
    clipped.delete(input);
  }
  clipped.set(input, { selectionStart, selectionEnd, clear });
  for (const type of ['blur', 'input', 'pointerdown']) input.addEventListener(type, clear, options);
  input.addEventListener('selectionchange', () => {
    if (input.selectionStart !== selectionStart || input.selectionEnd !== selectionEnd) clear();
  }, options);
}

function lineStart(text, at) {
  return at ? text.lastIndexOf('\n', at - 1) + 1 : 0;
}

function lineEnd(text, at) {
  const end = text.indexOf('\n', at);
  return end < 0 ? text.length : end;
}

export function handleLineCommand(event, input) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229 || event.shiftKey ||
      input.readOnly || input.disabled || input !== editorField()) return false;
  const duplicate = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'd';
  const move = event.altKey && !event.ctrlKey && !event.metaKey && ['ArrowUp', 'ArrowDown'].includes(event.key);
  if (!duplicate && !move) return false;
  event.preventDefault();

  const { value, selectionStart: start, selectionEnd: end, selectionDirection } = input;
  const first = lineStart(value, start);
  // A manual selection ending at column one excludes that line, even at EOF.
  const previous = clipped.get(input);
  const throughBlank = move && previous?.selectionStart === start && previous.selectionEnd === end
    && end === value.length && value.endsWith('\n');
  const last = lineEnd(value, end > start && !throughBlank ? end - 1 : end);
  const block = value.slice(first, last);
  let from, to, replacement, shift;
  if (duplicate) {
    from = to = last;
    replacement = '\n' + block;
    shift = replacement.length;
    if (input.maxLength >= 0 && value.length + shift > input.maxLength) return true;
    const encoder = new TextEncoder();
    if (encoder.encode(value).length + encoder.encode(replacement).length > MAX_DOCUMENT_BYTES) return true;
  } else if (event.key === 'ArrowUp') {
    if (!first) return true;
    from = lineStart(value, first - 1);
    to = last;
    replacement = block + '\n' + value.slice(from, first - 1);
    shift = from - first;
  } else {
    if (last === value.length) return true;
    from = first;
    to = lineEnd(value, last + 1);
    replacement = value.slice(last + 1, to) + '\n' + block;
    shift = to - last;
  }
  // Apply the complete block in one undoable edit.
  previous?.clear();
  input.setSelectionRange(from, to);
  let applied;
  if (input.closest('.code-surface')) {
    input.setRangeText(replacement, from, to, 'end');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    applied = true;
  } else applied = document.execCommand('insertText', false, replacement);
  if (!applied) shift = 0;
  const after = end + shift + (applied && throughBlank ? 1 : 0);
  input.setSelectionRange(start + shift, after, selectionDirection);
  if (move && after > value.length && block.endsWith('\n')) trackClippedSelection(input);
  return true;
}
