// Shared builders for server tests (not imported by production code).
import type { TutorNarrative, TutorRequest } from '../src/shared/tutorProtocol.js';

/** 1.e4 e5 — White (the player) to move; engine data shaped like real Stockfish output. */
export function sampleRequest(overrides: Partial<TutorRequest> = {}): TutorRequest {
  return {
    skill: 'beginner',
    playerColor: 'w',
    moves: ['e2e4', 'e7e5'],
    analysis: {
      depth: 18,
      lines: [
        { multipv: 1, depth: 18, score: { kind: 'cp', value: 32 }, pv: ['g1f3', 'b8c6', 'f1b5', 'a7a6'] },
        { multipv: 2, depth: 18, score: { kind: 'cp', value: 25 }, pv: ['b1c3', 'g8f6', 'f2f4'] },
        { multipv: 3, depth: 18, score: { kind: 'cp', value: 20 }, pv: ['f1c4', 'g8f6', 'd2d3'] },
      ],
    },
    lastMove: {
      before: {
        depth: 18,
        lines: [
          { multipv: 1, depth: 18, score: { kind: 'cp', value: 35 }, pv: ['e2e4', 'e7e5', 'g1f3'] },
          { multipv: 2, depth: 18, score: { kind: 'cp', value: 30 }, pv: ['d2d4', 'd7d5', 'c2c4'] },
        ],
      },
      after: { depth: 18, score: { kind: 'cp', value: -35 } },
    },
    ...overrides,
  };
}

/** A narrative that should pass the fact checker for sampleRequest() at beginner level. */
export function goodNarrative(overrides: Partial<TutorNarrative> = {}): TutorNarrative {
  return {
    summary: 'Both sides have pushed a central pawn and the position is balanced.',
    lastMoveExplanation: 'Your first move grabbed space in the centre and opened lines for your queen and bishop.',
    opponentIdea: 'Black mirrored your move to fight for the centre.',
    guidance: 'Play Nf3: develop a knight and attack the pawn on e5.',
    bestMoveExplanation: 'Nf3 develops a piece toward the centre and immediately attacks the pawn on e5, so Black must defend it, for example with Nc6.',
    themes: ['development', 'center-control'],
    caveat: null,
    ...overrides,
  };
}
