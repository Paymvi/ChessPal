// Deterministic descriptions of a single move and of opening development.
//
// These give the tutor something TRUE to say about quiet moves ("develops a
// knight", "castles", "opens the c1 bishop's diagonal", "attacks the pawn on
// e5") instead of leaving it to guess. Every field is computed from chess.js
// move generation — nothing here estimates whether a move is good; that is
// Stockfish's job.

import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { parseUci } from './chessRules.js';
import type { Color } from './score.js';

export interface MoveDescription {
  san: string;
  color: Color;
  piece: PieceSymbol;
  from: Square;
  to: Square;
  capture: PieceSymbol | null;
  check: boolean;
  mate: boolean;
  castle: 'kingside' | 'queenside' | null;
  promotion: PieceSymbol | null;
  /** A knight or bishop leaves its starting square for the first time. */
  developsMinorPiece: boolean;
  /** The moving piece (not a pawn or the king) is not on its starting square, i.e. it already moved. */
  movesPieceAgain: boolean;
  /** Pawn or piece lands on d4/e4/d5/e5. */
  occupiesCenter: boolean;
  /** Central squares (d4/e4/d5/e5) not occupied by own pieces that the moved piece attacks after the move. */
  centralSquaresAttacked: Square[];
  /** Own pieces (not the king) the moved piece protects after the move. */
  newlyDefends: { piece: PieceSymbol; square: Square }[];
  /** Own long-range pieces with more legal moves after this move than before (e.g. a pawn move opening a bishop's diagonal). */
  opensLinesFor: { piece: PieceSymbol; square: Square }[];
  /** Enemy pieces (not the king) the moved piece attacks after the move. */
  newlyAttacks: { piece: PieceSymbol; square: Square }[];
}

export interface DevelopmentFacts {
  /** Knights/bishops still on their starting squares. */
  undevelopedMinorPieces: { piece: PieceSymbol; square: Square }[];
  developedMinorPieces: number;
  queenMoved: boolean;
  /** King on g/c file of its back rank with castling rights gone — castled (or an equivalent king walk). */
  kingCastled: boolean;
  castlingRights: { kingside: boolean; queenside: boolean };
  /** Castling moves legal right now (only meaningful for the side to move). */
  castlingLegalNow: string[];
  /** Pawns of this colour standing on d4/e4/d5/e5. */
  centralPawns: Square[];
}

const CENTER: Square[] = ['d4', 'e4', 'd5', 'e5'];
const MINOR_HOME: Record<Color, Partial<Record<Square, PieceSymbol>>> = {
  w: { b1: 'n', g1: 'n', c1: 'b', f1: 'b' },
  b: { b8: 'n', g8: 'n', c8: 'b', f8: 'b' },
};
const PIECE_HOMES: Record<Color, Partial<Record<PieceSymbol, Square[]>>> = {
  w: { n: ['b1', 'g1'], b: ['c1', 'f1'], r: ['a1', 'h1'], q: ['d1'] },
  b: { n: ['b8', 'g8'], b: ['c8', 'f8'], r: ['a8', 'h8'], q: ['d8'] },
};

/** Same position with `color` to move (null if that would be illegal, e.g. the other side is in check). */
function withSideToMove(fen: string, color: Color): Chess | null {
  const parts = fen.split(' ');
  if (parts[1] !== color) {
    parts[1] = color;
    parts[3] = '-';
  }
  try {
    const chess = new Chess(parts.join(' '));
    const king = chess.findPiece({ type: 'k', color: color === 'w' ? 'b' : 'w' })[0];
    if (king && chess.isAttacked(king, color)) return null;
    return chess;
  } catch {
    return null;
  }
}

function mobility(fen: string, color: Color): Map<Square, number> {
  const out = new Map<Square, number>();
  const chess = withSideToMove(fen, color);
  if (!chess) return out;
  for (const m of chess.moves({ verbose: true })) {
    if (m.piece === 'b' || m.piece === 'r' || m.piece === 'q') out.set(m.from, (out.get(m.from) ?? 0) + 1);
  }
  return out;
}

/** Squares attacked by the piece standing on `square` (own-piece squares included: "defends"). */
function attacksFrom(chess: Chess, square: Square, color: Color, targets: Square[]): Square[] {
  return targets.filter((t) => t !== square && chess.attackers(t, color).includes(square));
}

export function describeMove(fen: string, uci: string): MoveDescription | null {
  const parts = parseUci(uci);
  if (!parts) return null;
  const chess = new Chess(fen);
  const color = chess.turn();
  const before = mobility(fen, color);
  let move;
  try {
    move = chess.move(parts);
  } catch {
    return null;
  }
  const after = chess.fen();
  const afterMobility = mobility(after, color);
  const homes = PIECE_HOMES[color][move.piece] ?? [];

  const enemyPieces: { piece: PieceSymbol; square: Square }[] = [];
  const ownPieces: { piece: PieceSymbol; square: Square }[] = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (!cell || cell.type === 'k') continue;
      (cell.color === color ? ownPieces : enemyPieces).push({ piece: cell.type, square: cell.square });
    }
  }
  const attacked = new Set(attacksFrom(chess, move.to, color, enemyPieces.map((p) => p.square)));
  const defended = new Set(attacksFrom(chess, move.to, color, ownPieces.map((p) => p.square)));
  const ownSquares = new Set(ownPieces.map((p) => p.square));

  const opensLinesFor: MoveDescription['opensLinesFor'] = [];
  for (const [square, n] of afterMobility) {
    if (square === move.to) continue;
    const piece = chess.get(square);
    if (piece && n > (before.get(square) ?? 0)) opensLinesFor.push({ piece: piece.type, square });
  }

  return {
    san: move.san,
    color,
    piece: move.piece,
    from: move.from,
    to: move.to,
    capture: move.captured ?? null,
    check: chess.inCheck(),
    mate: chess.isCheckmate(),
    castle: move.isKingsideCastle() ? 'kingside' : move.isQueensideCastle() ? 'queenside' : null,
    promotion: move.promotion ?? null,
    developsMinorPiece: MINOR_HOME[color][move.from] === move.piece,
    movesPieceAgain: move.piece !== 'p' && move.piece !== 'k' && homes.length > 0 && !homes.includes(move.from),
    occupiesCenter: CENTER.includes(move.to),
    centralSquaresAttacked: attacksFrom(chess, move.to, color, CENTER).filter((sq) => !ownSquares.has(sq)),
    newlyDefends: ownPieces.filter((p) => defended.has(p.square)),
    opensLinesFor: opensLinesFor.sort((a, b) => a.square.localeCompare(b.square)),
    newlyAttacks: enemyPieces.filter((p) => attacked.has(p.square)),
  };
}

export function developmentFacts(fen: string, color: Color): DevelopmentFacts {
  const chess = new Chess(fen);
  const undeveloped: DevelopmentFacts['undevelopedMinorPieces'] = [];
  for (const [square, piece] of Object.entries(MINOR_HOME[color]) as [Square, PieceSymbol][]) {
    const cell = chess.get(square);
    if (cell && cell.color === color && cell.type === piece) undeveloped.push({ piece, square });
  }
  const minors = chess.findPiece({ type: 'n', color }).length + chess.findPiece({ type: 'b', color }).length;
  const rights = chess.getCastlingRights(color);
  const king = chess.findPiece({ type: 'k', color })[0];
  const backRank = color === 'w' ? '1' : '8';
  const kingCastled = Boolean(king && king[1] === backRank && (king[0] === 'g' || king[0] === 'c') && !rights.k && !rights.q);
  const queen = chess.findPiece({ type: 'q', color });
  const castlingLegalNow =
    chess.turn() === color ? chess.moves({ verbose: true }).filter((m) => m.isKingsideCastle() || m.isQueensideCastle()).map((m) => m.san) : [];
  return {
    undevelopedMinorPieces: undeveloped,
    developedMinorPieces: Math.max(0, minors - undeveloped.length),
    queenMoved: queen.length > 0 && !queen.includes(color === 'w' ? 'd1' : 'd8'),
    kingCastled,
    castlingRights: { kingside: rights.k, queenside: rights.q },
    castlingLegalNow,
    centralPawns: CENTER.filter((sq) => {
      const cell = chess.get(sq);
      return cell?.type === 'p' && cell.color === color;
    }),
  };
}
