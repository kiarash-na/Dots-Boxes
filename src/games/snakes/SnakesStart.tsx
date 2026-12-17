import { useState } from 'react';
import { BackButton, ModeMenu } from '../../components/GameModes';
import { DEFAULT_RULES, MAX_PLAYERS, MIN_PLAYERS } from './engine';
import type { Rules } from './engine';
import { SEATS } from './players';
import type { SeatSetup } from './players';

const ORDINAL = ['one', 'two', 'three', 'four'];
const PLACEHOLDER = ['e.g. Ada Lovelace', 'e.g. Alan Turing', 'e.g. Grace Hopper', 'e.g. Katherine Johnson'];

const inputClass =
  'w-full border-b-2 border-[#E4E7EE] bg-transparent py-2 text-[18px] font-semibold tracking-[-0.01em] text-[#10131A] outline-none transition-colors placeholder:font-normal placeholder:text-[#B8BECC]';

/** Four colored tokens — the accent next to each mode. */
export function Tokens({ count = 4 }: { count?: number }) {
  return (
    <span className="flex items-center gap-1">
      {SEATS.slice(0, count).map((s) => (
        <span key={s.color} className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
      ))}
    </span>
  );
}

export function Segmented({
  options,
  value,
  onChange,
  label,
}: {
  options: number[];
  value: number;
  onChange: (n: number) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex gap-2">
      {options.map((n) => (
        <button
          key={n}
          role="radio"
          aria-checked={value === n}
          onClick={() => onChange(n)}
          className={`flex-1 border py-2.5 text-[15px] font-bold tabular-nums transition-colors ${
            value === n
              ? 'border-[#10131A] bg-[#10131A] text-white'
              : 'border-[#E4E7EE] text-[#5A6070] hover:border-[#10131A] hover:text-[#10131A]'
          }`}
        >
          {n}
        </button>
      ))}
    </div>
  );
}

function Toggle({
  checked,
  onChange,
  title,
  blurb,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  title: string;
  blurb: string;
}) {
  return (
    <button
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-4 border border-[#E4E7EE] px-4 py-3 text-left transition-colors hover:border-[#10131A]"
    >
      <span className="min-w-0">
        <span className="block text-[14px] font-bold tracking-[-0.01em] text-[#10131A]">{title}</span>
        <span className="block text-[12px] text-[#8A91A1]">{blurb}</span>
      </span>
      <span
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${checked ? 'bg-[#10131A]' : 'bg-[#E4E7EE]'}`}
      >
        <span
          className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${checked ? 'left-[18px]' : 'left-0.5'}`}
        />
      </span>
    </button>
  );
}

const sectionLabel = 'mb-3 text-[12px] font-bold uppercase tracking-[0.12em] text-[#8A91A1]';

export default function SnakesStart({
  onStart,
  onPlayOnline,
}: {
  onStart: (seats: SeatSetup[], rules: Rules) => void;
  onPlayOnline: () => void;
}) {
  const [mode, setMode] = useState<'menu' | 'offline' | 'bot'>('menu');
  const [count, setCount] = useState(2); // offline: players · bot mode: bots
  const [names, setNames] = useState<string[]>(['', '', '', '']);
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);

  const pick = (m: 'offline' | 'bot') => {
    setMode(m);
    setCount(m === 'offline' ? 2 : 1);
  };

  const humans = mode === 'bot' ? 1 : count;
  const ready = names.slice(0, humans).every((n) => n.trim().length > 0);

  const submit = () => {
    if (!ready) return;
    const seats: SeatSetup[] =
      mode === 'bot'
        ? [
            { name: names[0].trim(), bot: false },
            ...Array.from({ length: count }, (_, i) => ({ name: count === 1 ? 'Bot' : `Bot ${i + 1}`, bot: true })),
          ]
        : names.slice(0, count).map((n) => ({ name: n.trim(), bot: false }));
    onStart(seats, rules);
  };

  if (mode === 'menu') {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
        <BackButton to="/" label="All games" />
        <Tokens />
        <h1 className="mt-3 text-[44px] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#10131A]">
          Snakes &amp; Ladders
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#5A6070]">
          Roll the die and race to 100. Ladders lift you up, snakes slide you down — pure luck, all the
          way to the top.
        </p>

        <ModeMenu onPick={(m) => (m === 'online' ? onPlayOnline() : pick(m))} accent={<Tokens />} />

        <p className="mt-8 text-center text-[12px] text-[#8A91A1]">10 × 10 board · 2–4 players · first to 100 wins</p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
      <BackButton onClick={() => setMode('menu')} label="All modes" />
      <h1 className="text-[34px] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#10131A]">
        {mode === 'bot' ? 'Play against a bot' : 'Play offline'}
      </h1>
      <p className="mt-2 text-[15px] leading-relaxed text-[#5A6070]">
        {mode === 'bot'
          ? 'You play Red and roll first. Pick how many bots to race.'
          : 'Pass the device around — everyone rolls on one screen.'}
      </p>

      <div className="mt-9">
        <p className={sectionLabel}>{mode === 'bot' ? 'Bots' : 'Players'}</p>
        <Segmented
          label={mode === 'bot' ? 'Number of bots' : 'Number of players'}
          options={
            mode === 'bot'
              ? [1, 2, 3]
              : Array.from({ length: MAX_PLAYERS - MIN_PLAYERS + 1 }, (_, i) => MIN_PLAYERS + i)
          }
          value={count}
          onChange={setCount}
        />
      </div>

      <div className="mt-8 space-y-4">
        {Array.from({ length: humans }, (_, i) => {
          const seat = SEATS[i];
          return (
            <div key={i}>
              <label
                htmlFor={`snl-${i}`}
                className="mb-1 flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.12em]"
                style={{ color: seat.color }}
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: seat.color }} />
                {mode === 'bot' ? `You — ${seat.name}` : `Player ${ORDINAL[i]} — ${seat.name}`}
              </label>
              <input
                id={`snl-${i}`}
                value={names[i]}
                onChange={(e) => setNames((ns) => ns.map((n, j) => (j === i ? e.target.value : n)))}
                onKeyDown={(e) => e.key === 'Enter' && submit()}
                placeholder={PLACEHOLDER[i]}
                maxLength={24}
                autoFocus={i === 0}
                className={inputClass}
                style={{ caretColor: seat.color }}
              />
            </div>
          );
        })}
        {mode === 'bot' && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[12px] text-[#8A91A1]">
            {SEATS.slice(1, count + 1).map((s, i) => (
              <span key={s.color} className="flex items-center gap-1.5 font-semibold" style={{ color: s.color }}>
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                {count === 1 ? 'Bot' : `Bot ${i + 1}`}
              </span>
            ))}
          </p>
        )}
      </div>

      <div className="mt-8">
        <p className={sectionLabel}>Dice</p>
        <Segmented
          label="Number of dice"
          options={[1, 2]}
          value={rules.dice}
          onChange={(n) => setRules((r) => ({ ...r, dice: n === 1 ? 1 : 2 }))}
        />
      </div>

      <div className="mt-8">
        <p className={sectionLabel}>Rules</p>
        <div className="space-y-2">
          <Toggle
            checked={rules.exactFinish}
            onChange={(v) => setRules((r) => ({ ...r, exactFinish: v }))}
            title="Exact roll to finish"
            blurb="Overshoot 100 and you bounce back"
          />
          <Toggle
            checked={rules.bonusRoll}
            onChange={(v) => setRules((r) => ({ ...r, bonusRoll: v }))}
            title={rules.dice === 2 ? 'Roll doubles, go again' : 'Roll a 6, go again'}
            blurb={rules.dice === 2 ? 'Matching dice earn an extra roll' : 'Sixes earn an extra roll'}
          />
        </div>
      </div>

      <button
        onClick={submit}
        disabled={!ready}
        className="group mt-10 flex w-full items-center justify-between bg-[#10131A] px-6 py-4 text-left text-[16px] font-bold tracking-[-0.01em] text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-30"
      >
        Start game
        <span className="transition-transform group-hover:scale-110">
          <Tokens count={mode === 'bot' ? count + 1 : count} />
        </span>
      </button>
    </div>
  );
}
