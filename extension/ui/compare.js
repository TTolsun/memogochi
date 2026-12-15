import { Decoration, EditorView, StateEffect, ViewPlugin } from '../vendor/editor-engine.mjs';
import { language, onLanguage } from '../language.js';

const show = StateEffect.define();
const line = Decoration.line({ class: 'compare-line' });
const mark = Decoration.mark({ class: 'compare-change' });

function visible(view, changes, side) {
  const { doc } = view.state;
  const { from, to } = view.viewport;
  const spans = [];
  let low = 0, high = changes.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if (changes[mid][side + 1] < from) low = mid + 1;
    else high = mid;
  }
  let lastLine = -1;
  for (let i = low; i < changes.length; i++) {
    const start = changes[i][side], end = changes[i][side + 1];
    if (start > to) break;
    if (start === end) continue;
    const first = doc.lineAt(Math.max(from, start)).number;
    const last = doc.lineAt(Math.min(to, end - 1)).number;
    for (let n = Math.max(first, lastLine + 1); n <= last; n++) {
      spans.push(line.range(doc.line(n).from));
    }
    lastLine = last;
    spans.push(mark.range(start, end));
  }
  return Decoration.set(spans, true);
}

const plugin = ViewPlugin.fromClass(class {
  decorations = Decoration.none;

  update(update) {
    let refresh = update.viewportChanged || update.docChanged;
    if (update.docChanged) this.data = null;
    for (const tr of update.transactions) {
      for (const effect of tr.effects) {
        if (effect.is(show)) {
          this.data = effect.value;
          refresh = true;
        }
      }
    }
    if (refresh) this.decorations = this.data
      ? visible(update.view, this.data.changes, this.data.side) : Decoration.none;
  }
}, { decorations: value => value.decorations });

export function bindComparison(bar, left, right) {
  const label = (ko, en) => language === 'ko' ? ko : en;
  const button = bar.querySelector('#external-compare');
  const status = bar.querySelector('output');
  const [previous, next] = bar.querySelectorAll('.compare-step');
  const views = [left, right];
  let enabled = false, worker, timer, index, changes;
  onLanguage(() => {
    button.textContent = label('비교', 'Compare');
    previous.title = label('이전 차이', 'Previous change');
    next.title = label('다음 차이', 'Next change');
    for (const item of [previous, next]) item.setAttribute('aria-label', item.title);
  });

  function jump(direction) {
    if (!changes.length) return;
    index = (index + direction + changes.length) % changes.length;
    status.textContent = (index + 1) + ' / ' + changes.length;
    views.forEach((view, i) => {
      view.dispatch({ effects: EditorView.scrollIntoView(changes[index][i * 2], { y: 'center' }) });
    });
  }

  function stop() {
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    changes = [];
    previous.disabled = next.disabled = true;
    status.textContent = '';
    for (const view of views) {
      if (view.plugin(plugin)) view.dispatch({ effects: show.of(null) });
    }
  }

  function refresh(initial = false) {
    if (!enabled) return;
    // Called during CodeMirror input. Dispatch decorations only after that
    // transaction finishes, and cancel stale jobs on every subsequent edit.
    clearTimeout(timer);
    worker?.terminate();
    worker = undefined;
    previous.disabled = next.disabled = true;
    status.textContent = '…';
    timer = setTimeout(() => {
      stop();
      status.textContent = '…';
      const job = worker = new Worker(new URL('./compare-worker.js', import.meta.url), { type: 'module' });
      job.onerror = () => {
        if (job !== worker) return;
        stop();
        status.textContent = label('비교 실패', 'Comparison failed');
      };
      job.onmessage = event => {
        if (job !== worker) return;
        job.terminate();
        worker = undefined;
        changes = event.data;
        if (!changes.length) {
          status.textContent = label('동일함', 'Identical');
          return;
        }
        views.forEach((view, i) => {
          if (!view.plugin(plugin)) view.dispatch({ effects: StateEffect.appendConfig.of(plugin) });
          view.dispatch({ effects: show.of({ changes, side: i * 2 }) });
        });
        previous.disabled = next.disabled = false;
        index = -1;
        if (initial) jump(1);
        else status.textContent = label('차이 ', 'Changes ') + changes.length;
      };
      job.postMessage(views.map(view => view.state.doc.toString()));
    }, initial ? 0 : 300);
  }

  function toggle(value) {
    enabled = value;
    button.setAttribute('aria-pressed', String(value));
    previous.hidden = next.hidden = status.hidden = !value;
    if (value) refresh(true);
    else stop();
  }
  previous.onclick = () => jump(index === -1 ? 0 : -1);
  next.onclick = () => jump(1);
  button.onclick = () => toggle(!enabled);
  toggle(false);
  return { refresh, close: () => toggle(false) };
}
