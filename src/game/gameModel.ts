// Immutable game state. The only stored chess data is the list of moves; the
// board, FEN, turn, legal moves and game outcome are always derived from it by
// replaying with chess.js, so there is exactly one source of chess truth.

import { Chess, type Move, type PieceSymbol, type Square } from 'chess.js';
import { getOutcome, moveToUci, parseUci, START_FEN, type GameOutcome } from '../shared/chessRules';
import type { Color } from '../shared/score';

export interface PlayedMove {
  uci: string;
  san: string;
  color: Color;
  from: Square;
  to: Square;
  piece: PieceSymbol;
  captured?: PieceSymbol;
  promotion?: PieceSymbol;
  fenBefore: string;
  fenAfter: string;
}

export interface GameState {
  /** Increments on every new game; async work started for an old game is ignored. */
  gameId: number;
  playerColor: Color;
  moves: PlayedMove[];
}

export interface GameSnapshot {
  fen: string;
  turn: Color;
  inCheck: boolean;
  outcome: GameOutcome | null;
  board: ReturnType<Chess['board']>;
  legalMoves: Move[];
  /** Unique key for this exact position in this game: "gameId:ply". */
  positionKey: string;
  ply: number;
}

export function positionKey(state: GameState): string {
  return `${state.gameId}:${state.moves.length}`;
}

export function initialGameState(playerColor: Color = 'w', gameId = 1): GameState {
  return { gameId, playerColor, moves: [] };
}

export function toPlayedMove(move: Move): PlayedMove {
  return {
    uci: moveToUci(move),
    san: move.san,
    color: move.color,
    from: move.from,
    to: move.to,
    piece: move.piece,
    captured: move.captured,
    promotion: move.promotion,
    fenBefore: move.before,
    fenAfter: move.after,
  };
}

/** Replays the game. Moves in state were validated when added, so this cannot fail. */
export function buildChess(state: GameState): Chess {
  const chess = new Chess(START_FEN);
  for (const m of state.moves) chess.move({ from: m.from, to: m.to, promotion: m.promotion });
  return chess;
}

export function snapshot(state: GameState): GameSnapshot {
  const chess = buildChess(state);
  const outcome = getOutcome(chess);
  return {
    fen: chess.fen(),
    turn: chess.turn(),
    inCheck: chess.inCheck(),
    outcome,
    board: chess.board(),
    legalMoves: outcome ? [] : chess.moves({ verbose: true }),
    positionKey: positionKey(state),
    ply: state.moves.length,
  };
}

export type GameAction =
  | { type: 'new-game'; playerColor: Color }
  /**
   * `expectedKey` ties a move to the position it was computed for. Engine moves
   * that arrive after the position changed (restart, etc.) are dropped here.
   */
  | { type: 'move'; uci: string; expectedKey: string };

export function gameReducer(state: GameState, action: GameAction): GameState {
  switch (action.type) {
    case 'new-game':
      return initialGameState(action.playerColor, state.gameId + 1);
    case 'move': {
      if (action.expectedKey !== positionKey(state)) return state;
      const parts = parseUci(action.uci);
      if (!parts) return state;
      const chess = buildChess(state);
      if (getOutcome(chess)) return state;
      let move: Move;
      try {
        move = chess.move(parts);
      } catch {
        return state; // illegal: reject without touching state
      }
      return { ...state, moves: [...state.moves, toPlayedMove(move)] };
    }
  }
}
