import { language, t } from './language.js';
import { BACKUP_FORMAT } from './crypto.js';
import { COPY_FORMAT, VAULT_FILE } from './folder.js';
import {
  DocumentConflictError, DocumentWriteError, encodingLabels, examine, prepareBody, unreadableReasons, writeDocument
} from './documents.js';

function isVault(text) {
  if (!text.trimStart().startsWith('{')) return false;
  let record;
  try { record = JSON.parse(text); }
  catch { return false; }
  return record.format === COPY_FORMAT || record.format === BACKUP_FORMAT ||
    (record.format === 2 && ['plain', 'encrypted'].includes(record.mode) && 'revision' in record && 'epoch' in record);
}

function conflict() {
  return new DocumentConflictError(t('파일을 열 때와 내용이 달라졌습니다. 다른 이름으로 저장해 주세요.'));
}

export function blankFile(name, { encoding = 'utf-8', bom = false, ending = '\n' } = {}) {
  return {
    name, text: '', encoding: encodingLabels[encoding],
    eol: ending === '\r\n' ? 'CRLF' : ending === '\r' ? 'CR' : 'LF',
    original: { encoding, bom, ending }
  };
}

export async function saveFileAs(file, text, tabs, valid) {
  // A picker may create an empty file. Reject unrepresentable input first.
  const body = await prepareBody(text.replace(/\r\n?|\n/g, file.original.ending), file.original, Infinity);
  if (!valid()) throw new DOMException('', 'AbortError');
  const handle = await window.showSaveFilePicker({ suggestedName: file.name, id: 'external-editor' });
  if (file.handle && await handle.isSameEntry(file.handle)) {
    if (!valid()) throw new DOMException('', 'AbortError');
    if (text !== file.text) return commit(file, text, body);
    const { original } = await readExternalFile(handle);
    if (original.hash !== file.original.hash || original.time !== file.original.time) throw conflict();
    return file;
  }
  for (const other of tabs) {
    if (other.file.handle && await handle.isSameEntry(other.file.handle)) {
      throw new Error(t('다른 탭에서 이미 연 파일입니다.'));
    }
  }
  // Read the target before writing, rejecting vaults, backups and binary files.
  // Preserve the source encoding, using the destination only as the write guard.
  const target = await readExternalFile(handle);
  if (!valid()) throw new DOMException('', 'AbortError');
  const { hash, time } = target.original;
  return commit({
    ...file, name: handle.name, handle, original: { ...file.original, hash, time }
  }, text, body);
}

// External tabs never call the memo store, register document bindings or persist handles.
export async function readExternalFile(handle, limit = Infinity) {
  let source;
  try { source = await examine(handle, undefined, limit); }
  catch (error) {
    if (error.name === 'NotFoundError') {
      throw new Error(language === 'ko'
        ? '원본 파일을 찾을 수 없습니다. 파일이 이동되거나 삭제되었는지 확인해 주세요.'
        : 'Original file not found. Check whether it was moved or deleted.');
    }
    throw new Error(error.name === 'QuotaExceededError' ? unreadableReasons.size : unreadableReasons.access);
  }
  if (source.reason) throw new Error(unreadableReasons[source.reason]);
  const { text, encoding, bom, hash, time } = source;
  if (handle.name.toLowerCase() === VAULT_FILE || isVault(text)) {
    throw new Error(t('메모고치 저장소나 백업은 외부 편집기로 열 수 없습니다.'));
  }
  const ending = text.match(/\r\n?|\n/)?.[0] ?? '\n';
  const normalized = ending === '\n' ? text : text.replaceAll(ending, '\n');
  if (normalized.includes('\r') || (ending !== '\n' && normalized.replaceAll('\n', ending) !== text)) {
    throw new Error(t('여러 줄바꿈 형식이 섞여 있어 원본을 편집할 수 없습니다.'));
  }
  return {
    handle, name: handle.name, text: normalized, encoding: encodingLabels[encoding],
    eol: ending === '\r\n' ? 'CRLF' : ending === '\r' ? 'CR' : 'LF',
    original: { encoding, bom, hash, time, ending }
  };
}

export async function saveExternalFile(file, text, limit = Infinity) {
  if (text === file.text) return file;
  const { original } = file;
  const raw = original.ending === '\n' && !text.includes('\r') ? text : text.replace(/\r\n?|\n/g, original.ending);
  const body = await prepareBody(raw, original, limit);
  return commit(file, text, body, limit);
}

async function commit(file, text, body, limit = Infinity) {
  const { original, handle } = file;
  try {
    await writeDocument(handle, body.bytes, original, limit);
    // A successful close may be followed immediately by another writer. Never
    // adopt that writer's version as the baseline for the next local save.
    const latest = await examine(handle, undefined, limit);
    if (latest.hash !== body.hash) throw conflict();
    return { ...file, text, original: { ...original, hash: latest.hash, time: latest.time } };
  } catch (error) {
    if (error instanceof DocumentConflictError || error instanceof TypeError ||
        ['InvalidModificationError', 'QuotaExceededError'].includes(error.name)) throw conflict();
    throw new DocumentWriteError(t('파일을 저장하지 못했습니다. 쓰기 권한과 디스크 공간을 확인해 주세요.'));
  }
}
