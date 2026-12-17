import { GOAL, HOME, TRACK, options, squareOf } from './engine';
import type { MadnState } from './engine';

// A bot that plays sensibly but not perfectly: it likes captures, getting
// pieces out and home, and dislikes leaving a piece where others can hit it.

/** How many opposing pieces could land on `square` next turn (nearer = likelier). */
function threat(s: MadnState, player: number, square: number): number {
  const reach = s.rules.dice === 2 ? 12 : 6;
  let n = 0;
  s.pieces.forEach((row, q) => {
    if (q === player) return;
    const seat = s.seats[q];
    for (const st of row) {
      if (st < 0 || st >= GOAL) continue;
      const d = (square - squareOf(seat, st) + TRACK) % TRACK;
      if (d >= 1 && d <= reach && st + d < GOAL) n += d <= 6 ? 1 : 0.4;
    }
    // A piece waiting at home can come out onto its start square and hit.
    if (row.includes(HOME) && squareOf(seat, 0) === square) n += 0.6;
  });
  return n;
}

function score(s: MadnState, die: number, piece: number): number {
  const p = s.current;
  const seat = s.seats[p];
  const own = s.pieces[p];
  const from = own[piece];
  const to = from === HOME ? 0 : from + die;
  let v = die * 0.5 + Math.max(0, to) / 20;

  if (from === HOME) v += 40;

  if (to >= GOAL) {
    v += from < GOAL ? 35 + (to - GOAL) * 3 : 6 + (to - GOAL);
  } else {
    const square = squareOf(seat, to);
    s.pieces.forEach((row, q) => {
      if (q === p) return;
      for (const st of row) {
        if (st >= 0 && st < GOAL && squareOf(s.seats[q], st) === square) v += 60 + st;
      }
    });
    v -= threat(s, p, square) * (12 + to / 3);
  }

  if (from >= 0 && from < GOAL) {
    v += threat(s, p, squareOf(seat, from)) * (10 + from / 3); // getting out of danger
    if (from === 0 && own.includes(HOME)) v += 8; // making room on the start square
  }
  return v;
}

/** The bot's pick among the current options, or null if there's nothing to move. */
export function chooseMove(s: MadnState): { die: number; piece: number } | null {
  let best: { die: number; piece: number } | null = null;
  let bestScore = -Infinity;
  for (const o of options(s)) {
    const v = score(s, o.die, o.piece) + Math.random() * 1.5;
    if (v > bestScore) {
      best = o;
      bestScore = v;
    }
  }
  return best;
}
