const PIPS: Record<number, Array<[number, number]>> = {
  1: [[0, 0]],
  2: [
    [-1, -1],
    [1, 1],
  ],
  3: [
    [-1, -1],
    [0, 0],
    [1, 1],
  ],
  4: [
    [-1, -1],
    [1, -1],
    [-1, 1],
    [1, 1],
  ],
  5: [
    [-1, -1],
    [1, -1],
    [0, 0],
    [-1, 1],
    [1, 1],
  ],
  6: [
    [-1, -1],
    [1, -1],
    [-1, 0],
    [1, 0],
    [-1, 1],
    [1, 1],
  ],
};

/** A die face. `value` 0 shows a blank die (no roll yet). */
export default function Die({ value, color, rolling }: { value: number; color: string; rolling: boolean }) {
  return (
    <svg
      width="58"
      height="58"
      viewBox="-29 -29 58 58"
      aria-label={value ? `Die showing ${value}` : 'Die'}
      className={rolling ? 'die-shake' : undefined}
    >
      <rect x={-26} y={-26} width={52} height={52} rx={9} fill="#FFFFFF" stroke={color} strokeWidth={3} />
      {(PIPS[value] ?? []).map(([x, y], i) => (
        <circle key={i} cx={x * 12} cy={y * 12} r={4.6} fill={color} />
      ))}
    </svg>
  );
}
