// The colors players pick from, in the order they're offered.
export interface MadnColor {
  name: string;
  color: string;
  soft: string; // light tint for yards, goal and start squares
}

const tint = (hex: string, alpha: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
};

const color = (name: string, hex: string): MadnColor => ({ name, color: hex, soft: tint(hex, 0.14) });

export const COLORS: MadnColor[] = [
  color('Yellow', '#F2B300'),
  color('Blue', '#004EFF'),
  color('Red', '#FF1E1E'),
  color('Green', '#13A86B'),
  color('Pink', '#FF4FA8'),
  color('Purple', '#9B1FB0'),
  color('Violet', '#6E4BFF'),
  color('Black', '#10131A'),
  color('Brown', '#8B5A2B'),
];

/** Starting colors per seat: red and blue as in the other games, then yellow and green. */
export const DEFAULT_COLORS = [2, 1, 0, 3];

export interface MadnSeat {
  name: string;
  bot: boolean;
  color: number; // index into COLORS
}

export interface MadnPlayer extends MadnColor {
  colorName: string;
  name: string;
  bot: boolean;
}

export function makePlayers(seats: MadnSeat[]): MadnPlayer[] {
  return seats.map((s) => ({ ...COLORS[s.color], colorName: COLORS[s.color].name, name: s.name, bot: s.bot }));
}
