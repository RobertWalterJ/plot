import { describe, expect, it } from 'vitest';
import { exportNow, layoutDue } from '../../src/app/exportAction.ts';
import { freshDoc } from '../../src/app/docmodel.ts';
import { useStore } from '../../src/app/store.ts';

describe('exporting right after a change', () => {
  const parking = { ...freshDoc(), mode: 'parking' as const }, streets = { ...freshDoc(), mode: 'subdivision' as const };
  const gen = { status: 'done' as const }, sub = { status: 'done' as const, fabricStatus: 'done' as const };
  it('knows a layout older than the last change, for parking and for a subdivision', () => {
    expect(layoutDue({ doc: parking, gen, sub })).toBe(false);
    expect(layoutDue({ doc: parking, gen: { status: 'running' }, sub })).toBe(true);
    expect(layoutDue({ doc: streets, gen, sub })).toBe(false);
    expect(layoutDue({ doc: streets, gen, sub: { ...sub, fabricStale: true } })).toBe(true);
    // One that stopped on an error is not on its way.
    expect(layoutDue({ doc: streets, gen, sub: { ...sub, fabricStatus: 'error', fabricStale: true } })).toBe(false);
  });
  it('waits for the new layout when asked from the command palette', async () => {
    const site = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 60 }, { x: 0, y: 60 }];
    useStore.setState({ doc: { ...parking, boundary: site }, gen: { status: 'running', result: { options: [{}] } as never } });
    let said = '';
    const asked = exportNow('dxf').then((m) => { said = m; });
    await new Promise((r) => setTimeout(r, 20));
    expect(said).toBe('');
    // The change left nothing to export: that is said only once the redraw ends.
    useStore.setState({ gen: { status: 'done', result: undefined } });
    await asked;
    expect(said).toMatch(/Nothing to export yet/);
  });
});
