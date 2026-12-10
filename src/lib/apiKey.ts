// The player's own OpenAI key, kept only in this browser's localStorage.
// It is sent only to this site's /api/tutor function (same origin), which
// uses it for that one request. Storage can be unavailable: then no key.

import { OPENAI_KEY_RE } from '../shared/tutorProtocol';

const STORAGE_KEY = 'chesspal:openai-key:v1';

export function isValidKeyFormat(key: string): boolean {
  return OPENAI_KEY_RE.test(key.trim());
}

export function loadApiKey(): string | null {
  try {
    const key = window.localStorage.getItem(STORAGE_KEY);
    return key && isValidKeyFormat(key) ? key : null;
  } catch {
    return null;
  }
}

/** Returns false if the key could not be stored (e.g. storage blocked). */
export function saveApiKey(key: string): boolean {
  try {
    window.localStorage.setItem(STORAGE_KEY, key.trim());
    return true;
  } catch {
    return false;
  }
}

export function clearApiKey(): void {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* nothing stored */
  }
}

/** Shows only enough to recognise the key: sk-proj-…a1b2 */
export function maskKey(key: string): string {
  return `${key.slice(0, key.startsWith('sk-proj-') ? 8 : 3)}…${key.slice(-4)}`;
}
