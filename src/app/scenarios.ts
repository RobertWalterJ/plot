import { duplicate as dupScenario, snapshot, type Scenario } from '../core/index.ts';
import { DEFAULTS } from './defaults.ts';
import type { Doc } from './docmodel.ts';

export type SavedScenario = Scenario<Doc>;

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

export function persistScenarios(list: readonly SavedScenario[], storage: Store | undefined = globalThis.localStorage): void {
  try {
    storage?.setItem(DEFAULTS.scenariosKey, JSON.stringify({ v: 1, scenarios: list }));
  } catch {
    /* storage full or blocked: scenarios are best effort */
  }
}

const uniqueName = (list: readonly SavedScenario[], wanted: string) => {
  const base = wanted.trim() || `Scenario ${list.length + 1}`;
  if (!list.some((s) => s.name === base)) return base;
  for (let n = 2; ; n++) if (!list.some((s) => s.name === `${base} ${n}`)) return `${base} ${n}`;
};

export const addScenario = (list: readonly SavedScenario[], name: string, doc: Doc, now?: Date): SavedScenario[] =>
  [...list, snapshot(uniqueName(list, name), doc, now)];

export function duplicateScenario(list: readonly SavedScenario[], id: string, now?: Date): SavedScenario[] {
  const s = list.find((x) => x.id === id);
  return s ? [...list, dupScenario(s, uniqueName(list, `${s.name} copy`), now)] : [...list];
}

export const renameScenario = (list: readonly SavedScenario[], id: string, name: string): SavedScenario[] => {
  const others = list.filter((s) => s.id !== id);
  return list.map((s) => (s.id === id && name.trim() ? { ...s, name: uniqueName(others, name) } : s));
};

export const deleteScenario = (list: readonly SavedScenario[], id: string): SavedScenario[] => list.filter((s) => s.id !== id);
