import { t } from './language.js';
import { VAULT_FILE } from './folder.js';
import { reviveHandles } from './native-fs.js';

// A lease protects a tab's drafts even when two tabs edit the same memo. On restart the
// most recently used available session for this exact file/directory can be reclaimed.
let database;
function openDatabase() {
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('memogochi-editor-drafts', 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('locations', { keyPath: 'id' });
      const sessions = request.result.createObjectStore('sessions', { keyPath: 'id' });
      sessions.createIndex('location', 'location');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(request.error); };
  });
  return database;
}

async function access(store, mode, operation) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = operation(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}

function locationId(handle) {
  return navigator.locks.request('memogochi-draft-locations', async () => {
    const locations = reviveHandles(await access('locations', 'readonly', store => store.getAll()));
    for (const location of locations) {
      if (location.handle.kind === handle.kind && await location.handle.isSameEntry(handle)) return location.id;
    }
    return access('locations', 'readwrite', store => store.add({ id: crypto.randomUUID(), handle }));
  });
}

function claim(id) {
  return new Promise((resolve, reject) => {
    navigator.locks.request('memogochi-draft-' + id, { ifAvailable: true }, lock => {
      if (!lock) { resolve(null); return; }
      return new Promise(release => resolve(release));
    }).catch(reject);
  });
}

export async function openDraftStorage(directory, mode, codec, scope = '') {
  const handle = await directory.getFileHandle(VAULT_FILE);
  const location = await locationId(handle) + (codec.salt ? '-' + codec.salt : '') + (scope ? ':' + scope : '');
  const hint = 'draft-session-' + location + '-' + mode;
  const preferred = sessionStorage.getItem(hint);
  const records = await access('sessions', 'readonly', store => store.index('location').getAll(location));
  const available = records.filter(row => row.mode === mode).sort((a, b) => b.time - a.time);
  const ids = new Set([preferred, ...available.map(row => row.id), crypto.randomUUID()]);
  for (const id of ids) {
    if (!id) continue;
    const release = await claim(id);
    if (!release) continue;
    try {
      const row = await access('sessions', 'readonly', store => store.get(id));
      if (row && (row.location !== location || row.mode !== mode)) { release(); continue; }
      const snapshot = row ? await codec.decode(row.contents) : null;
      sessionStorage.setItem(hint, id);
      return {
        snapshot, release, location,
        async write(snapshot) {
          const contents = snapshot && await codec.encode(snapshot);
          await access('sessions', 'readwrite', store => contents
            ? store.put({ id, location, mode, time: Date.now(), contents }) : store.delete(id));
        }
      };
    } catch (error) { release(); throw error; }
  }
  throw new Error(t('초안 보관함을 열 수 없습니다.'));
}
