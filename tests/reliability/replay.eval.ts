// Deterministic replay: re-runs the CURRENT fact checker over model outputs
// recorded by a live run. No API calls. Used to (a) review every rejection by
// hand and (b) see which rejections a validator change would flip.
//
//   RELIABILITY_REPLAY=baseline npm run reliability:replay
//
// Replay numbers measure validator behaviour on fixed outputs only. They are
// NOT live pass rates: prompt and retry changes need a new live run.

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { validateNarrative } from '../../server/narrativeValidator';
import { buildTutorContext } from '../../server/tutorContext';
import type { SkillLevel } from '../../src/shared/tutorLevels';
import type { GeneratedCorpus } from './corpusTypes';
import type { ReliabilityRecord } from './metrics';

const FIELDS = ['summary', 'lastMoveExplanation', 'opponentIdea', 'guidance', 'bestMoveExplanation', 'caveat'] as const;

it('replays recorded outputs through the current fact checker', () => {
  const label = process.env.RELIABILITY_REPLAY ?? 'baseline';
  const dir = join(__dirname, 'results');
  const run = JSON.parse(readFileSync(join(dir, `${label}.json`), 'utf8')) as { records: ReliabilityRecord[] };
  const corpus = JSON.parse(readFileSync(join(__dirname, 'corpus.generated.json'), 'utf8')) as GeneratedCorpus;
  const byId = new Map(corpus.positions.map((p) => [p.id, p]));

  const review: string[] = [`# Rejections in "${label}" (re-validated with the current fact checker)\n`];
  let total = 0;
  let recordedPass = 0;
  let nowPass = 0;
  const flippedToPass: string[] = [];
  const flippedToFail: string[] = [];

  for (const r of run.records) {
    const position = byId.get(r.id);
    if (!position) continue;
    const ctx = buildTutorContext({ ...position.request, skill: r.skill as SkillLevel });
    for (const a of r.attempts) {
      if (a.errorCode || a.output === undefined) continue;
      const now = validateNarrative(a.output, ctx);
      if (a.attempt === 1) {
        total++;
        if (a.passed) recordedPass++;
        if (now.ok) nowPass++;
        if (!a.passed && now.ok) flippedToPass.push(`${r.id}/${r.skill}`);
        if (a.passed && !now.ok) flippedToFail.push(`${r.id}/${r.skill}: ${now.issues.join('; ')}`);
      }
      if (a.passed) continue;
      const out = a.output as Record<string, unknown>;
      const fieldsHit = new Set(a.failures.map((f) => f.field));
      review.push(`## ${r.id} · ${r.skill} · attempt ${a.attempt}`);
      review.push(`FEN \`${r.fen}\` · moves: ${r.san.join(' ') || '(none)'} · best ${r.bestMove} · last move ${r.lastMoveClassification ?? '—'}`);
      review.push(`Recorded failures: ${a.failures.map((f) => `[${f.rule}] ${f.message}`).join(' | ')}`);
      review.push(`Current validator: ${now.ok ? 'PASS' : now.failures.map((f) => `[${f.rule}] ${f.message}`).join(' | ')}`);
      for (const f of FIELDS) {
        if (typeof out?.[f] === 'string' && (fieldsHit.has(f) || fieldsHit.size === 0)) review.push(`- **${f}**: ${out[f] as string}`);
      }
      review.push('');
    }
  }

  const summary = [
    `Replay of "${label}" attempt-1 outputs: ${total}`,
    `  passed when recorded:      ${recordedPass} (${((100 * recordedPass) / total).toFixed(1)}%)`,
    `  pass current validator:    ${nowPass} (${((100 * nowPass) / total).toFixed(1)}%)`,
    `  rejected → now accepted:   ${flippedToPass.length}`,
    `  accepted → now rejected:   ${flippedToFail.length}`,
    ...flippedToFail.map((s) => `     ${s}`),
  ].join('\n');
  writeFileSync(join(dir, `${label}.replay.txt`), summary + '\n\nNow accepted:\n' + flippedToPass.join('\n') + '\n');
  writeFileSync(join(dir, `${label}.rejections.md`), review.join('\n'));
  console.log(summary);
});
