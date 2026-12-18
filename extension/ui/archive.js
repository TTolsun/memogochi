import { t } from '../language.js';
import { createTime, element, memoExcerpt } from './dom.js';
import { namedAfterText } from '../documents.js';
import { titledByFileName } from '../memo-title.js';

const graphemes = new Intl.Segmenter('ko', { granularity: 'grapheme' });

export function searchText(text) {
  return text.normalize('NFC').toLocaleLowerCase('ko-KR');
}

export function newestMemos(memos) {
  return [...memos].reverse().sort((a, b) => b.createdOn.localeCompare(a.createdOn));
}

function showMatchingText(container, value, query, snippet = false) {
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
  let start = 0;
  let end = normalized.length;
  if (snippet) {
    const left = segments.containing(Math.max(0, matchStart - 32)).index;
    const right = segments.containing(matchEnd + 48)?.index ?? end;
    const before = normalized.slice(left, matchStart);
    const after = normalized.slice(matchEnd, right);
    start = left + Math.max(before.lastIndexOf('\n'), before.lastIndexOf('\r')) + 1;
    const newline = after.search(/[\r\n]/);
    end = newline < 0 ? right : matchEnd + newline;
  }
  const match = document.createElement('mark');
  match.textContent = normalized.slice(matchStart, matchEnd);
  container.append((start && !/[\r\n]/.test(normalized[start - 1]) ? '…' : '') + normalized.slice(start, matchStart), match,
    normalized.slice(matchEnd, end) + (end < normalized.length && !/[\r\n]/.test(normalized[end]) ? '…' : ''));
}

const PAGE_SIZE = 100;
let visibleLimit = PAGE_SIZE;

function searchControl() {
  const section = element('memo-search');
  return section.open ? element('archive-search') : section.querySelector('summary');
}

const archiveToggle = element('archive-toggle');
const includePaths = element('archive-include-paths');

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
  includePaths.checked = false;
  setArchiveOpen(true);
  const more = element('archive-more');
  more.onclick = null;
  more.hidden = true;
}

export function renderArchive(memos, selectedId, openDetail, pins) {
  const list = element('archive-list');
  const focusedId = list.contains(document.activeElement) ? document.activeElement.dataset.memoId : undefined;
  const scrollTop = list.scrollTop;
  const query = searchText(element('archive-search').value.trim());
  const words = query.match(/"[^"]+"|\S+/g)?.map(word => word.replace(/^"(.+)"$/, '$1')) ?? [];
  const searchPaths = includePaths.checked;
  element('archive-title').textContent = query ? t('검색 결과') : t('최근 메모');
  list.classList.toggle('search-results', Boolean(query));
  list.replaceChildren();
  const more = element('archive-more');
  more.hidden = true;
  more.onclick = null;
  let focusTarget;
  let resultCount = 0;
  for (const memo of memos) {
    const path = memo.documentPath;
    const body = query && !memo.documentMissing ? searchText(memo.text) : '';
    const file = searchPaths && query && path ? searchText(path) : '';
    const has = word => body.includes(word) || file.includes(word)
      || memo.replies.some(reply => searchText(reply.text).includes(word));
    if (query && !words.every(has)) continue;
    // Prefer a literal phrase if present. For a multi-word result jump to a real hit.
    const hit = query && (has(query) ? query : words.find(word => body.includes(word)
      || memo.replies.some(reply => searchText(reply.text).includes(word))) || words[0]);
    const matchedText = query && body.includes(hit);
    const matchedReply = query && !matchedText ? memo.replies.findLast(reply => searchText(reply.text).includes(hit)) : undefined;
    const matchedPath = query && file.includes(hit);
    resultCount++;
    if (resultCount > visibleLimit) {
      if (!query) break;
      continue;
    }
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'archive-entry';
    row.dataset.memoId = memo.id;
    if (matchedText || matchedReply) row.dataset.hit = hit;
    if (pins?.has(memo.id)) row.dataset.pinned = '';
    if (path) row.dataset.path = path;
    row.setAttribute('aria-controls', 'detail-dialog');
    row.setAttribute('aria-expanded', String(memo.id === selectedId));
    // While searching, a path shows only when the path search matched it. Otherwise a file name the
    // app made from the memo's first line only repeats the title, so it is left out. A hidden path
    // stays available as the row's tooltip, and the detail view always names the file.
    // A diagram titled by its file name already shows that name as its title.
    const showPath = path && (query ? matchedPath : !namedAfterText(memo) && !titledByFileName(memo));
    if (path && !showPath) row.title = path;
    if (memo.id === selectedId) row.setAttribute('aria-current', 'true');
    const text = document.createElement('span');
    text.className = 'archive-text';
    const excerpt = memoExcerpt(memo, 180);
    const title = query || pins ? excerpt.trim().split(/[\r\n]/, 1)[0] : excerpt;
    showMatchingText(text, memo.documentMissing ? t('파일 연결 끊김') : title || t('빈 문서'), hit);
    const meta = document.createElement('span');
    meta.className = 'archive-meta';
    meta.append(createTime(memo.createdOn));
    if (memo.replies.length) meta.append(t` · 답장 ${memo.replies.length}개`);
    row.append(text);
    if (showPath) {
      const location = document.createElement('span');
      location.className = 'archive-path';
      showMatchingText(location, path, hit);
      if (matchedPath && !matchedText && !matchedReply) {
        const label = document.createElement('span');
        label.className = 'snippet-source';
        label.textContent = t('파일 경로만 일치');
        location.prepend(label, ' ');
      }
      row.append(location);
    }
    row.append(meta);
    const showBody = matchedText && (!searchText(title).includes(hit) || title.length > 48);
    if (showBody || matchedReply) {
      const snippet = document.createElement('span');
      snippet.className = 'archive-snippet';
      const source = document.createElement('span');
      source.className = 'snippet-source';
      source.textContent = matchedText ? t('원문 ') : t('답장 ');
      const matchText = document.createElement('span');
      showMatchingText(matchText, matchedText ? memo.text : matchedReply.text, hit, true);
      snippet.append(source, matchText);
      row.append(snippet);
    }
    row.addEventListener('click', () => openDetail(memo.id, matchedReply?.id, row));
    list.append(row);
    if (memo.id === focusedId) focusTarget = row;
  }
  const count = query ? resultCount : memos.length;
  const badge = element('memo-count');
  if (badge.textContent !== String(count)) badge.textContent = count;
  if (count > visibleLimit) {
    more.hidden = false;
    more.onclick = () => {
      const previous = visibleLimit;
      visibleLimit += PAGE_SIZE;
      renderArchive(memos, selectedId, openDetail, pins);
      list.children[previous]?.focus();
    };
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
function resetSearchPage() {
  visibleLimit = PAGE_SIZE;
  element('archive-list').scrollTop = 0;
}
element('archive-search').addEventListener('input', resetSearchPage);
includePaths.addEventListener('change', resetSearchPage);
const searchSection = element('memo-search');
searchSection.querySelector('summary').addEventListener('click', event => {
  if (searchSection.open) return;
  event.preventDefault();
  searchSection.open = true;
  element('archive-search').focus();
});
searchSection.addEventListener('toggle', () => {
  const search = element('archive-search');
  if (searchSection.open) return;
  includePaths.checked = false;
  if (search.value) {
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
