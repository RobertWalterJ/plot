import { useMemo } from 'react';
import { exportSourceFrom } from './exportAction.ts';
import { formalSheet, type FormalSheet, type FormalSheetError } from './sheetViews.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';
import { viewById } from './views.ts';

/** True while a formal sheet view is the active Export view (the mock-up's legend and scale bar give way to the sheet). */
export const useFormalView = (): boolean => useUi((s) => s.step === 6 && !!viewById(s.view).formal);

/** The formal sheet of the active Export view for the current result: null in the mock-up, outside the Export step or with nothing to draft. */
export function useFormalSheet(): FormalSheet | FormalSheetError | null {
  const doc = useStore((s) => s.doc);
  const roads = useStore((s) => s.sub.roads);
  const fabric = useStore((s) => s.sub.fabric);
  const result = useStore((s) => s.gen.result);
  const optionIndex = useStore((s) => s.optionIndex);
  const settings = useStore((s) => s.exportSettings);
  const viewId = useUi((s) => s.view);
  const options = useUi((s) => s.sheetOptions);
  const step = useUi((s) => s.step);
  return useMemo(() => {
    if (viewId === 'mockup' || step !== 6) return null;
    const src = exportSourceFrom(doc, roads, fabric, result?.options[optionIndex] ?? null);
    return formalSheet(viewId, src, settings, options);
  }, [viewId, step, doc, roads, fabric, result, optionIndex, settings, options]);
}
