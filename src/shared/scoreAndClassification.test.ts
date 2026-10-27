import { describe, expect, it } from 'vitest';
import { classifyMove } from './classification';
import { describeScore, formatScore, negateScore, scoreForColor, scoreToCp, winPercent, type EngineScore } from './score';

const cp = (value: number): EngineScore => ({ kind: 'cp', value });
const mate = (value: number): EngineScore => ({ kind: 'mate', value });

describe('scores', () => {
  it('converts perspective explicitly', () => {
    expect(scoreForColor(cp(50), 'w', 'w')).toEqual(cp(50));
    expect(scoreForColor(cp(50), 'b', 'w')).toEqual(cp(-50));
    expect(negateScore(mate(3))).toEqual(mate(-3));
  });

  it('maps evaluations to win% monotonically and symmetrically', () => {
    expect(winPercent(cp(0))).toBeCloseTo(50);
    expect(winPercent(cp(300))).toBeGreaterThan(winPercent(cp(100)));
    expect(winPercent(cp(200)) + winPercent(cp(-200))).toBeCloseTo(100);
    expect(winPercent(mate(4))).toBe(100);
    expect(winPercent(mate(-4))).toBe(0);
    expect(winPercent(cp(5000))).toBe(winPercent(cp(1000))); // clamped
  });

  it('maps mates beyond the centipawn clamp for loss maths', () => {
    expect(scoreToCp(mate(2))).toBeGreaterThan(scoreToCp(cp(1000)));
    expect(scoreToCp(mate(-2))).toBeLessThan(scoreToCp(cp(-1000)));
  });

  it('formats scores for display', () => {
    expect(formatScore(cp(84))).toBe('+0.84');
    expect(formatScore(cp(-120))).toBe('−1.20');
    expect(formatScore(cp(0))).toBe('0.00');
    expect(formatScore(mate(3))).toBe('M3');
    expect(formatScore(mate(-2))).toBe('−M2');
  });

  it('describes scores in words without an LLM', () => {
    expect(describeScore(cp(10))).toBe('The position is roughly equal');
    expect(describeScore(cp(60))).toBe('You are slightly better');
    expect(describeScore(cp(-150))).toBe('Your opponent is clearly better');
    expect(describeScore(cp(700))).toBe('You are completely winning');
    expect(describeScore(mate(2))).toBe('You can force checkmate in 2');
    expect(describeScore(mate(-1))).toBe('Your opponent can force checkmate in 1');
  });
});

describe('move classification', () => {
  const base = { matchesBest: false, legalMoveCount: 20 };

  it('labels the engine move as best', () => {
    expect(classifyMove({ ...base, bestBefore: cp(30), after: cp(30), matchesBest: true }).classification).toBe('best');
  });

  it('labels a forced move as forced regardless of score', () => {
    expect(classifyMove({ ...base, bestBefore: cp(0), after: cp(-500), legalMoveCount: 1 }).classification).toBe('forced');
  });

  it.each([
    [cp(30), cp(25), 'excellent'],
    [cp(30), cp(-10), 'good'],
    [cp(30), cp(-90), 'inaccuracy'],
    [cp(30), cp(-180), 'inaccuracy'], // 18.9 win% points
    [cp(30), cp(-230), 'mistake'],
    [cp(30), cp(-400), 'blunder'],
  ])('%o → %o is %s', (before, after, expected) => {
    expect(classifyMove({ ...base, bestBefore: before, after }).classification).toBe(expected);
  });

  it('does not call big centipawn swings in decided positions blunders', () => {
    // +12 → +7 is still completely winning.
    expect(classifyMove({ ...base, bestBefore: cp(1200), after: cp(700) }).classification).toBe('good');
    // −9 → −14 was lost anyway.
    expect(classifyMove({ ...base, bestBefore: cp(-900), after: cp(-1400) }).classification).toBe('excellent');
    // But throwing away a win is still a blunder.
    expect(classifyMove({ ...base, bestBefore: cp(500), after: cp(-200) }).classification).toBe('blunder');
  });

  it('flags a missed forced mate even when still winning', () => {
    const r = classifyMove({ ...base, bestBefore: mate(2), after: cp(900) });
    expect(r.missedMate).toBe(true);
    expect(r.classification).toBe('inaccuracy');
  });

  it('does not penalise choosing a slower mate', () => {
    const r = classifyMove({ ...base, bestBefore: mate(2), after: mate(4) });
    expect(r.missedMate).toBe(false);
    expect(r.classification).toBe('excellent');
  });

  it('labels walking into a forced mate a blunder', () => {
    const r = classifyMove({ ...base, bestBefore: cp(50), after: mate(-3) });
    expect(r.allowedMate).toBe(true);
    expect(r.classification).toBe('blunder');
  });

  it('does not double-punish when the position was already lost', () => {
    const r = classifyMove({ ...base, bestBefore: cp(-950), after: mate(-5) });
    expect(r.allowedMate).toBe(true);
    expect(r.classification).not.toBe('blunder');
  });

  it('reports non-negative losses', () => {
    const r = classifyMove({ ...base, bestBefore: cp(20), after: cp(60) }); // engine noise: "better" than best
    expect(r.centipawnLoss).toBe(0);
    expect(r.winPercentLoss).toBe(0);
  });
});
