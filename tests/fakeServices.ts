// Fully controllable fake engine/analyzer/tutor for controller and UI tests.
// Each search is a deferred promise the test resolves explicitly, so race
// conditions (restart mid-search, stale hints, etc.) can be reproduced exactly.

import { Chess } from 'chess.js';
import { EngineError, type SearchParams, type SearchResult, type StockfishEngine } from '../src/engine/stockfishEngine';
import type { AnalysisResult, PositionAnalyzer } from '../src/engine/analysis';
import type { GameServices } from '../src/game/useGameController';
import type { TutorClient } from '../src/tutor/tutorClient';
import type { TutorRequest, TutorResponse } from '../src/shared/tutorProtocol';
import { createTutorService } from '../server/tutorService';

interface PendingSearch {
  params: SearchParams;
  resolve: (r: SearchResult) => void;
  reject: (e: unknown) => void;
}

function firstLegal(fen: string): string {
  const m = new Chess(fen).moves({ verbose: true })[0];
  return `${m.from}${m.to}${m.promotion ?? ''}`;
}

export class FakeEngine {
  searches: PendingSearch[] = [];
  newGames = 0;
  initResult: Promise<void> = Promise.resolve();
  /** If set, searches resolve immediately with this function's move. */
  auto: ((fen: string) => string) | null = null;

  init() {
    return this.initResult;
  }

  newGame() {
    this.newGames++;
    return Promise.resolve();
  }

  dispose() {}

  search(params: SearchParams): Promise<SearchResult> {
    return new Promise((resolve, reject) => {
      if (params.signal?.aborted) return reject(new EngineError('aborted', 'cancelled'));
      params.signal?.addEventListener('abort', () => reject(new EngineError('aborted', 'cancelled')), { once: true });
      if (this.auto) {
        const move = this.auto(params.fen);
        resolve({ fen: params.fen, bestMove: move, depth: 12, lines: [{ depth: 12, multipv: 1, score: { kind: 'cp', value: 20 }, pv: [move] }] });
        return;
      }
      this.searches.push({ params, resolve, reject });
    });
  }

  /** Resolves the oldest pending search with `move` (or the first legal move). */
  answer(move?: string) {
    const s = this.searches.shift();
    if (!s) throw new Error('no pending search');
    const bestMove = move ?? firstLegal(s.params.fen);
    s.resolve({ fen: s.params.fen, bestMove, depth: 12, lines: [{ depth: 12, multipv: 1, score: { kind: 'cp', value: 20 }, pv: [bestMove] }] });
  }

  fail(code: 'crashed' | 'timeout' = 'crashed') {
    const s = this.searches.shift();
    if (!s) throw new Error('no pending search');
    s.reject(new EngineError(code, 'boom'));
  }
}

export class FakeAnalyzer {
  calls: string[] = [];
  pending: { fen: string; resolve: (r: AnalysisResult) => void }[] = [];
  manual = false;

  analyze(fen: string, { signal }: { multiPv?: number; signal?: AbortSignal } = {}): Promise<AnalysisResult> {
    this.calls.push(fen);
    const result = (): AnalysisResult => {
      const best = firstLegal(fen);
      return { fen, depth: 18, multiPv: 3, bestMove: best, lines: [{ multipv: 1, depth: 18, score: { kind: 'cp', value: 25 }, pv: [best] }] };
    };
    return new Promise((resolve, reject) => {
      signal?.addEventListener('abort', () => reject(new EngineError('aborted', 'cancelled')), { once: true });
      if (this.manual) this.pending.push({ fen, resolve: () => resolve(result()) });
      else resolve(result());
    });
  }

  release() {
    const p = this.pending.shift();
    if (!p) throw new Error('no pending analysis');
    p.resolve(null as never);
  }
}

/** Tutor client backed by the real server pipeline in engine-only mode. */
export function realEngineOnlyTutor(): TutorClient & { requests: TutorRequest[] } {
  const service = createTutorService({ narrator: null, logger: { info() {}, warn() {}, error() {} } });
  const requests: TutorRequest[] = [];
  return {
    requests,
    async requestExplanation(request) {
      requests.push(request);
      const res = await service.handle({ body: request, clientId: 'test' });
      if (res.status !== 200) throw new Error(`tutor ${res.status}: ${JSON.stringify(res.body)}`);
      return res.body as TutorResponse;
    },
  };
}

export function fakeServices(overrides: Partial<{ engine: FakeEngine; analyzer: FakeAnalyzer; tutor: TutorClient }> = {}) {
  const engine = overrides.engine ?? new FakeEngine();
  const analyzer = overrides.analyzer ?? new FakeAnalyzer();
  const tutor = overrides.tutor ?? realEngineOnlyTutor();
  const services: GameServices = {
    engine: engine as unknown as StockfishEngine,
    analyzer: analyzer as unknown as PositionAnalyzer,
    tutor,
    thinkTime: () => 0,
  };
  return { services, engine, analyzer, tutor };
}
