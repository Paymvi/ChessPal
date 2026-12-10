// Web-standard (Request → Response) HTTP layer shared by the Vercel function
// and the Vite dev/preview middleware, so local and production behave the same.

import { MAX_REQUEST_BYTES, OPENAI_KEY_HEADER, OPENAI_KEY_RE } from '../src/shared/tutorProtocol.js';
import type { TutorService } from './tutorService.js';

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function json(status: number, body: unknown, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...extra } });
}

function error(status: number, code: string, message: string, extra?: Record<string, string>): Response {
  return json(status, { error: { code, message } }, extra);
}

/** Client identifier for rate limiting (first hop of x-forwarded-for on Vercel). */
export function clientIdFrom(request: Request): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') ?? 'local';
}

/**
 * Same-origin check: browsers always send Origin on cross-site POSTs, so this
 * stops other websites from spending this deployment's OpenAI quota through
 * their visitors' browsers. (Non-browser clients are handled by rate limiting.)
 */
function isCrossOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin) return false;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

export async function handleTutorHttp(request: Request, service: TutorService): Promise<Response> {
  try {
    if (request.method !== 'POST') return error(405, 'method-not-allowed', 'Use POST.', { allow: 'POST' });
    if (isCrossOrigin(request)) return error(403, 'forbidden', 'Cross-origin requests are not allowed.');
    if (!(request.headers.get('content-type') ?? '').includes('application/json')) {
      return error(415, 'unsupported-media-type', 'Expected application/json.');
    }
    const declared = Number(request.headers.get('content-length') ?? '0');
    if (declared > MAX_REQUEST_BYTES) return error(413, 'payload-too-large', 'Request is too large.');
    const text = await request.text();
    if (text.length > MAX_REQUEST_BYTES) return error(413, 'payload-too-large', 'Request is too large.');

    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      return error(400, 'invalid-json', 'Request body is not valid JSON.');
    }

    // A player's own OpenAI key (optional). Format-checked here, then used for this request only:
    // never logged, stored, cached or echoed back.
    const rawKey = request.headers.get(OPENAI_KEY_HEADER)?.trim() || null;
    if (rawKey && !OPENAI_KEY_RE.test(rawKey)) {
      return error(400, 'invalid-api-key', 'That does not look like an OpenAI API key. Keys start with "sk-".');
    }

    const result = await service.handle({ body, clientId: clientIdFrom(request), apiKey: rawKey });
    return json(result.status, result.body, result.status === 429 ? { 'retry-after': '30' } : {});
  } catch (err) {
    // Log the error type only; never echo internals to the client.
    console.error('[tutor] unhandled error', err instanceof Error ? err.name : typeof err);
    return error(500, 'internal', 'Something went wrong while preparing the explanation.');
  }
}

export function handleHealthHttp(service: TutorService): Response {
  return json(200, { ok: true, tutor: service.aiConfigured ? 'ai' : 'engine-only' });
}
