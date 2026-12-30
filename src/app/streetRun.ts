import { polygon, polygonArea, type Pt } from '../geometry/index.ts';
import { outlineProblem } from '../geometry/outline.ts';
import { HIERARCHY } from '../principles/hierarchy.ts';
import type { PatternPreset } from '../principles/presets.ts';
import { curvedStreets, type ProposeDoc } from './pattern.ts';
import { loadCombined, roadClasses } from './rulesets.ts';
import { createRunner } from './runner.ts';

type Drawn = ReturnType<typeof curvedStreets>;
const runner = createRunner();

/**
 * Draw a street layout. On a large site the search takes seconds, so it runs in its own worker and the page stays free
 * to use; a newer request stops the one running. A small site is drawn at once. True when the answer is still to come.
 */
export function drawStreets(doc: ProposeDoc, preset: PatternPreset, presetIds: string[], parentId: string | undefined, only: Pt | undefined, onDrawn: (r: Drawn) => void, onError: (message: string) => void): boolean {
  const wrong = doc.boundary.length ? outlineProblem(doc.boundary) : null;
  if (wrong) { runner.cancel(); onError(wrong.text); return false; }
  if (typeof Worker === 'undefined' || doc.boundary.length < 3 || polygonArea(polygon([...doc.boundary])) <= HIERARCHY.largeSite) {
    runner.cancel();
    onDrawn(curvedStreets(doc, preset, loadCombined(presetIds), roadClasses(presetIds), parentId, only));
    return false;
  }
  runner.run('streets', { doc, patternId: preset.id, presetIds, ...(parentId ? { parentId } : {}), ...(only ? { only } : {}) }, (r) => onDrawn(r.result), onError);
  return true;
}
