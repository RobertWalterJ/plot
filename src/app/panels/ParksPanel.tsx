import { parkHa as ha, planParks, type PlanPark } from '../parksPlan.ts';
import { plansNeighbourhood } from '../neighbourhood.ts';
import { className } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { routeStreets, type RouteStreet } from '../streetModel.ts';
import { useUi } from '../uiStore.ts';

const pct = (v: number) => `${Math.round(v * 100)}%`, m1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 }), km = (v: number) => (v < 1000 ? `${Math.round(v / 10) * 10} m` : `${(v / 1000).toFixed(1)} km`);

/** A park in a line: its type, its size, how much of its edge is on streets. */
function parkLine(p: PlanPark, town: string): string {
  const edge = `${pct(p.edge)} of its edge on streets`, want = p.type?.edge;
  return `${ha(p.area)}, ${edge}${want == null ? '' : p.edge >= want ? ` (${town} prefers ${pct(want)} or more)` : `, below the ${pct(want)} ${town} prefers`}`;
}

/** Streets of one kind on the route, in words: how much of the route, and the classes. */
function onStreets(all: readonly RouteStreet[], kind: RouteStreet['kind']): { length: number; names: string } | null {
  const own = all.filter((s) => s.kind === kind), classes = new Map<string, RouteStreet>();
  for (const s of own) { const k = `${s.roadClass}|${s.width.toFixed(2)}`, had = classes.get(k); if (!had || s.short > had.short) classes.set(k, s); }
  return own.length ? { length: own.reduce((n, s) => n + s.length, 0), names: [...classes.values()].map((s) => `${className(s.roadClass).toLowerCase()} (${m1(s.width)} m${kind === 'short' ? `, needs ${m1(Math.ceil(s.short * 10 - 1e-6) / 10)} m more` : ''})`).join(', ') } : null;
}

/** The parks of a site planned as a neighbourhood, and the route joining them. */
export function ParksPanel() {
  const doc = useStore((s) => s.doc), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads), stale = useStore((s) => !!s.sub.fabricStale), show = useUi((s) => s.showGreenRoute);
  if (!doc.streets.length || !plansNeighbourhood(doc) || stale) return null;
  const p = planParks(doc, roads, fabric);
  if (!p || (!p.parks.length && !p.required)) return null;
  const r = p.route, beside = routeStreets(doc, roads!, fabric ?? null, p.ways), along = [...(beside?.streets.values() ?? [])], path = onStreets(along, 'path'), tracks = onStreets(along, 'cycle'), tight = onStreets(along, 'short'), short = p.required - p.given, source = p.parks.find((x) => x.type)?.type?.source;
  return (
    <section className="panel" aria-label="Parks and green route" data-testid="parks-panel">
      <h2>Parks and green route</h2>
      {p.parks.length > 0 && (
        <ul className="list" data-testid="parks-list">
          {p.parks.map((x, i) => <li key={i} data-type={x.type?.id ?? ''}><span><strong>{x.type?.label ?? 'Park'}</strong>{`: ${parkLine(x, p.town.town)}`}{!x.type && `. ${p.town.town} has no type of this size.`}</span></li>)}
        </ul>
      )}
      <ul className="review">
        {p.parks.length > 0 && <li data-testid="parks-walk" data-share={p.share.toFixed(3)}>{`${pct(p.share)} of homes are within ${p.walk ? `a ${p.walk} m walk of a park` : 'the walking distance set for each type of park'}${p.beyond ? `; ${p.beyond} ${p.beyond === 1 ? 'home is' : 'homes are'} farther` : ''}. ${p.ownWalk ? `${p.town.town} uses this distance.` : `${p.town.town} sets no walking distance for ${p.parks.some((x) => x.type?.walk != null) ? 'some of these parks' : p.parks.length > 1 ? 'these parks' : 'this park'}, so ${p.usual} m is used.`}`}</li>}
        {p.required > 0 && <li data-testid="parks-land" data-ok={short <= p.required * 0.01 ? '1' : '0'}>{`Parks take ${ha(p.given)}. ${short > p.required * 0.01 ? `That is ${ha(short)} short of the ${ha(p.required)} of parkland required.` : `${ha(p.required)} of parkland is required.`} The pond is not counted.`}</li>}
        {r && r.joined.length > 1 && <li data-testid="route-length">{`The green route joins ${r.joined.length} places over ${km(r.length.path + r.length.street + r.length.main)}: ${km(r.length.path)} on paths and through parks, ${km(r.length.street + r.length.main)} along streets.`}</li>}
        {beside && path && <li data-testid="route-paths" data-metres={Math.round(path.length)}>{`A ${m1(beside.width)} m walking and cycling path runs beside ${km(path.length)} of streets: along the green route and the main streets. It replaces the sidewalk on the side with fewer driveways and fits within the right-of-way, so lots do not change.`}</li>}
        {beside && tracks && <li data-testid="route-tracks">{`${path ? 'Another ' : ''}${km(tracks.length)} of these streets already have cycle tracks: ${tracks.names}.`}</li>}
        {beside && tight && <li data-testid="route-short">{`${path || tracks ? 'Another ' : ''}${km(tight.length)} has no room for the path within the right-of-way: ${tight.names}.`}</li>}
        {p.missed.length > 0 && <li data-testid="route-missed">{`Not on the green route: ${p.missed.join(', ')}. No street or path reaches ${p.missed.length > 1 ? 'them' : 'it'}.`}</li>}
        {p.walkways.count > 0 && <li data-testid="route-links">{`${p.walkways.count} ${p.walkways.count === 1 ? 'walkway crosses a block' : 'walkways cross blocks'}, ${km(p.walkways.length)} in all: from the ends of cul-de-sacs, across long blocks, and to the centre, parks and pedestrian access points.`}</li>}
        {p.pondTrail > 0 && <li data-testid="pond-trail">{`A trail of ${km(p.pondTrail)} runs round the stormwater pond and out to the streets beside it.`}</li>}
      </ul>
      {r && r.joined.length > 1 && <label className="check"><input type="checkbox" checked={show} onChange={(e) => useUi.setState({ showGreenRoute: e.target.checked })} data-testid="route-show" /> Show the green route</label>}
      {p.ways.some((w) => w.street !== undefined) && <label className="check"><input type="checkbox" checked={doc.streetDesign.paths} onChange={(e) => useStore.getState().run('Paths beside streets', { streetDesign: { ...doc.streetDesign, paths: e.target.checked } }, 'street-paths')} data-testid="route-paths-on" /> Paths beside streets, along the green route and main streets</label>}
      {beside && path && <p className="muted small" data-testid="route-paths-source">Path width: {beside.source.url ? <a href={beside.source.url} target="_blank" rel="noreferrer">{beside.source.text}</a> : beside.source.text}. Change it under Street design. Where cyclists and pedestrians share a path, the municipality decides the marking at each crossing.</p>}
      {r && !doc.accessPoints.some((a) => a.movement === 'pedestrian') && <p className="muted small" data-testid="route-out">Add a pedestrian access point at the site edge to carry the route out to a trail or the next neighbourhood.</p>}
      {(p.town.note || source) && <p className="muted small" data-testid="parks-source">{p.town.note ?? ''}{source && <>{p.town.note ? ' ' : ''}Park sizes are guidelines: {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.document}</a> : source.document}.</>}</p>}
    </section>
  );
}
