/**
 * Waste collection and loading of a laid-out block, checked (SPEC Phase 17): can the truck serve every stop, has each
 * home a place for its bins, are there bins enough, and are the loading spaces the by-law asks for there.
 *
 * A rule in force can fail the block. A collector's guideline is a warning. A draft or unconfirmed value is a note, and
 * where nothing was found the check says so. Pure functions.
 */
import { difference, intersection, pointInPolygon, polygonArea, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { resolveIfApplicable, type LoadedRuleset, type Violation } from '../rules/index.ts';
import { nearest } from './mainStreet.ts';
import { truckTrip, type TruckTrip } from './truckRoute.ts';
import { binsFor, truckOf, type WasteRoom, type WasteRules } from './waste.ts';

/** Loading spaces of one kind a municipality asks for. `law` is false for a draft or a value not confirmed. */
export interface LoadNeed { type: string; name: string; count: number; length: number | null; width: number | null; height: number | null; law: boolean; ruleId: string; source: string }
export interface LoadQuery { use: 'shops' | 'homes'; floor: number; homes: number }

/** Null where the municipality has no loading rule loaded, or none that covers this size. */
export function loadingNeeds(rules: LoadedRuleset | null, q: LoadQuery): LoadNeed[] | null {
  if (!rules) return null;
  const out: LoadNeed[] = [];
  for (const id of rules.rules.keys()) {
    const type = /^loading\.count\.(.+)$/.exec(id)?.[1];
    if (!type) continue;
    const r = resolveIfApplicable(rules, id, { ...q });
    if (!r) continue;
    const rule = rules.rules.get(id)!.rule, size = (k: string) => rules.rules.get(`loading.${type}.${k}`)?.rule.value ?? null;
    out.push({ type, name: rule.title.replace(/: number$/, ''), count: r.value, length: size('length'), width: size('width'), height: size('height'), law: rule.status === 'transcribed' || rule.status === 'verified', ruleId: id, source: `${rule.citation.document}, ${rule.citation.clause}` });
  }
  return out.length ? out : null;
}

/** The loading spaces to draw, longest first: what the by-law asks for, or undefined for Plot's default where no rule in force was found. */
export function loadsToDraw(needs: readonly LoadNeed[] | null, plain: { length: number; width: number }): { length: number; width: number }[] | undefined {
  if (!needs?.some((n) => n.law)) return undefined;
  return needs.filter((n) => n.law).flatMap((n) => Array.from({ length: n.count }, () => ({ length: n.length ?? plain.length, width: n.width ?? plain.width }))).sort((a, b) => b.length - a.length);
}

export interface WasteCheck {
  item: 'storageArea' | 'loadingStreet' | 'pending' | 'route' | 'width' | 'approach' | 'staging' | 'bins' | 'room' | 'roll' | 'storage' | 'setout' | 'walk' | 'loading' | 'loadingHomes' | 'slope' | 'height' | 'separate';
  label: string;
  /** What was found, in plain words. */
  text: string;
  status: 'meets' | 'below' | 'note';
  basis: 'by-law' | 'guideline' | 'draft' | 'none';
  source: string;
  url?: string;
  violation?: Omit<Violation, 'title' | 'geometryRef'>;
}
export interface BlockWaste {
  room: WasteRoom;
  route: Pt[];
  swept: Polygon[];
  /** Loading spaces drawn. */
  loading: Polygon[];
  checks: WasteCheck[];
}

export interface WasteQuery {
  room: WasteRoom;
  rules: WasteRules;
  use: 'townhouse' | 'apartment' | 'shops' | 'mixed';
  /** Homes in the block, and where their doors are. */
  homes: number;
  doors: readonly Pt[];
  /** Stops beside the pavement: a waste pad with no straight approach. */
  pads?: readonly Pt[];
  loading: readonly Polygon[];
  needs: readonly LoadNeed[] | null;
  /** The town chosen, by name, or null; and its loading rules, for the distance from homes. */
  town: string | null;
  loadingRules: LoadedRuleset | null;
  /** Lots and blocks with homes near by. */
  near: readonly Polygon[];
  /** The streets, for the distance of a loading space from one. */
  streets?: readonly { points: readonly Pt[]; width: number }[];
}

const cap = (t: string) => t[0]!.toUpperCase() + t.slice(1);
const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 }), some = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
/** How far the pavement runs straight back from the gates, the width of the approach, up to the length wanted (m). */
function clearRun(room: WasteRoom, e: WasteRoom['enclosures'][number], want: number): number {
  const off = difference([e.approach], room.pavement).filter((p) => polygonArea(p) > 0.5);
  return Math.min(want, ...off.flatMap((p) => p.outer.map((v) => -((v.x - e.face.x) * e.heading.x + (v.y - e.face.y) * e.heading.y))));
}

export function checkWaste(q: WasteQuery): BlockWaste {
  const { room, rules: r } = q, v = r.value, checks: WasteCheck[] = [], lane = room.homes.filter((h) => !h.street), stops = [...lane.flatMap((h) => (h.at ? [h.at] : [])), ...(q.pads ?? [])];
  const guide = (k: keyof typeof v) => ({ basis: 'guideline' as const, source: r.source[k].text, ...(r.source[k].url ? { url: r.source[k].url } : {}) });
  const trip: TruckTrip = truckTrip({ pavement: room.pavement, gates: room.gates, truck: truckOf(r), axis: room.axis, bins: room.enclosures.map((e) => ({ at: e.face, heading: e.heading })), spots: stops, reach: v['home.reach'], turns: room.turns });
  const all = room.enclosures.length + stops.length, got = trip.bins.filter(Boolean).length + trip.spots.filter(Boolean).length;
  const size = `a ${n1(v['truck.length'])} m collection vehicle with a ${n1(v['route.radius'])} m turning radius`;
  if (all) checks.push({ item: 'route', label: 'Collection vehicle route', ...guide('route.reverse'), status: got === all ? 'meets' : 'below', text: got === all ? `${cap(size)} reaches every collection point and exits in forward motion, reversing no more than ${n1(v['route.reverse'])} m.` : got ? `${cap(size)} reaches ${got} of ${all} collection points.` : `${cap(size)} cannot enter, turn around and exit in forward motion.` });
  else if (room.homes.length < q.homes || q.use === 'shops') checks.push({ item: 'route', label: 'Collection vehicle route', ...guide('route.reverse'), status: 'below', text: `Not provided: the block is too small for ${size}. A larger block or a second access would allow it.` });
  if (room.pavement.length) checks.push({ item: 'width', label: 'Access route width', ...guide('route.width'), status: room.width >= v['route.width'] - 1e-6 ? 'meets' : 'below', text: `${n1(room.width)} m provided, ${n1(v['route.width'])} m minimum.` });
  if (room.homes.length) {
    const none = room.homes.filter((h) => !h.storage).length, spot = room.homes.filter((h) => !h.at).length, bySide = room.homes.filter((h) => h.street).length;
    checks.push({ item: 'storage', label: 'Waste storage area', ...guide('home.storage.length'), status: none ? 'below' : 'meets', text: none ? `Not provided for ${some(none, 'dwelling unit', 'dwelling units')}.` : `${n1(v['home.storage.length'])} x ${n1(v['home.storage.width'])} m provided in each garage.` });
    checks.push({ item: 'setout', label: 'Waste set-out area', ...guide('home.setout.length'), status: spot ? 'below' : 'meets', text: spot ? `Not provided for ${some(spot, 'dwelling unit', 'dwelling units')}.` : `Provided for every dwelling unit${bySide ? `, ${bySide} of them at the public street` : ''}.` });
  }
  if (room.shared) {
    const b = binsFor(room.shared, r, q.use === 'apartment'), held = room.enclosures.reduce((s, e) => s + e.bins.length, 0), within = room.indoor;
    const need = [some(b.garbage, 'garbage container', 'garbage containers'), ...(b.recycling ? [some(b.recycling, 'recycling container', 'recycling containers')] : []), ...(b.carts ? [`${some(b.carts, 'recycling cart', 'recycling carts')}`] : [])].join(', ');
    checks.push({ item: 'bins', label: 'Waste containers', ...guide(q.use === 'apartment' ? 'shared.compacted' : 'shared.garbage'), status: within || held >= b.lifted ? 'meets' : 'below', text: `${some(room.shared, 'dwelling unit requires', 'dwelling units require')} ${need}${q.use === 'apartment' ? ', with garbage compacted' : ''}.${within ? ' They are kept in the garbage room.' : held < b.lifted ? ` The enclosures hold ${held} of ${b.lifted} containers.` : ''}` });
    if (within) {
      const fits = within.area !== null && within.area >= within.need - 0.05, from = { basis: within.own ? 'guideline' as const : 'none' as const, source: within.source, ...(within.url ? { url: within.url } : {}) };
      checks.push({ item: 'room', label: 'Garbage room in the building', ...from, status: fits ? (within.own ? 'meets' : 'note') : 'below', text: `${within.area === null ? 'The ground floor has no room for it' : `${n1(within.area)} m\u00b2 provided`}, ${n1(within.need)} m\u00b2 ${within.own ? 'minimum' : 'suggested'}, for the containers and a compactor.${within.own ? '' : ' No size was found for this municipality, so Plot suggests Toronto\u2019s. Confirm with the collector.'}` });
      if (within.away !== null) checks.push({ item: 'roll', label: 'Route for containers', basis: 'none', source: 'Plot design default', status: 'note', text: `From the garbage room along the service corridor to a double door ${within.away < 0.5 ? 'at' : `${n1(within.away)} m from`} the staging area. Building staff move the containers on collection day.` });
    }
    if (!within && room.enclosures.length && q.doors.length) {
      // Along the lanes and walks, which run square to each other.
      const far = Math.max(...q.doors.map((d) => Math.min(...room.enclosures.map((e) => { const x = d.x - e.face.x, y = d.y - e.face.y; return Math.abs(x * room.axis.x + y * room.axis.y) + Math.abs(-x * room.axis.y + y * room.axis.x); }))));
      checks.push({ item: 'walk', label: 'Walking distance to waste containers', ...guide('walk.most'), status: far <= v['walk.most'] ? 'meets' : 'below', text: `${Math.round(far)} m from the farthest entrance, ${n1(v['walk.most'])} m maximum.` });
    }
  }
  const store = q.homes ? r.storage?.(q.homes) : null;
  if (store && store.value > 0 && room.shared) {
    const area = room.indoor ? room.indoor.area ?? 0 : room.enclosures.reduce((s, e) => s + polygonArea(e.pad), 0), ok = area >= store.value - 1e-6;
    checks.push({ item: 'storageArea', label: 'Waste storage area, total', basis: 'by-law', source: `${store.citation.document}, ${store.citation.clause}`, ...(store.citation.url ? { url: store.citation.url } : {}), status: ok ? 'meets' : 'below', text: `${n1(area)} m\u00b2 provided, ${n1(store.value)} m\u00b2 minimum.`,
      ...(ok ? {} : { violation: { ruleId: store.ruleId, citation: store.citation, comparator: 'min' as const, unit: 'm2' as const, required: store.value, provided: area, delta: area - store.value } }) });
  }
  if (room.enclosures.length) {
    const want = v['approach.length'], run = Math.min(...room.enclosures.map((e) => clearRun(room, e, want)));
    checks.push({ item: 'approach', label: 'Straight approach to waste containers', ...guide('approach.length'), status: run >= want - 0.05 ? 'meets' : 'below', text: `${n1(run)} m unobstructed, ${n1(want)} m minimum.` });
  }
  if (room.shared && room.enclosures.length) {
    const lifted = room.indoor ? binsFor(room.shared, r, true).lifted : room.enclosures.reduce((s, e) => s + e.bins.length, 0), { need, own, unsure } = r.stage(room.shared, lifted, room.enclosures.length), got = room.enclosures.reduce((s, e) => s + (e.stage ? polygonArea(e.stage) : 0), 0), short = got < need.value - 0.05;
    const from = own ? '' : unsure ? ` ${q.town ?? 'The municipality'} asks for ${n1(unsure.value)} m\u00b2, not confirmed as in force (${unsure.citation.document}, ${unsure.citation.clause}). Plot uses Toronto's size.` : ` ${q.town ? `No size was found for ${q.town}` : 'No municipality is selected'}, so Plot suggests Toronto's. Confirm with the collector.`;
    checks.push({ item: 'staging', label: 'Waste staging area', basis: own ? 'guideline' : unsure ? 'draft' : 'none', source: `${need.citation.document}, ${need.citation.clause}`, ...(need.citation.url ? { url: need.citation.url } : {}), status: own ? (short ? 'below' : 'meets') : 'note',
      text: `${need.value ? `${got ? `${n1(got)} m\u00b2 provided in front of the truck` : 'Not provided'}, ${n1(need.value)} m\u00b2 ${own ? 'minimum' : 'suggested'}.` : 'None required at this size.'}${from}` });
  }
  const city = q.town ?? 'the town', law = q.needs?.filter((n) => n.law) ?? [], notes = q.needs?.filter((n) => !n.law && n.count > 0) ?? [];
  if (q.use !== 'townhouse') {
    if (!q.needs) checks.push({ item: 'loading', label: 'Loading spaces', basis: 'none', source: 'No rule found', status: 'note', text: `${q.loading.length} provided. ${q.town ? `No loading requirement was found for ${q.town} at this size.` : 'Select a municipality to check against its zoning by-law.'}` });
    const wantAll = law.reduce((s, n) => s + n.count, 0);
    if (law.length) {
      const short = q.loading.length < wantAll, first = law.find((n) => n.count > 0) ?? law[0]!;
      checks.push({ item: 'loading', label: 'Loading spaces', basis: 'by-law', source: first.source, status: short ? 'below' : 'meets', text: wantAll ? `${q.loading.length} provided, ${wantAll} required: ${law.filter((n) => n.count).map((n) => `${n.count} ${n.name}${n.length ? `, ${n1(n.length)} x ${n1(n.width!)} m` : ''}`).join('; ')}.` : `${q.loading.length} provided, none required at this size.`,
        ...(short ? { violation: { ruleId: first.ruleId, citation: q.loadingRules!.rules.get(first.ruleId)!.rule.citation, comparator: 'min' as const, unit: 'count' as const, required: wantAll, provided: q.loading.length, delta: q.loading.length - wantAll } } : {}) });
    } else if (q.needs) checks.push({ item: 'loading', label: 'Loading spaces', basis: 'draft', source: q.needs[0]!.source, status: 'note', text: `${q.loading.length} provided. The requirement for ${city} is not confirmed as in force: ${notes.length ? notes.map((n) => `${n.count} ${n.name}${n.length ? `, ${n1(n.length)} x ${n1(n.width!)} m` : ''}`).join('; ') : 'none required'}.` });
    const gap = q.loadingRules?.rules.has('loading.homes') && resolveIfApplicable(q.loadingRules, 'loading.homes', { use: q.use === 'apartment' ? 'homes' : 'shops' }), rule = gap ? q.loadingRules!.rules.get('loading.homes')!.rule : null;
    if (gap && rule && q.loading.length && q.near.length) {
      const least = Math.min(...q.loading.flatMap((l) => q.near.map((h) => apart(l, h)))), ok = least >= gap.value - 1e-6;
      checks.push({ item: 'loadingHomes', label: 'Loading space setback from residential lots', basis: 'by-law', source: `${rule.citation.document}, ${rule.citation.clause}`, status: ok ? 'meets' : 'below', text: `${n1(least)} m provided, ${n1(gap.value)} m minimum.`,
        ...(ok ? {} : { violation: { ruleId: 'loading.homes', citation: rule.citation, comparator: 'min' as const, unit: 'm' as const, required: gap.value, provided: least, delta: least - gap.value } }) });
    }
  }
  if (q.use !== 'townhouse' && q.loading.length && q.streets?.length && q.loadingRules?.rules.has('loading.street')) {
    const rule = q.loadingRules.rules.get('loading.street')!.rule, want = rule.value!;
    const least = Math.max(0, Math.min(...q.loading.flatMap((l) => l.outer.flatMap((c) => q.streets!.map((s) => nearest(c, s.points) - s.width / 2))))), ok = least >= want - 0.05;
    checks.push({ item: 'loadingStreet', label: 'Loading space setback from the street', basis: 'by-law', source: `${rule.citation.document}, ${rule.citation.clause}`, ...(rule.citation.url ? { url: rule.citation.url } : {}), status: ok ? 'meets' : 'below', text: `${n1(least)} m provided, ${n1(want)} m minimum.`,
      ...(ok ? {} : { violation: { ruleId: 'loading.street', citation: rule.citation, comparator: 'min' as const, unit: 'm' as const, required: want, provided: least, delta: least - want } }) });
  }
  if (r.pending.length) checks.push({ item: 'pending', label: 'Municipal values not confirmed as in force', basis: 'draft', source: r.pending[0]!.text, ...(r.pending[0]!.url ? { url: r.pending[0]!.url } : {}), status: 'note', text: `${r.pending.map((p) => `${p.title.toLowerCase()} ${n1(p.value)}${p.unit === 'm' ? ' m' : p.unit === 'percent' ? '%' : ''} (Plot uses ${n1(p.used)})`).join('; ')}.` });
  if (q.use === 'mixed') checks.push({ item: 'separate', label: 'Separate waste storage', basis: 'none', source: 'Plot', status: 'note', text: 'Provide separate storage for residential and commercial waste. Commercial waste is usually collected privately.' });
  if (room.pavement.length) {
    checks.push({ item: 'slope', label: 'Access route grade', ...guide('route.slope'), status: 'note', text: `Not assessed: finished grades are not set inside the block. Maximum ${n1(v['route.slope'])}% on the route${room.enclosures.length ? ` and ${n1(v['approach.slope'])}% on the approach and staging area` : ''}.` });
    checks.push({ item: 'height', label: 'Vertical clearance', ...guide('route.clear'), status: 'note', text: `Not assessed. ${n1(v['route.clear'])} m minimum along the route${room.enclosures.length ? ` and ${n1(v['route.clearBins'])} m above the waste containers and staging area` : ''}.` });
  }
  return { room, route: trip.route, swept: trip.swept, loading: [...q.loading], checks };
}

/** The least distance between two pieces of land (m). */
function apart(a: Polygon, b: Polygon): number {
  if (totalArea(intersection([a], [b])) > 1e-6 || pointInPolygon(a.outer[0]!, b)) return 0;
  const to = (p: Polygon, q: Polygon) => Math.min(...p.outer.map((v) => nearest(v, [...q.outer, q.outer[0]!])));
  return Math.min(to(a, b), to(b, a));
}

/** The checks of the parts of one block as one: a part short of a rule speaks for the block. */
export function joinWaste(parts: readonly BlockWaste[]): BlockWaste {
  if (parts.length === 1) return parts[0]!;
  const all = parts.flatMap((p) => p.checks), items = [...new Set(all.map((c) => c.item))], a = parts[0]!.room;
  return {
    room: { homes: parts.flatMap((p) => p.room.homes), shared: parts.reduce((s, p) => s + p.room.shared, 0), enclosures: parts.flatMap((p) => p.room.enclosures), pavement: parts.flatMap((p) => p.room.pavement), gates: parts.flatMap((p) => p.room.gates), turns: parts.flatMap((p) => p.room.turns), axis: a.axis, width: Math.min(...parts.map((p) => p.room.width)) },
    route: parts.flatMap((p) => p.route), swept: parts.flatMap((p) => p.swept), loading: parts.flatMap((p) => p.loading),
    checks: items.map((i) => { const own = all.filter((c) => c.item === i); return own.find((c) => c.status === 'below') ?? own.find((c) => c.status === 'meets') ?? own[0]!; }),
  };
}

/** Only a rule in force is a violation; a guideline not met stays with the block as advice. */
export const wasteViolations = (w: { checks: readonly (Pick<WasteCheck, 'label' | 'violation'> & { basis: string })[] }, block: { id: string; label: string }): Violation[] =>
  w.checks.flatMap((c) => (c.violation && (c.basis === 'by-law' || c.basis === 'code') ? [{ ...c.violation, title: `${block.label}: ${c.label.toLowerCase()} does not meet the ${c.basis === 'code' ? 'Building Code' : 'by-law'}`, geometryRef: block.id }] : []));
