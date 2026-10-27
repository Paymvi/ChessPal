import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseBestMove, parseInfoLine } from './uci';
import { EngineError, StockfishEngine, type WorkerLike } from './stockfishEngine';
import { PositionAnalyzer } from './analysis';
import { minimumThinkTime, opponentSearch, ENGINE_LEVEL_CONFIG } from './strength';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const OTHER = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

describe('UCI parsing', () => {
  it('parses info lines with cp, mate, multipv and pv', () => {
    expect(parseInfoLine('info depth 18 seldepth 23 multipv 2 score cp -35 nodes 1 nps 2 time 3 pv e7e5 g1f3')).toEqual({
      depth: 18,
      multipv: 2,
      score: { kind: 'cp', value: -35 },
      pv: ['e7e5', 'g1f3'],
    });
    expect(parseInfoLine('info depth 5 score mate -2 pv h5f7')?.score).toEqual({ kind: 'mate', value: -2 });
  });

  it('marks bound scores and ignores lines without a pv', () => {
    expect(parseInfoLine('info depth 10 multipv 1 score cp 20 lowerbound nodes 5 pv e2e4')?.bound).toBe('lower');
    expect(parseInfoLine('info depth 10 currmove e2e4 currmovenumber 1')).toBeNull();
    expect(parseInfoLine('info string NNUE evaluation enabled')).toBeNull();
    expect(parseInfoLine('readyok')).toBeNull();
  });

  it('parses bestmove including "(none)"', () => {
    expect(parseBestMove('bestmove e2e4 ponder e7e5')).toBe('e2e4');
    expect(parseBestMove('bestmove a7a8q')).toBe('a7a8q');
    expect(parseBestMove('bestmove (none)')).toBeNull();
    expect(parseBestMove('info depth 1')).toBeUndefined();
  });
});

/** A scriptable fake Stockfish worker (async replies, like a real Worker). */
class FakeWorker implements WorkerLike {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  sent: string[] = [];
  terminated = false;
  /** When false, `go` produces no output until stop/answer is called manually. */
  autoAnswer = true;
  ignoreStop = false;
  silent = false;
  bestMoveFor: Record<string, string> = {};
  private currentFen = '';
  private searching = false;

  postMessage(cmd: string) {
    this.sent.push(cmd);
    if (this.silent) return;
    if (cmd === 'uci') this.emitLater('id name FakeFish', 'uciok');
    else if (cmd === 'isready') this.emitLater('readyok');
    else if (cmd.startsWith('position fen ')) this.currentFen = cmd.slice('position fen '.length);
    else if (cmd.startsWith('go')) {
      this.searching = true;
      if (this.autoAnswer) this.answer();
    } else if (cmd === 'stop' && this.searching && !this.ignoreStop) this.answer();
  }

  answer(move = this.bestMoveFor[this.currentFen] ?? 'e2e4') {
    this.searching = false;
    this.emitLater(
      `info depth 12 multipv 1 score cp 31 nodes 1 pv ${move} e7e5`,
      `info depth 12 multipv 2 score cp 12 nodes 1 pv d2d4 d7d5`,
      `bestmove ${move}`,
    );
  }

  crash() {
    this.onerror?.(new Event('error'));
  }

  terminate() {
    this.terminated = true;
  }

  private emitLater(...lines: string[]) {
    setTimeout(() => lines.forEach((l) => this.onmessage?.({ data: l })), 0);
  }
}

describe('StockfishEngine', () => {
  let workers: FakeWorker[];
  let nextWorker: (() => FakeWorker) | null;
  const factory = () => {
    const w = nextWorker ? nextWorker() : new FakeWorker();
    workers.push(w);
    return w;
  };

  beforeEach(() => {
    workers = [];
    nextWorker = null;
  });

  afterEach(() => vi.useRealTimers());

  it('initialises with uci/isready and returns sorted MultiPV lines', async () => {
    const engine = new StockfishEngine(factory);
    const r = await engine.search({ fen: START, depth: 12, options: { MultiPV: 2 } });
    expect(workers[0].sent.slice(0, 2)).toEqual(['uci', 'isready']);
    expect(r).toMatchObject({ fen: START, bestMove: 'e2e4', depth: 12 });
    expect(r.lines.map((l) => l.multipv)).toEqual([1, 2]);
    expect(workers[0].sent).toContain('go depth 12');
  });

  it('reuses one worker across searches and only re-sends changed options', async () => {
    const engine = new StockfishEngine(factory);
    await engine.search({ fen: START, options: { MultiPV: 3, 'Skill Level': 20 } });
    await engine.search({ fen: OTHER, options: { MultiPV: 3, 'Skill Level': 5 } });
    expect(workers).toHaveLength(1);
    const setoptions = workers[0].sent.filter((c) => c.startsWith('setoption'));
    expect(setoptions).toEqual([
      'setoption name MultiPV value 3',
      'setoption name Skill Level value 20',
      'setoption name Skill Level value 5',
    ]);
  });

  it('runs searches strictly one at a time and attributes results correctly', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    workers[0].bestMoveFor[START] = 'g1f3';
    workers[0].bestMoveFor[OTHER] = 'e7e5';
    const [a, b] = await Promise.all([engine.search({ fen: START }), engine.search({ fen: OTHER })]);
    expect(a.bestMove).toBe('g1f3');
    expect(b.bestMove).toBe('e7e5');
    // The second `position` must come after the first search's bestmove.
    const sent = workers[0].sent;
    expect(sent.indexOf(`position fen ${OTHER}`)).toBeGreaterThan(sent.indexOf(`position fen ${START}`));
  });

  it('cancelling a running search sends stop, drains bestmove, then runs the next job', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    const w = workers[0];
    w.autoAnswer = false;
    const controller = new AbortController();
    const first = engine.search({ fen: START, signal: controller.signal });
    const second = engine.search({ fen: OTHER });
    await vi.waitFor(() => expect(w.sent).toContain(`position fen ${START}`));
    controller.abort();
    await expect(first).rejects.toMatchObject({ code: 'aborted' });
    expect(w.sent).toContain('stop');
    await vi.waitFor(() => expect(w.sent).toContain(`position fen ${OTHER}`));
    w.answer('e7e5');
    expect((await second).bestMove).toBe('e7e5');
  });

  it('skips a job that was cancelled while still queued', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    const controller = new AbortController();
    controller.abort();
    await expect(engine.search({ fen: START, signal: controller.signal })).rejects.toMatchObject({ code: 'aborted' });
    expect(workers[0].sent.some((c) => c.startsWith('go'))).toBe(false);
  });

  it('stops gracefully on the hard timeout and returns the best move so far', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    workers[0].autoAnswer = false;
    const r = await engine.search({ fen: START, timeoutMs: 20 });
    expect(workers[0].sent).toContain('stop');
    expect(r.bestMove).toBe('e2e4');
  });

  it('terminates and replaces a worker that ignores stop', async () => {
    const engine = new StockfishEngine(factory, { stopGraceMs: 30 });
    await engine.init();
    workers[0].autoAnswer = false;
    workers[0].ignoreStop = true;
    await expect(engine.search({ fen: START, timeoutMs: 10 })).rejects.toMatchObject({ code: 'timeout' });
    expect(workers[0].terminated).toBe(true);
    const r = await engine.search({ fen: OTHER });
    expect(workers).toHaveLength(2);
    expect(r.fen).toBe(OTHER);
  });

  it('rejects the current job on a worker crash and recovers on the next one', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    workers[0].autoAnswer = false;
    const job = engine.search({ fen: START });
    await vi.waitFor(() => expect(workers[0].sent.some((c) => c.startsWith('go'))).toBe(true));
    workers[0].crash();
    await expect(job).rejects.toMatchObject({ code: 'crashed' });
    expect((await engine.search({ fen: OTHER })).bestMove).toBe('e2e4');
    expect(workers).toHaveLength(2);
  });

  it('reports unavailable after repeated init failures', async () => {
    nextWorker = () => Object.assign(new FakeWorker(), { silent: true });
    const engine = new StockfishEngine(factory, { initTimeoutMs: 10 });
    await expect(engine.init()).rejects.toMatchObject({ code: 'init-failed' });
    await expect(engine.init()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(engine.search({ fen: START })).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('fails fast when the browser lacks Worker/WebAssembly support', async () => {
    const engine = new StockfishEngine(() => {
      throw new EngineError('unavailable', 'no workers');
    });
    await expect(engine.init()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(engine.search({ fen: START })).rejects.toMatchObject({ code: 'unavailable' });
  });

  it('refuses malformed FENs (including UCI command injection)', async () => {
    const engine = new StockfishEngine(factory);
    for (const fen of ['', 'hello', `${START}\ngo infinite`, `${START}; quit`]) {
      await expect(engine.search({ fen })).rejects.toMatchObject({ code: 'invalid-position' });
    }
  });

  it('returns null bestMove for "bestmove (none)" positions', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    workers[0].autoAnswer = false;
    const job = engine.search({ fen: START });
    await vi.waitFor(() => expect(workers[0].sent.some((c) => c.startsWith('go'))).toBe(true));
    workers[0].onmessage?.({ data: 'bestmove (none)' });
    expect((await job).bestMove).toBeNull();
  });

  it('dispose rejects pending work and blocks new work', async () => {
    const engine = new StockfishEngine(factory);
    await engine.init();
    workers[0].autoAnswer = false;
    const job = engine.search({ fen: START });
    await vi.waitFor(() => expect(workers[0].sent.some((c) => c.startsWith('go'))).toBe(true));
    engine.dispose();
    await expect(job).rejects.toMatchObject({ code: 'disposed' });
    expect(workers[0].terminated).toBe(true);
    await expect(engine.search({ fen: START })).rejects.toMatchObject({ code: 'disposed' });
  });

  it('newGame sends ucinewgame in queue order', async () => {
    const engine = new StockfishEngine(factory);
    await engine.newGame();
    expect(workers[0].sent).toContain('ucinewgame');
  });
});

describe('PositionAnalyzer', () => {
  it('analyses at full strength with MultiPV and caches by FEN', async () => {
    const workers: FakeWorker[] = [];
    const engine = new StockfishEngine(() => {
      const w = new FakeWorker();
      workers.push(w);
      return w;
    });
    const analyzer = new PositionAnalyzer(engine);
    const a = await analyzer.analyze(START);
    expect(a.lines).toHaveLength(2);
    expect(workers[0].sent).toEqual(expect.arrayContaining(['setoption name UCI_LimitStrength value false', 'setoption name Skill Level value 20', 'setoption name MultiPV value 3']));
    const goCount = () => workers[0].sent.filter((c) => c.startsWith('go')).length;
    expect(goCount()).toBe(1);
    await analyzer.analyze(START);
    await analyzer.analyze(START, { multiPv: 1 }); // fewer lines: served from cache
    expect(goCount()).toBe(1);
    await analyzer.analyze(OTHER);
    expect(goCount()).toBe(2);
  });
});

describe('opponent strength', () => {
  it('uses Skill Level for weak levels and UCI_Elo for calibrated levels', () => {
    expect(ENGINE_LEVEL_CONFIG.beginner.options).toMatchObject({ UCI_LimitStrength: false, 'Skill Level': 0 });
    expect(ENGINE_LEVEL_CONFIG.intermediate.options).toMatchObject({ UCI_LimitStrength: true, UCI_Elo: 1500 });
    expect(ENGINE_LEVEL_CONFIG.maximum.options).toMatchObject({ UCI_LimitStrength: false, 'Skill Level': 20 });
    // Stockfish's UCI_Elo floor is 1320.
    for (const cfg of Object.values(ENGINE_LEVEL_CONFIG)) {
      if (cfg.options.UCI_LimitStrength) expect(Number(cfg.options.UCI_Elo)).toBeGreaterThanOrEqual(1320);
    }
  });

  it('builds search params with a safety timeout', () => {
    const p = opponentSearch('advanced', START);
    expect(p).toMatchObject({ fen: START, movetime: 800 });
    expect(p.timeoutMs).toBeGreaterThan(p.movetime!);
  });

  it('thinks for a natural few hundred milliseconds (not 2.5 s, not instant)', () => {
    expect(minimumThinkTime(() => 0)).toBe(450);
    expect(minimumThinkTime(() => 1)).toBe(900);
  });
});
