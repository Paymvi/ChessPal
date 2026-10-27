// Spoken move announcements via the Web Speech API, with feature detection.
// Unsupported browsers simply get no audio (never an exception).

import { colorName, describeOutcome, PIECE_NAMES, type GameOutcome } from '../shared/chessRules';
import type { PlayedMove } from '../game/gameModel';

export function speechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof window.SpeechSynthesisUtterance === 'function';
}

export function speak(text: string): boolean {
  if (!speechSupported()) return false;
  try {
    // Cancel anything queued so announcements never pile up or arrive late.
    window.speechSynthesis.cancel();
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.rate = 0.9;
    window.speechSynthesis.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export function cancelSpeech(): void {
  if (!speechSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    /* ignore */
  }
}

/** "White knight to f3, check." — plain language for speech and screen readers. */
export function describeMove(move: PlayedMove, outcome: GameOutcome | null): string {
  const who = colorName(move.color);
  let text: string;
  if (move.san.startsWith('O-O-O')) text = `${who} castles queenside`;
  else if (move.san.startsWith('O-O')) text = `${who} castles kingside`;
  else {
    const piece = PIECE_NAMES[move.piece];
    text = move.captured
      ? `${who} ${piece} takes ${PIECE_NAMES[move.captured]} on ${move.to}`
      : `${who} ${piece} to ${move.to}`;
    if (move.promotion) text += `, promotes to ${PIECE_NAMES[move.promotion]}`;
  }
  if (outcome) return `${text}. ${describeOutcome(outcome)}.`;
  if (move.san.endsWith('+')) text += ', check';
  return `${text}.`;
}
