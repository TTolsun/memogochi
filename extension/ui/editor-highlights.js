import { Decoration, EditorView, StateEffect, ViewPlugin, WidgetType } from '../vendor/editor-engine.mjs';
import { wordHighlights } from './word-highlights.js';

const showMatches = StateEffect.define();

// Keep matches in the live view only. Tab state and undo history must never
// restore results after the find panel has closed.
export function highlightMatches(input, hits = [], offset = 0, index = -1) {
  const node = input?.parentElement.querySelector('.cm-content');
  const view = node && EditorView.findFromDOM(node);
  if (!view) return;
  view.dispatch({ effects: showMatches.of({ hits, offset, index }) });
}

class Anchor extends WidgetType {
  constructor(className) {
    super();
    this.className = className;
  }

  toDOM() {
    const node = document.createElement('span');
    node.className = this.className + ' find-anchor';
    return node;
  }
}

const marks = ['find-hit', 'find-hit find-current'].map(className => ({
  text: Decoration.mark({ class: className }),
  anchor: Decoration.widget({ widget: new Anchor(className), side: 1 })
}));

// Search returns sorted pairs of offsets. On scroll, visit only matches
// intersecting the rendered ranges, including matches spanning a viewport edge.
function visibleMatches(view, { hits, offset, index }) {
  const spans = [];
  let first = 0;
  for (const { from, to } of view.visibleRanges) {
    let high = hits.length / 2;
    while (first < high) {
      const middle = (first + high) >> 1;
      if (hits[2 * middle + 1] + offset < from) first = middle + 1;
      else high = middle;
    }
    for (; first * 2 < hits.length; first++) {
      const i = first * 2;
      const start = hits[i] + offset;
      if (start > to) break;
      const end = hits[i + 1] + offset;
      const mark = marks[i === index ? 1 : 0];
      spans.push(start === end ? mark.anchor.range(start) : mark.text.range(start, end));
    }
  }
  return Decoration.set(spans);
}

const highlights = ViewPlugin.fromClass(class {
  decorations = Decoration.none;

  update(update) {
    let changed = update.viewportChanged || update.docChanged;
    if (update.docChanged) this.matches = undefined;
    for (const transaction of update.transactions) {
      for (const effect of transaction.effects) {
        if (!effect.is(showMatches)) continue;
        this.matches = effect.value.hits.length ? effect.value : undefined;
        changed = true;
      }
    }
    if (changed) {
      this.decorations = this.matches ? visibleMatches(update.view, this.matches) : Decoration.none;
    }
  }
}, { decorations: plugin => plugin.decorations });

export function editorHighlights() {
  return [highlights, wordHighlights];
}
