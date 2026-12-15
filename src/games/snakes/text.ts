import { LAST } from './engine';
import type { Move, Rules } from './engine';

export function describeMove(m: Move, name: string): string {
  const rolled = m.dice.length === 2 ? `${m.dice[0]} + ${m.dice[1]}` : `${m.roll}`;
  const again = m.again ? (m.dice.length === 2 ? ' — doubles, roll again!' : ' — a 6, roll again!') : '';
  const bounce = m.bounced ? `, bounced off ${LAST} back to ${m.landed}` : '';
  if (m.to === LAST) return `${name} rolled ${rolled} and reached ${LAST}!`;
  if (m.via === 'ladder') return `${name} rolled ${rolled}${bounce} and climbed a ladder to ${m.to}${again}`;
  if (m.via === 'snake') return `${name} rolled ${rolled}${bounce} and slid down a snake to ${m.to}${again}`;
  if (m.bounced) return `${name} rolled ${rolled}${bounce}${again}`;
  return `${name} rolled ${rolled} and moved to ${m.to}${again}`;
}

export function rulesLine(rules: Rules): string {
  const parts = [
    rules.dice === 2 ? 'two dice' : 'one die',
    rules.exactFinish ? 'exact roll to finish' : 'any roll past 100 wins',
  ];
  if (rules.bonusRoll) parts.push(rules.dice === 2 ? 'doubles roll again' : 'a 6 rolls again');
  return parts.join(' · ');
}
