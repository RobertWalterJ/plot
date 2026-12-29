import { find } from './finished.ts';
import type { SavedScenario } from './scenarios.ts';
import type { FabricResult } from './subdivide.ts';
import type { VersionPlan } from './versionChanges.ts';

/** The finished lots a version was saved with, or null where they are not kept here. */
export async function versionPlan(s: Pick<SavedScenario, 'plan' | 'snapshot'>): Promise<VersionPlan | null> {
  const [fabric, roads] = await Promise.all([find(s.plan?.fabric), find(s.plan?.roads)]);
  return fabric && roads ? { doc: s.snapshot, fabric: fabric.value as FabricResult } : null;
}
