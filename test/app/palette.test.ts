import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/** CIELAB distances and a Machado-style colour-vision simulation, as in research/design-precedents.md section 4.4. */
const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const MATS: Record<string, number[][]> = {
  protanopia: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deuteranopia: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  tritanopia: [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
};
function lab(rgb: number[]): number[] {
  const [r, g, b] = rgb.map(lin) as [number, number, number];
  const X = (0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047, Y = 0.2126 * r + 0.7152 * g + 0.0722 * b, Z = (0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  return [116 * f(Y) - 16, 500 * (f(X) - f(Y)), 200 * (f(Y) - f(Z))];
}
const as = (h: string, mode: string): number[] => {
  if (mode === 'normal') return lab(hex(h));
  const l = hex(h).map(lin);
  const m = MATS[mode]!;
  return lab(m.map((row) => gam(Math.min(1, Math.max(0, row[0]! * l[0]! + row[1]! * l[1]! + row[2]! * l[2]!)))));
};
const dist = (a: number[], b: number[]) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!);

const css = readFileSync('src/app/styles.css', 'utf8');
function vars(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--(fill-[a-z0-9]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}
const light = vars(css.slice(css.indexOf(':root {'), css.indexOf(":root[data-theme='dark']")));
const dark = vars(css.slice(css.indexOf(":root[data-theme='dark']"), css.indexOf('@media (prefers-color-scheme: dark)')));
const MODES = ['normal', 'protanopia', 'deuteranopia', 'tritanopia'];

function minPair(p: Record<string, string>, keys: string[], mode: string) {
  let min = Infinity, pair = '';
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const d = dist(as(p[keys[i]!]!, mode), as(p[keys[j]!]!, mode));
    if (d < min) { min = d; pair = `${keys[i]}/${keys[j]}`; }
  }
  return { min, pair };
}

describe.each([['light', light], ['dark', dark]] as const)('%s land-use palette', (_name, p) => {
  const residential = ['fill-detached', 'fill-semi', 'fill-town', 'fill-apt'];
  it('has every fill', () => { for (const k of [...residential, 'fill-open', 'fill-parking', 'fill-road', 'fill-walk', 'fill-swm', 'fill-access']) expect(p[k], k).toBeTruthy(); });
  it('keeps every pair of residential types at least 15 apart in CIELAB, and 15 apart under each colour-vision simulation', () => {
    for (const mode of MODES) { const r = minPair(p, residential, mode); expect(r.min, `${mode} ${r.pair}`).toBeGreaterThanOrEqual(15); }
  });
  it('keeps the whole palette distinguishable', () => {
    const all = ['fill-detached', 'fill-semi', 'fill-town', 'fill-apt', 'fill-open', 'fill-swm', 'fill-parking', 'fill-road', 'fill-walk', 'fill-access'];
    expect(minPair(p, all, 'normal').min).toBeGreaterThanOrEqual(10);
    for (const mode of MODES.slice(1)) expect(minPair(p, all, mode).min, mode).toBeGreaterThanOrEqual(6);
  });
  it('orders residential by lightness, pale to dark', () => {
    const L = (h: string) => lab(hex(h))[0]!;
    expect(L(p['fill-detached']!)).toBeGreaterThan(L(p['fill-semi']!));
    expect(L(p['fill-semi']!)).toBeGreaterThan(L(p['fill-town']!));
    expect(L(p['fill-town']!)).toBeGreaterThan(L(p['fill-apt']!));
  });
});

function terVars(block: string): Record<string, string> {
  return Object.fromEntries([...block.matchAll(/--((?:ter-s\d|gr-cut|gr-fill|ter-contour|ter-flow))\s*:\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1]!, m[2]!.toLowerCase()]));
}
const terLight = terVars(css.slice(css.indexOf(':root {'), css.indexOf(":root[data-theme='dark']")));
const terDark = terVars(css.slice(css.indexOf(":root[data-theme='dark']"), css.indexOf('@media (prefers-color-scheme: dark)')));

describe.each([['light', terLight], ['dark', terDark]] as const)('%s terrain and grading palette', (name, p) => {
  const bands = ['ter-s0', 'ter-s1', 'ter-s2', 'ter-s3', 'ter-s4'];
  it('has every colour', () => { for (const k of [...bands, 'gr-cut', 'gr-fill', 'ter-contour', 'ter-flow']) expect(p[k], k).toBeTruthy(); });
  it('orders the slope bands by lightness, one step at a time, and keeps them apart under every colour-vision simulation', () => {
    const L = (h: string) => lab(hex(h))[0]!;
    const ls = bands.map((k) => L(p[k]!));
    const sign = Math.sign(ls[1]! - ls[0]!);
    for (let i = 1; i < ls.length; i++) expect(Math.sign(ls[i]! - ls[i - 1]!), `${name} step ${i}`).toBe(sign);
    for (const mode of MODES) for (let i = 1; i < bands.length; i++) expect(dist(as(p[bands[i - 1]!]!, mode), as(p[bands[i]!]!, mode)), `${mode} ${i}`).toBeGreaterThanOrEqual(9);
  });
  it('keeps cut and fill apart under every colour-vision simulation', () => {
    for (const mode of MODES) expect(dist(as(p['gr-cut']!, mode), as(p['gr-fill']!, mode)), mode).toBeGreaterThanOrEqual(25);
  });
});
