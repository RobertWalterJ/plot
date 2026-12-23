/**
 * Yield choices kept in the project. Starting values are assumptions the
 * person edits, never planning standards: standards come from the rulesets.
 * Pure.
 */
import type { TakeoutKind } from '../yield/index.ts';

export type Triple = { min: number; likely: number; max: number };
export type QuickMethodKind = 'density' | 'fsi' | 'lots';

export interface QuickType { id: string; label: string; category: string; share: number; lotArea: Triple }

/** The Quick yield form, kept so it survives a reload. */
export interface QuickForm {
  /** Parcel area in m2, or null to use the drawn site. */
  areaM2: number | null;
  takeoutPercent: Triple;
  method: QuickMethodKind;
  density: Triple;
  fsi: Triple;
  efficiency: Triple;
  unitArea: Triple;
  mix: QuickType[];
}

export const PARKLAND_POLICIES = ['planning-act', 'toronto'] as const;

export interface YieldSettings {
  /** Takeouts the layout cannot measure (natural heritage, buffers, a school), as percent of the gross area. */
  takeouts: { id: string; kind: TakeoutKind; percent: number }[];
  /** Average gross floor area per unit by unit type (typology kind, or 'apartment'), m2. An assumption. */
  gfaPerUnit: Record<string, number>;
  /** Jobs on the site, if any. */
  jobs: number | null;
  parkland: { policy: (typeof PARKLAND_POLICIES)[number]; path: 'subdivision' | 'site-plan'; alternativeRate: boolean; landValuePerHa: number | null };
  /** One of the density targets in DENSITY_TARGETS, or 'none'. */
  densityTarget: string;
  /** A municipal density to compare with (DENSITY_LIMITS), or 'none'. */
  densityLimit: string;
  quick: QuickForm;
}

const tri = (min: number, likely: number, max: number): Triple => ({ min, likely, max });

export const defaultQuick = (): QuickForm => ({
  areaM2: null,
  takeoutPercent: tri(20, 25, 30),
  method: 'density',
  density: tri(20, 30, 40),
  fsi: tri(0.5, 0.8, 1.2),
  efficiency: tri(0.75, 0.8, 0.85),
  unitArea: tri(60, 75, 90),
  mix: [
    { id: 'detached', label: 'Detached', category: 'single-semi', share: 30, lotArea: tri(280, 340, 400) },
    { id: 'semi', label: 'Semi-detached', category: 'single-semi', share: 20, lotArea: tri(190, 230, 280) },
    { id: 'townhouse', label: 'Townhouse', category: 'multiple-2plus-bed', share: 50, lotArea: tri(130, 160, 200) },
  ],
});

export const defaultYield = (): YieldSettings => ({
  takeouts: [],
  gfaPerUnit: { detached: 190, 'semi-detached': 150, townhouse: 140, apartment: 75 },
  jobs: null,
  parkland: { policy: 'toronto', path: 'subdivision', alternativeRate: false, landValuePerHa: null },
  densityTarget: 'pps2024',
  densityLimit: 'none',
  quick: defaultQuick(),
});

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const triple = (r: unknown, d: Triple): Triple => {
  const t = r as Partial<Triple> | undefined;
  return t && finite(t.min) && finite(t.likely) && finite(t.max) && t.min <= t.likely && t.likely <= t.max ? { min: t.min, likely: t.likely, max: t.max } : d;
};

export function mergeYield(raw: Partial<YieldSettings> | undefined | null): YieldSettings {
  const b = defaultYield();
  if (!raw || typeof raw !== 'object') return b;
  const q = (raw.quick ?? {}) as Partial<QuickForm>;
  const mix = Array.isArray(q.mix) && q.mix.length && q.mix.every((t) => t && typeof t.id === 'string' && typeof t.label === 'string' && typeof t.category === 'string' && finite(t.share))
    ? q.mix.map((t) => ({ id: t.id, label: t.label, category: t.category, share: Math.max(0, t.share), lotArea: triple(t.lotArea, tri(150, 200, 250)) })) : b.quick.mix;
  const method: QuickMethodKind = q.method === 'fsi' || q.method === 'lots' ? q.method : 'density';
  const pk = (raw.parkland ?? {}) as Partial<YieldSettings['parkland']>;
  return {
    takeouts: Array.isArray(raw.takeouts) ? raw.takeouts.filter((t) => t && typeof t.id === 'string' && typeof t.kind === 'string' && finite(t.percent) && t.percent >= 0) : [],
    gfaPerUnit: { ...b.gfaPerUnit, ...Object.fromEntries(Object.entries(raw.gfaPerUnit ?? {}).filter(([, v]) => finite(v) && v > 0)) },
    jobs: finite(raw.jobs) && raw.jobs >= 0 ? raw.jobs : null,
    parkland: {
      policy: pk.policy === 'planning-act' ? 'planning-act' : 'toronto',
      path: pk.path === 'site-plan' ? 'site-plan' : 'subdivision',
      alternativeRate: pk.alternativeRate === true,
      landValuePerHa: finite(pk.landValuePerHa) && pk.landValuePerHa > 0 ? pk.landValuePerHa : null,
    },
    densityTarget: typeof raw.densityTarget === 'string' ? raw.densityTarget : b.densityTarget,
    densityLimit: typeof raw.densityLimit === 'string' ? raw.densityLimit : b.densityLimit,
    quick: {
      areaM2: finite(q.areaM2) && q.areaM2 > 0 ? q.areaM2 : null,
      takeoutPercent: triple(q.takeoutPercent, b.quick.takeoutPercent),
      method,
      density: triple(q.density, b.quick.density),
      fsi: triple(q.fsi, b.quick.fsi),
      efficiency: triple(q.efficiency, b.quick.efficiency),
      unitArea: triple(q.unitArea, b.quick.unitArea),
      mix,
    },
  };
}
