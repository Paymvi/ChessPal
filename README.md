# ChessPal

**Play chess against a world-class engine, with a built-in tutor that explains every move in plain English.**

![React 19](https://img.shields.io/badge/React-19-149ECA?logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.9-3178C6?logo=typescript&logoColor=white)
![Stockfish 19](https://img.shields.io/badge/Stockfish-19%20WebAssembly-654FF0?logo=webassembly&logoColor=white)
![OpenAI](https://img.shields.io/badge/OpenAI-Structured%20Outputs-412991?logo=openai&logoColor=white)
![Tests](https://img.shields.io/badge/tests-343%20passing-2E7D32?logo=vitest&logoColor=white)
![Vercel](https://img.shields.io/badge/deploy-Vercel-000000?logo=vercel&logoColor=white)

![ChessPal: the tutor explains the position, grades your last move and recommends the next one](.github/readme/tutor-explanation.png)

---

## What is ChessPal?

ChessPal is a website where you play chess and get coaching **during** the game, not after it.

Most chess learning happens away from the board (lessons, videos, puzzles) or once the game is over (post-game analysis). ChessPal helps at the moment you're actually deciding what to play. Press **Get Hint** at any point and the tutor tells you:

- **What's going on** in the position, in plain language
- **How good your last move was** (Best, Excellent, Good, Inaccuracy, Mistake or Blunder)
- **What to think about next**, and the best move with the reason behind it

It works in any modern web browser, on a computer or a phone, with nothing to install and no account.

## How it works, in plain English

ChessPal splits the job between three parts, each doing what it's good at:

| | Part | What it does | Why |
|---|---|---|---|
| 1 | **Stockfish**, a chess engine | Calculates the best moves and who is winning | It is far stronger than any human, but it only speaks in numbers and notation |
| 2 | **An AI language model** | Turns Stockfish's verified analysis into a friendly explanation at your level | It explains well, but on its own it is bad at calculating chess and can make things up |
| 3 | **A fact checker** | Checks every move, piece and claim in the explanation against the engine's analysis before you see it | So the tutor never shows you advice that contradicts the engine |

> **Stockfish calculates. The AI explains. Code checks.**

If an explanation fails the check, the AI gets one chance to fix it. If it fails again, ChessPal shows a simpler explanation written directly from the engine's data, so you always get correct information.

---

## Screenshots

| Full app: tutor, game setup and move history | On a phone |
|---|---|
| ![The full ChessPal page with the tutor panel, game setup options and move history](.github/readme/full-app.png) | ![ChessPal on a 375 px phone screen](.github/readme/mobile.png) |

Choose **your level** (New to chess, Beginner, Intermediate or Advanced) and the tutor changes how much it gives away and how it explains. Choose **the opponent's strength** from six levels, from a beginner-friendly Stockfish that makes frequent mistakes up to full strength.

---

## Project Highlights

- **Runs entirely in the browser.** The Stockfish chess engine is compiled to WebAssembly and runs in a background Web Worker, so the board never freezes and the game works on Windows, Mac, Linux, iPhone and Android with no server-side engine.
- **AI that is checked, not trusted.** The language model never decides a move, a grade or an evaluation. The server rebuilds the game itself, computes the facts with code, and a fact checker validates every explanation before it reaches the player.
- **Measured reliability.** In a live evaluation of 350 tutor requests across 119 positions, first-try acceptance went from **47.4% to 94.3%** and fallbacks dropped from **22.9% to 0%** after fixing the fact checker's root causes. Switching to `gpt-6-luna` then raised first-try acceptance to **98.0%** with zero fallbacks, at about half the response time and a quarter of the cost. Full methodology: [TUTOR_RELIABILITY_REPORT.md](TUTOR_RELIABILITY_REPORT.md).
- **343 automated tests** across chess rules, the engine, the tutor server and the UI, plus a real-browser test that plays a game on desktop and phone screen sizes.
- **Reliable engine management.** One search at a time, timeouts at every stage, clean cancellation, and automatic recovery if the engine crashes or hangs.
- **Accessible.** Full keyboard play, screen-reader labels for every square, spoken move announcements, and grade labels that don't rely on colour alone.
- **Safe by design.** The OpenAI key never reaches the browser, every request is validated and rate-limited, and the app still works without any AI configured.

---

## From Capstone to Current Version

ChessPal started in **2025** as a capstone project for CS 465 (Full Stack Development) at SNHU, built by **Chelsea Alysson Ongjoco** and **Ishmael Kwayisi** using agile practices. In **2026**, Chelsea audited that prototype and rebuilt it into the current cross-platform version.

![ChessPal 2025 architecture, with the problems found in the 2026 audit marked in red](.github/readme/architecture-2025.png)

| | 2025 prototype | 2026 version |
|---|---|---|
| Where it runs | Windows only (the server launched `stockfish.exe` for every request) | Any modern browser, desktop and mobile |
| Chess rules | Hand-written; no castling, en passant or promotion | chess.js, complete rules, shared by browser and server |
| AI advice | Two AI calls per hint, asked to grade moves itself, with no checking | One AI call with verified facts, then a fact checker and a safe fallback |
| Testing | Manual, by reading logs | 343 automated tests, a browser test and a live reliability evaluation |
| Hosting | Express server on Render | Static site plus one serverless function on Vercel |

The full audit and redesign are documented in [CHESSPAL_OVERHAUL_REPORT.md](CHESSPAL_OVERHAUL_REPORT.md). The original 2025 design documents are in [docs/2025/](docs/2025/).

---

# Technical Documentation

The rest of this page is for developers: how the tutor pipeline works, the design decisions, and how to run, test and deploy the project.

## Features in Detail

- **Play against Stockfish** with six strength levels, from *Beginner* (Stockfish Skill Level 0) to unrestricted *Maximum*. Play as White, Black or a random colour.
- **Engine-verified AI tutor** on demand: a position summary, a grade for your last move, your opponent's threats, guidance for your next move, and the engine's best move with an explanation.
- **Four tutor levels** (New to chess / Beginner / Intermediate / Advanced) that change how much help you get and how it's explained.
- **Move grading** (Best, Excellent, Good, Inaccuracy, Mistake, Blunder, Forced) computed from engine evaluations, not from AI opinion.
- **Complete chess rules** via [chess.js](https://github.com/jhlywa/chess.js): castling, en passant, promotion and underpromotion (with a picker), check, checkmate, stalemate, threefold repetition, the fifty-move rule and insufficient material.
- **Works without an API key.** If the AI isn't configured or is unavailable, the tutor falls back to explanations generated directly from the engine data.
- **Accessible:** keyboard play (arrow keys + Enter), screen-reader labels for every square, live move announcements, optional spoken announcements, visible focus, and non-colour cues for move grades.
- **Responsive:** the board scales down to 320 px phone screens with touch input.
- Legal-move highlights, last-move and check highlighting, board coordinates and move history.
- Settings are remembered in your browser. No account needed.

---

## How the AI Tutor Works

When you press **Get Hint**:

```text
1. Stockfish (full strength, in your browser) analyses the current position:
   depth 18, top 3 candidate lines (MultiPV), centipawn or mate scores.
2. If you've made a move, Stockfish also analyses the position before it,
   so your move can be graded.
3. The browser sends the move list + raw engine lines to /api/tutor.
4. The server REPLAYS the whole game with chess.js and rejects anything inconsistent:
   illegal moves, wrong turn, finished games, engine lines that aren't legal in the position.
5. Deterministic code computes the facts: SAN for every move, the best move, the evaluation
   from your perspective, the grade for your last move, material, pieces left undefended,
   checks, mate-in-one, opponent threats, castling / en passant / promotion availability,
   pawn structure and king safety — plus a piece list, development status for both sides,
   what each candidate move does (develops a knight, castles, opens a bishop's diagonal,
   attacks or protects a piece) and how much material the engine line actually nets.
6. The language model receives those facts as data and returns a strict JSON object
   (OpenAI Structured Outputs) containing only explanation text.
7. A fact checker cross-checks the text against the verified data. On failure the model
   gets one retry with the checker's feedback; after that ChessPal shows the
   deterministic explanation instead.
8. The browser validates the response schema, confirms it is for the current position,
   and displays it.
```

**What the language model never does:** choose the best move, convert notation, compute evaluations, decide the move grade, or decide how much to reveal. Those are all deterministic.

### Tutor safety: how hallucinations are kept away from the player

The fact checker ([server/narrativeValidator.ts](server/narrativeValidator.ts)) first works out what each piece of notation in the text *means* ([server/moveReferences.ts](server/moveReferences.ts)): a move ("Play Nf3", "...e5", "push d4", "castle kingside"), a piece name ("your Nf3 knight"), or just a square ("pressure on f7", "the d4 square", "the a1–h8 diagonal"). It then rejects an explanation if it:

- mentions a move that isn't legal in any position under discussion and isn't part of a verified engine line, recent history, a computed threat or a legal idea for the opponent
- describes a move in words that isn't possible ("move the bishop from c1 to g5" through its own pawn)
- recommends any move other than Stockfish's best move, or brings the player's own unverified plans into the best-move explanation
- describes a piece "on" a square where no such piece stands, or with the wrong colour ("your bishop on c4" when it's the opponent's); a hypothetical placement ("a knight on d5 would…") must at least be reachable
- writes a check (+) or mate (#) mark on a move that doesn't give check or mate
- mentions checkmate when no mate exists in the data (plain denials such as "there is no forced mate" are fine), or claims "mate in N" for an N the engine didn't report
- says a move "wins a pawn / the queen / material" when the engine line doesn't actually net that much (an exchange, or a pawn the line wins back, is not "winning" it)
- claims a material edge when material is level, or writes numeric evaluations itself
- reveals the best move to Intermediate or Advanced players before they ask (Advanced may compare it inside a neutral list of engine candidates)
- contradicts the move grade (for example, calling a "Good" move a blunder)

Theme tags the data can't support are dropped silently, and there are at most five. A piece is only tagged **hanging piece** when it is undefended and the engine's best move wins it; a piece that is merely attacked is tagged **piece under attack**.

If the first answer fails, the model gets one retry with the specific problems, a short "how to fix it" note per rule and its own previous answer to edit. In local development (`npm run dev` / `npm run preview`) every rejection is printed to the terminal as a readable report; production logs only rule names.

This substantially reduces bad advice, but it can't prove every English sentence correct. A model could still give a weak or vague *reason* for a correct move. The moves, evaluations and grades shown are always the engine's. See [TUTOR_RELIABILITY_REPORT.md](TUTOR_RELIABILITY_REPORT.md) for measured acceptance rates and the remaining limitations.

---

## Tutor Levels

| Level | For | Best move | Evaluation number | Engine lines | Style |
|---|---|---|---|---|---|
| **New to chess** | Just learned the moves | Shown directly | Hidden (described in words) | Hidden | Plain language, terms explained |
| **Beginner** (≈400–1000) | Knows the basics | Shown directly | Hidden (described in words) | Hidden | Clear reasons, light terminology |
| **Intermediate** (≈1000–1600) | Club learners | Behind **Show best move** | Shown | Hidden | Points to the area, piece or idea, without solving it |
| **Advanced** (≈1600+) | Strong players | Behind **Show best move** | Shown | Shown (top 3) | Concise, critical factors, candidates |

For Intermediate and Advanced, the fact checker rejects any explanation that names the best move in the summary or guidance (including pawn moves such as "play d4" and castling described in words). Advanced guidance may list it only inside a neutral list of at least two engine candidates, with no ranking words.

---

## Computer Difficulty

All weakening happens inside Stockfish. ChessPal never picks random or hand-made bad moves.

| Level | Stockfish setting | Think time |
|---|---|---|
| Beginner | `Skill Level 0` | ~0.3 s |
| Casual | `Skill Level 4` | ~0.4 s |
| Intermediate | `UCI_LimitStrength` + `UCI_Elo 1500` | 0.6 s |
| Advanced | `UCI_Elo 1900` | 0.8 s |
| Expert | `UCI_Elo 2400` | 1.0 s |
| Maximum | unrestricted | 1.5 s |

- The two weakest levels use `Skill Level` because Stockfish's `UCI_Elo` can't go below 1320.
- Elo figures are **approximate**. Stockfish calibrated `UCI_Elo` at longer time controls with its full network. ChessPal uses short think times and the smaller "lite" network, so real strength is likely somewhat lower.
- Replies always take at least ~0.45–0.9 s, so moves don't appear unnaturally instantly. The pause runs in parallel with the search, never on top of a long one.
- Changing strength mid-game applies from Stockfish's next move. **Play as** applies to the next new game.
- Tutor analysis always runs at **full strength**, whatever opponent level you choose.

---

## Move Classification

Grades come from the drop in **expected score** (win %) between the engine's best move and the move you played. Win % uses the logistic model popularised by Lichess (`50 + 50·(2/(1+e^(−0.00368·cp)) − 1)`, centipawns clamped to ±1000, mates = 0 / 100).

| Grade | Rule |
|---|---|
| Forced | It was your only legal move |
| Best move | It matches Stockfish's top choice |
| Excellent | Win % drop < 2 |
| Good | < 10 |
| Inaccuracy | < 20 |
| Mistake | < 30 |
| Blunder | ≥ 30 |

Plus two mate rules: **missing a forced mate** is at least an Inaccuracy (even if you're still winning), and **walking into a forced mate** is a Blunder unless the position was already lost.

Using win % rather than raw centipawn loss avoids misleading labels in decided positions: going from +12 to +7 isn't a blunder, and neither is going from −9 to −14. No threshold system is universally "correct". These are sensible, documented defaults in [src/shared/classification.ts](src/shared/classification.ts).

---

## Architecture

![ChessPal 2026 architecture](.github/readme/architecture-2026.png)

Simplified view:

```mermaid
flowchart LR
    subgraph Browser
        UI[React UI] --> GC[Game controller]
        GC --> Rules[chess.js rules]
        GC --> SF[Stockfish 19 WASM<br/>Web Worker]
        GC --> TC[Tutor client]
    end
    TC -- "moves + engine lines" --> API["/api/tutor<br/>(Vercel Function)"]
    subgraph Server
        API --> Verify[Replay + verify<br/>chess.js]
        Verify --> Facts[Deterministic facts<br/>+ move grade]
        Facts --> LLM[OpenAI<br/>Structured Outputs]
        LLM --> Check[Fact checker]
        Check -- "fails twice" --> Fallback[Engine-only text]
    end
    Check -- "verified response" --> TC
    Fallback --> TC
```

- **Frontend:** React 19 + TypeScript + Vite. The game state is just the list of moves. Board, FEN, turn, legal moves and game result are all derived from it with chess.js, so there is exactly one source of chess truth.
- **Chess rules:** chess.js, shared by browser and server through [src/shared/](src/shared/).
- **Stockfish:** the single-threaded "lite" WebAssembly build of Stockfish 19 ([stockfish.js](https://github.com/nmrugg/stockfish.js)) in a Web Worker, so the UI never freezes. One worker is reused for everything, with strictly serialized jobs, `stop`-and-drain cancellation, hard timeouts and automatic restart after a crash. The single-threaded build needs no `SharedArrayBuffer` or cross-origin-isolation headers, which is why it works on iOS Safari and any static host.
- **Race safety:** every async result is tied to a *position key* (`gameId:ply`). Engine moves and hints for any other position are discarded, and in-flight work is aborted when the position changes, a new game starts or the page unmounts.
- **AI API:** one serverless function ([api/tutor.ts](api/tutor.ts)) calls OpenAI's Responses API with a strict JSON schema. The API key stays on the server.
- **Deployment:** Vercel serves the static Vite build (including the Stockfish files) and runs `api/` as Vercel Functions. Local development serves the same handlers through Vite middleware, so there's no separate server to run.

---

## Tech Stack

| Area | Technology |
|---|---|
| UI | React 19, TypeScript 5.9, Vite 7, plain CSS, lucide-react icons |
| Chess rules | chess.js 1.4 |
| Engine | Stockfish 19 (lite, single-threaded WebAssembly) via the `stockfish` npm package, in a Web Worker |
| AI | OpenAI Responses API (default model `gpt-6-luna`), Structured Outputs |
| Validation | zod 4 (API requests, model output, API responses) |
| Server | Vercel Functions (Web-standard `Request`/`Response`), Node.js ≥ 20.19 |
| Testing | Vitest 4, Testing Library, jsdom, real Stockfish in Node, Playwright (`playwright-core`) browser smoke test |

---

## Local Development

**Prerequisites:** Node.js **20.19+** or **22.12+** and npm.

```bash
git clone https://github.com/Paymvi/ChessPal.git
cd ChessPal
npm ci                      # install exact locked dependencies
cp .env.example .env        # then edit .env (optional; see below)
npm run dev                 # http://localhost:5173
```

`npm run dev` first copies the Stockfish WASM files from `node_modules` into `public/engine/` (`npm run engine:copy`), then starts Vite. `/api/tutor` is served by the same dev server, so there is nothing else to start.

Without an `OPENAI_API_KEY`, everything still works and the tutor uses engine-only explanations.

---

## Environment Variables

| Name | Required | Where | Purpose |
|---|---|---|---|
| `OPENAI_API_KEY` | No (needed for AI explanations) | Server only | OpenAI API key for the tutor |
| `OPENAI_MODEL` | No | Server only | Model override. Default `gpt-6-luna`; any model supporting the Responses API and Structured Outputs works. |

```env
OPENAI_API_KEY=your_key_here
# OPENAI_MODEL=gpt-6-luna
```

Never commit `.env` (it's in `.gitignore`). Only variables prefixed `CHESSPAL_PUBLIC_` can ever reach browser code, and ChessPal currently uses none.

---

## Testing

```bash
npm test                 # all unit + integration tests (Vitest)
npm run typecheck        # TypeScript (browser, server and tests)
npm run lint             # ESLint
npm run check            # typecheck + lint + tests + production build

npm run build && npm run test:browser              # real-browser smoke test (engine-only tutor)
npm run test:browser -- --with-ai                  # also exercises your configured OpenAI key
npm run test:browser -- --screenshots=./shots      # save screenshots
```

The Vitest suite (343 tests in 20 files) covers:

- **Chess rules:** legal/illegal moves, pins, FEN generation and round-trips, castling both sides, losing castling rights, castling through check, en passant and its expiry, promotion and underpromotion, check, checkmate, stalemate, insufficient material, threefold repetition, the fifty-move rule, SAN disambiguation and UCI ↔ SAN conversion.
- **Real Stockfish** (WASM, running in Node through ChessPal's own engine client) on a set of deterministic positions in [tests/fixtures/positions.ts](tests/fixtures/positions.ts): hanging piece, fork, pin, mate in one, back-rank mate, mate threat, losing move, quiet positional move, equal position, castling, en passant and promotion. Also cancellation-and-drain, hard timeouts and every strength level.
- **Engine client failure modes** with a scriptable fake worker: crashes, hangs, init failures, unsupported browsers, FEN/UCI injection attempts.
- **Tutor server:** request validation, game replay, stale-analysis rejection, move grading, every fact-checker rule against realistic hallucinations, retry, fallback, missing configuration, OpenAI error mapping (without leaking key fragments), rate limiting, caching and the HTTP layer.
- **Tutor reliability regressions:** real explanations the old fact checker wrongly rejected (pawn-move best moves, "your Bf1 and Ng1", "a6 stops Nb5", "there is no forced mate"), each paired with a near-miss that must still fail, plus an adversarial set (illegal moves, wrong engine move, phantom pieces, fake mates and evaluations, false check marks, "wins a pawn" in an exchange, wrong bishop colour, spoilers).
- **Game controller race conditions:** human move → engine move, restart during engine calculation, stale hints after a move, duplicate hint requests, engine failure and retry, difficulty changes mid-search, and playing as Black.
- **UI:** accessible board labels, roving keyboard focus, the promotion dialog, best-move spoiler control, settings persistence, the checkmate banner, and the unsupported-speech fallback.

The browser smoke test drives the production build in a real Chromium-based browser (it finds an installed Chrome or Edge; set `CHESSPAL_BROWSER` to override). It covers playing moves, Stockfish replies, hints, settings, restarting mid-search, playing as Black, keyboard focus, and phone layouts at 375 px and 320 px.

### Tutor reliability harness

A separate Vitest project ([vitest.reliability.config.ts](vitest.reliability.config.ts), never part of `npm test`) measures how often real model explanations pass the fact checker:

```bash
npm run reliability:corpus                       # real Stockfish → tests/reliability/corpus.generated.json (slow)
npm run reliability:live                         # live OpenAI run over the corpus (uses API credits)
RELIABILITY_REPLAY=<label> npm run reliability:replay   # re-check recorded outputs with the current fact checker (no API calls)
```

`reliability:live` accepts `RELIABILITY_LABEL`, `RELIABILITY_CONCURRENCY`, `RELIABILITY_LIMIT` and `RELIABILITY_CATEGORY`. Results (per-attempt pass/fail, rule ids, the model's JSON) are written to `tests/reliability/results/`. The API key is read from the environment or `.env` and never printed or recorded. Methodology and measured results: [TUTOR_RELIABILITY_REPORT.md](TUTOR_RELIABILITY_REPORT.md).

---

## Production Build

```bash
npm run build      # copies Stockfish files, type-checks, builds to dist/
npm run preview    # serves dist/ with the /api routes at http://localhost:4173
```

---

## Deployment (Vercel)

1. Push the repository to GitHub.
2. In Vercel, choose **Add New → Project** and import the repository. Settings are read from [vercel.json](vercel.json): framework **Vite**, install `npm ci`, build `npm run build`, output `dist`.
3. Under **Settings → Environment Variables**, add `OPENAI_API_KEY` (and optionally `OPENAI_MODEL`) for Production and Preview.
4. Deploy. Afterwards, `https://<your-app>.vercel.app/api/health` should return `{"ok":true,"tutor":"ai"}`.

Notes:

- `api/tutor.ts` is allowed up to 60 s (`maxDuration`). A tutor request normally takes a few seconds; the limit covers one retry.
- The Stockfish files (`/engine/stockfish.js`, `/engine/stockfish.wasm`, about 1.9 MB) are static assets produced by the build. They need no special headers.
- Because the engine runs in each visitor's browser, server cost is limited to the OpenAI calls.

---

## Project Structure

```text
api/                    Vercel Functions
  tutor.ts              POST /api/tutor
  health.ts             GET  /api/health
server/                 Server-side tutor pipeline (framework-agnostic)
  tutorService.ts       validate → verify → cache → LLM → fact-check → fallback
  tutorContext.ts       replays the game, verifies engine lines, computes facts + grade
  narrativeValidator.ts fact checker for model output
  tutorPrompt.ts        prompt + strict JSON schema
  openaiNarrator.ts     OpenAI Responses API client and error mapping
  fallbackNarrative.ts  deterministic explanations (no AI)
  http.ts               Request → Response layer (origin check, size limits)
  devApiPlugin.ts       serves /api in `vite` dev and preview
src/
  shared/               Pure logic shared by browser and server
    chessRules.ts       chess.js helpers: UCI/SAN, replay, game outcome
    positionFacts.ts    deterministic position facts
    classification.ts   move grading
    score.ts            evaluation perspective, win %, formatting
    tutorLevels.ts      tutor level policies
    tutorProtocol.ts    zod schemas for the API contract
  engine/               Stockfish worker client, analysis, strength levels
  game/                 game state (reducer) and the game controller hook
  tutor/                browser API client
  lib/                  settings persistence, speech, move announcer
  components/           React components
tests/                  real-engine tests, fixtures, test doubles
scripts/                Stockfish copy script, browser smoke test
docs/2025/           original project documents (historical)
```

---

## Limitations

- **The AI can still be unhelpful.** The fact checker blocks the common failure modes, but it can't verify the *reasoning* in free text. An explanation can be vague or oversimplified while still being consistent with the engine, and semantic claims such as "c3 stops ...Na5" or which side an idea belongs to are not checked. See [TUTOR_RELIABILITY_REPORT.md](TUTOR_RELIABILITY_REPORT.md).
- **Engine strength on phones.** Analysis targets depth 18 but stops after 15 s; on slow devices it may finish at a lower depth (the depth used is shown with every hint). The lite network is weaker than full Stockfish, though still far stronger than any human.
- **Approximate opponent ratings.** See [Computer Difficulty](#computer-difficulty).
- **Server trust boundary.** Engine evaluations are computed in the browser. The server verifies that every line is legal for the position but can't independently verify the numbers. A modified client could only mislead its own tutor.
- **Rate limiting is per serverless instance**, in memory. It deters casual abuse but isn't a global quota. For a high-traffic deployment, add a shared store (for example Vercel KV / Upstash) and set an OpenAI spending limit.
- **Draws are automatic** for threefold repetition and the fifty-move rule (over the board these must be claimed). There are no draw offers, resignation, takebacks or clocks.
- **Speech** depends on the browser's Web Speech API and installed voices; it's disabled where unsupported.

## Future Ideas

- Post-game review with an accuracy summary and key moments
- Takeback and "try again from here" for practising mistakes
- PGN export and import
- Opening names (from an opening book, deterministically)

---

## License

Copyright © 2025 Chelsea Alysson Ongjoco and Ishmael Kwayisi. **All rights reserved.** ChessPal is proprietary software; see [LICENSE](LICENSE). Viewing the source on GitHub doesn't grant permission to copy, modify or redistribute it.

**Third-party:** ChessPal ships the Stockfish chess engine (via [stockfish.js](https://github.com/nmrugg/stockfish.js)), which is licensed under the **GNU GPL v3**. The engine runs as a separate program in a Web Worker and communicates over the UCI protocol. Its license is served alongside it at `/engine/STOCKFISH-LICENSE.txt`, and its source is available from the [Stockfish](https://github.com/official-stockfish/Stockfish) and [stockfish.js](https://github.com/nmrugg/stockfish.js) projects. chess.js is BSD-2-Clause licensed.
