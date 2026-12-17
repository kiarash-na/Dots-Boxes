import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_RULES, applyMove, applyRoll, distinctOptions, movesFor, newGame, rollDice } from './engine';
import type { MadnState, Rules } from './engine';
import { chooseMove } from './bot';
import { useMenschAnimation } from './useMenschAnimation';

const ROLL_MS = 480; // dice shake before the result shows
const BOT_ROLL_MS = 650;
const BOT_MOVE_MS = 600;
const AUTO_MS = 550; // only one possible move: make it for the player

/** The die a click on `piece` uses: the chosen one if it can, else any die that moves it. */
function dieFor(game: MadnState, piece: number, preferred: number | null): number | null {
  const order = preferred !== null && game.left.includes(preferred) ? [preferred, ...game.left] : game.left;
  return order.find((d) => movesFor(game, d).includes(piece)) ?? null;
}

/**
 * A game played on this device: people roll with the button (or Space /
 * Enter) and click a piece to move it; seats marked as bots play themselves.
 */
export function useLocalMensch() {
  const [bots, setBots] = useState<boolean[]>([false, true]);
  const [game, setGame] = useState<MadnState>(() => newGame(2, DEFAULT_RULES));
  const [faces, setFaces] = useState<number[]>(() => Array(DEFAULT_RULES.dice).fill(0));
  const [rolling, setRolling] = useState(false);
  const [picked, setPicked] = useState<number | null>(null); // die value the player tapped
  const { shown, animating, flying } = useMenschAnimation(game);

  const busy = rolling || animating;
  const botTurn = !game.over && !!bots[game.current];
  const canRoll = !busy && !game.over && !botTurn && game.phase === 'roll';
  const canMove = !busy && !game.over && !botTurn && game.phase === 'move';

  // The die a click will use: the tapped one if it can move something, else the first that can.
  const usable = game.phase === 'move' ? game.left.filter((d) => movesFor(game, d).length > 0) : [];
  const activeDie = picked !== null && usable.includes(picked) ? picked : (usable[0] ?? null);

  const reset = useCallback((seats: boolean[], rules: Rules) => {
    setBots(seats);
    setGame(newGame(seats.length, rules));
    setFaces(Array(rules.dice).fill(0));
    setRolling(false);
    setPicked(null);
  }, []);

  const roll = useCallback(() => {
    if (canRoll) setRolling(true);
  }, [canRoll]);

  const move = useCallback(
    (piece: number) => {
      if (!canMove) return;
      const die = dieFor(game, piece, activeDie);
      if (die !== null) setGame(applyMove(game, die, piece));
    },
    [canMove, game, activeDie]
  );

  /** Where a piece would land if clicked now (for the hover preview). */
  const preview = useCallback(
    (piece: number): { die: number } | null => {
      if (!canMove) return null;
      const die = dieFor(game, piece, activeDie);
      return die === null ? null : { die };
    },
    [canMove, game, activeDie]
  );

  // Shake the dice, then apply the roll.
  const dice = game.rules.dice;
  useEffect(() => {
    if (!rolling) return;
    const shake = setInterval(() => setFaces(rollDice(dice)), 70);
    const done = setTimeout(() => {
      clearInterval(shake);
      const result = rollDice(dice);
      setFaces(result);
      setRolling(false);
      setPicked(null);
      setGame((g) => applyRoll(g, result));
    }, ROLL_MS);
    return () => {
      clearInterval(shake);
      clearTimeout(done);
    };
  }, [rolling, dice]);

  // Bots roll and move on their own after a short pause.
  useEffect(() => {
    if (!botTurn || busy) return;
    if (game.phase === 'roll') {
      const t = setTimeout(() => setRolling(true), BOT_ROLL_MS);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      const choice = chooseMove(game);
      if (choice) setGame(applyMove(game, choice.die, choice.piece));
    }, BOT_MOVE_MS);
    return () => clearTimeout(t);
  }, [botTurn, busy, game]);

  // A person with exactly one possible move doesn't have to click it.
  useEffect(() => {
    if (!canMove) return;
    const only = distinctOptions(game);
    if (only.length !== 1) return;
    const t = setTimeout(() => setGame(applyMove(game, only[0].die, only[0].piece)), AUTO_MS);
    return () => clearTimeout(t);
  }, [canMove, game]);

  return {
    game,
    bots,
    faces,
    rolling,
    busy,
    animating,
    shown,
    flying,
    canRoll,
    canMove,
    activeDie,
    usable,
    pickDie: setPicked,
    roll,
    move,
    preview,
    reset,
  };
}
