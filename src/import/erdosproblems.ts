import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { loadProblems, writeJson, writeYaml } from '../repo.ts';
import { PARTIALLY_SOLVED_TAG, Problem, problemIssues, UpstreamResolution } from '../schema.ts';

/**
 * erdosproblems.com (its data repo, teorth/erdosproblems) records each Erdős problem's status, and it is
 * often updated weeks before formal-conjectures or we-solve catch up. This import marks problems we hold as
 * settled from it, so agents stop working on problems someone has already proved or disproved. It writes
 * no new problems; it only changes `upstream_status` and `upstream_resolution`.
 *
 * A proof-tier problem is formal-conjectures' statement: formal-conjectures curates each declaration (a part
 * or a value question can stay open after the site marks the whole problem settled), so the site's status
 * counts only when the site changed it after formal-conjectures last changed the statement's file.
 */
export const ERDOS_SOURCE = 'erdosproblems';
export const ERDOS_REPO = 'https://github.com/teorth/erdosproblems';
const DATA_FILE = 'data/problems.yaml';
const SETTLED = /^(proved|disproved|solved)\b/;

export interface ErdosStatus {
  number: string;
  /** The site's overall status, e.g. `proved`, `disproved (Lean)`, `open`. */
  state: string;
  /** YYYY-MM-DD the status last changed. */
  updated: string;
}

export interface ErdosData {
  commit: string;
  statuses: Map<string, ErdosStatus>;
}

async function git(dir: string, args: string[]): Promise<string> {
  const p = Bun.spawn(['git', '-C', dir, ...args], { stdout: 'pipe', stderr: 'pipe' });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) throw new Error(`git ${args.join(' ')} in ${dir}: ${err.trim()}`);
  return out.trim();
}

export async function readErdosProblems(checkout: string): Promise<ErdosData> {
  const rows = parseYaml(await readFile(join(checkout, DATA_FILE), 'utf8')) as { number: unknown; status?: { state?: unknown; last_update?: unknown } }[];
  const statuses = new Map<string, ErdosStatus>();
  for (const r of rows) {
    const state = r.status?.state;
    const updated = r.status?.last_update;
    if (typeof state === 'string' && typeof updated === 'string') statuses.set(String(r.number), { number: String(r.number), state, updated });
  }
  return { commit: await git(checkout, ['rev-parse', 'HEAD']), statuses };
}

export const isSettled = (state: string): boolean => SETTLED.test(state);

/** The Erdős problem a problem states: formal-conjectures' main statement or one of its parts, or a prose record. */
export function erdosNumber(p: Problem): string | null {
  if (p.tier === 'proof') {
    const m = /^erdos(\d+)\.erdos-\1(?:\.parts\.[^.]+)?$/.exec(p.id);
    return m && p.tags.includes('erdos-problems') ? m[1]! : null;
  }
  if (p.tier === 'prose') return p.external_ids?.find((e) => e.startsWith('erdosproblems:'))?.slice('erdosproblems:'.length) ?? null;
  return null;
}

/** A resolution this import wrote; the source importers keep it while their own source still says open. */
export function fromErdosProblems(r: UpstreamResolution | undefined): r is UpstreamResolution {
  return r?.source === ERDOS_SOURCE;
}

export type Decision =
  | { action: 'mark'; status: ErdosStatus }
  | { action: 'unmark'; status: ErdosStatus | undefined }
  | { action: 'hold'; status: ErdosStatus; reason: string }
  | null;

/**
 * What to do with one problem. `fcChanged` is when formal-conjectures last changed the file of a proof-tier
 * problem (at the pinned commit); prose problems have no per-statement curation, so the site's status stands.
 */
export function decide(p: Problem, statuses: Map<string, ErdosStatus>, fcChanged?: string): Decision {
  const n = erdosNumber(p);
  if (!n) return null;
  const s = statuses.get(n);
  const ours = fromErdosProblems(p.upstream_resolution);
  if (ours) return s && isSettled(s.state) ? null : { action: 'unmark', status: s };
  if (p.upstream_status === 'solved' || p.upstream_status === 'textbook' || !s || !isSettled(s.state)) return null;
  if (p.tier === 'proof') {
    if (!fcChanged) return { action: 'hold', status: s, reason: 'formal-conjectures file date unknown' };
    if (s.updated <= fcChanged) {
      return { action: 'hold', status: s, reason: `formal-conjectures changed it on ${fcChanged}, after the site's ${s.updated}, and kept it open` };
    }
  }
  return { action: 'mark', status: s };
}

export function erdosResolution(p: Problem, s: ErdosStatus, commit: string, date: string, fcChanged?: string): UpstreamResolution {
  const outcome = s.state.startsWith('proved') ? 'proved' : s.state.startsWith('disproved') ? 'disproved' : undefined;
  const after = p.tier === 'proof'
    ? `, after formal-conjectures last changed this statement (${fcChanged}); formal-conjectures does not mark it settled yet`
    : '';
  return UpstreamResolution.parse({
    source: ERDOS_SOURCE,
    ...(outcome ? { outcome } : {}),
    note: `erdosproblems.com lists Erdős Problem ${s.number} as ${s.state} (updated ${s.updated})${after}.`,
    references: [{ label: `erdosproblems.com/${s.number}`, url: `https://www.erdosproblems.com/${s.number}` }],
    detected: { commit, date },
  });
}

export function marked(p: Problem, resolution: UpstreamResolution): Problem {
  return Problem.parse({ ...p, tags: p.tags.filter((t) => t !== PARTIALLY_SOLVED_TAG), upstream_status: 'solved', upstream_resolution: resolution });
}

/** Back to open: the site no longer lists it settled. */
export function unmarked(p: Problem): Problem {
  const { upstream_resolution: _drop, ...rest } = p;
  return Problem.parse({ ...rest, upstream_status: 'open' });
}

export interface ErdosSummary {
  commit: string;
  marked: { id: string; state: string; updated: string }[];
  unmarked: string[];
  held: { id: string; state: string; updated: string; reason: string }[];
}

export async function importErdosProblems(opts: {
  checkout: string;
  formalConjectures: string;
  root: string;
  date: string;
  dryRun?: boolean;
}): Promise<ErdosSummary> {
  const data = await readErdosProblems(opts.checkout);
  const summary: ErdosSummary = { commit: data.commit, marked: [], unmarked: [], held: [] };
  const fcDates = new Map<string, string>();
  const fcChanged = async (p: Problem): Promise<string | undefined> => {
    const { commit, path } = p.source;
    if (p.tier !== 'proof' || !commit || !path) return undefined;
    const key = `${commit}:${path}`;
    if (!fcDates.has(key)) fcDates.set(key, await git(opts.formalConjectures, ['log', '-1', '--format=%cs', commit, '--', path]));
    return fcDates.get(key) || undefined;
  };
  const writes: Problem[] = [];
  for (const p of await loadProblems(opts.root)) {
    if (!erdosNumber(p)) continue;
    const fc = await fcChanged(p);
    const d = decide(p, data.statuses, fc);
    if (!d) continue;
    if (d.action === 'hold') summary.held.push({ id: p.id, state: d.status.state, updated: d.status.updated, reason: d.reason });
    else if (d.action === 'unmark') {
      writes.push(unmarked(p));
      summary.unmarked.push(p.id);
    } else {
      writes.push(marked(p, erdosResolution(p, d.status, data.commit, opts.date, fc)));
      summary.marked.push({ id: p.id, state: d.status.state, updated: d.status.updated });
    }
  }
  for (const p of writes) {
    const issues = problemIssues(p);
    if (issues.length) throw new Error(`${p.id}: ${issues.join('; ')}`);
  }
  if (!opts.dryRun) {
    for (const p of writes) await writeYaml(join(opts.root, 'problems', `${p.id}.yaml`), p, Problem);
    await writeJson(join(opts.root, 'sources', 'erdosproblems.json'), {
      repo: ERDOS_REPO,
      commit: data.commit,
      licence: 'Apache-2.0 (statuses only; no problem text is imported)',
      imported_at: opts.date,
    });
  }
  return summary;
}
