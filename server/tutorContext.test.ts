import { describe, expect, it } from 'vitest';
import { buildTutorContext, normalizeSan, TutorInputError } from './tutorContext';
import { sampleRequest } from './testHelpers';

function expectInputError(fn: () => unknown, code: string) {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(TutorInputError);
    expect((err as TutorInputError).code).toBe(code);
    return;
  }
  throw new Error('expected TutorInputError');
}

describe('tutor context (server-side verification)', () => {
  it('replays the game and derives the FEN itself', () => {
    const ctx = buildTutorContext(sampleRequest());
    expect(ctx.fen).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
    expect(ctx.facts.ply).toBe(2);
  });

  it('converts engine UCI to SAN deterministically', () => {
    const ctx = buildTutorContext(sampleRequest());
    expect(ctx.facts.bestMove).toEqual({ uci: 'g1f3', san: 'Nf3' });
    expect(ctx.facts.candidates[0].line).toEqual(['Nf3', 'Nc6', 'Bb5', 'a6']);
  });

  it("grades the PLAYER's previous move, not the opponent's (old bug)", () => {
    const ctx = buildTutorContext(sampleRequest());
    expect(ctx.facts.lastMove).toMatchObject({ san: 'e4', classification: 'best', bestAlternative: null });
    expect(ctx.facts.opponentLastMove).toBe('e5');
  });

  it('classifies a weaker previous move from the engine numbers', () => {
    const req = sampleRequest({
      moves: ['a2a3', 'e7e5'],
      analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: 10 }, pv: ['e2e4', 'g8f6', 'b1c3'] }] },
      lastMove: {
        before: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: 35 }, pv: ['e2e4', 'e7e5'] }] },
        after: { depth: 18, score: { kind: 'cp', value: 20 } }, // Black's perspective → White −0.20
      },
    });
    const ctx = buildTutorContext(req);
    expect(ctx.facts.lastMove).toMatchObject({ san: 'a3', classification: 'good', bestAlternative: 'e4', centipawnLoss: 55 });
  });

  it('reports scores from the player perspective when playing Black', () => {
    const req = sampleRequest({
      playerColor: 'b',
      moves: ['e2e4'],
      analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: -60 }, pv: ['e7e5', 'g1f3'] }] },
      lastMove: null,
    });
    const ctx = buildTutorContext(req);
    expect(ctx.facts.sideToMove).toBe('b');
    expect(ctx.facts.evaluation).toEqual({ kind: 'cp', value: -60 });
    expect(ctx.facts.evaluationText).toBe('Your opponent is slightly better');
    expect(ctx.facts.lastMove).toBeNull();
  });

  it('rejects an illegal move history', () => {
    expectInputError(() => buildTutorContext(sampleRequest({ moves: ['e2e4', 'e2e4'] })), 'illegal-history');
  });

  it("rejects requests when it is not the player's turn", () => {
    expectInputError(() => buildTutorContext(sampleRequest({ moves: ['e2e4'] })), 'not-players-turn');
  });

  it('rejects finished games', () => {
    expectInputError(
      () => buildTutorContext(sampleRequest({ playerColor: 'w', moves: ['f2f3', 'e7e5', 'g2g4', 'd8h4'] })),
      'game-over',
    );
  });

  it('rejects engine lines that do not belong to the position (stale analysis)', () => {
    const req = sampleRequest();
    req.analysis.lines[0].pv = ['e2e4', 'e7e5']; // e2e4 is illegal now (pawn already moved)
    expectInputError(() => buildTutorContext(req), 'analysis-mismatch');
  });

  it('rejects previous-move analysis that does not match that position', () => {
    const req = sampleRequest();
    req.lastMove!.before.lines[0].pv = ['g8f6'];
    expectInputError(() => buildTutorContext(req), 'analysis-mismatch');
  });

  it('builds the allowed-move set for the fact checker', () => {
    const ctx = buildTutorContext(sampleRequest());
    for (const san of ['Nf3', 'Nc6', 'Bb5', 'Nc3', 'Qh5', 'e4', 'd4']) expect(ctx.allowedSan.has(san)).toBe(true);
    expect(ctx.allowedSan.has('Nf6')).toBe(true); // appears in a candidate line
    for (const san of ['Ng5', 'Qxf7', 'Bxf7', 'Bg4', 'Nd4']) expect(ctx.allowedSan.has(san)).toBe(false);
    // Castling is a plan while the right remains, but it is not a legal move right now.
    expect(ctx.allowedSan.has('O-O')).toBe(true);
    expect(ctx.playerLegalSan.has('O-O')).toBe(false);
    // The opponent's ideas (legal for Black if it were Black's move) may be named; the player's legal moves are tracked separately.
    for (const san of ['Nf6', 'Bc5', 'Qh4']) expect(ctx.allowedSan.has(san)).toBe(true);
    expect(ctx.playerLegalSan.has('Qh4')).toBe(false);
    expect(ctx.bestMoveFieldSan.has('Qh5')).toBe(false); // the player's own plans must come from the engine line
    expect(ctx.pieceSquares.has('n@g1')).toBe(true);
    expect(ctx.pieceSquares.has('n@f3')).toBe(true); // after the best move
    expect(ctx.pieceSquares.has('q@f7')).toBe(false);
    expect(ctx.hasMateEvidence).toBe(false);
  });

  it('normalises SAN for comparison', () => {
    expect(normalizeSan('Qxf7#')).toBe('Qxf7');
    expect(normalizeSan('0-0-0+')).toBe('O-O-O');
    expect(normalizeSan('e8=Q!?')).toBe('e8=Q');
  });
});
