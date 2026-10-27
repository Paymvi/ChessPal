// Cross-checks the language model's explanation against verified engine data.
//
// This cannot prove every English sentence true. It does make the common
// hallucinations — invented moves, a different "best move", pieces on squares
// where none stand, phantom mates, made-up evaluations, spoilers — fail
// validation, which triggers a retry and finally a deterministic fallback.

import { PIECE_NAMES } from '../src/shared/chessRules.js';
import { pieceSquareKeys } from '../src/shared/positionFacts.js';
import { SKILL_POLICIES } from '../src/shared/tutorLevels.js';
import { TUTOR_THEMES, tutorNarrativeSchema, type TutorNarrative, type TutorTheme } from '../src/shared/tutorProtocol.js';
import { extractMoveReferences, movesIn } from './moveReferences.js';
import { normalizeSan, type TutorContext } from './tutorContext.js';

/** Stable identifiers for each fact-check rule (used by diagnostics and the reliability harness). */
export type ValidationRule =
  | 'schema'
  | 'san-unverified'
  | 'san-outside-best-line'
  | 'prose-move'
  | 'false-check'
  | 'material-claim'
  | 'material-gain'
  | 'piece-square'
  | 'mate-distance'
  | 'mate-unsupported'
  | 'numeric-eval'
  | 'spoiler'
  | 'best-move-missing'
  | 'guidance-other-move'
  | 'grade-contradiction';

export interface ValidationFailure {
  rule: ValidationRule;
  field: string | null;
  /** The offending token or phrase, when there is one. */
  token?: string;
  message: string;
}

export type ValidationResult =
  | { ok: true; narrative: TutorNarrative }
  | { ok: false; issues: string[]; failures: ValidationFailure[] };

// "the knight on f3", "your light-squared bishop on c4", "a bishop on h5". Up to two
// adjectives may sit between the determiner and the piece; without a determiner the
// match starts at the piece name (so filler words can never swallow an "a").
const PIECE_ON_SQUARE_RE =
  /\b(?:(an?|the|your|my|our|his|her|their|white's|black's|opponent's|enemy|whose)\s+(?:[\w-]+\s+){0,2}?)?(king|queen|rook|bishop|knight|pawn)\s+on\s+([a-h][1-8])\b/gi;
const BISHOP_COLOUR_RE = /\b(light|dark)[- ]squared?\s+bishops?\s+(?:on|from)\s+([a-h][1-8])\b/gi;
const PLACEMENT_VERB_BEFORE = /\b(?:place|places|placing|put|puts|putting|bring|brings|bringing|post|posts|plant|plants|reroute|reroutes|rerouting|land|lands|get|gets)\s+$/i;
const MATE_IN_RE = /\bmate\s+in\s+(\d+)\b/gi;
const MATE_WORD_RE = /\b(check)?mate\b|\bmating\b/i;
// Explicit denials ("there is no forced mate", "no immediate capture or mate is forced",
// "Black does not threaten mate") are not mate claims. Only a whitelist of noun-phrase words
// may sit between the negator and the mate word, so "no defence against mate", "nothing can
// stop mate", "no piece defends f7 so mate…" and "not just a check but mate" stay claims.
const DENIAL_FILLER =
  '(?:a|any|an|immediate|forced|forcing|direct|real|quick|current|obvious|clear|concrete|serious|imminent|tactical|capture|captures|check|checks|tactic|tactics|threat|threats|or|threaten|threatens|threatening|danger|sequence)';
const MATE_DENIAL_RE = new RegExp(
  `\\b(?:no|not|without|nor)(?:\\s+${DENIAL_FILLER}){0,4}\\s+(?:check)?mat(?:e|ing)(?:\\s+(?:threats?|ideas?|danger|attacks?|nets?|patterns?|sequences?))?\\b`,
  'gi',
);
// "you are a pawn up", "Black has an extra piece", "White is ahead in material" — present tense only
// ("after Nxe5 you would be a pawn up" describes a line and is not matched).
const MATERIAL_CLAIM_RE =
  /\b(?:you are|you're|white is|black is|(?:white|black|you) (?:has|have))\s+(?:now\s+|already\s+|currently\s+)?(?:(?:a|an|one|two|three)\s+(?:extra\s+)?(?:pawns?|pieces?|exchange)\s+(?:up|ahead)|(?:up|ahead)\s+(?:by\s+)?(?:a|an|one|two|three)\s+(?:pawns?|pieces?)|ahead\s+(?:in|on)\s+material|(?:an?|one|two)\s+extra\s+(?:pawns?|pieces?)|(?:a\s+)?material\s+(?:advantage|edge|lead))\b/i;
// "wins a pawn", "winning the queen", "wins material", "nets the exchange", "wins a central pawn".
// Not matched: "wins time/space/a tempo", "regains", "trades".
const MATERIAL_WIN_RE =
  /\b(?:wins?|winning|won|nets|netting|grabs?|grabbing)\s+(?:back\s+)?(?:(a|an|the|one|two|three|some|extra|decisive|more|free)\s+)?(?:(?:extra|central|free|whole|full|clean|undefended)\s+)?(material|pawns?|pieces?|knight|bishop|rook|queen|exchange)\b/gi;
// Possessives ("Black's queen") are not subjects.
const SUBJECT_RE = /\b(?:you|it|this|that|black|white|opponent|they|he|she|otherwise|if you (?:don't|do not|ignore))\b(?!['’]s)/gi;
const OPPONENT_SUBJECT_RE = /^(?:black|white|opponent|they|he|she|otherwise|if you (?:don't|do not|ignore))$/i;
// "does not win", "rather than win", "stops ...Bxc3 from winning a piece" (a prevented gain).
const NEGATED_GAIN_RE = /\b(?:not|n't|never|no|rather\s+than|instead\s+of|without|than\s+to)\s+(?:\w+\s+){0,4}$|\bfrom\s+$/i;
// An explicitly temporary gain is an accurate description of a pawn the line wins back.
const TEMPORARY_GAIN_RE = /^(?:\s+\w+){0,3}?\s+(?:temporarily|momentarily|briefly|for\s+(?:now|a\s+moment|a\s+while|the\s+moment))\b/i;
const MATERIAL_UNITS: Record<string, number> = { pawn: 1, piece: 3, knight: 3, bishop: 3, rook: 5, queen: 9, exchange: 2, material: 1 };

function claimedMaterial(quantity: string | undefined, what: string): number {
  const unit = MATERIAL_UNITS[what.toLowerCase().replace(/s$/, '')] ?? 1;
  const q = quantity?.toLowerCase();
  if (q === 'decisive') return Math.max(unit, 3); // "wins decisive material" means at least a piece
  const n = q === 'two' ? 2 : q === 'three' ? 3 : 1;
  return unit * n;
}
const NUMERIC_EVAL_RE = /(?<![\w-])[+\-−]\s?\d+(?:\.\d+)?\b|\bcentipawns?\b/i;
const RANKING_WORDS_RE = /\b(best|strongest|top|engine|stockfish|prefer\w*|recommend\w*|clearly|winning|only good)\b/i;
const NEGATED_BLUNDER_RE = /\b(?:not|no|never|wasn't|isn't|avoid(?:s|ed|ing)?|without)\s+(?:a\s+|any\s+)?blunder/gi;

const PIECE_LETTER: Record<string, string> = Object.fromEntries(
  Object.entries(PIECE_NAMES).map(([letter, name]) => [name, letter]),
);

/** Normalised SAN of the moves mentioned in `text` (piece designators such as "your Nf3 knight" excluded). */
export function extractSanTokens(text: string): string[] {
  return movesIn(text);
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
      return ctx.hangingPieces.length > 0;
    case 'piece-under-attack':
      return ctx.piecesUnderAttack.length > 0;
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

/** Colour a possessive points at, from the player's point of view. */
function colorOf(word: string | undefined, ctx: TutorContext): 'w' | 'b' | null {
  if (!word) return null;
  const w = word.toLowerCase();
  const player = ctx.request.playerColor;
  const opponent = player === 'w' ? 'b' : 'w';
  if (w === 'your' || w === 'my' || w === 'our') return player;
  if (w === "opponent's" || w === 'enemy') return opponent;
  if (w === "white's") return 'w';
  if (w === "black's") return 'b';
  return null;
}

/** Themes are labels, not claims: tidy them instead of failing the whole explanation. */
function tidyThemes(raw: unknown): unknown {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as { themes?: unknown }).themes)) return raw;
  const known = TUTOR_THEMES as readonly unknown[];
  const themes = [...new Set((raw as { themes: unknown[] }).themes)].filter((t) => known.includes(t));
  return { ...raw, themes: themes.slice(0, 5) };
}

export function validateNarrative(raw: unknown, ctx: TutorContext): ValidationResult {
  const parsed = tutorNarrativeSchema.safeParse(tidyThemes(raw));
  if (!parsed.success) {
    const failures = parsed.error.issues.slice(0, 5).map(
      (i): ValidationFailure => ({ rule: 'schema', field: i.path.join('.') || null, message: `${i.path.join('.') || 'response'}: ${i.message}` }),
    );
    return { ok: false, issues: failures.map((f) => f.message), failures };
  }
  const narrative: TutorNarrative = { ...parsed.data };
  const failures: ValidationFailure[] = [];
  const fail = (rule: ValidationRule, field: string | null, message: string, token?: string) => failures.push({ rule, field, message, token });
  const policy = SKILL_POLICIES[ctx.request.skill];
  const bestSan = normalizeSan(ctx.facts.bestMove.san);
  const mentionsBest = (text: string) => mentionsMove(text, bestSan);
  // In the fields whose job is to name the recommended move, a bare token equal to a
  // pawn-push best move ("e5 is the engine's choice") can only mean that move.
  const bestPawnPush = /^[a-h][1-8]$/.test(bestSan) ? new RegExp(`(?<![\\w.-])${bestSan}(?![\\w-])`) : null;
  const namesBest = (text: string) => mentionsBest(text) || Boolean(bestPawnPush?.test(text));

  const currentPieces = pieceSquareKeys(ctx.fen);

  // Nothing to grade → nothing to explain (coerce rather than reject).
  if (!ctx.facts.lastMove) narrative.lastMoveExplanation = null;

  for (const field of FIELD_NAMES) {
    const text = narrative[field];
    if (!text) continue;

    for (const ref of extractMoveReferences(text)) {
      // 1. Every move mentioned must be legal / part of the verified data.
      if (ref.kind === 'move') {
        // "(Bf1 and Ng1)": a piece cannot move to the square it already stands on, so a
        // plain piece token naming a piece that is there right now is a piece name, not a move.
        if (!ctx.allowedSan.has(ref.value) && /^[KQRBN][a-h][1-8]$/.test(ref.value) && currentPieces.has(`${ref.value[0].toLowerCase()}@${ref.value.slice(1)}`)) {
          continue;
        }
        if (!ctx.allowedSan.has(ref.value)) {
          fail('san-unverified', field, `${field} mentions "${ref.raw}", which is not a legal move or part of the verified engine lines`, ref.value);
        } else if ((ref.mark === '+' && !ctx.checkingSan.has(ref.value)) || (ref.mark === '#' && !ctx.matingSan.has(ref.value))) {
          fail('false-check', field, `${field} writes "${ref.raw}${ref.mark}", but that move does not give ${ref.mark === '#' ? 'checkmate' : 'check'}`, ref.value);
        } else if (field === 'bestMoveExplanation' && !ctx.bestMoveFieldSan.has(ref.value)) {
          fail('san-outside-best-line', field, `bestMoveExplanation mentions "${ref.raw}", which is not part of the engine's recommended line or candidates`, ref.value);
        }
      }
      // 1b. "move the bishop from c1 to g5" must be a move that is actually possible.
      if (ref.kind === 'prose-move' && !ctx.proseMoves.has(ref.value)) {
        fail('prose-move', field, `${field} describes "${ref.raw}", which is not a legal move in any position under discussion`, ref.raw);
      }
      // 2a. "your Nf3 knight" names a piece: it must stand there. ("Black's Nb4 lets you…" can also
      //     be read as the verified engine move Nb4 — reject only if neither reading is true.)
      const asMove = ref.piece && ref.to && !ref.pieceNounAfter ? `${ref.piece.toUpperCase()}${ref.to}` : '';
      if (ref.kind === 'designator' && !ctx.pieceSquares.has(ref.value) && !ctx.allowedSan.has(asMove)) {
        fail('piece-square', field, `${field} refers to "${ref.raw}", but there is no such piece on that square`, ref.raw);
      }
    }

    // 2b. "the knight on f3" must refer to a piece that actually stands there in a discussed position.
    //     "a bishop on h5" (indefinite: a hypothetical placement) must at least be reachable by a legal move.
    for (const m of text.matchAll(PIECE_ON_SQUARE_RE)) {
      const determiner = m[1]?.toLowerCase();
      const pieceName = m[2].toLowerCase();
      const square = m[3].toLowerCase();
      const letter = PIECE_LETTER[pieceName];
      // "later place the knight on d5" is a plan (a move), not a claim about where it stands now.
      const placement = PLACEMENT_VERB_BEFORE.test(text.slice(Math.max(0, m.index - 24), m.index));
      // "…while the knight on d5 would be strong" is hypothetical too.
      const hypothetical = /^\s+(?:would|could|might)\b/i.test(text.slice(m.index + m[0].length, m.index + m[0].length + 12));
      if (determiner === 'a' || determiner === 'an' || placement || hypothetical) {
        if (!ctx.pieceSquares.has(`${letter}@${square}`) && !ctx.proseMoves.has(`${letter}:*:${square}`)) {
          fail('piece-square', field, `${field} imagines a ${pieceName} on ${square}, but no ${pieceName} is there or can get there`, m[0]);
        }
        continue;
      }
      const color = colorOf(determiner, ctx);
      const known = color ? ctx.coloredPieceSquares.has(`${color}:${letter}@${square}`) : ctx.pieceSquares.has(`${letter}@${square}`);
      if (!known) {
        const who = color ? `${color === 'w' ? 'White' : 'Black'} ` : '';
        fail('piece-square', field, `${field} refers to a ${who}${pieceName} on ${square}, but there is none`, m[0]);
      }
    }

    // 2c. "your light-squared bishop on c1": the square's colour is a fact (c1 is dark).
    for (const m of text.matchAll(BISHOP_COLOUR_RE)) {
      const square = m[2].toLowerCase();
      const dark = ('abcdefgh'.indexOf(square[0]) + Number(square[1])) % 2 === 1;
      if ((m[1].toLowerCase() === 'dark') !== dark) {
        fail('piece-square', field, `${field} calls the bishop on ${square} ${m[1].toLowerCase()}-squared, but ${square} is a ${dark ? 'dark' : 'light'} square`, m[0]);
      }
    }

    // 3. No invented mates.
    for (const m of text.matchAll(MATE_IN_RE)) {
      if (!ctx.mateDistances.has(Number(m[1]))) fail('mate-distance', field, `${field} claims "mate in ${m[1]}", which the engine did not report`, m[0]);
    }
    const mateWord = text.replace(MATE_DENIAL_RE, ' ').match(MATE_WORD_RE);
    if (mateWord && !ctx.hasMateEvidence) {
      fail('mate-unsupported', field, `${field} talks about checkmate, but no mate exists in the verified data`, mateWord[0]);
    }

    // 3b. Present-tense material claims must match the verified material count.
    const material = text.match(MATERIAL_CLAIM_RE);
    if (material && ctx.facts.materialBalance === 0) {
      fail('material-claim', field, `${field} says "${material[0]}", but material is level`, material[0]);
    }

    // 3c. "Nxe5 wins a pawn" / "winning the queen": the engine's best line must actually net that much.
    if (field === 'guidance' || field === 'bestMoveExplanation') {
      for (const m of text.matchAll(MATERIAL_WIN_RE)) {
        const sentence = text.slice(0, m.index).split(/[.;:!?]/).pop() ?? '';
        const clause = sentence.split(',').pop() ?? '';
        // Whose gain is it? The nearest subject before the verb decides ("Black can play Rxg6, winning material").
        const subjects = [...sentence.matchAll(SUBJECT_RE)];
        if (subjects.length > 0 && OPPONENT_SUBJECT_RE.test(subjects[subjects.length - 1][0])) continue;
        if (NEGATED_GAIN_RE.test(clause)) continue; // "it does not win material", "rather than a tactic that wins material"
        if (TEMPORARY_GAIN_RE.test(text.slice(m.index + m[0].length, m.index + m[0].length + 40))) continue; // "wins a pawn temporarily"
        if (/\b(?:temporarily|momentarily|briefly)\s+$/i.test(clause)) continue; // "temporarily wins a pawn"
        if (/\b(?:whether|if)\b/i.test(clause)) continue; // "see whether you win material" is a question, not a claim
        // "a quiet, winning pawn advance": adjectival "winning" before a noun phrase.
        if (/^winning/i.test(m[0]) && /^\s+(?:advance|push|break|structure|play|chances|position|attack|race|majority|ending|endgame|plan|idea)\b/i.test(text.slice(m.index + m[0].length))) continue;
        if (/^winning/i.test(m[0]) && /\b(?:your|my|our|his|her|their|a|the|this|that)\s+$/i.test(clause)) continue; // "your winning pawn"
        const claimed = claimedMaterial(m[1], m[2]);
        // Pawn counts are exact; a piece "won for" a lesser piece still nets most of its value
        // ("wins the queen for a knight" = +6), but an even trade never counts as winning.
        const required = /pawn/i.test(m[2]) ? claimed : claimed >= 9 ? 4 : claimed >= 5 ? 3 : claimed >= 3 ? 2 : claimed;
        if (ctx.bestLineMaterialGain < required) {
          fail(
            'material-gain',
            field,
            `${field} says the move "${m[0]}", but along the engine's line you net ${ctx.bestLineMaterialGain > 0 ? `only ${ctx.bestLineMaterialGain}` : 'no'} material`,
            m[0],
          );
        }
      }
    }

    // 4. Evaluations come from the engine and are displayed by the app.
    const numeric = text.match(NUMERIC_EVAL_RE);
    if (numeric) fail('numeric-eval', field, `${field} states a numeric evaluation; numbers are shown by the app, not written by the tutor`, numeric[0]);
  }

  // 5. Spoiler control for levels that hide the engine move.
  if (!policy.revealBestMove) {
    for (const field of ['summary', 'guidance', 'opponentIdea'] as const) {
      const text = narrative[field];
      if (!text || !mentionsBest(text)) continue;
      if (field === 'guidance' && policy.showCandidateLines && isNeutralCandidateList(text, bestSan, ctx)) continue;
      fail('spoiler', field, `${field} reveals the best move ${ctx.facts.bestMove.san}; at this level it must stay hidden`, bestSan);
    }
  }

  // 6. The recommendation must be Stockfish's.
  if (policy.revealBestMove && !namesBest(narrative.bestMoveExplanation)) {
    fail('best-move-missing', 'bestMoveExplanation', `bestMoveExplanation must explain the engine's best move ${ctx.facts.bestMove.san}`);
  }
  if (policy.revealBestMove && !namesBest(narrative.guidance)) {
    // Only the player's own legal moves can be a recommendation; history and opponent ideas are not.
    const recommended = movesIn(narrative.guidance).filter((s) => ctx.playerLegalSan.has(s));
    if (recommended.length > 0) {
      fail('guidance-other-move', 'guidance', `guidance recommends ${recommended.join(', ')} instead of the engine's best move ${ctx.facts.bestMove.san}`, recommended[0]);
    }
  }

  // 7. Last-move wording must not contradict the deterministic classification.
  const lm = ctx.facts.lastMove;
  if (lm && narrative.lastMoveExplanation) {
    const text = narrative.lastMoveExplanation;
    if (['best', 'excellent', 'good', 'forced'].includes(lm.classification) && /\bblunder/i.test(text.replace(NEGATED_BLUNDER_RE, ' '))) {
      fail('grade-contradiction', 'lastMoveExplanation', `lastMoveExplanation calls a "${lm.classification}" move a blunder`, 'blunder');
    }
    if (['mistake', 'blunder'].includes(lm.classification) && /\b(excellent|brilliant|great move|strong move)\b/i.test(text)) {
      fail('grade-contradiction', 'lastMoveExplanation', `lastMoveExplanation praises a move classified as a ${lm.classification}`);
    }
  }

  if (failures.length > 0) {
    const unique = failures.filter((f, i) => failures.findIndex((g) => g.message === f.message) === i);
    return { ok: false, issues: unique.slice(0, 8).map((f) => f.message), failures: unique };
  }

  // Themes the data cannot back up are dropped silently (labels, not claims).
  narrative.themes = narrative.themes.filter((t) => themeSupported(t, ctx));
  return { ok: true, narrative };
}

/** True if `text` names `san` as a move ("Play d4", "Nf3", "O-O") or, for castling, in words ("castle kingside"). */
function mentionsMove(text: string, san: string): boolean {
  return extractMoveReferences(text).some((r) => (r.kind === 'move' || r.kind === 'castle') && r.value === san);
}

/**
 * Advanced players are shown candidate moves to compare. Naming the best move
 * in "guidance" is allowed only inside a neutral list: every sentence that
 * names it also names at least one other engine candidate and uses no ranking words.
 */
function isNeutralCandidateList(text: string, bestSan: string, ctx: TutorContext): boolean {
  const candidates = new Set(ctx.candidates.map((c) => normalizeSan(c.san)));
  if (candidates.size < 2) return false;
  return text
    .split(/(?<=[.!?;])\s+/)
    .filter((sentence) => mentionsMove(sentence, bestSan))
    .every((sentence) => {
      const named = new Set(movesIn(sentence).filter((s) => candidates.has(s)));
      named.add(bestSan);
      return named.size >= 2 && !RANKING_WORDS_RE.test(sentence);
    });
}
