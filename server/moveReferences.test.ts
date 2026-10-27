import { describe, expect, it } from 'vitest';
import { extractMoveReferences, movesIn } from './moveReferences';

const kinds = (text: string) => extractMoveReferences(text).map((r) => `${r.kind}:${r.value}`);

describe('move reference extraction', () => {
  it('extracts explicit SAN moves, captures, checks, promotions and castling', () => {
    expect(movesIn('Play Nf3, then O-O; avoid Qxf7+ and exd5. Later e8=Q# wins, and 0-0-0 is possible.')).toEqual([
      'Nf3',
      'O-O',
      'Qxf7',
      'exd5',
      'e8=Q',
      'O-O-O',
    ]);
    expect(movesIn('Bxh7+! is the classic sacrifice; after 3...Nf6 4.Ng5 d5')).toEqual(['Bxh7', 'Nf6', 'Ng5', 'd5']);
  });

  it('treats bare squares in ordinary prose as squares, not moves', () => {
    for (const text of [
      'Keep pressure on f7.',
      'Control e5 and d4.',
      'The e-pawn is strong.',
      'Develop the knight and castle soon.',
      'Your pawn on e4 controls d5 and f5.',
      'Squares like d5 matter, as do e4 or f5.',
      'The f2-f4 idea is too slow.',
    ]) {
      expect(movesIn(text), text).toEqual([]);
    }
  });

  it('recognises bare pawn moves only in clear move contexts', () => {
    expect(movesIn('Play d4 to grab the centre.')).toEqual(['d4']);
    expect(movesIn('Stockfish prefers e5 here.')).toEqual(['e5']);
    expect(movesIn('Black answered with ...c5, and 3.d4 is natural.')).toEqual(['c5', 'd4']);
    expect(movesIn('The d4 push frees your bishop.')).toEqual(['d4']);
    expect(movesIn('Consider c3, preparing d4.')).toEqual(['c3', 'd4']);
  });

  it('distinguishes piece designators from moves', () => {
    expect(kinds('Your Bf1 and Ng1 are still undeveloped.')).toEqual(['designator:b@f1', 'designator:n@g1']);
    expect(kinds('The Nf3 knight defends h2.')).toEqual(['designator:n@f3']);
    expect(kinds('Nf3 develops a knight.')).toEqual(['move:Nf3']);
    expect(kinds('The Nf3 move develops a piece.')).toEqual(['move:Nf3']);
    // Slash lists and "jumps" are moves: "a6 reduces the Nb5/Na4 jumps" (final-run false positive).
    expect(kinds('a6 reduces the Nb5/Na4 jumps.')).toEqual(['move:Nb5', 'move:Na4']);
    // Captures, checks and annotations are always moves.
    expect(kinds('Your Bxf7+ was a blunder.')).toEqual(['move:Bxf7']);
  });

  it('extracts moves described in words', () => {
    expect(kinds('Move your bishop from c1 to g5.')).toEqual(['prose-move:b:c1:g5']);
    expect(kinds('Bring the knight to f3.')).toEqual(['prose-move:n:*:f3']);
    expect(kinds('Castle kingside soon; queenside castling is slower.')).toEqual(['castle:O-O', 'castle:O-O-O']);
    expect(kinds('Prepare to castle and bring another piece into the game.')).toEqual([]);
  });
});
