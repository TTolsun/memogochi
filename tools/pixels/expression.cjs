const faces = [
  [10, 20, 14, 15, 16], [6, 14, 16, 11, 18], [14, 16, 14, 8, 16],
  [8, 21, 10, 15, 17], [9, 21, 14, 15, 19], [9, 19, 18, 14, 21],
  [10, 19, 14, 15, 18], [9, 16, 15, 14, 19], [5, 12, 15, 9, 18],
  [15, 21, 13, 18, 16], [10, 20, 17, 15, 19], [16, 22, 14, 19, 18]
];

function expression(index, grid, stamp, pose, frame) {
  const [left, right, y, mouth, lip] = faces[index];
  const shut = pose === 'sleep' || pose === 'blink' || pose === 'tired';
  const happy = ['happy', 'pet', 'play', 'memo'].includes(pose);
  const upset = ['sick', 'hungry', 'sulk'].includes(pose);
  const wide = ['wake', 'explore', 'surprise'].includes(pose);
  const beat = [0, 1, 2, 1][frame % 4];
  if (shut || happy || upset || wide || pose === 'watch') {
    const fill = [1, 4, 4, 1, 4, 1, 1, 1, 1, 1, 1, 1][index];
    for (const x of index === 2 ? [left] : [left, right]) {
      const top = index === 7 && x === right ? y - 1 : y;
      const width = index === 7 && x === right ? 5 : 3;
      const start = index === 7 && x === right ? 15 : x - 1;
      const height = index === 6 ? 4 : index === 7 && x === right ? 5 : index === 3 ? 2 : 3;
      for (let j = top; j < top + height; j++) grid[j].fill(String(fill), start, start + width);
      if (shut) stamp(x - 1, y + 1, '000');
      else if (happy) stamp(x - 1, y, '.0./0.0');
      else if (upset) stamp(x - 1, y, x === left ? '00./..0/.0.' : '.00/0../.0.');
      else if (wide) stamp(x - 1, y, '000/040/000');
      else stamp(x - 1, y, '00/00');
    }
    if (index === 0) stamp(10, 11, '1........1/.11....11');
    if (index === 5 && !upset) stamp(7, 15, '....11....11/..111......111/11............11');
  }
  if (index === 1 && (happy || wide || upset)) stamp(6, 16, happy ? '.0......0/0.0....0.0' : '00......00');
  if (index === 3) {
    if (shut || pose === 'feed' || upset) {
      for (let j = 14; j <= 22; j++) grid[j].fill('1', 5, 27);
      const h = pose === 'feed' ? beat + 1 : 1;
      for (let j = 0; j < h; j++) grid[17 + j].fill('0', 7, 25);
      stamp(8, 18 + h - 1, '44............44');
    }
  } else if (index === 2) {
    if (pose === 'feed' || wide || happy) stamp(7, 17, '0000/0660/.00');
  } else if (pose !== 'blink' && pose !== 'watch' && (happy || shut || upset || wide || pose === 'feed')) {
    const fill = index === 1 ? '4' : '1';
    for (let j = 0; j < 3; j++) grid[lip + j].fill(fill, mouth - 2, mouth + 3);
    if (happy) stamp(mouth - 2, lip, '00000/05550/.000');
    else if (wide) stamp(mouth - 1, lip, '.0./070/.0.');
    else if (upset) stamp(mouth - 2, lip, '.000./0...0');
    else if (pose === 'feed') stamp(mouth - 2, lip, beat ? '00000/06660/.000' : '.000.');
    else stamp(mouth - 1, lip, '000');
  }
  if (pose === 'special' && beat) {
    switch (index) {
      case 0:
        for (let j = 15; j <= 18; j++) {
          grid[j].fill('1', 1, 4);
          grid[j].fill('1', 28, 31);
        }
        stamp(8, 16, '5555/5555');
        stamp(20, 16, '5555/5555');
        break;
      case 1:
        grid[8].fill(' ', 4, 9);
        grid[9].fill(' ', 4, 10);
        stamp(3, 11 + beat, '1111/13111/11122/2220');
        break;
      case 2:
        stamp(13, 13, '000000/044000/044000/000000');
        break;
      case 3:
        stamp(12, 16 - beat, '.66/6666/6666/.66');
        break;
      case 4:
        stamp(13, 19, '00000/05550/.000');
        break;
      case 5:
        stamp(8 + beat, 20 - beat, '.00/0110/0120/.02');
        stamp(17 - beat, 20 - beat, '.00/0110/0210/.20');
        break;
      case 6:
        stamp(17, 22 - beat, '0000000/0444330/0343300/0333030/0000000');
        break;
      case 7:
        stamp(18, 3, '4444/4444/4444/4444/4444');
        stamp(23, 4, '.6/666/.6');
        break;
      case 9:
        stamp(3, 18 - beat, '..6/.66/5666/55661/.55511');
        break;
      case 10:
        stamp(25, 11 - beat, '.3/343/.3');
        break;
      case 11:
        stamp(5, 16, '33/33');
        break;
      case 8:
        stamp(22, 7 + beat, '66/66');
        break;
    }
  }
  if (beat && ['surprise', 'sulk', 'sick', 'hungry'].includes(pose)) {
    const x = index === 7 ? 4 : index === 5 ? 6 : 24;
    stamp(x, 5 - beat, pose === 'surprise' ? '6/6/./6' : '3/43/3');
  }
  if (pose === 'walk' && beat) {
    const start = frame === 1 ? 0 : 16;
    for (let j = 25; j < 31; j++) {
      for (let x = start; x < start + 16; x++) grid[j][x] = grid[j + 1][x];
    }
  }
  if (beat && ['idle', 'sleep', 'pet', 'play', 'special', 'memo'].includes(pose)) {
    const squash = pose === 'sleep' || pose === 'pet' || index === 1 && pose === 'special';
    const row = Math.min(24, lip + 3);
    if (squash) {
      grid.splice(row, 1);
      grid.unshift(Array(32).fill(' '));
    } else {
      grid.shift();
      grid.splice(row, 0, [...grid[row - 1]]);
    }
  }
}

module.exports = { expression };
