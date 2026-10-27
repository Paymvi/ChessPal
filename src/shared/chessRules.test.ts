import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import {
  START_FEN,
  describeOutcome,
  getOutcome,
  moveToUci,
  parseUci,
  playUci,
  pvToSan,
  replayUci,
  uciToSan,
} from './chessRules';

const play = (moves: string[]) => {
  const chess = replayUci(moves);
  if (!chess) throw new Error('illegal sequence in test');
  return chess;
};

describe('UCI parsing and conversion', () => {
  it('parses normal moves and promotions', () => {
    expect(parseUci('e2e4')).toEqual({ from: 'e2', to: 'e4', promotion: undefined });
    expect(parseUci('a7a8n')).toEqual({ from: 'a7', to: 'a8', promotion: 'n' });
  });

  it('rejects malformed UCI (including injection attempts)', () => {
    for (const bad of ['', 'e2', 'e2e9', 'i2i4', 'e7e8k', 'e2e4\ngo infinite', 'E2E4']) {
      expect(parseUci(bad)).toBeNull();
    }
  });

  it('round-trips verbose moves to UCI', () => {
    const chess = new Chess();
    const move = chess.move('Nf3');
    expect(moveToUci(move)).toBe('g1f3');
  });

  it('converts UCI to SAN deterministically (no LLM)', () => {
    expect(uciToSan(START_FEN, 'g1f3')).toBe('Nf3');
    expect(uciToSan(START_FEN, 'e2e4')).toBe('e4');
    expect(uciToSan(START_FEN, 'e2e5')).toBeNull();
  });

  it('disambiguates SAN when two pieces can reach a square', () => {
    // Knights on b1 and f3 can both go to d2 once the d-pawn and bishop are gone.
    const fen = 'rnbqkbnr/pppppppp/8/8/8/5N2/PPP1PPPP/RN2KB1R w KQkq - 0 1';
    expect(uciToSan(fen, 'b1d2')).toBe('Nbd2');
    expect(uciToSan(fen, 'f3d2')).toBe('Nfd2');
  });

  it('marks check and mate in SAN', () => {
    expect(uciToSan('r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4', 'h5f7')).toBe('Qxf7#');
    expect(uciToSan('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1', 'a1a8')).toBe('Ra8+');
  });

  it('converts principal variations and flags illegal lines', () => {
    expect(pvToSan(START_FEN, ['e2e4', 'e7e5', 'g1f3'])).toEqual({ san: ['e4', 'e5', 'Nf3'], legal: true });
    expect(pvToSan(START_FEN, ['e2e4', 'e2e4'])).toEqual({ san: ['e4'], legal: false });
    expect(pvToSan('not a fen', ['e2e4']).legal).toBe(false);
  });
});

describe('legal and illegal moves', () => {
  it('plays an ordinary legal move and switches turn', () => {
    const chess = new Chess();
    expect(playUci(chess, 'e2e4')?.san).toBe('e4');
    expect(chess.turn()).toBe('b');
  });

  it('rejects illegal moves without changing the position', () => {
    const chess = new Chess();
    const before = chess.fen();
    expect(playUci(chess, 'e2e5')).toBeNull(); // pawn can't move three
    expect(playUci(chess, 'e7e5')).toBeNull(); // not Black's turn
    expect(playUci(chess, 'g1g3')).toBeNull(); // knight geometry
    expect(chess.fen()).toBe(before);
  });

  it('rejects moves that leave the king in check (pins)', () => {
    // White bishop on b5 pins the d7 pawn to the black king on e8.
    const chess = new Chess('rnbqkbnr/pppp1ppp/8/1B2p3/4P3/8/PPPP1PPP/RNBQK1NR b KQkq - 1 2');
    expect(playUci(chess, 'd7d6')).toBeNull();
    expect(playUci(chess, 'c7c6')?.san).toBe('c6');
  });

  it('replays a game and returns null on the first illegal move', () => {
    expect(replayUci(['e2e4', 'e7e5'])?.fen()).toBe('rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2');
    expect(replayUci(['e2e4', 'e7e5', 'e4e5'])).toBeNull();
  });
});

describe('FEN', () => {
  it('generates correct castling rights, clocks and move numbers (old app wrote "- - 0 1")', () => {
    const chess = play(['g1f3', 'g8f6', 'f3g1', 'f6g8']);
    expect(chess.fen()).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 4 3');
  });

  it('preserves a FEN through load → fen', () => {
    const fens = [
      START_FEN,
      'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 6 8',
      '8/8/8/3k4/8/8/4K3/8 b - - 37 90',
      'rnbqkbnr/ppp1p1pp/8/3pPp2/8/8/PPPP1PPP/RNBQKBNR w KQkq f6 0 3',
    ];
    for (const fen of fens) expect(new Chess(fen).fen()).toBe(fen);
  });

  it('includes the en passant square only when the capture is legal', () => {
    // After 1.e4 no black pawn can capture en passant, so chess.js writes "-".
    expect(play(['e2e4']).fen().split(' ')[3]).toBe('-');
    expect(play(['e2e4', 'a7a6', 'e4e5', 'd7d5']).fen().split(' ')[3]).toBe('d6');
  });

  it('tracks the halfmove clock (reset by pawn moves and captures)', () => {
    expect(play(['g1f3']).fen().split(' ')[4]).toBe('1');
    expect(play(['g1f3', 'e7e5']).fen().split(' ')[4]).toBe('0');
    expect(play(['e2e4', 'd7d5', 'g1f3', 'b8c6', 'e4d5']).fen().split(' ')[4]).toBe('0');
  });
});

describe('castling', () => {
  const ready = 'r3k2r/pppq1ppp/2npbn2/2b1p3/2B1P3/2NPBN2/PPPQ1PPP/R3K2R w KQkq - 6 8';

  it('castles kingside: king to g1 AND rook to f1', () => {
    const chess = new Chess(ready);
    expect(playUci(chess, 'e1g1')?.san).toBe('O-O');
    expect(chess.get('g1')).toEqual({ type: 'k', color: 'w' });
    expect(chess.get('f1')).toEqual({ type: 'r', color: 'w' });
    expect(chess.get('h1')).toBeUndefined();
    expect(chess.fen().split(' ')[2]).toBe('kq');
  });

  it('castles queenside: king to c1 AND rook to d1', () => {
    const chess = new Chess(ready);
    expect(playUci(chess, 'e1c1')?.san).toBe('O-O-O');
    expect(chess.get('c1')).toEqual({ type: 'k', color: 'w' });
    expect(chess.get('d1')).toEqual({ type: 'r', color: 'w' });
  });

  it('loses castling rights after a king move', () => {
    const chess = new Chess(ready);
    playUci(chess, 'e1f1');
    playUci(chess, 'a7a6');
    playUci(chess, 'f1e1');
    playUci(chess, 'a6a5');
    expect(chess.fen().split(' ')[2]).toBe('kq');
    expect(playUci(chess, 'e1g1')).toBeNull();
  });

  it('loses only the relevant right after a rook move', () => {
    const chess = new Chess(ready);
    playUci(chess, 'h1g1');
    expect(chess.getCastlingRights('w')).toEqual({ k: false, q: true });
  });

  it('cannot castle out of, through, or into check', () => {
    // Black rook on f8 attacks f1: kingside castling would pass through check.
    expect(playUci(new Chess('5r1k/8/8/8/8/8/8/4K2R w K - 0 1'), 'e1g1')).toBeNull();
    // King in check from e8 rook.
    expect(playUci(new Chess('4r2k/8/8/8/8/8/8/4K2R w K - 0 1'), 'e1g1')).toBeNull();
    // Unattacked path is fine.
    expect(playUci(new Chess('7k/8/8/8/8/8/8/4K2R w K - 0 1'), 'e1g1')?.san).toBe('O-O');
  });
});

describe('en passant', () => {
  it('captures en passant and removes the captured pawn', () => {
    const chess = play(['e2e4', 'a7a6', 'e4e5', 'd7d5']);
    const move = playUci(chess, 'e5d6');
    expect(move?.san).toBe('exd6');
    expect(move?.isEnPassant()).toBe(true);
    expect(chess.get('d5')).toBeUndefined();
    expect(chess.get('d6')).toEqual({ type: 'p', color: 'w' });
  });

  it('expires if not taken immediately', () => {
    const chess = play(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'g1f3', 'a6a5']);
    expect(playUci(chess, 'e5d6')).toBeNull();
  });
});

describe('promotion', () => {
  const fen = '8/P6k/8/8/8/8/8/4K3 w - - 0 1';

  it('promotes to a queen', () => {
    const chess = new Chess(fen);
    expect(playUci(chess, 'a7a8q')?.san).toBe('a8=Q');
    expect(chess.get('a8')).toEqual({ type: 'q', color: 'w' });
  });

  it('supports underpromotion', () => {
    for (const [p, san] of [['r', 'a8=R'], ['b', 'a8=B'], ['n', 'a8=N']] as const) {
      const chess = new Chess(fen);
      expect(playUci(chess, `a7a8${p}`)?.san).toBe(san);
      expect(chess.get('a8')?.type).toBe(p);
    }
  });

  it('rejects a pawn reaching the last rank without a promotion piece', () => {
    const chess = new Chess(fen);
    expect(playUci(chess, 'a7a8')).toBeNull();
    expect(chess.fen()).toBe(fen);
  });
});

describe('game termination', () => {
  it('detects check without mate', () => {
    const chess = new Chess('4k3/8/8/8/8/8/8/R3K3 w Q - 0 1');
    playUci(chess, 'a1a8');
    expect(chess.inCheck()).toBe(true);
    expect(getOutcome(chess)).toBeNull();
  });

  it("detects checkmate (fool's mate) and the winner", () => {
    const chess = play(['f2f3', 'e7e5', 'g2g4', 'd8h4']);
    expect(getOutcome(chess)).toEqual({ kind: 'checkmate', winner: 'b' });
    expect(describeOutcome(getOutcome(chess)!)).toBe('Checkmate — Black wins');
  });

  it('detects stalemate', () => {
    const chess = new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1');
    expect(getOutcome(chess)).toEqual({ kind: 'stalemate' });
  });

  it('detects insufficient material', () => {
    expect(getOutcome(new Chess('8/8/8/4k3/8/8/4K3/8 w - - 0 1'))).toEqual({ kind: 'insufficient-material' });
    expect(getOutcome(new Chess('8/8/8/4k3/8/8/4KB2/8 w - - 0 1'))).toEqual({ kind: 'insufficient-material' });
    expect(getOutcome(new Chess('8/8/8/4k3/8/8/4KR2/8 w - - 0 1'))).toBeNull();
  });

  it('detects threefold repetition', () => {
    const chess = play(['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']);
    expect(getOutcome(chess)).toEqual({ kind: 'threefold-repetition' });
  });

  it('detects the fifty-move rule', () => {
    const chess = new Chess('8/8/8/4k3/8/8/4K3/4R3 w - - 99 80');
    playUci(chess, 'e1d1');
    expect(getOutcome(chess)).toEqual({ kind: 'fifty-move-rule' });
  });
});
