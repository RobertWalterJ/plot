const BASIS: Record<string, string> = { code: 'Building Code', none: 'no rule', draft: 'not confirmed', set: 'your value', suggestion: 'suggestion' };

/** One check of a block, with whose figure it is and a link to where it was read. */
export function CheckRow({ check: c, testid }: { check: { label: string; text: string; basis: string; source: string; url?: string }; testid: string }) {
  return (
    <p className="small" data-testid={testid}>
      {c.label}: {c.text} <span className="muted">({BASIS[c.basis] ?? c.basis}{c.source && c.basis !== 'none' && c.basis !== 'set' ? <>, {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</> : null})</span>
    </p>
  );
}
