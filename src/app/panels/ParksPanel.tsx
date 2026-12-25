import { parkHa as ha, planParks, type PlanPark } from '../parksPlan.ts';
import { plansNeighbourhood } from '../neighbourhood.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const pct = (v: number) => `${Math.round(v * 100)}%`, km = (v: number) => (v < 1000 ? `${Math.round(v / 10) * 10} m` : `${(v / 1000).toFixed(1)} km`);

/** A park in a line: its type, its size, how much of its edge is on streets. */
function parkLine(p: PlanPark, town: string): string {
  const edge = `${pct(p.edge)} of its edge on streets`, want = p.type?.edge;
  return `${ha(p.area)}, ${edge}${want == null ? '' : p.edge >= want ? ` (${town} prefers ${pct(want)} or more)` : `, below the ${pct(want)} ${town} prefers`}`;
}

/** The parks of a site planned as a neighbourhood, and the route joining them. */
export function ParksPanel() {
  const doc = useStore((s) => s.doc), fabric = useStore((s) => s.sub.fabric), roads = useStore((s) => s.sub.roads), stale = useStore((s) => !!s.sub.fabricStale), show = useUi((s) => s.showGreenRoute);
  if (!doc.streets.length || !plansNeighbourhood(doc) || stale) return null;
  const p = planParks(doc, roads, fabric);
  if (!p || (!p.parks.length && !p.required)) return null;
  const r = p.route, short = p.required - p.given, source = p.parks.find((x) => x.type)?.type?.source;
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
        {p.missed.length > 0 && <li data-testid="route-missed">{`Not on the green route: ${p.missed.join(', ')}. No street or path reaches ${p.missed.length > 1 ? 'them' : 'it'}.`}</li>}
        {p.walkways.count > 0 && <li data-testid="route-links">{`${p.walkways.count} ${p.walkways.count === 1 ? 'walkway crosses a block' : 'walkways cross blocks'}, ${km(p.walkways.length)} in all: from the ends of cul-de-sacs, across long blocks, and to the centre, parks and pedestrian access points.`}</li>}
        {p.pondTrail > 0 && <li data-testid="pond-trail">{`A trail of ${km(p.pondTrail)} runs round the stormwater pond and out to the streets beside it.`}</li>}
      </ul>
      {r && r.joined.length > 1 && <label className="check"><input type="checkbox" checked={show} onChange={(e) => useUi.setState({ showGreenRoute: e.target.checked })} data-testid="route-show" /> Show the green route</label>}
      {r && !doc.accessPoints.some((a) => a.movement === 'pedestrian') && <p className="muted small" data-testid="route-out">Add a pedestrian access point at the site edge to carry the route out to a trail or the next neighbourhood.</p>}
      {(p.town.note || source) && <p className="muted small" data-testid="parks-source">{p.town.note ?? ''}{source && <>{p.town.note ? ' ' : ''}Park sizes are guidelines: {source.url ? <a href={source.url} target="_blank" rel="noreferrer">{source.document}</a> : source.document}.</>}</p>}
    </section>
  );
}
