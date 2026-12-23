// ─── Online client — typed wrapper around the lobby WebSocket ───────────────
// PartySocket reconnects on its own. The pauses in between are ours: they grow
// up to a minute, so a tab that cannot get in does not keep knocking, and end
// early when the network or the player comes back. Every connection carries this
// tab's secret token, so after a drop the server can hand back a held match
// seat: `welcome.resumed` says whether it did. A non-resumed `welcome` means
// the server treats us as brand new.
//
// Heartbeat: a socket can die without the browser noticing (laptop sleep,
// network switch) — it still looks open, so PartySocket never reconnects and
// the server's seat hold runs out. We ping every HEARTBEAT_MS and force a
// reconnect when nothing has arrived for HEARTBEAT_TIMEOUT_MS and a ping
// went unanswered.

const TOKEN_KEY = 'dots-boxes:online-token';

/** Per-tab reconnect secret (survives reloads, not shared across tabs). */
function sessionToken(): string {
  const fresh = () =>
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  try {
    const saved = sessionStorage.getItem(TOKEN_KEY);
    if (saved && /^[A-Za-z0-9-]{16,64}$/.test(saved)) return saved;
    const t = fresh();
    sessionStorage.setItem(TOKEN_KEY, t);
    return t;
  } catch {
    return fresh(); // storage blocked: still resumes within this page
  }
}

import { PartySocket } from 'partysocket';
import type { Edge } from '../game/engine';
import { HEARTBEAT_MS, HEARTBEAT_TIMEOUT_MS, ROOMS } from '../shared/protocol';
import type { ClientMessage, Room, ServerMessage } from '../shared/protocol';

// 'replaced': this tab's session was taken over by another tab — no reconnects.
export type ConnectionStatus = 'connecting' | 'open' | 'closed' | 'replaced';

const HEARTBEAT_TICK_MS = 5_000;
/** Pause before the n-th attempt in a row: about 1 s, then 2, 3, 6, 10 … up to a minute. */
const pauseMs = (attempt: number) =>
  // Random, so that all tabs do not return in step after an outage.
  Math.min(60_000, 1_000 * 1.8 ** (attempt - 1)) * (0.5 + Math.random());
/** A connection that lasted this long was a good one: the pauses start over. */
const STABLE_MS = 5_000;
/** A ping must have gone unanswered at least this long before we give up. */
const PONG_WAIT_MS = 10_000;

export class OnlineClient {
  private socket: PartySocket;
  private messageHandlers = new Set<(msg: ServerMessage) => void>();
  private statusHandlers = new Set<(s: ConnectionStatus) => void>();
  private heartbeat: ReturnType<typeof setInterval>;
  private lastReceived = Date.now(); // anything from the server, pongs included
  private lastPing = 0;
  private unansweredSince: number | null = null; // first ping since lastReceived
  private failures = 0; // connections lost or refused in a row
  private openedAt: number | null = null;
  private endPause: (() => void) | null = null; // set while waiting to try again

  constructor(initial: string, room: Room = ROOMS.dots) {
    const token = sessionToken();
    this.socket = new PartySocket({
      host: window.location.host, // the Worker that serves this page also runs the lobby
      protocol: window.location.protocol === 'https:' ? 'wss' : 'ws',
      party: 'lobby', // the Worker answers at /parties/lobby/<room>
      room, // one lobby per game: everyone playing it sees everyone
      query: async () => {
        await this.pause(); // before every attempt
        return { token, initial };
      },
      minReconnectionDelay: 0,
      maxReconnectionDelay: 0,
      connectionTimeout: 10_000,
    });
    this.socket.addEventListener('open', () => {
      this.heard();
      this.lastPing = Date.now();
      this.openedAt = Date.now();
      this.emitStatus('open');
    });
    this.socket.addEventListener('close', (ev) => {
      if (this.openedAt !== null && Date.now() - this.openedAt >= STABLE_MS) this.failures = 0;
      this.openedAt = null;
      this.failures++;
      if (ev.code === 4409) {
        this.close(); // another tab owns this session now — stop retrying
        this.emitStatus('replaced');
      } else {
        this.emitStatus('closed');
      }
    });
    this.socket.addEventListener('message', (ev) => {
      this.heard();
      if (typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as ServerMessage;
        if (msg.t === 'pong') return; // heartbeat only — nothing for the UI
        this.messageHandlers.forEach((h) => h(msg));
      } catch {
        // malformed server frame — ignore
      }
    });
    this.heartbeat = setInterval(this.checkHeartbeat, HEARTBEAT_TICK_MS);
    window.addEventListener('online', this.retryNow);
    document.addEventListener('visibilitychange', this.retryNow);
  }

  private pause(): Promise<void> {
    if (this.failures === 0) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, pauseMs(this.failures));
      this.endPause = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  /** The network or the player is back: don't sit out a long pause. */
  private retryNow = () => {
    if (document.visibilityState !== 'visible') return;
    this.endPause?.();
    this.endPause = null;
  };

  private heard() {
    this.lastReceived = Date.now();
    this.unansweredSince = null;
  }

  private checkHeartbeat = () => {
    if (this.socket.readyState !== WebSocket.OPEN) return; // PartySocket is on it
    const now = Date.now();
    // Silence alone is no proof: a throttled background tab may simply not
    // have pinged in a while. Reconnect only if a ping also went unanswered.
    if (
      now - this.lastReceived >= HEARTBEAT_TIMEOUT_MS &&
      this.unansweredSince !== null &&
      now - this.unansweredSince >= PONG_WAIT_MS
    ) {
      this.unansweredSince = null;
      this.failures = 0;
      this.socket.reconnect(); // the server hands our held seat back
      return;
    }
    if (now - this.lastPing >= HEARTBEAT_MS) {
      this.lastPing = now;
      this.unansweredSince ??= now;
      this.sendMsg({ t: 'ping' });
    }
  };

  onMessage(h: (msg: ServerMessage) => void): () => void {
    this.messageHandlers.add(h);
    return () => this.messageHandlers.delete(h);
  }

  onStatus(h: (s: ConnectionStatus) => void): () => void {
    this.statusHandlers.add(h);
    return () => this.statusHandlers.delete(h);
  }

  private emitStatus(s: ConnectionStatus) {
    this.statusHandlers.forEach((h) => h(s));
  }

  private sendMsg(msg: ClientMessage) {
    this.socket.send(JSON.stringify(msg));
  }

  enqueue() {
    this.sendMsg({ t: 'enqueue' });
  }
  dequeue() {
    this.sendMsg({ t: 'dequeue' });
  }
  answerOffer(accept: boolean) {
    this.sendMsg({ t: 'offer_response', accept });
  }
  move(edge: Edge) {
    this.sendMsg({ t: 'move', edge });
  }
  requestSync() {
    this.sendMsg({ t: 'sync' });
  }
  rematch() {
    this.sendMsg({ t: 'rematch' });
  }
  leaveMatch() {
    this.sendMsg({ t: 'leave_match' });
  }
  challenge(tag: string) {
    this.sendMsg({ t: 'challenge', tag });
  }
  roll() {
    this.sendMsg({ t: 'roll' });
  }

  close() {
    clearInterval(this.heartbeat);
    window.removeEventListener('online', this.retryNow);
    document.removeEventListener('visibilitychange', this.retryNow);
    this.endPause?.();
    this.socket.close();
  }
}
