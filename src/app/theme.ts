/**
 * Light and dark themes. The look lives in CSS custom properties (styles.css);
 * the canvas reads the same properties so the drawing follows the page.
 */
export type ThemePref = 'system' | 'light' | 'dark';
export type Theme = 'light' | 'dark';

const root = () => (typeof document === 'undefined' ? null : document.documentElement);

export function applyTheme(pref: ThemePref): void {
  const el = root();
  if (!el) return;
  if (pref === 'system') el.removeAttribute('data-theme'); else el.setAttribute('data-theme', pref);
}

/** The theme in force now: the chosen one, or the system's. */
export function resolvedTheme(): Theme {
  const el = root();
  const a = el?.getAttribute('data-theme');
  if (a === 'light' || a === 'dark') return a;
  return typeof matchMedia !== 'undefined' && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

/** Canvas colours, read from the CSS custom properties. */
export interface Colours {
  bg: string; ink: string; rule: string; red: string; outline: string; grid: string; faint: string;
  detached: string; semi: string; town: string; apartment: string; parking: string; open: string; walkway: string; road: string; remnant: string; block: string;
  access: string; swm: string;
  /** Shops, and natural land kept as it is (darker than a park). */
  commercial: string; natural: string;
  /** Terrain and grading: contours, flow, ponds, cut, fill. */
  contour: string; flow: string; pond: string; cut: string; fill: string;
  /** Slope bands, flattest first: one hue, lightness carries the order. */
  slope: string[];
  typology: string[];
}

const VARS: [keyof Omit<Colours, 'typology' | 'slope'>, string][] = [
  ['bg', '--bg'], ['ink', '--ink'], ['rule', '--rule'], ['red', '--red'], ['outline', '--outline'], ['grid', '--grid'], ['faint', '--faint'],
  ['detached', '--fill-detached'], ['semi', '--fill-semi'], ['town', '--fill-town'], ['apartment', '--fill-apt'], ['parking', '--fill-parking'],
  ['open', '--fill-open'], ['walkway', '--fill-walk'], ['road', '--fill-road'], ['remnant', '--fill-remnant'], ['block', '--fill-block'],
  ['access', '--fill-access'], ['swm', '--fill-swm'], ['commercial', '--fill-commercial'], ['natural', '--fill-natural'],
  ['contour', '--ter-contour'], ['flow', '--ter-flow'], ['pond', '--ter-pond'], ['cut', '--gr-cut'], ['fill', '--gr-fill'],
];

const cache = new Map<Theme, Colours>();

/** Fallbacks so drawing works where styles are not loaded (unit tests). */
const FALLBACK: Colours = {
  bg: '#ffffff', ink: '#141414', rule: '#e6e6e6', red: '#e0301e', outline: '#141414', grid: '#ececec', faint: '#6b6b6b',
  detached: '#f7e98e', semi: '#f2b134', town: '#d9722a', apartment: '#8c3b30', parking: '#b3afa5', open: '#6fb07f', walkway: '#e3d3a8',
  road: '#eeedea', remnant: '#d8c7c0', block: '#f8f8f6', access: '#5a9bd5', swm: '#a4d8d0', commercial: '#cc5e86', natural: '#3f7d58',
  contour: '#8a6a44', flow: '#1f6fb2', pond: '#1f6fb2', cut: '#c4600a', fill: '#2a73b5',
  slope: ['#eef2f7', '#c6d6e8', '#94b3d4', '#5f8bb8', '#2f5a8c'],
  typology: [],
};

export function colours(): Colours {
  const t = resolvedTheme();
  const hit = cache.get(t);
  if (hit) return hit;
  const el = root();
  const out: Colours = { ...FALLBACK, typology: [], slope: [...FALLBACK.slope] };
  if (el && typeof getComputedStyle !== 'undefined') {
    const cs = getComputedStyle(el);
    for (const [k, v] of VARS) { const x = cs.getPropertyValue(v).trim(); if (x) (out as unknown as Record<string, string>)[k] = x; }
    for (let i = 0; i < 8; i++) { const x = cs.getPropertyValue(`--fill-t${i}`).trim(); if (x) out.typology.push(x); }
    for (let i = 0; i < 5; i++) { const x = cs.getPropertyValue(`--ter-s${i}`).trim(); if (x) out.slope[i] = x; }
  }
  if (!out.typology.length) out.typology = [out.detached, out.semi, out.town, '#cc5e86', '#7b55a3', '#5a9bd5', '#a4d8d0', '#b3afa5'];
  cache.set(t, out);
  return out;
}

/** Forget cached colours (after a theme change or a stylesheet reload). */
export const resetColours = () => cache.clear();

/** Fill for a typology by its position in the mix. */
export const typologyFill = (i: number): string => { const c = colours().typology; return c[i % c.length]!; };

const lumOf = (hex: string): number => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 1;
  const n = parseInt(m[1]!, 16);
  const ch = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
};

/** Dark or light text, whichever has more contrast on this fill (by luminance, not by theme). */
export function readableOn(fill: string): string {
  const L = lumOf(fill);
  const onDark = (L + 0.05) / (lumOf('#141414') + 0.05), onLight = (1.05) / (L + 0.05);
  return onDark >= onLight ? '#141414' : '#ffffff';
}
