import { language, onLanguage, t } from '../language.js';
import { VAULT_FILE, scanFiles } from '../folder.js';
import { element } from './dom.js';
import { bindDocumentPreview } from './document-preview.js';
import { decodeText, documentFormat, encodingLabels, MAX_DOCUMENT_BYTES } from '../documents.js';

const PAGE_SIZE = 100;

export function bindFolderFiles({ canOpenMemo, openMemo, resolveLink, openLinkedMemo }) {
  const panel = element('folder-files');
  const list = element('file-list');
  const preview = element('file-dialog');
  const download = element('file-download');
  const openInJournal = element('open-file-memo');
  const editFile = document.createElement('button');
  editFile.id = 'edit-folder-file';
  editFile.type = 'button';
  editFile.className = 'document-action';
  editFile.hidden = true;
  openInJournal.after(editFile);
  onLanguage(() => {
    editFile.textContent = language === 'ko' ? '편집기로 열기' : 'Open in editor';
  });
  const search = element('file-search');
  let connection, scan, files = [], limit = PAGE_SIZE, skipped = 0, objectUrl, previewId = 0;
  const documentPreview = bindDocumentPreview({
    raw: element('file-content'), preview: element('file-preview'), toggle: element('toggle-file-source'),
    folder: () => connection?.directory,
    hasDocument: canOpenMemo,
    resolveMemo: resolveLink,
    openMemo(id) {
      preview.close();
      openLinkedMemo(id, document.activeElement);
    },
    openDocument(path) {
      preview.close();
      openMemo(path, document.activeElement);
    }
  });

  function clearPreview() {
    previewId++;
    documentPreview.reset(false);
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
    openInJournal.hidden = true;
    openInJournal.onclick = null;
    editFile.hidden = true;
    editFile.onclick = null;
    download.removeAttribute('href');
    download.removeAttribute('download');
    for (const id of ['file-title', 'file-content', 'file-info']) element(id).textContent = '';
  }

  async function openFile(entry, source) {
    clearPreview();
    const expected = previewId;
    element('file-title').textContent = entry.path;
    element('file-info').textContent = t('파일을 여는 중입니다.');
    openInJournal.hidden = !canOpenMemo(entry.path);
    openInJournal.onclick = () => {
      preview.close();
      openMemo(entry.path, source);
    };
    preview.showModal();
    try {
      const file = await entry.handle.getFile();
      const format = documentFormat(entry.path);
      const renderable = format && format !== 'text' && file.size <= MAX_DOCUMENT_BYTES;
      const bytes = new Uint8Array(await (renderable ? file : file.slice(0, 128 * 1024)).arrayBuffer());
      if (expected !== previewId || !preview.open) return;
      objectUrl = URL.createObjectURL(file);
      download.href = objectUrl;
      download.download = file.name;
      const partial = bytes.length < file.size;
      let content, encoding;
      try {
        const decoded = decodeText(bytes, { stream: partial });
        if (!decoded.text.includes('\0')) ({ text: content, encoding } = decoded);
      } catch {}
      element('file-info').textContent = file.size.toLocaleString('ko-KR') + t('바이트 · ') +
        (content === undefined ? t('원본 파일을 저장해서 열 수 있습니다.') : (partial ? t('앞부분 128 KiB 미리보기') : t('전체 내용'))
          + (encoding === 'utf-8' ? '' : ' · ' + encodingLabels[encoding]));
      element('file-content').textContent = content ?? '';
      // The preview may only contain a prefix. Pass the original handle so
      // the external editor can validate the entire file before editing.
      if (content !== undefined && openInJournal.hidden && document.body.classList.contains('editor-layout')) {
        editFile.hidden = false;
        editFile.onclick = () => {
          preview.close();
          document.dispatchEvent(new CustomEvent('edit-folder-file', { detail: entry.handle }));
        };
      }
      if (renderable && content !== undefined) {
        documentPreview.update({ documentPath: entry.path, documentFormat: format, text: content });
      }
    } catch {
      if (expected === previewId) element('file-info').textContent = t('파일을 열 수 없습니다. 폴더를 새로고침해 주세요.');
    }
  }

  function render() {
    const query = search.value.trim().toLocaleLowerCase();
    const matches = query ? files.filter(file => file.path.toLocaleLowerCase().includes(query)) : files;
    const rows = matches.slice(0, limit).map(entry => {
      const li = document.createElement('li');
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = entry.path;
      button.addEventListener('click', () => openFile(entry, button));
      li.append(button);
      return li;
    });
    list.replaceChildren(...rows);
    element('more-files').hidden = matches.length <= limit;
    element('file-status').textContent = (query ? t('검색 결과 ') : t('파일 ')) + matches.length + t('개') +
      (skipped ? t(' · 접근할 수 없는 하위 폴더 ') + skipped + t('개') : '');
  }

  async function rescan() {
    scan?.abort();
    if (!connection) return;
    scan = new AbortController();
    const { signal } = scan;
    element('file-status').textContent = t('하위 폴더를 읽는 중입니다.');
    try {
      const result = await scanFiles(connection.directory, signal);
      if (signal.aborted) return;
      files = result.files;
      skipped = result.skipped.length;
      render();
    } catch {
      if (!signal.aborted) element('file-status').textContent = t('폴더를 읽지 못했습니다. 접근 권한을 확인해 주세요.');
    }
  }

  function reset() {
    scan?.abort();
    scan = undefined;
    connection = undefined;
    files = [];
    skipped = 0;
    limit = PAGE_SIZE;
    search.value = '';
    panel.hidden = true;
    panel.open = false;
    list.replaceChildren();
    if (preview.open) preview.close();
    clearPreview();
    element('storage-location').textContent = '';
    element('file-status').textContent = '';
  }

  panel.addEventListener('toggle', () => { if (panel.open && !scan) rescan(); });
  preview.addEventListener('close', clearPreview);
  element('file-close').addEventListener('click', () => preview.close());
  element('scan-files').addEventListener('click', rescan);
  element('more-files').addEventListener('click', () => {
    const firstNewIndex = limit;
    limit += PAGE_SIZE;
    render();
    list.children[firstNewIndex]?.firstElementChild.focus();
  });
  search.addEventListener('input', () => { limit = PAGE_SIZE; render(); });
  function location(next) {
    if (next.profile) return t('이 기기의 Chrome 프로필');
    return next.directory.fileSet ? next.directory.name + t(' (저장 파일, 연결한 파일만 사용)') : next.directory.name + ' / ' + VAULT_FILE;
  }
  return { reset, update(next) {
    element('storage-location').textContent = next ? location(next) : t('저장 폴더를 선택해 주세요.');
    if (connection?.id === next?.id) {
      if (panel.open) render();
      return;
    }
    reset();
    connection = next;
    if (next) {
      element('storage-location').textContent = location(next);
      panel.hidden = false;
    }
  } };
}
