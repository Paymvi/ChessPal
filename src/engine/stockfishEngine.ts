// A single, reused Stockfish instance running in a Web Worker.
//
// Guarantees:
//  * Jobs run strictly one at a time (FIFO). UCI output from one search can
//    never be attributed to another.
//  * Cancelling a running search sends `stop` and waits for the engine's
//    `bestmove` before the next job starts (the UCI-correct way to drain).
//  * A hard timeout stops a search gracefully (the move found so far is used);
//    an engine that ignores `stop` is terminated and transparently restarted.
//  * Worker crashes reject the current job and the next job starts a fresh worker.
//    After repeated initialisation failures the engine reports "unavailable".

import { parseBestMove, parseInfoLine, type InfoLine } from './uci.js';

export type EngineErrorCode = 'aborted' | 'init-failed' | 'unavailable' | 'crashed' | 'timeout' | 'invalid-position' | 'disposed';

export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode, message: string) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
  }
}

export function isAbortError(err: unknown): boolean {
  return (err instanceof EngineError && err.code === 'aborted') || (err instanceof DOMException && err.name === 'AbortError');
}

/** The part of the Worker interface the engine uses (lets tests supply a fake). */
export interface WorkerLike {
  postMessage(message: string): void;
  terminate(): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export type WorkerFactory = () => WorkerLike;

export type EngineOptions = Record<string, string | number | boolean>;

export interface SearchParams {
  fen: string;
  /** UCI options for this search; only changed values are re-sent. */
  options?: EngineOptions;
  depth?: number;
  movetime?: number;
  signal?: AbortSignal;
  /** Safety net: stop the search after this long and use the best move found so far. */
  timeoutMs?: number;
}

export interface SearchResult {
  fen: string;
  bestMove: string | null;
  /** Final line for each MultiPV index, sorted by index. */
  lines: InfoLine[];
  depth: number;
}

export interface EngineConfig {
  initTimeoutMs: number;
  readyTimeoutMs: number;
  /** How long to wait for `bestmove` after `stop` before declaring the worker hung. */
  stopGraceMs: number;
  maxInitFailures: number;
}

const DEFAULT_CONFIG: EngineConfig = {
  initTimeoutMs: 20_000,
  readyTimeoutMs: 10_000,
  stopGraceMs: 3_000,
  maxInitFailures: 2,
};

// Strict FEN shape check before anything reaches the engine's stdin; this also
// rules out UCI command injection via embedded newlines.
const FEN_RE = /^[pnbrqkPNBRQK1-8]+(\/[pnbrqkPNBRQK1-8]+){7} [wb] (-|[KQkq]{1,4}) (-|[a-h][36]) \d{1,4} \d{1,4}$/;

interface Pending {
  onLine: (line: string) => void;
  onCrash: (err: EngineError) => void;
}

export class StockfishEngine {
  private worker: WorkerLike | null = null;
  private initPromise: Promise<void> | null = null;
  private pending: Pending | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private sentOptions = new Map<string, string>();
  private initFailures = 0;
  private disposed = false;
  private readonly config: EngineConfig;
  private readonly factory: WorkerFactory;

  constructor(factory: WorkerFactory, config: Partial<EngineConfig> = {}) {
    this.factory = factory;
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Starts the worker early so the first real search doesn't pay the load cost. */
  init(): Promise<void> {
    return this.ensureWorker();
  }

  search(params: SearchParams): Promise<SearchResult> {
    return this.enqueue(() => this.runSearch(params));
  }

  /** Clears engine state between games (hash table, history heuristics). */
  newGame(): Promise<void> {
    return this.enqueue(async () => {
      await this.ensureWorker();
      this.post('ucinewgame');
      await this.waitReady();
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.failPending(new EngineError('disposed', 'Engine was shut down'));
    this.teardownWorker();
  }

  // ---------------------------------------------------------------------------

  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.then(task, task);
    this.queue = run.catch(() => undefined);
    return run;
  }

  private post(command: string): void {
    this.worker?.postMessage(command);
  }

  private handleMessage = (event: { data: unknown }): void => {
    if (typeof event.data !== 'string') return;
    for (const raw of event.data.split('\n')) {
      const line = raw.trim();
      if (line) this.pending?.onLine(line);
    }
  };

  private handleWorkerError = (event: unknown): void => {
    if (import.meta.env.DEV) console.error('[engine] worker error', event);
    this.teardownWorker();
    this.failPending(new EngineError('crashed', 'The chess engine stopped unexpectedly'));
  };

  private failPending(err: EngineError): void {
    const pending = this.pending;
    this.pending = null;
    pending?.onCrash(err);
  }

  private teardownWorker(): void {
    const worker = this.worker;
    this.worker = null;
    this.initPromise = null;
    this.sentOptions.clear();
    if (worker) {
      worker.onmessage = null;
      worker.onerror = null;
      try {
        worker.terminate();
      } catch {
        /* already gone */
      }
    }
  }

  private ensureWorker(): Promise<void> {
    if (this.disposed) return Promise.reject(new EngineError('disposed', 'Engine was shut down'));
    if (!this.initPromise) {
      this.initPromise = this.startWorker().catch((err: unknown) => {
        this.teardownWorker();
        throw err;
      });
    }
    return this.initPromise;
  }

  private async startWorker(): Promise<void> {
    if (this.initFailures >= this.config.maxInitFailures) {
      throw new EngineError('unavailable', 'The chess engine could not be started on this device');
    }
    try {
      const worker = this.factory();
      worker.onmessage = this.handleMessage;
      worker.onerror = this.handleWorkerError;
      this.worker = worker;
      await this.sendAndWait('uci', (l) => l === 'uciok', this.config.initTimeoutMs, 'init-failed');
      await this.waitReady();
      this.initFailures = 0;
    } catch (err) {
      this.initFailures++;
      if (err instanceof EngineError && err.code === 'disposed') throw err;
      if (err instanceof EngineError && err.code === 'unavailable') {
        // The browser lacks Worker/WebAssembly support: retrying cannot help.
        this.initFailures = this.config.maxInitFailures;
        throw err;
      }
      if (import.meta.env.DEV) console.error('[engine] failed to start', err);
      throw new EngineError(
        this.initFailures >= this.config.maxInitFailures ? 'unavailable' : 'init-failed',
        'The chess engine could not be started',
      );
    }
  }

  private waitReady(): Promise<void> {
    return this.sendAndWait('isready', (l) => l === 'readyok', this.config.readyTimeoutMs, 'timeout');
  }

  /**
   * Registers the waiter BEFORE sending the command: some transports (e.g.
   * Stockfish in Node) reply synchronously inside postMessage.
   */
  private sendAndWait(
    command: string,
    predicate: (line: string) => boolean,
    timeoutMs: number,
    timeoutCode: EngineErrorCode,
  ): Promise<void> {
    const promise = this.waitFor(predicate, timeoutMs, timeoutCode);
    this.post(command);
    return promise;
  }

  private waitFor(predicate: (line: string) => boolean, timeoutMs: number, timeoutCode: EngineErrorCode): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending = null;
        reject(new EngineError(timeoutCode, 'The chess engine did not respond in time'));
      }, timeoutMs);
      this.pending = {
        onLine: (line) => {
          if (!predicate(line)) return;
          clearTimeout(timer);
          this.pending = null;
          resolve();
        },
        onCrash: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
    });
  }

  private async applyOptions(options: EngineOptions | undefined): Promise<void> {
    if (!options) return;
    let changed = false;
    for (const [name, value] of Object.entries(options)) {
      const str = String(value);
      if (this.sentOptions.get(name) === str) continue;
      this.post(`setoption name ${name} value ${str}`);
      this.sentOptions.set(name, str);
      changed = true;
    }
    if (changed) await this.waitReady();
  }

  private async runSearch(params: SearchParams): Promise<SearchResult> {
    const { fen, signal } = params;
    if (signal?.aborted) throw new EngineError('aborted', 'Search cancelled');
    if (!FEN_RE.test(fen)) throw new EngineError('invalid-position', 'Refusing to analyse an invalid position');

    await this.ensureWorker();
    await this.applyOptions(params.options);
    if (signal?.aborted) throw new EngineError('aborted', 'Search cancelled');

    this.post(`position fen ${fen}`);
    let go = 'go';
    if (params.depth) go += ` depth ${params.depth}`;
    if (params.movetime) go += ` movetime ${params.movetime}`;
    if (!params.depth && !params.movetime) go += ' depth 12';

    return new Promise<SearchResult>((resolve, reject) => {
      const lines = new Map<number, InfoLine>();
      let depth = 0;
      let stopRequested = false;
      let abortError: EngineError | null = null;
      let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
      let graceTimer: ReturnType<typeof setTimeout> | undefined;

      const cleanup = () => {
        clearTimeout(timeoutTimer);
        clearTimeout(graceTimer);
        signal?.removeEventListener('abort', onAbort);
        this.pending = null;
      };

      const requestStop = (reason: EngineError | null) => {
        if (reason && !abortError) abortError = reason;
        if (stopRequested) return;
        stopRequested = true;
        this.post('stop');
        graceTimer = setTimeout(() => {
          // The engine ignored `stop`: kill it so the queue can't deadlock.
          cleanup();
          this.teardownWorker();
          reject(abortError ?? new EngineError('timeout', 'The chess engine stopped responding'));
        }, this.config.stopGraceMs);
      };

      const onAbort = () => requestStop(new EngineError('aborted', 'Search cancelled'));

      this.pending = {
        onLine: (line) => {
          const info = parseInfoLine(line);
          if (info) {
            if (!info.bound) {
              lines.set(info.multipv, info);
              depth = Math.max(depth, info.depth);
            }
            return;
          }
          const best = parseBestMove(line);
          if (best === undefined) return;
          cleanup();
          if (abortError) {
            reject(abortError);
            return;
          }
          resolve({
            fen,
            bestMove: best,
            lines: [...lines.values()].sort((a, b) => a.multipv - b.multipv),
            depth,
          });
        },
        onCrash: (err) => {
          cleanup();
          reject(err);
        },
      };

      signal?.addEventListener('abort', onAbort, { once: true });
      if (params.timeoutMs) timeoutTimer = setTimeout(() => requestStop(null), params.timeoutMs);
      this.post(go);
    });
  }
}
