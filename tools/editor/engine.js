import { StyleModule } from 'style-mod';
import { cpp } from '@codemirror/lang-cpp';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { java } from '@codemirror/lang-java';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { sql } from '@codemirror/lang-sql';
import { xml } from '@codemirror/lang-xml';
import { yaml } from '@codemirror/lang-yaml';

export { diff } from '@codemirror/merge';
export { EditorState, EditorSelection, StateEffect, StateField, ChangeSet, Transaction, Compartment } from '@codemirror/state';
export { history, undo, redo, isolateHistory } from '@codemirror/commands';
export {
  EditorView, lineNumbers, placeholder, keymap, gutter, GutterMarker, Decoration, ViewPlugin,
  WidgetType, drawSelection, rectangularSelection, crosshairCursor
} from '@codemirror/view';
export { defaultKeymap, historyKeymap, copyLineDown, moveLineUp, moveLineDown } from '@codemirror/commands';
export { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
export {
  syntaxHighlighting, ensureSyntaxTree, syntaxTree, indentOnInput, bracketMatching,
  foldGutter, foldKeymap, toggleFold
} from '@codemirror/language';
export { highlightTree, classHighlighter } from '@lezer/highlight';

const languages = {
  text: ['Text', () => []],
  markdown: ['Markdown', markdown],
  javascript: ['JavaScript', javascript],
  typescript: ['TypeScript', () => javascript({ typescript: true })],
  jsx: ['JSX', () => javascript({ jsx: true })],
  tsx: ['TSX', () => javascript({ typescript: true, jsx: true })],
  json: ['JSON', json],
  css: ['CSS', css],
  html: ['HTML', html],
  python: ['Python', python],
  cpp: ['C/C++', cpp],
  java: ['Java', java],
  xml: ['XML', xml],
  yaml: ['YAML', yaml],
  sql: ['SQL', sql]
};

export const languageNames = Object.freeze(Object.fromEntries(
  Object.entries(languages).map(([id, [name]]) => [id, name])
));

export function languageSupport(id) {
  return Object.hasOwn(languages, id) ? languages[id][1]() : [];
}

// MV3 forbids inline style tags. Give style-mod a stylesheet host like a
// shadow root so it uses constructed sheets for the document as well.
const sheets = new WeakMap();
const mount = StyleModule.mount;
StyleModule.mount = (root, modules, options) => {
  if (!root.head) return mount(root, modules, options);
  if (!sheets.has(root)) sheets.set(root, {
    ownerDocument: root,
    get adoptedStyleSheets() { return root.adoptedStyleSheets; },
    set adoptedStyleSheets(value) { root.adoptedStyleSheets = value; }
  });
  mount(sheets.get(root), modules, options);
};
