/**
 * Findings from the engineering checks brought back to the plan as changes the person can take up, alter or turn down
 * (SPEC 24.4). Every finding, from whichever engine, makes the same record: what is wrong and where, what it rests on,
 * the change, the decisions it touches, what is likely to follow and what stays unknown. Nothing here changes the plan.
 */
import { filletPolyline } from '../geometry/alignment.ts';
import { bounds, centroid, closestOnSegment, difference, intersection, lineLength, offset, pointInPolygon, polygon, polygonArea, pt, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { roadRank } from '../principles/mainStreets.ts';
import { badMeetings } from '../principles/streetMeetings.ts';
import { streetGrade, type StreetGround } from '../principles/streetGrade.ts';
import type { Grid } from '../terrain/index.ts';
import { LOCAL_VOLUME_RULE } from './access.ts';
import type { Answer, Gauge } from './answers.ts';
import { BLOCK_LABELS, pondFor } from './brief.ts';
import { heldAfterEdit } from './decisionMarks.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import type { GradingRun } from './gradeRun.ts';
import { noStreetLand, junctionAngle } from './pattern.ts';
import { pondStanding } from './pondStanding.ts';
import type { EdgeFinding } from './blockEdge.ts';
import { className, loadCombined, roadClasses } from './rulesets.ts';
import { streetLabel } from './streetFaults.ts';
import type { Street } from './docmodel.ts';
import { rowOfStreet, rowWidth, streetWidth } from './streetWidths.ts';
import type { FabricResult } from './subdivide.ts';

export type SuggestionKind = 'street-line' | 'pond-size' | 'street-class' | 'street-corner' | 'block-edge';
export type Choice = { kind: 'pick'; label: string; value: string; options: { value: string; label: string }[] } | { kind: 'number'; label: string; value: number; min: number; step: number; unit: string };
export interface Suggestion {
  key: string; kind: SuggestionKind; title: string;
  /** What is wrong, and where. */
  problem: string; at: Pt[]; show: { label: string; ring: Ring }[];
  evidence: string[]; assumes: string[];
  /** What would change. Null: Plot looked and found no change worth proposing, and `problem` still stands. */
  change: string | null; patch: Partial<Doc> | null;
  affects: string[]; expect: string[]; unsure: string[];
  gauge: Gauge; choice?: Choice;
}
/** A finding turned down comes back once its figure is worse than it was by this share. */
const WORSE = 0.1;

export interface SuggestionInput {
  doc: Doc; roads: RoadResult; fabric: FabricResult;
  /** Existing levels and the grade limits by class, where there is ground. */
  ground?: StreetGround | undefined; grid?: Grid | null;
  grading?: GradingRun['result'] | undefined;
  /** Whether a loaded standard sets the grade limits. */
  gradeStandard: boolean;
  /** Undecided land beside fixed blocks, worked out in the background; none until it is. */
  edges?: readonly EdgeFinding[];
  /** What the person picked in place of Plot's own figure, by suggestion. */
  picks?: Readonly<Record<string, string | number>>;
}

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), pct = (v: number) => `${(v * 100).toFixed(1)}%`, m2 = 'm\u00b2', m3 = 'm\u00b3';
const some = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const shapeOf = (s: Pick<Street, 'points' | 'corner'>) => filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius);
const handOn = (doc: Doc, land: readonly Polygon[]) => doc.handLots.cells.filter((c) => totalArea(intersection([polygon(c.ring)], [...land])) > 1).length;
const lotsOn = (f: FabricResult, land: readonly Polygon[]) => { if (!land.length) return []; const b = bounds(land.flatMap((p) => p.outer)); return f.lots.filter((l) => { const c = bounds(l.polygon.outer); return c.minX < b.maxX && c.maxX > b.minX && c.minY < b.maxY && c.maxY > b.minY && totalArea(intersection([l.polygon], [...land])) > 1; }); };
const touched = (doc: Doc, f: FabricResult, land: readonly Polygon[]) => {
  const lots = lotsOn(f, land), hand = handOn(doc, land), ok = lots.filter((l) => l.accepted).length;
  return [...(lots.length ? [`${some(lots.length, 'lot')} along it would be laid out again.`] : []), ...(hand ? [`${some(hand, 'lot')} shaped by hand would lose that shape.`] : []), ...(ok ? [`${some(ok, 'accepted lot')} would need another look.`] : [])];
};

// ---- a street steeper than its class allows ----

/** Search settings for another line: where along the street it may bend, how far to a side (m), how far past the steep stretch it may leave the street (m), the sharpest bend (degrees), the shortest leg (m), how far a joining street may be made longer or shorter (m), and the least it must gain. */
const LINE = { at: [1 / 3, 1 / 2, 2 / 3], by: [10, 20, 30, 40, 50, 60], bend: 50, leg: 40, past: [20, 50, 90], reach: 40, gain: 0.3, kept: 3 } as const;

/** Where a street's end lands when the street it joins moves: along its own direction, on the new line. */
function onto(line: readonly Pt[], before: Pt, end: Pt): Pt | null {
  const len = Math.hypot(end.x - before.x, end.y - before.y); if (len < 1e-6) return null;
  const ux = (end.x - before.x) / len, uy = (end.y - before.y) / len; let best: Pt | null = null, near: number = LINE.reach;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, dx = b.x - a.x, dy = b.y - a.y, k = ux * dy - uy * dx; if (Math.abs(k) < 1e-9) continue;
    const t = ((a.x - before.x) * dy - (a.y - before.y) * dx) / k, s = ((a.x - before.x) * uy - (a.y - before.y) * ux) / k;
    if (s < -1e-9 || s > 1 + 1e-9 || t < LINE.leg / 2 || Math.abs(t - len) > near) continue;
    near = Math.abs(t - len); best = pt(before.x + ux * t, before.y + uy * t);
  }
  return best;
}
/** The streets with one of them on a new line, and the ends of those that joined it brought along. Null where one can no longer join. */
export function withLine(streets: readonly Street[], id: string, points: Pt[]): Street[] | null {
  const was = streets.find((s) => s.id === id)!, on = (p: Pt) => was.points.some((a, i) => i > 0 && closestOnSegment(p, was.points[i - 1]!, a).dist < 0.5), ends = [was.points[0]!, was.points.at(-1)!];
  const out: Street[] = [];
  for (const s of streets) {
    if (s.id === id) { out.push(heldAfterEdit({ ...s, points })); continue; }
    const p = [...s.points]; let moved = false;
    for (const [e, n] of [[0, 1], [p.length - 1, p.length - 2]] as const) {
      if (ends.some((q) => Math.hypot(q.x - p[e]!.x, q.y - p[e]!.y) < 0.5) || !on(p[e]!)) continue;
      const q = onto(points, p[n]!, p[e]!); if (!q) return null;
      if (Math.hypot(q.x - p[e]!.x, q.y - p[e]!.y) > 1e-6) { p[e] = q; moved = true; }
    }
    out.push(moved ? { ...s, points: p } : s);
  }
  return out;
}
const bendOk = (p: readonly Pt[]) => p.every((q, i) => {
  if (i === 0) return true;
  if (Math.hypot(q.x - p[i - 1]!.x, q.y - p[i - 1]!.y) < LINE.leg) return false;
  if (i === p.length - 1) return true;
  const a = Math.atan2(q.y - p[i - 1]!.y, q.x - p[i - 1]!.x), b = Math.atan2(p[i + 1]!.y - q.y, p[i + 1]!.x - q.x), d = Math.abs(((b - a + 3 * Math.PI) % (2 * Math.PI)) - Math.PI);
  return (d * 180) / Math.PI <= LINE.bend;
});
interface Line { id: string; points: Pt[]; streets: Street[]; over: number; steep: number; max: number; label: string }

/** Other lines for one street that ease its grade, the best first. The ends stay, and so does everything fixed. */
export function easierLines(input: Pick<SuggestionInput, 'doc' | 'ground'>, id: string): Line[] {
  const { doc, ground: g } = input, s = doc.streets.find((x) => x.id === id);
  if (!s || !g || s.points.length < 2 || doc.boundary.length < 3) return [];
  const rules = loadCombined(defaultPresetIds(doc)), width = (x: Street) => streetWidth(rules, x) ?? 0, site = polygon([...doc.boundary]), angle = junctionAngle(rules);
  const shut = [...noStreetLand(doc), ...doc.planned.filter((b) => b.keep).map((b) => polygon([...b.ring]))], had = totalArea(intersection(rowOfStreet(s, width(s)), shut));
  const cost = (list: readonly Street[]) => list.reduce((n, x) => n + streetGrade(shapeOf(x), x.roadClass, g).over, 0);
  const faults = (list: readonly Street[]) => badMeetings(list.map((x) => ({ id: x.id, points: x.points, shape: shapeOf(x), width: width(x) })), angle).length;
  const before = cost(doc.streets), total = lineLength(s.points), tries: (Line & { by: number })[] = [];
  const place = (t: number) => { let d = t * total; for (let i = 1; i < s.points.length; i++) { const a = s.points[i - 1]!, b = s.points[i]!, l = Math.hypot(b.x - a.x, b.y - a.y); if (d <= l || i === s.points.length - 1) return { i, p: pt(a.x + ((b.x - a.x) * d) / l, a.y + ((b.y - a.y) * d) / l), n: pt(-(b.y - a.y) / l, (b.x - a.x) / l) }; d -= l; } return null; };
  // The stretch over the limit, so that a line can leave the street before it and come back after it, and the rest of the street stays.
  const steps = Math.max(2, Math.ceil(total / 10)), hot = Array.from({ length: steps }, (_, k) => (k + 0.5) / steps).filter((t) => { const a = place(Math.max(0, t - 15 / total)), b = place(Math.min(1, t + 15 / total)); return !!a && !!b && streetGrade([a.p, b.p], s.roadClass, g).steep > 0; });
  const ways: { id: string; by: number; points: Pt[]; n: Pt }[] = [], put = (t: number, by: number) => { const m = place(t)!; return pt(m.p.x + by * m.n.x, m.p.y + by * m.n.y); };
  for (const by of LINE.by.flatMap((d) => [d, -d])) {
    for (const t of LINE.at) {
      const m = place(t); if (!m) continue;
      // A bend already near the place is moved, and one is added where there is none.
      const near = s.points.findIndex((q, i) => i > 0 && i < s.points.length - 1 && Math.hypot(q.x - m.p.x, q.y - m.p.y) < LINE.leg), at = near > 0 ? s.points[near]! : m.p, to = pt(at.x + by * m.n.x, at.y + by * m.n.y);
      ways.push({ id: `${t.toFixed(2)}:${by}`, by, n: m.n, points: near > 0 ? s.points.map((q, i) => (i === near ? to : q)) : [...s.points.slice(0, m.i), to, ...s.points.slice(m.i)] });
    }
    if (hot.length) for (const past of LINE.past) {
      const a = hot[0]! - past / total, b = hot.at(-1)! + past / total; if (a <= 0 || b >= 1) continue;
      const pa = place(a)!, pb = place(b)!, long = b - a;
      for (const mid of [[a + long / 2], [a + long * 0.3, b - long * 0.3]]) ways.push({ id: `${past}:${mid.length}:${by}`, by, n: place(a + long / 2)!.n, points: [...s.points.slice(0, pa.i), pa.p, ...mid.map((t) => put(t, by)), pb.p, ...s.points.slice(pb.i)] });
    }
  }
  for (const { id: way, by, points, n } of ways) {
    if (!bendOk(points) || !points.every((q, i) => i === 0 || i === points.length - 1 || pointInPolygon(q, site))) continue;
    const streets = withLine(doc.streets, id, points); if (!streets) continue;
    const row = rowOfStreet({ ...s, points }, width(s));
    if (totalArea(intersection(row, shut)) > had + 1 || totalArea(difference(row, [site])) > totalArea(difference(rowOfStreet(s, width(s)), [site])) + 1) continue;
    const now = streetGrade(shapeOf({ ...s, points }), s.roadClass, g), over = cost(streets), side = Math.sign(by), to = Math.abs(n.x) > Math.abs(n.y) ? (side * n.x > 0 ? 'east' : 'west') : side * n.y > 0 ? 'north' : 'south';
    if (over < before * (1 - LINE.gain)) tries.push({ id: way, by: Math.abs(by), points, streets, over, steep: now.steep, max: now.max, label: `Moved ${Math.abs(by)} m ${to}, steepest ${pct(now.max)}` });
  }
  // The easiest line first, and of two much the same, the one nearer the street as it is.
  const rank = (l: (typeof tries)[number]) => l.over / before + l.by / (2 * Math.max(...LINE.by)) * LINE.gain;
  const base = faults(doc.streets), out: Line[] = [];
  for (const l of tries.sort((a, b) => rank(a) - rank(b))) { if (out.length >= LINE.kept) break; if (!out.some((o) => o.label === l.label) && faults(l.streets) <= base) out.push(l); }
  return out;
}

/** Length over the limit worth a suggestion (m), and three times that where the street is under a tenth over it: less is within what setting street levels takes up. */
const LEAST_STEEP = 10;

function steepStreets(input: SuggestionInput): Suggestion[] {
  const { doc, ground: g, fabric, grading, picks } = input;
  if (!g) return [];
  const rules = loadCombined(defaultPresetIds(doc));
  return doc.streets.flatMap((s): Suggestion[] => {
    const now = streetGrade(shapeOf(s), s.roadClass, g), limit = g.maxGrade[s.roadClass];
    if (limit === undefined || now.steep < LEAST_STEEP || (now.steep < 3 * LEAST_STEEP && now.max < limit * 1.1)) return [];
    const key = `street-line:${s.id}`, name = streetLabel(doc.streets, s.id), lines = easierLines(input, s.id), l = lines.find((x) => x.id === picks?.[key]) ?? lines[0], w = streetWidth(rules, s) ?? 0;
    const cut = grading?.roads.find((r) => r.roadId === s.id)?.stations.reduce((a, q) => ({ up: Math.max(a.up, q.z - q.existing), down: Math.max(a.down, q.existing - q.z) }), { up: 0, down: 0 });
    const row = l ? rowOfStreet({ ...s, points: l.points }, w) : [], ends = l ? l.streets.filter((x, i) => x.id !== s.id && x !== doc.streets[i]).length : 0;
    return [{
      key, kind: 'street-line', title: `${name} is steep`, at: l ? row.flatMap((p) => p.outer) : [...s.points], show: row.map((p) => ({ label: `New line for ${name.toLowerCase()}`, ring: p.outer })),
      problem: `${n0(now.steep)} m of it runs over ground steeper than ${pct(limit)}. The steepest part is ${pct(now.max)}.`,
      evidence: [`Existing ground along the street, read over 30 m lengths.`, ...(cut && Math.max(cut.up, cut.down) > 0.05 ? [`Holding the grade there takes up to ${cut.down.toFixed(1)} m of cut and ${cut.up.toFixed(1)} m of fill at the centreline.`] : [])],
      assumes: [input.gradeStandard ? `The ${pct(limit)} limit is the loaded standard for this class.` : `No standard for street grade is loaded. ${pct(limit)} is Plot's own starting figure.`, 'Both ends of the street stay where they are.'],
      change: l ? `Bend the street to the ${l.label.match(/m (\w+),/)?.[1] ?? 'side'}. ${n0(l.steep)} m would then be over the limit, and the steepest part ${pct(l.max)}.` : null,
      patch: l ? { streets: l.streets } : null,
      affects: [...(s.keep ? [`${name} is fixed. It would be fixed on the new line.`] : [`${name} would be fixed on the new line.`]), ...(ends ? [`${some(ends, 'street that joins it is', 'streets that join it are')} made longer or shorter to meet it.`] : []), ...(l ? touched(doc, fabric, row) : [])],
      expect: l ? [`The street is ${n0(Math.abs(lineLength(shapeOf({ ...s, points: l.points })) - lineLength(shapeOf(s))))} m ${lineLength(shapeOf({ ...s, points: l.points })) >= lineLength(shapeOf(s)) ? 'longer' : 'shorter'}.`, 'The blocks on both sides change depth, so their lots change.'] : ['Each bend Plot tried was no less steep, or crossed fixed land. Cut and fill, or moving an end of the street, are the choices left.'],
      unsure: ['The new line has not been checked for sight distance or design speed.', 'Cut, fill and lot grades are worked out again once it is accepted.'],
      gauge: { label: 'Street over the grade limit', value: now.steep, unit: 'm' },
      ...(lines.length > 1 ? { choice: { kind: 'pick' as const, label: 'Line', value: l!.id, options: lines.map((x) => ({ value: x.id, label: x.label })) } } : {}),
    }];
  });
}

// ---- a pond smaller than the storage worked out ----

/** Land a block could grow over: the site less streets, other blocks and land kept open. */
function growTo(ring: Ring, free: readonly Polygon[], area: number): Ring {
  const own = polygon([...ring]), c = centroid(ring), at = (d: number): Polygon => { const parts = intersection(offset([own], d), [...free]); return parts.find((p) => pointInPolygon(c, p)) ?? parts.sort((a, b) => polygonArea(b) - polygonArea(a))[0] ?? own; };
  let lo = 0, hi = 5; while (polygonArea(at(hi)) < area && hi < 160) hi *= 2;
  for (let i = 0; i < 24; i++) { const d = (lo + hi) / 2; if (polygonArea(at(d)) < area) lo = d; else hi = d; }
  return at(hi).outer;
}
/** Land for a pond this close to what is needed is enough (share): an estimate is no finer. */
const NEAR = 0.05;
function smallPonds(input: SuggestionInput): Suggestion[] {
  const { doc, roads, fabric, grading, picks } = input, storage = grading?.stormwater.storage, ponds = doc.planned.filter((b) => b.use === 'stormwater');
  if (!storage || !ponds.length || doc.boundary.length < 3) return [];
  const site = polygon([...doc.boundary]), whole = polygonArea(site);
  return ponds.flatMap((b): Suggestion[] => {
    const item = doc.brief.find((x) => x.id === b.item); if (!item) return [];
    const key = `pond-size:${b.id}`, share = storage.volume / ponds.length, flood = Number(picks?.[key] ?? Math.ceil(share)), est = pondFor({ ...item, flood }, doc.brief, whole), had = polygonArea(polygon([...b.ring]));
    const need = pondFor({ ...item, flood: Math.ceil(share) }, doc.brief, whole)?.area ?? 0;
    if (!est || need <= had * (1 + NEAR)) return [];
    const free = difference([site], [...roads.row, ...doc.planned.filter((x) => x !== b).map((x) => polygon([...x.ring])), ...doc.openSpace.map((o) => polygon([...o.ring]))]), ring = growTo(b.ring, free, est.area), got = polygonArea(polygon([...ring]));
    const enough = got >= est.area * (1 - NEAR), better = got > had * 1.01, more = difference([polygon([...ring])], [polygon([...b.ring])]), name = ponds.length > 1 ? `Pond ${ponds.indexOf(b) + 1}` : 'The pond';
    const patch: Partial<Doc> = { planned: doc.planned.map((x) => (x === b ? { ...heldAfterEdit(x), ring } : x)), brief: doc.brief.map((x) => (x === item ? { ...x, flood, ...(x.count === 1 ? { area: Math.round(got) } : {}) } : x)) };
    return [{
      key, kind: 'pond-size', title: `${name} is too small`, at: [...ring], show: [{ label: 'Pond, larger', ring }],
      problem: `It has ${n0(had)} ${m2}. The storage worked out for the plan needs about ${n0(need)} ${m2}.`,
      evidence: [`${n0(storage.volume)} ${m3} of flood storage for the ${storage.postReturnPeriod}-year storm, released at ${n0(storage.releaseRate)} L/s${ponds.length > 1 ? `, shared equally by ${ponds.length} ponds` : ''}.`, `${est.drainage.toFixed(1)} ha drains to it, with ${n0(est.impervious)}% hard surface.`],
      assumes: ['Modified Rational Method, with the runoff before development taken from the loaded standard.', 'Depths, side slopes and buffers from the Ontario stormwater manual.', ...(item.drainage ? [] : ['The whole site is taken to drain to the ponds.'])],
      change: better ? `Enlarge it to ${n0(got)} ${m2}${enough ? '' : `, all there is between the streets and blocks round it. ${n0(est.area - got)} ${m2} would still be missing`}.` : null, patch: better ? patch : null,
      affects: [...(b.keep ? ['The pond is fixed. This changes the shape you fixed.'] : ['The pond would be fixed at its new size.']), ...(pondStanding(b, item) === 'supported' ? ['The drainage study on record is for the present size.'] : []), ...touched(doc, fabric, more)],
      expect: better ? [`${n0(got - had)} ${m2} comes out of the land beside it.`] : ['Streets and blocks leave no room beside it. A second pond, or another place for this one, are the choices left.'],
      unsure: ['The release rate and the receiving sewer are for the municipality and the conservation authority to confirm.', 'An engineer sizes the pond. This is an estimate of its land.'],
      gauge: { label: 'Pond land missing', value: Math.max(0, need - had), unit: m2 },
      choice: { kind: 'number', label: 'Flood storage', value: flood, min: 0, step: 50, unit: m3 },
    }];
  });
}

// ---- more traffic than the class of the street is meant for ----

function busyStreets(input: SuggestionInput): Suggestion[] {
  const { doc, fabric, picks } = input, rules = loadCombined(defaultPresetIds(doc)), all = roadClasses(defaultPresetIds(doc)).filter((c) => rowWidth(rules, c) !== null);
  return fabric.violations.filter((v) => v.ruleId === LOCAL_VOLUME_RULE).flatMap((v): Suggestion[] => {
    const s = doc.streets.find((x) => x.id === v.geometryRef); if (!s || roadRank(s.roadClass) > 0) return [];
    const key = `street-class:${s.id}`, name = streetLabel(doc.streets, s.id), up = all.filter((c) => roadRank(c) > 0).sort((a, b) => roadRank(a) - roadRank(b) || rowWidth(rules, a)! - rowWidth(rules, b)!), to = up.find((c) => c === picks?.[key]) ?? up[0];
    const was = streetWidth(rules, s) ?? 0, now = to ? s.width ?? rowWidth(rules, to)! : was, row = rowOfStreet(s, Math.max(now, was)), wider = now > was + 1e-6 ? difference(row, rowOfStreet(s, was)) : [];
    return [{
      key, kind: 'street-class', title: `${name} carries more than a local street should`, at: [...s.points], show: row.map((p) => ({ label: to ? className(to) : name, ring: p.outer })),
      problem: `About ${n0(v.provided)} vehicles a day on its busiest stretch, where a local street takes up to ${n0(v.required)}.`,
      evidence: ['Trips from the homes on the plan, each by the shortest way to an access point.', `${v.citation.document}, ${v.citation.clause}`], assumes: ['Trips for each home are Plot\u2019s own starting figure.', 'No traffic from outside the site is counted.'],
      change: to ? `Make it a ${className(to).toLowerCase()} street${now > was ? `, ${n0(now)} m wide instead of ${n0(was)} m` : ', at the width it has'}.` : null,
      patch: to ? { streets: doc.streets.map((x) => (x === s ? heldAfterEdit({ ...x, roadClass: to }) : x)) } : null,
      affects: [s.keep ? `${name} is fixed. Its line stays and its class changes.` : `${name} would be fixed, with its new class.`, ...touched(doc, fabric, wider)],
      expect: to ? [...(wider.length ? [`About ${n0(totalArea(wider))} ${m2} more goes to the street.`] : []), 'The traffic itself does not change.'] : ['The loaded standards have no larger class of street.'],
      unsure: ['The municipality confirms the class. A traffic study would replace this estimate.', 'Another access point could take some of the traffic instead.'],
      gauge: { label: 'Vehicles a day over the class', value: Math.max(0, v.provided - v.required), unit: 'a day' },
      ...(up.length > 1 ? { choice: { kind: 'pick' as const, label: 'Class', value: to!, options: up.map((c) => ({ value: c, label: `${className(c)}, ${n0(rowWidth(rules, c)!)} m` })) } } : {}),
    }];
  });
}

// ---- a fixed block over the corner of a street ----

/** The block keeps the shape the person fixed, so the street goes without its corner until they agree to trim it. */
function blockedCorners({ doc, roads, fabric }: SuggestionInput): Suggestion[] {
  return (roads.blocked ?? []).flatMap((c) => doc.planned.flatMap((b): Suggestion[] => {
    const own = polygon([...b.ring]), land = intersection(c.land, [own]).filter((p) => polygonArea(p) > 1); if (!land.length) return [];
    const left = difference([own], land).filter((p) => polygonArea(p) > 1), one = left.length === 1 && !left[0]!.holes.length ? left[0]!.outer : null, gone = totalArea(land), had = polygonArea(own);
    const names = c.roadIds.map((id) => streetLabel(doc.streets, id)), name = (BLOCK_LABELS[b.use] ?? 'block').toLowerCase(), item = doc.brief.find((x) => x.id === b.item);
    return [{
      key: `street-corner:${b.id}:${[...c.roadIds].sort().join('+')}`, kind: 'street-corner', title: 'A fixed block covers a street corner', at: land.flatMap((p) => p.outer), show: land.map((p) => ({ label: 'Street corner', ring: p.outer })),
      problem: `The fixed ${name} block lies over ${n0(gone)} ${m2} of the corner where ${names[0]} meets ${names[1]}. The street line has a notch there.`,
      evidence: ['The corner is where the two street lines meet, each at its own width.'], assumes: ['Both streets keep their lines and widths.'],
      change: one ? `Trim ${n0(gone)} ${m2} off the block, so the corner is complete.` : null,
      patch: one ? { planned: doc.planned.map((x) => (x === b ? { ...x, ring: one } : x)), ...(item?.count === 1 && item.area ? { brief: doc.brief.map((x) => (x === item ? { ...x, area: Math.round(had - gone) } : x)) } : {}) } : null,
      affects: ['The block is fixed. This changes the shape you fixed.', ...touched(doc, fabric, land)],
      expect: one ? [`The block goes from ${n0(had)} to ${n0(had - gone)} ${m2}.`] : ['Trimming it would leave the block in pieces. Moving a street or the block are the choices left.'],
      unsure: ['The municipality may ask for more land at the corner.'], gauge: { label: 'Street corner missing', value: gone, unit: m2 },
    }];
  }));
}

/** Ponds the storage was checked against and found large enough, said so that silence is not taken for "not checked". */
function pondsEnough({ doc, grading }: SuggestionInput): string[] {
  const storage = grading?.stormwater.storage, ponds = doc.planned.filter((b) => b.use === 'stormwater');
  if (!storage || !ponds.length || doc.boundary.length < 3) return [];
  const whole = polygonArea(polygon([...doc.boundary])), share = Math.ceil(storage.volume / ponds.length);
  return ponds.flatMap((b, i) => {
    const item = doc.brief.find((x) => x.id === b.item), need = item && pondFor({ ...item, flood: share }, doc.brief, whole)?.area, had = polygonArea(polygon([...b.ring]));
    return need && need <= had * (1 + NEAR) ? [`${ponds.length > 1 ? `Pond ${i + 1}` : 'The pond'} has enough land for the storage worked out: ${n0(had)} ${m2}, where about ${n0(need)} ${m2} is needed for ${n0(share)} ${m3}.`] : [];
  });
}

/** Every finding with a change to offer, the ones already answered left out, and what came of those. */
// ---- undecided land beside a fixed block ----

/** A block's use as it reads before the word block. */
const nameOf = (use: keyof typeof BLOCK_LABELS): string => (BLOCK_LABELS[use] ?? 'development').toLowerCase().replace(/^apartments$/, 'apartment');
/** Smaller pieces that no row fits stay in the list of unresolved land alone (m2). */
const WORTH = 500;
function besideBlocks({ doc, roads, fabric, edges, picks }: SuggestionInput): Suggestion[] {
  // A block people live, work or play on that no street meets: that comes before any use for the land round it.
  const shut = new Set(doc.planned.filter((b) => b.keep && !['stormwater', 'future', 'undecided'].includes(b.use) && !!roads.row.length && !meets(polygon([...b.ring]), roads.row)).map((b) => b.id));
  const made = (edges ?? []).flatMap((e): Suggestion[] => {
    const b = doc.planned.find((x) => x.id === e.block), left = fabric.remnants[e.piece]; if (!b || !left || Math.abs(polygonArea(left.polygon) - e.area) > 1) return [];
    const name = nameOf(b.use), c = centroid(e.polygon.outer), t = e.row && doc.lotMix.typologies.find((x) => x.id === e.row!.typology), d1 = (v: number) => v.toFixed(1);
    const base = {
      key: `block-edge:${b.id}:${Math.round(c.x / 10)}:${Math.round(c.y / 10)}`, kind: 'block-edge' as const, at: e.polygon.outer, show: [{ label: 'Undecided land', ring: e.polygon.outer }],
      gauge: { label: 'Undecided land beside the block', value: e.area, unit: m2 },
      evidence: [`The land is up to ${d1(e.across)} m across.`, ...(e.least ? [`Lots in this plan are at least about ${d1(e.least)} m deep.`] : []), ...(e.deep !== null ? [`From the street, through the ${some(e.lots.length, 'lot')} in front, to the block is about ${d1(e.deep)} m.`] : []), `${some(e.tried, 'division')} tried: back to the block's edge and facing each street it meets, for every type of home in the mix.`],
    };
    const enclosed = shut.has(b.id);
    if (e.row && e.hand && t && !enclosed) return [{
      ...base, title: `Lots can reach the ${name} block`, problem: `${n0(e.area)} ${m2} beside the fixed ${name} block has no use. A row cut to the block's edge would use it.`,
      assumes: ['The block and the streets stay where they are.'], change: `Divide this land again as ${some(e.row.now, 'lot')} for ${(t.label ?? t.id).toLowerCase()} homes, about ${d1(e.row.plan.width)} m wide${e.row.turned ? ', turned to face the other street' : ''}. All meet their rules.`,
      patch: { handLots: e.hand }, affects: e.row.was ? [`${some(e.row.was, 'lot')} there now would be divided again.`] : [], expect: [`Homes on this land go from ${e.row.was} to ${e.row.now}.`, ...(e.row.plan.edit.part ? ['The rest of the piece stays undecided.'] : [])], unsure: ['Grading and servicing are checked again after the change.'],
    }];
    const opens = enclosed && meets(e.polygon, roads.row);
    if (enclosed ? !opens : e.area < WORTH) return [];
    const whole = union([polygon([...b.ring]), ...offset([e.polygon], SEAM)]), one = whole.length === 1 && !whole[0]!.holes.length ? difference(whole, difference(offset([e.polygon], SEAM), [e.polygon, polygon([...b.ring])])) : [], ring = one.length === 1 && !one[0]!.holes.length ? one[0]!.outer : null;
    const key = base.key, pick = picks?.[key] === 'join' && ring ? 'join' : 'leave', had = polygonArea(polygon([...b.ring])), item = doc.brief.find((x) => x.id === b.item), wants = e.least !== null && e.least > e.across ? e.least - e.across : null;
    return [{
      ...base, title: enclosed ? `The ${name} block meets no street` : `No row fits beside the ${name} block`, problem: enclosed ? `The fixed ${name} block has no street frontage, so nothing can enter it. ${n0(e.area)} ${m2} of undecided land lies between it and a street.` : `${n0(e.area)} ${m2} beside the fixed ${name} block has no use, and no row of this plan's homes fits it.`, assumes: ['The block, the streets and the lanes stay where they are.'],
      change: pick === 'join' ? `Add this land to the ${name} block.` : enclosed ? 'Leave it undecided. Move the block or the street so that they meet, or add this land to the block.' : `Leave it undecided. ${wants ? `A row as deep as this plan's would need about ${d1(wants)} m more: move the street or lane, or place the block nearer to it.` : 'Another shape for the block, or another place for the street or lane beside it, would free it.'}`,
      patch: pick === 'join' ? { planned: doc.planned.map((x) => (x === b ? { ...x, ring: ring! } : x)), ...(item?.count === 1 && item.area ? { brief: doc.brief.map((x) => (x === item ? { ...x, area: Math.round(had + e.area) } : x)) } : {}) } : null,
      affects: pick === 'join' ? ['The block is fixed. This changes the shape you fixed.'] : [], expect: pick === 'join' ? [`The block goes from ${n0(had)} to ${n0(had + e.area)} ${m2}.`] : ['Nothing changes. The land stays in the list of unresolved land.'],
      unsure: ['A type of home with shallower lots than the mix has now was not tried.'],
      ...(ring ? { choice: { kind: 'pick' as const, label: 'What to do', value: pick, options: [{ value: 'leave', label: 'Leave it undecided' }, { value: 'join', label: `Add it to the ${name} block` }] } } : {}),
    }];
  });
  // Said once the land beside the blocks has been looked at, so an entry is not swapped for another while it is read.
  if (edges) for (const b of doc.planned) if (shut.has(b.id) && !edges.some((e) => e.block === b.id && meets(e.polygon, roads.row))) {
    const name = nameOf(b.use);
    made.push({
      key: `block-street:${b.id}`, kind: 'block-edge', at: [...b.ring], show: [{ label: 'Block with no street', ring: [...b.ring] }], title: `The ${name} block meets no street`, problem: `The fixed ${name} block has no street frontage, so nothing can enter it.`,
      evidence: ['No part of its outline lies on a street line.'], assumes: ['The block and the streets stay where they are.'], change: 'Move the block or a street so that they meet.', patch: null, affects: [], expect: ['Nothing changes until one of them is moved.'], unsure: [],
      gauge: { label: 'Street frontage of the block', value: 0, unit: 'm' },
    });
  }
  const own = made.filter((s, i) => made.findIndex((x) => x.key === s.key) === i), size = (s: Suggestion) => s.gauge.value ?? 0;
  // The largest conflicts are listed here; the others are in the list of unresolved land, where every piece is.
  const least = own.filter((s) => /^No row/.test(s.title)).map(size).sort((a, b) => b - a)[LISTED - 1] ?? 0;
  return own.filter((s) => !/^No row/.test(s.title) || size(s) >= least);
}
/** How many places where no row fits are listed as suggestions. */
const LISTED = 3;
/** Whether land lies along a street. A drawn block may stand a little off the street line, and a touch at a corner lets nothing in: drawing tolerances (m). */
const OFF_LINE = 1.5, ENTRY = 3;
const meets = (p: Polygon, row: readonly Polygon[]): boolean => totalArea(intersection(offset([p], OFF_LINE), [...row])) / OFF_LINE > ENTRY;
/** How far a piece is grown to close the drawing gap between it and the block (m). */
const SEAM = 0.05;

export function suggestionsFor(input: SuggestionInput): { open: Suggestion[]; refused: Suggestion[]; results: { answer: Answer; now: number }[]; enough: string[] } {
  const all = [...smallPonds(input), ...steepStreets(input), ...busyStreets(input), ...blockedCorners(input), ...besideBlocks(input)], by = new Map(input.doc.answers.map((a) => [a.key, a]));
  const no = (s: Suggestion) => { const a = by.get(s.key); return a?.said === 'refused' && s.gauge.value <= a.was.value * (1 + WORSE); };
  return { open: all.filter((s) => !no(s)), refused: all.filter(no), results: input.doc.answers.filter((a) => a.said === 'taken').map((answer) => ({ answer, now: all.find((s) => s.key === answer.key)?.gauge.value ?? 0 })), enough: pondsEnough(input) };
}
