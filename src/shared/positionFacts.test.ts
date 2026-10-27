import { describe, expect, it } from 'vitest';
import { computePositionFacts, nullMoveFen, pieceSquareKeys } from './positionFacts';
import { START_FEN } from './chessRules';
import { TEST_POSITIONS } from '../../tests/fixtures/positions';

describe('deterministic position facts', () => {
  it('describes the starting position', () => {
    const f = computePositionFacts(START_FEN);
    expect(f.sideToMove).toBe('w');
    expect(f.legalMoveCount).toBe(20);
    expect(f.material).toEqual({ white: 39, black: 39, balance: 0 });
    expect(f.phase).toBe('opening');
    expect(f.loosePieces).toEqual([]);
    expect(f.checks).toEqual([]);
    expect(f.opponentThreats).toEqual([]);
    expect(f.castlingRights.w).toEqual({ kingside: true, queenside: true });
  });

  it('finds a hanging piece and the capture of it', () => {
    const p = TEST_POSITIONS.hangingKnight;
    const f = computePositionFacts(p.fen);
    expect(f.loosePieces.some((l) => l.square === 'e5' && l.piece === 'n' && l.defenders === 0)).toBe(true);
    expect(f.captures.map((c) => c.san)).toContain('Nxe5');
  });

  it('finds mate in one and lists it among checks', () => {
    const f = computePositionFacts(TEST_POSITIONS.mateInOne.fen);
    expect(f.mateInOne).toEqual(['Qxf7#']);
    expect(f.checks).toContain('Qxf7#');
  });

  it('detects an opponent mate threat via a null move', () => {
    const f = computePositionFacts(TEST_POSITIONS.mateThreat.fen);
    expect(f.opponentThreats[0]).toMatchObject({ kind: 'mate-in-one', san: 'Qxf7#' });
  });

  it('reports castling, en passant and promotion availability', () => {
    expect(computePositionFacts(TEST_POSITIONS.castlingAvailable.fen).castlingMoves.sort()).toEqual(['O-O', 'O-O-O']);
    expect(computePositionFacts(TEST_POSITIONS.enPassant.fen).enPassantMoves).toEqual(['exd6']);
    expect(computePositionFacts(TEST_POSITIONS.promotion.fen).promotionMoves).toEqual(
      expect.arrayContaining(['a8=Q+', 'a8=N']),
    );
  });

  it('describes pawn structure (doubled, isolated, passed)', () => {
    const f = computePositionFacts('4k3/8/8/8/2P5/2P5/P7/4K3 w - - 0 1');
    expect(f.pawns.w.doubledFiles).toEqual(['c']);
    expect(f.pawns.w.isolated).toEqual(expect.arrayContaining(['a2', 'c3', 'c4']));
    expect(f.pawns.w.passed).toEqual(expect.arrayContaining(['a2', 'c4']));
    expect(f.phase).toBe('endgame');
  });

  it('reports king safety indicators', () => {
    const f = computePositionFacts('r1bq1rk1/ppp2ppp/2np1n2/2b1p3/2B1P3/2NP1N2/PPP2PPP/R1BQ1RK1 w - - 0 7');
    expect(f.kings.w).toMatchObject({ square: 'g1', pawnShield: 3, castledPosition: true, canStillCastle: false });
  });

  it('returns no threats while in check (null move impossible)', () => {
    const f = computePositionFacts('4k3/8/8/8/8/8/8/R3K3 b - - 0 1'.replace('R3K3', '4K3').replace('4k3', 'R3k3'));
    expect(f.inCheck).toBe(true);
    expect(f.opponentThreats).toEqual([]);
  });

  it('null move flips the side to move and clears en passant', () => {
    expect(nullMoveFen(START_FEN)).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR b KQkq - 0 1');
    expect(nullMoveFen('bad')).toBeNull();
  });

  it('lists piece@square keys', () => {
    const keys = pieceSquareKeys(START_FEN);
    expect(keys.has('n@g1')).toBe(true);
    expect(keys.has('n@f3')).toBe(false);
  });
});
