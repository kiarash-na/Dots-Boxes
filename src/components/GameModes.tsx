import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ArrowLeft, Bot, Globe, Users } from 'lucide-react';

// The same three ways to play, in the same order, for every game.
export type ModeKey = 'offline' | 'online' | 'bot';

const MODES = [
  { key: 'offline', icon: Users, title: 'Play offline', description: 'With someone next to you' },
  { key: 'online', icon: Globe, title: 'Play online', description: 'With a random player' },
  { key: 'bot', icon: Bot, title: 'Play against a bot', description: 'Test your skills vs AI' },
] as const;

interface ModeMenuProps {
  onPick: (mode: ModeKey) => void;
  /** Modes listed but not playable yet — shown as "Coming soon". */
  unavailable?: ModeKey[];
  /** Small decoration on the right of each playable mode. */
  accent?: ReactNode;
}

export function ModeMenu({ onPick, unavailable = [], accent }: ModeMenuProps) {
  return (
    <div className="mt-10 space-y-3">
      {MODES.map(({ key, icon: Icon, title, description }) => {
        const soon = unavailable.includes(key);
        return (
          <button
            key={key}
            onClick={() => !soon && onPick(key)}
            disabled={soon}
            className="group relative flex w-full items-center gap-4 border border-[#E4E7EE] bg-white px-5 py-4 text-left transition-colors enabled:hover:border-[#10131A] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-[#10131A] text-white">
              <Icon size={20} strokeWidth={2.2} />
            </span>
            <span className="min-w-0">
              <span className="block text-[16px] font-bold tracking-[-0.01em] text-[#10131A]">{title}</span>
              <span className="block text-[13px] text-[#8A91A1]">{description}</span>
            </span>
            {soon ? (
              <span className="ml-auto shrink-0 bg-[#F1F3F8] px-2 py-1 text-[10px] font-bold uppercase tracking-[0.12em] text-[#8A91A1]">
                Coming soon
              </span>
            ) : (
              <span className="ml-auto flex shrink-0 items-center transition-transform group-hover:scale-110">
                {accent}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

const backClass =
  'mb-8 flex w-fit items-center gap-1.5 text-[13px] font-bold text-[#8A91A1] transition-colors hover:text-[#10131A]';

/** "← All games" (a link home) or "← All modes" (back to a game's mode menu). */
export function BackButton({ to, onClick, label }: { to?: string; onClick?: () => void; label: string }) {
  const body = (
    <>
      <ArrowLeft size={15} strokeWidth={2.5} />
      {label}
    </>
  );
  return to ? (
    <Link to={to} className={backClass}>
      {body}
    </Link>
  ) : (
    <button onClick={onClick} className={backClass}>
      {body}
    </button>
  );
}

/** Red + blue dots — the default accent and "Start game" decoration. */
export function TwoDots() {
  return (
    <span className="flex items-center gap-1.5">
      <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#FF1E1E]" />
      <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#004EFF]" />
    </span>
  );
}
