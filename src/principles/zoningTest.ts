/**
 * The zoning test of an apartment block (SPEC Phase 17): which rule stops the building first, how many storeys stand
 * under it, and what one more metre would give.
 *
 * Each storey is tried in turn on the block itself: what is left after the yards, the step-backs, the angular plane and
 * the distance from a tower to a lot line, at that height. The first storey that does not stand names the rule. Pure
 * functions: every figure comes from apartmentForm.ts with its source.
 */
import { bufferLine, difference, offset, totalArea, type Polygon, type Pt } from '../geometry/index.ts';
import { FORM_LEAST, formLimits, heightLimit, heightOf, planeBack, townFigure, type Figure, type FormCheck, type FormScope, type OwnZoning } from './apartmentForm.ts';
import type { LoadedRuleset } from '../rules/index.ts';

export interface TestSide { a: Pt; b: Pt; street: boolean; /** Faces the back of the block, not an end of it. */ rear: boolean; /** Lower homes past it. */ low: boolean }
export interface TestInput {
  block: Polygon; sides: readonly TestSide[]; town: LoadedRuleset | null; scope: Omit<FormScope, 'height' | 'portionHeight'>; own?: OwnZoning;
  shopped: boolean;
  /** Yards where the municipality has none for the zone, and the depth of a building with homes on both sides (m). */
  street: number; beside: number; depth: number;
  /** Floor for one home, shared space included (m2). */
  each: number;
}
export type StopKind = 'height' | 'street' | 'step' | 'side' | 'rear' | 'plane' | 'lotLine' | 'fsr' | 'density' | 'lotArea';
export interface ZoningStop { kind: StopKind; label: string; figure: Figure; most: boolean; unit: string; /** What the next storey would need, in the rule's unit; null where it is not one number. */ needs: number | null }
export interface ZoningTest {
  /** Storeys that stand under the first rule reached, and floor in them where every floor is filled (m2). */
  storeys: number; floor: number;
  stop: ZoningStop | null;
  /** Storeys and floor (m2) that one step of the rule would add: a metre, or the step named. */
  gain: { step: string; storeys: number; floor: number } | null;
}
/**
 * What the rules in force allow, with the person's own entries. Rules in draft or under appeal, and guidelines, each get
 * an answer of their own where they stop the block sooner: they are never mixed into the first.
 */
export interface ZoningResult extends ZoningTest {
  draft: ZoningTest | null; guidance: ZoningTest | null;
  /** The rules of this zone in draft or under appeal, left out of the first answer. */
  waiting: readonly { label: string; figure: Figure }[];
}

const LABEL: Record<StopKind, string> = { height: 'Height', street: 'Setback from the street', step: 'Step-back at the street', side: 'Side yard', rear: 'Rear yard', plane: 'Angular plane beside lower homes', lotLine: 'Distance from a tower to a lot line', fsr: 'Floor space ratio', density: 'Density', lotArea: 'Lot area for each home' };
/** The most storeys tried: a stop for the search, not a planning limit. */
const TRIED = 80;
/** How much of a rule one step gives: a metre for a distance, a tenth for a ratio, ten homes a hectare, a square metre of lot for each home. */
const STEPS: Partial<Record<StopKind, { by: number; name: string }>> = { fsr: { by: 0.1, name: '0.1 more floor space ratio' }, density: { by: 10, name: '10 more homes a hectare' }, lotArea: { by: -1, name: '1 m\u00b2 less lot for each home' } };
type Ease = Partial<Record<StopKind, number>>;

/** Twice the radius of the largest circle that stands on some land (m). */
function widest(land: readonly Polygon[]): number {
  let lo = 0, hi = 200;
  if (!land.length) return 0;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (offset([...land], -m).length) lo = m; else hi = m; }
  return 2 * lo;
}

const advice = (f: Figure) => f.basis === 'guideline' || f.basis === 'suggestion';
/** Whose figures an answer uses: those in force, those with drafts and appeals added, or all of them with guidelines. */
type Whose = 'force' | 'draft' | 'all';
const counted = (f: Figure, whose: Whose) => (f.basis === 'draft' ? whose !== 'force' : whose === 'all' || !advice(f));
function run(q: TestInput, ease: Ease, seen: Map<string, { area: number; wide: number }>, whose: Whose, waiting?: Map<string, Figure>): { storeys: number; floor: number; stop: ZoningStop | null } {
  const { town } = q, lot = totalArea([q.block]), at = (height: number): FormScope => ({ ...q.scope, height, portionHeight: height }), held = (label: string, f: Figure) => { const yes = counted(f, whose); if (!yes && f.basis === 'draft' && !waiting?.has(label)) waiting?.set(label, f); return yes; };
  // A municipality's figure that is not counted in this answer reads as none found.
  const of = (k: string, label: string, h: number) => { const f = townFigure(town, k, at(h)); return f && (f.basis !== 'draft' || held(label, f)) ? f : null; };
  const eased = (k: StopKind, v: number) => v + (ease[k] ?? 0), limit = heightLimit(town, q.scope.zone, q.scope.row, q.own), cover = of('coverage', 'Lot coverage', 0);
  const caps = ([['fsr', q.own?.fsr ?? of('fsr', LABEL.fsr, 0)], ['density', of('density', LABEL.density, 0)], ['lotArea', of('lotArea.home', LABEL.lotArea, 0)]] as const).flatMap(([kind, f]) => { if (!f) return []; const v = eased(kind, f.value); return [{ kind, figure: f, floor: kind === 'fsr' ? v * lot : (kind === 'density' ? (v * lot) / 10_000 : lot / v) * q.each }]; }).sort((a, b) => a.floor - b.floor);
  const room = (height: number, more: Ease = {}) => {
    const f = formLimits(town, at(height)), up = height > f.wall.value + 1e-6, tower = f.tall && up, less = (k: StopKind) => (ease[k] ?? 0) + (more[k] ?? 0);
    const street = Math.max((of('setback.street', LABEL.street, height)?.value ?? q.street), of('setback.sideStreet', LABEL.street, height)?.value ?? 0) - less('street'), first = Math.max(of('setback.street', LABEL.street, heightOf(1, q.shopped))?.value ?? q.street, of('setback.sideStreet', LABEL.street, heightOf(1, q.shopped))?.value ?? 0) - less('street');
    const front = Math.max(street, up && held(LABEL.step, f.step) ? first + f.step.value - less('step') : 0), line = tower && held(LABEL.lotLine, f.lotLine) ? f.lotLine.value - less('lotLine') : 0;
    const back = (s: TestSide) => { const k = s.rear ? 'rear' : 'side'; return Math.max((of(`setback.${k}`, LABEL[k], height)?.value ?? q.beside) - less(k), line, s.low && f.plane && held(LABEL.plane, f.plane) ? planeBack(f, height) - less('plane') : 0); };
    const cut = q.sides.map((s) => Math.max(0.01, s.street ? front : back(s))), key = cut.map((v) => v.toFixed(3)).join();
    let r = seen.get(key);
    if (!r) { const land = difference([q.block], q.sides.flatMap((s, i) => bufferLine([s.a, s.b], cut[i]!))); seen.set(key, (r = { area: totalArea(land), wide: widest(land) })); }
    return { ...r, f, tower, front, back, street, line };
  };
  let floor = 0;
  for (let k = 1; k <= TRIED; k++) {
    const h = heightOf(k, q.shopped);
    if (held(LABEL.height, limit) && h > eased('height', limit.value) + 1e-6) return { storeys: k - 1, floor, stop: { kind: 'height', label: LABEL.height, figure: limit, most: true, unit: ' m', needs: h } };
    const r = room(h);
    if (r.wide < FORM_LEAST - 1e-3) {
      // The rule whose easing by a metre opens the floor most is the one that closed it.
      const kinds: StopKind[] = ['rear', 'side', 'plane', 'lotLine', 'street', 'step'], worth = kinds.map((kind) => ({ kind, wide: room(h, { [kind]: 1 }).wide })).sort((a, b) => b.wide - a.wide), best = worth[0]!.wide > r.wide + 0.01 ? worth[0]!.kind : 'rear';
      const suggestion: Figure = { value: best === 'street' ? q.street : q.beside, ruleId: 'design.apartment.setback', basis: 'suggestion', source: 'Plot design default' };
      const figure = best === 'plane' ? r.f.plane! : best === 'lotLine' ? r.f.lotLine : best === 'step' ? r.f.step : of(`setback.${best}`, LABEL[best], h) ?? suggestion;
      return { storeys: k - 1, floor, stop: { kind: best, label: LABEL[best], figure, most: best === 'plane', unit: best === 'plane' ? ' degrees' : ' m', needs: null } };
    }
    const bar = r.area * Math.min(1, q.depth / r.wide), one = Math.min(bar, r.tower && held('Largest tower floor', r.f.plate) ? r.f.plate.value : Infinity, cover ? (cover.value / 100) * lot : Infinity), cap = caps[0];
    if (cap && floor + one > cap.floor + 1e-6) return { storeys: k - 1, floor: cap.floor, stop: { kind: cap.kind, label: LABEL[cap.kind], figure: cap.figure, most: cap.kind !== 'lotArea', unit: cap.kind === 'fsr' ? '' : cap.kind === 'density' ? ' homes a hectare' : ' m\u00b2', needs: null } };
    floor += one;
  }
  return { storeys: TRIED, floor, stop: null };
}

/** The first rule that stops the block growing taller or fuller, and what easing it by one step would add. */
export function zoningTest(q: TestInput): ZoningResult {
  const waiting = new Map<string, Figure>(), force = tested(q, 'force', waiting), pending = waiting.size ? tested(q, 'draft') : force, guide = tested(q, 'all');
  const sooner = (a: ZoningTest, b: ZoningTest) => a.stop !== null && (a.storeys < b.storeys || (a.storeys === b.storeys && a.floor < b.floor - 1));
  return {
    ...force, draft: sooner(pending, force) ? pending : null, waiting: [...waiting].map(([label, figure]) => ({ label, figure })),
    guidance: guide.stop && advice(guide.stop.figure) && guide.storeys < pending.storeys ? guide : null,
  };
}
function tested(q: TestInput, whose: Whose, waiting?: Map<string, Figure>): ZoningTest {
  const seen = new Map<string, { area: number; wide: number }>(), r = run(q, {}, seen, whose, waiting);
  if (!r.stop) return { ...r, gain: null };
  const s = STEPS[r.stop.kind] ?? { by: 1, name: 'one more metre' }, more = run(q, { [r.stop.kind]: s.by }, seen, whose);
  return { ...r, gain: { step: s.name === 'one more metre' && r.stop.kind !== 'height' ? 'one metre less' : s.name, storeys: Math.max(0, more.storeys - r.storeys), floor: Math.max(0, more.floor - r.floor) } };
}

const n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 2 }), n0 = (v: number) => Math.round(v / 10) * 10;
/** The result in words, for the building card and the statistics table. */
export function stopWords(t: ZoningTest): string {
  const { stop: s, gain: g } = t;
  if (!s) return 'No height, yard or density rule in force was found that stops this block.';
  const asks = `${s.label.toLowerCase()}, ${s.most ? 'at most' : 'at least'} ${n1(s.figure.value)}${s.unit}`, floors = `${t.storeys} ${t.storeys === 1 ? 'storey' : 'storeys'}`;
  const first = ['fsr', 'density', 'lotArea'].includes(s.kind) ? `${asks}. It is reached after ${floors} where every floor is filled` : t.storeys ? `${asks}. ${floors} fit under it${s.needs ? `; the next would need ${n1(s.needs)} m` : ''}` : `${asks}. No storey fits`;
  const step = g ? g.step[0]!.toUpperCase() + g.step.slice(1) : '', more = g ? `about ${n0(g.floor).toLocaleString('en-CA')} m\u00b2 of floor` : '';
  const adds = !g ? '' : g.storeys > 0 ? ` ${step} would add ${g.storeys} ${g.storeys === 1 ? 'storey' : 'storeys'}, ${more}.` : g.floor >= 5 ? ` ${step} would add ${more}, and no storeys.` : ` ${step} would add nothing.`;
  return `${first[0]!.toUpperCase()}${first.slice(1)}.${adds}`;
}

const RESULT = { meets: 'Meets', below: 'Does not meet', note: 'Does not meet', ask: 'Not tested' }, WHOSE = { 'by-law': 'By-law', draft: 'Draft or under appeal: check the final by-law', guideline: 'Guideline, not a rule', suggestion: 'Plot suggestion, not a rule', set: 'Entered by you' };
export interface TableRow { rule: string; required: string; proposed: string; unit: string; result: string; difference: string; whose: string; source: string; link: string }
/** Each rule against what is drawn: by-laws first, then guidance. */
export function zoningTable(checks: readonly FormCheck[]): TableRow[] {
  const rank = { 'by-law': 0, set: 1, draft: 2, guideline: 3, suggestion: 4 }, f = (v: number | null) => (v === null ? '' : String(Number(v.toFixed(2))));
  return [...checks].sort((a, b) => rank[a.basis] - rank[b.basis]).map((c) => ({
    rule: c.label, required: c.required === null ? 'not found' : `${c.most ? 'at most' : 'at least'} ${f(c.required)}`, proposed: f(c.provided), unit: c.unit.trim().replace('\u00b2', '2'),
    result: c.status === 'below' && (c.basis === 'guideline' || c.basis === 'suggestion') ? 'Warning' : RESULT[c.status], difference: c.required === null || c.provided === null ? '' : f(c.provided - c.required), whose: WHOSE[c.basis], source: c.source, link: c.url ?? '',
  }));
}
