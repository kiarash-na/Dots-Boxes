// ─── Snakes & Ladders state from the wire or from storage ──────────────────
// Plain JSON already, so this only checks the shape: used by the server when
// restoring a stored match and by the client on every received state.

import { LAST, MAX_PLAYERS, MIN_PLAYERS } from '../games/snakes/engine';
import type { Move, Rules, SnlState } from '../games/snakes/engine';

const isInt = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === 'number' && Number.isInteger(v) && v >= lo && v <= hi;

function parseRules(raw: unknown): Rules {
  const r = raw as Partial<Rules> | null;
  if (!r || (r.dice !== 1 && r.dice !== 2) || typeof r.exactFinish !== 'boolean' || typeof r.bonusRoll !== 'boolean') {
    throw new Error('Malformed rules');
  }
  return { dice: r.dice, exactFinish: r.exactFinish, bonusRoll: r.bonusRoll };
}

function parseMove(raw: unknown, players: number): Move {
  const m = raw as Partial<Move> | null;
  if (
    !m ||
    !isInt(m.player, 0, players - 1) ||
    !Array.isArray(m.dice) ||
    m.dice.length < 1 ||
    m.dice.length > 2 ||
    !m.dice.every((d) => isInt(d, 1, 6)) ||
    !isInt(m.roll, 1, 12) ||
    !isInt(m.from, 0, LAST) ||
    !isInt(m.landed, 0, LAST) ||
    !isInt(m.to, 0, LAST) ||
    (m.via !== null && m.via !== 'ladder' && m.via !== 'snake') ||
    typeof m.bounced !== 'boolean' ||
    typeof m.again !== 'boolean'
  ) {
    throw new Error('Malformed move');
  }
  return {
    player: m.player,
    dice: [...m.dice],
    roll: m.roll,
    from: m.from,
    landed: m.landed,
    to: m.to,
    via: m.via,
    bounced: m.bounced,
    again: m.again,
  };
}

/** Rebuild an SnlState. Throws on malformed shapes. */
export function parseSnlState(raw: unknown): SnlState {
  const s = raw as Partial<SnlState> | null;
  if (!s || !Array.isArray(s.positions)) throw new Error('Malformed state');
  const n = s.positions.length;
  if (n < MIN_PLAYERS || n > MAX_PLAYERS || !s.positions.every((p) => isInt(p, 0, LAST))) {
    throw new Error('Malformed positions');
  }
  if (!isInt(s.current, 0, n - 1) || typeof s.over !== 'boolean' || !isInt(s.turn, 0, 1e7)) {
    throw new Error('Malformed state');
  }
  if (s.winner !== null && !isInt(s.winner, 0, n - 1)) throw new Error('Malformed winner');
  return {
    positions: [...s.positions],
    current: s.current,
    rules: parseRules(s.rules),
    last: s.last == null ? null : parseMove(s.last, n),
    winner: s.winner ?? null,
    over: s.over,
    turn: s.turn,
  };
}
