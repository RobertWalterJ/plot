/** Natural hazards and natural heritage in the app: the land they keep clear, map layers read in, and what the plan does to them (SPEC 6.11). Pure. */
import { bounds, intersection, difference, offset, polygon, polygonArea, totalArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { crsToLocal, isGeoreferenced, localToCrs, transformPoint, type ProjectGeoref } from '../geo/crs.ts';
import type { GisSource } from '../io/gisImport.ts';
import type { Position } from '../io/wkb.ts';
import { banksFromGround, hazardKindOf, hazardPlan, HAZARD_LABELS, takesLand, type HazardFeature, type HazardKind, type HazardPlan, type Hazards } from '../principles/naturalHazards.ts';
import { resolve } from '../rules/index.ts';
import type { Doc, ReservedOpenSpace } from './docmodel.ts';
import { withoutHoles } from './drawnBlocks.ts';
import { isKept } from './kept.ts';
import type { Surroundings } from '../geo/surroundings.ts';
import type { Grid } from '../terrain/index.ts';
import { terrainDefault } from '../terrain/index.ts';
import { loadTown, projectTown } from './rulesets.ts';

/** Map features farther from the site than this are left out (m): past the widest study area held. */
const REACH = 150;

export const hazardTown = (doc: Partial<Pick<Doc, 'zoningId' | 'principles'>>) => loadTown(projectTown(doc), 'hazards');
let last: { key: unknown[]; plan: HazardPlan } | null = null;
export function hazardsOf(doc: Pick<Doc, 'boundary' | 'hazards'> & Partial<Pick<Doc, 'zoningId' | 'principles'>>): HazardPlan | null {
  if (!doc.hazards.features.length || doc.boundary.length < 3) return null;
  const town = projectTown(doc), key = [doc.boundary, doc.hazards, town];
  if (!last || key.some((k, i) => k !== last!.key[i])) last = { key, plan: hazardPlan(doc.boundary, doc.hazards.features, hazardTown(doc), doc.hazards.distances) };
  return last.plan;
}

/** Reserved land brought in line with the hazards: their own pieces replaced, less what the person reserved by hand. */
export function withHazardLand(doc: Doc, newId: () => string): ReservedOpenSpace[] {
  const others = doc.openSpace.filter((o) => !o.hazard), plan = hazardsOf(doc);
  if (!plan) return others;
  const held = others.filter((o) => o.source === 'user').map((o) => polygon([...o.ring])), land = held.length ? difference(plan.keep, held) : plan.keep;
  return [...others, ...land.flatMap(withoutHoles).filter((p) => polygonArea(p) > 1).map((p): ReservedOpenSpace => ({ id: newId(), ring: p.outer, use: 'conservation', source: 'user', hazard: true }))];
}

/** The runs of a line inside a box, each with the point on either side of it. */
function runsIn(l: Pt[], box: Polygon): Pt[][] {
  const out: Pt[][] = [], b = bounds(box.outer), inside = (p: Pt) => p.x >= b.minX && p.x <= b.maxX && p.y >= b.minY && p.y <= b.maxY;
  let run: Pt[] = [];
  l.forEach((p, i) => {
    const here = inside(p) || (i > 0 && inside(l[i - 1]!)) || (i + 1 < l.length && inside(l[i + 1]!));
    if (here) run.push(p); else { if (run.length > 1) out.push(run); run = []; }
  });
  return run.length > 1 ? [...out, run] : out;
}

/** Land kept open, by the hazards or the person, for a parking layout to stay off. */
export const hazardLand = (open: readonly ReservedOpenSpace[]): Polygon[] => open.filter(isKept).map((o) => polygon([...o.ring]));

const bare = (name: string) => name.replace(/^.*\//, '').replace(/[_-]+/g, ' ');
/**
 * The features of a map file that lie near the site. A layer whose kind cannot be told from its name is returned by name for the person to
 * say, never guessed.
 */
export function hazardsFromFile(src: GisSource, georef: ProjectGeoref, site: Ring, newId: () => string, kinds: Readonly<Record<string, HazardKind | null>> = {}): { features: HazardFeature[]; unknown: string[]; problem?: string } {
  if (!isGeoreferenced(georef)) return { features: [], unknown: [], problem: 'Place the site on the map first, so the layer lands in the right place.' };
  const b = bounds([...site]), box = polygon([{ x: b.minX - REACH, y: b.minY - REACH }, { x: b.maxX + REACH, y: b.minY - REACH }, { x: b.maxX + REACH, y: b.maxY + REACH }, { x: b.minX - REACH, y: b.maxY + REACH }]);
  const features: HazardFeature[] = [], unknown: string[] = [];
  for (const layer of src.layers) {
    const crs = layer.crs?.id;
    if (!crs) return { features: [], unknown: [], problem: 'The file does not say which coordinate system it uses. Save it again with one.' };
    // Only what crosses the box is converted: a layer can cover a whole watershed.
    const corners = box.outer.map((p) => transformPoint(georef.crs, crs, localToCrs(georef, p))), lo = { x: Math.min(...corners.map((p) => p.x)), y: Math.min(...corners.map((p) => p.y)) }, hi = { x: Math.max(...corners.map((p) => p.x)), y: Math.max(...corners.map((p) => p.y)) };
    const near = (l: readonly Position[]) => { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of l) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } return x0 <= hi.x && x1 >= lo.x && y0 <= hi.y && y1 >= lo.y; };
    const local = (l: readonly Position[]): Pt[] => l.map((p) => crsToLocal(georef, transformPoint(crs, georef.crs, { x: p[0], y: p[1] })));
    for (const f of layer.features) {
      const g = f.geometry, put = (shape: { ring: Pt[] } | { line: Pt[] }) => {
        const kind = layer.name in kinds ? kinds[layer.name]! : hazardKindOf(layer.name, f.properties) ?? (src.layers.length === 1 ? hazardKindOf(src.fileName, f.properties) : null);
        if (kind) features.push({ id: newId(), kind, ...shape, source: bare(src.fileName), by: 'map' });
        else if (!(layer.name in kinds) && !unknown.includes(layer.name)) unknown.push(layer.name);
      };
      const rings = g.type === 'Polygon' ? [g.coordinates[0]!] : g.type === 'MultiPolygon' ? g.coordinates.map((p) => p[0]!) : [], lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
      for (const r of rings) if (near(r)) for (const p of intersection([polygon(local(r.slice(0, -1)))], [box])) if (polygonArea(p) > 1) put({ ring: p.outer });
      for (const l of lines) if (near(l)) for (const line of runsIn(local(l), box)) put({ line });
    }
  }
  return { features, unknown };
}

/** Streams, wetlands and woodland already read with the surroundings, as features. */
export function hazardsAround(s: Surroundings, site: Ring, newId: () => string): HazardFeature[] {
  const b = bounds([...site]), near = (l: readonly Pt[]) => l.some((p) => p.x > b.minX - REACH && p.x < b.maxX + REACH && p.y > b.minY - REACH && p.y < b.maxY + REACH);
  const by = { by: 'map' as const, source: `Map of the surroundings, read ${s.read}` };
  return [
    ...s.streams.filter((x) => near(x.points)).map((x): HazardFeature => ({ id: newId(), kind: 'watercourse', line: [...x.points], ...(x.name ? { name: x.name } : {}), ...by })),
    ...s.areas.flatMap((a): HazardFeature[] => ((a.kind === 'wetland' || a.kind === 'wood') && near(a.ring) ? [{ id: newId(), kind: a.kind === 'wood' ? 'woodland' : 'wetland', ring: [...a.ring], ...by }] : [])),
  ];
}

/** The slope read as steep, rise over run: the municipality's own where it has one, else the top of Plot's slope classes. */
export function steepSlope(doc: Partial<Pick<Doc, 'zoningId' | 'principles'>>): { value: number; town: boolean } {
  const rules = hazardTown(doc), town = rules?.rules.has('hazard.slope.steep');
  return { value: (town ? resolve(rules!, 'hazard.slope.steep').value : terrainDefault('slope.steep')) / 100, town: !!town };
}
/** Banks of the watercourses on the plan, read from the ground levels. The sides of a ditch stay part of the ditch. */
export function groundBanks(doc: Pick<Doc, 'hazards'> & Partial<Pick<Doc, 'zoningId' | 'principles'>>, grid: Grid, newId: () => string): HazardFeature[] {
  const s = steepSlope(doc), lines = (k: HazardKind) => doc.hazards.features.filter((f) => f.kind === k && f.line && !f.off).map((f) => f.line!);
  return (['watercourse', 'drain'] as const).flatMap((k) => banksFromGround(grid, lines(k), s.value).map((p): HazardFeature => ({ id: newId(), kind: k === 'drain' ? 'drain' : 'bank', ring: p.outer, source: `Read from the ground levels, slopes over ${Math.round(s.value * 100)}%`, by: 'ground' })));
}

export interface HazardCheck { id: string; level: 'fine' | 'warn' | 'stop' | 'ask'; text: string; source?: string; url?: string }
export interface HazardLayout { lots: readonly { number: string | number; polygon: Polygon; envelope?: Polygon | null }[]; row: readonly Polygon[]; blocks: readonly { label: string; polygon: Polygon; use: string }[] }
const n = (v: number) => Math.round(v).toLocaleString('en-CA'), some = (l: (string | number)[]) => `${l.slice(0, 6).join(', ')}${l.length > 6 ? ` and ${l.length - 6} more` : ''}`;
/** Land smaller than this is a rounding or a corner shaved (m2). */
const SHAVED = 1;

/** What a layout does to the hazards, and what is still not known about them. */
export function hazardChecks(plan: HazardPlan, h: Hazards, layout: HazardLayout | null, study: { value: number; text: string; url?: string } | null, permit: { text: string; url?: string }): HazardCheck[] {
  const out: HazardCheck[] = [], on = (p: Polygon) => totalArea(intersection([p], plan.keep)) > SHAVED;
  if (layout) {
    const lots = layout.lots.filter((l) => on(l.polygon)), blocks = layout.blocks.filter((b) => b.use !== 'stormwater' && b.use !== 'conservation' && on(b.polygon)), ponds = layout.blocks.filter((b) => b.use === 'stormwater' && on(b.polygon)), street = totalArea(intersection([...layout.row], plan.keep));
    out.push(lots.length || blocks.length ? { id: 'lots', level: 'stop', text: `On land to keep clear: ${[lots.length ? `lots ${some(lots.map((l) => l.number))}` : '', ...blocks.map((b) => b.label)].filter(Boolean).join(', ')}.` } : { id: 'lots', level: 'fine', text: 'No lot or block is on land to keep clear.' });
    if (street > SHAVED) out.push({ id: 'streets', level: 'warn', text: `Streets cross ${n(street)} m\u00b2 of land to keep clear. A crossing is your decision and needs the conservation authority.` });
    if (ponds.length) out.push({ id: 'pond', level: 'warn', text: `${some(ponds.map((b) => b.label))} is partly on land to keep clear. Ask the conservation authority whether a pond may go there.` });
    const inPermit = plan.permit.length ? layout.lots.filter((l) => totalArea(intersection([l.polygon], plan.permit)) > SHAVED).length : 0;
    if (inPermit) out.push({ id: 'permit', level: 'warn', text: `${n(inPermit)} lots are partly in the regulated area. Work there needs a permit.`, source: permit.text, ...(permit.url ? { url: permit.url } : {}) });
    const near = study && plan.study.length ? layout.lots.filter((l) => totalArea(intersection([l.polygon], plan.study)) > SHAVED).length : 0;
    if (study && near) out.push({ id: 'study', level: 'warn', text: `${n(near)} lots are within ${study.value} m of a natural heritage feature. The municipality may ask for an environmental impact study.`, source: study.text, ...(study.url ? { url: study.url } : {}) });
  }
  const live = plan.items.filter((i) => !i.feature.off && takesLand(i.feature.kind)), kinds = (f: (i: (typeof live)[number]) => boolean) => [...new Set(live.filter(f).map((i) => HAZARD_LABELS[i.feature.kind].toLowerCase()))];
  const none = kinds((i) => i.setback.from === 'none' && i.feature.kind !== 'floodplain');
  if (none.length) out.push({ id: 'none', level: 'ask', text: `No setback found for: ${none.join(', ')}. Only the mapped land is kept clear. Ask the municipality and the conservation authority.` });
  if (live.some((i) => i.feature.kind === 'watercourse' && i.setback.from !== 'rule') || (live.some((i) => i.feature.kind === 'watercourse') && !live.some((i) => i.feature.kind === 'bank'))) out.push({ id: 'bank', level: 'ask', text: 'The top of bank is not entered, so distances start at the line of the stream. Draw it, or read it from the ground levels.' });
  if (live.some((i) => i.feature.by === 'ground')) out.push({ id: 'ground', level: 'ask', text: 'The bank read from the ground levels is a first reading. A surveyor and the conservation authority confirm the top of bank on site, and a geotechnical study confirms the slope is stable.' });
  if (live.some((i) => ['watercourse', 'bank', 'wetland', 'wetlandSignificant', 'woodland'].includes(i.feature.kind)) && !h.features.some((f) => f.kind === 'habitat')) out.push({ id: 'habitat', level: 'ask', text: 'No habitat is entered. That is not the same as none: a field study by an ecologist finds it.' });
  return out;
}
/** Land kept clear beyond what each feature covers alone, for the facts (m2). */
export const siteLeft = (p: HazardPlan) => ({ keep: totalArea(p.keep), left: totalArea(p.left), pieces: p.left.filter((q) => offset([q], -5).length).length });
