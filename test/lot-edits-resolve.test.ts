/** Every red piece on the measurement sites can be fixed by hand edits alone, and a drag is worked out within a frame (SPEC Phase 13). */
import { tookLand } from '../src/generators/lots/validity.ts';
import { describe, expect, it } from 'vitest';
import { bounds, closestOnSegment, labelPoint, type Ring } from '../src/geometry/index.ts';
import { besidePairs, NO_HAND_LOTS, type HandLots } from '../src/generators/lots/hand.ts';
import { LotCache } from '../src/generators/lots/index.ts';
import { editLots, type LotEdit, type PieceRef } from '../src/app/lotEdits.ts';
import { previewLots } from '../src/app/lotPreview.ts';
import { computeFabric, type FabricResult } from '../src/app/subdivide.ts';
import { itemsToFix } from '../src/app/panels/ToFixPanel.tsx';
import { fabricRequest } from './fabricChecks.ts';
import { MEASUREMENT_SITES } from './measurementSites.ts';

/** The sites whose plan leaves something to the person, and one with nothing to fix for the timing. */
const SITES = ['suburb', 'curv', 'L', 'narrow', 'h10', 'g10', 'c10', 'gS', 'cS', 'rect', 'trap'];
let n = 0;
const newId = () => `h${++n}`;
const red = (f: FabricResult) => itemsToFix(f).filter((i) => !i.look);
const count = (f: FabricResult) => red(f).length;
const near = (a: Ring, b: Ring) => { const p = bounds(a), q = bounds(b); return p.minX <= q.maxX + 0.5 && p.maxX >= q.minX - 0.5 && p.minY <= q.maxY + 0.5 && p.maxY >= q.minY - 0.5; };

describe('red pieces are fixed by hand', () => {
  const over: Record<string, string[]> = {};
  // One piece of 143 m2 on this site, open to a street, that none of the edits tried here fixes, since sites are read from their own end
  // (2026-12-30, SPEC 26.15, roadmap C42). The lots undone below are picked by their place in the list, so they are other lots than before.
  const LEFT: Record<string, number> = { cS: 1 };
  for (const key of SITES) it(key, () => {
    const layout = MEASUREMENT_SITES.find((s) => s.key === key)!.make(), q = fabricRequest(layout.doc, layout.roads), cache = new LotCache();
    let f = computeFabric({ ...q, hand: NO_HAND_LOTS }, cache), hand: HandLots = NO_HAND_LOTS;
    // The plans themselves leave nothing red now, so some is made: two lots become land with no lot, and one is halved.
    const whole = f.lots.filter((l) => !tookLand(l) && !l.polygon.holes.length);
    hand = { ...hand, cells: [0.2, 0.7].map((t) => ({ id: newId(), ring: whole[Math.floor(whole.length * t)]!.polygon.outer, typology: null })) };
    f = computeFabric({ ...q, hand }, cache);
    const mid = whole[Math.floor(whole.length * 0.45)]!, cut = editLots(f, hand, { kind: 'split-square', of: { lot: mid.id } }, newId);
    if (!('refused' in cut)) { hand = cut.hand; f = computeFabric({ ...q, hand }, cache); }
    expect(count(f)).toBeGreaterThan(1);
    const dead = new Set<string>();
    for (let turn = 0; turn < 30 && count(f); turn++) {
      const i = red(f).find((x) => !dead.has(x.title));
      if (!i) break;
      const of: PieceRef = i.lot ? { lot: i.lot } : { piece: i.piece! }, ring = (i.lot ? f.lots.find((l) => l.id === i.lot)! : f.remnants[i.piece!]!).polygon.outer;
      const beside: PieceRef[] = f.lots.filter((l) => l.id !== i.lot && near(l.polygon.outer, ring)).map((l) => ({ lot: l.id })), types = q.typologies.map((t) => t.id);
      // The corners behind the lot, each brought square to the street from the front corner on its line.
      const l = i.lot ? f.lots.find((x) => x.id === i.lot)! : null, front = l?.lines.filter((x) => x.role === 'front').sort((a, b) => Math.hypot(b.a.x - b.b.x, b.a.y - b.b.y) - Math.hypot(a.a.x - a.b.x, a.a.y - a.b.y))[0];
      const square: LotEdit[] = !l || !front ? [] : l.polygon.outer.flatMap((c) => [front.a, front.b].map((e): LotEdit => { const d = Math.hypot(front.b.x - front.a.x, front.b.y - front.a.y), u = { x: (front.b.x - front.a.x) / d, y: (front.b.y - front.a.y) / d }, s = (c.x - e.x) * u.x + (c.y - e.y) * u.y; return { kind: 'node', at: c, to: { x: c.x - u.x * s, y: c.y - u.y * s } }; }));
      // Width taken from the lot beside it, and a corner brought onto the line between the corners either side of it.
      const slide: LotEdit[] = !l ? [] : besidePairs(f.lots).filter((x) => x.a === l || x.b === l).flatMap(({ a, b, foot }) => { const o = a === l ? b : a, c = labelPoint(l.polygon), e = labelPoint(o.polygon), d = Math.hypot(e.x - c.x, e.y - c.y); return [0.5, 1, 1.7, 2.5].map((m): LotEdit => ({ kind: 'line', of: { lot: l.id }, with: { lot: o.id }, from: foot, to: { x: foot.x + ((e.x - c.x) / d) * m, y: foot.y + ((e.y - c.y) / d) * m } })); });
      const straight: LotEdit[] = !l ? [] : l.polygon.outer.map((c, k, all): LotEdit => ({ kind: 'node', at: c, to: closestOnSegment(c, all[(k + all.length - 1) % all.length]!, all[(k + 1) % all.length]!).pt }));
      const tries: LotEdit[] = [
        ...types.map((typology): LotEdit => ({ kind: 'retype', of, typology })), ...(i.lot ? [{ kind: 'remove', of } as LotEdit] : []),
        ...beside.map((b): LotEdit => ({ kind: 'combine', of: [b, of] })), ...square, ...slide, ...straight,
      ];
      // Two homes left over from a row become a pair: the type of both is changed, one after the other.
      const pairs = i.lot ? beside.flatMap((b) => types.map((typology): LotEdit[] => [{ kind: 'retype', of, typology }, { kind: 'retype', of: b, typology }])) : [];
      const before = count(f), known = new Set(red(f).map((x) => x.title));
      let best: { hand: HandLots; f: FabricResult; left: number } | null = null;
      for (const steps of [...tries.map((e) => [e]), ...pairs]) {
        let g = f, h = hand, ok = true;
        for (const e of steps) { const r = editLots(g, h, e, newId); if ('refused' in r) { ok = false; break; } h = r.hand; g = computeFabric({ ...q, hand: h }, cache); }
        if (!ok) continue;
        const left = count(g);
        if (left < (best?.left ?? before)) best = { hand: h, f: g, left };
        // An edit that fixes this one and spoils nothing else is the one a person would keep.
        if (left < before && red(g).every((x) => known.has(x.title))) break;
      }
      if (best) { hand = best.hand; f = best.f; } else dead.add(i.title);
    }
    const left = over[key] = red(f).map((x) => `${x.title}: ${x.cause}`);
    expect(left.length, left.join('; ')).toBeLessThanOrEqual(LEFT[key] ?? 0);
  }, 200000);
  for (const key of SITES.filter((k) => LEFT[k])) it.fails(`${key}: every one of them, not met now (C42)`, () => expect(over[key]).toEqual([]));
});

describe('a drag', () => {
  it('is worked out within a frame', () => {
    const layout = MEASUREMENT_SITES.find((s) => s.key === 'suburb')!.make(), sub = { fabric: layout.fab, roads: layout.roads }, ms: number[] = [], said: string[] = [];
    for (const { a, b, foot } of besidePairs(layout.fab.lots).slice(0, 60)) {
      const t = performance.now(), r = previewLots(layout.doc, sub, { kind: 'line', of: { lot: a.id }, with: { lot: b.id }, from: foot, to: { x: foot.x + 0.4, y: foot.y + 0.4 } });
      ms.push(performance.now() - t); if ('refused' in r) said.push(r.refused);
    }
    ms.sort((x, y) => x - y);
    expect(said.length).toBeLessThan(10);
    // The budget is one frame at the middle and 50 ms at worst on a quiet machine; the limits here allow for a busy one.
    expect(ms[30]!).toBeLessThan(50);
  }, 60000);
});
