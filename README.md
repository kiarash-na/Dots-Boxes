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
- One [Cloudflare Worker](https://developers.cloudflare.com/workers/) serves the
  page and runs online play (a [Durable Object](https://developers.cloudflare.com/durable-objects/)
  per lobby), with [partysocket](https://github.com/cloudflare/partykit) in the
  browser
- [`cf`](https://developers.cloudflare.com/cf/) and the
  [Cloudflare Vite plugin](https://developers.cloudflare.com/workers/vite-plugin/)
  to develop, build and deploy

## Getting started

You need Node 22.19 or newer (`.nvmrc` has the version used for deploys).

```bash
npm install
npm run dev      # page and online play on http://localhost:3000
```

No Cloudflare account or configuration is needed for this: the online lobby
runs on your machine too.

Open http://localhost:3000 in two browser windows (one can be incognito),
pick the same game and then **Play online** in both, and accept the match
offer when it pops up.

## Scripts

| Command                  | What it does                                    |
| ------------------------ | ----------------------------------------------- |
| `npm run dev`            | Dev server for page and lobby, with HMR         |
| `npm run build`          | Type-check both and build to `.cloudflare/output/` |
| `npm run preview`        | Serve that build locally                        |
| `npm run typecheck`      | Type-check page and Worker                      |
| `npm run lint`           | Run ESLint                                      |
| `npm test`               | All end-to-end tests of online play (see [Testing](#testing)) |
| `npm run deploy`         | Deploy the last build (normally done by Cloudflare, see [Deployment](#deployment)) |
| `npm run deploy:preview` | Build and deploy as a separate preview          |

## How online mode works

Each game has its own lobby, a separate Durable Object (room `global` for
Dots & Boxes, `snakes` for Snakes & Ladders); the Worker refuses any other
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
- **Sleeping:** when nothing happens for about ten seconds the lobby leaves
  memory and costs nothing, while all players stay connected
  ([WebSocket hibernation](https://developers.cloudflare.com/durable-objects/best-practices/websockets/)).
  So nothing lives in memory alone: what belongs to one connection is attached
  to its socket; matches, open offers and the queue are in Durable Object
  storage; and every deadline is a stored timestamp, with one alarm that wakes
  the lobby for the earliest. Measured on the beta (Cloudflare's metrics,
  December 2026): with 6 connections open, awake for 0.6 of 300 seconds.
  Never use `setTimeout` or `setInterval` in the lobby: it would stay awake, and
  billed.
- **Restarts:** after a crash every socket is gone too. The seats of players
  without a socket are then held for 90 seconds like any dropped player's; a
  match whose hold already ran out in the meantime ends.
- **Deploys:** a lobby in use keeps its old code until it sleeps, for at most
  five minutes ([code updates](https://developers.cloudflare.com/durable-objects/deployments/durable-objects-code-updates/)).
  So a new page can briefly talk to an old lobby, and a new lobby finds what
  the old one stored. Keep messages and stored records compatible, or raise
  `v` in `StoredMatch` to drop older matches.
- **Heartbeat:** the client pings every 20s and reconnects on its own when it
  hears nothing for ~45s, so a socket that died silently (laptop sleep,
  network switch) doesn't sit "open" while the seat hold runs out. The
  runtime answers these pings without waking the lobby.
- **Vanished players:** someone whose device dies may look connected for a
  while. Whoever has not pinged for 90 seconds (background tabs ping about once
  a minute) is dropped before players are paired up or challenged, and when
  someone joins. In a match the turn clock plays for them until the connection
  is noticed to be dead.
- **Reconnecting:** the pauses between attempts grow from about a second to a
  minute, and end at once when the network or the player comes back.
- **Seat lost anyway:** if the server can't give a player their seat back,
  the last board stays on screen and they get the same choice — close, find
  another player, or finish that game against the robot.

Anti-abuse measures:

- Server-authoritative move validation (right player, right turn, free edge)
- Snakes & Ladders dice are rolled on the server, never by the client
- Only the known lobby rooms are routed; any other room name gets a 404
- zod schema validation of every incoming message; 8 malformed messages → kick
- Rate limit: 100 messages / 10s per connection
- 60 connection attempts a minute and 20 open connections per visitor (IP
  address, or /64 network for IPv6), 200 connections per lobby. A player
  coming back to a held seat always gets in
- Only the page itself (same address) and localhost may open a WebSocket
- No logins, no chat, no free-text anywhere — a single A–Z letter is the only input
- Challenge rate limits (3/min per sender, 30s per-target cooldown)

### Testing

`npm test` runs all scripts at the same time, each against a dev server of its
own, in about two minutes. `SMOKE_SLOW=1 npm test` adds the long waits.

| Script              | What it covers                                              |
| ------------------- | ----------------------------------------------------------- |
| `test/smoke.mjs`    | Full match, challenges, reconnects, turn timeout, heartbeat, abuse cases |
| `test/snakes.mjs`   | Snakes & Ladders online: server-rolled dice, full game, rematch, reconnect |
| `test/restart.mjs`  | Kills the server mid-match: both players get their game back |
| `test/sleep.mjs`    | The lobby sleeps while everyone is idle, and no deadline is missed |
| `test/limits.mjs`   | Wrong addresses, foreign origins, connection limits         |

The first two also run against a deployed version:
`BASE_URL=https://… node test/smoke.mjs`. Only do that where nobody plays: the
fake players join the real queue.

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
├── fonts.css             Inter, served by our own Worker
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
│   └── ui/               shadcn/ui components in use
├── App.tsx               Routes
└── main.tsx              Entry point

worker/
├── index.ts              Worker entry: health check, origin check, limits, routing
├── lobby.ts              The Lobby Durable Object (presence, queue, matches)
├── schema.ts             Validation of client messages
├── names.ts              Letter validation + random 4-digit tags
└── visitor.ts            Who is connecting, for the limits

test/                     End-to-end tests of online play
public/_headers           Caching and security headers
cloudflare.config.ts      The Worker: name, address, bindings
```

## Adding a game

1. Put its logic in `src/games/<name>/` (pure engine, no React) and its screen
   in `src/pages/`.
2. Add a route in `src/App.tsx` and a card in `src/pages/GameSelect.tsx`.
3. Start the game's own start screen with `ModeMenu` from
   `src/components/GameModes.tsx` (pass `unavailable={['online']}` until it
   has online play) and a `BackButton` to `/`.
4. Online: add a room to `ROOMS` in `src/shared/protocol.ts`, its messages to
   the protocol and `worker/schema.ts`, and branch on the game in
   `worker/lobby.ts` the way Snakes & Ladders does (`isSnl`).

## Deployment

Everything runs on one Cloudflare Worker, `dots-boxes-app`: the page, the font
and online play. There are no environment variables and no secrets.

**Beta.** Cloudflare Workers Builds is connected to this repository and deploys
every push to the branch `claude/cloudflare-beta` (the *Workers Builds:
dots-boxes-app* check on each commit) to
<https://dots-boxes-app.kiarash-na74.workers.dev>. It runs `npm run build` and
then `npm run deploy`.

**Live version.** Until the beta is confirmed, the live site keeps running from
`main` as before: the page on Vercel, the game server as the separate Worker
`dots-boxes`. Merging this branch into `main` ends that setup, because it
removes the `server/` folder and switches Vercel's deployments off
(`vercel.json`). So first let `dots-boxes-app` build from `main` and give it the
final address, then switch off the old Worker and the Vercel project. After
that `vercel.json` can go.

To give the Worker its own domain, add it in `cloudflare.config.ts`
(`domains: ['games.example.com']`). Nothing else needs to change: the page
always connects to the address it was loaded from. `public/_headers` keeps
search engines away from the `workers.dev` address only.

An unknown address gets the page with status 200, not a 404: the games' own
addresses (`/online`, `/tic-tac-toe`, …) exist only in the page's router, which
sends unknown ones to the game picker. Real 404s: unknown lobbies and missing
files (`/assets/*`, `/favicon.ico` and the like, see `cloudflare.config.ts`). `robots.txt` allows everything on purpose: a crawler
must be able to read a page to see its `noindex`.

To deploy by hand:

```bash
npx cf auth login
npm run build && npm run deploy
```

To run your own copy, change `name` and `accountId` in
`cloudflare.config.ts`. The free Workers plan is
enough.
