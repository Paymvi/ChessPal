import { describe, expect, it, vi } from 'vitest';
import OpenAI from 'openai';
import { tutorResponseSchema, type TutorResponse } from '../src/shared/tutorProtocol';
import { buildFallbackNarrative } from './fallbackNarrative';
import { classifyOpenAIError, NarratorError, type Narrator } from './openaiNarrator';
import { buildTutorContext } from './tutorContext';
import { buildTutorPrompt, NARRATIVE_JSON_SCHEMA } from './tutorPrompt';
import { createTutorService, createTutorServiceFromEnv, RateLimiter, type Logger } from './tutorService';
import { validateNarrative } from './narrativeValidator';
import { goodNarrative, sampleRequest } from './testHelpers';

const silent: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

function narrator(...outputs: (unknown | Error)[]): Narrator & { calls: number; prompts: string[] } {
  const n = {
    model: 'test-model',
    calls: 0,
    prompts: [] as string[],
    async generate(prompt: { user: string }) {
      n.prompts.push(prompt.user);
      const out = outputs[Math.min(n.calls, outputs.length - 1)];
      n.calls++;
      if (out instanceof Error) throw out;
      return out;
    },
  };
  return n;
}

async function call(service: ReturnType<typeof createTutorService>, body: unknown = sampleRequest(), clientId = 'c1') {
  return service.handle({ body, clientId });
}

describe('tutor service', () => {
  it('returns AI text plus engine-verified facts when the narrative passes the fact check', async () => {
    const service = createTutorService({ narrator: narrator(goodNarrative()), logger: silent });
    const res = await call(service);
    expect(res.status).toBe(200);
    const body = tutorResponseSchema.parse(res.body);
    expect(body.source).toBe('ai');
    expect(body.facts.bestMove.san).toBe('Nf3');
    expect(body.narrative.guidance).toContain('Nf3');
  });

  it('retries once with the fact-checker feedback, then succeeds', async () => {
    const n = narrator(goodNarrative({ guidance: 'Play Qh5!' }), goodNarrative());
    const service = createTutorService({ narrator: n, logger: silent });
    const body = (await call(service)).body as TutorResponse;
    expect(n.calls).toBe(2);
    // The retry gets specific, structured feedback plus the rejected answer to edit.
    expect(n.prompts[1]).toMatch(/fact checker rejected your previous answer/);
    expect(n.prompts[1]).toMatch(/\[guidance\] guidance recommends Qh5 instead of the engine's best move Nf3/);
    expect(n.prompts[1]).toMatch(/In guidance, recommend only the engine move/);
    expect(n.prompts[1]).toContain('"guidance":"Play Qh5!"');
    expect(n.prompts[0]).not.toMatch(/rejected/);
    expect(body.source).toBe('ai');
  });

  it('never shows known-bad analysis: falls back to engine text after repeated failures', async () => {
    const n = narrator(goodNarrative({ guidance: 'Play Qh5!' }));
    const service = createTutorService({ narrator: n, logger: silent });
    const body = (await call(service)).body as TutorResponse;
    expect(n.calls).toBe(2);
    expect(body.source).toBe('engine');
    // Honest about the fallback, and clear that the engine facts are still trustworthy.
    expect(body.notice).toMatch(/couldn't verify every claim in the AI tutor's explanation/);
    expect(body.notice).toMatch(/Stockfish's analysis/);
    expect(body.narrative.guidance).toBe('Stockfish recommends Nf3.');
  });

  it('development diagnostics explain each rejection; production logs only rule ids', async () => {
    const devWarn = vi.fn();
    const n1 = narrator(goodNarrative({ guidance: 'Play Qh5!', summary: 'The bishop on g5 is strong.' }), goodNarrative());
    await call(createTutorService({ narrator: n1, logger: { ...silent, warn: devWarn }, verboseDiagnostics: true }));
    const report = String(devWarn.mock.calls[0][0]);
    expect(report).toMatch(/^Tutor validation failed/);
    expect(report).toMatch(/Position: rnbqkbnr\/pppp1ppp/);
    expect(report).toMatch(/Skill:\s+beginner/);
    expect(report).toMatch(/Attempt:\s+1/);
    expect(report).toMatch(/- \[piece-square\] summary refers to a bishop on g5, but there is none/);
    expect(report).toMatch(/- \[guidance-other-move\]/);
    expect(report).toMatch(/guidance: Play Qh5!/);

    const prodWarn = vi.fn();
    const n2 = narrator(goodNarrative({ guidance: 'Play Qh5!' }), goodNarrative());
    await call(createTutorService({ narrator: n2, logger: { ...silent, warn: prodWarn } }));
    expect(prodWarn).toHaveBeenCalledWith('AI explanation rejected by fact checker', { attempt: 1, rules: ['guidance-other-move'] });
    expect(JSON.stringify(prodWarn.mock.calls)).not.toMatch(/Qh5/);
  });

  it('reports a trace of every attempt (reliability harness)', async () => {
    const traces: unknown[] = [];
    const n = narrator(goodNarrative({ guidance: 'Play Qh5!' }), goodNarrative());
    await call(createTutorService({ narrator: n, logger: silent, onTrace: (t) => traces.push(t) }));
    expect(traces).toEqual([
      expect.objectContaining({
        outcome: 'retry',
        skill: 'beginner',
        model: 'test-model',
        attempts: [
          expect.objectContaining({ attempt: 1, passed: false, failures: [expect.objectContaining({ rule: 'guidance-other-move', field: 'guidance', token: 'Qh5' })] }),
          expect.objectContaining({ attempt: 2, passed: true, failures: [] }),
        ],
      }),
    ]);
  });

  it('handles malformed model output', async () => {
    const service = createTutorService({ narrator: narrator({ nonsense: true }), logger: silent });
    const body = (await call(service)).body as TutorResponse;
    expect(body.source).toBe('engine');
  });

  it('handles OpenAI failures and timeouts gracefully', async () => {
    const n = narrator(new NarratorError('timeout', 'timed out'));
    const service = createTutorService({ narrator: n, logger: silent });
    const res = await call(service);
    expect(res.status).toBe(200);
    expect((res.body as TutorResponse).notice).toMatch(/unavailable/);
    expect(n.calls).toBe(2); // timeouts are retried
  });

  it('does not retry auth / model / quota errors', async () => {
    for (const code of ['auth', 'model', 'rate-limited'] as const) {
      const n = narrator(new NarratorError(code, code));
      const body = (await call(createTutorService({ narrator: n, logger: silent }))).body as TutorResponse;
      expect(n.calls).toBe(1);
      expect(body.source).toBe('engine');
    }
  });

  it('works without any AI configuration (engine-only explanations)', async () => {
    const service = createTutorService({ narrator: null, logger: silent });
    expect(service.aiConfigured).toBe(false);
    const body = (await call(service)).body as TutorResponse;
    expect(body.source).toBe('engine');
    expect(body.notice).toMatch(/not configured/);
    expect(validateNarrative(body.narrative, buildTutorContext(sampleRequest())).ok).toBe(true);
  });

  it("uses a player's own key for that request only, over the server's", async () => {
    const serverNarrator = narrator(goodNarrative());
    const playerNarrator = narrator(goodNarrative());
    const keys: string[] = [];
    const service = createTutorService({
      narrator: serverNarrator,
      createNarrator: (k) => (keys.push(k), playerNarrator),
      logger: silent,
    });
    const body = (await service.handle({ body: sampleRequest(), clientId: 'c1', apiKey: 'sk-player-key-0123456789abcdef' })).body as TutorResponse;
    expect(body.source).toBe('ai');
    expect(keys).toEqual(['sk-player-key-0123456789abcdef']);
    expect(playerNarrator.calls).toBe(1);
    expect(serverNarrator.calls).toBe(0);
    expect(JSON.stringify(body)).not.toContain('sk-player');
  });

  it('gives AI explanations to a player with a key even when the server has none', async () => {
    const service = createTutorService({ narrator: null, createNarrator: () => narrator(goodNarrative()), logger: silent });
    expect(service.aiConfigured).toBe(false);
    const withKey = (await service.handle({ body: sampleRequest(), clientId: 'c1', apiKey: 'sk-player-key-0123456789abcdef' })).body as TutorResponse;
    expect(withKey.source).toBe('ai');
  });

  it("tells the player when OpenAI rejects their key (no retry)", async () => {
    const n = narrator(new NarratorError('auth', 'rejected'));
    const service = createTutorService({ narrator: null, createNarrator: () => n, logger: silent });
    const body = (await service.handle({ body: sampleRequest(), clientId: 'c1', apiKey: 'sk-bad-key-0123456789abcdefgh' })).body as TutorResponse;
    expect(n.calls).toBe(1);
    expect(body.source).toBe('engine');
    expect(body.notice).toMatch(/did not accept the API key you added/);
  });

  it('ignores player keys when no narrator factory is configured', async () => {
    const service = createTutorService({ narrator: null, logger: silent });
    const body = (await service.handle({ body: sampleRequest(), clientId: 'c1', apiKey: 'sk-player-key-0123456789abcdef' })).body as TutorResponse;
    expect(body.notice).toMatch(/not configured/);
  });

  it('builds a service without a key from env and never needs the key value elsewhere', () => {
    const warn = vi.fn();
    const service = createTutorServiceFromEnv({}, { ...silent, warn });
    expect(service.aiConfigured).toBe(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('OPENAI_API_KEY is not set'));
  });

  it('rejects invalid payloads with 400 and illegal games with 400/409', async () => {
    const service = createTutorService({ narrator: null, logger: silent });
    expect((await call(service, { hello: 'world' })).status).toBe(400);
    expect((await call(service, { ...sampleRequest(), moves: ['e2e4\ngo infinite'] })).status).toBe(400);
    expect((await call(service, sampleRequest({ moves: ['e2e4', 'e2e4'] }))).status).toBe(400);
    expect((await call(service, sampleRequest({ moves: ['e2e4'] }))).status).toBe(409);
    expect((await call(service, { ...sampleRequest(), moves: Array(601).fill('e2e4') })).status).toBe(400);
  });

  it('caches identical verified requests (no duplicate OpenAI calls)', async () => {
    const n = narrator(goodNarrative());
    const service = createTutorService({ narrator: n, logger: silent });
    await call(service);
    await call(service);
    expect(n.calls).toBe(1);
    await call(service, sampleRequest({ skill: 'new' }));
    expect(n.calls).toBe(2); // different skill level → new explanation
  });

  it('rate-limits per client', async () => {
    const service = createTutorService({ narrator: null, logger: silent, rateLimit: { requests: 2, windowMs: 60_000 } });
    expect((await call(service, sampleRequest(), 'a')).status).toBe(200);
    expect((await call(service, sampleRequest(), 'a')).status).toBe(200);
    expect((await call(service, sampleRequest(), 'a')).status).toBe(429);
    expect((await call(service, sampleRequest(), 'b')).status).toBe(200);
  });
});

describe('rate limiter', () => {
  it('resets after the window', () => {
    let t = 0;
    const limiter = new RateLimiter(1, 1000, () => t);
    expect(limiter.allow('x')).toBe(true);
    expect(limiter.allow('x')).toBe(false);
    t = 1000;
    expect(limiter.allow('x')).toBe(true);
  });
});

describe('prompt and schema', () => {
  it('sends verified facts as data and states the anti-hallucination rules', () => {
    const prompt = buildTutorPrompt(buildTutorContext(sampleRequest()));
    expect(prompt.system).toMatch(/NOT a chess engine/);
    expect(prompt.user).toContain('"bestMove": "Nf3"');
    expect(prompt.user).toContain('"classification": "Best move"');
    expect(prompt.user).not.toMatch(/sk-/);
  });

  it('gives the model a verified piece list, move facts and the quiet-position signal', () => {
    const prompt = buildTutorPrompt(buildTutorContext(sampleRequest())).user;
    expect(prompt).toContain('"yourPieces": "king e1; queen d1; rooks a1, h1; bishops c1 (dark-squared), f1 (light-squared); knights b1, g1; pawns a2, b2, c2, d2, e4, f2, g2, h2"');
    expect(prompt).toMatch(/"bestMoveFacts": \[\s*"develops the knight from g1 for the first time"/);
    expect(prompt).toContain('"forcingTactic": false');
    expect(prompt).toContain('the engine line nets no material');
    expect(prompt).toMatch(/still undeveloped: knight on b1, knight on g1, bishop on c1, bishop on f1/);
  });

  it('tells intermediate players\' prompts to hide the best move', () => {
    const prompt = buildTutorPrompt(buildTutorContext(sampleRequest({ skill: 'intermediate' })));
    expect(prompt.user).toMatch(/summary, opponentIdea: must NOT contain the move Nf3/);
    expect(prompt.user).toMatch(/guidance: point to the idea, the piece or the area of the board without naming Nf3/);
    expect(prompt.user).not.toMatch(/neutral list/); // candidate lists are an Advanced-only allowance
  });

  it('uses a strict JSON schema whose required fields match the narrative', () => {
    expect(NARRATIVE_JSON_SCHEMA.additionalProperties).toBe(false);
    expect([...NARRATIVE_JSON_SCHEMA.required].sort()).toEqual(Object.keys(NARRATIVE_JSON_SCHEMA.properties).sort());
  });
});

describe('fallback narrative', () => {
  it('passes the fact checker at every skill level', () => {
    for (const skill of ['new', 'beginner', 'intermediate', 'advanced'] as const) {
      const ctx = buildTutorContext(sampleRequest({ skill }));
      expect(validateNarrative(buildFallbackNarrative(ctx), ctx).ok, skill).toBe(true);
    }
  });

  it('describes mates and captures factually', () => {
    const ctx = buildTutorContext({
      skill: 'beginner',
      playerColor: 'w',
      moves: ['e2e4', 'e7e5', 'd1h5', 'b8c6', 'f1c4', 'g8f6'],
      analysis: { depth: 18, lines: [{ multipv: 1, depth: 18, score: { kind: 'mate', value: 1 }, pv: ['h5f7'] }] },
      lastMove: null,
    });
    const text = buildFallbackNarrative(ctx);
    expect(text.bestMoveExplanation).toMatch(/Qxf7#.*checkmate/);
    expect(ctx.facts.evaluationText).toBe('You can force checkmate in 1');
  });
});

describe('OpenAI error handling', () => {
  it('maps SDK errors to codes without echoing messages (which can contain key fragments)', () => {
    const authErr = OpenAI.APIError.generate(401, { message: 'Incorrect API key provided: sk-abc***xyz' }, 'Incorrect API key provided: sk-abc***xyz', new Headers());
    const mapped = classifyOpenAIError(authErr);
    expect(mapped.code).toBe('auth');
    expect(mapped.message).not.toMatch(/sk-/);
    expect(classifyOpenAIError(OpenAI.APIError.generate(429, undefined, 'quota', new Headers())).code).toBe('rate-limited');
    expect(classifyOpenAIError(OpenAI.APIError.generate(404, undefined, 'no model', new Headers())).code).toBe('model');
    expect(classifyOpenAIError(new OpenAI.APIConnectionTimeoutError()).code).toBe('timeout');
    expect(classifyOpenAIError(new Error('boom')).code).toBe('unavailable');
  });
});
