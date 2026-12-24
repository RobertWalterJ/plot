/**
 * How each kind of door is marked on a plan, on screen and on a sheet. No Ontario standard sets these marks, so they
 * follow common site plan practice and every sheet carries them in its legend.
 */
import type { Pt } from '../geometry/index.ts';

/** principal: the main way in, to a lobby, a shop or a house. secondary: another way in. exit: a fire exit, out only. service: double doors for goods, waste or equipment. */
export type EntranceKind = 'principal' | 'secondary' | 'exit' | 'service';
export interface Entrance { at: Pt; out: Pt; kind?: EntranceKind }
export const ENTRANCES: readonly { kind: EntranceKind; label: string }[] = [
  { kind: 'principal', label: 'Principal entrance' }, { kind: 'secondary', label: 'Secondary entrance' }, { kind: 'exit', label: 'Exit only' }, { kind: 'service', label: 'Service double doors' }];

export interface EntranceMark { /** Triangles filled in, and triangles left open. */ solid: Pt[][]; open: Pt[][]; lines: Pt[][] }
/** The mark of a door this far out from the wall. */
export function entranceMark({ at, out, kind = 'principal' }: Entrance, size: number): EntranceMark {
  const p = (d: number, s: number): Pt => ({ x: at.x + (out.x * d - out.y * s) * size, y: at.y + (out.y * d + out.x * s) * size }), none: EntranceMark = { solid: [], open: [], lines: [] };
  if (kind === 'principal') return { ...none, solid: [[p(0, 0), p(1, -0.5), p(1, 0.5)]] };
  if (kind === 'secondary') return { ...none, open: [[p(0, 0), p(1, -0.5), p(1, 0.5)]] };
  if (kind === 'service') return { ...none, solid: [-1, 1].map((k) => [p(0, 0.32 * k), p(0.7, 0.32 * k - 0.3), p(0.7, 0.32 * k + 0.3)]) };
  return { ...none, lines: [[p(0, 0), p(1.2, 0)], [p(0.75, -0.35), p(1.2, 0), p(0.75, 0.35)]] };
}
