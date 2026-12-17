# Pen & Paper Games

Classic pen-and-paper and mini board games, all in one place. The home page
is a game picker; each game then offers the same three ways to play — **offline**
(with someone next to you), **online** (with a random player) and **against a
bot** — followed by that game's own settings.

## Games

| Game | Offline (one screen) | vs bot | Online | Route |
| ---- | -------------------- | ------ | ------ | ----- |
| Dots & Boxes | 2 players | easy / medium / hard | ✓ | `/dots-and-boxes`, `/online` |
| Tic-tac-toe | 2 players | easy / medium / hard (unbeatable) | coming soon | `/tic-tac-toe` |
| Snakes & Ladders | 2–4 players | you vs 1–3 bots | ✓ (1 vs 1) | `/snakes-and-ladders`, `/snakes-and-ladders/online` |
| Mensch ärgere dich nicht | 2–4 players | you vs 1–3 bots | coming soon | `/mensch-aergere-dich-nicht` |

**Dots & Boxes** — take turns drawing lines between adjacent dots on a 10×10
grid (81 boxes); close a square to claim it with your initials and go again.
Most boxes wins.

**Tic-tac-toe** — three in a row on a 3 × 3 grid, played as a scored series
where the first move alternates every round.

**Snakes & Ladders** — roll and race to 100; ladders lift you, snakes slide
you down. Setup options: number of players or bots, one or two dice (two by
default), *exact roll to finish* (overshooting 100 bounces you back by the
extra) and *extra roll* on a 6 (one die) or doubles (two dice). Online games
use two dice with both options on. The board has 8 snakes and 8 ladders, none
crossing another.

**Mensch ärgere dich nicht** — the classic cross-shaped race game: get all
four pieces around the 40-square track and into your goal. Every player picks
their own color from nine (yellow, blue, red, green, pink, purple, violet,
black, brown). Played with two dice by default, where each die is its own
move — one piece twice or two pieces once; a 6 on either die brings a piece
out, and doubles roll again. With one die it's the classic rules (a 6 brings
a piece out and rolls again). Land on someone to send them home; you must
clear your start square while pieces are waiting; exact rolls into the goal,
no jumping your own pieces there; with nothing on the board you get three
tries for a 6. Two players sit opposite each other.

**Online play** — no accounts: pick a single letter (plus a random 4-digit
tag), then a live lobby per game, a first-come-first-served queue or direct
challenges, a turn clock (30 s per move in Dots & Boxes, 20 s per roll in
Snakes & Ladders), reconnect within 90 seconds to resume, and a bot game to
keep you busy while you wait.

## Tech stack

- [React 19](https://react.dev) + [TypeScript](https://www.typescriptlang.org)
- [Vite](https://vite.dev) build tooling
- [Tailwind CSS](https://tailwindcss.com) + [shadcn/ui](https://ui.shadcn.com) component library
- [react-router](https://reactrouter.com) for routing
- Online mode: [partyserver](https://github.com/cloudflare/partykit) (open
  source, MIT) on Cloudflare Workers + Durable Objects, with
  [partysocket](https://github.com/cloudflare/partykit) in the browser

## Getting started

```bash
npm install
npm run dev      # frontend on http://localhost:3000
```

For online mode, also run the realtime server locally (no Cloudflare account
or config needed — everything is defaulted for local dev):

```bash
cd server
npm install
npm run dev      # WebSocket server on http://localhost:8787
```

Open http://localhost:3000 in two browser windows (one can be incognito),
pick the same game and then **Play online** in both, and accept the match
offer when it pops up.

## Scripts

| Command           | What it does                          |
| ----------------- | ------------------------------------- |
| `npm run dev`     | Start the dev server with HMR         |
| `npm run build`   | Type-check and build to `dist/`       |
| `npm run preview` | Serve the production build locally    |
| `npm run lint`    | Run ESLint                            |

Server (`cd server` first):

| Command                  | What it does                                    |
| ------------------------ | ----------------------------------------------- |
| `npm run dev`            | Local dev server (wrangler) on port 8787        |
| `npm run typecheck`      | Type-check the server                           |
| `node test/smoke.mjs`    | E2E test: full match, challenges, reconnects, turn timeout, abuse cases (`SMOKE_SLOW=1` also waits out the 90s grace period) |
| `node test/snakes.mjs`   | E2E test for Snakes & Ladders online: server-rolled dice, full game, rematch, reconnect (`SMOKE_SLOW=1` adds the 20s auto-roll) |
| `npm run deploy`         | Deploy to Cloudflare (needs `npx wrangler login`) |

## How online mode works

Each game has its own lobby, a separate Durable Object (room `global` for
Dots & Boxes, `snakes` for Snakes & Ladders); the worker refuses any other
room name. Everything below applies to both. In Snakes & Ladders the client
only asks to roll — the server rolls the dice, so no one can choose a roll.

The lobby lives in a single Durable Object. The server is the **single
authority**: it assigns random 4-digit tags, holds the FIFO queue, sends match
offers (both players must accept within 15s; declining sends you to the back
of the line with a short cooldown), and validates every move with the same
engine the client uses (`game/engine.ts`, `games/snakes/engine.ts`) — clients
request moves, the server accepts or rejects them. No client message is ever
relayed verbatim to anyone.

- **Identity:** each player picks one letter (A–Z); the server adds a random
  4-digit tag (`K #4821`) so players with the same letter can be told apart.
- **Direct challenges:** click *Challenge* next to any idle or queued player in
  the lobby. Limited to 3 requests a minute, and you can't re-ask the same
  player for 30s after they decline or ignore you. A declined challenge never
  costs anyone their place in the queue.
- **Turn clock:** each move has a 30-second limit in Dots & Boxes (the server
  then draws a random line for that player) and each roll 20 seconds in
  Snakes & Ladders (the server then rolls for them).
- **Reconnects:** every tab sends a secret token with its connection. If a
  player drops mid-match, their seat is held for 90 seconds (the clock pauses);
  coming back in time — even after a page reload — restores the same board,
  side and identity. If both players drop at once, each gets their own 90
  seconds. After 90 seconds the remaining player chooses to close, find
  another player, or continue the same game against the robot.
- **Server restarts:** a deploy or runtime restart wipes the Durable Object's
  memory, so live matches (board, seats, identities, rematch votes, absolute
  deadlines) are written to Durable Object storage on every change and
  restored on start-up. Every socket is gone after a restart, so restored
  seats are held for 90 seconds like any dropped player's; a match whose hold
  already ran out while the server was down is discarded.
- **Heartbeat:** the client pings every 20s and reconnects on its own when it
  hears nothing for ~45s, so a socket that died silently (laptop sleep,
  network switch) doesn't sit "open" while the seat hold runs out.
- **Seat lost anyway:** if the server can't give a player their seat back,
  the last board stays on screen and they get the same choice — close, find
  another player, or finish that game against the robot.

Anti-abuse measures:

- Server-authoritative move validation (right player, right turn, free edge)
- Snakes & Ladders dice are rolled on the server, never by the client
- Only the known lobby rooms are routed; any other room name gets a 404
- zod schema validation of every incoming message; 8 malformed messages → kick
- Rate limit: 100 messages / 10s per connection
- Origin allowlist on the WebSocket handshake (`ALLOWED_ORIGINS`)
- No logins, no chat, no free-text anywhere — a single A–Z letter is the only input
- Challenge rate limits (3/min per sender, 30s per-target cooldown)

Testing the server (from `server/`): with `npm run dev` running,
`node test/smoke.mjs` covers matches, challenges, reconnects, the heartbeat and
abuse cases, and `node test/snakes.mjs` covers Snakes & Ladders online. `node test/restart.mjs` needs no running server: it starts its
own `wrangler dev` (port 8791, throwaway storage), kills and restarts it
mid-match, and checks both players get their game back.

## Project structure

```
src/
├── game/engine.ts        Pure game logic: state, moves, scoring (no React)
├── game/bot.ts           Bot strategies (easy / medium / hard)
├── games/tictactoe/      Tic-tac-toe: engine, minimax bot, SVG board
├── games/snakes/         Snakes & Ladders: engine (also run by the server), SVG
│                         board, dice, setup screen, local-game + animation hooks
├── games/mensch/         Mensch ärgere dich nicht: engine, bot, board geometry,
│                         SVG board, setup screen (colors), local-game + animation hooks
├── shared/               Protocol, rooms + state (de)serialization, used by client AND server
├── net/client.ts         Typed WebSocket client (auto-reconnect)
├── hooks/useBotGame.ts   Casual bot game while waiting in the queue
├── pages/GameSelect.tsx  Home page: pick a game
├── pages/DotsAndBoxes.tsx  Dots & Boxes offline / bot game screen
├── pages/Online.tsx      Dots & Boxes online: lobby, queue, matchmaking, live matches
├── pages/TicTacToe.tsx   Tic-tac-toe start screen and series
├── pages/SnakesAndLadders.tsx  Snakes & Ladders local game (people and bots)
├── pages/SnakesOnline.tsx      Snakes & Ladders online lobby and matches
├── pages/MenschAergereDichNicht.tsx  Mensch ärgere dich nicht local game (people and bots)
├── components/
│   ├── online/           Lobby panel, match-offer dialog, turn timer (shared by all games)
│   ├── GameModes.tsx     Shared mode menu (offline / online / bot) + back links
│   ├── StartScreen.tsx   Dots & Boxes mode picker + player-name entry
│   ├── Board.tsx         Interactive SVG board
│   ├── Scoreboard.tsx    Live scores and turn indicator
│   ├── GameOver.tsx      Winner panel with rematch
│   └── ui/               shadcn/ui component library
├── App.tsx               Routes
└── main.tsx              Entry point

server/
├── src/index.ts          Worker entry: origin allowlist, routing
├── src/lobby.ts          The Lobby Durable Object (presence, queue, matches)
├── src/names.ts          Letter validation + random 4-digit tags
├── wrangler.jsonc        Cloudflare config
├── test/smoke.mjs        E2E smoke test
└── test/snakes.mjs       E2E test for Snakes & Ladders online
```

## Adding a game

1. Put its logic in `src/games/<name>/` (pure engine, no React) and its screen
   in `src/pages/`.
2. Add a route in `src/App.tsx` and a card in `src/pages/GameSelect.tsx`.
3. Start the game's own start screen with `ModeMenu` from
   `src/components/GameModes.tsx` (pass `unavailable={['online']}` until it
   has online play) and a `BackButton` to `/`.
4. Online: add a room to `ROOMS` in `src/shared/protocol.ts`, its messages to
   the protocol and `server/src/schema.ts`, and branch on the game in
   `server/src/lobby.ts` the way Snakes & Ladders does (`isSnl`).

## Deployment

Both halves deploy themselves on every push to `main`:

- **Frontend:** the Vercel project builds and publishes the site (the
  *Vercel* status on each commit).
- **Realtime server:** the `dots-boxes` Worker is connected to this repository
  through Cloudflare Workers Builds and deploys a new production version (the
  *Workers Builds: dots-boxes* check on each commit).

The two deploy independently, so they can briefly be out of step. The client
keeps working with an older server: the Snakes & Ladders online page notices
a server without Snakes & Ladders support and shows a notice instead of a
match.

To set this up from scratch, or to deploy by hand:

### Realtime server (Cloudflare)

1. Create a free [Cloudflare](https://cloudflare.com) account, then
   `cd server && npx wrangler login`.
2. In `server/wrangler.jsonc`, set `ALLOWED_ORIGINS` to your frontend's
   origin (comma-separated if several).
3. `npm run deploy` (or connect this repository to the Worker in the
   Cloudflare dashboard with Workers Builds) — note the printed URL
   (`https://dots-boxes-server.<your-subdomain>.workers.dev`).

The free Workers plan (which includes Durable Objects) is more than enough —
no paid plan needed.

### Frontend (Vercel)

1. Go to [vercel.com/new](https://vercel.com/new) and import this GitHub repo.
2. Add an environment variable: **`VITE_WS_HOST`** =
   `dots-boxes-server.<your-subdomain>.workers.dev` (host only — no `https://`,
   no trailing slash; the client picks `wss://` automatically).
3. Deploy. (`npm run build`, output `dist` — auto-detected.)

`vercel.json` includes an SPA rewrite so client-side routes resolve to
`index.html` on refresh or deep link.

| Variable          | Where                    | Value                                        |
| ----------------- | ------------------------ | -------------------------------------------- |
| `VITE_WS_HOST`    | Vercel project env vars  | Your workers.dev host (no protocol)          |
| `ALLOWED_ORIGINS` | `server/wrangler.jsonc`  | Your Vercel origin, e.g. `https://….vercel.app` |

Locally neither is needed: the client defaults to `localhost:8787` and the
server allows all localhost origins.
