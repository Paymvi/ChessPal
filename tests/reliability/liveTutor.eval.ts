// Live tutor reliability harness: runs the real tutor service (real prompt,
// real OpenAI narrator, real fact checker, real retry) over the analysed corpus
// and records what happened on every attempt.
//
//   npm run reliability:live
//
// Environment (all optional):
//   RELIABILITY_LABEL        output name → tests/reliability/results/<label>.json (default "live")
//   RELIABILITY_CONCURRENCY  parallel requests (default 6)
//   RELIABILITY_LIMIT        only the first N jobs (smoke runs)
//   RELIABILITY_CATEGORY     only one corpus category (opening|tactical|middlegame|endgame)
//
// Requires OPENAI_API_KEY in the environment or .env. The key is passed to the
// OpenAI SDK only; it is never printed or written to the results.

import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { createOpenAINarrator } from '../../server/openaiNarrator';
import { createTutorService, type Logger, type TutorTrace } from '../../server/tutorService';
import { SKILL_LEVELS, type SkillLevel } from '../../src/shared/tutorLevels';
import type { TutorResponse } from '../../src/shared/tutorProtocol';
import type { GeneratedCorpus, GeneratedPosition } from './corpusTypes';
import { formatReport, type ReliabilityRecord } from './metrics';

const silent: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** Openings at every level; other positions at two rotating levels (keeps API usage moderate). */
export function jobsFor(positions: GeneratedPosition[]): { position: GeneratedPosition; skill: SkillLevel }[] {
  const pairs: SkillLevel[][] = [
    ['new', 'intermediate'],
    ['beginner', 'advanced'],
  ];
  let rotation = 0;
  return positions.flatMap((position) => {
    const skills = position.category === 'opening' ? [...SKILL_LEVELS] : pairs[rotation++ % pairs.length];
    return skills.map((skill) => ({ position, skill }));
  });
}

it('runs live tutor generations over the corpus', async () => {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.log('[reliability] OPENAI_API_KEY is not configured — skipping live run');
    return;
  }
  const label = process.env.RELIABILITY_LABEL ?? 'live';
  const concurrency = Number(process.env.RELIABILITY_CONCURRENCY ?? 6);
  const corpus = JSON.parse(readFileSync(join(__dirname, 'corpus.generated.json'), 'utf8')) as GeneratedCorpus;
  let jobs = jobsFor(corpus.positions.filter((p) => !process.env.RELIABILITY_CATEGORY || p.category === process.env.RELIABILITY_CATEGORY));
  if (process.env.RELIABILITY_LIMIT) jobs = jobs.slice(0, Number(process.env.RELIABILITY_LIMIT));

  const dir = join(__dirname, 'results');
  mkdirSync(dir, { recursive: true });
  const logFile = join(dir, `${label}.log`);
  writeFileSync(logFile, '');
  const log = (line: string) => {
    console.log(line);
    appendFileSync(logFile, `${line}\n`);
  };

  const narrator = createOpenAINarrator({ apiKey, model: process.env.OPENAI_MODEL, timeoutMs: 60_000 });
  const records: ReliabilityRecord[] = [];
  let next = 0;

  async function worker() {
    while (next < jobs.length) {
      const { position, skill } = jobs[next++];
      let trace: TutorTrace | null = null;
      const service = createTutorService({ narrator, logger: silent, rateLimit: { requests: 1e9, windowMs: 1 }, onTrace: (t) => (trace = t) });
      const started = Date.now();
      const res = await service.handle({ body: { ...position.request, skill }, clientId: 'harness' });
      const body = res.body as TutorResponse;
      const t = trace as TutorTrace | null;
      if (res.status !== 200 || !t) throw new Error(`${position.id}/${skill}: HTTP ${res.status}`);
      records.push({
        id: position.id,
        category: position.category,
        phase: position.phase,
        tags: position.tags,
        fen: position.fen,
        san: position.san,
        skill,
        model: t.model,
        bestMove: body.facts.bestMove.san,
        lastMoveClassification: body.facts.lastMove?.classification ?? null,
        outcome: t.outcome,
        attempts: t.attempts,
        ms: Date.now() - started,
      });
      const fails = t.attempts.flatMap((a) => a.failures.map((f) => `${a.attempt}:${f.rule}${f.token ? `(${f.token})` : ''}`));
      log(`[reliability] ${records.length}/${jobs.length} ${position.id} ${skill} → ${t.outcome}${fails.length ? ' ' + fails.join(' ') : ''}`);
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));

  records.sort((a, b) => a.id.localeCompare(b.id) || a.skill.localeCompare(b.skill));
  writeFileSync(join(dir, `${label}.json`), JSON.stringify({ label, model: narrator.model, runAt: new Date().toISOString(), records }, null, 1));
  const report = formatReport(`${label} — live ${narrator.model}, ${records.length} requests`, records);
  writeFileSync(join(dir, `${label}.summary.txt`), report + '\n');
  log(report);
  expect(records.length).toBe(jobs.length);
});
