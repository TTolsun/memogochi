// One rule for what a memo is called: the list, memo links and new file names all ask here,
// so a title shown in one place is the title used in the others.
//
// This module, documents.js and ui/markdown.js import one another. None of them calls into the
// others while loading, so the cycle is safe; keep top-level code here free of such calls.
import { t } from './language.js';
import { detectFormat, memoFormat } from './documents.js';
import { markdown } from './ui/markdown.js';

const diagramFormats = new Set(['mermaid', 'plantuml']);
// Diagram titles: Mermaid `title X` / `pie title X` / front matter `title: X`, PlantUML `title X`.
const titleDirective = /^\s*(?:pie\s+(?:showData\s+)?)?title\s*:?[ \t]+(\S.*?)\s*$/i;
// Names the app gives diagram files when they have no title; they say nothing about the content.
const genericDiagramNames = new Set(['다이어그램', 'Diagram']);

function firstLine(text) {
  return text.trimStart().split(/\r?\n/, 1)[0];
}

// A Markdown memo whose whole text is a bare Mermaid or PlantUML block is shown as a diagram.
// Only text that can start such a block is checked, so ordinary memos skip the line scan.
function diagramKind(memo) {
  const format = memoFormat(memo);
  if (diagramFormats.has(format)) return format;
  if (format !== 'markdown' || !/^\s*(?:%%|@start|[a-z])/i.test(memo.text.slice(0, 64))) return;
  const detected = detectFormat(memo.text);
  if (diagramFormats.has(detected)) return detected;
}

export function diagramTitle(text) {
  const lines = text.split(/\r?\n/, 100);
  for (const line of lines) {
    const match = titleDirective.exec(line);
    if (match) return match[1].replace(/^(["'])(.*)\1$/, '$2').trim() || undefined;
  }
}

// Plain text of inline Markdown: link and emphasis markup go, code and link labels stay.
function inlineText(tokens) {
  let text = '';
  for (const token of tokens) {
    if (token.type === 'text' || token.type === 'code_inline') text += token.content;
    else if (token.type === 'image') text += inlineText(token.children ?? []);
    else if (token.type === 'softbreak' || token.type === 'hardbreak') text += ' ';
  }
  return text;
}

// The first line of a Markdown memo without its block markup, read by the same parser that
// renders the memo: `# 장보기`, `#장보기`, `- 우유`, `> 인용`, `1. 첫째`, `- [ ] 계란`.
// A line with no inline text (a rule, a fence) is kept as it is.
export function markdownLineTitle(line) {
  const tokens = markdown.parse(line, {});
  const inline = tokens.find(token => token.type === 'inline');
  if (!inline) return line.trim();
  let text = inlineText(inline.children ?? []).trim();
  if (tokens.some(token => token.type === 'list_item_open')) text = text.replace(/^\[[ xX]\][ \t]+/, '');
  return text;
}

function headingTitle(text) {
  if (!/^ {0,3}#/.test(text)) return;
  const line = text.split(/\r?\n/, 1)[0];
  const tokens = markdown.parse(line, {});
  if (tokens[0]?.type === 'heading_open') return inlineText(tokens[1].children ?? []).trim() || undefined;
}

function basename(path) {
  return path?.split('/').pop().replace(/\.[^.]+$/, '');
}

// The title shown in place of the memo text, or undefined when the text itself should show:
// a Markdown heading on the first line, or a diagram's title, file name or kind.
export function memoTitle(memo) {
  if (diagramKind(memo)) {
    const name = basename(memo.documentPath);
    const generic = name && genericDiagramNames.has(name.replace(/-[0-9a-f]{8}$/, ''));
    return diagramTitle(memo.text) || (!generic && name) || t('다이어그램');
  }
  if (memoFormat(memo) === 'markdown') return headingTitle(memo.text);
}

// True when the title already is the file's name at the folder's top level, so the list need not
// show the path under it again.
export function titledByFileName(memo) {
  const path = memo.documentPath;
  return Boolean(path) && !path.includes('/') && memoTitle(memo) === basename(path);
}

// A one-line name that always has text, for memo links.
export function memoName(memo) {
  const title = memoTitle(memo);
  if (title) return title;
  const line = firstLine(memo.text);
  return (memoFormat(memo) === 'markdown' ? markdownLineTitle(line) : line.trim())
    || basename(memo.documentPath) || t('빈 문서');
}

function fileSafe(title) {
  return Array.from(title.replace(/[<>:"/\\|?*.\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim())
    .slice(0, 48).join('').trim();
}

// The part of a new memo's file name taken from its text.
export function documentStem(text, format = 'markdown') {
  const memo = { text, documentFormat: format };
  let title;
  if (diagramKind(memo)) title = diagramTitle(text) || t('다이어그램');
  else title = format === 'markdown' ? markdownLineTitle(firstLine(text)) : firstLine(text);
  return fileSafe(title) || t('메모');
}

// The stem earlier versions gave new files: the raw first line, or a fixed word for diagrams.
// Kept only so files they named are still recognised as named after the memo.
export function legacyDocumentStem(text, format = 'markdown') {
  const title = format === 'plantuml' || format === 'mermaid' ? t('다이어그램') : firstLine(text);
  return fileSafe(title) || t('메모');
}
