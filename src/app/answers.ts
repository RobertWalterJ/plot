/** What the person said to the changes Plot suggested (suggestions.ts), kept with the project. */
/** One figure the finding is about. More is worse. */
export interface Gauge { label: string; value: number; unit: string }
/** What the person answered, with the figure as it was, so the result can be set beside it and a worse finding is raised again. */
export interface Answer { key: string; said: 'taken' | 'refused'; on: string; what: string; was: Gauge }

export function sanitiseAnswers(raw: unknown): Answer[] {
  return (Array.isArray(raw) ? raw : []).flatMap((x): Answer[] => { const a = x as Partial<Answer> | null; return a && typeof a.key === 'string' && (a.said === 'taken' || a.said === 'refused') && typeof a.what === 'string' && a.was && Number.isFinite(a.was.value) ? [{ key: a.key, said: a.said, on: String(a.on ?? ''), what: a.what, was: { label: String(a.was.label), value: a.was.value, unit: String(a.was.unit) } }] : []; });
}
