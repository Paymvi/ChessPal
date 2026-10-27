import { describe, expect, it } from 'vitest';
import { gameReducer, initialGameState, positionKey, snapshot, type GameState } from './gameModel';

function apply(state: GameState, ...ucis: string[]): GameState {
  return ucis.reduce((s, uci) => gameReducer(s, { type: 'move', uci, expectedKey: positionKey(s) }), state);
}

describe('game reducer (single source of truth)', () => {
  it('starts from the standard position with White to move', () => {
    const snap = snapshot(initialGameState());
    expect(snap.fen).toBe('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(snap.turn).toBe('w');
    expect(snap.legalMoves).toHaveLength(20);
    expect(snap.positionKey).toBe('1:0');
  });

  it('applies legal moves immutably and records SAN', () => {
    const s0 = initialGameState();
    const s1 = apply(s0, 'e2e4');
    expect(s0.moves).toHaveLength(0); // previous state untouched
    expect(s1.moves[0]).toMatchObject({ san: 'e4', uci: 'e2e4', color: 'w', piece: 'p' });
    expect(snapshot(s1).turn).toBe('b');
  });

  it('rejects illegal moves and returns the same state object', () => {
    const s0 = initialGameState();
    expect(gameReducer(s0, { type: 'move', uci: 'e2e5', expectedKey: '1:0' })).toBe(s0);
    expect(gameReducer(s0, { type: 'move', uci: 'garbage', expectedKey: '1:0' })).toBe(s0);
  });

  it('drops a move computed for a different position (stale engine result)', () => {
    const s1 = apply(initialGameState(), 'e2e4');
    // A reply computed for ply 0 must not be applied at ply 1.
    expect(gameReducer(s1, { type: 'move', uci: 'e7e5', expectedKey: '1:0' })).toBe(s1);
    expect(gameReducer(s1, { type: 'move', uci: 'e7e5', expectedKey: '1:1' }).moves).toHaveLength(2);
  });

  it('drops a move from a previous game after restart', () => {
    const s1 = apply(initialGameState(), 'e2e4');
    const fresh = gameReducer(s1, { type: 'new-game', playerColor: 'w' });
    expect(fresh.gameId).toBe(2);
    expect(fresh.moves).toHaveLength(0);
    expect(gameReducer(fresh, { type: 'move', uci: 'e7e5', expectedKey: '1:1' })).toBe(fresh);
  });

  it('can start a game as Black', () => {
    const s = gameReducer(initialGameState(), { type: 'new-game', playerColor: 'b' });
    expect(s.playerColor).toBe('b');
    expect(snapshot(s).turn).toBe('w'); // engine moves first
  });

  it('records castling, en passant and promotion correctly', () => {
    const castle = apply(initialGameState(), 'e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4', 'g8f6', 'e1g1');
    expect(castle.moves.at(-1)?.san).toBe('O-O');
    expect(snapshot(castle).board[7][5]).toMatchObject({ type: 'r', color: 'w' }); // rook on f1

    const ep = apply(initialGameState(), 'e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6');
    expect(ep.moves.at(-1)?.san).toBe('exd6');
    expect(snapshot(ep).board[3][3]).toBeNull(); // d5 pawn removed

    const promo = apply(initialGameState(), 'a2a4', 'b7b5', 'a4b5', 'a7a6', 'b5a6', 'c8b7', 'a6b7', 'b8c6', 'b7a8q');
    expect(promo.moves.at(-1)?.san).toBe('bxa8=Q');
    expect(snapshot(promo).board[0][0]).toMatchObject({ type: 'q', color: 'w' });
  });

  it('ends the game and refuses further moves after checkmate', () => {
    const mated = apply(initialGameState(), 'f2f3', 'e7e5', 'g2g4', 'd8h4');
    const snap = snapshot(mated);
    expect(snap.outcome).toEqual({ kind: 'checkmate', winner: 'b' });
    expect(snap.legalMoves).toEqual([]);
    expect(gameReducer(mated, { type: 'move', uci: 'a2a3', expectedKey: positionKey(mated) })).toBe(mated);
  });

  it('detects threefold repetition from the full move history', () => {
    const s = apply(initialGameState(), 'g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8');
    expect(snapshot(s).outcome).toEqual({ kind: 'threefold-repetition' });
  });
});
