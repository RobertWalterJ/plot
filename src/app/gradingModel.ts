/**
 * Grading choices kept in the project: the pins (user locks), which grading
 * standards are loaded, and the modelling inputs. None of these is a planning
 * standard: the standards come from the loaded rulesets. Pure.
 */
import type { Pin } from '../grading/index.ts';
import { sanitiseLid, type LidItem } from '../stormwater/lid.ts';

/** The supporting rulesets a grading run reads, as preset ids (rulesets/index.json). */
export const GRADING_STANDARDS: readonly { id: string; label: string; optional?: true }[] = [
  { id: 'toronto-design-criteria-sewers-watermains/grading', label: 'Lot grading criteria' },
  { id: 'toronto-design-criteria-sewers-watermains/stormwater', label: 'Stormwater design' },
  { id: 'toronto-green-standard/water-balance', label: 'Water balance' },
  { id: 'ontario-406-19/excess-soil', label: 'Excess soil' },
  // One city's limits: a precedent anywhere else, so off until the person turns it on.
  { id: 'waterloo-engineering/road-grades', label: 'Road grades (City of Waterloo)', optional: true },
];

export interface GradingSettings {
  pins: Pin[];
  /** Preset ids of the standards loaded for the run. A standard left out is reported as not checked. */
  standardIds: string[];
  /** Modelling inputs (metres, and a ratio). Not standards. */
  gridCell: number;
  ffeAboveGround: number;
  /** Basement floor to first floor height, m. Null leaves the basement rule unapplied. */
  basementFloorToFirstFloor: number | null;
  fillPerCut: number;
  /** Low impact development on the plan (SPEC 19.7), each with the person's own dimensions. */
  lid: LidItem[];
}

export const defaultGrading = (): GradingSettings => ({
  pins: [], standardIds: GRADING_STANDARDS.filter((s) => !s.optional).map((s) => s.id), gridCell: 2, ffeAboveGround: 0, basementFloorToFirstFloor: null, fillPerCut: 1, lid: [],
});

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);

function sanitisePin(p: unknown): Pin | null {
  if (!p || typeof p !== 'object') return null;
  const q = p as Record<string, unknown>;
  if (q.kind === 'ffe' && typeof q.lotId === 'string' && finite(q.z)) return { kind: 'ffe', lotId: q.lotId, z: q.z, ...(typeof q.parcel === 'string' ? { parcel: q.parcel } : {}) };
  if (q.kind === 'spot' && finite(q.x) && finite(q.y) && finite(q.z)) return { kind: 'spot', x: q.x, y: q.y, z: q.z };
  if (q.kind === 'roadStation' && typeof q.roadId === 'string' && finite(q.x) && finite(q.y) && finite(q.z)) return { kind: 'roadStation', roadId: q.roadId, x: q.x, y: q.y, z: q.z };
  return null;
}

/** Fill any missing field from the defaults (older saves, partial edits). */
export function mergeGrading(raw: Partial<GradingSettings> | undefined | null): GradingSettings {
  const b = defaultGrading();
  if (!raw || typeof raw !== 'object') return b;
  return {
    pins: Array.isArray(raw.pins) ? raw.pins.map(sanitisePin).filter((p): p is Pin => p !== null) : [],
    standardIds: Array.isArray(raw.standardIds) ? raw.standardIds.filter((s): s is string => typeof s === 'string') : b.standardIds,
    gridCell: finite(raw.gridCell) && raw.gridCell > 0 ? raw.gridCell : b.gridCell,
    ffeAboveGround: finite(raw.ffeAboveGround) ? raw.ffeAboveGround : b.ffeAboveGround,
    basementFloorToFirstFloor: finite(raw.basementFloorToFirstFloor) && raw.basementFloorToFirstFloor > 0 ? raw.basementFloorToFirstFloor : null,
    fillPerCut: finite(raw.fillPerCut) && raw.fillPerCut > 0 ? raw.fillPerCut : b.fillPerCut,
    lid: sanitiseLid(raw.lid),
  };
}

/** Set or clear the first-floor pin of a lot. */
export function pinFfe(pins: readonly Pin[], lotId: string, z: number | null, parcel?: string): Pin[] {
  const rest = pins.filter((p) => !(p.kind === 'ffe' && (parcel ? p.parcel === parcel : p.lotId === lotId)));
  return z === null ? rest : [...rest, { kind: 'ffe', lotId, z, ...(parcel ? { parcel } : {}) }];
}

const SAME = 0.05;
/** Set or clear a spot-elevation pin at a place (a pin within 5 cm of the place is the same pin). */
export function pinSpot(pins: readonly Pin[], x: number, y: number, z: number | null): Pin[] {
  const rest = pins.filter((p) => !(p.kind === 'spot' && Math.hypot(p.x - x, p.y - y) < SAME));
  return z === null ? rest : [...rest, { kind: 'spot', x, y, z }];
}

export const ffePin = (pins: readonly Pin[], lotId: string) => pins.find((p): p is Extract<Pin, { kind: 'ffe' }> => p.kind === 'ffe' && p.lotId === lotId);
export const spotPin = (pins: readonly Pin[], x: number, y: number) => pins.find((p): p is Extract<Pin, { kind: 'spot' }> => p.kind === 'spot' && Math.hypot(p.x - x, p.y - y) < SAME);
