/**
 * Blocks the person draws or reshapes (SPEC 6.8). The shape is kept to land that can be a block: inside the site, off
 * the streets and blocks that stay where they are. Pure.
 */
import type { WidthOf } from './streetWidths.ts';
import { bounds, bufferLine, closestOnSegment, difference, intersection, polygon, polygonArea, totalArea, union, type Polygon, type Pt, type Ring } from '../geometry/index.ts';
import { filletPolyline } from '../geometry/alignment.ts';
import { DEFAULTS } from './defaults.ts';
import type { Doc } from './docmodel.ts';
import { BLOCK_LABELS } from './brief.ts';

/** Least size of a drawn block (m2). A drawing tolerance, not a standard. */
const LEAST = 100;

/** Why land with a hole in it cannot be drawn or reserved. A block is kept as one outline, so the hole would be lost and the land in it counted twice. */
export const holed = (what: string, round: readonly string[]): string => `${what} goes all the way round ${round.length ? round.join(' and ') : 'other land'}, and Plot cannot keep land with a hole in it yet. Draw it in two parts, or beside what it goes round.`;

/** The same land in pieces that have no holes: cut straight across each hole, nothing added or lost. For land Plot itself keeps open, which is a list of pieces already. */
export function withoutHoles(p: Polygon): Polygon[] {
  const h = p.holes[0]; if (!h) return [p];
  const at = bounds(h), all = bounds(p.outer), x = (at.minX + at.maxX) / 2, half = (a: number, b: number) => polygon([{ x: a, y: all.minY - 1 }, { x: b, y: all.minY - 1 }, { x: b, y: all.maxY + 1 }, { x: a, y: all.maxY + 1 }]);
  return [half(all.minX - 1, x), half(x, all.maxX + 1)].flatMap((side) => intersection([p], [side]).flatMap(withoutHoles));
}

export interface DrawnBlock {
  ring: Ring;
  /** Part of the drawn shape was cut off. */
  cut: boolean;
  /** Pieces the land it may stand on falls into; the largest is the block. */
  parts: number;
  /** Streets Plot drew that cross it, and blocks it takes the place of. */
  streets: number; over: string[];
}

/** The block a drawn outline makes, or why it makes none. `width`: right-of-way of a street (m). `id`: the block being reshaped. */
export function drawnBlock(doc: Pick<Doc, 'boundary' | 'streets' | 'planned'>, outline: readonly Pt[], width: WidthOf, id?: string): DrawnBlock | string {
  if (outline.length < 3) return 'A block needs at least three corners.';
  // A shape whose sides cross is read as the land it encloses.
  const shape = union([polygon([...outline])]), row = (s: Doc['streets'][number]) => bufferLine(filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), width(s) / 2);
  const others = doc.planned.filter((p) => p.id !== id), stay = [...doc.streets.filter((s) => s.keep).flatMap(row), ...others.filter((p) => p.keep).map((p) => polygon([...p.ring]))];
  const pieces = difference(intersection(shape, [polygon([...doc.boundary])]), stay).sort((a, b) => polygonArea(b) - polygonArea(a)), best: Polygon | undefined = pieces[0];
  if (!best || polygonArea(best) < LEAST) return 'That shape leaves no land for a block: it is outside the site, or on a street or block you kept.';
  if (best.holes.length) {
    const inHole = (p: Polygon) => best.holes.some((h) => totalArea(intersection([p], [polygon([...h])])) > 1);
    return holed('This shape', [...new Set([...others.filter((p) => p.keep && inHole(polygon([...p.ring]))).map((p) => `the ${BLOCK_LABELS[p.use].toLowerCase()} you kept`), ...(doc.streets.some((s) => s.keep && row(s).some(inHole)) ? ['a street you kept'] : [])])]);
  }
  const meets = (p: readonly Polygon[]) => totalArea(intersection(p, [best])) > 1;
  return {
    ring: best.outer, cut: polygonArea(best) < totalArea(shape) - 1, parts: pieces.filter((p) => polygonArea(p) >= LEAST).length,
    streets: doc.streets.filter((s) => !s.keep && meets(row(s))).length, over: others.filter((p) => !p.keep && meets([polygon([...p.ring])])).map((p) => p.id),
  };
}

/** What to tell the person about a drawn block. */
export const drawnNote = (b: DrawnBlock): string => [
  b.cut ? 'The block was cut back to the site and to the streets and blocks you kept.' : '',
  b.parts > 1 ? `They split the shape into ${b.parts} parts. A block is one piece, so the largest was drawn.` : '',
  b.streets ? `${b.streets === 1 ? 'A street crosses' : `${b.streets} streets cross`} this block. Redraw the streets to lay them round it.` : '',
].filter(Boolean).join(' ');

/** An outline without the corners that lie on the straight between their neighbours (m). */
export function straightRing(ring: readonly Pt[], within = 0.05): Ring {
  let out = [...ring];
  for (let i = 0; i < out.length && out.length > 3;) {
    const a = out[(i - 1 + out.length) % out.length]!, b = out[(i + 1) % out.length]!;
    if (closestOnSegment(out[i]!, a, b).dist < within) out = out.filter((_, k) => k !== i); else i++;
  }
  return out;
}
