const DIRECTIONS = ['left', 'center', 'right'];
const HEIGHTS = ['low', 'high'];
const TURNS = DIRECTIONS.length;

export function createBallGame(random = Math.random) {
  const pick = options => options[Math.floor(random() * options.length)];
  const targets = [pick(DIRECTIONS), pick(DIRECTIONS)];
  targets.push(pick(targets[0] === targets[1] ? DIRECTIONS.filter(key => key !== targets[0]) : DIRECTIONS));
  return {
    phase: 'ready', turn: 0, turns: TURNS, direction: 'left', target: null,
    hits: 0, lastHit: null, targets, height: pick(HEIGHTS), heightTurn: pick([2, 3]), usedHeight: false
  };
}

export function throwOptions(game) {
  return HEIGHTS.includes(game.target) ? HEIGHTS : DIRECTIONS;
}

function startTurn(game) {
  const turn = game.turn + 1;
  const height = game.lastHit && !game.usedHeight && turn >= game.heightTurn;
  return {
    ...game, phase: 'aim', turn, direction: height ? 'low' : 'left',
    target: height ? game.height : game.targets[turn - 1], usedHeight: game.usedHeight || Boolean(height), lastHit: null
  };
}

export function pressBallGame(game, button) {
  if (!game || button === 'c') return null;
  if (game.phase === 'aim' && button === 'a') {
    const options = throwOptions(game);
    return { ...game, direction: options[(options.indexOf(game.direction) + 1) % options.length] };
  }
  if (button !== 'b') return game;
  switch (game.phase) {
    case 'ready':
      return startTurn(game);
    case 'aim': {
      const lastHit = game.direction === game.target;
      return { ...game, phase: 'result', hits: game.hits + Number(lastHit), lastHit };
    }
    case 'result':
      return game.turn === TURNS ? { ...game, phase: 'complete' } : startTurn(game);
    default:
      return game;
  }
}
