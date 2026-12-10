// Browser client for POST /api/tutor (relative URL — works locally and on any deployment).

import { OPENAI_KEY_HEADER, tutorErrorSchema, tutorResponseSchema, type TutorRequest, type TutorResponse } from '../shared/tutorProtocol';

export class TutorRequestError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'TutorRequestError';
    this.code = code;
  }
}

export interface TutorClient {
  requestExplanation(request: TutorRequest, signal?: AbortSignal): Promise<TutorResponse>;
}

const FRIENDLY: Record<string, string> = {
  'rate-limited': 'Too many hint requests. Please wait a few seconds and try again.',
  network: 'Could not reach ChessPal. Check your connection and try again.',
  timeout: 'The tutor took too long to answer. Please try again.',
  'bad-response': 'The tutor sent an unexpected answer. Please try again.',
  'invalid-api-key': 'The OpenAI API key you added doesn’t look right. Check it at the top of the page.',
};

export function createTutorClient(
  options: {
    endpoint?: string;
    timeoutMs?: number;
    fetchImpl?: typeof fetch;
    /** The player's own OpenAI key, read fresh for every request (null: use the server's, if any). */
    getApiKey?: () => string | null;
  } = {},
): TutorClient {
  const endpoint = options.endpoint ?? '/api/tutor';
  const timeoutMs = options.timeoutMs ?? 70_000;
  const fetchImpl = options.fetchImpl ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
  const cache = new Map<string, TutorResponse>();

  return {
    async requestExplanation(request, signal) {
      const key = JSON.stringify(request);
      const cached = cache.get(key);
      if (cached) return cached;

      // Manual signal combination (AbortSignal.any needs Safari 17.4+).
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, timeoutMs);
      const onCallerAbort = () => controller.abort();
      if (signal?.aborted) controller.abort();
      signal?.addEventListener('abort', onCallerAbort, { once: true });

      let res: Response;
      try {
        const apiKey = options.getApiKey?.() ?? null;
        res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(apiKey ? { [OPENAI_KEY_HEADER]: apiKey } : {}) },
          body: key,
          signal: controller.signal,
        });
      } catch (err) {
        if (signal?.aborted) throw err; // caller cancelled: propagate as-is
        if (timedOut) throw new TutorRequestError('timeout', FRIENDLY.timeout);
        throw new TutorRequestError('network', FRIENDLY.network);
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener('abort', onCallerAbort);
      }

      let body: unknown;
      try {
        body = await res.json();
      } catch {
        throw new TutorRequestError('bad-response', FRIENDLY['bad-response']);
      }

      if (!res.ok) {
        const parsedError = tutorErrorSchema.safeParse(body);
        const code = parsedError.success ? parsedError.data.error.code : `http-${res.status}`;
        const message = FRIENDLY[code] ?? (parsedError.success ? parsedError.data.error.message : 'The tutor is unavailable right now. Please try again.');
        throw new TutorRequestError(code, message);
      }

      const parsed = tutorResponseSchema.safeParse(body);
      if (!parsed.success) throw new TutorRequestError('bad-response', FRIENDLY['bad-response']);
      // Only AI answers are kept: an engine-only answer may change once a key is added or fixed.
      if (parsed.data.source === 'ai') {
        if (cache.size > 100) cache.clear();
        cache.set(key, parsed.data);
      }
      return parsed.data;
    },
  };
}
