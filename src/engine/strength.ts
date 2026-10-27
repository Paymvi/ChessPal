// Opponent strength levels, mapped onto Stockfish's own strength controls.
//
// * The two weakest levels use `Skill Level` (0–20). Stockfish's `UCI_Elo`
//   cannot go below 1320, which is still far too strong for new players.
// * Middle levels use `UCI_LimitStrength` + `UCI_Elo`, Stockfish's calibrated
//   Elo limiter. Calibration was done at longer time controls and with the
//   full network; with short think times and the "lite" WASM network the real
//   strength is somewhat lower, so ratings are shown as approximate.
// * "Maximum" is unrestricted Stockfish.
//
// Weakening always happens inside Stockfish — ChessPal never substitutes
// random or hand-picked bad moves.

import type { EngineOptions, SearchParams } from './stockfishEngine.js';

export const ENGINE_LEVELS = ['beginner', 'casual', 'intermediate', 'advanced', 'expert', 'maximum'] as const;
export type EngineLevel = (typeof ENGINE_LEVELS)[number];

export interface EngineLevelConfig {
  label: string;
  rating: string;
  description: string;
  options: EngineOptions;
  depth?: number;
  movetime: number;
}

const LIMITED = (elo: number): EngineOptions => ({ 'Skill Level': 20, UCI_LimitStrength: true, UCI_Elo: elo, MultiPV: 1 });
const SKILL = (level: number): EngineOptions => ({ UCI_LimitStrength: false, 'Skill Level': level, MultiPV: 1 });

export const ENGINE_LEVEL_CONFIG: Record<EngineLevel, EngineLevelConfig> = {
  beginner: {
    label: 'Beginner',
    rating: 'for new players',
    description: 'Stockfish Skill Level 0 — makes frequent mistakes.',
    options: SKILL(0),
    depth: 8,
    movetime: 300,
  },
  casual: {
    label: 'Casual',
    rating: 'for improving players',
    description: 'Stockfish Skill Level 4 — plays sensibly but misses tactics.',
    options: SKILL(4),
    depth: 10,
    movetime: 400,
  },
  intermediate: {
    label: 'Intermediate',
    rating: '≈1500',
    description: 'Stockfish limited to roughly 1500 Elo.',
    options: LIMITED(1500),
    movetime: 600,
  },
  advanced: {
    label: 'Advanced',
    rating: '≈1900',
    description: 'Stockfish limited to roughly 1900 Elo.',
    options: LIMITED(1900),
    movetime: 800,
  },
  expert: {
    label: 'Expert',
    rating: '≈2400',
    description: 'Stockfish limited to roughly 2400 Elo.',
    options: LIMITED(2400),
    movetime: 1000,
  },
  maximum: {
    label: 'Maximum',
    rating: 'full strength',
    description: 'Unrestricted Stockfish.',
    options: { UCI_LimitStrength: false, 'Skill Level': 20, MultiPV: 1 },
    movetime: 1500,
  },
};

export const DEFAULT_ENGINE_LEVEL: EngineLevel = 'beginner';

export function isEngineLevel(value: unknown): value is EngineLevel {
  return typeof value === 'string' && (ENGINE_LEVELS as readonly string[]).includes(value);
}

export function opponentSearch(level: EngineLevel, fen: string, signal?: AbortSignal): SearchParams {
  const cfg = ENGINE_LEVEL_CONFIG[level];
  return {
    fen,
    options: cfg.options,
    depth: cfg.depth,
    movetime: cfg.movetime,
    signal,
    timeoutMs: cfg.movetime + 5_000,
  };
}

/** Short, natural-feeling pause so replies are never instant (never added on top of a long search). */
export function minimumThinkTime(random: () => number = Math.random): number {
  return 450 + Math.round(random() * 450);
}
