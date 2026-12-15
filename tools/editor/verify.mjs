import assert from 'node:assert/strict';
import {
  EditorState, Compartment, history, undo, redo, languageNames, languageSupport,
  ensureSyntaxTree, highlightTree, classHighlighter
} from '../../extension/vendor/editor-engine.mjs';

const samples = {
  text: '메모 🌱',
  markdown: '# 메모',
  javascript: 'const a = 1;',
  typescript: 'const a: number = 1;',
  jsx: '<div>Hello</div>',
  tsx: 'const app: JSX.Element = <div />;',
  json: '{"a":true}',
  css: 'body { color: red; }',
  html: '<p>본문</p>',
  python: 'def main(): pass',
  cpp: 'int main() { return 0; }',
  java: 'class Example {}',
  xml: '<doc />',
  yaml: 'value: 42',
  sql: 'SELECT 1;'
};

assert.deepEqual(Object.keys(languageNames), Object.keys(samples));
const language = new Compartment();
let state = EditorState.create({ extensions: [language.of([]), history()] });
for (const [id, doc] of Object.entries(samples)) {
  state = state.update({
    changes: { from: 0, to: state.doc.length, insert: doc },
    effects: language.reconfigure(languageSupport(id))
  }).state;
  if (id === 'text') continue;
  const tree = ensureSyntaxTree(state, doc.length, 1000);
  assert.ok(tree, id);
  const tokens = [];
  highlightTree(tree, classHighlighter, (from, to, style) => tokens.push({ from, to, style }));
  assert.ok(tokens.some(token => token.style.includes('tok-')), id);
}

state = EditorState.create({ doc: '한글', extensions: [history()] });
state = state.update({ changes: { from: 2, insert: '🌱' } }).state;
const dispatch = transaction => { state = transaction.state; };
assert.ok(undo({ state, dispatch }));
assert.equal(state.doc.toString(), '한글');
assert.ok(redo({ state, dispatch }));
assert.equal(state.doc.toString(), '한글🌱');
console.log('PASS  offline editor syntax highlighting, language changes and history');
