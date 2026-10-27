// Real Stockfish (WASM, in Node) driven through ChessPal's own engine client,
// analysis layer and tutor-context builder, on the deterministic test positions.

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { PositionAnalyzer } from '../src/engine/analysis';
import { StockfishEngine } from '../src/engine/stockfishEngine';
import { ENGINE_LEVELS, opponentSearch } from '../src/engine/strength';
import { replayUci } from '../src/shared/chessRules';
import { buildTutorContext } from '../server/tutorContext';
import { createNodeStockfishWorker } from './nodeStockfish';
import { TEST_POSITIONS, type TestPosition } from './fixtures/positions';

let engine: StockfishEngine;
let analyzer: PositionAnalyzer;

beforeAll(async () => {
  engine = new StockfishEngine(createNodeStockfishWorker);
  analyzer = new PositionAnalyzer(engine);
  await engine.init();
}, 60_000);

afterAll(() => engine.dispose());

const entries = Object.entries(TEST_POSITIONS) as [string, TestPosition][];

describe('real Stockfish on the test positions', () => {
  it.each(entries.filter(([, p]) => p.engineBestIn || p.mateIn || p.evalSign))('%s', async (_name, p) => {
    const result = await analyzer.analyze(p.fen);
    expect(result.lines.length).toBeGreaterThan(0);
    const best = result.lines[0];
    const chess = new Chess(p.fen);

    // Every line Stockfish returns must be legal in this position.
    for (const line of result.lines) {
      const c = new Chess(p.fen);
      for (const uci of line.pv) expect(() => c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] })).not.toThrow();
    }
    expect(chess.moves({ verbose: true }).some((m) => `${m.from}${m.to}${m.promotion ?? ''}` === best.pv[0])).toBe(true);

    if (p.engineBestIn) expect(p.engineBestIn).toContain(best.pv[0]);
    if (p.mateIn) expect(best.score).toEqual({ kind: 'mate', value: p.mateIn });
    if (p.evalSign === 'positive') expect(best.score.kind === 'mate' ? best.score.value > 0 : best.score.value > 100).toBe(true);
    if (p.evalSign === 'equal') expect(best.score.kind === 'cp' && Math.abs(best.score.value) < 100).toBe(true);
  });

  it('respects the pin: the pinned knight never appears as a move', async () => {
    const result = await analyzer.analyze(TEST_POSITIONS.pin.fen);
    for (const line of result.lines) expect(line.pv[0].startsWith('c3')).toBe(false);
  });

  it('serves repeated analysis of the same FEN from cache', async () => {
    const a = await analyzer.analyze(TEST_POSITIONS.equal.fen);
    const b = await analyzer.analyze(TEST_POSITIONS.equal.fen);
    expect(b).toBe(a);
  });

  it('every opponent strength level produces a legal move', async () => {
    const fen = TEST_POSITIONS.quietPositional.fen;
    const legal = new Chess(fen).moves({ verbose: true }).map((m) => `${m.from}${m.to}${m.promotion ?? ''}`);
    for (const level of ENGINE_LEVELS) {
      const r = await engine.search(opponentSearch(level, fen));
      expect(legal, level).toContain(r.bestMove);
    }
  });

  it('cancelling a search drains it before the next one starts (no cross-talk)', async () => {
    const controller = new AbortController();
    const slow = engine.search({ fen: TEST_POSITIONS.equal.fen, depth: 30, signal: controller.signal, options: { MultiPV: 1 } });
    const next = engine.search({ fen: TEST_POSITIONS.mateInOne.fen, depth: 10, options: { MultiPV: 1 } });
    setTimeout(() => controller.abort(), 100);
    await expect(slow).rejects.toMatchObject({ code: 'aborted' });
    const r = await next;
    expect(r.fen).toBe(TEST_POSITIONS.mateInOne.fen);
    expect(r.bestMove).toBe('h5f7');
  });

  it('the hard timeout stops a long search gracefully and still returns a move', async () => {
    const r = await engine.search({ fen: TEST_POSITIONS.equal.fen, depth: 60, timeoutMs: 400, options: { MultiPV: 1 } });
    expect(r.bestMove).toMatch(/^[a-h][1-8][a-h][1-8]/);
  });

  it('produces tutor facts consistent with the engine for a real game', async () => {
    // 1.e4 e5 2.Nf3 Nc6 3.Bc4 Nd4?! — White to move; grade 3.Bc4 and explain.
    const moves = ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'c6d4'];
    const chess = replayUci(moves)!;
    const current = await analyzer.analyze(chess.fen());
    const before = await analyzer.analyze(replayUci(moves.slice(0, 4))!.fen());
    const matched = before.lines.find((l) => l.pv[0] === 'f1c4');
    const after = matched
      ? { depth: matched.depth, score: { kind: matched.score.kind, value: -matched.score.value } }
      : await analyzer.analyze(replayUci(moves.slice(0, 5))!.fen(), { multiPv: 1 }).then((a) => ({ depth: a.depth, score: a.lines[0].score }));

    const ctx = buildTutorContext({
      skill: 'beginner',
      playerColor: 'w',
      moves,
      analysis: { depth: current.depth, lines: current.lines },
      lastMove: { before: { depth: before.depth, lines: before.lines }, after },
    });
    expect(ctx.facts.bestMove.uci).toBe(current.lines[0].pv[0]);
    expect(new Chess(chess.fen()).moves()).toContain(ctx.facts.bestMove.san);
    expect(ctx.facts.lastMove?.san).toBe('Bc4');
    expect(['best', 'excellent', 'good']).toContain(ctx.facts.lastMove?.classification);
    expect(ctx.facts.opponentLastMove).toBe('Nd4');
  });
});
