import { reviveHandles } from './native-fs.js';

const DATABASE = 'jjokmun-folders';
const STORE = 'folders';
const DOCUMENTS = 'documents';
const FILE_SETS = 'file-sets';

export async function readLastFolder() {
  if ((await indexedDB.databases()).some(db => db.name === DATABASE)) return accessLastFolder();
}

export function rememberFolder(directory) {
  return accessLastFolder(directory.fileSet ? { fileSet: directory.id, vault: directory.vault } : directory);
}

async function accessLastFolder(directory) {
  const record = await access(STORE, Boolean(directory), store => directory ? store.put(directory, 'last') : store.get('last'));
  if (directory || !record?.fileSet) return record;
  const { FileSet } = await import('./file-set.js');
  return new FileSet(record.fileSet, record.vault);
}

export function readFileSets() {
  return access(FILE_SETS, false, store => store.getAll());
}

export function readFileSet(id) {
  return access(FILE_SETS, false, store => store.get(id));
}

export function writeFileSet(record) {
  return access(FILE_SETS, true, store => store.put(record));
}

export function readDocumentHandle(id) {
  return access(DOCUMENTS, false, store => store.get(id));
}

export function rememberDocumentHandles(entries) {
  if (!entries.length) return Promise.resolve();
  return access(DOCUMENTS, true, store => {
    for (const [id, handle] of entries) {
      if (handle) store.put(handle, id);
      else store.delete(id);
    }
  });
}

function access(name, write, operation) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DATABASE, 3);
    open.onupgradeneeded = () => {
      const names = open.result.objectStoreNames;
      if (!names.contains(STORE)) open.result.createObjectStore(STORE);
      if (!names.contains(DOCUMENTS)) open.result.createObjectStore(DOCUMENTS);
      if (!names.contains(FILE_SETS)) open.result.createObjectStore(FILE_SETS, { keyPath: 'id' });
    };
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      try {
        const tx = db.transaction(name, write ? 'readwrite' : 'readonly');
        const request = operation(tx.objectStore(name));
        tx.oncomplete = () => { db.close(); resolve(reviveHandles(request?.result)); };
        tx.onabort = () => { db.close(); reject(tx.error); };
      } catch (error) {
        db.close();
        reject(error);
      }
    };
  });
}
