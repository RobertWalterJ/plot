/** How settled a stormwater pond is, and the study that supports it (SPEC 6.18). Plot never records a study itself. */
import { centroid, polygon, polygonArea, type Pt, type Ring } from '../geometry/index.ts';

/** How settled a pond is. Water already there is listed apart: it is never a pond on the plan. */
export type PondStanding = 'proposed' | 'reserved' | 'supported';
export const POND_STANDING: Record<PondStanding, { label: string; text: string }> = {
  proposed: { label: 'Proposed facility', text: 'Someone chose this place. No drainage study is recorded for it.' },
  reserved: { label: 'Land set aside, preliminary', text: 'Plot set this land aside. Its place and size are estimates.' },
  supported: { label: 'Supported by a drainage study', text: 'A study is recorded for this place. Plot has not checked the study.' },
};

/** The study that supports a pond where it stands: it says nothing about the pond once it moves or changes size. */
export interface PondStudyRecord { by: string; at: Pt; area: number }
const MOVED = { by: 1, area: 0.01 } as const;
export function cleanStudy(raw: unknown): PondStudyRecord | null {
  const r = raw as Partial<PondStudyRecord> | null | undefined, by = typeof r?.by === 'string' ? r.by.trim().slice(0, 200) : '';
  return r && by && Number.isFinite(r.at?.x) && Number.isFinite(r.at?.y) && typeof r.area === 'number' && r.area > 0 ? { by, at: { x: r.at!.x, y: r.at!.y }, area: r.area } : null;
}
export const studyFor = (ring: Ring, by: string): PondStudyRecord => ({ by: by.trim().slice(0, 200), at: centroid(ring), area: polygonArea(polygon(ring)) });
interface Placed { ring: Ring; study?: PondStudyRecord; keep?: boolean; mark?: 'preferred' | 'unknown' }
const stands = (b: Placed) => { if (!b.study) return false; const c = centroid(b.ring), a = polygonArea(polygon(b.ring)); return Math.hypot(c.x - b.study.at.x, c.y - b.study.at.y) <= MOVED.by && Math.abs(a - b.study.area) <= MOVED.area * b.study.area; };
export function pondStanding(b: Placed, item?: { auto?: true; at?: Pt }): PondStanding {
  if (stands(b)) return 'supported';
  return b.mark !== 'unknown' && (b.keep || (item && !item.auto && item.at)) ? 'proposed' : 'reserved';
}
