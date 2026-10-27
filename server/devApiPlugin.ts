// Serves the same /api handlers inside `vite` (dev) and `vite preview`, so local
// development needs no Vercel CLI and behaves like production.
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Connect, Plugin } from 'vite';
import { MAX_REQUEST_BYTES } from '../src/shared/tutorProtocol.js';
import { handleHealthHttp, handleTutorHttp } from './http.js';
import { createTutorServiceFromEnv, type TutorService } from './tutorService.js';

async function toRequest(req: IncomingMessage): Promise<Request> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_REQUEST_BYTES + 1) break; // handler will reply 413
    chunks.push(chunk as Buffer);
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (typeof value === 'string') headers.set(name, value);
    else if (Array.isArray(value)) headers.set(name, value.join(', '));
  }
  const url = `http://${req.headers.host ?? 'localhost'}${req.url ?? '/'}`;
  const hasBody = req.method !== 'GET' && req.method !== 'HEAD';
  return new Request(url, { method: req.method, headers, body: hasBody ? Buffer.concat(chunks) : undefined });
}

async function send(res: ServerResponse, response: Response): Promise<void> {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  res.end(Buffer.from(await response.arrayBuffer()));
}

function middleware(getService: () => TutorService): Connect.NextHandleFunction {
  return (req, res, next) => {
    const path = (req.url ?? '').split('?')[0];
    if (path === '/api/tutor') {
      toRequest(req)
        .then((request) => handleTutorHttp(request, getService()))
        .then((response) => send(res, response))
        .catch(next);
      return;
    }
    if (path === '/api/health') {
      send(res, handleHealthHttp(getService())).catch(next);
      return;
    }
    next();
  };
}

/** `env` comes from Vite's loadEnv (includes .env files). Only OPENAI_* names are passed on. */
export function tutorApiPlugin(env: Record<string, string>): Plugin {
  let service: TutorService | null = null;
  const getService = () =>
    // Local dev/preview server: print readable fact-check diagnostics to the terminal
    // (Vercel production uses api/tutor.ts, which logs rule ids only).
    (service ??= createTutorServiceFromEnv({ OPENAI_API_KEY: env.OPENAI_API_KEY, OPENAI_MODEL: env.OPENAI_MODEL }, undefined, { verboseDiagnostics: true }));
  return {
    name: 'chesspal-tutor-api',
    configureServer(server) {
      server.middlewares.use(middleware(getService));
    },
    configurePreviewServer(server) {
      server.middlewares.use(middleware(getService));
    },
  };
}
