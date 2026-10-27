// Separate Vitest project for the tutor reliability harness (never part of `npm test`).
//
//   npm run reliability:corpus   real Stockfish → tests/reliability/corpus.generated.json
//   npm run reliability:live     live OpenAI generations over the corpus (costs API credits)
//   npm run reliability:replay   re-validate recorded model outputs with the current fact checker
//
// OPENAI_API_KEY / OPENAI_MODEL are read from the environment or .env by Vite's
// loadEnv and handed to the test process; their values are never printed.
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const pass = (name: string) => (env[name] ? { [name]: env[name] } : {});
  return {
    test: {
      include: ['tests/reliability/**/*.eval.ts'],
      environment: 'node',
      testTimeout: 3_600_000,
      hookTimeout: 120_000,
      env: { ...pass('OPENAI_API_KEY'), ...pass('OPENAI_MODEL') },
    },
  };
});
