import { describe, expect, it } from 'vitest';
import DxfParser from 'dxf-parser';
import { polygon, polygonArea, pt, rect, totalArea, pointInPolygon, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { placeMassing } from '../../src/generators/massing/index.ts';
import { insertMidblockConnections } from '../../src/principles/midblock.ts';
import { clusterOpenSpace } from '../../src/principles/openspace.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { addDimension, addLayer, addPolygon, coordArea, createDrawing, type Drawing } from '../../src/drafting/drawing.ts';
import { DEFAULT_LAYERS, resolveLayers } from '../../src/drafting/layers.ts';
import { detectArcs, formatDms } from '../../src/drafting/curves.ts';
import { landUseSchedule, placeholderStreetName, subdivisionPlan } from '../../src/drafting/subdivisionPlan.ts';
import { buildSitePlan } from '../../src/drafting/sitePlan.ts';
import { dxfText, writeDxf } from '../../src/io/dxfWrite.ts';
import { chooseScale, planPdf, writePdf } from '../../src/io/pdfWrite.ts';
import { drawingToGeoJson } from '../../src/io/geojsonExport.ts';
import { lotTableCsv, scheduleCsv } from '../../src/io/csvExport.ts';
import { readJson, toronto } from '../helpers.ts';

const rules = combineRulesets(
  loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
  loadRuleset(readJson('rulesets/toronto-569-2013/apartment-zones.json')),
  loadRuleset(readJson('rulesets/example/road-classes.json')),
);
const mix: Typology[] = [
  { id: 'detached', kind: 'detached', zone: 'RD', share: 40 },
  { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 30 },
  { id: 'town', kind: 'townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 }, individualDriveway: true },
];
type Fx = { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[]; snapDistance?: number };
function load(file: string) {
  const fx = readJson(file) as Fx;
  return {
    site: polygon(fx.site.map(([x, y]) => pt(x!, y!))),
    centrelines: fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) })) as Centreline[],
    snap: fx.snapDistance,
  };
}

// ---- parsed-DXF helpers -------------------------------------------------
interface PEntity { type: string; layer: string; shape?: boolean; vertices?: { x: number; y: number }[]; text?: string; startPoint?: { x: number; y: number } }
interface PDxf { entities: PEntity[]; tables: { layer: { layers: Record<string, unknown> } } }
const parse = (text: string) => new DxfParser().parseSync(text) as unknown as PDxf;
const ringArea = (v: { x: number; y: number }[]) => {
  let s = 0;
  for (let i = 0; i < v.length; i++) { const a = v[i]!, b = v[(i + 1) % v.length]!; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
};

const REQUIRED_PLAN_LAYERS = [
  'C-PROP-BNDY', 'C-ROAD-ROW', 'C-ROAD-CNTR', 'C-LOTS', 'C-LOTS-IDEN', 'C-LOTS-DIMS', 'C-BLCK', 'C-ANNO-DIMS', 'C-ANNO-TABL', 'C-ANNO-TTLB', 'C-ANNO-NRTH',
];

/** Check one plan's DXF for the Phase 5 acceptance criteria. */
function checkPlanDxf(dxfText: string, lotsIn: { number: number; polygon: Polygon }[], layerNames = REQUIRED_PLAN_LAYERS) {
  const d = parse(dxfText);
  for (const l of layerNames) expect(Object.keys(d.tables.layer.layers), l).toContain(l);
  const lotPolys = d.entities.filter((e) => e.type === 'POLYLINE' && e.layer === 'C-LOTS');
  expect(lotPolys).toHaveLength(lotsIn.length);
  expect(lotPolys.every((e) => e.shape === true)).toBe(true);
  const texts = d.entities.filter((e) => e.type === 'TEXT' && e.layer === 'C-LOTS-IDEN');
  let worst = 0;
  lotsIn.forEach((lot, i) => {
    const e = lotPolys[i]!;
    const area = ringArea(e.vertices!);
    // The label sits inside its own lot: find texts whose insertion point falls in the lot polygon.
    const inside = texts.filter((t) => pointInPolygon(pt(t.startPoint!.x, t.startPoint!.y), lot.polygon));
    const num = inside.filter((t) => /^\d+$/.test(t.text!));
    const ar = inside.filter((t) => /m2$/.test(t.text!));
    expect(num.map((t) => t.text), `lot ${lot.number} number`).toEqual([String(lot.number)]);
    expect(ar, `lot ${lot.number} area label`).toHaveLength(1);
    const labelled = parseFloat(ar[0]!.text!);
    worst = Math.max(worst, Math.abs(area - labelled));
  });
  expect(worst).toBeLessThanOrEqual(0.01);
  return d;
}

// ---- scenarios ----------------------------------------------------------
const tenHa = load('fixtures/subdivision-10ha.json');
const roads10 = generateRoads({ site: tenHa.site, centrelines: tenHa.centrelines, rules });
const lots10 = generateLots({ blocks: roads10.blocks, row: roads10.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });

describe('drawing model', () => {
  it('draws a polygon with holes as separate closed polylines and tracks extents', () => {
    const d = createDrawing(1000);
    addLayer(d, { name: 'X', color: 7, description: 'x' });
    addPolygon(d, 'X', { outer: rect(0, 0, 10, 10).outer, holes: [rect(2, 2, 4, 4).holes.length ? [] : rect(2, 2, 4, 4).outer] });
    expect(d.entities).toHaveLength(2);
    expect(d.extents).toEqual({ min: { x: 0, y: 0 }, max: { x: 10, y: 10 } });
  });

  it('draws a dimension string from plain entities: 3 lines, 2 ticks, 1 text', () => {
    const d = createDrawing(1000);
    addDimension(d, 'X', pt(0, 0), pt(12.3456, 0), 3, { textHeight: 1 });
    expect(d.entities.filter((e) => e.kind === 'line')).toHaveLength(5);
    const t = d.entities.find((e) => e.kind === 'text');
    expect(t && t.kind === 'text' && t.text).toBe('12.35');
  });

  it('computes polygon area stably at projected-coordinate sizes', () => {
    const p = polygon([pt(630000.123, 4830000.456), pt(630010.123, 4830000.456), pt(630010.123, 4830020.456), pt(630000.123, 4830020.456)]);
    expect(coordArea(p)).toBeCloseTo(200, 8);
  });
});

describe('layer standard', () => {
  it('names the layers loosely after NCS and lets callers override', () => {
    expect(Object.values(DEFAULT_LAYERS).map((l) => l.name)).toEqual(expect.arrayContaining([
      'C-PROP-BNDY', 'C-ROAD-ROW', 'C-ROAD-CNTR', 'C-LOTS', 'C-LOTS-IDEN', 'C-LOTS-DIMS', 'C-BLCK', 'C-RMNT', 'C-WALK', 'C-OPEN',
      'C-BLDG-ENVL', 'C-PKNG-STRP', 'C-PKNG-ACCS', 'C-PKNG-ISLD', 'L-PLNT', 'C-ANNO-DIMS', 'C-ANNO-TABL', 'C-ANNO-TTLB', 'C-ANNO-NRTH',
    ]));
    expect(DEFAULT_LAYERS.roadCentre.linetype).toBe('CENTER');
    const m = resolveLayers({ lots: { name: 'my-lots' } });
    expect(m.lots.name).toBe('MY-LOTS');
    expect(m.lots.color).toBe(DEFAULT_LAYERS.lots.color);
  });
});

describe('curve detection', () => {
  const arc = (r: number, deltaDeg: number, n: number, from = 0): Pt[] => {
    const out: Pt[] = [];
    for (let i = 0; i <= n; i++) {
      const a = ((from + (deltaDeg * i) / n) * Math.PI) / 180;
      out.push(pt(1000 + r * Math.cos(a), 2000 + r * Math.sin(a)));
    }
    return out;
  };

  it('recovers radius, arc length, chord, bearing and delta of a synthetic arc', () => {
    const r = 80, delta = 60, n = 30;
    const [c] = detectArcs(arc(r, delta, n));
    expect(c).toBeDefined();
    expect(c!.radius).toBeCloseTo(r, 6);
    expect(c!.delta).toBeCloseTo(delta, 6);
    expect(c!.arcLength).toBeCloseTo((r * delta * Math.PI) / 180, 6);
    expect(c!.chordLength).toBeCloseTo(2 * r * Math.sin((delta * Math.PI) / 360), 6);
    expect(c!.direction).toBe('left');
    expect(c!.centre.x).toBeCloseTo(1000, 6);
    expect(c!.centre.y).toBeCloseTo(2000, 6);
    // Chord from (r, 0) to (r cos 60, r sin 60) runs west-north-west: azimuth 330 degrees from grid north, clockwise.
    expect(c!.chordBearing).toBeCloseTo(330, 6);
  });

  it('finds an arc between two straights, and clockwise arcs turn right', () => {
    const a = arc(60, -50, 25, 90); // clockwise from the top of the circle
    const line: Pt[] = [pt(a[0]!.x - 40, a[0]!.y), pt(a[0]!.x - 20, a[0]!.y)];
    const pts = [...line, ...a, pt(a[a.length - 1]!.x + 5, a[a.length - 1]!.y - 30)];
    const found = detectArcs(pts);
    expect(found).toHaveLength(1);
    expect(found[0]!.direction).toBe('right');
    expect(found[0]!.radius).toBeCloseTo(60, 4);
  });

  it('does not call straights or single corners curves', () => {
    expect(detectArcs([pt(0, 0), pt(10, 0), pt(20, 0), pt(30, 0)])).toEqual([]);
    expect(detectArcs([pt(0, 0), pt(10, 0), pt(10, 10), pt(20, 10)])).toEqual([]);
    expect(detectArcs([pt(0, 0), pt(10, 0)])).toEqual([]);
  });

  it('formats degrees, minutes and seconds', () => {
    expect(formatDms(150.5)).toBe('150\u00b030\'00"');
    expect(formatDms(0.9999999)).toBe('1\u00b000\'00"');
  });
});

describe('Phase 5 acceptance: 10 ha draft plan of subdivision', () => {
  const plan = subdivisionPlan({ site: tenHa.site, roads: roads10, lots: lots10, scale: 1000, title: { project: 'TEST PROJECT' } });
  const text = writeDxf(plan.drawing);

  it('writes R12 ASCII DXF: AC1009, no LWPOLYLINE, ASCII only, closed POLYLINEs', () => {
    expect(text).toContain('AC1009');
    expect(text).not.toContain('LWPOLYLINE');
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(text)).toBe(true);
    expect(text.trimEnd().endsWith('EOF')).toBe(true);
    for (const lt of ['CONTINUOUS', 'DASHED', 'CENTER']) expect(text).toContain(`\n${lt}\n`);
  });

  it('puts every required layer in the LAYER table, every lot closed on C-LOTS, with areas matching labels to 0.01 m2', () => {
    const d = checkPlanDxf(text, lots10.lots);
    expect(d.entities.some((e) => e.type === 'POLYLINE' && e.layer === 'C-ROAD-CNTR')).toBe(true);
    // Every entity's layer is in the table.
    const names = new Set(Object.keys(d.tables.layer.layers));
    expect(d.entities.every((e) => names.has(e.layer))).toBe(true);
  });

  it('totals the land use schedule to the site area, with no unallocated land', () => {
    const s = plan.schedule;
    expect(s.siteArea).toBeCloseTo(polygonArea(tenHa.site), 6);
    expect(Math.abs(s.total.area - s.siteArea)).toBeLessThan(0.01);
    expect(s.rows.some((r) => r.key === 'unallocated')).toBe(false);
    expect(s.total.percent).toBeCloseTo(100, 8);
    expect(s.rows.filter((r) => r.key.startsWith('lots:')).reduce((a, r) => a + (r.units ?? 0), 0)).toBe(lots10.metrics.units);
    expect(s.total.count).toBe(lots10.lots.length + lots10.remnants.length + roads10.remnants.length);
    // The same totals appear as text on the drawing.
    const d = parse(text);
    const tbl = d.entities.filter((e) => e.type === 'TEXT' && e.layer === 'C-ANNO-TABL').map((e) => e.text);
    expect(tbl).toContain('LAND USE SCHEDULE');
    expect(tbl).toContain(s.total.area.toFixed(2));
    expect(tbl).toContain(placeholderStreetName(0) === 'STREET A' ? 'TOTAL' : '');
  });

  it('draws street names and width labels, title block fields, north arrow and certificate placeholders', () => {
    const d = parse(text);
    const all = d.entities.filter((e) => e.type === 'TEXT').map((e) => e.text!);
    expect(all).toContain('STREET A');
    expect(all.some((t) => /^18 m ROW$/.test(t))).toBe(true);
    expect(all).toContain('TEST PROJECT');
    expect(all).toContain('DRAFT PLAN OF SUBDIVISION');
    expect(all).toContain('1:1000');
    expect(all).toContain('N');
    expect(all.some((t) => t.startsWith('OWNER'))).toBe(true);
    expect(all.some((t) => t.startsWith('SURVEYOR'))).toBe(true);
  });

  it('scales text with the plot scale', () => {
    const big = subdivisionPlan({ site: tenHa.site, roads: roads10, lots: lots10, scale: 2000 });
    const h = (dr: Drawing) => { const t = dr.entities.find((e) => e.kind === 'text' && e.layer === 'C-LOTS-IDEN'); return t && t.kind === 'text' ? t.height : 0; };
    expect(h(big.drawing) / h(plan.drawing)).toBeCloseTo(2, 9);
  });

  it('writes a PDF with a valid cross-reference table', () => {
    const r = planPdf(plan.drawing, { sheet: 'A1' });
    const s = Buffer.from(r.bytes).toString('latin1');
    expect(s.startsWith('%PDF-1.4')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    const start = Number(/startxref\n(\d+)\n/.exec(s)![1]);
    expect(s.slice(start, start + 4)).toBe('xref');
    const lines = s.slice(start).split('\n');
    const count = Number(lines[1]!.split(' ')[1]);
    expect(lines[2]).toBe('0000000000 65535 f ');
    for (let i = 1; i < count; i++) {
      const off = Number(lines[2 + i]!.slice(0, 10));
      expect(s.slice(off, off + `${i} 0 obj`.length), `object ${i}`).toBe(`${i} 0 obj`);
    }
    expect(r.fits).toBe(true);
    expect(r.scale).toBeGreaterThanOrEqual(200);
    // Stream length is exact.
    const m = /\/Length (\d+) >>\nstream\n/.exec(s)!;
    const body = s.indexOf('stream\n', m.index) + 7;
    expect(s.slice(body + Number(m[1])).startsWith('endstream')).toBe(true);
  });

  it('exports GeoJSON with one polygon feature per lot, each carrying its layer, and CSV with headers', () => {
    const g = drawingToGeoJson(plan.drawing, { crsName: 'EPSG:26917' });
    expect(g.features.filter((f) => f.geometry.type === 'Polygon' && f.properties.layer === 'C-LOTS')).toHaveLength(lots10.lots.length);
    expect(g.features.every((f) => typeof f.properties.layer === 'string')).toBe(true);
    expect(g.features.some((f) => f.geometry.type === 'Point' && f.properties.label === 'STREET A')).toBe(true);
    const lotsCsv = lotTableCsv(lots10.lots).trim().split('\r\n');
    expect(lotsCsv[0]).toBe('lot,street_block,typology,kind,zone,units,frontage_m,street_line_m,depth_m,area_m2,corner,status');
    expect(lotsCsv).toHaveLength(lots10.lots.length + 1);
    const sched = scheduleCsv(plan.schedule).trim().split('\r\n');
    expect(sched[0]).toBe('description,lots_or_blocks,units,blocks_with_units_not_set,area_m2,percent_of_site');
    expect(sched[sched.length - 1]).toMatch(/^Total,/);
  });
});

describe('plan with walkways, open space and massing', () => {
  const mid = insertMidblockConnections({ blocks: roads10.blocks, maxBlockLength: 150, walkwayWidth: 6 });
  const open = clusterOpenSpace({ blocks: mid.blocks, siteArea: polygonArea(tenHa.site), targetShare: 0.05 });
  const lots = generateLots({ blocks: open.blocks, row: roads10.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });
  const apt = loadRuleset(readJson('rulesets/toronto-569-2013/apartment-zones.json'));
  const massing = placeMassing({ lot: rect(0, 0, 60, 50), row: [rect(-20, -20, 80, 0)], rules: apt, design: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 } });
  const plan = subdivisionPlan({ site: tenHa.site, roads: roads10, lots, blocks: open.blocks, walkways: mid.walkways, openSpace: open.openSpace, massings: [massing] });

  it('still totals to the site area and draws the extra layers', () => {
    expect(mid.walkways.length).toBeGreaterThan(0);
    expect(open.openSpace.length).toBeGreaterThan(0);
    const s = plan.schedule;
    expect(Math.abs(s.total.area - s.siteArea)).toBeLessThan(0.01);
    expect(s.rows.some((r) => r.key === 'unallocated')).toBe(false);
    expect(s.rows.map((r) => r.key)).toEqual(expect.arrayContaining(['streets', 'open', 'walkways']));
    const names = new Set(plan.drawing.layers.map((l) => l.name));
    for (const n of ['C-WALK', 'C-OPEN', 'C-BLDG-ENVL']) expect(names.has(n), n).toBe(true);
    const d = checkPlanDxf(writeDxf(plan.drawing), lots.lots, [...REQUIRED_PLAN_LAYERS, 'C-WALK', 'C-OPEN', 'C-BLDG-ENVL']);
    expect(d.entities.some((e) => e.layer === 'C-OPEN')).toBe(true);
  });

  it('reports an unallocated row rather than hiding a gap', () => {
    const s = landUseSchedule({ site: tenHa.site, roads: roads10, lots: { ...lots10, lots: lots10.lots.slice(1) } });
    expect(s.rows.some((r) => r.key === 'unallocated' && r.area > 0)).toBe(true);
    expect(Math.abs(s.total.area - s.siteArea)).toBeLessThan(0.01);
  });
});

/** A circular arc through a, b, c cut into equal chords of at most `spacing` (test helper, same idea as the editor's arc tool). */
function arcThrough(a: Pt, b: Pt, c: Pt, spacing: number): { pts: Pt[]; radius: number } {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  const a2 = a.x * a.x + a.y * a.y, b2 = b.x * b.x + b.y * b.y, c2 = c.x * c.x + c.y * c.y;
  const cx = (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d;
  const cy = (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d;
  const r = Math.hypot(a.x - cx, a.y - cy);
  const TAU = Math.PI * 2;
  const mod = (x: number) => ((x % TAU) + TAU) % TAU;
  const a0 = Math.atan2(a.y - cy, a.x - cx);
  const toC = mod(Math.atan2(c.y - cy, c.x - cx) - a0), toB = mod(Math.atan2(b.y - cy, b.x - cx) - a0);
  const sweep = toB <= toC ? toC : toC - TAU;
  const n = Math.ceil(Math.abs(sweep) / (2 * Math.asin(spacing / (2 * r))));
  const pts = [a];
  for (let i = 1; i < n; i++) pts.push(pt(cx + r * Math.cos(a0 + (sweep * i) / n), cy + r * Math.sin(a0 + (sweep * i) / n)));
  pts.push(c);
  return { pts, radius: r };
}

describe('curved site', () => {
  const c = load('fixtures/curved-site.json');
  const st = c.centrelines.find((l) => l.id === 'C')!;
  // The fixture's street is a freehand curve with uneven pieces, so it has no arc to report.
  const freehand = generateRoads({ site: c.site, centrelines: c.centrelines, rules, snapDistance: c.snap });
  // Re-cut it the way the editor's arc tool does: a true arc through the same three points in 2 m pieces.
  const arc = arcThrough(st.points[0]!, st.points[12]!, st.points[st.points.length - 1]!, 2);

  const arcLines = c.centrelines.map((l) => (l.id === 'C' ? { ...l, points: arc.pts } : l));
  const roads = generateRoads({ site: c.site, centrelines: arcLines, rules, snapDistance: c.snap });
  const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 40 });
  const plan = subdivisionPlan({ site: c.site, roads, lots });

  // About 39 s with two test workers: lots are generated in the test, and the leftover steps are slow until the
  // redesign's Steps 1 to 4 replace them (docs/proposals/decision.md).
  it('reports no curve for a freehand polyline with uneven pieces', () => {
    expect(subdivisionPlan({ site: c.site, roads: freehand, lots: generateLots({ blocks: freehand.blocks, row: freehand.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth: 40 }) }).curves).toEqual([]);
  }, 90_000);

  it('reports curve data for the arc street and draws the curve table', () => {
    expect(plan.curves.length).toBeGreaterThan(0);
    const main = plan.curves.reduce((m, k) => (k.arcLength > m.arcLength ? k : m));
    expect(main.radius).toBeCloseTo(arc.radius, 3);
    const total = arc.pts.slice(1).reduce((a, q, i) => a + Math.hypot(q.x - arc.pts[i]!.x, q.y - arc.pts[i]!.y), 0);
    expect(main.arcLength).toBeGreaterThan(total - 6);
    expect(main.arcLength).toBeLessThan(total + 1);
    for (const k of plan.curves) {
      expect(k.arcLength).toBeCloseTo((k.radius * k.delta * Math.PI) / 180, 6);
      expect(k.chordLength).toBeLessThanOrEqual(k.arcLength + 1e-9);
      expect(k.chordLength).toBeCloseTo(2 * k.radius * Math.sin((k.delta * Math.PI) / 360), 3);
    }
    const t = parse(writeDxf(plan.drawing)).entities.filter((e) => e.type === 'TEXT').map((e) => e.text);
    expect(t).toContain('CURVE DATA');
    expect(t).toContain('C1');
    expect(t).toContain(plan.curves[0]!.radius.toFixed(2));
  });

  it('keeps closed lots, matching labels and a schedule that totals the site on curved streets', () => {
    checkPlanDxf(writeDxf(plan.drawing), lots.lots);
    expect(Math.abs(plan.schedule.total.area - plan.schedule.siteArea)).toBeLessThan(0.01);
  });
});

describe('site plan (parking)', () => {
  const f = readJson('fixtures/parking-site-1ha.geojson') as { geometry: { coordinates: number[][][] } };
  const boundary = polygon(f.geometry.coordinates[0]!.slice(0, -1).map(([x, y]) => pt(x!, y!)));
  const ontario = loadRuleset(readJson('rulesets/ontario-191-11/accessible-parking.json'));
  const res = generateParking({
    boundary, rules: combineRulesets(toronto(), ontario), mode: 'as-of-right',
    params: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6, use: 'other', parkingZone: 'none', maxOptions: 1 },
  });
  const layout = res.options[0]!;
  const dr = buildSitePlan({ boundary, layout });
  const text = writeDxf(dr);

  it('draws stalls, accessible stalls with aisles and symbols, islands, landscape and dimensions', () => {
    const d = parse(text);
    const names = Object.keys(d.tables.layer.layers);
    for (const n of ['C-PROP-BNDY', 'C-PKNG-STRP', 'C-PKNG-ACCS', 'C-PKNG-ISLD', 'L-PLNT', 'C-ANNO-DIMS', 'C-ANNO-TABL', 'C-ANNO-TTLB', 'C-ANNO-NRTH']) expect(names, n).toContain(n);
    const on = (layer: string, type: string) => d.entities.filter((e) => e.layer === layer && e.type === type);
    expect(on('C-PKNG-STRP', 'POLYLINE')).toHaveLength(layout.metrics.standard);
    const acc = layout.metrics.accessibleA + layout.metrics.accessibleB;
    expect(on('C-PKNG-ACCS', 'POLYLINE').length).toBe(acc + layout.accessAisles.length);
    expect(on('C-PKNG-ACCS', 'CIRCLE')).toHaveLength(acc);
    expect(on('C-PKNG-ISLD', 'POLYLINE')).toHaveLength(layout.islands.length);
    expect(on('C-ANNO-DIMS', 'LINE').length).toBeGreaterThan(0);
    const t = d.entities.filter((e) => e.type === 'TEXT').map((e) => e.text);
    expect(t).toContain('SITE STATISTICS');
    expect(t).toContain('SITE PLAN');
    expect(t).toContain(String(layout.metrics.stalls));
  });

  it('exports a PDF at an automatically chosen standard scale', () => {
    const r = planPdf(dr, { sheet: 'A2' });
    expect([200, 250, 500, 750, 1000, 1250, 2000, 2500, 5000]).toContain(r.scale);
    expect(r.fits).toBe(true);
    expect(Buffer.from(r.bytes).toString('latin1').startsWith('%PDF-1.4')).toBe(true);
  });
});

describe('DXF writer', () => {
  it('keeps UTM-sized coordinates exact enough to recompute 0.01 m2 areas', () => {
    const d = createDrawing(1000);
    addLayer(d, { name: 'C-LOTS', color: 3, description: 'lots' });
    const p = polygon([pt(630000.123456, 4830000.654321), pt(630011.987654, 4830001.111111), pt(630013.5, 4830033.333333), pt(629999.25, 4830031.0)]);
    addPolygon(d, 'C-LOTS', p);
    const e = parse(writeDxf(d)).entities[0]!;
    expect(Math.abs(ringArea(e.vertices!) - coordArea(p))).toBeLessThan(1e-4);
  });

  it('writes alignment points for centred text, a CENTER linetype and ASCII-safe strings', () => {
    const d = createDrawing(1000);
    addLayer(d, { name: 'a b', color: 1, linetype: 'CENTER', description: 'x' });
    d.entities.push({ kind: 'text', layer: 'a b', at: pt(1, 2), height: 2, text: 'Caf\u00e9 90\u00b0 100% m\u00b2', rotation: 30, align: 'center' });
    const t = writeDxf(d);
    expect(t).toContain('A_B');
    expect(t).toContain('\n72\n1\n');
    expect(dxfText('90\u00b0')).toBe('90%%d');
    expect(dxfText('m\u00b2')).toBe('m2');
    expect(dxfText('50%')).toBe('50%%%');
    expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(t)).toBe(true);
    const p = parse(t);
    expect(p.entities[0]!.layer).toBe('A_B');
  });
});

describe('PDF scale choice', () => {
  const ext = (w: number, h: number) => ({ min: pt(0, 0), max: pt(w, h) });

  it('picks the largest standard scale at which the extents fit inside the margins', () => {
    // A1 landscape is 841 x 594 mm; the margin is 10 mm each side, so 821 x 574 mm usable.
    // 600 m x 400 m: 1:500 needs 1200 x 800 mm (no); 1:750 needs 800 x 533 (fits).
    expect(chooseScale(ext(600, 400), 'A1', 'landscape')).toEqual({ scale: 750, fits: true });
    // 100 m x 100 m on A4 landscape (277 x 190 usable): 1:500 needs 200 x 200 (no), 1:750 needs 133 x 133 (fits).
    expect(chooseScale(ext(100, 100), 'A4', 'landscape')).toEqual({ scale: 750, fits: true });
    // The same on A1 fits at the largest scale.
    expect(chooseScale(ext(100, 100), 'A1', 'landscape').scale).toBe(200);
    // Portrait swaps the sheet: 400 m wide by 600 m tall on A1 portrait.
    expect(chooseScale(ext(400, 600), 'A1', 'portrait')).toEqual({ scale: 750, fits: true });
    // Too big for any standard scale: report it and use the smallest scale.
    expect(chooseScale(ext(5000, 5000), 'A4', 'landscape')).toEqual({ scale: 5000, fits: false });
  });

  it('honours an explicit scale and reports whether it fits', () => {
    const d = createDrawing(1000);
    addLayer(d, { name: 'L', color: 7, description: '' });
    addPolygon(d, 'L', rect(0, 0, 600, 400));
    const r = planPdf(d, { sheet: 'A3', scale: 500 });
    expect(r.scale).toBe(500);
    expect(r.fits).toBe(false);
    expect(writePdf(d, { sheet: 'A1', orientation: 'landscape' }).length).toBeGreaterThan(200);
  });

  it('escapes parentheses and backslashes in PDF text', () => {
    const d = createDrawing(1000);
    addLayer(d, { name: 'L', color: 7, description: '' });
    d.entities.push({ kind: 'text', layer: 'L', at: pt(1, 1), height: 2, text: 'a(b)c\\d \u00b0', rotation: 0, align: 'right' });
    d.extents = { min: pt(0, 0), max: pt(10, 10) };
    const s = Buffer.from(writePdf(d, { sheet: 'A4' })).toString('latin1');
    expect(s).toContain('(a\\(b\\)c\\\\d \u00b0) Tj');
  });
});

describe('plot area check', () => {
  it('lot areas from labels agree with the generator areas', () => {
    expect(Math.abs(totalArea(lots10.lots.map((l) => l.polygon)) - lots10.metrics.lotArea)).toBeLessThan(1e-3);
    for (const l of lots10.lots) expect(Math.abs(coordArea(l.polygon) - l.area)).toBeLessThan(1e-6);
  });
});
