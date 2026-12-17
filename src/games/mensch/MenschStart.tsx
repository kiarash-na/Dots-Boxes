import { useState } from 'react';
import { BackButton, ModeMenu } from '../../components/GameModes';
import { Segmented } from '../snakes/SnakesStart';
import { DEFAULT_RULES, MAX_PLAYERS, MIN_PLAYERS } from './engine';
import type { Rules } from './engine';
import { COLORS, DEFAULT_COLORS } from './players';
import type { MadnSeat } from './players';

const ORDINAL = ['one', 'two', 'three', 'four'];
const PLACEHOLDER = ['e.g. Ada Lovelace', 'e.g. Alan Turing', 'e.g. Grace Hopper', 'e.g. Katherine Johnson'];

const inputClass =
  'w-full border-b-2 border-[#E4E7EE] bg-transparent py-2 text-[18px] font-semibold tracking-[-0.01em] text-[#10131A] outline-none transition-colors placeholder:font-normal placeholder:text-[#B8BECC]';
const sectionLabel = 'mb-3 text-[12px] font-bold uppercase tracking-[0.12em] text-[#8A91A1]';

/** Little pawns seen from above — the accent next to each mode. */
export function Pawns({ colors = DEFAULT_COLORS.map((i) => COLORS[i].color) }: { colors?: string[] }) {
  return (
    <span className="flex items-center gap-1">
      {colors.map((c, i) => (
        <span
          key={i}
          className="inline-block h-3 w-3 rounded-full"
          style={{ background: c, boxShadow: 'inset 0 0 0 2.5px rgba(255,255,255,0.45)' }}
        />
      ))}
    </span>
  );
}

function ColorPicker({
  value,
  taken,
  onPick,
  label,
}: {
  value: number;
  taken: number[]; // colors other players already have
  onPick: (color: number) => void;
  label: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="mt-3 flex flex-wrap gap-2.5">
      {COLORS.map((c, i) => {
        const selected = value === i;
        const blocked = taken.includes(i);
        return (
          <button
            key={c.name}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={blocked ? `${c.name} (taken)` : c.name}
            title={blocked ? `${c.name} — taken` : c.name}
            disabled={blocked}
            onClick={() => onPick(i)}
            className="h-7 w-7 rounded-full transition-transform enabled:hover:scale-110 disabled:cursor-not-allowed"
            style={{
              // A taken color is struck through.
              background: blocked
                ? `linear-gradient(135deg, transparent 44%, #FFFFFF 44%, #FFFFFF 56%, transparent 56%), ${c.color}`
                : c.color,
              opacity: blocked ? 0.3 : 1,
              boxShadow: selected ? `0 0 0 2.5px #FFFFFF, 0 0 0 4.5px ${c.color}` : undefined,
            }}
          />
        );
      })}
    </div>
  );
}

export default function MenschStart({ onStart }: { onStart: (seats: MadnSeat[], rules: Rules) => void }) {
  const [mode, setMode] = useState<'menu' | 'offline' | 'bot'>('menu');
  const [count, setCount] = useState(2); // offline: players · bot mode: bots
  const [names, setNames] = useState<string[]>(['', '', '', '']);
  const [colors, setColors] = useState<number[]>(DEFAULT_COLORS);
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);

  const pick = (m: 'offline' | 'bot') => {
    setMode(m);
    setCount(m === 'offline' ? 2 : 1);
  };

  const seats = mode === 'bot' ? count + 1 : count;
  const humans = mode === 'bot' ? 1 : count;
  const ready = names.slice(0, humans).every((n) => n.trim().length > 0);
  const botName = (i: number) => (count === 1 ? 'Bot' : `Bot ${i}`);

  // Every seat always holds a different color: taking one from a seat not in play swaps them.
  const pickColor = (seat: number, color: number) =>
    setColors((cs) => {
      const next = [...cs];
      const other = cs.indexOf(color);
      if (other >= 0) next[other] = cs[seat];
      next[seat] = color;
      return next;
    });
  const takenBy = (seat: number) => colors.slice(0, seats).filter((_, i) => i !== seat);

  const submit = () => {
    if (!ready) return;
    const list: MadnSeat[] = Array.from({ length: seats }, (_, i) =>
      i < humans
        ? { name: names[i].trim(), bot: false, color: colors[i] }
        : { name: botName(i), bot: true, color: colors[i] }
    );
    onStart(list, rules);
  };

  if (mode === 'menu') {
    return (
      <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
        <BackButton to="/" label="All games" />
        <Pawns />
        <h1 className="mt-3 text-[44px] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#10131A]">
          Mensch ärgere dich nicht
        </h1>
        <p className="mt-3 text-[15px] leading-relaxed text-[#5A6070]">
          Race your four pieces around the board and into your goal. Roll a 6 to come out, knock others back
          home — and try not to get annoyed.
        </p>

        <ModeMenu
          onPick={(m) => m !== 'online' && pick(m)}
          unavailable={['online']}
          accent={<Pawns />}
        />

        <p className="mt-8 text-center text-[12px] text-[#8A91A1]">
          2–4 players · 9 colors · first with all four pieces home wins
        </p>
      </div>
    );
  }

  const seatLabel = (i: number) => {
    const color = COLORS[colors[i]].name;
    if (mode === 'bot') return i === 0 ? `You — ${color}` : `${botName(i)} — ${color}`;
    return `Player ${ORDINAL[i]} — ${color}`;
  };

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-6 py-12">
      <BackButton onClick={() => setMode('menu')} label="All modes" />
      <h1 className="text-[34px] font-extrabold leading-[1.05] tracking-[-0.04em] text-[#10131A]">
        {mode === 'bot' ? 'Play against bots' : 'Play offline'}
      </h1>
      <p className="mt-2 text-[15px] leading-relaxed text-[#5A6070]">
        {mode === 'bot'
          ? 'You roll first. Pick how many bots to play and everyone’s color.'
          : 'Pass the device around — everyone plays on one screen. Pick your colors.'}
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

      <div className="mt-8 space-y-6">
        {Array.from({ length: seats }, (_, i) => {
          const c = COLORS[colors[i]];
          const human = i < humans;
          return (
            <div key={i}>
              <label
                htmlFor={human ? `madn-${i}` : undefined}
                className="mb-1 flex items-center gap-2 text-[12px] font-bold uppercase tracking-[0.12em]"
                style={{ color: c.color }}
              >
                <span className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: c.color }} />
                {seatLabel(i)}
              </label>
              {human && (
                <input
                  id={`madn-${i}`}
                  value={names[i]}
                  onChange={(e) => setNames((ns) => ns.map((n, j) => (j === i ? e.target.value : n)))}
                  onKeyDown={(e) => e.key === 'Enter' && submit()}
                  placeholder={PLACEHOLDER[i]}
                  maxLength={24}
                  autoFocus={i === 0}
                  className={inputClass}
                  style={{ caretColor: c.color }}
                />
              )}
              <ColorPicker
                value={colors[i]}
                taken={takenBy(i)}
                onPick={(color) => pickColor(i, color)}
                label={`Color for ${human ? (mode === 'bot' ? 'you' : `player ${ORDINAL[i]}`) : botName(i)}`}
              />
            </div>
          );
        })}
      </div>

      <div className="mt-8">
        <p className={sectionLabel}>Dice</p>
        <Segmented
          label="Number of dice"
          options={[1, 2]}
          value={rules.dice}
          onChange={(n) => setRules({ dice: n === 1 ? 1 : 2 })}
        />
        <p className="mt-3 text-[12px] leading-relaxed text-[#8A91A1]">
          {rules.dice === 2
            ? 'Each die is its own move — one piece twice, or two pieces once. A 6 on either die brings a piece out; doubles roll again.'
            : 'Classic rules: a 6 brings a piece out and rolls again.'}{' '}
          Land on someone to send them home. Nothing on the board? Three tries for a 6.
        </p>
      </div>

      <button
        onClick={submit}
        disabled={!ready}
        className="group mt-10 flex w-full items-center justify-between bg-[#10131A] px-6 py-4 text-left text-[16px] font-bold tracking-[-0.01em] text-white transition-opacity disabled:cursor-not-allowed disabled:opacity-30"
      >
        Start game
        <span className="transition-transform group-hover:scale-110">
          <Pawns colors={colors.slice(0, seats).map((i) => COLORS[i].color)} />
        </span>
      </button>
    </div>
  );
}
