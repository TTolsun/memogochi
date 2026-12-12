import { element } from './dom.js';

const READING_DELAY_MS = 3000;

// One reaction per opening, after an uninterrupted look at the original or its preview.
export function watchMemoReading(react) {
  const events = new AbortController();
  const { signal } = events;
  const visible = new Set();
  let timer;
  const headerHeight = document.querySelector('.site-header').offsetHeight;
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (entry.intersectionRect.height > 0) visible.add(entry.target);
      else visible.delete(entry.target);
    }
    update();
  }, { rootMargin: `-${headerHeight}px 0px 0px`, threshold: [0, 0.000001] });

  function reading() {
    return visible.size > 0 && !document.hidden && document.hasFocus() && !document.querySelector('dialog[open]');
  }

  function update() {
    if (!signal.aborted && reading()) {
      timer ??= setTimeout(() => {
        if (reading()) react();
        stop();
      }, READING_DELAY_MS);
    } else {
      clearTimeout(timer);
      timer = undefined;
    }
  }

  function stop() {
    clearTimeout(timer);
    observer.disconnect();
    events.abort();
  }

  for (const id of ['detail-original', 'detail-preview', 'edit-input']) observer.observe(element(id));
  document.addEventListener('visibilitychange', update, { signal });
  window.addEventListener('blur', update, { signal });
  window.addEventListener('focus', update, { signal });
  document.addEventListener('input', stop, { signal });
  document.addEventListener('focusin', event => {
    if (event.target.closest('dialog, #pet')) stop();
  }, { signal });
  return stop;
}
