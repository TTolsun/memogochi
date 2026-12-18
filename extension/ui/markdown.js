import MarkdownIt from '../vendor/markdown-it-15.0.3.mjs';
import { diagramBlock } from '../documents.js';

export const markdown = MarkdownIt({ html: false });

export const wikiPattern = /\[\[([^\[\]|\r\n]+)(?:\|([^\[\]|\r\n]+))?\]\]/g;
const wikiAtCursor = new RegExp(wikiPattern.source, 'y');

markdown.inline.ruler.before('link', 'memo_link', (state, silent) => {
  if (!state.env.memoLinks || state.linkLevel || !state.src.startsWith('[[', state.pos)) return false;
  wikiAtCursor.lastIndex = state.pos;
  const match = wikiAtCursor.exec(state.src);
  if (!match || wikiAtCursor.lastIndex > state.posMax || !match[1].trim()) return false;
  if (!silent) {
    const token = state.push('memo_link', '', 0);
    token.content = match[0];
    token.meta = { target: match[1].trim(), label: (match[2] ?? match[1]).trim() };
  }
  state.pos += match[0].length;
  return true;
});

// Use the same renderer as explicit Mermaid/PlantUML fences. Markdown-it
// consumes code examples first, so literal code and the saved source stay intact.
markdown.block.ruler.after('fence', 'diagram', (state, line, limit, silent) => {
  if (state.level || state.sCount[line] >= 4) return false;
  const block = diagramBlock(line, limit, i => state.src.slice(state.bMarks[i], state.eMarks[i]));
  if (!block) return false;
  if (silent) return true;
  const token = state.push('fence', 'code', 0);
  token.info = block.format;
  token.map = [line, block.end];
  token.content = state.getLines(line, block.end, state.blkIndent, false);
  state.line = block.end;
  return true;
}, { alt: ['paragraph'] });

// Run after standard ATX headings and only at Markdown block boundaries.
markdown.block.ruler.after('heading', 'compact_heading', (state, line, endLine, silent) => {
  if (state.sCount[line] - state.blkIndent >= 4) return false;
  const start = state.bMarks[line] + state.tShift[line];
  if (state.src[start] !== '#') return false;
  const source = state.src.slice(start, state.eMarks[line]);
  const match = /^(#{1,6})(?=[^#\s])/.exec(source);
  if (!match) return false;
  if (silent) return true;

  const marker = match[1];
  const tag = 'h' + marker.length;
  const open = state.push('heading_open', tag, 1);
  open.markup = marker;
  open.map = [line, line + 1];
  const inline = state.push('inline', '', 0);
  inline.content = source.slice(marker.length).replace(/[ \t]+#+[ \t]*$/, '').trim();
  inline.map = open.map;
  inline.children = [];
  state.push('heading_close', tag, -1).markup = marker;
  state.line = line + 1;
  return true;
}, { alt: ['paragraph', 'reference', 'blockquote'] });

// Task list items (`- [ ] 할 일`, `- [x] 한 일`) show a read-only checkbox in place of the
// marker. The checkbox is a token of its own, so the preview builds it with DOM APIs like
// every other token and `html: false` stays untouched.
const taskMarker = /^\[([ xX])\](?:[ \t]+|$)/;
markdown.core.ruler.after('inline', 'task_list', state => {
  const tokens = state.tokens;
  for (let i = 2; i < tokens.length; i++) {
    const inline = tokens[i];
    if (inline.type !== 'inline' || tokens[i - 1].type !== 'paragraph_open' || tokens[i - 2].type !== 'list_item_open') continue;
    const first = inline.children?.[0];
    const match = first?.type === 'text' && taskMarker.exec(first.content);
    if (!match) continue;
    first.content = first.content.slice(match[0].length);
    const box = new state.Token('task_checkbox', 'input', 0);
    box.meta = { checked: match[1] !== ' ' };
    inline.children.unshift(box);
    tokens[i - 2].meta = { ...tokens[i - 2].meta, task: true };
  }
});
