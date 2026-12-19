/**
 * Survey and title constraint review (SPEC section 21.2). Reads parsed DXF
 * entities (layers, polylines, text with positions) and returns the
 * constraints a plan of survey or topographic survey seems to carry.
 *
 * Detection uses layer names and label text (patterns.ts). A label is tied
 * to the nearest closed or linear shape on a layer of the same kind, or
 * failing that the nearest shape that is not annotation, topography or the
 * property boundary. Everything is a guess with a confidence, shown to the
 * person to confirm. Pure: no UI, no I/O, no planning standards.
 */
import { boundsArea, boxOfEntities, cleanText, firstMatch, grab } from './text.ts';
import { geometryDistance, distanceToPath } from './geom.ts';
import {
  ASSOCIATION_RADIUS_M, BOUNDARY_LAYER, SAME_KIND_REACH_FACTOR, CONTAINMENT_MAX_AREA_SHARE, COVERED_DISTANCE_M, INSTRUMENT_PATTERN, LAYER_RULES, MIN_LABEL_LENGTH,
  METRES_PATTERN, NOT_A_TARGET_LAYER, OFFSET_PATTERN, OVER_PATTERN, PART_PATTERN, PLAN_PATTERN, RESERVE_FALLBACK_WIDTH_M, TEXT_RULES, WIDE_PATTERN,
  type LayerRule,
} from './patterns.ts';
import { pointInRing, polygon, polygonArea, type Pt } from '../geometry/index.ts';
import {
  CONSTRAINT_KINDS, KIND_LABEL,
  type Confidence, type ConstraintGeometry, type ConstraintKind, type ConstraintStatus, type EncroachmentDetail, type SurveyConstraint, type SurveyInput, type SurveyReviewResult,
} from './types.ts';

interface Shape { idx: number; layer: string; pts: Pt[]; closed: boolean; area: number; rule: LayerRule | null }
interface Label { text: string; pos: Pt; layer: string }

interface Draft {
  kind: ConstraintKind;
  subKind?: string;
  shape: Shape | null;
  /** Made from a layer that says what it is. */
  fromLayer: boolean;
  texts: string[];
  /** Distance from the (first) label to the shape (m); null when no label. */
  labelDistance: number | null;
}

/** Kinds that a registered instrument, part or plan reference can belong to. */
const REGISTERED: readonly ConstraintKind[] = ['easement', 'right-of-way', 'reserve', 'road-widening'];

const SUB_LABEL: Record<string, string> = {
  'existing-road': 'Existing right-of-way',
  'private-road': 'Private right-of-way',
  'unopened-road-allowance': 'Unopened road allowance',
  'top-of-bank': 'Top of bank',
  floodplain: 'Floodplain or regulation limit',
  dripline: 'Dripline',
  'utility-corridor': 'Utility corridor',
  watercourse: 'Watercourse',
  fence: 'Fence off the line',
  structure: 'Structure off the line',
};

const ringOf = (pts: Pt[]): Pt[] => {
  const a = pts[0], b = pts[pts.length - 1];
  return pts.length > 3 && a && b && Math.hypot(a.x - b.x, a.y - b.y) < 0.01 ? pts.slice(0, -1) : pts;
};

function shapesOf(input: SurveyInput): Shape[] {
  const out: Shape[] = [];
  let idx = 0;
  for (const e of input.entities) {
    if (e.type !== 'polyline' || e.points.length < 2) continue;
    const first = e.points[0]!, last = e.points[e.points.length - 1]!;
    const repeats = e.points.length >= 4 && Math.hypot(first.x - last.x, first.y - last.y) < 0.01;
    const closed = (e.closed || repeats) && e.points.length >= 3;
    const pts = closed ? ringOf(e.points) : e.points;
    if (closed && pts.length < 3) continue;
    const layer = e.layer || '0';
    out.push({ idx: idx++, layer, pts, closed, area: closed ? polygonArea(polygon(pts)) : 0, rule: firstMatch(LAYER_RULES, layer.toUpperCase()) });
  }
  return out;
}

/** Distance from a label to a shape: 0 when it sits inside a closed strip (not a lot-sized area), else the distance to the edge. */
function labelDistance(l: Label, s: Shape, extentArea: number): number {
  if (s.closed && s.area <= CONTAINMENT_MAX_AREA_SHARE * extentArea && pointInRing(l.pos, s.pts)) return 0;
  return distanceToPath(l.pos, s.pts, s.closed);
}

const eligible = (s: Shape) => !NOT_A_TARGET_LAYER.test(s.layer.toUpperCase()) && !(BOUNDARY_LAYER.test(s.layer.toUpperCase()) && !s.rule?.seed);

function nearest(l: Label, shapes: readonly Shape[], extentArea: number, radius: number): { shape: Shape; d: number } | null {
  let best: { shape: Shape; d: number } | null = null;
  for (const s of shapes) {
    const d = labelDistance(l, s, extentArea);
    if (d <= radius && (!best || d < best.d || (d === best.d && s.idx < best.shape.idx))) best = { shape: s, d };
  }
  return best;
}

const sameGeometry = (a: Shape | null, b: Shape | null) => !!a && !!b && a.idx === b.idx;

function parseDetail(text: string): EncroachmentDetail | undefined {
  const o = OFFSET_PATTERN.exec(text);
  if (o) return { subject: o[1]!, distance: Number(o[2]), direction: o[3]! };
  const v = OVER_PATTERN.exec(text);
  if (v) return { subject: v[1]!, distance: Number(v[2]), direction: 'OVER' };
  return undefined;
}

function widthOf(kind: ConstraintKind, texts: string[]): number | undefined {
  const joined = texts.join(' ').toUpperCase();
  const wide = WIDE_PATTERN.exec(joined);
  if (wide) return Number(wide[1]);
  if (kind === 'reserve') {
    const m = METRES_PATTERN.exec(joined);
    return m ? Number(m[1]) : RESERVE_FALLBACK_WIDTH_M;
  }
  return undefined;
}

function buildGeometry(kind: ConstraintKind, shape: Shape, texts: string[]): ConstraintGeometry {
  if (shape.closed) return { type: 'polygon', polygon: polygon(shape.pts) };
  const width = widthOf(kind, texts);
  return width ? { type: 'line', points: shape.pts, width } : { type: 'line', points: shape.pts };
}

export function reviewSurvey(input: SurveyInput): SurveyReviewResult {
  const shapes = shapesOf(input);
  const labels: Label[] = [];
  for (const e of input.entities) {
    if (e.type !== 'text') continue;
    const text = cleanText(e.text);
    if (text.length >= MIN_LABEL_LENGTH) labels.push({ text, pos: e.position, layer: e.layer || '0' });
  }
  const extentArea = Math.max(boundsArea(boxOfEntities(input.entities)), 1);
  const drafts: Draft[] = [];

  // 1. Layers that say what they are.
  for (const s of shapes) {
    if (s.rule?.seed) drafts.push({ kind: s.rule.kind, subKind: s.rule.subKind, shape: s, fromLayer: true, texts: [], labelDistance: null });
  }

  // 2. Labels that say what a thing is: tie each to a shape.
  const attributeOnly: Label[] = [];
  for (const l of [...labels].sort((a, b) => a.pos.x - b.pos.x || a.pos.y - b.pos.y || (a.text < b.text ? -1 : 1))) {
    const up = l.text.toUpperCase();
    const rule = firstMatch(TEXT_RULES, up);
    if (!rule) {
      if (INSTRUMENT_PATTERN.test(up) || PART_PATTERN.test(up) || PLAN_PATTERN.test(up)) attributeOnly.push(l);
      continue;
    }
    // Same kind first: a seeded layer within reach, then any shape that is a fit for a label.
    const seeds = drafts.filter((d) => d.kind === rule.kind && d.shape && !d.texts.includes(l.text));
    const seedShapes = seeds.map((d) => d.shape!);
    let target: { shape: Shape; d: number } | null = nearest(l, seedShapes, extentArea, ASSOCIATION_RADIUS_M);
    if (!target) {
      const pool = shapes.filter((s) => eligible(s) && !(s.rule?.seed && s.rule.kind !== rule.kind));
      const preferred = rule.kind === 'encroachment' ? pool.filter((s) => s.rule?.kind === 'encroachment') : [];
      target = (preferred.length ? nearest(l, preferred, extentArea, ASSOCIATION_RADIUS_M) : null) ?? nearest(l, pool, extentArea, ASSOCIATION_RADIUS_M)
        ?? nearest(l, seedShapes, extentArea, ASSOCIATION_RADIUS_M * SAME_KIND_REACH_FACTOR);
    }
    const existing = target ? drafts.find((d) => d.kind === rule.kind && sameGeometry(d.shape, target!.shape)) : undefined;
    if (existing) {
      existing.texts.push(l.text);
      if (existing.labelDistance === null || (target && target.d < existing.labelDistance)) existing.labelDistance = target?.d ?? null;
      if (!existing.subKind) existing.subKind = rule.subKind;
    } else {
      drafts.push({ kind: rule.kind, subKind: rule.subKind, shape: target?.shape ?? null, fromLayer: false, texts: [l.text], labelDistance: target?.d ?? null });
    }
  }

  // 3. Labels that only carry an instrument, part or plan reference: attach to the nearest registered constraint.
  const unplaced: string[] = [];
  for (const l of attributeOnly) {
    const regs = drafts.filter((d) => REGISTERED.includes(d.kind) && d.shape);
    const hit = nearest(l, regs.map((d) => d.shape!), extentArea, ASSOCIATION_RADIUS_M);
    const owner = hit ? regs.find((d) => sameGeometry(d.shape, hit.shape)) : undefined;
    if (owner) owner.texts.push(l.text); else unplaced.push(l.text);
  }

  // 4. Finish each draft.
  const registeredGeoms: ConstraintGeometry[] = [];
  const done: (SurveyConstraint & { sort: [number, string, number, number] })[] = [];
  const finished = drafts.map((d) => {
    const texts = d.texts;
    const joined = texts.join(' ').toUpperCase();
    const geometry = d.shape ? buildGeometry(d.kind, d.shape, texts) : null;
    return { d, texts, joined, geometry };
  });
  for (const f of finished) if (f.geometry && REGISTERED.includes(f.d.kind)) registeredGeoms.push(f.geometry);

  for (const { d, texts, joined, geometry } of finished) {
    // A hydro, pipeline or watercourse shape that lies on a registered easement or right-of-way is not a surprise.
    if (d.kind === 'possible-unregistered' && geometry && registeredGeoms.some((g) => geometryDistance(g, geometry) <= COVERED_DISTANCE_M)) continue;
    const instrument = grab(INSTRUMENT_PATTERN, joined);
    const partMatch = PART_PATTERN.exec(joined);
    const plan = PLAN_PATTERN.exec(joined);
    const detail = d.kind === 'encroachment' ? parseDetail(joined) : undefined;
    const labelled = texts.length > 0;
    let confidence: Confidence;
    if (d.kind === 'possible-unregistered') confidence = labelled && d.fromLayer ? 'medium' : 'low';
    else if (!geometry) confidence = 'low';
    else if (d.kind === 'encroachment') confidence = detail && d.shape?.rule?.kind === 'encroachment' ? 'high' : detail ? 'medium' : 'low';
    else if (d.fromLayer) confidence = labelled ? 'high' : 'medium';
    else confidence = (d.labelDistance ?? Infinity) <= ASSOCIATION_RADIUS_M / 3 ? 'medium' : 'low';
    const defaultStatus: ConstraintStatus = d.kind === 'encroachment' || d.kind === 'possible-unregistered' || confidence === 'low' ? 'needsDocumentation' : 'respect';
    const head = (d.subKind && SUB_LABEL[d.subKind]) || KIND_LABEL[d.kind];
    const label = instrument ? `${head}, instrument ${instrument}` : partMatch && plan ? `${head}, part ${partMatch[1]!.replace(/\s+/g, ' ')} on ${plan[1]}-${plan[2]}` : head;
    const first = d.shape?.pts[0] ?? { x: 0, y: 0 };
    const c: SurveyConstraint = {
      id: '', kind: d.kind, ...(d.subKind ? { subKind: d.subKind } : {}), label, geometry,
      source: {
        layer: d.shape?.layer ?? null, text: texts[0] ?? null, texts: [...texts],
        ...(instrument ? { instrument } : {}), ...(partMatch ? { part: partMatch[1]!.replace(/\s+/g, ' ') } : {}), ...(plan ? { plan: `${plan[1]}-${plan[2]}` } : {}),
      },
      confidence, defaultStatus, ...(detail ? { encroachment: detail } : {}),
    };
    done.push({ ...c, sort: [CONSTRAINT_KINDS.indexOf(d.kind), d.shape?.layer ?? '', first.x, first.y] });
  }

  done.sort((a, b) => a.sort[0] - b.sort[0] || (a.sort[1] < b.sort[1] ? -1 : a.sort[1] > b.sort[1] ? 1 : 0) || a.sort[2] - b.sort[2] || a.sort[3] - b.sort[3]);
  const constraints = done.map(({ sort, ...c }, i) => { void sort; return { ...c, id: `sc-${i + 1}` }; });
  const layers = new Set(input.entities.map((e) => e.layer));
  return {
    constraints, unplaced,
    counts: { polylines: shapes.length, texts: labels.length, layers: layers.size },
  };
}

/** The extent of everything the review read (m), or null for an empty file. Used by the property tests and the PDF-free summary. */
export const surveyExtent = (input: SurveyInput) => boxOfEntities(input.entities);
