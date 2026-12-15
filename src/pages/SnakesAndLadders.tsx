import { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog';
import SnakesBoard from '../games/snakes/SnakesBoard';
import SnakesStart, { Tokens } from '../games/snakes/SnakesStart';
import { DiceBar, PlayersStrip, WinnerPanel, primaryBtn, secondaryBtn } from '../games/snakes/SnakesTable';
import { describeMove, rulesLine } from '../games/snakes/text';
import { DEFAULT_RULES, applyRoll, newGame, rollDice } from '../games/snakes/engine';
import type { Rules, SnlState } from '../games/snakes/engine';
import { makePlayers } from '../games/snakes/players';
import type { SeatSetup, SnlPlayer } from '../games/snakes/players';
import { useSnakesAnimation } from '../games/snakes/useSnakesAnimation';

const ROLL_MS = 480; // dice shake before the result shows

export default function SnakesAndLadders() {
  const [players, setPlayers] = useState<SnlPlayer[] | null>(null);
  const [rules, setRules] = useState<Rules>(DEFAULT_RULES);
  const [game, setGame] = useState<SnlState>(() => newGame(2));
  const [faces, setFaces] = useState<number[]>([0, 0]);
  const [rolling, setRolling] = useState(false);
  const { shown, animating, sliding } = useSnakesAnimation(game);

  useEffect(() => {
    document.title = 'Snakes & Ladders · Pen & Paper Games';
  }, []);

  const reset = useCallback((count: number, r: Rules) => {
    setGame(newGame(count, r));
    setFaces(Array(r.dice).fill(0));
    setRolling(false);
  }, []);

  const start = useCallback(
    (seats: SeatSetup[], r: Rules) => {
      setPlayers(makePlayers(seats));
      setRules(r);
      reset(seats.length, r);
    },
    [reset]
  );

  const quit = useCallback(() => {
    setPlayers(null);
    reset(2, DEFAULT_RULES);
  }, [reset]);

  const busy = rolling || animating;
  const currentPlayer = players?.[game.current];
  const botTurn = !!currentPlayer?.bot && !game.over;
  const canRoll = !!players && !busy && !game.over && !botTurn;

  // Shake the dice, then apply the roll.
  useEffect(() => {
    if (!rolling) return;
    const n = rules.dice;
    const shake = setInterval(() => setFaces(rollDice(n)), 70);
    const done = setTimeout(() => {
      clearInterval(shake);
      const dice = rollDice(n);
      setFaces(dice);
      setRolling(false);
      setGame((g) => applyRoll(g, dice));
    }, ROLL_MS);
    return () => {
      clearInterval(shake);
      clearTimeout(done);
    };
  }, [rolling, rules.dice]);

  // Bots roll on their own after a short pause.
  useEffect(() => {
    if (!botTurn || busy) return;
    const t = setTimeout(() => setRolling(true), 650);
    return () => clearTimeout(t);
  }, [botTurn, busy]);

  // Space or Enter rolls for a human player.
  useEffect(() => {
    if (!canRoll) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== ' ' && e.key !== 'Enter') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'BUTTON' || el.isContentEditable)) return;
      e.preventDefault();
      setRolling(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [canRoll]);

  if (!players) {
    return (
      <main className="min-h-screen bg-white">
        <SnakesStart onStart={start} />
      </main>
    );
  }

  const last = game.last;
  const mover = last ? players[last.player] : null;

  const message = rolling
    ? `${currentPlayer?.name} is rolling…`
    : last && mover
      ? animating
        ? `${mover.name} rolled ${last.roll}`
        : describeMove(last, mover.name)
      : 'Everyone starts off the board.';

  const prompt =
    !game.over && !busy && currentPlayer
      ? currentPlayer.bot
        ? `${currentPlayer.name} rolls next…`
        : last?.again && last.player === game.current
          ? `${currentPlayer.name}, roll again`
          : `${currentPlayer.name}, your roll`
      : null;

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto flex min-h-screen w-full max-w-[640px] flex-col px-5 py-6 sm:py-10">
        <header className="mb-5 flex items-center justify-between">
          <h1 className="text-[17px] font-extrabold tracking-[-0.03em] text-[#10131A]">Snakes &amp; Ladders</h1>
          <Tokens count={players.length} />
        </header>

        <PlayersStrip
          game={game}
          players={players}
          shown={shown}
          aside={
            <ConfirmDialog
              trigger={
                <button className="shrink-0 border border-[#E4E7EE] px-3 py-1.5 text-[12px] font-semibold text-[#5A6070] transition-colors hover:border-[#10131A] hover:text-[#10131A]">
                  New game
                </button>
              }
              title="Start over?"
              description="This game ends and you'll return to the Snakes & Ladders start screen."
              actionLabel="Yes, start over"
              onConfirm={quit}
            />
          }
        />

        <div className="mt-5">
          <DiceBar
            faces={faces}
            color={(rolling ? currentPlayer?.color : mover?.color) ?? '#10131A'}
            rolling={rolling}
            message={message}
            prompt={prompt}
            promptColor={currentPlayer?.color}
            canRoll={canRoll}
            onRoll={() => setRolling(true)}
          />
        </div>

        <div className="relative mt-5">
          <SnakesBoard positions={shown} players={players} current={game.over ? null : game.current} sliding={sliding} />
          {game.over && !animating && (
            <WinnerPanel game={game} players={players}>
              <button onClick={() => reset(players.length, rules)} autoFocus className={primaryBtn}>
                Play again
              </button>
              <button onClick={quit} className={secondaryBtn}>
                New players
              </button>
            </WinnerPanel>
          )}
        </div>

        <footer className="pt-4 text-center text-[11px] text-[#B8BECC]">
          Space or Enter rolls · {rulesLine(rules)}
        </footer>
      </div>
    </main>
  );
}
