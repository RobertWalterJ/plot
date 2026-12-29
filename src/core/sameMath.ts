/**
 * Sine, arctangent and the like worked out the same way in every browser (SPEC 26.12).
 *
 * The language leaves the last digit of these to the engine, and engines differ in it: Node, Chrome, Safari and Firefox
 * each give another last digit in a few calls of every hundred. A layout makes thousands of choices between figures that are nearly
 * equal, so a last digit can turn one, and with it a block. Settling each such choice (`steady`, geometry/index.ts) is right
 * where one is found, but proves nothing about those not found. Here the functions themselves are put in terms of adding,
 * multiplying, dividing and square root, which the language does fix to the last digit. `**` is not covered: use it for squares.
 *
 * These stand in for the browser's own functions everywhere on the page, because the polygon library calls those by name and
 * must agree with the layout. So each keeps the whole contract of the function it replaces, not only the part a layout uses:
 * text is read as a number, and an angle past the range the reduction below is exact for goes to the browser's own function,
 * which is right there but may differ in its last digit. No layout comes near that range (test/core/same-math.test.ts).
 *
 * Imported first by the app, its worker and the tests.
 *
 * The series are those of fdlibm: Copyright (C) 1993 by Sun Microsystems, Inc. All rights reserved. Developed at SunSoft, a
 * Sun Microsystems, Inc. business. Permission to use, copy, modify, and distribute this software is freely granted, provided
 * that this notice is preserved.
 */
const S = [-1.66666666666666324348e-1, 8.33333333332248946124e-3, -1.98412698298579493134e-4, 2.75573137070700676789e-6, -2.50507602534068634195e-8, 1.58969099521155010221e-10] as const;
const C = [4.16666666666666019037e-2, -1.38888888888741095749e-3, 2.48015872894767294178e-5, -2.75573143513906633035e-7, 2.08757232129817482790e-9, -1.13596475577881948265e-11] as const;
const A = [3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.11111104054623557880e-1, 9.09088713343650656196e-2, -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.65315727442169155270e-2, 1.62858201153657823623e-2] as const;
/** Half of pi in three parts, for taking whole quarter turns off an angle with nothing lost. */
const HALF = [1.57079632673412561417, 6.07710050630396597660e-11, 2.02226624879595063154e-21] as const, PER_HALF = 6.36619772367581382433e-1;
/** The arctangents of 0.5, 1, 1.5 and infinity, each in two parts. */
const AT = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.57079632679489655800], AT_LOW = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const PI_LOW = 1.2246467991473531772e-16;
/**
 * The largest angle taken apart here (radians): 2^20 quarter turns, over 260,000 turns. The first part of HALF has 33 digits
 * and the count at most 20, so their product is exact. Past that it is not, and the rest would be noise.
 */
export const REACH = 1048576 * (Math.PI / 2);
const own = { sin: Math.sin, cos: Math.cos, tan: Math.tan };
const below = (v: number) => v < 0 || Object.is(v, -0);

/** Sine and cosine of an angle within an eighth of a turn, in two parts. */
const sinOf = (x: number, y: number) => { const z = x * x, v = z * x, r = S[1] + z * (S[2] + z * (S[3] + z * (S[4] + z * S[5]))); return x - ((z * (0.5 * y - v * r) - y) - v * S[0]); };
const cosOf = (x: number, y: number) => { const z = x * x, r = z * (C[0] + z * (C[1] + z * (C[2] + z * (C[3] + z * (C[4] + z * C[5]))))), h = 0.5 * z, w = 1 - h; return w + (((1 - w) - h) + (z * r - x * y)); };
/** An angle less its whole quarter turns: how many (0 to 3), and what is left in two parts. */
function quarter(x: number): [number, number, number] {
  const n = Math.round(x * PER_HALF), t = x - n * HALF[0]; let w = n * HALF[1]; const r = t - w; w = n * HALF[2] - ((t - r) - w);
  const y = r - w; return [((n % 4) + 4) % 4, y, (r - y) - w];
}
export function sin(v: number): number { const x = +v; if (!(Math.abs(x) <= REACH)) return own.sin(x); if (x === 0) return x; const [q, a, b] = quarter(x); return q === 0 ? sinOf(a, b) : q === 1 ? cosOf(a, b) : q === 2 ? -sinOf(a, b) : -cosOf(a, b); }
export function cos(v: number): number { const x = +v; if (!(Math.abs(x) <= REACH)) return own.cos(x); const [q, a, b] = quarter(x); return q === 0 ? cosOf(a, b) : q === 1 ? -sinOf(a, b) : q === 2 ? -cosOf(a, b) : sinOf(a, b); }
export function tan(v: number): number { const x = +v; return !(Math.abs(x) <= REACH) ? own.tan(x) : x === 0 ? x : sin(x) / cos(x); }
export function atan(t: number): number {
  const v = +t; if (v !== v) return NaN;
  const s = below(v) ? -1 : 1; let x = Math.abs(v), k = -1;
  if (x > 1e18) return s * AT[3]!;
  if (x >= 0.4375) { if (x < 0.6875) { k = 0; x = (2 * x - 1) / (2 + x); } else if (x < 1.1875) { k = 1; x = (x - 1) / (x + 1); } else if (x < 2.4375) { k = 2; x = (x - 1.5) / (1 + 1.5 * x); } else { k = 3; x = -1 / x; } }
  const z = x * x, w = z * z, odd = z * (A[0] + w * (A[2] + w * (A[4] + w * (A[6] + w * (A[8] + w * A[10]))))), even = w * (A[1] + w * (A[3] + w * (A[5] + w * (A[7] + w * A[9]))));
  return s * (k < 0 ? x - x * (odd + even) : AT[k]! - ((x * (odd + even) - AT_LOW[k]!) - x));
}
export function atan2(up: number, along: number): number {
  const y = +up, x = +along;
  if (x !== x || y !== y) return NaN;
  if (y === 0) return below(x) ? (below(y) ? -Math.PI : Math.PI) : y;
  if (x === 0) return y < 0 ? -Math.PI / 2 : Math.PI / 2;
  if (!Number.isFinite(x) && !Number.isFinite(y)) return (y < 0 ? -1 : 1) * (x < 0 ? 3 : 1) * (Math.PI / 4);
  const z = atan(Math.abs(y / x));
  return x > 0 ? (y < 0 ? -z : z) : y < 0 ? (z - PI_LOW) - Math.PI : Math.PI - (z - PI_LOW);
}
export const asin = (v: number): number => { const x = +v; return x === 0 ? x : Math.abs(x) === 1 ? x * (Math.PI / 2) : Math.abs(x) < 1 ? atan(x / Math.sqrt((1 - x) * (1 + x))) : NaN; };
export const acos = (v: number): number => { const x = +v; return x === 1 ? 0 : x === -1 ? Math.PI : Math.abs(x) < 1 ? 2 * atan(Math.sqrt((1 - x) / (1 + x))) : NaN; };
const LN2 = [6.93147180369123816490e-1, 1.90821492927058770002e-10] as const, L = [6.666666666666735130e-1, 3.999999999940941908e-1, 2.857142874366239149e-1, 2.222219843214978396e-1, 1.818357216161805012e-1, 1.531383769920937332e-1, 1.479819860511658591e-1] as const;
export function log(t: number): number {
  const v = +t; if (!(v > 0)) return v === 0 ? -Infinity : NaN;
  if (v === Infinity) return v;
  // To between 0.71 and 1.41 by whole halvings or doublings, which lose nothing.
  let x = v, k = 0; while (x > Math.SQRT2) { x /= 2; k++; } while (x < Math.SQRT1_2) { x *= 2; k--; }
  const f = x - 1, s = f / (2 + f), z = s * s, w = z * z, r = w * (L[1] + w * (L[3] + w * L[5])) + z * (L[0] + w * (L[2] + w * (L[4] + w * L[6]))), h = 0.5 * f * f;
  return k * LN2[0] - ((h - (s * (h + r) + k * LN2[1])) - f);
}
/**
 * The length of a vector: the parts scaled by the largest, and their squares added with the lost digits carried along (Kahan).
 * Chrome and Node work it out this way, so for them nothing changes. A plain sum of squares is as good a length, but another
 * last digit in four of ten, and on one test site that alone tipped an even choice and left land with no lot.
 */
export function hypot(...v: number[]): number {
  let most = 0; for (const x of v) { const a = Math.abs(x); if (a > most || a !== a) most = a; }
  if (most === 0 || most === Infinity || most !== most) return v.some((x) => Math.abs(x) === Infinity) ? Infinity : most;
  let sum = 0, lost = 0; for (const x of v) { const n = Math.abs(x) / most, add = n * n - lost, next = sum + add; lost = (next - sum) - add; sum = next; }
  return Math.sqrt(sum) * most;
}

export const SAME_MATH = { sin, cos, tan, atan, atan2, asin, acos, log, hypot } as const;
Object.assign(Math, SAME_MATH);
