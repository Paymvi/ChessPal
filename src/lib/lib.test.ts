// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETTINGS, loadSettings, resolveSide } from './settings';
import { describeMove, speak, speechSupported } from './speech';
import type { PlayedMove } from '../game/gameModel';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('settings persistence', () => {
  it('returns defaults when nothing is stored', () => {
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('loads valid stored settings and ignores invalid values', () => {
    localStorage.setItem('chesspal:settings:v1', JSON.stringify({ skill: 'advanced', engineLevel: 'bogus', side: 'b', audio: 'yes' }));
    expect(loadSettings()).toEqual({ ...DEFAULT_SETTINGS, skill: 'advanced', side: 'b' });
  });

  it('survives corrupt JSON and unavailable storage', () => {
    localStorage.setItem('chesspal:settings:v1', '{oops');
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('resolves a random side', () => {
    expect(resolveSide('random', () => 0.2)).toBe('w');
    expect(resolveSide('random', () => 0.8)).toBe('b');
    expect(resolveSide('b')).toBe('b');
  });
});

describe('speech', () => {
  it('is a no-op (not a crash) when the browser has no speech API', () => {
    // jsdom has no speechSynthesis — like some embedded/older browsers.
    expect(speechSupported()).toBe(false);
    expect(speak('e4')).toBe(false);
  });

  it('cancels queued speech before speaking (no pile-up of stale moves)', () => {
    const calls: string[] = [];
    vi.stubGlobal('speechSynthesis', { cancel: () => calls.push('cancel'), speak: (u: { text: string }) => calls.push(`speak:${u.text}`) });
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        text: string;
        rate = 1;
        constructor(text: string) {
          this.text = text;
        }
      },
    );
    expect(speechSupported()).toBe(true);
    expect(speak('White knight to f3.')).toBe(true);
    expect(calls).toEqual(['cancel', 'speak:White knight to f3.']);
  });

  it('describes moves in plain language', () => {
    const base = { uci: '', from: 'g1', to: 'f3', fenBefore: '', fenAfter: '' } as const;
    expect(describeMove({ ...base, san: 'Nf3', color: 'w', piece: 'n' } as PlayedMove, null)).toBe('White knight to f3.');
    expect(describeMove({ ...base, san: 'exd5+', color: 'w', piece: 'p', to: 'd5', captured: 'p' } as PlayedMove, null)).toBe('White pawn takes pawn on d5, check.');
    expect(describeMove({ ...base, san: 'O-O', color: 'b', piece: 'k' } as PlayedMove, null)).toBe('Black castles kingside.');
    expect(describeMove({ ...base, san: 'Qh4#', color: 'b', piece: 'q', to: 'h4' } as PlayedMove, { kind: 'checkmate', winner: 'b' })).toBe(
      'Black queen to h4. Checkmate — Black wins.',
    );
  });
});
