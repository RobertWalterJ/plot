/**
 * The survey review as the project keeps it (SPEC section 21.4): constraints
 * in project metres, the person's status choices, the global ignore switch
 * and the PDF checklist. Pure edits and a sanitiser for saved projects.
 */
import type { Polygon, Pt } from '../geometry/index.ts';
import {
  CONSTRAINT_KINDS, CONSTRAINT_STATUSES,
  type ConstraintGeometry, type ConstraintStatus, type PdfChecklistItem, type PdfItemState, type StatusChoice, type SurveyConstraint, type SurveyReviewState,
} from './types.ts';

export function newSurveyState(fileName: string, source: 'dxf' | 'pdf', constraints: SurveyConstraint[], checklist: PdfChecklistItem[] = [], note?: string): SurveyReviewState {
  return { fileName, source, constraints, choices: {}, ignoreAll: false, checklist, ...(note ? { note } : {}) };
}

/** What a constraint's status is now, ignoring the global switch. */
export function choiceOf(state: SurveyReviewState, c: SurveyConstraint): StatusChoice {
  return state.choices[c.id] ?? { status: c.defaultStatus };
}

/** What the checks use: with the global switch on, every constraint is ignored. */
export function effectiveChoice(state: SurveyReviewState, c: SurveyConstraint): StatusChoice {
  return state.ignoreAll ? { status: 'ignore', reason: state.choices[c.id]?.reason } : choiceOf(state, c);
}

export function setChoice(state: SurveyReviewState, id: string, status: ConstraintStatus, reason?: string): SurveyReviewState {
  const c = state.constraints.find((x) => x.id === id);
  if (!c) return state;
  const choices = { ...state.choices };
  const why = reason?.trim() || undefined;
  if (status === c.defaultStatus && !why) delete choices[id]; else choices[id] = { status, ...(why ? { reason: why } : {}) };
  return { ...state, choices };
}

export const setIgnoreAll = (state: SurveyReviewState, ignoreAll: boolean): SurveyReviewState => ({ ...state, ignoreAll });

export const setChecklistState = (state: SurveyReviewState, id: string, to: PdfItemState): SurveyReviewState => ({
  ...state, checklist: state.checklist.map((i) => (i.id === id ? { ...i, state: to } : i)),
});

export function statusCounts(state: SurveyReviewState): Record<ConstraintStatus, number> {
  const out: Record<ConstraintStatus, number> = { respect: 0, needsDocumentation: 0, ignore: 0 };
  for (const c of state.constraints) out[effectiveChoice(state, c).status]++;
  return out;
}

const mapPt = (p: Pt, f: (p: Pt) => Pt): Pt => f(p);
const mapPoly = (p: Polygon, f: (p: Pt) => Pt): Polygon => ({ outer: p.outer.map((q) => mapPt(q, f)), holes: p.holes.map((h) => h.map((q) => mapPt(q, f))) });

export function transformGeometry(g: ConstraintGeometry | null, f: (p: Pt) => Pt): ConstraintGeometry | null {
  if (!g) return null;
  return g.type === 'polygon' ? { type: 'polygon', polygon: mapPoly(g.polygon, f) } : { type: 'line', points: g.points.map((p) => mapPt(p, f)), ...(g.width ? { width: g.width } : {}) };
}

/** Move every constraint to another coordinate frame (reproject, then shift to the project origin). */
export const transformConstraints = (cs: readonly SurveyConstraint[], f: (p: Pt) => Pt): SurveyConstraint[] =>
  cs.map((c) => ({ ...c, geometry: transformGeometry(c.geometry, f) }));

// ---- saved projects -----------------------------------------------------------------------------

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const isPt = (p: unknown): p is Pt => !!p && typeof p === 'object' && finite((p as Pt).x) && finite((p as Pt).y);
const isRing = (r: unknown): r is Pt[] => Array.isArray(r) && r.every(isPt);

function sanitiseGeometry(g: unknown): ConstraintGeometry | null {
  if (!g || typeof g !== 'object') return null;
  const o = g as { type?: string; polygon?: Polygon; points?: unknown; width?: unknown };
  if (o.type === 'polygon' && o.polygon && isRing(o.polygon.outer) && o.polygon.outer.length >= 3 && Array.isArray(o.polygon.holes) && o.polygon.holes.every(isRing)) return { type: 'polygon', polygon: { outer: o.polygon.outer, holes: o.polygon.holes } };
  if (o.type === 'line' && isRing(o.points) && o.points.length >= 2) return { type: 'line', points: o.points, ...(finite(o.width) && o.width > 0 ? { width: o.width } : {}) };
  return null;
}

function sanitiseConstraint(raw: unknown): SurveyConstraint | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Partial<SurveyConstraint>;
  if (typeof c.id !== 'string' || !CONSTRAINT_KINDS.includes(c.kind as never) || typeof c.label !== 'string') return null;
  const conf = c.confidence === 'high' || c.confidence === 'low' ? c.confidence : 'medium';
  const status = CONSTRAINT_STATUSES.includes(c.defaultStatus as never) ? (c.defaultStatus as ConstraintStatus) : 'needsDocumentation';
  const s = (c.source ?? {}) as Partial<SurveyConstraint['source']>;
  const str = (v: unknown) => (typeof v === 'string' ? v : undefined);
  return {
    id: c.id, kind: c.kind!, ...(typeof c.subKind === 'string' ? { subKind: c.subKind } : {}), label: c.label, geometry: sanitiseGeometry(c.geometry),
    source: {
      layer: str(s.layer) ?? null, text: str(s.text) ?? null, texts: Array.isArray(s.texts) ? s.texts.filter((t): t is string => typeof t === 'string') : [],
      ...(str(s.instrument) ? { instrument: s.instrument } : {}), ...(str(s.part) ? { part: s.part } : {}), ...(str(s.plan) ? { plan: s.plan } : {}),
    },
    confidence: conf, defaultStatus: status,
    ...(c.encroachment && typeof c.encroachment.subject === 'string' ? { encroachment: { subject: c.encroachment.subject, distance: finite(c.encroachment.distance) ? c.encroachment.distance : null, direction: String(c.encroachment.direction ?? '') } } : {}),
  };
}

function sanitiseChecklistItem(raw: unknown): PdfChecklistItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const i = raw as Partial<PdfChecklistItem>;
  if (typeof i.id !== 'string' || !CONSTRAINT_KINDS.includes(i.kind as never) || typeof i.text !== 'string' || !finite(i.page) || !i.at || !finite(i.at.x) || !finite(i.at.y)) return null;
  const st: PdfItemState = i.state === 'confirmed' || i.state === 'dismissed' ? i.state : 'open';
  return {
    id: i.id, kind: i.kind!, ...(i.subKind ? { subKind: String(i.subKind) } : {}), label: String(i.label ?? ''), text: i.text, page: i.page, at: { x: i.at.x, y: i.at.y }, where: String(i.where ?? ''),
    ...(i.instrument ? { instrument: String(i.instrument) } : {}), ...(i.part ? { part: String(i.part) } : {}), ...(i.plan ? { plan: String(i.plan) } : {}), state: st,
  };
}

/** A saved review, or null when it is missing or not usable. Anything malformed inside is dropped, never trusted. */
export function sanitiseSurveyState(raw: unknown): SurveyReviewState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<SurveyReviewState>;
  const constraints = Array.isArray(r.constraints) ? r.constraints.map(sanitiseConstraint).filter((c): c is SurveyConstraint => !!c) : [];
  const checklist = Array.isArray(r.checklist) ? r.checklist.map(sanitiseChecklistItem).filter((c): c is PdfChecklistItem => !!c) : [];
  if (constraints.length === 0 && checklist.length === 0 && !r.note) return null;
  const ids = new Set(constraints.map((c) => c.id));
  const choices: Record<string, StatusChoice> = {};
  if (r.choices && typeof r.choices === 'object') {
    for (const [id, v] of Object.entries(r.choices)) {
      if (ids.has(id) && v && CONSTRAINT_STATUSES.includes((v as StatusChoice).status)) choices[id] = { status: (v as StatusChoice).status, ...(typeof (v as StatusChoice).reason === 'string' && (v as StatusChoice).reason ? { reason: (v as StatusChoice).reason } : {}) };
    }
  }
  return {
    fileName: typeof r.fileName === 'string' ? r.fileName : 'survey', source: r.source === 'pdf' ? 'pdf' : 'dxf', constraints, choices, ignoreAll: r.ignoreAll === true, checklist,
    ...(typeof r.note === 'string' && r.note ? { note: r.note } : {}),
  };
}
