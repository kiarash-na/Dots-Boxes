// ─── Mensch ärgere dich nicht — game engine ───────────────────────────────
// Pure logic, no React. Two to four players race four pieces each around a
// 40-square track and into their four goal squares.
//
// A piece's position is counted in steps from its owner's start square:
//   -1      in the home yard (waiting to come out)
//   0–39    on the track (0 = own start square)
//   40–43   in the goal (43 = the far end)

export const TRACK = 40;
export const ARM = 10; // track squares from one start square to the next
export const PIECES = 4;
export const GOAL = TRACK; // first goal step
export const LAST_STEP = TRACK + PIECES - 1; // 43
export const HOME = -1;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;

export interface Rules {
  /**
   * 1: classic — a 6 brings a piece out and rolls again.
   * 2: each die is its own move (one piece twice or two pieces once);
   *    a 6 on either die brings a piece out, doubles roll again.
   */
  dice: 1 | 2;
}

export const DEFAULT_RULES: Rules = { dice: 2 };

/** Board arms (0 left, 1 top, 2 right, 3 bottom) per player count; two players sit opposite. */
export function seatsFor(players: number): number[] {
  return players === 2 ? [0, 2] : players === 3 ? [0, 1, 2] : [0, 1, 2, 3];
}

export interface Capture {
  player: number;
  piece: number;
  from: number; // its step before going home
}

export interface Move {
  player: number;
  piece: number;
  die: number;
  from: number;
  to: number;
  captured: Capture | null;
}

export interface MadnState {
  seats: number[]; // board arm per player
  pieces: number[][]; // steps per player per piece
  rules: Rules;
  current: number;
  phase: 'roll' | 'move';
  dice: number[]; // the latest roll ([] before the first)
  roller: number | null; // who rolled `dice`
  left: number[]; // dice still to use this roll
  used: boolean; // a die of this roll moved a piece
  wasted: number[]; // dice of the latest roll that couldn't be used
  tries: number; // rolls without a move this turn (three tries to roll a 6)
  /** How the latest roll ended: roll again after doubles / a 6, another try for a 6, or nothing to move. */
  outcome: 'again' | 'retry' | 'stuck' | null;
  last: Move | null;
  winner: number | null;
  over: boolean;
  turn: number; // rolls so far
}

export function newGame(players: number, rules: Rules = DEFAULT_RULES): MadnState {
  const n = Math.min(MAX_PLAYERS, Math.max(MIN_PLAYERS, players));
  return {
    seats: seatsFor(n),
    pieces: Array.from({ length: n }, () => Array<number>(PIECES).fill(HOME)),
    rules,
    current: 0,
    phase: 'roll',
    dice: [],
    roller: null,
    left: [],
    used: false,
    wasted: [],
    tries: 0,
    outcome: null,
    last: null,
    winner: null,
    over: false,
    turn: 0,
  };
}

export const rollDie = () => 1 + Math.floor(Math.random() * 6);
export const rollDice = (n: number) => Array.from({ length: n }, rollDie);

/** Absolute track square (0–39) of a track step for a player on `seat`. */
export const squareOf = (seat: number, step: number) => (seat * ARM + step) % TRACK;

const onTrack = (step: number) => step >= 0 && step < GOAL;

/** Where `piece` would end up with `die`, or null if it can't move that far. */
export function target(s: MadnState, player: number, piece: number, die: number): number | null {
  const own = s.pieces[player];
  const from = own[piece];
  if (from === HOME) return die === 6 && !own.includes(0) ? 0 : null;
  const to = from + die;
  if (to > LAST_STEP) return null; // exact rolls only into the goal
  if (to >= GOAL) {
    // No jumping over, or landing on, your own pieces inside the goal.
    for (let st = Math.max(GOAL, from + 1); st <= to; st++) if (own.includes(st)) return null;
    return to;
  }
  return own.includes(to) ? null : to; // can't land on your own piece
}

/**
 * Pieces the current player may move with `die`. Two duties come first, as
 * in the classic rules, whenever pieces are still waiting in the home yard:
 * clear your start square, and use a 6 to bring a new piece out.
 */
export function movesFor(s: MadnState, die: number): number[] {
  const p = s.current;
  const own = s.pieces[p];
  const free = own.map((_, i) => i).filter((i) => target(s, p, i, die) !== null);
  if (own.includes(HOME)) {
    const onStart = own.indexOf(0);
    if (onStart >= 0) {
      if (free.includes(onStart)) return [onStart];
    } else if (die === 6) {
      const enter = free.filter((i) => own[i] === HOME);
      if (enter.length) return enter;
    }
  }
  return free;
}

/** Every move open to the current player right now. */
export function options(s: MadnState): Array<{ die: number; piece: number }> {
  if (s.over || s.phase !== 'move') return [];
  const out: Array<{ die: number; piece: number }> = [];
  for (const die of new Set(s.left)) for (const piece of movesFor(s, die)) out.push({ die, piece });
  return out;
}

/** Options that actually differ (pieces waiting at home are interchangeable). */
export function distinctOptions(s: MadnState): Array<{ die: number; piece: number }> {
  const seen = new Set<string>();
  return options(s).filter(({ die, piece }) => {
    const key = `${die}:${s.pieces[s.current][piece]}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * Nothing on the track and every goal piece packed at the far end: only a 6
 * can help, so the player gets three tries.
 */
export function onlyASixHelps(s: MadnState, player: number): boolean {
  const own = s.pieces[player];
  if (own.some(onTrack)) return false;
  const inGoal = own.filter((st) => st >= GOAL);
  return inGoal.every((st) => st > LAST_STEP - inGoal.length);
}

const isBonus = (s: MadnState) =>
  s.rules.dice === 2 ? s.dice.length === 2 && s.dice[0] === s.dice[1] : s.dice[0] === 6;

/** The roll is spent: roll again, try again for a 6, or pass to the next player. */
function endRoll(s: MadnState): MadnState {
  const base = { ...s, phase: 'roll' as const, left: [], wasted: s.left };
  if (s.used) {
    if (isBonus(s)) return { ...base, tries: 0, outcome: 'again' };
    return { ...base, tries: 0, outcome: null, current: (s.current + 1) % s.pieces.length };
  }
  const allowed = onlyASixHelps(s, s.current) ? 3 : 1;
  if (s.tries + 1 < allowed) return { ...base, wasted: [], tries: s.tries + 1, outcome: 'retry' };
  return { ...base, wasted: [], tries: 0, outcome: 'stuck', current: (s.current + 1) % s.pieces.length };
}

/** Applies a roll of the dice for the current player. */
export function applyRoll(s: MadnState, dice: number[]): MadnState {
  if (
    s.over ||
    s.phase !== 'roll' ||
    dice.length !== s.rules.dice ||
    dice.some((d) => !Number.isInteger(d) || d < 1 || d > 6)
  ) {
    return s;
  }
  const rolled: MadnState = {
    ...s,
    phase: 'move',
    dice: [...dice],
    roller: s.current,
    left: [...dice],
    used: false,
    wasted: [],
    outcome: null,
    turn: s.turn + 1,
  };
  return options(rolled).length ? rolled : endRoll(rolled);
}

/** Moves `piece` of the current player by `die` (one of the dice still left). */
export function applyMove(s: MadnState, die: number, piece: number): MadnState {
  if (s.over || s.phase !== 'move' || !s.left.includes(die) || !movesFor(s, die).includes(piece)) return s;
  const p = s.current;
  const from = s.pieces[p][piece];
  const to = from === HOME ? 0 : from + die;
  const pieces = s.pieces.map((row) => [...row]);
  pieces[p][piece] = to;

  // Landing on someone sends their piece back to its home yard.
  let captured: Capture | null = null;
  if (onTrack(to)) {
    const square = squareOf(s.seats[p], to);
    for (let q = 0; q < pieces.length; q++) {
      if (q === p) continue;
      for (let k = 0; k < PIECES; k++) {
        const st = pieces[q][k];
        if (onTrack(st) && squareOf(s.seats[q], st) === square) {
          captured = { player: q, piece: k, from: st };
          pieces[q][k] = HOME;
        }
      }
    }
  }

  const left = [...s.left];
  left.splice(left.indexOf(die), 1);
  const moved: MadnState = { ...s, pieces, left, used: true, last: { player: p, piece, die, from, to, captured } };

  if (pieces[p].every((st) => st >= GOAL)) {
    return { ...moved, phase: 'roll', left: [], wasted: [], outcome: null, winner: p, over: true };
  }
  return left.length && options(moved).length ? moved : endRoll(moved);
}

/** Squares a piece passes through for a move, ending where it lands. */
export function movePath(m: Move): number[] {
  if (m.from === HOME) return [0];
  const path: number[] = [];
  for (let st = m.from + 1; st <= m.to; st++) path.push(st);
  return path;
}

/** For standings: pieces in the goal first, then how far the rest have come. */
export function progress(own: number[]): number {
  return own.reduce((sum, st) => sum + (st >= GOAL ? 100 : st + 1), 0);
}
