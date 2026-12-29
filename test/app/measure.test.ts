import { afterEach, describe, expect, it } from 'vitest';
import { measureResult, measureSnap, measureText, newMeasure, ringSegments } from '../../src/app/measure.ts';
import { pickStreet, planMenu } from '../../src/app/contextMenu.ts';
import { handleKey } from '../../src/app/App.tsx';
import { useStore } from '../../src/app/store.ts';
import { useUi } from '../../src/app/uiStore.ts';
import { pt } from '../../src/geometry/index.ts';

const box = [pt(0, 0), pt(40, 0), pt(40, 30), pt(0, 30)];

describe('measuring', () => {
  it('gives a length and bearing for one line, a total for several and an area once closed, either way round', () => {
    expect(measureText({ points: [pt(0, 0), pt(30, 40)], closed: false })).toBe('50.00 m, N 36\u00b052\'12" E');
    expect(measureText({ points: box, closed: false })).toBe('110.00 m in 3 legs');
    for (const points of [box, [...box].reverse()]) {
      expect(measureResult({ points, closed: true }).area).toBeCloseTo(1200, 9);
      expect(measureText({ points, closed: true })).toBe('Area 1,200 m\u00b2, perimeter 140.00 m');
    }
    expect(measureText(newMeasure())).toBe('');
  });

  it('snaps to a corner first, then square to a line, then on it, and leaves a far point alone', () => {
    const segs = ringSegments([box]);
    expect(measureSnap(pt(39.2, 0.5), segs, 1)).toEqual({ pt: pt(40, 0), kind: 'corner' });
    // From inside, the shortest way to the bottom line: a setback.
    expect(measureSnap(pt(12.6, 0.4), segs, 1, pt(12, 8))).toEqual({ pt: pt(12, 0), kind: 'square' });
    expect(measureSnap(pt(20, 0.4), segs, 1, pt(12, 8))).toEqual({ pt: pt(20, 0), kind: 'line' });
    expect(measureSnap(pt(20, 15), segs, 1)).toEqual({ pt: pt(20, 15), kind: 'none' });
  });
});

describe('the plan menu', () => {
  afterEach(() => { useStore.getState().reset(); useUi.setState({ measure: null, context: null, view: 'mockup', step: 1 }); });

  it('offers what applies to the thing under the pointer, and nothing with no site', () => {
    expect(planMenu(pt(0, 0)).items).toEqual([]);
    const st = useStore.getState();
    st.setMode('subdivision'); st.loadSampleSubdivision();
    const street = useStore.getState().doc.streets[0]!;
    const ids = () => planMenu(pt(10, 10)).items.map((i) => i.id);
    expect(ids()).toEqual(['measure', 'add', 'star', 'draw-phase', 'draw-block', 'view', 'fit']);
    useStore.getState().select({ street: street.id });
    expect(planMenu(pt(10, 10)).title).toBe('Street A');
    expect(ids()).toEqual(['class', 'decision', 'delete', 'zoom', 'copy', 'measure', 'add', 'star', 'draw-phase', 'draw-block', 'view', 'fit']);
    planMenu(pt(10, 10)).items.find((i) => i.id === 'measure')!.run!();
    expect(useUi.getState().measure).toEqual(newMeasure([pt(10, 10)]));
    planMenu(pt(10, 10)).items.find((i) => i.id === 'view')!.sub!.find((v) => v.id === 'view-draft-plan')!.run!();
    expect([useUi.getState().view, useUi.getState().step]).toEqual(['draft-plan', 6]);
  });

  it('adds a block where it was asked for, as one step to undo', () => {
    const st = useStore.getState();
    st.setMode('subdivision'); st.loadSampleSubdivision();
    const before = useStore.getState().doc, ring = before.boundary, at = pt(ring.reduce((s, p) => s + p.x, 0) / ring.length, ring.reduce((s, p) => s + p.y, 0) / ring.length);
    planMenu(at).items.find((i) => i.id === 'add')!.sub!.find((i) => i.id === 'add-park')!.run!();
    expect(useStore.getState().doc.brief.map((b) => [b.use, b.count])).toEqual([['park', 1]]);
    expect(useStore.getState().doc.planned).toHaveLength(1);
    useStore.getState().undo();
    expect(useStore.getState().doc).toEqual(before);
  });

  it('finds the street a point is on by its width', () => {
    const roads = [{ id: 'a', centreline: [pt(0, 0), pt(100, 0)], width: 20 }, { id: 'b', centreline: [pt(50, 0), pt(50, 80)], width: 16 }];
    expect(pickStreet(pt(20, 9), roads)).toBe('a');
    expect(pickStreet(pt(51, 40), roads)).toBe('b');
    expect(pickStreet(pt(20, 11), roads)).toBeUndefined();
  });

  it('M starts and stops measuring, Enter finishes, and Esc clears before it stops', () => {
    const key = (k: string) => handleKey({ key: k, target: null, preventDefault() {}, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false } as unknown as KeyboardEvent);
    key('m'); expect(useUi.getState().measure).toBeNull(); // nothing to measure yet
    useStore.getState().setMode('subdivision'); useStore.getState().loadSampleSubdivision();
    key('m'); expect(useUi.getState().measure).toEqual(newMeasure());
    useUi.getState().setMeasure(newMeasure([pt(0, 0), pt(3, 4)]));
    key('Enter'); expect(useUi.getState().measure!.done).toBe(true);
    key('Escape'); expect(useUi.getState().measure!.points).toEqual([]);
    key('Escape'); expect(useUi.getState().measure).toBeNull();
  });
});
