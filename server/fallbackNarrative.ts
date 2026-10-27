// Deterministic tutor text built only from verified facts. Used when the
// language model is not configured, unavailable, or fails validation twice.
// Less eloquent than the AI tutor, but it cannot hallucinate.

import { Chess } from 'chess.js';
import { CLASSIFICATION_LABELS } from '../src/shared/classification.js';
import { PIECE_NAMES } from '../src/shared/chessRules.js';
import { SKILL_POLICIES } from '../src/shared/tutorLevels.js';
import type { TutorNarrative, TutorTheme } from '../src/shared/tutorProtocol.js';
import { describeMove } from '../src/shared/moveFacts.js';
import type { TutorContext } from './tutorContext.js';

function describeBestMove(ctx: TutorContext): { piece: string; capture: string | null; check: boolean; mate: boolean; castle: boolean; promotion: string | null } {
  const chess = new Chess(ctx.fen);
  const uci = ctx.facts.bestMove.uci;
  const move = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return {
    piece: PIECE_NAMES[move.piece],
    capture: move.captured ? PIECE_NAMES[move.captured] : null,
    check: move.san.endsWith('+'),
    mate: move.san.endsWith('#'),
    castle: move.isKingsideCastle() || move.isQueensideCastle(),
    promotion: move.promotion ? PIECE_NAMES[move.promotion] : null,
  };
}

function materialSentence(balance: number): string {
  if (balance === 0) return 'Material is level.';
  const amount = Math.abs(balance);
  const unit = amount === 1 ? 'pawn' : 'pawns';
  return balance > 0 ? `You are ahead by ${amount} ${unit} worth of material.` : `You are behind by ${amount} ${unit} worth of material.`;
}

export function buildFallbackNarrative(ctx: TutorContext): TutorNarrative {
  const { facts, position } = ctx;
  const policy = SKILL_POLICIES[ctx.request.skill];
  const best = describeBestMove(ctx);
  const themes = new Set<TutorTheme>();

  const summaryParts = [`${facts.evaluationText}.`, materialSentence(facts.materialBalance)];
  if (facts.inCheck) summaryParts.push('Your king is in check.');
  const summary = summaryParts.join(' ');

  let lastMoveExplanation: string | null = null;
  if (facts.lastMove) {
    const lm = facts.lastMove;
    const label = CLASSIFICATION_LABELS[lm.classification];
    if (lm.classification === 'best') lastMoveExplanation = `${lm.san} was Stockfish's top choice.`;
    else if (lm.classification === 'forced') lastMoveExplanation = `${lm.san} was your only legal move.`;
    else {
      lastMoveExplanation = `${lm.san}: ${label}.`;
      if (lm.bestAlternative) lastMoveExplanation += ` Stockfish preferred ${lm.bestAlternative}.`;
      if (lm.missedMate) lastMoveExplanation += ' There was a forced checkmate available.';
      if (lm.allowedMate) lastMoveExplanation += ' It allows your opponent a forced checkmate.';
    }
  }

  const opponentIdea = facts.threats.length > 0 ? `${facts.threats[0]}.` : null;
  if (facts.threats.length > 0) themes.add('threat');

  const traits: string[] = [];
  if (best.mate) {
    traits.push('it delivers checkmate');
    themes.add('checkmate');
  } else if (best.check) {
    traits.push('it gives check');
    themes.add('check');
  }
  if (best.capture) {
    traits.push(`it captures a ${best.capture}`);
    themes.add('material');
  }
  if (best.castle) {
    traits.push('it castles your king to safety');
    themes.add('castling');
  }
  if (best.promotion) {
    traits.push(`it promotes a pawn to a ${best.promotion}`);
    themes.add('promotion');
  }
  const quiet = describeMove(ctx.fen, facts.bestMove.uci);
  if (quiet && traits.length === 0) {
    if (quiet.developsMinorPiece) {
      traits.push(`it develops your ${PIECE_NAMES[quiet.piece]}`);
      themes.add('development');
    }
    if (quiet.occupiesCenter && quiet.piece === 'p') {
      traits.push('it puts a pawn in the centre');
      themes.add('center-control');
    }
    const lines = quiet.opensLinesFor.filter((p) => p.piece !== 'r');
    if (quiet.piece === 'p' && lines.length > 0) traits.push(`it opens lines for your ${lines.map((p) => `${PIECE_NAMES[p.piece]} on ${p.square}`).join(' and ')}`);
    if (quiet.newlyAttacks.length > 0) traits.push(`it attacks the ${quiet.newlyAttacks.map((p) => `${PIECE_NAMES[p.piece]} on ${p.square}`).join(' and ')}`);
  }

  let guidance: string;
  if (policy.revealBestMove) {
    guidance = `Stockfish recommends ${facts.bestMove.san}.`;
  } else {
    const hint = [`Look for a strong ${best.piece} move`];
    if (best.capture) hint.push('that wins something');
    if (best.check) hint.push('with check');
    guidance = `${hint.join(' ')}.`;
    if (facts.threats.length > 0) guidance += ' Make sure you deal with your opponent\'s threat.';
  }

  const line = ctx.candidates[0].lineSan.slice(0, 5).join(' ');
  let bestMoveExplanation = `Stockfish's top move is ${facts.bestMove.san}`;
  bestMoveExplanation += traits.length > 0 ? ` — ${traits.join(', ')}.` : '. The reason is mainly positional rather than an immediate tactic.';
  if (traits.length > 0 && !best.capture && !best.check && !best.mate && facts.threats.length === 0) {
    bestMoveExplanation += ' There is no immediate tactic; it is a quiet, positional choice.';
  }
  if (line) bestMoveExplanation += ` Expected continuation: ${line}.`;

  if (position.phase === 'opening' && !best.capture && !best.check) themes.add('development');
  // "Hanging" only when the engine's best move actually wins the undefended piece.
  if (ctx.hangingPieces.length > 0) themes.add('hanging-piece');
  if (ctx.piecesUnderAttack.length > 0) themes.add('piece-under-attack');

  return {
    summary,
    lastMoveExplanation,
    opponentIdea,
    guidance,
    bestMoveExplanation,
    themes: [...themes].slice(0, 5),
    caveat: null,
  };
}
