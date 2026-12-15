import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import ConfirmDialog from '../components/ConfirmDialog';
import InitialPicker from '../components/online/InitialPicker';
import LobbyPanel from '../components/online/LobbyPanel';
import MatchOffer from '../components/online/MatchOffer';
import OpponentAway from '../components/online/OpponentAway';
import OpponentGone from '../components/online/OpponentGone';
import type { GoneReason } from '../components/online/OpponentGone';
import PlayerTag from '../components/online/PlayerTag';
import TurnTimer from '../components/online/TurnTimer';
import type { PlayerId } from '../game/engine';
import SnakesBoard from '../games/snakes/SnakesBoard';
import { Tokens } from '../games/snakes/SnakesStart';
import { DiceBar, PlayersStrip, WinnerPanel, primaryBtn, secondaryBtn } from '../games/snakes/SnakesTable';
import { rollDice } from '../games/snakes/engine';
import type { SnlState } from '../games/snakes/engine';
import { SEATS } from '../games/snakes/players';
import type { SnlPlayer } from '../games/snakes/players';
import { describeMove, rulesLine } from '../games/snakes/text';
import { useLocalSnakes, useRollKey } from '../games/snakes/useLocalSnakes';
import { useSnakesAnimation } from '../games/snakes/useSnakesAnimation';
import { OnlineClient } from '../net/client';
import type { ConnectionStatus } from '../net/client';
import { ROOMS, SNL_ONLINE_RULES, SNL_TURN_MS, playerLabel } from '../shared/protocol';
import type { LobbyPlayer, OfferKind, PublicPlayer } from '../shared/protocol';
import { parseSnlState } from '../shared/snlState';

type RematchState = 'none' | 'sent' | 'received';

interface EndedMatch {
  state: SnlState;
  side: PlayerId;
  opponent: PublicPlayer;
  reason: GoneReason;
}

const SHAKE_MS = 450;
const INITIAL_KEY = 'dots-boxes:online-initial'; // shared with Dots & Boxes online
const deadlineIn = (ms: number | null) => (ms === null ? null : Date.now() + ms);

function savedInitial(): string | null {
  try {
    const v = localStorage.getItem(INITIAL_KEY);
    return v && /^[A-Z]$/.test(v) ? v : null;
  } catch {
    return null;
  }
}

function seatPlayers(selfSide: PlayerId, mine: PublicPlayer | null, theirs: PublicPlayer | 'bot'): SnlPlayer[] {
  const self = { name: mine ? playerLabel(mine) : 'You', initials: mine?.initial ?? 'Y', tag: mine?.tag, bot: false };
  const other =
    theirs === 'bot'
      ? { name: 'Bot', initials: 'B', tag: undefined, bot: true }
      : { name: playerLabel(theirs), initials: theirs.initial, tag: theirs.tag, bot: false };
  return [0, 1].map((i) => ({ ...SEATS[i], ...(i === selfSide ? self : other) }));
}

export default function SnakesOnline() {
  const navigate = useNavigate();

  const [connStatus, setConnStatus] = useState<ConnectionStatus>('connecting');
  const [initial, setInitial] = useState<string | null>(savedInitial);
  const [me, setMe] = useState<({ id: string } & PublicPlayer) | null>(null);
  const [queued, setQueued] = useState(false);
  const [lobby, setLobby] = useState<LobbyPlayer[]>([]);
  const [queueInfo, setQueueInfo] = useState<{ position: number | null; size: number }>({ position: null, size: 0 });
  const [offer, setOffer] = useState<{
    opponent: PublicPlayer;
    expiresInMs: number;
    kind: OfferKind;
    fromMe: boolean;
  } | null>(null);
  const [offerPending, setOfferPending] = useState(false);
  const [match, setMatch] = useState<{ side: PlayerId; opponent: PublicPlayer } | null>(null);
  const [net, setNet] = useState<SnlState | null>(null); // latest state from the server
  const [shownState, setShownState] = useState<SnlState | null>(null); // lags `net` by the dice shake
  const [faces, setFaces] = useState<number[]>([0, 0]);
  const [shaking, setShaking] = useState(false);
  const [rollSent, setRollSent] = useState(false);
  const [rematch, setRematch] = useState<RematchState>('none');
  const [turnDeadline, setTurnDeadline] = useState<number | null>(null);
  const [opponentAway, setOpponentAway] = useState<number | null>(null);
  const [ended, setEnded] = useState<EndedMatch | null>(null);
  const [robot, setRobot] = useState(false);
  // The realtime server predates Snakes & Ladders (it answered with a Dots &
  // Boxes match): online play here waits for the server to be updated.
  const [serverOutdated, setServerOutdated] = useState(false);

  // A local game: against the bot while queued, or the robot taking over.
  const local = useLocalSnakes([false, true], SNL_ONLINE_RULES);
  const view = shownState ?? net; // what the match board shows right now
  const anim = useSnakesAnimation(view ?? local.game);

  useEffect(() => {
    document.title = 'Snakes & Ladders · Online · Pen & Paper Games';
  }, []);

  const clientRef = useRef<OnlineClient | null>(null);
  const netRef = useRef<SnlState | null>(null);
  const shownRef = useRef<SnlState | null>(null);
  const matchRef = useRef<{ side: PlayerId; opponent: PublicPlayer } | null>(null);
  const offerRef = useRef<typeof offer>(null);
  const offlineRef = useRef(false);
  const queuedRef = useRef(false);
  const resumingRef = useRef(false);
  const localRef = useRef(local);
  useEffect(() => {
    netRef.current = net;
    shownRef.current = shownState;
    matchRef.current = match;
    offerRef.current = offer;
    offlineRef.current = ended !== null || robot;
    queuedRef.current = queued;
    localRef.current = local;
  }, [net, shownState, match, offer, ended, robot, queued, local]);

  const clearMatch = useCallback(() => {
    setMatch(null);
    setNet(null);
    setShownState(null);
    setRollSent(false);
    setRematch('none');
    setTurnDeadline(null);
    setOpponentAway(null);
  }, []);

  const startBotWhileWaiting = useCallback(() => {
    localRef.current.reset([false, true], SNL_ONLINE_RULES);
  }, []);

  // Reveal server states: a single new roll shakes the dice first; anything
  // else (match start, resync, skipped states) is shown straight away.
  useEffect(() => {
    if (!net) return;
    const prev = shownRef.current;
    const oneRoll = prev !== null && net.last !== null && net.turn === prev.turn + 1;
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (oneRoll) {
      timers.push(setTimeout(() => setShaking(true), 0));
      timers.push(
        setTimeout(() => {
          setShaking(false);
          setRollSent(false);
          setFaces(net.last!.dice);
          setShownState(net);
        }, SHAKE_MS)
      );
    } else {
      timers.push(
        setTimeout(() => {
          setShaking(false);
          setRollSent(false);
          setFaces(net.last ? net.last.dice : Array(net.rules.dice).fill(0));
          setShownState(net);
        }, 0)
      );
    }
    return () => timers.forEach(clearTimeout);
  }, [net]);

  // Dice tumble while waiting for / revealing a roll.
  const tumbling = shaking || rollSent;
  useEffect(() => {
    if (!tumbling) return;
    const n = netRef.current?.rules.dice ?? 2;
    const iv = setInterval(() => setFaces(rollDice(n)), 70);
    return () => clearInterval(iv);
  }, [tumbling]);

  // ── connection lifecycle ─────────────────────────────────────────────────
  useEffect(() => {
    if (!initial) return;
    const client = new OnlineClient(initial, ROOMS.snakes);
    clientRef.current = client;
    const offStatus = client.onStatus(setConnStatus);
    let welcomed = false;

    const offMessage = client.onMessage((msg) => {
      switch (msg.t) {
        case 'welcome': {
          setMe({ id: msg.id, ...msg.me });
          const first = !welcomed;
          welcomed = true;
          if (msg.resumed) {
            resumingRef.current = true;
            if (netRef.current) toast.success('Reconnected — your game continues.');
            break;
          }
          setOffer(null);
          setOfferPending(false);
          const g = netRef.current;
          const m = matchRef.current;
          clearMatch();
          if (g && m) {
            setQueued(false);
            setEnded({ state: g, side: m.side, opponent: m.opponent, reason: 'connection_lost' });
            break;
          }
          if (offlineRef.current) break;
          if (first) {
            startBotWhileWaiting();
            setQueued(true);
            client.enqueue();
          } else if (queuedRef.current) {
            client.enqueue();
          }
          break;
        }
        case 'lobby':
          setLobby(msg.players);
          break;
        case 'queue':
          setQueueInfo({ position: msg.position, size: msg.size });
          break;
        case 'offer':
          setOffer({ opponent: msg.opponent, expiresInMs: msg.expiresInMs, kind: msg.kind, fromMe: msg.fromMe });
          setOfferPending(msg.fromMe);
          break;
        case 'offer_pending':
          setOfferPending(true);
          break;
        case 'offer_cancelled': {
          const o = offerRef.current;
          setOffer(null);
          setOfferPending(false);
          if (o?.kind === 'challenge') {
            const who = playerLabel(o.opponent);
            toast(
              o.fromMe
                ? msg.reason === 'declined'
                  ? `${who} declined your challenge.`
                  : `${who} didn't answer your challenge.`
                : msg.reason === 'declined'
                  ? `${who} withdrew the challenge.`
                  : 'Challenge expired.'
            );
            break;
          }
          toast(
            msg.reason === 'declined'
              ? 'Opponent passed — you keep your spot at the front of the line.'
              : 'Offer expired — you keep your spot at the front of the line.'
          );
          break;
        }
        case 'challenge_failed':
          toast.error(
            msg.reason === 'rate_limited'
              ? 'Too many match requests — wait a minute before sending more.'
              : msg.reason === 'cooldown'
                ? 'You just asked this player — give them a moment before asking again.'
                : msg.reason === 'busy'
                  ? 'That player is busy right now.'
                  : 'That player is no longer online.'
          );
          break;
        case 'snl_start': {
          try {
            const state = parseSnlState(msg.state);
            setOffer(null);
            setOfferPending(false);
            setQueued(false);
            setEnded(null);
            setRobot(false);
            setRematch('none');
            setOpponentAway(null);
            setRollSent(false);
            setMatch({ side: msg.side, opponent: msg.opponent });
            shownRef.current = null; // show this state as is, no dice shake
            setShownState(null);
            setNet(state);
            setTurnDeadline(deadlineIn(msg.turnMs));
            if (!resumingRef.current) toast.success(`Matched with ${playerLabel(msg.opponent)} — game on!`);
            resumingRef.current = false;
          } catch {
            client.requestSync();
          }
          break;
        }
        case 'snl_state': {
          try {
            const state = parseSnlState(msg.state);
            const prev = netRef.current;
            setTurnDeadline(deadlineIn(msg.turnMs));
            if (msg.auto && prev && state.last) {
              toast(
                state.last.player === matchRef.current?.side
                  ? "Time's up — the dice were rolled for you."
                  : 'Opponent ran out of time — their dice were rolled for them.'
              );
            }
            if (!prev || state.turn !== prev.turn) setNet(state);
          } catch {
            // ignore a malformed state; the next one replaces it
          }
          break;
        }
        case 'opponent_away':
          setOpponentAway(Date.now() + msg.graceMs);
          setTurnDeadline(null);
          break;
        case 'opponent_back':
          setOpponentAway(null);
          setTurnDeadline(deadlineIn(msg.turnMs));
          toast.success('Opponent is back — the game continues.');
          break;
        case 'rematch_requested':
          setRematch('received');
          toast(`${playerLabel(msg.by)} wants a rematch`);
          break;
        case 'match_ended': {
          const g = netRef.current;
          const m = matchRef.current;
          clearMatch();
          if (g && m) {
            setQueued(false);
            setEnded({ state: g, side: m.side, opponent: m.opponent, reason: msg.reason });
            break;
          }
          startBotWhileWaiting();
          setQueued(true);
          client.enqueue();
          break;
        }
        case 'move_rejected':
          setRollSent(false); // raced the clock or the opponent dropped — nothing rolled
          break;
        case 'match_start':
          // Only a server without Snakes & Ladders support sends this here.
          client.leaveMatch();
          client.dequeue();
          clearMatch();
          setOffer(null);
          setQueued(false);
          setServerOutdated(true);
          break;
      }
    });

    return () => {
      offMessage();
      offStatus();
      client.close();
      clientRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initial]);

  // ── actions ──────────────────────────────────────────────────────────────

  const leavePage = useCallback(() => {
    const client = clientRef.current;
    if (client) {
      if (netRef.current) client.leaveMatch();
      else client.dequeue();
    }
    navigate('/snakes-and-ladders');
  }, [navigate]);

  const acceptOffer = useCallback(() => {
    clientRef.current?.answerOffer(true);
    setOfferPending(true);
  }, []);

  const declineOffer = useCallback(() => {
    clientRef.current?.answerOffer(false);
    setOffer(null);
    setOfferPending(false);
  }, []);

  const requestRematch = useCallback(() => {
    if (rematch === 'sent') return;
    clientRef.current?.rematch();
    setRematch((r) => (r === 'received' ? 'none' : 'sent'));
  }, [rematch]);

  const findNewMatch = useCallback(() => {
    const client = clientRef.current;
    if (!client) return;
    client.leaveMatch();
    clearMatch();
    startBotWhileWaiting();
    setQueued(true);
    client.enqueue();
  }, [clearMatch, startBotWhileWaiting]);

  const findAnotherPlayer = useCallback(() => {
    setEnded(null);
    setRobot(false);
    startBotWhileWaiting();
    setQueued(true);
    clientRef.current?.enqueue();
  }, [startBotWhileWaiting]);

  const continueWithRobot = useCallback(() => {
    if (!ended) return;
    local.resume(
      ended.state,
      [0, 1].map((i) => i !== ended.side)
    );
    setEnded(null);
    setRobot(true);
  }, [ended, local]);

  const challengePlayer = useCallback((tag: string) => {
    clientRef.current?.challenge(tag);
  }, []);

  const pickInitial = useCallback((letter: string) => {
    try {
      localStorage.setItem(INITIAL_KEY, letter);
    } catch {
      // storage blocked — the letter just isn't remembered
    }
    setInitial(letter);
  }, []);

  const changeInitial = useCallback(() => {
    clientRef.current?.dequeue();
    clearMatch();
    setOffer(null);
    setQueued(false);
    setMe(null);
    setLobby([]);
    setConnStatus('connecting');
    setInitial(null);
  }, [clearMatch]);

  const leaveQueue = useCallback(() => {
    clientRef.current?.dequeue();
    setQueued(false);
    setOffer(null);
  }, []);

  const joinQueue = useCallback(() => {
    clientRef.current?.enqueue();
    startBotWhileWaiting();
    setQueued(true);
  }, [startBotWhileWaiting]);

  // ── derived view state ───────────────────────────────────────────────────

  const inMatch = match !== null && view !== null;
  const onlineBusy = tumbling || anim.animating || (net !== null && view !== null && net.turn !== view.turn);
  const canRollOnline =
    inMatch &&
    !view.over &&
    view.current === match.side &&
    !onlineBusy &&
    opponentAway === null &&
    connStatus === 'open';

  const rollOnline = useCallback(() => {
    if (!canRollOnline) return;
    setRollSent(true);
    clientRef.current?.roll();
  }, [canRollOnline]);

  const playingLocal = !inMatch && !ended && (robot || queued);
  useRollKey(inMatch ? canRollOnline : playingLocal && local.canRoll, inMatch ? rollOnline : local.roll);

  const players: SnlPlayer[] = useMemo(() => {
    if (match) return seatPlayers(match.side, me, match.opponent);
    if (ended) return seatPlayers(ended.side, me, ended.opponent);
    if (robot) {
      const side = local.bots.findIndex((b) => !b);
      return seatPlayers((side === -1 ? 0 : side) as PlayerId, me, 'bot');
    }
    return seatPlayers(0, me, 'bot');
  }, [match, me, ended, robot, local.bots]);

  const selfSide = match?.side ?? ended?.side ?? (robot ? local.bots.findIndex((b) => !b) : 0);
  const nameOf = (i: number) => (i === selfSide ? 'You' : players[i].name);
  const youLabels = players.map((_, i) => (i === selfSide ? 'you' : null));

  // ── render ───────────────────────────────────────────────────────────────

  const leaveButton = (label: string, title: string, description: string, action: string, onConfirm: () => void) => (
    <ConfirmDialog
      trigger={
        <button className="shrink-0 border border-[#E4E7EE] px-3 py-1.5 text-[12px] font-semibold text-[#5A6070] transition-colors hover:border-[#10131A] hover:text-[#10131A]">
          {label}
        </button>
      }
      title={title}
      description={description}
      actionLabel={action}
      onConfirm={onConfirm}
    />
  );

  let table: ReactNode = null;
  if (inMatch) {
    const g = view;
    const last = g.last;
    const mine = g.current === match.side;
    table = (
      <Table
        game={g}
        players={players}
        shown={anim.shown}
        sliding={anim.sliding}
        labels={youLabels}
        aside={leaveButton(
          'Leave match',
          'Leave this match?',
          `${playerLabel(match.opponent)} will be notified and the match will end.`,
          'Yes, leave match',
          leavePage
        )}
        status={
          opponentAway !== null ? (
            <OpponentAway opponentName={playerLabel(match.opponent)} deadline={opponentAway} />
          ) : (
            !g.over &&
            turnDeadline !== null && (
              <TurnTimer
                deadline={turnDeadline}
                mine={mine}
                color={players[g.current].color}
                totalMs={SNL_TURN_MS}
                hint="The dice are rolled for you when time runs out"
                labels={['Your roll', 'Their roll']}
              />
            )
          )
        }
        dice={
          <DiceBar
            faces={faces}
            color={(tumbling ? players[g.current].color : last ? players[last.player].color : undefined) ?? '#10131A'}
            rolling={tumbling}
            message={
              tumbling
                ? `${nameOf(g.current)} ${g.current === selfSide ? 'are' : 'is'} rolling…`
                : last
                  ? anim.animating
                    ? `${nameOf(last.player)} rolled ${last.roll}`
                    : describeMove(last, nameOf(last.player))
                  : 'Both tokens start off the board.'
            }
            prompt={
              !g.over && !onlineBusy
                ? mine
                  ? last?.again && last.player === g.current
                    ? 'Doubles — roll again'
                    : 'Your roll'
                  : `Waiting for ${players[g.current].name}…`
                : null
            }
            promptColor={players[g.current].color}
            canRoll={canRollOnline}
            onRoll={rollOnline}
          />
        }
        overlay={
          g.over &&
          !anim.animating && (
            <WinnerPanel game={g} players={players}>
              <button onClick={requestRematch} disabled={rematch === 'sent'} autoFocus className={primaryBtn}>
                {rematch === 'sent' ? 'Waiting for opponent…' : rematch === 'received' ? 'Accept rematch' : 'Rematch'}
              </button>
              <button onClick={findNewMatch} className={secondaryBtn}>
                Find new match
              </button>
            </WinnerPanel>
          )
        }
      />
    );
  } else if (ended) {
    table = (
      <Table
        game={ended.state}
        players={players}
        shown={ended.state.positions}
        sliding={null}
        labels={youLabels}
        aside={leaveButton('Leave', 'Leave online play?', "You'll return to the start screen.", 'Yes, leave', leavePage)}
      />
    );
  } else if (playingLocal) {
    const g = local.game;
    const last = g.last;
    table = (
      <>
        {queued && !robot && (
          <div className="mb-4 flex items-center gap-2.5 border border-[#F5E3C0] bg-[#FFF9F0] px-4 py-2.5 text-[13px] font-semibold text-[#8A6100]">
            <span className="inline-block h-2 w-2 shrink-0 animate-pulse rounded-full bg-[#F5A623]" />
            You're playing the bot while you wait — we'll notify you the moment a real player is matched with you.
          </div>
        )}
        <Table
          game={g}
          players={players}
          shown={local.shown}
          sliding={local.sliding}
          labels={youLabels}
          aside={
            robot
              ? leaveButton(
                  'Find a player',
                  'Find a real player?',
                  'This bot game ends and you join the queue (you can play a fresh bot game while you wait).',
                  'Yes, find a player',
                  findAnotherPlayer
                )
              : leaveButton(
                  'Leave queue',
                  'Leave the queue?',
                  "You'll stop waiting for an opponent and can rejoin the line anytime.",
                  'Yes, leave queue',
                  leaveQueue
                )
          }
          dice={
            <DiceBar
              faces={local.faces}
              color={(local.rolling ? players[g.current].color : last ? players[last.player].color : undefined) ?? '#10131A'}
              rolling={local.rolling}
              message={
                local.rolling
                  ? `${nameOf(g.current)} ${g.current === selfSide ? 'are' : 'is'} rolling…`
                  : last
                    ? local.animating
                      ? `${nameOf(last.player)} rolled ${last.roll}`
                      : describeMove(last, nameOf(last.player))
                    : 'Both tokens start off the board.'
              }
              prompt={!g.over && !local.busy ? (local.botTurn ? 'Bot rolls next…' : 'Your roll') : null}
              promptColor={players[g.current].color}
              canRoll={local.canRoll}
              onRoll={local.roll}
            />
          }
          overlay={
            g.over &&
            !local.animating && (
              <WinnerPanel game={g} players={players}>
                <button onClick={() => local.reset(local.bots, g.rules)} autoFocus className={primaryBtn}>
                  Play the bot again
                </button>
                <button onClick={robot ? findAnotherPlayer : leaveQueue} className={secondaryBtn}>
                  {robot ? 'Find a real player' : 'Leave queue'}
                </button>
              </WinnerPanel>
            )
          }
        />
      </>
    );
  }

  return (
    <main className="min-h-screen bg-white">
      <div className="mx-auto flex min-h-screen w-full max-w-5xl flex-col px-5 py-6 sm:py-10">
        <header className="mb-6 flex items-center justify-between gap-3">
          <button
            onClick={leavePage}
            className="flex items-center gap-1.5 text-[13px] font-bold text-[#8A91A1] transition-colors hover:text-[#10131A]"
          >
            <ArrowLeft size={15} strokeWidth={2.5} />
            Leave
          </button>
          <h1 className="text-[17px] font-extrabold tracking-[-0.03em] text-[#10131A]">Snakes &amp; Ladders · Online</h1>
          <div className="flex items-center gap-2">
            {me && (
              <button
                onClick={changeInitial}
                disabled={match !== null}
                title={match ? 'You are you' : 'Change your letter'}
                className="border border-[#E4E7EE] px-2.5 py-1 text-[14px] text-[#10131A] transition-colors enabled:hover:border-[#10131A] disabled:cursor-default"
              >
                <PlayerTag player={me} />
              </button>
            )}
            <span
              title={connStatus === 'open' ? 'Connected' : 'Connection lost — reconnecting…'}
              className={`inline-block h-2.5 w-2.5 rounded-full ${
                connStatus === 'open' ? 'bg-[#22C55E]' : 'animate-pulse bg-[#FF1E1E]'
              }`}
            />
          </div>
        </header>

        {initial && connStatus !== 'open' && (
          <div className="mb-4 border border-[#FFD6D6] bg-[#FFF5F5] px-4 py-2.5 text-[13px] font-semibold text-[#B91C1C]">
            {connStatus === 'replaced'
              ? 'This online session was opened in another tab — continue playing there.'
              : inMatch
                ? 'Connection lost — reconnecting… your seat is held for 90 seconds.'
                : 'Connection lost — reconnecting…'}
          </div>
        )}

        {serverOutdated ? (
          <div className="flex min-h-[320px] flex-col items-center justify-center border border-dashed border-[#E4E7EE] px-6 py-16 text-center">
            <Tokens count={2} />
            <h2 className="mt-4 text-[24px] font-extrabold tracking-[-0.03em] text-[#10131A]">Online play is almost here</h2>
            <p className="mt-2 max-w-sm text-[14px] leading-relaxed text-[#8A91A1]">
              Online Snakes &amp; Ladders is still being switched on. Play offline or against bots for now.
            </p>
            <button
              onClick={() => navigate('/snakes-and-ladders')}
              className="mt-8 bg-[#10131A] px-8 py-3.5 text-[15px] font-bold text-white transition-opacity hover:opacity-90"
            >
              Back to Snakes &amp; Ladders
            </button>
          </div>
        ) : !initial ? (
          <InitialPicker initial={savedInitial()} onPick={pickInitial} />
        ) : (
          <div className="grid flex-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
            <div className="mx-auto w-full max-w-[640px]">
              {table ?? (
                <div className="flex min-h-[320px] flex-col items-center justify-center border border-dashed border-[#E4E7EE] px-6 py-16 text-center">
                  <Tokens count={2} />
                  <h2 className="mt-4 text-[24px] font-extrabold tracking-[-0.03em] text-[#10131A]">
                    {connStatus === 'open' ? 'Ready when you are' : 'Finding the lobby…'}
                  </h2>
                  <p className="mt-2 max-w-xs text-[14px] leading-relaxed text-[#8A91A1]">
                    Join the queue and play the bot while you wait. First in line gets matched first.
                  </p>
                  <button
                    onClick={joinQueue}
                    disabled={connStatus !== 'open'}
                    className="mt-8 bg-[#10131A] px-8 py-3.5 text-[15px] font-bold text-white transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-30"
                  >
                    Find a match
                  </button>
                </div>
              )}

              <footer className="pt-4 text-center text-[11px] text-[#B8BECC]">
                Space or Enter rolls · {rulesLine(SNL_ONLINE_RULES)} · {SNL_TURN_MS / 1000}s per roll
              </footer>
            </div>

            <LobbyPanel
              players={lobby}
              selfTag={me?.tag ?? null}
              queuePosition={queued ? queueInfo.position : null}
              queueSize={queueInfo.size}
              onChallenge={connStatus === 'open' && !inMatch && !offer && !ended ? challengePlayer : undefined}
            />
          </div>
        )}
      </div>

      {ended && (
        <OpponentGone
          me={me}
          opponent={ended.opponent}
          reason={ended.reason}
          gameOver={ended.state.over}
          onClose={leavePage}
          onFindPlayer={findAnotherPlayer}
          onPlayBot={continueWithRobot}
        />
      )}

      {offer && (
        <MatchOffer
          me={me}
          opponent={offer.opponent}
          expiresInMs={offer.expiresInMs}
          kind={offer.kind}
          fromMe={offer.fromMe}
          pending={offerPending}
          onAccept={acceptOffer}
          onDecline={declineOffer}
        />
      )}
    </main>
  );
}

function Table({
  game,
  players,
  shown,
  sliding,
  labels,
  aside,
  status,
  dice,
  overlay,
}: {
  game: SnlState;
  players: SnlPlayer[];
  shown: number[];
  sliding: number | null;
  labels: Array<string | null>;
  aside: ReactNode;
  status?: ReactNode;
  dice?: ReactNode;
  overlay?: ReactNode;
}) {
  return (
    <>
      <PlayersStrip game={game} players={players} shown={shown} aside={aside} labels={labels} />
      {status}
      {dice && <div className="mt-5">{dice}</div>}
      <div className="relative mt-5">
        <SnakesBoard positions={shown} players={players} current={game.over ? null : game.current} sliding={sliding} />
        {overlay}
      </div>
    </>
  );
}
