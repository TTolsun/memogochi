import { language, onLanguage } from '../language.js';
import { element } from './dom.js';

const groups = [
  ['문서', 'Documents', [
    ['F1', '단축키', 'Shortcuts'],
    ['Ctrl+Alt+M', '새 메모', 'New memo'],
    ['Ctrl+O', '파일 탭 열기', 'Open file in a tab'],
    ['Ctrl+S', '저장', 'Save'],
    ['Ctrl+Enter', '메모 저장', 'Save memo'],
    ['Ctrl+Shift+S', '외부 파일 다른 이름으로 저장', 'Save external file as'],
    ['Ctrl+Alt+← / →', '이전 / 다음 메모', 'Previous / next memo'],
    ['Ctrl+0', '기본 배율', 'Reset zoom']
  ]],
  ['찾기', 'Search', [
    ['Ctrl+K', '메모와 답장 검색', 'Search memos and replies'],
    ['Ctrl+F', '찾기', 'Find'],
    ['F7', '검색 결과로 이동', 'Focus search results'],
    ['Ctrl+H', '바꾸기', 'Replace'],
    ['Ctrl+G', '줄로 이동', 'Go to line'],
    ['Ctrl+F2', '줄 북마크 전환', 'Toggle bookmark'],
    ['F2', '다음 북마크', 'Next bookmark'],
    ['Shift+F2', '이전 북마크', 'Previous bookmark'],
    ['Ctrl+Shift+F2', '북마크 모두 지우기', 'Clear bookmarks']
  ]],
  ['편집', 'Editing', [
    ['Ctrl+Z', '실행 취소', 'Undo'],
    ['Ctrl+Y', '다시 실행', 'Redo'],
    ['Ctrl+Shift+Z', '다시 실행', 'Redo'],
    ['Ctrl+D', '줄 복제', 'Duplicate lines'],
    ['Alt+↑ / ↓', '줄 이동', 'Move lines'],
    ['Ctrl+[ / ]', '들여쓰기 줄이기 / 늘리기', 'Outdent / indent'],
    ['Ctrl+Alt+F', '코드 접기 / 펼치기', 'Toggle fold'],
    ['Ctrl+Alt+[ / ]', '전체 접기 / 펼치기', 'Fold / unfold all']
  ]],
  ['선택', 'Selection', [
    ['Alt+Click', '커서 추가 / 제거', 'Add / remove cursor'],
    ['Alt+Drag', '사각형 선택', 'Rectangular selection'],
    ['Ctrl+Alt+↑ / ↓', '위 / 아래에 커서 추가', 'Add cursor above / below'],
    ['Ctrl+Shift+L', '줄마다 선택 나누기', 'Split selection by line'],
    ['Esc', '주 커서만 남기기', 'Keep primary cursor']
  ]],
  ['데스크톱', 'Desktop', [
    ['Ctrl+N', '새 문서', 'New document'],
    ['Ctrl+Tab', '다음 탭', 'Next tab'],
    ['Ctrl+Shift+Tab', '이전 탭', 'Previous tab'],
    ['Ctrl+W', '탭 닫기', 'Close tab'],
    ['Ctrl+Shift+N', '새 창', 'New window'],
    ['Ctrl+Shift+T', '닫은 메모 탭 다시 열기', 'Reopen memo tab']
  ]]
];

const open = element('open-shortcuts');
const dialog = element('shortcuts-dialog');
const search = element('shortcut-query');
const list = element('shortcut-list');
const close = element('shortcut-close');
const normalize = value => value.toLowerCase().replace(/[+\s]/g, '');

function render() {
  const ko = language === 'ko';
  const query = normalize(search.value);
  list.replaceChildren();
  for (const [title, english, rows] of groups) {
    const section = document.createElement('section');
    const heading = document.createElement('h3');
    heading.textContent = ko ? title : english;
    section.append(heading);
    for (const [keys, label, translation] of rows) {
      const shortcut = ko ? keys.replace('Click', '클릭').replace('Drag', '드래그') : keys;
      const alternate = keys.replace(/[^+]+ \/ /, '');
      if (![keys, alternate, shortcut, title, english, label, translation]
        .some(value => normalize(value).includes(query))) continue;
      const row = document.createElement('div');
      const key = document.createElement('kbd');
      key.textContent = shortcut;
      row.append(ko ? label : translation, key);
      section.append(row);
    }
    if (section.childElementCount > 1) list.append(section);
  }
  if (!list.children.length) list.textContent = ko ? '검색 결과 없음' : 'No matches';
  list.scrollTop = 0;
}

function show() {
  search.value = '';
  render();
  dialog.showModal();
  search.focus();
}

onLanguage(() => {
  const ko = language === 'ko';
  element('shortcut-title').textContent = open.firstElementChild.textContent = ko ? '단축키' : 'Keyboard shortcuts';
  close.setAttribute('aria-label', ko ? '닫기' : 'Close');
  search.placeholder = ko ? '기능 또는 키 검색' : 'Search actions or keys';
  search.setAttribute('aria-label', search.placeholder);
});
open.addEventListener('click', show);
close.addEventListener('click', () => dialog.close());
search.addEventListener('input', render);
window.addEventListener('keydown', event => {
  if (event.key === 'Escape' && dialog.open && !event.isComposing) {
    event.preventDefault();
    event.stopPropagation();
    dialog.close();
    return;
  }
  if (event.key !== 'F1' || event.isComposing || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
  event.preventDefault();
  event.stopPropagation();
  if (event.repeat) return;
  if (dialog.open) dialog.close();
  else show();
}, true);
