/**
 * Read existing-ground elevations from a DXF topographic survey.
 *
 * Built on dxf-parser output, extended where the survey encodings need it:
 *  - POINT with a z value; POINT with no z plus a nearby TEXT or MTEXT label;
 *  - INSERT blocks whose elevation is an ATTRIB (dxf-parser has no ATTRIB
 *    handler, so one is registered here);
 *  - 3D POLYLINE and LINE with per-vertex z as breaklines; LWPOLYLINE with an
 *    elevation as a contour; 3DFACE corners as points.
 * Layers are classified by keyword and the roles can be overridden. Layers
 * that look like proposed work are left out. Heights come from geometry first,
 * then block attributes, then paired text, and every point records which.
 */
import DxfParser from 'dxf-parser';
import { IMPORT_HEURISTICS, type LayerRole, type SurveyBreakline, type SurveyContour, type SurveyOptions, type SurveyPoint, type SurveyStructure, type Survey, type TerrainWarning } from './types.ts';
import { finalizeSurvey, type RawSurvey } from './surveyChecks.ts';

// ---- parser extension ---------------------------------------------------------------------------

interface Group { code: number; value: unknown }
interface Scanner { next(): Group; isEOF(): boolean }

class AttribHandler {
  ForEntityName = 'ATTRIB';
  parseEntity(scanner: Scanner, curr: Group) {
    const e: { type: string; tag?: string; text?: string; layer?: string; position?: { x: number; y: number; z?: number } } = { type: String(curr.value) };
    const pos = { x: 0, y: 0, z: undefined as number | undefined };
    let g = scanner.next();
    while (!scanner.isEOF() && g.code !== 0) {
      if (g.code === 1) e.text = String(g.value);
      else if (g.code === 2) e.tag = String(g.value);
      else if (g.code === 8) e.layer = String(g.value);
      else if (g.code === 10) pos.x = Number(g.value);
      else if (g.code === 20) pos.y = Number(g.value);
      else if (g.code === 30) pos.z = Number(g.value);
      g = scanner.next();
    }
    e.position = pos;
    return e;
  }
}

/** Consumes the SEQEND that closes an INSERT's attribute list. */
class SeqendHandler {
  ForEntityName = 'SEQEND';
  parseEntity(scanner: Scanner, curr: Group) {
    const e = { type: String(curr.value) };
    let g = scanner.next();
    while (!scanner.isEOF() && g.code !== 0) g = scanner.next();
    return e;
  }
}

interface RawEntity {
  type: string;
  layer?: string;
  shape?: boolean;
  elevation?: number;
  is3dPolyline?: boolean;
  vertices?: { x: number; y: number; z?: number }[];
  position?: { x: number; y: number; z?: number };
  startPoint?: { x: number; y: number; z?: number };
  text?: string;
  tag?: string;
  name?: string;
  attribs?: { tag?: string; text?: string }[];
}

// ---- layer roles --------------------------------------------------------------------------------

/** Keyword guess at what a layer holds. Layer names vary by firm: callers can override. */
export function guessLayerRole(name: string): LayerRole {
  const n = name.toUpperCase();
  if (/^(PROP|NEW|FUT|FUTURE|DESIGN|PROPOSED)[-_ ]|^(PROPOSED|DESIGN)$|[-_](PROP|PROPOSED|DESIGN)$/.test(n)) return 'proposed';
  if (/CONT/.test(n)) return 'contour';
  if (/BRK|BREAK|CURB|GUTTER|SWALE|DITCH|TOP[-_ ]?OF|\bTOB\b|-TOB|TOE|\bEP\b|-EP\b|EDGE|WALL|RETAIN/.test(n)) return 'breakline';
  if (/TREE|TRE-|VEG/.test(n)) return 'tree';
  if (/BLDG|BUILD|HOUSE|STRUCT-B/.test(n)) return 'building';
  if (/\bMH\b|-MH|\bCB\b|-CB|HYD|UTIL|MANHOLE|CATCH/.test(n)) return 'structure';
  if (/SPOT|ELEV|TOPO[-_ ]?PT|NODE|PNT|POINTS?\b|COGO|CGPT|HEIGHT|TOPO/.test(n)) return 'points';
  if (/BOUND|^PROP$|LOT|PARCEL|PLAN/.test(n)) return 'boundary';
  return 'other';
}

const kindOf = (layer: string): string => {
  const n = layer.toUpperCase();
  if (/CURB|GUTTER/.test(n)) return 'curb';
  if (/SWALE|DITCH/.test(n)) return 'swale';
  if (/TOB|TOP[-_ ]?OF[-_ ]?BANK/.test(n)) return 'top-of-bank';
  if (/WALL/.test(n)) return 'wall';
  if (/\bEP\b|-EP\b|EDGE/.test(n)) return 'edge-of-pavement';
  if (/TOE|TOS/.test(n)) return 'slope';
  return 'breakline';
};

const INSUNITS: Record<number, { m: number; name: string }> = {
  1: { m: 0.0254, name: 'inches' }, 2: { m: 0.3048, name: 'feet' }, 4: { m: 0.001, name: 'millimetres' }, 5: { m: 0.01, name: 'centimetres' },
  6: { m: 1, name: 'metres' }, 7: { m: 1000, name: 'kilometres' }, 21: { m: 1200 / 3937, name: 'US survey feet' },
};

/** Strip MTEXT formatting codes down to plain text. */
export function plainText(raw: string): string {
  return raw
    .replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/%%[dDpPcC]/g, '').replace(/\\~/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

/** A spot-height label: an optional short code, then a number with decimals (an integer is more likely a tree or lot number). */
export function parseElevationText(raw: string): { z: number; code?: string } | null {
  const t = plainText(raw);
  const m = /^([A-Za-z]{1,6})?[\s:=]*([+-]?\d{1,5}\.\d{1,4})\s*(?:m)?$/.exec(t);
  if (!m) return null;
  return { z: Number(m[2]), code: m[1] };
}

const ELEV_TAG = /^(ELEV|ELEVATION|ELV|Z|RL|LEVEL|HEIGHT|SPOT_?ELEV|SPOTZ)$/i;
const CODE_TAG = /^(DESC|DESCRIPTION|CODE|FEATURE|NOTE)$/i;

// ---- reader -------------------------------------------------------------------------------------

export function readDxfSurvey(text: string, options: SurveyOptions = {}): Survey {
  let dxf: { header?: Record<string, unknown>; entities?: RawEntity[] } | null;
  try {
    const parser = new DxfParser();
    parser.registerEntityHandler(AttribHandler as never);
    parser.registerEntityHandler(SeqendHandler as never);
    dxf = parser.parseSync(text) as typeof dxf;
  } catch {
    throw new Error('This file could not be read as DXF.');
  }
  const warnings: TerrainWarning[] = [];
  const insunits = Number((dxf?.header ?? {})['$INSUNITS']);
  const unit = INSUNITS[insunits];
  const k = unit?.m ?? 1;
  const unitsNote = unit ? `DXF units are ${unit.name}${unit.m !== 1 ? '; converted to metres' : ''}.` : 'The DXF does not state its units; metres were assumed.';
  if (unit && unit.m !== 1) warnings.push({ code: 'units-converted', severity: 'info', message: unitsNote });

  const roleOf = (layer: string): LayerRole => options.layerRoles?.[layer] ?? guessLayerRole(layer);
  const layerRoles: Record<string, string> = {};
  const excluded = new Set<string>();
  const notes: string[] = [];
  const points: SurveyPoint[] = [];
  const markers: { x: number; y: number; layer: string }[] = [];
  const labels: { x: number; y: number; z: number; code?: string; layer: string }[] = [];
  const breaklines: SurveyBreakline[] = [];
  const contours: SurveyContour[] = [];
  const structures: SurveyStructure[] = [];
  const counts: Record<string, number> = { entities: 0, labelsIgnored: 0 };
  let breakId = 0;

  // Link ATTRIB entities to the INSERT that precedes them.
  const entities = dxf?.entities ?? [];
  let lastInsert: RawEntity | null = null;
  for (const e of entities) {
    if (e.type === 'INSERT') { lastInsert = e; e.attribs = []; }
    else if (e.type === 'ATTRIB' && lastInsert) lastInsert.attribs!.push({ tag: e.tag, text: e.text });
    else if (e.type !== 'SEQEND') lastInsert = null;
  }

  const sc = (v: { x: number; y: number; z?: number }) => ({ x: v.x * k, y: v.y * k, z: v.z === undefined ? undefined : v.z * k });
  const hasZ = (z: number | undefined): z is number => z !== undefined && Number.isFinite(z) && z !== 0;

  for (const e of entities) {
    if (e.type === 'ATTRIB' || e.type === 'SEQEND') continue;
    counts.entities!++;
    const layer = e.layer ?? '0';
    const role = roleOf(layer);
    layerRoles[layer] = role;
    if (e.type === 'TEXT' || e.type === 'MTEXT') {
      const raw = e.text ?? '';
      const p = e.type === 'TEXT' ? e.startPoint : e.position;
      if (/CGVD|GEODETIC|BENCH|DATUM|ASSUMED|\bTBM\b|\bGBM\b|O\.?L\.?S\b|SURVEYOR/i.test(raw)) notes.push(plainText(raw));
      if (role === 'proposed') { excluded.add(layer); continue; }
      if (!p || role === 'tree' || role === 'building' || role === 'boundary' || role === 'structure') continue;
      if (role === 'contour') { counts.labelsIgnored!++; continue; }
      const parsed = parseElevationText(raw);
      if (parsed) { const q = sc(p); labels.push({ x: q.x, y: q.y, z: parsed.z * k, code: parsed.code, layer }); }
      continue;
    }
    if (role === 'proposed') { excluded.add(layer); continue; }
    if (role === 'boundary' || role === 'building' || role === 'tree' || role === 'ignore') continue;

    switch (e.type) {
      case 'POINT': {
        if (!e.position) break;
        const p = sc(e.position);
        if (role === 'structure') { structures.push({ id: `S${structures.length + 1}`, kind: 'structure', x: p.x, y: p.y, rim: p.z }); break; }
        if (hasZ(p.z)) points.push({ x: p.x, y: p.y, z: p.z, source: 'point', layer, confidence: 'high' });
        else markers.push({ x: p.x, y: p.y, layer });
        break;
      }
      case 'INSERT': {
        if (!e.position) break;
        const p = sc(e.position);
        const attrs = e.attribs ?? [];
        const elevAttr = attrs.find((a) => a.tag && ELEV_TAG.test(a.tag));
        const codeAttr = attrs.find((a) => a.tag && CODE_TAG.test(a.tag));
        const code = codeAttr?.text?.trim();
        const attrZ = elevAttr?.text !== undefined ? Number(plainText(elevAttr.text).replace(/[^\d.+-]/g, '')) : NaN;
        if (role === 'structure') { structures.push({ id: `S${structures.length + 1}`, kind: e.name ?? 'structure', x: p.x, y: p.y, rim: Number.isFinite(attrZ) ? attrZ * k : p.z, code }); break; }
        if (hasZ(p.z)) points.push({ x: p.x, y: p.y, z: p.z, code, source: 'point', layer, confidence: 'high' });
        else if (Number.isFinite(attrZ) && attrZ !== 0) points.push({ x: p.x, y: p.y, z: attrZ * k, code, source: 'attribute', layer, confidence: 'high' });
        else if (role === 'points' || attrs.length) markers.push({ x: p.x, y: p.y, layer });
        break;
      }
      case '3DFACE': {
        for (const v of e.vertices ?? []) {
          const p = sc(v);
          if (hasZ(p.z)) points.push({ x: p.x, y: p.y, z: p.z, source: '3dface', layer, confidence: 'medium' });
        }
        break;
      }
      case 'LINE': {
        const v = (e.vertices ?? []).map(sc);
        if (v.length >= 2 && hasZ(v[0]!.z) && hasZ(v[1]!.z) && role !== 'contour') {
          breaklines.push({ id: `B${++breakId}`, kind: kindOf(layer), layer, vertices: v.map((q) => ({ x: q.x, y: q.y, z: q.z! })) });
        }
        break;
      }
      case 'LWPOLYLINE':
      case 'POLYLINE': {
        const v = (e.vertices ?? []).map(sc);
        if (v.length < 2) break;
        const perVertexZ = v.every((q) => hasZ(q.z));
        if (role === 'contour') {
          const z = perVertexZ ? v.reduce((s, q) => s + q.z!, 0) / v.length : (e.elevation ?? 0) * k;
          if (z !== 0) contours.push({ elevation: z, vertices: v.map((q) => ({ x: q.x, y: q.y })), layer });
        } else if (perVertexZ) {
          breaklines.push({ id: `B${++breakId}`, kind: kindOf(layer), layer, vertices: v.map((q) => ({ x: q.x, y: q.y, z: q.z! })) });
        } else if (e.elevation && e.elevation !== 0 && role !== 'breakline') {
          // A flat polyline with an elevation on an unclassified layer reads as a contour, with low confidence.
          contours.push({ elevation: e.elevation * k, vertices: v.map((q) => ({ x: q.x, y: q.y })), layer });
        } else if (e.elevation && e.elevation !== 0) {
          breaklines.push({ id: `B${++breakId}`, kind: kindOf(layer), layer, vertices: v.map((q) => ({ x: q.x, y: q.y, z: e.elevation! * k })) });
        } else if (role === 'breakline') {
          warnings.push({ code: 'breakline-without-z', severity: 'warn', where: [{ x: v[0]!.x, y: v[0]!.y }], message: `A breakline on layer ${layer} has no elevations and was ignored.` });
        }
        break;
      }
      default: break;
    }
  }

  // Pair labels with z-less markers: nearest first, one label per marker, within the tolerance.
  const tol = IMPORT_HEURISTICS.labelTolerance;
  const pairs: { m: number; l: number; d: number }[] = [];
  markers.forEach((m, mi) => labels.forEach((l, li) => { const d = Math.hypot(m.x - l.x, m.y - l.y); if (d <= tol) pairs.push({ m: mi, l: li, d }); }));
  pairs.sort((a, b) => a.d - b.d);
  const usedM = new Set<number>(), usedL = new Set<number>();
  for (const pr of pairs) {
    if (usedM.has(pr.m) || usedL.has(pr.l)) continue;
    usedM.add(pr.m); usedL.add(pr.l);
    const m = markers[pr.m]!, l = labels[pr.l]!;
    points.push({ x: m.x, y: m.y, z: l.z, code: l.code, source: 'label', layer: m.layer, confidence: 'medium' });
  }
  const unlinkedLabels = labels.filter((_, i) => !usedL.has(i));
  const unlinkedMarkers = markers.filter((_, i) => !usedM.has(i));
  if (unlinkedLabels.length) {
    warnings.push({ code: 'unlinked-label', severity: 'warn', count: unlinkedLabels.length, where: unlinkedLabels.slice(0, 5).map((l) => ({ x: l.x, y: l.y })),
      message: `${unlinkedLabels.length} elevation label(s) have no point marker within ${tol} m and were not used.` });
  }
  if (unlinkedMarkers.length) {
    warnings.push({ code: 'point-without-z', severity: 'warn', count: unlinkedMarkers.length, where: unlinkedMarkers.slice(0, 5).map((m) => ({ x: m.x, y: m.y })),
      message: `${unlinkedMarkers.length} point(s) have no elevation (z is 0 and no label is near) and were not used.` });
  }
  counts.linkedLabels = usedM.size;

  const raw: RawSurvey = {
    points, breaklines, contours, structures, notes, warnings, layerRoles,
    excludedLayers: [...excluded], counts, unitsFactor: k, unitsNote, unitsStated: !!unit,
  };
  return finalizeSurvey(raw, options);
}
