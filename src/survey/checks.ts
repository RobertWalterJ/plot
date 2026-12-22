/**
 * Survey and title constraint checks (SPEC sections 21.5 and 21.13). Pure:
 * given the review state and the elements of a layout (lots, buildings,
 * parking, streets), report what overlaps a respected constraint, by the
 * semantics of 21.13, list the open items, and note what was ignored.
 *
 *  - An easement constrains buildings, not lots: a building over it breaks
 *    the type's limit; a lot over it is burdened (information); a street or
 *    parking over it is an open consent item, unless the person chose to keep
 *    it as open soft landscaping, which a hard surface breaks.
 *  - Conveyed land (reserves, widenings, daylight triangles) is not lot land:
 *    a lot, building or parking over it is a violation.
 *  - A kept right-of-way stays passable: a lot, building or parking stall over
 *    it is a violation; a street meets it.
 *  - A limit line is kept outside: anything but a street over it is a
 *    violation. Its setback distance is a ruleset item; none is assumed.
 *
 * A violation has the usual shape (ruleId, citation, required, provided,
 * delta, geometryRef). The citation is the survey itself, with the instrument
 * where the plan names one. Nothing here has a numeric standard: the amount
 * allowed to overlap is zero, within the repository's 1e-6 tolerance.
 */
// Uses flatbush (ISC). Credited in NOTICE.
import Flatbush from 'flatbush';
import { intersection, polygonArea, type Polygon, type Pt } from '../geometry/index.ts';
import type { Violation } from '../rules/types.ts';
import { boxOf, constraintRegion, lengthInside, pointsOfGeometry, type Box } from './geom.ts';
import { effectiveChoice, treatmentOf, type EffectiveTreatment } from './state.ts';
import { buildingLimit } from './treatments.ts';
import { KIND_LABEL, type ConstraintKind, type PdfChecklistItem, type SurveyConstraint, type SurveyReviewState } from './types.ts';

export type ElementKind = 'lot' | 'building' | 'parking' | 'street';

export interface CheckElement { id: string; kind: ElementKind; label: string; polygon: Polygon }

const ELEMENT_NAME: Record<ElementKind, string> = { lot: 'Lot', building: 'Building', parking: 'Parking', street: 'Street' };

/** Overlaps at or under this are geometry noise, not overlaps: 1e-6 m2 for areas, 1e-6 m for lengths (repository geometry tolerance). */
export const OVERLAP_TOL = 1e-6;

/** Kinds whose land leaves the lots when conveyed. */
export const CONVEYED_KINDS: readonly ConstraintKind[] = ['reserve', 'road-widening'];

export interface SurveyViolation extends Violation {
  constraintId: string;
  elementKind: ElementKind;
}

export interface OpenItem {
  /** A constraint id, or a PDF checklist id. */
  id: string;
  label: string;
  reason: 'needs-documentation' | 'no-geometry' | 'pdf-trace-or-confirm' | 'consent' | 'release' | 'through-way';
  detail: string;
}

export interface IgnoredItem { id: string; label: string; reason?: string }

/** A lot or block over an easement: information, shown as "subject to easement" (SPEC 21.13). */
export interface BurdenedItem { constraintId: string; elementId: string; label: string; area: number }

export interface SurveyCheck {
  ignoreAll: boolean;
  violations: SurveyViolation[];
  openItems: OpenItem[];
  ignored: IgnoredItem[];
  burdened: BurdenedItem[];
  /** Constraints released by a registered release: out of the checks, still shown on exports as "to be released". */
  toRelease: IgnoredItem[];
  /** Constraints that were checked against the layout (respected, with geometry). */
  checked: number;
}

/** The survey as a citation: the file, layer and instrument where the plan names them. */
export function citationOf(fileName: string, c: SurveyConstraint) {
  const inst = c.instruments ?? (c.source.instrument ? [c.source.instrument] : []);
  const ref = [inst.length ? `instrument${inst.length > 1 ? 's' : ''} ${inst.join(', ')}` : '', c.source.part ? `part ${c.source.part}` : '', c.source.plan ? `plan ${c.source.plan}` : ''].filter(Boolean).join(', ');
  return {
    document: `Survey ${fileName}${c.source.layer ? `, layer ${c.source.layer}` : ''}`,
    clause: ref || 'no instrument or plan reference on the survey',
    text: c.source.texts.length ? c.source.texts.join(' / ') : c.label,
  };
}

export function emptySurveyCheck(): SurveyCheck {
  return { ignoreAll: false, violations: [], openItems: [], ignored: [], burdened: [], toRelease: [], checked: 0 };
}

/** A spatial index over the elements' bounding boxes, so each constraint only meets the elements near it. */
function indexOf(elements: readonly CheckElement[]): { boxes: (Box | null)[]; search: (b: Box) => number[] } {
  const boxes = elements.map((e) => boxOf(e.polygon.outer));
  const live = boxes.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
  if (!live.length) return { boxes, search: () => [] };
  const fb = new Flatbush(live.length);
  for (const i of live) { const b = boxes[i]!; fb.add(b.minX, b.minY, b.maxX, b.maxY); }
  fb.finish();
  return { boxes, search: (b) => fb.search(b.minX, b.minY, b.maxX, b.maxY).map((k) => live[k]!) };
}

/** What each element kind meets for a constraint under its treatment: a violation, information, a consent item, or nothing. */
type Effect = 'violation' | 'burdened' | 'consent' | null;
function effectOf(c: SurveyConstraint, t: EffectiveTreatment, e: ElementKind): Effect {
  switch (c.kind) {
    case 'easement':
      if (e === 'building') return 'violation';
      if (e === 'lot') return 'burdened';
      return t.treatment === 'keep-soft' ? 'violation' : 'consent';
    case 'right-of-way':
      return e === 'street' ? null : 'violation';
    case 'reserve': case 'road-widening':
      return e === 'street' ? null : 'violation';
    case 'limit-line':
      return e === 'street' ? null : 'violation';
    default:
      return 'violation';
  }
}

function ruleFor(c: SurveyConstraint, t: EffectiveTreatment, e: ElementKind): { ruleId: string; title: string } {
  const name = ELEMENT_NAME[e];
  if (c.kind === 'easement' && e === 'building') {
    const lim = buildingLimit(c.kind, t.type);
    return { ruleId: lim?.ruleId ?? 'survey.easement', title: `${name} on an easement: ${lim ? lim.title.toLowerCase() : 'no building'}${lim && lim.status === 'open-question' ? ' (no standard loaded; open question)' : ''}` };
  }
  if (c.kind === 'easement') return { ruleId: 'survey.easement.keep-soft', title: `${name} hard surface on an easement kept as open soft landscaping` };
  if (CONVEYED_KINDS.includes(c.kind)) return { ruleId: `survey.conveyed.${c.kind}`, title: `${name} on land to be conveyed (${KIND_LABEL[c.kind].toLowerCase()})` };
  if (c.kind === 'right-of-way') return { ruleId: `survey.right-of-way.${t.treatment ?? 'keep-road'}`, title: `${name} blocks a right-of-way kept ${t.treatment === 'keep-through-way' ? 'as a paved through-way' : 'as a road or driveway'}` };
  return { ruleId: `survey.${c.kind}`, title: `${name} overlaps ${KIND_LABEL[c.kind].toLowerCase()} on the survey` };
}

export function checkSurvey(state: SurveyReviewState | null | undefined, elements: readonly CheckElement[]): SurveyCheck {
  if (!state) return emptySurveyCheck();
  const out: SurveyCheck = { ...emptySurveyCheck(), ignoreAll: state.ignoreAll };
  const index = indexOf(elements);
  for (const c of state.constraints) {
    const choice = effectiveChoice(state, c);
    if (choice.status === 'ignore') { out.ignored.push({ id: c.id, label: c.label, ...(choice.reason ? { reason: choice.reason } : {}) }); continue; }
    if (choice.status === 'needsDocumentation') {
      out.openItems.push({ id: c.id, label: c.label, reason: 'needs-documentation', detail: c.source.text ?? (c.source.layer ? `layer ${c.source.layer}` : '') });
      continue;
    }
    const t = treatmentOf(state, c);
    if (t.treatment === 'ignore') { out.ignored.push({ id: c.id, label: c.label, reason: 'treatment set to ignore' }); continue; }
    if (t.treatment === 'release') {
      // Kept respected until the person records that the registered release exists; then out of the checks but still on the exports.
      if (t.released) { out.toRelease.push({ id: c.id, label: c.label, reason: t.released }); continue; }
      out.openItems.push({ id: c.id, label: c.label, reason: 'release', detail: 'Release or relocation by agreement: kept in the checks until the registered release is recorded' });
    }
    if (!c.geometry) { out.openItems.push({ id: c.id, label: c.label, reason: 'no-geometry', detail: `${c.source.text ?? c.label}: no geometry on the survey to check against` }); continue; }
    if (c.kind === 'right-of-way' && t.treatment === 'keep-through-way') {
      out.openItems.push({ id: c.id, label: c.label, reason: 'through-way', detail: 'Kept as a paved through-way: passable and connected to the street network (no standard loaded)' });
    }
    out.checked++;
    overlaps(state.fileName, c, t, elements, index, out);
  }
  if (!state.ignoreAll) {
    for (const i of state.checklist) if (i.state === 'open') out.openItems.push(pdfOpenItem(i));
  }
  return out;
}

const pdfOpenItem = (i: PdfChecklistItem): OpenItem => ({ id: i.id, label: i.label, reason: 'pdf-trace-or-confirm', detail: `${i.text}, page ${i.page}, ${i.where}` });

function overlaps(fileName: string, c: SurveyConstraint, t: EffectiveTreatment, elements: readonly CheckElement[], index: ReturnType<typeof indexOf>, out: SurveyCheck): void {
  const g = c.geometry!;
  const region = constraintRegion(g);
  const gBox = boxOf(pointsOfGeometry(g));
  if (!gBox) return;
  const hasArea = region.length > 0;
  const consent = new Set<ElementKind>();
  for (const i of index.search(gBox).sort((a, b) => a - b)) {
    const e = elements[i]!;
    const effect = effectOf(c, t, e.kind);
    if (!effect) continue;
    let provided = 0;
    let unit: 'm2' | 'm' = 'm2';
    if (hasArea) provided = intersection([e.polygon], region).reduce((sum, p) => sum + polygonArea(p), 0);
    else if (g.type === 'line') { unit = 'm'; provided = lengthInside(g.points, e.polygon); }
    if (provided <= OVERLAP_TOL) continue;
    if (effect === 'burdened') { out.burdened.push({ constraintId: c.id, elementId: e.id, label: e.label, area: provided }); continue; }
    if (effect === 'consent') { consent.add(e.kind); continue; }
    const r = ruleFor(c, t, e.kind);
    out.violations.push({
      ...r, citation: citationOf(fileName, c),
      comparator: 'max', unit, required: 0, provided, delta: provided - 0, geometryRef: e.id,
      constraintId: c.id, elementKind: e.kind,
    });
  }
  for (const k of consent) {
    out.openItems.push({ id: c.id, label: c.label, reason: 'consent', detail: `${ELEMENT_NAME[k]} over the easement: crossing or encroachment agreement needed (holder not known)` });
  }
}

/**
 * The respected constraints as generator inputs (SPEC 21.13): holes in blocks (conveyed land, limit-line areas,
 * rights-of-way kept as through-ways), building-only keep-clear regions (easements and kept rights-of-way), areas
 * kept free of hard surface (easements kept as open soft landscaping), and rights-of-way kept as roads, as
 * fixed street centrelines. Released items (with the release recorded) and ignored ones give nothing.
 */
export interface ConstraintInputs {
  holes: Polygon[];
  buildingKeepClear: Polygon[];
  noHardSurface: Polygon[];
  fixedStreets: { id: string; points: Pt[]; width: number | null }[];
  /** Limit-line areas (top of bank, floodplain, dripline): the holes no street may enter. The others may be crossed (SPEC 21.13). */
  noStreets: Polygon[];
}

export function constraintInputs(state: SurveyReviewState | null | undefined): ConstraintInputs {
  const out: ConstraintInputs = { holes: [], buildingKeepClear: [], noHardSurface: [], fixedStreets: [], noStreets: [] };
  if (!state) return out;
  for (const c of state.constraints) {
    if (!c.geometry || effectiveChoice(state, c).status !== 'respect') continue;
    const t = treatmentOf(state, c);
    if (t.treatment === 'ignore' || (t.treatment === 'release' && t.released)) continue;
    const region = constraintRegion(c.geometry);
    if (c.kind === 'limit-line') out.noStreets.push(...region);
    if (CONVEYED_KINDS.includes(c.kind) || c.kind === 'limit-line') out.holes.push(...region);
    else if (c.kind === 'easement') {
      out.buildingKeepClear.push(...region);
      if (t.treatment === 'keep-soft') out.noHardSurface.push(...region);
    } else if (c.kind === 'right-of-way') {
      out.buildingKeepClear.push(...region);
      // A private road kept as a road stays private land: it is not a public street, so it never joins the street network (22.1).
      if ((t.treatment === 'keep-road' || t.treatment === 'release') && c.subKind !== 'private-road') {
        const line = c.geometry.type === 'line' ? c.geometry.points : centrelineOf(c.geometry.polygon);
        if (line.length >= 2) out.fixedStreets.push({ id: `row-${c.id}`, points: line, width: c.geometry.type === 'line' ? c.geometry.width ?? null : widthAcross(c.geometry.polygon, line) });
      } else out.holes.push(...region);
    } else if (c.kind === 'encroachment' || c.kind === 'possible-unregistered') out.buildingKeepClear.push(...region);
  }
  return out;
}

/** The legacy keep-clear list: every respected area. Kept for callers that only want one list. */
export function respectedRegions(state: SurveyReviewState | null | undefined): Polygon[] {
  if (!state) return [];
  return state.constraints.flatMap((c) => (c.geometry && effectiveChoice(state, c).status === 'respect' ? constraintRegion(c.geometry) : []));
}

/** The middle line of a strip: along its long axis (principal direction of its vertices), through its centroid, over its extent. */
export function centrelineOf(p: Polygon): Pt[] {
  const pts = p.outer;
  if (pts.length < 3) return [];
  const n = pts.length;
  const mx = pts.reduce((s, q) => s + q.x, 0) / n, my = pts.reduce((s, q) => s + q.y, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (const q of pts) { const dx = q.x - mx, dy = q.y - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
  const ang = 0.5 * Math.atan2(2 * sxy, sxx - syy);
  const ux = Math.cos(ang), uy = Math.sin(ang);
  const ts = pts.map((q) => (q.x - mx) * ux + (q.y - my) * uy);
  const lo = Math.min(...ts), hi = Math.max(...ts);
  return [{ x: mx + ux * lo, y: my + uy * lo }, { x: mx + ux * hi, y: my + uy * hi }];
}

/** Width of a strip across its centreline: area over length. */
function widthAcross(p: Polygon, line: Pt[]): number | null {
  const len = Math.hypot(line[1]!.x - line[0]!.x, line[1]!.y - line[0]!.y);
  return len > 0 ? polygonArea(p) / len : null;
}

/** One note per ignored constraint for exported sheets, in the sheet's capitals, then the "to be released" note. Empty when there is nothing to say. */
export function ignoredSheetNotes(state: SurveyReviewState | null | undefined): string[] {
  if (!state || state.constraints.length === 0) return [];
  const ignored = state.constraints.filter((c) => effectiveChoice(state, c).status === 'ignore');
  const released = state.ignoreAll ? [] : state.constraints.filter((c) => { const t = treatmentOf(state, c); return effectiveChoice(state, c).status === 'respect' && t.treatment === 'release' && t.released; });
  const lines: string[] = [];
  if (ignored.length) {
    lines.push(state.ignoreAll
      ? `ALL ${state.constraints.length} SURVEY AND TITLE CONSTRAINTS READ FROM THE SURVEY WERE IGNORED IN THIS LAYOUT, TITLE ITEMS INCLUDED:`
      : `${ignored.length} SURVEY AND TITLE CONSTRAINT${ignored.length === 1 ? ' WAS' : 'S WERE'} IGNORED IN THIS LAYOUT:`);
    for (const c of ignored) {
      const why = effectiveChoice(state, c).reason;
      lines.push(`${c.label.toUpperCase()}${c.source.layer ? ` (LAYER ${c.source.layer.toUpperCase()})` : ''}${why ? `. REASON: ${why.toUpperCase()}` : ''}`);
    }
  }
  for (const c of released) lines.push(`${c.label.toUpperCase()} TO BE RELEASED (RELEASE ${treatmentOf(state, c).released!.toUpperCase()})`);
  return lines;
}
