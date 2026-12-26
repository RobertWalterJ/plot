import DxfParser from 'dxf-parser';
import { expect } from 'vitest';
import { polygon, pt, pointInPolygon, type Polygon, type Pt } from '../../src/geometry/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import type { Drawing, TextEntity } from '../../src/drafting/drawing.ts';
import { readJson } from '../helpers.ts';

export const rules = combineRulesets(
  loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
  loadRuleset(readJson('rulesets/toronto-569-2013/apartment-zones.json')),
  loadRuleset(readJson('rulesets/example/road-classes.json')),
);
export const mix: Typology[] = [
  { id: 'detached', kind: 'detached', zone: 'RD', share: 40 },
  { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 30 },
  { id: 'town', kind: 'townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 }, individualDriveway: true },
];
type Fx = { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[]; snapDistance?: number };
export function load(file: string) {
  const fx = readJson(file) as Fx;
  return {
    site: polygon(fx.site.map(([x, y]) => pt(x!, y!))),
    centrelines: fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) })) as Centreline[],
    snap: fx.snapDistance,
  };
}

export function layout(file: string, centrelines?: Centreline[], maxLotDepth?: number, streetLineCorner?: number) {
  const c = load(file);
  const roads = generateRoads({ site: c.site, centrelines: centrelines ?? c.centrelines, rules, snapDistance: c.snap, ...(streetLineCorner ? { streetLineCorner } : {}) });
  const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right', maxLotDepth });
  return { site: c.site, roads, lots, centrelines: c.centrelines };
}

/** A circular arc through a, b, c in equal chords of at most `spacing` (same idea as the editor's arc tool). */
export function arcThrough(a: Pt, b: Pt, c: Pt, spacing: number): { pts: Pt[]; radius: number } {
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

export function curvedLayout() {
  const c = load('fixtures/curved-site.json');
  const st = c.centrelines.find((l) => l.id === 'C')!;
  const arc = arcThrough(st.points[0]!, st.points[12]!, st.points[st.points.length - 1]!, 2);
  const lines = c.centrelines.map((l) => (l.id === 'C' ? { ...l, points: arc.pts } : l));
  return { ...layout('fixtures/curved-site.json', lines, 40), arc };
}

// ---- parsed DXF ---------------------------------------------------------
export interface PEntity { type: string; layer: string; shape?: boolean; vertices?: { x: number; y: number }[]; text?: string; startPoint?: { x: number; y: number }; rotation?: number }
export interface PDxf { entities: PEntity[]; tables: { layer: { layers: Record<string, { colorIndex?: number; color?: number }> } } }
export const parseDxf = (t: string) => new DxfParser().parseSync(t) as unknown as PDxf;
export const ringArea = (v: { x: number; y: number }[]) => {
  let s = 0;
  for (let i = 0; i < v.length; i++) { const a = v[i]!, b = v[(i + 1) % v.length]!; s += a.x * b.y - b.x * a.y; }
  return Math.abs(s) / 2;
};

export const texts = (d: Drawing, layer?: string): TextEntity[] => d.entities.filter((e): e is TextEntity => e.kind === 'text' && (!layer || e.layer === layer));
export const textSet = (d: Drawing, layer?: string) => new Set(texts(d, layer).map((t) => t.text));
export const hasText = (d: Drawing, re: RegExp | string, layer?: string) => texts(d, layer).some((t) => (typeof re === 'string' ? t.text === re : re.test(t.text)));
export const layerNames = (d: Drawing) => new Set(d.layers.map((l) => l.name));
export const entitiesOn = (d: Drawing, layer: string) => d.entities.filter((e) => e.layer === layer);

/** Lot label areas, read from the DXF, match the area recomputed from the written vertices to 0.01 m2. */
export function checkLotAreas(dxf: string, lots: { number: number; polygon: Polygon }[], labelLayer = 'C-LOTS-IDEN', lotLayer = 'C-LOTS'): void {
  const d = parseDxf(dxf);
  const polys = d.entities.filter((e) => e.type === 'POLYLINE' && e.layer === lotLayer);
  expect(polys).toHaveLength(lots.length);
  expect(polys.every((e) => e.shape === true)).toBe(true);
  const labels = d.entities.filter((e) => e.type === 'TEXT' && e.layer === labelLayer);
  let worst = 0;
  lots.forEach((lot, i) => {
    const area = ringArea(polys[i]!.vertices!);
    const inside = labels.filter((t) => pointInPolygon(pt(t.startPoint!.x, t.startPoint!.y), lot.polygon));
    const num = inside.filter((t) => /^\d+$/.test(t.text!));
    const ar = inside.filter((t) => /m2$/.test(t.text!));
    expect(num.map((t) => t.text), `lot ${lot.number} number`).toEqual([String(lot.number)]);
    expect(ar, `lot ${lot.number} area`).toHaveLength(1);
    worst = Math.max(worst, Math.abs(area - parseFloat(ar[0]!.text!)));
  });
  expect(worst).toBeLessThanOrEqual(0.01);
}

/** PDF with a valid xref table. */
export function checkPdf(bytes: Uint8Array): string {
  const s = Buffer.from(bytes).toString('latin1');
  expect(s.startsWith('%PDF-1.4')).toBe(true);
  const start = Number(/startxref\n(\d+)\n/.exec(s)![1]);
  expect(s.slice(start, start + 4)).toBe('xref');
  const lines = s.slice(start).split('\n');
  const count = Number(lines[1]!.split(' ')[1]);
  for (let i = 1; i < count; i++) {
    const off = Number(lines[2 + i]!.slice(0, 10));
    expect(s.slice(off, off + `${i} 0 obj`.length)).toBe(`${i} 0 obj`);
  }
  return s;
}

/** All text of a layer joined with spaces, for wrapped paragraphs. */
export const allText = (d: Drawing, layer: string): string => texts(d, layer).map((t) => t.text).join(' ');
