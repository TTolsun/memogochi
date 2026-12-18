const { writeFileSync } = require('node:fs');
const { png, chunk, integer } = require('./png.cjs');
const { draw } = require('./cast.cjs');

const sequence = [
  'idle', 'idle', 'blink', 'idle', 'idle', 'special', 'special', 'special',
  'idle', 'idle', 'watch', 'watch', 'surprise', 'surprise', 'idle', 'idle',
  'feed', 'feed', 'feed', 'feed', 'happy', 'happy', 'happy', 'idle',
  'idle', 'idle', 'tired', 'tired', 'sleep', 'sleep', 'sleep', 'sleep'
];
const chunks = [];
let serial = 0;
for (const [time, pose] of sequence.entries()) {
  const rows = [];
  for (let group = 0; group < 3; group++) {
    const pets = [0, 1, 2].map(i => draw(3 * group + i, pose, time % 4));
    for (let y = 0; y < 32; y++) {
      const line = pets.flatMap(tile => tile[y].flatMap(c => Array(5).fill(c || ['ffeaca', 'dbf1e4', 'ece5fa'][group])));
      rows.push(...Array(5).fill(line));
    }
  }
  const image = png(rows);
  if (!time) {
    chunks.push(image.subarray(0, 33), chunk('acTL', Buffer.concat([integer(sequence.length), integer(0)])));
  }
  const control = Buffer.concat([integer(serial++), integer(480), integer(480), integer(0), integer(0), Buffer.from([0, 1, 0, 5, 0, 0])]);
  chunks.push(chunk('fcTL', control));
  const data = image.subarray(41, -16);
  chunks.push(time ? chunk('fdAT', Buffer.concat([integer(serial++), data])) : chunk('IDAT', data));
}
chunks.push(chunk('IEND', Buffer.alloc(0)));
writeFileSync('docs/evolution/pixel-actions.png', Buffer.concat(chunks));
