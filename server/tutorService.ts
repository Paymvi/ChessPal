// Orchestrates one tutor request:
//   validate input → replay + verify (tutorContext) → cache → language model
//   → validate output (retry once with the fact-checker's feedback)
//   → deterministic fallback if anything goes wrong.
// The response always contains engine-verified facts; only the prose varies.

import { createHash } from 'node:crypto';
import { tutorRequestSchema, type TutorErrorBody, type TutorResponse } from '../src/shared/tutorProtocol.js';
import { buildFallbackNarrative } from './fallbackNarrative.js';
import { validateNarrative, type ValidationFailure } from './narrativeValidator.js';
import { NarratorError, createOpenAINarrator, type Narrator } from './openaiNarrator.js';
import { buildTutorContext, TutorInputError, type TutorContext } from './tutorContext.js';
import { buildTutorPrompt, type RetryFeedback } from './tutorPrompt.js';

/** Shown when the AI's explanation was rejected: honest about the fallback, not alarming. */
export const FACT_CHECK_NOTICE =
  "ChessPal couldn't verify every claim in the AI tutor's explanation, so this one was written directly from Stockfish's analysis. The best move and evaluation are unaffected.";

const NARRATIVE_FIELDS = ['summary', 'lastMoveExplanation', 'opponentIdea', 'guidance', 'bestMoveExplanation', 'caveat'] as const;

/** Development diagnostics for one rejected attempt. */
export function formatRejection(ctx: TutorContext, attempt: number, failures: ValidationFailure[], output: unknown): string {
  const lines = [
    'Tutor validation failed',
    '',
    `Position: ${ctx.fen}`,
    `Moves:    ${ctx.recentHistorySan.join(' ') || '(start)'}  (best: ${ctx.facts.bestMove.san})`,
    `Skill:    ${ctx.request.skill}`,
    `Attempt:  ${attempt}`,
    '',
    'Failures:',
    ...failures.map((f) => `- [${f.rule}] ${f.message}`),
  ];
  const fields = new Set(failures.map((f) => f.field));
  const out = output && typeof output === 'object' ? (output as Record<string, unknown>) : {};
  const quoted = NARRATIVE_FIELDS.filter((f) => fields.has(f) && typeof out[f] === 'string');
  if (quoted.length) lines.push('', 'Rejected text:', ...quoted.map((f) => `  ${f}: ${String(out[f]).slice(0, 400)}`));
  return lines.join('\n');
}

export interface ServiceResult {
  status: number;
  body: TutorResponse | TutorErrorBody;
}

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

/** One language-model attempt, as seen by the fact checker. */
export interface AttemptTrace {
  attempt: number;
  passed: boolean;
  failures: ValidationFailure[];
  /** Coarse narrator error code when the request itself failed. */
  errorCode?: string;
  /** The model's parsed JSON (never contains credentials). */
  output?: unknown;
}

/** Per-request record of how the explanation was produced (diagnostics / reliability harness). */
export interface TutorTrace {
  fen: string;
  skill: string;
  model: string | null;
  outcome: 'first-pass' | 'retry' | 'fallback' | 'engine-only' | 'cached';
  attempts: AttemptTrace[];
}

export interface TutorServiceOptions {
  /** Narrator using the deployment's own key (null when the server has none). */
  narrator: Narrator | null;
  /** Builds a narrator from a player's own OpenAI key, for that request only. Without it, player keys are ignored. */
  createNarrator?: (apiKey: string) => Narrator;
  /** Receives a trace for every answered request. Never includes secrets. */
  onTrace?: (trace: TutorTrace) => void;
  maxAttempts?: number;
  /**
   * Development only: log a readable report of every fact-check rejection
   * (position, level, failed rules and the offending text). Production logs
   * only rule ids. Never includes credentials or raw OpenAI errors.
   */
  verboseDiagnostics?: boolean;
  rateLimit?: { requests: number; windowMs: number };
  cacheSize?: number;
  logger?: Logger;
  now?: () => number;
}

export interface TutorService {
  /** `apiKey`: the player's own OpenAI key, already format-checked by the HTTP layer. Never stored or logged. */
  handle(input: { body: unknown; clientId: string; apiKey?: string | null }): Promise<ServiceResult>;
  /** True when the deployment has its own key (players can still bring theirs). */
  readonly aiConfigured: boolean;
}

const consoleLogger: Logger = {
  info: (m, meta) => console.info(`[tutor] ${m}`, meta ?? ''),
  warn: (m, meta) => console.warn(`[tutor] ${m}`, meta ?? ''),
  error: (m, meta) => console.error(`[tutor] ${m}`, meta ?? ''),
};

function errorBody(code: string, message: string): TutorErrorBody {
  return { error: { code, message } };
}

/** Fixed-window per-client limiter. Per server instance only — see README "Limitations". */
export class RateLimiter {
  private hits = new Map<string, { windowStart: number; count: number }>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(limit: number, windowMs: number, now: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  allow(clientId: string): boolean {
    const t = this.now();
    if (this.hits.size > 5000) {
      for (const [key, v] of this.hits) if (t - v.windowStart >= this.windowMs) this.hits.delete(key);
    }
    const entry = this.hits.get(clientId);
    if (!entry || t - entry.windowStart >= this.windowMs) {
      this.hits.set(clientId, { windowStart: t, count: 1 });
      return true;
    }
    entry.count++;
    return entry.count <= this.limit;
  }
}

function cacheKey(ctx: TutorContext): string {
  const r = ctx.request;
  const material = JSON.stringify([
    r.skill,
    r.playerColor,
    r.moves.join(' '),
    ctx.facts.bestMove.uci,
    ctx.candidates.map((c) => [c.uci, c.score.kind, c.score.value]),
    ctx.facts.lastMove?.classification ?? null,
    ctx.facts.lastMove?.bestAlternative ?? null,
  ]);
  return createHash('sha256').update(material).digest('hex');
}

export const NOT_CONFIGURED_NOTICE =
  'The AI tutor is not configured here, so this explanation was written directly from the engine analysis. Add an OpenAI API key (top of the page) for AI explanations.';
export const USER_KEY_REJECTED_NOTICE =
  'OpenAI did not accept the API key you added, so this explanation comes directly from the engine analysis. Check the key at the top of the page.';

export function createTutorService(options: TutorServiceOptions): TutorService {
  const maxAttempts = options.maxAttempts ?? 2;
  const logger = options.logger ?? consoleLogger;
  const limiter = new RateLimiter(options.rateLimit?.requests ?? 20, options.rateLimit?.windowMs ?? 60_000, options.now);
  const cacheSize = options.cacheSize ?? 200;
  const cache = new Map<string, TutorResponse>();

  async function narrate(
    narrator: Narrator | null,
    usingPlayerKey: boolean,
    ctx: TutorContext,
    attempts: AttemptTrace[],
  ): Promise<{ response: TutorResponse; cacheable: boolean }> {
    if (!narrator) {
      return {
        response: {
          source: 'engine',
          notice: NOT_CONFIGURED_NOTICE,
          facts: ctx.facts,
          narrative: buildFallbackNarrative(ctx),
        },
        cacheable: false,
      };
    }

    let retry: RetryFeedback | null = null;
    let failure: NarratorError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const raw = await narrator.generate(buildTutorPrompt(ctx, retry));
        const result = validateNarrative(raw, ctx);
        attempts.push({ attempt, passed: result.ok, failures: result.ok ? [] : result.failures, output: raw });
        if (result.ok) {
          return { response: { source: 'ai', notice: null, facts: ctx.facts, narrative: result.narrative }, cacheable: true };
        }
        retry = { failures: result.failures, previous: raw };
        if (options.verboseDiagnostics) logger.warn(formatRejection(ctx, attempt, result.failures, raw));
        else logger.warn('AI explanation rejected by fact checker', { attempt, rules: [...new Set(result.failures.map((f) => f.rule))] });
      } catch (err) {
        failure = err instanceof NarratorError ? err : new NarratorError('unavailable', 'Unexpected narrator failure');
        attempts.push({ attempt, passed: false, failures: [], errorCode: failure.code });
        logger.warn('AI explanation request failed', { attempt, code: failure.code, detail: failure.message });
        // Retrying cannot fix bad credentials, a bad model name or an exhausted quota.
        if (['auth', 'model', 'rate-limited'].includes(failure.code)) break;
      }
    }

    const notice =
      failure && failure.code === 'auth' && usingPlayerKey
        ? USER_KEY_REJECTED_NOTICE
        : failure && failure.code === 'rate-limited'
        ? 'The AI tutor is busy right now, so this explanation comes directly from the engine analysis.'
        : failure
          ? 'The AI tutor is unavailable right now, so this explanation comes directly from the engine analysis.'
          : FACT_CHECK_NOTICE;
    return { response: { source: 'engine', notice, facts: ctx.facts, narrative: buildFallbackNarrative(ctx) }, cacheable: false };
  }

  return {
    aiConfigured: options.narrator !== null,
    async handle({ body, clientId, apiKey }) {
      if (!limiter.allow(clientId)) {
        return { status: 429, body: errorBody('rate-limited', 'Too many hint requests. Please wait a moment and try again.') };
      }
      const parsed = tutorRequestSchema.safeParse(body);
      if (!parsed.success) {
        return { status: 400, body: errorBody('invalid-request', 'The hint request was not valid.') };
      }

      let ctx: TutorContext;
      try {
        ctx = buildTutorContext(parsed.data);
      } catch (err) {
        if (err instanceof TutorInputError) {
          const status = err.code === 'not-players-turn' || err.code === 'game-over' ? 409 : 400;
          return { status, body: errorBody(err.code, err.message) };
        }
        throw err;
      }

      // A player's own key wins over the deployment's: it's their quota.
      const usingPlayerKey = Boolean(apiKey && options.createNarrator);
      const narrator = usingPlayerKey ? options.createNarrator!(apiKey!) : options.narrator;

      const trace = (outcome: TutorTrace['outcome'], attempts: AttemptTrace[]) =>
        options.onTrace?.({ fen: ctx.fen, skill: ctx.request.skill, model: narrator?.model ?? null, outcome, attempts });

      const key = cacheKey(ctx);
      const hit = cache.get(key);
      if (hit) {
        trace('cached', []);
        return { status: 200, body: hit };
      }

      const attempts: AttemptTrace[] = [];
      const { response, cacheable } = await narrate(narrator, usingPlayerKey, ctx, attempts);
      const last = attempts[attempts.length - 1];
      trace(!narrator ? 'engine-only' : response.source === 'engine' ? 'fallback' : last?.attempt === 1 ? 'first-pass' : 'retry', attempts);
      if (cacheable) {
        cache.set(key, response);
        while (cache.size > cacheSize) {
          const oldest = cache.keys().next().value;
          if (oldest === undefined) break;
          cache.delete(oldest);
        }
      }
      return { status: 200, body: response };
    },
  };
}

/** Builds the service from environment variables (names only; values are never logged). */
export function createTutorServiceFromEnv(
  env: Record<string, string | undefined>,
  logger: Logger = consoleLogger,
  options: { verboseDiagnostics?: boolean } = {},
): TutorService {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) logger.warn('OPENAI_API_KEY is not set — the tutor will use engine-only explanations unless a player adds their own key');
  const createNarrator = (key: string) => createOpenAINarrator({ apiKey: key, model: env.OPENAI_MODEL });
  const narrator = apiKey ? createNarrator(apiKey) : null;
  return createTutorService({ narrator, createNarrator, logger, verboseDiagnostics: options.verboseDiagnostics });
}
