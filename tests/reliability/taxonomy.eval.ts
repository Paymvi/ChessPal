// Failure taxonomy (true vs false positives) for a recorded live run, using the
// manual labels in baselineLabels.ts. Deterministic; no API calls.
//
//   RELIABILITY_REPLAY=baseline npx vitest run --config vitest.reliability.config.ts taxonomy

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { AFTER_LABELS, FINAL_LABELS, MANUAL_LABELS, RELEASE_LABELS, type Label, type ManualLabel } from './baselineLabels';
import type { ReliabilityRecord } from './metrics';

/** Rules reviewed exhaustively by script (see the report). */
function automaticLabel(rule: string, record: ReliabilityRecord): ManualLabel | null {
  const pawnBest = /^[a-h][1-8]$/.test(record.bestMove);
  if (rule === 'schema') return { label: 'FP', category: 'schema: more than 5 themes', note: 'labels, not claims' };
  if (rule === 'best-move-missing' && pawnBest) return { label: 'FP', category: 'pawn-push best move invisible to SAN extractor', note: '' };
  if (rule === 'guidance-other-move' && pawnBest) return { label: 'FP', category: 'pawn-push best move invisible to SAN extractor', note: '' };
  return null;
}

it('computes the failure taxonomy', () => {
  const label = process.env.RELIABILITY_REPLAY ?? 'baseline';
  const labels = { after: AFTER_LABELS, final: FINAL_LABELS, release: RELEASE_LABELS }[label] ?? MANUAL_LABELS;
  const run = JSON.parse(readFileSync(join(__dirname, 'results', `${label}.json`), 'utf8')) as { records: ReliabilityRecord[] };

  const byCategory = new Map<string, { label: Label; n: number }>();
  const attempts = { total: 0, TP: 0, FP: 0, STRICT: 0 };
  const instances = { TP: 0, FP: 0, STRICT: 0 };
  const unlabeled: string[] = [];

  for (const r of run.records) {
    for (const a of r.attempts) {
      if (a.passed || a.errorCode) continue;
      attempts.total++;
      const seen = new Set<Label>();
      const rules = new Set<string>();
      for (const f of a.failures) {
        const key = `${r.id}|${r.skill}|${a.attempt}|${f.rule}|${f.token ?? ''}`;
        if (rules.has(key)) continue;
        rules.add(key);
        // The automatic labels were verified exhaustively on the baseline data only.
        const l = (label === 'baseline' ? automaticLabel(f.rule, r) : null) ?? labels[key];
        if (!l) {
          unlabeled.push(key);
          continue;
        }
        instances[l.label]++;
        seen.add(l.label);
        const c = byCategory.get(l.category) ?? { label: l.label, n: 0 };
        c.n++;
        byCategory.set(l.category, c);
      }
      // An attempt is a true positive if it contained at least one genuine error.
      if (seen.has('TP')) attempts.TP++;
      else if (seen.has('STRICT')) attempts.STRICT++;
      else attempts.FP++;
    }
  }

  const lines = [
    `Taxonomy for "${label}" — ${attempts.total} rejected attempts`,
    `  attempts with a genuine error (TP):        ${attempts.TP}`,
    `  attempts rejected only for strictness:     ${attempts.STRICT}`,
    `  attempts that were entirely false positives: ${attempts.FP}`,
    `  failure instances: TP ${instances.TP} · STRICT ${instances.STRICT} · FP ${instances.FP}`,
    '',
    'Categories:',
    ...[...byCategory.entries()].sort((a, b) => b[1].n - a[1].n).map(([c, v]) => `  ${v.label.padEnd(6)} ${String(v.n).padStart(4)}  ${c}`),
  ];
  writeFileSync(join(__dirname, 'results', `${label}.taxonomy.txt`), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
  expect(unlabeled).toEqual([]);
});
