const { png } = require('./png.cjs');
const { draw } = require('./cast.cjs');
const branches = ['runner', 'scout', 'cuddler'];
const rows = [];
for (let i = 0; i < 12; i++) {
  const tiles = [draw(i)];
  for (const first of branches) {
    for (const second of [undefined, ...branches]) tiles.push(draw(i, 'idle', 0, first, second));
  }
  for (let y = 0; y < 32; y++) {
    const line = tiles.flatMap((tile, j) => tile[y].flatMap(pixel => Array(3).fill(pixel || ['fff8e8', 'ffe7dc', 'dff2fd', 'e0f3de'][Math.ceil(j / 4)])));
    rows.push(line, line, line);
  }
}
require('node:fs').writeFileSync('docs/evolution/pixel-growth.png', png(rows));
