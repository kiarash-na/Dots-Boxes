import { useMemo } from 'react';
import type { Player } from '../../game/engine';
import { LADDERS, LAST, SIZE, SNAKES, squareCell } from './engine';

const CELL = 60;
const MARGIN = 6;
const VIEW = MARGIN * 2 + SIZE * CELL;

const SNAKE = '#13A86B';
const SNAKE_LIGHT = '#8FE3BD';
const LADDER = '#3A4050';

function centerOf(square: number) {
  const { row, col } = squareCell(square);
  return { x: MARGIN + col * CELL + CELL / 2, y: MARGIN + row * CELL + CELL / 2 };
}

/** Where a token sits inside its square when it shares it with others. */
const OFFSETS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-10, 0],
    [10, 0],
  ],
  3: [
    [-10, -8],
    [10, -8],
    [0, 10],
  ],
  4: [
    [-10, -10],
    [10, -10],
    [-10, 10],
    [10, 10],
  ],
};

function ladderShape(from: number, to: number) {
  const a = centerOf(from);
  const b = centerOf(to);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  const px = -uy * 8; // half the rail spacing, perpendicular to the ladder
  const py = ux * 8;
  const rungs: Array<[number, number, number, number]> = [];
  const count = Math.max(2, Math.floor(len / 17));
  for (let i = 1; i < count; i++) {
    const t = i / count;
    const cx = a.x + dx * t;
    const cy = a.y + dy * t;
    rungs.push([cx + px, cy + py, cx - px, cy - py]);
  }
  return {
    rails: [
      [a.x + px, a.y + py, b.x + px, b.y + py],
      [a.x - px, a.y - py, b.x - px, b.y - py],
    ] as Array<[number, number, number, number]>,
    rungs,
  };
}

function snakeShape(head: number, tail: number) {
  const a = centerOf(head);
  const b = centerOf(tail);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  const nx = -dy / len;
  const ny = dx / len;
  const waves = Math.max(1, Math.round(len / 110));
  const amp = Math.min(14, len / 9);
  const pts: string[] = [];
  const N = 36;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    // Wiggle fades out at both ends so head and tail sit on their squares.
    const w = Math.sin(t * Math.PI * 2 * waves) * amp * Math.sin(t * Math.PI);
    pts.push(`${(a.x + dx * t + nx * w).toFixed(1)},${(a.y + dy * t + ny * w).toFixed(1)}`);
  }
  // Eyes face away from the body.
  const ex = -dx / len;
  const ey = -dy / len;
  return {
    d: `M${pts.join(' L')}`,
    head: a,
    eyes: [
      [a.x + ex * 3 + nx * 4, a.y + ey * 3 + ny * 4],
      [a.x + ex * 3 - nx * 4, a.y + ey * 3 - ny * 4],
    ] as Array<[number, number]>,
  };
}

interface SnakesBoardProps {
  positions: number[]; // shown positions (may lag the game state while animating)
  players: Player[];
  current: number | null;
  sliding: number | null; // player currently riding a snake or ladder
}

export default function SnakesBoard({ positions, players, current, sliding }: SnakesBoardProps) {
  const ladders = useMemo(
    () => Object.entries(LADDERS).map(([f, t]) => ladderShape(Number(f), t)),
    []
  );
  const snakes = useMemo(() => Object.entries(SNAKES).map(([h, t]) => snakeShape(Number(h), t)), []);

  const squares = Array.from({ length: LAST }, (_, i) => i + 1);

  // Group tokens per square so they don't hide each other.
  const bySquare = new Map<number, number[]>();
  positions.forEach((p, i) => {
    if (p > 0) bySquare.set(p, [...(bySquare.get(p) ?? []), i]);
  });

  return (
    <svg viewBox={`0 0 ${VIEW} ${VIEW}`} className="block h-auto w-full select-none" role="img" aria-label="Snakes and ladders board">
      {squares.map((sq) => {
        const { row, col } = squareCell(sq);
        const x = MARGIN + col * CELL;
        const y = MARGIN + row * CELL;
        const shade = (row + col) % 2 === 0;
        return (
          <g key={sq}>
            <rect x={x} y={y} width={CELL} height={CELL} fill={sq === LAST ? '#10131A' : shade ? '#F4F5F9' : '#FFFFFF'} />
            <text
              x={x + 5}
              y={y + 13}
              fontSize="10.5"
              fontWeight={700}
              fill={sq === LAST ? '#FFFFFF' : '#A3AABA'}
              style={{ fontVariantNumeric: 'tabular-nums' }}
            >
              {sq}
            </text>
          </g>
        );
      })}
      <rect x={MARGIN} y={MARGIN} width={SIZE * CELL} height={SIZE * CELL} fill="none" stroke="#E4E7EE" />

      {/* Ladders */}
      {ladders.map((l, i) => (
        <g key={`l${i}`} stroke={LADDER} strokeLinecap="round" opacity={0.85}>
          {l.rails.map(([x1, y1, x2, y2], j) => (
            <line key={j} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={3.2} />
          ))}
          {l.rungs.map(([x1, y1, x2, y2], j) => (
            <line key={j} x1={x1} y1={y1} x2={x2} y2={y2} strokeWidth={2.4} />
          ))}
        </g>
      ))}

      {/* Snakes */}
      {snakes.map((s, i) => (
        <g key={`s${i}`} fill="none" strokeLinecap="round" strokeLinejoin="round">
          <path d={s.d} stroke={SNAKE} strokeWidth={9} opacity={0.92} />
          <path d={s.d} stroke={SNAKE_LIGHT} strokeWidth={2.4} strokeDasharray="3 9" />
          <circle cx={s.head.x} cy={s.head.y} r={8.5} fill={SNAKE} />
          {s.eyes.map(([x, y], j) => (
            <circle key={j} cx={x} cy={y} r={1.9} fill="#FFFFFF" />
          ))}
        </g>
      ))}

      {/* Tokens — positioned with a CSS transform so moves animate */}
      {players.map((p, i) => {
        const sq = positions[i];
        if (!sq) return null;
        const group = bySquare.get(sq) ?? [i];
        const [ox, oy] = OFFSETS[group.length][group.indexOf(i)];
        const { x, y } = centerOf(sq);
        const active = current === i;
        return (
          <g
            key={i}
            style={{
              transform: `translate(${x + ox + 6}px, ${y + oy + 5}px)`,
              transition: `transform ${sliding === i ? 0.6 : 0.16}s ease-out`,
            }}
          >
            {active && <circle r={17} fill="none" stroke={p.color} strokeWidth={2} opacity={0.35} />}
            <circle r={12.5} fill={p.color} stroke="#FFFFFF" strokeWidth={3} />
            <text
              textAnchor="middle"
              dominantBaseline="central"
              fontSize="11"
              fontWeight={800}
              fill="#FFFFFF"
            >
              {p.initials}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
