import { describe, expect, it } from 'vitest';
import { entranceMark, ENTRANCES } from '../../src/drafting/entrances.ts';

describe('door marks', () => {
  const at = { x: 0, y: 0 }, out = { x: 0, y: 1 };
  it('draws each kind of door differently', () => {
    const seen = ENTRANCES.map(({ kind }) => { const m = entranceMark({ at, out, kind }, 1); return [m.solid.length, m.open.length, m.lines.length].join(); });
    expect(new Set(seen).size).toBe(4);
    expect(entranceMark({ at, out }, 1)).toEqual(entranceMark({ at, out, kind: 'principal' }, 1));
  });
  it('points an entrance at the wall and an exit away from it', () => {
    expect(entranceMark({ at, out, kind: 'secondary' }, 2).open[0]![0]).toMatchObject({ x: 0, y: 0 });
    expect(entranceMark({ at, out, kind: 'exit' }, 2).lines[1]![1]!.y).toBeGreaterThan(2);
  });
});
