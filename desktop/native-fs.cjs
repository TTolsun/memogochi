'use strict';

// Main-process half of the desktop storage. The page asks for file operations by absolute path;
// every path must stay inside a folder or file the user picked in a native dialog (or dropped
// on the window). Picks are remembered in userData/grants.json so a restart reopens the last
// vault without asking again, the way a desktop app is expected to behave.

const { app, dialog, ipcMain, BrowserWindow } = require('electron');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const MAX_GRANTS = 500;
const RENAME_ATTEMPTS = 8;
const caseless = process.platform === 'win32' || process.platform === 'darwin';

let grants;
let grantsFile;
// Independent file access belongs to the picking window, never grants.json.
const editorFiles = new WeakMap();
const searchRoots = new WeakMap();
const writeBuffers = new WeakMap();

// Transfer large files across the isolated preload bridge in bounded messages.
// No path on disk changes until all bytes are present and the normal atomic
// writer can recheck the destination. Keep concurrent saves separate.
function receive(window, target, bytes, { id, offset, total, abort }) {
  if (!writeBuffers.has(window)) writeBuffers.set(window, new Map());
  const pending = writeBuffers.get(window);
  const current = pending.get(id);
  pending.delete(id);
  if (current) clearTimeout(current.timer);
  if (abort) return null;
  if (typeof id !== 'string' || !Number.isSafeInteger(total) || total <= 0 || !bytes.byteLength ||
      offset !== (current?.size ?? 0) || offset + bytes.byteLength > total ||
      (current && (current.target !== target || current.total !== total))) {
    throw new Refusal('InvalidModificationError', '파일 전송 순서가 올바르지 않습니다.');
  }
  const chunks = current?.chunks ?? [];
  chunks.push(bytes);
  const size = offset + bytes.byteLength;
  if (size === total) return chunks;
  // Release abandoned transfers after a renderer reload or crash.
  const timer = setTimeout(() => pending.delete(id), 60000).unref();
  pending.set(id, { target, chunks, total, size, timer });
  return null;
}

function inSearch(window, target) {
  const root = searchRoots.get(window);
  return Boolean(root && inside(root, target));
}

function key(target) {
  const resolved = path.resolve(target);
  return caseless ? resolved.toLowerCase() : resolved;
}

function loadGrants() {
  if (grants) return grants;
  grantsFile = path.join(app.getPath('userData'), 'grants.json');
  grants = [];
  try {
    const saved = JSON.parse(fs.readFileSync(grantsFile, 'utf8'));
    if (Array.isArray(saved)) grants = saved.filter(entry =>
      entry && typeof entry.path === 'string' && path.isAbsolute(entry.path) && (entry.kind === 'file' || entry.kind === 'directory'));
  } catch { /* No grants yet. */ }
  return grants;
}

async function grant(target, kind) {
  const list = loadGrants();
  const real = await fs.promises.realpath(target);
  const index = list.findIndex(entry => key(entry.path) === key(real));
  if (index >= 0) list.splice(index, 1);
  list.push({ path: real, kind });
  if (list.length > MAX_GRANTS) list.splice(0, list.length - MAX_GRANTS);
  const temporary = grantsFile + '.' + crypto.randomUUID() + '.tmp';
  await fs.promises.writeFile(temporary, JSON.stringify(list, null, 2));
  await fs.promises.rename(temporary, grantsFile);
  return real;
}

// Resolves symlinks in the deepest existing ancestor so a link inside a granted folder
// cannot lead outside it.
async function realTarget(target) {
  const rest = [];
  let current = path.resolve(target);
  for (;;) {
    try { return path.join(await fs.promises.realpath(current), ...rest.reverse()); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const parent = path.dirname(current);
      if (parent === current) throw error;
      rest.push(path.basename(current));
      current = parent;
    }
  }
}

function inside(root, target) {
  const relative = path.relative(key(root), key(target));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

async function allowed(target, window) {
  if (typeof target !== 'string' || !path.isAbsolute(target)) return false;
  const real = await realTarget(target).catch(() => null);
  if (!real) return false;
  if (editorFiles.get(window)?.has(key(real)) || inSearch(window, real)) return true;
  return loadGrants().some(entry => entry.kind === 'directory' ? inside(entry.path, real) : key(entry.path) === key(real));
}

class Refusal extends Error {
  constructor(name, message) { super(message); this.name = name; }
}

function domName(error) {
  if (error instanceof Refusal) return error.name;
  switch (error.code) {
    case 'ENOENT': return 'NotFoundError';
    case 'EISDIR': case 'ENOTDIR': return 'TypeMismatchError';
    case 'EACCES': case 'EPERM': case 'EROFS': return 'NotAllowedError';
    case 'ENOTEMPTY': case 'EEXIST': return 'InvalidModificationError';
    default: return 'UnknownError';
  }
}

async function guard(target, window) {
  if (!await allowed(target, window)) throw new Refusal('NotAllowedError', '이 위치에 접근할 권한이 없습니다. 폴더를 다시 선택해 주세요.');
}

function describe(stats) {
  return { kind: stats.isDirectory() ? 'directory' : 'file', size: stats.size, mtimeMs: stats.mtimeMs };
}

function toFilters(types) {
  if (!Array.isArray(types)) return [];
  return types.map(type => ({
    name: String(type?.description || '파일'),
    extensions: Object.values(type?.accept ?? {}).flat().map(ext => String(ext).replace(/^\./, '')).filter(Boolean)
  })).filter(filter => filter.extensions.length);
}

async function renameOver(source, target, expected, mode) {
  // Antivirus and sync clients briefly hold files open on Windows, which makes rename fail.
  for (let attempt = 1; ; attempt++) {
    // A competing writer may have changed the target during the retry delay.
    if (expected || mode !== undefined) {
      const current = await fs.promises.stat(target).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
      if (!current || (expected && (current.size !== expected.size || current.mtimeMs !== expected.mtimeMs))
        || (mode !== undefined && (current.mode & 0o777) !== mode)) {
        throw new Refusal('InvalidModificationError',
          '다른 프로그램이 ' + path.basename(target) + ' 파일을 먼저 바꿨습니다. 화면을 새로 고친 뒤 다시 저장해 주세요.');
      }
    }
    try { return await fs.promises.rename(source, target); }
    catch (error) {
      if (!['EPERM', 'EACCES', 'EBUSY'].includes(error.code) || attempt >= RENAME_ATTEMPTS) throw error;
      await new Promise(resolve => setTimeout(resolve, 25 * attempt));
    }
  }
}

const operations = {
  async pickDirectory(window, { external = false } = {}) {
    const result = await dialog.showOpenDialog(window, { properties: ['openDirectory', 'createDirectory'] });
    if (result.canceled || !result.filePaths[0]) return null;
    const real = external ? await fs.promises.realpath(result.filePaths[0]) : await grant(result.filePaths[0], 'directory');
    if (external && !window.isDestroyed()) searchRoots.set(window, real);
    return { path: real, name: path.basename(real) || real };
  },

  async pickFiles(window, { multiple = false, types, external = false } = {}) {
    const properties = ['openFile'];
    if (multiple) properties.push('multiSelections');
    if (external && process.platform === 'win32') properties.push('dontAddToRecent');
    const result = await dialog.showOpenDialog(window, { properties, filters: toFilters(types) });
    if (result.canceled) return [];
    const picked = [];
    for (const file of result.filePaths) {
      const real = external ? await fs.promises.realpath(file) : await grant(file, 'file');
      if (external && !window.isDestroyed()) {
        if (!editorFiles.has(window)) editorFiles.set(window, new Set());
        editorFiles.get(window).add(key(real));
      }
      picked.push({ path: real, name: path.basename(real) });
    }
    return picked;
  },

  async pickSave(window, { suggestedName, types, external = false, markdown = false } = {}) {
    const properties = ['createDirectory', 'showOverwriteConfirmation'];
    if (external && process.platform === 'win32') properties.push('dontAddToRecent');
    const result = await dialog.showSaveDialog(window, {
      defaultPath: suggestedName ? path.join(app.getPath('documents'), path.basename(String(suggestedName))) : undefined,
      filters: toFilters(types), properties
    });
    if (result.canceled || !result.filePath) return null;
    if (external || markdown) {
      // Never truncate a destination before the editor checks it. Create only
      // a missing file, so subsequent writes use the usual conflict checks.
      const target = result.filePath;
      await fs.promises.writeFile(target, '', { flag: 'wx', mode: 0o600 }).catch(error => {
        if (error.code !== 'EEXIST') throw error;
      });
      const real = await fs.promises.realpath(target);
      if (markdown) {
        await grant(real, 'file');
        return { path: real, name: path.basename(real) };
      }
      if (window.isDestroyed()) return null;
      if (!editorFiles.has(window)) editorFiles.set(window, new Set());
      editorFiles.get(window).add(key(real));
      return { path: real, name: path.basename(real) };
    }
    // Like Chrome's save picker, the chosen file starts empty; the app treats it as a new vault.
    await fs.promises.writeFile(result.filePath, '');
    const real = await grant(result.filePath, 'file');
    return { path: real, name: path.basename(real) };
  },

  // A file dropped on the window: the user chose it, so it is granted like a picked file.
  async grantDropped(window, target, external = false) {
    if (typeof target !== 'string' || !path.isAbsolute(target)) return null;
    const stats = await fs.promises.stat(target);
    if (!stats.isFile()) return null;
    const real = external ? await fs.promises.realpath(target) : await grant(target, 'file');
    if (external) {
      if (!editorFiles.has(window)) editorFiles.set(window, new Set());
      editorFiles.get(window).add(key(real));
    }
    return { path: real, name: path.basename(real) };
  },

  async query(window, target) {
    return await allowed(target, window) ? 'granted' : 'denied';
  },

  async stat(window, target) {
    await guard(target, window);
    return describe(await fs.promises.stat(target));
  },

  async read(window, target, limit = Infinity, range) {
    await guard(target, window);
    if ((range || Number.isFinite(limit)) && !(await fs.promises.stat(target)).isFile()) {
      throw new Refusal('TypeMismatchError', '일반 파일이 아닙니다.');
    }
    const handle = await fs.promises.open(target, 'r');
    try {
      const stats = await handle.stat();
      if (stats.isDirectory()) throw Object.assign(new Error(target), { code: 'EISDIR' });
      if (!stats.isFile()) throw new Refusal('TypeMismatchError', '일반 파일이 아닙니다.');
      if (stats.size > limit) throw new Refusal('QuotaExceededError', '파일 크기 제한을 초과했습니다.');
      if (range) {
        const { offset, length, expected } = range;
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > stats.size ||
            !Number.isSafeInteger(length) || length <= 0 || length > 8 * 1024 * 1024 ||
            (expected && (stats.size !== expected.size || stats.mtimeMs !== expected.mtimeMs))) {
          throw new Refusal('InvalidModificationError', '파일을 읽는 중 원본이 변경되었습니다.');
        }
        const bytes = Buffer.alloc(Math.min(length, stats.size - offset));
        let read = 0;
        while (read < bytes.length) {
          const { bytesRead } = await handle.read(bytes, read, bytes.length - read, offset + read);
          if (!bytesRead) throw new Refusal('InvalidModificationError', '파일을 끝까지 읽지 못했습니다.');
          read += bytesRead;
        }
        const latest = await handle.stat();
        if (stats.size !== latest.size || stats.mtimeMs !== latest.mtimeMs) {
          throw new Refusal('InvalidModificationError', '파일을 읽는 중 원본이 변경되었습니다.');
        }
        // A tab opened from a folder result keeps its own window-scoped
        // file grant, even after the next search changes the selected root.
        if (!offset && !range.batch && inSearch(window, target) && !window.isDestroyed()) {
          const real = await fs.promises.realpath(target);
          if (inSearch(window, real)) {
            if (!editorFiles.has(window)) editorFiles.set(window, new Set());
            editorFiles.get(window).add(key(real));
          }
        }
        return { ...describe(stats), bytes };
      }
      const bytes = await handle.readFile();
      return { ...describe(stats), bytes };
    } finally { await handle.close(); }
  },

  async list(window, target, search = false) {
    await guard(target, window);
    const entries = [];
    for (const entry of await fs.promises.readdir(target, { withFileTypes: true })) {
      let kind = entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : null;
      if (entry.isSymbolicLink()) {
        if (search) continue;
        const full = path.join(target, entry.name);
        // Links that lead outside the granted folder are left out of scans.
        if (!await allowed(full)) continue;
        const stats = await fs.promises.stat(full).catch(() => null);
        kind = stats?.isDirectory() ? 'directory' : stats?.isFile() ? 'file' : null;
      }
      if (kind) entries.push({ name: entry.name, kind });
    }
    return entries;
  },

  async openFile(window, target, create) {
    await guard(target);
    try {
      const stats = await fs.promises.stat(target);
      if (stats.isDirectory()) throw Object.assign(new Error(target), { code: 'EISDIR' });
      return describe(stats);
    } catch (error) {
      if (error.code !== 'ENOENT' || !create) throw error;
      await fs.promises.writeFile(target, '', { flag: 'wx' }).catch(error => { if (error.code !== 'EEXIST') throw error; });
      return describe(await fs.promises.stat(target));
    }
  },

  async openDirectory(window, target, create) {
    await guard(target);
    try {
      const stats = await fs.promises.stat(target);
      if (!stats.isDirectory()) throw Object.assign(new Error(target), { code: 'ENOTDIR' });
      return describe(stats);
    } catch (error) {
      if (error.code !== 'ENOENT' || !create) throw error;
      await fs.promises.mkdir(target).catch(error => { if (error.code !== 'EEXIST') throw error; });
      return describe(await fs.promises.stat(target));
    }
  },

  // Replaces the file in one rename so a crash or power loss never leaves half a vault.
  // `expected` is the size and time this window last read; if another program wrote the file
  // since, the write is refused instead of silently discarding that program's change.
  async write(window, target, bytes, expected, transfer) {
    await guard(target, window);
    // Write through symlinks: renaming over the link itself would replace it with a plain file.
    target = await realTarget(target);
    if (!(bytes instanceof Uint8Array)) throw new Refusal('TypeMismatchError', '저장할 내용이 올바르지 않습니다.');
    const chunks = transfer ? receive(window, target, bytes, transfer) : [bytes];
    if (!chunks) return null;
    const directory = path.dirname(target);
    const temporary = path.join(directory, '.' + path.basename(target) + '.' + crypto.randomUUID().slice(0, 8) + '.memogochi-tmp');
    // Keep execute and privacy bits on independently opened scripts and config files.
    const mode = process.platform !== 'win32' && (editorFiles.get(window)?.has(key(target)) || inSearch(window, target))
      ? (await fs.promises.stat(target)).mode & 0o777 : undefined;
    if (mode !== undefined) await fs.promises.access(target, fs.constants.W_OK);
    const handle = await fs.promises.open(temporary, 'wx', mode === undefined ? undefined : 0o600);
    try {
      try {
        for (const chunk of chunks) await handle.writeFile(chunk);
        // open() applies the process umask. Restore the original bits exactly.
        if (mode !== undefined) await handle.chmod(mode);
        await handle.sync();
      } finally { await handle.close(); }
      await renameOver(temporary, target, expected, mode);
    } catch (error) {
      await fs.promises.rm(temporary, { force: true }).catch(() => {});
      throw error;
    }
    return describe(await fs.promises.stat(target));
  },

  async remove(window, target) {
    await guard(target);
    const stats = await fs.promises.lstat(target);
    if (stats.isDirectory()) await fs.promises.rmdir(target);
    else await fs.promises.unlink(target);
    return true;
  }
};

function register(origin) {
  for (const [name, operation] of Object.entries(operations)) {
    ipcMain.handle('native-fs:' + name, async (event, ...args) => {
      // Only the app's own top-level pages may use the file system; sandbox frames never can.
      const frame = event.senderFrame;
      if (!frame || frame.parent || !frame.url.startsWith(origin + '/')) return { error: { name: 'SecurityError', message: '허용되지 않은 요청입니다.' } };
      try {
        return { value: await operation(BrowserWindow.fromWebContents(event.sender), ...args) };
      } catch (error) {
        return { error: { name: domName(error), message: error instanceof Refusal ? error.message : String(error.message || error) } };
      }
    });
  }
}

module.exports = { register, operations };
