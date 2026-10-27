// Full-strength position analysis for the tutor (separate from the opponent,
// which may be deliberately weakened). Accuracy over speed: depth 18 with
// MultiPV, capped by a time limit so slow phones still finish.

import type { EngineLine, PositionAnalysis } from '../shared/tutorProtocol.js';
import { MAX_PV_LENGTH } from '../shared/tutorProtocol.js';
import type { StockfishEngine } from './stockfishEngine.js';

export const ANALYSIS_DEPTH = 18;
export const ANALYSIS_MOVETIME_CAP_MS = 15_000;
export const ANALYSIS_MULTIPV = 3;

const FULL_STRENGTH = { UCI_LimitStrength: false, 'Skill Level': 20 } as const;

export interface AnalysisResult extends PositionAnalysis {
  fen: string;
  bestMove: string | null;
  multiPv: number;
}

export class PositionAnalyzer {
  private cache = new Map<string, AnalysisResult>();
  private readonly engine: StockfishEngine;
  private readonly maxEntries: number;

  constructor(engine: StockfishEngine, maxEntries = 64) {
    this.engine = engine;
    this.maxEntries = maxEntries;
  }

  /**
   * Analyses `fen` at full strength. Results are cached per FEN, so asking for a
   * hint twice — or grading a move whose position was already analysed — costs
   * nothing. A cached result with more lines satisfies a request for fewer.
   */
  async analyze(fen: string, { multiPv = ANALYSIS_MULTIPV, signal }: { multiPv?: number; signal?: AbortSignal } = {}): Promise<AnalysisResult> {
    const cached = this.cache.get(fen);
    if (cached && cached.multiPv >= multiPv) {
      this.cache.delete(fen);
      this.cache.set(fen, cached); // refresh LRU position
      return cached;
    }

    const result = await this.engine.search({
      fen,
      options: { ...FULL_STRENGTH, MultiPV: multiPv },
      depth: ANALYSIS_DEPTH,
      movetime: ANALYSIS_MOVETIME_CAP_MS,
      timeoutMs: ANALYSIS_MOVETIME_CAP_MS + 5_000,
      signal,
    });

    const lines: EngineLine[] = result.lines.slice(0, multiPv).map((l) => ({
      multipv: l.multipv,
      depth: l.depth,
      score: l.score,
      pv: l.pv.slice(0, MAX_PV_LENGTH),
    }));

    const analysis: AnalysisResult = {
      fen,
      depth: Math.max(1, result.depth),
      lines,
      bestMove: result.bestMove,
      multiPv,
    };
    if (lines.length > 0) {
      this.cache.set(fen, analysis);
      while (this.cache.size > this.maxEntries) {
        const oldest = this.cache.keys().next().value;
        if (oldest === undefined) break;
        this.cache.delete(oldest);
      }
    }
    return analysis;
  }

  clear(): void {
    this.cache.clear();
  }
}
