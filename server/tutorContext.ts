// Turns a validated tutor request into engine-verified facts.
//
// The browser sends the game's move list and Stockfish output. Nothing is
// taken on trust: the game is replayed with chess.js, every engine line must be
// legal in the position it claims to describe, and all SAN / material /
// threat / classification facts are recomputed here by deterministic code.

import { Chess, type Move } from 'chess.js';
import { classifyMove } from '../src/shared/classification.js';
import { getOutcome, moveToUci, PIECE_VALUES, pvToSan, replayUci } from '../src/shared/chessRules.js';
import { computePositionFacts, nullMoveFen, pieceSquareKeys, type LoosePiece, type PositionFacts } from '../src/shared/positionFacts.js';
import { describeScore, negateScore, type EngineScore } from '../src/shared/score.js';
import type { EngineLine, TutorFacts, TutorRequest } from '../src/shared/tutorProtocol.js';

export type TutorInputErrorCode = 'illegal-history' | 'game-over' | 'not-players-turn' | 'analysis-mismatch';

export class TutorInputError extends Error {
  readonly code: TutorInputErrorCode;
  constructor(code: TutorInputErrorCode, message: string) {
    super(message);
    this.name = 'TutorInputError';
    this.code = code;
  }
}

export interface CandidateLine {
  uci: string;
  san: string;
  score: EngineScore;
  lineSan: string[];
}

export interface TutorContext {
  request: TutorRequest;
  fen: string;
  facts: TutorFacts;
  position: PositionFacts;
  candidates: CandidateLine[];
  /** The player's previous move and the position it was played from. */
  previous: {
    move: Move;
    fenBefore: string;
    bestLineSan: string[];
    alternatives: CandidateLine[];
  } | null;
  recentHistorySan: string[];
  /** Normalised SAN the language model may mention anywhere. */
  allowedSan: Set<string>;
  /** Normalised SAN allowed inside the best-move explanation. */
  bestMoveFieldSan: Set<string>;
  /** "n@f3"-style keys for pieces that exist in any position the tutor may discuss. */
  pieceSquares: Set<string>;
  /** "w:n@f3"-style keys (colour-aware) for the same positions. */
  coloredPieceSquares: Set<string>;
  /** Normalised SAN of the player's legal moves right now. */
  playerLegalSan: Set<string>;
  /**
   * "n:g1:f3" and "n:*:f3" keys for every move that is legal in a discussed
   * position (now, before the player's last move, along the engine lines, or
   * for the opponent if it were their turn). Used to check moves described in words.
   */
  proseMoves: Set<string>;
  /** Mate distances (absolute) present anywhere in the verified data. */
  mateDistances: Set<number>;
  hasMateEvidence: boolean;
  /** Undefended enemy pieces the engine's best move captures (the only thing called "hanging"). */
  hangingPieces: LoosePiece[];
  /** The player's own pieces that are attacked and undefended / attacked by a cheaper piece (static count). */
  piecesUnderAttack: LoosePiece[];
  /** Normalised SAN of verified moves that give check (in some discussed position). */
  checkingSan: Set<string>;
  /** Normalised SAN of verified moves that deliver mate. */
  matingSan: Set<string>;
  /** Material (pawn units) the player nets along the engine's best line, recaptures included. */
  bestLineMaterialGain: number;
}

/** Normalises SAN for comparison: drops check/mate marks and annotations, unifies castling. */
export function normalizeSan(san: string): string {
  return san
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .replace(/[+#!?]+$/g, '')
    .trim();
}

function materialBalance(chess: Chess, color: 'w' | 'b'): number {
  let sum = 0;
  for (const row of chess.board()) for (const cell of row) if (cell) sum += (cell.color === color ? 1 : -1) * PIECE_VALUES[cell.type];
  return sum;
}

/**
 * Material (pawn units) `color` nets along the engine line `pv`, never measured
 * mid-exchange. Two quiet points are measured (a quiet ply is not a capture or
 * promotion and is not followed by one):
 *   - near-term: the first quiet point from ply 4 on — what the move itself wins
 *     ("Nxe5 wins a pawn" is false in the Petrov: 3...d6 4.Nf3 Nxe4);
 *   - settled:   the last quiet point within 16 plies — what the line wins
 *     ("…and you finish by winning material with Nxh8").
 * The larger of the two is returned: a claim is supported if either holds.
 */
export const MATERIAL_HORIZON_PLIES = 16;

export function materialGainAlongLine(fen: string, pv: readonly string[], color: 'w' | 'b'): number {
  const chess = new Chess(fen);
  const start = materialBalance(chess, color);
  const moves: Move[] = [];
  const balances: number[] = [];
  for (const uci of pv.slice(0, MATERIAL_HORIZON_PLIES + 1)) {
    try {
      moves.push(chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }));
    } catch {
      break;
    }
    balances.push(materialBalance(chess, color));
  }
  if (moves.length === 0) return 0;
  const noisy = (m: Move | undefined) => Boolean(m && (m.captured || m.promotion));
  const quiet = (i: number) => !noisy(moves[i]) && !noisy(moves[i + 1]);
  const last = Math.min(moves.length, MATERIAL_HORIZON_PLIES) - 1;
  let near: number | null = null;
  for (let i = Math.min(3, last); i <= last && near === null; i++) if (quiet(i)) near = balances[i] - start;
  let settled: number | null = null;
  for (let i = last; i >= 1 && settled === null; i--) if (quiet(i)) settled = balances[i] - start;
  const fallback = balances[last] - start;
  return Math.max(near ?? fallback, settled ?? fallback);
}

/** "Ncb5" → "Nb5", "R1e2" → "Re2" (pawn captures and castling unchanged). */
export function stripDisambiguation(san: string): string {
  return san.replace(/^([KQRBN])[a-h]?[1-8]?(x?[a-h][1-8])/, '$1$2');
}

function sortedLines(lines: EngineLine[]): EngineLine[] {
  const byIndex = new Map<number, EngineLine>();
  for (const line of lines) if (!byIndex.has(line.multipv)) byIndex.set(line.multipv, line);
  return [...byIndex.values()].sort((a, b) => a.multipv - b.multipv);
}

function toCandidates(fen: string, lines: EngineLine[]): CandidateLine[] {
  return sortedLines(lines).map((line) => {
    const { san, legal } = pvToSan(fen, line.pv);
    if (!legal || san.length === 0) {
      throw new TutorInputError('analysis-mismatch', 'Engine analysis does not match the position');
    }
    return { uci: line.pv[0], san: san[0], score: line.score, lineSan: san };
  });
}

/** FENs of the positions reached along a line (excluding the start). */
function positionsAlongLine(fen: string, pv: string[], plies: number): string[] {
  const chess = new Chess(fen);
  const out: string[] = [];
  for (const uci of pv.slice(0, plies)) {
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      break;
    }
    out.push(chess.fen());
  }
  return out;
}

function coloredKeys(fen: string): string[] {
  const out: string[] = [];
  for (const row of new Chess(fen).board()) for (const cell of row) if (cell) out.push(`${cell.color}:${cell.type}@${cell.square}`);
  return out;
}

function addProseMoves(keys: Set<string>, fen: string): void {
  let chess: Chess;
  try {
    chess = new Chess(fen);
  } catch {
    return;
  }
  for (const m of chess.moves({ verbose: true })) {
    keys.add(`${m.piece}:${m.from}:${m.to}`);
    keys.add(`${m.piece}:*:${m.to}`);
  }
}

export function buildTutorContext(request: TutorRequest): TutorContext {
  const chess = replayUci(request.moves);
  if (!chess) throw new TutorInputError('illegal-history', 'The move history contains an illegal move');
  if (getOutcome(chess)) throw new TutorInputError('game-over', 'The game is already over');
  if (chess.turn() !== request.playerColor) {
    throw new TutorInputError('not-players-turn', 'Hints are only available on your turn');
  }

  const fen = chess.fen();
  const history = chess.history({ verbose: true });
  const candidates = toCandidates(fen, request.analysis.lines);
  const best = candidates[0];
  const position = computePositionFacts(fen);

  // --- Grade the player's previous move (if any) -------------------------
  let previous: TutorContext['previous'] = null;
  let lastMoveFacts: TutorFacts['lastMove'] = null;
  let playerMoveIndex = -1;
  for (let i = history.length - 1; i >= 0; i--) {
    if (history[i].color === request.playerColor) {
      playerMoveIndex = i;
      break;
    }
  }
  if (playerMoveIndex >= 0 && request.lastMove) {
    const move = history[playerMoveIndex];
    const fenBefore = move.before;
    const alternatives = toCandidates(fenBefore, request.lastMove.before.lines);
    const playedUci = moveToUci(move);
    const legalBefore = new Chess(fenBefore).moves().length;
    const matched = alternatives.find((c) => c.uci === playedUci);
    const matchesBest = alternatives[0].uci === playedUci;
    // Prefer the score from the same search when the move was one of the
    // engine's candidates; otherwise use the dedicated post-move analysis
    // (reported from the opponent's perspective, so negate it).
    const after = matched ? matched.score : negateScore(request.lastMove.after.score);
    const result = classifyMove({ bestBefore: alternatives[0].score, after, matchesBest, legalMoveCount: legalBefore });
    lastMoveFacts = {
      san: move.san,
      classification: result.classification,
      centipawnLoss: Math.round(result.centipawnLoss),
      winPercentLoss: Math.round(result.winPercentLoss * 10) / 10,
      bestAlternative: matchesBest ? null : alternatives[0].san,
      missedMate: result.missedMate,
      allowedMate: result.allowedMate,
    };
    previous = { move, fenBefore, bestLineSan: alternatives[0].lineSan, alternatives };
  }

  const lastPly = history[history.length - 1];
  const opponentLastMove = lastPly && lastPly.color !== request.playerColor ? lastPly.san : null;
  const recentHistorySan = history.slice(-8).map((m) => m.san);

  const threats = position.opponentThreats.map((t) => t.description);
  if (position.inCheck) threats.unshift('You are in check and must respond to it');

  const facts: TutorFacts = {
    fen,
    ply: history.length,
    sideToMove: chess.turn(),
    depth: request.analysis.depth,
    evaluation: best.score,
    evaluationText: describeScore(best.score),
    bestMove: { uci: best.uci, san: best.san },
    candidates: candidates.map((c) => ({ move: { uci: c.uci, san: c.san }, score: c.score, line: c.lineSan.slice(0, 8) })),
    lastMove: lastMoveFacts,
    opponentLastMove,
    threats,
    inCheck: position.inCheck,
    materialBalance: request.playerColor === 'w' ? position.material.balance : -position.material.balance,
  };

  // --- What the language model is allowed to reference --------------------
  const allowedSan = new Set<string>();
  const add = (san: string) => allowedSan.add(normalizeSan(san));
  chess.moves().forEach(add);
  candidates.forEach((c) => c.lineSan.forEach(add));
  recentHistorySan.forEach(add);
  position.opponentThreats.forEach((t) => add(t.san));
  if (previous) {
    new Chess(previous.fenBefore).moves().forEach(add);
    previous.alternatives.forEach((c) => c.lineSan.forEach(add));
  }

  // The opponent's ideas: moves that would be legal for them right now if it
  // were their turn ("a6 stops Nb5", "h3 prevents ...Bg4"). Legal is all this
  // establishes — threat claims are checked separately.
  const opponentView = nullMoveFen(fen);
  const opponentIdeas = opponentView ? new Chess(opponentView).moves().map(normalizeSan) : [];
  opponentIdeas.forEach(add);
  // What the opponent could actually reply to the player's last move ("b3 stops ...Nc4").
  if (previous) new Chess(previous.move.after).moves().forEach(add);
  // Which verified moves give check / mate (SAN marks are recomputed by chess.js, never trusted from prose).
  const checkingSan = new Set<string>();
  const matingSan = new Set<string>();
  const markSources = [
    ...chess.moves(),
    ...candidates.flatMap((c) => c.lineSan),
    ...history.map((m) => m.san),
    ...(opponentView ? new Chess(opponentView).moves() : []),
    ...(previous ? [...new Chess(previous.fenBefore).moves(), ...previous.alternatives.flatMap((c) => c.lineSan), ...new Chess(previous.move.after).moves()] : []),
  ];
  for (const san of markSources) {
    if (/[+#]$/.test(san)) checkingSan.add(normalizeSan(san));
    if (san.endsWith('#')) matingSan.add(normalizeSan(san));
  }
  // Prose often omits SAN disambiguation ("Nb5" when two knights can go there).
  for (const san of [...allowedSan]) allowedSan.add(stripDisambiguation(san));
  // Castling is a plan while the right to castle remains, even if it is not legal this move.
  const castlingPlans: string[] = [];
  for (const color of ['w', 'b'] as const) {
    if (position.castlingRights[color].kingside) castlingPlans.push('O-O');
    if (position.castlingRights[color].queenside) castlingPlans.push('O-O-O');
  }
  castlingPlans.forEach(add);

  const bestMoveFieldSan = new Set<string>();
  best.lineSan.forEach((s) => bestMoveFieldSan.add(normalizeSan(s)));
  candidates.forEach((c) => bestMoveFieldSan.add(normalizeSan(c.san)));
  position.opponentThreats.forEach((t) => bestMoveFieldSan.add(normalizeSan(t.san)));
  recentHistorySan.forEach((s) => bestMoveFieldSan.add(normalizeSan(s)));
  // Explaining what a move prevents means naming the opponent's idea. The
  // player's OWN future moves must still come from the engine line.
  opponentIdeas.forEach((s) => bestMoveFieldSan.add(s));
  const playerRights = position.castlingRights[request.playerColor];
  if (playerRights.kingside) bestMoveFieldSan.add('O-O');
  if (playerRights.queenside) bestMoveFieldSan.add('O-O-O');
  for (const san of [...bestMoveFieldSan]) bestMoveFieldSan.add(stripDisambiguation(san));

  // Material the player actually nets along the engine's best line (after the
  // opponent's reply, so a recapture is counted).
  const bestLineMaterialGain = materialGainAlongLine(fen, request.analysis.lines.find((l) => l.pv[0] === best.uci)?.pv ?? [best.uci], request.playerColor);

  // "Hanging" means the material can actually be won: an undefended enemy
  // piece that the engine's best move captures and that the line does not win
  // back. A piece that is merely attacked is "under attack", not hanging.
  const bestCapture = position.captures.find((c) => c.san === best.san);
  const hangingPieces = position.loosePieces.filter(
    (p) => p.color !== request.playerColor && p.defenders === 0 && bestCapture?.square === p.square && bestLineMaterialGain >= PIECE_VALUES[p.piece],
  );
  const piecesUnderAttack = position.loosePieces.filter((p) => p.color === request.playerColor);

  // Every position the tutor may legitimately talk about.
  const discussed = new Set<string>([fen]);
  for (const c of candidates) {
    for (const f of positionsAlongLine(fen, request.analysis.lines.find((l) => l.pv[0] === c.uci)?.pv ?? [], 4)) discussed.add(f);
  }
  if (previous) {
    discussed.add(previous.fenBefore);
    for (const f of positionsAlongLine(previous.fenBefore, request.lastMove!.before.lines[0]?.pv ?? [], 3)) discussed.add(f);
  }
  for (const m of history.slice(-4)) discussed.add(m.before);

  const pieceSquares = new Set<string>();
  const coloredPieceSquares = new Set<string>();
  const proseMoves = new Set<string>();
  for (const f of discussed) {
    for (const key of pieceSquareKeys(f)) pieceSquares.add(key);
    for (const key of coloredKeys(f)) coloredPieceSquares.add(key);
    addProseMoves(proseMoves, f);
  }
  if (opponentView) addProseMoves(proseMoves, opponentView);
  for (const m of history) {
    proseMoves.add(`${m.piece}:${m.from}:${m.to}`);
    proseMoves.add(`${m.piece}:*:${m.to}`);
  }
  const playerLegalSan = new Set(chess.moves().map(normalizeSan));

  const mateDistances = new Set<number>();
  const scores = [...candidates.map((c) => c.score), ...(previous?.alternatives.map((c) => c.score) ?? [])];
  if (request.lastMove) scores.push(request.lastMove.after.score);
  for (const s of scores) if (s.kind === 'mate' && s.value !== 0) mateDistances.add(Math.abs(s.value));
  const hasMateEvidence =
    mateDistances.size > 0 ||
    position.mateInOne.length > 0 ||
    position.opponentThreats.some((t) => t.kind === 'mate-in-one') ||
    candidates.some((c) => c.lineSan.some((s) => s.endsWith('#')));

  return {
    request,
    fen,
    facts,
    position,
    candidates,
    previous,
    recentHistorySan,
    allowedSan,
    bestMoveFieldSan,
    pieceSquares,
    coloredPieceSquares,
    playerLegalSan,
    proseMoves,
    mateDistances,
    hasMateEvidence,
    hangingPieces,
    piecesUnderAttack,
    checkingSan,
    matingSan,
    bestLineMaterialGain,
  };
}
