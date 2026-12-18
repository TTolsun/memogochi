const fs = require('node:fs');
const { draw } = require('./cast.cjs');
const { png } = require('./png.cjs');
const { PIXEL_FAMILIES } = require('../../extension/pixel-friends.js');
const { PIXEL_POSES } = require('../../extension/pixel-poses.js');

function writeForm(form, render) {
  const frames = PIXEL_POSES.flatMap(pose => {
    const tiles = Array.from({ length: 4 }, (_, frame) => render(pose, frame));
    return tiles[0].map((row, y) => tiles.flatMap(tile => tile[y]));
  });
  fs.writeFileSync('extension/art/' + form + '.png', png(render('idle', 0)));
  fs.writeFileSync('extension/art/' + form + '-frames.png', png(frames));
}

Object.values(PIXEL_FAMILIES).forEach((form, index) => {
  writeForm(form, (pose, frame) => draw(index, pose, frame));
});
