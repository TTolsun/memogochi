'use strict';

// Desktop shell for 메모고치. It serves extension/ unchanged from a private
// memogochi://app origin so the same File System Access, Web Locks,
// BroadcastChannel and IndexedDB code paths run as in the Chrome extension.

const { app, BrowserWindow, Menu, dialog, protocol, session, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const nativeFs = require('./native-fs.cjs');

const SCHEME = 'memogochi';
const HOST = 'app';
const ORIGIN = SCHEME + '://' + HOST;
const HOME = ORIGIN + '/index.html';
const ROOT = app.isPackaged
  ? path.join(process.resourcesPath, 'extension')
  : path.resolve(__dirname, '..', 'extension');

// The manifest stays the single source of truth for page policies.
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const PAGE_POLICY = manifest.content_security_policy.extension_pages;
const SANDBOX_POLICY = manifest.content_security_policy.sandbox;
const SANDBOX_PAGES = new Set(manifest.sandbox.pages.map(page => '/' + page));
const HIDDEN = new Set(['/manifest.json', '/background.js']);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2'
};

// Requests the app may make. Everything else (http, https, ws, ftp, file, ...) is cancelled,
// matching the extension's connect-src 'none' even for requests CSP does not cover.
const LOCAL = /^(memogochi|blob|data|devtools|chrome-devtools):/;

// Keep one profile folder however the executable is named or installed.
// MEMOGOCHI_USER_DATA lets tests run against a throwaway profile.
app.setPath('userData', process.env.MEMOGOCHI_USER_DATA || path.join(app.getPath('appData'), 'memogochi'));

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true, codeCache: true }
}]);

function resolveFile(url) {
  if (url.host !== HOST) return null;
  let pathname;
  try { pathname = decodeURIComponent(url.pathname); } catch { return null; }
  if (pathname === '/') pathname = '/index.html';
  // Windows and macOS file systems ignore case, so /Manifest.json must stay hidden too.
  if (HIDDEN.has(pathname.toLowerCase()) || pathname.includes('\0')) return null;
  const file = path.resolve(ROOT, '.' + pathname);
  return file.startsWith(ROOT + path.sep) ? { file, pathname } : null;
}

async function serve(request) {
  const url = new URL(request.url);
  const target = resolveFile(url);
  if (!target) return new Response('Not found', { status: 404 });
  let body;
  try { body = await fs.promises.readFile(target.file); }
  catch { return new Response('Not found', { status: 404 }); }
  const headers = {
    'Content-Type': TYPES[path.extname(target.file).toLowerCase()] || 'application/octet-stream',
    'Content-Security-Policy': SANDBOX_PAGES.has(target.pathname) ? SANDBOX_POLICY : PAGE_POLICY,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-cache'
  };
  // Sandbox pages have an opaque origin; their module scripts are CORS requests from "null".
  if (request.headers.get('origin') === 'null') headers['Access-Control-Allow-Origin'] = 'null';
  return new Response(body, { status: 200, headers });
}

function isExternal(url) {
  return /^(https?|mailto):/i.test(url);
}

function openWindow() {
  const window = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 360,
    minHeight: 480,
    title: '메모고치',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#f7f3ea',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: ['--memogochi-version=' + app.getVersion()],
      // Chromium's spellchecker downloads dictionaries from the network on Windows and Linux.
      spellcheck: false,
      webSecurity: true
    }
  });
  window.once('ready-to-show', () => window.show());
  const contents = window.webContents;
  // Electron blocks a cancelled beforeunload without showing Chrome's prompt.
  // Only an explicit discard overrides that veto, for both reload and close.
  contents.on('will-prevent-unload', event => {
    const korean = contents.getTitle() === '메모고치';
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning',
      title: contents.getTitle(),
      message: korean ? '저장하지 않은 변경 사항을 버리시겠습니까?' : 'Discard unsaved changes?',
      detail: korean ? '계속하면 저장하지 않은 내용이 사라질 수 있습니다.' : 'If you continue, unsaved work may be lost.',
      buttons: korean ? ['취소', '변경 사항 버리기'] : ['Cancel', 'Discard changes'],
      defaultId: 0,
      cancelId: 0
    });
    if (choice === 1) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    if (isExternal(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (event, url) => {
    // Node's URL reports "null" as the origin of custom schemes, so compare the prefix.
    if (url.startsWith(ORIGIN + '/')) return;
    event.preventDefault();
    if (isExternal(url)) shell.openExternal(url);
  });
  contents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta)) return;
    const key = input.key.toLowerCase();
    if (key === 'n' && input.shift) { event.preventDefault(); openWindow(); }
    else if (key === 'r' && !input.shift) { event.preventDefault(); contents.reload(); }
    else if (key === 'i' && input.shift && !app.isPackaged) { event.preventDefault(); contents.toggleDevTools(); }
  });
  window.loadURL(HOME + process.argv.filter(arg => arg.startsWith('--date=')).map(arg => '?date=' + arg.slice(7)).join('') + '#journal');
  return window;
}

const refuse = () => new Response('', { status: 403, statusText: 'offline' });

function lockDownSession(target) {
  target.setSpellCheckerEnabled(false);
  // will-navigate fires after Chromium has already sent a renderer-initiated request, and
  // webRequest is not guaranteed to see every request. Answering these schemes locally means
  // nothing loaded by a page can reach the network or the disk outside memogochi://.
  for (const scheme of ['http', 'https', 'file']) target.protocol.handle(scheme, refuse);
  target.webRequest.onBeforeRequest((details, callback) => callback({ cancel: !LOCAL.test(details.url) }));
  const allowed = new Set(['fileSystem', 'clipboard-sanitized-write']);
  target.setPermissionRequestHandler((contents, permission, callback, details) => {
    callback(allowed.has(permission) && details.requestingUrl?.startsWith(ORIGIN + '/'));
  });
  target.setPermissionCheckHandler((contents, permission, requestingOrigin) =>
    allowed.has(permission) && requestingOrigin === ORIGIN);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [window] = BrowserWindow.getAllWindows();
    if (!window) return openWindow();
    if (window.isMinimized()) window.restore();
    window.focus();
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    protocol.handle(SCHEME, serve);
    nativeFs.register(ORIGIN);
    lockDownSession(session.defaultSession);
    openWindow();
  });

  app.on('web-contents-created', (event, contents) => {
    contents.on('will-attach-webview', attach => attach.preventDefault());
  });

  app.on('window-all-closed', () => app.quit());
}
