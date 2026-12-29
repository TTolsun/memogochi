import { t } from '../language.js';
import { element } from './dom.js';

export function findOriginalReply(draft, { memoId, replyId, original }) {
  const memo = draft.memos.find(item => item.id === memoId);
  const reply = memo?.replies.find(item => item.id === replyId);
  if (!reply) throw new Error(t('이미 삭제된 답장입니다.'));
  if (reply.text !== original) throw new Error(t('다른 탭에서 답장이 바뀌었습니다. 취소한 뒤 최신 내용을 확인해 주세요.'));
  return { memo, reply };
}

// Older backups only require reply IDs to be unique within their memo.
export function replyEditKey(memoId, replyId) {
  return 'reply-edit-' + JSON.stringify([memoId, replyId]);
}

export function bindReplyDialog(change, onClose) {
  const modal = element('reply-modal');
  const dialog = element('reply-dialog');
  const expand = element('reply-expand');
  const input = element('reply-edit-input');
  const confirm = element('reply-dialog-confirm');
  const cancel = element('reply-dialog-cancel');
  const status = element('reply-dialog-status');
  let target;
  const parked = new Map();

  function updateEditButton(button, memoId, replyId) {
    if (!button) return;
    const resume = parked.has(replyEditKey(memoId, replyId));
    button.textContent = resume ? t('이어서 수정') : t('수정');
    button.setAttribute('aria-label', resume ? t('답장 이어서 수정') : t('답장 수정'));
  }

  function rowFor(id) {
    return element('detail-replies').querySelector(`[data-reply-id="${CSS.escape(id)}"]`);
  }

  function moveEditor(parent) {
    if (parent.moveBefore) parent.moveBefore(modal, null);
    else {
      const focused = document.activeElement;
      const expanded = modal.open;
      if (expanded) modal.close();
      parent.append(modal);
      if (expanded) modal.showModal();
      if (dialog.contains(focused)) focused.focus({preventScroll: true});
    }
  }

  function placeEditor(row) {
    const expanded = !row;
    const scroll = input.scrollTop / Math.max(1, input.scrollHeight - input.clientHeight);
    if (modal.open) modal.close();
    // Reparenting on expand would clear Chromium's native text undo history.
    if (row && modal.parentElement !== row) row.append(modal);
    expand.textContent = expanded ? t('원래 크기로') : t('넓게 펼치기');
    expand.setAttribute('aria-expanded', String(expanded));
    if (expanded) modal.showModal();
    input.focus({preventScroll: true});
    input.scrollTop = scroll * (input.scrollHeight - input.clientHeight);
    if (row) dialog.scrollIntoView({block: 'nearest'});
  }

  function collapse() {
    const row = rowFor(target.replyId);
    if (row) placeEditor(row);
  }
  expand.addEventListener('click', () => modal.open ? collapse() : placeEditor());

  // Keep the editor connected while the thread is rebuilt.
  function reattach(row) {
    if (target?.action !== 'edit') return;
    expand.hidden = !row;
    if (!row) {
      moveEditor(document.body);
      if (!modal.open) placeEditor();
      status.textContent = t('이미 삭제된 답장입니다.');
      return;
    }
    moveEditor(row);
  }

  function reset() {
    target = undefined;
    input.value = '';
    element('reply-delete-text').textContent = '';
    element('reply-delete-message').textContent = '';
    status.textContent = '';
    if (modal.open) modal.close();
    document.body.append(modal);
    onClose();
  }

  function park() {
    if (!target) return;
    const draft = editDraft();
    if (draft) {
      const selection = [input.selectionStart, input.selectionEnd, input.selectionDirection];
      parked.set(replyEditKey(draft.memoId, draft.replyId), {...draft, selection});
      updateEditButton(rowFor(draft.replyId)?.querySelector('[data-action="edit"]'), draft.memoId, draft.replyId);
    }
    reset();
  }

  function open(action, memoId, reply) {
    park();
    const editing = action === 'edit';
    const key = replyEditKey(memoId, reply.id);
    const draft = editing ? parked.get(key) : undefined;
    if (draft) {
      parked.delete(key);
      updateEditButton(rowFor(reply.id)?.querySelector('[data-action="edit"]'), memoId, reply.id);
    }
    target = { action, memoId, replyId: reply.id, original: draft ? draft.original : reply.text, editorSession: Symbol() };
    element('reply-dialog-title').textContent = editing ? t('답장 수정') : t('답장을 삭제할까요?');
    element('reply-edit-field').hidden = !editing;
    element('reply-delete-preview').hidden = editing;
    input.disabled = !editing;
    input.value = editing ? draft?.text ?? reply.text : '';
    expand.hidden = !editing;
    element('reply-delete-text').textContent = editing ? '' : reply.text;
    element('reply-delete-message').textContent = t('삭제한 답장은 되돌릴 수 없습니다.');
    confirm.textContent = editing ? t('답장 수정 저장') : t('삭제');
    confirm.classList.toggle('danger', !editing);
    status.textContent = '';
    if (editing) {
      placeEditor(rowFor(reply.id));
      if (draft?.selection) input.setSelectionRange(...draft.selection);
    } else {
      modal.showModal();
      cancel.focus();
    }
  }

  function closeAndFocus() {
    const { replyId, action } = target;
    reset();
    const row = rowFor(replyId);
    (row?.querySelector(`[data-action="${action}"]`) || element('reply-input')).focus();
  }

  cancel.addEventListener('click', closeAndFocus);
  modal.addEventListener('cancel', event => {
    event.preventDefault();
    if (confirm.disabled || !target) return;
    if (target.action === 'edit') collapse();
    else closeAndFocus();
  });
  dialog.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.stopPropagation();
    if (modal.open || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!confirm.disabled) closeAndFocus();
  });
  input.addEventListener('input', () => {
    if (target) delete target.savedText;
  });
  // Keep the actions visible as the inline textarea grows.
  new ResizeObserver(() => {
    if (!modal.open && document.activeElement === input) dialog.scrollIntoView({block: 'nearest'});
  }).observe(input);
  input.addEventListener('keydown', event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
      event.preventDefault();
      if (!event.isComposing) input.form.requestSubmit();
      return;
    }
    if (event.key !== 'Enter') return;
    // A composing Enter can be the only keydown for Shift+Enter after a Korean syllable,
    // so let it insert the line break.
    if (event.isComposing || event.keyCode === 229) {
      if (!event.shiftKey) event.preventDefault();
    }
    // Enter saves as before; Shift+Enter starts a new line in the textarea.
    else if (!event.shiftKey) {
      event.preventDefault();
      element('reply-dialog-form').requestSubmit();
    }
  });
  element('reply-dialog-form').addEventListener('submit', async event => {
    event.preventDefault();
    if (!target || confirm.disabled) return;
    const pending = target;
    const editing = pending.action === 'edit';
    const text = input.value.trim();
    if (editing && !text) {
      status.textContent = t('답장 내용을 적어 주세요.');
      input.focus();
      return;
    }
    confirm.disabled = true;
    cancel.disabled = true;
    input.readOnly = true;
    try {
      await change(draft => {
        const { memo, reply } = findOriginalReply(draft, pending);
        if (editing) {
          reply.text = text;
        } else {
          memo.replies = memo.replies.filter(item => item.id !== reply.id);
          if (draft.shop?.guestMemoId === memo.id && draft.shop.guestReplyId === reply.id) delete draft.shop.guestReplyId;
          draft.props = draft.props.filter(item => item.memoId !== memo.id || item.replyId !== reply.id);
        }
      });
      const key = replyEditKey(pending.memoId, pending.replyId);
      if (!editing || parked.get(key)?.editorSession === pending.editorSession) parked.delete(key);
      if (target === pending) {
        closeAndFocus();
        element('detail-status').textContent = editing ? t('답장을 수정했어요.') : t('답장을 삭제했어요.');
      }
    } catch (error) {
      if (target === pending) status.textContent = error.message || t('저장하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      confirm.disabled = false;
      cancel.disabled = false;
      input.readOnly = false;
    }
  });
  function editorContext(memo) {
    if (target?.action !== 'edit' || memo?.id !== target.memoId
      || !memo.replies.some(reply => reply.id === target.replyId)) return undefined;
    return target.editorSession;
  }

  function editDraft() {
    if (target?.action === 'edit' && target.savedText !== input.value
      && target.original.replace(/\r\n?/g, '\n') !== input.value) {
      return { ...target, text: input.value };
    }
  }

  function markEditSaved(draft) {
    const key = replyEditKey(draft.memoId, draft.replyId);
    if (parked.get(key)?.editorSession === draft.editorSession) parked.delete(key);
    if (target?.editorSession !== draft.editorSession) return;
    target.original = draft.text.trim();
    target.savedText = draft.text;
  }

  return {
    open, reset, park, parked, reattach, updateEditButton, editingId: () => target?.replyId,
    editorContext, editDraft, markEditSaved
  };
}
