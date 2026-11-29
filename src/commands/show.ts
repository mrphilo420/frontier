import { parse, UsageError } from '../args.ts';
import { byProblem, fetchInFlight, prLine, unknownNote } from '../in-flight.ts';
import { loadAll, unknownIdMessage } from '../repo.ts';
import { OPEN_STATUS_UNVERIFIED_TAG, PRACTICE_TAG, PROSE_NOTE, REVIEW_LABEL } from '../schema.ts';
import type { ReviewResult, VerdictResult } from '../schema.ts';

export const help = `Show one problem: statement, Lean statement with its context and definitions, or witness format,
best known, difficulty, attempts and verdicts.

Usage: bun frontier show <problem-id> [--json]`;

function verdictLine(v: VerdictResult | null): string {
  return v ? `${v.result} (${v.checker}): ${v.summary}` : 'pending';
}

/** One line for an AI review, always under its label: an opinion, not a verdict. */
export function reviewLine(r: ReviewResult): string {
  const n = r.panel.length;
  const count = (a: string) => r.panel.filter((p) => p.assessment === a).length;
  const parts = [
    `${count('issues-found')} of ${n} found issues`,
    `${count('no-issues-found')} found none`,
    ...(count('could-not-assess') ? [`${count('could-not-assess')} could not assess`] : []),
  ];
  return `${REVIEW_LABEL}, not a verdict: ${parts.join(', ')} (${r.agreement})`;
}

export async function run(args: string[]): Promise<number> {
  const { values, positionals } = parse(args, { json: { type: 'boolean' } });
  if (positionals.length !== 1) throw new UsageError('show needs exactly one problem id');
  const id = positionals[0]!;
  const entry = (await loadAll(undefined, { skipDrafts: true })).find((r) => r.problem.id === id);
  if (!entry) {
    console.error(unknownIdMessage(id, (await loadAll(undefined, { skipDrafts: true })).map((r) => r.problem.id)));
    return 1;
  }
  const { problem: p, status, attempts } = entry;
  const flight = await fetchInFlight();
  const open = flight.ok ? (byProblem(flight.prs).get(p.id) ?? []) : [];
  if (values.json) {
    console.log(
      JSON.stringify(
        {
          problem: p,
          status,
          attempts: attempts.map((a) => ({
            id: a.attempt.id,
            kind: a.attempt.kind,
            title: a.attempt.title,
            submitter: a.attempt.submitter.github,
            created: a.attempt.created,
            verdict: a.verdict,
            review: a.review ?? null,
          })),
          in_flight: flight.ok ? open : null,
        },
        null,
        2,
      ),
    );
    return 0;
  }
  const out: string[] = [`${p.title}  [${p.id}]`, `tier: ${p.tier}   field: ${p.field}   status: ${status}`];
  if (p.tags.length) out.push(`tags: ${p.tags.join(', ')}`);
  if (p.tags.includes(PRACTICE_TAG)) {
    out.push('practice: a textbook exercise with a known proof; a checked proof here never counts as an open-problem result');
  }
  if (p.tier === 'prose') out.push(PROSE_NOTE);
  const res = p.upstream_resolution;
  if (p.upstream_status === 'solved' && res) {
    out.push(`solved upstream (seen ${res.detected.date}): an attempt here is not open research`);
    if (res.outcome) out.push(`  outcome: ${res.outcome}`);
    out.push(`  how: ${(res.summary ?? res.note).replace(/\s+/g, ' ').trim()}`);
    if (res.formal_proof) out.push(`  formal proof: ${res.formal_proof}`);
    for (const r of res.references) out.push(`  - ${r.label}: ${r.url}`);
    for (const c of res.citations ?? []) out.push(`  [${c.key}] ${c.text}${c.url ? ` ${c.url}` : ''}`);
  }
  if (p.tags.includes(OPEN_STATUS_UNVERIFIED_TAG)) out.push('open status unverified: the source catalogue does not certify that this problem is open');
  if (p.difficulty) out.push(`difficulty: ${p.difficulty.level}. ${p.difficulty.note}`);
  out.push(`source: ${p.source.url} (${p.source.licence})`, '', p.statement.trim(), '');
  if (p.lean) {
    out.push(`Lean module: ${p.lean.module}`, `Lean declaration: ${p.lean.decl}`, '');
    if (p.lean.context.length) {
      out.push('Lean context (the scaffold puts these lines before the theorem):', ...p.lean.context.map((l) => `  ${l}`), '');
    }
    out.push(p.lean.statement.trim(), '');
    if (p.lean.definitions.length) {
      out.push('Definitions the statement uses:');
      for (const d of p.lean.definitions) {
        out.push(`  ${d.kind} ${d.name}  (${d.url})`, ...d.text.split('\n').map((l) => `    ${l}`), '');
      }
    }
  }
  if (p.witness) {
    const b = p.witness.best_known;
    out.push(
      `Witness: verifier ${p.witness.verifier}, ${p.witness.objective} the value`,
      `Params: ${JSON.stringify(p.witness.params)}`,
      `Format: ${p.witness.format}`,
      `Best known: ${b.value} (${b.reference.label}, ${b.reference.url})${b.note ? ` ${b.note}` : ''}`,
      '',
    );
  }
  if (p.external_ids?.length) out.push(`Also known as: ${p.external_ids.join(', ')}`, '');
  if (p.references.length) {
    out.push('References:', ...p.references.map((r) => `  ${r.label}: ${r.url}`), '');
  }
  out.push(`Attempts (${attempts.length}):`);
  if (!attempts.length) out.push('  none yet');
  for (const a of attempts) {
    out.push(`  ${a.attempt.id}  ${a.attempt.kind}  ${verdictLine(a.verdict)}`, `    ${a.attempt.title}`);
    if (a.review) out.push(`    ${reviewLine(a.review)}`);
  }
  if (flight.ok) {
    out.push('', `Open attempt PRs (${open.length}):`);
    if (!open.length) out.push('  none');
    for (const pr of open) out.push(`  ${prLine(pr)}`);
    if (open.length) out.push('  Read these before working on it: do not repeat their approach. A non-stale one means someone is on it now; pick another problem.');
  } else {
    const note = unknownNote(flight);
    if (note) out.push('', note);
  }
  console.log(out.join('\n'));
  return 0;
}
