import { TURN_MS } from '../../shared/protocol';
import { useCountdown } from '../../hooks/useCountdown';

interface TurnTimerProps {
  deadline: number; // epoch ms when the current turn times out
  mine: boolean; // is it the local player's turn?
  color: string; // color of the player to move
  totalMs?: number; // full length of a turn (bar width)
  hint?: string; // what happens on timeout
  labels?: [string, string]; // [mine, theirs]
}

/** Per-move clock for online matches; on timeout the server moves for the idle player. */
export default function TurnTimer({
  deadline,
  mine,
  color,
  totalMs = TURN_MS,
  hint = 'A random line is drawn when time runs out',
  labels = ['Your move', 'Their move'],
}: TurnTimerProps) {
  const left = useCountdown(deadline);
  const secs = Math.ceil(left / 1000);
  const urgent = secs <= 10;

  return (
    <div className="mt-4" aria-live="polite">
      <div className="flex items-center justify-between text-[12px] font-semibold">
        <span style={{ color }}>{mine ? labels[0] : labels[1]}</span>
        <span
          className={`tabular-nums ${urgent ? 'text-[#B91C1C]' : 'text-[#8A91A1]'}`}
          title={hint}
        >
          {secs}s
        </span>
      </div>
      <div className="mt-1.5 h-[3px] w-full overflow-hidden bg-[#EEF0F5]">
        <div
          className="h-full transition-[width] duration-300 ease-linear"
          style={{
            width: `${Math.min(100, (left / totalMs) * 100)}%`,
            background: urgent ? '#FF1E1E' : color,
          }}
        />
      </div>
    </div>
  );
}
