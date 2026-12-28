import { describe, expect, it } from 'vitest';
import { targetFor } from '../../src/app/ledger.ts';
import { streetFaults, streetRef, withStreetNames } from '../../src/app/streetFaults.ts';
import { freshDoc, type Street } from '../../src/app/docmodel.ts';
import { pt, type Pt } from '../../src/geometry/index.ts';

const st = (id: string, points: Pt[], more: Partial<Street> = {}): Street => ({ id, points, roadClass: 'minor-local', corner: 0, ...more }) as Street;
const doc = (streets: Street[]) => ({ ...freshDoc(), streets });

describe('streets that meet badly are shown with their place (SPEC 6.24)', () => {
  const main = st('s1ab', [pt(0, 0), pt(300, 0)]);
  it('says nothing of a square junction', () => { expect(streetFaults(doc([main, st('s2cd', [pt(100, 0), pt(100, 90)])]))).toEqual([]); });
  it('names the streets as the planner sees them, says what is wrong and where, once', () => {
    const f = streetFaults(doc([main, st('s2cd', [pt(100, 0), pt(100, 90)]), st('s3ef', [pt(200, 0), pt(200, 80), pt(120, 80), pt(196, 92)], { keep: true })]));
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ title: 'Street 3', own: true });
    expect(f[0]!.cause).toContain('turns back on itself');
    expect(Math.hypot(f[0]!.at.x - 120, f[0]!.at.y - 80)).toBeLessThan(1);
  });
  it('turns ids in a check into street names, and leads to the street on the drawing', () => {
    const streets = [main, st('s2cd', [pt(100, 0), pt(100, 90)])];
    expect(withStreetNames('Block depth behind street s2cd: 20.0 m', streets)).toBe('Block depth behind Street 2: 20.0 m');
    expect(withStreetNames('a street with trees', streets)).toBe('a street with trees');
    expect(streetRef('s1ab+s2cd', streets)).toBe('Street 1 and Street 2');
    expect(streetRef('z4:s2cd', streets)).toBe('Block along Street 2');
    expect(streetRef('L4', streets)).toBeNull();
    for (const ref of ['s2cd', 'z4:s2cd']) expect(targetFor(ref, undefined, null, [], streets)).toMatchObject({ kind: 'street', id: 's2cd' });
    expect(targetFor('L4', undefined, null, [], streets)).toBeNull();
  });
});
