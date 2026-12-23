// ─── Lobby — one global Durable Object: presence, FIFO queue, matches ──────
//
// The server is the single authority over every online game. It runs the same
// engine as the client: clients *request* moves, the server validates (right
// player, right turn, free in-bounds edge) and broadcasts the accepted move.
// Nothing a client sends is ever trusted or relayed verbatim to others.
//
// Reconnects: each browser tab sends a secret `token` in the WebSocket URL.
// When a player drops mid-match their seat is held for RECONNECT_GRACE_MS; a
// new connection with the same token takes the seat back and the game simply
// continues. Turns are limited to TURN_MS — on timeout the server plays a
// random legal move for the idle player.
//
// Sleeping: Cloudflare removes this object from memory whenever nothing
// happens (hibernation) and keeps the sockets open meanwhile, so an idle lobby
// costs nothing. That only works without setTimeout, and nothing may live in
// memory alone:
//   · what belongs to one connection is attached to its WebSocket,
//   · matches, open offers and the queue are written to storage,
//   · every deadline (offer, turn, held seat, cooldown) is a stored timestamp,
//     and one alarm wakes the object for the earliest of them,
//   · heartbeat pings are answered by the runtime without waking the object.
// The fields of this class are a copy of all that, rebuilt by load().
//
// Restarts: a deploy or crash also starts over with load(), but then the
// sockets are gone too. A player in a match without a socket is treated like
// anyone who just dropped: their seat is held, and whoever comes back in time
// gets their game back.
//
// Identity: players pick a single letter; the server adds a random 4-digit
// tag. Besides the FIFO queue, a player may challenge a specific lobby player
// by tag — rate limited per sender and per target.
//
// Games: each game has its own room (and so its own instance of this class)
// — Dots & Boxes in 'global', Snakes & Ladders in 'snakes'. Everything above
// is shared; only the game itself differs. In Snakes & Ladders the client
// asks to roll and the server rolls the dice, so nobody can pick their roll.

import { DurableObject } from 'cloudflare:workers';
import { chooseMove } from '../src/game/bot';
import { applyMove, newGame } from '../src/game/engine';
import type { Edge, GameState, PlayerId } from '../src/game/engine';
import { applyRoll, newGame as newSnlGame, rollDice } from '../src/games/snakes/engine';
import type { SnlState } from '../src/games/snakes/engine';
import { clientMessageSchema } from './schema';
import {
  CHALLENGE_COOLDOWN_MS,
  CHALLENGE_MAX,
  CHALLENGE_WINDOW_MS,
  RECONNECT_GRACE_MS,
  ROOMS,
  SNL_ONLINE_RULES,
  SNL_TURN_MS,
  TURN_MS,
} from '../src/shared/protocol';
import type {
  ClientMessage,
  LobbyPlayer,
  NetState,
  OfferKind,
  PublicPlayer,
  ServerMessage,
} from '../src/shared/protocol';
import { parseSnlState } from '../src/shared/snlState';
import { deserializeState, serializeState } from '../src/shared/state';
import { parseInitial, randomTag } from './names';
import { VISITOR_HEADER } from './visitor';

const OFFER_TTL_MS = 15_000; // match offer expires if not answered
const OFFER_COOLDOWN_MS = 20_000; // declining/ignoring pauses your next offer
const RATE_WINDOW_MS = 10_000; // message budget window …
const RATE_MAX_MESSAGES = 100; // … per window, per connection (humans peak ~5/s)
const MAX_MESSAGE_BYTES = 2048; // every legit message is well under 200 bytes
const MAX_STRIKES = 8; // malformed messages before the connection is dropped
const TOKEN_RE = /^[A-Za-z0-9-]{16,64}$/;
const MAX_CLIENTS = 200; // connections per lobby
const MAX_CLIENTS_PER_VISITOR = 20; // … and per network address (a school or office shares one)
// No sign of life for this long: gone, though the connection still looks open
// (dead battery, tunnel). Pings come every 20 s, or once a minute from a
// background tab, whose timers browsers slow down.
const SILENT_MS = 90_000;

// Storage keys
const MATCH_KEY = 'match:'; // prefix: one record per live match
const OFFER_KEY = 'offer:'; // prefix: one record per open offer
const QUEUE_KEY = 'queue'; // connection ids, front of the queue first
const ROOM_KEY = 'room'; // which game this lobby is for

type ClientStatus = 'idle' | 'queued' | 'offered' | 'playing';

type AnyState = GameState | SnlState;
const isSnl = (s: AnyState): s is SnlState => 'positions' in s;
const freshLike = (s: AnyState): AnyState => (isSnl(s) ? newSnlGame(2, SNL_ONLINE_RULES) : newGame());

/** Everything about one connection. Attached to its WebSocket, so plain data only. */
interface ClientInfo {
  id: string;
  connectedAt: number;
  token: string | null; // reconnect secret from the URL (null: no resume)
  me: PublicPlayer;
  status: ClientStatus;
  cooldownUntil: number; // no offers before this time (decline/timeout penalty)
  matchId: string | null;
  offerId: string | null;
  windowStart: number; // rate-limit window
  windowCount: number;
  strikes: number;
  challengesSent: number[]; // timestamps, for the per-sender challenge budget
  challengeBlocks: Record<string, number>; // target tag → no re-challenge before
}

interface PendingOffer {
  id: string;
  kind: OfferKind;
  players: [string, string]; // for a challenge, players[0] is the challenger
  prevStatus: [ClientStatus, ClientStatus]; // restored when a challenge falls through
  accepted: string[];
  expiresAt: number; // epoch ms
}

interface Seat {
  id: string; // connection id (stale while the player is away)
  token: string | null;
  me: PublicPlayer;
  awayUntil: number | null; // while disconnected: epoch ms the held seat is released
}

interface Match {
  id: string;
  seats: [Seat, Seat]; // seats[0] plays Red (side 0) and moves first
  state: AnyState;
  rematchVotes: Set<string>; // tokens (or ids) of players who want a rematch
  turnDeadline: number | null; // epoch ms, null when paused / over
}

/** A match as written to storage. */
interface StoredMatch {
  v: 2;
  id: string;
  seats: [Seat, Seat]; // index = side (0 plays Red)
  state: NetState | SnlState; // SnlState is plain JSON already
  rematchVotes: string[];
  turnDeadline: number | null;
}

const voteKey = (s: Seat) => s.token ?? s.id;
const isAway = (s: Seat) => s.awayUntil !== null;

/** A stored seat, or null if the record is not one we wrote. */
function parseStoredSeat(raw: unknown): Seat | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<Seat>;
  if (typeof s.id !== 'string') return null;
  if (s.token !== null && (typeof s.token !== 'string' || !TOKEN_RE.test(s.token))) return null;
  if (!s.me || typeof s.me.initial !== 'string' || !/^[A-Z?]$/.test(s.me.initial)) return null;
  if (typeof s.me.tag !== 'string' || !/^\d{4}$/.test(s.me.tag)) return null;
  if (s.awayUntil !== null && typeof s.awayUntil !== 'number') return null;
  return {
    id: s.id,
    token: s.token,
    me: { initial: s.me.initial, tag: s.me.tag },
    awayUntil: s.awayUntil,
  };
}

/** A stored match, or null when it is malformed. */
function parseStoredMatch(key: string, raw: unknown): Match | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<StoredMatch>;
  if (r.v !== 2 || typeof r.id !== 'string' || key !== MATCH_KEY + r.id) return null;
  if (!Array.isArray(r.seats) || r.seats.length !== 2) return null;
  const [a, b] = r.seats.map(parseStoredSeat);
  if (!a || !b) return null;
  try {
    return {
      id: r.id,
      seats: [a, b],
      state:
        r.state && typeof r.state === 'object' && 'positions' in r.state
          ? parseSnlState(r.state)
          : deserializeState(r.state as NetState),
      rematchVotes: new Set(Array.isArray(r.rematchVotes) ? r.rematchVotes : []),
      turnDeadline: typeof r.turnDeadline === 'number' ? r.turnDeadline : null,
    };
  } catch {
    return null;
  }
}

export class Lobby extends DurableObject<Env> {
  private room: string | undefined; // set by the first connection
  private clients = new Map<string, ClientInfo>();
  private sockets = new Map<string, WebSocket>();
  private queue: string[] = []; // FIFO connection ids
  private offers = new Map<string, PendingOffer>();
  private matches = new Map<string, Match>();
  private alarmAt: number | null = null; // when the alarm is set to fire
  private saved = new Map<string, string>(); // last written form, to write changes only

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair(
        JSON.stringify({ t: 'ping' } satisfies ClientMessage),
        JSON.stringify({ t: 'pong' } satisfies ServerMessage)
      )
    );
    void ctx.blockConcurrencyWhile(async () => {
      this.alarmAt = await ctx.storage.getAlarm();
      this.load();
    });
  }

  // ── small helpers ────────────────────────────────────────────────────────

  /**
   * Never throws. Sending to a socket we already closed (its close handshake
   * may never finish) throws in workerd; uncaught, that aborted whatever
   * handler was running — including every new player's connect.
   */
  private sendRaw(ws: WebSocket | undefined, raw: string) {
    try {
      ws?.send(raw);
    } catch {
      // closed or closing — nothing to deliver
    }
  }

  private sendTo(id: string, msg: ServerMessage) {
    this.sendRaw(this.sockets.get(id), JSON.stringify(msg));
  }

  private closeQuietly(ws: WebSocket | undefined, code: number, reason: string) {
    try {
      ws?.close(code, reason);
    } catch {
      // already closed
    }
  }

  /** Disconnect a client and forget it now, not when its close completes. */
  private kick(c: ClientInfo, code: number, reason: string) {
    const ws = this.sockets.get(c.id);
    this.dropClient(c.id);
    this.closeQuietly(ws, code, reason);
  }

  private broadcastLobby() {
    const players: LobbyPlayer[] = [...this.clients.values()].map((c) => ({
      ...c.me,
      status:
        c.status === 'playing' ? 'playing' : c.status === 'idle' ? 'idle' : 'queued',
    }));
    const raw = JSON.stringify({ t: 'lobby', players } satisfies ServerMessage);
    for (const ws of this.sockets.values()) this.sendRaw(ws, raw);
  }

  private sendQueuePositions() {
    const size = this.queue.length;
    for (const c of this.clients.values()) {
      const idx = this.queue.indexOf(c.id);
      this.sendTo(c.id, { t: 'queue', position: idx === -1 ? null : idx + 1, size });
    }
  }

  private removeFromQueue(id: string) {
    const i = this.queue.indexOf(id);
    if (i !== -1) this.queue.splice(i, 1);
  }

  private strike(c: ClientInfo) {
    if (++c.strikes >= MAX_STRIKES) this.kick(c, 4400, 'Too many invalid messages');
  }

  // ── persistence ──────────────────────────────────────────────────────────
  // Every event runs through handle(): first whatever has fallen due, then the
  // event itself, then the changes are saved. Storage calls are synchronous,
  // and the runtime holds outgoing messages until the writes are durable.

  private handle(event?: () => void) {
    try {
      this.runDue();
      event?.();
    } finally {
      this.save();
    }
  }

  private save() {
    // Per connection: attached to the socket.
    for (const [id, ws] of this.sockets) {
      const c = this.clients.get(id);
      if (c && this.changed(id, c)) this.attach(ws, c);
    }
    // Offers and the queue. Matches are saved where they change (saveMatch).
    for (const o of this.offers.values()) {
      if (this.changed(OFFER_KEY + o.id, o)) this.ctx.storage.kv.put(OFFER_KEY + o.id, o);
    }
    if (this.changed(QUEUE_KEY, this.queue)) this.ctx.storage.kv.put(QUEUE_KEY, this.queue);
    this.scheduleAlarm();
  }

  private attach(ws: WebSocket, c: ClientInfo | null) {
    try {
      ws.serializeAttachment(c);
    } catch {
      // already closed: its close event follows
    }
  }

  private changed(key: string, value: unknown): boolean {
    const now = JSON.stringify(value);
    if (this.saved.get(key) === now) return false;
    this.saved.set(key, now);
    return true;
  }

  private forgetOffer(id: string) {
    this.offers.delete(id);
    this.saved.delete(OFFER_KEY + id);
    this.ctx.storage.kv.delete(OFFER_KEY + id);
  }

  private saveMatch(m: Match) {
    if (this.matches.get(m.id) !== m) return; // already over
    const record: StoredMatch = {
      v: 2,
      id: m.id,
      seats: m.seats,
      state: isSnl(m.state) ? m.state : serializeState(m.state),
      rematchVotes: [...m.rematchVotes],
      turnDeadline: m.turnDeadline,
    };
    this.ctx.storage.kv.put(MATCH_KEY + m.id, record);
  }

  private forgetMatch(id: string) {
    this.matches.delete(id);
    this.ctx.storage.kv.delete(MATCH_KEY + id);
  }

  /**
   * Rebuild everything after sleeping or a restart. Runs before any event is
   * delivered and must not throw: that would refuse every player's connect.
   */
  private load() {
    try {
      const { kv } = this.ctx.storage;
      this.room = kv.get<string>(ROOM_KEY);
      for (const ws of this.ctx.getWebSockets()) {
        const c = ws.deserializeAttachment() as ClientInfo | null; // null: dropped, still closing
        if (!c || ws.readyState !== WebSocket.OPEN) continue;
        this.clients.set(c.id, c);
        this.sockets.set(c.id, ws);
      }
      for (const [key, raw] of [...kv.list({ prefix: MATCH_KEY })]) {
        const m = parseStoredMatch(key, raw);
        if (m) this.matches.set(m.id, m);
        else kv.delete(key);
      }
      for (const [, offer] of kv.list<PendingOffer>({ prefix: OFFER_KEY })) {
        this.offers.set(offer.id, offer);
        this.changed(OFFER_KEY + offer.id, offer); // already stored like this
      }
      this.queue = kv.get<string[]>(QUEUE_KEY) ?? [];
      this.changed(QUEUE_KEY, this.queue);
      console.log(
        `lobby ${this.room ?? '(new)'}: awake with ${this.clients.size} player(s), ${this.matches.size} match(es)`
      );
      this.dropMissing();
    } catch (err) {
      console.error('lobby: loading failed', err);
    }
  }

  /** After a restart: whoever has no socket any more is gone. */
  private dropMissing() {
    const now = Date.now();
    const here = (id: string) => this.clients.has(id);

    for (const m of [...this.matches.values()]) {
      const missing = m.seats.filter((s) => !isAway(s) && !here(s.id));
      if (!missing.length) continue;
      // When did the previous instance die? Not after any deadline it had
      // pending: at each one it would have written a newer record (a timed-out
      // turn is auto-played, an expired seat ends the match). So the socket was
      // lost by `lastAlive` at the latest, and the seat is held from then.
      const deadlines = [m.turnDeadline, ...m.seats.map((s) => s.awayUntil)].filter(
        (t): t is number => t !== null
      );
      const lastAlive = Math.min(now, ...deadlines);
      const lost = missing.find((s) => !s.token); // nobody could ever claim this seat back
      if (lost) this.endMatch(m.id, lost.id, 'opponent_disconnected');
      else for (const s of missing) this.holdSeat(m, s, lastAlive + RECONNECT_GRACE_MS);
    }

    this.queue = this.queue.filter(here);
    for (const o of [...this.offers.values()]) {
      const gone = o.players.find((id) => !here(id));
      if (gone !== undefined) this.resolveOffer(o.id, gone, true);
    }
  }

  // ── deadlines: one alarm for the earliest ────────────────────────────────

  /** Do everything whose time has come. */
  private runDue() {
    const now = Date.now();
    for (const o of [...this.offers.values()]) {
      if (o.expiresAt <= now) this.resolveOffer(o.id, null, false);
    }
    for (const m of [...this.matches.values()]) {
      const expired = m.seats.find((s) => s.awayUntil !== null && s.awayUntil <= now);
      if (expired) this.endMatch(m.id, expired.id, 'opponent_disconnected');
      else if (m.turnDeadline !== null && m.turnDeadline <= now) this.playForIdle(m);
    }
    let cooledDown = false;
    for (const c of this.clients.values()) {
      if (c.cooldownUntil === 0 || c.cooldownUntil > now) continue;
      c.cooldownUntil = 0;
      cooledDown = true;
    }
    if (cooledDown) this.matchmake(); // those players get offers again
  }

  private nextDeadline(): number {
    let next = Infinity;
    for (const o of this.offers.values()) next = Math.min(next, o.expiresAt);
    for (const m of this.matches.values()) {
      for (const t of [m.turnDeadline, m.seats[0].awayUntil, m.seats[1].awayUntil]) {
        if (t !== null) next = Math.min(next, t);
      }
    }
    for (const c of this.clients.values()) {
      if (c.status === 'queued' && c.cooldownUntil > 0) next = Math.min(next, c.cooldownUntil);
    }
    return next;
  }

  /**
   * Only ever moves the alarm forward. One that turns out to be too early (the
   * player moved in time) finds nothing to do and sets the next: cheaper than
   * a write on every move.
   */
  private scheduleAlarm() {
    const next = this.nextDeadline();
    if (next === Infinity || (this.alarmAt !== null && this.alarmAt <= next)) return;
    this.alarmAt = next;
    void this.ctx.storage.setAlarm(next);
  }

  alarm() {
    this.alarmAt = null;
    this.handle();
  }

  // ── lifecycle ────────────────────────────────────────────────────────────

  /** The Worker forwards every accepted WebSocket handshake here. */
  fetch(request: Request): Response {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response('Expected a WebSocket', { status: 426 });
    }
    const url = new URL(request.url);
    const visitor = request.headers.get(VISITOR_HEADER) ?? 'unknown';
    const t = url.searchParams.get('token');
    const token = t && TOKEN_RE.test(t) ? t : null; // null: a client that cannot resume
    const { 0: client, 1: server } = new WebSocketPair();

    if (this.room === undefined) {
      this.room = url.pathname.split('/').pop()!;
      this.ctx.storage.kv.put(ROOM_KEY, this.room);
    }

    let refused: Response | null = null;
    this.handle(() => {
      // Someone coming back replaces their old connection or takes their held
      // seat, so they always get in.
      const known =
        token !== null &&
        (this.findAwaySeat(token) !== null ||
          [...this.clients.values()].some((c) => c.token === token));
      this.dropSilent(); // makes room, and the newcomer sees who is really here
      refused = known ? null : this.refuse(visitor);
      if (refused) return;
      // Always our own id: partysocket reuses its `_pk` on every reconnect, and
      // a retry can arrive before we notice that the old socket died.
      const id = crypto.randomUUID();
      this.ctx.acceptWebSocket(server, [id, visitor]);
      this.join(id, server, token, url.searchParams.get('initial'));
    });
    return refused ?? new Response(null, { status: 101, webSocket: client });
  }

  /** Is there room for one more connection from this visitor? */
  private refuse(visitor: string): Response | null {
    const full = () => this.clients.size >= MAX_CLIENTS;
    const tooMany = () =>
      this.ctx.getWebSockets(visitor).filter((ws) => ws.deserializeAttachment() !== null).length >=
      MAX_CLIENTS_PER_VISITOR;
    if (tooMany()) return new Response('Too many connections', { status: 429 });
    if (full()) return new Response('Lobby full', { status: 503 });
    return null;
  }

  /**
   * Close connections that have shown no sign of life for a while. Pings do not
   * wake the lobby, so this is checked when it matters: before players are
   * paired up or challenged, and when someone joins. Whoever is alive after all
   * reconnects by themselves. Not during a game: the turn clock covers that.
   */
  private dropSilent() {
    const limit = Date.now() - SILENT_MS;
    for (const [id, ws] of [...this.sockets]) {
      const c = this.clients.get(id); // may be gone: a kick can lead back here
      if (!c || (c.matchId && this.matches.get(c.matchId)?.state.over === false)) continue;
      const lastPing = this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0;
      if (Math.max(c.connectedAt, c.windowStart, lastPing) < limit) {
        this.kick(c, 4408, 'No sign of life');
      }
    }
  }

  private join(id: string, ws: WebSocket, token: string | null, initial: string | null) {
    if (token) {
      // Same tab reconnecting before the server noticed the old socket died
      // (or a duplicated tab): the newest connection wins.
      const stale = [...this.clients.values()].find((c) => c.token === token);
      if (stale) {
        this.kick(stale, 4409, 'Replaced by a newer connection');
      }
    }

    const seat = token ? this.findAwaySeat(token) : null;
    let me: PublicPlayer;
    if (seat) {
      me = seat.match.seats[seat.side].me; // same identity as before the drop
    } else {
      // Held seats (including ones restored after a restart) keep their tags.
      const taken = new Set([...this.clients.values()].map((c) => c.me.tag));
      for (const m of this.matches.values()) for (const s of m.seats) taken.add(s.me.tag);
      me = { initial: parseInitial(initial), tag: randomTag(taken) };
    }
    const now = Date.now();
    this.sockets.set(id, ws);
    this.clients.set(id, {
      id,
      connectedAt: now,
      token,
      me,
      status: 'idle',
      cooldownUntil: 0,
      matchId: null,
      offerId: null,
      windowStart: now,
      windowCount: 0,
      strikes: 0,
      challengesSent: [],
      challengeBlocks: {},
    });
    this.sendTo(id, { t: 'welcome', id, me, resumed: !!seat });
    if (seat) this.resumeSeat(id, seat.match, seat.side);
    this.broadcastLobby();
    this.sendQueuePositions();
  }

  webSocketClose(ws: WebSocket, code: number, reason: string) {
    this.handle(() => this.dropSocket(ws));
    // Complete the close handshake. 1005, 1006 and 1015 mean there was no close
    // frame, and may not be sent.
    if (code !== 1005 && code !== 1006 && code !== 1015) this.closeQuietly(ws, code, reason);
  }

  webSocketError(ws: WebSocket) {
    this.handle(() => this.dropSocket(ws));
  }

  private dropSocket(ws: WebSocket) {
    this.dropClient(this.ctx.getTags(ws)[0]); // the first tag is the connection id
  }

  /** A connection is gone: hold its match seat (if resumable), clean up the rest. */
  private dropClient(id: string) {
    const c = this.clients.get(id);
    if (!c) return;
    if (c.offerId) this.resolveOffer(c.offerId, id, true);
    if (c.matchId) {
      const m = this.matches.get(c.matchId);
      const seat = m?.seats.find((s) => s.id === id);
      if (m && seat && c.token) this.holdSeat(m, seat, Date.now() + RECONNECT_GRACE_MS);
      else this.endMatch(c.matchId, id, 'opponent_disconnected');
    }
    this.removeFromQueue(id);
    const ws = this.sockets.get(id);
    if (ws) this.attach(ws, null); // it may take a while to close
    this.sockets.delete(id);
    this.clients.delete(id);
    this.saved.delete(id);
    this.broadcastLobby();
    this.sendQueuePositions();
    this.matchmake();
  }

  // ── messages ─────────────────────────────────────────────────────────────

  webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    this.handle(() => {
      const c = this.clients.get(this.ctx.getTags(ws)[0]);
      if (c) this.receive(c, raw);
      else this.closeQuietly(ws, 4401, 'Unknown connection');
    });
  }

  private receive(c: ClientInfo, raw: string | ArrayBuffer) {
    // Rate limit: a real player sends a handful of messages per game.
    const now = Date.now();
    if (now - c.windowStart > RATE_WINDOW_MS) {
      c.windowStart = now;
      c.windowCount = 0;
    }
    if (++c.windowCount > RATE_MAX_MESSAGES) return this.kick(c, 4429, 'Rate limited');

    if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_BYTES) {
      return this.strike(c);
    }

    let msg;
    try {
      msg = clientMessageSchema.parse(JSON.parse(raw));
    } catch {
      return this.strike(c);
    }

    switch (msg.t) {
      case 'enqueue':
        return this.enqueue(c);
      case 'dequeue':
        return this.dequeue(c);
      case 'offer_response':
        return this.answerOffer(c, msg.accept);
      case 'move':
        return this.playMove(c, msg.edge);
      case 'roll':
        return this.playRoll(c);
      case 'sync':
        return this.resync(c);
      case 'rematch':
        return this.rematch(c);
      case 'leave_match':
        if (c.matchId) this.endMatch(c.matchId, c.id, 'opponent_left');
        return;
      case 'challenge':
        return this.challenge(c, msg.tag);
      case 'ping':
        // Heartbeat: lets the client spot a silently dead socket. Usually
        // answered by the runtime already (see the constructor); this is for a
        // ping that is spelled differently.
        return this.sendTo(c.id, { t: 'pong' });
    }
  }

  // ── queue ────────────────────────────────────────────────────────────────

  private enqueue(c: ClientInfo) {
    if (c.status !== 'idle') return; // already queued / playing — ignore
    c.status = 'queued';
    this.queue.push(c.id);
    this.broadcastLobby();
    this.sendQueuePositions();
    this.matchmake();
  }

  private dequeue(c: ClientInfo) {
    // Leaving the queue while an offer is open counts as declining it.
    if (c.offerId) this.resolveOffer(c.offerId, c.id, false);
    if (c.status === 'queued' || c.status === 'offered') c.status = 'idle';
    this.removeFromQueue(c.id);
    this.broadcastLobby();
    this.sendQueuePositions();
  }

  /** Pair up eligible players, front of the queue first. */
  private matchmake() {
    this.dropSilent();
    const now = Date.now();
    const eligible = this.queue.filter((id) => {
      const c = this.clients.get(id);
      return c?.status === 'queued' && c.cooldownUntil <= now;
    });

    for (let i = 0; i + 1 < eligible.length; i += 2) {
      this.createOffer(eligible[i], eligible[i + 1]);
    }
  }

  // ── offers ───────────────────────────────────────────────────────────────

  private createOffer(a: string, b: string, kind: OfferKind = 'queue') {
    const ca = this.clients.get(a);
    const cb = this.clients.get(b);
    if (!ca || !cb) return;
    const id = crypto.randomUUID();
    const prevStatus: [ClientStatus, ClientStatus] = [ca.status, cb.status];
    ca.status = 'offered';
    ca.offerId = id;
    cb.status = 'offered';
    cb.offerId = id;
    // A challenger has implicitly accepted their own request.
    const accepted = kind === 'challenge' ? [a] : [];
    const expiresAt = Date.now() + OFFER_TTL_MS;
    this.offers.set(id, { id, kind, players: [a, b], prevStatus, accepted, expiresAt });
    const base = { t: 'offer', expiresInMs: OFFER_TTL_MS, kind } as const;
    this.sendTo(a, { ...base, opponent: cb.me, fromMe: kind === 'challenge' });
    this.sendTo(b, { ...base, opponent: ca.me, fromMe: false });
  }

  /** Direct match request to the lobby player with `tag`. */
  private challenge(c: ClientInfo, tag: string) {
    this.dropSilent();
    const now = Date.now();
    const target = [...this.clients.values()].find((x) => x.me.tag === tag);
    if (!target || target.id === c.id) {
      return this.sendTo(c.id, { t: 'challenge_failed', reason: 'unavailable' });
    }
    if (c.status === 'playing' || c.status === 'offered') {
      return this.sendTo(c.id, { t: 'challenge_failed', reason: 'busy' });
    }
    if (target.status === 'playing' || target.status === 'offered') {
      return this.sendTo(c.id, { t: 'challenge_failed', reason: 'busy' });
    }
    if ((c.challengeBlocks[tag] ?? 0) > now) {
      return this.sendTo(c.id, { t: 'challenge_failed', reason: 'cooldown' });
    }
    c.challengesSent = c.challengesSent.filter((t) => now - t < CHALLENGE_WINDOW_MS);
    if (c.challengesSent.length >= CHALLENGE_MAX) {
      return this.sendTo(c.id, { t: 'challenge_failed', reason: 'rate_limited' });
    }
    c.challengesSent.push(now);
    this.createOffer(c.id, target.id, 'challenge');
    this.broadcastLobby();
  }

  private answerOffer(c: ClientInfo, accept: boolean) {
    if (!c.offerId) return;
    const offer = this.offers.get(c.offerId);
    if (!offer) {
      c.offerId = null;
      return;
    }
    if (!accept) return this.resolveOffer(offer.id, c.id, false);
    if (!offer.accepted.includes(c.id)) offer.accepted.push(c.id);
    if (offer.accepted.length === 2) return this.startMatch(offer);
    this.sendTo(c.id, { t: 'offer_pending' });
  }

  /**
   * An offer ends without a match. Whoever declined or failed to answer keeps
   * their place at the *back* of the queue plus a short cooldown; a player who
   * accepted goes back to the front and is told the offer fell through.
   */
  private resolveOffer(offerId: string, declinerId: string | null, declinerGone: boolean) {
    const offer = this.offers.get(offerId);
    if (!offer) return;
    this.forgetOffer(offerId);

    if (offer.kind === 'challenge') return this.resolveChallenge(offer, declinerId);

    for (const id of offer.players) {
      const c = this.clients.get(id);
      if (!c) continue;
      c.offerId = null;
      const isDecliner = declinerId === id || (declinerId === null && !offer.accepted.includes(id));
      if (isDecliner) {
        if (declinerGone) continue; // closing connection — onClose removes it
        c.status = 'queued';
        c.cooldownUntil = Date.now() + OFFER_COOLDOWN_MS;
        this.removeFromQueue(id);
        this.queue.push(id);
        // On timeout the non-responder still has the offer dialog open —
        // tell them it lapsed so their client can close it.
        if (declinerId === null) this.sendTo(id, { t: 'offer_cancelled', reason: 'expired' });
      } else {
        c.status = 'queued';
        c.cooldownUntil = 0;
        this.removeFromQueue(id);
        this.queue.unshift(id);
        this.sendTo(id, {
          t: 'offer_cancelled',
          reason: declinerId === null ? 'expired' : 'declined',
        });
      }
    }
    this.broadcastLobby();
    this.sendQueuePositions();
    this.matchmake();
  }

  /**
   * A challenge fell through: nobody is penalised in the queue — both go back
   * to what they were doing. The challenger can't re-ask that player for a bit.
   */
  private resolveChallenge(offer: PendingOffer, declinerId: string | null) {
    const [challengerId, targetId] = offer.players;
    offer.players.forEach((id, i) => {
      const c = this.clients.get(id);
      if (!c) return;
      c.offerId = null;
      c.status = offer.prevStatus[i] === 'queued' && this.queue.includes(id) ? 'queued' : 'idle';
      if (id === declinerId) return; // they chose this — their client already knows
      this.sendTo(id, { t: 'offer_cancelled', reason: declinerId === null ? 'expired' : 'declined' });
    });
    const challenger = this.clients.get(challengerId);
    const target = this.clients.get(targetId);
    if (challenger && target && declinerId !== challengerId) {
      const now = Date.now();
      challenger.challengeBlocks = {
        ...Object.fromEntries(
          Object.entries(challenger.challengeBlocks).filter(([, until]) => until > now)
        ),
        [target.me.tag]: now + CHALLENGE_COOLDOWN_MS,
      };
    }
    this.broadcastLobby();
    this.sendQueuePositions();
    this.matchmake();
  }

  // ── matches ──────────────────────────────────────────────────────────────

  private startMatch(offer: PendingOffer) {
    this.forgetOffer(offer.id);
    const [a, b] = offer.players;
    const ca = this.clients.get(a);
    const cb = this.clients.get(b);
    if (!ca || !cb) return; // someone vanished mid-handshake; onClose cleans up

    const match: Match = {
      id: crypto.randomUUID(),
      seats: [
        { id: a, token: ca.token, me: ca.me, awayUntil: null },
        { id: b, token: cb.token, me: cb.me, awayUntil: null },
      ],
      state: this.room === ROOMS.snakes ? newSnlGame(2, SNL_ONLINE_RULES) : newGame(),
      rematchVotes: new Set(),
      turnDeadline: null,
    };
    this.matches.set(match.id, match);
    this.removeFromQueue(a);
    this.removeFromQueue(b);

    this.startTurnClock(match);
    this.saveMatch(match);
    this.seat(a, match, cb.me, 0);
    this.seat(b, match, ca.me, 1);
    this.broadcastLobby();
    this.sendQueuePositions();
  }

  private seat(id: string, match: Match, opponent: PublicPlayer, side: PlayerId) {
    const c = this.clients.get(id);
    if (!c) return;
    c.status = 'playing';
    c.offerId = null;
    c.matchId = match.id;
    const turnMs = this.turnMsLeft(match);
    const state = match.state;
    this.sendTo(
      id,
      isSnl(state)
        ? { t: 'snl_start', side, opponent, state, turnMs }
        : { t: 'match_start', side, opponent, state: serializeState(state), turnMs }
    );
  }

  private sideOf(m: Match, id: string): PlayerId | -1 {
    return m.seats[0].id === id ? 0 : m.seats[1].id === id ? 1 : -1;
  }

  /** Send to both seats (no-op for a seat whose player is away). */
  private sendMatch(m: Match, msg: ServerMessage) {
    const raw = JSON.stringify(msg);
    for (const s of m.seats) if (!isAway(s)) this.sendRaw(this.sockets.get(s.id), raw);
  }

  // ── turn clock ───────────────────────────────────────────────────────────

  private turnMsLeft(m: Match): number | null {
    return m.turnDeadline === null ? null : Math.max(0, m.turnDeadline - Date.now());
  }

  /** (Re)start the clock for whoever moves now. Paused while a player is away. */
  private startTurnClock(m: Match) {
    const paused = m.state.over || m.seats.some(isAway);
    m.turnDeadline = paused ? null : Date.now() + (isSnl(m.state) ? SNL_TURN_MS : TURN_MS);
  }

  /** The turn ran out: the server moves for the idle player. */
  private playForIdle(m: Match) {
    if (isSnl(m.state)) this.commitRoll(m, true);
    else this.commitMove(m, chooseMove(m.state, 'easy'), true);
  }

  // ── reconnects ───────────────────────────────────────────────────────────

  private findAwaySeat(token: string): { match: Match; side: PlayerId } | null {
    for (const m of this.matches.values()) {
      const side = m.seats.findIndex((s) => isAway(s) && s.token === token);
      if (side !== -1) return { match: m, side: side as PlayerId };
    }
    return null;
  }

  /** Player dropped: keep their seat until `until` (runDue ends the match then), pause the clock. */
  private holdSeat(m: Match, seat: Seat, until: number) {
    seat.awayUntil = until;
    m.turnDeadline = null;
    const other = m.seats[0] === seat ? m.seats[1] : m.seats[0];
    // If both dropped (one flaky network, a blip on the server's side), both
    // seats are held — each player gets their own grace period to come back.
    if (!isAway(other)) {
      this.sendTo(other.id, { t: 'opponent_away', graceMs: Math.max(0, until - Date.now()) });
    }
    this.saveMatch(m);
  }

  /** The same player is back in time: give them their seat and continue. */
  private resumeSeat(id: string, m: Match, side: PlayerId) {
    const seat = m.seats[side];
    seat.awayUntil = null;
    seat.id = id;
    const c = this.clients.get(id);
    if (c) {
      c.status = 'playing';
      c.matchId = m.id;
    }
    const other = m.seats[1 - side];
    this.startTurnClock(m);
    this.saveMatch(m);
    this.seat(id, m, other.me, side);
    if (m.rematchVotes.has(voteKey(other))) {
      this.sendTo(id, { t: 'rematch_requested', by: other.me });
    }
    if (other.awayUntil !== null) {
      // The opponent is still gone too (e.g. after a server restart): the
      // returning player waits for them, clock paused.
      this.sendTo(id, { t: 'opponent_away', graceMs: Math.max(0, other.awayUntil - Date.now()) });
    } else {
      this.sendTo(other.id, { t: 'opponent_back', turnMs: this.turnMsLeft(m) });
    }
  }

  private playMove(c: ClientInfo, edge: Edge) {
    const m = c.matchId ? this.matches.get(c.matchId) : undefined;
    if (!m || m.state.over || isSnl(m.state)) return;
    const side = this.sideOf(m, c.id);
    if (side === -1) return;
    if (m.seats.some(isAway)) {
      this.sendTo(c.id, { t: 'move_rejected', reason: 'opponent_away' });
      return;
    }
    if (m.state.current !== side) {
      this.sendTo(c.id, { t: 'move_rejected', reason: 'not_your_turn' });
      return;
    }
    if (!this.commitMove(m, edge, false)) {
      this.sendTo(c.id, { t: 'move_rejected', reason: 'edge_taken' });
    }
  }

  /** Snakes & Ladders: the player whose turn it is asks the server to roll. */
  private playRoll(c: ClientInfo) {
    const m = c.matchId ? this.matches.get(c.matchId) : undefined;
    if (!m || m.state.over || !isSnl(m.state)) return;
    const side = this.sideOf(m, c.id);
    if (side === -1) return;
    if (m.seats.some(isAway)) {
      this.sendTo(c.id, { t: 'move_rejected', reason: 'opponent_away' });
      return;
    }
    if (m.state.current !== side) {
      this.sendTo(c.id, { t: 'move_rejected', reason: 'not_your_turn' });
      return;
    }
    this.commitRoll(m, false);
  }

  /** Roll for whoever's turn it is, restart the clock and send the new state. */
  private commitRoll(m: Match, auto: boolean) {
    const s = m.state;
    if (!isSnl(s)) return;
    const next = applyRoll(s, rollDice(s.rules.dice));
    if (next === s) return;
    m.state = next;
    this.startTurnClock(m);
    this.saveMatch(m);
    this.sendMatch(m, { t: 'snl_state', state: next, auto, turnMs: this.turnMsLeft(m) });
  }

  /** Apply a validated move, restart the clock and broadcast it. */
  private commitMove(m: Match, edge: Edge, auto: boolean): boolean {
    const s = m.state;
    if (isSnl(s)) return false;
    const result = applyMove(s, edge);
    if (!result) return false;
    m.state = result.next;
    this.startTurnClock(m);
    this.saveMatch(m);
    this.sendMatch(m, {
      t: 'move_applied',
      edge,
      current: m.state.current,
      turn: m.state.turn,
      over: m.state.over,
      auto,
      turnMs: this.turnMsLeft(m),
    });
    return true;
  }

  private resync(c: ClientInfo) {
    const m = c.matchId ? this.matches.get(c.matchId) : undefined;
    if (!m) return;
    const s = m.state;
    const turnMs = this.turnMsLeft(m);
    this.sendTo(
      c.id,
      isSnl(s) ? { t: 'snl_state', state: s, auto: false, turnMs } : { t: 'state', state: serializeState(s), turnMs }
    );
  }

  private rematch(c: ClientInfo) {
    const m = c.matchId ? this.matches.get(c.matchId) : undefined;
    if (!m || !m.state.over) return;
    const side = this.sideOf(m, c.id);
    if (side === -1) return;
    m.rematchVotes.add(voteKey(m.seats[side]));
    const other = m.seats[1 - side];
    if (m.rematchVotes.size < 2) {
      this.saveMatch(m);
      if (!isAway(other)) this.sendTo(other.id, { t: 'rematch_requested', by: c.me });
      return;
    }
    // Both agreed: fresh board, colors swapped (so the other player starts).
    m.state = freshLike(m.state);
    m.rematchVotes.clear();
    m.seats.reverse();
    this.startTurnClock(m);
    this.saveMatch(m);
    m.seats.forEach((s, i) => this.seat(s.id, m, m.seats[1 - i].me, i as PlayerId));
  }

  /** A match is torn down; the remaining player is told why and goes idle. */
  private endMatch(matchId: string, leaverId: string, reason: 'opponent_left' | 'opponent_disconnected') {
    const m = this.matches.get(matchId);
    if (!m) return;
    this.forgetMatch(matchId);
    for (const s of m.seats) {
      const c = this.clients.get(s.id);
      if (!c || c.matchId !== matchId) continue;
      c.matchId = null;
      c.status = 'idle';
      if (s.id !== leaverId && !isAway(s)) this.sendTo(s.id, { t: 'match_ended', reason });
    }
    this.broadcastLobby();
  }
}
