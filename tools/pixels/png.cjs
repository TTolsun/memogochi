const { deflateSync, crc32 } = require('node:zlib');

function integer(n) {
  const bytes = Buffer.alloc(4);
  bytes.writeUInt32BE(n);
  return bytes;
}

function chunk(name, data) {
  const content = Buffer.concat([Buffer.from(name), data]);
  return Buffer.concat([integer(data.length), content, integer(crc32(content))]);
}

function png(rows) {
  const width = rows[0].length;
  const data = Buffer.alloc(rows.length * (width * 4 + 1));
  for (const [y, row] of rows.entries()) {
    if (row.length !== width) throw new Error('Invalid pixel row');
    for (const [x, color] of row.entries()) {
      if (color) data.writeUInt32BE(parseInt(color + 'ff', 16), y * (width * 4 + 1) + 1 + 4 * x);
    }
  }
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([integer(width), integer(rows.length), Buffer.from([8, 6, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

module.exports = { png, chunk, integer };
