import { t } from './language.js';
import { copySnapshot } from './vault-copy.js';
import { VAULT_FILE, readVaultFile, writeVaultFile, unreadableVaultMessage, FolderAccessError } from './folder.js';
import { readLastFolder, readProfileFolder, readProfileMove, rememberFolder } from './last-folder.js';
import { legacySnapshot, removeMigratedProfile } from './legacy-profile.js';
import { backupSnapshot, emptyState, localDate, selectDaily, validateBackup } from './store.js';
import { petHatched, validatePet } from './pet.js';
import { deriveKey, seal, unseal } from './crypto.js';
import { requestFileSetAccess } from './file-set.js';
import {
  importDocuments, linkDocuments, invalidateDocumentInventory, openDocuments, persistentDocuments, prepareDocuments,
  DocumentConflictError, materializeMarkdown, relinkInPayload, rememberDocumentRevision, storeDocumentHandles
} from './documents.js';

export { DocumentConflictError, DocumentWriteError } from './documents.js';

export class ProfileMovedError extends Error {
  constructor() {
    super(t('다른 탭에서 공유 폴더로 옮겼습니다. 초안 보관을 확인한 뒤 이 탭을 새로고침해 주세요.'));
  }
}

export class LockedError extends Error {
  constructor() {
    super(t('저장소가 잠겨 있습니다. 잠금을 해제해 주세요.'));
  }
}

let connection;
let session;
let generation = 0;
const MAX_WRITE_ATTEMPTS = 14;

function normalize(record) {
  if (record?.format === 2) return record;
  return { format: 2, revision: 0, epoch: 0, mode: 'plain', payload: { state: record ?? emptyState(), undo: null } };
}

const locationKey = Symbol('storage location');
const storageLock = 'jjokmun-storage';

function readGarden(payload) {
  if (payload.state.pet) Object.assign(payload.state.pet, validatePet(payload.state.pet));
}

// A folder handle throws when compared with a file mode set, so only like kinds are compared.
function sameLocation(a, b) {
  if (Boolean(a.fileSet) !== Boolean(b.fileSet)) return false;
  return a.isSameEntry(b);
}

export function folderConnection() {
  return connection;
}

async function fileRecord(connection) {
  if (connection.profile && !await readProfileFolder()) {
    throw new ProfileMovedError();
  }
  if (await connection.directory.queryPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new FolderAccessError(t('메모를 열려면 저장 폴더의 읽기와 쓰기를 허용해 주세요.'));
  }
  const record = await readVaultFile(connection.directory);
  if (record.mode === 'plain') readGarden(record.payload);
  record[locationKey] = connection.id;
  return record;
}

function access(write) {
  return navigator.locks.request(storageLock, { mode: write ? 'exclusive' : 'shared' }, async () => {
    if (!connection) throw new FolderAccessError(t('메모 저장 폴더를 선택해 주세요.'));
    const current = await fileRecord(connection);
    if (!write) return current;
    let replacement;
    const result = await write(current, value => { replacement = value; }, connection.directory);
    if (replacement) await writeVaultFile(connection.directory, replacement);
    return result;
  });
}

async function readSelectedFolder(directory, optional) {
  const record = await readVaultFile(directory, optional);
  if (record?.mode === 'plain') {
    try { validateBackup(record.payload.state, { local: true }); }
    catch { throw new Error(unreadableVaultMessage(record, t('저장 파일의 메모 기록을 읽을 수 없습니다. 메모고치가 최신 버전인지 확인해 주세요.'))); }
  }
  return record;
}

async function checkFolderPermission(directory) {
  if (await directory.queryPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new FolderAccessError(t('폴더의 읽기와 쓰기를 허용해 주세요.'));
  }
}

export function inspectFolder(directory, { reopen = false } = {}) {
  const expected = generation;
  return navigator.locks.request(storageLock, { mode: 'shared' }, async () => {
    await checkFolderPermission(directory);
    const same = connection && await sameLocation(connection.directory, directory);
    const record = !same || reopen ? await readSelectedFolder(directory, !reopen) : undefined;
    const legacyAvailable = Boolean(connection && !same && !record && (await legacySnapshot())?.state);
    assertGeneration(expected);
    return { choice: same ? 'same' : record ? 'existing' : 'empty', legacyAvailable };
  });
}

async function currentFolderCopy(record) {
  await openDocuments(connection.directory, record.payload);
  if (!record.payload.documents) return record;
  const state = backupSnapshot(record.payload.state);
  return { ...record, payload: { state, undo: record.payload.undo } };
}

// Resolve the startup location under the same lock as a move so a new tab always opens the current vault.
export function restoreStorage(onRemembered) {
  const expected = generation;
  return navigator.locks.request(storageLock, async () => {
    const last = await readLastFolder();
    if (last) {
      onRemembered(last);
      return connectDirectory(last, { reopen: true, remember: false }, expected);
    }
    if (location.protocol !== 'chrome-extension:' || (await legacySnapshot())?.state) return;
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle('memogochi-profile', { create: true });
    return connectDirectory(directory, { profile: true }, expected);
  });
}

export function useFolder(directory, options = {}) {
  const expected = generation;
  return navigator.locks.request(storageLock, () => connectDirectory(directory, options, expected));
}

async function connectDirectory(directory, { reopen = false, remember = true, initialize, date, profile = false, moved = false }, expected) {
  await checkFolderPermission(directory);
  let profileDirectory;
  let draftDirectory = directory;
  if (profile) profileDirectory = directory;
  else if (moved) draftDirectory = moved;
  else if (location.protocol === 'chrome-extension:') {
    profileDirectory = await readProfileFolder();
    const previous = await readProfileMove();
    if (previous && !directory.fileSet) {
      if (await directory.isSameEntry(previous.source)) throw new ProfileMovedError();
      if (await directory.isSameEntry(previous.target)) {
        const file = await directory.getFileHandle(VAULT_FILE).catch(error => {
          if (error.name !== 'NotFoundError') throw error;
        });
        if (file && await file.isSameEntry(previous.file)) draftDirectory = previous.source;
      }
    }
  }
  if (profileDirectory && !profile && !directory.fileSet) profile = await directory.isSameEntry(profileDirectory);
  assertGeneration(expected);
  if (connection && await sameLocation(connection.directory, directory)) {
    if (reopen) await readSelectedFolder(directory, false);
    assertGeneration(expected);
    return { same: true };
  }
  const existing = await readSelectedFolder(directory, !reopen);
  if (existing && initialize) throw new Error(t('선택한 폴더에 저장 파일이 생겼습니다. 폴더를 다시 선택해 주세요.'));
  if (!existing && connection && !initialize) throw new Error(t('기록 복사 또는 새로 시작을 선택해 주세요.'));
  const source = initialize === 'copy' ? await fileRecord(connection) : undefined;
  if (source?.mode === 'encrypted') throw new Error(t('일반 폴더로 복사를 선택한 뒤 대상 폴더를 지정해 주세요.'));
  const legacy = !profile && !existing && (!connection || initialize === 'legacy') ? await legacySnapshot() : null;
  if (initialize === 'legacy' && !legacy?.state) throw new Error(t('옮길 이전 프로필 기록이 없습니다. 폴더를 다시 선택해 주세요.'));
  const record = existing ?? (initialize === 'copy' ? await currentFolderCopy(source) : normalize(structuredClone(legacy?.state)));
  let documents;
  let revision = record.revision;
  if (record.mode === 'plain') readGarden(record.payload);
  if (record.mode === 'plain' && date) {
    documents = await openDocuments(directory, record.payload, true, record.revision);
    revision += Number(documents.changed);
    const state = record.payload.state;
    if (petHatched(state.pet) && !state.daily.some(entry => entry.date === date)) {
      selectDaily(state, date);
      revision += 1;
    }
  }
  await checkFolderPermission(directory);
  assertGeneration(expected);
  if (!existing || revision > record.revision) {
    const stored = documents ? { ...record, revision,
      payload: persistentDocuments(record.payload) } : record;
    const written = await writeVaultFile(directory, stored, !existing);
    if (legacy?.state && JSON.stringify(await readVaultFile(directory)) !== written) {
      throw new Error(t('저장 파일을 확인하지 못했습니다. 이전 프로필의 기록을 유지합니다.'));
    }
    if (documents) {
      await storeDocumentHandles(documents);
      rememberDocumentRevision(directory, revision);
    }
  }
  assertGeneration(expected);
  if (legacy) await removeMigratedProfile(legacy);
  assertGeneration(expected);
  let saved = true;
  if (remember) {
    try {
      const move = moved && { source: moved, target: directory, file: await directory.getFileHandle(VAULT_FILE) };
      await rememberFolder(directory, { profile, move });
    }
    catch (error) {
      if (profile || moved) throw error;
      saved = false;
    }
  }
  assertGeneration(expected);
  dropVaultKey();
  connection = { id: crypto.randomUUID(), directory, profile, profileDirectory, draftDirectory };
  return { remembered: saved, mode: record.mode, result: { payload: record.payload, revision } };
}

// Returns how many linked files still wait for permission (always 0 for a folder).
export async function reconnectFolder(directory = connection?.directory) {
  if (!directory) return 0;
  if (directory.fileSet) {
    const { vault, remaining } = await requestFileSetAccess(directory);
    if (!vault) throw new FolderAccessError(t('저장 파일의 읽기 및 쓰기를 허용해 주세요.'));
    if (connection?.directory === directory) invalidateDocumentInventory(directory);
    return remaining;
  }
  if (await directory.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new FolderAccessError(t('저장 폴더의 읽기 및 쓰기를 허용해 주세요.'));
  }
  return 0;
}

export function dropVaultKey() {
  if (connection) invalidateDocumentInventory(connection.directory);
  session = undefined;
  generation += 1;
}

function assertGeneration(expected) {
  if (generation !== expected) throw new LockedError();
}

function assertEpoch(current, record) {
  if (current[locationKey] !== record[locationKey] || current.epoch !== record.epoch || current.mode !== record.mode) throw new LockedError();
}

async function saveCompared(record, replacement, expected) {
  return access((current, put) => {
    assertGeneration(expected);
    assertEpoch(current, record);
    if (current.revision !== record.revision) return false;
    put(replacement);
    return true;
  });
}

export async function vaultStatus() {
  const record = await access();
  const locked = record.mode === 'encrypted' && (!session || (session.epoch !== record.epoch || session.location !== record[locationKey]));
  if (locked && session) dropVaultKey();
  return { mode: record.mode, locked };
}

export async function readPayload(change, { createFiles = true } = {}) {
  const expected = generation;
  for (let retry = 0; retry < MAX_WRITE_ATTEMPTS; retry += 1) {
    const record = await access();
    assertGeneration(expected);
    if (record.mode === 'plain') return plainPayload(change, expected, record, { createFiles });
    const active = session;
    if ((active && (active.location !== record[locationKey] || active.epoch !== record.epoch || record.mode !== 'encrypted'))
      || (record.mode === 'encrypted' && !active)) throw new LockedError();
    const payload = await unseal(record, active.key, 'vault');
    readGarden(payload);
    assertGeneration(expected);
    let revision = record.revision;
    if (change && change(payload.state, payload, revision) !== false) {
      const contents = await seal(payload, active.key, record.salt, 'vault');
      revision += 1;
      const replacement = { format: 2, revision, epoch: record.epoch, mode: record.mode, ...contents };
      if (!await saveCompared(record, replacement, expected)) continue;
    }
    assertEpoch(await access(), record);
    assertGeneration(expected);
    return { payload, revision };
  }
  throw new Error(t('다른 탭에서 저장 작업이 진행 중입니다. 다시 시도해 주세요.'));
}

function plainPayload(change, expected, record, { createFiles, relink }) {
  return access(async (current, _put, directory) => {
    assertGeneration(expected);
    assertEpoch(current, record);
    const { payload } = current;
    const rollback = change && structuredClone(current);
    const documents = await openDocuments(directory, payload, !change || Boolean(relink), current.revision);
    assertGeneration(expected);
    let revision = current.revision + Number(documents.changed);
    const beforeUndo = payload.undo;
    const before = change && new Map(payload.state.memos.map(memo => [memo.id, { text: memo.text }]));
    const scanned = documents.changed ? persistentDocuments(payload) : null;
    let writeDocument;
    if (relink) {
      relinkInPayload(payload, documents, relink.id, relink.path);
      revision += 1;
    } else if (change && change(payload.state, payload, revision) !== false) {
      writeDocument = await prepareDocuments(directory, payload, documents, before,
        createFiles && directory.canCreateFiles !== false && payload.undo === beforeUndo);
      revision += 1;
    }
    if (revision > current.revision) {
      const stored = revision > current.revision + Number(documents.changed) ? persistentDocuments(payload) : scanned;
      assertGeneration(expected);
      // Commit identifiers and links before the document, so a sidecar failure cannot orphan a new file.
      await writeVaultFile(directory, { ...current, revision, payload: stored });
      if (writeDocument) {
        try {
          await writeDocument();
        } catch (error) {
          try { await writeVaultFile(directory, { ...rollback, revision: revision + 1 }); }
          catch { /* The next scan reconciles the prepared metadata with the document on disk. */ }
          throw error;
        }
      }
      await storeDocumentHandles(documents);
      rememberDocumentRevision(directory, revision);
    }
    assertGeneration(expected);
    return { payload, revision };
  });
}

// Sources are file handles or File objects. A folder vault copies them into the folder; a file
// mode vault links the handles where they are.
// Copy files into the folder under the storage lock, so no scan in another tab links a
// half-imported batch and the reserved paths match the record the copies are linked into.
// The copies are linked and dated from their source files in the same lock, because a copy's
// own modification time is the import time and a later scan could not recover the original.
export function importIntoFolder(sources) {
  const expected = generation;
  return access(async (current, _put, directory) => {
    assertGeneration(expected);
    if (current.mode !== 'plain') throw new LockedError();
    const reserved = new Set(Object.values(current.payload.documents ?? {}).map(binding => binding.path));
    const result = directory.fileSet ? await linkDocuments(directory, sources, reserved)
      : await importDocuments(directory, await Promise.all(sources.map(source => source.getFile?.() ?? source)), reserved);
    if (!result.imported.length) return result;
    const { payload } = current;
    const existing = new Set(payload.state.memos.map(memo => memo.id));
    const documents = await openDocuments(directory, payload, true, current.revision);
    const times = new Map(result.imported.map(entry => [entry.path, entry.time]));
    for (const memo of payload.state.memos) {
      const time = times.get(memo.documentPath);
      // The vault validator accepts only safe integers from 0 to the end of the Date range.
      if (existing.has(memo.id) || !Number.isSafeInteger(time) || time < 0 || time > 8640000000000000) continue;
      memo.createdAt = memo.updatedAt = time;
      memo.createdOn = localDate(new Date(time));
    }
    const revision = current.revision + 1;
    assertGeneration(expected);
    await writeVaultFile(directory, { ...current, revision, payload: persistentDocuments(payload) });
    await storeDocumentHandles(documents);
    rememberDocumentRevision(directory, revision);
    return result;
  });
}

export async function relinkDocument(id, path) {
  const expected = generation;
  const record = await access();
  if (record.mode !== 'plain') throw new LockedError();
  return plainPayload(undefined, expected, record, { relink: { id, path } });
}

export async function saveMemoMarkdown(base, text) {
  const expected = generation;
  if (!connection || connection.profile || base.documentPath) throw new LockedError();
  // Start the picker in the button's user activation, outside the storage lock.
  const target = connection.directory.fileSet ? await window.showSaveFilePicker({
    id: 'memo-markdown', suggestedName: t('메모') + '.md',
    types: [{ description: 'Markdown', accept: { 'text/markdown': ['.md'] } }]
  }) : undefined;
  return access(async (current, _put, directory) => {
    assertGeneration(expected);
    if (current.mode !== 'plain' || connection.profile || Boolean(directory.fileSet) !== Boolean(target)) throw new LockedError();
    const { payload } = current;
    const documents = await openDocuments(directory, payload, true, current.revision);
    const memo = payload.state.memos.find(entry => entry.id === base.id);
    if (!memo || memo.documentPath || memo.updatedAt !== base.updatedAt || memo.text !== base.text) {
      throw new DocumentConflictError();
    }
    assertGeneration(expected);
    await materializeMarkdown(directory, payload, documents, memo, target, text);
    assertGeneration(expected);
    const latest = await fileRecord(connection);
    assertEpoch(latest, current);
    if (latest.revision !== current.revision) throw new DocumentConflictError();
    const revision = current.revision + 1;
    await writeVaultFile(directory, { ...current, revision, payload: persistentDocuments(payload) });
    await storeDocumentHandles(documents);
    rememberDocumentRevision(directory, revision);
    return { payload, revision };
  });
}

export async function transact(change) {
  return (await readPayload(change, { createFiles: false })).payload.state;
}

export async function unlockVault(password) {
  if (!password || password.length > 256) throw new Error(t('저장소 비밀번호를 입력해 주세요.'));
  const expected = generation;
  const record = await access();
  if (record.mode !== 'encrypted') return;
  const key = await deriveKey(password, record.salt);
  await unseal(record, key, 'vault');
  assertEpoch(await access(), record);
  assertGeneration(expected);
  session = { epoch: record.epoch, location: record[locationKey], salt: record.salt, key };
  generation += 1;
}

// Drafts stay in this Chrome profile. Use the unlocked vault key and a distinct AES-GCM purpose.
export function draftCodec(mode, purpose = 'editor-drafts') {
  if (mode === 'plain') return { encode: value => value, decode: value => value };
  if (!session || session.location !== connection?.id) throw new LockedError();
  const { key, salt } = session;
  return {
    salt,
    encode: value => seal(value, key, salt, purpose),
    decode: value => unseal(value, key, purpose)
  };
}

export function moveProfileToFolder(target, date) {
  const expected = generation;
  return navigator.locks.request(storageLock, async () => {
    assertGeneration(expected);
    if (!connection?.profile) throw new LockedError();
    const source = connection.directory;
    const record = await fileRecord(connection);
    await openDocuments(source, record.payload);
    if (record.payload.state.memos.some(memo => memo.documentMissing)) {
      throw new Error(t('원문을 읽을 수 없는 메모가 있습니다. 파일을 다시 연결한 뒤 옮겨 주세요.'));
    }
    await copySnapshot(source, target, record, record.payload, () => assertGeneration(expected));
    return connectDirectory(target, { reopen: true, moved: source, date }, expected);
  });
}

export function copyVaultToFolder(target) {
  const expected = generation;
  return access(async (record, _put, source) => {
    if (record.mode !== 'encrypted' || session?.epoch !== record.epoch || session.location !== record[locationKey]) throw new LockedError();
    const payload = await unseal(record, session.key, 'vault');
    await copySnapshot(source, target, record, payload, () => assertGeneration(expected));
    assertGeneration(expected);
  });
}

export async function lockVault() {
  dropVaultKey();
  return access((current, put) => {
    if (current.mode === 'encrypted') {
      put({ ...current, revision: current.revision + 1, epoch: current.epoch + 1 });
    }
  });
}
