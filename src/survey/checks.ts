/**
 * Survey and title constraint checks (SPEC section 21.5). Pure: given the
 * review state and the elements of a layout (lots, buildings, parking,
 * streets), report where a layout element overlaps a constraint the person
 * has chosen to respect, list the open items, and note what was ignored.
 *
 * A violation has the usual shape (ruleId, citation, required, provided,
 * delta, geometryRef). The citation is the survey itself and the instrument
 * where the plan names one. These are title and survey facts, not by-law
 * standards, so nothing here has a numeric standard: the amount allowed to
 * overlap is zero, within the repository's 1e-6 geometry tolerance.
 */
import { intersection, polygonArea, type Polygon } from '../geometry/index.ts';
import type { Violation } from '../rules/types.ts';
import { boxOf, boxesTouch, constraintRegion, lengthInside, pointsOfGeometry } from './geom.ts';
import { effectiveChoice } from './state.ts';
import { KIND_LABEL, type ConstraintKind, type PdfChecklistItem, type SurveyConstraint, type SurveyReviewState } from './types.ts';

export type ElementKind = 'lot' | 'building' | 'parking' | 'street';

export interface CheckElement { id: string; kind: ElementKind; label: string; polygon: Polygon }

const ELEMENT_NAME: Record<ElementKind, string> = { lot: 'Lot', building: 'Building', parking: 'Parking', street: 'Street' };

/** Overlaps at or under this are geometry noise, not overlaps: 1e-6 m2 for areas, 1e-6 m for lengths (repository geometry tolerance). */
export const OVERLAP_TOL = 1e-6;

/** A street is meant to join a right-of-way or sit on a widening, so these kinds are not checked against streets. */
const STREET_EXEMPT: readonly ConstraintKind[] = ['right-of-way', 'road-widening'];

export interface SurveyViolation extends Violation {
  constraintId: string;
  elementKind: ElementKind;
}

export interface OpenItem {
  /** A constraint id, or a PDF checklist id. */
  id: string;
  label: string;
  reason: 'needs-documentation' | 'no-geometry' | 'pdf-trace-or-confirm';
  detail: string;
}

export interface IgnoredItem { id: string; label: string; reason?: string }

export interface SurveyCheck {
  ignoreAll: boolean;
  violations: SurveyViolation[];
  openItems: OpenItem[];
  ignored: IgnoredItem[];
  /** Constraints that were checked against the layout (respected, with geometry). */
  checked: number;
}

/** The survey as a citation: the file, layer and instrument where the plan names them. */
export function citationOf(fileName: string, c: SurveyConstraint) {
  const ref = [c.source.instrument ? `instrument ${c.source.instrument}` : '', c.source.part ? `part ${c.source.part}` : '', c.source.plan ? `plan ${c.source.plan}` : ''].filter(Boolean).join(', ');
  return {
    document: `Survey ${fileName}${c.source.layer ? `, layer ${c.source.layer}` : ''}`,
    clause: ref || 'no instrument or plan reference on the survey',
    text: c.source.texts.length ? c.source.texts.join(' / ') : c.label,
  };
}

export function emptySurveyCheck(): SurveyCheck {
  return { ignoreAll: false, violations: [], openItems: [], ignored: [], checked: 0 };
}

export function checkSurvey(state: SurveyReviewState | null | undefined, elements: readonly CheckElement[]): SurveyCheck {
  if (!state) return emptySurveyCheck();
  const out: SurveyCheck = { ...emptySurveyCheck(), ignoreAll: state.ignoreAll };
  for (const c of state.constraints) {
    const choice = effectiveChoice(state, c);
    if (choice.status === 'ignore') { out.ignored.push({ id: c.id, label: c.label, ...(choice.reason ? { reason: choice.reason } : {}) }); continue; }
    if (choice.status === 'needsDocumentation') {
      out.openItems.push({ id: c.id, label: c.label, reason: 'needs-documentation', detail: c.source.text ?? (c.source.layer ? `layer ${c.source.layer}` : '') });
      continue;
    }
    if (!c.geometry) { out.openItems.push({ id: c.id, label: c.label, reason: 'no-geometry', detail: `${c.source.text ?? c.label}: no geometry on the survey to check against` }); continue; }
    out.checked++;
    out.violations.push(...overlaps(state.fileName, c, elements));
  }
  if (!state.ignoreAll) {
    for (const i of state.checklist) if (i.state === 'open') out.openItems.push(pdfOpenItem(i));
  }
  return out;
}

const pdfOpenItem = (i: PdfChecklistItem): OpenItem => ({ id: i.id, label: i.label, reason: 'pdf-trace-or-confirm', detail: `${i.text}, page ${i.page}, ${i.where}` });

function overlaps(fileName: string, c: SurveyConstraint, elements: readonly CheckElement[]): SurveyViolation[] {
  const g = c.geometry!;
  const region = constraintRegion(g);
  const gBox = boxOf(pointsOfGeometry(g));
  if (!gBox) return [];
  const out: SurveyViolation[] = [];
  const hasArea = region.length > 0;
  for (const e of elements) {
    if (e.kind === 'street' && STREET_EXEMPT.includes(c.kind)) continue;
    const eBox = boxOf(e.polygon.outer);
    if (!eBox || !boxesTouch(eBox, gBox)) continue;
    let provided = 0;
    let unit: 'm2' | 'm' = 'm2';
    if (hasArea) provided = intersection([e.polygon], region).reduce((sum, p) => sum + polygonArea(p), 0);
    else if (g.type === 'line') { unit = 'm'; provided = lengthInside(g.points, e.polygon); }
    if (provided <= OVERLAP_TOL) continue;
    out.push({
      ruleId: `survey.${c.kind}`,
      title: `${ELEMENT_NAME[e.kind]} overlaps ${KIND_LABEL[c.kind].toLowerCase()} on the survey`,
      citation: citationOf(fileName, c),
      comparator: 'max', unit, required: 0, provided, delta: provided - 0, geometryRef: e.id,
      constraintId: c.id, elementKind: e.kind,
    });
  }
  return out;
}

/** The areas the person respects, as keep-clear polygons. For generators that take exclusions later; none takes them today. */
export function respectedRegions(state: SurveyReviewState | null | undefined): Polygon[] {
  if (!state) return [];
  return state.constraints.flatMap((c) => (c.geometry && effectiveChoice(state, c).status === 'respect' ? constraintRegion(c.geometry) : []));
}

/** One note per ignored constraint for exported sheets, in the sheet's capitals. Empty when nothing was ignored. */
export function ignoredSheetNotes(state: SurveyReviewState | null | undefined): string[] {
  if (!state || state.constraints.length === 0) return [];
  const ignored = state.constraints.filter((c) => effectiveChoice(state, c).status === 'ignore');
  if (ignored.length === 0) return [];
  const lines = [state.ignoreAll
    ? `ALL ${state.constraints.length} SURVEY AND TITLE CONSTRAINTS READ FROM THE SURVEY WERE IGNORED IN THIS LAYOUT:`
    : `${ignored.length} SURVEY AND TITLE CONSTRAINT${ignored.length === 1 ? ' WAS' : 'S WERE'} IGNORED IN THIS LAYOUT:`];
  for (const c of ignored) {
    const why = effectiveChoice(state, c).reason;
    lines.push(`${c.label.toUpperCase()}${c.source.layer ? ` (LAYER ${c.source.layer.toUpperCase()})` : ''}${why ? `. REASON: ${why.toUpperCase()}` : ''}`);
  }
  return lines;
}
