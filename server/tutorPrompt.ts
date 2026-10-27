// Builds the language-model prompt from verified facts only.
// The model receives engine output and rules-based facts as data, and is told
// explicitly that it is a teacher, not a calculator.

import { CLASSIFICATION_LABELS } from '../src/shared/classification.js';
import { colorName, PIECE_NAMES } from '../src/shared/chessRules.js';
import { formatScore } from '../src/shared/score.js';
import { SKILL_POLICIES } from '../src/shared/tutorLevels.js';
import { TUTOR_THEMES } from '../src/shared/tutorProtocol.js';
import type { TutorContext } from './tutorContext.js';

export interface TutorPrompt {
  system: string;
  user: string;
}

/** Strict JSON schema for OpenAI Structured Outputs (mirrors tutorNarrativeSchema). */
export const NARRATIVE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'lastMoveExplanation', 'opponentIdea', 'guidance', 'bestMoveExplanation', 'themes', 'caveat'],
  properties: {
    summary: { type: 'string', description: 'Two or three sentences describing the position for this player.' },
    lastMoveExplanation: {
      type: ['string', 'null'],
      description: "Why the player's previous move earned its classification. Null if there is no graded move.",
    },
    opponentIdea: { type: ['string', 'null'], description: 'What the opponent is threatening or aiming for, or null.' },
    guidance: { type: 'string', description: 'What the player should think about now, following the level rules.' },
    bestMoveExplanation: { type: 'string', description: "Why Stockfish's best move is good." },
    themes: { type: 'array', items: { type: 'string', enum: [...TUTOR_THEMES] } },
    caveat: { type: ['string', 'null'], description: 'Optional honesty note, e.g. that the reason is long-term/positional.' },
  },
} as const;

const SYSTEM_RULES = `You are ChessPal, a patient chess tutor.

You are NOT a chess engine and must not calculate. Stockfish has already analysed the position and deterministic chess software has verified the facts you are given. Your only job is to explain those facts so a learner understands them.

Hard rules:
1. The best move is exactly the "bestMove" given. Never recommend any other move as best.
2. Only mention moves that appear in the provided data (legal moves, engine lines, threats, recent moves). Write moves in SAN exactly as given (e.g. Nf3, exd5, O-O).
3. Only describe a piece as being "on" a square if the data shows a piece there.
4. Do not write numbers for evaluations (no "+1.2", no centipawns). The app displays them.
5. Do not mention checkmate unless the data contains a mate score, a mate-in-one, or a mate threat. Only say "mate in N" if N appears in the data.
6. Do not invent tactics. Use tactical words (fork, pin, skewer, discovered attack) only when the engine line plainly shows it. If the reason a move is best is not an obvious tactic, say it is positional or long-term — that is a perfectly good answer.
7. Explain the player's previous move consistently with the classification given; never contradict it.
8. Talk to the player as "you". The player's colour is given.
9. Keep each field short: summary ≤ 3 sentences, other fields ≤ 3 sentences each.
10. Speak naturally, like a coach at the board. Don't narrate the app's internals (avoid phrases like "was classified as", "the data shows", "according to the JSON").`;

export function buildTutorPrompt(ctx: TutorContext, previousIssues: string[] = []): TutorPrompt {
  const { facts, position, request } = ctx;
  const policy = SKILL_POLICIES[request.skill];
  const player = request.playerColor;

  const data = {
    playerColor: colorName(player),
    playerLevel: `${policy.label} (${policy.rating})`,
    moveNumber: position.fullmoveNumber,
    phase: position.phase,
    fen: facts.fen,
    recentMoves: ctx.recentHistorySan,
    opponentLastMove: facts.opponentLastMove,
    engine: {
      depth: facts.depth,
      evaluationForPlayer: formatScore(facts.evaluation),
      evaluationInWords: facts.evaluationText,
      bestMove: facts.bestMove.san,
      bestLine: ctx.candidates[0].lineSan.slice(0, 8),
      candidates: ctx.candidates.map((c) => ({
        move: c.san,
        evaluationForPlayer: formatScore(c.score),
        line: c.lineSan.slice(0, 6),
      })),
    },
    previousPlayerMove: facts.lastMove
      ? {
          move: facts.lastMove.san,
          classification: CLASSIFICATION_LABELS[facts.lastMove.classification],
          engineBestInstead: facts.lastMove.bestAlternative,
          engineLineInstead: ctx.previous?.bestLineSan.slice(0, 5) ?? [],
          missedForcedMate: facts.lastMove.missedMate,
          allowedForcedMate: facts.lastMove.allowedMate,
        }
      : null,
    verifiedFacts: {
      inCheck: position.inCheck,
      materialBalanceForPlayerInPawns: facts.materialBalance,
      opponentThreatsIfIgnored: facts.threats,
      piecesAttackedAndUnderdefended: position.loosePieces.map(
        (p) => `${colorName(p.color)} ${PIECE_NAMES[p.piece]} on ${p.square} (${p.attackers} attacker(s), ${p.defenders} defender(s))`,
      ),
      checksAvailable: position.checks,
      mateInOneAvailable: position.mateInOne,
      castlingAvailableNow: position.castlingMoves,
      enPassantAvailable: position.enPassantMoves,
      promotionsAvailable: position.promotionMoves,
      pawnStructure: {
        player: position.pawns[player],
        opponent: position.pawns[player === 'w' ? 'b' : 'w'],
      },
      kingSafety: { player: position.kings[player], opponent: position.kings[player === 'w' ? 'b' : 'w'] },
    },
    note: 'piecesAttackedAndUnderdefended is a static count, not a calculation; whether capturing is actually good is decided only by the engine lines.',
  };

  const levelRules = policy.revealBestMove
    ? `Level rules: ${policy.style} Name ${facts.bestMove.san} in "guidance" and explain it in "bestMoveExplanation".`
    : `Level rules: ${policy.style} The best move ${facts.bestMove.san} must NOT appear in "summary", "guidance" or "opponentIdea".`;

  let user = `${levelRules}\n\nVerified data (JSON):\n${JSON.stringify(data, null, 1)}`;
  if (previousIssues.length > 0) {
    user += `\n\nYour previous answer was rejected by the fact checker for these reasons:\n- ${previousIssues.join('\n- ')}\nFix every issue and answer again.`;
  }
  return { system: SYSTEM_RULES, user };
}
