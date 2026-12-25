/**
 * The form of an apartment building (SPEC Phase 17): how high it may be, where its floors step back, and where a tall
 * one becomes towers on a base.
 *
 * Height, yards and density come from the apartment zones of the municipality chosen (rulesets/apartment-buildings).
 * Where it has no rule, the City of Toronto's mid-rise and tall building guidelines stand in, as advice
 * (rulesets/plot-design-defaults/apartment-form.json). Pure functions.
 */
import data from '../../rulesets/plot-design-defaults/apartment-form.json' with { type: 'json' };
import { closestOnSegment, polygon, pt, type Polygon, type Pt } from '../geometry/index.ts';
import { loadRuleset, resolve, resolveIfApplicable, type LoadedRuleset } from '../rules/index.ts';

export const FORM_DEFAULTS: LoadedRuleset = loadRuleset(data);
const fixed = (k: string) => resolve(FORM_DEFAULTS, `design.form.${k}`).value;

export interface Figure { value: number; ruleId: string; basis: 'by-law' | 'draft' | 'guideline' | 'suggestion' | 'set'; source: string; url?: string }
export interface FormScope {
  zone: string | null; /** Width of the street the building faces (m). */ row: number; height: number; portionHeight: number; homes: number;
  /** Shops fill the ground floor. */
  shopped?: boolean;
  /** Lower homes stand beside the lot; the lot is on two streets; the area of the municipality's tower map. */
  low?: boolean; corner?: boolean; area?: string;
}
/** Limits a zoning map or a site exception sets, as the person entered them. */
export interface OwnZoning { height?: Figure; fsr?: Figure }
export const ownFigure = (value: number, key: string): Figure => ({ value, ruleId: `site.${key}`, basis: 'set', source: 'Entered by you' });

const figure = (r: NonNullable<ReturnType<typeof resolveIfApplicable>>, law: boolean): Figure => ({
  value: r.value, ruleId: r.ruleId, basis: law && /By-law/i.test(r.citation.document) ? (r.status === 'transcribed' || r.status === 'verified' ? 'by-law' : 'draft') : r.citation.document === 'Plot design default' ? 'suggestion' : 'guideline',
  source: law || r.citation.document !== 'Plot design default' ? `${r.citation.document}, ${r.citation.clause}` : r.citation.document, ...(r.citation.url ? { url: r.citation.url } : {}),
});
/** What the municipality asks, or null where it has no such rule for this zone. */
export function townFigure(town: LoadedRuleset | null, key: string, s: FormScope): Figure | null {
  if (!town?.rules.has(`apartment.${key}`)) return null;
  const r = resolveIfApplicable(town, `apartment.${key}`, { zone: s.zone ?? '', height: s.height, portionHeight: s.portionHeight, homes: s.homes, low: !!s.low, corner: !!s.corner, area: s.area ?? '' });
  return r && figure(r, true);
}
const guide = (k: string, row: number): Figure => figure(resolve(FORM_DEFAULTS, `design.form.${k}`, { rowWidth: row }), false);
/** The municipality's figure, else the guideline that stands in for it. */
const either = (town: LoadedRuleset | null, key: string, design: string, s: FormScope) => townFigure(town, key, s) ?? guide(design, s.row);

const named = (town: LoadedRuleset | null, input: string): Set<string> => {
  const out = new Set<string>();
  for (const { rule } of town?.rules.values() ?? []) for (const c of rule.cases ?? []) for (const m of c.when.matchAll(new RegExp(`\\b${input} == '([^']+)'`, 'g'))) out.add(m[1]!);
  return out;
};
/** The areas of the municipality's tower map, where it has one. */
export const towerAreas = (town: LoadedRuleset | null): string[] => [...named(town, 'area')].sort();
/** Whether Plot may pick a zone by itself: not one that goes only where the zoning map puts it. */
export const picksZone = (town: LoadedRuleset | null, zone: string): boolean => !town?.rules.has('apartment.zone.choose') || !resolveIfApplicable(town, 'apartment.zone.choose', { zone });
/** The zones of a municipality that take apartment buildings, lowest first; empty where none are loaded. */
export function apartmentZones(town: LoadedRuleset | null): string[] {
  const zones = named(town, 'zone');
  const top = (z: string) => townFigure(town, 'height.max', { zone: z, row: 0, height: 0, portionHeight: 0, homes: 0 })?.value ?? Infinity;
  return [...zones].sort((a, b) => top(a) - top(b));
}

/** Greatest height: the zone's, else the width of the street. */
export const heightLimit = (town: LoadedRuleset | null, zone: string | null, row: number, own?: OwnZoning): Figure => own?.height ?? either(town, 'height.max', 'height', { zone, row, height: 0, portionHeight: 0, homes: 0 });
export const heightOf = (storeys: number, shops: boolean): number => (shops ? fixed('ground') : fixed('storey')) + (storeys - 1) * fixed('storey');
/** Storeys that stand within a height. */
export const storeysWithin = (height: number, shops: boolean): number => Math.max(1, 1 + Math.floor((height - heightOf(1, shops)) / fixed('storey') + 1e-6));

export interface Box { x0: number; x1: number; y0: number; y1: number }
/** Some storeys of a building with one outline: from the `from`th to the `to`th. */
export interface Tier {
  box: Box; from: number; to: number;
  /** The tower whose core serves this part: its homes stand round the core, not along a corridor. */
  core?: Box;
  /** Floor in the middle of a deep ground floor, too far from a window for homes (m2). */
  dark?: number;
}
export interface FormLimits {
  tall: boolean;
  /** Greatest height of the wall at the street, or of the base of a tower. */
  wall: Figure; least: Figure; step: Figure; rear: Figure; plate: Figure; apart: Figure; lotLine: Figure; plane: Figure | null;
  /** Height the plane starts at, and the height that may stand in it (m). */
  planeBase: number; planeFree: number;
}
/** How far from the lot line of lower homes a floor stands for the angular plane, by the height of its top (m). */
export const planeBack = (q: Pick<FormLimits, 'plane' | 'planeBase' | 'planeFree'>, top: number): number => (q.plane && top > q.planeFree + 1e-6 ? Math.max(0, top - q.planeBase) * Math.tan((Math.PI / 180) * (90 - q.plane.value)) : 0);
export function formLimits(town: LoadedRuleset | null, s: FormScope): FormLimits {
  const first = townFigure(town, 'tower.storeys', s), from = townFigure(town, 'tower.from', s)?.value ?? (first && heightOf(first.value - 1, !!s.shopped)) ?? Math.max(guide('height', s.row).value, townFigure(town, 'height.max', s)?.value ?? 0), tall = s.height > from + 1e-6;
  return {
    tall, wall: tall ? either(town, 'podium.most', 'podium.most', s) : guide('streetwall', s.row), least: either(town, 'podium.least', 'podium.least', s),
    step: tall ? either(town, 'tower.step', 'tower.step', s) : guide('step.front', s.row), rear: guide('step.rear', s.row),
    plate: either(town, 'tower.plate', 'tower.plate', s), apart: either(town, 'tower.apart', 'tower.apart', s), lotLine: either(town, 'tower.lotLine', 'tower.lotLine', s), plane: townFigure(town, 'plane', s), planeBase: townFigure(town, 'plane.base', s)?.value ?? 0, planeFree: townFigure(town, 'plane.free', s)?.value ?? 0,
  };
}
/** The narrowest floor that holds homes (m). */
export const FORM_LEAST = fixed('least');
/** Depth of the base of a tower (m). */
export const podiumDepth = () => fixed('podium.depth');

/** A lot line, in the frame of the front street: x along it, y back from it. */
export interface Line { a: Pt; b: Pt; street: boolean; /** Behind the building, with lower homes past it. */ planed: boolean }
const area = (b: Box) => Math.max(0, b.x1 - b.x0) * Math.max(0, b.y1 - b.y0);
export const boxArea = area;
/** From a rectangle to a line (m). */
export function boxGap(b: Box, l: { a: Pt; b: Pt }): number {
  const inside = (p: Pt) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1));
  return Math.min(inside(l.a), inside(l.b), ...[pt(b.x0, b.y0), pt(b.x1, b.y0), pt(b.x1, b.y1), pt(b.x0, b.y1)].map((q) => closestOnSegment(q, l.a, l.b).dist));
}
const gap = boxGap;
const between = (a: Box, b: Box) => Math.hypot(Math.max(b.x0 - a.x1, 0, a.x0 - b.x1), Math.max(b.y0 - a.y1, 0, a.y0 - b.y1));
/** Fractions of a millimetre that leaning lot lines leave between two ways of measuring (m). */
const HAIR = 1e-3;

/** The largest rectangle left in `b` this far from a line: one side of it moves in. */
function hold(b: Box, l: Line, far: number): Box | null {
  if (gap(b, l) >= far - HAIR) return b;
  let best: Box | null = null;
  for (const side of ['y1', 'x0', 'x1', 'y0'] as const) {
    const size = side[0] === 'y' ? b.y1 - b.y0 : b.x1 - b.x0, sign = side === 'y1' || side === 'x1' ? -1 : 1;
    if (gap({ ...b, [side]: b[side] + sign * size }, l) < far - HAIR) continue;
    let lo = 0, hi = size;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (gap({ ...b, [side]: b[side] + sign * m }, l) >= far) hi = m; else lo = m; }
    const cut = { ...b, [side]: b[side] + sign * hi };
    if (!best || area(cut) > area(best)) best = cut;
  }
  return best;
}

export interface StackInput {
  boxes: readonly Box[]; storeys: number; shops: boolean; limits: FormLimits; lines: readonly Line[];
  /** Yard asked for at a height, from a lot line that is not a street (m). */
  yard: (top: number) => number;
  /** Setback asked for at a height, from a street (m). */
  street?: (top: number) => number;
  /** Depth of the floors with homes along a corridor, where the ground floor is deeper (m). */
  bar?: number;
}
/** The floors of each building. A floor too narrow to hold homes ends the building there. */
export function stackFloors({ boxes, storeys, shops, limits: q, lines, yard, street, bar = Infinity }: StackInput): Tier[][] {
  const least = fixed('least'), rearFrom = fixed('step.rearFrom'), height = heightOf(storeys, shops), base = q.tall ? Math.min(storeys, storeysWithin(q.wall.value, shops)) : storeys;
  const ok = (b: Box | null): b is Box => !!b && b.x1 - b.x0 >= least - HAIR && b.y1 - b.y0 >= least - HAIR;
  const sidesOn = (b: Box) => ({ left: lines.some((l) => l.street && gap({ ...b, x1: b.x0 }, l) < gap({ ...b, x0: b.x1 }, l) && gap(b, l) < 2 * q.step.value + 6 && Math.abs(l.b.y - l.a.y) > Math.abs(l.b.x - l.a.x)), right: lines.some((l) => l.street && gap({ ...b, x0: b.x1 }, l) < gap({ ...b, x1: b.x0 }, l) && gap(b, l) < 2 * q.step.value + 6 && Math.abs(l.b.y - l.a.y) > Math.abs(l.b.x - l.a.x)) });
  /** The outline a floor may have, by the height of its top. */
  const floorOf = (b: Box, top: number): Box | null => {
    let at: Box | null = b;
    if (!q.tall && top > q.wall.value + 1e-6) { const on = sidesOn(b); at = { ...b, y0: b.y0 + q.step.value, x0: b.x0 + (on.left ? q.step.value : 0), x1: b.x1 - (on.right ? q.step.value : 0) }; }
    if (!q.tall && height > rearFrom + 1e-6 && top > rearFrom + 1e-6) at = { ...at, y1: at.y1 - q.rear.value };
    for (const l of lines) if (!l.street && at) at = hold(at, l, Math.max(yard(top), l.planed ? planeBack(q, top) : 0));
    if (street) for (const l of lines) if (l.street && at) at = hold(at, l, street(top));
    return ok(at) ? at : null;
  };
  /** A floor never stands out past the one below it. */
  const within = (a: Box | null, c: Box): Box | null => { const f = a && { x0: Math.max(a.x0, c.x0), x1: Math.min(a.x1, c.x1), y0: Math.max(a.y0, c.y0), y1: Math.min(a.y1, c.y1) }; return ok(f) ? f : null; };
  const towers: Box[] = [];
  return boxes.map((b) => {
    const tiers: Tier[] = [];
    const add = (box: Box, k: number) => { const last = tiers.at(-1); if (last && last.to === k - 1 && Math.abs(area(last.box) - area(box)) < 0.05) last.to = k; else tiers.push({ box, from: k, to: k }); };
    let on: Box = b;
    const base1: Box[] = [];
    for (let k = 1; k <= base; k++) { const f = k === 1 ? b : within(floorOf(b, heightOf(k, shops)), on); if (!f) break; on = f; base1.push(f); }
    const own: Box[] = [], strip = 1.5 * q.step.value + HAIR;
    /** The base: a deep ground floor, then homes along the street, and round the core under each tower. */
    const stand = () => {
      if (!q.tall) { base1.forEach((f, i) => add(f, i + 1)); return; }
      const parts = (f: Box): Tier[] => {
        const whole = base1[0]!, out: Tier[] = [], y1 = Math.min(f.y1, whole.y0 + bar);
        let x = f.x0, was = whole.x0;
        for (const t of own) {
          // A strip beside the tower too narrow for homes of its own goes with the homes round the core.
          // The ground floor settles which, so an upper floor set back farther never hangs over the wing below it.
          const x0 = t.x0 - was <= strip ? x : t.x0, x1 = whole.x1 - t.x1 <= strip ? f.x1 : t.x1;
          if (x0 - x > (f === whole ? 0 : strip)) out.push({ box: { ...f, x0: x, x1: x0, y1 }, from: 0, to: 0 });
          out.push({ box: { ...f, x0, x1 }, from: 0, to: 0, core: t }); x = x1; was = x1;
        }
        if (f.x1 - x > (f === whole ? HAIR : strip)) out.push({ box: { ...f, x0: x, y1 }, from: 0, to: 0 });
        return out;
      };
      const homes = base1[0] ? parts(base1[0]).reduce((n, t) => n + area(t.box), 0) : 0;
      base1.forEach((f, i) => {
        const k = i + 1;
        if (k === 1) { tiers.push({ box: f, from: 1, to: 1, ...(area(f) - homes > 0.05 ? { dark: area(f) - homes } : {}) }); return; }
        for (const t of parts(f)) { const last = tiers.find((o) => o.to === k - 1 && o.from > 1 && Math.abs(o.box.x0 - t.box.x0) < 0.01 && Math.abs(area(o.box) - area(t.box)) < 0.05); if (last) last.to = k; else tiers.push({ ...t, from: k, to: k }); }
      });
    };
    if (base === storeys || base1.length < base) { stand(); return tiers; }
    // Towers stand back from the street and the ends of the base, clear of the lot lines and of each other.
    const y0 = on.y0 + q.step.value, deep = on.y1 - y0, long = Math.min(q.plate.value / deep, on.x1 - on.x0 - 2 * q.step.value);
    if (deep < least || long < least) { stand(); return tiers; }
    const xs: number[] = [];
    for (let x = on.x0 + q.step.value; x + long <= on.x1 - q.step.value + HAIR; x += 1) xs.push(x);
    // A base with no room for homes beside the tower has it in the middle.
    if (on.x1 - on.x0 - long <= 2 * strip) xs.unshift((on.x0 + on.x1 - long) / 2);
    for (const x of xs) {
      const t = { x0: x, x1: x + long, y0, y1: on.y1 };
      if (lines.some((l) => !l.street && gap(t, l) < Math.max(q.lotLine.value, yard(height)) - HAIR) || towers.some((o) => between(o, t) < q.apart.value - HAIR)) continue;
      towers.push(t); own.push(t);
    }
    stand();
    for (const t of own) {
      let top: Box = t;
      for (let k = base + 1, from = k; k <= storeys; k++) {
        const f = floorOf(top, heightOf(k, shops));
        if (!f || Math.abs(area(f) - area(top)) > 0.05) { if (k > from) tiers.push({ box: top, from, to: k - 1, core: t }); from = k; }
        if (!f) break;
        top = f;
        if (k === storeys) tiers.push({ box: top, from, to: k, core: t });
      }
    }
    return tiers;
  });
}
/** Floor that can hold homes or shops (m2). */
export const floorArea = (stacks: readonly (readonly Tier[])[]): number => stacks.flat().reduce((s, t) => s + area(t.box) * (t.to - t.from + 1) - (t.dark ?? 0), 0);

export interface FormCheck { item: string; label: string; status: 'meets' | 'below' | 'note' | 'ask'; basis: Figure['basis']; text: string; source: string; url?: string; ruleId: string; required: number | null; provided: number | null; most: boolean; unit: string }
const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 2 });
export function formCheck(item: string, label: string, f: Figure, provided: number, most: boolean, unit: string): FormCheck {
  const ok = most ? provided <= f.value + HAIR : provided >= f.value - HAIR;
  return { item, label, status: ok ? 'meets' : f.basis === 'draft' ? 'note' : 'below', basis: f.basis, text: `${n1(provided)}${unit}; ${most ? 'at most' : 'at least'} ${n1(f.value)}${unit}.`, source: f.source, ...(f.url ? { url: f.url } : {}), ruleId: f.ruleId, required: f.value, provided, most, unit };
}

/** A rectangle of the frame on the ground. */
export interface Frame { a: Pt; u: Pt; n: Pt }
export const onGround = (f: Frame, b: Box): Polygon => polygon([[b.x0, b.y0], [b.x1, b.y0], [b.x1, b.y1], [b.x0, b.y1]].map(([x, y]) => pt(f.a.x + f.u.x * x! + f.n.x * y!, f.a.y + f.u.y * x! + f.n.y * y!)));
export const inFrame = (f: Frame, q: Pt): Pt => pt((q.x - f.a.x) * f.u.x + (q.y - f.a.y) * f.u.y, (q.x - f.a.x) * f.n.x + (q.y - f.a.y) * f.n.y);
