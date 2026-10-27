// Deterministic, rules-based facts about a position. These are things chess
// software can establish with certainty (material, legal checks/captures,
// mate-in-one, pawn structure, what the opponent would threaten if it were
// their move). They complement — never replace — Stockfish's evaluation.
//
// Deliberately NOT included: fuzzy tactical labels ("pin", "fork", "weak
// square") that cannot be detected reliably without calculation. Where a
// static heuristic is used (attacked/defended counts) the field name says so.

import { Chess, type PieceSymbol, type Square } from 'chess.js';
import { PIECE_NAMES, PIECE_VALUES, colorName, otherColor } from './chessRules.js';
import type { Color } from './score.js';

export interface PieceOnSquare {
  piece: PieceSymbol;
  color: Color;
  square: Square;
}

export interface LoosePiece extends PieceOnSquare {
  attackers: number;
  defenders: number;
  /** True if the cheapest attacker is worth less than this piece. */
  attackedByCheaperPiece: boolean;
}

export interface ThreatFact {
  kind: 'mate-in-one' | 'wins-material';
  /** SAN the opponent could play if it were their move. */
  san: string;
  description: string;
}

export interface PawnStructure {
  doubledFiles: string[];
  isolated: Square[];
  passed: Square[];
}

export interface KingSafety {
  square: Square;
  /** Own pawns on the three squares directly in front of the king. */
  pawnShield: number;
  /** Heuristic: king on g/h or b/c file on its back rank. */
  castledPosition: boolean;
  canStillCastle: boolean;
}

export interface PositionFacts {
  fen: string;
  sideToMove: Color;
  fullmoveNumber: number;
  halfmoveClock: number;
  phase: 'opening' | 'middlegame' | 'endgame';
  inCheck: boolean;
  legalMoveCount: number;
  material: { white: number; black: number; /** white minus black, in pawns */ balance: number };
  /** Pieces attacked by the enemy and either undefended or attacked by a cheaper piece (static count, not a calculation). */
  loosePieces: LoosePiece[];
  /** SAN of every legal checking move for the side to move. */
  checks: string[];
  /** SAN of every legal mate-in-one for the side to move. */
  mateInOne: string[];
  /** SAN of legal captures for the side to move. */
  captures: { san: string; captured: PieceSymbol; square: Square }[];
  /** What the opponent could do if the side to move passed (empty when in check). */
  opponentThreats: ThreatFact[];
  castlingMoves: string[];
  enPassantMoves: string[];
  promotionMoves: string[];
  castlingRights: Record<Color, { kingside: boolean; queenside: boolean }>;
  pawns: Record<Color, PawnStructure>;
  kings: Record<Color, KingSafety>;
}

const FILES = 'abcdefgh';

function allPieces(chess: Chess): PieceOnSquare[] {
  const out: PieceOnSquare[] = [];
  for (const row of chess.board()) {
    for (const cell of row) {
      if (cell) out.push({ piece: cell.type, color: cell.color, square: cell.square });
    }
  }
  return out;
}

function materialOf(pieces: PieceOnSquare[], color: Color): number {
  return pieces.filter((p) => p.color === color).reduce((sum, p) => sum + PIECE_VALUES[p.piece], 0);
}

function findLoosePieces(chess: Chess, pieces: PieceOnSquare[]): LoosePiece[] {
  const loose: LoosePiece[] = [];
  for (const p of pieces) {
    if (p.piece === 'k') continue;
    const enemy = otherColor(p.color);
    const attackers = chess.attackers(p.square, enemy);
    if (attackers.length === 0) continue;
    const defenders = chess.attackers(p.square, p.color);
    const cheapest = Math.min(
      ...attackers.map((sq) => {
        const a = chess.get(sq);
        return a ? (a.type === 'k' ? 100 : PIECE_VALUES[a.type]) : 100;
      }),
    );
    const attackedByCheaperPiece = cheapest < PIECE_VALUES[p.piece];
    if (defenders.length === 0 || attackedByCheaperPiece) {
      loose.push({ ...p, attackers: attackers.length, defenders: defenders.length, attackedByCheaperPiece });
    }
  }
  return loose;
}

function pawnStructure(pieces: PieceOnSquare[], color: Color): PawnStructure {
  const own = pieces.filter((p) => p.piece === 'p' && p.color === color);
  const theirs = pieces.filter((p) => p.piece === 'p' && p.color !== color);
  const fileOf = (sq: Square) => FILES.indexOf(sq[0]);
  const rankOf = (sq: Square) => Number(sq[1]);

  const byFile = new Map<number, number>();
  for (const p of own) byFile.set(fileOf(p.square), (byFile.get(fileOf(p.square)) ?? 0) + 1);

  const doubledFiles = [...byFile.entries()].filter(([, n]) => n > 1).map(([f]) => FILES[f]).sort();
  const isolated = own
    .filter((p) => !byFile.has(fileOf(p.square) - 1) && !byFile.has(fileOf(p.square) + 1))
    .map((p) => p.square);
  const passed = own
    .filter((p) => {
      const f = fileOf(p.square);
      const r = rankOf(p.square);
      return !theirs.some((t) => {
        const tf = fileOf(t.square);
        const tr = rankOf(t.square);
        const ahead = color === 'w' ? tr > r : tr < r;
        return Math.abs(tf - f) <= 1 && ahead;
      });
    })
    .map((p) => p.square);

  return { doubledFiles, isolated: isolated.sort(), passed: passed.sort() };
}

function kingSafety(chess: Chess, pieces: PieceOnSquare[], color: Color): KingSafety {
  const king = pieces.find((p) => p.piece === 'k' && p.color === color);
  const square = (king?.square ?? (color === 'w' ? 'e1' : 'e8')) as Square;
  const file = FILES.indexOf(square[0]);
  const rank = Number(square[1]);
  const forward = color === 'w' ? 1 : -1;
  let pawnShield = 0;
  for (const df of [-1, 0, 1]) {
    const f = file + df;
    const r = rank + forward;
    if (f < 0 || f > 7 || r < 1 || r > 8) continue;
    const sq = `${FILES[f]}${r}` as Square;
    const piece = chess.get(sq);
    if (piece && piece.type === 'p' && piece.color === color) pawnShield++;
  }
  const backRank = color === 'w' ? 1 : 8;
  const castledPosition = rank === backRank && ['b', 'c', 'g', 'h'].includes(square[0]);
  const rights = chess.getCastlingRights(color);
  return { square, pawnShield, castledPosition, canStillCastle: Boolean(rights.k || rights.q) };
}

/** FEN of the same position with the other side to move (a "null move"), or null if illegal. */
export function nullMoveFen(fen: string): string | null {
  const parts = fen.split(' ');
  if (parts.length < 6) return null;
  parts[1] = parts[1] === 'w' ? 'b' : 'w';
  parts[3] = '-';
  const flipped = parts.join(' ');
  try {
    const chess = new Chess(flipped);
    // The side that just "passed" must not be in check after the flip.
    const passer = otherColor(chess.turn());
    const king = allPieces(chess).find((p) => p.piece === 'k' && p.color === passer);
    if (!king || chess.isAttacked(king.square, chess.turn())) return null;
    return flipped;
  } catch {
    return null;
  }
}

function opponentThreats(fen: string, ourLoose: LoosePiece[]): ThreatFact[] {
  const flipped = nullMoveFen(fen);
  if (!flipped) return [];
  const chess = new Chess(flipped);
  const opponent = chess.turn();
  const threats: ThreatFact[] = [];
  const looseSquares = new Map(ourLoose.map((p) => [p.square, p]));
  for (const move of chess.moves({ verbose: true })) {
    if (move.san.endsWith('#')) {
      threats.push({ kind: 'mate-in-one', san: move.san, description: `${colorName(opponent)} threatens checkmate with ${move.san}` });
    } else if (move.captured && looseSquares.has(move.to)) {
      const target = looseSquares.get(move.to)!;
      threats.push({
        kind: 'wins-material',
        san: move.san,
        description: `${colorName(opponent)} threatens ${move.san}, attacking the ${PIECE_NAMES[target.piece]} on ${target.square} which is ${
          target.defenders === 0 ? 'undefended' : 'attacked by a cheaper piece'
        }`,
      });
    }
  }
  // Mates first, then material; cap the list so prompts stay focused.
  return threats.sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'mate-in-one' ? -1 : 1)).slice(0, 6);
}

function phaseOf(pieces: PieceOnSquare[], fullmove: number): PositionFacts['phase'] {
  const nonPawn = pieces.filter((p) => p.piece !== 'p' && p.piece !== 'k').reduce((s, p) => s + PIECE_VALUES[p.piece], 0);
  if (nonPawn <= 26) return 'endgame';
  if (fullmove <= 10) return 'opening';
  return 'middlegame';
}

export function computePositionFacts(fen: string): PositionFacts {
  const chess = new Chess(fen);
  const pieces = allPieces(chess);
  const side = chess.turn();
  const moves = chess.moves({ verbose: true });
  const [, , , , half, full] = fen.split(' ');
  const loose = findLoosePieces(chess, pieces);

  const white = materialOf(pieces, 'w');
  const black = materialOf(pieces, 'b');

  return {
    fen,
    sideToMove: side,
    fullmoveNumber: Number(full) || 1,
    halfmoveClock: Number(half) || 0,
    phase: phaseOf(pieces, Number(full) || 1),
    inCheck: chess.inCheck(),
    legalMoveCount: moves.length,
    material: { white, black, balance: white - black },
    loosePieces: loose,
    checks: moves.filter((m) => /[+#]$/.test(m.san)).map((m) => m.san),
    mateInOne: moves.filter((m) => m.san.endsWith('#')).map((m) => m.san),
    captures: moves
      .filter((m) => m.captured)
      .map((m) => ({ san: m.san, captured: m.captured as PieceSymbol, square: m.to })),
    opponentThreats: chess.inCheck() ? [] : opponentThreats(fen, loose.filter((p) => p.color === side)),
    castlingMoves: moves.filter((m) => m.isKingsideCastle() || m.isQueensideCastle()).map((m) => m.san),
    enPassantMoves: moves.filter((m) => m.isEnPassant()).map((m) => m.san),
    promotionMoves: moves.filter((m) => m.isPromotion()).map((m) => m.san),
    castlingRights: {
      w: { kingside: chess.getCastlingRights('w').k, queenside: chess.getCastlingRights('w').q },
      b: { kingside: chess.getCastlingRights('b').k, queenside: chess.getCastlingRights('b').q },
    },
    pawns: { w: pawnStructure(pieces, 'w'), b: pawnStructure(pieces, 'b') },
    kings: { w: kingSafety(chess, pieces, 'w'), b: kingSafety(chess, pieces, 'b') },
  };
}

/** Set of "piece@square" keys for every piece in the position (used to verify LLM claims). */
export function pieceSquareKeys(fen: string): Set<string> {
  const chess = new Chess(fen);
  return new Set(allPieces(chess).map((p) => `${p.piece}@${p.square}`));
}
