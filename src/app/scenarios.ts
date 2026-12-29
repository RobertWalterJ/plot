import { duplicate as dupScenario, snapshot, type Scenario } from '../core/index.ts';
import { DEFAULTS } from './defaults.ts';
import type { Measures } from '../core/scenarios.ts';
import type { PlanKeys } from './finished.ts';
import type { Doc } from './docmodel.ts';
import type { ExportSettings } from './exportPlan.ts';

/** A saved plan, with its figures, where its finished layout is kept, and the version of Plot that laid it out, where it was saved from a finished plan. */
export type SavedScenario = Scenario<Doc> & { measures?: Measures; plan?: PlanKeys; by?: string; /** The aim it was made to follow, and what was changed for it (alternatives.ts). */ aim?: string; changes?: string[];
  /** Why it was kept, in the person's words; the version it was made from; and the sheet and title block settings it was saved with. */
  note?: string; from?: string; exports?: ExportSettings };

/** What the person wants of each measure when plans are compared: more or less of it. */
export type Goals = Record<string, 'more' | 'less'>;
export const cleanGoals = (raw: unknown): Goals => (raw && typeof raw === 'object' ? Object.fromEntries(Object.entries(raw).filter((x): x is [string, 'more' | 'less'] => x[1] === 'more' || x[1] === 'less')) : {});
export function loadGoals(storage: Store | undefined = globalThis.localStorage): Goals { try { return cleanGoals(JSON.parse(storage?.getItem(DEFAULTS.goalsKey) ?? '{}')); } catch { return {}; } }
export function persistGoals(g: Goals, storage: Store | undefined = globalThis.localStorage): void { try { storage?.setItem(DEFAULTS.goalsKey, JSON.stringify(g)); } catch { /* storage full or blocked */ } }

type Store = Pick<Storage, 'getItem' | 'setItem'>;

export function loadScenarios(storage: Store | undefined = globalThis.localStorage): SavedScenario[] {
  try {
    const raw = storage?.getItem(DEFAULTS.scenariosKey);
    if (!raw) return [];
    const d = JSON.parse(raw) as { scenarios?: SavedScenario[] };
    return Array.isArray(d.scenarios) ? d.scenarios.filter((s) => s && typeof s.id === 'string' && typeof s.name === 'string' && s.snapshot) : [];
  } catch {
    return [];
  }
}

export function persistScenarios(list: readonly SavedScenario[], storage: Store | undefined = globalThis.localStorage): boolean {
  try {
    storage?.setItem(DEFAULTS.scenariosKey, JSON.stringify({ v: 1, scenarios: list }));
    return true;
  } catch {
    return false; // The browser's store is full or blocked: the person is told, and the project file still holds them.
  }
}

const uniqueName = (list: readonly SavedScenario[], wanted: string) => {
  const base = wanted.trim() || `Version ${list.length + 1}`;
  if (!list.some((s) => s.name === base)) return base;
  for (let n = 2; ; n++) if (!list.some((s) => s.name === `${base} ${n}`)) return `${base} ${n}`;
};

export const addScenario = (list: readonly SavedScenario[], name: string, doc: Doc, now?: Date): SavedScenario[] =>
  [...list, snapshot(uniqueName(list, name), doc, now)];

export function duplicateScenario(list: readonly SavedScenario[], id: string, now?: Date): SavedScenario[] {
  const s = list.find((x) => x.id === id);
  if (!s) return [...list];
  // A copy is the same plan, so it has the same figures and finished layout.
  const { id: _i, name: _n, savedAt: _s, snapshot: _d, ...rest } = s;
  return [...list, { ...structuredClone(rest), ...dupScenario(s, uniqueName(list, `${s.name} copy`), now), from: s.id }];
}

export const renameScenario = (list: readonly SavedScenario[], id: string, name: string): SavedScenario[] => {
  const others = list.filter((s) => s.id !== id);
  return list.map((s) => (s.id === id && name.trim() ? { ...s, name: uniqueName(others, name) } : s));
};

export const deleteScenario = (list: readonly SavedScenario[], id: string): SavedScenario[] => list.filter((s) => s.id !== id);

/** What two scenarios must share to be compared outright: the same land, the same land that must be kept clear, and the same rules. */
export interface Basis { site: string; rules: string }
export const basisOf = (doc: Doc): Basis => ({
  site: JSON.stringify([doc.boundary, (doc.openSpace ?? []).filter((o) => o.hazard).map((o) => o.ring)]),
  rules: JSON.stringify([doc.zoningId, doc.accessId, doc.engineeringId, Object.entries(doc.settings ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))]),
});
/** How a scenario differs from the first in what it rests on, or null where it does not. */
export const basisNote = (b: Basis, first: Basis): string | null => (b.site !== first.site ? 'Different site' : b.rules !== first.rules ? 'Different rules' : null);
