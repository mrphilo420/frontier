import { describe, expect, test } from 'bun:test';
import { pickProblem } from '../../src/commands/pick.ts';
import type { Exec } from '../../src/commands/submit.ts';
import { byProblem, fetchInFlight, isActive, prLine, problemsOf } from '../../src/in-flight.ts';
import { loadAll } from '../../src/repo.ts';
import { GOOD } from './helpers.ts';

const gqlPage = (nodes: unknown[], hasNextPage = false, endCursor: string | null = null) =>
  JSON.stringify({ data: { repository: { pullRequests: { pageInfo: { hasNextPage, endCursor }, nodes } } } });

const node = (number: number, title: string, paths: string[]) => ({
  number,
  url: `https://github.com/o/r/pull/${number}`,
  title,
  isDraft: false,
  createdAt: '2026-11-29T00:00:00Z',
  updatedAt: '2026-11-29T00:00:00Z',
  author: { login: 'someone' },
  files: { nodes: paths.map((path) => ({ path })) },
});

describe('in-flight attempt PRs', () => {
  test('problemsOf reads attempt paths and the submit title', () => {
    expect(problemsOf('Attempt: erdos1.erdos-1 — a try', [])).toEqual(['erdos1.erdos-1']);
    expect(problemsOf('Fix a typo', ['attempts/toy.open-one/20261018-a-000001/attempt.yaml', 'README.md'])).toEqual(['toy.open-one']);
    expect(problemsOf('Fix a typo', ['src/cli.ts'])).toEqual([]);
  });

  test('gh GraphQL pages are followed and PRs without attempts dropped', async () => {
    const calls: string[][] = [];
    const exec: Exec = async (_cmd, args) => {
      calls.push(args);
      const second = args.includes('after=c1');
      return {
        code: 0,
        stderr: '',
        stdout: second
          ? gqlPage([node(2, 'Attempt: toy.open-two — b', [])])
          : gqlPage([node(1, 'tooling', ['src/x.ts']), node(3, 'x', ['attempts/toy.open-one/20261018-a-000001/witness.json'])], true, 'c1'),
      };
    };
    const r = await fetchInFlight({ env: {}, exec, repo: 'o/r' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.prs.map((p) => p.number)).toEqual([3, 2]);
    expect([...byProblem(r.prs).keys()].sort()).toEqual(['toy.open-one', 'toy.open-two']);
    expect(calls.length).toBe(2);
  });

  test('without gh it falls back to the REST API by title, and offline it reports why', async () => {
    const noGh: Exec = async () => ({ code: 127, stdout: '', stderr: 'not found' });
    const rest = await fetchInFlight({
      env: {},
      exec: noGh,
      repo: 'o/r',
      fetchJson: async () => [{ number: 9, html_url: 'u', title: 'Attempt: toy.open-one — c', created_at: '2026-11-29T00:00:00Z', updated_at: '2026-11-29T00:00:00Z', user: { login: 'x' } }],
    });
    expect(rest.ok && rest.prs[0]!.problems).toEqual(['toy.open-one']);
    const offline = await fetchInFlight({ env: {}, exec: noGh, repo: 'o/r', fetchJson: async () => { throw new Error('offline'); } });
    expect(offline.ok).toBe(false);
    expect(await fetchInFlight({ env: { FRONTIER_IN_FLIGHT: 'off' } })).toEqual({ ok: false, reason: 'FRONTIER_IN_FLIGHT=off' });
  });

  test('a PR quiet for more than ACTIVE_DAYS is stale', () => {
    const pr = { number: 1, url: 'u', title: 't', draft: false, author: 'a', created: '2026-11-01T00:00:00Z', updated: '2026-11-01T00:00:00Z', problems: ['x'] };
    expect(isActive(pr, Date.parse('2026-11-10T00:00:00Z'))).toBe(true);
    expect(isActive(pr, Date.parse('2026-11-29T00:00:00Z'))).toBe(false);
    expect(prLine(pr, Date.parse('2026-11-29T00:00:00Z'))).toContain('stale');
  });

  test('pick never offers a problem with an open attempt PR', async () => {
    const rows = await loadAll(GOOD);
    const open = rows.filter((r) => r.status === 'open' && r.problem.tier !== 'prose' && !r.problem.tags.includes('answer-required'));
    expect(open.length).toBeGreaterThan(1);
    const busy = new Set(open.slice(1).map((r) => r.problem.id));
    for (let s = 0; s < 20; s++) expect(pickProblem(rows, String(s), undefined, undefined, { inFlight: busy })!.problem.id).toBe(open[0]!.problem.id);
    expect(pickProblem(rows, '1', undefined, undefined, { inFlight: new Set(open.map((r) => r.problem.id)) })).toBeNull();
  });
});
