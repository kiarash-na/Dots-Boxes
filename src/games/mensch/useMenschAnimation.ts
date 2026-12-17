import { useEffect, useState } from 'react';
import { movePath } from './engine';
import type { MadnState, Move } from './engine';

const STEP_MS = 150; // one square per hop
const HIT_MS = 260; // beat before a captured piece flies home
const HOME_MS = 450;

/**
 * Piece positions to draw while the latest move plays out: the mover hops
 * square by square, then any piece it landed on flies back to its yard.
 */
export function useMenschAnimation(game: MadnState) {
  const [shown, setShown] = useState<number[][]>(game.pieces);
  const [flying, setFlying] = useState<{ player: number; piece: number } | null>(null);
  const [doneFor, setDoneFor] = useState<Move | null>(null);

  const last = game.last;
  const pieces = game.pieces;
  // Derived, so there's no frame between a new move and its animation where the board looks idle.
  const animating = last !== null && doneFor !== last;

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));

    if (!last) {
      at(0, () => {
        setShown(pieces);
        setFlying(null);
      });
      return () => timers.forEach(clearTimeout);
    }

    // Everyone where they are now, except the captured piece, which waits on its square.
    const before = pieces.map((row) => [...row]);
    if (last.captured) before[last.captured.player][last.captured.piece] = last.captured.from;
    const place = (step: number) =>
      setShown(before.map((row, p) => (p === last.player ? row.map((st, k) => (k === last.piece ? step : st)) : row)));

    at(0, () => place(last.from));
    let t = 0;
    for (const step of movePath(last)) {
      t += STEP_MS;
      at(t, () => place(step));
    }
    if (last.captured) {
      const hit = last.captured;
      t += HIT_MS;
      at(t, () => {
        setFlying({ player: hit.player, piece: hit.piece });
        setShown(pieces);
      });
      t += HOME_MS;
    }
    at(t + 120, () => {
      setShown(pieces);
      setFlying(null);
      setDoneFor(last);
    });
    return () => timers.forEach(clearTimeout);
  }, [last, pieces]);

  const valid = shown.length === pieces.length;
  return { shown: valid ? shown : pieces, animating, flying: valid ? flying : null };
}
