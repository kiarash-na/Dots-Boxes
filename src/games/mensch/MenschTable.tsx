import type { ReactNode } from 'react';
import Die from '../snakes/Die';
import { GOAL, HOME, PIECES, progress } from './engine';
import type { MadnState } from './engine';
import type { MadnPlayer } from './players';

// Pieces of the game screen around the board.

/** Four small pips per player: filled = in the goal, ring = on the board, grey = at home. */
function PiecePips({ pieces, color }: { pieces: number[]; color: string }) {
  const sorted = [...pieces].sort((a, b) => b - a);
  return (
    <span className="flex items-center gap-1" aria-label={`${pieces.filter((p) => p >= GOAL).length} of ${PIECES} home`}>
      {sorted.map((st, i) => (
        <span
          key={i}
          className="inline-block h-3 w-3 rounded-full"
          style={
            st >= GOAL
              ? { background: color }
              : st === HOME
                ? { background: '#E4E7EE' }
                : { boxShadow: `inset 0 0 0 2.5px ${color}` }
          }
        />
      ))}
    </span>
  );
}

export function PlayersStrip({
  game,
  players,
  shown,
  aside,
}: {
  game: MadnState;
  players: MadnPlayer[];
  shown: number[][];
  aside?: ReactNode; // e.g. the "New game" button
}) {
  return (
    <div className="flex items-start gap-3">
      <div
        className="grid min-w-0 flex-1 gap-3"
        style={{ gridTemplateColumns: `repeat(${players.length}, minmax(0, 1fr))` }}
      >
        {players.map((p, i) => {
          const active = !game.over && game.current === i;
          return (
            <div key={p.color} className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                <span className="truncate text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: p.color }}>
                  {p.name}
                </span>
              </div>
              <div className="mt-2 transition-opacity" style={{ opacity: active || game.over ? 1 : 0.4 }}>
                <PiecePips pieces={shown[i]} color={p.color} />
              </div>
              <div className="mt-2 h-[3px] w-full" style={{ background: active ? p.color : '#EEF0F5' }} />
            </div>
          );
        })}
      </div>
      {aside}
    </div>
  );
}

export function DiceBar({
  faces,
  used,
  color,
  rolling,
  message,
  prompt,
  promptColor,
  selectable,
  activeDie,
  onPickDie,
  canRoll,
  onRoll,
}: {
  faces: number[];
  used: boolean[]; // dice already spent this roll
  color: string;
  rolling: boolean;
  message: ReactNode;
  prompt?: ReactNode;
  promptColor?: string;
  selectable: number[]; // die values the player may switch to
  activeDie: number | null;
  onPickDie: (value: number) => void;
  canRoll: boolean;
  onRoll: () => void;
}) {
  // Only one face shows as active, even with doubles.
  const activeIndex = activeDie === null ? -1 : faces.findIndex((f, i) => f === activeDie && !used[i]);
  const choosing = new Set(selectable).size > 1; // doubles leave nothing to choose
  return (
    <div className="flex items-center gap-3 border border-[#EEF0F5] px-3 py-3 sm:gap-4 sm:px-4">
      <div className="flex shrink-0 gap-1.5">
        {faces.map((f, i) => {
          const active = choosing && i === activeIndex;
          const canPick = choosing && !used[i] && selectable.includes(f) && i !== activeIndex;
          return (
            <button
              key={i}
              type="button"
              onClick={() => canPick && onPickDie(f)}
              disabled={!canPick}
              aria-label={canPick ? `Use the ${f}` : undefined}
              aria-pressed={choosing ? active : undefined}
              className="relative block transition-opacity disabled:cursor-default"
              style={{ opacity: used[i] ? 0.25 : 1 }}
            >
              <Die value={f} color={color} rolling={rolling} />
              <span
                className="absolute -bottom-1.5 left-2 right-2 h-[3px] transition-opacity"
                style={{ background: color, opacity: active ? 1 : 0 }}
              />
            </button>
          );
        })}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[13px] font-semibold leading-snug text-[#10131A]">{message}</p>
        {prompt && (
          <p className="mt-0.5 text-[12px] font-semibold" style={{ color: promptColor }}>
            {prompt}
          </p>
        )}
      </div>
      <button
        onClick={() => canRoll && onRoll()}
        disabled={!canRoll}
        className="shrink-0 bg-[#10131A] px-5 py-3 text-[15px] font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
      >
        Roll
      </button>
    </div>
  );
}

export function WinnerPanel({
  game,
  players,
  children,
}: {
  game: MadnState;
  players: MadnPlayer[];
  children: ReactNode; // action buttons
}) {
  if (game.winner === null) return null;
  const winner = players[game.winner];
  const standings = players
    .map((p, i) => ({ p, own: game.pieces[i] }))
    .sort((a, b) => progress(b.own) - progress(a.own));

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 backdrop-blur-[2px]">
      <div className="gameover-in mx-6 w-full max-w-xs bg-white p-8 text-center shadow-[0_24px_60px_-24px_rgba(16,19,26,0.35)] ring-1 ring-[#EEF0F5]">
        <p className="text-[12px] font-bold uppercase tracking-[0.16em]" style={{ color: winner.color }}>
          Winner
        </p>
        <p className="mt-2 truncate text-[34px] font-extrabold leading-tight tracking-[-0.03em] text-[#10131A]">
          {winner.name}
        </p>
        <p className="mt-1 text-[13px] text-[#8A91A1]">All four pieces home after {game.turn} rolls in total</p>

        <ol className="mt-5 space-y-1.5 text-left">
          {standings.map(({ p, own }, rank) => (
            <li key={p.color} className="flex items-center gap-2 text-[13px]">
              <span className="w-4 tabular-nums text-[#B8BECC]">{rank + 1}</span>
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
              <span className="min-w-0 flex-1 truncate font-semibold text-[#10131A]">{p.name}</span>
              <PiecePips pieces={own} color={p.color} />
            </li>
          ))}
        </ol>

        <div className="mt-6 space-y-2">{children}</div>
      </div>
    </div>
  );
}
