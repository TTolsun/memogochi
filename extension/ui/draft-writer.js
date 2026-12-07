import { t } from '../language.js';
// Serialize writes so an older encryption or IndexedDB transaction cannot finish last.
export function draftWriter(storage, snapshot, report) {
  let timer;
  let pending = Promise.resolve();
  let dirty = false;
  let durable = true;
  let generation = 0;
  let closed = false;

  function write(value) {
    clearTimeout(timer);
    dirty = false;
    durable = false;
    const version = ++generation;
    pending = pending.catch(() => {}).then(() => storage.write(value));
    pending.then(() => {
      if (generation === version) {
        durable = true;
        if (!closed) report(value ? t('초안 보관됨') : '');
      }
    }, () => {
      if (!closed && generation === version) {
        dirty = true;
        report(t('초안을 보관하지 못했어요. 탭을 닫기 전에 저장해 주세요.'));
      }
    });
    return pending;
  }

  function flush() {
    if (dirty) write(snapshot());
    return pending;
  }

  return {
    get durable() { return durable && !dirty; },
    schedule() {
      dirty = true;
      generation++;
      clearTimeout(timer);
      report(t('초안 보관 중…'));
      timer = setTimeout(flush, 200);
    },
    flush,
    discard: () => write(null),
    close() {
      closed = true;
      flush().then(storage.release, storage.release);
    }
  };
}
