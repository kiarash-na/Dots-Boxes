import { useCallback, useEffect, useState } from 'react';
import ConfirmDialog from '../components/ConfirmDialog';
import MenschBoard from '../games/mensch/MenschBoard';
import MenschStart, { Pawns } from '../games/mensch/MenschStart';
import { DiceBar, PlayersStrip, WinnerPanel } from '../games/mensch/MenschTable';
import { primaryBtn, secondaryBtn } from '../games/snakes/SnakesTable';
import { useRollKey } from '../games/snakes/useLocalSnakes';
import { movesFor, target } from '../games/mensch/engine';
import type { Rules } from '../games/mensch/engine';
import { makePlayers } from '../games/mensch/players';
import type { MadnPlayer, MadnSeat } from '../games/mensch/players';
import { describeMove, diceText, rulesLine } from '../games/mensch/text';
import { useLocalMensch } from '../games/mensch/useLocalMensch';

export default function MenschAergereDichNicht() {
  const [players, setPlayers] = useState<MadnPlayer[] | null>(null);
  const local = useLocalMensch();
  const { game, faces, rolling, busy, animating, shown, flying, canRoll, canMove, activeDie, usable } = local;
  const { pickDie, roll, move, preview, reset } = local;

  useEffect(() => {
    document.title = 'Mensch ärgere dich nicht · Pen & Paper Games';
  }, []);

  const start = useCallback(
    (seats: MadnSeat[], rules: Rules) => {
      setPlayers(makePlayers(seats));
      reset(
        seats.map((s) => s.bot),
        rules
      );
    },
    [reset]
  );

  const quit = useCallback(() => setPlayers(null), []);

  useRollKey(!!players && canRoll, roll);

  if (!players) {
    return (
      <main className="min-h-screen bg-white">
        <MenschStart onStart={start} />
      </main>
    );
  }

  const current = players[game.current];
  const roller = game.roller !== null ? players[game.roller] : null;
  const last = game.last;
  const lastLine = last ? describeMove(last, players) : null;
  const wasted = game.wasted.length
    ? ` — the ${game.wasted.join(' and ')} couldn’t be used`
    : '';

  // Which dice faces are spent this roll (only while the roll is being played).
  const used = faces.map(() => false);
  if (game.phase === 'move' && !rolling) {
    const left = [...game.left];
    faces.forEach((f, i) => {
      const at = left.indexOf(f);
      if (at >= 0) left.splice(at, 1);
      else used[i] = true;
    });
  }

  let message: string;
  let prompt: string | null = null;
  if (rolling) {
    message = `${current.name} is rolling…`;
  } else if (animating && lastLine) {
    message = lastLine;
  } else if (game.phase === 'move') {
    message = game.used && lastLine ? lastLine : `${current.name} rolled ${diceText(game.dice)}`;
    if (current.bot) prompt = `${current.name} is thinking…`;
    else if (activeDie !== null) {
      prompt =
        usable.length > 1 && new Set(usable).size > 1
          ? `Move a piece ${activeDie} — or tap the other die`
          : `Move a piece ${activeDie}`;
    }
  } else {
    if (!roller) message = 'Everyone starts in their yard. Roll a 6 to come out.';
    else if (game.outcome === 'retry')
      message = `${roller.name} rolled ${diceText(game.dice)} — no 6. Try ${game.tries + 1} of 3`;
    else if (game.outcome === 'stuck') message = `${roller.name} rolled ${diceText(game.dice)} — no move possible`;
    else if (game.outcome === 'again')
      message = `${lastLine ?? ''}${wasted}. ${game.rules.dice === 2 ? 'Doubles' : 'A 6'} — roll again!`;
    else message = `${lastLine ?? ''}${wasted}`;

    if (!game.over) {
      prompt = current.bot
        ? `${current.name} rolls next…`
        : game.outcome === 'retry' || game.outcome === 'again'
          ? `${current.name}, roll again`
          : `${current.name}, your roll`;
    }
  }

  const movable = canMove
    ? [...new Set(game.left.flatMap((d) => movesFor(game, d)))]
    : [];
  const targetOf = (piece: number) => {
    const p = preview(piece);
    return p ? target(game, game.current, piece, p.die) : null;
  };

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto flex min-h-screen w-full max-w-[640px] flex-col px-5 py-6 sm:py-10">
        <header className="mb-5 flex items-center justify-between gap-3">
          <h1 className="truncate text-[17px] font-extrabold tracking-[-0.03em] text-[#10131A]">
            Mensch ärgere dich nicht
          </h1>
          <Pawns colors={players.map((p) => p.color)} />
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
              description="This game ends and you'll return to the Mensch ärgere dich nicht start screen."
              actionLabel="Yes, start over"
              onConfirm={quit}
            />
          }
        />

        <div className="mt-5">
          <DiceBar
            faces={faces}
            used={used}
            color={(rolling || game.phase === 'move' ? current.color : roller?.color) ?? '#10131A'}
            rolling={rolling}
            message={message}
            prompt={prompt}
            promptColor={current.color}
            selectable={canMove ? usable : []}
            activeDie={activeDie}
            onPickDie={pickDie}
            canRoll={canRoll}
            onRoll={roll}
          />
        </div>

        <div className="relative mt-5">
          <MenschBoard
            seats={game.seats}
            players={players}
            pieces={shown}
            current={game.over ? null : game.current}
            movable={movable}
            targetOf={targetOf}
            onPiece={move}
            flying={flying}
          />
          {game.over && !busy && (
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
          Space or Enter rolls · click a ringed piece to move it · {rulesLine(game.rules)}
        </footer>
      </div>
    </main>
  );
}
