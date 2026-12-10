// Request/response contract for POST /api/tutor, validated with zod on BOTH
// sides: the server never trusts the browser's payload and the browser never
// trusts the server's response.

import { z } from 'zod';
import { UCI_MOVE_RE } from './chessRules.js';
import { SKILL_LEVELS } from './tutorLevels.js';

export const MAX_GAME_PLIES = 600;
export const MAX_PV_LENGTH = 24;
export const MAX_MULTIPV = 5;
export const MAX_REQUEST_BYTES = 64 * 1024;

/** Header carrying a player's own OpenAI key (optional; used only for that one request, never stored or logged). */
export const OPENAI_KEY_HEADER = 'x-openai-key';
/** Shape of an OpenAI secret key (sk-… / sk-proj-…). A format check only; OpenAI decides if it's valid. */
export const OPENAI_KEY_RE = /^sk-[A-Za-z0-9_-]{20,300}$/;

const uciMove = z.string().regex(UCI_MOVE_RE, 'invalid UCI move');

export const engineScoreSchema = z.object({
  kind: z.enum(['cp', 'mate']),
  value: z.number().int().min(-100_000).max(100_000),
});

export const engineLineSchema = z.object({
  multipv: z.number().int().min(1).max(MAX_MULTIPV),
  depth: z.number().int().min(1).max(99),
  /** From the perspective of the side to move in the analysed position. */
  score: engineScoreSchema,
  pv: z.array(uciMove).min(1).max(MAX_PV_LENGTH),
});

export const positionAnalysisSchema = z.object({
  depth: z.number().int().min(1).max(99),
  lines: z.array(engineLineSchema).min(1).max(MAX_MULTIPV),
});

export const tutorRequestSchema = z.object({
  skill: z.enum(SKILL_LEVELS),
  playerColor: z.enum(['w', 'b']),
  /** Every move of the game so far, from the standard starting position. */
  moves: z.array(uciMove).max(MAX_GAME_PLIES),
  /** Engine analysis of the current position (player to move). */
  analysis: positionAnalysisSchema,
  /** Engine data for grading the player's most recent move (omitted if they have not moved yet). */
  lastMove: z
    .object({
      /** Analysis of the position before the player's move (player to move). */
      before: positionAnalysisSchema,
      /** Score after the player's move, from the opponent's (side-to-move) perspective. */
      after: z.object({ depth: z.number().int().min(1).max(99), score: engineScoreSchema }),
    })
    .nullable(),
});

export type EngineLine = z.infer<typeof engineLineSchema>;
export type PositionAnalysis = z.infer<typeof positionAnalysisSchema>;
export type TutorRequest = z.infer<typeof tutorRequestSchema>;

export const TUTOR_THEMES = [
  'checkmate',
  'check',
  'material',
  'hanging-piece',
  'piece-under-attack',
  'threat',
  'defense',
  'king-safety',
  'development',
  'center-control',
  'piece-activity',
  'pawn-structure',
  'passed-pawn',
  'promotion',
  'castling',
  'en-passant',
  'endgame-technique',
  'tempo',
  'space',
  'trade',
  'initiative',
] as const;
export type TutorTheme = (typeof TUTOR_THEMES)[number];

/** The language model's output (shape enforced by strict JSON schema, then re-validated). */
export const tutorNarrativeSchema = z.object({
  summary: z.string().min(1).max(700),
  lastMoveExplanation: z.string().max(600).nullable(),
  opponentIdea: z.string().max(400).nullable(),
  guidance: z.string().min(1).max(600),
  bestMoveExplanation: z.string().min(1).max(700),
  themes: z.array(z.enum(TUTOR_THEMES)).max(5),
  caveat: z.string().max(300).nullable(),
});
export type TutorNarrative = z.infer<typeof tutorNarrativeSchema>;

const sanMoveSchema = z.object({ uci: uciMove, san: z.string().min(2).max(10) });

export const classificationSchema = z.enum(['best', 'excellent', 'good', 'inaccuracy', 'mistake', 'blunder', 'forced']);

/** Engine-verified facts computed by deterministic code on the server. */
export const tutorFactsSchema = z.object({
  fen: z.string(),
  ply: z.number().int().min(0),
  sideToMove: z.enum(['w', 'b']),
  depth: z.number().int(),
  /** From the player's perspective. */
  evaluation: engineScoreSchema,
  evaluationText: z.string(),
  bestMove: sanMoveSchema,
  candidates: z.array(
    z.object({
      move: sanMoveSchema,
      score: engineScoreSchema,
      line: z.array(z.string()),
    }),
  ),
  lastMove: z
    .object({
      san: z.string(),
      classification: classificationSchema,
      centipawnLoss: z.number(),
      winPercentLoss: z.number(),
      bestAlternative: z.string().nullable(),
      missedMate: z.boolean(),
      allowedMate: z.boolean(),
    })
    .nullable(),
  opponentLastMove: z.string().nullable(),
  threats: z.array(z.string()),
  inCheck: z.boolean(),
  materialBalance: z.number(),
});
export type TutorFacts = z.infer<typeof tutorFactsSchema>;

export const tutorResponseSchema = z.object({
  /** `ai`: explanation written by the language model and verified; `engine`: deterministic fallback text. */
  source: z.enum(['ai', 'engine']),
  notice: z.string().nullable(),
  facts: tutorFactsSchema,
  narrative: tutorNarrativeSchema,
});
export type TutorResponse = z.infer<typeof tutorResponseSchema>;

export const tutorErrorSchema = z.object({
  error: z.object({ code: z.string(), message: z.string() }),
});
export type TutorErrorBody = z.infer<typeof tutorErrorSchema>;
