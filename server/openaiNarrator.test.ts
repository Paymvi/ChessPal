import { describe, expect, it } from 'vitest';
import { DEFAULT_OPENAI_MODEL, isReasoningModel } from './openaiNarrator';

describe('isReasoningModel', () => {
  it('treats GPT-5 and later, and o-series models, as reasoning models', () => {
    for (const m of ['gpt-5-mini', 'gpt-5.4', 'gpt-6-luna', 'gpt-6.2-sol', 'gpt-10-x', 'o3', 'o4-mini']) expect(isReasoningModel(m), m).toBe(true);
  });

  it('treats older chat models as non-reasoning (temperature allowed)', () => {
    for (const m of ['gpt-4o-mini', 'gpt-4.1', 'gpt-3.5-turbo']) expect(isReasoningModel(m), m).toBe(false);
  });

  it('uses a reasoning model by default', () => {
    expect(isReasoningModel(DEFAULT_OPENAI_MODEL)).toBe(true);
  });
});
