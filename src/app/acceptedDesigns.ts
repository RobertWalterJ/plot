/**
 * Layouts of a block the person chose from those Plot tried (SPEC 26.9). The project holds the layout itself, lot for lot, so
 * it can be put back without any stored calculation. A later edit elsewhere leaves it as it was chosen. A changed rule leaves
 * it too: its lots are measured again where they stand, and what they no longer meet is listed. A change to that land itself
 * lays it out again, and the choice is then listed and can be put back: it is never dropped in silence. Pure functions, no layout here.
 */
import { textHash } from '../core/textHash.ts';
import { walk } from '../core/zones.ts';
import { labelPoint, pointInPolygon, polygon, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { Typology } from '../generators/lots/index.ts';
import { sanitisePlanned } from './brief.ts';
import type { Doc } from './docmodel.ts';
import { customEntries } from './rulesets.ts';
import type { FabricResult } from './subdivide.ts';

/** What was laid out on a piece of land. */
export type Laid = Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways'>;
type Lot = FabricResult['lots'][number];
/** A lot as the project keeps it: each requirement by its place in one list, as the lots of a block share a few, and each line from its first point, as they follow one another. Nothing is rounded or worked out again. */
type PackedLot = Omit<Lot, 'lines' | 'requirements'> & { lines: (Omit<Lot['lines'][number], 'a' | 'b'> & { a: Pt; b?: Pt })[]; requirements: Record<string, number> };
/** The layout as it was chosen: the land, everything on it, the types of home it used and the rules its lots were measured by (rulesMark). */
export interface DesignRecord { land: Polygon[]; laid: Omit<Laid, 'lots'> & { lots: PackedLot[] }; requirements: Lot['requirements'][string][]; types: Typology[]; under: string }
export interface AcceptedDesign {
  id: string; title: string; date: string;
  /** The land it was laid out on, new streets in it included. */
  land: Ring[];
  /** The rules and types of home the person chose it, or last kept it, under (rulesMark). */
  rules: string;
  /** What was asked of this land in particular (askedMark). */
  asked: string;
  lots: number; homes: number;
  /** Requirements the person set aside to use it, in words. */
  aside?: string[];
  /** The layout itself. A project saved before 2026-12-30 has none: its lots were only in the finished plan kept with it. */
  record?: DesignRecord;
}
/** A rule some of its lots met when it was chosen and do not now. */
export interface Missed { ruleId: string; title: string; lots: number }
/** A chosen layout as a plan is asked to put it back, and as the plan shows it. */
export interface KeptDesign {
  id: string; land: Polygon[]; laid: Laid;
  /** The rules have changed since its lots were measured: they are measured again where they stand. `types`: the types of home it used. */
  again?: true; types?: Typology[];
  /** On a plan: what its lots no longer meet, where they were measured again. */
  missed?: Missed[];
}

const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v), text = (v: unknown): v is string => typeof v === 'string', list = (v: unknown): v is unknown[] => Array.isArray(v);
const isRing = (r: unknown): r is Ring => list(r) && r.length > 2 && r.every((p) => num((p as Pt | null)?.x) && num((p as Pt | null)?.y));
const isShape = (p: unknown): p is Polygon => { const q = p as Polygon | null; return !!q && isRing(q.outer) && list(q.holes) && q.holes.every(isRing); };
const isStrip = (l: unknown) => { const q = l as { polygon?: unknown; centreline?: unknown } | null; return !!q && list(q.polygon) && q.polygon.every(isShape) && list(q.centreline) && q.centreline.every((p) => num((p as Pt | null)?.x) && num((p as Pt | null)?.y)); };
const isLot = (l: unknown, requirements: readonly unknown[]) => { const q = l as Partial<PackedLot> | null; return !!q && num(q.number) && q.number > 0 && [q.area, q.depth, q.frontage, q.units].every(num) && isShape(q.polygon) && (q.envelope === null || isShape(q.envelope)) && [q.id, q.typology, q.kind, q.blockId].every(text) && ['pass', 'relief', 'action'].includes(q.status!) && list(q.lines) && q.lines.every((x) => num(x?.a?.x) && num(x?.a?.y) && (x.b === undefined || (num(x.b?.x) && num(x.b?.y)))) && list(q.violations) && q.violations.every((v) => !!v && text(v.ruleId) && text(v.title)) && !!q.requirements && typeof q.requirements === 'object' && Object.values(q.requirements).every((i) => !!requirements[i]); };
/** A layout read from a file, whole or not at all: one with a part missing would come back as something the person did not choose. */
const cleanRecord = (raw: unknown): DesignRecord | null => {
  const r = raw as Partial<DesignRecord> | null, l = r?.laid; if (!r || !l || !text(r.under) || !list(r.land) || !r.land.length || !r.land.every(isShape)) return null;
  if (!list(l.lots) || !list(r.requirements) || !r.requirements.every((q) => !!q && text(q.ruleId) && num(q.value)) || !l.lots.every((x) => isLot(x, r.requirements!)) || !list(l.remnants) || !l.remnants.every((x) => !!x && isShape(x.polygon)) || !list(l.lanes) || !l.lanes.every(isStrip) || !list(l.walkways) || !l.walkways.every(isStrip)) return null;
  if (!list(r.types) || !r.types.every((t) => !!t && text(t.id) && text(t.kind) && text(t.zone))) return null;
  return { land: r.land, laid: { lots: l.lots, remnants: l.remnants, lanes: l.lanes, walkways: l.walkways }, requirements: r.requirements, types: r.types, under: r.under };
};
const count = (v: unknown) => (num(v) && v >= 0 ? Math.round(v) : 0);
export const sanitiseDesigns = (raw: unknown): AcceptedDesign[] => (Array.isArray(raw) ? raw : []).flatMap((d: Partial<AcceptedDesign> | null) => {
  const land = Array.isArray(d?.land) ? d.land.filter(isRing).map((r) => r.map((p) => ({ x: p.x, y: p.y }))) : [];
  if (!d || typeof d.id !== 'string' || !d.id || typeof d.title !== 'string' || !land.length) return [];
  const aside = Array.isArray(d.aside) ? d.aside.filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, 200)).slice(0, 10) : [], record = cleanRecord(d.record);
  return [{ id: d.id, title: d.title.slice(0, 120), date: String(d.date ?? '').slice(0, 10), land, rules: String(d.rules ?? ''), asked: String(d.asked ?? ''), lots: count(d.lots), homes: count(d.homes), ...(aside.length ? { aside } : {}), ...(record ? { record } : {}) }];
});

/** What lots are cut and checked by, but for the by-laws. The shares of the housing mix are not among them: they say how many, not what a lot must be. */
const cutBy = (doc: Doc): unknown[] => [doc.lotMix.typologies.map(({ share: _, ...t }) => t), doc.maxLotDepth, ...(typeof doc.depthFixed === 'boolean' ? [doc.depthFixed] : []), ...(doc.allLand ? ['all land'] : []), ...(doc.shapeFirst ? ['shape first'] : []), ...(doc.oneTolerance ? ['one tolerance'] : []), doc.principles.lanes.on, doc.principles.lanes.width, !!doc.principles.lanes.streetsOnly, doc.principles.midblock, doc.settings, [...walk(doc.zones)].filter((w) => w.node.kind !== 'block').map((w) => w.node.rules ?? null)];
/** A mark of the rules lots are cut and checked by: the by-laws and any ruleset of the person's own, the settings and the types of home. */
export const rulesMark = (doc: Doc): string => { const by = [doc.zoningId]; return textHash(JSON.stringify([...cutBy(doc), by, customEntries().filter((c) => by.includes(c.id)).map((c) => c.ruleset)])); };
/** Whether a choice was made under the rules as they are. The by-law was not in the mark before 2026-12-30, so an older one is read as it was written. */
const sameRules = (doc: Doc, mark: string, now = rulesMark(doc)): boolean => mark === now || mark === textHash(JSON.stringify(cutBy(doc)));

/** A mark of what is asked of one piece of land: its own mix of homes, its blocks and their settings, and its rules and lanes. Blocks are read as a saved file gives them back, so that the order their properties were written in is not a change. */
export function askedMark(doc: Doc, land: readonly Ring[]): string {
  const ground = land.map((r) => polygon([...r])), on = (p: Pt) => ground.some((g) => pointInPolygon(p, g)), at = (p: Polygon) => labelPoint(p), by = <T,>(l: [Pt, T][]) => l.filter(([p]) => on(p)).sort(([a], [b]) => a.x - b.x || a.y - b.y).map(([, v]) => v);
  return textHash(JSON.stringify([by(doc.areaMixes.map((m) => [m.at, [m.mix, m.lanes ?? null, m.rows ?? null, ...(m.arrange ? [m.arrange] : [])]])), by(sanitisePlanned(doc.planned).map((b) => [at(polygon([...b.ring])), b])), by([...walk(doc.zones)].filter((w) => w.node.kind === 'block').map((w) => [at(w.node.geometry), [w.node.program ?? null, w.node.rules ?? null, doc.principles.lanes.blocks[w.node.id] ?? null, doc.principles.lanes.rowBlocks[w.node.id] ?? null]]))]));
}
/** Whether nothing else has been asked of its land since, so that its layout is put back. Changed rules do not stop that. */
export const stillAsked = (doc: Doc, d: AcceptedDesign): boolean => d.asked === askedMark(doc, d.land);
/**
 * The chosen layouts of a project, for its plan to put back. `shown`: those on a finished plan, for a project whose own
 * record has no lots; they are of use only under the rules they were laid out by.
 */
export function designsAsked(doc: Doc, shown: readonly KeptDesign[] = []): { designs: KeptDesign[]; /** Those whose lots are not to be had. */ unheld: string[] } {
  if (!doc.designs.length) return { designs: [], unheld: [] };
  const rules = rulesMark(doc), asked = doc.designs.filter((d) => stillAsked(doc, d)), had = new Map(shown.map((d) => [d.id, d]));
  const designs = asked.flatMap((d): KeptDesign[] => {
    if (d.record) return [{ id: d.id, land: d.record.land, laid: laidOf(d.record), types: d.record.types, ...(d.record.under !== rules ? { again: true as const } : {}) }];
    const s = had.get(d.id); return s && sameRules(doc, d.rules, rules) ? [s] : [];
  });
  return { designs, unheld: asked.filter((d) => !designs.some((x) => x.id === d.id)).map((d) => d.id) };
}
/** The project with the lots of its chosen layouts taken into it from the finished plan that shows them, where it has none of its own. The same project where there are none to take. */
export function withRecords(doc: Doc, shown: readonly KeptDesign[] | undefined): Doc {
  const missing = shown?.length ? doc.designs.filter((d) => !d.record && shown.some((s) => s.id === d.id)) : []; if (!missing.length) return doc;
  const rules = rulesMark(doc); if (!missing.some((d) => sameRules(doc, d.rules, rules))) return doc;
  return { ...doc, designs: doc.designs.map((d) => { const s = d.record || !sameRules(doc, d.rules, rules) ? undefined : shown!.find((x) => x.id === d.id); return s ? { ...d, rules, record: recordOf(doc, s.land, s.laid) } : d; }) };
}
/** A layout as the project keeps it: exactly what a saved file gives back, so a project opened again is the one that was saved. */
export function recordOf(doc: Doc, land: readonly Polygon[], laid: Laid): DesignRecord {
  const requirements: DesignRecord['requirements'] = [], at = new Map<string, number>(), same = (p: Pt, q: Pt) => p.x === q.x && p.y === q.y;
  const place = (q: Lot['requirements'][string]) => { const k = JSON.stringify(q); if (!at.has(k)) at.set(k, requirements.push(q) - 1); return at.get(k)!; };
  const lots = laid.lots.map((l): PackedLot => ({ ...l, lines: l.lines.map(({ b, ...x }, i) => (same(b, l.lines[(i + 1) % l.lines.length]!.a) ? x : { ...x, b })), requirements: Object.fromEntries(Object.entries(l.requirements).map(([k, q]) => [k, place(q)])) }));
  return plain({ land: [...land], laid: { lots, remnants: laid.remnants, lanes: laid.lanes, walkways: laid.walkways }, requirements, types: doc.lotMix.typologies.filter((t) => laid.lots.some((l) => l.typology === t.id)), under: rulesMark(doc) });
}
const opened = new WeakMap<DesignRecord, Laid>();
/** The layout a record holds. */
export function laidOf(r: DesignRecord): Laid {
  const had = opened.get(r); if (had) return had;
  const laid: Laid = { ...r.laid, lots: r.laid.lots.map((l): Lot => ({ ...l, lines: l.lines.map((x, i) => { const { a, b, ...y } = x; return { a, b: b ?? l.lines[(i + 1) % l.lines.length]!.a, ...y }; }), requirements: Object.fromEntries(Object.entries(l.requirements).map(([k, i]) => [k, r.requirements[i]!])) })) };
  opened.set(r, laid); return laid;
}
/** A value as a saved file gives it back. */
export const plain = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** Choices the plan no longer shows as they were made, and why. */
export interface Unkept { design: AcceptedDesign; why: string; /** Its lots are in the project, so it can be put back in place of what was laid out since. */ back?: true }
export function unkept(doc: Doc, f: Pick<FabricResult, 'designs' | 'unheld'>): Unkept[] {
  const has = new Set((f.designs ?? []).map((d) => d.id));
  return doc.designs.filter((d) => !has.has(d.id)).map((design) => (!stillAsked(doc, design) ? { design, why: 'What you asked for on this land has changed since, so it was laid out again.', ...(design.record ? { back: true as const } : {}) }
    : { design, why: !design.record && !sameRules(doc, design.rules) ? 'The rules or the types of home have changed since, and its lots are not in this project, so this block was laid out again.' : f.unheld?.includes(design.id) ? 'Its lots are not in this project, so this block was laid out again and can differ from the layout you chose.' : 'A later change to a street or a block reaches this land, so it was laid out again.' }));
}
/** Choices the plan shows as they were made, under rules that have changed since: what their lots no longer meet, for the person to look at. */
export interface ToLookAt { design: AcceptedDesign; missed: Missed[] }
export function toLookAt(doc: Doc, f: Pick<FabricResult, 'designs'>): ToLookAt[] {
  if (!doc.designs.length || !f.designs?.length) return [];
  const rules = rulesMark(doc), on = new Map(f.designs.map((d) => [d.id, d]));
  return doc.designs.flatMap((design) => { const s = sameRules(doc, design.rules, rules) ? undefined : on.get(design.id); return s ? [{ design, missed: s.missed ?? [] }] : []; });
}
/** A choice kept as it stands, under what is asked now. Its lots as the plan has them are taken into the project. */
export function keptNow(doc: Doc, id: string, shown: readonly KeptDesign[] = []): AcceptedDesign[] {
  const on = shown.find((s) => s.id === id);
  return doc.designs.map((d) => (d.id !== id ? d : { ...d, rules: rulesMark(doc), asked: askedMark(doc, d.land), ...(on?.again && d.record ? { record: { ...recordOf(doc, on.land, on.laid), types: d.record.types } } : {}) }));
}

/** The rules the lots given are short of, each once, with how many lots. What the by-law leaves open is not one of them. */
export function missedBy(lots: readonly Pick<FabricResult['lots'][number], 'violations'>[]): Missed[] {
  const by = new Map<string, Missed>();
  for (const l of lots) for (const [ruleId, title] of new Map(l.violations.filter((v) => !v.unconfirmed).map((v) => [v.ruleId, v.title]))) { const m = by.get(ruleId) ?? { ruleId, title, lots: 0 }; m.lots++; by.set(ruleId, m); }
  return [...by.values()].sort((a, b) => b.lots - a.lots || (a.ruleId < b.ruleId ? -1 : 1));
}
