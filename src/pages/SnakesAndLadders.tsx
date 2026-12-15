import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import ConfirmDialog from '../components/ConfirmDialog';
import SnakesBoard from '../games/snakes/SnakesBoard';
import SnakesStart, { Tokens } from '../games/snakes/SnakesStart';
import { DiceBar, PlayersStrip, WinnerPanel, primaryBtn, secondaryBtn } from '../games/snakes/SnakesTable';
import { describeMove, rulesLine } from '../games/snakes/text';
import type { Rules } from '../games/snakes/engine';
import { makePlayers } from '../games/snakes/players';
import type { SeatSetup, SnlPlayer } from '../games/snakes/players';
import { useLocalSnakes, useRollKey } from '../games/snakes/useLocalSnakes';

export default function SnakesAndLadders() {
  const navigate = useNavigate();
  const [players, setPlayers] = useState<SnlPlayer[] | null>(null);
  const local = useLocalSnakes();
  const { game, faces, rolling, busy, animating, shown, sliding, canRoll, roll, reset } = local;

  useEffect(() => {
    document.title = 'Snakes & Ladders · Pen & Paper Games';
  }, []);

  const start = useCallback(
    (seats: SeatSetup[], r: Rules) => {
      setPlayers(makePlayers(seats));
      reset(
        seats.map((s) => s.bot),
        r
      );
    },
    [reset]
  );

  const quit = useCallback(() => setPlayers(null), []);

  useRollKey(!!players && canRoll, roll);

  if (!players) {
    return (
      <main className="min-h-screen bg-white">
        <SnakesStart onStart={start} onPlayOnline={() => navigate('/snakes-and-ladders/online')} />
      </main>
    );
  }

  const currentPlayer = players[game.current];
  const last = game.last;
  const mover = last ? players[last.player] : null;

  const message = rolling
    ? `${currentPlayer.name} is rolling…`
    : last && mover
      ? animating
        ? `${mover.name} rolled ${last.roll}`
        : describeMove(last, mover.name)
      : 'Everyone starts off the board.';

  const prompt =
    !game.over && !busy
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
            color={(rolling ? currentPlayer.color : mover?.color) ?? '#10131A'}
            rolling={rolling}
            message={message}
            prompt={prompt}
            promptColor={currentPlayer.color}
            canRoll={canRoll}
            onRoll={roll}
          />
        </div>

        <div className="relative mt-5">
          <SnakesBoard positions={shown} players={players} current={game.over ? null : game.current} sliding={sliding} />
          {game.over && !animating && (
            <WinnerPanel game={game} players={players}>
              <button
                onClick={() =>
                  reset(
                    players.map((p) => p.bot),
                    game.rules
                  )
                }
                autoFocus
                className={primaryBtn}
              >
                Play again
              </button>
              <button onClick={quit} className={secondaryBtn}>
                New players
              </button>
            </WinnerPanel>
          )}
        </div>

        <footer className="pt-4 text-center text-[11px] text-[#B8BECC]">
          Space or Enter rolls · {rulesLine(game.rules)}
        </footer>
      </div>
    </main>
  );
}
