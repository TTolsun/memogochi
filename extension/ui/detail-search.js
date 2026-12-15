import { t } from '../language.js';
import { element } from './dom.js';
import { searchText } from './archive.js';

// The archive compares NFC, case-folded strings. Keep textarea offsets in the original
// UTF-16 string even for decomposed Hangul and characters whose lowercase form expands.
export function occurrences(text, query) {
  const folded = searchText(text);
  const starts = [];
  if (query) {
    for (let i = folded.indexOf(query); i !== -1; i = folded.indexOf(query, i + query.length)) starts.push(i);
  }
  const direct = text === text.normalize('NFC') && text.length === folded.length;
  function range(index) {
    const start = starts[index];
    const end = start + query.length;
    if (direct) return [start, end];
    let offset = 0;
    let left;
    for (const part of new Intl.Segmenter('ko', {granularity: 'grapheme'}).segment(text)) {
      offset += searchText(part.segment).length;
      if (left === undefined && offset > start) left = part.index;
      if (offset >= end) return [left, part.index + part.segment.length];
    }
  }
  function nextFrom(offset) {
    const position = direct ? offset : searchText(text.slice(0, offset)).length;
    const index = starts.findIndex(start => start >= position);
    return index === -1 ? 0 : index;
  }
  return {count: starts.length, range, nextFrom};
}

function mappedSelection(saved, draft, start, end) {
  if (draft === saved) return [start, end];
  // Only map through an unchanged prefix or suffix. Ambiguous repeated text needs
  // an explicit choice in the draft, even when the old numeric offset still matches.
  const prefix = draft.startsWith(saved.slice(0, end));
  const suffix = draft.endsWith(saved.slice(start));
  const shift = draft.length - saved.length;
  if (prefix && suffix && shift) return;
  if (prefix) return [start, end];
  if (suffix) return [start + shift, end + shift];
}

function selectInEditor(input, offsets) {
  input.setSelectionRange(...offsets);
  input.focus();
}

export function bindDetailSearch({ currentMemo, originalFor, openEditor, showResults }) {
  const panel = element('match-tools');
  const finder = element('draft-find');
  let query = '';
  let memoId;
  let indexed;
  let groups = [];
  let total = 0;
  let index = 0;

  function reset() {
    query = '';
    memoId = indexed = undefined;
    groups = [];
    total = index = 0;
    panel.hidden = finder.hidden = true;
    element('match-count').textContent = element('draft-find-status').textContent = '';
    element('draft-find-query').value = '';
    CSS.highlights.delete('memo-match');
  }

  function currentHit() {
    let offset = index;
    for (const group of groups) {
      if (offset < group.count) return {...group, offsets: group.range(offset)};
      offset -= group.count;
    }
  }

  function refreshIndex(memo) {
    if (memo === indexed) return;
    indexed = memo;
    const records = [
      ...(memo.documentMissing ? [] : [{text: memo.text}]),
      ...memo.replies.map(reply => ({text: reply.text, replyId: reply.id}))
    ];
    groups = records.map(record => ({...record, ...occurrences(record.text, query)})).filter(group => group.count);
    total = groups.reduce((count, group) => count + group.count, 0);
    index = Math.max(0, Math.min(index, total - 1));
  }

  function paint(scroll = false) {
    const memo = currentMemo();
    if (!query || memo?.id !== memoId) return;
    refreshIndex(memo);
    const hit = currentHit();
    panel.hidden = !hit;
    CSS.highlights.delete('memo-match');
    if (!hit) {
      element('match-count').textContent = '';
      finder.hidden = true;
      return;
    }
    element('match-count').textContent = (hit.replyId ? t('답장 ') : t('원문 ')) + (index + 1) + '/' + total;
    element('match-next').disabled = element('match-prev').disabled = total < 2;
    const raw = originalFor(hit.replyId);
    if (!raw?.firstChild || raw.textContent !== hit.text) return;
    const range = new Range();
    range.setStart(raw.firstChild, hit.offsets[0]);
    range.setEnd(raw.firstChild, hit.offsets[1]);
    CSS.highlights.set('memo-match', new Highlight(range));
    if (scroll) {
      const top = range.getBoundingClientRect().top;
      const sheet = raw.closest('#desk-body');
      if (sheet) sheet.scrollTop += top - sheet.getBoundingClientRect().top - sheet.clientHeight / 2;
      else window.scrollBy(0, top - window.innerHeight / 2);
    }
  }

  function open(memo, value, replyId) {
    reset();
    if (!value) return;
    query = searchText(value);
    memoId = memo.id;
    refreshIndex(memo);
    if (replyId && groups.some(group => group.replyId === replyId)) {
      for (const group of groups) {
        if (group.replyId === replyId) break;
        index += group.count;
      }
    }
    showResults();
    paint(true);
  }

  function selectHit(input, replyId) {
    const hit = currentHit();
    if (!hit || hit.replyId !== replyId || currentMemo()?.id !== memoId) return;
    const saved = hit.text.replace(/\r\n?/g, '\n');
    const offsets = hit.offsets.map(offset => hit.text.slice(0, offset).replace(/\r\n?/g, '\n').length);
    const mapped = mappedSelection(saved, input.value, ...offsets);
    if (!replyId) {
      finder.hidden = input.value === saved;
      element('draft-find-query').value = query;
      element('draft-find-status').textContent = mapped ? '' : t('원문과 초안이 달라요. 초안에서 위치를 다시 찾아 주세요.');
    }
    if (mapped) selectInEditor(input, mapped);
    else input.setSelectionRange(input.selectionStart, input.selectionStart);
  }

  for (const [id, step] of [['match-prev', -1], ['match-next', 1]]) {
    element(id).addEventListener('click', () => {
      if (!total) return;
      index = (index + step + total) % total;
      showResults();
      paint(true);
    });
  }
  element('match-edit').addEventListener('click', () => {
    const hit = currentHit();
    if (hit) openEditor(hit.replyId);
  });
  function findInDraft() {
    const input = element('edit-input');
    const matches = occurrences(input.value, searchText(element('draft-find-query').value));
    const next = matches.nextFrom(input.selectionEnd);
    if (matches.count) {
      selectInEditor(input, matches.range(next));
    }
    element('draft-find-status').textContent = matches.count ? (next + 1) + '/' + matches.count : t('초안에 일치하는 문구가 없습니다.');
  }
  element('draft-find-next').addEventListener('click', findInDraft);
  element('draft-find-query').addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); findInDraft(); }
  });
  return { open, reset, paint, selectHit, get active() { return Boolean(query); } };
}
