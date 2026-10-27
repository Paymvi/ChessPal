// Builds the language-model prompt from verified facts only.
// The model receives engine output and rules-based facts as data, and is told
// explicitly that it is a teacher, not a calculator.
//
// The rules below mirror narrativeValidator.ts: the cheapest fact check is the
// one that never has to reject anything, because the model knows exactly what
// it may say and how to write it.

import { Chess, type PieceSymbol } from 'chess.js';
import { CLASSIFICATION_LABELS } from '../src/shared/classification.js';
import { colorName, PIECE_NAMES } from '../src/shared/chessRules.js';
import { describeMove, developmentFacts, type DevelopmentFacts, type MoveDescription } from '../src/shared/moveFacts.js';
import { formatScore } from '../src/shared/score.js';
import { SKILL_POLICIES } from '../src/shared/tutorLevels.js';
import { TUTOR_THEMES } from '../src/shared/tutorProtocol.js';
import type { ValidationFailure } from './narrativeValidator.js';
import type { TutorContext } from './tutorContext.js';

export interface TutorPrompt {
  system: string;
  user: string;
}

/** What the retry prompt is told about the previous, rejected answer. */
export interface RetryFeedback {
  failures: ValidationFailure[];
  previous: unknown;
}

/** Strict JSON schema for OpenAI Structured Outputs (mirrors tutorNarrativeSchema). */
export const NARRATIVE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['summary', 'lastMoveExplanation', 'opponentIdea', 'guidance', 'bestMoveExplanation', 'themes', 'caveat'],
  properties: {
    summary: { type: 'string', description: 'Two or three sentences describing the position for this player (max 600 characters).' },
    lastMoveExplanation: {
      type: ['string', 'null'],
      description: "Why the player's previous move earned its classification (max 500 characters). Null if there is no graded move.",
    },
    opponentIdea: { type: ['string', 'null'], description: 'What the opponent is threatening or aiming for, or null (max 350 characters).' },
    guidance: { type: 'string', description: 'What the player should think about now, following the level rules (max 500 characters).' },
    bestMoveExplanation: { type: 'string', description: "Why Stockfish's best move is good (max 600 characters)." },
    themes: { type: 'array', description: 'Up to 5 labels, most important first.', items: { type: 'string', enum: [...TUTOR_THEMES] } },
    caveat: { type: ['string', 'null'], description: 'Optional honesty note, e.g. that the reason is long-term/positional (max 250 characters).' },
  },
} as const;

const SYSTEM_RULES = `You are ChessPal, a patient chess coach.

Who does what:
- Stockfish has already calculated. "engine" holds its best move, candidate moves and lines. Only the engine decides which move is best.
- Deterministic chess software verified everything in "board", "bestMoveFacts", "verifiedFacts" and "movesYouMayName". Those facts are certain.
- You are NOT a chess engine. Do not calculate, do not look for tactics yourself, and never decide which move is best. Your job is to explain the verified facts so a learner understands them.

You may say freely (general coaching, no extra evidence needed):
- Opening principles: develop knights and bishops, fight for the centre, castle to keep the king safe, connect the rooks, avoid moving the same piece twice or bringing the queen out early without a reason.
- Anything listed in "bestMoveFacts" (e.g. it develops a knight, castles, opens a bishop's diagonal, attacks the pawn on e5, controls central squares).
- That the engine's preference is quiet or positional. When "forcingTactic" is false, say so plainly — for example "There is no tactic here; Stockfish simply prefers a calm developing move." That is an excellent answer. Never invent a tactical reason.

Only say these when the data shows them:
- Check, checkmate, "mate in N": only with mate evidence (a mate score, mateInOneAvailable, a mate threat, or "#" in a line).
- Winning material, a hanging piece, a fork, pin, skewer, discovered attack or threat: only if verifiedFacts or the engine line plainly shows it. A piece that is merely attacked is "under attack", not "hanging". A capture that is recaptured is an exchange, not a win: check verifiedFacts.materialAfterEngineLine before saying a move "wins" anything.
- Evaluations: never as numbers (no "+0.4", no centipawns). Use evaluationInWords.

How to write chess notation (the checker reads these literally):
1. A move written in SAN (Nf3, exd5, O-O, e4) always means a MOVE. Only name moves that appear in "engine", "recentMoves", "previousPlayerMove", verifiedFacts threats, or "movesYouMayName".
2. To talk about a piece, use words: "the knight on f3", "your f1 bishop". Never use a SAN-looking token such as "Nf3" to mean the piece standing on f3.
3. "the/your/Black's <piece> on <square>" must match "board" exactly (right piece, right colour). For an idea about the future, say "a knight could go to d5" only if that is a legal move.
4. Squares may be named freely as squares: "pressure on f7", "control of d5", "the e-pawn".
5. Your own future moves (the player's plans) may be named only if they are in the engine lines or are castling. The opponent's possible moves are listed in movesYouMayName.opponentIdeas.
6. Pawn moves are written as the destination square ("d4"). When you recommend one, write "play d4".

Tone: talk to the player as "you", like a coach at the board. Short, clear sentences; each field at most 3 sentences. Don't narrate the app or name data fields ("the data shows", "was classified as", "forcingTactic is false", "according to the JSON").`;

const FIELD_RULES = {
  reveal: (best: string) =>
    `Field rules for this level:
- summary: the position in words (material, who is better, the main feature). Do not recommend moves here.
- lastMoveExplanation: why the player's previous move earned its grade; consistent with the grade.
- opponentIdea: what the opponent wants or threatens (from verifiedFacts / recent moves), or null if nothing specific.
- guidance: tell the player to play ${best} and the one main reason. Do not recommend any other move.
- bestMoveExplanation: must name ${best} and explain it using bestMoveFacts and the engine line. If forcingTactic is false, say the reason is quiet/positional.`,
  hide: (best: string, candidates: boolean) =>
    `Field rules for this level (the best move is hidden until the player asks):
- summary, opponentIdea: must NOT contain the move ${best}${best.startsWith('O-O') ? ' (do not tell them to castle on that side)' : ''}.
- guidance: point to the idea, the piece or the area of the board without naming ${best}.${
      candidates
        ? ' You may list candidate moves to compare only as a neutral list of at least two engine candidates in one sentence, with no ranking words (best, strongest, engine, prefer, recommend).'
        : ''
    }
- bestMoveExplanation: the only place to name and explain ${best} (the app hides it until the player asks).`,
};

function pieceList(fen: string, color: 'w' | 'b'): string {
  const groups = new Map<PieceSymbol, string[]>();
  for (const row of new Chess(fen).board()) {
    for (const cell of row) {
      if (!cell || cell.color !== color) continue;
      // Bishops carry their square colour: models often mislabel "light-/dark-squared".
      const label = cell.type === 'b' ? `${cell.square} (${('abcdefgh'.indexOf(cell.square[0]) + Number(cell.square[1])) % 2 === 1 ? 'dark' : 'light'}-squared)` : cell.square;
      groups.set(cell.type, [...(groups.get(cell.type) ?? []), label]);
    }
  }
  const order: PieceSymbol[] = ['k', 'q', 'r', 'b', 'n', 'p'];
  return order
    .filter((p) => groups.has(p))
    .map((p) => `${PIECE_NAMES[p]}${groups.get(p)!.length > 1 ? 's' : ''} ${groups.get(p)!.sort().join(', ')}`)
    .join('; ');
}

/** Verified, plain-English facts about one move (no judgement of its quality). */
export function moveFactsInWords(d: MoveDescription | null): string[] {
  if (!d) return [];
  const out: string[] = [];
  if (d.castle) out.push(`castles ${d.castle}`);
  if (d.capture) out.push(`captures a ${PIECE_NAMES[d.capture]} on ${d.to}`);
  if (d.mate) out.push('delivers checkmate');
  else if (d.check) out.push('gives check');
  if (d.promotion) out.push(`promotes to a ${PIECE_NAMES[d.promotion]}`);
  if (d.developsMinorPiece) out.push(`develops the ${PIECE_NAMES[d.piece]} from ${d.from} for the first time`);
  if (d.movesPieceAgain && !d.capture) out.push(`moves a ${PIECE_NAMES[d.piece]} that has already moved`);
  if (d.occupiesCenter) out.push(`puts a ${PIECE_NAMES[d.piece]} on the central square ${d.to}`);
  if (d.centralSquaresAttacked.length > 0) out.push(`controls central square${d.centralSquaresAttacked.length > 1 ? 's' : ''} ${d.centralSquaresAttacked.join(', ')}`);
  if (d.opensLinesFor.length > 0) out.push(`gives more scope to the ${d.opensLinesFor.map((p) => `${PIECE_NAMES[p.piece]} on ${p.square}`).join(' and ')}`);
  if (d.newlyAttacks.length > 0) out.push(`attacks the ${d.newlyAttacks.map((p) => `${PIECE_NAMES[p.piece]} on ${p.square}`).join(' and ')}`);
  if (d.newlyDefends.length > 0) out.push(`protects your ${d.newlyDefends.map((p) => `${PIECE_NAMES[p.piece]} on ${p.square}`).join(' and ')}`);
  if (out.length === 0) out.push(`moves the ${PIECE_NAMES[d.piece]} from ${d.from} to ${d.to}`);
  return out;
}

function developmentInWords(d: DevelopmentFacts): string {
  const parts = [
    d.undevelopedMinorPieces.length === 0
      ? 'all knights and bishops have left their starting squares'
      : `still undeveloped: ${d.undevelopedMinorPieces.map((p) => `${PIECE_NAMES[p.piece]} on ${p.square}`).join(', ')}`,
    d.kingCastled ? 'king has castled' : d.castlingRights.kingside || d.castlingRights.queenside ? 'has not castled yet (castling still possible)' : 'has not castled and can no longer castle',
  ];
  if (d.queenMoved) parts.push('queen has left its starting square');
  parts.push(d.centralPawns.length ? `pawns in the centre: ${d.centralPawns.join(', ')}` : 'no pawns on the four central squares');
  return parts.join('; ');
}

function materialInWords(balance: number): string {
  if (balance === 0) return 'material is level';
  const n = Math.abs(balance);
  return `you are ${balance > 0 ? 'ahead' : 'behind'} by ${n} pawn${n === 1 ? '' : 's'} worth of material`;
}

/** True when nothing forcing is visible: no check/capture/mate in the first moves of the best line, no threats, nothing hanging. */
export function hasForcingTactic(ctx: TutorContext): boolean {
  const firstMoves = ctx.candidates[0].lineSan.slice(0, 3);
  return (
    ctx.hasMateEvidence ||
    ctx.position.inCheck ||
    ctx.facts.threats.length > 0 ||
    ctx.hangingPieces.length > 0 ||
    firstMoves.some((s) => /x|\+|#|=/.test(s))
  );
}

const RULE_ADVICE: Record<ValidationFailure['rule'], string> = {
  schema: 'Return valid JSON with every required field and each field within its length limit.',
  'san-unverified': 'Name only moves listed in the data. To describe an idea without a listed move, use words, not notation.',
  'san-outside-best-line': "In bestMoveExplanation, the player's own future moves must come from the engine's best line. Describe other plans in words.",
  'prose-move': 'Only describe moves that are legal. Check "board" for where each piece really is.',
  'false-check': 'Write check (+) or mate (#) marks only exactly as they appear in the data.',
  'material-claim': 'Describe material exactly as verifiedFacts.material says.',
  'material-gain': 'Only say a move wins material if verifiedFacts.materialAfterEngineLine says you come out ahead by that much. An exchange or a pawn that is won back is not "winning" it.',
  'piece-square': 'Check "board": refer only to pieces that are really on that square, with the right colour. Use words like "the knight on f3", not "Nf3", for pieces.',
  'mate-distance': 'Only mention a mate distance that appears in the engine data.',
  'mate-unsupported': 'There is no mate in the verified data. Do not use the words mate, checkmate or mating at all.',
  'numeric-eval': 'Remove every number used as an evaluation. Use evaluationInWords instead.',
  spoiler: 'At this level the best move must not appear in summary, guidance or opponentIdea. Describe the idea in words instead.',
  'best-move-missing': 'bestMoveExplanation must name the engine move exactly as given.',
  'guidance-other-move': 'In guidance, recommend only the engine move.',
  'grade-contradiction': "Describe the previous move consistently with its grade.",
};

export function buildTutorPrompt(ctx: TutorContext, retry: RetryFeedback | null = null): TutorPrompt {
  const { facts, position, request } = ctx;
  const policy = SKILL_POLICIES[request.skill];
  const player = request.playerColor;
  const opponent = player === 'w' ? 'b' : 'w';
  const forcing = hasForcingTactic(ctx);
  const opponentIdeas = [...ctx.allowedSan].filter((s) => !ctx.playerLegalSan.has(s)).sort();

  const data = {
    playerColor: colorName(player),
    playerLevel: `${policy.label} (${policy.rating})`,
    moveNumber: position.fullmoveNumber,
    phase: position.phase,
    fen: facts.fen,
    board: { yourPieces: pieceList(facts.fen, player), opponentPieces: pieceList(facts.fen, opponent) },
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
        whatItDoes: moveFactsInWords(describeMove(facts.fen, c.uci)),
      })),
    },
    bestMoveFacts: moveFactsInWords(describeMove(facts.fen, facts.bestMove.uci)),
    forcingTactic: forcing,
    forcingTacticNote: forcing
      ? 'Something forcing is visible (a capture, check, threat or mate in the data). Explain it from the engine line.'
      : 'No capture, check, threat or mate appears in the verified data or the first moves of the engine line. Treat the best move as a quiet, positional choice.',
    previousPlayerMove: facts.lastMove
      ? {
          move: facts.lastMove.san,
          classification: CLASSIFICATION_LABELS[facts.lastMove.classification],
          whatItDid: ctx.previous ? moveFactsInWords(describeMove(ctx.previous.fenBefore, `${ctx.previous.move.from}${ctx.previous.move.to}${ctx.previous.move.promotion ?? ''}`)) : [],
          engineBestInstead: facts.lastMove.bestAlternative,
          engineLineInstead: ctx.previous?.bestLineSan.slice(0, 5) ?? [],
          missedForcedMate: facts.lastMove.missedMate,
          allowedForcedMate: facts.lastMove.allowedMate,
        }
      : null,
    verifiedFacts: {
      inCheck: position.inCheck,
      material: materialInWords(facts.materialBalance),
      materialAfterEngineLine:
        ctx.bestLineMaterialGain === 0
          ? 'the engine line nets no material: captures in it are exchanges or are won back'
          : ctx.bestLineMaterialGain > 0
            ? `the engine line nets you ${ctx.bestLineMaterialGain} pawn${ctx.bestLineMaterialGain === 1 ? '' : 's'} worth of material`
            : `the engine line gives back ${-ctx.bestLineMaterialGain} pawn${ctx.bestLineMaterialGain === -1 ? '' : 's'} worth of material (for other gains)`,
      opponentThreatsIfIgnored: facts.threats,
      hangingPieces: ctx.hangingPieces.map((p) => `${colorName(p.color)} ${PIECE_NAMES[p.piece]} on ${p.square} — undefended; the engine's best move captures it and the line keeps the material`),
      yourPiecesUnderAttack: ctx.piecesUnderAttack.map(
        (p) => `${PIECE_NAMES[p.piece]} on ${p.square} (${p.attackers} attacker(s), ${p.defenders} defender(s))`,
      ),
      opponentPiecesUnderAttack: position.loosePieces
        .filter((p) => p.color === opponent)
        .map((p) => `${PIECE_NAMES[p.piece]} on ${p.square} (${p.attackers} attacker(s), ${p.defenders} defender(s))`),
      checksAvailable: position.checks,
      mateInOneAvailable: position.mateInOne,
      castlingAvailableNow: position.castlingMoves,
      enPassantAvailable: position.enPassantMoves,
      promotionsAvailable: position.promotionMoves,
      development: { you: developmentInWords(developmentFacts(facts.fen, player)), opponent: developmentInWords(developmentFacts(facts.fen, opponent)) },
      pawnStructure: { player: position.pawns[player], opponent: position.pawns[opponent] },
      kingSafety: { player: position.kings[player], opponent: position.kings[opponent] },
    },
    movesYouMayName: {
      yourLegalMoves: [...ctx.playerLegalSan].sort(),
      opponentIdeas,
    },
    note: 'Pieces "under attack" are a static count, not a calculation: whether a capture is actually good is decided only by the engine lines.',
  };

  const levelRules = `Level rules: ${policy.style}\n\n${policy.revealBestMove ? FIELD_RULES.reveal(facts.bestMove.san) : FIELD_RULES.hide(facts.bestMove.san, policy.showCandidateLines)}`;

  let user = `${levelRules}\n\nVerified data (JSON):\n${JSON.stringify(data, null, 1)}`;
  if (retry && retry.failures.length > 0) user += `\n\n${retryInstructions(retry)}`;
  return { system: SYSTEM_RULES, user };
}

/** Specific, structured feedback for the second attempt (never internal stack traces or secrets). */
export function retryInstructions(retry: RetryFeedback): string {
  const problems = retry.failures.slice(0, 8).map((f) => `- ${f.field ? `[${f.field}] ` : ''}${f.message}`);
  const advice = [...new Set(retry.failures.map((f) => RULE_ADVICE[f.rule]))].map((a) => `- ${a}`);
  const previous = retry.previous && typeof retry.previous === 'object' ? JSON.stringify(retry.previous) : null;
  return [
    "ChessPal's fact checker rejected your previous answer. Problems found:",
    ...problems,
    '',
    'How to fix it:',
    ...advice,
    '- Keep everything that was correct. Change only the sentences with problems; if a claim cannot be supported by the verified data, remove it rather than rephrasing it.',
    ...(previous ? ['', 'Your previous answer (for reference):', previous] : []),
  ].join('\n');
}
