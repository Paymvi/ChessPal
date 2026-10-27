// Orchestrates one tutor request:
//   validate input → replay + verify (tutorContext) → cache → language model
//   → validate output (retry once with the fact-checker's feedback)
//   → deterministic fallback if anything goes wrong.
// The response always contains engine-verified facts; only the prose varies.

import { createHash } from 'node:crypto';
import { tutorRequestSchema, type TutorErrorBody, type TutorResponse } from '../src/shared/tutorProtocol.js';
import { buildFallbackNarrative } from './fallbackNarrative.js';
import { validateNarrative } from './narrativeValidator.js';
import { NarratorError, createOpenAINarrator, type Narrator } from './openaiNarrator.js';
import { buildTutorContext, TutorInputError, type TutorContext } from './tutorContext.js';
import { buildTutorPrompt } from './tutorPrompt.js';

export interface ServiceResult {
  status: number;
  body: TutorResponse | TutorErrorBody;
}

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface TutorServiceOptions {
  narrator: Narrator | null;
  maxAttempts?: number;
  rateLimit?: { requests: number; windowMs: number };
  cacheSize?: number;
  logger?: Logger;
  now?: () => number;
}

export interface TutorService {
  handle(input: { body: unknown; clientId: string }): Promise<ServiceResult>;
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

export function createTutorService(options: TutorServiceOptions): TutorService {
  const narrator = options.narrator;
  const maxAttempts = options.maxAttempts ?? 2;
  const logger = options.logger ?? consoleLogger;
  const limiter = new RateLimiter(options.rateLimit?.requests ?? 20, options.rateLimit?.windowMs ?? 60_000, options.now);
  const cacheSize = options.cacheSize ?? 200;
  const cache = new Map<string, TutorResponse>();

  async function narrate(ctx: TutorContext): Promise<{ response: TutorResponse; cacheable: boolean }> {
    if (!narrator) {
      return {
        response: {
          source: 'engine',
          notice: 'The AI tutor is not configured, so this explanation was generated directly from the engine analysis.',
          facts: ctx.facts,
          narrative: buildFallbackNarrative(ctx),
        },
        cacheable: false,
      };
    }

    let issues: string[] = [];
    let failure: NarratorError | null = null;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const raw = await narrator.generate(buildTutorPrompt(ctx, issues));
        const result = validateNarrative(raw, ctx);
        if (result.ok) {
          return { response: { source: 'ai', notice: null, facts: ctx.facts, narrative: result.narrative }, cacheable: true };
        }
        issues = result.issues;
        logger.warn('AI explanation rejected by fact checker', { attempt, issues });
      } catch (err) {
        failure = err instanceof NarratorError ? err : new NarratorError('unavailable', 'Unexpected narrator failure');
        logger.warn('AI explanation request failed', { attempt, code: failure.code, detail: failure.message });
        // Retrying cannot fix bad credentials, a bad model name or an exhausted quota.
        if (['auth', 'model', 'rate-limited'].includes(failure.code)) break;
      }
    }

    const notice =
      failure && failure.code === 'rate-limited'
        ? 'The AI tutor is busy right now, so this explanation comes directly from the engine analysis.'
        : failure
          ? 'The AI tutor is unavailable right now, so this explanation comes directly from the engine analysis.'
          : "The AI tutor's explanation did not pass ChessPal's fact check, so this one comes directly from the engine analysis.";
    return { response: { source: 'engine', notice, facts: ctx.facts, narrative: buildFallbackNarrative(ctx) }, cacheable: false };
  }

  return {
    aiConfigured: narrator !== null,
    async handle({ body, clientId }) {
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

      const key = cacheKey(ctx);
      const hit = cache.get(key);
      if (hit) return { status: 200, body: hit };

      const { response, cacheable } = await narrate(ctx);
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
export function createTutorServiceFromEnv(env: Record<string, string | undefined>, logger: Logger = consoleLogger): TutorService {
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) logger.warn('OPENAI_API_KEY is not set — the tutor will use engine-only explanations');
  const narrator = apiKey ? createOpenAINarrator({ apiKey, model: env.OPENAI_MODEL }) : null;
  return createTutorService({ narrator, logger });
}
