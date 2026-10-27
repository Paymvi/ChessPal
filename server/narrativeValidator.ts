// Cross-checks the language model's explanation against verified engine data.
//
// This cannot prove every English sentence true. It does make the common
// hallucinations — invented moves, a different "best move", pieces on squares
// where none stand, phantom mates, made-up evaluations, spoilers — fail
// validation, which triggers a retry and finally a deterministic fallback.

import { PIECE_NAMES } from '../src/shared/chessRules.js';
import { SKILL_POLICIES } from '../src/shared/tutorLevels.js';
import { tutorNarrativeSchema, type TutorNarrative, type TutorTheme } from '../src/shared/tutorProtocol.js';
import { normalizeSan, type TutorContext } from './tutorContext.js';

export type ValidationResult = { ok: true; narrative: TutorNarrative } | { ok: false; issues: string[] };

// Piece moves, pawn captures, promotions and castling. Bare squares ("e4") are
// deliberately excluded: they are indistinguishable from square names in prose.
const SAN_TOKEN_RE = /(?<![A-Za-z0-9])(O-O-O|O-O|0-0-0|0-0|[KQRBN][a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?(?![A-Za-z0-9])/g;
const PIECE_ON_SQUARE_RE = /\b(king|queen|rook|bishop|knight|pawn)\s+on\s+([a-h][1-8])\b/gi;
const MATE_IN_RE = /\bmate\s+in\s+(\d+)\b/gi;
const MATE_WORD_RE = /\b(check)?mate\b|\bmating\b/i;
const NUMERIC_EVAL_RE = /(?<![\w-])[+\-−]\s?\d+(?:\.\d+)?\b|\bcentipawns?\b/i;

const PIECE_LETTER: Record<string, string> = Object.fromEntries(
  Object.entries(PIECE_NAMES).map(([letter, name]) => [name, letter]),
);

export function extractSanTokens(text: string): string[] {
  return [...text.matchAll(SAN_TOKEN_RE)].map((m) => normalizeSan(m[1]));
}

const FIELD_NAMES = ['summary', 'lastMoveExplanation', 'opponentIdea', 'guidance', 'bestMoveExplanation', 'caveat'] as const;

function themeSupported(theme: TutorTheme, ctx: TutorContext): boolean {
  const p = ctx.position;
  const lines = ctx.candidates.flatMap((c) => c.lineSan);
  switch (theme) {
    case 'checkmate':
      return ctx.hasMateEvidence;
    case 'check':
      return p.checks.length > 0 || p.inCheck || lines.some((s) => /[+#]$/.test(s));
    case 'hanging-piece':
      return p.loosePieces.length > 0;
    case 'threat':
      return ctx.facts.threats.length > 0;
    case 'promotion':
      return p.promotionMoves.length > 0 || lines.some((s) => s.includes('='));
    case 'castling':
      return p.castlingMoves.length > 0 || lines.some((s) => s.startsWith('O-O')) || p.castlingRights[p.sideToMove].kingside || p.castlingRights[p.sideToMove].queenside;
    case 'en-passant':
      return p.enPassantMoves.length > 0;
    case 'passed-pawn':
      return p.pawns.w.passed.length + p.pawns.b.passed.length > 0;
    case 'endgame-technique':
      return p.phase === 'endgame';
    case 'development':
      return p.phase === 'opening';
    default:
      return true;
  }
}

export function validateNarrative(raw: unknown, ctx: TutorContext): ValidationResult {
  const parsed = tutorNarrativeSchema.safeParse(raw);
  if (!parsed.success) {
    return { ok: false, issues: parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'response'}: ${i.message}`) };
  }
  const narrative: TutorNarrative = { ...parsed.data };
  const issues: string[] = [];
  const policy = SKILL_POLICIES[ctx.request.skill];
  const bestSan = normalizeSan(ctx.facts.bestMove.san);

  // Nothing to grade → nothing to explain (coerce rather than reject).
  if (!ctx.facts.lastMove) narrative.lastMoveExplanation = null;

  for (const field of FIELD_NAMES) {
    const text = narrative[field];
    if (!text) continue;

    // 1. Every move mentioned must be legal / part of verified engine lines.
    for (const san of extractSanTokens(text)) {
      if (!ctx.allowedSan.has(san)) {
        issues.push(`${field} mentions "${san}", which is not a legal move or part of the verified engine lines`);
      } else if (field === 'bestMoveExplanation' && !ctx.bestMoveFieldSan.has(san)) {
        issues.push(`bestMoveExplanation mentions "${san}", which is not part of the engine's recommended line or candidates`);
      }
    }

    // 2. "the knight on f3" must refer to a piece that actually stands there in a discussed position.
    for (const m of text.matchAll(PIECE_ON_SQUARE_RE)) {
      const key = `${PIECE_LETTER[m[1].toLowerCase()]}@${m[2].toLowerCase()}`;
      if (!ctx.pieceSquares.has(key)) issues.push(`${field} refers to a ${m[1].toLowerCase()} on ${m[2]}, but there is none`);
    }

    // 3. No invented mates.
    for (const m of text.matchAll(MATE_IN_RE)) {
      if (!ctx.mateDistances.has(Number(m[1]))) issues.push(`${field} claims "mate in ${m[1]}", which the engine did not report`);
    }
    if (MATE_WORD_RE.test(text) && !ctx.hasMateEvidence) {
      issues.push(`${field} talks about checkmate, but no mate exists in the verified data`);
    }

    // 4. Evaluations come from the engine and are displayed by the app.
    if (NUMERIC_EVAL_RE.test(text)) issues.push(`${field} states a numeric evaluation; numbers are shown by the app, not written by the tutor`);
  }

  // 5. Spoiler control for levels that hide the engine move.
  if (!policy.revealBestMove) {
    for (const field of ['summary', 'guidance', 'opponentIdea'] as const) {
      const text = narrative[field];
      if (text && extractSanTokens(text).includes(bestSan)) {
        issues.push(`${field} reveals the best move ${ctx.facts.bestMove.san}; at this level it must stay hidden`);
      }
    }
  }

  // 6. The recommendation must be Stockfish's.
  if (policy.revealBestMove && !extractSanTokens(narrative.bestMoveExplanation).includes(bestSan)) {
    issues.push(`bestMoveExplanation must explain the engine's best move ${ctx.facts.bestMove.san}`);
  }
  const guidanceMoves = extractSanTokens(narrative.guidance);
  if (policy.revealBestMove && guidanceMoves.length > 0 && !guidanceMoves.includes(bestSan)) {
    issues.push(`guidance recommends a move other than the engine's best move ${ctx.facts.bestMove.san}`);
  }

  // 7. Last-move wording must not contradict the deterministic classification.
  const lm = ctx.facts.lastMove;
  if (lm && narrative.lastMoveExplanation) {
    const text = narrative.lastMoveExplanation;
    if (['best', 'excellent', 'good', 'forced'].includes(lm.classification) && /\bblunder/i.test(text)) {
      issues.push(`lastMoveExplanation calls a "${lm.classification}" move a blunder`);
    }
    if (['mistake', 'blunder'].includes(lm.classification) && /\b(excellent|brilliant|great move|strong move)\b/i.test(text)) {
      issues.push(`lastMoveExplanation praises a move classified as a ${lm.classification}`);
    }
  }

  if (issues.length > 0) return { ok: false, issues: [...new Set(issues)].slice(0, 8) };

  // Themes the data cannot back up are dropped silently (labels, not claims).
  narrative.themes = [...new Set(narrative.themes)].filter((t) => themeSupported(t, ctx));
  return { ok: true, narrative };
}
