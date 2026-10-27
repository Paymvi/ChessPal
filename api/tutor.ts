// Vercel Function: POST /api/tutor
// The OpenAI key is read from the server environment and never reaches the browser.
import { handleTutorHttp } from '../server/http.js';
import { createTutorServiceFromEnv } from '../server/tutorService.js';

// Module scope: reused across invocations on a warm instance (cache + rate limiter).
const service = createTutorServiceFromEnv(process.env);

export async function POST(request: Request): Promise<Response> {
  return handleTutorHttp(request, service);
}

export async function GET(request: Request): Promise<Response> {
  return handleTutorHttp(request, service);
}
