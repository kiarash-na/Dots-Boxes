// End-to-end smoke test for the lobby server. Run `npm run dev`
// first, then: `node test/smoke.mjs`
// Exercises: welcome/names, lobby broadcast, FIFO queue, match offers,
// authoritative moves, wrong-turn rejection, full game, rematch + side swap,
// leaving, offer decline order, malformed-message kicks, origin allowlist,
// reconnect-and-resume within the grace period, tab takeover, turn timeout,
// letter + 4-digit-tag identities, direct challenges and their rate limits,
// a browser-style reconnect that reuses partysocket's `_pk` id, both players
// dropping at once, the ping/pong heartbeat, and a kicked client that never
// finishes the close handshake.
// Set SMOKE_SLOW=1 to also wait out the 90s reconnect grace period.
// Surviving a server restart needs a restartable server: see test/restart.mjs.

import http from 'node:http';
import https from 'node:https';

// BASE_URL: the app under test, e.g. https://dots-boxes-app.….workers.dev
const ORIGIN = process.env.BASE_URL ?? 'http://localhost:3000';
const URL = `${ORIGIN.replace(/^http/, 'ws')}/parties/lobby/global`;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function assert(cond, label) {
  if (cond) console.log(`  ✓ ${label}`);
  else {
    failures++;
    console.error(`  ✗ ${label}`);
  }
}

class TestClient {
  // `pk`: a client-chosen connection id, sent like partysocket's `_pk`.
  constructor(tag, origin = ORIGIN, token = null, initial = 'T', pk = null) {
    this.tag = tag;
    this.backlog = [];
    this.waiters = [];
    const q = new URLSearchParams();
    if (pk) q.set('_pk', pk);
    if (token) q.set('token', token);
    if (initial !== null) q.set('initial', initial);
    const url = `${URL}?${q}`;
    this.ws = new WebSocket(url, { headers: { Origin: origin } });
    this.opened = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.closed = new Promise((res) => this.ws.addEventListener('close', res, { once: true }));
    this.ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      const i = this.waiters.findIndex((w) => w.type === msg.t);
      if (i !== -1) {
        const [w] = this.waiters.splice(i, 1);
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        this.backlog.push(msg);
      }
    });
  }
  send(obj) {
    this.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  }
  waitFor(type, timeoutMs = 8000) {
    const i = this.backlog.findIndex((m) => m.t === type);
    if (i !== -1) return Promise.resolve(this.backlog.splice(i, 1)[0]);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`${this.tag}: timeout waiting for "${type}"`)),
        timeoutMs
      );
      this.waiters.push({ type, resolve, timer });
    });
  }
  close() {
    this.ws.close();
  }
}

// Track a board locally: which edges are taken and whose turn it is.
function makeBoard() {
  return { h: new Set(), v: new Set(), current: 0, over: false };
}
function mark(board, edge, current, over) {
  board[edge.orientation].add(`${edge.row},${edge.col}`);
  board.current = current;
  board.over = over;
}
function firstFree(board) {
  for (let r = 0; r <= 9; r++)
    for (let c = 0; c <= 8; c++)
      if (!board.h.has(`${r},${c}`)) return { orientation: 'h', row: r, col: c };
  for (let r = 0; r <= 8; r++)
    for (let c = 0; c <= 9; c++)
      if (!board.v.has(`${r},${c}`)) return { orientation: 'v', row: r, col: c };
  return null;
}

async function main() {
  console.log('— connect & lobby —');
  const a = new TestClient('A', ORIGIN, null, 'k');
  const b = new TestClient('B', ORIGIN, null, 'K');
  await Promise.all([a.opened, b.opened]);
  const [wa, wb] = await Promise.all([a.waitFor('welcome'), b.waitFor('welcome')]);
  assert(wa.me.initial === 'K' && wb.me.initial === 'K', 'chosen letter kept (upper-cased)');
  assert(/^\d{4}$/.test(wa.me.tag) && /^\d{4}$/.test(wb.me.tag), 'both got a 4-digit tag');
  assert(wa.me.tag !== wb.me.tag, `tags are unique (${wa.me.tag} / ${wb.me.tag})`);
  const bad = new TestClient('BADNAME', ORIGIN, null, 'Robert');
  const wbad = await bad.waitFor('welcome');
  assert(wbad.me.initial === '?', 'more than one letter is refused');
  bad.close();

  // Snapshots arrive on every join; wait for one that shows both players.
  let la = await a.waitFor('lobby');
  for (let i = 0; i < 10 && la.players.length < 2; i++) la = await a.waitFor('lobby');
  assert(la.players.length >= 2, 'lobby lists both players');
  assert(la.players.some((p) => p.tag === wa.me.tag), 'lobby contains A');

  console.log('— queue & offer —');
  a.send({ t: 'enqueue' });
  b.send({ t: 'enqueue' });
  const [qa, qb] = await Promise.all([a.waitFor('queue'), b.waitFor('queue')]);
  // Both may get several queue updates; final positions must be 1 and 2.
  const [oa, ob] = await Promise.all([a.waitFor('offer'), b.waitFor('offer')]);
  assert(oa.opponent.tag === wb.me.tag && oa.kind === 'queue', 'A offered B');
  assert(ob.opponent.tag === wa.me.tag, 'B offered A');
  void qa;
  void qb;

  console.log('— decline path —');
  a.send({ t: 'offer_response', accept: true });
  await a.waitFor('offer_pending');
  b.send({ t: 'offer_response', accept: false });
  const oc = await a.waitFor('offer_cancelled');
  assert(oc.reason === 'declined', 'accepter told the offer was declined');

  // Next offer should pair them again after B's cooldown (20s) — too slow for
  // a test, so just verify positions: A front, B back. Queue messages may be
  // stale in the backlog, so read until we see the post-decline ordering.
  let posA = await a.waitFor('queue');
  for (let i = 0; i < 10 && posA.position !== 1; i++) posA = await a.waitFor('queue');
  assert(posA.position === 1, 'declined-against player back at front of queue');

  console.log('— accept & match start —');
  const [oa2, ob2] = await Promise.all([a.waitFor('offer', 30000), b.waitFor('offer', 30000)]);
  void oa2;
  void ob2;
  a.send({ t: 'offer_response', accept: true });
  b.send({ t: 'offer_response', accept: true });
  const [msA, msB] = await Promise.all([a.waitFor('match_start'), b.waitFor('match_start')]);
  assert(msA.side !== msB.side, 'players got opposite sides');
  assert(msA.state.h.length === 90 && msA.state.boxes.length === 81, 'initial state on the wire');

  console.log('— wrong turn rejected —');
  const notCurrent = msA.side === 0 ? b : a; // Red (side 0) moves first
  notCurrent.send({ t: 'move', edge: { orientation: 'h', row: 0, col: 0 } });
  const rej = await notCurrent.waitFor('move_rejected');
  assert(rej.reason === 'not_your_turn', 'server rejected a move on the wrong turn');

  console.log('— full game to completion —');
  const boardA = makeBoard();
  const boardB = makeBoard();
  const playLoop = async (client, board, me) => {
    for (;;) {
      const m = await client.waitFor('move_applied', 15000);
      mark(board, m.edge, m.current, m.over);
      if (m.over) return m;
      if (m.current === me) {
        const edge = firstFree(board);
        await sleep(150); // stay comfortably under the server's rate limit
        client.send({ t: 'move', edge });
      }
    }
  };
  // Kick off: side 0 moves first.
  const starter = msA.side === 0 ? a : b;
  starter.send({ t: 'move', edge: firstFree(msA.side === 0 ? boardA : boardB) });
  const [endA, endB] = await Promise.all([
    playLoop(a, boardA, msA.side),
    playLoop(b, boardB, msB.side),
  ]);
  assert(endA.over && endB.over, 'game played to completion (180 edges)');
  assert(endA.turn === 180, `server counted all edges (turn=${endA.turn})`);

  console.log('— rematch with swapped colors —');
  a.send({ t: 'rematch' });
  const rr = await b.waitFor('rematch_requested');
  assert(rr.by.tag === wa.me.tag, 'opponent notified of rematch request');
  b.send({ t: 'rematch' });
  const [rsA, rsB] = await Promise.all([a.waitFor('match_start'), b.waitFor('match_start')]);
  assert(rsA.side === 1 - msA.side && rsB.side === 1 - msB.side, 'sides swapped on rematch');
  assert(rsA.state.turn === 0, 'fresh board on rematch');

  console.log('— leave match —');
  a.send({ t: 'leave_match' });
  const me2 = await b.waitFor('match_ended');
  assert(me2.reason === 'opponent_left', 'remaining player notified');

  console.log('— offer expiry notifies both non-responders —');
  const e = new TestClient('E');
  const f = new TestClient('F');
  await Promise.all([e.opened, f.opened]);
  await Promise.all([e.waitFor('welcome'), f.waitFor('welcome')]);
  e.send({ t: 'enqueue' });
  f.send({ t: 'enqueue' });
  await Promise.all([e.waitFor('offer'), f.waitFor('offer')]);
  // Neither responds — the offer lapses after OFFER_TTL_MS (15s).
  const [exE, exF] = await Promise.all([
    e.waitFor('offer_cancelled', 20000),
    f.waitFor('offer_cancelled', 20000),
  ]);
  assert(exE.reason === 'expired' && exF.reason === 'expired', 'both told the offer expired');
  e.close();
  f.close();

  console.log('— abuse: malformed messages get you kicked —');
  const evil = new TestClient('EVIL');
  await evil.opened;
  await evil.waitFor('welcome');
  for (let i = 0; i < 10; i++) evil.send('this is not json');
  const closeEv = await evil.closed;
  assert(closeEv.code === 4400, `kicked with 4400 (got ${closeEv.code})`);

  console.log('— abuse: disallowed origin rejected —');
  let originBlocked = false;
  try {
    const bad = new TestClient('BADORIGIN', 'https://evil.example.com');
    await bad.opened;
  } catch {
    originBlocked = true;
  }
  assert(originBlocked, 'handshake from evil.example.com refused');

  a.close();
  b.close();

  await challengeTests();
  await reconnectTests();
  await heartbeatTests();
  await silentKickTest();

  console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
  process.exit(failures === 0 ? 0 : 1);
}

async function challengeTests() {
  console.log('— direct challenges —');
  const cs = ['C1', 'C2', 'C3', 'C4', 'C5'].map((t) => new TestClient(t));
  await Promise.all(cs.map((c) => c.opened));
  const ws = await Promise.all(cs.map((c) => c.waitFor('welcome')));
  const [c1, c2, c3, c4, c5] = cs;

  c1.send({ t: 'challenge', tag: ws[1].me.tag });
  const [o1, o2] = await Promise.all([c1.waitFor('offer'), c2.waitFor('offer')]);
  assert(o1.kind === 'challenge' && o1.fromMe && o1.opponent.tag === ws[1].me.tag, 'challenger sees request sent');
  assert(!o2.fromMe && o2.opponent.tag === ws[0].me.tag, 'target sees who challenges them');
  c2.send({ t: 'offer_response', accept: false });
  const dc = await c1.waitFor('offer_cancelled');
  assert(dc.reason === 'declined', 'challenger told it was declined');

  c1.send({ t: 'challenge', tag: ws[1].me.tag });
  const cd = await c1.waitFor('challenge_failed');
  assert(cd.reason === 'cooldown', 'cannot re-challenge the same player right away');

  for (const [c, w] of [[c3, ws[2]], [c4, ws[3]]]) {
    c1.send({ t: 'challenge', tag: w.me.tag });
    await c.waitFor('offer');
    c.send({ t: 'offer_response', accept: false });
    await c1.waitFor('offer_cancelled');
  }
  c1.send({ t: 'challenge', tag: ws[4].me.tag });
  const rl = await c1.waitFor('challenge_failed');
  assert(rl.reason === 'rate_limited', 'more than 3 challenges a minute are refused');

  c1.send({ t: 'challenge', tag: '0000' });
  const un = await c1.waitFor('challenge_failed');
  assert(un.reason === 'unavailable', 'unknown tag refused');

  c5.send({ t: 'challenge', tag: ws[1].me.tag });
  await c2.waitFor('offer');
  c2.send({ t: 'offer_response', accept: true });
  const [m5, m2] = await Promise.all([c5.waitFor('match_start'), c2.waitFor('match_start')]);
  assert(m5.side !== m2.side && m5.opponent.tag === ws[1].me.tag, 'accepted challenge starts a match');

  c3.send({ t: 'challenge', tag: ws[1].me.tag });
  const busy = await c3.waitFor('challenge_failed');
  assert(busy.reason === 'busy', 'players in a match cannot be challenged');
  cs.forEach((c) => c.close());
  await sleep(300);
}

// Pair two fresh token-carrying clients into a match.
async function tokenMatch(tagA, tagB) {
  const tA = crypto.randomUUID();
  const tB = crypto.randomUUID();
  const x = new TestClient(tagA, ORIGIN, tA);
  const y = new TestClient(tagB, ORIGIN, tB);
  await Promise.all([x.opened, y.opened]);
  const [wx, wy] = await Promise.all([x.waitFor('welcome'), y.waitFor('welcome')]);
  x.send({ t: 'enqueue' });
  y.send({ t: 'enqueue' });
  await Promise.all([x.waitFor('offer'), y.waitFor('offer')]);
  x.send({ t: 'offer_response', accept: true });
  y.send({ t: 'offer_response', accept: true });
  const [mx, my] = await Promise.all([x.waitFor('match_start'), y.waitFor('match_start')]);
  return { x, y, tA, tB, wx, wy, mx, my };
}

async function reconnectTests() {
  console.log('— reconnect within grace resumes the match —');
  const { x, y, tA, wx, mx, my } = await tokenMatch('G', 'H');
  assert(wx.resumed === false, 'fresh connection is not resumed');
  assert(typeof mx.turnMs === 'number' && mx.turnMs > 25000, `turn clock started (${mx.turnMs}ms)`);
  // Red (side 0) plays one line so there is progress to keep.
  const red = mx.side === 0 ? x : y;
  red.send({ t: 'move', edge: { orientation: 'h', row: 0, col: 0 } });
  await Promise.all([x.waitFor('move_applied'), y.waitFor('move_applied')]);

  x.close(); // the server notices the drop and holds the seat
  const away = await y.waitFor('opponent_away');
  assert(away.graceMs === 90000, 'opponent told the seat is held for 90s');
  y.send({ t: 'move', edge: { orientation: 'h', row: 5, col: 5 } });
  const paused = await y.waitFor('move_rejected');
  assert(paused.reason === 'opponent_away', 'moves are paused while opponent is away');

  const x2 = new TestClient('G2', ORIGIN, tA);
  await x2.opened;
  const w2 = await x2.waitFor('welcome');
  assert(w2.resumed === true, 'reconnect with same token is resumed');
  assert(w2.me.tag === wx.me.tag, 'player keeps their letter and tag');
  const ms2 = await x2.waitFor('match_start');
  assert(ms2.side === mx.side, 'player keeps their side');
  assert(ms2.state.turn === 1 && ms2.state.h[0] === 0, 'board progress preserved');
  const back = await y.waitFor('opponent_back');
  assert(typeof back.turnMs === 'number', 'opponent told the player is back, clock resumed');
  void my;

  console.log('— a second tab with the same token takes over —');
  const x3 = new TestClient('G3', ORIGIN, tA);
  await x3.opened;
  const w3 = await x3.waitFor('welcome');
  const kicked = await x2.closed;
  assert(kicked.code === 4409, `old connection closed with 4409 (got ${kicked.code})`);
  assert(w3.resumed === true, 'new tab resumed the seat');
  await x3.waitFor('match_start');

  console.log('— a retry reusing the connection id (as partysocket does) gets back in —');
  // partysocket sends the same `_pk` on every reconnect. When the network
  // drops, the retry can arrive before the server notices the old socket is
  // dead: it must take the seat over, not be closed as the stale connection.
  const pk = crypto.randomUUID();
  const p1 = new TestClient('G4', ORIGIN, tA, 'T', pk);
  await p1.opened;
  await p1.waitFor('match_start');
  await x3.closed;
  const p2 = new TestClient('G5', ORIGIN, tA, 'T', pk); // p1 is still open server-side
  let p2Code = null;
  p2.closed.then((ev) => (p2Code = ev.code));
  await p2.opened;
  const w5 = await p2.waitFor('welcome');
  assert(w5.resumed === true, 'retry with a reused connection id resumes the seat');
  await p2.waitFor('match_start');
  const old = await p1.closed; // the server finally drops the dead socket
  assert(old.code === 4409, `dead socket closed as replaced (got ${old.code})`);
  await sleep(300);
  assert(p2Code === null, 'new connection survives the old one closing');

  console.log('— turn timer plays a random move after 30s —');
  // Board after one red line: it's Blue's turn. Nobody moves.
  const [auto, autoP2] = await Promise.all([
    y.waitFor('move_applied', 40000),
    p2.waitFor('move_applied', 40000),
  ]);
  assert(auto.auto === true, 'server auto-played the timed-out turn');
  assert(auto.turn === 2, 'auto move advanced the game');
  assert(autoP2.turn === 2, 'reconnected player still receives moves');

  if (process.env.SMOKE_SLOW) {
    console.log('— no reconnect within 90s ends the match —');
    p2.close();
    await y.waitFor('opponent_away');
    const gone = await y.waitFor('match_ended', 100000);
    assert(gone.reason === 'opponent_disconnected', 'remaining player told after grace period');
    const x4 = new TestClient('G4', ORIGIN, tA);
    await x4.opened;
    const w4 = await x4.waitFor('welcome');
    assert(w4.resumed === false, 'late reconnect starts fresh');
    x4.close();
  } else {
    p2.close();
  }
  y.close();

  console.log('— both players dropping at once keeps the match for both —');
  // E.g. two windows on one machine that loses its network: neither player
  // may come back to an empty board just because the other dropped too.
  const both = await tokenMatch('J', 'L');
  const redJ = both.mx.side === 0 ? both.x : both.y;
  redJ.send({ t: 'move', edge: { orientation: 'v', row: 3, col: 3 } });
  await Promise.all([both.x.waitFor('move_applied'), both.y.waitFor('move_applied')]);
  both.x.close();
  await both.y.waitFor('opponent_away');
  both.y.close();
  await sleep(300); // let the server notice both drops
  const j2 = new TestClient('J2', ORIGIN, both.tA);
  const wj = await j2.waitFor('welcome');
  assert(wj.resumed === true, 'first player back is resumed');
  const msj = await j2.waitFor('match_start');
  assert(msj.state.turn === 1 && msj.turnMs === null, 'board kept, clock paused');
  const stillAway = await j2.waitFor('opponent_away');
  assert(stillAway.graceMs > 80000 && stillAway.graceMs <= 90000, `told the opponent is still away (${stillAway.graceMs}ms left)`);
  const l2 = new TestClient('L2', ORIGIN, both.tB);
  const wl = await l2.waitFor('welcome');
  assert(wl.resumed === true, 'second player back is resumed too');
  const msl = await l2.waitFor('match_start');
  assert(msl.state.turn === 1 && typeof msl.turnMs === 'number', 'both back: clock running again');
  const backJ = await j2.waitFor('opponent_back');
  assert(typeof backJ.turnMs === 'number', 'first player told the opponent is back');
  j2.send({ t: 'leave_match' });
  await l2.waitFor('match_ended');
  j2.close();
  l2.close();
}

async function heartbeatTests() {
  console.log('— heartbeat: ping is answered with pong —');
  const hb = new TestClient('HB');
  await hb.opened;
  await hb.waitFor('welcome');
  hb.send({ t: 'ping' });
  const pong = await hb.waitFor('pong');
  assert(pong.t === 'pong', 'server answers ping with pong');

  console.log('— heartbeat: pings do not wipe malformed-message strikes —');
  for (let i = 0; i < 7; i++) hb.send('not json'); // 7 strikes, one short of a kick
  hb.send({ t: 'ping' });
  await hb.waitFor('pong');
  hb.send('not json'); // 8th strike
  const kicked = await hb.closed;
  assert(kicked.code === 4400, `still kicked on the 8th strike (got ${kicked.code})`);

  console.log('— heartbeat: pings count toward the rate limit —');
  const flood = new TestClient('FLOOD');
  await flood.opened;
  await flood.waitFor('welcome');
  for (let i = 0; i < 101; i++) flood.send({ t: 'ping' });
  const limited = await flood.closed;
  assert(limited.code === 4429, `101 pings in 10s get you rate limited (got ${limited.code})`);
}

// A raw WebSocket that reads but never answers the server's close frame —
// like a client on a dead network, or a hostile one.
function silentClient() {
  const u = new globalThis.URL(URL.replace(/^ws/, 'http'));
  const key = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64');
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).request({
      hostname: u.hostname,
      port: u.port || undefined,
      path: `${u.pathname}?initial=S`,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': key,
        Origin: ORIGIN,
      },
    });
    req.on('upgrade', (_res, socket) => {
      socket.on('data', () => {}); // never reply — the close stays pending
      socket.on('error', () => {});
      resolve({
        send(text) {
          const payload = Buffer.from(text);
          const mask = Buffer.from(crypto.getRandomValues(new Uint8Array(4)));
          const masked = payload.map((b, i) => b ^ mask[i % 4]);
          socket.write(Buffer.concat([Buffer.from([0x81, 0x80 | payload.length]), mask, masked]));
        },
        destroy: () => socket.destroy(),
      });
    });
    req.on('error', reject);
    req.end();
  });
}

async function silentKickTest() {
  console.log('— a kicked client that never finishes closing cannot break the lobby —');
  const s = await silentClient();
  await sleep(200);
  for (let i = 0; i < 8; i++) s.send('x'); // 8 malformed messages → kicked (4400)
  await sleep(300);
  const fresh = new TestClient('FRESH');
  const res = await Promise.race([
    fresh.waitFor('welcome').then(() => 'welcome'),
    fresh.closed.then((ev) => `closed ${ev.code}`),
  ]);
  assert(res === 'welcome', `new players can still join (${res})`);
  fresh.close();
  s.destroy();
}

main().catch((err) => {
  console.error('smoke test crashed:', err);
  process.exit(1);
});
