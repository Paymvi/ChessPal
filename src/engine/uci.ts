// Parsing for the subset of UCI output ChessPal needs.

import type { EngineScore } from '../shared/score.js';

export interface InfoLine {
  depth: number;
  multipv: number;
  score: EngineScore;
  pv: string[];
  /** Set when the score is only a bound (fail-high/low) — such lines are not final. */
  bound?: 'lower' | 'upper';
}

/** Parses an `info ... score ... pv ...` line. Returns null for any other info line. */
export function parseInfoLine(line: string): InfoLine | null {
  if (!line.startsWith('info ')) return null;
  const tokens = line.trim().split(/\s+/);
  let depth: number | null = null;
  let multipv = 1;
  let score: EngineScore | null = null;
  let bound: InfoLine['bound'];
  let pv: string[] = [];

  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i];
    switch (t) {
      case 'depth':
        depth = Number(tokens[++i]);
        break;
      case 'multipv':
        multipv = Number(tokens[++i]);
        break;
      case 'score': {
        const kind = tokens[++i];
        const value = Number(tokens[++i]);
        if ((kind === 'cp' || kind === 'mate') && Number.isFinite(value)) score = { kind, value };
        if (tokens[i + 1] === 'lowerbound' || tokens[i + 1] === 'upperbound') {
          bound = tokens[++i] === 'lowerbound' ? 'lower' : 'upper';
        }
        break;
      }
      case 'pv':
        pv = tokens.slice(i + 1);
        i = tokens.length;
        break;
      default:
        break;
    }
  }

  if (depth === null || !Number.isFinite(depth) || !score || pv.length === 0 || !Number.isFinite(multipv)) return null;
  return bound ? { depth, multipv, score, pv, bound } : { depth, multipv, score, pv };
}

/** `bestmove e2e4 ponder e7e5` → "e2e4"; `bestmove (none)` → null. Returns undefined for non-bestmove lines. */
export function parseBestMove(line: string): string | null | undefined {
  if (!line.startsWith('bestmove')) return undefined;
  const move = line.trim().split(/\s+/)[1];
  if (!move || move === '(none)' || move === '0000') return null;
  return move;
}
