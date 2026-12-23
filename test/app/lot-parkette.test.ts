import { afterEach, describe, expect, it } from 'vitest';
import { polygon, polygonArea, pt } from '../../src/geometry/index.ts';
import type { Lot } from '../../src/generators/lots/index.ts';
import { useStore } from '../../src/app/store.ts';

const before = useStore.getState();
afterEach(() => useStore.setState(before, true));

describe('a lot no house fits, as a parkette', () => {
  it('becomes a park block of the same shape, in one step that can be undone', () => {
    const ring = [pt(0, 0), pt(40, 0), pt(40, 22), pt(0, 22)], lot = { id: 'L1', number: 1, area: 880, polygon: polygon(ring) } as unknown as Lot;
    useStore.setState({ sub: { ...before.sub, fabric: { ...(before.sub.fabric ?? {}), lots: [lot] } as never } });
    const { brief, planned } = useStore.getState().doc;
    useStore.getState().parkFromLot('L1');
    const now = useStore.getState().doc, made = now.planned.at(-1)!;
    expect([now.brief.length, now.planned.length]).toEqual([brief.length + 1, planned.length + 1]);
    expect([made.use, now.brief.at(-1)!.use, now.brief.at(-1)!.area]).toEqual(['park', 'park', 880]);
    expect(polygonArea(polygon([...made.ring]))).toBeCloseTo(880, 6);
    useStore.getState().undo();
    expect(useStore.getState().doc.planned.length).toBe(planned.length);
  });
});
