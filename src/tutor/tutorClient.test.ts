import { describe, expect, it, vi } from 'vitest';
import { createTutorClient, TutorRequestError } from './tutorClient';
import { sampleRequest } from '../../server/testHelpers';
import { createTutorService } from '../../server/tutorService';
import { handleTutorHttp } from '../../server/http';

// A fetch that routes to the real server handler (engine-only mode).
const service = createTutorService({ narrator: null, logger: { info() {}, warn() {}, error() {} } });
const serverFetch: typeof fetch = async (input, init) =>
  handleTutorHttp(new Request(new URL(String(input), 'http://chesspal.test'), { ...init, headers: { ...(init?.headers as Record<string, string>), host: 'chesspal.test' } }), service);

describe('tutor client', () => {
  it('uses a relative URL (no hardcoded localhost) and validates the response', async () => {
    const fetchImpl = vi.fn(serverFetch);
    const client = createTutorClient({ fetchImpl });
    const res = await client.requestExplanation(sampleRequest());
    expect(fetchImpl.mock.calls[0][0]).toBe('/api/tutor');
    expect(res.facts.bestMove.san).toBe('Nf3');
  });

  it('caches identical requests', async () => {
    const fetchImpl = vi.fn(serverFetch);
    const client = createTutorClient({ fetchImpl });
    await client.requestExplanation(sampleRequest());
    await client.requestExplanation(sampleRequest());
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('turns server errors into friendly messages', async () => {
    const client = createTutorClient({
      fetchImpl: async () => new Response(JSON.stringify({ error: { code: 'rate-limited', message: 'x' } }), { status: 429 }),
    });
    await expect(client.requestExplanation(sampleRequest())).rejects.toMatchObject({ code: 'rate-limited', message: expect.stringMatching(/wait/) });
  });

  it('rejects responses that fail schema validation', async () => {
    const client = createTutorClient({ fetchImpl: async () => new Response(JSON.stringify({ suggestion: 'old format' })) });
    await expect(client.requestExplanation(sampleRequest())).rejects.toMatchObject({ code: 'bad-response' });
  });

  it('reports network failures', async () => {
    const client = createTutorClient({ fetchImpl: async () => { throw new TypeError('Failed to fetch'); } });
    await expect(client.requestExplanation(sampleRequest())).rejects.toBeInstanceOf(TutorRequestError);
  });

  it('times out instead of loading forever', async () => {
    const client = createTutorClient({
      timeoutMs: 20,
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    });
    await expect(client.requestExplanation(sampleRequest())).rejects.toMatchObject({ code: 'timeout' });
  });

  it('propagates caller cancellation as an abort (not an error message)', async () => {
    const controller = new AbortController();
    const client = createTutorClient({
      fetchImpl: (_input, init) =>
        new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')))),
    });
    const p = client.requestExplanation(sampleRequest(), controller.signal);
    controller.abort();
    await expect(p).rejects.toMatchObject({ name: 'AbortError' });
  });
});
