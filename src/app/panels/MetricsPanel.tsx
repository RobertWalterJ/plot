import { Fragment } from 'react';
import { useStore } from '../store.ts';

const pct = (n: number) => `${n.toFixed(1)}%`;

export function MetricsPanel() {
  const m = useStore((s) => s.sub.fabric?.principles);
  const walkways = useStore((s) => s.sub.fabric?.walkways.length ?? 0);
  const lanes = useStore((s) => s.sub.fabric?.lanes.length ?? 0);
  const radii = useStore((s) => s.doc.principles.metrics.walkshedRadii);
  const station = useStore((s) => s.doc.principles.tod.station);
  const maxBlock = useStore((s) => s.doc.principles.midblock.maxBlockLength);
  const parkRadius = useStore((s) => s.doc.principles.metrics.parkRadius);
  const stale = useStore((s) => !!s.sub.fabricStale);
  if (!m) return null;
  return (
    <section className="panel" aria-label="Principle metrics" data-testid="metrics-panel" data-stale={stale ? '1' : '0'}>
      <h2>Principle metrics</h2>
      <dl className="facts">
        {m.walkshed
          ? m.walkshed.map((w) => (
            <Fragment key={w.radius}><dt>Units within {w.radius} m walk</dt><dd data-testid={`m-walk-${w.radius}`} data-units={w.units}>{w.units} ({pct(w.share * 100)})</dd></Fragment>
          ))
          : <><dt>Units within {radii.join(' / ')} m walk</dt><dd className="muted">Place a station</dd></>}
        <dt>Intersection density</dt><dd data-testid="m-density">{m.intersectionDensity.toFixed(0)} per km{'\u00b2'}</dd>
        <dt>Route directness{station ? ' to station' : ''}</dt><dd data-testid="m-directness">{m.directness === null ? (station ? 'No route' : 'Place a station') : m.directness.toFixed(2)}</dd>
        <dt>Block faces within {maxBlock} m</dt><dd data-testid="m-faces">{pct(m.faces.percent)} ({m.faces.compliant} of {m.faces.total})</dd>
        <dt>Mid-block connections</dt><dd data-testid="m-walkways">{walkways}</dd>
        {lanes > 0 && <><dt>Rear lanes</dt><dd data-testid="m-lanes">{lanes}</dd></>}
        <dt>Longest block face</dt><dd>{Math.round(m.faces.maxLength)} m</dd>
        <dt>Site in common open space</dt><dd data-testid="m-open">{pct(m.openSpaceShare * 100)}</dd>
        <dt>Lots within {parkRadius} m of open space</dt><dd data-testid="m-park">{m.parkShare === null ? 'No open space' : pct(m.parkShare * 100)}</dd>
        <dt>Stalls per unit</dt><dd data-testid="m-stalls">{m.stallsPerUnit === null ? 'No parking' : m.stallsPerUnit.toFixed(2)}</dd>
        <dt>Apartment units</dt><dd data-testid="m-apartment-units">{m.apartmentUnits}</dd>
        <dt>Apartment blocks</dt><dd data-testid="m-apartment-blocks">{m.apartmentBlocks}</dd>
      </dl>
    </section>
  );
}
