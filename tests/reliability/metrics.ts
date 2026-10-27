// Aggregates reliability-harness records into the tables used in
// TUTOR_RELIABILITY_REPORT.md. Pure functions; no I/O besides formatting.

import type { AttemptTrace, TutorTrace } from '../../server/tutorService';
import type { CorpusCategory } from './corpus';

export interface ReliabilityRecord {
  id: string;
  category: CorpusCategory;
  phase: 'opening' | 'middlegame' | 'endgame';
  tags: string[];
  fen: string;
  san: string[];
  skill: string;
  model: string | null;
  bestMove: string;
  lastMoveClassification: string | null;
  outcome: TutorTrace['outcome'];
  attempts: AttemptTrace[];
  ms: number;
}

export interface GroupStats {
  n: number;
  firstPass: number;
  retry: number;
  fallback: number;
  /** Fallbacks caused by narrator errors (timeouts etc.) rather than the fact checker. */
  errorFallback: number;
}

const pct = (a: number, n: number) => (n === 0 ? '  n/a' : `${((100 * a) / n).toFixed(1).padStart(5)}%`);

export function stats(records: ReliabilityRecord[]): GroupStats {
  const s: GroupStats = { n: records.length, firstPass: 0, retry: 0, fallback: 0, errorFallback: 0 };
  for (const r of records) {
    if (r.outcome === 'first-pass') s.firstPass++;
    else if (r.outcome === 'retry') s.retry++;
    else if (r.outcome === 'fallback') {
      s.fallback++;
      if (r.attempts.some((a) => a.errorCode)) s.errorFallback++;
    }
  }
  return s;
}

function groupBy<T>(items: T[], key: (t: T) => string): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const it of items) {
    const k = key(it);
    if (!m.has(k)) m.set(k, []);
    m.get(k)!.push(it);
  }
  return m;
}

function row(label: string, s: GroupStats): string {
  const retried = s.n - s.firstPass - s.errorFallback;
  return `${label.padEnd(22)} n=${String(s.n).padStart(4)}  first-pass ${pct(s.firstPass, s.n)}  retry ${pct(s.retry, s.n)}  fallback ${pct(s.fallback, s.n)}  (retry fixed ${s.retry}/${retried}; error fallbacks ${s.errorFallback})`;
}

export function ruleCounts(records: ReliabilityRecord[], attempt: number): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of records) {
    const a = r.attempts.find((x) => x.attempt === attempt);
    if (!a || a.passed || a.errorCode) continue;
    for (const rule of new Set(a.failures.map((f) => f.rule))) counts.set(rule, (counts.get(rule) ?? 0) + 1);
  }
  return new Map([...counts.entries()].sort((x, y) => y[1] - x[1]));
}

export function formatReport(title: string, records: ReliabilityRecord[]): string {
  const out: string[] = [`=== ${title} ===`, row('ALL', stats(records))];
  out.push('-- by corpus category');
  for (const [k, v] of groupBy(records, (r) => r.category)) out.push(row(k, stats(v)));
  out.push('-- by game phase');
  for (const [k, v] of groupBy(records, (r) => r.phase)) out.push(row(k, stats(v)));
  out.push('-- by tutor level');
  for (const [k, v] of groupBy(records, (r) => r.skill)) out.push(row(k, stats(v)));
  out.push('-- opening category by level');
  for (const [k, v] of groupBy(records.filter((r) => r.category === 'opening'), (r) => r.skill)) out.push(row(`opening/${k}`, stats(v)));
  for (const attempt of [1, 2]) {
    const failed = records.filter((r) => r.attempts.some((a) => a.attempt === attempt && !a.passed && !a.errorCode)).length;
    out.push(`-- rules triggered on attempt ${attempt} (${failed} rejected attempts; one count per rule per attempt)`);
    for (const [rule, n] of ruleCounts(records, attempt)) out.push(`   ${rule.padEnd(24)} ${String(n).padStart(4)}  ${pct(n, failed)}`);
  }
  const times = records.map((r) => r.ms).sort((a, b) => a - b);
  if (times.length) out.push(`-- latency per request: median ${times[Math.floor(times.length / 2)]} ms, p90 ${times[Math.floor(times.length * 0.9)]} ms`);
  return out.join('\n');
}
