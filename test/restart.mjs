// Restart test: live matches survive a server restart (deploy, runtime
// update, eviction) — the Lobby Durable Object loses its memory but not its
// storage. This script runs its OWN dev server (it has to kill it), with a
// throwaway state directory, so it does not touch your dev server:
//
//   node test/restart.mjs
//
// Port 8791 by default (RESTART_PORT=… to change). It plays part of two
// matches — one with both players connected, one where a player had already
// dropped — kills the server mid-match, starts it again on the same storage and
// checks every player gets `welcome.resumed=true`, the same identity, side
// and board, and that play continues. SMOKE_SLOW=1 also checks that a match
// whose seats ran out while the server was down is dropped (takes ~2 min).

import { assert, firstFree, OwnServer, run, sleep, TestClient, tokenMatch } from './lib.mjs';

const server = new OwnServer(Number(process.env.RESTART_PORT ?? 8791));
const { base } = server;

/** Play `n` moves (whoever's turn it is), return the authoritative board. */
async function play({ x, y, mx }, n) {
  for (let i = 0; i < n; i++) {
    x.send({ t: 'sync' });
    const { state } = await x.waitFor('state');
    const mover = state.current === mx.side ? x : y;
    mover.send({ t: 'move', edge: firstFree(state) });
    await Promise.all([x.waitFor('move_applied'), y.waitFor('move_applied')]);
  }
  x.send({ t: 'sync' });
  return (await x.waitFor('state')).state;
}

const sameBoard = (a, b) =>
  JSON.stringify([a.h, a.v, a.boxes, a.current, a.turn, a.over]) ===
  JSON.stringify([b.h, b.v, b.boxes, b.current, b.turn, b.over]);

/** Reconnect with a token and check the seat comes back as it was. */
async function comeBack(label, token, was, board) {
  const c = new TestClient(label, { base, token, initial: 'Z' }); // a different letter: identity is the server's
  const w = await c.waitFor('welcome', 15000);
  assert(w.resumed === true, `${label}: welcome.resumed=true after the restart`);
  assert(
    w.me.initial === was.welcome.me.initial && w.me.tag === was.welcome.me.tag,
    `${label}: same identity (${w.me.initial} #${w.me.tag})`
  );
  const ms = await c.waitFor('match_start');
  assert(ms.side === was.start.side, `${label}: same side`);
  assert(sameBoard(ms.state, board), `${label}: same board (turn ${ms.state.turn})`);
  return { c, w, ms };
}

// ── the test ────────────────────────────────────────────────────────────────

async function main() {
  await server.start();

  console.log('— before the restart —');
  const live = await tokenMatch('A', 'B', base); // both connected when the server dies
  const liveBoard = await play(live, 5);
  assert(liveBoard.turn === 5, 'match A/B in progress (5 lines drawn)');

  const half = await tokenMatch('C', 'D', base); // C had already dropped
  const halfBoard = await play(half, 2);
  half.x.close();
  await half.y.waitFor('opponent_away');
  const cDroppedAt = Date.now();
  assert(halfBoard.turn === 2, 'match C/D in progress, C dropped before the restart');
  await sleep(4000); // so a hold wrongly restarted at restore time would show

  console.log('— restart the server mid-match —');
  await server.stop();
  await Promise.all([live.x.closed, live.y.closed, half.y.closed]);
  assert(true, 'server killed: every socket closed');
  await server.start();

  console.log('— both players come back to the same game —');
  const a = await comeBack('A', live.tA, { welcome: live.wx, start: live.mx }, liveBoard);
  assert(a.ms.turnMs === null, 'A: clock paused while B is still away');
  const awayB = await a.c.waitFor('opponent_away');
  assert(awayB.graceMs > 60000 && awayB.graceMs <= 90000, `A: told B's seat is held (${awayB.graceMs}ms)`);
  a.c.send({ t: 'move', edge: firstFree(liveBoard) });
  const paused = await a.c.waitFor('move_rejected');
  assert(paused.reason === 'opponent_away', 'A: no moves until B is back');

  const b = await comeBack('B', live.tB, { welcome: live.wy, start: live.my }, liveBoard);
  assert(typeof b.ms.turnMs === 'number', 'B: both back, turn clock running');
  const backB = await a.c.waitFor('opponent_back');
  assert(typeof backB.turnMs === 'number', 'A: told B is back');

  const mover = liveBoard.current === live.mx.side ? a.c : b.c;
  mover.send({ t: 'move', edge: firstFree(liveBoard) });
  const [ma, mb] = await Promise.all([a.c.waitFor('move_applied'), b.c.waitFor('move_applied')]);
  assert(ma.turn === 6 && mb.turn === 6, 'play continues after the restart (turn 6)');

  const newcomer = new TestClient('N', { base, token: crypto.randomUUID() });
  const wn = await newcomer.waitFor('welcome');
  const held = [live.wx, live.wy, half.wx, half.wy].map((w) => w.me.tag);
  assert(wn.resumed === false && !held.includes(wn.me.tag), `a new player gets a fresh, unused tag (${wn.me.tag})`);
  newcomer.close();

  console.log('— a seat that was already held keeps its original deadline —');
  const d = await comeBack('D', half.tB, { welcome: half.wy, start: half.my }, halfBoard);
  const awayC = await d.c.waitFor('opponent_away');
  const left = 90000 - (Date.now() - cDroppedAt);
  assert(
    awayC.graceMs <= left + 500,
    `D: C's hold was not restarted (${awayC.graceMs}ms left, at most ~${left}ms)`
  );
  const c = await comeBack('C', half.tA, { welcome: half.wx, start: half.mx }, halfBoard);
  await d.c.waitFor('opponent_back');
  assert(true, 'C back in time: D told the game continues');

  if (process.env.SMOKE_SLOW) {
    console.log('— a match whose seats expired while the server was down is dropped —');
    // Both connected, turn clock running: the latest the old server can have
    // died is the turn deadline (≤30s away), plus the 90s grace.
    await play({ x: a.c, y: b.c, mx: live.mx }, 1);
    await server.stop();
    console.log('  (server down for 125s)');
    await sleep(125000);
    await server.start();
    const late = new TestClient('A-late', { base, token: live.tA });
    const wl = await late.waitFor('welcome', 15000);
    assert(wl.resumed === false, 'late reconnect after the hold ran out starts fresh');
    late.close();
  }

  for (const cl of [a.c, b.c, d.c, c.c]) cl.close();
}

await run(main, (crashed) => server.cleanup(crashed));
