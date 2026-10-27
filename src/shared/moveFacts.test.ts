import { describe, expect, it } from 'vitest';
import { replayUci } from './chessRules';
import { describeMove, developmentFacts } from './moveFacts';

const fenAfter = (...moves: string[]) => replayUci(moves)!.fen();

describe('describeMove (deterministic move facts)', () => {
  it('recognises a developing knight move that attacks a pawn and eyes the centre', () => {
    const d = describeMove(fenAfter('e2e4', 'e7e5'), 'g1f3')!;
    expect(d).toMatchObject({ san: 'Nf3', piece: 'n', developsMinorPiece: true, movesPieceAgain: false, capture: null, castle: null, occupiesCenter: false });
    expect(d.newlyAttacks).toEqual([{ piece: 'p', square: 'e5' }]);
    expect(d.centralSquaresAttacked.sort()).toEqual(['d4', 'e5']);
  });

  it('says a pawn move protects pieces rather than "controlling" squares its own pieces stand on', () => {
    const d = describeMove(fenAfter('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'), 'd2d3')!;
    expect(d.newlyDefends.map((p) => p.square).sort()).toEqual(['c4', 'e4']);
    expect(d.centralSquaresAttacked).toEqual([]);
    expect(d.opensLinesFor).toEqual([
      { piece: 'b', square: 'c1' },
      { piece: 'q', square: 'd1' },
    ]);
  });

  it('recognises castling', () => {
    const d = describeMove(fenAfter('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6'), 'e1g1')!;
    expect(d.castle).toBe('kingside');
    expect(d.developsMinorPiece).toBe(false);
  });

  it('recognises a central pawn move that opens lines for the bishop and queen', () => {
    const d = describeMove(fenAfter(), 'e2e4')!;
    expect(d.occupiesCenter).toBe(true);
    expect(d.opensLinesFor).toEqual([
      { piece: 'q', square: 'd1' },
      { piece: 'b', square: 'f1' },
    ]);
  });

  it('flags moving the same piece twice in the opening', () => {
    const d = describeMove(fenAfter('e2e4', 'e7e5', 'g1f3', 'b8c6'), 'f3g5')!;
    expect(d.movesPieceAgain).toBe(true);
    expect(d.developsMinorPiece).toBe(false);
  });

  it('reports captures, checks and mates', () => {
    const mate = describeMove(fenAfter('e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6'), 'h5f7')!;
    expect(mate).toMatchObject({ san: 'Qxf7#', capture: 'p', check: true, mate: true });
  });

  it('returns null for illegal moves', () => {
    expect(describeMove(fenAfter(), 'c1g5')).toBeNull();
    expect(describeMove(fenAfter(), 'zz')).toBeNull();
  });
});

describe('developmentFacts', () => {
  it('lists undeveloped minor pieces, castling status and central pawns', () => {
    const fen = fenAfter('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6');
    const w = developmentFacts(fen, 'w');
    expect(w.undevelopedMinorPieces).toEqual([
      { piece: 'n', square: 'b1' },
      { piece: 'b', square: 'c1' },
    ]);
    expect(w).toMatchObject({ developedMinorPieces: 2, queenMoved: false, kingCastled: false, castlingLegalNow: ['O-O'], centralPawns: ['e4'] });
    expect(developmentFacts(fen, 'b').castlingLegalNow).toEqual([]); // not Black's turn
  });

  it('recognises a castled king and a queen that has left home', () => {
    const fen = fenAfter('e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1', 'd8e7');
    expect(developmentFacts(fen, 'w')).toMatchObject({ kingCastled: true, castlingRights: { kingside: false, queenside: false } });
    expect(developmentFacts(fen, 'b').queenMoved).toBe(true);
  });
});
