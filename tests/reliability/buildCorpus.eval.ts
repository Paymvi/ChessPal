// Builds tests/reliability/corpus.generated.json: every corpus position with
// real Stockfish analysis, shaped exactly like the browser's tutor request
// (same analyzer, depth, MultiPV and last-move grading as useGameController).
//
//   npm run reliability:corpus
//
// Slow (real engine, several minutes). The output is committed so the live
// harness and the deterministic replay run on identical engine data.

import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, it } from 'vitest';
import { Chess } from 'chess.js';
import { PositionAnalyzer } from '../../src/engine/analysis';
import { StockfishEngine } from '../../src/engine/stockfishEngine';
import { opponentSearch, type EngineLevel } from '../../src/engine/strength';
import { getOutcome, moveToUci, replayUci } from '../../src/shared/chessRules';
import { computePositionFacts } from '../../src/shared/positionFacts';
import { negateScore } from '../../src/shared/score';
import type { TutorRequest } from '../../src/shared/tutorProtocol';
import { createNodeStockfishWorker } from '../nodeStockfish';
import { OPENING_POSITIONS, SELF_PLAY_SEEDS, TACTICAL_POSITIONS, type CorpusCategory } from './corpus';
import type { GeneratedCorpus, GeneratedPosition } from './corpusTypes';

const LOG = join(__dirname, 'corpus.build.log');
const log = (line: string) => {
  console.log(line);
  appendFileSync(LOG, `${line}\n`);
};

let engine: StockfishEngine;
let analyzer: PositionAnalyzer;

beforeAll(async () => {
  engine = new StockfishEngine(createNodeStockfishWorker);
  analyzer = new PositionAnalyzer(engine, 512);
  await engine.init();
}, 60_000);

afterAll(() => engine.dispose());

function sanToUci(san: string[]): string[] {
  const chess = new Chess();
  return san.map((s) => {
    const m = chess.move(s); // throws on an illegal corpus entry
    return moveToUci(m);
  });
}

/** Mirrors useGameController.requestHint(). */
async function requestFor(uciMoves: string[]): Promise<Omit<TutorRequest, 'skill'>> {
  const chess = replayUci(uciMoves)!;
  const playerColor = chess.turn();
  const current = await analyzer.analyze(chess.fen());
  const history = chess.history({ verbose: true });
  let lastMove: TutorRequest['lastMove'] = null;
  let idx = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].color === playerColor) {
      idx = i;
      break;
    }
  }
  if (idx >= 0) {
    const played = history[idx];
    const uci = moveToUci(played);
    const before = await analyzer.analyze(played.before);
    const matched = before.lines.find((l) => l.pv[0] === uci);
    let after: { depth: number; score: { kind: 'cp' | 'mate'; value: number } } | null = null;
    if (matched) after = { depth: matched.depth, score: negateScore(matched.score) };
    else {
      const a = await analyzer.analyze(played.after, { multiPv: 1 });
      if (a.lines[0]) after = { depth: a.lines[0].depth, score: a.lines[0].score };
    }
    if (after && before.lines.length > 0) lastMove = { before: { depth: before.depth, lines: before.lines }, after };
  }
  return { playerColor, moves: uciMoves, analysis: { depth: current.depth, lines: current.lines }, lastMove };
}

async function selfPlay(seed: string[], level: EngineLevel, maxPlies: number): Promise<string[]> {
  const moves = sanToUci(seed);
  const chess = replayUci(moves)!;
  while (moves.length < maxPlies && !getOutcome(chess)) {
    const r = await engine.search(opponentSearch(level, chess.fen()));
    if (!r.bestMove) break;
    const m = chess.move({ from: r.bestMove.slice(0, 2), to: r.bestMove.slice(2, 4), promotion: r.bestMove[4] });
    moves.push(moveToUci(m));
  }
  return moves;
}

it('builds the analysed corpus', async () => {
  const positions: GeneratedPosition[] = [];
  const add = async (id: string, category: CorpusCategory, tags: string[], uciMoves: string[], note?: string) => {
    const chess = replayUci(uciMoves)!;
    if (getOutcome(chess)) return;
    const request = await requestFor(uciMoves);
    const facts = computePositionFacts(chess.fen());
    positions.push({ id, category, tags, note, fen: chess.fen(), phase: facts.phase, san: chess.history(), request });
    log(`[corpus] ${positions.length} ${id} (${facts.phase}) best=${request.analysis.lines[0].pv[0]} score=${JSON.stringify(request.analysis.lines[0].score)}`);
  };

  for (const e of [...OPENING_POSITIONS, ...TACTICAL_POSITIONS]) await add(e.id, e.category, e.tags, sanToUci(e.san), e.note);

  // Natural later positions: alternate a mistake-prone and a solid engine level.
  const levels: EngineLevel[] = ['casual', 'advanced'];
  for (const [i, seed] of SELF_PLAY_SEEDS.entries()) {
    const level = levels[i % levels.length];
    const game = await selfPlay(seed.san, level, 140);
    for (let ply = 26; ply < game.length; ply += 14) {
      const moves = game.slice(0, ply);
      const phase = computePositionFacts(replayUci(moves)!.fen()).phase;
      const category: CorpusCategory = phase === 'endgame' ? 'endgame' : 'middlegame';
      await add(`sp-${seed.id}-${level}-ply${ply}`, category, ['self-play', level], moves);
    }
  }

  const corpus: GeneratedCorpus = { generatedAt: new Date().toISOString(), engine: 'stockfish 19.0.1 lite-single (Node WASM)', positions };
  writeFileSync(join(__dirname, 'corpus.generated.json'), JSON.stringify(corpus, null, 1));
  log(`[corpus] wrote ${positions.length} positions`);
}, 3_600_000);
