// Shared by the end-to-end scripts: a fake player, checks, and a server that
// a script can start and kill itself.

import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** The app under test, e.g. BASE_URL=https://dots-boxes-app.….workers.dev */
export const BASE_URL = process.env.BASE_URL ?? 'http://localhost:3000';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
export function assert(cond, label) {
  if (cond) console.log(`  ✓ ${label}`);
  else {
    failures++;
    console.error(`  ✗ ${label}`);
  }
}

/** Run a script's main function, print the verdict and exit. */
export async function run(main, cleanup = async () => {}) {
  let crashed = false;
  try {
    await main();
  } catch (err) {
    crashed = true;
    console.error('test crashed:', err);
  }
  await cleanup(crashed);
  const ok = !crashed && failures === 0;
  console.log(ok ? '\nALL PASS' : `\n${crashed ? 'CRASHED' : `${failures} FAILURE(S)`}`);
  process.exit(ok ? 0 : 1);
}

export class TestClient {
  /**
   * `token`: the tab's reconnect secret. `initial`: the chosen letter, null to
   * send none. `pk`: a client-chosen connection id, like partysocket's `_pk`.
   * `pings: false`: a player who vanished without closing the connection.
   */
  constructor(
    tag,
    { base = BASE_URL, room = 'global', origin = base, token = null, initial = 'T', pk = null, pings = true } = {}
  ) {
    this.tag = tag;
    this.backlog = [];
    this.waiters = [];
    const q = new URLSearchParams();
    if (pk) q.set('_pk', pk);
    if (token) q.set('token', token);
    if (initial !== null) q.set('initial', initial);
    this.ws = new WebSocket(`${base.replace(/^http/, 'ws')}/parties/lobby/${room}?${q}`, {
      headers: { Origin: origin },
    });
    this.opened = new Promise((res, rej) => {
      this.ws.addEventListener('open', res, { once: true });
      this.ws.addEventListener('error', rej, { once: true });
    });
    this.opened.catch(() => {}); // only a failure for whoever waits for it
    // Like the page does. Their pongs are dropped below unless someone waits for one.
    const heartbeat = pings && setInterval(() => this.ws.readyState === 1 && this.send({ t: 'ping' }), 20000);
    this.ws.addEventListener('close', () => clearInterval(heartbeat), { once: true });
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
      } else if (msg.t !== 'pong') {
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

/** Pair two fresh token-carrying players into a Dots & Boxes match. */
export async function tokenMatch(tagA, tagB, base = BASE_URL) {
  const tA = crypto.randomUUID();
  const tB = crypto.randomUUID();
  const x = new TestClient(tagA, { base, token: tA, initial: 'R' });
  const y = new TestClient(tagB, { base, token: tB, initial: 'S' });
  const [wx, wy] = await Promise.all([x.waitFor('welcome'), y.waitFor('welcome')]);
  x.send({ t: 'enqueue' });
  y.send({ t: 'enqueue' });
  await Promise.all([x.waitFor('offer'), y.waitFor('offer')]);
  x.send({ t: 'offer_response', accept: true });
  y.send({ t: 'offer_response', accept: true });
  const [mx, my] = await Promise.all([x.waitFor('match_start'), y.waitFor('match_start')]);
  return { x, y, tA, tB, wx, wy, mx, my };
}

/** First free line on a wire-format board. */
export function firstFree(state) {
  const h = state.h.indexOf(-1);
  if (h !== -1) return { orientation: 'h', row: Math.floor(h / 9), col: h % 9 };
  const v = state.v.indexOf(-1);
  return { orientation: 'v', row: Math.floor(v / 10), col: v % 10 };
}

/** A dev server of our own on throwaway storage, which survives a restart of it. */
export class OwnServer {
  log = '';
  #process = null;
  #stateDir = mkdtempSync(join(tmpdir(), 'dots-lobby-'));

  constructor(port) {
    this.port = port;
    this.base = `http://localhost:${port}`;
  }

  async start() {
    const p = spawn('npx', ['vite', '--port', String(this.port), '--strictPort'], {
      cwd: join(dirname(fileURLToPath(import.meta.url)), '..'),
      env: { ...process.env, LOBBY_STATE_DIR: this.#stateDir },
      detached: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    this.#process = p;
    p.stdout.on('data', (d) => (this.log += d));
    p.stderr.on('data', (d) => (this.log += d));
    for (let i = 0; i < 240 && p.exitCode === null; i++) {
      try {
        if ((await fetch(`${this.base}/health`)).ok) return;
      } catch {
        // not up yet
      }
      await sleep(250);
    }
    throw new Error(`the server did not start:\n${this.log}`);
  }

  /** Kill the server (and its workerd) — every socket dies, memory is gone. */
  async stop() {
    const p = this.#process;
    this.#process = null;
    if (!p || p.exitCode !== null) return;
    const exited = new Promise((r) => p.once('exit', r));
    for (const signal of ['SIGTERM', 'SIGKILL']) {
      try {
        process.kill(-p.pid, signal); // the whole process group
      } catch {
        // already gone
      }
      await Promise.race([exited, sleep(10000)]);
    }
    for (let i = 0; i < 40; i++) {
      try {
        await fetch(`${this.base}/health`);
      } catch {
        return; // port is free
      }
      await sleep(250);
    }
  }

  /** For run(): stop, show the log if something broke, remove the storage. */
  async cleanup(crashed) {
    await this.stop();
    if (crashed) console.error(this.log.split('\n').slice(-30).join('\n'));
    rmSync(this.#stateDir, { recursive: true, force: true });
  }
}
