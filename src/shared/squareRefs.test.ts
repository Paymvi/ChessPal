import { describe, expect, it } from 'vitest';
import { findSquareRefs, splitSquareRefs } from './squareRefs';

/** The coordinates found, plus the text that was actually marked. */
const squares = (text: string) => findSquareRefs(text).map((r) => r.square);
const marked = (text: string) => findSquareRefs(text).map((r) => text.slice(r.start, r.end));

describe('findSquareRefs', () => {
  it.each([
    ['d4', ['d4']],
    ['a1', ['a1']],
    ['h8', ['h8']],
    ['Nf3', ['f3']],
    ['Qxd4+', ['d4']],
    ['Bxh7+', ['h7']],
    ['Qh7#', ['h7']],
    ['e8=Q', ['e8']],
    ['bxa8=N+', ['a8']],
    ['exd5', ['d5']],
    ['Nbd7', ['d7']],
    ['R1a3', ['a3']],
    ['1.e4', ['e4']],
    ['1...e5', ['e5']],
    ['12.Nf3 Nc6', ['f3', 'c6']],
    ['d2–d4', ['d2', 'd4']],
    ['d2-d4', ['d2', 'd4']],
    ['Qh4xe1', ['h4', 'e1']],
    ['the e4-pawn', ['e4']],
    ['pressure on f7', ['f7']],
    ['the e4/d4 squares', ['e4', 'd4']],
    ['(d4), “e5”, f3! g4? h5.', ['d4', 'e5', 'f3', 'g4', 'h5']],
    ["e4's strength", ['e4']],
  ])('%s → %j', (text, expected) => {
    expect(squares(text)).toEqual(expected);
  });

  it('marks only the coordinate characters, not the whole move', () => {
    expect(findSquareRefs('Nf3')).toEqual([{ start: 1, end: 3, square: 'f3' }]);
    expect(findSquareRefs('Qxd4+')).toEqual([{ start: 2, end: 4, square: 'd4' }]);
    expect(marked('1.e4 e5 2.Nf3')).toEqual(['e4', 'e5', 'f3']);
  });

  it('finds several coordinates in one sentence', () => {
    expect(squares('Play d4 to challenge the center. Your knight on f3 supports the e5 square.')).toEqual(['d4', 'f3', 'e5']);
  });

  it.each([
    'bad4',
    'feed4 abc1',
    'a9 i4 e0 D4 E4',
    'e45 10e4 e4.5',
    'e2e4',
    'a1b2c3',
    'src/d4.ts',
    'https://example.com/e4',
    'example.com?move=e4',
    'node_e4 e4_value @e4 #e4 $e4 50%e4 a&e4',
    'C:\\games\\d4',
    'file.e4',
    'h264 codec, mp4 video, b2b sales',
    'deadbeef4',
  ])('does not match inside %j', (text) => {
    expect(squares(text)).toEqual([]);
  });

  it('handles empty text', () => {
    expect(findSquareRefs('')).toEqual([]);
  });
});

describe('splitSquareRefs', () => {
  const rejoin = (text: string) => splitSquareRefs(text).map((s) => (typeof s === 'string' ? s : s.square)).join('');

  it.each([
    'Play d4 to challenge the center. Your knight on f3 supports the e5 square.',
    '1.e4 e5 2.Nf3 Nc6 3.Bb5 a6 4.Ba4 Nf6 5.O-O Be7 6.Re1 b5 7.Bb3 d6 8.c3 O-O',
    'After Qxd4+ Kh8, Bxh7+ wins; e8=Q is also possible.',
    'No coordinates here at all.',
    '  leading and trailing whitespace  ',
    'd4',
  ])('reproduces the original text exactly: %j', (text) => {
    expect(rejoin(text)).toBe(text);
  });

  it('keeps notation around the coordinate as plain text', () => {
    expect(splitSquareRefs('Qxd4+ wins')).toEqual(['Qx', { square: 'd4' }, '+ wins']);
    expect(splitSquareRefs('d2–d4')).toEqual([{ square: 'd2' }, '–', { square: 'd4' }]);
  });

  it('returns no segments for empty text', () => {
    expect(splitSquareRefs('')).toEqual([]);
  });
});
