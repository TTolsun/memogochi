import { t, language, onLanguage } from '../language.js';
import { markdownTitle } from './markdown.js';

export const element = (id) => document.getElementById(id);

export let longDate;
onLanguage(() => { longDate = new Intl.DateTimeFormat(language, { dateStyle: 'full', timeZone: 'UTC' }); });
let shortDate;
onLanguage(() => { shortDate = new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }); });
export const formatDate = (date, formatter = shortDate) => formatter.format(new Date(date + 'T00:00:00Z'));

export function createTime(date) {
  const time = document.createElement('time');
  time.dateTime = date;
  time.textContent = formatDate(date);
  return time;
}

export function memoExcerpt(memo, limit) {
  if (memo.documentMissing) return t('파일 연결 끊김 · ') + memo.documentPath;
  const text = markdownTitle(memo) || memo.text;
  const characters = Array.from(text.slice(0, 2 * limit + 2));
  return characters.length > limit ? characters.slice(0, limit).join('') + '…' : text;
}

export function editorField(node = document.activeElement) {
  return node?.closest?.('.code-surface')?.querySelector('textarea') ?? node;
}
