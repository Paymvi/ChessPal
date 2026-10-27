// Thin, well-tested layer over chess.js — the single authority for chess rules
// in ChessPal (legal moves, SAN, FEN, castling, en passant, promotion, draws).
// Used by both the browser and the tutor API so they can never disagree.

import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import type { Color } from './score.js';

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** Long-algebraic UCI move, e.g. "e2e4", "e7e8q". */
export const UCI_MOVE_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

export interface UciParts {
  from: Square;
  to: Square;
  promotion?: PieceSymbol;
}

export function parseUci(uci: string): UciParts | null {
  if (!UCI_MOVE_RE.test(uci)) return null;
  return {
    from: uci.slice(0, 2) as Square,
    to: uci.slice(2, 4) as Square,
    promotion: uci.length === 5 ? (uci[4] as PieceSymbol) : undefined,
  };
}

export function moveToUci(move: Pick<Move, 'from' | 'to' | 'promotion'>): string {
  return `${move.from}${move.to}${move.promotion ?? ''}`;
}

/**
 * Plays a UCI move on `chess` if (and only if) it is legal. Returns the
 * verbose move or null. Never throws.
 */
export function playUci(chess: Chess, uci: string): Move | null {
  const parts = parseUci(uci);
  if (!parts) return null;
  try {
    return chess.move(parts);
  } catch {
    return null;
  }
}

/** Replays UCI moves from the standard start (or `startFen`). Returns null if any move is illegal. */
export function replayUci(moves: readonly string[], startFen: string = START_FEN): Chess | null {
  const chess = new Chess(startFen);
  for (const uci of moves) {
    if (!playUci(chess, uci)) return null;
  }
  return chess;
}

/** SAN for a UCI move in `fen`, or null if illegal. Deterministic — no LLM involved. */
export function uciToSan(fen: string, uci: string): string | null {
  try {
    const chess = new Chess(fen);
    return playUci(chess, uci)?.san ?? null;
  } catch {
    return null;
  }
}

/**
 * Converts a UCI principal variation to SAN. Stops at the first illegal move and
 * reports it, so callers can reject engine output that does not match the position.
 */
export function pvToSan(fen: string, pv: readonly string[]): { san: string[]; legal: boolean } {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return { san: [], legal: false };
  }
  const san: string[] = [];
  for (const uci of pv) {
    const move = playUci(chess, uci);
    if (!move) return { san, legal: false };
    san.push(move.san);
  }
  return { san, legal: true };
}

export type GameOutcome =
  | { kind: 'checkmate'; winner: Color }
  | { kind: 'stalemate' }
  | { kind: 'threefold-repetition' }
  | { kind: 'fifty-move-rule' }
  | { kind: 'insufficient-material' };

/**
 * Game termination per FIDE rules as implemented by chess.js. Threefold
 * repetition and the fifty-move rule are treated as automatic draws (in
 * over-the-board play they must be claimed; for a casual app ending the game
 * is the expected behaviour).
 */
export function getOutcome(chess: Chess): GameOutcome | null {
  if (chess.isCheckmate()) return { kind: 'checkmate', winner: chess.turn() === 'w' ? 'b' : 'w' };
  if (chess.isStalemate()) return { kind: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { kind: 'insufficient-material' };
  if (chess.isThreefoldRepetition()) return { kind: 'threefold-repetition' };
  if (chess.isDrawByFiftyMoves()) return { kind: 'fifty-move-rule' };
  return null;
}

export function describeOutcome(outcome: GameOutcome): string {
  switch (outcome.kind) {
    case 'checkmate':
      return `Checkmate — ${outcome.winner === 'w' ? 'White' : 'Black'} wins`;
    case 'stalemate':
      return 'Draw by stalemate';
    case 'threefold-repetition':
      return 'Draw by threefold repetition';
    case 'fifty-move-rule':
      return 'Draw by the fifty-move rule';
    case 'insufficient-material':
      return 'Draw by insufficient material';
  }
}

export const PIECE_NAMES: Record<PieceSymbol, string> = {
  p: 'pawn',
  n: 'knight',
  b: 'bishop',
  r: 'rook',
  q: 'queen',
  k: 'king',
};

export const PIECE_VALUES: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

export function colorName(color: Color): 'White' | 'Black' {
  return color === 'w' ? 'White' : 'Black';
}

export function otherColor(color: Color): Color {
  return color === 'w' ? 'b' : 'w';
}
