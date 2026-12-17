'use strict';
const {deflateSync,crc32} = require('node:zlib');
const matrix = require('./qr');

function chunk(kind, data) {
  const buf = Buffer.alloc(data.length + 12);
  buf.writeUInt32BE(data.length);
  buf.write(kind, 4, 4, 'ascii');
  data.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.subarray(4, -4)), buf.length - 4);
  return buf;
}

// One bit per pixel, eight pixels per module, four modules of white margin.
// An ordinary PNG works even when the device has no canvas or scripting.
module.exports = function qrImage(url) {
  const grid = matrix(url);
  const size = grid.length + 8;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size * 8);
  header.writeUInt32BE(size * 8, 4);
  header[8] = 1;
  const rows = Buffer.alloc((size + 1) * size * 8);
  for (let y = 0; y < size * 8; y++) {
    const row = grid[(y >> 3) - 4];
    for (let x = 0; x < size; x++) {
      rows[y * (size + 1) + x + 1] = row && row[x - 4] ? 0 : 255;
    }
  }
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),
    chunk('IHDR',header), chunk('IDAT',deflateSync(rows)), chunk('IEND',Buffer.alloc(0))]);
};
