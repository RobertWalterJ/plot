/**
 * Layouts of a block the person chose from those Plot tried (SPEC 26.9). The project keeps the choice, and the plan keeps the
 * layout itself, so a later edit elsewhere leaves it as it was chosen. An edit that reaches the block lays it out again, and
 * the choice is then listed as one to look at again: it is never dropped in silence. Pure functions, no layout here.
 */
import { textHash } from '../core/textHash.ts';
import { walk } from '../core/zones.ts';
import { labelPoint, pointInPolygon, polygon, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';

export interface AcceptedDesign {
  id: string; title: string; date: string;
  /** The land it was laid out on, new streets in it included. */
  land: Ring[];
  /** The rules and types of home it was laid out under (rulesMark). */
  rules: string;
  /** What was asked of this land in particular (askedMark). */
  asked: string;
  lots: number; homes: number;
  /** Requirements the person set aside to use it, in words. */
  aside?: string[];
}
/** What was laid out on that land, as it was chosen. */
export interface KeptDesign { id: string; land: { outer: Ring; holes: Ring[] }[]; laid: Pick<FabricResult, 'lots' | 'remnants' | 'lanes' | 'walkways'> }

const isRing = (r: unknown): r is Ring => Array.isArray(r) && r.length > 2 && r.every((p) => Number.isFinite(p?.x) && Number.isFinite(p?.y));
const count = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0);
export const sanitiseDesigns = (raw: unknown): AcceptedDesign[] => (Array.isArray(raw) ? raw : []).flatMap((d: Partial<AcceptedDesign> | null) => {
  const land = Array.isArray(d?.land) ? d.land.filter(isRing).map((r) => r.map((p) => ({ x: p.x, y: p.y }))) : [];
  if (!d || typeof d.id !== 'string' || !d.id || typeof d.title !== 'string' || !land.length) return [];
  const aside = Array.isArray(d.aside) ? d.aside.filter((t): t is string => typeof t === 'string').map((t) => t.slice(0, 200)).slice(0, 10) : [];
  return [{ id: d.id, title: d.title.slice(0, 120), date: String(d.date ?? '').slice(0, 10), land, rules: String(d.rules ?? ''), asked: String(d.asked ?? ''), lots: count(d.lots), homes: count(d.homes), ...(aside.length ? { aside } : {}) }];
});

/** A mark of the rules lots are cut and checked by. The shares of the housing mix are not among them: they say how many, not what a lot must be. */
export const rulesMark = (doc: Doc): string => textHash(JSON.stringify([doc.lotMix.typologies.map(({ share: _, ...t }) => t), doc.maxLotDepth, doc.principles.lanes.on, doc.principles.lanes.width, !!doc.principles.lanes.streetsOnly, doc.principles.midblock, doc.settings, [...walk(doc.zones)].filter((w) => w.node.kind !== 'block').map((w) => w.node.rules ?? null)]));

/** A mark of what is asked of one piece of land: its own mix of homes, its blocks and their settings, and its rules and lanes. */
export function askedMark(doc: Doc, land: readonly Ring[]): string {
  const ground = land.map((r) => polygon([...r])), on = (p: Pt) => ground.some((g) => pointInPolygon(p, g)), at = (p: Polygon) => labelPoint(p), by = <T,>(l: [Pt, T][]) => l.filter(([p]) => on(p)).sort(([a], [b]) => a.x - b.x || a.y - b.y).map(([, v]) => v);
  return textHash(JSON.stringify([by(doc.areaMixes.map((m) => [m.at, [m.mix, m.lanes ?? null, m.rows ?? null]])), by(doc.planned.map((b) => [at(polygon([...b.ring])), b])), by([...walk(doc.zones)].filter((w) => w.node.kind === 'block').map((w) => [at(w.node.geometry), [w.node.program ?? null, w.node.rules ?? null, doc.principles.lanes.blocks[w.node.id] ?? null, doc.principles.lanes.rowBlocks[w.node.id] ?? null]]))]));
}
/** Whether a choice still answers what is asked, so that its layout can be put back. */
export const holds = (doc: Doc, d: AcceptedDesign, rules = rulesMark(doc)): boolean => d.rules === rules && d.asked === askedMark(doc, d.land);

/** Choices the plan no longer shows as they were made, and why. */
export interface Unkept { design: AcceptedDesign; why: string }
export function unkept(doc: Doc, f: Pick<FabricResult, 'designs' | 'unheld'>): Unkept[] {
  const has = new Set((f.designs ?? []).map((d) => d.id)), rules = rulesMark(doc);
  return doc.designs.filter((d) => !has.has(d.id)).map((design) => ({ design, why: design.rules !== rules ? 'The rules or the types of home have changed since, so this block was laid out again.' : design.asked !== askedMark(doc, design.land) ? 'What you asked for on this land has changed since, so it was laid out again.' : f.unheld?.includes(design.id) ? 'Its lots are not in this project, so this block was laid out again and can differ from the layout you chose.' : 'A later change to a street or a block reaches this land, so it was laid out again.' }));
}
