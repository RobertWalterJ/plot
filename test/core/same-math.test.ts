/** The same figures in every browser (SPEC 26.12): the functions, and that nothing the layout uses goes round them. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { REACH, SAME_MATH } from '../../src/core/sameMath.ts';
import '../../src/geometry/index.ts';
import { MEASUREMENT_SITES } from '../measurementSites.ts';

const files = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : []));
const code = (f: string) => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const bits = (v: number) => { const b = new BigInt64Array(new Float64Array([v]).buffer)[0]!; return b < 0n ? -(b & 0x7fffffffffffffffn) : b; };

describe('the shared functions', () => {
  it('are the ones in use, here and in the app and its worker', () => {
    for (const [k, f] of Object.entries(SAME_MATH)) expect(Math[k as 'sin']).toBe(f);
    for (const f of ['src/app/main.tsx', 'src/app/gen.worker.ts']) expect(code(f).match(/^import .*$/m)![0], f).toContain('core/sameMath.ts');
  });
  it('give the right figure at angles with an exact answer', () => {
    expect([Math.sin(0), Math.cos(0), Math.atan2(0, 1), Math.atan2(0, -1), Math.acos(1), Math.acos(-1), Math.asin(1), Math.hypot(3, 4), Math.hypot(2, 3, 6)]).toEqual([0, 1, 0, Math.PI, 0, Math.PI, Math.PI / 2, 5, 7]);
    expect([Math.atan2(1, 1), Math.atan2(1, 0), Math.atan2(-1, 0), Math.atan2(-1, -1)]).toEqual([Math.PI / 4, Math.PI / 2, -Math.PI / 2, (-3 * Math.PI) / 4]);
    expect([Math.log(1), Math.log(0), Math.log(Math.E), Math.log(-1)]).toEqual([0, -Infinity, 1, NaN]);
    expect([Math.hypot(), Math.hypot(0, 0), Math.hypot(-7), Math.hypot(Infinity, NaN), Math.hypot(1, NaN)]).toEqual([0, 0, 7, Infinity, NaN]);
    expect(Math.hypot(3e200, 4e200) / 5e200).toBeCloseTo(1, 14);
    expect([Math.sin(NaN), Math.acos(1.1), Math.asin(-1.1)]).toEqual([NaN, NaN, NaN]);
  });
  it('keep the whole contract of the functions they replace, past the range a layout uses too', async () => {
    // Sines and cosines to 17 digits from a 1,400-bit calculation, not from any browser.
    const known: [number, number, number][] = [[1e20, -0.64525128526578084421, 0.7639704044417283004], [1e22, -0.85220084976718880177, 0.5232147853951389455], [2 ** 53, -0.84892596481465499956, -0.52851178441308869426], [Number.MAX_VALUE, 0.0049619547891840617905, -0.99998768942655993746]];
    for (const [x, s, c] of known) { expect(Math.sin(x), `sin ${x}`).toBeCloseTo(s, 14); expect(Math.cos(x), `cos ${x}`).toBeCloseTo(c, 14); expect(Math.sin(-x)).toBe(-Math.sin(x)); }
    await fc.assert(fc.property(fc.double({ noNaN: true, noDefaultInfinity: true }), (x) => { const s = Math.sin(x), c = Math.cos(x); expect(Math.abs(s)).toBeLessThanOrEqual(1); expect(Math.abs(c)).toBeLessThanOrEqual(1); expect(Math.abs(s * s + c * c - 1)).toBeLessThan(1e-15); }), { numRuns: 2000 });
    // Nothing shows where the shared functions stop and the browser's take over.
    for (const x of [REACH, -REACH]) for (const d of [-1e-9, 1e-9]) expect(Math.abs(Math.sin(x * (1 + d)) - Math.sin(x) - Math.cos(x) * (x * (1 + d) - x))).toBeLessThan(2e-6);
    // The language reads text, null and nothing as numbers.
    const M = Math as unknown as Record<string, (...a: unknown[]) => number>;
    for (const k of Object.keys(SAME_MATH)) { const two = k === 'atan2' || k === 'hypot'; for (const [odd, plain] of [['0.5', 0.5], [null, 0], [true, 1], [undefined, NaN], ['x', NaN], ['0', 0]] as const) expect(two ? M[k]!(odd, '2') : M[k]!(odd), `${k} ${String(odd)}`).toBe(two ? M[k]!(plain, 2) : M[k]!(plain)); }
    expect([Math.sin(Infinity), Math.cos(-Infinity), Math.tan(Infinity), Math.atan(Infinity), Math.sin(-0), Math.tan(-0), Math.atan2(-0, 1)]).toEqual([NaN, NaN, NaN, Math.PI / 2, -0, -0, -0]);
    expect(Object.keys(Math)).toEqual([]);
  });
  it('are asked nothing near the end of their range by a layout', () => {
    // An angle is a direction or a turn. If a layout ever passes a large one, two browsers may part there: this says so first.
    let most = 0; const kept = { sin: Math.sin, cos: Math.cos, tan: Math.tan };
    try { for (const k of ['sin', 'cos', 'tan'] as const) Math[k] = (x) => { most = Math.max(most, Math.abs(x)); return kept[k](x); }; MEASUREMENT_SITES.find((s) => s.key === 'rect')!.make({ lanes: true }); } finally { Object.assign(Math, kept); }
    expect(most).toBeGreaterThan(1); expect(most).toBeLessThan(100); expect(REACH).toBeGreaterThan(1e6);
  }, 60000);
  it('undo one another to the last few digits, over every angle a plan has', () => {
    for (let i = -2000; i <= 2000; i++) {
      const a = i * 0.0015707 + 1e-4, s = Math.sin(a), c = Math.cos(a);
      expect(Math.abs(s * s + c * c - 1)).toBeLessThan(5e-16);
      if (Math.abs(a) < Math.PI) expect(Math.abs(Math.atan2(s, c) - a)).toBeLessThan(1e-15);
      expect(Math.abs(Math.acos(c) - Math.abs(a))).toBeLessThan(Math.abs(s) > 1e-2 ? 1e-13 : 1e-11);
      expect(Math.abs(Math.tan(a) * c - s)).toBeLessThan(1e-15);
    }
  });
  it('give these figures to the last digit, whatever runs them', () => {
    // Worked out once. A change in any of them means that plans will differ from saved ones.
    expect([Math.sin(1.1), Math.cos(2.3), Math.atan2(3.7, -1.9), Math.acos(0.31), Math.hypot(1.1, 2.7)].map((v) => bits(v).toString(16))).toMatchInlineSnapshot(`
      [
        "3fec84c54c2d6338",
        "-3fe5522217302fe0",
        "40005c8fd490a0bc",
        "3ff416f37ae00439",
        "400752e50db3a3a2",
      ]
    `);
  });
});

describe('the layout code', () => {
  it('uses no other function whose last digit is left to the browser', () => {
    const found = ['src/geometry', 'src/generators', 'src/principles', 'src/core', 'src/rules'].flatMap(files).flatMap((f) => [...code(f).matchAll(/Math\.(exp|expm1|log2|log10|log1p|pow|cbrt|sinh|cosh|tanh|asinh|acosh|atanh)\b|\*\* (?![23]\b|z\b|t\.z\b|r\.k\b)\S+/g)].map((m) => `${f}: ${m[0]}`));
    expect(found).toEqual([]);
  });
});
