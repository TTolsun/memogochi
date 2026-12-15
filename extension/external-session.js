// A single opt-in recovery slot per profile. Never store paths, handles, vault
// data or access grants. A restored copy must explicitly pick a save target.
import { blankFile } from './external-file.js';

const name = 'memogochi-external-session';

async function database() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('session');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function access(db, operation, write = false) {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('session', write ? 'readwrite' : 'readonly');
    const request = operation(transaction.objectStore('session'));
    transaction.oncomplete = () => resolve(request.result);
    transaction.onabort = () => reject(transaction.error);
  });
}

export function createRecovery(report) {
  let db;
  let release;
  let timer;
  let working = false;

  async function claim(restore) {
    if (release || working) return;
    working = true;
    try {
      db ??= await database();
      const acquired = await new Promise((resolve, reject) => {
        navigator.locks.request(name, { ifAvailable: true }, lock => {
          resolve(Boolean(lock));
          if (lock) return new Promise(done => { release = done; });
        }).catch(reject);
      });
      if (!acquired) {
        if (!restore) report();
        return;
      }
      const snapshot = await access(db, store => store.get(1));
      if (snapshot) {
        const tabs = snapshot.tabs.map(({ name, format, ...tab }) => ({
          ...tab, file: blankFile(name, format), key: crypto.randomUUID(), recovered: true
        }));
        return { tabs, selected: tabs[snapshot.current] };
      }
      if (restore) unlock();
    } catch {
      unlock();
      report();
    } finally {
      working = false;
    }
  }

  function unlock() {
    release?.();
    release = undefined;
  }

  function save(files, active, immediate = false) {
    if (!release || working) return;
    clearTimeout(timer);
    function write() {
      const tabs = files.map(({ label, text, range, scroll, file }) => {
        const { encoding, bom, ending } = file.original;
        return { label, text, range, scroll, name: file.name, format: { encoding, bom, ending } };
      });
      access(db, store => tabs.length ? store.put({ tabs, current: files.indexOf(active) }, 1)
        : store.delete(1), true).catch(report);
    }
    if (immediate) write();
    else timer = setTimeout(write, 180);
  }

  async function disable() {
    if (!release || working) return;
    working = true;
    clearTimeout(timer);
    try {
      await access(db, store => store.delete(1), true);
      unlock();
    } catch { report(); }
    finally { working = false; }
  }

  return { claim, save, disable, get enabled() { return Boolean(release); } };
}
