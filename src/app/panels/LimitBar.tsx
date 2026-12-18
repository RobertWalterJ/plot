import { barGeometry, inferComparator } from '../limit.ts';

const n = (v: number) => (Number.isInteger(v) ? String(v) : (Math.round(v * 100) / 100).toString());

/**
 * A statistic against its limit: label, value in tabular mono, a bar with a
 * tick at the limit, and the part over a maximum (or short of a minimum)
 * hatched. No colour carries the verdict.
 */
export function LimitBar({ label, value, limit, unit = '', comparator, ok, valueTestId, note }: {
  label: string; value: number; limit: number; unit?: string; comparator?: 'min' | 'max'; ok?: boolean; valueTestId?: string; note?: string;
}) {
  const cmp = comparator ?? inferComparator(value, limit, ok);
  const g = barGeometry(value, limit, cmp);
  const delta = value - limit;
  return (
    <div className="limitbar" data-violates={g.violates ? '1' : '0'}>
      <div className="lb-head">
        <span className="lb-label">{label}</span>
        <span className="lb-value" data-testid={valueTestId}>{n(value)}{unit && ` ${unit}`}{g.violates && <em> {delta > 0 ? '+' : ''}{n(delta)}</em>}</span>
      </div>
      <div className="lb-bar" role="img" aria-label={`${label}: ${n(value)} ${unit}, ${cmp === 'min' ? 'minimum' : 'maximum'} ${n(limit)} ${unit}${g.violates ? ', outside the limit' : ''}`}>
        <i className="lb-fill" style={{ width: `${g.hatch && cmp === 'max' ? g.hatch.from : g.fillPct}%` }} />
        {g.hatch && <i className="lb-hatch" style={{ left: `${g.hatch.from}%`, width: `${g.hatch.to - g.hatch.from}%` }} />}
        <i className="lb-tick" style={{ left: `${g.tickPct}%` }} />
      </div>
      <div className="lb-foot muted small">{cmp === 'min' ? 'min' : 'max'} {n(limit)}{unit && ` ${unit}`}{note ? `, ${note}` : ''}</div>
    </div>
  );
}
