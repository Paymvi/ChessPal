# ChessPal Overhaul Report

*Complete technical record of the 2026 reliability, accuracy and deployment overhaul.*
*Date of overhaul: 2026-10-27. Baseline commit: `292078f` ("Coordinate labels added").*

> **Secrets notice.** Where environment variables are discussed, only their **names** appear. No secret values are recorded in this report.

---

## Table of Contents

1. Executive Summary
2. Original Repository State
3. Complete Audit Findings
4. Known Problems at the Start
5. Additional Problems Discovered
6. Architectural Decisions
7. Final Architecture
8. Chess Rules and Game-State Overhaul
9. Stockfish Overhaul
10. Computer Difficulty System
11. AI Tutor — Original Problems
12. AI Tutor — Final Pipeline
13. Anti-Hallucination Safeguards
14. Tutor Skill Levels
15. Move Classification System
16. Async and Race-Condition Work
17. Error Handling
18. Security Audit
19. Cross-Platform Fixes
20. Mobile Work
21. Accessibility
22. Audio / Speech Synthesis
23. Performance
24. Dependencies
25. Dead Code / Cleanup
26. File-by-File Change Log
27. Testing Strategy
28. Complete Test Inventory
29. Final Test Results
30. Build / Static Validation Results
31. Manual Verification
32. What Was NOT Verified
33. Browser / Platform Verification
34. Deployment
35. Local Development
36. Environment Variables
37. Documentation Changes
38. Before vs After
39. Remaining Limitations
40. Future Improvements
41. Important Lessons / Root Causes
42. Final Publishability Assessment
- Addendum (27 October 2026): Tutor Reliability Pass

---

## 1. Executive Summary

**What ChessPal was.** A student capstone prototype: a React/Vite chess board with a hand-written rules engine, plus an Express server that launched a Windows `stockfish.exe` for every request and asked OpenAI to (a) convert Stockfish's move into SAN and (b) write a free-form "tutor" explanation. It worked on the authors' Windows machines with Node 20, and was effectively broken everywhere else.

**Why an overhaul was needed.** The audit found that the problems weren't isolated bugs but structural:

- The **chess rules were incomplete**: castling, en passant, promotion, stalemate and every draw rule were missing or broken. The **FEN sent to Stockfish was wrong in every position** (castling rights, en passant square and move clocks were hard-coded to `- - 0 1`).
- The **engine integration was Windows-only**, crashed the whole server on macOS/Linux (an unhandled `spawn` error), had no timeouts, and accepted unvalidated input straight into the engine's stdin.
- The **deployed frontend called `http://localhost:3001`**, i.e. each visitor's own computer, so the public site could never reach its backend.
- The **AI tutor was asked to invent chess facts.** It received only the best move, was asked to produce "tactical motifs" and a grade for the last move with no engine data, and the "last move" it graded was actually the **opponent's** move.
- **React state was mutated directly**, and a stale closure meant the engine's reply was applied on top of an outdated state object.
- The **production build failed** at the baseline commit (`tsc` error), and there were **no automated tests**.

**What it is now.** A single Vite + React + TypeScript application with:

- **chess.js** as the single authority for rules, SAN and FEN, shared by browser and server.
- **Stockfish 19 compiled to WebAssembly** (single-threaded "lite" build) in a **reused Web Worker**, with a serialized job queue, `stop`-and-drain cancellation, timeouts and crash recovery. It needs no native binary and no special server headers.
- A **six-level opponent strength selector** using Stockfish's own `Skill Level` / `UCI_Elo` controls.
- An **engine-verified tutor pipeline**. The server replays the game and verifies every engine line with chess.js, deterministic code computes all facts and the move grade, the LLM writes only explanation text into a strict JSON schema, and a fact checker rejects contradictions, with one retry and then a deterministic fallback.
- **Four tutor levels** with deterministic spoiler control.
- **Race-condition safety** through position keys and AbortControllers end to end.
- **Vercel-ready deployment** (static build + one Vercel Function), with the same handlers served locally by Vite middleware.
- **197 automated tests**, including tests that run the **real Stockfish engine**, plus a 14-step real-browser smoke test.

**Is it publishable / deployable?** Yes, realistically. Locally it builds, type-checks, lints and passes all tests. In a real Chromium browser the full game and tutor flows were exercised, including against the live OpenAI API with the configured key. The remaining risks are things that couldn't be verified here (an actual Vercel deployment, physical iOS/Android devices, non-Chromium browsers, screen readers) plus some deliberate scope limits (per-instance rate limiting, approximate opponent ratings). They are listed candidly in §32 and §39.

**Biggest improvements:** correct chess everywhere; a cross-platform in-browser engine; a tutor that can't recommend a non-engine move or invent moves, pieces, mates or evaluations without being caught; working deployment; real tests.

**Biggest remaining limitations:** the fact checker validates checkable claims, not the quality of free-text reasoning; rate limiting is per serverless instance; a real Vercel deployment and real mobile devices still need a smoke test by you (§34 gives exact steps).

---

## 2. Original Repository State

### 2.1 Layout (baseline `292078f`)

```text
/                       root package.json "chesspal-backend" (express, cors, dotenv, openai, chess.js, stockfish.wasm)
  server.js             Express server: /api/ai-move, /api/hint, /healthz, static client/dist
  engine/stockfish.exe  Windows Stockfish binary (committed)
  src/config/supabaseClient.ts   fully commented-out Supabase client
  notes.txt, README.md, DESIGN.md, PROGRESS.md, TESTING.md, LICENSE, 2 PDFs
  client/               Vite + React 19 + TS app with its own package.json/lock
    src/App.tsx         ~400-line component holding all game state and logic
    src/utils/chessLogic.ts   custom rules (pseudo-legal moves + self-check filter)
    src/utils/aiTutor.ts      unused hint client (also hard-coded localhost)
    src/components/AIOpponent.tsx  hook: fetch localhost:3001/api/ai-move
    src/components/{AITutor,ChessBoard,MoveHistory,AudioBtn,BoardGridLabels}.tsx
    src/lib/supabase.ts       commented-out Supabase client
    src/types/chess.ts
    src/assets/*.png          coordinate label images (fixed-size)
    tailwind.config.{js,cjs}, postcss.config.{js,cjs}   (Tailwind not actually used)
```

### 2.2 Frontend

- `App.tsx` held everything: board array (`(Piece|null)[][]`), turn, selection, valid moves, history, castling flags (never updated), en passant (never set), check/checkmate/stalemate flags, the hint, last move, loading flags, audio flag, and an `isAIHint` flag used to disable the hint button during the AI's turn.
- Moves were applied by `makeMove(from, to)`, which copied the board, moved one piece, computed a simplified notation, **mutated** `gameState.turn` and `gameState.board`, then built a new state object. If it was Black's turn it called `setTimeout(() => 2500)` (a no-op) and immediately `triggerAIMove(newState)`.
- `triggerAIMove` built a FEN with `boardToFEN(board, turn)`, which always appended `" - - 0 1"`, called `/api/ai-move`, then called `makeMove` again **from the same render's closure**.
- `ChessBoard` rendered 64 buttons with Unicode pieces and overlaid two fixed-width PNGs (550 px, 540 px) as coordinates.
- The React Compiler (`babel-plugin-react-compiler@19.1.0-rc.3`) was enabled in `vite.config.ts`.

### 2.3 Backend (`server.js`)

- Threw at startup if `OPENAI_API_KEY` was missing.
- `app.use(cors())`, which allows any origin.
- `spawnEngine()`: `spawn("./engine/stockfish.exe")` (CWD-relative), a stdout `data` handler that split each chunk on `\n`, and it **overwrote** the ChildProcess's `listeners` method with an array.
- `runStockfish(fen)`: a new process per call, `position fen ${fen}` (unvalidated), `go depth 20`, parsing `score cp` into pawns (ignoring `score mate`) and `bestmove`, then `kill()`. No `uci`/`isready`, no `error` handler, no timeout.
- `/api/ai-move`: Stockfish at depth 20 (always full strength), returning `{uci, from, to, promotion, eval}`. The client ignored `promotion`.
- `/api/hint`: Stockfish depth 20 → `convertUCItoSAN` (a GPT-4o-mini call) → a giant prompt ("world-class chess coach (2800+ Elo)", asking for a hint, a last-move label from Blunder…Excellent, a position summary, and 3–6 "tactical motifs") → `response_format: json_object` → `{suggestion, explanation}` passed straight to the client.
- Served `client/dist` as static files with an Express 5 catch-all.

### 2.4 Deployment assumptions

README: "Make sure you are using node 20", run `node server.js` and `npm run dev` in two terminals, plus a Render URL. The frontend's API calls pointed at `http://localhost:3001` in three places.

### 2.5 Testing and documentation

- No automated tests. TESTING.md and PROGRESS.md described manual, log-based testing recorded in a Google Doc.
- PROGRESS.md described GPT-based SAN conversion as an accuracy improvement, and said the model was `gpt-4o`. The code used `gpt-4o-mini`.

### 2.6 Dependencies (baseline)

- Client package: react 19, react-dom, lucide-react, react-markdown, remark-gfm, chess.js (unused), stockfish.wasm (unused), @supabase/supabase-js (unused), express/cors/dotenv/openai (server packages in the client), tailwindcss + @tailwindcss/postcss + autoprefixer + postcss (unused), babel-plugin-react-compiler (RC).
- Root package: express, cors, dotenv, openai, chess.js (unused), stockfish.wasm (unused), with `dev`/`build`/`lint` scripts referencing tools not installed at the root.

---

## 3. Complete Audit Findings

Severity scale: **Critical** (app broken / wrong for most users), **High** (major incorrect behaviour or risk), **Medium**, **Low**, **Informational**. "Reproduced" means observed by running code; "code analysis" means established by reading the code. The original app was **not executed** during the audit (it depends on a Windows binary plus a key-backed server), so most original-code findings are by code analysis. Each conclusion follows directly from the code paths cited.

### Chess rules and game state

#### Finding F-01: FEN hard-codes castling, en passant and clocks as `- - 0 1`
**Severity:** Critical · **Area:** Chess / Engine · **Files:** `client/src/App.tsx` (`boardToFEN`)
**What I found:** `fen += " - - 0 1"` after the side to move, for every position.
**Why it matters:** Stockfish analysed a different position from the one on the board. With no castling rights its evaluations and moves were wrong whenever castling mattered; with no en passant square it could miss legal captures; the halfmove clock was always 0 (fifty-move rule invisible). Every hint and every engine move was affected.
**Root cause:** The custom state never maintained castling/en passant correctly, so there was nothing true to serialise; placeholders were used instead.
**Resolution:** FEN now comes from chess.js (`chess.fen()`), derived from the full move history.
**Verification:** `src/shared/chessRules.test.ts` → "FEN" suite (clocks, castling rights, move numbers, round-trips, en passant inclusion rules). The real-engine tests analyse chess.js-generated FENs.

#### Finding F-02: Castling was impossible
**Severity:** Critical · **Area:** Chess · **Files:** `client/src/utils/chessLogic.ts`, `App.tsx`
**What I found:** The king's move rule was `absRowDiff <= 1 && absColDiff <= 1`. Castling flags existed in `GameState` but were never read or updated, and `makeMove` only ever moved one piece.
**Why it matters:** The player could never castle. Stockfish never castled either (FEN said `-`), and if it ever had, the client would have moved only the king, leaving the rook behind and corrupting the board.
**Root cause:** Hand-written rules covering only basic piece geometry.
**Resolution:** chess.js handles castling, rights loss and the "through check" rules.
**Verification:** chessRules tests: kingside, queenside, rights after king/rook moves, castling out of/through/into check. gameModel tests: the rook really moves to f1.

#### Finding F-03: En passant never worked
**Severity:** High · **Area:** Chess · **Files:** `chessLogic.ts`, `App.tsx`
**What I found:** `gameState.enPassant` was never assigned (always `null`). Even if it had been, `makeMove` would not have removed the captured pawn.
**Why it matters:** A legal move was missing for the player, and the engine was told no en passant was possible.
**Root cause:** Same as F-02.
**Resolution:** chess.js.
**Verification:** Tests for capture, removal of the captured pawn, and expiry after one move.

#### Finding F-04: No promotion; engine promotions ignored
**Severity:** High · **Area:** Chess / Engine · **Files:** `App.tsx`, `AIOpponent.tsx`, `server.js`
**What I found:** A pawn reaching the last rank stayed a pawn. The server returned `promotion` but `triggerAIMove` called `makeMove(from, to)` without it.
**Why it matters:** Endgames were wrong. A pawn on the 8th/1st rank produces an invalid FEN, which can make Stockfish return garbage or nothing.
**Resolution:** chess.js promotion. A new `PromotionPicker` dialog (queen/rook/bishop/knight, keyboard accessible). Engine UCI moves include the promotion letter and are applied through the reducer.
**Verification:** chessRules (promotion and all underpromotions; a last-rank move without a piece is rejected), gameModel (`bxa8=Q`), controller (`bxa8=N` via the picker), App test (dialog shows all four pieces).

#### Finding F-05: Stalemate and all draws never detected
**Severity:** High · **Area:** Chess / Game flow · **Files:** `App.tsx`, `chessLogic.ts`
**What I found:** `stalemate` was always set to `false`. There was no repetition, fifty-move or insufficient-material logic. Only checkmate (when in check) was detected.
**Why it matters:** A stalemated or dead-drawn game simply continued. With no legal moves, Stockfish answers `bestmove (none)`; the server then sliced `"(none)"` into `from="(n"`, and the client logged "No piece found" and stalled.
**Resolution:** `getOutcome()` in `src/shared/chessRules.ts` (checkmate, stalemate, insufficient material, threefold, fifty-move) plus a game-over banner for every outcome. The engine client treats `bestmove (none)` as `null`.
**Verification:** chessRules "game termination" suite, gameModel (refuses moves after mate; threefold from history), App test (checkmate banner, Play again), engine test (`bestmove (none)`).

#### Finding F-06: Incorrect SAN
**Severity:** Medium · **Area:** Chess / UI / AI · **Files:** `chessLogic.ts` (`getMoveNotation`)
**What I found:** No disambiguation (`Nbd2`), no `+`/`#`, no castling notation, no promotion suffix.
**Why it matters:** The move history was wrong, and the same wrong notation went into the LLM prompt.
**Resolution:** SAN comes from chess.js everywhere.
**Verification:** chessRules tests (disambiguation, check/mate marks, castling and promotion SAN).

#### Finding F-07: Custom legality checking was otherwise reasonable
**Severity:** Informational · **Files:** `chessLogic.ts`
**What I found:** Pseudo-legal generation plus a "doesn't leave own king in check" filter. Basic moves, pins and check detection were correct for the moves it knew about.
**Resolution:** Replaced anyway: maintaining a second rules implementation alongside chess.js would recreate the "two sources of truth" problem.

#### Finding F-08: Duplicated and inconsistent game state
**Severity:** Medium · **Files:** `App.tsx`, `types/chess.ts`
**What I found:** Board, turn, castling, en passant, check flags, `lastMove`, `isAIHint` and `aiThinking` were independent pieces of state that had to be kept in sync by hand, and weren't (F-02, F-03, F-10).
**Resolution:** Game state is now `{ gameId, playerColor, moves[] }`. Everything else is derived by replaying with chess.js (`src/game/gameModel.ts`).
**Verification:** gameModel tests (immutability, rejection returns the same object, derived snapshot).

### React state and async behaviour

#### Finding F-09: Direct state mutation
**Severity:** High · **Area:** Frontend · **Files:** `App.tsx`
**What I found:** `gameState.turn = newTurn;` and `gameState.board = newState.board;` inside `makeMove`.
**Why it matters:** It breaks React's model and the React Compiler's assumptions. In practice it was load-bearing: the AI move only landed on the right board *because* the stale object had been mutated (see F-10).
**Resolution:** Immutable reducer. The old `makeMove` no longer exists.
**Verification:** gameModel test "applies legal moves immutably" (the previous state object is untouched).

#### Finding F-10: Stale closure applied the engine move to an outdated state (human move dropped from history)
**Severity:** High · **Area:** Frontend / Async · **Files:** `App.tsx`
**What I found:** `triggerAIMove` was called from inside `makeMove`. After `await getAIMove`, it called `makeMove` from the **same render's closure**, whose `gameState` was the pre-move object. That object's `board`/`turn` had been mutated (F-09), but its `moveHistory` had not. So the engine's move was built from `[...oldHistory, aiMove]`, which loses the human's move.
**Why it matters:** The move history (and any history-dependent logic) silently lost moves. Any future fix to the mutation would have broken the AI move completely.
**Root cause:** Async work captured render-scoped state instead of reading current state, and correctness depended on mutation.
**Resolution:** Engine moves are dispatched as `{type:'move', uci, expectedKey}` to a reducer that always uses current state, and rejects the move if the position changed.
**Verification:** Controller test "human move → engine request → engine move" asserts the history `['e4','e5']`. The browser smoke test checks that the first recorded move is `e4` after Stockfish replies. (Original behaviour established by code analysis; not executed.)

#### Finding F-11: `setTimeout(() => 2500)` doesn't wait
**Severity:** Low (as a bug) · **Area:** Frontend · **Files:** `App.tsx`
**What I found:** The callback returns 2500. There's no delay argument, and nothing awaits it anyway.
**Resolution:** A natural 450–900 ms minimum think time, run **in parallel** with the search (`Promise.all([search, delay])`), abortable, and never added on top of a long search.
**Verification:** strength tests (`minimumThinkTime` bounds). Controller tests inject `thinkTime: () => 0`.

#### Finding F-12: Engine failure deadlocked the game and let the human move Black's pieces
**Severity:** High · **Files:** `App.tsx`, `AIOpponent.tsx`
**What I found:** If `/api/ai-move` failed, `getAIMove` returned `null`, `triggerAIMove` logged an error and returned. The turn stayed `"black"`, `isAIHint` stayed `true` (hint button disabled forever), and `handleSquareClick` let the user select pieces of `gameState.turn`, i.e. **Black's pieces**.
**Resolution:** The board accepts input only on the player's turn. Engine errors are shown with a **Retry Stockfish's move** button, and recovery is automatic.
**Verification:** Controller tests "ignores clicks during the engine's turn" and "engine failure shows an error and Retry recovers".

#### Finding F-13: Stale hints could appear for the wrong position
**Severity:** Medium · **Files:** `App.tsx`
**What I found:** The board wasn't locked while a hint loaded. Moving cleared the hint, then the old request resolved and displayed advice for the previous position.
**Resolution:** Hints are keyed by `positionKey|skill`. Any change aborts the request (AbortController through analysis and fetch) and hides non-matching results. The client also checks that the response's FEN equals the current FEN.
**Verification:** Controller tests "a move made while the hint is loading cancels it; the stale hint never appears", "changing tutor level discards the old hint", "rejects a tutor answer for a different position".

#### Finding F-14: No cancellation anywhere; New Game reloaded the page
**Severity:** Low · **Files:** `MoveHistory.tsx` usage in `App.tsx`
**What I found:** `onNewGame={() => window.location.reload()}`. That works as a cancellation of sorts, but it loses all state and reloads the engine.
**Resolution:** Proper `newGame` with aborts, `ucinewgame`, and stale-result protection.
**Verification:** Controller test "restart during engine calculation…", browser smoke "restart while Stockfish is thinking…".

#### Finding F-15: `aiThinking` cleared before the move was applied
**Severity:** Low · **Files:** `AIOpponent.tsx`
**What I found:** `setAIThinking(false)` ran in `finally`, before `makeMove`, leaving a brief window with the board unlocked.
**Resolution:** "Thinking" is now derived (`isEngineTurn && ready && !error`), so there's no flag to get out of sync.

#### Finding F-16: React Compiler (RC) enabled on code that violated the Rules of React
**Severity:** Medium (risk) · **Files:** `client/vite.config.ts`
**What I found:** `babel-plugin-react-compiler@19.1.0-rc.3`, a release candidate, applied to code that mutated state and props. The compiler's memoisation assumes immutability.
**Resolution:** Removed. Rendering cost here is trivial, and an RC compiler adds risk for no measurable benefit.

#### Finding F-17: Dead effect and debug noise
**Severity:** Low · **Files:** `App.tsx`
**What I found:** `useEffect(() => {}, [])`, dozens of `console.log` calls with emoji, and commented-out audio-tutor code.
**Resolution:** Removed. Development-only `console.error` remains for engine and hint failures (`import.meta.env.DEV`).

### AI tutor

#### Finding F-18: GPT used to convert UCI → SAN
**Severity:** High · **Area:** AI · **Files:** `server.js` (`convertUCItoSAN`)
**What I found:** An extra OpenAI round trip on every hint to turn `g1f3` into `Nf3`, with the raw output `JSON.parse`d or trimmed.
**Why it matters:** Extra latency and cost, and a hallucination point. A wrong SAN would then be presented as the engine's move.
**Resolution:** `uciToSan`/`pvToSan` with chess.js, deterministic.
**Verification:** chessRules tests; tutorContext test "converts engine UCI to SAN deterministically".

#### Finding F-19: The LLM was asked to invent chess analysis
**Severity:** Critical (accuracy) · **Files:** `server.js` (`buildPrompt`)
**What I found:** The prompt supplied only the FEN, the best move, the last move and the history, then asked the model, as a "2800+ Elo coach", for a last-move label (Blunder…Excellent), 5–7 sentences of tactical and positional summary, and 3–6 "tactical motifs".
**Why it matters:** None of those were backed by data. The model had to calculate, which is exactly what PROGRESS.md itself said LLMs are bad at.
**Resolution:** The model now receives only verified facts and is told it is not a calculator. Labels, moves and evaluations come from deterministic code. The output is fact-checked (§12–13).

#### Finding F-20: The "last move" graded was the opponent's
**Severity:** High · **Files:** `server.js`
**What I found:** `lastMoveSAN = gameState.moveHistory.at(-1)`. Hints are only available on the player's turn, so the last move is always Black's (the engine's).
**Resolution:** The server finds the player's most recent move by colour, grades it from engine numbers, and reports the opponent's last move separately.
**Verification:** tutorContext test "grades the PLAYER's previous move, not the opponent's".

#### Finding F-21: Unstructured, unvalidated output rendered as Markdown
**Severity:** Medium · **Files:** `server.js`, `AITutor.tsx`
**What I found:** `json_object` mode with a free-text `explanation` rendered via react-markdown. Missing fields showed as nothing or "undefined", and there was no runtime validation.
**Resolution:** Strict JSON Schema (Structured Outputs) → zod validation → fact checker → zod validation again on the client. React-markdown was removed; fields render as plain text.

#### Finding F-22: Evaluation parsing ignored mates and perspective
**Severity:** Medium · **Files:** `server.js`
**What I found:** Only `score cp` was parsed, divided by 100, and taken from whatever `info` line came last (including bound lines). `score mate` was ignored.
**Resolution:** `parseInfoLine` handles cp/mate/bounds/multipv. `score.ts` makes perspective explicit.
**Verification:** UCI parsing tests; score tests.

#### Finding F-23: No fallback when OpenAI failed; server refused to start without a key
**Severity:** High · **Files:** `server.js`
**What I found:** `throw new Error("Missing OPENAI_API_KEY")` at module load, so even the AI *opponent* was unavailable. A hint failure showed "Error / The AI tutor could not load".
**Resolution:** The engine runs client-side and needs no key. The tutor degrades to engine-only explanations with a notice.
**Verification:** tutorService tests (no narrator, failures, malformed output), browser smoke in engine-only mode.

#### Finding F-24: Documentation and code disagreed on the model
**Severity:** Low · **Files:** `PROGRESS.md`, `server.js`
**What I found:** PROGRESS said `gpt-4o`; the code used `gpt-4o-mini`.
**Resolution:** The model is configurable via `OPENAI_MODEL` (default `gpt-5-mini`) and documented.

### Engine

#### Finding F-25: Windows-only `stockfish.exe`
**Severity:** Critical · **Files:** `server.js`, `engine/stockfish.exe`
**Why it matters:** It can't run on macOS/Linux servers (Render, Vercel), or anywhere without that binary.
**Resolution:** Stockfish 19 WASM in a browser Web Worker. The binary was deleted.

#### Finding F-26: Unhandled `spawn` error crashed the whole server on non-Windows systems
**Severity:** Critical · **Files:** `server.js` (`spawnEngine`)
**What I found:** No `'error'` listener on the ChildProcess. When the executable can't be started (ENOENT on macOS/Linux, or the wrong CWD), Node emits `'error'`, and with no listener that is an uncaught exception that terminates the process.
**Why it matters:** This is the most likely root cause of "works on some computers and fails on others": on any machine where `./engine/stockfish.exe` couldn't be executed, the first move or hint killed the server.
**Resolution:** No child processes at all. The new engine client handles worker errors explicitly.

#### Finding F-27: CWD-relative engine path
**Severity:** High · **Files:** `server.js`
**What I found:** `spawn("./engine/stockfish.exe")` resolves against the process's working directory, so running `node ChessPal/server.js` from another folder fails.
**Resolution:** Removed. Engine assets are served from `/engine/` via `import.meta.env.BASE_URL`.

#### Finding F-28: A new process for every request; always depth 20
**Severity:** Medium · **Files:** `server.js`
**What I found:** Every engine move and hint spawned a process (startup + network load) and searched to depth 20. The opponent always played at full strength.
**Resolution:** One reused worker for the whole session. Opponent searches use level-appropriate limits (§10); analysis uses depth 18 with MultiPV 3 and a 15 s cap.

#### Finding F-29: No timeouts; promises could hang forever
**Severity:** High · **Files:** `server.js`
**What I found:** `runStockfish` resolved only on `bestmove`. A crash, a hang or a missing binary left the HTTP request pending indefinitely.
**Resolution:** Init, ready and search timeouts; graceful `stop` on timeout; termination and restart of unresponsive workers.
**Verification:** Engine tests ("stops gracefully on the hard timeout…", "terminates and replaces a worker that ignores stop", "reports unavailable after repeated init failures").

#### Finding F-30: stdout chunks split without buffering
**Severity:** Medium · **Files:** `server.js`
**What I found:** `data.split("\n")` per chunk. A line split across chunks (e.g. `best` / `move e2e4`) would be misparsed.
**Resolution:** Worker messages are complete lines; the client still splits and trims defensively.

#### Finding F-31: ChildProcess's `listeners` method overwritten
**Severity:** Low · **Files:** `server.js`
**What I found:** `engine.listeners = []` shadowed `EventEmitter.prototype.listeners`.
**Resolution:** Removed.

#### Finding F-32: UCI command injection via the FEN
**Severity:** High (security / DoS) · **Files:** `server.js`
**What I found:** `engine.post(\`position fen ${fen}\`)` with a FEN taken straight from the request body. A FEN containing `\ngo infinite` would make the spawned process search indefinitely; repeated requests would pile up CPU-bound processes.
**Resolution:** The engine runs client-side. The engine client still validates every FEN against a strict regex (no newlines possible), and the server validates every UCI move with a regex and chess.js.
**Verification:** Engine test "refuses malformed FENs (including UCI command injection)"; tutorService test rejecting `'e2e4\ngo infinite'`.

#### Finding F-33: No UCI handshake or `ucinewgame`
**Severity:** Low · **Files:** `server.js`
**What I found:** Commands were sent before `uciok`/`readyok`.
**Resolution:** `uci` → `uciok` → `isready` → `readyok`, `isready` after option changes, and `ucinewgame` on each new game.

#### Finding F-34: `stockfish.wasm` and `chess.js` were dependencies but unused
**Severity:** Low · **Files:** both package.json files
**What I found:** Evidence of abandoned attempts (also described in PROGRESS.md: Stockfish 8/17, WASM loaders breaking on Node 24).
**Resolution:** chess.js is now central. `stockfish.wasm` (an old threaded SF11 build that needs SharedArrayBuffer) was replaced by `stockfish@19.0.1`.

### Deployment, build and platform

#### Finding F-35: Hard-coded `http://localhost:3001`
**Severity:** Critical · **Files:** `App.tsx`, `AIOpponent.tsx`, `utils/aiTutor.ts`
**Why it matters:** On the deployed site, the browser called the **visitor's own machine**. The public deployment could never have played an engine move or fetched a hint, even though the same Express server served the page.
**Resolution:** The only network call is the relative `/api/tutor`.
**Verification:** tutorClient test asserts the URL is `/api/tutor`; a bundle scan found no `localhost:3001`.

#### Finding F-36: The production build failed at baseline
**Severity:** High · **Files:** `client/src/main.tsx`
**What I found:** `import React from "react"` unused → `tsc -b` error TS6133 → `npm run build` (`tsc -b && vite build`) exits non-zero.
**Reproduced:** Yes. `npx tsc -b` in `client/` at the start of the audit printed `src/main.tsx(5,1): error TS6133`.
**Resolution:** Rewritten `main.tsx`. `tsc -b` is clean.

#### Finding F-37: Root package scripts referenced tools that weren't installed
**Severity:** Medium · **Files:** `package.json` (root)
**What I found:** Root `dev`/`build`/`lint` ran `vite`/`tsc`/`eslint`, which only existed in `client/`.
**Resolution:** A single root package with working scripts.

#### Finding F-38: Two overlapping packages; server dependencies in the client
**Severity:** Low · **Files:** `package.json`, `client/package.json`
**Resolution:** One package. Server-only code (`openai`) is never imported by browser code (verified by a bundle scan).

#### Finding F-39: Node-version folklore ("use Node 20")
**Severity:** Informational · **Files:** README, PROGRESS
**What I found:** The Node constraint came from WASM loader experiments, not from the app's real requirements.
**Resolution:** `engines: node >=20.19` (Vite 7's requirement). Verified on Node 22.12.

#### Finding F-40: Unclear Render build
**Severity:** Medium · **Files:** `server.js`, root `package.json`
**What I found:** Express served `client/dist`, but nothing at the root built it, so the deployed artefact depended on manual or undocumented steps.
**Resolution:** Vercel config + `npm run build` producing `dist/` with the engine assets; documented.

### Security

#### Finding F-41: Unrestricted CORS on a paid-API proxy
**Severity:** Medium · **Files:** `server.js`
**What I found:** `app.use(cors())` let any website call `/api/hint` from visitors' browsers, spending the OpenAI quota.
**Resolution:** No CORS headers are sent (same-origin by default), and cross-origin POSTs with an `Origin` header are explicitly rejected with 403.
**Verification:** http test "rejects cross-origin browser requests".

#### Finding F-42: No validation, rate limiting or payload limits
**Severity:** High · **Files:** `server.js`
**What I found:** Any JSON was accepted. `gameState.moveHistory.map` on a malformed body → 500. The default Express body limit (100 kB) applied, and there was no rate limiting.
**Resolution:** zod schema with bounded sizes (≤600 plies, PV ≤24, MultiPV ≤5), 64 KB body limit, `application/json` required, per-client rate limit (20/min, per instance), generic error messages.
**Verification:** tutorService and http tests.

#### Finding F-43: Secret handling (no leak found)
**Severity:** Informational · **Files:** `.gitignore`, git history
**What I found:** `.env` exists locally, is **untracked** and ignored (`.env`, `*.env`). A filename-only search of the entire git history (`git log --all --name-only`) found **no committed file** whose name contains "env", "secret" or "key". No API key was present in frontend code. The OpenAI key was used only server-side.
**Resolution:** Kept the ignore rules; added `.env.example` with placeholders. Vite's client env prefix was changed to `CHESSPAL_PUBLIC_` (see F-44).

#### Finding F-44: Stale `VITE_*` variable names referenced by Supabase remnants
**Severity:** Low · **Files:** `src/config/supabaseClient.ts`, `client/src/lib/supabase.ts` (commented out)
**What I found:** The code referenced `VITE_SUPABASE_URL`, `VITE_APP_ANNON_KEY` and `VITE_SUPABASE_ANON_KEY`. If such variables still exist in a local `.env`, Vite would inline them into the bundle wherever `import.meta.env` is accessed as a whole. (The `.env` was not opened, so whether they exist is unknown.)
**Resolution:** Supabase files deleted. `envPrefix: 'CHESSPAL_PUBLIC_'`, so no `VITE_*` variable can reach client code. All env access uses direct properties (`import.meta.env.DEV`, `.BASE_URL`).
**Verification:** Bundle scan: no `SUPABASE`, `OPENAI_API_KEY` or `api.openai.com` strings. The one `sk-` hit was the SVG attribute `mask-type`.

#### Finding F-45: Verbose logging
**Severity:** Low · **Files:** `server.js`
**What I found:** Every Stockfish line and full request data was logged. Logging raw OpenAI errors can include fragments of the API key (OpenAI's 401 message echoes a masked key).
**Resolution:** The server logs error **codes and HTTP statuses only** (`classifyOpenAIError` never forwards `err.message`) and never logs the key or request bodies.
**Verification:** tutorService test "maps SDK errors to codes without echoing messages".

#### Finding F-46: GPL-licensed Stockfish binary committed without license or source notice
**Severity:** Medium (legal) · **Files:** `engine/stockfish.exe`
**Resolution:** The binary was removed. The WASM build's license (`Copying.txt`) is copied to `/engine/STOCKFISH-LICENSE.txt` at build time and credited in the README. See §39 for a licensing consideration you should review.

#### Finding F-47: LLM Markdown rendering
**Severity:** Informational · **Files:** `AITutor.tsx`
**What I found:** react-markdown doesn't render raw HTML by default, so there was no XSS.
**Resolution:** Plain-text rendering now; the dependency was removed.

### Frontend, mobile and accessibility

#### Finding F-48: The board overflowed phone screens
**Severity:** High · **Files:** `index.css`, `ChessBoard.tsx`
**What I found:** 64 px squares (512 px board) plus coordinate PNGs fixed at 550 px / 540 px, with 2 rem page padding.
**Resolution:** A CSS variable `--square: min(64px, calc((100vw − 6rem)/8))` (phones: `(100vw − 4rem)/8`), text coordinates, reduced phone padding, and `touch-action: manipulation`.
**Verification:** Browser smoke at 375 px (no horizontal scroll, board within viewport, 38.9 px squares) and 320 px. Screenshots inspected.

#### Finding F-49: Desktop grid overflowed between 1024 and ~1350 px
**Severity:** Medium · **Files:** `index.css`
**What I found:** `grid-template-columns: 1fr 800px` with a ≥550 px board column inside a 1280 px container.
**Resolution:** `auto minmax(0, 1fr)`.
**Verification:** Desktop screenshot at 1366 px.

#### Finding F-50: Accessibility gaps
**Severity:** Medium · **Files:** `ChessBoard.tsx`, `AITutor.tsx`, `AudioBtn.tsx`
**What I found:** Squares had no accessible names (only a Unicode glyph), the tutor header was a clickable `<div>` (no keyboard), the audio button was icon-only and unlabeled, there were no focus styles, legal-move/selection cues were colour-only, and there were no live announcements.
**Resolution:** See §21.
**Verification:** App tests (accessible names, roving tabindex, `aria-expanded`), browser smoke (arrow-key focus).

#### Finding F-51: Speech crashed on unsupported browsers
**Severity:** Medium · **Files:** `App.tsx`
**What I found:** `new SpeechSynthesisUtterance(text)` ran on **every move, before** checking `audioEnabled`. In browsers without the Web Speech API that throws `ReferenceError`, breaking every move.
**Resolution:** Feature detection; the toggle is disabled with an explanation where unsupported.
**Verification:** lib test (jsdom has no speech API → no-op), App test (disabled toggle).

#### Finding F-52: Speech could pile up and only said the square
**Severity:** Low · **Files:** `App.tsx`
**Resolution:** `speechSynthesis.cancel()` before each announcement, once-per-ply keying, and fuller phrasing ("White knight to f3, check").

#### Finding F-53: "Moves played" off by one
**Severity:** Low · **Files:** `AITutor.tsx`
**What I found:** `Math.floor(len/2) + 1` showed 1 before any move.
**Resolution:** `Math.ceil(plies/2)`.

#### Finding F-54: Tailwind classes without Tailwind
**Severity:** Low · **Files:** `AITutor.tsx`
**What I found:** `opacity-60 cursor-not-allowed` did nothing; the Tailwind/PostCSS configs were present but unused (DESIGN.md says they switched to plain CSS).
**Resolution:** Classes and configs removed.

#### Finding F-55: Title, favicon and font loading
**Severity:** Low · **Files:** `index.html`, `index.css`
**What I found:** The title was "chesspal", the favicon was Vite's logo, and the Google Font loaded via a render-blocking CSS `@import`.
**Resolution:** A proper title and description meta, a chess favicon, and the font loaded via `<link>` with preconnect.

### Dead code, documentation and testing

#### Finding F-56: Supabase remnants
**Severity:** Low · **Files:** `src/config/supabaseClient.ts`, `client/src/lib/supabase.ts`, `@supabase/supabase-js`
**Resolution:** Deleted (both files were fully commented out and not imported anywhere, verified by grep).

#### Finding F-57: Unused files and configs
**Severity:** Low · **Files:** `utils/aiTutor.ts` (never imported), `BoardGridLabels.tsx` (never imported; its import path `./assets/A.png` was wrong relative to `components/`), `A.png`, `react.svg`, `App.css` (entirely commented out and not imported), duplicate `tailwind.config.{js,cjs}` and `postcss.config.{js,cjs}`, `notes.txt` (scratch notes)
**Resolution:** Deleted after grep-verifying there were no imports. Content worth keeping from `notes.txt` is reflected in this report.

#### Finding F-58: Stale documentation
**Severity:** Medium · **Files:** `README.md`, `PROGRESS.md`, `TESTING.md`, `DESIGN.md`
**What I found:** Two-terminal run instructions, a Render URL, "Node 20", GPT SAN conversion presented as a feature, a broken image path in DESIGN.md, and tests recorded in a Google Doc.
**Resolution:** README rewritten. The old docs were moved to `docs/history/` with "Historical document" banners; the DESIGN.md image path was fixed.

#### Finding F-59: No automated tests
**Severity:** High · **Resolution:** 197 Vitest tests + a browser smoke test (§27–29).

#### Finding F-60: License situation
**Severity:** Informational · **Files:** `LICENSE`, `package.json`
**What I found:** A proprietary "All rights reserved" license; `"license": "UNLICENSED"`.
**Resolution:** Kept unchanged and documented accurately. No licensing was invented.

#### Finding F-61: Untracked root `package-lock.json` at baseline
**Severity:** Low · **What I found:** `git status` showed `?? package-lock.json` at the start.
**Resolution:** Regenerated for the new single package; it should be committed (`npm ci` on Vercel depends on it).

### Looked suspicious, turned out fine

- **Express 5 `app.get(/.*/)` catch-all.** Valid in Express 5. Irrelevant now.
- **Checkmate detection in the custom rules.** Correct for the moves it supported (F-07).
- **react-markdown XSS.** Safe by default (F-47).
- **Hint button double-click.** It was disabled while loading, so duplicate requests weren't the problem; stale results were (F-13).

---

## 4. Known Problems at the Start

| # | Known problem | Initial suspicion correct? | Actual root cause | What changed | Verification |
|---|---|---|---|---|---|
| 1 | Works on some computers, fails on others | **Yes** | Windows-only `stockfish.exe`, a CWD-relative path, and above all **no `'error'` handler on `spawn`**, so the server crashed wherever the binary couldn't start (F-25–F-27). Hard-coded localhost broke every non-local visitor (F-35). Docs pinned Node 20 because of WASM-loader experiments. | Engine in browser WASM, relative API URL, no native binaries | Real-browser smoke test, real-engine tests in Node, Vercel-style compile simulation |
| 2 | Tutor gives poor/inaccurate answers | **Yes** | The LLM was asked to invent tactics and grades with almost no data (F-19), graded the opponent's move (F-20), received wrong FENs (F-01) and LLM-generated SAN (F-18) | Engine-verified pipeline + fact checker + fallback (§12–13) | 60+ server tests; live AI run passed the fact checker |
| 3 | No meaningful automated tests | **Yes** | — | 197 tests + browser smoke | §29 |
| 4 | FEN loses castling/en passant | **Yes**, and worse: castling and en passant didn't exist in the rules at all, and the clocks were wrong too | F-01–F-03 | chess.js | FEN/castling/en passant tests |
| 5 | Direct state mutation | **Yes** | `gameState.turn = …`, `gameState.board = …`; the AI move depended on it (F-09, F-10) | Immutable reducer | gameModel tests |
| 6 | `setTimeout(() => 2500)` doesn't wait | **Yes** | No delay argument, not awaited (F-11) | Parallel, abortable 450–900 ms minimum think time | strength tests |
| 7 | API URL hard-coded to localhost:3001 | **Yes**, in **three** places (App, AIOpponent, unused aiTutor) | F-35 | Relative `/api/tutor` | tutorClient test, bundle scan |
| 8 | Windows `.exe` dependency | **Yes** | F-25 | Stockfish 19 WASM in a Web Worker | real-engine tests, browser smoke |
| 9 | High hint latency | **Yes** | New process + depth 20 + **two sequential OpenAI calls** (SAN conversion + explanation) per hint | Reused worker, cached analysis, one OpenAI call, deterministic SAN | Measured: ~4 s engine-only and ~8 s with AI, end to end in headless Chrome (§23) |
| 10 | New Stockfish process per request | **Yes** | F-28 | One reused worker per session | Engine test "reuses one worker across searches" |
| 11 | Tutor architecture allows hallucinated claims | **Yes** | The prompt required un-grounded claims; no output validation (F-19, F-21) | §13 safeguards | narrativeValidator tests |
| 12 | Documentation stale | **Yes** | F-58 | README rewrite; history archived | — |

---

## 5. Additional Problems Discovered

Problems **not** in the original description, found by the audit:

1. **Castling, en passant and promotion were completely unimplemented**, not just lost in FEN (F-02–F-04).
2. **Stalemate and all draw rules were missing**, and terminal positions could stall the game via `bestmove (none)` (F-05).
3. **Wrong SAN** (no disambiguation, check marks, castling or promotion notation) (F-06).
4. **Stale closure that dropped the human's move from history**, masked by the mutation bug (F-10).
5. **Engine failure deadlock, after which the user could move Black's pieces** (F-12).
6. **Stale hints for the previous position** (F-13).
7. **The tutor graded the opponent's move as "your last move"** (F-20).
8. **The server refused to start without an OpenAI key**, taking the AI opponent down with it (F-23).
9. **Unhandled `spawn` error crashing the server** (F-26), likely the single biggest cause of known problem #1.
10. **UCI command injection through the FEN** (F-32).
11. **The production build was failing** at the baseline commit (F-36).
12. **Open CORS + no validation/rate limiting on a paid-API proxy** (F-41, F-42).
13. **Speech synthesis threw on every move in unsupported browsers** (F-51).
14. **Mobile and mid-size desktop overflow** (F-48, F-49).
15. **A release-candidate React Compiler running on code that broke its assumptions** (F-16).
16. **GPL Stockfish binary committed without a license notice** (F-46).
17. **Mate scores ignored and perspective unhandled in evaluation parsing** (F-22).
18. **Off-by-one move counter, inert Tailwind classes, broken/unused components and configs** (F-53, F-54, F-57).

Problems discovered **during** the overhaul, all fixed:

- **D-1: Engine client race (my own code, caught by the real-engine tests).** The first version of `StockfishEngine.waitReady()` posted `isready` *before* registering the `readyok` listener. A browser Worker always replies asynchronously, so the browser smoke test passed, but a transport that replies synchronously (Stockfish in Node, once loaded) delivered `readyok` with no listener, and init timed out. Fixed with `sendAndWait()`, which registers first and then sends. This makes the client correct for any transport.
- **D-2: chess.js promotion behaviour.** I'd assumed chess.js defaults to a queen when promotion is omitted. In fact chess.js 1.4 **rejects** the move. That's stricter and better; the test now asserts it.
- **D-3: Fixture errors caught by real Stockfish.** Several hand-written test positions were wrong: a hanging-knight FEN that gave Black three knights, a fork that ends in a dead-drawn N vs K, a mate threat listing a White move as Black's defence, and a back-rank position that is mate in 1, not 2. The real-engine test caught every one, which is exactly why it exists. All were corrected.
- **D-4: Tooling.** npm 10.9.0 crashes (`Cannot read properties of null (reading 'edgesOut')`) when generating a lockfile from scratch for this dependency set. The lockfile was generated with npm 11. Stock npm 10.9 `npm ci`/`npm install` work fine with the lockfile (verified).
- **D-5: Vitest 3 security advisories** (tinypool and @vitest/mocker; dev-only) → upgraded to the patched Vitest 4.1.12. `npm audit`: 0 vulnerabilities.

---

## 6. Architectural Decisions

### 6.1 Chess rules: custom logic → chess.js
- **Problem:** The custom rules lacked castling, en passant, promotion, draws and correct SAN.
- **Options:** (a) fix the custom rules; (b) chess.js (already a dependency, unused).
- **Selected:** chess.js 1.4 as the single authority, wrapped by a thin, tested layer (`src/shared/chessRules.ts`).
- **Why:** Battle-tested, complete (including FEN validation, repetition and the fifty-move rule), and usable in both browser and Node.
- **Trade-offs:** Replaying the move list on every change is O(n), negligible at chess game lengths (≤600 plies enforced).
- **Rejected:** Fixing the custom code: more code to maintain, and a guaranteed second source of truth.

### 6.2 Game state shape: the move list is the state
- **Problem:** Hand-synchronised duplicate state (F-08).
- **Selected:** Store `{gameId, playerColor, moves[]}`; derive the board, FEN, turn, legal moves and outcome via `snapshot()`.
- **Why:** Repetition detection needs the history anyway; impossible states can't be represented.
- **Trade-off:** Derivation cost per change, which is tiny.
- **Rejected:** Keeping a mutable `Chess` instance in React state (mutation inside state).

### 6.3 Engine location: browser WASM vs server
- **Options:** (a) native Stockfish on a server/VM; (b) Stockfish WASM in a Vercel Function; (c) Stockfish WASM in the browser.
- **Selected:** (c).
- **Why:** It works on every modern browser and OS, needs no server CPU, has no function time limits or cold-start engine loads, keeps the engine fully interactive (opponent moves need no network), and scales with users for free. Vercel Functions are poorly suited to multi-second CPU-bound searches per request.
- **Trade-offs:** Analysis quality depends on the user's device (mitigated by the depth target plus a time cap, with the depth shown in the UI). The server can't independently verify evaluation numbers (§13, §39).
- **Rejected:** (a) brings back platform and ops burden; (b) brings time limits, cost, and per-request engine startup.

### 6.4 Which WASM build: lite single-threaded
- **Options in `stockfish@19.0.1`:** full (≈94 MB, threads, needs COOP/COEP), full single-threaded (≈94 MB), lite threaded (≈1.6 MB, needs COOP/COEP), **lite single-threaded (≈1.9 MB, no special headers)**, ASM.js (slow).
- **Selected:** lite single-threaded.
- **Why:** Multi-threaded builds need cross-origin isolation (COOP/COEP headers), which complicates hosting and breaks third-party resources such as the Google Font unless they're CORP-enabled. The full network is a 94 MB download. Lite is still far stronger than any human; in Node it found mate-in-1 at depth 18 / MultiPV 3 in ~0.6 s.
- **Trade-off:** Weaker than full Stockfish; documented.

### 6.5 Engine lifecycle: one reused worker with a serialized queue
- **Problem:** Avoid per-request startup, and guarantee that output from one search can't be attributed to another.
- **Selected:** `StockfishEngine` wraps one Worker. Jobs run FIFO through a promise chain. Cancellation sends `stop` and **waits for `bestmove`** before the next job (the UCI-correct drain). Options are cached and only changed values re-sent. There are timeouts at every stage; a hung worker is terminated and transparently replaced; after two init failures the engine reports "unavailable".
- **Rejected:** Creating a worker per search (startup cost on every move); interleaving searches (UCI has no request IDs, so output can't be safely demultiplexed).

### 6.6 Server: Express → Vercel Functions with Web-standard handlers
- **Selected:** Framework-agnostic core (`server/tutorService.ts`), a Web `Request → Response` layer (`server/http.ts`), Vercel entry points (`api/tutor.ts`, `api/health.ts`), and a Vite dev/preview middleware that serves the same handlers locally.
- **Why:** Vercel-native, no long-running server, and identical code paths in dev, preview and production. No Vercel CLI is needed locally.
- **Trade-off:** In-memory rate limiting and caching are per instance.
- **Rejected:** Keeping Express on Render (Vercel was the chosen host; Express would need a separate host for the API).

### 6.7 Trust boundary: client engine data, server verification
- **Decision:** The browser sends raw engine lines. The server replays the game, validates every PV move for legality, recomputes all SAN and facts, and computes the grade itself.
- **Why:** Everything deterministic is recomputed server-side. Only the evaluation numbers come from the client, and a tampered client can only mislead its own tutor (no other user is affected).

### 6.8 LLM output: Responses API + strict JSON Schema + zod + fact checker
- **Selected:** OpenAI Responses API with `text.format: json_schema, strict: true`; zod validation; the custom fact checker; one retry with the checker's feedback; deterministic fallback.
- **Why:** Structured Outputs guarantees the shape; zod guarantees types and lengths; the fact checker guards content.
- **Rejected:** `json_object` mode (shape not guaranteed); free text with frontend parsing; using the LLM for any computable fact.

### 6.9 Facts the LLM gets: only deterministic or engine-backed
- **Decision:** Material, loose pieces (an explicitly labelled static count), checks, mate-in-one, opponent threats via a null move, castling/en passant/promotion availability, pawn structure and king-safety indicators. **No** fuzzy tactical detectors (pin/fork/skewer).
- **Why:** Labels that can't be established reliably are never fabricated. The prompt allows tactical words only when the engine line plainly shows them, and allows "positional" as a valid answer.

### 6.10 Move grading: win%-based with mate rules
- See §15. Rejected: raw centipawn thresholds (nonsense in decided positions).

### 6.11 Race safety: position keys + AbortController + reducer guard
- See §16. Three layers: abort in-flight work, check `signal.aborted` before any state update, and have the reducer reject moves whose `expectedKey` doesn't match.

### 6.12 Validation on both sides of the API
- The client validates the server response with the same zod schema and checks that the FEN matches. Defence in depth against deployment mismatches.

### 6.13 Removing React Compiler and react-markdown
- The compiler was an RC with no measurable benefit (F-16). react-markdown was unnecessary once output became structured.

### 6.14 Coordinates as text instead of PNGs
- Required for responsiveness and for flipping the board when playing Black; visually matches the old grey uppercase labels.

### 6.15 Testing: Vitest + real engine + system-browser smoke test
- Vitest fits Vite. Real Stockfish runs in Node through the actual engine client, so the test positions are verified against the real engine, not mocks. `playwright-core` drives an installed Chrome/Edge, so no browser download is needed.

### 6.16 Default model `gpt-5-mini`, configurable
- A current, inexpensive model with Structured Outputs; reasoning effort `low` for latency. Overridable via `OPENAI_MODEL` (non-reasoning models get `temperature: 0.3`). Verified live: the default model produced output that passed the fact checker on the first attempt.

### 6.17 Client env prefix `CHESSPAL_PUBLIC_`
- Prevents any stale `VITE_*` entries in a local `.env` from being inlined into the bundle (F-44).

---

## 7. Final Architecture

```mermaid
flowchart TB
    subgraph Browser["Browser (any modern desktop/mobile browser)"]
        UI["React components<br/>ChessBoard · AITutor · GameSettings · GameStatus · MoveHistory"]
        Ctrl["useGameController<br/>position keys · AbortControllers"]
        Model["gameModel reducer<br/>state = move list"]
        Rules["chess.js<br/>(src/shared/chessRules)"]
        Engine["StockfishEngine<br/>serialized queue · stop+drain · timeouts"]
        Worker["Web Worker<br/>Stockfish 19 lite WASM"]
        Analyzer["PositionAnalyzer<br/>depth 18 · MultiPV 3 · FEN cache"]
        Client["tutorClient<br/>relative /api/tutor · zod-validated"]
        UI <--> Ctrl
        Ctrl --> Model --> Rules
        Ctrl --> Engine --> Worker
        Ctrl --> Analyzer --> Engine
        Ctrl --> Client
    end
    subgraph Vercel["Vercel"]
        Static["Static assets<br/>dist/ + /engine/*.wasm"]
        Fn["api/tutor.ts<br/>(Vercel Function)"]
        subgraph Pipeline["server/"]
            Http["http.ts<br/>method · origin · size · JSON"]
            Svc["tutorService.ts<br/>rate limit · zod · cache"]
            Ctx["tutorContext.ts<br/>replay · verify PVs · facts · grade"]
            Prompt["tutorPrompt.ts"]
            LLM["openaiNarrator.ts<br/>Responses API · strict schema"]
            Check["narrativeValidator.ts"]
            Fall["fallbackNarrative.ts"]
        end
        Fn --> Http --> Svc --> Ctx --> Prompt --> LLM --> Check
        Check -- retry once --> Prompt
        Check -- fails --> Fall
    end
    Client -- "POST moves + engine lines" --> Fn
    Svc -- "TutorResponse (facts + narrative)" --> Client
    LLM <--> OpenAI[(OpenAI API)]
```

### 7.1 Data flow: one player move

1. A click or tap → `onSquareClick` → if it's the player's turn, select a piece or pick a legal target (from `snapshot.legalMoves`). A promotion opens the picker.
2. `dispatch({type:'move', uci, expectedKey})` → the reducer validates with chess.js and appends a `PlayedMove` (SAN, FEN before/after).
3. The new snapshot shows it's the engine's turn → an effect starts `engine.search(opponentSearch(level, fen, signal))` in parallel with the minimum think time.
4. `bestmove` → `dispatch({type:'move', uci: bestMove, expectedKey})`. A late or stale result is aborted, ignored, or rejected by the key check.
5. `useMoveAnnouncer` announces the move once (aria-live, and speech if enabled).

### 7.2 Data flow: hint

See §12.

### 7.3 Environment variables

`OPENAI_API_KEY` and `OPENAI_MODEL` (server only). See §36.

### 7.4 Loading and error states

- Status under the board: "Loading Stockfish…", "Stockfish (Level) is thinking…" (with spinner), "Your move." / "Check! Your move.", an engine error with **Retry**, an init failure with reload advice, and the game-over banner.
- Tutor button labels show the real stage ("Stockfish is analyzing…", "ChessPal is studying the position…") plus a live-region loading line. There are no fake progress percentages.

---

## 8. Chess Rules and Game-State Overhaul

**Before:** `chessLogic.ts` (pseudo-legal geometry + self-check filter) plus hand-maintained fields in `App.tsx`. Castling, en passant, promotion, stalemate, draws and correct SAN were missing; the FEN used placeholders.

**Now:** chess.js is the only rules implementation, used through `src/shared/chessRules.ts` (browser and server) and `src/game/gameModel.ts` (browser state).

| Topic | Implementation | Tests |
|---|---|---|
| Legal moves | `chess.moves({verbose:true})` from the derived snapshot; illegal moves never reach state (reducer try/catch, `playUci` returns null) | chessRules "legal and illegal moves", gameModel "rejects illegal moves" |
| FEN | `chess.fen()` (en passant square written only when a capture is legal, per chess.js) | FEN suite incl. round-trips |
| SAN | chess.js (disambiguation, `+`, `#`, `O-O`, `=Q`) | disambiguation, check/mate marks |
| UCI | `parseUci` (strict regex), `moveToUci`, `uciToSan`, `pvToSan` | UCI suite incl. injection strings |
| Castling + rights | chess.js; rights lost on king/rook moves; can't castle out of/through/into check | castling suite |
| En passant | chess.js; captured pawn removed; expires after one move | en passant suite |
| Promotion | Picker UI → `{promotion}`; engine UCI includes the piece letter; a last-rank move without a piece is rejected | promotion suite, controller, App |
| Check / checkmate / stalemate | `getOutcome` + `inCheck`; the king-in-check square is highlighted (with an "in check" label) | termination suite |
| Repetition | chess.js position history from the full replay | threefold tests (rules + reducer) |
| Fifty-move rule | `isDrawByFiftyMoves` (100 half-moves). The 75-move rule isn't separately modelled (the game ends at 50). | fifty-move test |
| Insufficient material | chess.js (K v K, K+minor v K, etc.) | insufficient-material test |
| Move counters | halfmove clock / fullmove number from chess.js | clock tests |
| Restart | `new-game` action increments `gameId`; stale work is dropped | gameModel + controller restart tests |

**Edge cases discovered:** chess.js omits the en passant square from FEN when no capture is possible (documented in a test); chess.js rejects promotion without a piece (D-2); the old code's `bestmove (none)` handling (F-05). Threefold repetition and the fifty-move rule end the game automatically (a deliberate casual-play choice, documented).

---

## 9. Stockfish Overhaul

**Old integration:** a new `stockfish.exe` child process per request, depth 20, no handshake, no error handling or timeouts, chunk-split parsing, injectable FEN (F-25–F-33).

**Final integration:**

- **Binary:** `stockfish@19.0.1` npm package → `scripts/copy-stockfish.mjs` copies `stockfish-19-lite-single.js/.wasm` to `public/engine/stockfish.js/.wasm`, plus the license (`predev`/`prebuild` hooks; the output is gitignored). The worker script finds its `.wasm` by replacing its own extension, so both files keep the same stem.
- **Why it's cross-platform:** It's plain JavaScript + WebAssembly in a Web Worker, which every modern browser on Windows, macOS, Linux, Android and iOS supports. Single-threaded means no SharedArrayBuffer and no COOP/COEP.
- **Initialisation:** `App` creates the services inside an effect (StrictMode-safe) → `engine.init()` → `uci`/`uciok` (20 s timeout, which allows for a slow first WASM download on phones) → `isready`/`readyok` (10 s). The UI shows "Loading Stockfish…" until ready.
- **Lifecycle:** One worker per page. `dispose()` on unmount terminates it and rejects pending work. A crash or hang tears the worker down and the next job starts a fresh one. Two consecutive init failures → `unavailable` (permanent for the session; the UI recommends reloading or a modern browser). A missing Worker/WebAssembly fails fast as `unavailable`.
- **UCI communication:** `setoption` only for changed values, then `isready`; `position fen …`; `go depth D movetime T`. Waiters are registered **before** sending (D-1). Messages are split on newlines defensively.
- **Search settings:** Analysis: `UCI_LimitStrength false`, `Skill Level 20`, `MultiPV 3`, `go depth 18 movetime 15000`, with a hard timeout of 20 s. Opponent: see §10. PVs are truncated to 24 plies.
- **Evaluation parsing:** `parseInfoLine` reads `depth`, `multipv`, `score cp|mate` and `pv`, and discards `lowerbound`/`upperbound` lines. The final line per MultiPV index is the latest one received. Scores stay in side-to-move perspective in the engine layer; `score.ts` converts explicitly.
- **Mate scores:** Kept as `{kind:'mate', value}` end to end (display `M3` / `−M2`; win% 100/0; cp-loss maths maps mates beyond ±1000).
- **Cancellation:** Abort → `stop` → wait for `bestmove` → reject with `aborted`. If the engine ignores `stop` for 3 s it is terminated (the queue never deadlocks). A job aborted while queued never touches the engine.
- **Stale-result protection:** Queue serialization (results always belong to their own job) + `result.fen` echo + controller position keys + reducer `expectedKey`.
- **Caching:** `PositionAnalyzer` keeps an LRU of 64 FENs. A cached MultiPV-3 result satisfies a MultiPV-1 request. Asking for a hint twice, or grading a move whose position was already analysed, costs no engine time.
- **Mobile considerations:** The lite build (1.9 MB), the depth target with a time cap, and the depth shown in every hint.
- **Failure handling:** §17.

---

## 10. Computer Difficulty System

| Level | Options | Search | Rating label |
|---|---|---|---|
| Beginner (default) | `UCI_LimitStrength false`, `Skill Level 0`, `MultiPV 1` | `depth 8 movetime 300` | "for new players" |
| Casual | `Skill Level 4` | `depth 10 movetime 400` | "for improving players" |
| Intermediate | `UCI_LimitStrength true`, `UCI_Elo 1500` | `movetime 600` | ≈1500 |
| Advanced | `UCI_Elo 1900` | `movetime 800` | ≈1900 |
| Expert | `UCI_Elo 2400` | `movetime 1000` | ≈2400 |
| Maximum | unrestricted (`Skill Level 20`) | `movetime 1500` | full strength |

- **Why these values:** `UCI_Elo` has a floor of 1320 in Stockfish (confirmed from the engine's `option` output), so the weakest levels use `Skill Level`. Skill-based levels don't get Elo labels because there's no calibrated number for them. The Elo levels are labelled "≈" because Stockfish's calibration used longer time controls and the full network.
- **Default:** Beginner, matching the default tutor level, for a learning-focused app.
- **Safety timeout:** `movetime + 5 s`, after which the search is stopped gracefully.
- **Natural delay:** a 450–900 ms random minimum, run in parallel with the search.
- **Changing difficulty mid-game:** Supported. It's read from a ref when each search starts, so a running search is never restarted or corrupted, and the new level applies from Stockfish's next move (stated in the UI help text). Tested.
- **Verification:** The real-engine test confirms every level returns a legal move; unit tests check the option mapping and the Elo floor.

---

## 11. AI Tutor — Original Problems

The original pipeline was `/api/hint`: Stockfish depth 20 (best move only) → GPT converts UCI to SAN → GPT writes "Hint / Evaluation of Last Move / Position Summary / Tactical Motifs" in a JSON object with a free-form markdown `explanation`.

Why it produced weak or incorrect advice:

1. **Wrong input position** (F-01): castling and en passant were missing from the FEN.
2. **Almost no engine data:** only the best move, with no evaluation, no candidate lines and no mate information.
3. **The model was asked to calculate:** grade the last move, find tactical motifs, summarise threats, all without data (F-19).
4. **It graded the wrong move:** the opponent's (F-20).
5. **The SAN itself came from the LLM** (F-18), so even the "engine move" could be hallucinated.
6. **No validation:** nothing checked that the explanation matched the engine or even mentioned legal moves (F-21).
7. **No failure path:** errors showed "Error" (F-23).
8. **Persona pressure:** "world-class chess coach (2800+ Elo)… MUST always obey Stockfish tactics" encouraged confident invention while providing nothing to obey.

---

## 12. AI Tutor — Final Pipeline

```text
Player presses Get Hint (only on the player's turn, engine ready, no hint in flight)
│
├─ [browser · Stockfish]       analyse current position: depth 18, MultiPV 3 (cached per FEN)
├─ [browser · Stockfish]       analyse position before the player's last move: MultiPV 3
├─ [browser · deterministic]   if the played move is one of those lines, take its score; otherwise
│                              analyse the position after it (MultiPV 1)
├─ [browser]                   POST /api/tutor { skill, playerColor, moves[UCI], analysis, lastMove }
│                              (AbortController: any position/skill change cancels)
│
├─ [server · http]             POST only · same-origin · JSON · ≤64 KB
├─ [server · service]          rate limit (20/min/client/instance) · zod schema
├─ [server · chess.js]         replay all moves → reject illegal / game over / wrong turn
├─ [server · chess.js]         every PV legal in its position, else reject (stale analysis)
├─ [server · deterministic]    SAN for all lines · best move · evaluation from the player's view + words
│                              grade of the player's last move (classifyMove) · opponent's last move
│                              position facts (material, loose pieces, checks, mate-in-1, threats via
│                              null move, castling/ep/promotion, pawn structure, king safety)
│                              allowed-SAN sets · piece@square sets · mate distances
├─ [server · cache]            identical verified request → cached response (AI successes only)
├─ [server · OpenAI]           prompt = rules + level policy + verified facts (JSON)
│                              Responses API, strict JSON schema → narrative fields only
├─ [server · validation]       zod → fact checker (§13) → retry once with the checker's issues
│                              → still failing / API error → deterministic fallback narrative + notice
│
└─ [browser · validation]      zod-validate the response · confirm facts.fen === current FEN
                               · render; spoiler gating by level; source label shown
```

**Responsibilities:**

| Component | Does | Never does |
|---|---|---|
| chess.js | Legality, replay, SAN, FEN, outcome | — |
| Stockfish | Evaluations, best move, candidate lines, mate distances | Explain |
| Deterministic app code | Fact extraction, the grade, perspective, what to reveal, threat detection, fallback text | Guess |
| OpenAI model | Explanatory prose, adapted to the level | Choose moves, compute evaluations, grade moves, convert notation |
| Validation code | Schema + chess-consistency checks; reject, retry, fall back | — |

**Calculation vs explanation:** every number, move, label and line shown in the UI comes from the `facts` object (engine + deterministic code). The model's output is limited to the `narrative` fields, which are checked against those facts.

---

## 13. Anti-Hallucination Safeguards

1. **The engine is authoritative for the best move.** `facts.bestMove` comes from Stockfish's line 1, converted with chess.js. The UI's "Best move: X" header comes from facts, never from the model.
2. **SAN is generated deterministically** (no LLM conversion).
3. **Server-side replay** of the entire game; illegal histories are rejected.
4. **PV legality verification:** any engine line that isn't legal in its position → 400 `analysis-mismatch`.
5. **Structured output:** strict JSON Schema (Structured Outputs) + zod.
6. **Move-reference check:** every SAN-like token (piece moves, pawn captures, promotions, castling) in every field must be legal now, part of a verified line (current or previous position), recent history or a computed threat.
7. **Best-move field restriction:** `bestMoveExplanation` may mention only the best line, the candidates' first moves, threats and recent moves.
8. **No alternative recommendation:** at Beginner/New levels the explanation must name the engine move, and any move named in `guidance` must include it.
9. **Piece-location check:** "the bishop on c5" must match a piece actually on c5 in the current position, the positions before the last four moves, or along the best line or the previous best line.
10. **Mate claims:** "mate in N" must match an engine mate distance; any mention of mate needs mate evidence (a mate score, a mate-in-one, a mate threat, or `#` in a line).
11. **No model-written evaluations:** signed numbers and "centipawn" are rejected (the app shows the engine's number).
12. **Spoiler control:** at Intermediate/Advanced, the best move may not appear in the summary, guidance or opponent idea.
13. **Grade consistency:** a "best/excellent/good/forced" move may not be called a blunder; a "mistake/blunder" may not be praised.
14. **Unsupported themes dropped** (for example "en passant" with no en passant available).
15. **Retry with feedback, then deterministic fallback.** Known-bad analysis is never shown; the user sees a notice explaining that the explanation came from the engine.
16. **Stale-position detection:** abort on change; the client checks the response FEN matches.
17. **Prompt rules:** "You are NOT a chess engine… if the reason is not an obvious tactic, say it is positional".

**What can't be guaranteed:** whether the *reasoning* in the prose is good chess. A model could say a correct move "controls the centre" when the real point is subtle. Squares mentioned without a piece (for example "pressure on f7") aren't individually verified, nor are many idiomatic claims. Regexes can't parse all English; for example "Black is not threatening mate" would be rejected as a mate claim (a false reject, which errs on the safe side). Hallucination is therefore **substantially reduced and contained, not eliminated.**

---

## 14. Tutor Skill Levels

| Level | Audience | Best move | Explanation depth | Terminology | Prompt policy (`src/shared/tutorLevels.ts`) |
|---|---|---|---|---|---|
| New to chess | Just learned the moves | Revealed | What the piece does, what danger it stops | Explained in a few words | Plain words, short sentences, explain any term |
| Beginner (≈400–1000) | Knows the basics | Revealed | Main reason + idea + opponent threat | Light | Recommend directly, name the idea |
| Intermediate (≈1000–1600) | Club learners | Behind "Show best move" | Where to look, which piece/idea, threats | Normal, undefined | Guidance must not name the best move (enforced) |
| Advanced (≈1600+) | Strong players | Behind "Show best move"; top-3 engine lines shown after reveal | Critical factors, candidates | Concise | No basics; best move only in `bestMoveExplanation` (enforced) |

Evaluation numbers are shown for Intermediate/Advanced, and a verbal description for New/Beginner. The level is stored in `localStorage` (`chesspal:settings:v1`), with every access guarded. Changing level discards the current hint.

---

## 15. Move Classification System

Implementation: `src/shared/classification.ts`, invoked on the server in `tutorContext.ts`.

- **Before:** `bestBefore` is the engine's line-1 score in the position before the player's move (player to move).
- **After:** if the played move appears in that MultiPV search, its own score is used (same search, so it's comparable); otherwise the dedicated post-move analysis score, negated to the player's perspective.
- **Win%:** `50 + 50·(2/(1+e^(−0.00368208·cp)) − 1)`, cp clamped to ±1000, mate = 100/0.
- **Labels:**
  - Forced (one legal move)
  - Best (matches engine line 1)
  - Excellent (drop < 2)
  - Good (< 10)
  - Inaccuracy (< 20)
  - Mistake (< 30)
  - Blunder (≥ 30)
- **Mate rules:** a missed forced mate is at least an Inaccuracy (choosing a *slower* mate is not penalised); walking into a forced mate is a Blunder unless win% before was ≤ 10 (already lost).
- **Also reported:** centipawn loss (mates mapped to ±2000, clamped) and win% loss.
- **Edge cases tested:** decided positions (+12 → +7 = Good; −9 → −14 = Excellent), throwing away a win (+5 → −2 = Blunder), engine noise where the played move scores "better" than best (loss floored at 0), slower mates.
- **Limitations:** The thresholds are conventions, not truths. The evaluations come from depth-18 lite-network searches, which can disagree slightly between runs. A different search depth for the "after" position can introduce noise (mitigated by preferring same-search scores). There's no "Brilliant" or "Book" category.

---

## 16. Async and Race-Condition Work

**Race conditions found in the original code:** the stale-closure engine move (F-10); the deadlock after engine failure, plus moving the opponent's pieces (F-12); stale hints (F-13); the `aiThinking` window (F-15); no cancellation (F-14).

**Safeguards now:**

| Concern | Mechanism |
|---|---|
| Engine requests | One effect per position key; `AbortController` aborted on cleanup (position change, new game, unmount); `signal.aborted` checked before dispatching |
| Engine result for an old position | Reducer rejects `expectedKey` ≠ current `gameId:ply` |
| Overlapping searches | Serialized queue; stop + drain before the next job |
| Board changes during analysis | Hint keyed by `positionKey|skill`; effect cleanup aborts it; results for other keys are hidden |
| Restart during analysis | `newGame` aborts the hint, increments `gameId`, queues `ucinewgame` |
| Duplicate clicks | Board input only on the player's turn and with no promotion pending; one move per position key |
| Duplicate hint requests | Button disabled while a hint is in flight; client and server caches return identical results without new calls |
| Request IDs / position matching | Position keys + `facts.fen` comparison |
| Component unmount | Engine disposed; hint aborted; async completions check `signal.aborted` |
| Difficulty change mid-search | Read via ref at search start; no restart |
| StrictMode double effects | Services created in an effect and disposed in cleanup; announcer keyed by ply |

**Verification:** the controller tests reproduce each race deterministically with a deferred-promise fake engine (§28); the browser smoke test reproduces restart-during-thinking with the real engine.

---

## 17. Error Handling

| Scenario | User sees | Developer sees |
|---|---|---|
| Stockfish fails to load (first time) | "Loading Stockfish…" → error with reload advice | `[engine] failed to start` (dev) |
| Browser lacks Worker/WASM | "Stockfish cannot run in this browser. Please try an up-to-date Chrome, Edge, Firefox or Safari." | — |
| Worker crash mid-move | "Stockfish stopped unexpectedly." + **Retry Stockfish's move** | `[engine] worker error` |
| Engine hang | Search stopped at timeout (move used), or worker replaced → retryable error | — |
| Analysis failure during hint | "Stockfish ran into a problem. Please try again." + **Try again** | `[game] hint failed` |
| OpenAI not configured | Engine-only explanation + notice "The AI tutor is not configured…" | `OPENAI_API_KEY is not set` warning (name only) |
| OpenAI timeout / 5xx / network | Engine-only explanation + "unavailable right now" notice | `AI explanation request failed {code}` (one retry) |
| OpenAI 429 / quota | Engine-only explanation + "busy right now" notice | code `rate-limited` (no retry) |
| OpenAI 401/403 | Engine-only + "unavailable" notice | code `auth` with HTTP status only (never the message) |
| Bad model name | Engine-only + notice | code `model`, "check OPENAI_MODEL" |
| Malformed or incomplete model output | Engine-only + notice | `malformed` / fact-checker issues |
| Fact check fails twice | Engine-only + "did not pass ChessPal's fact check" notice | issues logged |
| ChessPal rate limit | "Too many hint requests — please wait a few seconds and try again." | 429 + `Retry-After: 30` |
| Network down (client) | "Could not reach ChessPal. Check your connection and try again." | — |
| Client timeout (70 s) | "The tutor took too long to answer. Please try again." | — |
| Invalid / stale request | Friendly message from the server code | 400/409 with a code |
| Unexpected server error | "Something went wrong while preparing the explanation." | `[tutor] unhandled error <ErrorName>` |
| Speech unsupported | Sound toggle disabled with an explanation | — |
| localStorage blocked | Defaults used; preferences not saved | — |

No state is left loading forever: every engine stage has a timeout, the fetch has a 70 s timeout, and the server's AI attempts are bounded (25 s each, max 2 attempts, function `maxDuration` 60 s).

---

## 18. Security Audit

**Inspected:** all source files, both package manifests, `.gitignore`, git history (**filenames only**) for secret-like files, the client bundle (string scan), the logging paths and the CORS configuration. `.env` was **not** opened.

**Findings and changes:**

- **Secrets in git:** None found by filename search across all history. `.env` untracked and ignored. `.env.example` added (placeholders).
- **API key exposure:** The key is used only in server code (`server/openaiNarrator.ts` via `api/tutor.ts` / dev middleware). The bundle scan found no key name, no OpenAI host and no server code. Client env prefix narrowed to `CHESSPAL_PUBLIC_` (F-44).
- **CORS:** No `Access-Control-Allow-Origin` is sent; cross-origin browser POSTs → 403 (F-41).
- **Input validation:** zod with strict bounds; UCI regex; chess.js replay; FEN regex in the engine client (blocks UCI injection) (F-32, F-42).
- **Payload limits:** 64 KB (header and actual length checked); dev middleware stops reading past the limit.
- **Rate limiting:** 20 requests/min per client IP (`x-forwarded-for` first hop), per instance.
- **Error responses:** Generic messages; no stack traces.
- **Logging:** Codes and statuses only; the key and request bodies are never logged; OpenAI error messages aren't forwarded (they can contain key fragments).
- **Headers (Vercel):** `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`; API responses `Cache-Control: no-store`.
- **Dependencies:** `npm audit` → **0 vulnerabilities** (after replacing Vitest 3 with 4.1.12). Unused packages removed (smaller attack surface).
- **OpenAI data retention:** Requests are sent with `store: false`.
- **Remaining risks:** A determined attacker can still script requests (rate limiting is per instance), so set an OpenAI usage limit. Fact-checked text is still model-generated.

---

## 19. Cross-Platform Fixes

**Why it behaved differently between computers:**

1. `stockfish.exe` runs only on Windows (F-25).
2. On any machine where it couldn't start (non-Windows, wrong working directory, antivirus quarantine), the unhandled `spawn` error **crashed the server** (F-26, F-27).
3. Deployed or remote visitors' browsers called `localhost:3001` on their own machines (F-35).
4. The project depended on Node-version-sensitive experiments (PROGRESS.md describes Node 24 breaking WASM loaders), leading to the "use Node 20" rule.
5. The build itself failed (F-36), so environments that built from scratch got nothing.

**Now:** No native binaries and no child processes. The engine is WASM in a Worker (all modern browsers on Windows/macOS/Linux/Android/iOS 16+ per stockfish.js). The server is plain TypeScript running on Node ≥20.19 (Vercel's runtime or local). All URLs are relative.

---

## 20. Mobile Work

- **Board sizing:** `--square: min(64px, calc((100vw − 6rem)/8))`; ≤640 px: `calc((100vw − 4rem)/8)`. Pieces scale with `font-size: calc(var(--square) × 0.75)`.
- **Coordinates:** Text in grid tracks sized by `--square` (replacing the fixed PNGs).
- **Layout:** Single column below 1024 px; `minmax(0, …)` tracks; phone page padding 1 rem; the title uses `clamp()`.
- **Touch:** `touch-action: manipulation` (no double-tap zoom delay), tap-highlight removed, `user-select: none` on squares; the promotion buttons have a 44 px minimum touch size.
- **Viewport:** `viewport-fit=cover`; select boxes use 16 px text to prevent iOS zoom-on-focus.
- **Overflow:** `overflow-wrap: anywhere` in tutor text; move list scrolls (max 350 px, auto-scrolls to the latest move).
- **Testing:** Browser smoke at 375×740 (iPhone UA, touch) and 320×640: no horizontal scrolling, board within viewport, 38.9 px squares at 375 px, tap-to-move works; screenshots inspected. **Not tested on physical devices** (§32).

---

## 21. Accessibility

**Existing:** browser speech for destination squares and checkmate; Atkinson Hyperlegible font; button elements for squares.

**Problems:** F-50, F-51.

**Changes:**

- Every square has an accessible name: "e4, White pawn, legal move, last move, in check" (state is conveyed in text, not just colour).
- **Roving tabindex:** one Tab stop for the board, arrow keys move (respecting board orientation), Enter/Space activates.
- `aria-disabled` on squares when it isn't the player's turn.
- The board is a `role="group"` with a label that includes the orientation.
- The tutor header is a real `<button>` with `aria-expanded`/`aria-controls`.
- The audio toggle has a label, `aria-pressed` and visible text ("Sound on/off"), and is disabled with an explanation if unsupported.
- **Live regions:** move announcements (`.visually-hidden aria-live`), status line, tutor loading/result (`aria-live="polite"`, `aria-busy`), errors (`role="alert"`).
- The promotion picker is a `role="dialog"` with focus on the first choice, Escape to cancel and labelled buttons.
- Move grades are shown as **text** badges ("Mistake") as well as colour; the eval badge has an `aria-label`.
- `:focus-visible` outlines everywhere (inset on squares).
- Contrast: the disabled button is darkened to `#6b7280` (white text) and the empty-state text to `#6b7280`; the check highlight uses a strong red inset ring plus a label.
- Settings use native `<select>` elements with `<label>` and `aria-describedby` help text.
- `prefers-reduced-motion` slows the spinner and disables square transitions.

**Verified by:** the App tests (names, roving tabindex, `aria-expanded`, dialog roles) and the browser smoke test (arrow-key focus movement). **Not verified with a real screen reader** (§32).

---

## 22. Audio / Speech Synthesis

- **Before:** On every `makeMove` (both sides), `new SpeechSynthesisUtterance(to)` was created **before** checking whether audio was on. That crashes on browsers without the API (F-51). Only the square was spoken; there was no cancel, so utterances could pile up; "Checkmate!" was spoken separately.
- **Now (`src/lib/speech.ts`, `src/lib/useMoveAnnouncer.ts`):**
  - Feature detection (`speechSupported()`); `speak()` is wrapped in try/catch and returns false when unsupported.
  - Each move is announced **once**, keyed by `gameId:ply`. A ref guards against re-renders, StrictMode double effects, and toggling audio (turning audio on doesn't replay the previous move).
  - `speechSynthesis.cancel()` runs before each utterance, so no stale queue builds up; speech is cancelled when audio is turned off or a new game starts.
  - Phrasing: "White knight to f3, check.", "Black pawn takes pawn on d5.", "White castles kingside.", "… promotes to queen", "Checkmate — Black wins."
  - The same text goes to an aria-live region, so screen-reader users get announcements regardless of the sound toggle.
  - Announces both the player's and Stockfish's moves (as before), always for the move just made, so there are no wrong-turn announcements.
- **Tests:** unsupported → no-op; cancel-then-speak ordering; phrasing. **Actual audio output not verified** (headless browser).

---

## 23. Performance

**Measurements taken** (Windows 11, Node 22.12, desktop CPU; headless Chrome for browser numbers):

| Measurement | Result | Source |
|---|---|---|
| Stockfish 19 lite (Node) depth 18, MultiPV 3, Scholar's-mate position | `time 566` ms at depth 18; `bestmove` at ~739 ms including load | scratchpad probe |
| Stockfish init in Node | `uciok` ~120–170 ms | probes |
| Page load → "Your move." (engine ready), `vite preview`, headless Chrome | 469–479 ms | browser smoke step 1 |
| Player move → Stockfish reply (Beginner) | 757–944 ms (includes the 450–900 ms natural pause) | smoke |
| Hint, engine-only (3 analyses + API) | 3.9–4.2 s | smoke |
| Hint with live AI (`gpt-5-mini`, low reasoning) | 8.3 s, first-attempt fact-check pass | smoke `--with-ai` |
| Real-engine Vitest file (16 tests incl. all levels) | ~25 s | vitest |
| JS bundle | 385.13 kB (120.65 kB gzip) | vite build |
| CSS | 8.90 kB (2.74 kB gzip) | vite build |
| Engine assets | 28 KB JS + 1.85 MB WASM (cached 1 day) | build output |

**The old app's latency wasn't measured** (it wasn't run). It structurally required process spawn + depth-20 search + two sequential OpenAI calls per hint.

**Optimisations:** a reused worker (no per-request startup); FEN-keyed analysis cache; same-search scores reused for grading (often avoiding a third analysis); one OpenAI call instead of two; client and server response caches; removed react-markdown/remark-gfm and the Supabase SDK; font via `<link>` + preconnect; derived state via `useMemo`.

**Bundle note:** zod (~50 KB min) is included in the client so API responses can be validated. That's acceptable for the safety it buys, and it could be swapped for `zod/mini` later.

---

## 24. Dependencies

### Added

| Package | Purpose | Why chosen |
|---|---|---|
| `stockfish@19.0.1` (pinned) | Stockfish WASM builds | The maintained stockfish.js (Chess.com-backed) distribution; includes a single-threaded lite build that needs no COOP/COEP |
| `zod@^4.1.12` (4.6.7 installed) | Runtime validation (API, model output) | Standard, typed; shared by client and server |
| `vitest@^4.1.12` | Test runner | Native to Vite; 4.1.12 is the patched release (Vitest 3 had advisories) |
| `@testing-library/react`, `@testing-library/user-event`, `@testing-library/jest-dom` | Component/hook tests | Behaviour-focused testing |
| `jsdom@^26` | DOM for component tests | Vitest environment |
| `playwright-core@^1.55` (1.64.1) | Browser smoke test with an installed Chrome/Edge | No browser download needed |

### Removed

| Package | Why |
|---|---|
| `@supabase/supabase-js` | Unused (all Supabase code commented out) |
| `express`, `cors`, `dotenv` | Express server replaced by Vercel Functions + Vite middleware |
| `react-markdown`, `remark-gfm` | Output is structured plain text |
| `stockfish.wasm` | Unused; old threaded SF11 build |
| `tailwindcss`, `@tailwindcss/postcss`, `autoprefixer`, `postcss` | Tailwind not used (plain CSS) |
| `babel-plugin-react-compiler` (RC) | Risk without benefit (F-16) |

### Updated / kept

| Package | Old (installed) | New (installed) | Reason |
|---|---|---|---|
| chess.js | 1.4.0 (unused) | 1.4.0 (central) | Now the rules authority |
| openai | 6.9.1 | 6.49.0 (`^6.9.1`) | Same major; Responses API + Structured Outputs |
| react / react-dom | 19.2.0 | 19.3.1 (`^19.1.1`) | Fresh install within range |
| vite | 7.2.4 | 7.3.7 | Within range |
| @vitejs/plugin-react | 5.1.1 | 5.2.0 | Within range |
| typescript-eslint | 8.48.0 | 8.72.1 | Within range |
| @types/node | 24.10.1 | 22.20.5 (`^22.18.0`) | Match the Node 22 runtime / Vercel default |
| lucide-react, typescript, eslint, globals, react-hooks plugin, react-refresh plugin | — | same majors | Unchanged ranges |

---

## 25. Dead Code / Cleanup

| Removed | Why safe |
|---|---|
| `server.js` | Replaced by `api/` + `server/`; no imports |
| `engine/stockfish.exe` | Replaced by WASM; GPL notice issue (F-46) |
| `client/` directory (moved to root, then removed) | Contents migrated or replaced. **An empty `client/` folder may remain** because an editor process held a lock; it's empty and git ignores empty directories, so delete it manually. |
| `client/src/utils/chessLogic.ts`, `types/chess.ts` | Replaced by chess.js + new types |
| `client/src/utils/aiTutor.ts` | Never imported (grep) |
| `client/src/components/AIOpponent.tsx` | Replaced by the engine service/controller |
| `client/src/components/BoardGridLabels.tsx`, `assets/A.png` | Never imported; broken import path |
| `assets/LettersLabel.png`, `NumbersLabel.png` | Replaced by text coordinates |
| `assets/react.svg`, `public/vite.svg`, `App.css` | Unused template files / fully commented out |
| `src/config/supabaseClient.ts`, `client/src/lib/supabase.ts` | Fully commented out, not imported |
| `tailwind.config.{js,cjs}`, `postcss.config.{js,cjs}` | Tailwind not used |
| `notes.txt` | Scratch notes; relevant content captured here |
| `/healthz` route | Replaced by `/api/health` |
| Debug `console.log`s, empty effect, commented audio-tutor code | Noise |

**Moved (not deleted):** `DESIGN.md`, `PROGRESS.md`, `TESTING.md`, `architecture.jpg` and both PDFs → `docs/history/`.

---

## 26. File-by-File Change Log

### Created

```text
api/tutor.ts                 Vercel Function POST /api/tutor (module-scope service reuse)
api/health.ts                Vercel Function GET /api/health (reports "ai" | "engine-only")
server/tutorService.ts       Orchestration: rate limit, zod, context, cache, narrate, retry, fallback; RateLimiter
server/tutorContext.ts       Replay + PV verification + facts + grade + allowed-move/piece/mate sets
server/narrativeValidator.ts Fact checker (§13)
server/tutorPrompt.ts        System rules, level rules, verified-data JSON, strict JSON schema
server/openaiNarrator.ts     Responses API client, reasoning/temperature handling, safe error mapping
server/fallbackNarrative.ts  Deterministic explanations
server/http.ts               Web Request→Response layer: method, origin, content-type, size, JSON, 429 headers
server/devApiPlugin.ts       Vite dev + preview middleware for /api/tutor and /api/health
server/testHelpers.ts        Sample request/narrative builders (tests only)
src/shared/chessRules.ts     chess.js helpers: UCI/SAN/PV, replay, outcome, names/values
src/shared/positionFacts.ts  Deterministic facts (material, loose pieces, checks, mates, threats, structure, kings)
src/shared/classification.ts Win%-based grading + mate rules
src/shared/score.ts          Perspective, win%, cp maths, formatting, verbal description
src/shared/tutorLevels.ts    Skill levels and policies
src/shared/tutorProtocol.ts  zod schemas for request, narrative, facts, response, errors
src/engine/uci.ts            info/bestmove parsing
src/engine/stockfishEngine.ts Worker client (queue, cancel, timeouts, crash recovery, injection guard)
src/engine/createWorker.ts   Feature-detected Worker factory for /engine/stockfish.js
src/engine/strength.ts       Opponent levels, search params, natural think time
src/engine/analysis.ts       Full-strength MultiPV analysis with an LRU FEN cache
src/game/gameModel.ts        Immutable reducer; snapshot derivation; position keys
src/game/useGameController.ts Game orchestration hook (§16)
src/tutor/tutorClient.ts     Relative-URL API client with timeout, cancellation, validation, cache
src/lib/settings.ts          Persisted settings (guarded storage), side resolution
src/lib/speech.ts            Feature-detected speech + move descriptions
src/lib/useMoveAnnouncer.ts  Once-per-ply announcements (aria-live + optional speech)
src/components/GameSettings.tsx  Tutor level, opponent strength, play-as selectors
src/components/GameStatus.tsx    Status / errors / game-over banner
src/components/PromotionPicker.tsx Accessible promotion dialog
scripts/copy-stockfish.mjs   Copies engine build + license to public/engine
scripts/browser-smoke.mjs    Real-browser end-to-end smoke test
tests/setup.ts, tests/nodeStockfish.ts, tests/fakeServices.ts, tests/fixtures/positions.ts
tests/engine-positions.test.ts and 13 other *.test.ts(x) files (§28)
vercel.json, .env.example, public/favicon.svg, docs/history/README.md
CHESSPAL_OVERHAUL_REPORT.md (this file)
```

### Modified (rewritten)

```text
package.json        Single root package; new scripts (engine:copy, check, test:browser), deps (§24), engines
package-lock.json   Regenerated (was untracked at baseline)
.gitignore          + public/engine/, coverage, test-results, .vercel
README.md           Rewritten from scratch
src/App.tsx         Thin shell: services lifecycle, settings, controller, layout (no game logic)
src/main.tsx        Removed unused React import (the baseline build failure)
src/index.css       Responsive board, text coordinates, focus styles, new states; unused rules removed
src/components/ChessBoard.tsx  chess.js board, orientation, a11y labels, roving focus, check highlight, promotion overlay
src/components/AITutor.tsx     Structured result, real loading stages, errors/retry, spoiler gating, fixed counter
src/components/MoveHistory.tsx SAN from PlayedMove, <ol> semantics, auto-scroll
src/components/AudioBtn.tsx    Labels, aria-pressed, unsupported state
index.html          Title, description, favicon, font preconnect, noscript
tsconfig*.json      Three zones (app / node+server+tests); no allowImportingTsExtensions
eslint.config.js    Zones for browser, server/tests, scripts
vite.config.ts      Dev API plugin, envPrefix, Vitest config; React Compiler removed
docs/history/{DESIGN,PROGRESS,TESTING}.md  Historical banners; image path fixed
```

### Moved

`DESIGN.md`, `PROGRESS.md`, `TESTING.md`, `ChessPal.pdf`, `Showcase Demo Script - ChessPal.pdf`, `architecture.jpg` → `docs/history/`. `client/index.html`, `client/src/*` → root `index.html`, `src/*` (then rewritten as above).

### Deleted

See §25.

---

## 27. Testing Strategy

- **Framework:** Vitest 4 (node environment by default; `// @vitest-environment jsdom` for component/hook files), Testing Library for React, and `playwright-core` for the browser smoke test.
- **Organisation:** colocated `*.test.ts(x)` next to the code; cross-cutting tests, fixtures and doubles in `tests/`.
- **Unit tested:** rules helpers, the reducer, score maths, grading, position facts, UCI parsing, engine client behaviour, strength mapping, settings, speech, tutor client, fact checker, prompt/schema, fallback text, error mapping, rate limiter.
- **Integration tested:**
  - **Real Stockfish** through `StockfishEngine` + `PositionAnalyzer` + `buildTutorContext`.
  - **Full server pipeline** through the `TutorService` and the HTTP layer with real Request/Response objects.
  - **Tutor client → real server handler** via an injected fetch.
  - **Controller hook** with the real reducer, real tutor pipeline (engine-only) and a controllable fake engine.
  - **App component** with fake services.
- **Browser / E2E:** `scripts/browser-smoke.mjs` (14 checks) against the production build in headless Chrome, in two modes: engine-only (deterministic) and `--with-ai` (live OpenAI).
- **Mocked:**
  - OpenAI: a scripted narrator that returns good, bad or malformed output, or throws typed errors. No network in the Vitest suite.
  - The Worker in engine unit tests: a scriptable fake for crashes, hangs and init failures.
  - The engine in controller/App tests: deferred promises, for deterministic races.
- **Intentionally NOT mocked:** chess.js (always real); Stockfish in `tests/engine-positions.test.ts`; the server pipeline in client/controller tests (the real handler is used); Request/Response objects.

---

## 28. Complete Test Inventory

| File | Tests | Covers |
|---|---|---|
| `src/shared/chessRules.test.ts` | 31 | UCI parse/round-trip/injection, UCI→SAN, disambiguation, check/mate SAN, PV conversion and illegality; legal/illegal moves, pins, replay; FEN clocks/rights/round-trips/en passant inclusion/halfmove; castling K/Q, rights loss (king/rook), through/into/out of check; en passant capture + expiry; promotion, underpromotion, no-piece rejection; check, checkmate (fool's mate), stalemate, insufficient material, threefold, fifty-move |
| `src/shared/scoreAndClassification.test.ts` | 19 | Perspective, win% monotonicity/symmetry/clamp, mate mapping, formatting, verbal description; best/forced, each threshold band, decided positions, missed mate, slower mate, allowed mate, already lost, negative-loss floor |
| `src/shared/positionFacts.test.ts` | 10 | Start position; hanging knight + capture; mate in one; mate threat via null move; castling/en passant/promotion availability; doubled/isolated/passed pawns; king safety; no threats in check; null-move FEN; piece@square keys |
| `src/game/gameModel.test.ts` | 9 | Initial snapshot; immutability; illegal rejection; stale engine move dropped; previous-game move dropped; play as Black; castling/en passant/promotion recorded; no moves after mate; threefold from history |
| `src/engine/stockfishEngine.test.ts` | 21 | UCI parsing (info/bounds/bestmove/none); handshake; worker reuse; option caching; FIFO attribution; cancel → stop → drain → next; queued-abort skip; graceful timeout; hung worker replaced; crash → reject → recover; init failures → unavailable; unsupported browser; injection-safe FEN; `(none)`; dispose; ucinewgame; analyzer full-strength options + cache; strength mapping and Elo floor; search params; think-time bounds |
| `tests/engine-positions.test.ts` | 16 | **Real Stockfish**: hangingKnight, fork, pin, mateInOne, backRankMate, mateThreat, losingMove, quietPositional, equal, promotion (legal PVs, expected best moves, mate distances, eval signs); pinned knight never moved; cache identity; every strength level legal; cancel-and-drain with no cross-talk; hard timeout; real game → tutor facts consistent |
| `server/tutorContext.test.ts` | 12 | FEN derived by replay; deterministic SAN; grades the player's move (not the opponent's); weaker-move grading with cp loss; Black-perspective scores; illegal history; wrong turn; game over; stale current analysis; stale previous analysis; allowed-move/piece/mate sets; SAN normalisation |
| `server/narrativeValidator.test.ts` | 15 | SAN extraction; valid narrative passes; schema failures; invented move; non-engine recommendation; out-of-line moves in the best-move field; phantom piece; pieces along the line allowed; phantom checkmate and "mate in N"; numeric evals; spoilers (intermediate/advanced); beginner must name the best move; grade contradiction; unsupported themes dropped; last-move explanation nulled |
| `server/tutorService.test.ts` | 18 | AI success; retry-with-feedback success; repeated failure → fallback; malformed output; timeout (retried); auth/model/quota (not retried); no AI configured; env without a key; invalid payloads and illegal games (400/409, injection, too many plies); caching; per-client rate limit; limiter window; prompt content; intermediate prompt rule; strict schema consistency; fallback passes the checker at all levels; fallback mate/capture wording; OpenAI error mapping without key fragments |
| `server/http.test.ts` | 9 | Same-origin success + no-store; 405 + Allow; cross-origin 403; 415; 413; invalid JSON 400 (no leak); generic 500; 429 + Retry-After; health shape |
| `src/tutor/tutorClient.test.ts` | 7 | Relative URL + validation via the real server; client cache; friendly 429; schema rejection; network failure; timeout; caller abort |
| `src/lib/lib.test.ts` | 7 | Settings defaults/validation/corrupt JSON/blocked storage; random side; speech unsupported no-op; cancel-before-speak; move descriptions |
| `src/game/useGameController.test.tsx` | 15 | Move → engine request → reply; legal targets/illegal click; input locked on the engine's turn; restart mid-search (abort + stale result ignored); engine error + retry; init failure; difficulty change mid-search; play as Black; promotion with underpromotion; hint flow (previous position analysed); move during hint cancels it; skill change discards the hint; failed tutor request + recovery; wrong-position answer rejected; hint availability by turn |
| `src/App.test.tsx` | 8 | Accessible board + roving tabindex; move + highlights + history; tutor result (engine-only notice); settings persistence + spoiler reveal; tutor toggle `aria-expanded`; speech-unsupported toggle; promotion dialog; checkmate banner + Play again |
| **Total** | **197** | |

**Engine test positions** (`tests/fixtures/positions.ts`): hanging piece, fork, pin, mate in one (Scholar's), back-rank mate, mate threat (answered by winning the queen), losing move (fool's-mate setup), quiet positional, equal (start), castling available, en passant available, promotion.

**Browser smoke** (`scripts/browser-smoke.mjs`, 14 checks): engine init; health endpoint; e2-e4 + reply recorded correctly; illegal move rejected; hint with graded last move; settings persisted; new game; restart while thinking (no stale move); play as Black (engine opens, board flipped); keyboard focus; no console errors; mobile 375 px fit; mobile tap-to-move; mobile 320 px no overflow.

---

## 29. Final Test Results

```text
Vitest (npx vitest run)
  Test Files  14 passed (14)
  Tests       197 passed (197)
  Skipped     0
  Duration    ~25 s (real-engine file is the longest)

Browser smoke test (node scripts/browser-smoke.mjs), headless Chrome
  Engine-only mode:            14 passed, 0 failed
  --with-ai (live OpenAI key): 14 passed, 0 failed   (source: "AI (fact-checked)")
```

No tests are skipped. The live-AI smoke run is opt-in, so it isn't part of `npm test`.

---

## 30. Build / Static Validation Results

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc -b` (app + node/server/tests projects) | **0 errors** |
| Lint | `npx eslint .` | **0 errors, 0 warnings** |
| Tests | `npx vitest run` | **197 / 197 passed** |
| Production build | `npm run build` | **Success** — `dist/index.html` 1.07 kB, CSS 8.90 kB (2.74 gz), JS 385.13 kB (120.65 gz), plus `dist/engine/*`. Two benign Rollup notices about comment annotations inside zod. |
| Serverless build (simulated) | esbuild per-file TS→ESM transpile of `api/`, `server/`, `src/shared/` (unbundled, like Vercel's Node builder) run in plain Node | **POST 200** (engine-only, best `Nf3`), **GET 405**, **health OK** |
| Bundle secret scan | grep for `OPENAI_API_KEY`, `OPENAI_MODEL`, `api.openai.com`, `SUPABASE`, `localhost:3001`, `node:crypto`, `responses.create` | **0 matches** (the one `sk-` hit is the SVG attribute `mask-type`) |
| Dependency audit | `npm audit` | **0 vulnerabilities** |
| Baseline (before) | `npx tsc -b` in `client/` | **Failed** (TS6133 in `main.tsx`) |

---

## 31. Manual Verification

All "manual" checks below were done by driving the real production build (`vite preview`) in headless Google Chrome via `scripts/browser-smoke.mjs` and inspecting the screenshots, plus targeted probes.

| Flow | Result | How |
|---|---|---|
| Start game / engine loads | Pass | "Your move." within ~0.5 s |
| Move a piece (e2-e4) | Pass | Click → legal-move dots → move recorded as `e4` |
| Stockfish responds | Pass | Reply recorded; history `1. e4 e5` |
| Illegal move rejected | Pass | a2→a5 ignored |
| Request hint (engine-only) | Pass | Structured result: position, last move graded "Best move", hint "Stockfish recommends Nf3", best-move explanation with SAN line, themes, notice |
| Request hint (live OpenAI) | Pass | AI explanation recommending the engine move Nc3 after 1.e4 e6, consistent grade, "written by AI and checked against the engine"; passed the fact checker on the first attempt (screenshot reviewed) |
| Change tutor level / opponent strength | Pass | Selects change; `localStorage` updated |
| New game | Pass | Board reset |
| Restart during analysis (engine thinking) | Pass | No stale move applied after 2.5 s |
| Play as Black | Pass | Stockfish opened; board flipped (h1 top-left) |
| Keyboard navigation | Pass | Arrow key moved focus |
| Console errors | Pass | None during the desktop flow |
| Mobile 375 px / 320 px | Pass | No horizontal scroll; board fits; tap-to-move |
| Hint button state on mobile | Pass | A probe confirmed enabled (`btn-blue`) after the engine reply; an earlier screenshot's grey tint was a capture artifact |
| Promotion, checkmate, AI failure, engine failure | Pass (automated) | Covered by controller/App/service tests rather than the browser run |

---

## 32. What Was NOT Verified

- **An actual Vercel deployment.** There was no deployment access. Vercel compilation was simulated (unbundled ESM transpile run in Node), not performed by Vercel. The Web-standard `export async function POST(request: Request)` handler signature is supported by Vercel's Node.js runtime per its documentation, but it wasn't exercised on Vercel itself.
- **Physical mobile devices** (iPhone/iPad Safari, Android Chrome). Only Chrome's mobile emulation (viewport, touch, iPhone UA) was used. iOS-specific WASM or Worker behaviour and real phone engine speeds are unverified.
- **Firefox and Safari** (desktop): only Chromium-based Chrome was tested.
- **macOS and Linux:** The architecture has no OS-specific code, but all runs were on Windows 11.
- **Screen readers** (NVDA, JAWS, VoiceOver, TalkBack): only ARIA semantics via tests.
- **Actual speech output:** headless browser; only the API calls were tested.
- **Colour contrast measurements:** improved by inspection; not measured with a tool.
- **The original application's runtime behaviour:** not executed (Windows binary + key-backed server); its findings come from code analysis, except the baseline build failure, which was reproduced.
- **Other OpenAI models** than the default `gpt-5-mini`.
- **Rate limiting across multiple serverless instances**, behaviour under load, and very slow networks.
- **Long games** (hundreds of moves) in the browser; covered only by the protocol limit and the replay tests.
- **Precise opponent Elo:** the ratings are Stockfish's calibration labels, not measured here.

---

## 33. Browser / Platform Verification

| Platform | Architecturally supported | Automatically tested | Manually tested |
|---|---|---|---|
| Windows 11 + Chrome (headless) | Yes | Yes (browser smoke) | Yes (screenshots) |
| Windows 11 + Node 22.12 (server, real engine) | Yes | Yes (Vitest) | — |
| Mobile emulation (Chrome, 375/320 px, touch) | Yes | Yes | Screenshots |
| Edge (Chromium) | Yes | Smoke script supports it (auto-detected); Chrome was used | No |
| Firefox, Safari desktop | Yes (Worker + WASM + ES2022) | No | No |
| macOS, Linux | Yes | No | No |
| iOS 16+ Safari, Android Chrome | Yes (single-threaded WASM, no SAB) | No | No |
| Vercel Node runtime | Yes | Simulated compile only | No |

---

## 34. Deployment

**Production architecture:** Vercel serves `dist/` (static SPA + `/engine/stockfish.{js,wasm}` + license) and runs `api/tutor.ts` / `api/health.ts` as Vercel Functions (Node.js runtime).

**Vercel setup** (from `vercel.json`):
- Framework: **Vite**
- Install command: `npm ci` (requires the committed `package-lock.json`)
- Build command: `npm run build` (the `prebuild` hook copies the engine files)
- Output directory: `dist`
- Functions: `api/tutor.ts` `maxDuration: 60`
- Headers: security headers on all routes; `Cache-Control: public, max-age=86400` on `/engine/*`
- Environment variables: `OPENAI_API_KEY` (required for AI), `OPENAI_MODEL` (optional)
- Routing: SPA at `/`; `/api/*` handled by functions. No rewrites are needed (single page, no client routing).
- Node: `engines.node >=20.19` (Vercel's default Node 22 satisfies it).

**Steps:**
1. Commit and push (see the commands at the end of the final report).
2. Vercel → Add New → Project → import the GitHub repo. It detects `vercel.json`.
3. Settings → Environment Variables → add `OPENAI_API_KEY` (Production + Preview), and optionally `OPENAI_MODEL`.
4. Deploy. Check `/api/health` returns `{"ok":true,"tutor":"ai"}`, play a move, request a hint.
5. Recommended: set a monthly usage limit in the OpenAI dashboard.

---

## 35. Local Development

```bash
git clone https://github.com/Paymvi/ChessPal.git   # clone
cd ChessPal
npm ci                                             # install (Node ≥20.19 / 22.12)
cp .env.example .env                               # configure (optional OPENAI_API_KEY)
npm run dev                                        # run → http://localhost:5173 (API included)
npm test                                           # test
npm run check                                      # typecheck + lint + tests + build
npm run build && npm run preview                   # production build, served with /api
npm run build && npm run test:browser              # real-browser smoke test
```

If you ever need to regenerate the lockfile from scratch, use npm ≥ 10.9.1 or 11 (npm 10.9.0 crashes on this dependency set; D-4). Normal `npm ci`/`npm install` with the committed lockfile works on 10.9.0.

---

## 36. Environment Variables

| Name | Purpose | Required | Server/Client | Placeholder |
|---|---|---|---|---|
| `OPENAI_API_KEY` | Authenticates tutor requests to OpenAI | Optional (without it: engine-only explanations) | **Server only** | `OPENAI_API_KEY=your_key_here` |
| `OPENAI_MODEL` | Overrides the tutor model (default `gpt-5-mini`) | Optional | Server only | `OPENAI_MODEL=gpt-5-mini` |

No client-side variables are used. Only names prefixed `CHESSPAL_PUBLIC_` could ever be exposed to the browser.

---

## 37. Documentation Changes

| File | Action | Why |
|---|---|---|
| `README.md` | **Rewritten from scratch** | It described the old two-terminal, Node-20, Render setup |
| `docs/history/DESIGN.md` | Moved + historical banner + image path fixed | Worth keeping as project history; describes the old system |
| `docs/history/PROGRESS.md` | Moved + historical banner | Describes the old GPT-SAN architecture |
| `docs/history/TESTING.md` | Moved + historical banner | Old manual testing; current testing is in README §Testing and this report |
| `docs/history/README.md` | Created | Index of historical material |
| `docs/history/*.pdf`, `architecture.jpg` | Moved | Presentation artefacts |
| `notes.txt` | Deleted | Scratch notes |
| `.env.example` | Created | Documents variable names with placeholders |
| `CHESSPAL_OVERHAUL_REPORT.md` | Created | This record |

---

## 38. Before vs After

| Area | Before | After |
|---|---|---|
| Chess rules | Custom; no castling, en passant, promotion, stalemate or draws; incomplete SAN | chess.js, complete; 31 rules tests |
| FEN | `- - 0 1` placeholders | Exact FEN from chess.js |
| Game state | Mutable, duplicated, hand-synced | Immutable move list; everything derived |
| Stockfish | Windows `.exe`, new process per request, no error handling | Stockfish 19 WASM in a reused Web Worker; queue, cancel, timeouts, recovery |
| Opponent strength | Always full strength, depth 20 | 6 levels via Skill Level / UCI_Elo |
| Platform support | Windows + Node 20 only; server crash elsewhere | Any modern browser/OS; Node ≥20.19 server |
| Deployment | Frontend called `localhost:3001`; build failed | Relative API; Vercel config; build green |
| AI advice | LLM asked to invent tactics/grades; graded the opponent's move; LLM SAN | Verified facts → structured output → fact checker → fallback |
| Move grades | LLM opinion | Win%-based deterministic grades with mate rules |
| Tutor levels | One style | Four levels with enforced spoiler control |
| Without an OpenAI key | Server refused to start | Fully playable; engine-only explanations |
| Async safety | Stale closure, deadlock, stale hints | Position keys, AbortControllers, reducer guard |
| Security | Open CORS, no validation, injectable engine input | Same-origin, zod, size limits, rate limit, safe logging |
| Mobile | Board overflowed phones | Fits 320 px; touch-friendly |
| Accessibility | Unlabeled squares, div header, crashy speech | Labels, keyboard board, live regions, feature-detected speech |
| Tests | None | 197 Vitest + 14 browser checks |
| Dependencies | 11 unused/obsolete packages; 0 tests | Lean set; `npm audit` 0 vulnerabilities |
| Docs | Stale | Rewritten README + history archive + this report |

---

## 39. Remaining Limitations

**Known limitations and technical debt**

- **Fact checking is bounded.** It verifies moves, pieces, mates, numbers, spoilers and grade wording, not the soundness of free-text reasoning. Some square-only claims ("pressure on f7") are unchecked. Regex-based checks can occasionally reject harmless phrasing (safe failure: a fallback is shown).
- **Client-computed evaluations.** The server verifies legality, not engine numbers; a tampered client only affects itself.
- **Per-instance rate limiting and caching.** They don't coordinate across serverless instances. Under real traffic, add a shared store (Vercel KV / Upstash Redis) and an OpenAI spend cap.
- **Device-dependent analysis.** On slow phones the 15 s cap may cut depth below 18; the depth is shown. The lite network is weaker than full Stockfish.
- **Approximate opponent ratings;** skill-level opponents have no Elo calibration.
- **Classification thresholds are conventions;** the engine can vary slightly between runs.
- **No draw offers, resignation, takebacks, clocks or PGN.** Threefold and fifty-move draws end the game automatically.
- **Single-page state:** refreshing the page loses the current game (settings persist).
- **The bundle includes zod** (~50 KB) for client-side validation.
- **Empty `client/` directory** may remain locally (lock); delete it.

**Requires real-user testing:** physical iOS/Android, Safari/Firefox, screen readers, real deployment latency, tutor quality across many real positions and all four levels.

**AI limitations:** Model availability and pricing change over time (`OPENAI_MODEL` is configurable). Latency is ~4–9 s per hint. Each uncached hint costs one or two OpenAI calls.

**Licensing consideration (please review; this is not legal advice):** ChessPal's own code is under a proprietary "All rights reserved" license, while the Stockfish engine it serves is GPLv3. ChessPal runs Stockfish as a separate program (a Web Worker speaking UCI), includes the GPL text at `/engine/STOCKFISH-LICENSE.txt`, and links to the source. This "separate program" arrangement is the common pattern for GUIs that use Stockfish. If you plan to distribute ChessPal commercially, confirm your obligations, or consider an open-source license for ChessPal itself.

**Scaling/cost:** Server cost is OpenAI only. The engine runs on visitors' devices. Caching reduces repeat calls for identical positions.

---

## 40. Future Improvements

*Genuine future ideas, none of which is unfinished required work:*

- Shared rate limiting / quota (Vercel KV, Upstash) for high-traffic deployments
- Post-game review (accuracy %, key moments) reusing the classification pipeline
- Takeback / "retry from here"; PGN import/export; persist the in-progress game in `localStorage`
- Opening names from a deterministic opening book
- Deterministic tactical motif detection (e.g. verified forks/pins from PV analysis) to enrich the facts
- Streaming tutor output for faster perceived response
- `zod/mini` on the client to trim the bundle
- Playwright tests on Firefox/WebKit in CI; a CI workflow running `npm run check`

---

## 41. Important Lessons / Root Causes

1. **Re-implementing a solved problem created a permanent accuracy debt.** The custom rules engine looked fine for basic moves, so its missing rules (castling, en passant, promotion, draws) hid until they mattered. The wrong FEN then poisoned every downstream component, engine and AI alike.
2. **The LLM was placed on the calculation side of the boundary.** The team correctly concluded that "GPT is terrible at tactical calculation", but the prompt still asked it to compute grades and motifs, and even to convert notation. Reliability comes from making the boundary structural, not from asking the model nicely.
3. **Environment-specific glue was never treated as a dependency.** A committed Windows binary, a CWD-relative path, a hard-coded localhost URL and Node-version folklore each "worked on my machine". Without a clean-environment build (or any test), none of them were visible.
4. **Missing error paths turned small failures into total failures.** One unhandled `spawn` error killed the server. One failed engine request froze the game. One missing env var prevented startup.
5. **Mutation masked a concurrency bug.** The stale-closure engine move only worked *because* state was mutated, so fixing either bug alone would have broken the app. Async code needs explicit staleness rules (keys, aborts) rather than "it seems to work".
6. **No tests meant no safety net, and no truthful documentation.** Even this overhaul's own bugs (D-1, D-3) were caught only because real-engine tests existed. The docs described intentions (e.g. GPT-SAN as an "accuracy improvement") rather than verified behaviour.

---

## 42. Final Publishability Assessment

### Ready for local use
**Yes.** `npm ci && npm run dev` works with or without an OpenAI key; typecheck, lint, 197 tests and the production build are green.

### Ready for a portfolio
**Yes.** It has a clear architecture, a documented anti-hallucination design, real tests (including real-engine and browser tests), and an honest README. A reviewer can run `npm run check` and the browser smoke test themselves.

### Ready for public deployment
**Yes, with caveats.** Deploy to Vercel (§34), then personally smoke-test the live URL on a phone (iOS Safari + Android Chrome) and on Firefox/Safari. Set an OpenAI usage limit. The per-instance rate limiter is adequate for a portfolio-scale audience but not a hard quota.

### Not yet ready for
High-traffic or commercial use without shared rate limiting and a licensing review (§39), or claims of exact opponent ratings.

### Confidence

| Aspect | Confidence | Basis |
|---|---|---|
| Chess rules correctness | **High** | chess.js + 31 rules tests + reducer tests |
| Engine integration | **High** in Chromium; **medium-high** elsewhere | Real-engine tests, browser smoke; other browsers not run |
| Race-condition safety | **High** | Deterministic race tests + a real-browser restart test |
| Tutor factual consistency | **High** for moves/evals/grades/mates; **medium** for prose quality | Fact checker + tests + a live run; prose only partially checkable |
| Vercel deployment | **Medium-high** | Config follows Vercel conventions; compile simulated; not deployed |
| Mobile | **Medium-high** | Emulation + screenshots; no physical devices |
| Security | **High** for the documented threat model | Validation, same-origin, safe logging, audit clean |

---

## Addendum (27 October 2026): Tutor Reliability Pass

*Added after the overhaul above. Nothing above this line was changed. The full technical record is in [TUTOR_RELIABILITY_REPORT.md](TUTOR_RELIABILITY_REPORT.md).*

**Problem.** In real use the fact checker (§13) rejected AI explanations so often that the deterministic fallback had become the normal experience, especially in quiet opening positions.

**Measured, not assumed.** A 119-position corpus (56 openings, 17 tactical, 32 middlegame, 14 endgame positions, all analysed by real Stockfish exactly as the browser does) was run live through the real tutor service with `gpt-5-mini`: 350 requests per run, all four tutor levels.

| (live, 350 requests each) | Before | After |
|---|---|---|
| First-attempt pass | 47.4% | 94.3% |
| Fallback | 22.9% | 0.0% |
| Opening fallback | 26.8% | 0.0% |
| Opening fallback at New / Beginner | 48.2% / 48.2% | 0.0% / 0.0% |

**Root causes.** 249 of 264 baseline rejections (94%) were validator false positives:

- Bare pawn moves (`e5`, `d4`, `c3`…) were invisible to the SAN extractor, so "the explanation must name the best move" could never pass when the best move was a pawn push.
- The model returned more than five theme labels, a limit its JSON schema never stated.
- Notation was read without meaning: "your Bf1" (a piece), "a6 stops Nb5" (the opponent's idea) and "there is no forced mate" (a denial) were all treated as claims.
- The Advanced style asked for candidate moves that the spoiler rule then forbade.

**What changed.** The architecture is unchanged; the language model is still never a chess authority.

- **Validator:** notation is classified before it is checked; pawn moves, castling in words and moves described in words are now recognised.
- **New checks:** false check marks, "wins a pawn" claims against the material the engine line actually nets, material-edge claims, bishop square colours and piece colours.
- **Prompt:** the model gets a verified piece list, a deterministic description of what each candidate move does, development facts, a quiet-position signal and explicit notation rules.
- **Retry:** specific feedback, plus the model's previous answer to edit.
- **Themes:** "hanging piece" now means only material the engine line actually wins; merely attacked pieces are labelled "piece under attack".
- **Diagnostics:** in development, readable fact-check reports; in production, logs contain rule ids only.

**Tests.** 197 → 277 Vitest tests, including a 62-test regression and adversarial suite. Typecheck, lint, build and the browser smoke test (with and without AI) pass.

**Updated assessment for §42.** The tutor's factual consistency stays **high** for moves, evaluations and grades. It is now also **measured** for prose: fallback is exceptional, and genuinely wrong claims are still rejected in live runs. The remaining risk is semantic prose errors the checker cannot parse; see TUTOR_RELIABILITY_REPORT.md §18–20.
