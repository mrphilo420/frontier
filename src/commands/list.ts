import { parse } from '../args.ts';
import { ACTIVE_DAYS, byProblem, fetchInFlight, isActive, unknownNote } from '../in-flight.ts';
import { loadAll } from '../repo.ts';
import { PRACTICE_TAG } from '../schema.ts';

export const help = `List problems.

Usage: bun frontier list [--tier proof|witness|prose] [--status open|proof-checked|disproof-checked|record-improved|solved-upstream|practice]
                         [--tag <tag>] [--unattempted] [--practice] [--json]

Practice problems (textbook exercises, status \`practice\`) are left out unless --practice, --tag practice or
--status practice is given. Prose problems (any discipline, writeups only, never machine-checked) are listed with
tier \`prose\`; --tier prose lists only them. \`solved-upstream\` problems were settled in their source catalogue after
import; they stay listed with that status and pick never offers them. --unattempted also leaves out problems with an
open attempt PR active in the last ${ACTIVE_DAYS} days (someone is working on them) when GitHub can be reached.`;

export async function run(args: string[]): Promise<number> {
  const { values } = parse(args, {
    tier: { type: 'string' },
    status: { type: 'string' },
    tag: { type: 'string' },
    unattempted: { type: 'boolean' },
    practice: { type: 'boolean' },
    json: { type: 'boolean' },
  });
  const flight = values.unattempted ? await fetchInFlight() : null;
  const busy = flight?.ok ? byProblem(flight.prs.filter((p) => isActive(p))) : new Map<string, unknown>();
  if (flight && !flight.ok) {
    const note = unknownNote(flight);
    if (note) console.error(note);
  }
  const withPractice = values.practice === true || values.tag === PRACTICE_TAG || values.status === 'practice';
  const rows = (await loadAll(undefined, { skipDrafts: true }))
    .filter((r) => withPractice || r.status !== 'practice')
    .filter((r) => !values.tier || r.problem.tier === values.tier)
    .filter((r) => !values.status || r.status === values.status)
    .filter((r) => !values.tag || r.problem.tags.includes(values.tag))
    .filter((r) => !values.unattempted || (r.attempts.length === 0 && !busy.has(r.problem.id)))
    .map((r) => ({
      id: r.problem.id,
      title: r.problem.title,
      tier: r.problem.tier,
      field: r.problem.field,
      status: r.status,
      attempts: r.attempts.length,
      tags: r.problem.tags,
      difficulty: r.problem.difficulty?.level ?? null,
    }));
  if (values.json) {
    console.log(JSON.stringify(rows, null, 2));
    return 0;
  }
  const w = (k: 'id' | 'tier' | 'status') => Math.max(k.length, ...rows.map((r) => r[k].length));
  const [wi, wt, ws] = [w('id'), w('tier'), w('status')];
  console.log(`${'ID'.padEnd(wi)}  ${'TIER'.padEnd(wt)}  ${'STATUS'.padEnd(ws)}  ATT  TITLE`);
  for (const r of rows) {
    console.log(`${r.id.padEnd(wi)}  ${r.tier.padEnd(wt)}  ${r.status.padEnd(ws)}  ${String(r.attempts).padStart(3)}  ${r.title}`);
  }
  console.log(`\n${rows.length} problem${rows.length === 1 ? '' : 's'}`);
  return 0;
}
