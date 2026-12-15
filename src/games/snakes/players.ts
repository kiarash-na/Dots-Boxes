import { BLUE, RED, makeInitials } from '../../game/engine';
import type { Player } from '../../game/engine';

/** Token colors by seat: red and blue as in the other games, then amber and violet. */
export const SEATS: Player[] = [
  RED,
  BLUE,
  { name: 'Amber', initials: 'A', color: '#F29100', soft: 'rgba(242, 145, 0, 0.12)' },
  { name: 'Violet', initials: 'V', color: '#8B3DFF', soft: 'rgba(139, 61, 255, 0.10)' },
];

export interface SeatSetup {
  name: string;
  bot: boolean;
}

export interface SnlPlayer extends Player {
  bot: boolean;
}

export function makePlayers(seats: SeatSetup[]): SnlPlayer[] {
  return seats.map((s, i) => ({
    ...SEATS[i],
    name: s.name,
    initials: s.bot ? s.name.replace(/^Bot\s*/, 'B') : makeInitials(s.name), // "Bot 2" → "B2"
    bot: s.bot,
  }));
}
