/**
 * The housing programme of each street block (SPEC 26.17): how much of its street frontage each kind of home takes. It is
 * decided before any lot is cut, and the project keeps it. A block is cut to its own share and reads no other, so an edit to
 * one block, or a layout chosen for it, leaves the lots of the rest as they are. Pure functions.
 *
 * It is shared out afresh for a new block, and for them all only when the mix asked for changes or the person asks. A mix that
 * has drifted from what was asked is said (LotResult.maxMixGap), and never put right by moving lots nobody asked to move.
 */
import { textHash } from '../core/textHash.ts';
import { labelPoint, pointInPolygon, type Pt } from '../geometry/index.ts';
import type { Doc } from './docmodel.ts';
import type { BlockShare, FabricResult } from './subdivide.ts';

export interface BlockProgramme {
  /** The mix it was shared out from (mixMark). */
  mix: string;
  /** How many times the person has asked for it to be shared out again. */
  again: number;
  blocks: BlockShare[];
}
const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** What the shares are of: the kinds of home, how much of each and how it is counted. */
export const mixMark = (doc: Pick<Doc, 'lotMix'>): string => textHash(JSON.stringify([doc.lotMix.mixBasis, doc.lotMix.typologies.map((t) => [t.id, t.kind, t.share, t.targetFrontage ?? null])]));
/** The shares a plan is asked to keep to. None where the mix has changed since: the whole site is then shared out again. */
export const programmeAsked = (doc: Pick<Doc, 'lotMix' | 'programme'>): readonly BlockShare[] => (doc.programme && doc.programme.mix === mixMark(doc) ? doc.programme.blocks : []);

/** The shares of a plan that says none, from the lots it has: one made before 2026-12-30, or put together from two. */
function sharesIn(doc: Doc, f: Pick<FabricResult, 'lots'>): BlockShare[] {
  const by = new Map<string, { at: Pt; most: number; parts: Record<string, number>; all: number }>();
  for (const l of f.lots) {
    const b = by.get(l.blockId) ?? { at: labelPoint(l.polygon), most: 0, parts: {}, all: 0 }; by.set(l.blockId, b);
    if (l.area > b.most) { b.most = l.area; b.at = labelPoint(l.polygon); }
    b.parts[l.typology] = (b.parts[l.typology] ?? 0) + l.frontage; b.all += l.frontage;
  }
  const kinds = doc.lotMix.typologies.filter((t) => t.share > 0).map((t) => t.id);
  return [...by.values()].filter((b) => b.all > 0 && Object.keys(b.parts).every((k) => kinds.includes(k))).map((b) => ({ at: b.at, parts: Object.fromEntries(kinds.map((k) => [k, Math.round((100 * (b.parts[k] ?? 0)) / b.all) / 100])) }));
}
/** The project with the programme of its finished plan. The same project where that says nothing new. */
export function withProgramme(doc: Doc, f: Pick<FabricResult, 'lots' | 'shares'> | null | undefined): Doc {
  if (!f || !doc.blockShares) return doc;
  const held = programmeAsked(doc), blocks = f.shares ?? (held.length ? [...held] : sharesIn(doc, f)); if (!blocks.length) return doc;
  const next: BlockProgramme = { mix: mixMark(doc), again: doc.programme?.again ?? 0, blocks };
  return JSON.stringify(next) === JSON.stringify(doc.programme) ? doc : { ...doc, programme: next };
}
/** Whether blocks keep a share of their own. Turned on, they start from the shares of the lots they have. */
export function keepShares(doc: Doc, on: boolean, f: Pick<FabricResult, 'lots' | 'shares'> | null | undefined): Partial<Doc> {
  if (!on) return { blockShares: undefined, programme: undefined };
  return { blockShares: true, programme: withProgramme({ ...doc, blockShares: true }, f).programme };
}
/** The project with every block's share to be decided again. */
export const sharedOutAgain = (doc: Doc): Pick<Doc, 'programme'> => ({ programme: { mix: mixMark(doc), again: (doc.programme?.again ?? 0) + 1, blocks: [] } });

/** What a file says. A block with a part that does not read is shared out again, as a new one is. */
export function cleanProgramme(raw: unknown): BlockProgramme | undefined {
  const r = raw as Partial<BlockProgramme> | null | undefined; if (!r || typeof r.mix !== 'string' || !Array.isArray(r.blocks)) return undefined;
  const blocks = r.blocks.flatMap((b: Partial<BlockShare> | null) => {
    const parts = b?.parts && typeof b.parts === 'object' ? Object.entries(b.parts) : [], sum = parts.reduce((n, [, v]) => n + (num(v) ? v : NaN), 0);
    return b && num(b.at?.x) && num(b.at?.y) && parts.every(([, v]) => num(v) && v >= 0) && sum > 0 ? [{ at: { x: b.at!.x, y: b.at!.y }, parts: Object.fromEntries(parts) }] : [];
  });
  return { mix: r.mix, again: num(r.again) && r.again > 0 ? Math.round(r.again) : 0, blocks };
}
/** The share decided for a block, by a place in it. */
export const shareIn = (given: readonly BlockShare[] | undefined, pieces: readonly { outer: Pt[]; holes: Pt[][] }[]): Record<string, number> | undefined => given?.find((x) => pieces.some((p) => pointInPolygon(x.at, p)))?.parts;
