import { useEffect } from 'react';
import { Link } from 'react-router';
import { ArrowRight } from 'lucide-react';
import { BLUE, RED } from '../game/engine';

// The front door: every pen-and-paper and mini board game, in one place.
const GAMES = [
  {
    to: '/dots-and-boxes',
    title: 'Dots & Boxes',
    description: 'Draw lines, close squares, claim them',
    meta: '2 players · bot · online',
    icon: (
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
        <rect x="5" y="5" width="16" height="16" fill={RED.soft} />
        <line x1="5" y1="5" x2="21" y2="5" stroke={RED.color} strokeWidth="2.4" strokeLinecap="round" />
        <line x1="5" y1="5" x2="5" y2="21" stroke={RED.color} strokeWidth="2.4" strokeLinecap="round" />
        <line x1="21" y1="5" x2="21" y2="21" stroke={BLUE.color} strokeWidth="2.4" strokeLinecap="round" />
        <line x1="5" y1="21" x2="21" y2="21" stroke={RED.color} strokeWidth="2.4" strokeLinecap="round" />
        <g fill="#10131A">
          <circle cx="5" cy="5" r="2.3" />
          <circle cx="21" cy="5" r="2.3" />
          <circle cx="5" cy="21" r="2.3" />
          <circle cx="21" cy="21" r="2.3" />
        </g>
      </svg>
    ),
  },
  {
    to: '/tic-tac-toe',
    title: 'Tic-tac-toe',
    description: 'Three in a row on a 3 × 3 grid',
    meta: '2 players · bot',
    icon: (
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
        <g stroke="#3A4050" strokeWidth="1.6" strokeLinecap="round">
          <line x1="9.3" y1="2" x2="9.3" y2="24" />
          <line x1="16.7" y1="2" x2="16.7" y2="24" />
          <line x1="2" y1="9.3" x2="24" y2="9.3" />
          <line x1="2" y1="16.7" x2="24" y2="16.7" />
        </g>
        <g stroke={RED.color} strokeWidth="2.2" strokeLinecap="round">
          <line x1="3.2" y1="3.2" x2="7.4" y2="7.4" />
          <line x1="7.4" y1="3.2" x2="3.2" y2="7.4" />
          <line x1="18.6" y1="18.6" x2="22.8" y2="22.8" />
          <line x1="22.8" y1="18.6" x2="18.6" y2="22.8" />
        </g>
        <circle cx="13" cy="13" r="2.3" fill="none" stroke={BLUE.color} strokeWidth="2.2" />
      </svg>
    ),
  },
  {
    to: '/snakes-and-ladders',
    title: 'Snakes & Ladders',
    description: 'Roll the die, climb up, slide down — first to 100',
    meta: '2–4 players · bots · online',
    icon: (
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
        <g stroke="#3A4050" strokeWidth="1.8" strokeLinecap="round">
          <line x1="4" y1="24" x2="9" y2="2" />
          <line x1="10" y1="24" x2="15" y2="2" />
          <line x1="5.4" y1="18" x2="11.4" y2="18" />
          <line x1="6.8" y1="12" x2="12.8" y2="12" />
          <line x1="8.2" y1="6" x2="14.2" y2="6" />
        </g>
        <path
          d="M21 3 C 25 7, 16 10, 20 14 S 17 21, 21 24"
          fill="none"
          stroke="#13A86B"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <circle cx="21" cy="3.4" r="2.4" fill="#13A86B" />
      </svg>
    ),
  },
  {
    to: '/mensch-aergere-dich-nicht',
    title: 'Mensch ärgere dich nicht',
    description: 'Race four pieces home, knock the others out',
    meta: '2–4 players · bots · 9 colors',
    icon: (
      <svg width="26" height="26" viewBox="0 0 26 26" aria-hidden>
        <path
          d="M9.5 2.5 H16.5 V9.5 H23.5 V16.5 H16.5 V23.5 H9.5 V16.5 H2.5 V9.5 H9.5 Z"
          fill="none"
          stroke="#3A4050"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <circle cx="4.6" cy="4.6" r="2.6" fill="#F2B300" />
        <circle cx="21.4" cy="4.6" r="2.6" fill={BLUE.color} />
        <circle cx="21.4" cy="21.4" r="2.6" fill={RED.color} />
        <circle cx="4.6" cy="21.4" r="2.6" fill="#13A86B" />
        <circle cx="13" cy="13" r="2.4" fill="#10131A" />
      </svg>
    ),
  },
] as const;

export default function GameSelect() {
  useEffect(() => {
    document.title = 'Pen & Paper Games';
  }, []);

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
        {/* Wordmark */}
        <div className="mb-2 flex items-center gap-2">
          <span className="inline-block h-3 w-3 rounded-full bg-[#10131A]" />
          <span className="inline-block h-3 w-3 rounded-full bg-[#10131A]" />
          <span className="ml-1 h-[3px] w-8 rounded-full bg-[#FF1E1E]" />
        </div>
        <h1 className="text-[44px] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#10131A]">
          Pen &amp; paper games
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#5A6070]">
          Classic pen-and-paper and mini board games, all in one place. Pick a game — then play
          with someone next to you, online, or against a bot.
        </p>

        <h2 className="mb-3 mt-10 text-[11px] font-bold uppercase tracking-[0.16em] text-[#8A91A1]">
          Choose a game
        </h2>
        <div className="space-y-3">
          {GAMES.map((g) => (
            <Link
              key={g.to}
              to={g.to}
              className="group flex items-center gap-4 border border-[#E4E7EE] bg-white px-5 py-4 transition-colors hover:border-[#10131A]"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center bg-[#10131A]">
                <span className="flex h-[30px] w-[30px] items-center justify-center bg-white">{g.icon}</span>
              </span>
              <span className="min-w-0">
                <span className="block text-[16px] font-bold tracking-[-0.01em] text-[#10131A]">{g.title}</span>
                <span className="block text-[13px] text-[#8A91A1]">{g.description}</span>
                <span className="mt-1 block text-[10px] font-bold uppercase tracking-[0.12em] text-[#B8BECC]">
                  {g.meta}
                </span>
              </span>
              <ArrowRight
                size={17}
                strokeWidth={2.4}
                className="ml-auto shrink-0 text-[#B8BECC] transition-all group-hover:translate-x-0.5 group-hover:text-[#10131A]"
              />
            </Link>
          ))}
        </div>
      </div>
    </main>
  );
}
