import { editorField } from './ui/dom.js';
import { language, t, onLanguage, bindLanguage } from './language.js';
// Installs the desktop app's native pickers before any module asks for a folder.
import './native-fs.js';
import { localDate, validDate, emptyState, selectDaily, REPLY_LIMIT } from './store.js';
import { LockedError, ProfileMovedError, readPayload, saveMemoMarkdown, vaultStatus, dropVaultKey, lockVault, unlockVault, draftCodec } from './vault.js';
import { createTime, element, formatDate, longDate, memoExcerpt } from './ui/dom.js';
import { focusArchiveReturn, newestMemos, renderArchive, resetArchive, setArchiveOpen } from './ui/archive.js';
import { bindBackupDialogs } from './ui/backup-dialogs.js';
import { bindReplyDialog, findOriginalReply, replyEditKey } from './ui/reply-dialog.js';
import { DocumentConflictError, DocumentWriteError, folderConnection, copyVaultToFolder, importIntoFolder, inspectFolder, useFolder, reconnectFolder, relinkDocument, restoreStorage, moveProfileToFolder } from './vault.js';
import { FolderAccessError, readVaultFile } from './folder.js';
import { FileSet } from './file-set.js';
import { checkMemoSize, detectFormat, documentChanged, documentFormat, memoIdForHandle, unreadableDocuments, unreadableReasons } from './documents.js';
import { bindFolderFiles } from './ui/folder-files.js';
import { applyMemoCare, petHatched, petSubject, petView, PET_FORM_DETAILS } from './pet.js';
import { bindPet } from './ui/pet.js';
import { bindDocumentPreview } from './ui/document-preview.js';
import { bindEditorReturn } from './ui/editor-return.js';
import { bindMemoZoom } from './ui/memo-zoom.js';
import { bindReplyPreviews } from './ui/reply-previews.js';
import { watchMemoReading } from './ui/memo-reading.js';
import { openDraftStorage } from './draft-storage.js';
import { draftWriter } from './ui/draft-writer.js';
import { bindDetailSearch } from './ui/detail-search.js';
import { bindEditor, editorLayout } from './ui/editor.js';
import { threadPreferences } from './ui/thread-choices.js';
import { bindLinkSuggestions, indexMemoLinks } from './ui/memo-links.js';

const params = new URLSearchParams(location.search);
const launchEntry = location.protocol === 'chrome-extension:' && params.get('entry');
const sourceTab = Number(params.get('sourceTab'));
const quickMemo = launchEntry === 'quick';
const fromWorkTab = quickMemo || launchEntry === 'toolbar';
if (quickMemo) {
  document.body.classList.add('quick-memo');
  for (const id of ['pet', 'archive-toggle', 'memo-archive']) element(id).hidden = true;
  document.title = element('journal-title').textContent = '빠른 메모';
  element('memo-save').firstChild.textContent = '저장하고 돌아가기 ';
}
element('memo-return').hidden = launchEntry !== 'toolbar';

bindLanguage(() => {
  if (!workspaceReady) return;
  linkCache.clear();
  linkIndex = undefined;
  for (const id of ['home-status', 'detail-status', 'copy-status', 'pet-status', 'document-refresh-status']) {
    setStatus(id, '');
  }
  if (!element('toggle-document-source').hidden) documentPreview.showSource(!element('detail-original').hidden);
  renderStorageLabels();
  folderFiles.update(folderConnection());
  render(displayedDate);
});

const channel = new BroadcastChannel('memo-alley');
const requestedDate = params.get('date');
const today = () => validDate(requestedDate) ? requestedDate : localDate();
let state = emptyState();
let displayedDate;
let stopWatchingMemo;
let detailId;
let detailExpanded = false;
let linkedReply;
let returnFocus;
let deletionTarget;
let editBase;
let savingBase;
let editSession;
const replyDrafts = new Map();
const editDrafts = new Map();
const savedFolderReplies = new Map();
const pendingTextSaves = new Set();
const savedFolderMemos = new Map();
let captureReturn;
let folderDraftSaveNotice;
let pendingRefresh = Promise.resolve();
let pendingArchiveChoice;
let workspaceReady = false;
let mode;
let viewGeneration = 0;
let lockPending = false;
let renderedRevision = -1;
let writer;
let lastEditor;
const selections = new Map();
const creationIds = new Map();
// Unsaved new memos. #memo-input holds the one keyed by composeKey; the editor's other
// new-memo tabs keep their text in parkedMemos. A key is also its draft and creation id key.
let composeKey = 'memo';
const parkedMemos = new Map();
const workspace = document.querySelector('.workspace');
bindMemoZoom(workspace);
let linkIndex;
const linkCache = new Map();
function memoLinks() {
  return linkIndex ??= indexMemoLinks(state.memos, linkCache);
}
const clearLinkSuggestions = ['memo', 'edit'].map(kind => bindLinkSuggestions(
  element(kind + '-input'), element(kind + '-link-options'), () => workspaceReady ? memoLinks() : undefined
));
const header = document.querySelector('.site-header');
const replyDialog = bindReplyDialog(change, () => writer?.schedule());
const editorReturn = bindEditorReturn(id => {
  if (!workspaceReady || lockPending) return undefined;
  if (id === 'memo-input') return viewGeneration;
  if (id === 'edit-input' && desk?.fileActive) return desk.fileKey;
  const memo = currentMemo();
  if (!memo) return undefined;
  if (id === 'edit-input') return editSession;
  if (id === 'reply-input') return memo.id;
  return replyDialog.editorContext(memo);
});
const pet = bindPet(change, textSaveError, editorReturn);
function documentAt(path) {
  return state.memos.find(memo => memo.documentPath === path && !memo.documentMissing);
}

function openDocumentAt(path, source) {
  const memo = documentAt(path);
  if (memo) openArchiveDetail(memo.id, undefined, source);
}

const folderFiles = bindFolderFiles({
  canOpenMemo: path => mode === 'plain' && Boolean(documentAt(path)),
  openMemo: openDocumentAt,
  resolveLink: target => memoLinks().resolve(target),
  openLinkedMemo: (id, source) => openArchiveDetail(id, undefined, source)
});
const previewSources = {
  folder: () => mode === 'plain' ? folderConnection()?.directory : undefined,
  hasDocument: path => Boolean(documentAt(path)),
  openDocument: openDocumentAt
};
const documentPreview = bindDocumentPreview({
  ...previewSources, resolveMemo: target => memoLinks().resolve(target),
  openMemo: (id, source) => openArchiveDetail(id, undefined, source)
});
const replyPreviews = bindReplyPreviews(previewSources);
const desk = editorLayout() && !quickMemo ? bindEditor({
  model() {
    return {
      ready: workspaceReady && !lockPending, encrypted: mode === 'encrypted',
      memos: state.memos, memo: currentMemo(), drafts: editDrafts, composeKey,
      get buffers() { return newMemoBuffers(); },
      get dirty() {
        return editBase ? element('edit-input').value !== editorText(editBase.text)
          : !detailId && Boolean(element('memo-input').value);
      }
    };
  },
  resolveMemo(handle) {
    const directory = folderConnection()?.directory;
    if (!directory || mode !== 'plain') return;
    return memoIdForHandle(directory, state.memos, handle, async () => {
      await refresh();
      return folderConnection()?.directory === directory ? state.memos : [];
    });
  },
  parkMemo() { closeDetail(false); },
  activate(id) {
    if (id) openArchiveDetail(id);
    else closeDetail(false);
  },
  activateNew: showNewMemo,
  startNew: startNewMemo,
  dropNew: dropNewMemo,
  discardEdit,
  save: saveCurrent,
  refreshArchive,
  clearMatches() { detailSearch.reset(); },
  preview(file) {
    const memo = file ? { id: file.key, documentFormat: documentFormat(file.file.name) ?? 'text' } : currentMemo();
    const text = !file && detailSearch.active ? memo.text : element('edit-input').value;
    const original = element('detail-original');
    if (original.textContent !== text) original.textContent = text;
    documentPreview.update({ ...memo, text });
  }
}) : null;
const markdownButton = document.createElement('button');
if (desk) {
  markdownButton.id = 'memo-markdown';
  markdownButton.type = 'button';
  markdownButton.className = 'document-action';
  markdownButton.hidden = true;
  element('memo-location').after(markdownButton);
  onLanguage(() => {
    markdownButton.textContent = language === 'ko' ? '파일로 저장' : 'Save to file';
    markdownButton.title = language === 'ko' ? '이 메모의 원문을 새 Markdown 파일로 저장합니다. 이후 편집은 파일에 반영됩니다.'
      : 'Save this memo as a new Markdown file. Future edits will update that file.';
  });
  markdownButton.addEventListener('click', convertMemo);
}

async function convertMemo() {
  const base = editBase ?? currentMemo();
  if (!base || base.id !== detailId || base.documentPath || mode !== 'plain' || !workspaceReady || lockPending ||
      folderConnection()?.profile || markdownButton.disabled || !element('edit-conflict').hidden) return;
  if (pendingTextSaves.size) {
    setStatus('detail-status', t('저장 중…'));
    return;
  }
  const text = editBase ? element('edit-input').value : base.text;
  if (!text.trim()) {
    setStatus('detail-status', t('내용을 적어 주세요.'));
    return;
  }
  const expected = viewGeneration;
  markdownButton.disabled = true;
  const job = saveMemoMarkdown(base, text);
  pendingTextSaves.add(job);
  try {
    const result = await job;
    if (expected !== viewGeneration) return;
    const updated = result.payload.state.memos.find(entry => entry.id === base.id);
    // Preserve any typing or tab switch that happened during the write.
    if (editBase === base) {
      editBase = updated;
      element('edit-input').required = false;
    }
    const parked = editDrafts.get(base.id);
    if (parked?.base === base) {
      if (parked.text === text) editDrafts.delete(base.id);
      else parked.base = updated;
    }
    await renderPayload(result, today());
    announce('changed');
    writer?.schedule();
    if (detailId === base.id) setStatus('detail-status', t('원문을 저장했어요.') + ' ' + updated.documentPath);
  } catch (error) {
    if (expected === viewGeneration && detailId === base.id && error.name !== 'AbortError') {
      setStatus('detail-status', textSaveError(error));
    }
  } finally {
    pendingTextSaves.delete(job);
    markdownButton.disabled = false;
  }
}

const detailSearch = bindDetailSearch({
  currentMemo,
  showResults() { desk?.showResult(); },
  originalFor(replyId) {
    if (replyId) return replyPreviews.originalFor(replyId);
    const raw = element('detail-original');
    if (raw.hidden) documentPreview.showSource(true);
    return raw;
  },
  openEditor(replyId) {
    if (!replyId) element('edit-memo').click();
    else openReplyAction('edit', currentMemo().replies.find(reply => reply.id === replyId));
  }
});

function openReplyAction(action, reply) {
  if (!reply) return;
  replyDialog.open(action, detailId, reply);
  if (action === 'edit') detailSearch.selectHit(element('reply-edit-input'), reply.id);
}

function currentMemo() {
  return state.memos.find((memo) => memo.id === detailId);
}

function setStatus(id, message) {
  if (!workspaceReady && !['startup-status', 'unlock-status'].includes(id)) return;
  element(id).textContent = message;
}

function reportDraftStatus(message) {
  const status = element('draft-status');
  const editor = document.activeElement;
  if (!desk && editor?.matches('#memo-input, #reply-input, #edit-input, #reply-edit-input')) {
    const anchor = editor.closest('form');
    if (anchor.nextElementSibling !== status) anchor.after(status);
  }
  if (status.textContent !== message) status.textContent = message;
}

function clearSensitive(showLock) {
  desk?.reset();
  detailSearch.reset();
  writer?.close();
  writer = undefined;
  selections.clear();
  creationIds.clear();
  lastEditor = undefined;
  element('draft-status').textContent = '';
  if (!desk) element('home-status').after(element('draft-status'));
  viewGeneration += 1;
  workspaceReady = false;
  stopWatchingMemo?.();
  editorReturn.reset();
  workspace.hidden = true;
  pendingArchiveChoice = undefined;
  for (const details of document.querySelectorAll('.journal-disclosure[open]')) {
    if (!desk || details.id !== 'memo-search') details.open = false;
  }
  header.hidden = true;
  element('lock-screen').hidden = !showLock;
  element('startup-status').hidden = showLock;
  if (!showLock) setStatus('startup-status', t('메모고치를 여는 중입니다.'));
  replyDialog.reset();
  replyDialog.parked.clear();
  pet.reset();
  folderFiles.reset();
  documentPreview.reset();
  replyPreviews.reset();
  replyDrafts.clear();
  editDrafts.clear();
  savedFolderReplies.clear();
  pendingTextSaves.clear();
  savingBase = undefined;
  folderDraftSaveNotice = undefined;
  savedFolderMemos.clear();
  parkedMemos.clear();
  composeKey = 'memo';
  captureReturn = undefined;
  linkIndex = undefined;
  linkCache.clear();
  for (const clear of clearLinkSuggestions) clear();
  element('backlink-list').replaceChildren();
  element('backlinks').hidden = true;
  element('capture-return').hidden = true;
  element('capture-drop').hidden = true;
  element('capture-drop').classList.remove('drag-over');
  resetEdit();
  resetArchive();
  element('folder-start-status').textContent = '';
  element('storage-recovery').hidden = true;
  element('storage-start').hidden = true;
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
  for (const id of ['memo-input', 'archive-search', 'reply-input', 'edit-input']) element(id).value = '';
  for (const id of ['detail-original', 'detail-date', 'detail-replies', 'archive-list',
    'detail-status', 'copy-status', 'home-status', 'archive-status', 'settings-status',
    'delete-target', 'delete-message', 'vault-state', 'unlock-status', 'detail-path', 'document-path-choice', 'document-refresh-status',
    'found-note-title', 'found-note-date', 'found-note-excerpt', 'found-note-hint',
    'document-problems-summary', 'document-problem-list']) {
    element(id).replaceChildren();
  }
  element('document-problems').hidden = true;
  element('file-import').hidden = true;
  workspace.classList.remove('file-dropping');
  element('found-note').hidden = true;
  element('found-note-hint').hidden = true;
  element('pet-expand').classList.remove('has-note');
  element('pet-expand').setAttribute('aria-label', t('정원 기기 확대'));
  element('detail-date').removeAttribute('datetime');
  element('detail-dialog').hidden = true;
  element('edit-form').hidden = true;
  element('memo-count').textContent = '0';
  element('unlock-form').reset();
  clearBackupDialogs();
  state = emptyState();
  renderedRevision = -1;
  detailId = linkedReply = returnFocus = deletionTarget = displayedDate = undefined;
  detailExpanded = false;
  if (showLock && !lockPending) element('unlock-password').focus();
}

function renderStorageLabels() {
  const active = folderConnection();
  const linking = Boolean(active?.directory.fileSet);
  element('move-profile').hidden = !active?.profile;
  element('profile-backup-hint').hidden = !active?.profile;
  element('open-profile').hidden = !active?.profileDirectory || active.profile;
  element('import-files').textContent = linking ? t('파일 연결') : t('파일 불러오기');
  element('file-import-hint').textContent = linking
    ? t('연결한 파일은 원본에 저장됩니다.')
    : t('불러온 파일은 저장 폴더에 복사됩니다.');
  if (desk) {
    element('file-import-hint').textContent = linking
      ? t('선택한 파일을 메모로 연결합니다. 끌어 놓은 파일은 탭에서 직접 편집합니다.')
      : t('선택한 파일을 저장 폴더에 복사합니다. 끌어 놓은 파일은 탭에서 직접 편집합니다.');
    element('file-import').title = element('file-import-hint').textContent;
    element('capture-drop').textContent = t('파일이나 문장을 여기에 놓으세요');
    element('copy-memo').textContent = t('본문 복사');
    element('copy-memo').setAttribute('aria-label', t('본문 복사'));
  }
  renderDocumentProblems();
  setStatus('vault-state', mode === 'encrypted'
    ? t('메모고치 저장 파일에 메모를 암호화해 저장합니다. ') + (linking ? t('연결한 .md와 .txt 파일은 계속 열 수 있습니다.') : t('폴더에 남은 .md와 .txt 파일은 계속 열 수 있습니다.'))
    : active?.profile ? t('메모와 답장, 펫 기록은 이 기기의 Chrome 프로필에 저장됩니다.')
    : linking ? t('새 메모와 답장, 펫 기록은 메모고치 저장 파일에 남습니다. 연결한 파일을 고치면 그 파일에 저장합니다.')
      : t('새 메모는 저장 폴더에 파일로 저장됩니다. 답장과 펫 기록은 메모고치 저장 파일에 남습니다.'));
}

async function renderPayload(result, date, storageMode = mode) {
  if (result.revision < renderedRevision) return;
  if (workspaceReady && storageMode !== mode) clearSensitive(false);
  const resumed = !workspaceReady;
  let snapshot;
  let draftLocation;
  let threads;
  if (resumed) {
    const expected = viewGeneration;
    try {
      const storage = await openDraftStorage(folderConnection().draftDirectory, storageMode, draftCodec(storageMode), quickMemo ? 'quick' : '');
      if (desk && expected === viewGeneration) {
        threads = await threadPreferences(storage.location, draftCodec(storageMode, 'reply-visibility')).catch(() => null);
      }
      if (expected !== viewGeneration || workspaceReady) { storage.release(); return; }
      snapshot = storage.snapshot;
      draftLocation = storage.location;
      writer = draftWriter(storage, draftSnapshot, reportDraftStatus);
    } catch {
      if (expected !== viewGeneration) return;
      element('draft-status').textContent = t('초안 보관함을 열지 못했어요. 탭을 닫기 전에 저장해 주세요.');
    }
  }
  renderedRevision = result.revision;
  mode = storageMode;
  state = result.payload.state;
  linkIndex = undefined;
  workspaceReady = true;
  workspace.hidden = false;
  header.hidden = false;
  element('lock-screen').hidden = true;
  element('startup-status').hidden = true;
  element('undo-import').disabled = !result.payload.undo;
  const encrypted = mode === 'encrypted';
  for (const notice of document.querySelectorAll('.legacy-writing')) notice.hidden = !encrypted;
  element('memo-form').hidden = encrypted;
  document.querySelector('label[for="memo-input"]').hidden = encrypted;
  element('copy-vault').hidden = !encrypted;
  element('lock-vault').hidden = mode !== 'encrypted';
  element('refresh-documents').hidden = mode !== 'plain';
  element('file-import').hidden = mode !== 'plain';
  element('capture-drop').hidden = mode !== 'plain';
  const previous = resumed && desk?.restore(draftLocation, fromWorkTab, threads);
  renderStorageLabels();
  render(date);
  if (resumed && ['#journal', '#pet'].includes(location.hash)) {
    element(location.hash.slice(1)).scrollIntoView();
  }
  if (snapshot) restoreDraftSnapshot(snapshot);
  if (previous && !lastEditor) openDetail(previous);
  if (resumed && desk) desk.render();
  if (resumed && (fromWorkTab || desk) && !element('memo-form').hidden && document.activeElement === document.body) {
    element(editBase ? 'edit-input' : 'memo-input').focus();
  }
}

// A folder file that cannot be read never becomes a memo, so list it with the reason
// instead of letting it disappear silently.
function renderDocumentProblems() {
  const directory = folderConnection()?.directory;
  const problems = mode === 'plain' ? unreadableDocuments(directory) : [];
  const linked = Boolean(directory?.fileSet);
  element('document-problems').hidden = !problems.length;
  element('document-problems-summary').textContent = problems.length
    ? (linked ? t('읽지 못한 연결 파일 ') : t('읽지 못한 폴더 문서 ')) + problems.length + t('개') : '';
  // Chrome forgets per-file access when the tab closes unless the user allowed it on every visit,
  // and a file can stay readable without write access, so file mode always offers the button.
  element('grant-file-access').hidden = !linked;
  if (linked && problems.some(problem => problem.reason === 'access')) element('document-problems').open = true;
  element('document-problem-list').replaceChildren(...problems.map(({ path, reason }) => {
    const item = document.createElement('li');
    const name = document.createElement('span');
    name.className = 'problem-path';
    name.textContent = path;
    const why = document.createElement('span');
    why.className = 'problem-reason';
    why.textContent = ' · ' + unreadableReasons[reason];
    item.append(name, why);
    return item;
  }));
}

function refresh() {
  let expected;
  pendingRefresh = pendingRefresh.then(async () => {
    if (lockPending) return;
    if (!folderConnection()) {
      element('storage-start').hidden = false;
      element('startup-status').hidden = true;
      return;
    }
    const date = today();
    expected = viewGeneration;
    const security = await vaultStatus();
    if (expected !== viewGeneration) return;
    if (security.locked) {
      mode = security.mode;
      if (element('lock-screen').hidden) clearSensitive(true);
      return;
    }
    let result = await readPayload();
    // A hatched pet finds one older memo a day. The pick is stored so the least recently found
    // memo comes next and every tab sees the same note.
    if (petHatched(result.payload.state.pet) && !result.payload.state.daily.some(entry => entry.date === date)) {
      result = await readPayload(draft => {
        if (draft.daily.some(entry => entry.date === date)) return false;
        selectDaily(draft, date);
      });
    }
    const connection = folderConnection();
    if (expected === viewGeneration) {
      element('storage-recovery').hidden = true;
      await renderPayload(result, date, security.mode);
      folderFiles.update(connection);
      return true;
    }
  }).catch((error) => {
    if (expected !== viewGeneration) return;
    if (error instanceof FolderAccessError) {
      if (element('storage-recovery').hidden) clearSensitive(false);
      element('storage-recovery').hidden = false;
      setStatus('startup-status', error.message);
    } else if (error instanceof LockedError) {
      if (!lockPending && element('lock-screen').hidden) {
        dropVaultKey();
        clearSensitive(true);
      }
    } else {
      setStatus(workspaceReady ? 'home-status' : 'startup-status', error.message || t('메모를 불러오지 못했습니다.'));
    }
  });
  return pendingRefresh;
}

async function change(mutator) {
  if (!workspaceReady || lockPending) throw new LockedError();
  const date = today();
  const expected = viewGeneration;
  let changed = false;
  const result = await readPayload(draft => {
    changed = mutator(draft, date) !== false;
    return changed;
  });
  if (expected !== viewGeneration) throw new LockedError();
  await renderPayload(result, date);
  if (changed) announce('changed');
  return result;
}

function render(date) {
  displayedDate = date;
  element('today-date').textContent = formatDate(date, longDate);
  if (quickMemo) return;
  pet.render(state.pet);
  renderFoundNote(date);
  const sorted = newestMemos(state.memos);
  if (editDrafts.size || replyDrafts.size || savedFolderReplies.size) {
    const ids = new Set(sorted.map(memo => memo.id));
    for (const drafts of [editDrafts, replyDrafts, savedFolderReplies]) {
      for (const id of drafts.keys()) if (!ids.has(id)) drafts.delete(id);
    }
  }
  if (detailId && !currentMemo()) {
    element('delete-dialog').close();
    closeDetail(element('detail-dialog').contains(document.activeElement), { keepReplyEditor: Boolean(replyDialog.editDraft()) });
    return;
  }
  refreshArchive(sorted);
  renderSelection();
}

for (const hint of document.querySelectorAll('[data-save-shortcut]')) {
  hint.textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘+Enter' : 'Ctrl+Enter';
}

async function returnToSourceTab() {
  try {
    const tab = await chrome.tabs.getCurrent();
    if (tab?.openerTabId !== sourceTab) return;
    const source = await chrome.tabs.get(sourceTab);
    if (source.windowId !== tab.windowId) return;
    if (tab.active) await chrome.tabs.update(sourceTab, {active: true});
    window.close();
  } catch {
    // The source tab may have closed while the memo was being written.
  }
}

function bindTextForm(formId, inputId, buttonId, statusId, onSubmit, readText = input => input.value.trim()) {
  const form = element(formId);
  const input = element(inputId);
  const button = element(buttonId);
  let composing = false;
  let pending = false;
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; });
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.defaultPrevented || event.shiftKey || event.altKey) return;
    const saveOnEnter = 'enterSubmits' in input.dataset;
    if (composing || event.isComposing || event.keyCode === 229) {
      if (saveOnEnter) event.preventDefault();
    } else if (saveOnEnter || event.ctrlKey || event.metaKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (composing || pending) return;
    const original = input.value;
    const text = readText(input);
    if (input.required && !text.trim()) {
      setStatus(statusId, t('내용을 적어 주세요.'));
      input.focus();
      return;
    }
    const inDetail = form.closest('#detail-dialog');
    const revision = detailId;
    const expected = viewGeneration;
    const clickedSave = document.activeElement === button;
    pending = true;
    button.disabled = true;

    const returnAfterSave = inputId === 'memo-input' && (quickMemo || event.submitter === element('memo-return'));
    if (returnAfterSave) {
      input.readOnly = true;
      element('memo-return').disabled = true;
      setStatus(statusId, t('저장 중…'));
    }
    const job = onSubmit(text, { keepWriting: Boolean(desk) || event.submitter === null, returnAfterSave });
    pendingTextSaves.add(job);
    try {
      const message = await job;
      if (message && expected === viewGeneration && (!inDetail || detailId === revision)) {
        if (inputId !== 'edit-input' && input.value === original) input.value = '';
        const simpleSave = desk && [t('메모를 남겼어요.'), t('원문을 저장했어요.'), t('답장을 저장했어요.')].includes(message);
        setStatus(statusId, simpleSave ? '' : message);
        if (desk && clickedSave && inputId === 'edit-input' && document.activeElement === document.body) input.focus();
      } else if (message && expected === viewGeneration && inputId === 'reply-input' && replyDrafts.get(revision) === original) {
        replyDrafts.delete(revision);
      }
      if (message && expected === viewGeneration) {
        writer?.schedule();
        await writer?.flush().catch(() => {});
        if (returnAfterSave && expected === viewGeneration && pendingTextSaves.size === 1
          && (writer ? writer.durable : !unsavedDrafts().length)) {
          await returnToSourceTab();
        }
      }
    } catch (error) {
      if (expected === viewGeneration) setStatus(statusId, textSaveError(error));
    } finally {
      pendingTextSaves.delete(job);
      pending = false;
      button.disabled = false;
      if (desk && expected === viewGeneration) desk.render();
      if (returnAfterSave) {
        input.readOnly = false;
        element('memo-return').disabled = false;
      }
    }
  });
}

function textSaveError(error) {
  if (error instanceof ProfileMovedError || error instanceof FolderAccessError || error instanceof DocumentWriteError || error instanceof DocumentConflictError
    || error.message === t('목록에서 이 메모를 찾을 수 없습니다.')) return error.message;
  if (error.name === 'NotAllowedError') return t('저장 폴더에 쓰려면 접근을 다시 허용해 주세요.');
  if (error.name === 'QuotaExceededError') return t('저장 공간이 부족합니다. 공간을 확보한 뒤 다시 시도해 주세요.');
  return t('저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
}

function newMemo(text, date) {
  validateNewMemo(text);
  const now = Date.now();
  return { id: crypto.randomUUID(), text, documentFormat: desk ? 'markdown' : detectFormat(text), createdOn: date, createdAt: now, updatedAt: now, replies: [] };
}

function validateNewMemo(text) {
  if (mode === 'encrypted') throw new DocumentWriteError(t('새 메모를 쓰려면 먼저 일반 폴더로 복사해 주세요.'));
  if (text.includes('\0')) throw new DocumentWriteError(t('널 문자는 파일에 저장할 수 없습니다.'));
  checkMemoSize(text);
}

function addMemo(draft, text, date, id) {
  const memo = newMemo(text, date);
  if (id) memo.id = id;
  draft.memos.push(memo);
  return { id: memo.id, care: applyMemoCare(draft, 'write', date) };
}

bindTextForm('memo-form', 'memo-input', 'memo-save', 'home-status', async (text, { returnAfterSave }) => {
  let saved;
  const previousId = detailId;
  const key = composeKey;
  await change((draft, date) => {
    if (savedMemoMatches(draft, text, key)) {
      saved = savedFolderMemos.get(key);
      return false;
    }
    saved = addMemo(draft, text, date, creationId(key));
  });
  savedFolderMemos.delete(key);
  creationIds.delete(key);
  if (desk?.fileActive && composeKey === key) {
    // The first save can finish after the user has moved into another file.
    // Keep the saved tab in the strip without taking over the shared form.
    desk.replaceNew(key, saved.id);
  } else if (!returnAfterSave && detailId === previousId && composeKey === key) {
    const input = element('memo-input');
    const focus = editorField();
    const keepWriting = [input, element('memo-save'), document.body].includes(focus)
      && !document.querySelector('dialog[open]');
    // The new-memo tab becomes the saved memo's tab in the same place.
    if (keepWriting) desk?.replaceNew(key, saved.id);
    openDetail(saved.id);
    if (keepWriting && currentMemo()?.id === saved.id) {
      setArchiveOpen(true);
      // Typing can continue while the first file write is in flight.
      startEdit(currentMemo(), input.value);
      const editor = element('edit-input');
      // The shared EditorState already carries all ranges across first save.
      if (Number(editor.parentElement.dataset.cursors ?? 1) === 1) {
        editor.setSelectionRange(input.selectionStart, input.selectionEnd, input.selectionDirection);
      }
      input.value = '';
      editor.focus();
      recordSelection({ target: editor, type: 'selectionchange' });
    }
  }
  if (composeKey === key && !quickMemo) renewCompose();
  const { care } = saved;
  if (care && !quickMemo) pet.readMemo(care);
  else if (!quickMemo) pet.reactToSave();
  return care ? t('메모를 남겼어요. ') + care : t('메모를 남겼어요.');
}, input => input.value);

// The note the pet found today, unless it was put back or its memo is gone.
function foundNote(date = displayedDate) {
  if (!petHatched(state.pet)) return undefined;
  const entry = state.daily.find(record => record.date === date);
  const memo = entry && !entry.folded && state.memos.find(record => record.id === entry.memoId);
  if (!memo) return undefined;
  return { memo, answered: memo.replies.some(reply => reply.createdOn === date) };
}

function petName() {
  return PET_FORM_DETAILS[petView(state.pet)?.form]?.name ?? t('펫');
}

function daysBetween(from, to) {
  return Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000);
}

function renderFoundNote(date) {
  const note = foundNote(date);
  const card = element('found-note');
  card.hidden = !note;
  const waiting = Boolean(note && !note.answered);
  const trigger = element('pet-expand');
  trigger.classList.toggle('has-note', waiting);
  trigger.setAttribute('aria-label', waiting ? t('정원 기기 확대 · 펫이 쪽지를 찾아왔어요') : t('정원 기기 확대'));
  renderFoundNoteHint(note);
  if (!note) {
    for (const id of ['found-note-title', 'found-note-date', 'found-note-excerpt']) element(id).replaceChildren();
    return;
  }
  const { memo, answered } = note;
  const name = petSubject(petName());
  card.classList.toggle('answered', answered);
  element('found-note-pet').src = `art/${element('pet-habitat').dataset.form || 'egg'}.png`;
  element('found-note-title').textContent = answered
    ? t`${name} 찾아온 쪽지에 오늘 답장했어요`
    : t`${name} 정원에서 묻어 둔 쪽지를 찾아왔어요`;
  const [, month, day] = memo.createdOn.split('-').map(Number);
  const time = element('found-note-date');
  time.dateTime = memo.createdOn;
  time.textContent = t`${month}월 ${day}일에 쓴 메모 · ${daysBetween(memo.createdOn, date)}일 전`;
  element('found-note-excerpt').textContent = memoExcerpt(memo, 120);
  element('found-note-open').textContent = answered ? t('다시 보기') : t('다시 읽고 답장');
  element('found-note-fold').hidden = answered;
}

function renderFoundNoteHint(note = foundNote()) {
  const hint = element('found-note-hint');
  hint.hidden = !note || note.answered || note.memo.id !== detailId;
  hint.textContent = hint.hidden ? '' : t`${petSubject(petName())} 찾아온 쪽지예요. 답장을 남기면 ${petSubject(petName())} 기뻐해요.`;
}

element('found-note-open').addEventListener('click', event => {
  const note = foundNote();
  if (!note) return;
  openDetail(note.memo.id, undefined, event.currentTarget);
  desk?.setThread(true);
  if (!note.answered && !element('reply-form').closest('[hidden]')) element('reply-input').focus();
});

element('found-note-fold').addEventListener('click', async event => {
  const button = event.currentTarget;
  const expected = viewGeneration;
  // Put back only the note on screen, even if the day rolled over or another tab changed it.
  const shown = displayedDate;
  const memoId = foundNote(shown)?.memo.id;
  if (!memoId) return;
  button.disabled = true;
  try {
    await change(draft => {
      const entry = draft.daily.find(record => record.date === shown && record.memoId === memoId);
      if (!entry || entry.folded) return false;
      entry.folded = true;
    });
    if (expected === viewGeneration) {
      setStatus('home-status', t('쪽지를 정원에 다시 묻어 두었어요.'));
      element('memo-input').focus();
    }
  } catch (error) {
    if (expected === viewGeneration) setStatus('home-status', textSaveError(error));
  } finally {
    button.disabled = false;
  }
});

function findMemo(draft, id) {
  const memo = draft.memos.find((record) => record.id === id);
  if (!memo) throw new Error(t('목록에서 이 메모를 찾을 수 없습니다.'));
  return memo;
}

function addReply(draft, memoId, replyId, text, date) {
  const memo = findMemo(draft, memoId);
  memo.replies.push({ id: replyId, text, createdOn: date, createdAt: Date.now() });
  // Only rereading counts: a reply on the day the memo was written is not a revisit.
  const found = draft.daily.some(entry => entry.date === date && entry.memoId === memoId && !entry.folded);
  return found ? applyMemoCare(draft, 'found', date)
    : memo.createdOn < date ? applyMemoCare(draft, 'revisit', date) : '';
}

bindTextForm('reply-form', 'reply-input', 'reply-save', 'detail-status', async (text) => {
  const memoId = detailId;
  const replyId = creationId('reply-' + memoId);
  let care;
  await change((draft, date) => {
    if (savedReplyMatches(draft, memoId, text)) return false;
    care = addReply(draft, memoId, replyId, text, date);
  });
  savedFolderReplies.delete(memoId);
  creationIds.delete('reply-' + memoId);
  if (detailId === memoId && document.activeElement === document.body) element('reply-input').focus();
  if (care) pet.readMemo(care);
  else pet.reactToSave();
  return care ? t('답장을 저장했어요. ') + care : t('답장을 저장했어요.');
});

bindTextForm('edit-form', 'edit-input', 'edit-save', 'detail-status', async (text, { keepWriting }) => {
  const id = detailId;
  const expected = viewGeneration;
  const base = editBase;
  if (!base || base.id !== id || !element('edit-conflict').hidden) return;
  savingBase = base;
  let conflicted = false;
  try {
    await change((draft) => {
      const memo = findMemo(draft, id);
      if (!sameDocument(base, memo)) {
        conflicted = true;
        return false;
      }
      return writeMemoEdit(memo, text);
    });
  } catch (error) {
    if (!(error instanceof DocumentConflictError)) throw error;
    await refresh();
    conflicted = true;
  } finally {
    if (savingBase === base) savingBase = undefined;
  }
  if (expected !== viewGeneration) return;
  if (editBase !== base) {
    const draft = editDrafts.get(id);
    if (draft?.base === base) {
      if (conflicted) draft.conflict = true;
      else if (draft.text === text) editDrafts.delete(id);
      else draft.base = state.memos.find(memo => memo.id === id);
    }
    return;
  }
  if (conflicted) {
    element('edit-conflict').hidden = false;
    element('edit-save').hidden = true;
    renderEditConflict(currentMemo());
    element(mode === 'encrypted' ? 'use-disk-edit' : 'keep-edit-draft').focus();
    setStatus('detail-status', t('원본과 작성본을 비교한 뒤 계속해 주세요.'));
    return;
  }
  if (keepWriting || element('edit-input').value !== text) editBase = currentMemo();
  else hideEdit();
  return t('원문을 저장했어요.');
}, input => editBase?.documentPath || input.value.trim() ? input.value : '');

function sameDocument(previous, current) {
  return !current.documentMissing && current.text === previous.text && current.updatedAt === previous.updatedAt
    && current.documentPath === previous.documentPath;
}

function editorText(text) {
  return text.replace(/\r\n?/g, '\n');
}

function writeMemoEdit(memo, text) {
  if (memo.text === text || (memo.documentPath && text === editorText(memo.text))) return false;
  if (!memo.documentPath) checkMemoSize(text);
  memo.text = text;
  memo.updatedAt = Math.min(8640000000000000, Math.max(Date.now(), memo.updatedAt + 1));
}

function renderEditConflict(memo) {
  if (element('edit-conflict').hidden) return;
  const available = memo && !memo.documentMissing;
  element('edit-conflict-draft').textContent = element('edit-input').value;
  element('edit-conflict-disk').textContent = available ? memo.text : t('파일을 찾거나 읽을 수 없습니다.');
  element('use-disk-edit').disabled = !available;
  element('keep-edit-draft').hidden = mode === 'encrypted';
}

function renderRelink(memo) {
  const form = element('relink-document');
  const choices = memo.documentMissing ? state.memos.filter(note => note.documentRelinkable && !note.documentMissing) : [];
  form.hidden = !choices.length;
  const input = element('document-path-choice');
  const previous = input.value;
  const prompt = new Option(t('파일 선택'), '');
  input.replaceChildren(prompt, ...choices
    .sort((a, b) => a.documentPath.localeCompare(b.documentPath, 'ko'))
    .map(note => new Option(note.documentPath, note.documentPath)));
  if (choices.some(note => note.documentPath === previous)) input.value = previous;
}

element('relink-document').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = element('relink-document-submit');
  const id = detailId;
  const expected = viewGeneration;
  const path = element('document-path-choice').value;
  if (!workspaceReady || lockPending || button.disabled || !currentMemo()?.documentMissing || !path) return;
  button.disabled = true;
  try {
    const result = await relinkDocument(id, path);
    if (expected !== viewGeneration) return;
    renderPayload(result, today());
    announce('changed');
    if (detailId === id) {
      element('detail-title').focus();
      setStatus('detail-status', t('파일을 다시 연결했어요.'));
    }
  } catch (error) {
    if (expected === viewGeneration && detailId === id) {
      setStatus('detail-status', textSaveError(error));
    }
  } finally {
    button.disabled = false;
  }
});

function renderDetail() {
  const memo = currentMemo();
  // Follow external writes only while this editor is clean. A modified draft keeps
  // its original base so the save transaction can still detect a conflict.
  // The result of our own pending save is not an external refresh. The user
  // may already have undone that change while the file was being written.
  if (desk && editBase && editBase !== savingBase && !sameDocument(editBase, memo) && element('edit-conflict').hidden) {
    const input = element('edit-input');
    if (input.value === editorText(editBase.text)) {
      const range = [input.selectionStart, input.selectionEnd, input.selectionDirection];
      if (memo.documentMissing) resetEdit();
      else {
        editBase = memo;
        input.value = memo.text;
        input.setSelectionRange(...range);
      }
      desk.refreshFind();
    }
  }
  renderFoundNoteHint();
  const time = element('detail-date');
  time.dateTime = memo.createdOn;
  time.textContent = formatDate(memo.createdOn);
  const path = element('detail-path');
  path.hidden = !memo.documentPath;
  path.textContent = memo.documentPath || '';
  element('document-missing').hidden = !memo.documentMissing;
  element('copy-memo').disabled = Boolean(memo.documentMissing);
  element('edit-memo').disabled = Boolean(memo.documentMissing);
  if (memo.documentMissing) stopWatchingMemo?.();
  renderRelink(memo);
  renderEditConflict(memo);
  element('detail-original').textContent = memo.text;
  documentPreview.update(memo);
  const backlinks = memoLinks().incoming.get(memo.id) ?? [];
  element('backlinks').hidden = !backlinks.length;
  element('backlink-list').replaceChildren(...backlinks.map(entry => {
    const item = document.createElement('li');
    const link = document.createElement('button');
    link.type = 'button';
    link.className = 'document-action';
    link.textContent = entry.title;
    link.title = entry.detail;
    link.addEventListener('click', () => openArchiveDetail(entry.id, undefined, link));
    item.append(link);
    return item;
  }));
  const replies = [...memo.replies].sort((a, b) => a.createdOn.localeCompare(b.createdOn) || a.createdAt - b.createdAt);
  const container = element('detail-replies');
  const focused = container.contains(document.activeElement) ? document.activeElement : undefined;
  const previous = [...container.children];
  let editingRow;
  replyPreviews.prune(new Set(replies.map(reply => reply.id)));
  const label = document.createElement('h3');
  label.textContent = t('답장');
  if (replies.length) container.append(label);
  for (const reply of replies) {
    const article = document.createElement('article');
    article.dataset.replyId = reply.id;
    if (reply.id === replyDialog.editingId()) editingRow = article;
    if (reply.id === linkedReply) {
      article.className = 'linked-reply';
      const tag = document.createElement('span');
      tag.className = 'reply-tag';
      tag.textContent = t('검색어가 있는 답장');
      article.append(tag);
    }
    const text = replyPreviews.bodyFor(reply, memo);
    const header = document.createElement('div');
    header.className = 'reply-heading';
    const actions = element('reply-actions-template').content.cloneNode(true);
    for (const button of actions.querySelectorAll('button')) {
      const action = button.dataset.action;
      if (action === 'edit') replyDialog.updateEditButton(button, memo.id, reply.id);
      button.addEventListener('click', () => {
        if (action === 'copy') copyText(reply.text);
        else openReplyAction(action, reply);
      });
    }
    header.append(createTime(reply.createdOn), actions);
    article.append(header, text);
    container.append(article);
    if (reply.id === focused?.closest('article')?.dataset.replyId && focused.dataset.action) {
      article.querySelector(`[data-action="${focused.dataset.action}"]`).focus({ preventScroll: true });
    }
  }
  replyDialog.reattach(editingRow);
  for (const child of previous) child.remove();
}

async function copyText(text) {
  if (!workspaceReady || lockPending) return;
  const expected = viewGeneration;
  const memo = detailId;
  try {
    const security = await vaultStatus();
    if (security.locked) {
      if (expected === viewGeneration) clearSensitive(true);
      return;
    }
    if (expected !== viewGeneration) return;
    await navigator.clipboard.writeText(text);
    if (expected === viewGeneration && memo === detailId) setStatus('copy-status', t('텍스트를 복사했어요.'));
  } catch {
    if (expected === viewGeneration && memo === detailId) setStatus('copy-status', t('텍스트를 복사하지 못했습니다.'));
  }
}

element('copy-memo').addEventListener('click', () => {
  if (desk?.fileActive) return copyText(element('edit-input').value);
  const memo = currentMemo();
  if (!memo) return;
  if (!desk) return copyText(memo.text);
  copyText(editBase && !element('desk').classList.contains('is-reading')
    ? element('edit-input').value : element('detail-original').textContent);
});

function refreshArchive(sorted = newestMemos(state.memos)) {
  if (!workspaceReady) return;
  if (desk?.pins.size) sorted.sort((a, b) => Number(desk.pins.has(b.id)) - Number(desk.pins.has(a.id)));
  renderArchive(sorted, detailExpanded ? detailId : undefined, openArchiveDetail, desk?.pins);
}

element('archive-search').addEventListener('input', () => {
  detailSearch.reset();
  refreshArchive();
  renderSelection();
});
element('archive-include-paths').addEventListener('change', () => {
  const wasListed = !selectionFilteredOut();
  refreshArchive();
  if (wasListed && selectionFilteredOut()) detailSearch.reset();
  renderSelection();
});
element('refresh-documents').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  const expected = viewGeneration;
  button.disabled = true;
  setStatus('document-refresh-status', t('폴더 문서를 읽는 중입니다.'));
  try {
    const refreshed = await refresh();
    if (expected === viewGeneration) {
      setStatus('document-refresh-status', refreshed ? t('폴더 문서를 다시 읽었어요.') : t('폴더 문서를 읽지 못했습니다. 폴더의 접근 권한을 확인해 주세요.'));
    }
  } finally {
    button.disabled = false;
  }
});

let importLabels;
onLanguage(() => {
  importLabels = {
    size: t('4 MiB 초과'), binary: t('텍스트 아님'), encoding: t('인코딩 확인 불가'), access: t('읽기 실패'),
    duplicate: t('이미 폴더에 있음'), format: t('지원하지 않는 형식'), write: t('저장 실패'), linked: t('이미 연결됨')
  };
});
let importing = false;

function importSummary(imported, skipped) {
  const parts = [];
  const linked = folderConnection()?.directory.fileSet;
  if (imported.length) parts.push(t('파일 ') + imported.length + (linked ? t('개를 연결해 메모로 열었어요.') : t('개를 저장 폴더에 복사해 메모로 열었어요.')));
  if (skipped.length) {
    const named = skipped.slice(0, 3).map(({ path, reason }) => path + '(' + importLabels[reason] + ')').join(', ');
    parts.push(t('불러오지 않은 파일 ') + skipped.length + t('개: ') + named + (skipped.length > 3 ? t(' 외 ') + (skipped.length - 3) + t('개') : '') + '.');
  }
  return parts.join(' ') || t('불러올 파일이 없습니다.');
}

// Imported copies keep the source file's modification date as the memo date (set by
// importIntoFolder), so an old note lands where it belongs in the journal and can resurface.
async function importFiles(read) {
  if (importing || !workspaceReady || mode !== 'plain') return;
  const expected = viewGeneration;
  const button = element('import-files');
  importing = button.disabled = true;
  setStatus('home-status', t('파일을 불러오는 중입니다.'));
  try {
    const files = await read();
    if (!files) return setStatus('home-status', '');
    if (expected !== viewGeneration) return;
    const { imported, skipped } = await importIntoFolder(files);
    if (expected !== viewGeneration) return;
    if (imported.length) {
      await change(() => false);
      if (expected === viewGeneration && folderConnection()?.directory.fileSet) await desk?.reconcileLinks();
      announce('changed');
    }
    if (expected === viewGeneration) {
      showCaptured(importSummary(imported, skipped), imported.map(entry => documentAt(entry.path)).filter(Boolean));
    }
  } catch (error) {
    if (expected !== viewGeneration) return;
    setStatus('home-status', error.message || t('파일을 불러오지 못했습니다.'));
    // Files linked before the vault write failed stay in the set; the next scan opens them as memos.
    if (folderConnection()?.directory.fileSet) refresh();
  } finally {
    importing = button.disabled = false;
  }
}

// A picked file grants read access for this tab only. Asking for write access right away lets
// Chrome offer "allow on every visit", so the linked file opens without a prompt next time.
// Requests stop when the click's activation runs out; the rest wait for 「파일 권한 다시 허용」.
async function requestWrite(handles) {
  for (const handle of handles) {
    try { await handle.requestPermission({ mode: 'readwrite' }); }
    catch (error) {
      if (error.name === 'SecurityError') return;
    }
  }
}

element('import-files').addEventListener('click', () => importFiles(async () => {
  try {
    const handles = await window.showOpenFilePicker({ multiple: true, types: [{
      description: t('텍스트 문서'),
      accept: { 'text/plain': ['.txt', '.md', '.markdown', '.puml', '.plantuml', '.mmd', '.mermaid'] }
    }] });
    if (folderConnection()?.directory.fileSet) await requestWrite(handles);
    return handles;
  } catch (error) {
    if (error.name === 'AbortError') return null;
    throw error;
  }
}));

// Chrome opens a dropped file in place of the page, which would discard unsaved drafts,
// so every file drop is intercepted even when the workspace cannot import it.
const draggingFiles = event => event.dataTransfer?.types.includes('Files');
const canDropFiles = () => !quickMemo && workspaceReady && !lockPending && (desk || mode === 'plain') && !importing && !document.querySelector('dialog[open]');
document.addEventListener('dragover', event => {
  if (!draggingFiles(event)) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = canDropFiles() ? 'copy' : 'none';
  workspace.classList.toggle('file-dropping', canDropFiles());
});
document.addEventListener('dragleave', event => {
  if (!event.relatedTarget) workspace.classList.remove('file-dropping');
});
document.addEventListener('drop', event => {
  if (!draggingFiles(event)) return;
  event.preventDefault();
  workspace.classList.remove('file-dropping');
  if (!canDropFiles()) return;
  const files = Array.from(event.dataTransfer.files);
  // Handles must be requested during the drop event; the transfer is emptied afterwards.
  if (desk) {
    const items = Array.from(event.dataTransfer.items).filter(item => item.kind === 'file');
    desk.openFiles(Promise.all(items.map(item => item.getAsFileSystemHandle?.({ external: true })))
      .then(handles => handles.filter(handle => handle?.kind === 'file')));
    return;
  }
  const linking = folderConnection()?.directory.fileSet;
  const handles = linking ? Array.from(event.dataTransfer.items, item => item.getAsFileSystemHandle?.() ?? null) : [];
  importFiles(async () => {
    if (!linking) return files;
    const resolved = (await Promise.all(handles)).filter(handle => handle?.kind === 'file');
    await requestWrite(resolved);
    return resolved;
  });
});

function showCaptured(message, memos) {
  setStatus('home-status', message);
  for (const memo of memos) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'document-action';
    button.dataset.capturedMemo = memo.id;
    button.textContent = t('방금 등록한 메모 열기') + (memos.length > 1 ? ' · ' + memo.documentPath : '');
    button.addEventListener('click', () => {
      if (!state.memos.some(item => item.id === memo.id)) return;
      let input = element('memo-input');
      if (detailExpanded && editBase && (desk || lastEditor === 'edit-' + detailId)) input = element('edit-input');
      if (detailExpanded && lastEditor === 'reply-' + detailId) input = element('reply-input');
      captureReturn = {
        target: memo.id, previous: detailExpanded ? detailId : undefined, input,
        range: [input.selectionStart, input.selectionEnd, input.selectionDirection]
      };
      openArchiveDetail(memo.id, undefined, button);
    });
    element('home-status').append(button);
  }
}

function returnFromCapture() {
  const saved = captureReturn;
  captureReturn = undefined;
  if (saved.previous && state.memos.some(memo => memo.id === saved.previous)) openDetail(saved.previous);
  else closeDetail(false);
  const input = saved.input.closest('[hidden]') ? element('memo-input') : saved.input;
  input.focus();
  if (input === saved.input) input.setSelectionRange(...saved.range);
}
element('capture-return').addEventListener('click', returnFromCapture);

const captureDrop = element('capture-drop');
captureDrop.addEventListener('dragover', event => {
  if (draggingFiles(event) || !event.dataTransfer.types.includes('text/plain') || !canDropFiles()) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = 'copy';
  captureDrop.classList.add('drag-over');
});
captureDrop.addEventListener('dragleave', () => captureDrop.classList.remove('drag-over'));
captureDrop.addEventListener('drop', async event => {
  captureDrop.classList.remove('drag-over');
  if (draggingFiles(event) || !event.dataTransfer.types.includes('text/plain')) return;
  event.preventDefault();
  const text = event.dataTransfer.getData('text/plain');
  if (!text.trim() || !canDropFiles()) return;
  setStatus('home-status', '');
  const expected = viewGeneration;
  importing = true;
  try {
    let saved;
    await change((draft, date) => { saved = addMemo(draft, text, date); });
    const memo = state.memos.find(item => item.id === saved.id);
    if (expected === viewGeneration && memo) showCaptured(t('선택한 문장을 메모로 저장했어요.'), [memo]);
  } catch (error) {
    if (expected === viewGeneration) setStatus('home-status', textSaveError(error));
  } finally {
    importing = false;
  }
});

function rememberDetailDrafts() {
  if (!currentMemo()) return;
  if (desk && editBase) {
    const editor = element('edit-input');
    selections.set('edit-' + detailId, [editor.selectionStart, editor.selectionEnd, editor.selectionDirection]);
  }
  const reply = element('reply-input').value;
  if (reply) replyDrafts.set(detailId, reply);
  if (editBase && (element('edit-input').value !== editorText(editBase.text) || !element('edit-conflict').hidden)) {
    editDrafts.set(detailId, { base: editBase, text: element('edit-input').value, conflict: !element('edit-conflict').hidden });
  }
}

// A destination can fail after the current folder saves a draft. Keep the editor as it was,
// but recognize the committed memo or reply if the user retries with the same text.
function savedMemoMatches(draft, text, key = composeKey) {
  const saved = savedFolderMemos.get(key);
  return saved?.text === text && draft.memos.some(memo => memo.id === saved.id
    && !memo.documentMissing && editorText(memo.text) === text);
}

function savedReplyMatches(draft, memoId, text) {
  const saved = savedFolderReplies.get(memoId);
  return saved?.text === text && draft.memos.find(memo => memo.id === memoId)?.replies
    .some(reply => reply.id === saved.id && reply.text === text);
}

element('memo-input').addEventListener('input', () => savedFolderMemos.delete(composeKey));
element('reply-input').addEventListener('input', () => savedFolderReplies.delete(detailId));

function unsavedDrafts() {
  const drafts = [];
  const newText = element('memo-input').value;
  if (newText && !savedMemoMatches(state, newText)) drafts.push({ kind: 'memo', key: composeKey, text: newText });
  for (const [key, text] of parkedMemos) {
    if (!savedMemoMatches(state, text, key)) drafts.push({ kind: 'memo', key, text });
  }
  const replyText = element('reply-input').value;
  if (detailId && replyText && !savedReplyMatches(state, detailId, replyText.trim())) {
    drafts.push({ kind: 'reply', memoId: detailId, text: replyText });
  }
  for (const [memoId, text] of replyDrafts) {
    if (memoId !== detailId && text && !savedReplyMatches(state, memoId, text.trim())) drafts.push({ kind: 'reply', memoId, text });
  }
  const editText = element('edit-input').value;
  if (editBase && editText !== editorText(editBase.text)) {
    drafts.push({ kind: 'edit', text: editText, base: editBase, conflict: !element('edit-conflict').hidden });
  }
  for (const [memoId, draft] of editDrafts) {
    if (memoId !== detailId && draft.text !== editorText(draft.base.text)) drafts.push({ ...draft, kind: 'edit' });
  }
  for (const draft of replyDialog.parked.values()) drafts.push({...draft, kind: 'reply-edit'});
  const replyEdit = replyDialog.editDraft();
  if (replyEdit) drafts.push({ ...replyEdit, kind: 'reply-edit' });
  return drafts;
}

function newMemoBuffers() {
  if (mode === 'encrypted') return [];
  const text = element('memo-input').value;
  const showCompose = desk?.fileActive ? desk.keepCompose : !detailId;
  const buffers = showCompose || text ? [{ key: composeKey, text }] : [];
  for (const [key, parked] of parkedMemos) buffers.push({ key, text: parked });
  return buffers;
}

function forgetNewMemo(key) {
  parkedMemos.delete(key);
  savedFolderMemos.delete(key);
  creationIds.delete(key);
  selections.delete(key);
}

// Put the text in #memo-input aside and bring another new memo there. An empty one is dropped.
function switchCompose(key) {
  if (key === composeKey) return;
  const input = element('memo-input');
  if (input.value) parkedMemos.set(composeKey, input.value);
  else forgetNewMemo(composeKey);
  input.value = parkedMemos.get(key) ?? '';
  parkedMemos.delete(key);
  composeKey = key;
  selectDraft(input, key);
}

function restoreNewMemo(key, text) {
  const input = element('memo-input');
  if (key !== composeKey && input.value) parkedMemos.set(key, text);
  else {
    composeKey = key;
    input.value = text;
  }
}

function showNewMemo(key) {
  if (mode === 'encrypted') return;
  if (detailId) closeDetail(false);
  switchCompose(key);
  desk?.render();
  element('memo-input').focus({ preventScroll: true });
}

// Ctrl+N: an empty new memo is reused, otherwise another one is opened beside it.
function startNewMemo() {
  showNewMemo(element('memo-input').value ? 'memo-' + crypto.randomUUID() : composeKey);
}

// A saved or discarded new memo gives its place to a fresh one, so the next new-memo tab
// gets its own number and creation id.
function renewCompose() {
  forgetNewMemo(composeKey);
  composeKey = 'memo-' + crypto.randomUUID();
}

function dropNewMemo(key) {
  if (key === composeKey) {
    element('memo-input').value = '';
    renewCompose();
  } else forgetNewMemo(key);
  writer?.schedule();
}

function discardEdit(id) {
  editDrafts.delete(id);
  selections.delete('edit-' + id);
  const memo = currentMemo();
  if (memo?.id === id && editBase) startEdit(memo);
  writer?.schedule();
}

// Submit the visible editor like Ctrl+S and settle once its save has finished.
async function saveCurrent() {
  const form = element(detailId ? 'edit-form' : 'memo-form');
  if (form.hidden || (detailId && !element('edit-conflict').hidden)) return false;
  const before = new Set(pendingTextSaves);
  form.requestSubmit();
  const job = [...pendingTextSaves].find(item => !before.has(item));
  if (!job) return false;
  try {
    await job;
  } catch {
    return false;
  }
  await new Promise(resolve => setTimeout(resolve));
  return true;
}

function creationId(key) {
  if (!creationIds.has(key)) creationIds.set(key, crypto.randomUUID());
  return creationIds.get(key);
}

function draftKey(entry) {
  if (entry.kind === 'memo') return entry.key ?? 'memo';
  if (entry.kind === 'reply-edit') return replyEditKey(entry.memoId, entry.replyId);
  return entry.kind + '-' + (entry.memoId ?? entry.base.id);
}

function draftSnapshot() {
  const entries = unsavedDrafts().map(entry => {
    const {kind, text, memoId, replyId, original, base} = entry;
    const key = draftKey(entry);
    const copy = {kind, text, memoId, replyId, original, selection: selections.get(key)};
    if (base) copy.base = {id: base.id, text: base.text, updatedAt: base.updatedAt, documentPath: base.documentPath};
    if (kind === 'memo') copy.key = key;
    if (kind === 'memo' || kind === 'reply') copy.creationId = creationId(key);
    return copy;
  });
  return entries.length ? {entries, lastEditor} : null;
}

function selectDraft(input, key) {
  const range = selections.get(key) ?? [input.value.length, input.value.length, 'none'];
  input.setSelectionRange(...range);
}

function restoreDraftSnapshot(snapshot) {
  let latest;
  for (const entry of snapshot.entries) {
    const key = draftKey(entry);
    const memo = state.memos.find(item => item.id === (entry.memoId ?? entry.base?.id));
    if (entry.kind !== 'memo' && !memo) continue;
    if (entry.creationId) {
      const committed = entry.kind === 'memo' ? state.memos : memo.replies;
      if (committed.some(item => item.id === entry.creationId && editorText(item.text) ===
        (entry.kind === 'memo' ? entry.text : entry.text.trim()))) continue;
      if (!committed.some(item => item.id === entry.creationId)) creationIds.set(key, entry.creationId);
    }
    if (entry.kind === 'memo' && mode !== 'encrypted') restoreNewMemo(key, entry.text);
    else if (entry.kind === 'reply') replyDrafts.set(memo.id, entry.text);
    else if (entry.kind === 'edit') {
      if (editorText(memo.text) === entry.text) continue;
      editDrafts.set(memo.id, {...entry, conflict: !sameDocument(entry.base, memo)});
    } else if (entry.kind === 'reply-edit') {
      if (!memo.replies.some(reply => reply.id === entry.replyId && reply.text !== entry.text.trim())) continue;
      replyDialog.parked.set(key, {...entry, editorSession: Symbol()});
    } else continue;
    if (entry.selection) selections.set(key, entry.selection);
    if (key === snapshot.lastEditor || !latest || entry.kind === 'reply-edit') latest = entry;
  }
  if (!latest) return;
  if (latest.kind === 'memo') switchCompose(draftKey(latest));
  selectDraft(element('memo-input'), composeKey);
  const memoId = latest.memoId ?? latest.base?.id;
  if (memoId) openDetail(memoId);
  if (latest.kind === 'reply' || latest.kind === 'reply-edit') desk?.restoreThread(memoId);
  if (latest.kind === 'reply-edit') {
    replyDialog.open('edit', memoId, {id: latest.replyId, text: latest.original});
  }
  const input = element(latest.kind + '-input');
  lastEditor = draftKey(latest);
  input.focus();
  selectDraft(input, lastEditor);
  reportDraftStatus(t('초안을 복원했어요.'));
}

function recordSelection(event) {
  const input = event.target;
  if (!workspaceReady || input !== editorField() || !input.matches?.('textarea')) return;
  let key;
  if (input.id === 'memo-input') key = composeKey;
  if (input.id === 'reply-input' && detailId) key = 'reply-' + detailId;
  if (input.id === 'edit-input' && editBase) key = 'edit-' + editBase.id;
  if (input.id === 'reply-edit-input') {
    const draft = replyDialog.editDraft();
    if (draft) key = draftKey({...draft, kind: 'reply-edit'});
    else if (event.type === 'input') writer?.schedule();
  }
  if (!key) return;
  if (event.type !== 'input' && (!input.value || (input.id === 'edit-input' && input.value === editorText(editBase.text)))) return;
  const range = [input.selectionStart, input.selectionEnd, input.selectionDirection];
  const previous = selections.get(key);
  if (event.type !== 'input' && lastEditor === key && previous?.every((value, i) => value === range[i])) return;
  lastEditor = key;
  selections.set(key, range);
  writer?.schedule();
}

document.addEventListener('input', recordSelection);
document.addEventListener('selectionchange', recordSelection, true);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) writer?.flush().catch(() => {});
});
window.addEventListener('pagehide', () => { writer?.flush().catch(() => {}); });

// The desktop app hands Ctrl+W to the page so the editor can close a tab. In the journal
// layout it still closes the window, after the usual unsaved-draft check in beforeunload.
document.addEventListener('keydown', event => {
  if (desk || !globalThis.memogochiNative || event.defaultPrevented || event.isComposing || event.shiftKey || event.altKey
    || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'w' || document.querySelector('dialog[open]')) return;
  event.preventDefault();
  window.close();
});

window.addEventListener('beforeunload', event => {
  if (!workspaceReady || (writer ? writer.durable : !unsavedDrafts().length)) return;
  event.preventDefault();
  event.returnValue = true;
});

function validateFolderDraft(draft, entry) {
  const { kind, text, base, memoId } = entry;
  if (kind === 'memo') {
    if (!text.trim()) throw new DocumentWriteError(t('메모 내용을 적어 주세요.'));
    validateNewMemo(text);
  } else if (kind === 'edit') {
    const memo = findMemo(draft, base.id);
    if (entry.conflict || !sameDocument(base, memo)) throw new DocumentConflictError();
    if (memo.documentPath) {
      if (text.includes('\0')) throw new DocumentWriteError(t('널 문자는 파일에 저장할 수 없습니다.'));
    } else {
      if (!text.trim()) throw new DocumentWriteError(t('메모 내용을 적어 주세요.'));
      checkMemoSize(text);
    }
    return memo;
  } else {
    if (!text.trim()) throw new DocumentWriteError(t('답장 내용을 적어 주세요.'));
    if (text.trim().length > REPLY_LIMIT) throw new DocumentWriteError(t('답장은 65,536자까지 저장할 수 있습니다.'));
    if (kind === 'reply') findMemo(draft, memoId);
    else {
      try { return findOriginalReply(draft, entry).reply; }
      catch (error) { throw new DocumentConflictError(error.message); }
    }
  }
}

async function saveFolderDraft(entry) {
  const { kind, text, base, memoId } = entry;
  let savedId;
  const result = await change((draft, date) => {
    const original = validateFolderDraft(draft, entry);
    switch (kind) {
      case 'memo':
        savedId = addMemo(draft, text, date, creationId(draftKey(entry))).id;
        break;
      case 'reply':
        savedId = creationId('reply-' + memoId);
        addReply(draft, memoId, savedId, text.trim(), date);
        break;
      case 'edit': return writeMemoEdit(original, text);
      case 'reply-edit': original.text = text.trim();
    }
  });
  if (kind === 'memo') {
    savedFolderMemos.set(draftKey(entry), { id: savedId, text });
    creationIds.delete(draftKey(entry));
  }
  if (kind === 'reply') {
    savedFolderReplies.set(memoId, { id: savedId, text: text.trim() });
    creationIds.delete('reply-' + memoId);
  }
  if (kind === 'reply-edit') replyDialog.markEditSaved(entry);
  if (kind === 'edit') {
    const saved = result.payload.state.memos.find(memo => memo.id === base.id);
    if (editBase === base) editBase = saved;
    const hidden = editDrafts.get(base.id);
    if (hidden?.base === base) hidden.base = saved;
  }
  writer?.schedule();
  await writer?.flush().catch(() => {});
}

async function resolveFolderDrafts() {
  const expected = viewGeneration;
  await Promise.allSettled(pendingTextSaves);
  if (expected !== viewGeneration) return false;
  const drafts = unsavedDrafts();
  if (!drafts.length) return true;

  const dialog = element('folder-drafts-dialog');
  const back = element('folder-drafts-return');
  const discard = element('folder-drafts-discard');
  const save = element('folder-drafts-save');
  const status = element('folder-drafts-status');
  const lifetime = new AbortController();
  const { signal } = lifetime;
  let proceed = false;
  element('folder-drafts-description').textContent = t`저장하지 않은 작성본이 ${drafts.length}건 있습니다. 저장하면 현재 폴더에 기록한 뒤 선택한 폴더를 엽니다.`;
  status.textContent = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      lifetime.abort();
      status.textContent = '';
      resolve(proceed && expected === viewGeneration);
    }, { once: true });
    dialog.addEventListener('cancel', event => { if (save.disabled) event.preventDefault(); }, { signal });
    back.addEventListener('click', () => dialog.close(), { signal });
    discard.addEventListener('click', () => {
      proceed = true;
      dialog.close();
    }, { signal });
    save.addEventListener('click', async () => {
      back.disabled = discard.disabled = save.disabled = true;
      status.textContent = t('작성본을 현재 폴더에 저장하는 중입니다.');
      let saved = 0;
      try {
        const { payload } = await readPayload();
        for (const entry of drafts) validateFolderDraft(payload.state, entry);
        for (const entry of drafts) {
          if (expected !== viewGeneration || !dialog.open) return;
          await saveFolderDraft(entry);
          saved += 1;
        }
        proceed = true;
      } catch (error) {
        if (expected === viewGeneration) {
          folderDraftSaveNotice = textSaveError(error) + (saved ? t` 작성본 ${saved}건을 저장했고 ${drafts.length - saved}건이 남았습니다.` : '');
        }
      } finally {
        back.disabled = discard.disabled = save.disabled = false;
        if (dialog.open) dialog.close();
      }
    }, { signal });
    dialog.showModal();
  });
}

function restoreFolderEditor() {
  if (!workspaceReady) return;
  element('settings-dialog').close();
  if (!editorReturn.restore()) element('open-settings').focus({ preventScroll: true });
  if (!folderDraftSaveNotice) return;
  const focused = document.activeElement;
  const status = focused.closest('#reply-dialog') ? 'reply-dialog-status' : focused.closest('#detail-dialog') ? 'detail-status' : 'home-status';
  setStatus(status, folderDraftSaveNotice);
  folderDraftSaveNotice = undefined;
}

function selectionFilteredOut() {
  return element('archive-search').value.trim() && !element('archive-list').querySelector('[aria-current="true"]');
}

function openDetail(id, replyId, source) {
  desk?.showMemo();
  pendingArchiveChoice = undefined;
  const memo = state.memos.find(record => record.id === id);
  if (!memo) return;
  if (captureReturn?.target !== id) captureReturn = undefined;
  if (source) setArchiveOpen(true);
  detailSearch.reset();
  stopWatchingMemo?.();
  if (detailId !== id) {
    rememberDetailDrafts();
    if (!element('home-status').querySelector('[data-captured-memo]')) setStatus('home-status', '');
    replyDialog.park();
    element('reply-input').value = replyDrafts.get(id) ?? '';
    selectDraft(element('reply-input'), 'reply-' + id);
    replyDrafts.delete(id);
    element('document-path-choice').value = '';
    resetEdit();
    const draft = editDrafts.get(id);
    if (draft) {
      startEdit(draft.base, draft.text);
      selectDraft(element('edit-input'), 'edit-' + id);
      element('edit-conflict').hidden = !draft.conflict;
      element('edit-save').hidden = draft.conflict;
      editDrafts.delete(id);
    }
    setStatus('detail-status', '');
    setStatus('copy-status', '');
  }
  detailId = id;
  detailExpanded = true;
  if (desk && !editBase && !memo.documentMissing && !source?.dataset.hit) {
    startEdit(memo);
    const range = selections.get('edit-' + id);
    if (range) element('edit-input').setSelectionRange(...range);
    else element('edit-input').setSelectionRange(0, 0);
  }
  linkedReply = replyId;
  returnFocus = source;
  refreshArchive();
  if (selectionFilteredOut()) {
    element('archive-search').value = '';
    element('archive-search').dispatchEvent(new Event('input'));
  } else renderSelection();
  if (source) {
    const title = element('detail-title');
    if (desk && editBase && !source.dataset.hit) element('edit-input').focus({preventScroll: true});
    else title.focus({ preventScroll: true });
    // Beside the list (wide screens) the memo is already in view next to the clicked row,
    // so only scroll when its heading is off screen; below the list, bring it to the top.
    const beside = element('detail-dialog').offsetLeft > element('archive-list').offsetLeft;
    if (!desk) title.scrollIntoView({ block: beside ? 'nearest' : 'start', inline: 'nearest' });
    if (memo.createdOn < today() && !memo.documentMissing && (desk || !editBase)) {
      stopWatchingMemo = watchMemoReading(pet.reactToReading);
    }
  }
}

function openArchiveDetail(id, replyId, source) {
  if (!replyId && desk?.selectLinked(id, source?.dataset.hit)) return;
  // In the journal a path-only search also opens the selected note on the
  // first click. Only a second click should collapse it.
  const journalQuery = !desk && source?.matches('.archive-entry') ? element('archive-search').value.trim() : '';
  const query = source?.dataset.hit || journalQuery;
  if (!desk && source?.matches('.archive-entry') && detailExpanded && detailId === id && linkedReply === replyId
      && (!query || detailSearch.active)) {
    detailExpanded = false;
    renderSelection();
    refreshArchive();
    focusArchiveReturn(id);
    return;
  }
  openDetail(id, replyId, source);
  const memo = currentMemo();
  if (memo && query) {
    detailSearch.open(memo, query, replyId);
    if (desk && !element('match-tools').hidden) element('match-edit').focus({preventScroll: true});
  } else if (desk && editBase) desk.showEditor();
  const directory = folderConnection()?.directory;
  if (mode !== 'plain' || memo?.id !== id || !memo.documentPath || !directory) return;
  const choice = {};
  pendingArchiveChoice = choice;
  documentChanged(directory, memo).then(changed => {
    if (changed && pendingArchiveChoice === choice) refresh();
  }).catch(() => {
    if (pendingArchiveChoice === choice) refresh();
  });
}

function renderSelection() {
  const filteredOut = selectionFilteredOut();
  const hasMemo = detailExpanded && Boolean(currentMemo()) && (desk || !filteredOut || detailSearch.active);
  markdownButton.hidden = !hasMemo || mode !== 'plain' || folderConnection()?.profile || Boolean(currentMemo().documentPath);
  element('detail-dialog').hidden = !hasMemo;
  element('detail-outside-results').hidden = !hasMemo || !filteredOut;
  element('capture-return').hidden = !hasMemo || captureReturn?.target !== detailId;
  if (hasMemo) {
    renderDetail();
    detailSearch.paint();
  }
  else {
    detailSearch.reset();
    stopWatchingMemo?.();
    documentPreview.reset();
    replyPreviews.reset();
  }
  desk?.render();
}

function closeDetail(restoreFocus = true, { keepReplyEditor = false } = {}) {
  if (restoreFocus && captureReturn && captureReturn.target === detailId) return returnFromCapture();
  captureReturn = undefined;
  rememberDetailDrafts();
  pendingArchiveChoice = undefined;
  if (keepReplyEditor) replyDialog.reattach();
  else replyDialog.park();
  if (restoreFocus && returnFocus?.dataset.memoId) {
    focusArchiveReturn(detailId);
  } else if (restoreFocus && returnFocus?.isConnected && !returnFocus.closest('[hidden]') && !returnFocus.disabled) {
    returnFocus.focus();
  } else if (restoreFocus) {
    element('memo-input').focus();
  }
  detailId = undefined;
  detailExpanded = false;
  linkedReply = undefined;
  returnFocus = undefined;
  element('reply-input').value = '';
  resetEdit();
  setStatus('detail-status', '');
  setStatus('copy-status', '');
  refreshArchive();
  renderSelection();
}

element('edit-memo').addEventListener('click', () => {
  const memo = currentMemo();
  if (!memo || memo.documentMissing) return;
  if (element('edit-form').hidden) {
    startEdit(memo);
    // Editing on request puts the textarea in place of the rendered original (styles.css);
    // the edit that continues a just-saved memo keeps the original in view.
    if (!desk) element('edit-form').dataset.replacesOriginal = '';
  }
  desk?.showEditor();
  element('edit-input').focus();
  detailSearch.selectHit(element('edit-input'));
});

function startEdit(memo, text = memo.text) {
  stopWatchingMemo?.();
  resetEdit();
  editBase = memo;
  editSession = Symbol();
  const input = element('edit-input');
  input.value = text;
  input.required = !memo.documentPath;
  if (mode === 'encrypted' && !memo.documentPath && memo.text.length <= 2000) input.maxLength = 2000;
  else input.removeAttribute('maxlength');
  element('edit-form').hidden = false;
  setStatus('detail-status', '');
}

function resetEdit() {
  editBase = editSession = undefined;
  element('edit-form').hidden = true;
  delete element('edit-form').dataset.replacesOriginal;
  element('edit-save').hidden = false;
  element('edit-input').value = '';
  element('edit-conflict').hidden = true;
  element('edit-conflict-draft').textContent = '';
  element('edit-conflict-disk').textContent = '';
}

function hideEdit() {
  resetEdit();
  (element('edit-memo').disabled ? element('detail-title') : element('edit-memo')).focus();
}
element('edit-cancel').addEventListener('click', () => { hideEdit(); writer?.schedule(); });
element('edit-input').addEventListener('input', () => renderEditConflict(currentMemo()));
element('use-disk-edit').addEventListener('click', () => {
  const memo = currentMemo();
  if (!memo || memo.documentMissing) return;
  startEdit(memo);
  desk?.showEditor();
  element('edit-input').focus();
  writer?.schedule();
});
element('keep-edit-draft').addEventListener('click', async event => {
  const button = event.currentTarget;
  const id = detailId;
  const expected = viewGeneration;
  const base = editBase;
  const text = element('edit-input').value;
  let newId;
  if (!base || base.id !== id || button.disabled || element('edit-conflict').hidden) return;
  button.disabled = true;
  try {
    await change((draft, date) => {
      const memo = newMemo(text, date);
      draft.memos.push(memo);
      newId = memo.id;
    });
    if (expected === viewGeneration && editBase === base && element('edit-input').value === text) {
      resetEdit();
      openDetail(newId);
      writer?.schedule();
      element('detail-title').focus();
      setStatus('detail-status', t('작성본을 새 메모로 저장했어요.'));
    }
  } catch (error) {
    if (expected === viewGeneration && editBase === base) {
      setStatus('detail-status', textSaveError(error));
    }
  } finally {
    button.disabled = false;
  }
});

function describeDeletion(memo, changed = false) {
  const count = memo.replies.length;
  deletionTarget = memo;
  element('delete-target').textContent = memo.documentPath || memoExcerpt(memo, 80).trim().split(/\r?\n/)[0] || t('빈 메모');
  const message = count
    ? t`메모에 남긴 답장 ${count}개가 함께 삭제됩니다.`
    : t('이 메모에는 답장이 없습니다. 삭제한 메모는 되돌릴 수 없습니다.');
  const summary = memo.documentPath ? message + (memo.documentMissing
    ? t(' 사라진 파일에 연결된 메모 기록을 지웁니다.')
    : t(' 전체 메모에서 지우고 폴더의 원본 파일은 보관합니다.')) : message;
  const changedMessage = t('메모나 답장이 바뀌었습니다.');
  element('delete-message').textContent = changed ? t`${changedMessage} ${summary} 삭제하려면 다시 확인해 주세요.` : summary;
}

element('delete-memo').addEventListener('click', () => {
  describeDeletion(currentMemo());
  element('delete-dialog').showModal();
});

element('delete-confirm').addEventListener('click', async () => {
  const base = deletionTarget;
  const id = base.id;
  const button = element('delete-confirm');
  let updatedMemo;
  button.disabled = true;
  try {
    await change((draft) => {
      const memo = draft.memos.find((record) => record.id === id);
      if (!memo) return;
      if (memo.replies.length !== base.replies.length ||
        memo.documentMissing !== base.documentMissing || memo.text !== base.text ||
        memo.updatedAt !== base.updatedAt || memo.documentPath !== base.documentPath
      ) {
        updatedMemo = memo;
        return false;
      }
      draft.memos = draft.memos.filter((memo) => memo.id !== id);
      if (draft.shop?.displayMemoId === id) delete draft.shop.displayMemoId;
      if (draft.shop?.guestMemoId === id) {
        delete draft.shop.guestMemoId;
        delete draft.shop.guestReplyId;
      }
      draft.props = draft.props.filter((prop) => prop.memoId !== id);
      for (const entry of draft.daily) {
        if (entry.memoId !== id) continue;
        entry.memoId = null;
        entry.folded = true;
      }
    });
    if (updatedMemo) {
      if (element('delete-dialog').open && detailId === id) {
        describeDeletion(updatedMemo, true);
        element('delete-cancel').focus();
      }
      return;
    }
    setStatus('home-status', t('메모를 삭제했어요.'));
  } catch {
    element('delete-dialog').close();
    setStatus('detail-status', t('메모를 삭제하지 못했습니다. 다시 시도해 주세요.'));
  } finally {
    button.disabled = false;
  }
});

element('detail-close').addEventListener('click', () => closeDetail());
element('detail-dialog').addEventListener('keydown', (event) => {
  if (!desk && event.key === 'Escape' && !event.isComposing && event.keyCode !== 229) closeDetail();
});
function closeSettings() {
  if (restoreSettingsEditor) {
    restoreSettingsEditor = false;
    restoreFolderEditor();
  } else element('settings-dialog').close();
}

element('settings-close').addEventListener('click', closeSettings);
element('delete-cancel').addEventListener('click', () => element('delete-dialog').close());

let lastDirectory;
let choosingFolder = false;
let restoreSettingsEditor = false;

function reopenLastFolder() {
  return useFolder(lastDirectory, { reopen: true, remember: false });
}

function showLastFolderError(error) {
  const name = lastDirectory.name;
  element('reopen-last-folder').hidden = false;
  element('reopen-last-folder').textContent = name + t(' 다시 연결');
  element('choose-first-folder').textContent = t('기존 저장 폴더 찾아 열기');
  element('choose-new-folder').hidden = false;
  element('folder-start-status').textContent = '「' + name + '」 ' + (lastDirectory.fileSet ? t('저장 파일을') : t('폴더를')) + t(' 열 수 없습니다. ') + error.message;
}

async function restoreLastFolder() {
  try {
    await restoreStorage(directory => { lastDirectory = directory; });
  } catch (error) {
    if (lastDirectory) showLastFolderError(error);
    else element('folder-start-status').textContent = t('마지막 폴더를 확인할 수 없습니다. 저장 폴더를 선택해 주세요.') + ' ' + error.message;
  }
}

element('reopen-last-folder').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = element('choose-first-folder').disabled = element('choose-new-folder').disabled = true;
  try {
    await reconnectFolder(lastDirectory);
    await reopenLastFolder();
    clearSensitive(false);
    await refresh();
  } catch (error) { showLastFolderError(error); }
  finally { button.disabled = element('choose-first-folder').disabled = element('choose-new-folder').disabled = false; }
});

function chooseFolderStart(directory, legacyAvailable) {
  const dialog = element('folder-switch-dialog');
  const encrypted = mode === 'encrypted';
  const copyAvailable = !encrypted || workspaceReady;
  element('folder-switch-description').textContent = '「' + directory.name + t('」에 메모고치 저장 파일이 없습니다.');
  const active = folderConnection();
  const source = '「' + (active.profile ? t('이 기기의 Chrome 프로필') : active.directory.name) + '」';
  const destination = encrypted ? t('일반 폴더') : t('대상 저장 파일');
  const copyScope = copyAvailable ? t('기록 복사는 ') + source + t('의 메모 본문, 답장, 펫 기록과 최근 가져오기를 되돌리는 정보를 ')
    + destination + t('에 평문으로 저장합니다.')
    : t('기록을 복사하려면 먼저 ') + source + t('의 잠금을 해제해 주세요.');
  const legacyScope = legacyAvailable ? t(' 이전 프로필 기록을 옮기면 대상에서 확인한 뒤 Chrome 프로필의 기록을 정리합니다.') : '';
  element('folder-switch-scope').textContent = copyScope + t(' 새로 시작은 대상 폴더의 문서를 읽어 새 저장소를 엽니다.') + legacyScope;
  element('folder-switch-copy').hidden = !copyAvailable;
  element('folder-switch-legacy').hidden = !legacyAvailable;
  dialog.returnValue = '';
  return new Promise(resolve => {
    dialog.addEventListener('close', () => {
      element('folder-switch-description').textContent = '';
      element('folder-switch-scope').textContent = '';
      resolve(dialog.returnValue);
    }, { once: true });
    dialog.showModal();
  });
}

async function displaySelectedFolder(selection, date) {
  if (selection.same) return;
  // The user has explicitly saved or discarded the drafts from the previous location.
  const cleanup = writer?.discard().then(() => true, () => false);
  mode = selection.mode;
  clearSensitive(mode === 'encrypted');
  if (mode === 'plain') {
    await renderPayload(selection.result, date, mode);
    folderFiles.update(folderConnection());
  }
  if (cleanup && !await cleanup) setStatus('home-status', t('이전 저장소의 보관된 초안을 지우지 못했어요.'));
}

let vaultFileTypes;
onLanguage(() => {
  vaultFileTypes = [{ description: t('메모고치 저장 파일'), accept: { 'application/json': ['.json'] } }];
});
const pickDirectory = () => window.showDirectoryPicker({ mode: 'readwrite' });
const createVaultFile = async () => FileSet.open(await window.showSaveFilePicker({
  id: 'memogochi-vault', suggestedName: t('메모고치.json'), types: vaultFileTypes
}));
async function openVaultFile() {
  const [vault] = await window.showOpenFilePicker({ id: 'memogochi-vault', types: vaultFileTypes });
  // The open picker grants read access only; the vault also needs write access.
  if (await vault.requestPermission({ mode: 'readwrite' }) !== 'granted') {
    throw new FolderAccessError(t('저장 파일을 열려면 읽기와 쓰기를 허용해 주세요.'));
  }
  return FileSet.open(vault);
}

async function chooseFolder(button, reopen, pick = pickDirectory) {
  if (choosingFolder || copyTarget) return;
  const expected = viewGeneration;
  const settings = button.closest('#settings-dialog');
  let directory;
  let switching = false;
  choosingFolder = true;
  restoreSettingsEditor = false;
  if (settings) element('settings-close').disabled = true;
  button.disabled = true;
  try {
    directory = await pick();
    if (expected !== viewGeneration) return;
    const { choice, legacyAvailable } = await inspectFolder(directory, { reopen });
    if (expected !== viewGeneration) return;
    if (choice === 'same') {
      if (settings) restoreFolderEditor();
      if (reopen) await refresh();
      return;
    }
    let initialize;
    if (choice === 'empty' && folderConnection()) {
      initialize = await chooseFolderStart(directory, legacyAvailable);
      if (expected !== viewGeneration) return;
      if (!['copy', 'fresh', 'legacy'].includes(initialize)) {
        if (settings) restoreFolderEditor();
        return;
      }
      if (initialize === 'copy' && mode === 'encrypted') {
        if (directory.fileSet) throw new Error(t('암호화한 기록은 빈 폴더로만 복사할 수 있습니다. 「저장 폴더 선택」으로 폴더를 골라 주세요.'));
        showCopyTarget(directory, expected);
        return;
      }
    }
    if (workspaceReady && !await resolveFolderDrafts()) {
      if (settings && expected === viewGeneration) restoreFolderEditor();
      return;
    }
    if (expected !== viewGeneration) return;
    switching = true;
    const date = today();
    const selection = await useFolder(directory, { reopen: reopen || choice === 'existing', initialize, date });
    await displaySelectedFolder(selection, date);
    if (!selection.same && !selection.remembered) {
      setStatus(workspaceReady ? 'home-status' : 'unlock-status', t('폴더를 열었지만 다음 실행을 위한 연결 정보를 저장하지 못했습니다.'));
    }
  } catch (error) {
    if (expected !== viewGeneration) return;
    if (!directory && error.name === 'AbortError') {
      if (settings) restoreFolderEditor();
    } else if (!folderConnection()) element('folder-start-status').textContent = error.message;
    else if (!element('lock-screen').hidden) setStatus('unlock-status', error.message);
    else if (settings && switching) {
      restoreFolderEditor();
      const focused = document.activeElement;
      const status = focused.closest('#reply-dialog') ? 'reply-dialog-status' : focused.closest('#detail-dialog') ? 'detail-status' : 'home-status';
      setStatus(status, error.message);
    } else {
      restoreSettingsEditor = Boolean(settings);
      setStatus(reopen ? 'startup-status' : 'settings-status', error.message);
    }
  } finally {
    choosingFolder = false;
    if (settings) element('settings-close').disabled = false;
    button.disabled = false;
  }
}

element('choose-first-folder').addEventListener('click', event => chooseFolder(event.currentTarget, Boolean(lastDirectory)));
element('choose-new-folder').addEventListener('click', event => chooseFolder(event.currentTarget, false));
element('create-vault-file').addEventListener('click', event => chooseFolder(event.currentTarget, false, createVaultFile));
element('open-vault-file').addEventListener('click', event => chooseFolder(event.currentTarget, true, openVaultFile));
element('settings-create-vault-file').addEventListener('click', event => chooseFolder(event.currentTarget, false, createVaultFile));
element('settings-open-vault-file').addEventListener('click', event => chooseFolder(event.currentTarget, true, openVaultFile));
element('choose-locked-folder').addEventListener('click', event => chooseFolder(event.currentTarget, false));
const copyDialog = element('vault-copy-dialog');
let copyTarget;
let copyView;

function showCopyTarget(target, expected) {
  copyTarget = target;
  copyView = expected;
  const profile = folderConnection().profile;
  setStatus('vault-copy-title', profile ? t('공유 폴더로 옮기기') : t('일반 폴더로 복사'));
  element('encrypted-copy-notice').hidden = profile;
  setStatus('vault-copy-description', profile
    ? t`메모와 답장, 펫 기록을 「${target.name}」에 평문으로 저장합니다. 확인이 끝나면 이 폴더가 기본 저장 위치가 됩니다.`
    : '「' + folderConnection().directory.name + t('」의 메모, 답장, 펫 기록과 최근 가져오기를 되돌리는 정보를 「')
    + target.name + t('」에 평문으로 복사합니다. 연결된 문서는 두 폴더에서 같은 상대 경로로 찾을 수 있습니다.'));
  setStatus('vault-copy-status', '');
  copyDialog.showModal();
}

async function chooseCopyTarget(event) {
  if (choosingFolder || copyTarget) return;
  const settings = event.currentTarget.closest('#settings-dialog');
  const status = settings ? 'settings-status' : 'home-status';
  const expected = viewGeneration;
  choosingFolder = true;
  restoreSettingsEditor = false;
  if (!settings) editorReturn.capture();
  else element('settings-close').disabled = true;
  try {
    const target = await window.showDirectoryPicker({ mode: 'readwrite', id: 'jjokmun-copy' });
    if (folderConnection()?.profile) {
      const entry = await target.keys().next();
      if (!entry.done && !(await readVaultFile(target, true, true))?.copyFingerprint) {
        throw new Error(t`「${target.name}」에 기존 파일이 있습니다(${entry.value}). 빈 폴더를 선택해 주세요.`);
      }
    }
    if (expected !== viewGeneration || (mode !== 'encrypted' && !folderConnection()?.profile)) return;
    showCopyTarget(target, expected);
  } catch (error) {
    if (expected !== viewGeneration) return;
    if (error.name === 'AbortError') restoreFolderEditor();
    else {
      restoreSettingsEditor = Boolean(settings);
      setStatus(status, error.message);
    }
  } finally {
    choosingFolder = false;
    if (settings) element('settings-close').disabled = false;
  }
}
for (const button of document.querySelectorAll('#move-profile, #copy-vault, .legacy-writing button')) button.addEventListener('click', chooseCopyTarget);
element('vault-copy-cancel').addEventListener('click', () => copyDialog.close());
copyDialog.addEventListener('close', () => {
  const restore = copyView === viewGeneration;
  copyTarget = undefined;
  copyView = undefined;
  element('vault-copy-description').textContent = '';
  element('vault-copy-status').textContent = '';
  if (restore) restoreFolderEditor();
});
copyDialog.addEventListener('cancel', event => {
  if (element('vault-copy-confirm').disabled) event.preventDefault();
});
element('vault-copy-confirm').addEventListener('click', async event => {
  const target = copyTarget;
  if (!target) return;
  const expected = viewGeneration;
  const button = event.currentTarget;
  button.disabled = element('vault-copy-cancel').disabled = true;
  try {
    if (!await resolveFolderDrafts()) {
      if (expected === viewGeneration) copyDialog.close();
      return;
    }
    if (expected !== viewGeneration) return;
    setStatus('vault-copy-status', t('문서를 복사하고 메모, 답장, 펫 기록을 다시 읽어 확인하고 있습니다.'));
    const date = today();
    const profile = folderConnection().profile;
    let selection;
    if (profile) selection = await moveProfileToFolder(target, date);
    else {
      await copyVaultToFolder(target);
      if (expected !== viewGeneration) return;
      selection = await useFolder(target, { reopen: true, date });
    }
    await displaySelectedFolder(selection, date);
    setStatus('home-status', profile ? t`이제 「${target.name}」에 저장합니다. 데스크톱 앱에서도 이 폴더를 열어 주세요.`
      : '「' + target.name + t('」에 복사한 메모, 답장, 펫 기록을 확인했습니다.')
      + (selection.remembered ? '' : t(' 다음 실행 때 이 폴더를 다시 선택해 주세요.')));
    element('journal').scrollIntoView();
    element('memo-input').focus({ preventScroll: true });
  } catch (error) {
    const message = error.name === 'QuotaExceededError' ? textSaveError(error) : error.message;
    if (expected === viewGeneration) setStatus('vault-copy-status', t('복사를 마치지 못했습니다. ') + message);
  } finally {
    button.disabled = element('vault-copy-cancel').disabled = false;
  }
});

element('choose-folder').addEventListener('click', event => chooseFolder(event.currentTarget, false));
element('open-profile').addEventListener('click', event => chooseFolder(event.currentTarget, true, () => folderConnection().profileDirectory));
element('storage-relocate').addEventListener('click', event => chooseFolder(event.currentTarget, true));
element('settings-dialog').addEventListener('cancel', event => {
  if (choosingFolder || copyTarget) event.preventDefault();
  else if (restoreSettingsEditor) {
    event.preventDefault();
    closeSettings();
  }
});
element('grant-file-access').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const remaining = await reconnectFolder();
    await refresh();
    setStatus('home-status', remaining > 0
      ? t('파일 ') + remaining + t('개가 아직 권한을 기다립니다. 「파일 권한 다시 허용」을 한 번 더 눌러 주세요.')
      : t('연결한 파일의 권한을 다시 허용했습니다.'));
  } catch (error) { setStatus('home-status', error.message); }
  finally { button.disabled = false; }
});

element('storage-reconnect').addEventListener('click', async () => {
  try {
    await reconnectFolder();
    await refresh();
  } catch (error) { setStatus('startup-status', error.message); }
});

element('open-settings').addEventListener('click', () => {
  setStatus('settings-status', '');
  restoreSettingsEditor = false;
  editorReturn.capture();
  element('settings-dialog').showModal();
});

const clearBackupDialogs = bindBackupDialogs({
  activeView: () => workspaceReady && !lockPending ? viewGeneration : undefined,
  today,
  setStatus,
  announce,
  renderResult: renderPayload
});

element('lock-vault').addEventListener('click', async () => {
  if (!workspaceReady || lockPending || mode !== 'encrypted') return;
  lockPending = true;
  clearSensitive(true);
  element('unlock-submit').disabled = true;
  try {
    await lockVault();
  } catch {
    setStatus('unlock-status', t('잠금 상태를 저장하지 못했습니다. 열린 메모고치 탭을 모두 닫아 주세요.'));
  } finally {
    announce('security');
    lockPending = false;
    element('unlock-submit').disabled = false;
    element('unlock-password').focus();
    refresh();
  }
});

element('unlock-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = element('unlock-submit');
  if (lockPending || button.disabled || element('lock-screen').hidden) return;
  const expected = viewGeneration;
  const input = element('unlock-password');
  const password = input.value;
  input.value = '';
  button.disabled = true;
  try {
    await unlockVault(password);
    if (expected !== viewGeneration) return;
    await refresh();
    if (workspaceReady && !lastEditor) document.querySelector('.writing .legacy-writing button').focus();
  } catch (error) {
    if (expected === viewGeneration) {
      setStatus('unlock-status', error.message || t('저장소를 열지 못했습니다.'));
      input.focus();
    }
  } finally {
    button.disabled = false;
  }
});

function announce(type) {
  const active = folderConnection();
  // A file mode set is sent as its vault handle, which other tabs can compare.
  if (active) channel.postMessage({ type, directory: active.directory.vault ?? active.directory });
}

channel.addEventListener('message', async ({ data }) => {
  const active = folderConnection();
  if (!active || !data?.directory || !await active.directory.isSameEntry(data.directory) || active !== folderConnection()) return;
  if (data.type === 'security') {
    dropVaultKey();
    clearSensitive(mode === 'encrypted');
  }
  refresh();
});
function refreshOnReturn() {
  if (!choosingFolder && !copyTarget) refresh();
}

window.addEventListener('focus', refreshOnReturn);
window.addEventListener('pageshow', refreshOnReturn);
window.addEventListener('pagehide', () => {
  if (mode === 'encrypted') {
    dropVaultKey();
    clearSensitive(true);
  }
});
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshOnReturn(); });
setInterval(async () => {
  if (lockPending || choosingFolder || copyTarget || !folderConnection()) return;
  try {
    const security = await vaultStatus();
    if (today() !== displayedDate || security.mode !== mode || (security.locked && workspaceReady)) refresh();
  } catch (error) {
    if (workspaceReady && error instanceof FolderAccessError) refresh();
  }
}, 5000);
pendingRefresh = restoreLastFolder();
refresh();
