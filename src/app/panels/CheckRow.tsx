export const BASIS: Record<string, string> = { code: 'Building Code', none: 'no rule', draft: 'not confirmed', set: 'your value', suggestion: 'suggestion', example: 'example, not a rule' };

const LEVEL: Record<string, string> = { fine: 'Fine', warn: 'Warning', stop: 'Stop', ask: 'Not tested' };

/** Checks that read fine, warning or stop: those to look at first, the rest folded away. */
export function PlanChecks({ checks, id, name }: { checks: readonly { item: string; label: string; level: string; text: string; basis: string; source: string; url?: string }[]; id: string; name: string }) {
  const look = ['stop', 'warn', 'ask'].flatMap((l) => checks.filter((c) => c.level === l)), fine = checks.filter((c) => c.level === 'fine');
  return (
    <div data-testid={id}>
      {look.map((c) => <CheckRow key={c.item} check={c} testid={`${id}-${c.item}`} />)}
      {fine.length > 0 && <details><summary>{fine.length} {name} {fine.length === 1 ? 'check' : 'checks'} fine</summary>{fine.map((c) => <CheckRow key={c.item} check={c} testid={`${id}-${c.item}`} />)}</details>}
    </div>
  );
}

/** One check of a block, with whose figure it is and a link to where it was read. */
export function CheckRow({ check: c, testid, words = LEVEL }: { check: { level?: string; label: string; text: string; basis: string; source: string; url?: string }; testid: string; /** What each level is called. */ words?: Record<string, string> }) {
  return (
    <p className="small" data-testid={testid}>
      {c.level && <strong>{words[c.level]}. </strong>}{c.label}: {c.text} {(c.level !== 'ask' || c.source) && <span className="muted">({BASIS[c.basis] ?? c.basis}{c.source && c.basis !== 'none' && c.basis !== 'set' ? <>, {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</> : null})</span>}
    </p>
  );
}
