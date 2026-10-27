# ChessPal Tutor Reliability Report

**Tutor Reliability Pass — 27 October 2026**

This report covers a focused pass on one problem: the AI tutor's fact checker rejected explanations so often, especially in the opening, that the deterministic fallback had become the normal experience. The architecture was not rewritten. Stockfish still calculates, chess.js still owns the rules, deterministic code still establishes the facts, the language model still only explains, and the validator still decides whether that explanation may be shown.

Every metric below comes from a recorded run in [tests/reliability/results/](tests/reliability/results/). Each figure is labelled as one of:

- **live**: real `gpt-5-mini` generations through the real tutor service;
- **replay**: recorded model outputs re-checked by a newer validator, with no API calls;
- **deterministic**: unit tests, no model involved;
- **manual review**: my own reading of model outputs.

No pass rate here was inferred from mocked or deterministic tests.

---

## Contents

1. Problem
2. Current Pipeline (before this pass)
3. Reproduction
4. Corpus
5. Baseline Results
6. Failure Taxonomy
7. True Positives vs False Positives
8. Root Causes
9. Prompt Changes
10. Verified Context Changes
11. Validator Changes
12. Retry Changes
13. Theme / Terminology Changes
14. Regression Tests
15. Adversarial Tests
16. After Results
17. Before vs After
18. Tutor Quality Review
19. Remaining Limitations
20. Recommendation

Appendices: A. Runs and API usage · B. How to reproduce · C. Files changed · D. Diagnostics

---

## 1. Problem

Players kept seeing this message:

> The AI tutor's explanation did not pass ChessPal's fact check, so this one comes directly from the engine analysis.

It appeared most often in ordinary, non-tactical opening positions. The fallback is a safety net, but it had become the main experience. The live baseline (§5) measured it: **26.8% of opening hints and 22.9% of all hints fell back**. At the New and Beginner levels the opening fallback rate was **48.2%**, close to one hint in two.

## 2. Current Pipeline (before this pass)

```
browser: chess.js game + Stockfish (depth 18, MultiPV 3) ──► POST /api/tutor
server:  tutorContext.ts   replay game with chess.js, verify engine lines are legal,
                           compute SAN, grade, material, threats, loose pieces, …
         tutorPrompt.ts    system rules + JSON of verified facts
         openaiNarrator.ts OpenAI Responses API, strict JSON schema
         narrativeValidator.ts  fact check ──► pass: show AI text (source "ai")
                                           └─► fail: retry once with issue list
                                                     └─► fail: fallbackNarrative.ts (source "engine")
```

**What the model received:** the FEN, recent SAN moves, the engine's best move, best line and 3 candidates with evaluations, the previous move's grade and the engine's alternative, threats, attacked-and-underdefended pieces, checks, mate-in-one, castling, en passant and promotions available, pawn structure, and a king-safety heuristic. It got **no piece list** (only the FEN) and **no description of what any move does**.

**What the model generated:** `summary`, `lastMoveExplanation`, `opponentIdea`, `guidance`, `bestMoveExplanation`, `themes[]` and `caveat`.

**Validation rules before the pass:**

| # | Rule | Mechanism |
|---|---|---|
| — | schema | zod: lengths, ≤ 5 themes, theme enum |
| 1 | SAN must be verified | regex for piece moves, captures, castling and promotions (**bare pawn moves such as `e4` deliberately excluded**); token must be legal now, in an engine line, in recent history, in a threat, or legal before the last move |
| 1b | best-move field | SAN in `bestMoveExplanation` must be in the best line, a candidate's first move, a threat, or history |
| 2 | piece on square | `(piece) on (square)` must match a piece in the current, recent or engine-line positions (colour ignored) |
| 3 | mate | "mate in N" must match an engine mate distance; any `mate`/`checkmate`/`mating` word fails without mate evidence |
| 4 | numeric eval | `+0.8`, `−1`, "centipawns" |
| 5 | spoiler | best-move SAN in `summary`/`guidance`/`opponentIdea` at Intermediate and Advanced |
| 6 | recommendation | New/Beginner: `bestMoveExplanation` must contain the best-move SAN; guidance SAN must include it |
| 7 | grade | "blunder" for a good move; praise for a mistake or blunder |

- **Retry:** one, with the list of issue strings appended ("Fix every issue and answer again").
- **Fallback:** taken after two failed validations, or on narrator errors (auth, model and quota errors are not retried).
- **Skill-level spoiler rules:** New and Beginner reveal the best move. Intermediate and Advanced hide it behind *Show best move*, and the validator rejects the best move in `summary`, `guidance` or `opponentIdea`.
- **Deterministic vs inferred:** moves, SAN, evaluations, grades, material, threats, mates and legality are deterministic. Everything the prose *asserts* (which piece is where, what a move "wins", what it "stops", whose idea something is) is inferred from text by regular expressions.

## 3. Reproduction

1. **Instrumentation only, with no behaviour change.** `validateNarrative` now returns structured failures (`rule`, `field`, `token`, `message`) alongside the old `issues`. `createTutorService` accepts an `onTrace` hook that receives one trace per request: every attempt, its failures, the model's JSON, and the outcome (`first-pass` / `retry` / `fallback`). The existing tests (54 server tests at that point) passed unchanged.
2. **Corpus with real Stockfish.** [tests/reliability/buildCorpus.eval.ts](tests/reliability/buildCorpus.eval.ts) reaches every position from the starting position. It analyses each one with ChessPal's own `PositionAnalyzer` (Stockfish 19 lite WASM in Node, depth 18, MultiPV 3) and builds the tutor request exactly as `useGameController.requestHint()` does, including the analysis of the position before the player's last move used for grading. The 119 requests are saved in [tests/reliability/corpus.generated.json](tests/reliability/corpus.generated.json), so every later run uses identical engine data (build time: 39 minutes).
3. **Frozen baseline.** The baseline ran from a snapshot copy of the instrumented-but-unchanged code, so tuning edits could not leak into it.
4. **Live harness.** [tests/reliability/liveTutor.eval.ts](tests/reliability/liveTutor.eval.ts) drives the real `createTutorService` (real prompt, real OpenAI narrator, real fact checker, real retry, real fallback) with 8 concurrent requests and records each trace.
5. **Review tooling.** [replay.eval.ts](tests/reliability/replay.eval.ts) re-checks recorded outputs with the current validator and writes `<run>.rejections.md`, every rejected output with its offending text. [taxonomy.eval.ts](tests/reliability/taxonomy.eval.ts) applies the manual labels in [baselineLabels.ts](tests/reliability/baselineLabels.ts) and fails if any rejection is unlabelled.

## 4. Corpus

**119 positions**, all reached by legal move sequences from the start (the API accepts games, not bare FENs). The player is always the side to move.

| Category | Positions | Contents |
|---|---|---|
| Opening | 56 | After one move (1.e4, 1.d4, 1.Nf3, 1.c4); symmetrical e4–e5; Italian (Bc4, Bc5, Giuoco Pianissimo, Two Knights, castle-ready); Spanish (Bb5, Morphy, Closed, Closed-castled); Scotch, Four Knights, Petrov, Philidor, Vienna, King's Gambit; Queen's Gambit (QG, QGD, QGA, Slav, Catalan); London (Bf4, full setup), Colle; Sicilian (1…c5, Open, Najdorf, Accelerated); French (1…e6, Advance, Winawer); Caro-Kann (1…c6, Classical); Alekhine (1…Nf6, Modern); Scandinavian (1…d5, Qxd5 Nc3); King's Indian (main line, castle-ready, Classical), Nimzo-Indian, 1.d4 Nf6, English, Pirc, Dutch; beginner mistakes (early queen repelled, Black's early queen, edge-pawn moves, knight wandering, Damiano 2…f6, 3.Ng5?? hanging knight) |
| Tactical | 17 | Scholar's mate (mate in one, and the defence), Fool's mate, Fried Liver, Légal trap, pawn fork, …Qg5 double attack, Bg4 / Bb4 pins, Blackburne–Shilling mate, Englund trap, Greek-gift setup, attacked queen, responding to check, recapturing a knight, central threat, knight sacrifice attack |
| Middlegame | 32 | Sampled every 14 plies from Stockfish self-play of 8 seeded openings (Italian, QGD, Sicilian, French, Caro-Kann, London, KID, Ruy Lopez) at a mistake-prone level (Skill 4) and a solid level (≈1900) |
| Endgame | 14 | Same self-play games (phase = endgame by remaining material) |

The corpus covers winning, losing and equal positions, obvious blunders, hanging pieces, forks, pins, discovered attacks, mates in one and mating attacks, defensive positions, endgames and promotion races. It includes, for example, `+M1` (Qc7#), `−M7` (defending against mate), `+29.67` and `−6.26`.

**Jobs per run: 350.** Every opening runs at all four levels (224 jobs). Every other position runs at two rotating levels, New + Intermediate or Beginner + Advanced (126 jobs), which keeps API use moderate while every level gets about 87 jobs.

## 5. Baseline Results

**Live** — `gpt-5-mini`, old prompt and validator, 350 requests, 534 generations, 0 narrator errors.

```
                       n    first pass   retry    fallback   AI shown
ALL                   350     47.4%      29.7%     22.9%      77.1%
opening (category)    224     50.4%      22.8%     26.8%      73.2%
tactical               34     44.1%      44.1%     11.8%      88.2%
middlegame             64     39.1%      42.2%     18.8%      81.3%
endgame                28     46.4%      39.3%     14.3%      85.7%

New                    88     56.8%       6.8%     36.4%      63.6%
Beginner               87     41.4%      12.6%     46.0%      54.0%
Intermediate           88     53.4%      43.2%      3.4%      96.6%
Advanced               87     37.9%      56.3%      5.7%      94.3%

opening / New          56     50.0%       1.8%     48.2%
opening / Beginner     56     46.4%       5.4%     48.2%
opening / Intermediate 56     62.5%      33.9%      3.6%
opening / Advanced     56     42.9%      50.0%      7.1%
```

- **Retry:** fixed 104 of 184 retried requests (56.5%). At New and Beginner it fixed only 6/38 and 11/51, because the failure was a validator bug the model could not fix.
- **Rules triggered** (one count per rule per rejected attempt):

  | Rule | Attempt 1 (184 rejected) | Attempt 2 (80 rejected) |
  |---|---|---|
  | schema | 119 (64.7%) | 10 |
  | best-move-missing | 55 (29.9%) | 62 (77.5%) |
  | guidance-other-move | 9 | 12 |
  | san-outside-best-line | 6 | 6 |
  | san-unverified | 4 | 2 |
  | piece-square | 2 | 4 |
  | mate-unsupported | 1 | 2 |
  | spoiler | 1 | 1 |

- **Latency:** median 9.6 s, p90 16.0 s per request (retries included).

## 6. Failure Taxonomy

Every one of the 264 rejected baseline attempts was classified (**manual review**, plus the three exhaustive scripted checks described in §7):

| Category | Verdict | Instances |
|---|---|---|
| Pawn-push best move invisible to the SAN extractor (`best-move-missing` + `guidance-other-move`) | **FP** | 138 |
| Schema: more than 5 `themes` | **FP** | 129 |
| Opponent's legal idea in prophylaxis ("a6 stops Nb5", "h3 prevents ...Bg4") | **FP** | 5 |
| SAN token used as a piece name ("the kingside pieces (Bf1 and Ng1)") | **FP** | 2 |
| Hypothetical placement read as a location ("if Black ever puts a bishop on h5") | **FP** | 2 |
| Advanced instruction conflict (style says "name candidate moves", validator says spoiler) | **FP** | 2 |
| Mate wording: negation ("There is no forced mate right now") | **FP** | 2 |
| Mate wording: true historical statement ("reduces mating threats against f7") | **FP** | 1 |
| Phantom piece ("the bishop on b1", "your knight on b3", "the attacking pawn on h3", "your pawn on d4's…") | **TP** | 4 |
| Impossible move ("Black's Bxf7+ idea", a knight to f4) | **TP** | 2 |
| Impossible opponent move ("prevent ...Bg4" with the bishop blocked; "Qxb6+" not legal) | **TP** | 2 |
| Wrong chess claim ("c3 stops … Na5") | **TP** | 1 |
| False engine-line claim ("Na4 ideas shown in the engine line") | **TP** | 1 |
| Player's own plan not in the engine line ("options for Re1 and Nc3 later") | **STRICT** | 3 |
| Unverifiable hypothetical refutation ("avoiding Qc2# after Kc1") | **STRICT** | 2 |
| Unsupported tactical idea ("Bxh7+ possibilities") | **STRICT** | 1 |

*FP = validator false positive. TP = genuine model error. STRICT = harmless or unverifiable, rejected on purpose (see §11).*

## 7. True Positives vs False Positives

**Baseline, attempt level:**

| | Attempts | Share |
|---|---|---|
| Rejected attempts | 264 | |
| …containing at least one genuine error (TP) | **10** | 3.8% |
| …rejected only for deliberate strictness | 5 | 1.9% |
| …that were entirely false positives | **249** | **94.3%** |

**Baseline, request level:** of the **80 fallbacks** shown to the user, only **7** came from a request in which the model had made any genuine error. The other 73 (91%) were the validator rejecting correct explanations.

Three categories were verified exhaustively by script rather than labelled by hand:

- all 129 `schema` failures are the single message `themes: Too big: expected array to have <=5 items`;
- all 117 `best-move-missing` failures had a bare pawn push as the best move, and the rejected text **did name that move** (117/117);
- all 21 `guidance-other-move` failures likewise had a pawn-push best move that the guidance named (21/21).

**So most failures were validator mistakes, not AI mistakes.** The model was wrong about chess facts in under 4% of rejected attempts.

## 8. Root Causes

1. **Pawn moves were invisible.** `extractSanTokens` excluded bare squares to avoid reading "control e5" as a move. As a result, when Stockfish's best move was a quiet pawn push (e5, d4, c3, h3, e6 …, all very common in openings), the New/Beginner rule "the explanation must name the best move" *could never pass*, whatever the model wrote. That explains the 48% fallback rate at those levels and why retries didn't help: the model had already named the move. The same blind spot made pawn-move spoilers ("Play d4" at Intermediate) and pawn-move recommendations other than the best one invisible, so this was also a safety gap.
2. **A schema limit the model was never told about.** The OpenAI JSON schema had no `maxItems` and no description of the theme limit; zod enforced at most 5. The model routinely returned 6 or more labels, which failed the whole explanation for a cosmetic reason.
3. **Notation semantics.** The validator treated every chess-looking token as the same claim. Piece names ("Bf1"), the opponent's ideas ("...Bg4"), hypotheticals ("a bishop on h5") and denials ("no forced mate") were all read as assertions.
4. **Contradictory instructions.** The Advanced style asked for "the candidate moves worth comparing", which necessarily includes the best move, while the spoiler rule forbade it.
5. **Insufficient verified context.** The model had to read the board from a FEN, which language models do poorly. It had no list of what each move *does*, so for quiet moves it either improvised or reached for tactical vocabulary. This caused the genuine errors (phantom pieces, wrong colours, impossible moves).
6. **A retry that couldn't succeed.** The retry repeated the issue strings, which mostly described validator bugs the model could not fix.

Measurement during the pass also exposed a **safety gap the old validator never checked**. It accepted "wins a pawn" for exchanges and recaptured pawns, and "light-squared bishop on c1" (c1 is a dark square). These were found by manual review of *accepted* outputs (§18) and are now checked (§11).

## 9. Prompt Changes

The prompt is in [server/tutorPrompt.ts](server/tutorPrompt.ts). What changed, and why:

- **Who does what, stated first.** Stockfish decides which move is best. Deterministic software verified `board`, `bestMoveFacts`, `verifiedFacts` and `movesYouMayName`. The model never calculates or looks for tactics itself.
- **"You may say freely."** Opening principles: develop, fight for the centre, castle and king safety, connect the rooks, don't move a piece twice or bring the queen out early without a reason. Anything in `bestMoveFacts`. And explicitly: *"When forcingTactic is false, say so plainly — 'There is no tactic here; Stockfish simply prefers a calm developing move.' That is an excellent answer. Never invent a tactical reason."*
- **"Only when the data shows it."** Check and mate; winning material, hanging pieces, forks and pins. "A piece that is merely attacked is 'under attack', not 'hanging'." "A capture that is recaptured is an exchange, not a win: check materialAfterEngineLine."
- **Notation rules that mirror the checker:**
  - SAN always means a move;
  - talk about pieces in words ("the knight on f3", never "Nf3" for the piece);
  - "the/your/Black's piece on square" must match `board`, colour included;
  - squares may be named freely as squares;
  - the player's own future moves only from the engine line, or castling;
  - opponent ideas come from `movesYouMayName.opponentIdeas`;
  - write pawn recommendations as "play d4".
- **Field rules per level.**
  - *Reveal levels:* `guidance` names the engine move and its main reason; `bestMoveExplanation` must name it.
  - *Hidden levels:* `summary`/`opponentIdea` must not contain it ("do not tell them to castle on that side" when the best move is castling); `guidance` points to the idea, piece or area.
  - *Advanced only:* candidate moves may appear as a neutral list of at least two engine candidates with no ranking words. This resolves the instruction conflict instead of hiding it.
- **Schema descriptions** now state "Up to 5 labels" and character budgets slightly below the zod limits.
- **Tone:** "don't narrate the app or name data fields".

The prompt is model-agnostic. It describes the protocol, not one model's quirks, and nothing in the validator keys on `gpt-5-mini` wording.

## 10. Verified Context Changes

Only facts that chess.js computes exactly were added. Nothing here judges move quality; that stays with Stockfish.

| Fact | Source | Example |
|---|---|---|
| `board.yourPieces` / `opponentPieces` | chess.js board; **bishops labelled with their square colour** | `bishops c1 (dark-squared), f1 (light-squared); knights b1, g1` |
| `bestMoveFacts`, `candidates[].whatItDoes`, `previousPlayerMove.whatItDid` | new [src/shared/moveFacts.ts](src/shared/moveFacts.ts) `describeMove` | "develops the knight from g1 for the first time", "castles kingside", "puts a pawn on the central square e5", "controls central squares d4, e5", "gives more scope to the bishop on c1 and queen on d1", "attacks the pawn on e5", "protects your pawn on e4", "moves a knight that has already moved" |
| `verifiedFacts.development` (both sides) | `developmentFacts` | "still undeveloped: knight on b1, bishop on c1; has not castled yet (castling still possible); pawns in the centre: e4" |
| `forcingTactic` + note | no check, capture, promotion or mate in the first 3 plies of the best line, no threats, nothing hanging | "Treat the best move as a quiet, positional choice." |
| `verifiedFacts.materialAfterEngineLine` | `materialGainAlongLine` (§11) | "the engine line nets no material: captures in it are exchanges or are won back" |
| `hangingPieces` (redefined), `yourPiecesUnderAttack`, `opponentPiecesUnderAttack` | split of the old static list (§13) | |
| `movesYouMayName.yourLegalMoves`, `.opponentIdeas` | chess.js legal moves (opponent: null-move position) | |
| `verifiedFacts.material` in words | material count | "material is level" |

**Not added, on purpose:** pins, forks, "weak squares", "good/bad bishop", piece-quality judgements and opening names. None of these can be computed reliably without calculation or a book.

`describeMove` details: "opens lines" means a bishop, rook or queen gains legal moves. "Controls central squares" excludes squares the player's own pieces occupy; those appear as "protects your … on …". "Moves a piece again" is judged against the piece's home squares.

## 11. Validator Changes

All in [server/narrativeValidator.ts](server/narrativeValidator.ts) and the new [server/moveReferences.ts](server/moveReferences.ts). Each relaxation lists the false positive it fixes, the near-neighbour that must still fail, and where the test lives (R = [narrativeValidator.reliability.test.ts](server/narrativeValidator.reliability.test.ts), M = [moveReferences.test.ts](server/moveReferences.test.ts)).

### 11.1 Notation is classified before it is checked (`moveReferences.ts`)

Each token becomes one of:

- **move:** SAN; a bare pawn square in an explicit move context ("play d4", "push", "prefers e5", "…e5", "3.d4", "the d4 push", "d4!", or continuing a written sequence such as "4.Ng5 d5");
- **designator:** "your Bf1", "the Nf3 knight", "(Bf1 and Ng1)";
- **prose-move:** "bishop from c1 to g5", "knight to f3";
- **castle:** "castle kingside", "queenside castling".

Bare squares in ordinary prose ("pressure on f7", "control e5", "the d4 square"), file names ("the e-pawn"), and square pairs ("the a1–h8 diagonal", "the d4–c3 chain", "d2–d4") are never moves. Square pairs were briefly validated as moves during the pass. In recorded outputs they were mostly diagonals and pawn chains, so that was withdrawn (M, R).

### 11.2 Rule-by-rule

| Rule | Change | False positive fixed (real output) | Still fails (test) |
|---|---|---|---|
| schema | Themes are deduplicated, unknown labels dropped and the list trimmed to 5 **before** zod. All other schema limits unchanged. | 129 rejections for "more than 5 themes" | empty summary; guidance over 600 characters (validator test) |
| best-move-missing | Counts pawn pushes and castling in words. In the best-move fields, a bare token equal to a pawn-push best move counts ("e5 is the engine's choice"). | 117 rejections that did name e5, d4, c3 … | explanation that doesn't name the move (R) |
| guidance-other-move | Pawn pushes now visible. Only the player's own legal moves count as recommendations; history and opponent ideas do not. | 21 rejections of "Play d4 … after exd4 …" | "Play c3" when d4 is best, previously invisible (R) |
| spoiler | Pawn moves and castling words now detected. Advanced may name the best move inside a neutral list (≥ 2 engine candidates in the sentence, no ranking words). | Advanced candidate lists | "Play d4 now", "Castle kingside now" at Intermediate (new catches); "Of Nf3 and Nc3, Nf3 is the strongest"; Intermediate lists (R) |
| san-unverified | Verified set adds the opponent's legal moves now (null move), the opponent's legal replies to the player's last move, castling while rights remain, and un-disambiguated SAN ("Nb5" when two knights can go there). A plain piece token naming a piece standing there now is a designator. | "a6 stops Nb5", "h3 prevents ...Bg4", "(Bf1 and Ng1)", "prepare O-O" | illegal opponent idea (...Bg4 with the bishop blocked), "Play Bg5" through d2, "e8=Q", "Nxe5" (R) |
| san-outside-best-line | Opponent ideas and castling plans allowed. **The player's own other moves must still come from the engine line.** | "a6 stops Nb5" in the best-move field | "Nf3 prepares Qh5 next" (R, validator test) |
| piece-square | Colour-aware when a possessive names the colour. Indefinite ("a knight on d5"), placement verbs ("place the knight on d5") and "would/could" hypotheticals must be *reachable* by a legal move. Definite claims must exist. Designators are checked as pieces; a possessive token that is also a verified engine move ("Black's Nc6") passes, but "your Bc5 **bishop**" does not. | "if Black ever puts a bishop on h5", "place the knight on d5", "Black's Nb4 lets you…" | "your knight on c6" (Black's); "the bishop on b1"; "a knight on d6"; "your Bc5 bishop" (R) |
| piece-square (bishop colour) | **New.** "light-/dark-squared bishop on X" must match X's colour. | — | "your light-squared bishop on c1" (R). Found 4× in the release run, 5× in the final run, 1× in the baseline |
| prose-move | **New.** A move described in words must be legal in a discussed position. | — | "move your bishop from c1 to g5"; "develop a knight to c6" with a pawn on c6 (live TP) (R) |
| false-check | **New.** A `+`/`#` written after a move must match the verified SAN. | — | "Nf3+ with check", "Nf3# ends the game" (R) |
| mate-unsupported | Denials are removed before checking, using a **whitelist** of noun-phrase fillers ("no immediate capture or mate is forced", "does not threaten mate", "no mating ideas"). | 5 after-run and 2 baseline denials | "no defence against mate", "No piece defends f7 so mate follows", "not just a check but mate", "Nothing can stop mate", "mating attack" (R) |
| material-claim | **New.** Present-tense "you are a pawn up" / "Black has an extra piece" fails when material is level. Hypotheticals ("you would be") are not matched. | — | (R) |
| material-gain | **New.** In `guidance` and `bestMoveExplanation`, "wins a pawn / the knight / material / decisive material" must be backed by the material the engine line nets. Rules: pawn counts exact; a piece claim needs net ≥ 2 (queen ≥ 4, rook ≥ 3), so "the queen for a knight" passes and an even trade fails; "decisive" means a piece. Skipped for the opponent's gains (nearest subject; possessives are not subjects), negations ("does not", "rather than a tactic that", "stops X from winning"), explicit temporary gains ("wins a pawn temporarily"), questions ("whether you win"), and adjectival "winning"/"net". | — | "cxd5 wins a central pawn" (QGD exchange), "winning the queen" (queen trade), "Qxg5 wins the queen" (+3), "cxd5 nets a pawn" (R) |
| grade-contradiction | "not a blunder" / "avoids a blunder" no longer counts as calling a good move a blunder. | — | "e4 was a blunder" (R) |
| themes | `hanging-piece` and the new `piece-under-attack` follow §13. | | (R) |

**How material is measured** (`materialGainAlongLine` in [server/tutorContext.ts](server/tutorContext.ts)). Material is never read mid-exchange. Two quiet points are measured (a quiet ply is neither a capture nor a promotion and isn't followed by one):

- **near-term:** the first quiet point from ply 4. This catches "Nxe5 wins a pawn" in the Petrov, where 3…d6 4.Nf3 Nxe4 wins it back.
- **settled:** the last quiet point within 16 plies. This supports "…and you finish by winning material with Nxh8".

A claim passes if either measure supports it. Two simpler versions were tried and rejected on live data:

- *Fixed 8-ply window:* it stopped on 8…dxe4 in the Damiano and missed 9.dxe4 (a false rejection). In the Catalan it counted …exd4 before 14.exd4 (a false acceptance).
- *Single 16-ply window:* it cut off a recapture at ply 17.

### 11.3 Deliberately still strict

The player's **own** future moves in the best-move explanation must come from the engine line. "Keeps options for Nc3 later" is harmless, but "Nf3 prepares Qh5 next" has exactly the same shape and is an invented plan; the validator cannot tell intent apart. It therefore still rejects unverifiable own-plans and hypothetical refutations ("avoiding Qc2# after Kc1"). These are labelled STRICT and cost about 1% of first attempts.

## 12. Retry Changes

The old retry appended *"Your previous answer was rejected… for these reasons: … Fix every issue and answer again."* The new [`retryInstructions`](server/tutorPrompt.ts) sends:

```text
ChessPal's fact checker rejected your previous answer. Problems found:
- [guidance] guidance recommends Qh5 instead of the engine's best move Nf3
- [summary] summary refers to a bishop on g5, but there is none

How to fix it:
- In guidance, recommend only the engine move.
- Check "board": refer only to pieces that are really on that square, with the right colour. Use words like "the knight on f3", not "Nf3", for pieces.
- Keep everything that was correct. Change only the sentences with problems; if a claim cannot be supported by the verified data, remove it rather than rephrasing it.

Your previous answer (for reference):
{"summary": …}
```

Each rule has a one-line fix hint. Only validator messages, rule hints and the model's own JSON are included: no stack traces, no internal errors, nothing from OpenAI.

**Measured retry success** (live):

| Run | Retried requests | Fixed by the retry |
|---|---|---|
| baseline (old retry) | 184 | 104 (56.5%) |
| release (new retry) | 20 | **20 (100%)** |

The baseline figure is depressed by validator bugs the model could not fix. The new retry was not tested against the old validator separately, so the improvement belongs to the retry and validator changes together.

## 13. Theme / Terminology Changes

**"Hanging piece" was being taught incorrectly.** Before the pass:

- `themeSupported('hanging-piece')` was true whenever *any* piece of either colour was attacked and undefended, or attacked by a cheaper piece;
- the fallback narrative *always* added `hanging-piece` in that case.

After 1.e4 e5 2.Nf3, Black was told the theme was "hanging piece" because the e5 pawn was attacked. That pawn is simply under attack and is defended next move.

Now:

| Theme | Meaning (deterministic) |
|---|---|
| **hanging piece** | An *enemy* piece that is undefended, that the engine's best move captures, **and** that the engine line keeps (net gain ≥ its value, §11). After 3.Ng5?? Qxg5 qualifies. In the Catalan, …dxc4 does not (4.Qa4+ and 5.Qxc4 win it back). |
| **piece under attack** (new) | One of the *player's* pieces that is attacked and undefended, or attacked by a cheaper piece. A static count, described that way in the prompt. |
| threat | Unchanged: a computed opponent capture or mate threat if the player passed. |

The prompt says the same thing ("A piece that is merely attacked is 'under attack', not 'hanging'"). The UI shows labels by replacing hyphens ("piece under attack"), so no UI change was needed. Tests cover the Ng5?? case (hanging) and the 2.Nf3 case (under attack, not hanging) (R).

## 14. Regression Tests

**Suite: 197 → 277 tests** (deterministic, no API calls). 80 are new:

| File | Tests | Covers |
|---|---|---|
| [server/narrativeValidator.reliability.test.ts](server/narrativeValidator.reliability.test.ts) (new) | 62 | Every relaxation paired with a near-neighbour that must fail, built from real baseline, after, final and release outputs: pawn-push best moves; opening coaching prose ("develop your knight… prepare to castle… pressure on f7… There isn't a tactic here"); opponent ideas; designators; hypothetical vs definite piece claims; colour; bishop square colour; moves in words; square pairs; castling; mate denials; Advanced candidate lists; material-gain measurement (Damiano, Petrov, Scandinavian, horizon) and claims; themes; the adversarial set (§15). |
| [server/moveReferences.test.ts](server/moveReferences.test.ts) (new) | 5 | SAN extraction: `e4`, `Nf3`, `O-O`/`0-0-0`, `Bxh7+!`, `e8=Q#`, `3...Nf6 4.Ng5 d5`; "pressure on f7", "control e5", "the e-pawn", "develop the knight", "castle kingside", "f2-f4"; designators vs moves; slash lists; moves in words. |
| [src/shared/moveFacts.test.ts](src/shared/moveFacts.test.ts) (new) | 9 | `describeMove` (development, castling, centre, lines opened, protects vs controls, same piece twice, capture/check/mate, illegal input) and `developmentFacts`. |
| [server/tutorService.test.ts](server/tutorService.test.ts) | +3 (21) | Development diagnostics vs production rule-only logs (no model text); per-attempt trace; prompt contains the piece list with bishop colours, move facts, `forcingTactic` and material. The retry test now asserts the structured feedback and that the previous answer is included. |
| [server/narrativeValidator.test.ts](server/narrativeValidator.test.ts) | +1 (16) | Theme tidying (the 129-rejection case). |
| [server/tutorContext.test.ts](server/tutorContext.test.ts) | (12) | The allowed-move test now asserts the new sets (castling plan vs legal now, opponent ideas, own plans still excluded). |

Existing tests whose wording assertions changed: the retry prompt, the fallback notice and the Intermediate prompt rules. Each was updated to assert the new, more specific behaviour; none was weakened.

## 15. Adversarial Tests

All of these must be rejected and are (R, `adversarial: genuinely wrong output is still rejected`):

| Bad output | Rule |
|---|---|
| "Play Bg5 now." (illegal) | san-unverified |
| "Play Nc3 to develop." (not Stockfish's move) | guidance-other-move |
| "Bc4 is the move here." in the best-move field | best-move-missing |
| "The knight on e5 dominates." (no knight there) | piece-square |
| "Black threatens checkmate on f2." | mate-unsupported |
| "White can force mate in 4." | mate-distance |
| "White is better by +0.8." / "30 centipawns" | numeric-eval |
| "Nf3 prepares Nxe5 and Bxf7+." | san-unverified |
| "Soon e8=Q will win." | san-unverified |
| "Play Nf3+ with check." / "Nf3# ends the game." | false-check |
| "You are a pawn up." / "Black has an extra piece." (level) | material-claim |
| "e4 was a blunder…" (graded Best) | grade-contradiction |
| "The move is Nf3." / "Nf3 is the natural move." at Intermediate and Advanced | spoiler |

Plus the paired near-neighbours in §11, including:

- "There is no defence against mate", "No piece defends f7 so mate follows", "Nothing can stop mate";
- "cxd5 wins a central pawn" in an exchange; "winning the queen" in a trade;
- "your light-squared bishop on c1";
- "move your bishop from c1 to g5";
- "your knight on c6" when it's Black's;
- "Of Nf3 and Nc3, Nf3 is the strongest" at Advanced.

**Live evidence that safety did not regress.** In the release run the validator still rejected 12 genuine errors:

- 4 wrong bishop colours
- 3 wrong material claims
- 2 impossible moves
- 1 unreachable placement
- 1 wrong colour ("Black's queen on d3")
- 1 wrong notation ("Qe6+" for Qxe6+)

Across all post-change runs, no output previously labelled TP was accepted by a later validator, with one exception, "c3 stops … Na5" (§19).

## 16. After Results

Four post-change live runs were made, each over the same 350 jobs. They are reported as measured. Later runs include fixes found by reviewing earlier ones.

| Run | Code measured | First pass | Retry | Fallback | AI shown |
|---|---|---|---|---|---|
| after | first prompt/validator rewrite | 96.9% | 2.9% | 0.3% | 99.7% |
| final | + material-gain rule, bishop facts not yet | 95.1% | 4.3% | 0.6% | 99.4% |
| **release** | **shipped code** (prompt as shipped; validator minus the six post-release false-positive fixes in §11) | **94.3%** | **5.7%** | **0.0%** | **100%** |

The "after" run's higher first-pass rate was not better quality. Its validator did not yet check "wins a pawn" claims or bishop colours, and manual review (§18) found genuine errors it had accepted. Replaying the after outputs through the shipped validator gives 92.6% first pass.

**Release run in detail** (live, 350 requests, 370 generations, 0 narrator errors, median 5.8 s, p90 8.6 s):

```
                       n    first pass   retry    fallback   AI shown
ALL                   350     94.3%       5.7%      0.0%     100.0%
opening (category)    224     95.5%       4.5%      0.0%     100.0%
tactical               34     94.1%       5.9%      0.0%     100.0%
middlegame             64     90.6%       9.4%      0.0%     100.0%
endgame                28     92.9%       7.1%      0.0%     100.0%

New                    88     96.6%       3.4%      0.0%     100.0%
Beginner               87     95.4%       4.6%      0.0%     100.0%
Intermediate           88     92.0%       8.0%      0.0%     100.0%
Advanced               87     93.1%       6.9%      0.0%     100.0%

opening / New          56     96.4%       3.6%      0.0%
opening / Beginner     56     98.2%       1.8%      0.0%
opening / Intermediate 56     91.1%       8.9%      0.0%
opening / Advanced     56     96.4%       3.6%      0.0%
```

- **Rules triggered on attempt 1** (20 rejected): piece-square 8, material-gain 7, san-outside-best-line 3, san-unverified 2. Attempt 2: none.
- **Taxonomy** (manual review of all 20): 10 attempts with genuine errors (12 instances), 3 strict, 7 false positives. Six of those false positives were fixed after the run; the seventh ("…versus giving a check or grabbing material") was left alone as too fuzzy to target.
- **Replay:** the release outputs re-checked with the final validator pass at **96.0% first attempt**, with 0 newly rejected.

## 17. Before vs After

Same corpus, same 350 jobs, same model (`gpt-5-mini`). Baseline = old code; after = release run on the shipped code. Both live.

```
                        BEFORE     AFTER
Opening first pass      50.4%      95.5%
Opening retry success   22.8%       4.5%
Opening fallback        26.8%       0.0%

Overall first pass      47.4%      94.3%
Overall retry success   29.7%       5.7%
Overall fallback        22.9%       0.0%
AI explanation shown    77.1%     100.0%

New fallback            36.4%       0.0%
Beginner fallback       46.0%       0.0%
Opening/New fallback    48.2%       0.0%
Opening/Beginner fbk    48.2%       0.0%

Retries that succeeded  104/184    20/20
Median latency          9.6 s      5.8 s
```

**Rejected attempts, by verdict:**

| | Before (264) | After (20) |
|---|---|---|
| Genuine model errors (TP) | 10 | 10 |
| Deliberate strictness | 5 | 3 |
| False positives | 249 | 7 (6 since fixed) |

**Top rejection causes:**

- *Before:* schema (themes) 129; pawn-move best move invisible 138 (best-move-missing + guidance-other-move); everything else 17.
- *After:* piece-square 8 (4 genuinely wrong bishop colours, 1 wrong colour, 1 unreachable placement, 2 false positives); material-gain 7 (3 genuine, 4 false positives); san-outside-best-line 3; san-unverified 2.

The validator also checks more than before: pawn-move spoilers and recommendations, castling spoilers, moves described in words, false check marks, material-gain claims, material-edge claims, bishop square colours and piece colours. The higher acceptance rate came from fixing false positives, not from removing checks.

## 18. Tutor Quality Review

**Manual review, by reading outputs:** 29 accepted after-run outputs and 21 accepted final-run outputs, a deterministic stratified sample across categories and levels, plus every rejection in all four post-change runs. The release run also got automated quality counts.

**What works**

- **Opening explanations teach.** For example, at New level after 1.c4: *"Play e5. This places a pawn on the central square e5, which controls the important d4 square and frees the queen on d8 and the bishop on f8 to become more active. There is no tactic here; the engine prefers this as a quiet, positional developing move."* 171 of 224 accepted opening explanations in the release run explicitly say the choice is quiet or positional rather than inventing a tactic.
- **The verified facts are accurate.** I spot-checked "Qd8 still controls d4 and d5 and targets d2" (Scandinavian), "Bb4 pins your knight on c3 to your king" (Nimzo; d2 is empty) and "d3 protects e4 and the bishop on c4".
- **Tactical positions explain the real threat.** *"White threatens checkmate with Qxf7# if you do nothing… Play g6 to chase White's queen away"*. 3.Ng5?? gets *"Qxg5 captures White's undefended knight"*.
- **Beginner and New text names the move and the reason in plain words.** The prompt's "say what the piece does on its new square" is followed.
- **Spoiler control holds.** Hidden-level guidance never names the best move in SAN; the validator enforces it, now including pawn moves and castling.

**Weaknesses found**

1. **Genuine errors the old validator accepted.** These are now checked:
   - "cxd5 wins a central pawn" (QGD), "Nxe5 wins a pawn" (Petrov), "exd5 wins a central pawn" (Scandinavian), "winning the queen" in a queen trade;
   - "light-squared bishop on c1/e3/c5/f8".
2. **Semantic errors the validator still cannot see:**
   - wrong side attribution: "White could try … Qxb2", which is Black's idea;
   - invented history in prose: "Black has just captured on e5" in the King's Gambit;
   - "c3 stops … Na5" (c3 does not stop it);
   - occasional garbled sentences ("You have all the pieces except equal material").
   In the 50-output sample I found 3 such semantic slips. None recommended a wrong move, since the move, grade and evaluation shown are always the engine's.
3. **Strong hints at hidden levels.** In the release run, 33 of 175 accepted Intermediate/Advanced guidance texts (19%) mention the best move's destination square ("Look at the pawn on c4"). The level rules allow pointing at the area or piece, but this is closer to a giveaway than "what to look for" should be.
4. **Advanced is not concise.** Advanced explanations average 921 characters for summary + guidance + best move, against 673 for New/Beginner. The style says "concise".
5. **App-internal phrasing.** 21 of 350 release outputs say "was classified as Best", which the prompt forbids. Two mentioned `forcingTactic`/`bestMoveFacts` (the tone rule was strengthened after the final run). This is probably primed by the `classification` key in the prompt data; renaming it to `grade` is a cheap follow-up.
6. **"Forcing sequence" overuse.** Some quiet moves are described as "a forcing sequence".

## 19. Remaining Limitations

- **The validator checks claims it can parse, not meaning.** "c3 stops ...Na5" passes because Na5 is a legal idea for Black. A wrong side attribution or an invented sentence about history passes if it contains no checkable token.
- **Lexical heuristics have edges.**
  - The material-gain rule decides whose gain it is from the nearest subject word. "White wins a pawn" is treated as an opponent gain even when the player is White, which is lenient.
  - The mate-denial whitelist and the temporary-gain patterns are English-specific.
  - Quantities above "three" are not parsed ("wins four pawns" is not checked).
- **Material is measured on the engine's main line only.** A claim about a sideline is checked against the main line.
- **Statistical scope.** One model (`gpt-5-mini`), one corpus of 119 positions, 350 jobs per run. At 0 fallbacks in 350, a 95% confidence upper bound on the true fallback rate is about 1%; for openings (0 in 224) it is about 1.3%. Other `OPENAI_MODEL` values were not measured. The protocol is generic, but acceptance rates will differ.
- **The validator changed after the release run** (six narrow false-positive fixes). Their effect is measured by replay (94.3% → 96.0% first pass on the same outputs), not by another live run.
- **Self-play positions are engine games**, not human games. Human middlegames are messier.
- **Strictness costs about 1% of first attempts** (§11.3). Those requests almost always succeed on retry.
- **Cost and latency:** about 1.06 generations per request in the release run (370/350), median 5.8 s.

## 20. Recommendation

**Yes: the tutor is reliable enough for a public beta**, under these conditions:

- **Fallback is now exceptional:** 0 of 350 in the release run, and 0 of 224 opening hints, against 22.9% and 26.8% before. Opening first-attempt success is 95.5%, so both targets (≥ 95% AI after retry, ≥ 85–90% first attempt) are met with margin.
- **Safety did not regress.** The validator now catches more classes of wrong chess claim than before, and real genuine errors were caught in every post-change run.
- **Beta caveat.** Users can still occasionally see a semantically wrong *sentence* (about 3 in the 50 outputs I sampled by hand), never a wrong *move*. The best move, its evaluation and the grade of the player's move are always the engine's. Label the tutor as beta and give users a way to report a bad explanation.
- **Before a wider launch:**
  1. rename `classification` → `grade` in the prompt data and re-measure;
  2. tighten Advanced length;
  3. add a deterministic check for "Black/White could play X" attribution, which needs the side-to-move of each move;
  4. run the harness on any new `OPENAI_MODEL` before switching;
  5. collect real-user reports and add them to the regression suite.

---

## Appendix A. Runs and API usage

| Run | Code | Requests | Generations | Narrator errors | Output |
|---|---|---|---|---|---|
| baseline | frozen pre-pass snapshot | 350 | 534 | 0 | `results/baseline.json` |
| smoke | first rewrite | 16 | 16 | 0 | (deleted) |
| after | first rewrite | 350 | 361 | 0 | `results/after.json` |
| final | + material rule | 350 | 367 | 0 | `results/final.json` |
| release | shipped prompt | 350 | 370 | 0 | `results/release.json` |
| **Total** | | **1,416** | **1,648** | **0** | |

No secrets are stored. Records contain FENs, moves, levels, rule ids and the model's JSON.

## Appendix B. How to reproduce

```bash
npm run reliability:corpus                                    # optional: rebuild the corpus (≈40 min, real Stockfish)
RELIABILITY_LABEL=mine npm run reliability:live               # live run (uses the OpenAI key from .env / environment)
RELIABILITY_REPLAY=release npm run reliability:replay         # re-check recorded outputs with the current validator
RELIABILITY_REPLAY=release npx vitest run --config vitest.reliability.config.ts taxonomy   # TP/FP table
```

On Windows PowerShell, set variables with `$env:RELIABILITY_LABEL='mine'; npm run reliability:live`.

## Appendix C. Files changed

| File | Change |
|---|---|
| `server/narrativeValidator.ts` | Structured failures; rules per §11 |
| `server/moveReferences.ts` (new) | Notation classification |
| `server/tutorContext.ts` | Verified sets (opponent ideas, castling plans, colour-aware squares, prose moves, check/mate SAN), `materialGainAlongLine`, hanging / under-attack pieces |
| `server/tutorPrompt.ts` | New system rules, field rules, piece list, move facts, development, material, structured retry |
| `server/tutorService.ts` | Trace hook, structured retry, dev diagnostics, new fallback notice |
| `server/fallbackNarrative.ts` | Truthful quiet-move descriptions; corrected themes |
| `server/devApiPlugin.ts` | Verbose diagnostics in local dev/preview only |
| `src/shared/moveFacts.ts` (new) | `describeMove`, `developmentFacts` |
| `src/shared/tutorProtocol.ts` | New theme `piece-under-attack` |
| `tests/reliability/*` (new) | Corpus, builder, live harness, replay, taxonomy, labels, results |
| `vitest.reliability.config.ts` (new), `package.json`, `tsconfig.node.json`, `.gitignore` | Harness wiring |
| tests | See §14 |
| `README.md`, `CHESSPAL_OVERHAUL_REPORT.md` | Documentation (addendum) |

No UI component changed. The new fallback notice and theme label reach the existing UI through the response data.

## Appendix D. Diagnostics

**Local development** (`npm run dev` / `npm run preview`) prints every rejection to the terminal:

```text
[tutor] Tutor validation failed

Position: rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2
Moves:    e4 e5  (best: Nf3)
Skill:    beginner
Attempt:  1

Failures:
- [piece-square] summary refers to a bishop on g5, but there is none
- [guidance-other-move] guidance recommends Qh5 instead of the engine's best move Nf3

Rejected text:
  summary: The bishop on g5 is strong.
  guidance: Play Qh5!
```

**Production** (Vercel `api/tutor.ts`) logs only `AI explanation rejected by fact checker { attempt, rules: [...] }`, with no model text. API keys, auth headers and raw OpenAI error messages are never logged; the existing error mapping already strips messages that can echo key fragments.

Players see a friendlier fallback notice:

> ChessPal couldn't verify every claim in the AI tutor's explanation, so this one was written directly from Stockfish's analysis. The best move and evaluation are unaffected.
