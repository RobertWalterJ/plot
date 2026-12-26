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
  });
  it('does not save the old layout from the command palette', async () => {
    const site = [{ x: 0, y: 0 }, { x: 60, y: 0 }, { x: 60, y: 60 }, { x: 0, y: 60 }];
    useStore.setState({ doc: { ...parking, boundary: site }, gen: { status: 'running', result: { options: [{}] } as never } });
    expect(await exportNow('dxf')).toMatch(/being redrawn/);
  });
});
