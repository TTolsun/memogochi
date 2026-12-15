import { patternFor, ranges, substitute } from './editor-search.js';

self.onmessage = ({ data }) => {
  try {
    const pattern = patternFor(data);
    if (data.tabs) {
      const rows = [];
      for (const [tab, text] of data.tabs.entries()) {
        let line = 1;
        let cursor = 0;
        for (const match of text.matchAll(pattern)) {
          if (rows.length === 300) return postMessage({ rows, truncated: true });
          const from = match.index;
          while (cursor < from) if (text[cursor++] === '\n') line++;
          rows.push({ tab, line, from, to: from + match[0].length });
        }
      }
      postMessage({ rows });
    } else if (data.replacement !== undefined) postMessage(substitute(pattern, data.text, data));
    else postMessage({ hits: ranges(pattern, data.text) });
  } catch (error) {
    postMessage({ error: error instanceof SyntaxError ? 'syntax' : 'limit' });
  }
};
