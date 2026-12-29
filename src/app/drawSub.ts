import { toFix } from './lotEdits.ts';
import type { TurnResult } from '../principles/vehicleCheck.ts';
import { drawGreenRoute, ROUTE } from './drawCentres.ts';
import type { BlockServices } from '../principles/siteServices.ts';
import type { BlockWaste } from '../principles/wasteChecks.ts';
import type { BlockLandscape } from '../principles/blockLandscape.ts';
import type { StreetPlan } from '../principles/streetPlan.ts';
import type { ParkPlanting } from '../principles/parkPlanting.ts';
import { plantParams, type Berm, type Plant } from '../principles/plantGroups.ts';
import { crossingBars, type Crossing } from '../principles/blockWalks.ts';
import { difference, pt, union, type Pt, centroid, labelPoint, offset, polygonArea, type Polygon, pointInPolygon } from '../geometry/index.ts';
import type { AmenityBuilding } from '../principles/amenity.ts';
import { PENDING } from '../generators/lots/index.ts';
import type { LandUse } from '../generators/lots/index.ts';
import { BLOCK_LABELS } from './brief.ts';
import { housesOf } from '../principles/houses.ts';
import type { ApartmentPlan } from '../principles/apartmentBlock.ts';
import { entranceMark, type Entrance } from '../drafting/entrances.ts';
import { boxArea, heightOf, onGround, type Box } from '../principles/apartmentForm.ts';
import { stairDoor, stairSymbol, coreRow, doorOn, type StairEnd } from '../principles/buildingCore.ts';
import type { PickupPlan } from '../principles/pickup.ts';
import type { Garage } from '../principles/undergroundParking.ts';
import { rampMarks } from '../principles/garageRamp.ts';
import type { ProgramKind } from '../core/zones.ts';
import { drawLayout, fillAlpha, fillPolys, hatchPattern, labelBox, mixHex, monoFont, ringPath, worldToScreen } from './draw.ts';
import { DEFAULTS } from './defaults.ts';
import type { Street } from './docmodel.ts';
import type { LotColour, View } from './store.ts';
import type { BlockGradientOut, BlockParking, PlacedBrief, PlacedLot, PlacedMassing } from './subdivide.ts';
import { colours, resolvedTheme, type Colours } from './theme.ts';

/** Fill for a block by its program. */
export function programFill(C: Colours, program: ProgramKind | undefined): string {
  switch (program) {
    case 'surface_parking': return C.parking;
    case 'open_space': return C.open;
    case 'swm_facility': return C.swm;
    case 'manual': return C.walkway;
    default: return C.block;
  }
}

/** What each use of land is called on the plan and in the legend. */
export const LAND_LABELS: Record<LandUse, string> = { ...BLOCK_LABELS, walkway: 'Walkway', landscape: 'Landscape', conservation: 'Natural area' };

/**
 * Fill for a block of land that is not lots: open space, walkway, a block of the brief, or leftover land. Colours follow
 * land use plans: homes yellow to brown by density, shops rose, schools blue, parks green, natural land dark green.
 */
export function landFill(C: Colours, use: LandUse | undefined): string {
  switch (use) {
    case 'park': case 'landscape': return C.open;
    case 'conservation': return C.natural;
    case 'walkway': return C.walkway;
    case 'commercial': return C.commercial;
    case 'mixed_use': return mixHex(C.commercial, C.apartment, 0.5);
    case 'apartment': return C.apartment;
    case 'condo_townhouse': return C.town;
    case 'back_to_back_townhouse': return mixHex(C.town, C.apartment, 0.3);
    case 'stacked_townhouse': return mixHex(C.town, C.apartment, 0.6);
    case 'school': return C.access;
    case 'civic': return mixHex(C.access, C.open, 0.4);
    case 'stormwater': return C.swm;
    case 'future': case 'undecided': return C.block;
    default: return C.remnant;
  }
}

/** Pavement of streets, between the tone of a right-of-way and that of a driveway. */
export const pavementFill = (C: Colours) => mixHex(C.road, C.parking, 0.4);
/** Tactile strips at curb ramps contrast with the sidewalk in every theme. */
const TACTILE = '#e0a21b';
/** A walking and cycling path beside a street, told apart from the sidewalk by the green of the route it carries. */
export const pathFill = (C: Colours) => mixHex(ROUTE, C.walkway, 0.5);

/** What a row in a block of several kinds is: ordinary, stacked or back-to-back. */
export const rowUse = (r: { form?: string; backToBack?: boolean }): LandUse => (r.backToBack ? 'back_to_back_townhouse' : r.form === 'stackedTownhouse' ? 'stacked_townhouse' : 'condo_townhouse');

/** A tier of an apartment block: darker (toward the ink) the higher it goes. */
export const tierFill = (C: Colours, k: number) => mixHex(C.apartment, C.ink, Math.min(0.6, 0.12 * k));

export interface SubScene {
  w: number;
  h: number;
  blocks: { id: string; polygon: Polygon; program?: ProgramKind; name: string }[];
  lots: PlacedLot[];
  remnants: { polygon: Polygon; use?: LandUse; reason?: string }[];
  /** Blocks placed for the brief: labelled, with the buildings of a mixed use block. */
  placed?: (PlacedBrief & { /** Lines to label it with, the fullest first: the first that fits is used. */ names?: string[][] })[];
  parkPlanting?: ParkPlanting[];
  /** The green route, drawn under the labels. */
  greenRoute?: readonly { points: readonly { x: number; y: number }[]; kind: string; street?: string }[];
  /** Paved paths in parks. */
  parkPaving?: Polygon[];
  parking: BlockParking[];
  row: Polygon[];
  /** Pavement, sidewalks and boulevards, from `houseScale` up. */
  streetPlan?: StreetPlan;
  streets: Street[];
  /** The streets as generated (corners rounded), by street id; drawn in place of the sketch where present. */
  smooth?: Map<string, { x: number; y: number }[]>;
  /** Turning circles, drawn at the curb radius. */
  bulbs?: { centre: { x: number; y: number }; curbRadius: number; temporary?: boolean }[];
  /** Work spaces of the live-work units in main street rows. */
  liveWork?: readonly { lot: string; polygon: Polygon }[];
  typologyIndex: Map<string, number>;
  colourBy: LotColour;
  selectedLot?: string;
  selectedRemnant?: number;
  /** The lots are out of date: draw them dimmed. */
  stale?: boolean;
  /** A photo or map lies under the plan: land with no use yet lets it show. */
  overMap?: boolean;
  /** Where the centres' stars stand, which labels keep clear of. */
  marks?: readonly { x: number; y: number }[];
  /** Lots of blocks the running layout has finished (SPEC Phase 14): drawn at full strength over the dimmed old lots. */
  progress?: { polygon: Polygon; typology: string }[];
  selectedZone?: string;
  selectedStreet?: string;
  violatedLots: boolean;
  walkways: { id: string; centreline: { x: number; y: number }[]; polygon: Polygon[] }[];
  /** Rear lanes, drawn as street. */
  lanes: { centreline: { x: number; y: number }[]; polygon: Polygon[] }[];
  openSpace: Polygon[];
  massings: PlacedMassing[];
  gradient: BlockGradientOut[] | null;
  station: { x: number; y: number } | null;
  selectedMassing?: number;
  selectedStall?: string;
  /** Isolate mode: everything else dims and only these are drawn at full strength. */
  isolate?: { lots: PlacedLot[]; polys: Polygon[]; massings: PlacedMassing[] } | null;
  /** Lots passing in blocks that run in flex mode. */
  flexLots?: Set<string>;
  /** Lots to mark with the selection outline (a ledger row's places). */
  highlight?: Set<string>;
  showNumbers?: boolean;
  showEnvelopes?: boolean;
  /** A house, garage and driveway on every lot, from `houseScale` up. */
  showHouses?: boolean;
  /** Street centrelines for every street (the selected street always shows its own). */
  showCentrelines?: boolean;
  /** Block labels on every block (a hovered or selected block always shows its own). */
  showBlockLabels?: boolean;
  hoverBlock?: string;
  /** The floor drawn in one apartment block, where the person chose one. */
  floorShown?: { id: string; level: string } | null;
  /** One drive of the turning check, and the spaces snow takes. */
  turnShown?: { result: TurnResult | null; snow: Polygon[] } | null;
}

/** Front doors: a solid triangle outside the face, pointing in, as on a site plan. */
/** The bars of marked crossings, once they are large enough to read. */
function drawCrossings(g: CanvasRenderingContext2D, crossings: readonly Crossing[], v: View, fill: string) {
  if (v.scale >= DEFAULTS.doorScale) fillPolys(g, crossings.flatMap(crossingBars), v, fill);
}

const PLANTS = plantParams();
/** The radius a tree is drawn at (m). */
const crown = (t: Plant) => (PLANTS[`${t.kind}.width`] / 2) * DEFAULTS.crownShare;

/** Trees, beds and berms. Shade trees are open circles, evergreens pointed stars, small flowering trees rose circles, shrubs dots, ground cover the tint of the bed. */
function drawGreenery(g: CanvasRenderingContext2D, land: { trees: readonly Plant[]; beds: readonly Polygon[]; shrubs: readonly Pt[]; berms: readonly Berm[] }, v: View, C: Colours) {
  const near = v.scale >= DEFAULTS.doorScale, circle = (c: { x: number; y: number }, r: number) => { g.moveTo(c.x + r, c.y); g.arc(c.x, c.y, r, 0, 2 * Math.PI); };
  g.save();
  const full = g.globalAlpha;
  fillPolys(g, land.beds, v, mixHex(C.open, C.natural, 0.35));
  g.strokeStyle = mixHex(C.natural, C.ink, 0.2);
  g.lineWidth = 0.6;
  g.setLineDash([5, 3]);
  for (const q of land.berms.flatMap((b) => b.contours)) { g.beginPath(); ringPath(g, q.outer, v); g.stroke(); }
  g.setLineDash([]);
  if (near) { g.fillStyle = mixHex(C.natural, C.ink, 0.15); g.beginPath(); for (const s of land.shrubs) circle(worldToScreen(s, v), 0.4 * v.scale); g.fill(); }
  const tint = { large: C.natural, medium: C.natural, small: mixHex(C.commercial, C.bg, 0.25), evergreen: mixHex(C.natural, C.ink, 0.45) };
  for (const t of land.trees) {
    const c = worldToScreen(t, v), r = crown(t) * v.scale;
    g.beginPath();
    if (t.kind === 'evergreen' && r > 2) for (let i = 0; i < 20; i++) { const a = (i * Math.PI) / 10, k = i % 2 ? r * 0.62 : r; g[i ? 'lineTo' : 'moveTo'](c.x + k * Math.cos(a), c.y + k * Math.sin(a)); }
    else circle(c, r);
    g.closePath();
    g.fillStyle = g.strokeStyle = tint[t.kind];
    g.globalAlpha = full * (t.kind === 'evergreen' || t.kind === 'small' ? 0.7 : 0.4);
    g.fill();
    g.globalAlpha = full;
    if (near) { g.lineWidth = 0.8; g.stroke(); g.beginPath(); circle(c, Math.max(0.8, 0.2 * v.scale)); g.fill(); }
  }
  g.restore();
}

/** The planting and paved places of a block, over its open land and under its doors: shared space, snow, hedges, patio, bicycle racks, then the greenery. */
function drawPlanting(g: CanvasRenderingContext2D, land: BlockLandscape | undefined, v: View, C: Colours) {
  if (!land) return;
  fillPolys(g, land.amenity, v, landFill(C, 'park'));
  if (land.patio) fillPolys(g, [land.patio], v, mixHex(C.walkway, C.commercial, 0.3));
  fillPolys(g, land.hedges, v, C.natural);
  if (v.scale >= DEFAULTS.doorScale) {
    fillPolys(g, land.racks, v, C.ink);
    g.lineWidth = 0.7;
    g.strokeStyle = C.access;
    g.setLineDash([4, 3]);
    for (const q of land.snow) { g.beginPath(); ringPath(g, q.outer, v); g.stroke(); }
    g.setLineDash([]);
  }
  drawGreenery(g, land, v, C);
  if (v.scale >= DEFAULTS.doorScale) { fillPolys(g, land.planters, v, C.natural); fillPolys(g, land.seatWalls, v, C.ink); }
}

/** Bins, set-out spots and the way the collection truck goes: its path as a dashed line in the ground it covers. */
function drawWaste(g: CanvasRenderingContext2D, w: BlockWaste, v: View, C: Colours) {
  g.save();
  fillPolys(g, w.swept, v, `${mixHex(C.access, C.parking, 0.35)}55`);
  g.lineWidth = 1;
  g.strokeStyle = C.access;
  g.setLineDash([6, 4]);
  g.beginPath();
  w.route.forEach((p, i) => { const q = worldToScreen(p, v); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); });
  g.stroke();
  g.setLineDash([]);
  const bin = mixHex(C.ink, C.bg, 0.35);
  fillPolys(g, w.room.enclosures.map((e) => e.pad), v, mixHex(C.walkway, C.ink, 0.12));
  fillPolys(g, w.room.enclosures.flatMap((e) => e.bins), v, bin);
  fillPolys(g, w.room.homes.flatMap((h) => (h.setout ? [h.setout] : [])), v, bin);
  g.lineWidth = 0.8;
  g.strokeStyle = C.ink;
  fillPolys(g, w.room.enclosures.flatMap((e) => (e.stage ? [e.stage] : [])), v, mixHex(C.walkway, C.bg, 0.45));
  for (const e of w.room.enclosures) for (const p of [...(e.stage ? [e.stage] : []), e.pad, ...e.bins]) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
  g.lineWidth = 0.5;
  for (const h of w.room.homes) if (h.storage) { g.beginPath(); ringPath(g, h.storage.outer, v); g.stroke(); }
  g.restore();
}

/** The name of a small space, along its long side; `below` sets it just outside. Left out where it would be too small to read or would not fit. */
function drawName(g: CanvasRenderingContext2D, p: Polygon, text: string, v: View, C: Colours, below = false) {
  const o = p.outer.map((q) => worldToScreen(q, v)), sides = o.map((a, i) => { const b = o[(i + 1) % o.length]!; return { l: Math.hypot(b.x - a.x, b.y - a.y), h: Math.atan2(b.y - a.y, b.x - a.x) }; }), long = sides.reduce((a, b) => (b.l > a.l ? b : a)), short = Math.min(...sides.map((x) => x.l)), size = Math.min(12, short * 0.55, long.l / (text.length * 0.8));
  if (size < 6.5) return;
  const at = worldToScreen(centroid(p.outer), v);
  let h = long.h; if (h > Math.PI / 2) h -= Math.PI; if (h <= -Math.PI / 2) h += Math.PI;
  g.save();
  g.translate(at.x, at.y); g.rotate(h);
  g.font = `600 ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = C.ink;
  g.fillText(text, 0, below ? short / 2 + size * 0.75 : 0);
  g.restore();
}

/** A vehicle's drive: the ground its body covers, the track of each wheel, the reversing parts in red, the vehicle from above where it starts, stops and ends, and a ring at the tightest place. */
function drawTurn(g: CanvasRenderingContext2D, t: { result: TurnResult | null; snow: Polygon[] }, v: View, C: Colours) {
  g.save();
  fillPolys(g, t.snow, v, mixHex(C.pond, C.bg, 0.6));
  const r = t.result;
  if (r) {
    fillPolys(g, r.body, v, `${C.pond}38`);
    const line = (pts: readonly Pt[], shut = false) => { g.beginPath(); pts.forEach((p, i) => { const q = worldToScreen(p, v); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (shut) g.closePath(); g.stroke(); };
    g.lineWidth = 1;
    g.strokeStyle = C.pond;
    for (const p of r.body) for (const ring of [p.outer, ...p.holes]) line(ring, true);
    // Tire tracks: the rear wheels cut inside the front ones on a turn.
    g.strokeStyle = C.ink;
    g.setLineDash([5, 3]);
    for (const t of r.tracks.front) line(t);
    g.setLineDash([]);
    g.lineWidth = 1.3;
    for (const t of r.tracks.rear) line(t);
    g.strokeStyle = C.red;
    g.lineWidth = 2;
    for (const b of r.back) line(b);
    // The vehicle from above where it starts, stops and ends.
    for (const { view } of r.stands) {
      g.lineWidth = 1.5;
      g.strokeStyle = C.ink;
      fillPolys(g, view.outline.map((outer) => ({ outer, holes: [] })), v, C.bg);
      fillPolys(g, view.tires.map((outer) => ({ outer, holes: [] })), v, C.ink);
      for (const o of view.outline) line(o, true);
      g.lineWidth = 1;
      for (const l of view.lines) line(l);
    }
    g.font = monoFont(10);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    // Names stand clear of the vehicle, and of a name already there.
    // The panels cover the plan at both sides of a wide window.
    const put: Pt[] = [], wide = g.canvas.clientWidth > 900, edge = g.canvas.clientWidth - 270, start = wide ? 375 : 0;
    for (const { name, view } of r.stands) {
      const box = view.outline.flat().map((p) => worldToScreen(p, v)), at = worldToScreen(view.at, v), text = name === 'Stop' ? `Stop: ${r.vehicle}` : name;
      const w = g.measureText(text).width, q = { x: at.x > start ? Math.max(start + w / 2, Math.min(at.x, edge - w / 2)) : at.x };
      let y = Math.min(...box.map((p) => p.y)) - 12;
      while (put.some((o) => Math.abs(o.y - y) < 15 && Math.abs(o.x - q.x) < 120)) y -= 18;
      put.push({ x: q.x, y });
      g.fillStyle = C.bg;
      g.fillRect(q.x - w / 2 - 4, y - 8, w + 8, 16);
      g.fillStyle = C.ink;
      g.fillText(text, q.x, y);
    }
    if (r.spot && r.level !== 'fine') { g.strokeStyle = C.red; g.lineWidth = 2.5; const q = worldToScreen(r.spot, v); g.beginPath(); g.arc(q.x, q.y, 11, 0, 2 * Math.PI); g.stroke(); }
  }
  g.restore();
}

/** The fire route by its two edges, and a transformer as its symbol (T in a square) with the space kept clear round it. */
function drawServices(g: CanvasRenderingContext2D, x: BlockServices, v: View, C: Colours) {
  g.save();
  g.lineWidth = 1.2;
  g.strokeStyle = C.cut; // orange: red is kept for faults
  for (const p of x.fireRoute) { g.beginPath(); ringPath(g, p.outer, v); for (const h of p.holes) ringPath(g, h, v); g.stroke(); }
  if (x.transformer) {
    const { pad, clear } = x.transformer, at = worldToScreen(centroid(pad.outer), v), size = Math.abs(v.scale) * 1.1;
    g.lineWidth = 0.7;
    g.strokeStyle = C.ink;
    g.setLineDash([3, 2]);
    g.beginPath(); ringPath(g, clear.outer, v); g.stroke();
    g.setLineDash([]);
    fillPolys(g, [pad], v, C.bg);
    g.lineWidth = 1;
    g.beginPath(); ringPath(g, pad.outer, v); g.stroke();
    if (size >= 6) { g.fillStyle = C.ink; g.font = `600 ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('T', at.x, at.y); }
  }
  g.restore();
}

/** The inside of the lowest floor of homes: its corridor, the division between homes, exit stairs with their treads, and lifts as a crossed box. */
/** Short names of service rooms, drawn where the room is wide enough. */
const ROOM_NAMES: Record<string, string> = { garbage: 'Garbage', bulk: 'Bulky waste', shopGarbage: 'Shop waste', moving: 'Moving room', vault: 'Transformer', fireControl: 'Fire control', bikes: 'Bicycles', mechanical: 'Mechanical', water: 'Water entry', amenity: 'Amenity', penthouse: 'Mechanical' };

/** The middle of the widest part of a shape, for its name. */
const inside1 = (p: Polygon): Pt => { for (let d = 8; d > 0.5; d /= 1.5) { const q = offset([p], -d); if (q.length) return centroid([...q].sort((a, b) => polygonArea(b) - polygonArea(a))[0]!.outer); } return centroid(p.outer); };
/** A shared amenity building, its name and its door. */
function drawHall(g: CanvasRenderingContext2D, h: AmenityBuilding, v: View, C: Colours) {
  fillPolys(g, [h.polygon], v, mixHex(landFill(C, 'park'), C.bg, 0.55)); g.lineWidth = 0.9; g.strokeStyle = C.outline; g.beginPath(); ringPath(g, h.polygon.outer, v); g.stroke();
  if (v.scale < DEFAULTS.doorScale) return;
  drawDoors(g, [{ at: h.door.at, out: h.door.out, kind: 'principal' }, { at: h.garden.at, out: h.garden.out, kind: 'secondary' }], v, C.ink);
  const c = worldToScreen(centroid(h.polygon.outer), v); g.save(); g.font = monoFont(9); g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Amenity', c.x, c.y); g.restore();
}

/** The inside of one floor of each building: its homes, corridor, stairs and lifts, or the service rooms at the ground or on the roof. */
function drawFloors(g: CanvasRenderingContext2D, x: ApartmentPlan, v: View, C: Colours, level?: string) {
  g.save();
  const on = (b: Box) => onGround(x.frame, b), fr = x.frame, put = (p: Pt) => worldToScreen({ x: fr.a.x + fr.u.x * p.x + fr.n.x * p.y, y: fr.a.y + fr.u.y * p.x + fr.n.y * p.y }, v);
  const path = (ps: readonly Pt[]) => { g.beginPath(); ps.forEach((p, i) => { const q = put(p); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); g.stroke(); };
  const outline = (b: Box) => { g.beginPath(); ringPath(g, on(b).outer, v); g.stroke(); };
  const doorways: [Pt, Pt][] = [];
  const stair = (b: Box, kind: 'stair' | 'scissor', door: StairEnd) => {
    fillPolys(g, [on(b)], v, C.bg);
    const s = stairSymbol(b, kind, door, heightOf(2, false) - heightOf(1, false));
    const px = s.flight * v.scale;
    // Each door swings into the stair, the way people leave.
    if (px >= DEFAULTS.stairArrow) for (const [hinge, tip, jamb] of s.doors) {
      const h = put(hinge), t = put(tip), j = put(jamb), a = Math.atan2(t.y - h.y, t.x - h.x), b = Math.atan2(j.y - h.y, j.x - h.x);
      doorways.push([hinge, jamb]);
      g.lineWidth = 1; path([hinge, tip]); g.lineWidth = 0.5; g.beginPath(); g.arc(h.x, h.y, Math.hypot(t.x - h.x, t.y - h.y), a, b, Math.sin(b - a) < 0); g.stroke();
    }
    g.lineWidth = 0.4; for (const t of s.treads) path(t);
    g.lineWidth = s.wall ? 2 : 0.8; path(s.middle);
    if (px >= DEFAULTS.stairArrow) for (const line of s.travel) {
      const ps = line.map(put), a = ps[0]!, z = ps.at(-1)!, y = ps.at(-2)!, long = Math.hypot(z.x - y.x, z.y - y.y) || 1, dx = (z.x - y.x) / long, dy = (z.y - y.y) / long, tip = Math.min(px * 0.4, 11);
      g.lineWidth = 1; g.beginPath(); ps.slice(0, -1).forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.lineTo(z.x - dx * tip, z.y - dy * tip); g.stroke();
      g.fillStyle = C.ink; g.beginPath(); g.moveTo(z.x, z.y); g.lineTo(z.x - (dx - dy * 0.35) * tip, z.y - (dy + dx * 0.35) * tip); g.lineTo(z.x - (dx + dy * 0.35) * tip, z.y - (dy - dx * 0.35) * tip); g.closePath(); g.fill();
      if (px < DEFAULTS.stairLetter) continue;
      const q = ps[1]!, far = Math.hypot(q.x - a.x, q.y - a.y) || 1;
      g.font = monoFont(Math.min(px * 0.42, 12)); g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('UP', a.x - ((q.x - a.x) / far) * px * 0.36, a.y - ((q.y - a.y) / far) * px * 0.36);
    }
    g.lineWidth = 1; outline(b);
    for (const d of doorways.splice(0)) { g.strokeStyle = C.bg; g.lineWidth = 2.5; path(d); g.strokeStyle = C.ink; }
  };
  for (const i of new Set(x.floors.map((f) => f.building))) {
    const own = x.floors.filter((o) => o.building === i), high = level === 'roof', low = level === 'ground', f = (high ? own.at(-1) : own.find((o) => String(o.from) === level) ?? own[0])!, gp = x.grounds[i], halls = low && gp ? gp.halls : f.corridors;
    const named = (name: string, b: Box) => {
      if (v.scale < DEFAULTS.stairScale) return;
      const c = put(pt((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2)), wide = (b.x1 - b.x0) * v.scale;
      g.font = monoFont(9);
      // One line, or a word on each where the room is narrow.
      const fits = (rows: string[]) => rows.every((r) => g.measureText(r).width + 4 <= wide) && rows.length * 11 <= (b.y1 - b.y0) * v.scale, rows = [[name], name.split(' ')].find(fits);
      if (!rows) return;
      g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; rows.forEach((r, k) => g.fillText(r, c.x, c.y + (k - (rows.length - 1) / 2) * 11));
    };
    if (low || high) {
      const tiers = x.tiers.filter((t) => t.building === i), floor = tiers.filter((t) => (low ? t.from === 1 : t.to === Math.max(...tiers.map((o) => o.to)))).map((t) => t.polygon);
      g.lineWidth = 1; g.strokeStyle = C.ink;
      fillPolys(g, floor, v, mixHex(landFill(C, 'apartment'), C.bg, 0.55));
      for (const p of floor) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
      const s = x.service.building === i ? x.service : null, grey = mixHex(C.ink, C.bg, 0.8), pale = mixHex(C.ink, C.bg, 0.88);
      if (low && gp) {
        const shop = mixHex(C.commercial, C.bg, 0.35), big = [...gp.sales].sort((a, b) => boxArea(b) - boxArea(a))[0];
        for (const p of union(gp.sales.map(on))) { fillPolys(g, [p], v, shop); g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
        if (big) named('Shops', big);
        for (const p of union(gp.storage.map((b) => on({ x0: b.x0 - 0.01, x1: b.x1 + 0.01, y0: b.y0 - 0.01, y1: b.y1 + 0.01 })))) { fillPolys(g, [p], v, pale); g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
        for (const b of gp.homes) outline(b);
        for (const b of gp.amenity) { fillPolys(g, [on(b)], v, mixHex(landFill(C, 'apartment'), C.bg, 0.8)); outline(b); named('Amenity', b); }
        if (gp.lobby) { fillPolys(g, [on(gp.lobby)], v, C.bg); outline(gp.lobby); named('Lobby', gp.lobby); }
        for (const r of gp.placed) { fillPolys(g, [on(r.box)], v, grey); outline(r.box); named(ROOM_NAMES[r.id] ?? r.id, r.box); }
      }
      if (high) for (const r of s?.rooms ?? []) if (r.box && r.floor === 'roof') { fillPolys(g, [on(r.box)], v, grey); outline(r.box); named(ROOM_NAMES[r.id] ?? r.label, r.box); }
    }
    g.lineWidth = 0.6; g.strokeStyle = C.ink;
    if (!low && !high) for (const h of f.homes) for (const p of h.more ? union([on(h), ...h.more.map(on)]) : [on(h)]) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
    // The shared amenity room of this floor, and the terrace it opens on.
    if (!low && !high && f.amenity?.length) {
      for (const t of x.amenity?.terraces ?? []) if (t.building === i && t.level === f.from) {
        fillPolys(g, [t.polygon], v, landFill(C, 'park')); g.setLineDash([4, 3]); g.beginPath(); ringPath(g, t.polygon.outer, v); g.stroke(); g.setLineDash([]);
        if (v.scale >= DEFAULTS.stairScale) { const c = worldToScreen(inside1(t.polygon), v); g.font = monoFont(9); g.fillStyle = C.ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('Terrace', c.x, c.y); }
      }
      const room = union(f.amenity.map((b) => on({ x0: b.x0 - 0.01, x1: b.x1 + 0.01, y0: b.y0 - 0.01, y1: b.y1 + 0.01 })));
      fillPolys(g, room, v, mixHex(landFill(C, 'park'), C.bg, 0.55)); g.lineWidth = 0.9;
      for (const p of room) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
      named('Amenity', [...f.amenity].sort((a, b) => boxArea(b) - boxArea(a))[0]!);
      if (v.scale >= DEFAULTS.doorScale) drawDoors(g, x.amenity!.doors, v, C.ink);
    }
    if (!high) fillPolys(g, union(halls.map(on)), v, C.bg);
    if (low && gp?.lobby) { const l = gp.lobby; g.strokeStyle = C.bg; g.lineWidth = 2.5; path([pt(l.x0 + 0.1, l.y1), pt(l.x1 - 0.1, l.y1)]); g.strokeStyle = C.ink; }
    if (!high) fillPolys(g, [...(low ? [] : f.middle), ...f.cores].map(on), v, mixHex(C.ink, C.bg, 0.88));
    if (!f.rooms.length) for (const c of f.cores) { fillPolys(g, [on(c)], v, mixHex(C.ink, C.bg, 0.72)); outline(c); }
    if (!high) for (const s of f.stairs) stair(s, 'stair', s.door);
    // At the ground each stair at the outside wall has a passage beside it to its own door outside, and the service corridor has another.
    const passages: [Pt, Pt, Pt][] = [];
    if (low && gp) {
      for (const b of gp.exits) {
        fillPolys(g, [on(b)], v, C.bg); g.lineWidth = 0.8; outline(b);
        const wall = f.stairs.some((s) => Math.abs(s.x0 - b.x1) < 0.01) ? b.x1 : b.x0, open = stairDoor();
        g.strokeStyle = C.bg; g.lineWidth = 2.5; path([pt(wall, b.y0 + open.nib), pt(wall, b.y0 + open.nib + open.door)]); g.strokeStyle = C.ink;
        // A door from the corridor as well, so people on the ground floor leave the same way. It swings towards the outside, hung on the wall away from the stair.
        const inward = wall === b.x1 ? 1 : -1, far = (wall === b.x1 ? b.x0 : b.x1) + inward * open.nib;
        passages.push([pt(far, b.y0), pt(far, b.y0 + open.door), pt(far + inward * open.door, b.y0)]);
      }
      if (gp.way) { const b = gp.way; fillPolys(g, [on(b)], v, C.bg); g.lineWidth = 0.8; outline(b); g.strokeStyle = C.bg; g.lineWidth = 2.5; path([pt(b.x0 + 0.1, b.y0), pt(b.x1 - 0.1, b.y0)]); g.strokeStyle = C.ink; }
    }
    for (const r of f.rooms) {
      if (high && r.kind !== 'lift') continue;
      const b = r.box;
      if (r.kind === 'stair' || r.kind === 'scissor') { stair(b, r.kind, r.door ?? 'x0'); continue; }
      g.lineWidth = 0.8;
      fillPolys(g, [on(b)], v, r.kind === 'lift' ? C.bg : mixHex(C.ink, C.bg, 0.8));
      outline(b);
      if (r.kind === 'lift') { g.lineWidth = 0.6; path([pt(b.x0, b.y0), pt(b.x1, b.y1)]); path([pt(b.x1, b.y0), pt(b.x0, b.y1)]); }
    }
    // Doors onto the corridor, where a door is large enough to see: homes, shops from behind, rooms and lifts.
    const wide = coreRow('door').value;
    if (high || wide * v.scale < DEFAULTS.roomDoor) continue;
    const doorway = (d: [Pt, Pt, Pt] | null, leaf = true) => {
      if (!d) return;
      const [hinge, tip, jamb] = d, h = put(hinge), t = put(tip), j = put(jamb), a = Math.atan2(t.y - h.y, t.x - h.x), b = Math.atan2(j.y - h.y, j.x - h.x);
      g.strokeStyle = C.bg; g.lineWidth = 2.5; path([hinge, jamb]); g.strokeStyle = C.ink;
      if (!leaf) { g.lineWidth = 0.5; path([hinge, jamb]); return; }
      g.lineWidth = 0.8; path([hinge, tip]); g.lineWidth = 0.4; g.beginPath(); g.arc(h.x, h.y, Math.hypot(t.x - h.x, t.y - h.y), a, b, Math.sin(b - a) < 0); g.stroke();
    };
    for (const r of f.rooms) if (r.kind !== 'stair' && r.kind !== 'scissor') doorway(doorOn([r.box], halls), r.kind !== 'lift');
    if (low && gp) {
      for (const b of [...gp.homes, ...gp.amenity, ...gp.placed.filter((r) => r.id !== 'vault').map((r) => r.box)]) doorway(doorOn([b], halls));
      for (const d of passages) doorway(d);
      for (const p of gp.backs) doorway([pt(p.x - wide / 2, p.y), pt(p.x - wide / 2, p.y - wide), pt(p.x + wide / 2, p.y)]);
    } else for (const h of f.homes) doorway(doorOn([h, ...(h.more ?? [])], halls));
  }
  g.restore();
}

/** Pickup and drop-off: where vehicles stop, the hatched level aisle, and the curb ramp to the walk. */
function drawPickup(g: CanvasRenderingContext2D, x: PickupPlan, v: View, C: Colours) {
  g.save();
  fillPolys(g, [x.layby, ...x.spaces], v, mixHex(C.parking, C.access, 0.3));
  fillPolys(g, [x.aisle], v, mixHex(C.walkway, C.access, 0.35));
  fillPolys(g, [x.ramp, x.cut], v, C.access);
  g.lineWidth = 0.9; g.strokeStyle = C.ink;
  for (const p of [x.layby, x.aisle, x.ramp, x.cut, ...x.spaces]) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
  // The arrow points the way it is driven, at the head of the stop.
  const head = worldToScreen(x.to, v), tail = worldToScreen(x.from, v), long = Math.hypot(head.x - tail.x, head.y - tail.y) || 1, dx = (head.x - tail.x) / long, dy = (head.y - tail.y) / long, size0 = Math.abs(v.scale) * 1.1;
  g.beginPath(); g.moveTo(head.x, head.y); g.lineTo(head.x - (dx - dy * 0.6) * size0, head.y - (dy + dx * 0.6) * size0); g.lineTo(head.x - (dx + dy * 0.6) * size0, head.y - (dy - dx * 0.6) * size0); g.closePath(); g.fillStyle = C.ink; g.fill();
  g.beginPath(); ringPath(g, x.aisle.outer, v); g.clip();
  const o = x.aisle.outer.map((p) => worldToScreen(p, v)), lo = Math.min(...o.map((p) => p.x)), hi = Math.max(...o.map((p) => p.x)), top = Math.min(...o.map((p) => p.y)), low = Math.max(...o.map((p) => p.y));
  g.lineWidth = 0.7;
  for (let a = lo - (low - top); a < hi; a += 6) { g.beginPath(); g.moveTo(a, low); g.lineTo(a + low - top, top); g.stroke(); }
  g.restore();
  const size = Math.abs(v.scale) * 1.6;
  if (size >= 7) { g.save(); g.fillStyle = C.ink; g.font = `600 ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const c of [x.at, ...x.spaces.map((p) => centroid(p.outer))]) { const p = worldToScreen(c, v); g.fillText('P/U', p.x, p.y); } g.restore(); }
}

/** The ramp to an underground garage with an arrow the way down, its covered part and the garage below dashed. */
function drawGarage(g: CanvasRenderingContext2D, x: Garage, v: View, C: Colours) {
  g.save();
  g.strokeStyle = C.ink;
  g.lineWidth = 0.8;
  g.setLineDash([6, 4]);
  for (const p of x.outline) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
  for (const r of [x.ramp, ...(x.more ?? [])]) {
    g.setLineDash([]);
    fillPolys(g, [r.open], v, mixHex(C.parking, C.ink, 0.25));
    g.beginPath(); ringPath(g, r.open.outer, v); g.stroke();
    const { centre, lanes } = rampMarks(r), trace = (points: readonly Pt[]) => { for (const [k, q] of points.entries()) { const p = worldToScreen(q, v); if (k) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); } };
    g.beginPath();
    for (const l of lanes) { trace(l.line); trace([l.head[0], l.line.at(-1)!, l.head[1]]); }
    g.stroke();
    g.setLineDash([8, 3, 2, 3]); g.beginPath(); trace(centre); g.stroke(); g.setLineDash([]);
    const size = Math.min(Math.abs(v.scale) * 1.3, 12);
    if (size >= 6) { g.fillStyle = C.ink; g.font = `600 ${size}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const l of lanes) { const p = worldToScreen(l.at, v); g.fillText(l.word, p.x, p.y); } }
    g.setLineDash([3, 3]);
    g.beginPath(); ringPath(g, r.covered.outer, v); g.stroke();
  }
  g.restore();
}

/** A street light is a ring with a dot, a hydrant an H in a circle, a transformer a T in a square. */
function drawStreetItems(g: CanvasRenderingContext2D, plan: StreetPlan, v: View, C: Colours) {
  const k = Math.abs(v.scale);
  g.save();
  g.lineWidth = 0.9;
  g.strokeStyle = g.fillStyle = C.ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const i of plan.items) {
    if (i.kind === 'tree') continue;
    const c = worldToScreen(i.at, v), r = Math.max(3, 0.6 * k);
    g.beginPath();
    if (i.kind === 'transformer') g.rect(c.x - r * 1.3, c.y - r * 1.3, r * 2.6, r * 2.6); else { g.moveTo(c.x + r, c.y); g.arc(c.x, c.y, r, 0, 2 * Math.PI); }
    g.fillStyle = C.bg;
    g.fill();
    g.stroke();
    g.fillStyle = C.ink;
    if (i.kind === 'light') { g.beginPath(); g.arc(c.x, c.y, r * 0.35, 0, 2 * Math.PI); g.fill(); }
    else if (r >= 4) { g.font = `600 ${r * 1.4}px sans-serif`; g.fillText(i.kind === 'hydrant' ? 'H' : 'T', c.x, c.y); }
  }
  g.restore();
}

function drawDoors(g: CanvasRenderingContext2D, doors: readonly Entrance[], v: View, ink: string) {
  g.save();
  g.fillStyle = ink; g.strokeStyle = ink; g.lineWidth = 1.2;
  const trace = (ps: readonly Pt[], closed: boolean) => { g.beginPath(); ps.forEach((p, i) => { const q = worldToScreen(p, v); if (i) g.lineTo(q.x, q.y); else g.moveTo(q.x, q.y); }); if (closed) g.closePath(); };
  for (const d of doors) {
    const m = entranceMark(d, DEFAULTS.doorSize);
    for (const t of m.solid) { trace(t, true); g.fill(); }
    for (const t of m.open) { trace(t, true); g.stroke(); }
    for (const l of m.lines) { trace(l, false); g.stroke(); }
  }
  g.restore();
}

/**
 * Blocks, parking, lots and envelopes, then rights-of-way above them, then
 * labels on top (lot numbers appear once they are legible). Colours come from
 * the theme; compliance (colourBy 'status') adds a red hatch and outline to relief lots. A lot held for the person's
 * action (a lone semi-detached lot, a short townhouse row) always gets a heavy red outline and cross-hatch.
 */
export function drawSubdivision(g: CanvasRenderingContext2D, s: SubScene, v: View) {
  const C = colours();
  const SEL = C.red;
  for (const b of s.blocks) fillPolys(g, [b.polygon], v, programFill(C, b.program));

  fillPolys(g, s.openSpace, v, C.open);
  if (s.stale) g.globalAlpha = 0.5;
  for (const p of s.parking) if (p.layout) drawLayout(g, p.layout, v, s.colourBy === 'status' ? new Set(p.violations.map((x) => x.geometryRef)) : new Set(), s.selectedStall);

  const onScreen = (poly: Polygon) => {
    const xs = poly.outer.map((q) => v.ox + q.x * v.scale), ys = poly.outer.map((q) => v.oy - q.y * v.scale);
    return Math.max(...xs) >= 0 && Math.min(...xs) <= s.w && Math.max(...ys) >= 0 && Math.min(...ys) <= s.h;
  };
  const lots = s.lots.filter((l) => onScreen(l.polygon));

  g.lineJoin = 'round';
  // Dark fills sit close to the dark ground, so the lot edge is heavier there.
  g.lineWidth = resolvedTheme() === 'dark' ? 1.3 : 0.8;
  g.strokeStyle = C.outline;
  for (const l of lots) {
    g.beginPath();
    ringPath(g, l.polygon.outer, v);
    g.fillStyle = C.typology[(s.typologyIndex.get(l.typology) ?? 0) % C.typology.length]!;
    g.fill();
    g.stroke();
  }
  if (s.colourBy === 'status') {
    // Pass is plain. Flex: one diagonal hatch. Relief: cross-hatch and a corner tab. Ink only.
    const flexHatch = hatchPattern(g, C.ink, undefined, { alpha: 0.28 });
    const reliefHatch = hatchPattern(g, C.ink, undefined, { cross: true, alpha: 0.4 });
    for (const l of lots) {
      // A lot the person accepted as it is reads as relief, not as one to fix.
      const relief = l.status !== 'pass' && !toFix(l);
      if (!relief && !s.flexLots?.has(l.id)) continue;
      g.beginPath();
      ringPath(g, l.polygon.outer, v);
      g.fillStyle = relief ? reliefHatch : flexHatch;
      g.fill();
      if (relief) {
        g.lineWidth = 1.6;
        g.strokeStyle = C.outline;
        g.stroke();
        // Corner tab: a small ink triangle at the first corner.
        const p0 = worldToScreen(l.polygon.outer[0]!, v);
        const p1 = worldToScreen(l.polygon.outer[1]!, v);
        const p2 = worldToScreen(l.polygon.outer[l.polygon.outer.length - 1]!, v);
        const k = 0.35;
        g.beginPath();
        g.moveTo(p0.x, p0.y);
        g.lineTo(p0.x + (p1.x - p0.x) * k, p0.y + (p1.y - p0.y) * k);
        g.lineTo(p0.x + (p2.x - p0.x) * k, p0.y + (p2.y - p0.y) * k);
        g.closePath();
        g.fillStyle = C.ink;
        g.fill();
      }
    }
  }

  const actionHatch = hatchPattern(g, C.red, undefined, { cross: true, alpha: 0.5 });
  for (const l of lots) {
    if (!toFix(l)) continue;
    g.beginPath();
    ringPath(g, l.polygon.outer, v);
    g.fillStyle = actionHatch;
    g.fill();
    g.lineWidth = 2;
    g.strokeStyle = C.red;
    g.stroke();
  }

  // A lot that took in leftover street land is outlined for review (maintainer decision 2026-12-22).
  for (const l of lots) {
    if (!l.review || l.status === 'action') continue;
    g.beginPath();
    ringPath(g, l.polygon.outer, v);
    g.setLineDash([6, 3]);
    g.lineWidth = 2;
    g.strokeStyle = C.access;
    g.stroke();
    g.setLineDash([]);
  }

  // Three levels of drawing, the same for lots and for blocks: areas and their labels; then buildings, parking and landscape; then doors, spaces and services.
  const built = s.showHouses && v.scale >= DEFAULTS.houseScale, inside = built ? s.placed ?? [] : [];

  // A house on each lot: a pale tint of the lot's own colour, so the lot still reads first, with its garage in between. None on a lot held for the person.
  if (built && lots.length) {
    const seen = new Map(lots.filter((l) => l.status !== 'action').map((l) => [l.id, l])), homes = housesOf(s.lots).houses.filter((h) => seen.has(h.lot));
    const work = new Map((s.liveWork ?? []).map((x) => [x.lot, x.polygon]));
    g.lineWidth = 0.7;
    g.strokeStyle = C.outline;
    for (const h of homes) {
      const base = C.typology[(s.typologyIndex.get(seen.get(h.lot)!.typology) ?? 0) % C.typology.length]!;
      if (h.driveway) fillPolys(g, [h.driveway], v, C.parking);
      fillPolys(g, [h.footprint], v, mixHex(base, C.bg, 0.8));
      const at = work.get(h.lot);
      if (at) fillPolys(g, [at], v, landFill(C, 'mixed_use'));
      fillPolys(g, [h.garage], v, mixHex(base, C.bg, 0.5));
      fillPolys(g, [h.porch], v, C.bg);
      g.beginPath();
      ringPath(g, h.footprint.outer, v);
      ringPath(g, h.porch.outer, v);
      if (h.access === 'lane') ringPath(g, h.garage.outer, v);
      g.stroke();
    }
    if (v.scale >= DEFAULTS.doorScale) drawDoors(g, homes.map((h) => h.door), v, C.ink);
  }

  for (const r of s.remnants) {
    g.beginPath();
    ringPath(g, r.polygon.outer, v);
    for (const h of r.polygon.holes) ringPath(g, h, v);
    // Parks and landscape blocks read as open space, walkways as walkways; the rest as leftover land.
    g.fillStyle = landFill(C, r.use);
    const solid = g.globalAlpha;
    if (s.overMap && !r.use) g.globalAlpha = solid * 0.35;
    g.fill('evenodd');
    g.globalAlpha = solid;
    // Land still being searched for lots (SPEC Phase 14) is outlined in the working colour until the search ends.
    const pending = r.reason === PENDING;
    // A block with a use has a solid limit, as on a plan of subdivision; natural land and leftover land are dashed.
    g.setLineDash(pending ? [2, 2] : r.use && r.use !== 'conservation' ? [] : [4, 3]);
    g.lineWidth = pending ? 1.5 : 1;
    g.strokeStyle = pending ? C.access : C.outline;
    g.stroke();
    g.setLineDash([]);
  }

  if (s.parkPaving?.length) fillPolys(g, s.parkPaving, v, C.walkway);
  if (built) for (const p of s.parkPlanting ?? []) drawGreenery(g, p, v, C);
  for (const b of inside) if (b.plan) {
    fillPolys(g, b.plan.yard, v, mixHex(C.open, C.bg, 0.65));
    fillPolys(g, b.plan.parking, v, C.parking);
    fillPolys(g, b.plan.accessible, v, mixHex(C.parking, C.access, 0.45));
    fillPolys(g, b.plan.walkways, v, C.walkway);
    g.lineWidth = 0.7;
    g.strokeStyle = C.outline;
    drawCrossings(g, b.plan.crossings, v, C.walkway);
    if (v.scale >= DEFAULTS.doorScale) for (const q of [...b.plan.stalls, ...b.plan.accessAisles, ...(b.plan.loading ? [b.plan.loading] : []), ...(b.plan.moreLoading ?? []), ...(b.plan.waste ? [b.plan.waste] : [])]) { g.beginPath(); ringPath(g, q.outer, v); g.stroke(); }
    g.lineWidth = 0.8;
    for (const x of b.plan.buildings) {
      // Homes behind and past the shop fronts; the shops stand out at the street.
      const work = x.kind === 'live_work';
      fillPolys(g, [x.polygon], v, work ? (x.front ? mixHex(C.town, C.apartment, 0.35) : C.town) : landFill(C, 'apartment'));
      if (x.front && !work) fillPolys(g, [x.front], v, landFill(C, 'mixed_use'));
      g.beginPath();
      ringPath(g, x.polygon.outer, v);
      g.stroke();
    }
    drawPlanting(g, b.land, v, C);
    if (v.scale >= DEFAULTS.doorScale) drawDoors(g, b.plan.doors, v, C.ink);
  }

  for (const { town: t, use, land, flats, mix } of inside) if (t) {
    // Private and landscaped yards are paler than the shared green, which reads as a park does.
    fillPolys(g, t.yard, v, mixHex(C.open, C.bg, 0.65));
    fillPolys(g, t.green, v, landFill(C, 'park'));
    fillPolys(g, t.parking, v, C.parking);
    fillPolys(g, t.walkways, v, C.walkway);
    g.lineWidth = 0.7;
    g.strokeStyle = C.outline;
    drawCrossings(g, t.crossings, v, C.walkway);
    if (v.scale >= DEFAULTS.doorScale) for (const q of t.stalls) { g.beginPath(); ringPath(g, q.outer, v); g.stroke(); }
    for (const { u, kind } of t.rows.flatMap((r) => r.units.map((u) => ({ u, kind: mix ? rowUse(r) : use })))) {
      fillPolys(g, [u], v, landFill(C, kind));
      g.beginPath();
      ringPath(g, u.outer, v);
      g.stroke();
    }
    if (t.hall) drawHall(g, t.hall, v, C);
    // A block that also has apartments is planted once, with them below.
    if (!flats) drawPlanting(g, land, v, C);
    if (v.scale >= DEFAULTS.doorScale) drawDoors(g, t.rows.flatMap((r) => r.doors), v, C.ink);
  }

  for (const { shops, flats, town, use, land } of inside) for (const t of [shops ?? flats]) if (t) {
    fillPolys(g, t.yard, v, mixHex(C.open, C.bg, 0.65));
    fillPolys(g, t.parking, v, C.parking);
    fillPolys(g, t.accessible, v, mixHex(C.parking, C.access, 0.45));
    fillPolys(g, t.walkways, v, C.walkway);
    g.lineWidth = 0.7;
    g.strokeStyle = C.outline;
    drawCrossings(g, t.crossings, v, C.walkway);
    if (v.scale >= DEFAULTS.doorScale) for (const q of [...t.stalls, ...t.accessAisles, ...(t.loading ? [t.loading] : []), ...(t.moreLoading ?? []), ...(t.waste ? [t.waste] : [])]) { g.beginPath(); ringPath(g, q.outer, v); g.stroke(); }
    for (const u of t.buildings.flatMap((b) => b.units)) {
      fillPolys(g, [u], v, landFill(C, town ? 'apartment' : use));
      g.beginPath();
      ringPath(g, u.outer, v);
      g.stroke();
    }
    if (flats) {
      fillPolys(g, flats.grounds.flatMap((p) => p.sales.map((b) => onGround(flats.frame, b))), v, landFill(C, 'commercial'));
      // Floors that step back stand paler on the ones below, the higher the paler.
      const upper = flats.tiers.filter((x) => x.from > 1);
      for (const x of upper) { fillPolys(g, [x.polygon], v, mixHex(landFill(C, 'apartment'), C.bg, Math.min(0.6, 0.15 + 0.35 * ((x.from - 1) / flats.storeys)))); g.beginPath(); ringPath(g, x.polygon.outer, v); g.stroke(); }
    }
    if (flats?.amenity?.building) drawHall(g, flats.amenity.building, v, C);
    drawPlanting(g, land, v, C);
    if (v.scale >= DEFAULTS.doorScale) drawDoors(g, flats ? flats.entrances : t.doors, v, C.ink);
  }

  if (v.scale >= DEFAULTS.doorScale) for (const b of inside) if (b.flats) { drawFloors(g, b.flats, v, C, s.floorShown?.id === b.id ? s.floorShown.level : undefined); if (b.flats.pickup && !b.flats.pickup.street) drawPickup(g, b.flats.pickup, v, C); }
  if (v.scale >= DEFAULTS.doorScale) for (const b of inside) for (const t of [b.flats, b.town]) if (t?.garage) drawGarage(g, t.garage, v, C);
  if (v.scale >= DEFAULTS.doorScale) for (const b of inside) {
    for (const lot of [b.shops, b.flats, b.plan]) if (lot) for (const p of [...(lot.loading ? [lot.loading] : []), ...(lot.moreLoading ?? [])]) drawName(g, p, 'LOADING', v, C);
    for (const e of b.waste?.room.enclosures ?? []) { if (!e.inside) drawName(g, e.pad, 'WASTE', v, C, true); if (e.stage) drawName(g, e.stage, 'STAGING', v, C); }
  }
  if (v.scale >= DEFAULTS.doorScale) for (const b of inside) { if (b.waste) drawWaste(g, b.waste, v, C); if (b.services) drawServices(g, b.services, v, C); }

  if (v.scale >= DEFAULTS.envelopeScale && s.showEnvelopes !== false) {
    g.setLineDash([3, 2]);
    g.lineWidth = 0.7;
    g.strokeStyle = C.outline;
    const prev = g.globalAlpha;
    g.globalAlpha = prev * 0.7;
    for (const l of lots) {
      if (!l.envelope) continue;
      g.beginPath();
      ringPath(g, l.envelope.outer, v);
      g.stroke();
    }
    g.globalAlpha = prev;
    g.setLineDash([]);
  }

  // Gradient tint: stronger toward the core.
  if (s.gradient) {
    for (const gr of s.gradient) fillAlpha(g, [gr.polygon], v, C.apartment, 0.45 * (1 - gr.t));
  }

  // Apartment blocks: each tier's footprint, darker the higher it goes.
  for (const m of s.massings) {
    fillPolys(g, [m.polygon], v, C.block);
    g.lineWidth = 0.9;
    g.strokeStyle = C.outline;
    m.tiers.forEach((t, k) => {
      fillPolys(g, t.footprint, v, tierFill(C, k));
      for (const p of t.footprint) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
    });
  }

  const outline = (poly: Polygon, width = 2.5) => {
    g.beginPath();
    ringPath(g, poly.outer, v);
    g.lineWidth = width;
    g.strokeStyle = SEL;
    g.stroke();
  };
  const sel = s.lots.find((l) => l.id === s.selectedLot);
  if (sel) outline(sel.polygon);
  if (s.highlight?.size) for (const l of lots) if (s.highlight.has(l.id)) outline(l.polygon, 2);
  const rem = s.selectedRemnant !== undefined ? s.remnants[s.selectedRemnant] : undefined;
  if (rem) outline(rem.polygon);
  const mSel = s.selectedMassing !== undefined ? s.massings[s.selectedMassing] : undefined;
  if (mSel) outline(mSel.polygon);
  g.globalAlpha = 1;

  // Blocks the running layout has finished fill in over the old lots as they arrive.
  if (s.progress?.length) {
    g.strokeStyle = C.outline;
    g.lineWidth = resolvedTheme() === 'dark' ? 1.3 : 0.8;
    for (const l of s.progress) {
      if (!onScreen(l.polygon)) continue;
      g.beginPath();
      ringPath(g, l.polygon.outer, v);
      g.fillStyle = C.typology[(s.typologyIndex.get(l.typology) ?? 0) % C.typology.length]!;
      g.fill();
      g.stroke();
    }
  }

  // Rights-of-way above blocks and lots: one tone from afar, then boulevard, driveways, pavement and sidewalks.
  const parts = s.streetPlan;
  fillPolys(g, s.row, v, parts ? mixHex(C.open, C.bg, 0.55) : C.road);
  if (parts) {
    fillPolys(g, parts.aprons, v, C.parking);
    fillPolys(g, parts.pavement, v, pavementFill(C));
    fillPolys(g, parts.cycle, v, mixHex(C.access, C.bg, 0.45));
    fillPolys(g, parts.walks, v, C.walkway);
    fillPolys(g, parts.paths, v, pathFill(C));
    fillPolys(g, parts.crossings, v, mixHex(pathFill(C), pavementFill(C), 0.45));
    fillPolys(g, parts.crosswalks, v, mixHex(C.walkway, pavementFill(C), 0.45));
    if (v.scale >= DEFAULTS.doorScale) { fillPolys(g, parts.ramps, v, mixHex(C.walkway, C.parking, 0.5)); fillPolys(g, parts.tactile, v, TACTILE); }
    g.lineWidth = 0.6;
    g.strokeStyle = C.faint;
    for (const p of [...parts.pavement, ...parts.walks, ...parts.paths, ...parts.crossings, ...parts.crosswalks]) { g.beginPath(); ringPath(g, p.outer, v); for (const h of p.holes) ringPath(g, h, v); g.stroke(); }
    drawGreenery(g, { trees: parts.items.filter((i) => i.kind === 'tree').map((i) => ({ x: i.at.x, y: i.at.y, kind: 'medium' as const })), beds: [], shrubs: [], berms: [] }, v, C);
    // A lay-by on the street is drawn over the street.
    if (v.scale >= DEFAULTS.doorScale) for (const b of inside) if (b.flats?.pickup?.street) drawPickup(g, b.flats.pickup, v, C);
    if (v.scale >= DEFAULTS.doorScale) drawStreetItems(g, parts, v, C);
  }
  // Over the streets, so the vehicle shows where it waits in the street.
  if (s.turnShown) drawTurn(g, s.turnShown, v, C);
  g.lineWidth = 1;
  g.strokeStyle = C.outline;
  for (const p of s.row) {
    g.beginPath();
    ringPath(g, p.outer, v);
    g.stroke();
  }
  g.setLineDash([8, 6]);
  g.lineWidth = 1;
  g.strokeStyle = C.faint;
  for (const st of s.showCentrelines ? s.streets : []) {
    g.beginPath();
    (s.smooth?.get(st.id) ?? st.points).forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
    g.stroke();
  }
  g.setLineDash([]);
  // Pavement edge of each turning circle, where the pavement itself is not drawn.
  g.lineWidth = 1;
  g.strokeStyle = C.faint;
  for (const b of parts ? (s.bulbs ?? []).filter((x) => x.temporary) : s.bulbs ?? []) {
    const q = worldToScreen(b.centre, v);
    // A temporary turning area at a future connection is dashed.
    g.setLineDash(b.temporary ? [4, 3] : []);
    g.beginPath();
    g.arc(q.x, q.y, b.curbRadius * v.scale, 0, Math.PI * 2);
    g.stroke();
  }
  g.setLineDash([]);
  const street = s.streets.find((x) => x.id === s.selectedStreet);
  if (street) {
    g.lineWidth = 3;
    g.strokeStyle = SEL;
    g.beginPath();
    (s.smooth?.get(street.id) ?? street.points).forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
    g.stroke();
  }

  // Rear lanes as streets, with their centrelines when those are on.
  for (const l of s.lanes) {
    fillPolys(g, l.polygon, v, parts ? pavementFill(C) : C.road);
    g.lineWidth = 0.7;
    g.strokeStyle = C.outline;
    for (const p of l.polygon) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
    if (!s.showCentrelines) continue;
    g.setLineDash([8, 4]);
    g.beginPath();
    l.centreline.forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
    g.stroke();
    g.setLineDash([]);
  }

  // Walkways as paths.
  for (const w of s.walkways) {
    fillPolys(g, w.polygon, v, C.walkway);
    g.setLineDash([3, 3]);
    g.lineWidth = 1;
    g.strokeStyle = C.outline;
    g.beginPath();
    w.centreline.forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
    g.stroke();
    g.setLineDash([]);
  }

  const zone = s.selectedLot || s.selectedMassing !== undefined || s.selectedRemnant !== undefined ? undefined : s.blocks.find((b) => b.id === s.selectedZone);
  if (zone) {
    g.setLineDash([8, 4]);
    outline(zone.polygon, 2.2);
    g.setLineDash([]);
  }

  // Isolate: dim the whole plan, then draw only the isolated things again at full strength.
  if (s.isolate) {
    g.save();
    g.globalAlpha = 0.88;
    g.fillStyle = C.bg;
    g.fillRect(0, 0, s.w, s.h);
    g.restore();
    g.lineWidth = 1;
    g.strokeStyle = C.outline;
    for (const p of s.isolate.polys) { fillPolys(g, [p], v, C.block); g.beginPath(); ringPath(g, p.outer, v); g.stroke(); }
    for (const l of s.isolate.lots) {
      g.beginPath();
      ringPath(g, l.polygon.outer, v);
      g.fillStyle = C.typology[(s.typologyIndex.get(l.typology) ?? 0) % C.typology.length]!;
      g.fill();
      g.stroke();
    }
    for (const m of s.isolate.massings) m.tiers.forEach((t, k) => { fillPolys(g, t.footprint, v, tierFill(C, k)); for (const p of t.footprint) { g.beginPath(); ringPath(g, p.outer, v); g.stroke(); } });
  }

  // Labels last.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const labelLots = s.isolate ? s.isolate.lots.filter((l) => onScreen(l.polygon)) : lots;
  if (v.scale >= DEFAULTS.lotLabelScale && s.showNumbers !== false) {
    g.font = monoFont(Math.min(11, Math.max(8, v.scale * 0.8)));
    for (const l of labelLots) {
      const c = worldToScreen(centroid(l.polygon.outer), v);
      labelBox(g, String(l.number), c.x, c.y, C.ink, C.bg);
    }
  }
  g.font = monoFont(11, 700);
  if (s.greenRoute?.length && !s.isolate) drawGreenRoute(g, s.greenRoute, v, C.bg, s.streetPlan?.paths.length ? s.row : undefined);
  if (!s.isolate) for (const m of s.massings) {
    const c = worldToScreen(centroid(m.polygon.outer), v);
    labelBox(g, `${m.storeys} ST, ${m.units} U`, c.x, c.y, C.ink, C.bg);
  }
  g.font = monoFont(11, 700);
  if (!s.isolate) for (const b of s.blocks) {
    if (!s.showBlockLabels && b.id !== s.hoverBlock && b.id !== s.selectedZone) continue;
    const c = worldToScreen(labelPoint(b.polygon), v);
    if (v.scale >= DEFAULTS.lotLabelScale && s.lots.some((l) => l.blockId === b.id)) continue;
    const dists = s.gradient?.filter((x) => x.blockId === b.id && Number.isFinite(x.distance)) ?? [];
    const walk = dists.length ? ` ${Math.round(dists.reduce((a, x) => a + x.distance, 0) / dists.length)} M` : '';
    // A block of the block list has its use for a name.
    if (s.massings.some((m) => m.blockId === b.id) || s.placed?.some((p) => pointInPolygon(labelPoint(b.polygon), p.polygon))) continue;
    labelBox(g, b.name.replace(/^(Street b|B)lock /, 'SB') + walk, c.x, c.y, C.ink, C.bg);
  }
  // Blocks of the brief carry their use and what they hold, where the words fit.
  if (!s.isolate) for (const b of s.placed ?? []) {
    const xs = b.polygon.outer.map((q) => q.x * v.scale), room = Math.max(...xs) - Math.min(...xs);
    const c = worldToScreen(labelPoint(b.polygon), v), holds = [b.homesOpen ? 'homes not decided' : b.homes ? `${b.homes} homes` : '', b.floor ? `${Math.round(b.floor)} m\u00b2 shops` : ''].filter(Boolean).join(', ');
    const fits = (ws: readonly string[]) => Math.max(...ws.map((w) => g.measureText(w).width)) <= room;
    const words = (b.names ?? [[b.label, holds, b.homesAsked ? `${b.homesAsked} homes asked` : ''].filter(Boolean)]).find(fits);
    if (!words) continue;
    // Clear of the centre's star and name, which stand at the middle of its park or shops.
    const down = (s.marks ?? []).some((m) => { const q = worldToScreen(m, v); return Math.abs(q.x - c.x) < room / 2 + 12 && Math.abs(q.y - c.y) < 12 + words.length * 7; }) ? 12 + words.length * 7 + 4 : 0;
    words.forEach((w, i) => labelBox(g, w, c.x, c.y + down + (i - (words.length - 1) / 2) * 14, C.ink, C.bg));
  }
  if (s.station) drawStation(g, s.station, v);
}

/** The station marker, drawn last so it sits above everything: an ink disc with a cross. */
export function drawStation(g: CanvasRenderingContext2D, p: { x: number; y: number }, v: View) {
  const C = colours();
  const c = worldToScreen(p, v);
  g.beginPath();
  g.arc(c.x, c.y, 11, 0, Math.PI * 2);
  g.fillStyle = C.ink;
  g.fill();
  g.lineWidth = 2;
  g.strokeStyle = C.bg;
  g.stroke();
  g.beginPath();
  g.moveTo(c.x - 6, c.y); g.lineTo(c.x + 6, c.y);
  g.moveTo(c.x, c.y - 6); g.lineTo(c.x, c.y + 6);
  g.strokeStyle = C.bg;
  g.stroke();
  g.font = monoFont(11, 700);
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  labelBox(g, 'STATION', c.x + 46, c.y - 16, C.ink, C.bg);
  g.textAlign = 'center';
}
