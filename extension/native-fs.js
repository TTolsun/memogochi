import { t } from './language.js';
// Desktop storage: file and folder handles backed by the desktop app's native file system.
// They implement the part of FileSystemHandle that vault.js, folder.js, documents.js,
// vault-copy.js and file-set.js use, so the record format, Web Locks, scans and conflict checks
// are shared with the Chrome extension. Outside the desktop app `bridge` is undefined and this
// module changes nothing.
//
// Handles are stored in IndexedDB and posted on BroadcastChannel. Structured cloning keeps only
// their own fields, so readers pass stored values through reviveHandles() to get methods back.

const bridge = globalThis.memogochiNative;
export const nativeStorage = Boolean(bridge);

const separator = bridge?.platform === 'win32' ? '\\' : '/';
const caseless = bridge?.platform === 'win32' || bridge?.platform === 'darwin';
// What this window last read of each file. A write sends it so the desktop app can refuse to
// replace a file another program changed in between.
const lastRead = new Map();
const externalFiles = new WeakMap();
const IPC_CHUNK = 4 * 1024 * 1024;

function comparable(path) {
  return caseless ? path.toLowerCase() : path;
}

async function call(name, ...args) {
  const result = await bridge[name](...args);
  if (result?.error) throw new DOMException(result.error.message, result.error.name);
  return result?.value;
}

function child(parent, name) {
  if (typeof name !== 'string' || !name || name === '.' || name === '..' || /[/\\\0]/.test(name)
    || (separator === '\\' && /[:*?"<>|]/.test(name))) {
    throw new TypeError(t('올바르지 않은 파일 이름입니다: ') + name);
  }
  return parent.endsWith(separator) ? parent + name : parent + separator + name;
}

class NativeHandle {
  constructor(kind, path, name) {
    // Own fields survive structured cloning; reviveHandles() reads them back.
    this.nativeKind = kind;
    this.nativePath = path;
    this.kind = kind;
    this.name = name;
  }

  async isSameEntry(other) {
    const path = other?.nativePath;
    if (typeof path !== 'string') return false;
    return (other.nativeKind ?? other.kind) === this.kind && comparable(path) === comparable(this.nativePath);
  }

  queryPermission() { return call('query', this.nativePath); }
  // Desktop access comes from the native picker, so there is nothing to prompt for here.
  requestPermission() { return call('query', this.nativePath); }
}

class NativeWritable {
  #handle;
  #chunks = [];
  #closed = false;

  constructor(handle) { this.#handle = handle; }

  async write(data) {
    if (this.#closed) throw new TypeError(t('이미 닫힌 파일입니다.'));
    if (data && typeof data === 'object' && 'type' in data && !(data instanceof Blob)) {
      if (data.type !== 'write' || data.position !== undefined) throw new TypeError(t('지원하지 않는 쓰기 방식입니다.'));
      data = data.data;
    }
    if (typeof data === 'string') this.#chunks.push(new TextEncoder().encode(data));
    else if (data instanceof Blob) this.#chunks.push(new Uint8Array(await data.arrayBuffer()));
    else if (data instanceof ArrayBuffer) this.#chunks.push(new Uint8Array(data.slice(0)));
    else if (ArrayBuffer.isView(data)) this.#chunks.push(new Uint8Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength)));
    else throw new TypeError(t('저장할 내용이 올바르지 않습니다.'));
  }

  async close() {
    if (this.#closed) throw new TypeError(t('이미 닫힌 파일입니다.'));
    this.#closed = true;
    const bytes = this.#chunks.length === 1 ? this.#chunks[0] : new Uint8Array(await new Blob(this.#chunks).arrayBuffer());
    this.#chunks = [];
    const path = this.#handle.nativePath;
    const external = externalFiles.get(this.#handle);
    const expected = external ? external.expected : lastRead.get(comparable(path));
    let stats;
    if (external?.standalone && bytes.length > IPC_CHUNK) {
      const id = crypto.randomUUID();
      try {
        for (let offset = 0; offset < bytes.length; offset += IPC_CHUNK) {
          // slice rather than subarray so IPC never clones the entire backing store.
          const chunk = bytes.slice(offset, offset + IPC_CHUNK);
          stats = await call('write', path, chunk, expected ?? null, { id, offset, total: bytes.length });
        }
      } catch (error) {
        await call('write', path, new Uint8Array(), null, { id, abort: true }).catch(() => {});
        throw error;
      }
    } else {
      stats = await call('write', path, bytes, expected ?? null);
    }
    if (external) external.expected = stats;
    else lastRead.set(comparable(path), { size: stats.size, mtimeMs: stats.mtimeMs });
  }

  async abort() {
    this.#closed = true;
    this.#chunks = [];
  }
}

export class NativeFileHandle extends NativeHandle {
  constructor(path, name) { super('file', path, name); }

  async getMetadata() {
    const { size, mtimeMs } = await call('stat', this.nativePath);
    return { size, lastModified: Math.floor(mtimeMs) };
  }

  async getFile() {
    const external = externalFiles.get(this);
    if (external?.standalone) {
      const parts = [];
      let offset = 0, expected;
      do {
        const { bytes, size, mtimeMs } = await call('read', this.nativePath, Infinity, {
          offset, length: IPC_CHUNK, expected, batch: external.batch
        });
        expected = { size, mtimeMs };
        parts.push(new Blob([bytes]));
        offset += bytes.byteLength;
      } while (offset < expected.size);
      external.expected = expected;
      return new File(parts, this.name, { lastModified: Math.floor(expected.mtimeMs) });
    }
    const { bytes, size, mtimeMs } = await call('read', this.nativePath, external?.limit);
    if (external) external.expected = { size, mtimeMs };
    else lastRead.set(comparable(this.nativePath), { size, mtimeMs });
    return new File([bytes], this.name, { lastModified: Math.floor(mtimeMs) });
  }

  async createWritable() {
    await call('stat', this.nativePath);
    return new NativeWritable(this);
  }
}

// Folder operations keep their own limits and write guards. Opening a result in
// an independent tab creates a dedicated handle even when the path is shared.
export function standaloneHandle(handle, batch = false) {
  if (!(handle instanceof NativeFileHandle)) return handle;
  const copy = new NativeFileHandle(handle.nativePath, handle.name);
  externalFiles.set(copy, { standalone: true, batch });
  return copy;
}

export class NativeDirectoryHandle extends NativeHandle {
  constructor(path, name) { super('directory', path, name); }

  async getFileHandle(name, { create = false } = {}) {
    const path = child(this.nativePath, name);
    await call('openFile', path, create);
    return new NativeFileHandle(path, name);
  }

  async getDirectoryHandle(name, { create = false } = {}) {
    const path = child(this.nativePath, name);
    await call('openDirectory', path, create);
    return new NativeDirectoryHandle(path, name);
  }

  async removeEntry(name) {
    await call('remove', child(this.nativePath, name));
    lastRead.delete(comparable(child(this.nativePath, name)));
  }

  async *entries() {
    const search = externalFiles.get(this);
    for (const { name, kind } of await call('list', this.nativePath, Boolean(search))) {
      const path = child(this.nativePath, name);
      const handle = kind === 'directory' ? new NativeDirectoryHandle(path, name) : new NativeFileHandle(path, name);
      if (search) externalFiles.set(handle, { limit: search.limit });
      yield [name, handle];
    }
  }

  async *keys() {
    for await (const [name] of this.entries()) yield name;
  }

  async *values() {
    for await (const [, handle] of this.entries()) yield handle;
  }

  [Symbol.asyncIterator]() { return this.entries(); }

  async resolve(other) {
    const path = other?.nativePath;
    if (typeof path !== 'string') return null;
    const root = comparable(this.nativePath.endsWith(separator) ? this.nativePath : this.nativePath + separator);
    if (comparable(path) === comparable(this.nativePath)) return [];
    if (!comparable(path).startsWith(root)) return null;
    return path.slice(root.length).split(separator).filter(Boolean);
  }
}

function handleFrom(picked, kind) {
  return kind === 'directory' ? new NativeDirectoryHandle(picked.path, picked.name) : new NativeFileHandle(picked.path, picked.name);
}

// Restores handle objects inside values read back from IndexedDB or BroadcastChannel.
export function reviveHandles(value, seen = new Set()) {
  if (!bridge || !value || typeof value !== 'object' || value instanceof NativeHandle || seen.has(value)) return value;
  if (typeof value.nativePath === 'string' && (value.nativeKind === 'file' || value.nativeKind === 'directory')) {
    return handleFrom({ path: value.nativePath, name: value.name }, value.nativeKind);
  }
  if (Object.getPrototypeOf(value) !== Object.prototype && !Array.isArray(value)) return value;
  seen.add(value);
  for (const key of Object.keys(value)) value[key] = reviveHandles(value[key], seen);
  return value;
}

function cancelled() {
  return new DOMException(t('선택을 취소했습니다.'), 'AbortError');
}

if (bridge) {
  window.showDirectoryPicker = async ({ id } = {}) => {
    const external = id === 'folder-search';
    const picked = await call('pickDirectory', { external });
    if (!picked) throw cancelled();
    const directory = handleFrom(picked, 'directory');
    if (external) {
      const { MAX_DOCUMENT_BYTES } = await import('./documents.js');
      externalFiles.set(directory, { limit: MAX_DOCUMENT_BYTES });
    }
    return directory;
  };
  window.showOpenFilePicker = async ({ multiple = false, types, id } = {}) => {
    const external = id === 'external-editor';
    const picked = await call('pickFiles', { multiple, types, external });
    if (!picked.length) throw cancelled();
    const handles = picked.map(file => handleFrom(file, 'file'));
    if (external) for (const handle of handles) externalFiles.set(handle, { standalone: true });
    return handles;
  };
  window.showSaveFilePicker = async ({ suggestedName, types, id } = {}) => {
    // A backup goes outside the storage location, like a file saved from the editor: the target is
    // created if missing but not truncated, and no lasting access is recorded for it.
    const external = id === 'external-editor' || id === 'backup';
    const picked = await call('pickSave', { suggestedName, types, external, markdown: id === 'memo-markdown' });
    if (!picked) throw cancelled();
    const handle = handleFrom(picked, 'file');
    if (external) externalFiles.set(handle, { standalone: true });
    return handle;
  };
  // Dropped files carry their path in the desktop app; dropping one grants access to that file.
  DataTransferItem.prototype.getAsFileSystemHandle = async function ({ external = false } = {}) {
    if (this.kind !== 'file') return null;
    const file = this.getAsFile();
    const path = file && bridge.pathForFile(file);
    if (!path) return null;
    const picked = await call('grantDropped', path, external);
    return picked ? handleFrom(picked, 'file') : null;
  };
}
