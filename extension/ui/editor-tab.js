import { t } from '../language.js';

export function editorTab(name, current, activate, closeTab) {
  const box = document.createElement('div');
  box.className = 'memo-tab';
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = name;
  button.title = name;
  if (current) button.setAttribute('aria-current', 'page');
  button.addEventListener('click', activate);
  const close = document.createElement('button');
  close.type = 'button';
  close.textContent = '×';
  close.setAttribute('aria-label', t`${name} 탭 닫기`);
  close.addEventListener('click', closeTab);
  box.append(button, close);
  // Middle click closes a tab, as in most tabbed editors; stop the autoscroll cursor.
  box.addEventListener('mousedown', event => { if (event.button === 1) event.preventDefault(); });
  box.addEventListener('auxclick', event => {
    if (event.button !== 1) return;
    event.preventDefault();
    closeTab();
  });
  return box;
}
