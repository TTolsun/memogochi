// The UI runs literal matches locally. User regexes only run in a disposable worker.
export function patternFor({ query, regex, whole, exact }) {
  const word = '[\\p{L}\\p{M}\\p{N}\\p{Pc}]';
  const body = regex ? query : RegExp.escape(query);
  const source = whole ? '(?<!' + word + ')(?:' + body + ')(?!' + word + ')' : body;
  return new RegExp(source, exact ? 'gmu' : 'gimu');
}

export function ranges(pattern, text, limit = 100000) {
  const hits = [];
  for (const match of text.matchAll(pattern)) {
    if (hits.length >= limit * 2) throw new RangeError();
    hits.push(match.index, match.index + match[0].length);
  }
  return hits;
}

// Expand only captures and common escapes. Exclude prefix/suffix tokens that
// can duplicate a multi-megabyte file once for each replacement.
function expand(template, match, remaining) {
  return template.replace(/\\[\\ntr]|\$(?:[$&]|\d{1,2}|<[^>]+>)/g, token => {
    const key = token.slice(1);
    let value;
    if (token[0] === '\\') value = { n: '\n', t: '\t', r: '\r', '\\': '\\' }[key];
    else if (key === '$') value = '$';
    else if (key === '&') value = match[0];
    else if (key.startsWith('<') && match.groups) value = match.groups[key.slice(1, -1)] ?? '';
    else if (+key > 0 && +key < match.length) value = match[+key] ?? '';
    else value = token;
    remaining -= value.length;
    if (remaining < 0) throw new RangeError();
    return value;
  }).replace(/\r\n?/g, '\n');
}

export function substitute(pattern, text, { regex, replacement, at, budget }) {
  const chunks = [];
  let cursor = 0;
  let next;
  for (const match of text.matchAll(pattern)) {
    if (at !== undefined && match.index !== at) continue;
    const value = regex ? expand(replacement, match, budget) : replacement;
    budget -= match.index - cursor + value.length;
    if (budget < 0) throw new RangeError();
    chunks.push(text.slice(cursor, match.index), value);
    cursor = match.index + match[0].length;
    next = match.index + value.length;
    if (at !== undefined) break;
  }
  if (budget < text.length - cursor) throw new RangeError();
  chunks.push(text.slice(cursor));
  return { text: chunks.join(''), next };
}
