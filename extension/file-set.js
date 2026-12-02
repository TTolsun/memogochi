import { VAULT_FILE } from './folder.js';
import { readFileSet, readFileSets, writeFileSet } from './last-folder.js';

// File mode: one vault file the user picked or created, plus document files the user linked one
// by one. A FileSet behaves like the small part of FileSystemDirectoryHandle that the vault and
// document code use, so the record format, locking, scans and conflict checks stay the same:
// the vault file answers to VAULT_FILE and each linked file answers to a stable key, its name
// made unique within the set. Membership lives in IndexedDB, because file handles cannot be
// written to the vault file, and it is re-read on every scan so all tabs see the same set.
// A file mode vault cannot create files on its own; new memos stay inside the vault file.
export class FileSet {
  constructor(id, vault) {
    this.id = id;
    this.vault = vault;
    this.name = vault.name;
  }

  get kind() { return 'directory'; }
  get fileSet() { return true; }
  get canCreateFiles() { return false; }

  // Reuse the set already recorded for this vault file, so reopening it finds its linked files.
  // The lock keeps two tabs opening the same new vault from recording two sets for it.
  static open(vault) {
    return navigator.locks.request('jjokmun-file-sets', async () => {
      for (const record of await readFileSets()) {
        if (await record.vault.isSameEntry(vault).catch(() => false)) return new FileSet(record.id, vault);
      }
      const id = crypto.randomUUID();
      await writeFileSet({ id, vault, files: [] });
      return new FileSet(id, vault);
    });
  }

  async members() {
    return new Map((await readFileSet(this.id))?.files ?? []);
  }

  async getFileHandle(name, { create = false } = {}) {
    if (name === VAULT_FILE) {
      // A file the save picker just created is empty; it counts as "no vault yet".
      if (!create && (await this.vault.getFile()).size === 0) throw new DOMException(name, 'NotFoundError');
      return this.vault;
    }
    const handle = (await this.members()).get(name);
    if (handle) return handle;
    throw new DOMException(name, create ? 'NotAllowedError' : 'NotFoundError');
  }

  async getDirectoryHandle(name) {
    throw new DOMException(name, 'NotFoundError');
  }

  async removeEntry(name) {
    if (name === VAULT_FILE) return;
    const files = Array.from(await this.members()).filter(([key]) => key !== name);
    await writeFileSet({ id: this.id, vault: this.vault, files });
  }

  async *entries() {
    yield* await this.members();
  }

  async resolve(handle) {
    for (const [key, member] of await this.members()) {
      if (await member.isSameEntry(handle).catch(() => false)) return [key];
    }
    return null;
  }

  // Accepts another FileSet, its vault handle, or a cloned { vault } from another tab's message.
  async isSameEntry(other) {
    const target = other?.vault ?? other;
    if (target?.kind !== 'file') return false;
    return this.vault.isSameEntry(target);
  }

  queryPermission(options) { return this.vault.queryPermission(options); }
  requestPermission(options) { return this.vault.requestPermission(options); }

  // Adds handles under unused keys. Keys held by existing bindings, including deleted memos,
  // are skipped so a new file is not mistaken for the removed one. Call under the storage lock.
  async add(handles, reserved = new Set()) {
    const members = await this.members();
    const added = [];
    const existing = [];
    for (const handle of handles) {
      let known = false;
      for (const member of members.values()) {
        if (await member.isSameEntry(handle).catch(() => false)) known = true;
      }
      if (known) {
        existing.push(handle);
        continue;
      }
      const key = uniqueKey(handle.name, key => members.has(key) || reserved.has(key) || key === VAULT_FILE);
      members.set(key, handle);
      added.push({ key, handle });
    }
    if (added.length) await writeFileSet({ id: this.id, vault: this.vault, files: Array.from(members) });
    return { added, existing };
  }
}

function uniqueKey(name, taken) {
  // A name such as ".md" has no stem; its copies become "(2).md" so the format stays recognizable.
  const dot = name.lastIndexOf('.');
  const stem = dot >= 0 ? name.slice(0, dot) : name;
  const extension = dot >= 0 ? name.slice(dot) : '';
  for (let index = 1; ; index++) {
    const key = index === 1 ? name : (stem ? `${stem} (${index})` : `(${index})`) + extension;
    if (!taken(key)) return key;
  }
}

// Asks for read and write access to the vault and then to each linked file, in order, from one
// click. Chrome accepts permission requests only for about five seconds after the click, so the
// remaining files are reported for the next click instead of failing. Returns the count left.
export async function requestFileSetAccess(set) {
  if (await set.vault.requestPermission({ mode: 'readwrite' }) !== 'granted') return { vault: false, remaining: -1 };
  const pending = [];
  for (const handle of (await set.members()).values()) {
    if (await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied') !== 'granted') pending.push(handle);
  }
  let remaining = pending.length;
  for (const handle of pending) {
    try {
      if (await handle.requestPermission({ mode: 'readwrite' }) === 'granted') remaining--;
    } catch (error) {
      if (error.name === 'SecurityError') break;
      if (error.name !== 'NotFoundError') throw error;
      remaining--;
    }
  }
  return { vault: true, remaining };
}

export async function fileSetAccessPending(set) {
  let count = 0;
  for (const handle of (await set.members()).values()) {
    if (await handle.queryPermission({ mode: 'readwrite' }).catch(() => 'denied') !== 'granted') count++;
  }
  return count;
}
