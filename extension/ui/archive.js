import { t } from '../language.js';
import { createTime, element, memoExcerpt } from './dom.js';

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });

export function searchText(text) {
  return text.normalize('NFC').toLocaleLowerCase('ko-KR');
}

export function newestMemos(memos) {
  return [...memos].reverse().sort((a, b) => b.createdOn.localeCompare(a.createdOn));
}

function showMatchingText(container, value, query) {
  const normalized = value.normalize('NFC');
  const folded = query && searchText(normalized);
  const hit = query ? folded.indexOf(query) : -1;
  if (hit === -1) {
    container.textContent = value;
    return;
  }
  const segments = graphemes.segment(normalized);
  let matchStart = hit;
  let matchEnd = hit + query.length;
  // Lowercasing can expand a character, shifting offsets in the searchable text.
  if (folded.length !== normalized.length) {
    let offset = 0;
    for (const { index, segment } of segments) {
      const next = offset + searchText(segment).length;
      if (offset <= hit && hit < next) matchStart = index;
      if (next >= hit + query.length) {
        matchEnd = index + segment.length;
        break;
      }
      offset = next;
    }
  }
  matchStart = segments.containing(matchStart).index;
  const last = segments.containing(matchEnd - 1);
  matchEnd = last.index + last.segment.length;
  const short = normalized.length <= 64;
  const start = short ? 0 : segments.containing(Math.max(0, matchStart - 5)).index;
  const end = short ? normalized.length : segments.containing(matchEnd + 32)?.index ?? normalized.length;
  const match = document.createElement('mark');
  match.textContent = normalized.slice(matchStart, matchEnd);
  container.append((start ? '…' : '') + normalized.slice(start, matchStart), match,
    normalized.slice(matchEnd, end) + (end < normalized.length ? '…' : ''));
}

// Matches the names newDocumentPath() in documents.js gives new memos: "<first line>-<8 hex>.<ext>" at the top level.
function generatedName(path) {
  return /^[^/]*-[0-9a-f]{8}\.(?:md|txt|puml|mmd)$/.test(path);
}

const PAGE_SIZE = 100;
let visibleLimit = PAGE_SIZE;

function searchControl() {
  const section = element('memo-search');
  return section.open ? element('archive-search') : section.querySelector('summary');
}

const archiveToggle = element('archive-toggle');

export function setArchiveOpen(open) {
  archiveToggle.setAttribute('aria-expanded', String(open));
}

export function focusArchiveReturn(id) {
  if (archiveToggle.getClientRects().length && archiveToggle.getAttribute('aria-expanded') === 'false') {
    archiveToggle.focus();
  } else {
    const row = [...element('archive-list').children].find(item => item.dataset.memoId === id);
    (row || searchControl()).focus();
  }
}

export function resetArchive() {
  visibleLimit = PAGE_SIZE;
  setArchiveOpen(true);
  const more = element('archive-more');
  more.onclick = null;
  more.hidden = true;
}

export function renderArchive(memos, selectedId, openDetail) {
  const list = element('archive-list');
  const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.memoId : undefined;
  const scrollTop = list.scrollTop;
  const query = searchText(element('archive-search').value.trim());
  element('memo-count').textContent = memos.length;
  element('memo-count').hidden = Boolean(query);
  list.replaceChildren();
  const more = element('archive-more');
  more.hidden = true;
  more.onclick = null;
  let focusTarget;
  for (const memo of memos) {
    const matchedReply = query ? memo.replies.findLast((reply) => searchText(reply.text).includes(query)) : undefined;
    const path = memo.documentPath;
    const matchedText = query && searchText(memo.text).includes(query);
    if (query && !matchedReply && !matchedText && !searchText(path ?? '').includes(query)) continue;
    if (list.childElementCount >= visibleLimit) {
      more.hidden = false;
      more.onclick = () => {
        const previous = visibleLimit;
        visibleLimit += PAGE_SIZE;
        renderArchive(memos, selectedId, openDetail);
        list.children[previous]?.focus();
      };
      break;
    }
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'archive-entry';
    row.dataset.memoId = memo.id;
    if (path) row.dataset.path = path;
    row.setAttribute('aria-controls', 'detail-dialog');
    row.setAttribute('aria-expanded', String(memo.id === selectedId));
    if (memo.id === selectedId) row.setAttribute('aria-current', 'true');
    const text = document.createElement('span');
    text.className = 'archive-text';
    let excerpt = memoExcerpt(memo, 180);
    if (matchedText && !searchText(excerpt).includes(query)) excerpt = memo.text;
    showMatchingText(text, memo.documentMissing ? t('파일 연결 끊김') : excerpt || t('빈 문서'), query);
    const meta = document.createElement('span');
    meta.className = 'archive-meta';
    meta.append(createTime(memo.createdOn));
    if (memo.replies.length) meta.append(t` · 답장 ${memo.replies.length}개`);
    row.append(text);
    // A name the app made from the memo's first line only repeats the title, so the list
    // shows it only when it is what the search matched; the detail view still shows it.
    if (path && (!generatedName(path) || (query && !matchedText && !matchedReply))) {
      const location = document.createElement('span');
      location.className = 'archive-path';
      showMatchingText(location, path, query);
      row.append(location);
    }
    row.append(meta);
    if (matchedReply) {
      const snippet = document.createElement('span');
      snippet.className = 'archive-snippet';
      snippet.append(t('↳ 답장 '));
      const matchText = document.createElement('span');
      showMatchingText(matchText, matchedReply.text, query);
      snippet.append(matchText);
      row.append(snippet);
    }
    row.addEventListener('click', () => openDetail(memo.id, matchedReply?.id, row));
    list.append(row);
    if (memo.id === focusedId) focusTarget = row;
  }
  list.scrollTop = scrollTop;
  if (focusedId) (focusTarget || searchControl()).focus({ preventScroll: true });
  element('archive-status').textContent = list.childElementCount ? '' : query ? t('검색 결과가 없습니다.') : t('아직 남긴 메모가 없습니다.');
}

function openJournal() {
  if (location.hash !== '#journal') history.replaceState(null, '', '#journal');
  element('journal').scrollIntoView();
}
archiveToggle.addEventListener('click', () => {
  setArchiveOpen(archiveToggle.getAttribute('aria-expanded') === 'false');
});

export function isArchiveSearchShortcut(event) {
  return (event.ctrlKey || event.metaKey) && !event.isComposing && event.keyCode !== 229
    && event.key.toLowerCase() === 'k' && !document.querySelector('dialog[open]');
}

window.addEventListener('keydown', (event) => {
  if (isArchiveSearchShortcut(event)) {
    event.preventDefault();
    if (element('memo-archive').closest('[hidden]')) return;
    openJournal();
    setArchiveOpen(true);
    element('memo-search').open = true;
    element('archive-search').focus();
    element('archive-search').select();
  }
});
element('archive-search').addEventListener('input', () => {
  visibleLimit = PAGE_SIZE;
  element('archive-list').scrollTop = 0;
});
element('memo-search').addEventListener('toggle', () => {
  const search = element('archive-search');
  // Opening the search is a request to type, so the field takes focus right away.
  if (element('memo-search').open) search.focus({ preventScroll: true });
  else if (search.value) {
    search.value = '';
    search.dispatchEvent(new Event('input'));
  }
});
element('archive-search').addEventListener('keydown', (event) => {
  if (event.isComposing || event.keyCode === 229) return;
  const first = element('archive-list').firstElementChild;
  if (!first || !['ArrowDown', 'Enter'].includes(event.key)) return;
  event.preventDefault();
  if (event.key === 'Enter') first.click();
  else first.focus();
});
element('archive-list').addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    event.target.nextElementSibling?.focus();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    (event.target.previousElementSibling || searchControl()).focus();
  }
});
