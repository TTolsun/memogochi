// Runs the desktop (Electron) shell against the unchanged extension/ sources.
// Usage: cd desktop && npm install && npm test   (or: node tests/desktop.cjs)
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { _electron } = require('playwright-core');

const desktop = path.resolve(__dirname, '../desktop');
const extension = path.resolve(__dirname, '../extension');

function electronPath() {
  try { return require(path.join(desktop, 'node_modules', 'electron')); }
  catch (error) { throw new Error('desktop 폴더에서 npm install을 실행하세요.', { cause: error }); }
}

async function launch(profile) {
  // Set MEMOGOCHI_TEST_EXE to exercise the packaged Windows app with the same temporary profiles.
  const packaged = process.env.MEMOGOCHI_TEST_EXE;
  const app = await _electron.launch({
    executablePath: packaged || electronPath(),
    args: packaged ? [] : [desktop],
    cwd: desktop,
    env: { ...process.env, MEMOGOCHI_USER_DATA: profile },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul'
  });
  const external = [];
  app.context().on('request', request => {
    if (/^(https?|wss?|ftp|file):/.test(request.url())) external.push(request.url());
  });
  const page = await app.firstWindow();
  page.setDefaultTimeout(15000);
  await page.waitForLoadState('domcontentloaded');
  await page.locator('#storage-start:visible, .workspace:visible, #lock-screen:visible').waitFor();
  if (await page.locator('#storage-start').isVisible()) await page.selectOption('#start-language', 'ko');
  return { app, page, external };
}

async function write(page, text) {
  if (!await page.locator('#memo-input').isVisible()) await page.click('#new-memo');
  await page.locator('#memo-input').fill(text);
  await page.locator('#memo-input').press('Control+Enter');
  await page.waitForFunction(t => document.querySelector('#detail-original').textContent === t, text);
}

async function checkShell(app, page) {
  assert.ok(page.url().startsWith('memogochi://app/'), page.url());
  assert.equal(await page.title(), '메모고치');
  const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
  const desktopPackage = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8'));
  assert.equal(desktopPackage.version, manifest.version, 'desktop/package.json version must follow manifest.json');
  // Electron links libasound at startup, and electron-builder's default deb depends omit it.
  assert.ok(desktopPackage.build.deb.depends.some(entry => /^libasound2t64 \| libasound2$/.test(entry)),
    'the deb package must depend on libasound2');
  const secure = await page.evaluate(() => ({
    secure: isSecureContext, picker: typeof showDirectoryPicker, locks: !!navigator.locks,
    subtle: !!crypto.subtle, chrome: typeof chrome !== 'undefined' && !!chrome.runtime?.id, node: typeof process
  }));
  assert.deepEqual(secure, { secure: true, picker: 'function', locks: true, subtle: true, chrome: false, node: 'undefined' });
  // Pages cannot fetch at all (connect-src 'none'), so probe the protocol from the main process.
  const probe = paths => app.evaluate(async ({ net }, paths) => Promise.all(paths.map(async name => {
    const response = await net.fetch('memogochi://app/' + name);
    return [name, response.status, response.headers.get('content-security-policy') || ''];
  })), paths);
  for (const [name, status] of await probe(['manifest.json', 'Manifest.JSON', 'background.js', '..%2Fdesktop%2Fmain.cjs', '%2e%2e/desktop/main.cjs']))
    assert.equal(status, 404, name + ' must not be served');
  const manifestPolicy = manifest.content_security_policy;
  const [[, homeStatus, homePolicy], [, sandboxStatus, sandboxPolicy]] = await probe(['index.html', 'plantuml-sandbox.html']);
  assert.deepEqual([homeStatus, homePolicy], [200, manifestPolicy.extension_pages]);
  assert.deepEqual([sandboxStatus, sandboxPolicy], [200, manifestPolicy.sandbox]);
  console.log('PASS  desktop shell: private secure origin, browser APIs present, no Node or chrome.* exposure');
}

async function checkNetwork(app, page, external) {
  // Isolate the navigation check from the beforeunload warning during draft recovery.
  await page.waitForFunction(() => !document.querySelector('#draft-status').textContent.includes('보관 중'));
  const seen = [];
  const server = http.createServer((req, res) => {
    seen.push(req.url); res.writeHead(200, { 'Access-Control-Allow-Origin': '*' }); res.end('ok');
  });
  await new Promise((resolve, reject) => { server.on('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const directive = await page.evaluate(async url => {
      const violation = new Promise(resolve => {
        addEventListener('securitypolicyviolation', e => resolve(e.effectiveDirective), { once: true });
        setTimeout(() => resolve('missing-event'), 3000);
      });
      try { await fetch(url); return 'unexpected-success'; } catch { return await violation; }
    }, base + '/blocked');
    assert.equal(directive, 'connect-src');
    // Navigation is not covered by connect-src. The shell keeps the window on its origin and hands
    // web links to the system browser; record that hand-off instead of opening a real browser.
    await app.evaluate(({ shell }) => {
      globalThis.openedExternally = [];
      shell.openExternal = async url => { globalThis.openedExternally.push(url); };
    });
    await page.evaluate(url => { location.href = url; }, base + '/navigate');
    await page.evaluate(url => { open(url); }, base + '/popup');
    await page.waitForTimeout(1000);
    assert.ok(page.url().startsWith('memogochi://app/'), page.url());
    assert.equal(app.windows().length, 1);
    assert.deepEqual(await app.evaluate(() => globalThis.openedExternally), [base + '/navigate', base + '/popup']);
    assert.deepEqual(seen, []);
    console.log('PASS  CSP and shell block network requests and off-origin navigation');
  } finally {
    server.closeAllConnections();
    await new Promise(resolve => server.close(resolve));
  }
  external.length = 0;
}

// The native folder dialog cannot be clicked from a test; answer it from the main process.
function stubDialog(app, folder) {
  return app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [folder] });
  }, folder);
}

function readDisk(folder) {
  return JSON.parse(fs.readFileSync(path.join(folder, 'jjokmun-vault.json'), 'utf8'));
}

// Folder mode keeps each new memo in its own Markdown file and links it from the vault.
function memoOnDisk(folder, text) {
  const record = readDisk(folder);
  return Object.values(record.payload.documents ?? {}).some(binding =>
    binding.path.endsWith('.md') && fs.readFileSync(path.join(folder, ...binding.path.split('/')), 'utf8') === text);
}

async function checkVaultAndSync(app, page, folder) {
  await page.locator('#storage-start:visible, .workspace:visible').waitFor();
  await stubDialog(app, folder);
  await page.locator('#choose-first-folder').click();
  await page.locator('.workspace:visible').waitFor();
  await require('./memo-zoom.cjs').checkMemoZoom(page);
  await write(page, '데스크톱에서 쓴 첫 메모');
  const record = readDisk(folder);
  assert.equal(record.format, 2);
  assert.equal(record.mode, 'plain');
  assert.equal(record.appVersion, JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8')).version);
  assert.ok(memoOnDisk(folder, '데스크톱에서 쓴 첫 메모'), JSON.stringify(record.payload.documents));
  assert.deepEqual(fs.readdirSync(folder).filter(name => name.endsWith('.memogochi-tmp')), [], 'no temporary files may remain');
  console.log('PASS  native folder pick writes a format 2 vault with appVersion straight to disk');

  const shortcut = keyCode => app.evaluate(({ BrowserWindow }, keyCode) => {
    const contents = BrowserWindow.getAllWindows()[0].webContents;
    for (const type of ['keyDown', 'keyUp']) contents.sendInputEvent({ type, keyCode, modifiers: ['control'] });
  }, keyCode);
  await shortcut('N');
  await page.locator('.code-surface:has(#memo-input) .cm-content:focus').waitFor();
  await page.fill('#memo-input', '편집기 단축키 메모');
  await shortcut('S');
  await page.locator('.code-surface:has(#edit-input) .cm-content:focus').waitFor();
  await page.fill('#edit-input', '편집기 단축키 수정');
  await shortcut('S');
  await page.waitForFunction(() => document.querySelector('#detail-original').textContent === '편집기 단축키 수정');
  assert.ok(memoOnDisk(folder, '편집기 단축키 수정'));
  await shortcut('Tab');
  await page.waitForFunction(() => document.querySelector('#edit-input').value === '데스크톱에서 쓴 첫 메모');
  console.log('PASS  native Ctrl+N, Ctrl+S and Ctrl+Tab create, edit on disk and switch memos');

  const [second] = await Promise.all([
    app.waitForEvent('window'),
    // CDP key events skip before-input-event, so send the shortcut through Electron itself.
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.sendInputEvent({ type: 'keyDown', keyCode: 'N', modifiers: ['control', 'shift'] }))
  ]);
  second.setDefaultTimeout(15000);
  // The new window reopens the remembered folder from IndexedDB without another pick.
  await second.locator('.workspace:visible').waitFor();
  await write(page, '두 번째 창에도 보여야 하는 메모');
  await second.waitForFunction(() => document.body.textContent.includes('두 번째 창에도 보여야 하는 메모'));
  const locked = await Promise.all([page, second].map(p => p.evaluate(() =>
    // Waits instead of using ifAvailable: the other window may hold the lock while it refreshes.
    navigator.locks.request('jjokmun-storage', lock => !!lock))));
  assert.deepEqual(locked, [true, true]);
  await second.close();
  console.log('PASS  Ctrl+Shift+N window reopens the folder and shares BroadcastChannel sync and Web Locks');
}

async function checkNativeSafety(page, folder, outside) {
  const root = () => import('./vault.js').then(vault => vault.folderConnection().directory);
  const attempt = `async work => { try { await work(); return 'ok'; } catch (error) { return error.name; } }`;
  // This window writes and reads probe.md, so it remembers the file's size and time.
  await page.evaluate(async () => {
    const { folderConnection } = await import('./vault.js');
    const probe = await folderConnection().directory.getFileHandle('probe.md', { create: true });
    const writer = await probe.createWritable();
    await writer.write('첫 내용');
    await writer.close();
    await probe.getFile();
  });
  // Another program (an editor, a sync client, the Chrome extension) changes it afterwards.
  await new Promise(resolve => setTimeout(resolve, 50));
  fs.writeFileSync(path.join(folder, 'probe.md'), '다른 프로그램이 바꾼 내용입니다');
  const result = await page.evaluate(async ({ outside, attempt }) => {
    const outcome = (0, eval)(attempt);
    const { folderConnection } = await import('./vault.js');
    const root = folderConnection().directory;
    const probe = await root.getFileHandle('probe.md');
    const stale = await (async () => {
      const writer = await probe.createWritable();
      await writer.write('덮어쓰면 안 되는 내용');
      return outcome(() => writer.close());
    })();
    const seen = await (await probe.getFile()).text();
    const writer = await probe.createWritable();
    await writer.write('최신 내용');
    const fresh = await outcome(() => writer.close());
    const sub = await root.getDirectoryHandle('sub', { create: true });
    const nested = await sub.getFileHandle('x.md', { create: true });
    const scan = (await (await import('./folder.js')).scanFiles(root, new AbortController().signal)).files.map(file => file.path);
    return {
      stale, seen, fresh,
      parent: await outcome(() => root.getFileHandle('..')),
      slash: await outcome(() => root.getFileHandle('a/b')),
      outside: await outcome(async () => {
        const reply = await memogochiNative.read(outside);
        if (reply.error) throw new DOMException(reply.error.message, reply.error.name);
      }),
      resolve: await root.resolve(nested),
      foreign: await sub.resolve(root),
      scanned: ['probe.md', 'sub/x.md'].every(name => scan.includes(name))
    };
  }, { outside, attempt });
  assert.deepEqual(result, {
    stale: 'InvalidModificationError', seen: '다른 프로그램이 바꾼 내용입니다', fresh: 'ok',
    parent: 'TypeError', slash: 'TypeError', outside: 'NotAllowedError',
    resolve: ['sub', 'x.md'], foreign: null, scanned: true
  });
  assert.equal(fs.readFileSync(path.join(folder, 'probe.md'), 'utf8'), '최신 내용');
  assert.equal(fs.readFileSync(outside, 'utf8'), '밖에 있는 파일');
  assert.deepEqual(fs.readdirSync(folder).filter(name => name.endsWith('.memogochi-tmp')), []);
  console.log('PASS  native writes refuse stale overwrites, bad names and paths outside the picked folder');
}

async function checkRestart(profile, folder) {
  const { app, page } = await launch(profile);
  try {
    await page.locator('.workspace:visible').waitFor();
    await page.waitForFunction(() => document.body.textContent.includes('두 번째 창에도 보여야 하는 메모'));
    await write(page, '다시 실행한 뒤 쓴 메모');
    assert.ok(memoOnDisk(folder, '다시 실행한 뒤 쓴 메모'));
    // The document write can finish before the old draft has been removed.
    // Wait for the draft writer before closing this temporary profile.
    await page.waitForFunction(() => !document.querySelector('#draft-status').textContent.includes('보관 중'));
    console.log('PASS  restart reopens the last folder without asking again');
  } finally { await app.close(); }
}

async function checkDiagrams(page) {
  const mermaid = await page.evaluate(async () =>
    (await import('./ui/mermaid.js')).renderMermaid('graph TD\n  A[메모] --> B[답장]'));
  assert.match(mermaid, /^<svg[\s>]/);
  assert.ok(mermaid.includes('답장'));
  const plantuml = await page.evaluate(async () =>
    (await import('./ui/plantuml.js')).renderPlantuml('@startuml\nAlice -> Bob : 안녕\n@enduml'));
  const svg = typeof plantuml === 'string' ? plantuml : plantuml?.svg;
  assert.match(svg, /<svg[\s>]/);
  assert.ok(svg.includes('안녕'));
  const frames = await page.evaluate(() => [...document.querySelectorAll('iframe')].map(frame => ({
    src: new URL(frame.src).pathname, sandbox: frame.getAttribute('sandbox')
  })));
  assert.ok(frames.some(frame => frame.src === '/plantuml-sandbox.html'));
  console.log('PASS  Mermaid and PlantUML render inside opaque-origin sandbox frames');
}

// The desktop app asks where to save a backup before reporting it exported (#73): cancelling the
// save dialog leaves no file and no success message.
async function checkBackupExport(app, page, temporary) {
  const target = path.join(temporary, '백업.json');
  const password = 'test-only-desktop-backup';
  const exportWith = async answer => {
    await app.evaluate(({ dialog }, answer) => { dialog.showSaveDialog = async () => answer; }, answer);
    await page.locator('#export-backup').click();
    await page.locator('#backup-password').fill(password);
    await page.locator('#backup-password-confirm').fill(password);
    await page.locator('#backup-password-submit').click();
    await page.locator('#backup-password-dialog').waitFor({ state: 'hidden', timeout: 30000 });
  };
  await page.locator('#open-settings').click();
  await page.evaluate(() => { document.querySelector('#settings-status').textContent = ''; });
  await exportWith({ canceled: true, filePath: '' });
  assert.equal(await page.locator('#settings-status').textContent(), '', 'a cancelled save reports nothing');
  assert.equal(fs.existsSync(target), false);
  await exportWith({ canceled: false, filePath: target });
  await page.locator('#settings-status').getByText('암호화 백업을 내보냈어요.').waitFor();
  const backup = JSON.parse(fs.readFileSync(target, 'utf8'));
  assert.equal(backup.format, 'memo-alley-encrypted');
  await page.keyboard.press('Escape');
  await page.locator('#settings-dialog').waitFor({ state: 'hidden' });
  console.log('PASS  desktop backup export writes the chosen file before reporting success');
}

async function memos(page) {
  return page.evaluate(async () => (await (await import('./vault.js')).transact()).memos);
}

// Drops real disk files on the memo field. Files set on a file input carry their paths,
// as files dragged from the system file manager do; synthetic File objects would not.
async function dropFiles(page, files) {
  await page.evaluate(() => {
    const input = Object.assign(document.createElement('input'), { type: 'file', multiple: true, id: 'test-drop-source', hidden: true });
    document.body.append(input);
  });
  await page.locator('#test-drop-source').setInputFiles(files);
  return page.evaluate(() => {
    const input = document.querySelector('#test-drop-source');
    const transfer = new DataTransfer();
    for (const file of input.files) transfer.items.add(file);
    input.remove();
    const target = [...document.querySelectorAll('#desk .cm-content')].find(node => node.getClientRects().length);
    const over = new DragEvent('dragover', { dataTransfer: transfer, bubbles: true, cancelable: true });
    target.dispatchEvent(over);
    const drop = new DragEvent('drop', { dataTransfer: transfer, bubbles: true, cancelable: true });
    target.dispatchEvent(drop);
    return over.defaultPrevented && drop.defaultPrevented;
  });
}

async function checkFileMode(temporary) {
  const profile = path.join(temporary, 'file-mode-profile');
  const saved = path.join(temporary, '저장');
  const documents = path.join(temporary, '문서');
  const elsewhere = path.join(temporary, '다른 곳');
  for (const folder of [saved, documents, elsewhere]) fs.mkdirSync(folder);
  const vault = path.join(saved, '메모고치.json');
  const independent = path.join(elsewhere, 'source.js');
  fs.writeFileSync(independent, 'let n = 1;\r\n');
  if (process.platform !== 'win32') fs.chmodSync(independent, 0o775);
  fs.writeFileSync(path.join(documents, '계획.md'), '# 계획\n\n첫 계획\n');
  fs.writeFileSync(path.join(documents, '연결 안 함.md'), '이 파일은 고르지 않았습니다\n');
  fs.writeFileSync(path.join(elsewhere, '계획.md'), '# 다른 계획\n');
  fs.writeFileSync(path.join(elsewhere, '끌어온 메모.md'), '끌어다 놓은 메모\n');

  let { app, page, external } = await launch(profile);
  try {
    await page.locator('#create-vault-file').waitFor();
    await app.evaluate(({ dialog }, vault) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: vault });
    }, vault);
    await page.locator('#create-vault-file').click();
    await page.locator('.workspace:visible').waitFor();
    assert.equal(await page.evaluate(async () => (await import('./vault.js')).folderConnection().directory.fileSet), true);
    assert.equal(JSON.parse(fs.readFileSync(vault, 'utf8')).format, 2);
    await stubDialog(app, independent);
    await page.keyboard.press('Control+o');
    await page.locator('#external-tabs [aria-current]').waitFor();
    await page.locator('#edit-form .tok-keyword').waitFor();
    await page.click('#open-find');
    await page.click('#find-regex');
    await page.fill('#find-text', 'n = [0-9]+');
    await page.locator('#find-results').waitFor({ state: 'hidden' });
    await page.click('#find-tabs');
    await page.locator('#find-results button').click({ timeout: 5000 });
    assert.equal(await page.locator('#edit-input').evaluate(node =>
      node.value.slice(node.selectionStart, node.selectionEnd)), 'n = 1');
    assert.equal(await page.inputValue('#edit-input'), 'let n = 1;\n');
    await page.click('#external-tabs button:last-child');
    assert.equal(await page.isVisible('#desk-body'), true);
    assert.deepEqual(fs.readdirSync(saved), ['메모고치.json']);
    const copy = path.join(elsewhere, 'standalone.txt');
    fs.writeFileSync(copy, 'before');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, copy);
    await page.keyboard.press('Control+o');
    await page.locator('#external-tabs [aria-current]').waitFor();
    await page.fill('#edit-input', 'new contents');
    await page.evaluate(async () => {
      const handle = await showSaveFilePicker({ id: 'external-editor' });
      if (await (await handle.getFile()).text() !== 'before') throw new Error('Picker truncated the target');
    });
    await page.click('#file-options > summary');
    await page.click('#external-save-as');
    await page.locator('#external-tabs [aria-current]', { hasText: 'standalone.txt' }).waitFor();
    assert.equal(fs.readFileSync(copy, 'utf8'), 'new contents');
    await page.click('#external-tabs button:last-child');
    await page.locator('#memo-form .cm-content:focus').waitFor();
    console.log('PASS  desktop Save As leaves the target intact until commit');
    // A new memo stays inside the vault file; file mode never creates files on its own.
    await page.locator('#memo-input').fill('저장 파일 안의 메모');
    await page.locator('#memo-save').click();
    await page.waitForFunction(() => document.querySelector('#detail-original').textContent === '저장 파일 안의 메모');
    assert.equal((await memos(page)).length, 1);
    assert.deepEqual(fs.readdirSync(saved), ['메모고치.json']);
    assert.match(fs.readFileSync(vault, 'utf8'), /저장 파일 안의 메모/);
    console.log('PASS  desktop file mode creates the vault file from the save dialog and keeps memos inside it');
    const occupied = path.join(elsewhere, 'occupied.md');
    fs.writeFileSync(occupied, 'untouched');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, occupied);
    await page.click('#memo-markdown');
    await page.locator('#detail-status').filter({ hasText: '이미 있습니다' }).waitFor();
    assert.equal(fs.readFileSync(occupied, 'utf8'), 'untouched');
    assert.match(fs.readFileSync(vault, 'utf8'), /저장 파일 안의 메모/);
    console.log('PASS  Markdown picker leaves a nonempty destination and vault body intact');

    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
    }, independent);
    const initialVault = fs.readFileSync(vault);
    await page.evaluate(async () => {
      const [handle] = await showOpenFilePicker({ id: 'external-editor', multiple: true });
      const { readExternalFile, saveExternalFile } = await import('./external-file.js');
      await saveExternalFile(await readExternalFile(handle), 'let n = 2;\n');
    });
    assert.equal(fs.readFileSync(independent, 'utf8'), 'let n = 2;\r\n');
    if (process.platform !== 'win32') assert.equal(fs.statSync(independent).mode & 0o777, 0o775);
    // Simulate Windows holding the file while another writer completes a save.
    await app.evaluate((_, target) => {
      const io = process.getBuiltinModule('fs').promises;
      const rename = io.rename;
      io.rename = async (from, to) => {
        if (to !== target) return rename(from, to);
        io.rename = rename;
        await io.writeFile(target, 'changed during retry');
        throw Object.assign(new Error('busy'), { code: 'EBUSY' });
      };
    }, fs.realpathSync.native(independent));
    const conflict = await page.evaluate(async file => {
      const { value } = await memogochiNative.read(file);
      const result = await memogochiNative.write(file, new Uint8Array([65]), { size: value.size, mtimeMs: value.mtimeMs });
      return result.error?.name;
    }, independent);
    assert.equal(conflict, 'InvalidModificationError');
    assert.equal(fs.readFileSync(independent, 'utf8'), 'changed during retry');
    assert.deepEqual(fs.readFileSync(vault), initialVault);
    assert.ok(!fs.readFileSync(path.join(profile, 'grants.json'), 'utf8').includes('source.js'));
    console.log('PASS  external file edits leave vault and persistent grants untouched');

    const searchRoot = path.join(temporary, 'search-only');
    const sample = path.join(searchRoot, 'sub', 'example.txt');
    fs.mkdirSync(path.dirname(sample), { recursive: true });
    fs.writeFileSync(sample, 'before\r\n');
    const grants = fs.readFileSync(path.join(profile, 'grants.json'));
    await stubDialog(app, searchRoot);
    await page.evaluate(async () => {
      const root = await showDirectoryPicker({ id: 'folder-search', mode: 'readwrite' });
      const { readExternalFile, saveExternalFile } = await import('./external-file.js');
      for await (const dir of root.values()) {
        for await (const handle of dir.values()) {
          const file = await readExternalFile(handle);
          await saveExternalFile(file, file.text.replace('before', 'after'));
        }
      }
    });
    assert.equal(fs.readFileSync(sample, 'utf8'), 'after\r\n');
    assert.deepEqual(fs.readFileSync(path.join(profile, 'grants.json')), grants);
    console.log('PASS  desktop recursive folder search writes only with a window-scoped grant');

    const large = path.join(searchRoot, 'large.txt');
    const size = (process.env.MEMOGOCHI_LARGE_TEST ? 101 : 5) * 1024 * 1024;
    fs.writeFileSync(large, Buffer.alloc(size, 65));
    await stubDialog(app, large);
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, large);
    const lengths = await page.evaluate(async () => {
      const [handle] = await showOpenFilePicker({ id: 'external-editor' });
      const { readExternalFile, saveExternalFile } = await import('./external-file.js');
      const file = await readExternalFile(handle);
      const saved = await saveExternalFile(file, file.text + '끝');
      const target = await showSaveFilePicker({ id: 'external-editor' });
      return [file.text.length, saved.text.length, (await target.getFile()).size, (await target.getMetadata()).size];
    });
    assert.deepEqual(lengths, [size, size + 1, size + 3, size + 3]);
    assert.ok(fs.readFileSync(large).equals(Buffer.concat([Buffer.alloc(size, 65), Buffer.from('끝')])));
    await stubDialog(app, searchRoot);
    const folderResult = await page.evaluate(async () => {
      const root = await showDirectoryPicker({ id: 'folder-search', mode: 'readwrite' });
      const { standaloneHandle } = await import('./native-fs.js');
      for await (const child of root.values()) {
        if (child.name !== 'large.txt') continue;
        const independent = standaloneHandle(child);
        const result = await child.getFile().then(() => 'unexpected', error => error.name);
        return [result, (await independent.getFile()).size];
      }
    });
    assert.deepEqual(folderResult, ['QuotaExceededError', size + 3]);
    assert.deepEqual(fs.readFileSync(path.join(profile, 'grants.json')), grants);
    console.log('PASS  desktop large standalone files, chunked read and atomic write, bounded folder search');

    await stubDialog(app, path.join(documents, '계획.md'));
    await page.keyboard.press('Control+o');
    await page.locator('#external-tabs [aria-current]').waitFor();
    await page.fill('#edit-input', '연결 전 작성본');
    await page.locator('#memo-tabs > [data-token] button:first-child').first().click();
    await app.evaluate(({ dialog }, files) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: files });
    }, [path.join(documents, '계획.md'), path.join(elsewhere, '계획.md')]);
    await page.locator('#import-files').click();
    await page.locator('#home-status').filter({ hasText: '파일 2개를 연결해' }).waitFor();
    let current = await memos(page);
    assert.equal(current.find(memo => memo.documentPath === '계획.md').text, '# 계획\n\n첫 계획\n');
    assert.equal(current.find(memo => memo.documentPath === '계획 (2).md').text, '# 다른 계획\n');
    assert.ok(!current.some(memo => memo.text.includes('고르지 않았습니다')));
    const firstId = current.find(memo => memo.documentPath === '계획.md').id;
    await page.locator('.archive-entry[data-memo-id="' + firstId + '"]').click();
    await page.locator('#edit-form .cm-content:focus').waitFor();
    assert.equal(await page.inputValue('#edit-input'), '연결 전 작성본');
    await page.fill('#archive-search', '첫 계획');
    await page.locator('.archive-entry[data-hit="첫 계획"]').click();
    await page.locator('#edit-form .cm-content:focus').waitFor();
    assert.equal(await page.inputValue('#edit-input'), '연결 전 작성본');
    assert.equal(await page.locator('#memo-tabs [data-token="id:' + firstId + '"]').count(), 0);
    await page.fill('#archive-search', '');
    await page.click('#external-tabs button:last-child');
    await page.click('#external-discard');
    await page.locator('#external-tabs .memo-tab').waitFor({ state: 'detached' });
    // Picking a file grants that file only, not its folder.
    const sibling = await page.evaluate(async file => (await memogochiNative.read(file)).error?.name, path.join(documents, '연결 안 함.md'));
    assert.equal(sibling, 'NotAllowedError');
    console.log('PASS  desktop open dialog links files in place and grants only the picked files');

    await page.locator('#home-status').evaluate(node => { node.textContent = ''; });
    // FileSet assigns distinct keys to identically named files. Resolve the
    // actual dropped handle, keeping the other file open in the same strip.
    const linked = path.join(elsewhere, '계획.md');
    const unlinked = path.join(elsewhere, '끌어온 메모.md');
    assert.equal(await dropFiles(page, [linked, unlinked, linked]), true);
    await page.waitForFunction(() => document.querySelector('#edit-input').value === '# 다른 계획\n');
    await page.locator('#edit-form .cm-content:focus').waitFor();
    assert.equal(await page.locator('#external-tabs .memo-tab').count(), 1);
    assert.equal(await page.locator('#memo-tabs [aria-current]').count(), 1);
    const editor = await page.locator('#edit-form .cm-editor').elementHandle();
    assert.equal(await dropFiles(page, [unlinked]), true);
    await page.locator('#external-tabs [aria-current]').waitFor();
    assert.ok(await editor.evaluate(node => node === document.querySelector('#edit-form .cm-editor')));
    assert.equal(await page.locator('#external-workspace, #external-input').count(), 0);
    await page.locator('#desk #edit-form .cm-content:focus').waitFor();
    assert.equal(await page.locator('dialog[open]').count(), 0);
    assert.equal(await page.isVisible('#desk-body'), true);
    assert.equal(await page.inputValue('#edit-input'), '끌어다 놓은 메모\n');
    assert.equal((await memos(page)).length, 3);
    await page.fill('#edit-input', '제자리에서 고친 메모\n');
    await page.keyboard.press('Control+s');
    await page.locator('#external-tabs [data-dirty]').waitFor({ state: 'detached' });
    assert.equal(fs.readFileSync(path.join(elsewhere, '끌어온 메모.md'), 'utf8'), '제자리에서 고친 메모\n');
    assert.deepEqual(fs.readdirSync(saved), ['메모고치.json']);
    assert.deepEqual(external, []);
  } catch (error) {
    // Avoid hiding a failed assertion behind a native unsaved-work prompt.
    page.on('dialog', () => {});
    await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1; });
    throw error;
  } finally { await app.close(); }

  ({ app, page } = await launch(profile));
  try {
    await page.locator('.workspace:visible').waitFor();
    await page.locator('.archive-entry').filter({ hasText: '다른 계획' }).waitFor();
    const reopened = await memos(page);
    assert.equal(reopened.length, 3);
    assert.equal(await page.evaluate(async file => (await memogochiNative.query(file)).value, independent), 'denied');
    assert.equal(reopened.find(memo => memo.documentPath === '계획 (2).md').text, '# 다른 계획\n');
    assert.ok(!reopened.some(memo => memo.documentPath === '끌어온 메모.md'));
    assert.equal(await page.evaluate(async file => (await memogochiNative.query(file)).value,
      path.join(elsewhere, '끌어온 메모.md')), 'denied');
    console.log('PASS  restart reopens the file mode vault and its linked files without asking again');
  } finally { await app.close(); }
}

async function checkUnload(app, page, outside) {
  await stubDialog(app, outside);
  await page.keyboard.press('Control+o');
  await page.locator('#external-tabs [aria-current]').waitFor();
  await page.fill('#edit-input', '외부 파일의 저장하지 않은 내용');
  await page.locator('#memo-tabs > [data-token] button:first-child').first().click();
  // Chromium also reports a beforeunload event to Playwright. Electron answers
  // it synchronously, so Playwright must not try to auto-accept it again.
  const handledByElectron = () => {};
  page.on('dialog', handledByElectron);
  // Exercise the real Electron close/reload hooks without opening a system modal.
  await app.evaluate(({ dialog }) => {
    globalThis.warnings = [];
    dialog.showMessageBoxSync = (_window, options) => {
      globalThis.warnings.push(options);
      return globalThis.warnings.length === 1 ? 0 : 1;
    };
  });
  await app.evaluate(({ BrowserWindow }) => new Promise((resolve, reject) => {
    const win = BrowserWindow.getAllWindows()[0];
    const timeout = setTimeout(() => reject(new Error('Missing unload warning')), 8000);
    win.webContents.once('will-prevent-unload', () => {
      clearTimeout(timeout);
      resolve();
    });
    win.close();
  }));
  await page.click('#external-tabs button:first-child');
  assert.equal(await page.inputValue('#edit-input'), '외부 파일의 저장하지 않은 내용');
  const loaded = page.waitForEvent('load');
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload());
  await loaded;
  page.off('dialog', handledByElectron);
  await page.locator('.workspace:visible').waitFor();
  const warnings = await app.evaluate(() => globalThis.warnings);
  assert.equal(warnings.length, 2);
  for (const warning of warnings) {
    assert.deepEqual(warning.buttons, ['취소', '변경 사항 버리기']);
    assert.equal(warning.defaultId, 0);
    assert.equal(warning.cancelId, 0);
  }
  assert.equal(fs.readFileSync(outside, 'utf8'), '밖에 있는 파일');
  console.log('PASS  desktop cancel close preserves external edits, discard permits reload without a disk write');
}

async function run() {
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'memogochi-desktop-'));
  const profile = path.join(temporary, 'profile');
  const folder = path.join(temporary, '메모 폴더');
  const outside = path.join(temporary, 'outside.txt');
  fs.mkdirSync(folder);
  fs.writeFileSync(outside, '밖에 있는 파일');
  try {
    let session = await launch(profile);
    try {
      await checkShell(session.app, session.page);
      await checkVaultAndSync(session.app, session.page, folder);
      await checkNativeSafety(session.page, folder, outside);
      await checkDiagrams(session.page);
      await checkBackupExport(session.app, session.page, temporary);
      await checkUnload(session.app, session.page, outside);
      assert.deepEqual(session.external, [], 'no request may leave the app');
    } finally { await session.app.close(); }
    await checkRestart(profile, folder);
    await checkFileMode(temporary);
    session = await launch(profile);
    try {
      await checkNetwork(session.app, session.page, session.external); // last: Playwright keeps waiting on the refused navigation
    } finally { await session.app.close(); }
    console.log('PASS  no external requests during the desktop run');
  } finally {
    fs.rmSync(temporary, { recursive: true, force: true });
  }
}

if (require.main === module) run().catch(error => { console.error(error); process.exitCode = 1; });
async function editSharedMemo(profile, folder, original, updated) {
  const { app, page } = await launch(profile);
  try {
    await stubDialog(app, folder);
    await page.click('#choose-first-folder');
    await page.locator('#archive-list button').filter({hasText: original}).click();
    await page.fill('#edit-input', updated);
    await page.click('#edit-save');
    await page.locator('#detail-original').getByText(updated).waitFor({state: 'attached'});
    await page.click('#show-preview');
    await page.locator(':is(#detail-original, #detail-preview):visible').getByText(updated).waitFor();
  } finally { await app.close(); }
}

module.exports = { run, editSharedMemo, launch, stubDialog };
