/**
 * Block plan sheet (SPEC 6.9): every block numbered with its use, area and homes, the phases in colour with the streets each
 * one builds, the ways in, and the temporary turning circles where a street waits for a later phase. Lots are not drawn,
 * except those a turning circle holds back.
 */
import { bounds, difference, labelPoint, pointInPolygon, polygonArea, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { distanceToRing } from '../generators/roads/ends.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { BlockPlan, NumberedBlock } from '../principles/blockPlan.ts';
import { textWidth, type Drawing } from './drawing.ts';
import { LabelRoom, streetLabels, textBox } from './labelRoom.ts';
import { finishPlain } from './plainSheet.ts';
import { Sheet, addTable, addTitleBlock, type TitleFields } from './sheet.ts';
import { Legend, boxedBlock, hatchPolygon, longAxisRotation, th } from './sheetKit.ts';
import { STYLE_BLOCK, styledLayers } from './styles.ts';
import { blockPurpose, nameOnSheet } from './subdivisionPlan.ts';

export interface BlockPlanSheetInput {
  site: Polygon; plan: BlockPlan; roads: Pick<RoadResult, 'roads' | 'row'>; lots: readonly { number: number; polygon: Polygon }[];
  /** What each street is called, by its id (planNames.ts). */
  streetNames?: ReadonlyMap<string, string>;
  notes: readonly string[]; colourByUse?: boolean; surveyNotes?: readonly string[]; plain?: boolean; title?: TitleFields;
}
export interface BlockPlanSheetInfo { sheetMm: { w: number; h: number }; scale: number; key: Legend; phaseRows: string[][] }

/** Soft colours that print under black lines: phases in order, then land uses. Drawing choices, not standards. */
const PHASE_FILL = ['#fbe7a1', '#f6c9a0', '#bcd9ec', '#d9c7e8', '#cfe3c0', '#f3c4cb'] as const;
const STREET_FILL = '#e6e3dc';
const USE_FILL: Record<string, string> = {
  residential: '#fbf0b4', park: '#bfe0b4', conservation: '#8fbf8a', stormwater: '#b5d6ee', commercial: '#f2b9b0', mixed_use: '#efc3dd', apartment: '#e6ab8f', school: '#cdd0ee', civic: '#cdd0ee',
  condo_townhouse: '#f7cf9a', stacked_townhouse: '#f7cf9a', back_to_back_townhouse: '#f7cf9a', walkway: '#e9dcc0', lane: '#efece5', leftover: '#d9d9d9', pending: '#eeeeee',
};
/** Scales a block plan is drawn at: the largest that keeps the plan within `fitMm`. */
const SCALES = [500, 1000, 2000, 2500, 5000, 10000] as const, FIT_MM = 760;

const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha`;
const homes = (n: number) => `${n} ${n === 1 ? 'HOME' : 'HOMES'}`;
/** The use of a block in a word or two. */
export const blockUse = (b: Pick<NumberedBlock, 'kind' | 'use'>): string => {
  const t = b.kind === 'lots' ? 'RESIDENTIAL LOTS' : b.use === 'pending' ? 'BEING DIVIDED INTO LOTS' : b.kind === 'leftover' ? 'UNDECIDED LAND' : blockPurpose(b.use);
  return t.charAt(0) + t.slice(1).toLowerCase();
};
/** A group of lots by its first and last, where they are not one run. */
const lotsLine = (b: NumberedBlock): string => (b.name.split(', ').length > 2 ? `${b.lots} lots` : b.name);
const homesLine = (b: NumberedBlock): string | null => (b.homes === null ? 'HOMES NOT SET' : b.homes ? `${homes(b.homes)}${b.range && b.range[0] !== b.range[1] ? ` (${b.range[0]} TO ${b.range[1]})` : ''}` : null);

export function phaseTable(p: BlockPlan): string[][] {
  const row = (name: string, x: { area: number; lots: number; homes: number; undecided: number; streetLength: number }, ways: string) =>
    [name, ha(x.area), String(x.lots), `${x.homes}${x.undecided ? ` + ${x.undecided} ${x.undecided === 1 ? 'block' : 'blocks'} not set` : ''}`, `${Math.round(x.streetLength)} m`, ways];
  const sum = p.phases.reduce((t, x) => ({ area: t.area + x.area, lots: t.lots + x.lots, homes: t.homes + x.homes, undecided: t.undecided + x.undecided, streetLength: t.streetLength + x.streetLength }), { area: 0, lots: 0, homes: 0, undecided: 0, streetLength: 0 });
  const gap = Math.abs(p.unallocated) >= 1;
  return [['Phase', 'Area', 'Lots', 'Homes', 'Streets', 'Accesses open'], ...p.phases.map((x) => row(x.name, x, String(x.open))),
    ...(gap ? [['Not allocated', ha(p.unallocated), '', '', '', '']] : []),
    ...(p.phases.length > 1 || gap ? [row('Total', { ...sum, area: sum.area + (gap ? p.unallocated : 0) }, '')] : [])];
}

/** Every line of a label inside the block, turned the way the block runs. */
function labelIn(b: NumberedBlock, lines: { text: string; h: number }[], hatched: readonly Polygon[]): { at: Pt; text: string; h: number; rotation: number }[] | null {
  const main = [...b.polygon].sort((x, y) => Math.abs(bounds(y.outer).maxX - bounds(y.outer).minX) - Math.abs(bounds(x.outer).maxX - bounds(x.outer).minX)).find((p) => pointInPolygon(b.label, p)) ?? b.polygon[0]!;
  const total = lines.reduce((s, l) => s + l.h * 1.6, 0);
  // The block's own middle first, then a point clear of its edges and of any held lots.
  for (const c of [b.label, labelPoint(hatched.length ? biggest(difference([main], hatched)) ?? main : main)]) for (const rotation of [0, longAxisRotation(main)]) {
    const r = (rotation * Math.PI) / 180, up = { x: -Math.sin(r), y: Math.cos(r) };
    let k = total / 2;
    const out = lines.map((l) => { k -= l.h * 1.6; return { at: { x: c.x + up.x * (k + l.h * 0.3), y: c.y + up.y * (k + l.h * 0.3) }, text: l.text, h: l.h, rotation }; });
    if (out.every((l) => textBox(l.at, l.text, l.h, l.rotation).every((q) => pointInPolygon(q, main) && !hatched.some((p) => pointInPolygon(q, p))))) return out;
  }
  return null;
}

/** The stretches of a ring that do not run along rings already drawn, so that no line is drawn twice. */
function apart(ring: Ring, drawn: readonly Ring[]): Pt[][] {
  const pts = ring.flatMap((a, i) => { const b = ring[(i + 1) % ring.length]!, n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 4)); return Array.from({ length: n }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n })); });
  const out: Pt[][] = [];
  let open: Pt[] | null = null;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!, m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (drawn.some((r) => distanceToRing(m, r) < 0.3)) { open = null; return; }
    if (open) open.push(b); else out.push((open = [a, b]));
  });
  return out;
}

/** Text width in whichever of the two sheet faces is wider: the PDF face or the fixed-width one on screen. */
const widest = (text: string, h: number) => Math.max(textWidth(text, h), (text.length * h * 0.612) / 0.718);

export function buildBlockPlanSheet(input: BlockPlanSheetInput): { drawing: Drawing; info: BlockPlanSheetInfo } {
  const { plan, site } = input, sb = bounds(site.outer), span = Math.max(sb.maxX - sb.minX, sb.maxY - sb.minY);
  const scale = SCALES.find((x) => (span * 1000) / x <= FIT_MM) ?? SCALES[SCALES.length - 1]!, style = STYLE_BLOCK;
  const s = new Sheet(scale, styledLayers(style)), legend = new Legend(), phased = plan.phases.length > 1, byUse = input.colourByUse || !phased;
  const hN = th(s, style, 'number'), hD = th(s, style, 'lotDetail');
  const swatch = (color: string) => ({ kind: 'symbol' as const, layer: 'blocks' as const, draw: (sh: Sheet, c: Pt, size: number) => {
    const w = sh.mm(14), box = [{ x: c.x - w / 2, y: c.y - size / 2 }, { x: c.x + w / 2, y: c.y - size / 2 }, { x: c.x + w / 2, y: c.y + size / 2 }, { x: c.x - w / 2, y: c.y + size / 2 }];
    sh.fill(color, { outer: box, holes: [] }); sh.poly('blocks', box, true);
  } });
  const fillOf = (use: string) => USE_FILL[use] ?? '#e4d7ea';

  // Colour first: the phase or the use, then the streets.
  if (byUse) {
    for (const p of input.roads.row) s.fill(STREET_FILL, p);
    for (const b of plan.blocks) { for (const p of b.polygon) s.fill(fillOf(b.use), p); legend.add({ id: `use:${b.use}`, label: blockUse(b).toUpperCase(), swatch: swatch(fillOf(b.use)) }); }
    legend.add({ id: 'streets', label: 'PROPOSED STREET', swatch: swatch(STREET_FILL) });
  } else for (const x of plan.phases) {
    const c = PHASE_FILL[x.index % PHASE_FILL.length]!;
    for (const p of x.polygon) s.fill(c, p);
    legend.add({ id: `phase:${x.id}`, label: `${x.name.toUpperCase()}: ${ha(x.area)}`, swatch: swatch(c) });
  }
  // Parks, ponds and natural land keep their own colour in every phase.
  if (!byUse) for (const b of plan.blocks) if (b.kind === 'open' || b.kind === 'natural') {
    for (const p of b.polygon) s.fill(fillOf(b.use), p);
    legend.add({ id: `use:${b.use}`, label: blockUse(b).toUpperCase(), swatch: swatch(fillOf(b.use)) });
  }

  s.polygon('siteBoundary', site);
  legend.add({ id: 'boundary', label: 'SITE BOUNDARY', swatch: { kind: 'line', layer: 'siteBoundary' } });
  for (const p of input.roads.row) s.polygon('roadRow', p);
  legend.add({ id: 'row', label: 'STREET LIMIT', swatch: { kind: 'line', layer: 'roadRow' } });
  for (const r of input.roads.roads) s.poly('roadCentre', r.centreline, false);
  for (const b of plan.blocks) {
    const layer = b.kind === 'open' || b.kind === 'natural' ? 'openSpace' : b.kind === 'walkway' || b.kind === 'lane' ? 'walkways' : b.kind === 'leftover' ? 'remnants' : 'blocks';
    for (const p of b.polygon) s.polygon(layer, p);
  }
  if (phased) {
    const drawn: Ring[] = [site.outer, ...site.holes];
    for (const x of plan.phases) {
      const rings = x.polygon.flatMap((p) => [p.outer, ...p.holes]);
      for (const r of rings) for (const l of apart(r, drawn)) s.poly('phases', l, false);
      drawn.push(...rings);
    }
    legend.add({ id: 'phases', label: 'PHASE LIMIT', swatch: { kind: 'line', layer: 'phases' } });
  }

  // Lots held for a turning circle, then the circles.
  const lotAt = new Map(input.lots.map((l) => [l.number, l.polygon])), room = new LabelRoom(s);
  for (const stop of plan.phases.flatMap((x) => x.stops)) {
    for (const n of stop.held) { const p = lotAt.get(n); if (!p) continue; s.polygon('temporary', p); hatchPolygon(s, 'temporary', p, s.mm(1.6), 45); }
    if (stop.held.length) legend.add({ id: 'held', label: 'LOT HELD UNTIL THE STREET CONTINUES', swatch: { kind: 'hatch', layer: 'temporary', angle: 45 } });
    if (stop.radius === null) { s.circle('temporary', stop.at, s.mm(2.5)); legend.add({ id: 'stop', label: 'STREET STOPS: TURNING CIRCLE SIZE NOT FOUND', swatch: { kind: 'symbol', layer: 'temporary', draw: (sh, c, z) => sh.circle('temporary', c, z / 2) } }); continue; }
    s.circle('temporary', stop.at, stop.radius);
    legend.add({ id: 'turn', label: 'TEMPORARY TURNING CIRCLE', swatch: { kind: 'symbol', layer: 'temporary', draw: (sh, c, z) => sh.circle('temporary', c, z / 2) } });
  }

  // Ways in: an arrow outside the site, pointing along the street.
  for (const at of plan.phases.flatMap((x) => x.accesses)) {
    const line = plan.streets.map((x) => x.points).find((l) => [l[0]!, l[l.length - 1]!].some((q) => Math.hypot(q.x - at.x, q.y - at.y) < 4));
    if (!line) continue;
    const first = Math.hypot(line[0]!.x - at.x, line[0]!.y - at.y) < 4, next = first ? line[1]! : line[line.length - 2]!, L = Math.hypot(next.x - at.x, next.y - at.y) || 1, d = { x: (next.x - at.x) / L, y: (next.y - at.y) / L };
    const put = (a: number, b: number): Pt => ({ x: at.x + d.x * s.mm(a) - d.y * s.mm(b), y: at.y + d.y * s.mm(a) + d.x * s.mm(b) });
    const arrow = [put(-1, 0), put(-4, 2), put(-4, 0.8), put(-9, 0.8), put(-9, -0.8), put(-4, -0.8), put(-4, -2)];
    s.fill('#3a3a3a', { outer: arrow, holes: [] });
    s.poly('accesses', arrow, true);
    legend.add({ id: 'access', label: 'SITE ACCESS', swatch: { kind: 'symbol', layer: 'accesses', draw: (sh, c, z) => sh.poly('accesses', [{ x: c.x + z, y: c.y }, { x: c.x - z / 2, y: c.y + z / 2 }, { x: c.x - z / 2, y: c.y - z / 2 }], true) } });
  }

  // Block labels: as many lines as fit inside; a block too small for its number has it in the table only.
  const held = new Set(plan.phases.flatMap((x) => x.stops.flatMap((q) => q.held))), hatched = input.lots.filter((l) => held.has(l.number)).map((l) => l.polygon);
  for (const b of plan.blocks) {
    if (b.pieces) continue;
    const number = { text: (b.lots ? lotsLine(b) : b.name).toUpperCase(), h: hN }, use = { text: blockUse(b).toUpperCase(), h: hD }, area = { text: ha(b.area), h: hD }, count = homesLine(b), more = count ? [{ text: count, h: hD }] : [];
    const tries = [[number, use, area, ...more], [number, area, ...more], [number, area], [number], [{ ...number, h: hD }]];
    const label = tries.reduce<ReturnType<typeof labelIn>>((got, t) => got ?? labelIn(b, t, hatched), null);
    for (const l of label ?? []) { s.text('lotLabels', l.at, l.text, l.h, { rotation: l.rotation, align: 'center' }); room.take(textBox(l.at, l.text, l.h, l.rotation)); }
  }
  // Phase names, as near the middle of each phase as there is room.
  if (phased) for (const x of plan.phases) {
    if (!x.polygon.length) continue;
    const text = `${x.name.toUpperCase()}  ${ha(x.area)}`, main = [...x.polygon].sort((a, b) => size(b) - size(a))[0]!, bb = bounds(main.outer), c = { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 };
    // Inside one block if it can be, so that no street or block line runs through the name; across them only where none has room.
    for (const [whole, h] of [true, false].flatMap((k) => [5, 4, 3].map((v) => [k, s.mm(v)] as const))) {
      const w = widest(text, h) + h, step = h, spots: { at: Pt; far: number }[] = [];
      for (let y = bb.minY + h; y < bb.maxY - h; y += step) for (let px = bb.minX + w / 2; px < bb.maxX - w / 2; px += step * 2) spots.push({ at: { x: px, y }, far: Math.hypot(px - c.x, y - c.y) });
      const spot = spots.sort((a, b) => a.far - b.far).find((q) => {
        const box = boxAt(q.at, w, h);
        return room.free(box) && (whole ? plan.blocks.some((b) => b.phase === x.index && b.polygon.some((p) => box.every((v) => pointInPolygon(v, p)))) : box.every((v) => pointInPolygon(v, main)));
      });
      if (!spot) continue;
      const box = boxAt(spot.at, w, h);
      s.cover('#ffffff', { outer: [...box], holes: [] }); s.poly('phaseLabels', box, true);
      s.text('phaseLabels', spot.at, text, h, { align: 'center' }); room.take(box);
      break;
    }
  }
  const metres = (w: number) => `${Number(w.toFixed(2))} m`, hS = th(s, style, 'street');
  streetLabels(s, room, input.roads.roads, { name: nameOnSheet(input.streetNames, input.roads.roads), height: hS, gap: hS * 0.4, width: { text: metres, height: hD } }).forEach((l, i) => {
    if (!l) return;
    s.text('roadLabels', l.name.at, nameOnSheet(input.streetNames, input.roads.roads)(i), hS, { rotation: l.name.rotation, align: 'center' });
    s.text('roadLabels', l.width.at, metres(input.roads.roads[i]!.width), hD, { rotation: l.width.rotation, align: 'center' });
  });

  const phaseRows = phaseTable(plan), info = (sheetMm: { w: number; h: number }): BlockPlanSheetInfo => ({ sheetMm, scale, key: legend, phaseRows });
  const note = 'CONCEPT FOR DISCUSSION. BLOCK LIMITS, AREAS AND HOMES ARE PRELIMINARY. NOT A SURVEY.';
  if (input.plain) { const r = finishPlain(s, note, input.surveyNotes); return { drawing: r.drawing, info: info(r.sheetMm) }; }

  // Full sheet: the tables, notes and title block in a column on the right.
  const d = s.drawing, colW = 150, gap = s.mm(5), x = d.extents.max.x + s.mm(12), upper = (r: string[][]) => r.map((c) => c.map((t) => t.toUpperCase()));
  let y = d.extents.max.y;
  y -= legend.draw(s, style, { x, y }, colW) + gap;
  y -= addTable(s, { x, y }, [{ width: 40 }, { width: 20, align: 'right' }, { width: 14, align: 'right' }, { width: 34, align: 'right' }, { width: 20, align: 'right' }, { width: 22, align: 'right' }], upper(phaseRows), { headerRows: 1, title: 'PHASES' }) + gap;
  y -= addTable(s, { x, y }, [{ width: 16 }, { width: 28 }, { width: 58 }, { width: 20, align: 'right' }, { width: 28, align: 'right' }],
    [['BLOCK', 'PHASE', 'USE', 'AREA', 'HOMES'], ...plan.blocks.map((b) => [b.name.toUpperCase(), plan.phases.find((q) => q.index === b.phase)?.name.toUpperCase() ?? '', blockUse(b).toUpperCase(), ha(b.area), b.homes === null ? 'NOT SET' : b.homes ? String(b.homes) : ''])], { headerRows: 1, title: 'BLOCKS' }) + gap;
  y -= boxedBlock(s, style, { x, y }, colW, 'NOTES', [note, ...input.notes.map((t) => t.toUpperCase()), ...(input.surveyNotes ?? [])], { layer: 'notes' }) + gap;
  addTitleBlock(s, { x, y }, colW, { ...input.title, drawing: 'BLOCK PLAN' });
  const r = finishPlain(s, note);
  delete r.drawing.plan;
  return { drawing: r.drawing, info: info(r.sheetMm) };
}

const boxAt = (at: Pt, w: number, h: number) => [{ x: at.x - w / 2, y: at.y - h * 0.45 }, { x: at.x + w / 2, y: at.y - h * 0.45 }, { x: at.x + w / 2, y: at.y + h * 1.45 }, { x: at.x - w / 2, y: at.y + h * 1.45 }] as const;
const biggest = (ps: readonly Polygon[]) => [...ps].sort((a, b) => polygonArea(b) - polygonArea(a))[0];
const size = (p: Polygon) => { const b = bounds(p.outer); return (b.maxX - b.minX) * (b.maxY - b.minY); };
