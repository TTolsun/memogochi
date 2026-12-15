import { language, t, onLanguage } from './language.js';
import { MAX_VAULT_BYTES } from './crypto.js';
import { scanFiles } from './folder.js';
import { readDocumentHandle, rememberDocumentHandles } from './last-folder.js';
import { localDate } from './store.js';

export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const MAX_PREFIX_BYTES = 32 * 1024 * 1024;
const INVENTORY_TTL = 2000;
const documentFormats = new Map([
  ['md', 'markdown'], ['markdown', 'markdown'], ['txt', 'text'], ['puml', 'plantuml'], ['plantuml', 'plantuml'],
  ['mmd', 'mermaid'], ['mermaid', 'mermaid']
]);
const encoder = new TextEncoder();
const inventories = new WeakMap();
// Bumped on every invalidation, so a scan that started before it cannot cache a stale view.
const inventoryEpochs = new WeakMap();

export class DocumentConflictError extends Error {
  constructor(message = t('파일이 다른 곳에서 바뀌었습니다. 현재 내용을 확인한 뒤 다시 저장해 주세요.')) {
    super(message);
  }
}

export class DocumentWriteError extends Error {}

export function documentFormat(path) {
  return documentFormats.get(path.match(/\.([^.\/]+)$/)?.[1].toLowerCase());
}

export const extensions = { markdown: 'md', text: 'txt', plantuml: 'puml', mermaid: 'mmd' };
const mermaidHeader = new RegExp('^(?:(?:graph|flowchart)\\s+(?:TB|TD|BT|RL|LR)\\s*;?|pie(?:\\s+(?:showData|title\\s.+))?|'
  + '(?:sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|journey|gantt|quadrantChart|requirementDiagram'
  + '|gitGraph|mindmap|timeline|kanban|C4(?:Context|Container|Component|Dynamic|Deployment)'
  + '|(?:sankey|xychart|block|packet|architecture)-beta)\\s*)$');

// At the margin a word can be either a node or prose. Prefer prose for
// ambiguous lines. Indentation and explicit fences retain free-form labels.
function continuesMermaid(header, line) {
  if (/^(?:%%|end\s*;?$|title\s|accTitle\s*:|accDescr\s*[:{]|direction\s|style\s|classDef\s|class\s|[}\]])/.test(line)) return true;
  if (/^(?:graph|flowchart)\s/.test(header)) {
    return /^(?:subgraph\s|linkStyle\s|click\s|[A-Z]\d*;?$|[\w.-]+;$)/.test(line)
      || /^[\p{L}\p{N}_.-]+\s*(?:[\[({>]|@\{|:::)/u.test(line)
      || /\S\s*(?:--|==|-\.-|~~~|~~>)/.test(line);
  }
  if (header === 'sequenceDiagram') {
    return /^(?:(?:create |destroy )?(?:participant|actor)|box|activate|deactivate|note|loop|alt|else|opt|par|and|critical|option|break|rect|autonumber|links?|properties)\b/i.test(line)
      || /^[^:-]*-[^:]*:/.test(line);
  }
  if (/^(?:classDiagram|stateDiagram|erDiagram)/.test(header)) {
    return /^(?:state|note|namespace|hide|scale|callback|click)\b|^end note$|--|\.\.|[:{}()]|^[+#~-]/i.test(line);
  }
  if (header === 'gitGraph') return /^(?:commit|branch|checkout|switch|merge|cherry-pick|reset)\b/.test(line);
  return /^(?:section|dateFormat|axisFormat|tickInterval|excludes|includes|todayMarker|weekday|weekend|columns|[xy]-axis|bar|line|group|service|junction)\s|[:(){},]|--/.test(line);
}

// File naming, preview and link indexing must agree on where a diagram ends.
// The caller supplies lines so the Markdown block rule never splits the entire
// document again for every paragraph.
export function diagramBlock(start, limit, lineAt) {
  const header = lineAt(start).trim();
  const plant = /^@start([a-z]+)\b/i.exec(header);
  if (plant) {
    const end = '@end' + plant[1].toLowerCase();
    for (let i = start + 1; i < limit; i++) {
      const line = lineAt(i).trim();
      if (line.toLowerCase() === end) return { format: 'plantuml', end: i + 1 };
      if (/^(?:@start[a-z]+\b|\x60{3,}|~{3,})/i.test(line)) break;
    }
    return;
  }
  if (!mermaidHeader.test(header)) return;

  // Mermaid has no closing marker. A new line alone can resume Markdown.
  const indent = lineAt(start).search(/\S/);
  let end = start + 1;
  let body = false;
  for (let i = end; i < limit; i++) {
    const raw = lineAt(i);
    const line = raw.trim();
    if (!line) continue;
    if (/^(?:@start[a-z]+\b|\x60{3,}|~{3,}|#{1,6}\s|-{3,}$)/i.test(line) || mermaidHeader.test(line)) break;
    if ((body || i > end) && raw.search(/\S/) <= indent && !continuesMermaid(header, line)) break;
    if (!line.startsWith('%%')) body = true;
    end = i + 1;
  }
  if (body) return { format: 'mermaid', end };
}

export function detectFormat(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(line => !/^\s*(?:%%|$)/.test(line));
  if (start < 0) return 'markdown';
  const block = diagramBlock(start, lines.length, i => lines[i]);
  if (!block) return 'markdown';
  for (let i = block.end; i < lines.length; i++) {
    if (lines[i].trim()) return 'markdown';
  }
  return block.format;
}

export function checkMemoSize(text) {
  if (encoder.encode(text).length > MAX_DOCUMENT_BYTES) throw new DocumentWriteError(t('새로 쓰거나 수정하는 메모는 4 MiB까지 저장할 수 있습니다.'));
}

export function memoFormat(memo) {
  return memo.documentFormat ?? (memo.documentPath ? documentFormat(memo.documentPath) : 'markdown');
}

export async function digest(bytes) {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
}

export const encodingLabels = { 'utf-8': 'UTF-8', 'utf-16le': 'UTF-16 LE', 'utf-16be': 'UTF-16 BE', 'euc-kr': 'CP949(ANSI)' };

// Older Korean Windows tools save text as CP949 ("ANSI"). Strict UTF-8 comes first because
// ASCII and real UTF-8 rarely decode as valid CP949 pairs by accident, while the reverse is common.
// CP949 Hangul pairs use lead bytes 0xB0-0xC8 and trail bytes 0xA1-0xFE. Only a pair with lead
// 0xC2-0xC8 and trail 0xA1-0xBF is also valid UTF-8, so Korean CP949 text passes strict UTF-8
// only when every syllable falls in that narrow block, which in practice means a few characters.
// Decoders are created per call: a streamed preview leaves state, such as a dangling surrogate, behind.
export function decodeText(bytes, { stream = false } = {}) {
  const bom = bytes[0] === 239 && bytes[1] === 187 && bytes[2] === 191;
  if (bytes[0] === 255 && bytes[1] === 254) {
    return { text: new TextDecoder('utf-16le', { fatal: true }).decode(bytes, { stream }), encoding: 'utf-16le', bom };
  }
  if (bytes[0] === 254 && bytes[1] === 255) {
    return { text: new TextDecoder('utf-16be', { fatal: true }).decode(bytes, { stream }), encoding: 'utf-16be', bom };
  }
  try {
    return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream }), encoding: 'utf-8', bom };
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
  }
  return { text: new TextDecoder('euc-kr', { fatal: true }).decode(bytes, { stream }), encoding: 'euc-kr', bom: false };
}

// Browsers decode CP949 but only encode UTF-8, so build the reverse table from the decoder once.
let cp949Table;
function cp949() {
  if (cp949Table) return cp949Table;
  const table = new Map();
  const legacy = new TextDecoder('euc-kr');
  const pair = new Uint8Array(2);
  for (let lead = 0x81; lead <= 0xfe; lead++) {
    for (let trail = 0x41; trail <= 0xfe; trail++) {
      pair[0] = lead;
      pair[1] = trail;
      const char = legacy.decode(pair);
      if (char.length === 1 && char !== '�' && !table.has(char)) table.set(char, lead << 8 | trail);
    }
  }
  return cp949Table = table;
}

export function encodeCp949(text) {
  const table = cp949();
  const bytes = [];
  for (const char of text) {
    const code = char.codePointAt(0);
    if (code < 0x80) {
      bytes.push(code);
      continue;
    }
    const pair = table.get(char);
    if (pair === undefined) {
      throw new DocumentWriteError(t('이 파일은 CP949(ANSI) 인코딩이라 「') + char + t('」 문자를 저장할 수 없습니다. ')
        + t('그 문자를 빼거나, 메모장에서 파일을 UTF-8로 다시 저장한 뒤 수정해 주세요.'));
    }
    bytes.push(pair >> 8, pair & 255);
  }
  return Uint8Array.from(bytes);
}

// Returns the decoded file, or { reason } when the file is not a readable text document.
export async function examine(handle, cached, limit = MAX_DOCUMENT_BYTES) {
  const file = await handle.getFile();
  if (file.size > limit) return { reason: 'size' };
  if (cached?.bytes.length === file.size && cached.time === file.lastModified) return { ...cached, handle };
  const bytes = new Uint8Array(await file.arrayBuffer());
  return examineBytes(bytes, { handle, time: Math.max(0, file.lastModified) });
}

async function examineBytes(bytes, extra) {
  let decoded;
  try { decoded = decodeText(bytes); }
  catch (error) {
    if (error instanceof TypeError) return { reason: 'encoding' };
    throw error;
  }
  if (decoded.text.includes('\0')) return { reason: 'binary' };
  return { ...extra, ...decoded, bytes, hash: await digest(bytes) };
}

async function inspect(handle, cached, limit) {
  const file = await examine(handle, cached, limit);
  if (file.reason === 'encoding') throw new TypeError('The document encoding is not supported.');
  return file.reason ? null : file;
}

export let unreadableReasons;
onLanguage(() => {
  unreadableReasons = {
    size: t('4 MiB보다 커서 읽지 않았습니다.'),
    binary: t('텍스트가 아닌 내용(널 문자)이 들어 있습니다.'),
    encoding: t('UTF-8, UTF-16, CP949(ANSI) 중 어느 인코딩으로도 읽을 수 없습니다.'),
    access: t('파일을 읽을 권한이 없거나 다른 프로그램이 사용 중입니다.'),
    linked: t('이미 연결한 파일입니다.'),
    folder: t('폴더를 열 수 없어서 그 안의 문서를 읽지 못했습니다.'),
    duplicate: t('같은 내용의 파일이 이미 저장 폴더에 있습니다.'),
    format: t('.md, .txt, .puml, .mmd 파일만 불러올 수 있습니다.'),
    write: t('저장 폴더에 파일을 쓰지 못했습니다.')
  };
});

// The documents that the last folder scan could not read, so the UI can say why they are missing.
export function unreadableDocuments(directory) {
  return directory ? inventories.get(directory)?.unreadable ?? [] : [];
}

// Resolve against the active folder, never the displayed filename. FileSet.resolve
// compares handles and returns the unique key assigned to a linked file.
export async function memoIdForHandle(directory, memos, handle, refreshMemos) {
  if (!directory?.resolve || handle?.kind !== 'file' || !documentFormat(handle.name)) return;
  const parts = await directory.resolve(handle).catch(() => null);
  if (!parts?.length) return;
  const path = parts.join('/');
  // The file tree can discover a new document before the memo index does.
  if (refreshMemos && !memos.some(item => item.documentPath === path)) memos = await refreshMemos();
  const memo = memos.find(item => item.documentPath === path);
  if (memo) return memo.documentMissing ? undefined : memo.id;
  // A native picker can return the same path with different casing. Confirm
  // identity using the scanned handle so case-sensitive volumes stay distinct.
  if (!handle.nativePath) return;
  const files = inventories.get(directory)?.files;
  const folded = path.toLowerCase();
  for (const item of memos) {
    if (item.documentMissing || item.documentPath?.toLowerCase() !== folded) continue;
    const file = files?.get(item.documentPath);
    if (file && await file.handle.isSameEntry(handle)) return item.id;
  }
}

export async function documentChanged(directory, memo) {
  if (!directory || !memo.documentPath) return false;
  const components = memo.documentPath.split('/');
  if (components.some(part => !part || part === '.' || part === '..' || part.includes('\\'))) return !memo.documentMissing;
  const name = components.pop();
  try {
    let parent = directory;
    for (const part of components) parent = await parent.getDirectoryHandle(part);
    const file = await inspect(await parent.getFileHandle(name), undefined, MAX_VAULT_BYTES + 3);
    if (!file) return !memo.documentMissing;
    if (memo.documentMissing) return true;
    return memo.documentHash ? file.hash !== memo.documentHash : file.text !== memo.text;
  } catch (error) {
    if (error instanceof TypeError || ['NotFoundError', 'NotReadableError', 'TypeMismatchError'].includes(error.name)) {
      return !memo.documentMissing;
    }
    throw error;
  }
}

function descriptor(file, provisional) {
  return { path: file.path, hash: file.hash, size: file.text.length ? file.bytes.length : 0, ...(provisional && { provisional }) };
}

function referenced(payload, id) {
  return payload.state.props.some(entry => entry.memoId === id)
    || payload.state.shop?.guestMemoId === id || payload.state.shop?.displayMemoId === id
    || payload.undo?.memos?.some(entry => entry.id === id) || payload.undo?.daily?.some(entry =>
      entry.before?.memoId === id || entry.after?.memoId === id);
}

function byHash(entries, getHash) {
  const groups = new Map();
  for (const entry of entries) {
    const hash = getHash(entry);
    if (!groups.has(hash)) groups.set(hash, []);
    groups.get(hash).push(entry);
  }
  return groups;
}

function annotate(memo, binding, file, payload) {
  memo.documentPath = binding.path;
  memo.documentMissing = !file;
  memo.documentRelinkable = Boolean(file && binding.provisional && !memo.replies.length && !referenced(payload, memo.id));
  memo.documentFormat = documentFormat(binding.path);
  memo.documentHash = file?.hash;
  memo.documentTitled = Boolean(binding.titled);
  memo.text = file?.text ?? '';
}

export function clearDocumentFields(memo) {
  delete memo.documentPath;
  delete memo.documentMissing;
  delete memo.documentRelinkable;
  delete memo.documentHash;
  delete memo.documentTitled;
}

async function inventoryFor(directory, force, revision, bindings) {
  const current = inventories.get(directory);
  if (!force && current && current.revision === revision && Date.now() - current.time < INVENTORY_TTL) return current;
  const epoch = inventoryEpochs.get(directory) ?? 0;
  const byPath = new Map(Object.values(bindings).map(binding => [binding.path, binding]));
  const inventory = await scanFiles(directory, new AbortController().signal);
  const eligible = inventory.files.filter(file => documentFormat(file.path));
  const files = new Map();
  const unreadable = inventory.skipped.map(path => ({ path, reason: 'folder' }));
  // Bound concurrent native file reads, including on large folder trees.
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, eligible.length) }, async () => {
    while (next < eligible.length) {
      const { handle, path } = eligible[next++];
      try {
        const cached = current?.files.get(path);
        const binding = byPath.get(path);
        const limit = binding?.size > MAX_DOCUMENT_BYTES ? MAX_VAULT_BYTES + 3 : MAX_DOCUMENT_BYTES;
        const file = await examine(handle, force || (binding && cached?.hash !== binding.hash) ? undefined : cached, limit);
        if (file.reason) unreadable.push({ path, reason: file.reason });
        else files.set(path, { ...file, path });
      } catch (error) {
        if (!(error instanceof TypeError) && !['NotFoundError', 'NotReadableError', 'NotAllowedError'].includes(error.name)) throw error;
        // A file that vanished during the scan is simply gone; report only files that still exist.
        if (error.name !== 'NotFoundError') unreadable.push({ path, reason: 'access' });
      }
    }
  }));
  const collator = new Intl.Collator('ko', { numeric: true });
  unreadable.sort((a, b) => collator.compare(a.path, b.path));
  const result = { files, eligible, unreadable, time: Date.now(), revision };
  if ((inventoryEpochs.get(directory) ?? 0) === epoch) inventories.set(directory, result);
  return result;
}

export function invalidateDocumentInventory(directory, path) {
  inventoryEpochs.set(directory, (inventoryEpochs.get(directory) ?? 0) + 1);
  const current = inventories.get(directory);
  if (path && current) {
    current.time = 0;
    current.files.delete(path);
  } else inventories.delete(directory);
}

export function rememberDocumentRevision(directory, revision) {
  const inventory = inventories.get(directory);
  if (inventory) inventory.revision = revision;
}

async function matchExtensions(entries, linked, free, assign) {
  const pending = entries.filter(([id, binding]) => !linked.has(id) && !binding.removed && binding.size > 0);
  const sizes = new Set(pending.map(([, binding]) => binding.size));
  const old = byHash(pending, ([, binding]) => binding.hash);
  const newPaths = new Map();
  const oldIds = new Map();
  let work = 0;
  for (const file of free.values()) {
    for (const size of sizes) {
      if (size >= file.bytes.length) continue;
      work += size;
      if (work > MAX_PREFIX_BYTES) return;
      const candidates = old.get(await digest(file.bytes.subarray(0, size))) ?? [];
      for (const [id] of candidates) {
        if (!newPaths.has(id)) newPaths.set(id, []);
        newPaths.get(id).push(file);
        oldIds.set(file.path, (oldIds.get(file.path) || 0) + 1);
      }
    }
  }
  for (const [id, files] of newPaths) {
    if (files.length === 1 && oldIds.get(files[0].path) === 1) assign(id, files[0]);
  }
}

export async function openDocuments(directory, payload, force = true, revision) {
  const original = payload.documents;
  const bindings = Object.assign(Object.create(null), original);
  const { files, eligible } = await inventoryFor(directory, force, revision, bindings);

  const linked = new Map();
  const free = new Map(files);
  const handles = [];
  function assign(id, file) {
    linked.set(id, file);
    free.delete(file.path);
    if (bindings[id]?.path !== file.path) handles.push([id, file.handle]);
  }
  const entries = Object.entries(bindings);
  for (const [id, binding] of entries) {
    const file = free.get(binding.path);
    if (file) assign(id, file);
  }
  for (const [id] of entries) {
    if (linked.has(id)) continue;
    const handle = await readDocumentHandle(id).catch(() => null);
    if (!handle) continue;
    const segments = await directory.resolve(handle).catch(() => null);
    const file = segments && free.get(segments.join('/'));
    if (file && await file.handle.isSameEntry(handle).catch(() => false)) assign(id, file);
  }
  const matches = byHash(free.values(), file => file.hash);
  const missing = byHash(entries.filter(([id, binding]) => !linked.has(id) && binding.size > 0), ([, binding]) => binding.hash);
  for (const [hash, entries] of missing) {
    const candidates = matches.get(hash);
    if (entries.length === 1 && candidates?.length === 1) assign(entries[0][0], candidates[0]);
  }
  await matchExtensions(entries, linked, free, assign);

  const memos = new Map(payload.state.memos.map(memo => [memo.id, memo]));
  for (const [id, file] of linked) {
    const memo = memos.get(id);
    const binding = bindings[id];
    if (memo && binding.hash !== file.hash) memo.updatedAt = Math.max(file.time, memo.updatedAt + 1);
    bindings[id] = { ...descriptor(file, binding.provisional), ...(binding.removed && { removed: true }),
      // A file renamed elsewhere no longer carries the name the app gave it.
      ...(binding.titled && file.path === binding.path && { titled: true }) };
  }
  for (const file of eligible) {
    const available = free.get(file.path);
    if (!available) continue;
    const id = crypto.randomUUID();
    assign(id, available);
    const createdOn = localDate(new Date(available.time));
    const memo = { id, text: '', createdOn, createdAt: available.time, updatedAt: available.time, replies: [] };
    bindings[id] = descriptor(available, true);
    memos.set(id, memo);
    payload.state.memos.push(memo);
  }
  for (const [id, binding] of Object.entries(bindings)) {
    const memo = memos.get(id);
    if (memo) annotate(memo, binding, linked.get(id), payload);
  }
  if (Object.keys(bindings).length) payload.documents = bindings;
  return { bindings, linked, handles, changed: JSON.stringify(bindings) !== JSON.stringify(original ?? {}) };
}

export async function prepareBody(text, before, limit = MAX_DOCUMENT_BYTES) {
  if (text.includes('\0')) throw new DocumentWriteError(t('널 문자는 파일에 저장할 수 없습니다.'));
  if (before?.text?.includes('\r\n') && !before.text.replaceAll('\r\n', '').includes('\n')) {
    text = text.replace(/\r?\n/g, '\r\n');
  }
  let bytes;
  if (before?.encoding === 'euc-kr') bytes = encodeCp949(text);
  else if (before?.encoding?.startsWith('utf-16')) {
    const littleEndian = before.encoding === 'utf-16le';
    bytes = new Uint8Array(2 + 2 * text.length);
    const view = new DataView(bytes.buffer);
    view.setUint16(0, 0xfeff, littleEndian);
    for (let index = 0; index < text.length; index++) view.setUint16(2 + 2 * index, text.charCodeAt(index), littleEndian);
  } else bytes = encoder.encode((before?.bom ? '\uFEFF' : '') + text);
  if (bytes.length > limit) throw new DocumentWriteError(t('파일은 4MiB까지 저장할 수 있습니다.'));
  return { hash: await digest(bytes), text, bytes };
}

export async function writeDocument(handle, bytes, before, limit = MAX_VAULT_BYTES + 3) {
  let writer;
  try {
    try { writer = await handle.createWritable({ mode: 'exclusive' }); }
    catch (error) {
      if (error.name !== 'NotAllowedError') throw error;
      throw new DocumentWriteError(t('이 파일에 저장하려면 쓰기 권한이 필요합니다. 「파일 권한 다시 허용」을 누른 뒤 다시 저장해 주세요.'));
    }
    const current = await inspect(handle, undefined, limit);
    if (!current || current.hash !== before.hash || current.time !== before.time) throw new DocumentConflictError();
    await writer.write(bytes);
    const latest = await inspect(handle, undefined, limit);
    if (!latest || latest.hash !== current.hash || latest.time !== current.time) throw new DocumentConflictError();
    await writer.close();
  } catch (error) {
    if (writer) await writer.abort().catch(() => {});
    if (['NotFoundError', 'NotReadableError', 'NoModificationAllowedError'].includes(error.name)) throw new DocumentConflictError();
    throw error;
  }
}

export function persistentDocuments(payload) {
  return {
    ...payload,
    state: {
      ...payload.state,
      memos: payload.state.memos.map(memo => {
        const stored = { ...memo };
        clearDocumentFields(stored);
        if (Object.hasOwn(payload.documents ?? {}, memo.id)) stored.text = '';
        return stored;
      })
    }
  };
}

export function relinkInPayload(payload, documents, id, path) {
  const missing = payload.state.memos.find(memo => memo.id === id && memo.documentMissing);
  const candidate = payload.state.memos.find(memo => memo.documentPath === path && memo.documentRelinkable);
  if (!missing || !candidate) throw new DocumentConflictError(t('다시 연결할 파일을 찾을 수 없습니다.'));
  const file = documents.linked.get(candidate.id);
  delete documents.bindings[candidate.id];
  documents.linked.delete(candidate.id);
  documents.bindings[id] = descriptor(file, false);
  documents.linked.set(id, file);
  documents.handles.push([id, file.handle], [candidate.id, null]);
  payload.state.memos = payload.state.memos.filter(memo => memo.id !== candidate.id);
  for (const entry of payload.state.daily) {
    if (entry.memoId === candidate.id) entry.memoId = missing.createdOn < entry.date ? id : null;
  }
  missing.updatedAt = Math.max(file.time, missing.updatedAt + 1);
  annotate(missing, documents.bindings[id], file, payload);
}

// The part of a new memo's file name taken from its text.
function documentStem(text, format) {
  // A diagram's first line is its @start or header keyword, which says nothing about the content.
  const title = format === 'plantuml' || format === 'mermaid' ? t('다이어그램') : text.trimStart().split(/\r?\n/, 1)[0]
    .replace(/[<>:"/\\|?*.\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim();
  return Array.from(title).slice(0, 48).join('').trim() || t('메모');
}

function newDocumentPath(text, format = 'markdown') {
  return `${documentStem(text, format)}-${crypto.randomUUID().slice(0, 8)}.${extensions[format] ?? 'md'}`;
}

// True when the app named the memo's file after its first line (recorded as `titled`), or, for
// files saved before that was recorded, when the name is the one newDocumentPath would give the
// current text. Either way the name only repeats the title. A file the user named keeps its name.
export function namedAfterText(memo) {
  const path = memo.documentPath;
  if (!path) return false;
  if (memo.documentTitled) return true;
  const format = memoFormat(memo);
  const stem = documentStem(memo.text, format);
  return path.startsWith(stem)
    && new RegExp(`^-[0-9a-f]{8}\\.${extensions[format] ?? 'md'}$`).test(path.slice(stem.length));
}

async function assertPathAvailable(directory, path) {
  try {
    await directory.getFileHandle(path);
  } catch (error) {
    if (error.name === 'NotFoundError') return;
    if (error.name !== 'TypeMismatchError') throw error;
  }
  throw new DocumentConflictError(t('같은 이름의 파일이 이미 있습니다. 다시 저장해 주세요.'));
}

async function createDocument(directory, file, id, documents) {
  const { path, bytes } = file;
  await assertPathAvailable(directory, path);
  const handle = await directory.getFileHandle(path, { create: true });
  const initial = await inspect(handle);
  if (!initial || initial.bytes.length) throw new DocumentConflictError();
  try {
    await writeDocument(handle, bytes, initial);
  } catch (error) {
    try {
      const entry = await directory.getFileHandle(path);
      const current = await inspect(entry);
      if (current?.bytes.length === 0 && current.time === initial.time && await entry.isSameEntry(handle)) {
        await directory.removeEntry(path);
      }
    } catch { /* Preserve the original error. */ }
    throw error;
  }
  documents.handles.push([id, handle]);
  return handle;
}

// This conversion differs from creating a new memo: the vault already has a
// complete body. Keep it intact until the Markdown file has been verified.
export async function materializeMarkdown(directory, payload, documents, memo, target, text) {
  const body = await prepareBody(text);
  const reserved = new Set(Object.values(documents.bindings).map(binding => binding.path));
  let path, handle;
  if (directory.fileSet) {
    if (!target || !/\.md$/i.test(target.name)) {
      throw new DocumentWriteError(language === 'ko' ? '새 .md 파일을 선택해 주세요.' : 'Choose a new .md file.');
    }
    if (await directory.vault.isSameEntry(target)
        || await directory.resolve(target)) throw new DocumentConflictError(t('같은 이름의 파일이 이미 있습니다. 다시 저장해 주세요.'));
    const initial = await inspect(target);
    if (!initial || initial.bytes.length) throw new DocumentConflictError(t('같은 이름의 파일이 이미 있습니다. 다시 저장해 주세요.'));
    await writeDocument(target, body.bytes, initial);
    handle = target;
  } else {
    path = await availablePath(directory, newDocumentPath(text), reserved);
    handle = await createDocument(directory, { path, bytes: body.bytes }, memo.id, documents);
  }
  invalidateDocumentInventory(directory);
  const saved = await inspect(handle);
  if (!saved || saved.hash !== body.hash || saved.text !== text) throw new DocumentConflictError();
  if (directory.fileSet) {
    const { added } = await directory.add([target], reserved);
    if (!added.length) throw new DocumentConflictError();
    path = added[0].key;
    documents.handles.push([memo.id, handle]);
  }
  const binding = descriptor({ ...saved, path }, false);
  if (!directory.fileSet) binding.titled = true;
  documents.bindings[memo.id] = binding;
  payload.documents = documents.bindings;
  if (memo.text !== text) memo.updatedAt = Math.min(8640000000000000, Math.max(Date.now(), memo.updatedAt + 1));
  annotate(memo, binding, saved, payload);
}

async function availablePath(directory, name, reserved) {
  const dot = name.lastIndexOf('.');
  const stem = name.slice(0, dot);
  const extension = name.slice(dot);
  for (let index = 1; index <= 999; index++) {
    const path = index === 1 ? name : `${stem} (${index})${extension}`;
    if (reserved.has(path)) continue;
    try {
      await assertPathAvailable(directory, path);
      return path;
    } catch (error) {
      if (!(error instanceof DocumentConflictError)) throw error;
    }
  }
  throw new DocumentConflictError();
}

// Copy picked or dropped files into the vault folder byte for byte, so the folder stays the
// single source of truth: the next scan links each copy as a memo, and the original file and
// its encoding are left untouched. Returns each copy's path with the source modification time.
// `reserved` holds paths that existing links already claim, including deleted memos whose
// binding stays to suppress their file; a copy there would be swallowed by that binding.
export async function importDocuments(directory, sources, reserved = new Set()) {
  const inventory = await inventoryFor(directory, true, undefined, {});
  const known = new Set(Array.from(inventory.files.values(), file => file.hash));
  const imported = [];
  const skipped = [];
  for (const source of sources) {
    const name = source.name;
    if (!documentFormat(name) || /[\\/]/.test(name) || name.startsWith('.')) {
      skipped.push({ path: name, reason: 'format' });
      continue;
    }
    if (source.size > MAX_DOCUMENT_BYTES) {
      skipped.push({ path: name, reason: 'size' });
      continue;
    }
    let file;
    try {
      file = await examineBytes(new Uint8Array(await source.arrayBuffer()), {});
    } catch {
      skipped.push({ path: name, reason: 'access' });
      continue;
    }
    if (file.reason || known.has(file.hash)) {
      skipped.push({ path: name, reason: file.reason ?? 'duplicate' });
      continue;
    }
    try {
      const path = await availablePath(directory, name, reserved);
      await createDocument(directory, { path, bytes: file.bytes }, null, { handles: [] });
      known.add(file.hash);
      imported.push({ path, time: source.lastModified });
    } catch (error) {
      if (error.name === 'NotAllowedError') throw error;
      skipped.push({ path: name, reason: 'write' });
    }
  }
  invalidateDocumentInventory(directory);
  return { imported, skipped };
}

// File mode: link picked or dropped files where they are instead of copying them. Each linked
// file becomes a memo on the next scan, and edits are written back to that file in its encoding.
export async function linkDocuments(set, handles, reserved = new Set()) {
  const imported = [];
  const skipped = [];
  const accepted = new Map();
  for (const handle of handles) {
    const name = handle.name;
    if (handle.kind !== 'file' || !documentFormat(name)) {
      skipped.push({ path: name, reason: 'format' });
      continue;
    }
    let file;
    try { file = await examine(handle); }
    catch {
      skipped.push({ path: name, reason: 'access' });
      continue;
    }
    if (file.reason) skipped.push({ path: name, reason: file.reason });
    else accepted.set(handle, file.time);
  }
  const { added, existing } = await set.add(Array.from(accepted.keys()), reserved);
  for (const handle of existing) skipped.push({ path: handle.name, reason: 'linked' });
  for (const { key, handle } of added) imported.push({ path: key, time: accepted.get(handle) });
  invalidateDocumentInventory(set);
  return { imported, skipped };
}

export async function prepareDocuments(directory, payload, documents, before, createFiles) {
  let write;
  const afterIds = new Set(payload.state.memos.map(memo => memo.id));
  for (const [id, binding] of Object.entries(documents.bindings)) {
    if (afterIds.has(id) || !before.has(id)) continue;
    // Keep the source file and suppress the removed memo on later scans.
    documents.bindings[id] = { ...binding, removed: true };
  }
  for (const memo of payload.state.memos) {
    const previous = before.get(memo.id);
    let file = documents.linked.get(memo.id);
    if (previous && Object.hasOwn(documents.bindings, memo.id)) {
      if (memo.text === previous.text) continue;
      if (!file) throw new DocumentConflictError(t('파일을 찾을 수 없습니다. 원문을 새 파일로 저장하지 않았습니다.'));
    } else if (previous || !createFiles) continue;
    if (write) throw new Error(t('파일로 저장한 메모는 한 번에 하나씩 바꿀 수 있습니다.'));
    const body = await prepareBody(memo.text, file);
    const path = file?.path ?? newDocumentPath(memo.text, memo.documentFormat);
    if (!file) await assertPathAvailable(directory, path);
    const updated = { ...file, ...body, path };
    // `titled` marks a name the app took from the memo's first line, so later edits to that line
    // do not make the list show the name as if the user had chosen it.
    const titled = file ? documents.bindings[memo.id]?.titled : true;
    documents.bindings[memo.id] = { ...descriptor(updated, false), ...(titled && { titled: true }) };
    annotate(memo, documents.bindings[memo.id], updated, payload);
    write = async () => {
      invalidateDocumentInventory(directory, path);
      if (file) await writeDocument(file.handle, body.bytes, file);
      else await createDocument(directory, updated, memo.id, documents);
    };
  }
  if (Object.keys(documents.bindings).length) payload.documents = documents.bindings;
  return write;
}

export function storeDocumentHandles(documents) {
  return rememberDocumentHandles(documents.handles).catch(() => {});
}
