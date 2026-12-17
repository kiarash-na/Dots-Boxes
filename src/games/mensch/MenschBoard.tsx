import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import { GOAL_CELLS, GRID, START_SQUARE, TRACK_CELLS, YARD_CELLS, cellOf } from './board';
import type { Cell } from './board';
import type { MadnPlayer } from './players';

const CELL = 56;
const MARGIN = 8;
const VIEW = MARGIN * 2 + GRID * CELL;
const SPOT = 21; // radius of a square
const PIECE = 16;

const LINE = '#E1E4EB';
const RIM = '#C9CED9';
const EMPTY = '#EEF0F5'; // colors for an arm nobody sits at
const EMPTY_SOFT = '#F7F8FA';

const center = ([c, r]: Cell) => ({ x: MARGIN + c * CELL + CELL / 2, y: MARGIN + r * CELL + CELL / 2 });

interface MenschBoardProps {
  seats: number[]; // board arm per player
  players: MadnPlayer[];
  pieces: number[][]; // shown positions (may lag the game while a move animates)
  current: number | null; // whose turn it is
  movable: number[]; // pieces of the current player that can move now
  targetOf: (piece: number) => number | null; // where a movable piece would land
  onPiece: (piece: number) => void;
  flying: { player: number; piece: number } | null; // captured piece on its way home
}

export default function MenschBoard({
  seats,
  players,
  pieces,
  current,
  movable,
  targetOf,
  onPiece,
  flying,
}: MenschBoardProps) {
  const [hover, setHover] = useState<number | null>(null);

  // Which player sits at each arm, if anyone.
  const byArm: Array<MadnPlayer | null> = [null, null, null, null];
  seats.forEach((arm, p) => (byArm[arm] = players[p]));

  const ghostStep = current !== null && hover !== null && movable.includes(hover) ? targetOf(hover) : null;
  const ghost = ghostStep !== null ? center(cellOf(seats[current!], ghostStep, hover!)) : null;

  const trackPoints = TRACK_CELLS.map((c) => {
    const { x, y } = center(c);
    return `${x},${y}`;
  }).join(' ');

  // Draw the player to move last so their hopping piece passes over the others.
  const order = players.map((_, p) => p).sort((a, b) => (a === current ? 1 : 0) - (b === current ? 1 : 0));

  const pick = (piece: number) => {
    setHover(null);
    onPiece(piece);
  };
  const onKey = (e: KeyboardEvent, piece: number) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    e.stopPropagation();
    pick(piece);
  };

  const mid = center([5, 5]);
  const r = 17;
  const corners = {
    tl: `${mid.x - r},${mid.y - r}`,
    tr: `${mid.x + r},${mid.y - r}`,
    br: `${mid.x + r},${mid.y + r}`,
    bl: `${mid.x - r},${mid.y + r}`,
  };
  const triangles = [
    [corners.tl, corners.bl], // arm 0, left
    [corners.tl, corners.tr], // arm 1, top
    [corners.tr, corners.br], // arm 2, right
    [corners.br, corners.bl], // arm 3, bottom
  ];

  return (
    <svg
      viewBox={`0 0 ${VIEW} ${VIEW}`}
      className="block h-auto w-full select-none"
      role="img"
      aria-label="Mensch ärgere dich nicht board"
    >
      {/* Home yards */}
      {YARD_CELLS.map((cells, arm) => {
        const p = byArm[arm];
        const cs = cells.map((c) => c[0]);
        const rs = cells.map((c) => c[1]);
        const x = MARGIN + Math.min(...cs) * CELL;
        const y = MARGIN + Math.min(...rs) * CELL;
        const active = p !== null && current !== null && players[current] === p;
        return (
          <rect
            key={`yard${arm}`}
            x={x + 3}
            y={y + 3}
            width={CELL * 2 - 6}
            height={CELL * 2 - 6}
            rx={18}
            fill={p ? p.soft : EMPTY_SOFT}
            stroke={active ? p.color : 'none'}
            strokeWidth={2.5}
          />
        );
      })}

      {/* Track and goal lines */}
      <polygon points={trackPoints} fill="none" stroke={LINE} strokeWidth={4} strokeLinejoin="round" />
      {GOAL_CELLS.map((cells, arm) => {
        const from = center(TRACK_CELLS[(START_SQUARE(arm) + 39) % 40]);
        const to = center(cells[cells.length - 1]);
        return (
          <line
            key={`gl${arm}`}
            x1={from.x}
            y1={from.y}
            x2={to.x}
            y2={to.y}
            stroke={byArm[arm]?.color ?? LINE}
            strokeOpacity={byArm[arm] ? 0.35 : 1}
            strokeWidth={4}
          />
        );
      })}

      {/* Track squares; each arm's start square in its color */}
      {TRACK_CELLS.map((c, i) => {
        const { x, y } = center(c);
        const arm = i % 10 === 0 ? i / 10 : -1;
        const owner = arm >= 0 ? byArm[arm] : null;
        return arm >= 0 ? (
          <circle
            key={`t${i}`}
            cx={x}
            cy={y}
            r={SPOT - 1}
            fill={owner?.soft ?? EMPTY_SOFT}
            stroke={owner?.color ?? EMPTY}
            strokeWidth={4.5}
          />
        ) : (
          <circle key={`t${i}`} cx={x} cy={y} r={SPOT} fill="#FFFFFF" stroke={RIM} strokeWidth={2} />
        );
      })}

      {/* Goal squares and yard spots */}
      {[0, 1, 2, 3].map((arm) => {
        const p = byArm[arm];
        return (
          <g key={`gy${arm}`}>
            {GOAL_CELLS[arm].map((c, k) => {
              const { x, y } = center(c);
              return (
                <circle
                  key={`g${k}`}
                  cx={x}
                  cy={y}
                  r={SPOT}
                  fill={p ? p.soft : EMPTY_SOFT}
                  stroke={p?.color ?? EMPTY}
                  strokeWidth={2}
                />
              );
            })}
            {YARD_CELLS[arm].map((c, k) => {
              const { x, y } = center(c);
              return (
                <circle
                  key={`y${k}`}
                  cx={x}
                  cy={y}
                  r={SPOT - 2}
                  fill="#FFFFFF"
                  stroke={p?.color ?? EMPTY}
                  strokeOpacity={p ? 0.55 : 1}
                  strokeWidth={2}
                />
              );
            })}
          </g>
        );
      })}

      {/* Centre */}
      {triangles.map(([a, b], arm) => (
        <polygon key={`c${arm}`} points={`${mid.x},${mid.y} ${a} ${b}`} fill={byArm[arm]?.color ?? EMPTY} />
      ))}

      {/* Where the hovered piece would land */}
      {ghost && current !== null && (
        <circle
          cx={ghost.x}
          cy={ghost.y}
          r={PIECE}
          fill={players[current].color}
          fillOpacity={0.22}
          stroke={players[current].color}
          strokeWidth={2}
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}

      {/* Pieces — positioned with a CSS transform so moves animate */}
      {order.map((p) =>
        pieces[p].map((step, k) => {
          const { x, y } = center(cellOf(seats[p], step, k));
          const canMove = p === current && movable.includes(k);
          const isFlying = flying !== null && flying.player === p && flying.piece === k;
          const color = players[p].color;
          return (
            <g
              key={`${p}-${k}`}
              style={{
                transform: `translate(${x}px, ${y}px)`,
                transition: `transform ${isFlying ? 0.42 : 0.14}s ease-out`,
                cursor: canMove ? 'pointer' : undefined,
                outline: 'none',
              }}
              onClick={canMove ? () => pick(k) : undefined}
              onPointerEnter={canMove ? () => setHover(k) : undefined}
              onPointerLeave={canMove ? () => setHover(null) : undefined}
              onFocus={canMove ? () => setHover(k) : undefined}
              onBlur={canMove ? () => setHover(null) : undefined}
              onKeyDown={canMove ? (e) => onKey(e, k) : undefined}
              tabIndex={canMove ? 0 : undefined}
              role={canMove ? 'button' : undefined}
              aria-label={canMove ? `Move ${players[p].colorName.toLowerCase()} piece ${k + 1}` : undefined}
            >
              {canMove && (
                <>
                  <circle r={26} fill="transparent" />
                  <circle
                    r={PIECE + 6}
                    fill="none"
                    stroke={color}
                    strokeWidth={2.5}
                    strokeDasharray="5 4"
                    className="piece-ring"
                  />
                </>
              )}
              <circle cy={2.5} r={PIECE} fill="rgba(16, 19, 26, 0.18)" />
              <circle r={PIECE} fill={color} stroke="#FFFFFF" strokeWidth={3} />
              <circle r={6.5} fill={color} stroke="rgba(255, 255, 255, 0.6)" strokeWidth={2} />
            </g>
          );
        })
      )}
    </svg>
  );
}
