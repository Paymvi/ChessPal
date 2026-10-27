// Engine-grounded move classification ("Blunder", "Mistake", …).
//
// Raw centipawn loss produces nonsense in decided positions (dropping from +12
// to +7 is not a "blunder"; neither is going from −9 to −14). We therefore
// classify on the drop in *expected score* (win%), which saturates near 0 and
// 100, and layer explicit mate rules on top. Thresholds follow the widely used
// Lichess judgement scale and are documented in README.md → "Move classification".

import { type EngineScore, scoreToCp, winPercent } from './score.js';

export type MoveClassification =
  | 'best'
  | 'excellent'
  | 'good'
  | 'inaccuracy'
  | 'mistake'
  | 'blunder'
  | 'forced';

export const CLASSIFICATION_LABELS: Record<MoveClassification, string> = {
  best: 'Best move',
  excellent: 'Excellent',
  good: 'Good',
  inaccuracy: 'Inaccuracy',
  mistake: 'Mistake',
  blunder: 'Blunder',
  forced: 'Forced',
};

/** Win% drop thresholds (exclusive upper bounds). */
export const WIN_DROP_THRESHOLDS = {
  excellent: 2,
  good: 10,
  inaccuracy: 20,
  mistake: 30,
} as const;

const SEVERITY: MoveClassification[] = ['forced', 'best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder'];

function atLeast(a: MoveClassification, floor: MoveClassification): MoveClassification {
  return SEVERITY.indexOf(a) >= SEVERITY.indexOf(floor) ? a : floor;
}

export interface ClassificationInput {
  /** Engine's best score in the position before the move, from the mover's perspective. */
  bestBefore: EngineScore;
  /** Score after the move, from the mover's perspective. */
  after: EngineScore;
  /** True if the played move is the engine's top choice. */
  matchesBest: boolean;
  /** Number of legal moves the mover had. */
  legalMoveCount: number;
}

export interface ClassificationResult {
  classification: MoveClassification;
  /** Drop in expected score (0–100 scale), never negative. */
  winPercentLoss: number;
  /** Centipawn loss (mates mapped beyond ±1000, clamped), never negative. */
  centipawnLoss: number;
  missedMate: boolean;
  allowedMate: boolean;
}

export function classifyMove(input: ClassificationInput): ClassificationResult {
  const { bestBefore, after, matchesBest, legalMoveCount } = input;
  const winPercentLoss = Math.max(0, winPercent(bestBefore) - winPercent(after));
  const centipawnLoss = Math.max(0, scoreToCp(bestBefore) - scoreToCp(after));

  const hadMate = bestBefore.kind === 'mate' && bestBefore.value > 0;
  const stillMating = after.kind === 'mate' && after.value > 0;
  const missedMate = hadMate && !stillMating;
  const facedMate = bestBefore.kind === 'mate' && bestBefore.value < 0;
  const allowedMate = !facedMate && after.kind === 'mate' && after.value < 0;

  const base = { winPercentLoss, centipawnLoss, missedMate, allowedMate };

  if (legalMoveCount === 1) return { classification: 'forced', ...base };
  if (matchesBest) return { classification: 'best', ...base };

  let classification: MoveClassification;
  if (winPercentLoss < WIN_DROP_THRESHOLDS.excellent) classification = 'excellent';
  else if (winPercentLoss < WIN_DROP_THRESHOLDS.good) classification = 'good';
  else if (winPercentLoss < WIN_DROP_THRESHOLDS.inaccuracy) classification = 'inaccuracy';
  else if (winPercentLoss < WIN_DROP_THRESHOLDS.mistake) classification = 'mistake';
  else classification = 'blunder';

  // Letting a forced mate slip is always worth flagging, even if still winning.
  if (missedMate) classification = atLeast(classification, 'inaccuracy');
  // Walking into a forced mate is a blunder unless the game was already lost.
  if (allowedMate && winPercent(bestBefore) > 10) classification = 'blunder';

  return { classification, ...base };
}
