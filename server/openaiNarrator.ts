// OpenAI-backed narrator: turns a verified-facts prompt into structured JSON.
// Uses the Responses API with a strict JSON schema (Structured Outputs), so the
// app never parses free-form prose. The result is still re-validated by zod
// and by narrativeValidator.ts before anyone sees it.

import OpenAI from 'openai';
import { NARRATIVE_JSON_SCHEMA, type TutorPrompt } from './tutorPrompt.js';

export interface Narrator {
  readonly model: string;
  generate(prompt: TutorPrompt, signal?: AbortSignal): Promise<unknown>;
}

export type NarratorErrorCode = 'timeout' | 'rate-limited' | 'auth' | 'model' | 'unavailable' | 'malformed' | 'aborted';

export class NarratorError extends Error {
  readonly code: NarratorErrorCode;
  constructor(code: NarratorErrorCode, message: string) {
    super(message);
    this.name = 'NarratorError';
    this.code = code;
  }
}

export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';

/** GPT-5 and later, and the o-series, take `reasoning.effort` and reject `temperature`. */
export function isReasoningModel(model: string): boolean {
  return /^(gpt-([5-9]|[1-9]\d)|o\d)/.test(model);
}

/**
 * Maps SDK errors to coarse codes. Never forwards `err.message`: OpenAI's
 * authentication errors echo part of the API key.
 */
export function classifyOpenAIError(err: unknown): NarratorError {
  if (err instanceof NarratorError) return err;
  if (err instanceof OpenAI.APIUserAbortError) return new NarratorError('aborted', 'Request aborted');
  if (err instanceof OpenAI.APIConnectionTimeoutError) return new NarratorError('timeout', 'OpenAI request timed out');
  if (err instanceof OpenAI.APIError) {
    const status = err.status ?? 0;
    if (status === 401 || status === 403) return new NarratorError('auth', `OpenAI rejected the credentials (HTTP ${status})`);
    if (status === 429) return new NarratorError('rate-limited', 'OpenAI rate limit or quota reached (HTTP 429)');
    if (status === 404 || status === 400) return new NarratorError('model', `OpenAI rejected the request (HTTP ${status}); check OPENAI_MODEL`);
    return new NarratorError('unavailable', `OpenAI request failed (HTTP ${status || 'network'})`);
  }
  return new NarratorError('unavailable', 'OpenAI request failed');
}

export function createOpenAINarrator(options: { apiKey: string; model?: string; timeoutMs?: number }): Narrator {
  const model = options.model?.trim() || DEFAULT_OPENAI_MODEL;
  const client = new OpenAI({ apiKey: options.apiKey, timeout: options.timeoutMs ?? 25_000, maxRetries: 1 });
  const reasoning = isReasoningModel(model);

  return {
    model,
    async generate(prompt, signal) {
      let response;
      try {
        response = await client.responses.create(
          {
            model,
            instructions: prompt.system,
            input: prompt.user,
            text: {
              format: { type: 'json_schema', name: 'chesspal_tutor', strict: true, schema: NARRATIVE_JSON_SCHEMA as unknown as Record<string, unknown> },
            },
            max_output_tokens: reasoning ? 6000 : 1500,
            ...(reasoning ? { reasoning: { effort: 'low' as const } } : { temperature: 0.3 }),
            store: false,
          },
          { signal },
        );
      } catch (err) {
        throw classifyOpenAIError(err);
      }
      if (response.status && response.status !== 'completed') {
        throw new NarratorError('malformed', `OpenAI response was ${response.status}`);
      }
      const text = response.output_text;
      if (!text) throw new NarratorError('malformed', 'OpenAI returned no text (possibly a refusal)');
      try {
        return JSON.parse(text) as unknown;
      } catch {
        throw new NarratorError('malformed', 'OpenAI returned invalid JSON');
      }
    },
  };
}
