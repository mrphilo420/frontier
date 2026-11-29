import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { decide, erdosNumber, erdosResolution, fromErdosProblems, marked, unmarked } from '../../src/import/erdosproblems.ts';
import type { ErdosStatus } from '../../src/import/erdosproblems.ts';
import { loadProblem } from '../../src/repo.ts';
import { Problem, problemIssues } from '../../src/schema.ts';

const GOOD = join(import.meta.dir, '..', 'fixtures', 'core', 'good');

async function proofProblem(id: string): Promise<Problem> {
  const base = (await loadProblem('toy.open-one', GOOD))!;
  return Problem.parse({ ...base, id, tags: ['erdos-problems'] });
}

const statuses = (s: Record<string, [string, string]>) =>
  new Map<string, ErdosStatus>(Object.entries(s).map(([number, [state, updated]]) => [number, { number, state, updated }]));

describe('erdosproblems statuses', () => {
  test('only main statements and parts map to an Erdős number, never variants', async () => {
    expect(erdosNumber(await proofProblem('erdos96.erdos-96'))).toBe('96');
    expect(erdosNumber(await proofProblem('erdos910.erdos-910.parts.ii'))).toBe('910');
    expect(erdosNumber(await proofProblem('erdos96.erdos-96.variants.weak'))).toBeNull();
    expect(erdosNumber(await proofProblem('erdos349.complete-for-alpha'))).toBeNull();
  });

  test('a proof-tier statement is marked only if the site settled it after formal-conjectures last changed it', async () => {
    const p = await proofProblem('erdos96.erdos-96');
    const s = statuses({ '96': ['disproved', '2026-10-16'] });
    expect(decide(p, s, '2026-10-14')?.action).toBe('mark');
    expect(decide(p, s, '2026-10-16')?.action).toBe('hold');
    expect(decide(p, s, '2026-11-03')?.action).toBe('hold');
    expect(decide(p, statuses({ '96': ['open', '2026-10-16'] }), '2026-10-14')).toBeNull();
  });

  test('a marked problem validates, keeps the source, and reopens when the site no longer lists it settled', async () => {
    const p = await proofProblem('erdos96.erdos-96');
    const s = statuses({ '96': ['disproved (Lean)', '2026-10-16'] });
    const r = erdosResolution(p, s.get('96')!, 'abc', '2026-11-29', '2026-10-14');
    expect(r.outcome).toBe('disproved');
    expect(fromErdosProblems(r)).toBe(true);
    const m = marked(p, r);
    expect(m.upstream_status).toBe('solved');
    expect(problemIssues(m)).toEqual([]);
    expect(decide(m, s, '2026-10-14')).toBeNull();
    const back = decide(m, statuses({ '96': ['open', '2026-11-20'] }), '2026-10-14');
    expect(back?.action).toBe('unmark');
    expect(unmarked(m).upstream_status).toBe('open');
    expect(unmarked(m).upstream_resolution).toBeUndefined();
  });

  test('a problem formal-conjectures already settled is left alone', async () => {
    const p = await proofProblem('erdos96.erdos-96');
    const settled = Problem.parse({
      ...p,
      upstream_status: 'solved',
      upstream_resolution: { note: 'formal-conjectures marks it solved.', references: [], detected: { commit: 'x', date: '2026-11-01' } },
    });
    expect(decide(settled, statuses({ '96': ['disproved', '2026-10-16'] }), '2026-10-01')).toBeNull();
  });
});
