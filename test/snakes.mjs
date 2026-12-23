// End-to-end test for Snakes & Ladders online (the 'snakes' room). Run
// `npm run dev` first, then: `node test/snakes.mjs`
// Exercises: separate lobby per game, matchmaking into a snakes match,
// server-rolled dice, wrong-turn rejection, edge moves refused in this room,
// a full game to the finish, rematch with sides swapped, reconnect-and-resume,
// and the turn clock rolling for an idle player.

import { assert, run, sleep, TestClient } from './lib.mjs';

const SLOW = process.env.SMOKE_SLOW === '1';

const player = (tag, room = 'snakes', token = null) =>
  new TestClient(tag, { room, token, initial: tag[0] });

/** Close and wait for the server to notice. */
const leave = (client) => {
  client.close();
  return Promise.race([client.closed, sleep(500)]);
};

const token = () => crypto.randomUUID();

async function pair(ta = token(), tb = token()) {
  const a = player('A1', 'snakes', ta);
  const b = player('B2', 'snakes', tb);
  await Promise.all([a.opened, b.opened]);
  await Promise.all([a.waitFor('welcome'), b.waitFor('welcome')]);
  a.send({ t: 'enqueue' });
  b.send({ t: 'enqueue' });
  await Promise.all([a.waitFor('offer'), b.waitFor('offer')]);
  a.send({ t: 'offer_response', accept: true });
  b.send({ t: 'offer_response', accept: true });
  const [sa, sb] = await Promise.all([a.waitFor('snl_start'), b.waitFor('snl_start')]);
  return { a, b, sa, sb, ta, tb };
}

async function main() {
  console.log('— separate lobbies per game —');
  {
    const dots = player('D1', 'global');
    await dots.opened;
    await dots.waitFor('welcome');
    const snake = player('S1', 'snakes');
    await snake.opened;
    await snake.waitFor('welcome');
    const lobby = await snake.waitFor('lobby');
    assert(!lobby.players.some((p) => p.initial === 'D'), "a Dots & Boxes player isn't in the snakes lobby");
    await Promise.all([leave(dots), leave(snake)]);
  }

  console.log('— matchmaking starts a snakes match —');
  const { a, b, sa, sb, ta } = await pair();
  assert(sa.side !== sb.side, 'players get opposite sides');
  assert(Array.isArray(sa.state.positions) && sa.state.positions.join() === '0,0', 'both tokens start off the board');
  assert(sa.state.rules.dice === 2, 'online plays with two dice');
  assert(typeof sa.turnMs === 'number' && sa.turnMs <= 20_000, 'roll clock is running (≤20s)');

  const bySide = sa.side === 0 ? [a, b] : [b, a];
  console.log('— only the player to move may roll; edges are refused —');
  bySide[1].send({ t: 'roll' });
  const rej = await bySide[1].waitFor('move_rejected');
  assert(rej.reason === 'not_your_turn', 'off-turn roll rejected');
  bySide[0].send({ t: 'move', edge: { orientation: 'h', row: 0, col: 0 } });
  await sleep(200);
  assert(!bySide[0].backlog.some((m) => m.t === 'snl_state'), 'a Dots & Boxes move does nothing here');

  console.log('— server rolls the dice and both players get the same state —');
  bySide[0].send({ t: 'roll' });
  const [r0, r1] = await Promise.all([bySide[0].waitFor('snl_state'), bySide[1].waitFor('snl_state')]);
  assert(JSON.stringify(r0.state) === JSON.stringify(r1.state), 'identical state for both');
  const d = r0.state.last.dice;
  assert(d.length === 2 && d.every((x) => x >= 1 && x <= 6), `two dice rolled (${d.join(' + ')})`);
  assert(r0.state.last.player === 0 && r0.state.turn === 1, 'roll belongs to side 0');

  console.log('— play to the finish —');
  let state = r0.state;
  let rolls = 1;
  while (!state.over && rolls < 2000) {
    const mover = bySide[state.current];
    mover.send({ t: 'roll' });
    const [m] = await Promise.all([bySide[0].waitFor('snl_state'), bySide[1].waitFor('snl_state')]);
    state = m.state;
    rolls++;
  }
  assert(state.over && state.positions[state.winner] === 100, `someone reached 100 after ${rolls} rolls`);
  const winner = state.winner;

  console.log('— roll after the end is ignored; rematch swaps who starts —');
  bySide[0].send({ t: 'roll' });
  await sleep(200);
  assert(!bySide[0].backlog.some((m) => m.t === 'snl_state'), 'no roll after game over');
  a.send({ t: 'rematch' });
  await b.waitFor('rematch_requested');
  b.send({ t: 'rematch' });
  const [na, nb] = await Promise.all([a.waitFor('snl_start'), b.waitFor('snl_start')]);
  assert(na.side === 1 - sa.side && nb.side === 1 - sb.side, 'sides swapped');
  assert(na.state.turn === 0 && !na.state.over, `fresh board (last winner was side ${winner})`);

  console.log('— a dropped player resumes their seat —');
  await leave(a);
  const away = await b.waitFor('opponent_away');
  assert(away.graceMs > 80_000, 'opponent told A is away, seat held');
  const a2 = player('A1', 'snakes', ta);
  await a2.opened;
  const w = await a2.waitFor('welcome');
  assert(w.resumed === true, 'welcome says resumed');
  const back = await a2.waitFor('snl_start');
  assert(back.side === na.side && back.state.turn === 0, 'same side, same board');
  await b.waitFor('opponent_back');

  if (SLOW) {
    console.log('— the clock rolls for an idle player after 20s —');
    const t = await Promise.all([a2.waitFor('snl_state', 25_000), b.waitFor('snl_state', 25_000)]);
    assert(t[0].auto === true && t[0].state.turn === 1, 'server auto-rolled');
  }

  a2.send({ t: 'leave_match' });
  const ended = await b.waitFor('match_ended');
  assert(ended.reason === 'opponent_left', 'leaving ends the match for the other player');
  await Promise.all([leave(a2), leave(b)]);
}

await run(main);
