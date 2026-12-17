import { GOAL, HOME, TRACK } from './engine';

// Board geometry on an 11 × 11 grid: [column, row], row 0 at the top. Arm 0
// is drawn on the left; every other arm is the previous one turned 90°
// clockwise around the centre square (5, 5).

export const GRID = 11;
export type Cell = [number, number];

const turn = ([c, r]: Cell): Cell => [GRID - 1 - r, c];
const turned = (cell: Cell, times: number): Cell => {
  let out = cell;
  for (let i = 0; i < times; i++) out = turn(out);
  return out;
};

/** Arm 0's quarter of the track, clockwise from its start square. */
const QUARTER: Cell[] = [
  [0, 4],
  [1, 4],
  [2, 4],
  [3, 4],
  [4, 4],
  [4, 3],
  [4, 2],
  [4, 1],
  [4, 0],
  [5, 0],
];
const GOAL_0: Cell[] = [
  [1, 5],
  [2, 5],
  [3, 5],
  [4, 5],
];
const YARD_0: Cell[] = [
  [0, 0],
  [1, 0],
  [0, 1],
  [1, 1],
];

/** All 40 track squares, clockwise; square 10 × arm is that arm's start square. */
export const TRACK_CELLS: Cell[] = [0, 1, 2, 3].flatMap((a) => QUARTER.map((c) => turned(c, a)));
export const GOAL_CELLS: Cell[][] = [0, 1, 2, 3].map((a) => GOAL_0.map((c) => turned(c, a)));
export const YARD_CELLS: Cell[][] = [0, 1, 2, 3].map((a) => YARD_0.map((c) => turned(c, a)));
export const START_SQUARE = (arm: number) => arm * (TRACK / 4);

/** Grid cell of a piece: its own yard spot at home, else its track or goal square. */
export function cellOf(arm: number, step: number, piece: number): Cell {
  if (step === HOME) return YARD_CELLS[arm][piece];
  if (step >= GOAL) return GOAL_CELLS[arm][step - GOAL];
  return TRACK_CELLS[(arm * (TRACK / 4) + step) % TRACK];
}
