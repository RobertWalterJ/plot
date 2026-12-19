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
import { boundsArea, boxOfEntities, cleanText, firstMatch } from './text.ts';
import { geometryDistance, distanceToPath } from './geom.ts';
import {
  ADJOINING_PART_PATTERN, ASSOCIATION_RADIUS_M, BOUNDARY_LAYER, COMPASS_OFFSET_PATTERN, SAME_KIND_REACH_FACTOR, CONTAINMENT_MAX_AREA_SHARE, COVERED_DISTANCE_M, INSTRUMENT_PATTERN, LAYER_RULES, MIN_LABEL_LENGTH,
  METRES_PATTERN, NOT_A_TARGET_LAYER, NOT_SHOWN_PATTERN, OFFSET_PATTERN, ON_LINE_PATTERN, OVER_PATTERN, PART_PATTERN, PLAN_PATTERN, RESERVE_FALLBACK_WIDTH_M, SCHEDULE_NOTE_PATTERN,
  TEXT_RULES, TITLE_TEXT_LAYER, partNumbers, readInstruments, readPlans, stripProvenance,
  type LayerRule,
} from './patterns.ts';
import { readLabelAttributes } from './attributes.ts';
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
  /** Made from a schedule note that names the part by number. */
  schedule?: boolean;
}

/** Kinds that a registered instrument, part or plan reference can belong to. */
const REGISTERED: readonly ConstraintKind[] = ['easement', 'right-of-way', 'reserve', 'road-widening'];

const SUB_LABEL: Record<string, string> = {
  'closed-road': 'Road closed by by-law',
  'public-highway': 'Public highway',
  'original-road-allowance': 'Original road allowance',
  'right-to-enter': 'Right to enter',
  'daylight-triangle': 'Daylight triangle or corner rounding',
  buffer: 'Buffer line',
  setback: 'Setback line',
  wetland: 'Wetland limit',
  'meander-belt': 'Meander belt',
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

/** What an offset label says. `fallback` is the subject the shape's layer gives when the label names none ("0.07S" beside a fence). */
export function parseDetail(text: string, fallback = 'FENCE'): EncroachmentDetail | undefined {
  const t = stripProvenance(text.toUpperCase());
  const o = OFFSET_PATTERN.exec(t);
  if (o) return { subject: o[1]!, distance: Number(o[2]), direction: o[3]! };
  const v = OVER_PATTERN.exec(t);
  if (v) return { subject: v[1]!, distance: Number(v[2]), direction: 'OVER' };
  const c = COMPASS_OFFSET_PATTERN.exec(t);
  if (c) return { subject: c[1] ?? fallback, distance: Number(c[2]), direction: c[3]! };
  const l = ON_LINE_PATTERN.exec(t);
  if (l) return { subject: l[1] ?? fallback, distance: 0, direction: 'ON LINE' };
  return undefined;
}

function widthOf(kind: ConstraintKind, texts: string[]): number | undefined {
  const joined = texts.join(' ').toUpperCase();
  const width = readLabelAttributes(joined).width;
  if (width !== undefined) return width;
  if (kind === 'reserve') {
    const m = METRES_PATTERN.exec(stripProvenance(joined));
    return m ? Number(m[1]) : RESERVE_FALLBACK_WIDTH_M;
  }
  return undefined;
}

function buildGeometry(kind: ConstraintKind, shape: Shape, texts: string[]): ConstraintGeometry {
  if (shape.closed) return { type: 'polygon', polygon: polygon(shape.pts) };
  const width = widthOf(kind, texts);
  return width ? { type: 'line', points: shape.pts, width } : { type: 'line', points: shape.pts };
}

/** The plan number this drawing is, when its title says so ("REFERENCE PLAN 99R-00001"), or the one given. Parts on it are this survey's parts. */
function ownPlanKey(input: SurveyInput, labels: readonly Label[]): string | null {
  const given = input.ownPlan ? readPlans(input.ownPlan.toUpperCase())[0] : undefined;
  if (given) return given.key;
  for (const l of labels) {
    const up = l.text.toUpperCase();
    if (/\bREFERENCE\s+PLAN\b|\bTHIS\s+PLAN\b/.test(up)) { const p = readPlans(up)[0]; if (p) return p.key; }
  }
  return null;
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
  const own = ownPlanKey(input, labels);
  const adjoining: string[] = [];
  const schedule: { parts: string[]; text: string }[] = [];

  // 1. Layers that say what they are.
  for (const s of shapes) {
    if (s.rule?.seed) drafts.push({ kind: s.rule.kind, subKind: s.rule.subKind, shape: s, fromLayer: true, texts: [], labelDistance: null });
  }

  // 2. Labels that say what a thing is: tie each to a shape.
  const attributeOnly: Label[] = [];
  const unplacedEarly: string[] = [];
  for (const l of [...labels].sort((a, b) => a.pos.x - b.pos.x || a.pos.y - b.pos.y || (a.text < b.text ? -1 : 1))) {
    const up = l.text.toUpperCase();
    // Title blocks, borders and legends carry tract names and drawing numbers, not constraint labels.
    if (TITLE_TEXT_LAYER.test(l.layer.toUpperCase())) continue;
    // "Easements, if any, are not shown": a note about the drawing, not a constraint.
    if (NOT_SHOWN_PATTERN.test(up)) continue;
    // A schedule note ties parts to instruments by number, not by place.
    const sched = SCHEDULE_NOTE_PATTERN.exec(up);
    if (sched) { schedule.push({ parts: partNumbers(sched[1]!), text: l.text }); continue; }
    const rule = firstMatch(TEXT_RULES, up);
    if (!rule) {
      // A part on another plan ("PART 7, PLAN 99R-00001") is land beside this one, unless the plan is this one.
      const adj = ADJOINING_PART_PATTERN.exec(up);
      if (adj && readPlans(adj[2]!)[0]?.key !== own) { adjoining.push(l.text); continue; }
      if (INSTRUMENT_PATTERN.test(up) || readInstruments(up).length || PART_PATTERN.test(up) || PLAN_PATTERN.test(up)) attributeOnly.push(l);
      continue;
    }
    if (rule.layerOnly) {
      // Too short to trust anywhere but beside a shape on a layer of its own kind.
      const mates = shapes.filter((s) => s.rule?.kind === rule.kind && (!rule.subKind || !s.rule.subKind || s.rule.subKind === rule.subKind));
      const hit = nearest(l, mates, extentArea, ASSOCIATION_RADIUS_M);
      if (!hit) { unplacedEarly.push(l.text); continue; }
      const existing = drafts.find((d) => d.kind === rule.kind && sameGeometry(d.shape, hit.shape));
      if (existing) existing.texts.push(l.text);
      else drafts.push({ kind: rule.kind, subKind: rule.subKind, shape: hit.shape, fromLayer: true, texts: [l.text], labelDistance: hit.d });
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

  // 2b. Schedule notes: each part number names a closed shape labelled with that part, and the note's instruments go to it.
  const partLabel = (n: string) => new RegExp(`^(?:PART|PT\\.?)\\s+${n}$`);
  for (const note of schedule) {
    for (const n of note.parts) {
      const tag = labels.find((l) => partLabel(n).test(l.text.toUpperCase().trim()));
      const shape = tag ? shapes.filter((s) => s.closed && !NOT_A_TARGET_LAYER.test(s.layer.toUpperCase()) && pointInRing(tag.pos, s.pts)).sort((a, b) => a.area - b.area)[0] : undefined;
      const kind: ConstraintKind = /RIGHTS?[- ]OF[- ]WAY/.test(note.text.toUpperCase()) ? 'right-of-way' : 'easement';
      const existing = drafts.find((d) => d.kind === kind && (shape ? sameGeometry(d.shape, shape) : false));
      const texts = [note.text.replace(/\b(?:PARTS?|PTS?\.?)\s+[\d\s,&AND]+?\s+(IS|ARE)\b/i, `PART ${n} $1`)];
      if (existing) existing.texts.push(...texts);
      else drafts.push({ kind, shape: shape ?? null, fromLayer: false, texts, labelDistance: shape ? 0 : null, schedule: true });
    }
  }

  // 3. Labels that only carry an instrument, part or plan reference: attach to the nearest registered constraint.
  const unplaced: string[] = [...unplacedEarly];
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
    const at = readLabelAttributes(joined);
    const instrument = at.instruments[0];
    const partMatch = at.part ? [at.part, at.part] : null;
    const planRef = at.plans[0];
    const detail = d.kind === 'encroachment' ? parseDetail(joined, d.shape?.rule?.subKind === 'structure' ? 'STRUCTURE' : 'FENCE') : undefined;
    const labelled = texts.length > 0;
    let confidence: Confidence;
    if (d.kind === 'possible-unregistered') confidence = labelled && d.fromLayer ? 'medium' : 'low';
    else if (!geometry) confidence = 'low';
    else if (d.kind === 'encroachment') confidence = detail && d.shape?.rule?.kind === 'encroachment' ? 'high' : detail ? 'medium' : 'low';
    else if (d.fromLayer) confidence = labelled ? 'high' : 'medium';
    else if (d.schedule) confidence = 'medium';
    else confidence = (d.labelDistance ?? Infinity) <= ASSOCIATION_RADIUS_M / 3 ? 'medium' : 'low';
    const defaultStatus: ConstraintStatus = d.kind === 'encroachment' || d.kind === 'possible-unregistered' || confidence === 'low' ? 'needsDocumentation' : 'respect';
    const baseHead = (d.subKind && SUB_LABEL[d.subKind]) || KIND_LABEL[d.kind];
    const head = at.conveyedBase ? `${baseHead}, already conveyed` : at.lifecycle === 'proposed' ? `Proposed ${baseHead.toLowerCase()}` : baseHead;
    const label = at.instruments.length ? `${head}, instrument${at.instruments.length > 1 ? 's' : ''} ${at.instruments.join(', ')}` : partMatch && planRef ? `${head}, part ${partMatch[1]} on ${planRef.written}` : head;
    const first = d.shape?.pts[0] ?? { x: 0, y: 0 };
    const c: SurveyConstraint = {
      id: '', kind: d.kind, ...(d.subKind ? { subKind: d.subKind } : {}), label, geometry,
      source: {
        layer: d.shape?.layer ?? null, text: texts[0] ?? null, texts: [...texts],
        ...(instrument ? { instrument } : {}), ...(partMatch ? { part: partMatch[1] } : {}), ...(planRef ? { plan: planRef.written } : {}),
      },
      confidence, defaultStatus, ...(detail ? { encroachment: detail } : {}),
      ...(at.role ? { role: at.role } : {}),
      ...(at.lifecycle ? { lifecycle: at.lifecycle, lifecycleWords: at.lifecycleWords } : {}),
      ...(at.inGross ? { inGross: true } : {}),
      ...(at.width !== undefined ? { statedWidth: at.width } : {}),
      ...(at.purposes.length ? { statedPurpose: at.purposes } : {}),
      ...(at.area !== undefined ? { statedArea: at.area } : {}),
      ...(at.pin ? { pin: at.pin } : {}),
      ...(at.instruments.length > 1 ? { instruments: at.instruments } : {}),
      ...(d.kind === 'right-of-way' && at.roadStatus ? { roadStatus: at.roadStatus } : {}),
    };
    done.push({ ...c, sort: [CONSTRAINT_KINDS.indexOf(d.kind), d.shape?.layer ?? '', first.x, first.y] });
  }

  done.sort((a, b) => a.sort[0] - b.sort[0] || (a.sort[1] < b.sort[1] ? -1 : a.sort[1] > b.sort[1] ? 1 : 0) || a.sort[2] - b.sort[2] || a.sort[3] - b.sort[3]);
  const constraints = done.map(({ sort, ...c }, i) => { void sort; return { ...c, id: `sc-${i + 1}` }; });
  const layers = new Set(input.entities.map((e) => e.layer));
  return {
    constraints, unplaced, adjoining,
    counts: { polylines: shapes.length, texts: labels.length, layers: layers.size },
  };
}

/** The extent of everything the review read (m), or null for an empty file. Used by the property tests and the PDF-free summary. */
export const surveyExtent = (input: SurveyInput) => boxOfEntities(input.entities);
