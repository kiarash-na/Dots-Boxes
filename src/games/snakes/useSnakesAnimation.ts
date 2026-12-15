import { useEffect, useState } from 'react';
import { walkPath } from './engine';
import type { Move, SnlState } from './engine';

const STEP_MS = 170; // one square per hop
const PAUSE_MS = 380; // beat before riding a snake or ladder
const SLIDE_MS = 620;

/**
 * Token positions to draw while the latest move plays out: the mover hops
 * square by square, then rides any snake or ladder. Works the same for
 * local games and for states arriving from the server.
 */
export function useSnakesAnimation(game: SnlState) {
  const [shown, setShown] = useState<number[]>(game.positions);
  const [sliding, setSliding] = useState<number | null>(null);
  const [doneFor, setDoneFor] = useState<Move | null>(null);

  const last = game.last;
  const positions = game.positions;
  // Derived, so there's no frame between a new move and its animation
  // where the board looks idle.
  const animating = last !== null && doneFor !== last;

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const at = (ms: number, fn: () => void) => timers.push(setTimeout(fn, ms));

    if (!last) {
      at(0, () => {
        setShown(positions);
        setSliding(null);
      });
      return () => timers.forEach(clearTimeout);
    }

    const place = (pos: number) => setShown(positions.map((p, i) => (i === last.player ? pos : p)));
    at(0, () => place(last.from));
    let t = 0;
    for (const pos of walkPath(last)) {
      t += STEP_MS;
      at(t, () => place(pos));
    }
    if (last.via) {
      t += PAUSE_MS;
      at(t, () => {
        setSliding(last.player);
        place(last.to);
      });
      t += SLIDE_MS;
    }
    at(t + 140, () => {
      setShown(positions);
      setSliding(null);
      setDoneFor(last);
    });
    return () => timers.forEach(clearTimeout);
  }, [last, positions]);

  return { shown: shown.length === positions.length ? shown : positions, animating, sliding };
}
