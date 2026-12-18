import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { compile, ExprError } from '../../src/rules/expr.ts';

const run = (src: string, scope = {}) => compile(src).run(scope);

describe('expression language', () => {
  it('follows arithmetic precedence', () => {
    expect(run('2 + 3 * 4')).toBe(14);
    expect(run('(2 + 3) * 4')).toBe(20);
    expect(run('-2 * -3')).toBe(6);
    expect(run('10 % 4')).toBe(2);
  });

  it('compares and combines', () => {
    expect(run('a >= 50 && a < 70', { a: 60 })).toBe(true);
    expect(run('a >= 50 && a < 70', { a: 70 })).toBe(false);
    expect(run('!p || q', { p: true, q: false })).toBe(false);
    expect(run("use == 'medical'", { use: 'medical' })).toBe(true);
  });

  it('supports ternaries and the allowed functions', () => {
    expect(run('2.9 + (n > 0 ? 0.3 : 0)', { n: 2 })).toBeCloseTo(3.2, 12);
    expect(run('ceil(x * 5 / 100)', { x: 41 })).toBe(3);
    expect(run('max(1, min(4, 9))')).toBe(4);
  });

  it('reports the identifiers it reads', () => {
    expect([...compile('a + b > c ? a : d').inputs].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('refuses unknown inputs, functions and syntax', () => {
    expect(() => run('missing + 1')).toThrow(ExprError);
    expect(() => run('constructor')).toThrow(/Missing input/);
    expect(() => run('process(1)')).toThrow(/Unknown function/);
    expect(() => run('a.b', { a: 1 })).toThrow(ExprError);
    expect(() => run('1 +')).toThrow(ExprError);
    expect(() => run('1 / 0')).toThrow(/Division by zero/);
    expect(() => run("1 + 'x'")).toThrow(/Expected a number/);
  });

  it('matches JavaScript arithmetic on random inputs', async () => {
    await fc.assert(
      fc.property(fc.double({ min: -1e6, max: 1e6, noNaN: true }), fc.double({ min: -1e6, max: 1e6, noNaN: true }), (a, b) => {
        expect(run('a * 2 + b - a / 4', { a, b })).toBeCloseTo(a * 2 + b - a / 4, 6);
      }),
    );
  });
});
