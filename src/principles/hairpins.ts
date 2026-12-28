/**
 * A street that turns back on itself (streetMeetings.ts, doublesBack) opened up: past the place where its two legs are a
 * street corner's room apart, one leg is dropped and the other either ends in a cul-de-sac or is dropped too, and a short
 * street joins them squarely. What is left is a loop, or a loop with a court, that a vehicle can drive and lots can
 * stand along. The one that leaves the most land in reach of a street is taken; where none is sound, nothing changes.
 *
 * Pure functions. The values in HAIRPIN are search settings, not standards.
 */
import { filletPolyline } from '../geometry/alignment.ts';
import { closestOnSegment, lineLength, type Pt } from '../geometry/index.ts';
import type { Centreline } from '../generators/roads/index.ts';
import { badMeetings, doublesBack, type MeetingLine } from './streetMeetings.ts';

export const HAIRPIN = {
  /** The legs are joined where they are this many street widths apart, tried in turn. */
  apart: [2, 2.5, 3],
  /** Step along a leg (m), and the most hairpins opened in one plan. */
  step: 2, most: 4,
  /** Ends this near are one place (m). */
  join: 1.5,
  /** The shortest court left past the join (street widths). */
  court: 1.5,
  /** How far a leg is followed through streets that carry it on, so the rest of the plan is left as it is (street widths). */
  leg: 6,
} as const;

const d = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);
const nearest = (p: Pt, l: readonly Pt[]) => { let best = { dist: Infinity, pt: l[0]!, i: 0 }; for (let i = 0; i + 1 < l.length; i++) { const c = closestOnSegment(p, l[i]!, l[i + 1]!); if (c.dist < best.dist) best = { ...c, i }; } return best; };
/** A line from its start as far as a place on it. */
const upTo = (l: readonly Pt[], q: { pt: Pt; i: number }): Pt[] => { const out = l.slice(0, q.i + 1); return d(out[out.length - 1]!, q.pt) > HAIRPIN.join ? [...out, q.pt] : [...out.slice(0, -1), q.pt]; };

/** A line without the hook at its end where it had begun to turn back. */
function straightEnd(l: readonly Pt[], width: number): Pt[] {
  const out = [...l], way = (a: Pt, b: Pt) => Math.atan2(b.y - a.y, b.x - a.x);
  for (let n = out.length; n > 2; n = out.length) {
    const [a, b, c] = [out[n - 3]!, out[n - 2]!, out[n - 1]!], turn = Math.abs(Math.atan2(Math.sin(way(b, c) - way(a, b)), Math.cos(way(b, c) - way(a, b))));
    if (d(b, c) >= width || (turn < Math.PI / 6 && d(b, c) >= HAIRPIN.join * 4)) break;
    out.pop();
  }
  return out;
}

export interface HairpinInput {
  streets: readonly Centreline[];
  /** Streets on the plan that never change. */
  fixed: readonly MeetingLine[];
  widthOf: (roadClass: string) => number;
  minAngle: number;
  /** False where cul-de-sacs cannot be drawn: the municipality's turning circle is not known. */
  courts: boolean;
  /** Land in reach of the streets, net of them (m2). */
  worth: (streets: readonly Centreline[]) => number;
  /** False where a layout runs a street over land it may not cross. */
  sound: (streets: readonly Centreline[]) => boolean;
}

/** The streets with every hairpin that can be opened opened, and how many were. */
export function openHairpins(q: HairpinInput): { streets: readonly Centreline[]; opened: number } {
  const line = (c: Centreline): MeetingLine => ({ id: c.id, points: c.points, shape: filletPolyline([...c.points], c.corner ?? 0), width: q.widthOf(c.roadClass) });
  const back = (s: readonly Centreline[]) => doublesBack([...q.fixed, ...s.map(line)]), bad = (s: readonly Centreline[]) => badMeetings([...q.fixed, ...s.map(line)], q.minAngle).length;
  let now = q.streets, opened = 0;
  for (; opened < HAIRPIN.most; opened++) {
    const turns = back(now), was = bad(now), worst = turns.length;
    let best: { s: readonly Centreline[]; worth: number } | null = null;
    for (const t of turns) for (const s of ways(now, t.at, t.ids, q)) {
      if (back(s).length >= worst || bad(s) > was || !q.sound(s)) continue;
      const worth = q.worth(s);
      if (!best || worth > best.worth) best = { s, worth };
    }
    if (!best) break;
    now = best.s;
  }
  return { streets: now, opened };
}

/** The ways to open one hairpin. */
function ways(all: readonly Centreline[], at: Pt, ids: readonly string[], q: HairpinInput): Centreline[][] {
  // The street the turn is on, carried on both ways through streets that meet it end to end and nothing else.
  const own = all.find((c) => ids.includes(c.id) && !c.culDeSac);
  if (!own) return [];
  const width = q.widthOf(own.roadClass), used = [own], tip = (p: Pt) => { const on = all.filter((c) => nearest(p, c.points).dist < HAIRPIN.join); return on.length === 2 && q.fixed.every((f) => nearest(p, f.shape).dist >= HAIRPIN.join) ? on.find((c) => !used.includes(c) && !c.culDeSac && [c.points[0]!, c.points[c.points.length - 1]!].some((e) => d(e, p) < HAIRPIN.join)) : undefined; };
  let path: Pt[] = [...own.points];
  const topOf = (l: readonly Pt[]) => l.reduce((b, p, i) => (d(p, at) < d(l[b]!, at) ? i : b), 0);
  for (const side of [1, 0]) for (;;) {
    const k = topOf(path), p = side ? path[path.length - 1]! : path[0]!, next = lineLength(side ? path.slice(k) : path.slice(0, k + 1)) < HAIRPIN.leg * width ? tip(p) : undefined;
    if (!next) break;
    used.push(next);
    const run = d(next.points[0]!, p) < d(next.points[next.points.length - 1]!, p) ? next.points : [...next.points].reverse();
    path = side ? [...path, ...run.slice(1)] : [...[...run].reverse(), ...path.slice(1)];
  }
  const top = topOf(path);
  if (!top || top === path.length - 1) return [];
  const rest = all.filter((c) => !used.includes(c)), corner = Math.max(...used.map((c) => c.corner ?? 0));
  const out: Centreline[][] = [], make = (n: number, points: Pt[], more: Partial<Centreline> = {}): Centreline => ({ ...own, id: `${own.id}h${n}`, points, corner, ...more });
  // Each leg from its far end up to the turn.
  const legs = [path.slice(0, top + 1), path.slice(top).reverse()] as const;
  for (const [keep, cut] of [legs, [legs[1], legs[0]]] as const) for (const k of HAIRPIN.apart) {
    const long = lineLength(cut);
    // The first place, coming back from the turn, where the legs are far enough apart.
    let from: Pt | null = null, to = nearest(keep[0]!, keep), left = 0;
    for (let run = HAIRPIN.step; run < long && !from; run += HAIRPIN.step) {
      let r = run, i = cut.length - 1;
      while (i > 1 && r > d(cut[i]!, cut[i - 1]!)) r -= d(cut[i]!, cut[--i]!);
      const u = Math.min(1, r / (d(cut[i]!, cut[i - 1]!) || 1)), p = { x: cut[i]!.x + (cut[i - 1]!.x - cut[i]!.x) * u, y: cut[i]!.y + (cut[i - 1]!.y - cut[i]!.y) * u }, on = nearest(p, keep);
      if (on.dist >= k * width) { from = p; to = on; left = lineLength(keep) - lineLength(upTo(keep, on)); }
    }
    if (!from || d(to.pt, keep[0]!) < width) continue;
    const link = [...upTo(cut, nearest(from, cut)), to.pt], stem = upTo(keep, to);
    out.push([...rest, make(1, [...stem, ...[...link].reverse().slice(1)])]);
    if (q.courts && left >= HAIRPIN.court * width) out.push([...rest, make(1, stem), make(2, link), make(3, straightEnd([to.pt, ...keep.slice(to.i + 1).filter((p) => d(p, to.pt) > HAIRPIN.join)], width), { culDeSac: true })]);
  }
  return out;
}
