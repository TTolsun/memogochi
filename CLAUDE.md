# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

`AGENTS.md` holds the repository guidelines (file roles, coding style, commit conventions). Read it first; this file adds commands and the cross-file architecture.

## What this is

메모고치 (memogochi) is an offline Chrome Manifest V3 extension for memos, replies, and a small pixel-art pet garden. There is no build step, bundler, linter, or formatter: Chrome loads `extension/` directly as browser ES modules. Load it via `chrome://extensions` → Developer mode → Load unpacked → `extension/`. After edits, close 메모고치 tabs, reload the extension card, then click the toolbar icon.

User-facing strings are Korean. Commit subjects are short Korean summaries.

## Commands

Node.js 24, run from `tests/`:

```powershell
cd tests
npm install                            # playwright-core
npx playwright-core install chromium   # or set MEMO_CHROME_PATH to an existing Chrome for Testing
npm test                               # node verify.cjs
```

- There is no per-test runner. `verify.cjs` runs the browser scenarios and calls other test modules from its `run()`. To focus on one area, call a module's exported `check*` function from a scratch script.
- `undo.cjs` imports `store.js`/`imports.js` straight into Node (no browser), so pure-logic checks for merge/undo can live there.
- `browser.cjs` prefers a sibling `../jjokmun` directory with a `manifest.json` over `../extension` when one exists.
- Tests launch headless Chromium with a temp profile (`ko-KR`, `Asia/Seoul`) and fail if any HTTP(S)/WS request leaves the extension. The suite also asserts the manifest has no `permissions`, `host_permissions`, or `chrome_url_overrides`; keep it that way.
- Tests stub `window.showDirectoryPicker` to return an OPFS directory (`selectFolder` in `browser.cjs`). Pass `?date=YYYY-MM-DD` to `index.html` to fake "today" (`app.js` honors it).

## Architecture

### Persistence layers

```
app.js / ui/*.js
   │  transact(change) / readPayload(change)
   ▼
vault.js   ── record format 2, revision/epoch CAS, encryption session, Web Locks
   │  readVaultFile / writeVaultFile
   ▼
folder.js  ── jjokmun-vault.json in the user-selected directory (File System Access API)
```

- **State model (`store.js`)**: `{ version: 1, memos, daily, props, pet?, shop?, business? }`. The last two fields preserve earlier bookshop records. `validateBackup` validates imported backups and plain vault state (`{ local: true }` lifts size caps). `selectDaily` deterministically picks the day's resurfaced memo (least recently shown, older than today).
- **Vault record (`vault.js`)**: `{ format: 2, revision, epoch, mode: 'plain'|'encrypted', payload | salt/iv/ciphertext }`. `payload` contains `state`, the import-undo journal in `undo`, and optional document links. `readVaultFile()` rejects any vault file without `format: 2`; `normalize()` wraps the bare state read from the legacy IndexedDB profile during migration (or an empty state when there is none).
- **Concurrency**: every read/write goes through `navigator.locks` (`jjokmun-storage`). Writes are optimistic: `readPayload` re-reads, applies `change`, and saves only if `revision` is unchanged, retrying up to `MAX_WRITE_ATTEMPTS`. `change` may run more than once, so it must be a pure mutation of the state it receives; return `false` to skip saving.
- **Locking**: `epoch` bumps on encrypt/decrypt/lock. A tab's in-memory `session` (derived key) is valid only for the matching `epoch` and folder; any mismatch throws `LockedError`. The module-level `generation` counter invalidates in-flight work after a lock or folder switch.
- **Directory handle** for the last selection is stored in a separate IndexedDB database (`jjokmun-folders`). New tabs and reloads reopen its existing vault when permission allows. Each tab keeps its own active connection. `useFolder` either opens an existing `jjokmun-vault.json` or creates one, and on first creation migrates the legacy IndexedDB `memo-alley` profile (`legacy-profile.js`). The written file is re-read and compared only when the legacy profile had a `state` record; `removeMigratedProfile` then aborts if that record changed, otherwise clears the `data` store and deletes the database. A legacy database with no `state` record is deleted without a file comparison, so do not store anything else in it.

### File mode

`file-set.js` defines `FileSet`, the storage location for file mode: one vault file picked or created by the user plus document files linked one by one. It implements the subset of `FileSystemDirectoryHandle` that `vault.js`, `folder.js` and `documents.js` use (`getFileHandle`, `entries`, `resolve`, `isSameEntry`, permissions), so the record format, locking and document scans are shared with folder mode. The vault file answers to `VAULT_FILE` (an empty file counts as missing); each linked file answers to a key made unique from its name. Membership is stored in the `file-sets` store of the `jjokmun-folders` IndexedDB (handles cannot go into the vault file) and is re-read on every scan so tabs agree. `canCreateFiles` is false, so new memos stay in the vault file; `importIntoFolder` links handles (`linkDocuments`) instead of copying. Chrome keeps each file's permission separately and accepts requests only for about 5 s after a click, so `requestFileSetAccess` asks in order and reports what is left. Folder handles throw when compared with a `FileSet`; compare locations through `sameLocation` in `vault.js`, and broadcast a set as its vault handle.

### Desktop app

`desktop/` is an Electron shell (Windows/Linux) that runs `extension/` unchanged; the desktop app is the main product and the extension is a secondary target sharing the same vault format. `main.cjs` serves `extension/` from the privileged `memogochi://app` scheme with the CSP strings read from `manifest.json` (sandbox pages get the sandbox policy and an opaque origin), hides `manifest.json`/`background.js`, answers `http`/`https`/`file` locally so nothing leaves the machine, and sends off-origin navigations and `window.open` to `shell.openExternal`. Storage goes through `extension/native-fs.js`: when `globalThis.memogochiNative` (from `desktop/preload.cjs`) exists it replaces `showDirectoryPicker`/`showOpenFilePicker`/`showSaveFilePicker` and `DataTransferItem.getAsFileSystemHandle` with native versions returning `NativeDirectoryHandle`/`NativeFileHandle`, which implement the same handle subset as `FileSet`. Their own fields (`nativeKind`, `nativePath`) survive structured cloning, so anything reading handles back from IndexedDB must pass them through `reviveHandles()` (done in `last-folder.js` and `draft-storage.js`). `desktop/native-fs.cjs` performs the I/O in the main process: every path must lie inside a picked or dropped location recorded in `userData/grants.json` (symlinks resolved), writes go to a temporary file and are renamed over the target, and a write is refused with `InvalidModificationError` when the file's size or mtime differs from what this window last read. Web Locks still serialize windows of the app; that mtime check is the only guard against other processes. Keep `desktop/package.json` `version` equal to `manifest.json`; `tests/desktop.cjs` (run with `cd desktop; npm test`) asserts it and drives the app with Playwright's `_electron`, stubbing `dialog.showOpenDialog` instead of the OPFS picker stub. Windows packages are built by `desktop/build/dist-win.cjs` (`npm run dist:win`, or `dist:win:release` which fails unless every file has a valid, timestamped signature); it signs with the certificate whose thumbprint is in `MEMOGOCHI_SIGN_SHA1` and builds unsigned when none is set (docs/code-signing.md).

### Multi-tab sync

`app.js` uses `BroadcastChannel('memo-alley')`. After a write it posts `{ type, directory }`; receivers compare handles with `isSameEntry` and `refresh()`. A `security` message drops the key and clears the UI. A 5 s interval also polls `vaultStatus()` for date rollover and lock changes. `clearSensitive()` is the one place that wipes rendered memo content; extend it when adding views that show memo text.

### Backups and imports

`crypto.js` (PBKDF2 + AES-GCM via WebCrypto) seals both the encrypted vault and exported backups; the `purpose` argument (`'vault'` vs `'backup'`) is bound into the AES-GCM additional data (`memo-alley:<purpose>:1:<salt>`) and sets the size limit, so a ciphertext of one kind cannot be opened as the other. Backup envelope format name is `memo-alley-encrypted`; keep accepting older backups. `imports.js` `mergeImport` returns a summary plus an undo journal stored in `payload.undo`; `undoImport` reverses it only where data is unchanged since import.

### Folder documents and copies

`documents.js` links memos to `.md`/`.txt`/`.puml`/`.mmd` files in the vault folder (`scanFiles` in `folder.js` walks the tree). `payload.documents` maps memo id to `{ path, hash, size }`; writes compare the SHA digest and throw `DocumentConflictError` when the file changed elsewhere. Paths are `/`-separated and reject empty, `.`, `..`, and `\` components. `vault-copy.js` copies an encrypted vault into a new empty folder as a plain vault plus document files: it first writes a `jjokmun-folder-copy` placeholder record (`COPY_FORMAT`) with a fingerprint so an interrupted copy can resume, then re-reads and verifies everything before writing the final format 2 record.

### Diagram rendering

Markdown uses vendored `markdown-it` with `html: false`. Mermaid and PlantUML run only inside the manifest `sandbox` pages (`mermaid-sandbox.html`, `plantuml-sandbox.html`), which have their own CSP (`'wasm-unsafe-eval'`, inline styles allowed). `ui/mermaid.js` and `ui/plantuml.js` talk to them through `postMessage` and receive SVG strings back. Vendored libraries live in `extension/vendor/` with license and provenance files; update those files together with the library.

### Pet garden

`pet.js` defines the care actions, elapsed-time updates, habit-based growth, and collection. `ui/pet.js` renders the garden and saves elapsed-time growth when the garden first shows the new form. `ui/pet-device.js` keeps a single `#pet-device`: collapsed, it sits in `#pet-dock` scaled down, `inert` and `aria-hidden`; expanded, it moves into `#pet-popover`. Closing keeps the screen mode and any unfinished ball game, and habit events run in both sizes. The last care pose stays until the next care action or a change in sleep, needs or form. Ordinary display updates calculate status from the last saved record. Decay rates are tuned for a few visits a day because the extension cannot notify; `tests/pet-visits.cjs` simulates visit rhythms (`node pet-visits.cjs` prints a table) and asserts them, so re-run it after changing rates. `care` counts check-ins (2 h since the last save), answered needs, the day's wish (`wishOf`, derived from seed and local date; `wishOn` records it), and memo care; reaching `CHERISH_CARE` for the stage adds the next form to the optional `cherished` list shown in the collection. The away greeting also uses the saved `tickAt` as the last visit. Backups include the pet and its collection. The bookshop validators in `shop.js` and `business.js` keep older records readable.

### Security constraints

The extension-page CSP is `default-src 'none'` with `script-src 'self'`, `style-src 'self'`, and `connect-src 'none'`: no inline scripts/styles, no network, no remote assets. Only the sandbox pages relax this, so keep untrusted rendering there. Render user text with DOM APIs (`textContent`), never `innerHTML`.

## Compatibility checklist

When changing persistence, keep working: legacy `memo-alley` IndexedDB migration, older JSON/encrypted backups, vault files written by earlier versions (format 2 record, optional `memo.createdAt`, optional `shop`), and multi-tab locking. Add regression coverage in `tests/` with synthetic memos.
