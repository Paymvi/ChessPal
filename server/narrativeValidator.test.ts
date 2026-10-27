import { describe, expect, it } from 'vitest';
import { extractSanTokens, validateNarrative } from './narrativeValidator';
import { buildTutorContext } from './tutorContext';
import { goodNarrative, sampleRequest } from './testHelpers';

const ctx = (skill: 'new' | 'beginner' | 'intermediate' | 'advanced' = 'beginner') => buildTutorContext(sampleRequest({ skill }));

function issuesFor(narrative: unknown, skill: 'new' | 'beginner' | 'intermediate' | 'advanced' = 'beginner'): string[] {
  const r = validateNarrative(narrative, ctx(skill));
  return r.ok ? [] : r.issues;
}

describe('SAN token extraction', () => {
  it('finds piece moves, captures, castling and promotions but not bare squares', () => {
    expect(extractSanTokens('Play Nf3, then O-O; avoid Qxf7+ and exd5. The pawn on e4 and e8=Q#')).toEqual([
      'Nf3',
      'O-O',
      'Qxf7',
      'exd5',
      'e8=Q',
    ]);
    expect(extractSanTokens('Knights belong in the centre (Nbd2 is fine).')).toEqual(['Nbd2']);
  });
});

describe('fact checker', () => {
  it('accepts a correct, grounded explanation', () => {
    const r = validateNarrative(goodNarrative(), ctx());
    expect(r.ok).toBe(true);
  });

  it('rejects malformed output (schema)', () => {
    expect(issuesFor({ summary: 'hi' })[0]).toMatch(/lastMoveExplanation|guidance|bestMoveExplanation|themes/);
    expect(issuesFor('not json')).not.toHaveLength(0);
    expect(issuesFor(goodNarrative({ summary: '' }))).not.toHaveLength(0);
    expect(issuesFor(goodNarrative({ guidance: 'x'.repeat(601) }))).not.toHaveLength(0);
  });

  it('tidies theme labels instead of rejecting the explanation (labels are not claims)', () => {
    // Baseline: 129 of 184 first-attempt rejections were only "more than 5 themes".
    const r = validateNarrative(
      goodNarrative({ themes: ['development', 'center-control', 'development', 'made-up-theme' as never, 'tempo', 'space', 'initiative', 'piece-activity'] }),
      ctx(),
    );
    expect(r.ok).toBe(true);
    expect(r.ok && r.narrative.themes).toEqual(['development', 'center-control', 'tempo', 'space', 'initiative']);
  });

  it('rejects an invented / illegal move', () => {
    const issues = issuesFor(goodNarrative({ summary: 'White can win at once with Qxf7.' }));
    expect(issues.join()).toMatch(/Qxf7/);
  });

  it('rejects recommending a different move than Stockfish', () => {
    // Nc3 is legal and a candidate, but it is not the engine's best move.
    const issues = issuesFor(goodNarrative({ guidance: 'Play Nc3 to develop.', bestMoveExplanation: 'Nc3 is best because it develops.' }));
    expect(issues.join()).toMatch(/best move Nf3/);
  });

  it('rejects moves in the best-move explanation that are outside the engine line', () => {
    const issues = issuesFor(goodNarrative({ bestMoveExplanation: 'Nf3 prepares Qh5 next.' }));
    expect(issues.join()).toMatch(/Qh5/);
  });

  it('rejects pieces on squares where none stand', () => {
    const issues = issuesFor(goodNarrative({ opponentIdea: 'Black wants to use the bishop on c5 to attack f2.' }));
    expect(issues.join()).toMatch(/bishop on c5/);
  });

  it('accepts pieces on squares along the engine line', () => {
    expect(issuesFor(goodNarrative({ bestMoveExplanation: 'Nf3 develops; after Nc6 the knight on c6 defends e5.' }))).toEqual([]);
  });

  it('rejects phantom checkmates and invented mate distances', () => {
    expect(issuesFor(goodNarrative({ opponentIdea: 'Black threatens checkmate.' })).join()).toMatch(/checkmate/);
    expect(issuesFor(goodNarrative({ summary: 'White has mate in 3.' })).join()).toMatch(/mate in 3/);
  });

  it('rejects numeric evaluations written by the model', () => {
    expect(issuesFor(goodNarrative({ summary: 'White is +0.32, slightly better.' })).join()).toMatch(/numeric evaluation/);
    expect(issuesFor(goodNarrative({ summary: 'White is ahead by 30 centipawns.' })).join()).toMatch(/numeric evaluation/);
  });

  it('hides the best move from intermediate/advanced guidance (spoiler control)', () => {
    const spoiler = goodNarrative({ guidance: 'Play Nf3 now.' });
    expect(issuesFor(spoiler, 'intermediate').join()).toMatch(/reveals the best move/);
    expect(issuesFor(spoiler, 'advanced').join()).toMatch(/reveals the best move/);
    const hint = goodNarrative({ guidance: 'Look for a developing move that puts pressure on e5.' });
    expect(issuesFor(hint, 'intermediate')).toEqual([]);
  });

  it('requires beginner explanations to name the engine move', () => {
    const issues = issuesFor(goodNarrative({ bestMoveExplanation: 'Developing a knight is good.' }), 'new');
    expect(issues.join()).toMatch(/must explain the engine's best move Nf3/);
  });

  it('rejects wording that contradicts the move classification', () => {
    const issues = issuesFor(goodNarrative({ lastMoveExplanation: 'That was a blunder that gave away the centre.' }));
    expect(issues.join()).toMatch(/blunder/);
  });

  it('drops themes the data cannot support instead of failing', () => {
    const r = validateNarrative(goodNarrative({ themes: ['development', 'checkmate', 'en-passant', 'promotion'] }), ctx());
    expect(r.ok && r.narrative.themes).toEqual(['development']);
  });

  it('nulls a last-move explanation when there is no graded move', () => {
    const noLast = buildTutorContext(sampleRequest({ lastMove: null }));
    const r = validateNarrative(goodNarrative(), noLast);
    expect(r.ok && r.narrative.lastMoveExplanation).toBeNull();
  });
});
