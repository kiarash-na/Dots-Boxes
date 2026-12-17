import { GOAL, HOME } from './engine';
import type { Move, Rules } from './engine';
import type { MadnPlayer } from './players';

export const diceText = (dice: number[]) => dice.join(' + ');

export function describeMove(m: Move, players: MadnPlayer[]): string {
  const name = players[m.player].name;
  const hit = m.captured ? ` and knocked ${players[m.captured.player].name}'s piece back home!` : '';
  if (m.from === HOME) return m.captured ? `${name} brought a piece out${hit}` : `${name} brought a new piece out`;
  if (m.to >= GOAL && m.from < GOAL) return `${name} moved ${m.die} into the goal`;
  if (m.to >= GOAL) return `${name} moved ${m.die} inside the goal`;
  return `${name} moved ${m.die}${hit}`;
}

export function rulesLine(rules: Rules): string {
  return rules.dice === 2
    ? 'two dice · each die is a move · a 6 brings a piece out · doubles roll again'
    : 'one die · a 6 brings a piece out and rolls again';
}
