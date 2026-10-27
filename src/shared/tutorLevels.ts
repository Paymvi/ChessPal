// Player experience levels and how much help the tutor gives at each one.
// The policy is deterministic: it decides what the UI reveals and what the
// language model is asked to write. The model never decides this itself.

export const SKILL_LEVELS = ['new', 'beginner', 'intermediate', 'advanced'] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

export interface SkillPolicy {
  label: string;
  rating: string;
  description: string;
  /** Show the engine's best move immediately (otherwise behind a "Show best move" button). */
  revealBestMove: boolean;
  /** Show the numeric evaluation (e.g. +0.80). */
  showEvaluation: boolean;
  /** Show engine candidate lines. */
  showCandidateLines: boolean;
  /** Writing guidance passed to the language model. */
  style: string;
}

export const SKILL_POLICIES: Record<SkillLevel, SkillPolicy> = {
  new: {
    label: 'New to chess',
    rating: 'just learning the moves',
    description: 'Step-by-step help: the best move, what it does, and any new ideas explained simply.',
    revealBestMove: true,
    showEvaluation: false,
    showCandidateLines: false,
    style:
      'The player has just learned how the pieces move. Use plain words, short sentences and no jargon; ' +
      'if you must use a chess term (fork, pin, castling, development), explain it in a few words. ' +
      'Tell them the recommended move directly, say what that piece does on its new square, and what danger (if any) it stops.',
  },
  beginner: {
    label: 'Beginner',
    rating: 'about 400–1000',
    description: 'Clear recommendations with the reasoning behind them.',
    revealBestMove: true,
    showEvaluation: false,
    showCandidateLines: false,
    style:
      'The player knows the rules and basic ideas. Recommend the move directly, explain the main reason in simple terms, ' +
      'name the tactical or strategic idea, and point out the opponent threat if there is one. Light terminology is fine.',
  },
  intermediate: {
    label: 'Intermediate',
    rating: 'about 1000–1600',
    description: 'Hints about what to look for; the engine move stays hidden until you ask.',
    revealBestMove: false,
    showEvaluation: true,
    showCandidateLines: false,
    style:
      'The player is a club-level learner. In "guidance", do NOT name the best move — instead point to the area of the board, ' +
      'the piece or the idea to examine, and any opponent threat. Put the actual best-move explanation only in "bestMoveExplanation" ' +
      '(the app hides it until the player asks). Use normal chess terminology without defining it.',
  },
  advanced: {
    label: 'Advanced',
    rating: 'about 1600+',
    description: 'Concise evaluation, candidate moves and critical factors.',
    revealBestMove: false,
    showEvaluation: true,
    showCandidateLines: true,
    style:
      'The player is strong. Be concise and precise. In "guidance", name the critical factors (king safety, pawn structure, ' +
      'piece activity, concrete threats) and the candidate moves worth comparing without saying which one is best. ' +
      'Keep the best-move discussion in "bestMoveExplanation". Never explain basic concepts.',
  },
};

export const DEFAULT_SKILL: SkillLevel = 'beginner';

export function isSkillLevel(value: unknown): value is SkillLevel {
  return typeof value === 'string' && (SKILL_LEVELS as readonly string[]).includes(value);
}
