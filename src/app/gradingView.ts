import { pinsNow } from './parcels.ts';
import { drawGrading, type GradingScene } from './drawGrading.ts';
import { useStore } from './store.ts';
import { useUi } from './uiStore.ts';
import type { ViewDrawContext } from './views.ts';

/** The Grading view's drawing: reads the latest grading run from the store each time the canvas redraws. */
export function drawGradingView({ g, view, width, height }: ViewDrawContext): void {
  const s = useStore.getState();
  const result = s.grade.run?.result;
  const fabric = s.sub.fabric;
  if (!result || !fabric) return;
  const scene: GradingScene = {
    result, lots: fabric.lots, show: useUi.getState().gradingShow, selectedLot: s.selection.lot, selectedSpot: s.selection.spot,
    pinnedLots: new Set(pinsNow(s.doc, fabric.lots).filter((p) => p.kind === 'ffe').map((p) => (p as { lotId: string }).lotId)),
    viewport: { w: width, h: height },
    pinnedSpots: s.doc.grading.pins.filter((p) => p.kind === 'spot') as { x: number; y: number }[],
  };
  g.globalAlpha = s.grade.stale ? 0.45 : 1;
  drawGrading(g, scene, view);
  g.globalAlpha = 1;
}
