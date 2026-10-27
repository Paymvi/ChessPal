// Engine score helpers shared by the browser and the tutor API.
//
// Stockfish reports scores from the perspective of the side to move. Everything
// here makes the perspective explicit so callers never have to guess.

export type Color = 'w' | 'b';

export interface EngineScore {
  /** `cp` = centipawns, `mate` = moves until mate (positive: side to move mates). */
  kind: 'cp' | 'mate';
  value: number;
}

/** Centipawn values beyond this are treated as "decisive" for display and win% maths. */
export const CP_CLAMP = 1000;

export function negateScore(score: EngineScore): EngineScore {
  return { kind: score.kind, value: -score.value };
}

/**
 * Converts a score reported for `sideToMove` into the perspective of `viewer`.
 */
export function scoreForColor(score: EngineScore, sideToMove: Color, viewer: Color): EngineScore {
  return sideToMove === viewer ? { ...score } : negateScore(score);
}

/**
 * Expected score (0–100) for the side the score belongs to, using the logistic
 * model popularised by Lichess (calibrated on real games). Mates map to 0/100.
 */
export function winPercent(score: EngineScore): number {
  if (score.kind === 'mate') {
    if (score.value === 0) return 0; // "mate 0": the side to move is already mated
    return score.value > 0 ? 100 : 0;
  }
  const cp = Math.max(-CP_CLAMP, Math.min(CP_CLAMP, score.value));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

/** Centipawn value for loss maths, with mates mapped beyond the clamp. */
export function scoreToCp(score: EngineScore): number {
  if (score.kind === 'mate') {
    if (score.value === 0) return -CP_CLAMP * 2;
    return score.value > 0 ? CP_CLAMP * 2 : -CP_CLAMP * 2;
  }
  return Math.max(-CP_CLAMP, Math.min(CP_CLAMP, score.value));
}

/** "+0.84", "−1.20", "M3", "−M2" (from the given perspective). */
export function formatScore(score: EngineScore): string {
  if (score.kind === 'mate') {
    if (score.value === 0) return '#';
    return score.value > 0 ? `M${score.value}` : `−M${Math.abs(score.value)}`;
  }
  const pawns = score.value / 100;
  const sign = pawns > 0 ? '+' : pawns < 0 ? '−' : '';
  return `${sign}${Math.abs(pawns).toFixed(2)}`;
}

/**
 * Plain-English description of a score given from `viewer`'s perspective,
 * e.g. "You are clearly better". Purely deterministic, no LLM involved.
 */
export function describeScore(score: EngineScore, viewerLabel = 'You', opponentLabel = 'your opponent'): string {
  const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (score.kind === 'mate') {
    if (score.value > 0) return `${viewerLabel} can force checkmate in ${score.value}`;
    if (score.value < 0) return `${capital(opponentLabel)} can force checkmate in ${Math.abs(score.value)}`;
    return 'Checkmate';
  }
  const cp = score.value;
  const abs = Math.abs(cp);
  if (abs < 35) return 'The position is roughly equal';
  const who = cp > 0 ? viewerLabel : capital(opponentLabel);
  const verb = who === 'You' ? 'are' : 'is';
  if (abs < 90) return `${who} ${verb} slightly better`;
  if (abs < 200) return `${who} ${verb} clearly better`;
  if (abs < 500) return `${who} ${verb} winning`;
  return `${who} ${verb} completely winning`;
}
