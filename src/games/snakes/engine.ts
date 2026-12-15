// ─── Snakes & Ladders — game engine ───────────────────────────────────────
// Pure logic, no React. Squares are numbered 1–100, snaking up from the
// bottom-left corner. Every player starts off the board (square 0).

export const SIZE = 10;
export const LAST = SIZE * SIZE; // 100
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

/** Bottom of a ladder → its top. */
export const LADDERS: Record<number, number> = {
  3: 22,
  8: 30,
  20: 41,
  25: 46,
  50: 69,
  61: 81,
  71: 92,
  77: 96,
};

/** Head of a snake → its tail. No snake or ladder crosses another. */
export const SNAKES: Record<number, number> = {
  17: 7,
  33: 14,
  62: 43,
  68: 32,
  78: 44,
  87: 47,
  95: 75,
  99: 79,
};

export interface Rules {
  dice: 1 | 2;
  exactFinish: boolean; // overshooting 100 bounces you back by the extra
  bonusRoll: boolean; // a 6 (one die) or doubles (two dice) earns another roll
}

export const DEFAULT_RULES: Rules = { dice: 2, exactFinish: true, bonusRoll: true };

export interface Move {
  player: number;
  dice: number[];
  roll: number; // sum of the dice
  from: number;
  landed: number; // where the dice took you, before any snake or ladder
  to: number; // where you ended up
  via: 'ladder' | 'snake' | null;
  bounced: boolean; // overshot 100 and came back
  again: boolean; // same player rolls again
}

export interface SnlState {
  positions: number[]; // 0 = not on the board yet
  current: number;
  rules: Rules;
  last: Move | null;
  winner: number | null;
  over: boolean;
  turn: number; // rolls so far
}

export function newGame(players: number, rules: Rules = DEFAULT_RULES): SnlState {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, players));
  return {
    positions: Array(n).fill(0),
    current: 0,
    rules,
    last: null,
    winner: null,
    over: false,
    turn: 0,
  };
}

export const rollDie = () => 1 + Math.floor(Math.random() * 6);
export const rollDice = (n: number) => Array.from({ length: n }, rollDie);

/** Applies a roll of the dice for the current player. */
export function applyRoll(s: SnlState, dice: number[]): SnlState {
  if (s.over || dice.length !== s.rules.dice || dice.some((d) => !Number.isInteger(d) || d < 1 || d > 6)) {
    return s;
  }
  const player = s.current;
  const from = s.positions[player];
  const roll = dice.reduce((a, b) => a + b, 0);

  let landed = from + roll;
  let bounced = false;
  if (landed > LAST) {
    if (s.rules.exactFinish) {
      landed = 2 * LAST - landed;
      bounced = true;
    } else {
      landed = LAST;
    }
  }

  let to = landed;
  let via: Move['via'] = null;
  if (LADDERS[landed]) {
    to = LADDERS[landed];
    via = 'ladder';
  } else if (SNAKES[landed]) {
    to = SNAKES[landed];
    via = 'snake';
  }

  const positions = [...s.positions];
  positions[player] = to;
  const won = to === LAST;
  const bonus = dice.length === 2 ? dice[0] === dice[1] : dice[0] === 6;
  const again = !won && s.rules.bonusRoll && bonus;

  return {
    ...s,
    positions,
    current: won || again ? player : (player + 1) % positions.length,
    last: { player, dice, roll, from, landed, to, via, bounced, again },
    winner: won ? player : null,
    over: won,
    turn: s.turn + 1,
  };
}

/** Squares a token walks through for a move, before any snake or ladder. */
export function walkPath(m: Move): number[] {
  const path: number[] = [];
  for (let p = m.from + 1; p <= Math.min(m.from + m.roll, LAST); p++) path.push(p);
  if (m.bounced) for (let p = LAST - 1; p >= m.landed; p--) path.push(p);
  return path;
}

/** Row and column of a square (row 0 = top), boustrophedon from the bottom-left. */
export function squareCell(square: number): { row: number; col: number } {
  const i = square - 1;
  const fromBottom = Math.floor(i / SIZE);
  const along = i % SIZE;
  const col = fromBottom % 2 === 0 ? along : SIZE - 1 - along;
  return { row: SIZE - 1 - fromBottom, col };
}
