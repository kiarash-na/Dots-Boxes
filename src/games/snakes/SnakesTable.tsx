import type { ReactNode } from 'react';
import Die from './Die';
import { LAST } from './engine';
import type { SnlState } from './engine';
import type { Player } from '../../game/engine';

// Pieces of the Snakes & Ladders game screen, shared by local and online play.

export function PlayersStrip({
  game,
  players,
  shown,
  aside,
  labels,
}: {
  game: SnlState;
  players: Player[];
  shown: number[];
  aside?: ReactNode; // e.g. the "New game" button
  labels?: Array<ReactNode | null>; // small line under a player, e.g. "you"
}) {
  return (
    <div className="flex items-start gap-3">
      <div
        className="grid min-w-0 flex-1 gap-3"
        style={{ gridTemplateColumns: `repeat(${players.length}, minmax(0, 1fr))` }}
      >
        {players.map((p, i) => {
          const active = !game.over && game.current === i;
          const pos = shown[i];
          return (
            <div key={p.color} className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: p.color }} />
                <span className="truncate text-[11px] font-bold uppercase tracking-[0.1em]" style={{ color: p.color }}>
                  {p.name}
                </span>
              </div>
              <div
                className="mt-1 text-[30px] font-extrabold leading-none tracking-[-0.04em] text-[#10131A] transition-opacity sm:text-[36px]"
                style={{ fontVariantNumeric: 'tabular-nums', opacity: active || game.over ? 1 : 0.3 }}
              >
                {pos === 0 ? <span className="text-[15px] font-bold tracking-normal text-[#8A91A1]">Start</span> : pos}
              </div>
              <div className="mt-2 h-[3px] w-full" style={{ background: active ? p.color : '#EEF0F5' }} />
              {labels?.[i] && <p className="mt-1 text-[11px] text-[#8A91A1]">{labels[i]}</p>}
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
  color,
  rolling,
  message,
  prompt,
  promptColor,
  canRoll,
  onRoll,
}: {
  faces: number[];
  color: string;
  rolling: boolean;
  message: ReactNode;
  prompt?: ReactNode;
  promptColor?: string;
  canRoll: boolean;
  onRoll: () => void;
}) {
  return (
    <div className="flex items-center gap-3 border border-[#EEF0F5] px-3 py-3 sm:gap-4 sm:px-4">
      <div className="flex shrink-0 gap-1.5">
        {faces.map((f, i) => (
          <Die key={i} value={f} color={color} rolling={rolling} />
        ))}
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
  game: SnlState;
  players: Player[];
  children: ReactNode; // action buttons
}) {
  if (game.winner === null) return null;
  const winner = players[game.winner];
  const standings = players.map((p, i) => ({ p, pos: game.positions[i] })).sort((a, b) => b.pos - a.pos);

  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/85 backdrop-blur-[2px]">
      <div className="gameover-in mx-6 w-full max-w-xs bg-white p-8 text-center shadow-[0_24px_60px_-24px_rgba(16,19,26,0.35)] ring-1 ring-[#EEF0F5]">
        <p className="text-[12px] font-bold uppercase tracking-[0.16em]" style={{ color: winner.color }}>
          Winner
        </p>
        <p className="mt-2 truncate text-[34px] font-extrabold leading-tight tracking-[-0.03em] text-[#10131A]">
          {winner.name}
        </p>
        <p className="mt-1 text-[13px] text-[#8A91A1]">
          Reached {LAST} after {game.turn} rolls in total
        </p>

        <ol className="mt-5 space-y-1 text-left">
          {standings.map(({ p, pos }, rank) => (
            <li key={p.color} className="flex items-center gap-2 text-[13px]">
              <span className="w-4 tabular-nums text-[#B8BECC]">{rank + 1}</span>
              <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: p.color }} />
              <span className="min-w-0 flex-1 truncate font-semibold text-[#10131A]">{p.name}</span>
              <span className="tabular-nums text-[#5A6070]">{pos === 0 ? 'Start' : pos}</span>
            </li>
          ))}
        </ol>

        <div className="mt-6 space-y-2">{children}</div>
      </div>
    </div>
  );
}

export const primaryBtn =
  'w-full bg-[#10131A] px-6 py-3 text-[15px] font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50';
export const secondaryBtn =
  'w-full px-6 py-3 text-[13px] font-semibold text-[#5A6070] transition-colors hover:text-[#10131A]';
