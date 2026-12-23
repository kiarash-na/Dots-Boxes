// Sleep test: the lobby leaves memory while nobody does anything, and nobody
// notices. Runs its OWN dev server (it reads that server's log):
//
//   node test/sleep.mjs
//
// The Lobby logs "awake" whenever it is loaded. So: exactly one more "awake"
// after a quiet stretch means it slept, and everything afterwards has to come
// from socket attachments and storage. Port 8792 (SLEEP_PORT=… to change).

import { assert, firstFree, OwnServer, run, sleep, TestClient, tokenMatch } from './lib.mjs';

const server = new OwnServer(Number(process.env.SLEEP_PORT ?? 8792));
const { base } = server;

const wakes = () => [...server.log.matchAll(/lobby global: awake with (\d+) player\(s\), (\d+) match/g)];

async function main() {
  await server.start();
  const { x, y, mx, wx } = await tokenMatch('A', 'B', base);
  const mover = mx.side === 0 ? x : y;
  mover.send({ t: 'move', edge: firstFree(mx.state) });
  await Promise.all([x.waitFor('move_applied'), y.waitFor('move_applied')]);

  // Two more wait in the queue; Q and R get an offer and let it expire (15s),
  // while the lobby sleeps.
  const q = new TestClient('Q', { base });
  const r = new TestClient('R', { base });
  await Promise.all([q.waitFor('welcome'), r.waitFor('welcome')]);
  q.send({ t: 'enqueue' });
  r.send({ t: 'enqueue' });
  await Promise.all([q.waitFor('offer'), r.waitFor('offer')]);
  const offeredAt = Date.now();
  const before = wakes().length;

  console.log('— asleep: an offer still expires after 15s —');
  const [eq] = await Promise.all([q.waitFor('offer_cancelled', 20000), r.waitFor('offer_cancelled', 20000)]);
  const took = Date.now() - offeredAt;
  assert(eq.reason === 'expired' && took > 14000 && took < 17000, `expired after ${took}ms`);
  assert(wakes().length === before + 1, 'the lobby had left memory and came back once');
  const [, players, matches] = wakes().at(-1);
  assert(players === '4' && matches === '1', `it found ${players} players and ${matches} match again`);

  console.log('— asleep: pings are answered without waking it —');
  await sleep(11500);
  const n = wakes().length;
  x.send({ t: 'ping' });
  await x.waitFor('pong');
  await sleep(300);
  assert(wakes().length === n, 'pong, and the lobby still sleeps');

  console.log('— asleep: the turn clock still plays after 30s —');
  const auto = await x.waitFor('move_applied', 20000);
  assert(auto.auto === true && auto.turn === 2, 'server moved for the idle player');
  assert(wakes().length > n, 'the alarm woke it');

  console.log('— awake again: match, identity and queue are all there —');
  await q.waitFor('offer', 20000); // 20s after the first offer lapsed, Q and R are paired again
  const m = wakes().length;
  await sleep(11500);
  x.send({ t: 'sync' });
  const { state } = await x.waitFor('state');
  assert(wakes().length > m, 'slept again');
  assert(state.turn === 2, 'board kept (turn 2)');
  y.close();
  assert((await x.waitFor('opponent_away')).graceMs === 90000, 'a drop is noticed, the seat is held for 90s');
  // Q and R kept their places; one of them leaves, the other moves up.
  r.send({ t: 'dequeue' });
  let place = await q.waitFor('queue');
  while (place.size !== 1) place = await q.waitFor('queue');
  assert(place.position === 1, 'the queue survived');
  q.send({ t: 'challenge', tag: wx.me.tag });
  assert((await q.waitFor('challenge_failed')).reason === 'busy', 'players keep their identity and status');
  for (const c of [x, q, r]) c.close();
}

await run(main, (crashed) => server.cleanup(crashed));
