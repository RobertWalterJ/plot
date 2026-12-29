import { useEffect, useState } from 'react';
import { bounds } from '../../geometry/index.ts';
import { streetNames } from '../../principles/planNames.ts';
import type { SavedScenario } from '../scenarios.ts';
import { planRings, versionChanges, type LotChange, type VersionChanges as Changes, type VersionPlan } from '../versionChanges.ts';
import { versionPlan } from '../versionPlan.ts';

const WIDE = 300;
const SAID: Record<LotChange['state'], [string, string]> = { changed: ['with a new outline', 'var(--fill-semi)'], split: ['divided', 'var(--fill-town)'], merged: ['joined', 'var(--fill-t4)'], gone: ['no longer there', 'var(--red)'], new: ['new', 'var(--fill-open)'] };
const some = (one: string, many: string, d: { added: string[]; removed: string[]; changed: string[] }) => {
  const part = (l: string[], word: string) => (l.length ? `${l.length} ${word} (${l.slice(0, 3).join('; ')}${l.length > 3 ? `; and ${l.length - 3} more` : ''})` : ''), t = [part(d.added, 'added'), part(d.removed, 'removed'), part(d.changed, 'changed')].filter(Boolean);
  return t.length ? `${many}: ${t.join(', ')}.` : `No ${one} changed.`;
};

/** What is different in each version from the first one picked, from the plans as they were saved (SPEC 24.6). */
export function VersionChanges({ of }: { of: readonly SavedScenario[] }) {
  const [plans, setPlans] = useState<(VersionPlan | null)[] | null>(null), key = of.map((s) => s.id).join('|');
  useEffect(() => { let on = true; setPlans(null); void Promise.all(of.map(versionPlan)).then((p) => on && setPlans(p)); return () => { on = false; }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  if (!plans || of.some((s) => s.snapshot.mode !== 'subdivision')) return null;
  const first = plans[0];
  return <div data-testid="version-changes">{of.slice(1).map((s, i) => <One key={s.id} title={`${of[0]!.name} to ${s.name}`} a={first ?? null} b={plans[i + 1] ?? null} />)}</div>;
}

function One({ title, a, b }: { title: string; a: VersionPlan | null; b: VersionPlan | null }) {
  const [c, setC] = useState<Changes | null>(null);
  useEffect(() => { if (a && b) setC(versionChanges(a, b, (doc, id) => streetNames(doc.streets).get(id) ?? 'Street')); }, [a, b]);
  if (!a || !b) return <p className="small" data-testid="version-missing"><b>{title}.</b> The finished layout of {a ? 'the second' : 'the first'} is not kept, so what changed cannot be shown. Load it and save it again.</p>;
  if (!c) return null;
  const n = (k: LotChange['state']) => c.lots.changes.filter((x) => x.state === k).length, box = bounds(a.doc.boundary), k = WIDE / (box.maxX - box.minX || 1), high = (box.maxY - box.minY) * k;
  const path = (r: readonly { x: number; y: number }[]) => `M${r.map((p) => `${((p.x - box.minX) * k).toFixed(1)} ${((box.maxY - p.y) * k).toFixed(1)}`).join('L')}Z`;
  return (
    <section>
      <h3>{title}</h3>
      <svg viewBox={`0 0 ${WIDE} ${high.toFixed(0)}`} role="img" aria-label="Lots that changed" style={{ width: '100%' }} data-testid="version-drawing">
        <path d={path(a.doc.boundary)} fill="none" stroke="var(--ink)" /><path d={planRings(b).map((p) => path(p.outer)).join('')} fill="var(--fill-block)" stroke="var(--faint)" strokeWidth={0.4} />
        {c.lots.changes.map((x, i) => <path key={i} d={path(x.ring)} fill={SAID[x.state][1]} fillOpacity={0.55} stroke={SAID[x.state][1]} strokeWidth={0.6} />)}
      </svg>
      <ul className="bare small">
        <li data-testid="version-lots">Lots: {c.lots.same} the same{(['changed', 'split', 'merged', 'gone', 'new'] as const).filter(n).map((s) => <span key={s}>, <span aria-hidden style={{ display: 'inline-block', width: 9, height: 9, background: SAID[s][1], opacity: 0.7 }} /> {n(s)} {SAID[s][0]}</span>)}{c.lots.rehoused ? `, ${c.lots.rehoused} for another kind of home` : ''}.</li>
        <li>{some('street', 'Streets', c.streets)}</li><li>{some('planned block', 'Planned blocks', c.blocks)}</li>
        {c.stale.length > 0 && <li data-testid="version-stale">To look at again: {c.stale.slice(0, 4).join('; ')}{c.stale.length > 4 ? `; and ${c.stale.length - 4} more` : ''}.</li>}
      </ul>
    </section>
  );
}
