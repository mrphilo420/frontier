import { DEFAULT_REPO, realExec } from './commands/submit.ts';
import type { Exec } from './commands/submit.ts';

/**
 * Work in flight: open pull requests on the upstream repo that add an attempt. Until it merges, an attempt is
 * invisible to `loadAll`, so without this two agents can pick the same problem on the same day.
 */
export interface OpenAttemptPr {
  number: number;
  url: string;
  title: string;
  draft: boolean;
  author: string;
  created: string;
  /** Last activity on the PR (ISO). */
  updated: string;
  /** Problem ids the PR adds attempts for: from `attempts/<problem>/…` paths, else its `Attempt: <id> — …` title. */
  problems: string[];
}

export type InFlight = { ok: true; prs: OpenAttemptPr[] } | { ok: false; reason: string };

export interface InFlightOptions {
  repo?: string;
  env?: Record<string, string | undefined>;
  /** Replaceable for tests. */
  exec?: Exec;
  fetchJson?: (url: string, headers: Record<string, string>) => Promise<unknown>;
}

const TITLE_RE = /^Attempt: (\S+) —/;
const PATH_RE = /^attempts\/([^/]+)\/[^/]+\//;

/** Problem ids a PR works on, from its changed paths and its title. */
export function problemsOf(title: string, paths: string[]): string[] {
  const ids = new Set<string>();
  for (const p of paths) {
    const m = PATH_RE.exec(p);
    if (m) ids.add(m[1]!);
  }
  const t = TITLE_RE.exec(title);
  if (t) ids.add(t[1]!);
  return [...ids].sort();
}

/** A PR with no activity for this long no longer keeps `pick` away from its problem (`show` still lists it). */
export const ACTIVE_DAYS = 14;

/** Whether the PR has had activity within ACTIVE_DAYS of `now`. */
export function isActive(pr: OpenAttemptPr, now: number = Date.now()): boolean {
  return now - Date.parse(pr.updated) <= ACTIVE_DAYS * 86_400_000;
}

/** Problem id → the open PRs working on it. */
export function byProblem(prs: OpenAttemptPr[]): Map<string, OpenAttemptPr[]> {
  const map = new Map<string, OpenAttemptPr[]>();
  for (const pr of prs) for (const id of pr.problems) map.set(id, [...(map.get(id) ?? []), pr]);
  return map;
}

/** One line per PR, for `show`, `new` and `pick`. */
export function prLine(pr: OpenAttemptPr, now: number = Date.now()): string {
  const stale = isActive(pr, now) ? '' : ` (stale: no activity since ${pr.updated.slice(0, 10)})`;
  return `#${pr.number}${pr.draft ? ' (draft)' : ''}${stale} by ${pr.author}, opened ${pr.created.slice(0, 10)}: ${pr.title}  ${pr.url}`;
}

const QUERY = `query($owner: String!, $name: String!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequests(states: OPEN, first: 50, after: $after) {
      pageInfo { hasNextPage endCursor }
      nodes { number url title isDraft createdAt updatedAt author { login } files(first: 100) { nodes { path } } }
    }
  }
}`;

interface GqlPage {
  data?: {
    repository?: {
      pullRequests: {
        pageInfo: { hasNextPage: boolean; endCursor: string | null };
        nodes: { number: number; url: string; title: string; isDraft: boolean; createdAt: string; updatedAt: string; author: { login: string } | null; files: { nodes: { path: string }[] } | null }[];
      };
    };
  };
}

async function viaGh(repo: string, exec: Exec): Promise<OpenAttemptPr[] | null> {
  const [owner, name] = repo.split('/');
  const prs: OpenAttemptPr[] = [];
  let after: string | null = null;
  for (let page = 0; page < 20; page++) {
    const args = ['api', 'graphql', '-f', `query=${QUERY}`, '-F', `owner=${owner}`, '-F', `name=${name}`];
    if (after) args.push('-F', `after=${after}`);
    const r = await exec('gh', args);
    if (r.code !== 0) return null;
    const conn = (JSON.parse(r.stdout) as GqlPage).data?.repository?.pullRequests;
    if (!conn) return null;
    for (const n of conn.nodes) {
      prs.push({
        number: n.number,
        url: n.url,
        title: n.title,
        draft: n.isDraft,
        author: n.author?.login ?? 'ghost',
        created: n.createdAt,
        updated: n.updatedAt,
        problems: problemsOf(n.title, (n.files?.nodes ?? []).map((f) => f.path)),
      });
    }
    if (!conn.pageInfo.hasNextPage) break;
    after = conn.pageInfo.endCursor;
  }
  return prs;
}

interface RestPr {
  number: number;
  html_url: string;
  title: string;
  draft?: boolean;
  created_at: string;
  updated_at: string;
  user: { login: string } | null;
}

async function defaultFetchJson(url: string, headers: Record<string, string>): Promise<unknown> {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(10_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

/** Without gh: the public REST API, which gives titles only (one request per 100 PRs, no file lists). */
async function viaRest(repo: string, env: Record<string, string | undefined>, fetchJson: NonNullable<InFlightOptions['fetchJson']>): Promise<OpenAttemptPr[]> {
  const headers: Record<string, string> = { accept: 'application/vnd.github+json', 'user-agent': 'frontier-cli' };
  if (env.GITHUB_TOKEN) headers.authorization = `Bearer ${env.GITHUB_TOKEN}`;
  const prs: OpenAttemptPr[] = [];
  for (let page = 1; page <= 10; page++) {
    const rows = (await fetchJson(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=100&page=${page}`, headers)) as RestPr[];
    for (const p of rows) {
      prs.push({
        number: p.number,
        url: p.html_url,
        title: p.title,
        draft: p.draft === true,
        author: p.user?.login ?? 'ghost',
        created: p.created_at,
        updated: p.updated_at,
        problems: problemsOf(p.title, []),
      });
    }
    if (rows.length < 100) break;
  }
  return prs;
}

/**
 * Open PRs that add attempts, with the problems they cover. Never throws: offline, or with FRONTIER_IN_FLIGHT=off,
 * it returns `ok: false` and a reason, and callers carry on with merged attempts only.
 */
export async function fetchInFlight(opts: InFlightOptions = {}): Promise<InFlight> {
  const env = opts.env ?? process.env;
  if (env.FRONTIER_IN_FLIGHT === 'off') return { ok: false, reason: 'FRONTIER_IN_FLIGHT=off' };
  const repo = opts.repo ?? env.FRONTIER_REPO ?? DEFAULT_REPO;
  try {
    const gh = await viaGh(repo, opts.exec ?? realExec).catch(() => null);
    const prs = gh ?? (await viaRest(repo, env, opts.fetchJson ?? defaultFetchJson));
    return { ok: true, prs: prs.filter((p) => p.problems.length > 0) };
  } catch (e) {
    return { ok: false, reason: `could not list open pull requests on ${repo} (${(e as Error).message})` };
  }
}

/** The stderr note when in-flight work could not be checked; none when it was switched off on purpose. */
export function unknownNote(r: Extract<InFlight, { ok: false }>): string | null {
  if (r.reason === 'FRONTIER_IN_FLIGHT=off') return null;
  return `note: open attempt PRs were not checked (${r.reason}); another agent may already be working on this.`;
}
