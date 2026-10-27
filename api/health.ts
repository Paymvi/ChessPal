// Vercel Function: GET /api/health — reports whether the AI tutor is configured (never the key itself).
import { handleHealthHttp } from '../server/http.js';
import { createTutorServiceFromEnv } from '../server/tutorService.js';

const service = createTutorServiceFromEnv(process.env);

export function GET(): Response {
  return handleHealthHttp(service);
}
