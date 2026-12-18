import type { Pt } from '../geometry/index.ts';

export interface SnapContext {
  /** Existing nodes to snap to. */
  nodes: readonly Pt[];
  /** Pixels per metre. */
  scale: number;
  tolerancePx: number;
  gridOn: boolean;
  gridStep: number;
  shift: boolean;
  angleStepDeg: number;
  /** Previous node: the origin for angle snapping. */
  anchor?: Pt;
}

export interface SnapResult {
  pt: Pt;
  kind: 'node' | 'angle' | 'grid' | 'none';
  /** Index into `nodes` when kind is 'node'. */
  nodeIndex?: number;
}

const roundTo = (v: number, step: number) => Math.round(v / step) * step;

/**
 * Snap a raw world point. Existing nodes win (within the screen tolerance),
 * then 15 degree angle steps from the anchor while Shift is held, then the grid.
 */
export function snapPoint(raw: Pt, c: SnapContext): SnapResult {
  const tol = c.tolerancePx / c.scale;
  let best = -1;
  let bestD = tol;
  c.nodes.forEach((n, i) => {
    const d = Math.hypot(n.x - raw.x, n.y - raw.y);
    if (d <= bestD) { best = i; bestD = d; }
  });
  if (best >= 0) return { pt: c.nodes[best]!, kind: 'node', nodeIndex: best };

  if (c.shift && c.anchor) {
    const dx = raw.x - c.anchor.x, dy = raw.y - c.anchor.y;
    const len = Math.hypot(dx, dy);
    if (len > 0) {
      const step = (c.angleStepDeg * Math.PI) / 180;
      const a = roundTo(Math.atan2(dy, dx), step);
      const l = c.gridOn ? Math.max(c.gridStep, roundTo(len, c.gridStep)) : len;
      return { pt: { x: c.anchor.x + l * Math.cos(a), y: c.anchor.y + l * Math.sin(a) }, kind: 'angle' };
    }
  }
  if (c.gridOn) return { pt: { x: roundTo(raw.x, c.gridStep), y: roundTo(raw.y, c.gridStep) }, kind: 'grid' };
  return { pt: raw, kind: 'none' };
}

/** A 1-2-5 grid step that lands near the target on-screen spacing. */
export function gridStepFor(scale: number, targetPx: number): number {
  const raw = targetPx / scale;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const m of [1, 2, 5, 10]) if (m * pow >= raw) return m * pow;
  return 10 * pow;
}
