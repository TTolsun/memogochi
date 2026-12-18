const fs = require('node:fs');
const { draw } = require('./cast.cjs');
const { png } = require('./png.cjs');
const { PIXEL_FAMILIES } = require('../../extension/pixel-friends.js');
const { PET_FAMILIES, PET_FORMS } = require('../../extension/pet.js');
const { PIXEL_POSES } = require('../../extension/pixel-poses.js');

function writeForm(form, render) {
  const frames = PIXEL_POSES.flatMap(pose => {
    const tiles = Array.from({ length: 4 }, (_, frame) => render(pose, frame));
    return tiles[0].map((row, y) => tiles.flatMap(tile => tile[y]));
  });
  fs.writeFileSync('extension/art/' + form + '.png', png(render('idle', 0)));
  fs.writeFileSync('extension/art/' + form + '-frames.png', png(frames));
}

const families = [...new Set([...Object.keys(PIXEL_FAMILIES), ...Object.keys(PET_FAMILIES)])];
for (const form of PET_FORMS) {
  if (form === 'egg') continue;
  const [family, first, second] = form.split('-');
  const index = families.indexOf(family);
  const branch = PET_FAMILIES[family] === form ? undefined : first;
  const render = (pose, frame) => draw(index, pose, frame, branch, second);
  writeForm(form, render);
  if (!PIXEL_FAMILIES[family]) {
    const variants = !branch ? ['explore', 'feed', 'hungry', 'pet', 'play', 'sick', 'sleep', 'tired', 'wake']
      : second ? ['play'] : ['play', 'habit-explore', 'habit-pet', 'habit-play'];
    for (const variant of variants) {
      const pose = variant.replace('habit-', '');
      fs.writeFileSync('extension/art/' + form + '-' + variant + '.png', png(render(pose, 2)));
    }
  }
}
