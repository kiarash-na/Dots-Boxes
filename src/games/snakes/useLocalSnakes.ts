import { useCallback, useEffect, useState } from 'react';
import { DEFAULT_RULES, applyRoll, newGame, rollDice } from './engine';
import type { Rules, SnlState } from './engine';
import { useSnakesAnimation } from './useSnakesAnimation';

const ROLL_MS = 480; // dice shake before the result shows
const BOT_PAUSE_MS = 650;

/**
 * A Snakes & Ladders game played on this device: people roll with the
 * button (or Space / Enter), seats marked as bots roll on their own.
 */
export function useLocalSnakes(initialBots: boolean[] = [false, true], initialRules: Rules = DEFAULT_RULES) {
  const [bots, setBots] = useState<boolean[]>(initialBots);
  const [game, setGame] = useState<SnlState>(() => newGame(initialBots.length, initialRules));
  const [faces, setFaces] = useState<number[]>(() => Array(initialRules.dice).fill(0));
  const [rolling, setRolling] = useState(false);
  const { shown, animating, sliding } = useSnakesAnimation(game);

  const busy = rolling || animating;
  const botTurn = !game.over && !!bots[game.current];
  const canRoll = !busy && !game.over && !botTurn;

  /** Fresh game with these seats (true = bot) and rules. */
  const reset = useCallback((seats: boolean[], rules: Rules) => {
    setBots(seats);
    setGame(newGame(seats.length, rules));
    setFaces(Array(rules.dice).fill(0));
    setRolling(false);
  }, []);

  /** Carry on from `from` with these seats; a finished game starts over. */
  const resume = useCallback((from: SnlState, seats: boolean[]) => {
    setBots(seats);
    setGame(from.over ? newGame(seats.length, from.rules) : from);
    setFaces(from.last && !from.over ? from.last.dice : Array(from.rules.dice).fill(0));
    setRolling(false);
  }, []);

  const roll = useCallback(() => {
    if (canRoll) setRolling(true);
  }, [canRoll]);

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
      setGame((g) => applyRoll(g, result));
    }, ROLL_MS);
    return () => {
      clearInterval(shake);
      clearTimeout(done);
    };
  }, [rolling, dice]);

  // Bots roll on their own after a short pause.
  useEffect(() => {
    if (!botTurn || busy) return;
    const t = setTimeout(() => setRolling(true), BOT_PAUSE_MS);
    return () => clearTimeout(t);
  }, [botTurn, busy]);

  return { game, bots, faces, rolling, busy, animating, shown, sliding, canRoll, botTurn, roll, reset, resume };
}

/** Space or Enter rolls while `enabled` (ignored while typing or on a focused button). */
export function useRollKey(enabled: boolean, roll: () => void) {
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'BUTTON' || el.isContentEditable)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      e.preventDefault();
      roll();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled, roll]);
}
