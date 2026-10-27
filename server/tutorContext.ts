// Turns a validated tutor request into engine-verified facts.
//
// The browser sends the game's move list and Stockfish output. Nothing is
// taken on trust: the game is replayed with chess.js, every engine line must be
// legal in the position it claims to describe, and all SAN / material /
// threat / classification facts are recomputed here by deterministic code.

import { Chess, type Move } from 'chess.js';
import { classifyMove } from '../src/shared/classification.js';
import { getOutcome, moveToUci, pvToSan, replayUci } from '../src/shared/chessRules.js';
import { computePositionFacts, pieceSquareKeys, type PositionFacts } from '../src/shared/positionFacts.js';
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
  /** Mate distances (absolute) present anywhere in the verified data. */
  mateDistances: Set<number>;
  hasMateEvidence: boolean;
}

/** Normalises SAN for comparison: drops check/mate marks and annotations, unifies castling. */
export function normalizeSan(san: string): string {
  return san
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O')
    .replace(/[+#!?]+$/g, '')
    .trim();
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

function addPositionsAlongLine(keys: Set<string>, fen: string, pv: string[], plies: number): void {
  const chess = new Chess(fen);
  for (const uci of pv.slice(0, plies)) {
    try {
      chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
    } catch {
      return;
    }
    for (const key of pieceSquareKeys(chess.fen())) keys.add(key);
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

  const bestMoveFieldSan = new Set<string>();
  best.lineSan.forEach((s) => bestMoveFieldSan.add(normalizeSan(s)));
  candidates.forEach((c) => bestMoveFieldSan.add(normalizeSan(c.san)));
  position.opponentThreats.forEach((t) => bestMoveFieldSan.add(normalizeSan(t.san)));
  recentHistorySan.forEach((s) => bestMoveFieldSan.add(normalizeSan(s)));

  const pieceSquares = pieceSquareKeys(fen);
  for (const c of candidates) addPositionsAlongLine(pieceSquares, fen, request.analysis.lines.find((l) => l.pv[0] === c.uci)?.pv ?? [], 4);
  if (previous) {
    for (const key of pieceSquareKeys(previous.fenBefore)) pieceSquares.add(key);
    addPositionsAlongLine(pieceSquares, previous.fenBefore, request.lastMove!.before.lines[0]?.pv ?? [], 3);
  }
  for (const m of history.slice(-4)) for (const key of pieceSquareKeys(m.before)) pieceSquares.add(key);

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
    mateDistances,
    hasMateEvidence,
  };
}
