import { describe, expect, it } from 'vitest';
import { handleHealthHttp, handleTutorHttp } from './http';
import { createTutorService } from './tutorService';
import { sampleRequest } from './testHelpers';

const service = createTutorService({ narrator: null, logger: { info() {}, warn() {}, error() {} } });

function req(init: RequestInit & { headers?: Record<string, string> } = {}, path = '/api/tutor') {
  return new Request(`http://chesspal.test${path}`, {
    method: 'POST',
    body: JSON.stringify(sampleRequest()),
    ...init,
    headers: { host: 'chesspal.test', 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
}

describe('tutor HTTP endpoint', () => {
  it('serves a valid same-origin request', async () => {
    const res = await handleTutorHttp(req({ headers: { origin: 'http://chesspal.test' } }), service);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect((await res.json()).facts.bestMove.san).toBe('Nf3');
  });

  it("passes a player's key to the service for that request and never echoes it", async () => {
    const seen: (string | null | undefined)[] = [];
    const spy = { aiConfigured: false, handle: async (i: { body: unknown; clientId: string; apiKey?: string | null }) => (seen.push(i.apiKey), service.handle(i)) };
    const key = 'sk-proj-abcdefghijklmnopqrstuvwxyz012345';
    const res = await handleTutorHttp(req({ headers: { 'x-openai-key': `  ${key}  ` } }), spy);
    expect(res.status).toBe(200);
    expect(seen).toEqual([key]);
    expect(await res.text()).not.toContain(key);
  });

  it('sends no key when the header is absent', async () => {
    const seen: (string | null | undefined)[] = [];
    const spy = { aiConfigured: false, handle: async (i: { body: unknown; clientId: string; apiKey?: string | null }) => (seen.push(i.apiKey), service.handle(i)) };
    await handleTutorHttp(req(), spy);
    expect(seen).toEqual([null]);
  });

  it('rejects a malformed key without echoing it', async () => {
    for (const bad of ['not-a-key', 'sk-short', 'sk-has spaces inside the key value', 'sk-<script>alert(1)</script>xxxxxxxx']) {
      const res = await handleTutorHttp(req({ headers: { 'x-openai-key': bad } }), service);
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(JSON.parse(text).error.code).toBe('invalid-api-key');
      expect(text).not.toContain(bad);
    }
  });

  it('rejects other methods', async () => {
    const res = await handleTutorHttp(new Request('http://chesspal.test/api/tutor', { method: 'GET' }), service);
    expect(res.status).toBe(405);
    expect(res.headers.get('allow')).toBe('POST');
  });

  it('rejects cross-origin browser requests', async () => {
    const res = await handleTutorHttp(req({ headers: { origin: 'https://evil.example' } }), service);
    expect(res.status).toBe(403);
  });

  it('requires JSON', async () => {
    const res = await handleTutorHttp(req({ headers: { 'content-type': 'text/plain' } }), service);
    expect(res.status).toBe(415);
  });

  it('rejects oversized bodies', async () => {
    const res = await handleTutorHttp(req({ body: JSON.stringify({ pad: 'x'.repeat(70_000) }) }), service);
    expect(res.status).toBe(413);
  });

  it('rejects invalid JSON without leaking details', async () => {
    const res = await handleTutorHttp(req({ body: '{not json' }), service);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: { code: 'invalid-json', message: 'Request body is not valid JSON.' } });
  });

  it('returns a generic 500 if the service throws', async () => {
    const broken = { aiConfigured: false, handle: async () => { throw new Error('secret internals'); } };
    const res = await handleTutorHttp(req(), broken);
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toMatch(/secret internals/);
  });

  it('adds Retry-After on 429', async () => {
    const limited = createTutorService({ narrator: null, rateLimit: { requests: 0, windowMs: 60_000 }, logger: { info() {}, warn() {}, error() {} } });
    await handleTutorHttp(req(), limited);
    const res = await handleTutorHttp(req(), limited);
    expect(res.status).toBe(429);
    expect(res.headers.get('retry-after')).toBe('30');
  });

  it('health reports tutor mode only (never configuration values)', async () => {
    const res = handleHealthHttp(service);
    expect(await res.json()).toEqual({ ok: true, tutor: 'engine-only' });
  });
});
