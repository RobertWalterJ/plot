/** The end of a square block where a short street meets a long one (SPEC 7.3). The site is invented. */
import { describe, expect, it } from 'vitest';
import { blocksWithProgram, freshDoc, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { layoutOf } from '../../src/app/subdivide.ts';
import { pt, rect, type Pt } from '../../src/geometry/index.ts';

const SHARES: [string, number[], number][] = [['detached alone', [100, 0, 0], 0], ['townhouses alone', [0, 0, 100], 0], ['a mix, where a pair is kept because squaring it would cost three lots', [40, 30, 30], 2]];
/** Lines of 8 m and more that run at a slant on a site where every street is square. */
const slants = (ring: readonly Pt[]) => ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]!, dx = Math.abs(p.x - q.x), dy = Math.abs(p.y - q.y); return Math.hypot(dx, dy) >= 8 && Math.atan2(Math.min(dx, dy), Math.max(dx, dy)) > Math.PI / 9; }).length;

describe('a square block with streets on three sides', () => {
  it.each(SHARES)('has no lots cut at a slant across its corners: %s', (_, shares, most) => {
    const f = freshDoc(), d = migrateDoc({
      ...f, mode: 'subdivision', boundary: rect(0, 0, 220, 70).outer,
      streets: [...[10, 210].map((x, i) => ({ id: `m${i}`, points: [pt(x, 0), pt(x, 70)], roadClass: 'local' })), { id: 's', points: [pt(10, 60), pt(210, 60)], roadClass: 'local' }],
      lotMix: { ...f.lotMix, typologies: f.lotMix.typologies.map((t) => ({ ...t, share: shares[['detached', 'semi-detached', 'townhouse'].indexOf(t.kind)] ?? 0 })) },
    } as Doc);
    const { fabric } = layoutOf({ ...d, zones: blocksWithProgram(d.zones, d.boundary, layoutOf(d, true).roads.blocks) });
    expect(fabric.lots.length).toBeGreaterThan(12);
    expect(fabric.lots.filter((l) => slants(l.polygon.outer)).length).toBeLessThanOrEqual(most);
    expect(fabric.remnants.filter((r) => !r.use)).toEqual([]);
  }, 60000);
});
