import { t } from './language.js';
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
  return new DocumentConflictError(t('파일을 열 때와 내용이 달라졌습니다. 작성본을 복사한 후 파일을 다시 열어 주세요.'));
}

// External tabs never call the memo store, register document bindings or persist handles.
export async function readExternalFile(handle) {
  let source;
  try { source = await examine(handle); }
  catch (error) {
    throw new Error(error.name === 'QuotaExceededError' ? unreadableReasons.size : unreadableReasons.access);
  }
  if (source.reason) throw new Error(unreadableReasons[source.reason]);
  const { text, encoding, bom, hash, time } = source;
  if (handle.name.toLowerCase() === VAULT_FILE || isVault(text)) {
    throw new Error(t('메모고치 저장소나 백업은 외부 편집기로 열 수 없습니다.'));
  }
  const ending = text.match(/\r\n?|\n/)?.[0] ?? '\n';
  const normalized = text.replaceAll(ending, '\n');
  if (normalized.includes('\r') || normalized.replaceAll('\n', ending) !== text) {
    throw new Error(t('여러 줄바꿈 형식이 섞여 있어 원본을 편집할 수 없습니다.'));
  }
  return {
    handle, name: handle.name, text: normalized, encoding: encodingLabels[encoding],
    eol: ending === '\r\n' ? 'CRLF' : ending === '\r' ? 'CR' : 'LF',
    original: { encoding, bom, hash, time, ending }
  };
}

export async function saveExternalFile(file, text) {
  if (text === file.text) return file;
  const { original, handle } = file;
  const raw = text.replace(/\r\n?|\n/g, original.ending);
  const body = await prepareBody(raw, original);
  try {
    await writeDocument(handle, body.bytes, original);
    // A successful close may be followed immediately by another writer. Never
    // adopt that writer's version as the baseline for the next local save.
    const latest = await examine(handle);
    if (latest.hash !== body.hash) throw conflict();
    return { ...file, text, original: { ...original, hash: latest.hash, time: latest.time } };
  } catch (error) {
    if (error instanceof DocumentConflictError || error instanceof TypeError ||
        ['InvalidModificationError', 'QuotaExceededError'].includes(error.name)) throw conflict();
    throw new DocumentWriteError(t('파일을 저장하지 못했습니다. 쓰기 권한과 디스크 공간을 확인해 주세요.'));
  }
}
