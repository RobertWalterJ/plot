/**
 * Free space for the words on a plan sheet, so that no label is written over another. A label asks for the first of its
 * possible positions that is clear of every label already on the sheet. Street names and widths also keep out of junctions
 * and off centrelines. Pure, and the same plan always gives the same positions.
 */
import type { Pt } from '../geometry/index.ts';
import { textWidth, type TextAlign, type TextEntity } from './drawing.ts';
import { placeAlong } from './cogo.ts';
import type { Sheet } from './sheet.ts';

type Quad = readonly [Pt, Pt, Pt, Pt];
/** Label drafting settings, not standards: clear space round a label as a share of its text height, how many positions a street is searched at, and how much longer a run must be to be preferred to one nearer the middle. */
const LABEL = { pad: 0.25, stations: 160, longer: 1.05, touch: 1e-3 } as const;

/** The rectangle a line of text covers, with a little clear space round it. */
export function textBox(at: Pt, text: string, height: number, rotation = 0, align: TextAlign = 'center', pad: number = LABEL.pad): Quad {
  const w = textWidth(text, height), r = (rotation * Math.PI) / 180, p = pad * height;
  const u = { x: Math.cos(r), y: Math.sin(r) }, v = { x: -u.y, y: u.x };
  const s = align === 'center' ? -w / 2 : align === 'right' ? -w : 0;
  const q = (a: number, b: number): Pt => ({ x: at.x + u.x * a + v.x * b, y: at.y + u.y * a + v.y * b });
  return [q(s - p, -p), q(s + w + p, -p), q(s + w + p, height + p), q(s - p, height + p)];
}

/** Whether two rectangles at any angle share ground (a segment is a rectangle with no width). */
export function boxesMeet(a: readonly Pt[], b: readonly Pt[]): boolean {
  for (const q of [a, b]) for (let i = 0; i < Math.min(2, q.length); i++) {
    const s = q[i]!, e = q[(i + 1) % q.length]!, x = e.x - s.x, y = e.y - s.y, l = Math.hypot(x, y);
    if (l < 1e-12) continue;
    // A segment is also tested across its own direction.
    for (const n of q.length === 2 ? [{ x: x / l, y: y / l }, { x: -y / l, y: x / l }] : [{ x: x / l, y: y / l }]) {
      let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
      for (const p of a) { const k = p.x * n.x + p.y * n.y; if (k < a0) a0 = k; if (k > a1) a1 = k; }
      for (const p of b) { const k = p.x * n.x + p.y * n.y; if (k < b0) b0 = k; if (k > b1) b1 = k; }
      if (a1 <= b0 + LABEL.touch || b1 <= a0 + LABEL.touch) return false;
    }
  }
  return true;
}

export class LabelRoom {
  private readonly cells = new Map<string, Quad[]>();
  private readonly cell: number;
  /** Starts with every label already on the sheet. */
  constructor(s: Sheet, cellMm = 12) {
    this.cell = s.mm(cellMm);
    for (const e of s.drawing.entities) if (e.kind === 'text') this.take(boxOf(e));
  }
  private *near(q: Quad): Generator<string> {
    const xs = q.map((p) => p.x), ys = q.map((p) => p.y), c = this.cell;
    for (let i = Math.floor(Math.min(...xs) / c); i <= Math.floor(Math.max(...xs) / c); i++) for (let j = Math.floor(Math.min(...ys) / c); j <= Math.floor(Math.max(...ys) / c); j++) yield `${i}:${j}`;
  }
  take(q: Quad): void { for (const k of this.near(q)) { const l = this.cells.get(k); if (l) l.push(q); else this.cells.set(k, [q]); } }
  free(q: Quad): boolean { for (const k of this.near(q)) if (this.cells.get(k)?.some((o) => boxesMeet(o, q))) return false; return true; }
  /** The first of the positions with free space, or the first of all where none has. The space is taken. */
  place<T extends { box: Quad }>(positions: readonly T[]): T {
    const best = positions.find((p) => this.free(p.box)) ?? positions[0]!;
    this.take(best.box);
    return best;
  }
}
const boxOf = (t: TextEntity) => textBox(t.at, t.text, t.height, t.rotation, t.align, 0);

interface Station { at: Pt; dir: Pt; s: number }
function stations(line: readonly Pt[]): { list: Station[]; length: number } {
  let length = 0;
  for (let i = 1; i < line.length; i++) length += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y);
  const list: Station[] = [], step = length / LABEL.stations;
  if (!(step > 0)) return { list, length };
  let run = 0, k = 0.5;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, l = Math.hypot(b.x - a.x, b.y - a.y);
    for (; k * step <= run + l && k < LABEL.stations; k++) { const t = (k * step - run) / l; list.push({ at: { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, dir: { x: (b.x - a.x) / l, y: (b.y - a.y) / l }, s: k * step }); }
    run += l;
  }
  return { list, length };
}

const distTo = (p: Pt, line: readonly Pt[]) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!, b = line[i]!, x = b.x - a.x, y = b.y - a.y, l = x * x + y * y || 1, t = Math.max(0, Math.min(1, ((p.x - a.x) * x + (p.y - a.y) * y) / l));
    best = Math.min(best, Math.hypot(p.x - a.x - t * x, p.y - a.y - t * y));
  }
  return best;
};
const crosses = (q: Quad, line: readonly Pt[]) => line.some((p, i) => i > 0 && boxesMeet([line[i - 1]!, p], q));

export interface LabelStreet { centreline: readonly Pt[]; width: number }
export interface StreetLabel { name: { at: Pt; rotation: number }; width: { at: Pt; rotation: number } }

/**
 * Where a street's name and width go: along the centreline, on a stretch between junctions, clear of the centrelines and of
 * every label already there, the width under the name.
 */
export function streetLabels(
  s: Sheet, room: LabelRoom, streets: readonly LabelStreet[],
  o: { name: (i: number) => string; height: number; gap: number; width: { text: (w: number) => string; height: number } },
): (StreetLabel | null)[] {
  return streets.map((st, i) => {
    const { list, length } = stations(st.centreline);
    if (!list.length) return null;
    const others = streets.filter((_, j) => j !== i);
    const text = o.name(i), wide = o.width.text(st.width), wh = o.width.height;
    const along = (q: Station, side: 'above' | 'below', height: number) => placeAlong({ x: q.at.x - q.dir.x, y: q.at.y - q.dir.y }, { x: q.at.x + q.dir.x, y: q.at.y + q.dir.y }, { side, gap: o.gap, height });
    const boxes = (q: Station): Quad[] => {
      const n = along(q, 'above', o.height), w = along(q, 'below', wh);
      return [textBox(n.at, text, o.height, n.rotation), textBox(w.at, wide, wh, w.rotation)];
    };
    const inJunction = (b: Quad) => others.some((r) => crosses(b, r.centreline) || b.some((p) => distTo(p, r.centreline) < r.width / 2));
    /** Good positions from the strictest wish to the loosest: a street too short for its name still gets one. */
    const wishes: ((q: Station) => boolean)[] = [
      (q) => boxes(q).every((b) => room.free(b) && !inJunction(b) && !crosses(b, st.centreline)),
      (q) => boxes(q).every((b) => room.free(b) && !inJunction(b)),
      (q) => boxes(q).every((b) => room.free(b) && !others.some((r) => crosses(b, r.centreline))),
      (q) => boxes(q).every((b) => room.free(b)),
    ];
    const mid = length / 2;
    const pick = (): Station => {
      for (const ok of wishes) {
        const runs: Station[][] = [];
        let open = false;
        for (const q of list) { const good = ok(q); if (good) { if (open) runs[runs.length - 1]!.push(q); else runs.push([q]); } open = good; }
        if (!runs.length) continue;
        const most = Math.max(...runs.map((r) => r.length));
        const from = (r: Station[]) => Math.abs(r[(r.length - 1) >> 1]!.s - mid);
        const run = runs.filter((r) => r.length * LABEL.longer >= most).sort((a, b) => from(a) - from(b) || a[0]!.s - b[0]!.s)[0]!;
        return run[(run.length - 1) >> 1]!;
      }
      return list[list.length >> 1]!;
    };
    const q = pick(), n = along(q, 'above', o.height);
    for (const b of boxes(q)) room.take(b);
    const w = along(q, 'below', wh);
    return { name: { at: n.at, rotation: n.rotation }, width: { at: w.at, rotation: w.rotation } };
  });
}
