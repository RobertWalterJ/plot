/** Movement through a plan (SPEC 6.15): the project's streets, lanes, homes and ways in, read by `principles/movement.ts`. */
import { streetLabel } from './streetFaults.ts';
import { centroid, closestOnSegment, pt, type Pt } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { movement, shorter, type Home, type Mode, type ModeResult, type MoveLine, type MovementResult, type Pair } from '../principles/movement.ts';
import { usable, vehicular } from './access.ts';
import { mainLines } from './centres.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';

export const MODE_LABEL: Record<Mode, string> = { car: 'Cars', emergency: 'Emergency vehicles', service: 'Waste and service trucks', cycle: 'Cycling', walk: 'Walking' };

type MoveDoc = Pick<Doc, 'streets' | 'accessPoints'>;
type MoveFabric = Pick<FabricResult, 'lots' | 'massings' | 'placed' | 'lanes' | 'walkways' | 'network'>;

const mid = (a: Pt, b: Pt) => pt((a.x + b.x) / 2, (a.y + b.y) / 2);

/** A lane is drawn from street line to street line. Its ends are joined to the streets or lanes they open on. */
function laneLines(lanes: FabricResult['lanes'], streets: readonly MoveLine[], widths: ReadonlyMap<string, number>): MoveLine[] {
  const own = lanes.map((l): MoveLine => ({ id: l.id, kind: 'street', points: l.centreline }));
  return own.flatMap((l, i) => [l, ...[l.points[0]!, l.points[l.points.length - 1]!].flatMap((end): MoveLine[] => {
    let best: { d: number; at: Pt } | null = null;
    for (const o of [...streets, ...own.filter((_, k) => k !== i)]) for (let k = 0; k + 1 < o.points.length; k++) {
      const c = closestOnSegment(end, o.points[k]!, o.points[k + 1]!), reach = (widths.get(o.id) ?? lanes.find((x) => x.id === o.id)?.width ?? 0) / 2 + 1;
      if (c.dist <= reach * Math.SQRT2 && (!best || c.dist < best.d)) best = { d: c.dist, at: c.pt };
    }
    return best && best.d > 0.02 ? [{ id: l.id, kind: 'street', points: [end, best.at] }] : [];
  })]);
}

/** The streets, lanes, walkways and paths of a plan, and where its homes join them. */
export function networksOf(doc: MoveDoc, roads: Pick<RoadResult, 'roads'>, fabric: MoveFabric) {
  const main = new Set(mainLines(doc)), of = new Map(doc.streets.map((s) => [s.id, s]));
  const streets = roads.roads.map((r): MoveLine => { const s = of.get(r.id); return { id: r.id, kind: 'street', points: r.centreline, ...(s?.closures ? { closures: s.closures } : {}), ...(s && main.has(s.points) ? { main: true } : {}) }; });
  const lanes = laneLines(fabric.lanes, streets, new Map(roads.roads.map((r) => [r.id, r.width])));
  // A home on a lane is driven to from it; any other from the street it fronts.
  const homes: Home[] = [
    ...fabric.lots.map((l) => { const line = l.lines.find((x) => x.lane) ?? l.lines.find((x) => x.role === 'front'); return { id: l.id, units: l.units, at: line ? mid(line.a, line.b) : centroid(l.polygon.outer) }; }),
    ...fabric.massings.map((m) => ({ id: m.id, at: centroid(m.polygon.outer), units: m.units })),
    ...(fabric.placed ?? []).filter((b) => b.homes > 0).map((b) => ({ id: b.id, at: centroid(b.polygon.outer), units: b.homes })),
  ];
  const streetIds = new Set(doc.streets.map((s) => s.id));
  const paths = fabric.network ? fabric.network.filter((l) => !streetIds.has(l.id)) : fabric.walkways.map((w) => ({ id: w.id, points: w.centreline, kind: 'walkway' as const }));
  return { streets, lanes, paths, homes };
}

export function movementOf(doc: MoveDoc, roads: Pick<RoadResult, 'roads'>, fabric: MoveFabric): MovementResult {
  const { streets, lanes, paths, homes } = networksOf(doc, roads, fabric), open = usable(doc.accessPoints).filter((p) => p.movement !== 'future-connection');
  return movement({ streets: [...streets, ...lanes], paths, homes, vehicles: vehicular(open), people: open });
}

const m = (v: number) => `${Math.round(v).toLocaleString('en-CA')} m`;
const homesText = (n: number) => `${n.toLocaleString('en-CA')} ${n === 1 ? 'home' : 'homes'}`;
const list = (x: readonly string[]) => (x.length < 2 ? x.join('') : `${x.slice(0, -1).join(', ')} and ${x[x.length - 1]}`);

export interface MovementRow { id: string; ok: boolean | null; text: string; /** The street it is about. */ street?: string }

/** What there is to say, in words. Distances and routes only: nothing here says there is less traffic, more walking or more safety. */
export function movementRows(doc: MoveDoc, r: MovementResult): MovementRow[] {
  const point = (id: string) => `access ${doc.accessPoints.findIndex((p) => p.id === id) + 1}`, street = (id: string) => streetLabel(doc.streets, id);
  const shutAny = r.closures.length > 0, out: MovementRow[] = [];
  /** Kinds of movement with the same answer share a line. */
  const alike = (x: readonly ModeResult[], key: (m: ModeResult) => string) => [...new Set(x.map(key))].map((k) => { const own = x.filter((q) => key(q) === k); return { x: own[0]!, name: list(own.map((q, i) => (i ? MODE_LABEL[q.mode].toLowerCase() : MODE_LABEL[q.mode]))) }; });
  for (const { x, name } of alike(r.modes.filter((q) => q.mode === 'car' || (shutAny && (q.mode === 'emergency' || q.mode === 'service'))), (q) => `${q.cut}/${q.cutBefore}/${q.cutIds.join()}`)) {
    out.push({ id: `reach-${x.mode}`, ok: !x.cut, text: `${name}: ${x.cut ? `${homesText(x.cut)} with no route to an access point${x.cutBefore ? `, ${x.cutBefore} of them without the closures too` : ''}.` : 'every home has a route to an access point.'}` });
  }
  const text = (p: Pair) => `${point(p.a)} to ${point(p.b)}: ${m(p.all!)} by local streets, ${m(p.main!)} by the main streets`;
  const now = r.pairs.filter(shorter), was = r.pairsBefore.filter(shorter), read = r.pairs.filter((p) => p.main !== null).length, not = r.pairs.length - read;
  if (r.pairs.length) out.push({
    id: 'through', ok: read ? !now.length : null,
    text: `${!read ? 'Main streets do not join any two access points, so no route through local streets was compared.' : now.length ? `A route through local streets is shorter than the main streets for ${now.length} of ${read} ${read === 1 ? 'pair' : 'pairs'} of access points. ${now.map(text).join('. ')}.` : `No route through local streets is shorter than the main streets, for ${read} ${read === 1 ? 'pair' : 'pairs'} of access points.`}${read && not ? ` ${not} ${not === 1 ? 'pair is' : 'pairs are'} not joined by main streets and not compared.` : ''}${shutAny && was.length !== now.length ? ` Without the closures: ${was.length}.` : ''}`,
  });
  if (shutAny) for (const { x, name } of alike(r.modes.filter((q) => q.before !== null && Math.abs(q.after! - q.before) >= 0.5), (q) => `${m(q.before!)}/${m(q.after!)}`)) {
    out.push({ id: `far-${x.mode}`, ok: null, text: `${name}: the mean route from a home to its nearest access point goes from ${m(x.before!)} to ${m(x.after!)}.` });
  }
  const same = shutAny ? r.modes.filter((x) => (x.mode === 'walk' || x.mode === 'cycle') && x.cut === x.cutBefore && x.before !== null && Math.abs(x.after! - x.before) < 0.5) : [];
  if (same.length) out.push({ id: 'same', ok: true, text: `${list(same.map((x, i) => (i ? MODE_LABEL[x.mode].toLowerCase() : MODE_LABEL[x.mode])))}: the routes to the access points are as long as without the closures.` });
  for (const c of r.closures) {
    const trucks = c.shut.filter((x) => x === 'emergency' || x === 'service').map((x) => MODE_LABEL[x].toLowerCase());
    if (c.junction) out.push({ id: `at-${c.id}`, ok: false, street: c.street, text: `${street(c.street)}: the closure stands on a junction. Move it along the street.` });
    if (trucks.length) out.push({ id: `turn-${c.id}`, ok: null, street: c.street, text: `${street(c.street)}: ${list(trucks)} cannot pass. ${c.back.includes(null) ? `${c.back.every((b) => b === null) ? 'Neither side runs back to one' : `One side runs ${m(c.back.find((b) => b !== null)!)} back to a junction or access point; the other does not`}.` : `From the closure it is ${m(c.back[0]!)} back to a junction or access point on one side and ${m(c.back[1]!)} on the other.`} Ask the municipality whether they need a place to turn.` });
  }
  return out;
}
