// Limits: strange addresses, too many connections from one visitor, and too
// many attempts in a minute. Runs its OWN dev server:
//
//   node test/limits.mjs
//
// Port 8793 (LIMITS_PORT=… to change).

import http from 'node:http';
import { assert, OwnServer, run, TestClient } from './lib.mjs';

const server = new OwnServer(Number(process.env.LIMITS_PORT ?? 8793));
const { base } = server;

/** HTTP status of a WebSocket handshake (101 when it is accepted, then closed). */
function handshake(path, origin = base) {
  return new Promise((resolve, reject) => {
    const req = http.request(base + path, {
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64'),
        Origin: origin,
      },
    });
    req.on('upgrade', (_res, socket) => {
      socket.on('error', () => {});
      socket.destroy();
      resolve(101);
    });
    req.on('response', (res) => {
      res.resume();
      resolve(res.statusCode);
    });
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  await server.start();

  console.log('— addresses —');
  const status = async (path) => (await fetch(base + path)).status;
  for (const room of ['%', '%E0%A4%A', 'nope', 'global/extra', '']) {
    assert((await status(`/parties/lobby/${room}`)) === 404, `room "${room}" is a 404`);
  }
  assert((await status('/parties/other/global')) === 404, 'unknown party is a 404');
  assert((await status('/parties/lobby/global')) === 426, 'a plain request to a lobby is a 426');
  for (const path of ['/assets/missing.js', '/favicon.ico', '/apple-touch-icon.png', '/.well-known/x', '/sitemap.xml']) {
    assert((await status(path)) === 404, `${path} is a 404, not the page`);
  }
  assert((await (await fetch(`${base}/robots.txt`)).text()).startsWith('User-agent'), 'robots.txt is a real file');
  assert((await handshake('/parties/lobby/global', 'https://evil.example.com')) === 403, 'foreign origin refused');
  assert((await handshake('/parties/lobby/global', 'null')) === 403, 'opaque origin refused');

  console.log('— at most 20 connections per visitor and lobby —');
  const token = crypto.randomUUID();
  const clients = [new TestClient('0', { base, token })];
  for (let i = 1; i < 20; i++) clients.push(new TestClient(String(i), { base }));
  await Promise.all(clients.map((c) => c.waitFor('welcome')));
  assert((await handshake('/parties/lobby/global')) === 429, 'number 21 is refused');
  assert((await handshake('/parties/lobby/snakes')) === 101, 'the other lobby is not affected');
  const again = new TestClient('again', { base, token });
  assert((await again.waitFor('welcome')).t === 'welcome', 'someone coming back still gets in');
  clients[1].close();
  await clients[1].closed;
  assert((await handshake('/parties/lobby/global')) === 101, 'a free place can be taken');

  console.log('— at most 60 attempts a minute per visitor —');
  let refused = 0;
  for (let i = 0; i < 60; i++) if ((await handshake('/parties/lobby/snakes')) === 429) refused++;
  assert(refused > 0, `attempts beyond the limit get a 429 (${refused} of 60)`);
  clients[2].send({ t: 'sync' });
  clients[2].send({ t: 'enqueue' });
  assert((await clients[2].waitFor('queue')).t === 'queue', 'players who are in are not affected');
  for (const c of [...clients, again]) c.close();
}

await run(main, (crashed) => server.cleanup(crashed));
