/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { tutorApiPlugin } from './server/devApiPlugin';

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // Server-side only: lets `npm run dev` / `npm run preview` read OPENAI_API_KEY
  // from .env. Nothing here is exposed to the browser bundle.
  const env = loadEnv(mode, process.cwd(), '');
  return {
    plugins: [react(), tutorApiPlugin(env)],
    // Only variables with this prefix may ever be inlined into client code.
    // (Deliberately not VITE_, so stale VITE_* entries in a local .env can't leak.)
    envPrefix: 'CHESSPAL_PUBLIC_',
    build: {
      target: 'es2022',
    },
    test: {
      include: ['src/**/*.test.{ts,tsx}', 'server/**/*.test.ts', 'tests/**/*.test.{ts,tsx}'],
      setupFiles: ['tests/setup.ts'],
      environment: 'node',
      testTimeout: 30_000,
      restoreMocks: true,
    },
  };
});
