import { diff } from '../vendor/editor-engine.mjs';

self.onmessage = ({ data: [left, right] }) => {
  // Keep the editor responsive on unrelated files. A broad changed block is
  // preferable to an unbounded character-by-character diff.
  const changes = diff(left, right, { scanLimit: 1500, timeout: 750 });
  postMessage(changes.map(({ fromA, toA, fromB, toB }) => [fromA, toA, fromB, toB]));
};
