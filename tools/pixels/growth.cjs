// Masks are painted behind the face. A first habit changes stance, a second grows
// an independent pair of limbs, feelers or a ruff. Dots leave the body untouched.
const crests = [
  '...6/..666/66.6.66/6666666/.65556',
  '....33/..3311/.31122/3112/112',
  '..1/.131/1312/1122/.22',
  '.55..55/55555555/15555551/.115511',
  '....33/...311/.33112/31122/122',
  '..3/.343/.341/31111/11222/.222',
  '444444/43332/4332/432/42/2',
  '666666/655556/655556/666666/..66',
  '...6/..666/...6/33/11',
  '....6/..566/.55666/556666/55665/.555',
  '..3/.343/34443/34443/.343/..3',
  '....11/..1131/.13312/13112/1122/.2'
];
const tails = [
  '.66/6666/6655/.552/..22/..211',
  '..44/.4334/43331/43112/.122/..21',
  '..33/.331/3312/1122/122/.11',
  '..55/.5555/55775/55555/.555/..11',
  '...11/..1331/.13431/.13312/..112/1112',
  '..3/.343/34443/34443/.331/..11',
  '4444444/433332/43332/4332/432/42/2',
  '66666/65556/65556/66666/..1/..1',
  '...66/...66/11/11/..33/..11',
  '..6/.56/5566/56665/5565/255/21',
  '..33/.3311/31111/11122/1122/12',
  '...11/..131/.1312/1312/112/21'
];

function grow(grid, index, first, second, beat) {
  const blank = () => Array(32).fill(' ');
  function motif(x, y, shape, mirror = false, behind = true) {
    shape.split('/').forEach((row, j) => [...row].forEach((v, i) => {
      const a = x + (mirror ? -i : i);
      const b = y + j;
      if (a < 1 || a > 30 || b < 1 || b > 30 || v === '.') return;
      if (!behind || grid[b][a] === ' ') grid[b][a] = v;
    }));
  }
  function pair(x, y, shape, behind = true) {
    motif(x, y, shape, false, behind);
    motif(31 - x, y, shape, true, behind);
  }
  const step = beat === 2 ? 1 : 0;
  if (first === 'runner') {
    // Crouched takeoff, heels stretched out behind the body.
    for (const y of [24, 12, 8]) grid.splice(y, 1);
    grid.unshift(blank(), blank(), blank());
    motif(2, 23 - step, '33311/31111111/.111222222/..222211111');
    motif(18, 26 + step, '..111111/.13333311/111111112/22222222', false, false);
    motif(2, 13 + step, tails[index]);
    motif(4, 25, '..22222/..22222/.22222');
    if (index === 1 || index === 6) motif(20, 23, '..111/..111/..122');
  } else if (first === 'scout') {
    const top = grid.findIndex(r => r.some(v => v !== ' '));
    const gain = Math.min(2, top - 1);
    grid.splice(0, gain);
    for (let j = 0; j < gain; j++) grid.splice(24, 0, [...grid[23]]);
    motif(5, 3 - step, crests[index], false, false);
    motif(8, 7, '.11/.11/.111/..1111/...111');
    motif(29, 17 + step, tails[index], true);
    motif(22, 22, '.111111/111112/1222');
  } else {
    // Low seated pose with a folded pair of paws.
    grid.splice(25);
    while (grid.length < 32) grid.push(blank());
    grid.splice(10, 1);
    grid.unshift(blank());
    pair(3, 19, '..33333/.33111111/33111111111/311111111111/111111111111/111111111111/.11111111111/..2222222222');
    motif(8, 24 + step, '.0000.....0000/033110...033110/011120...011120/.0000.....0000', false, false);
    motif(29, 13 + step, tails[index], true);
  }
  if (second === 'runner') {
    const wing = first === 'runner' ? '33333333/.433311111/..331111111/.33111222222/1112222222/.2222'
      : first === 'scout' ? '44/434/4334/43334/.43114/.431114/..411114/...411114/....411114'
        : '...44/.44334/433334/433114/.411114/..422224';
    pair(1, (first === 'runner' ? 6 : 9) - step, wing);
    pair(5, 24 - step, '..22222/.2222222/66666666/.655555555/..5555555');
    motif(1, 13 - step, tails[index]);
  } else if (second === 'scout') {
    const antenna = first === 'scout' ? '.66/6446/6446/.66/..2/..2/..222/....2/....2222/.......22/........22'
      : first === 'runner' ? '...66/..6446/..6446/...66/....2/....22/.....22/......222/........22/.........22'
        : '....33/..3311/.33112/331122/11122/.2222/...222/.....222/.......22';
    if (index % 3 === 0) pair(2, 1 + step, antenna);
    else if (index % 3 === 1) pair(4, 2 + step, crests[index]);
    else {
      motif(1, 3 + step, antenna);
      motif(25, 2 + step, tails[index]);
    }
    motif(22, 8 + step, crests[index], false, false);
  } else if (second === 'cuddler') {
    const ruff = first === 'cuddler' ? '..4444/.443334/44333334/43333334/433311134/.43111134/..4111134/...422224'
      : first === 'scout' ? '..4444/.444334/44331134/43111134/43111134/.4111134/..422224'
        : '..444/.44334/4433334/43311134/.41111134/..4222224';
    pair(1, 17 + step, ruff, false);
    motif(13, 23 + step, ['55.55/55555/.555/..5', '..6/.666/66666/.666/..6', '44444/43334/42224/44444'][index % 3], false, false);
  }
}

module.exports = { grow };
