import { element } from './dom.js';
import { onLanguage, t } from '../language.js';
import { EditorView } from '../vendor/editor-engine.mjs';

const rowHeight = 28;

export function bindResultDock(activate) {
  const dock = element('search-dock');
  const list = element('result-groups');
  const toggle = element('toggle-results');
  const notice = element('result-notice');
  const groups = new Set();
  let active;

  function count() {
    let total = 0;
    for (const group of groups) {
      total += group.size;
      group.count.textContent = t`${group.size}곳`;
      group.remove.setAttribute('aria-label', t('이 검색 결과 지우기'));
    }
    element('result-total').textContent = total ? total.toLocaleString() : '';
    dock.hidden = !total;
  }
  onLanguage(count);

  function clear() {
    groups.clear();
    active = undefined;
    list.replaceChildren();
    notice.textContent = '';
    count();
  }

  function jump(group, index) {
    const view = activate(group.key);
    if (!view) {
      notice.textContent = t('문서가 닫혔습니다.');
      return;
    }
    const { doc } = view.state;
    if (!doc.eq(group.latest)) {
      notice.textContent = t('문서가 변경되었습니다.');
      return;
    }
    const start = group.hits[index * 2] + group.offset;
    const end = group.hits[index * 2 + 1] + group.offset;
    const anchor = group.changes?.mapPos(start, 1) ?? start;
    const head = Math.max(anchor, group.changes?.mapPos(end, -1) ?? end);
    notice.textContent = doc.sliceString(anchor, head) === group.source.sliceString(start, end)
      ? '' : t('일치한 내용이 변경되었습니다.');
    active = { group, index };
    list.querySelector('[aria-current]')?.removeAttribute('aria-current');
    group.rows.querySelector('[data-hit="' + index + '"]')?.setAttribute('aria-current', 'true');
    view.focus();
    view.dispatch({ selection: { anchor, head }, effects: EditorView.scrollIntoView(anchor, { y: 'center' }) });
  }

  function result(group, index) {
    const from = group.hits[index * 2] + group.offset;
    const to = group.hits[index * 2 + 1] + group.offset;
    const line = group.source.lineAt(from);
    const start = Math.max(line.from, from - Math.min(40, Math.floor(list.clientWidth / 32)));
    const end = Math.min(line.to, from + 120);
    const row = document.createElement('button');
    row.type = 'button';
    row.dataset.hit = index;
    row.style.top = index * rowHeight + 'px';
    if (group === active?.group && index === active.index) row.setAttribute('aria-current', 'true');
    const number = document.createElement('span');
    number.textContent = line.number;
    const text = document.createElement('span');
    const mark = document.createElement('mark');
    mark.textContent = group.source.sliceString(from, Math.min(end, to)) || '│';
    text.append((start > line.from ? '…' : '') + group.source.sliceString(start, from), mark,
      group.source.sliceString(Math.min(to, end), end), end < line.to || to > end ? '…' : '');
    row.append(number, text);
    row.onclick = () => jump(group, index);
    return row;
  }

  // Retain every match but only mount rows near the viewport.
  function render() {
    if (dock.hidden || list.hidden) return;
    const bounds = list.getBoundingClientRect();
    for (const group of groups) {
      if (!group.box.open) continue;
      const top = group.rows.getBoundingClientRect().top;
      const first = Math.max(0, Math.floor((bounds.top - top) / rowHeight) - 4);
      const last = Math.min(group.size, Math.ceil((bounds.bottom - top) / rowHeight) + 4);
      if (group.first === first && group.last === last) continue;
      group.first = first;
      group.last = last;
      for (const row of Array.from(group.rows.children)) {
        const index = Number(row.dataset.hit);
        if (index < first || index >= last) row.remove();
      }
      let next = group.rows.firstElementChild;
      for (let i = first; i < last; i++) {
        if (next && Number(next.dataset.hit) === i) next = next.nextElementSibling;
        else group.rows.insertBefore(result(group, i), next);
      }
    }
  }

  function expand(open) {
    list.hidden = !open;
    toggle.setAttribute('aria-expanded', String(open));
    render();
  }

  function add(key, label, source, query, hits, offset) {
    const box = document.createElement('details');
    const summary = document.createElement('summary');
    const name = document.createElement('strong');
    name.textContent = query;
    const file = document.createElement('span');
    file.textContent = label;
    const countLabel = document.createElement('span');
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    summary.append(name, file, countLabel, remove);
    const rows = document.createElement('div');
    const group = { key, source, latest: source, hits, offset, size: hits.length / 2, box, rows, count: countLabel, remove };
    rows.style.height = group.size * rowHeight + 'px';
    box.append(summary, rows);
    box.open = true;
    box.ontoggle = render;
    remove.onclick = event => {
      event.preventDefault();
      groups.delete(group);
      if (active?.group === group) active = undefined;
      box.remove();
      notice.textContent = '';
      count();
      render();
    };
    groups.add(group);
    list.prepend(box);
    notice.textContent = '';
    count();
    expand(true);
    list.scrollTop = 0;
    render();
  }

  toggle.onclick = () => expand(list.hidden);
  document.addEventListener('keydown', event => {
    if (event.key !== 'F7' || dock.hidden || event.defaultPrevented || event.isComposing ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || document.querySelector('dialog[open]')) return;
    event.preventDefault();
    expand(true);
    (list.querySelector('details[open] [aria-current]') ?? list.querySelector('details[open] [data-hit]') ?? toggle).focus();
  });
  list.addEventListener('keydown', event => {
    const row = event.target.closest('[data-hit]');
    if (!row || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? row.nextElementSibling : row.previousElementSibling;
    next?.focus();
  });
  element('clear-results').onclick = clear;
  list.addEventListener('scroll', render);
  new ResizeObserver(render).observe(list);
  return {
    add, clear,
    rename(before, after) {
      for (const group of groups) if (group.key === before) group.key = after;
    },
    change(update) {
      for (const group of groups) {
        if (group.latest !== update.startState.doc) continue;
        group.latest = update.state.doc;
        group.changes = group.changes?.composeDesc(update.changes.desc) ?? update.changes.desc;
      }
    }
  };
}
