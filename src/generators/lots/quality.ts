/**
 * Lot fabric quality targets (SPEC 7.3, Phase 8): how close a layout comes to the regularity of registered final plans
 * of subdivision. These are targets reported per site, pass or fail each; the validity gate's hard fails come first and
 * are not repeated here. Every limit comes from rulesets/plot-design-defaults/lot-layout.json (design.quality.*), cited
 * "Plot design default, from a study of final plans; see OPEN_QUESTIONS Y18".
 *
 * A block face is a run of lots on one block whose fronts face the same way and which share side lot lines. Interior
 * lots have a lot of the same face on both sides; end lots are the rest, with corner, knuckle and pocket lots.
 *
 * Pure functions, metres.
 */
import { polygonArea, type Polygon, type Pt } from '../../geometry/index.ts';
import { designDefault } from './designDefaults.ts';
import { DEFAULT_VALIDITY_PARAMS, fabricFaults, lotVertices } from './validity.ts';

export interface QualityLot {
  id: string;
  block: number;
  typology: string;
  polygon: Polygon;
  frontage: number;
  depth: number;
  corner: boolean;
  knuckle?: boolean;
  pocket?: boolean;
  lines: readonly { a: Pt; b: Pt; role: string }[];
}

export interface QualityRow { id: string; target: string; value: string; pass: boolean }

const Q = {
  depthBand: designDefault('design.quality.depthBand'),
  depthShare: designDefault('design.quality.depthShare'),
  widthsPerFace: designDefault('design.quality.widthsPerFace'),
  frontageVariation: designDefault('design.quality.frontageVariation'),
  sideSkew: designDefault('design.quality.sideSkew'),
  fourVertexShare: designDefault('design.quality.fourVertexShare'),
  fivePlusShare: designDefault('design.quality.fivePlusShare'),
  maxVertices: designDefault('design.quality.maxVertices'),
  cornerExtra: designDefault('design.quality.cornerExtra'),
  endLotArea: designDefault('design.quality.endLotArea'),
  endLotShare: designDefault('design.quality.endLotShare'),
  blocksPerLotMin: designDefault('design.quality.blocksPerLotMin'),
  blocksPerLotMax: designDefault('design.quality.blocksPerLotMax'),
};

/** Frontages are compared on this grid (m) when counting distinct widths: a display rounding, as a plan labels them. */
const WIDTH_ROUNDING = 0.5;

const median = (xs: readonly number[]) => { const s = [...xs].sort((a, b) => a - b); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2]! : (s[n / 2 - 1]! + s[n / 2]!) / 2) : 0; };
const pct = (a: number, b: number) => (b ? (100 * a) / b : 100);
const vkey = (q: Pt) => `${q.x.toFixed(4)},${q.y.toFixed(4)}`;

/**
 * Block faces: each lot's face index, and for each lot how many lots of its own face share a side lot line with it.
 * Two lots are on one face when they share an interior side lot line (a rear line between back-to-back lots does not
 * count), so a face follows a curved street or a turning circle.
 */
export function blockFaces(lots: readonly QualityLot[]): { face: number[]; sides: number[] } {
  const parent = lots.map((_, k) => k);
  const find = (k: number): number => (parent[k] === k ? k : (parent[k] = find(parent[k]!)));
  const owners = new Map<string, number[]>();
  lots.forEach((l, k) => {
    for (const ln of l.lines) {
      if (ln.role !== 'interiorSide') continue;
      const e = [vkey(ln.a), vkey(ln.b)].sort().join('|');
      (owners.get(e) ?? owners.set(e, []).get(e)!).push(k);
    }
  });
  const mates = lots.map(() => new Set<number>());
  for (const ks of owners.values()) {
    const [a, b] = ks;
    if (ks.length !== 2 || a === undefined || b === undefined || a === b || lots[a]!.block !== lots[b]!.block) continue;
    mates[a]!.add(b); mates[b]!.add(a);
    parent[find(a)] = find(b);
  }
  return { face: lots.map((_, k) => find(k)), sides: mates.map((m) => m.size) };
}

/** The per-site quality report: one row per target. */
export function fabricQuality(lots: readonly QualityLot[], nonLotBlocks: number, row: readonly Polygon[]): QualityRow[] {
  const out: QualityRow[] = [];
  const { face, sides } = blockFaces(lots);
  const interior = lots.map((l, k) => !l.corner && !l.knuckle && !l.pocket && sides[k]! >= 2);
  const faces = new Map<number, number[]>();
  face.forEach((f, k) => { if (interior[k]) (faces.get(f) ?? faces.set(f, []).get(f)!).push(k); });
  // Rows of one typology along a face: frontage varies by design between typologies, so variation is measured within a row.
  const rows = new Map<string, number[]>();
  face.forEach((f, k) => { if (interior[k]) { const key = `${f}|${lots[k]!.typology}`; (rows.get(key) ?? rows.set(key, []).get(key)!).push(k); } });

  // 1. Constant depth along a face.
  let inBand = 0, nInterior = 0;
  for (const ks of faces.values()) {
    const m = median(ks.map((k) => lots[k]!.depth));
    for (const k of ks) { nInterior++; if (Math.abs(lots[k]!.depth - m) <= Q.depthBand + 1e-9) inBand++; }
  }
  const depthShare = pct(inBand, nInterior);
  out.push({ id: 'depth', target: `${Q.depthShare}% of interior lots within ${Q.depthBand} m of their face depth`, value: `${depthShare.toFixed(0)}%`, pass: depthShare >= Q.depthShare - 1e-9 });

  // 2. A short menu of widths per face, varying little.
  let manyWidths = 0, worstCv = 0;
  for (const ks of faces.values()) if (new Set(ks.map((k) => Math.round(lots[k]!.frontage / WIDTH_ROUNDING))).size > Q.widthsPerFace) manyWidths++;
  for (const ks of rows.values()) {
    const w = ks.map((k) => lots[k]!.frontage);
    if (w.length >= 3) {
      const m = w.reduce((a, x) => a + x, 0) / w.length;
      const sd = Math.sqrt(w.reduce((a, x) => a + (x - m) ** 2, 0) / w.length);
      worstCv = Math.max(worstCv, m > 0 ? sd / m : 0);
    }
  }
  out.push({ id: 'widths', target: `at most ${Q.widthsPerFace} widths per face`, value: `${manyWidths} of ${faces.size} faces over`, pass: manyWidths === 0 });
  out.push({ id: 'frontage-cv', target: `frontage variation under ${Q.frontageVariation} along every row of one typology`, value: `worst row ${worstCv.toFixed(3)}`, pass: worstCv < Q.frontageVariation });

  // 3. Side lot lines square or radial.
  const stats = { skews: [] as number[] };
  fabricFaults(lots.map((l) => ({ ...l, violations: [] })), row, {}, stats);
  const over = stats.skews.filter((x) => x > Q.sideSkew + 1e-6).length;
  out.push({ id: 'side-skew', target: `side lot lines within ${Q.sideSkew} degrees of square`, value: `${over} of ${stats.skews.length} over, worst ${Math.max(0, ...stats.skews).toFixed(1)}`, pass: over === 0 });

  // 5. Four corners.
  const v = lots.map((l) => lotVertices(l.polygon.outer, row, DEFAULT_VALIDITY_PARAMS));
  const four = pct(v.filter((x) => x <= 4).length, lots.length), fivePlus = pct(v.filter((x) => x >= 5).length, lots.length), most = Math.max(0, ...v);
  out.push({ id: 'four-corners', target: `${Q.fourVertexShare}% with 4 corners, at most ${Q.fivePlusShare}% with 5 or more, none over ${Q.maxVertices}`, value: `${four.toFixed(0)}% / ${fivePlus.toFixed(0)}% / max ${most}`, pass: four >= Q.fourVertexShare - 1e-9 && fivePlus <= Q.fivePlusShare + 1e-9 && most <= Q.maxVertices });

  // 6. Corner lots a little wider than the interior lots of their face.
  const rowWidth = new Map<string, number>();
  for (const [key, ks] of rows) rowWidth.set(key, median(ks.map((k) => lots[k]!.frontage)));
  let wideCorners = 0, corners = 0;
  lots.forEach((l, k) => { if (!l.corner) return; const m = rowWidth.get(`${face[k]}|${l.typology}`); if (m === undefined) return; corners++; if (l.frontage - m > Q.cornerExtra + 1e-9) wideCorners++; });
  out.push({ id: 'corner-width', target: `corner lots at most ${Q.cornerExtra} m wider than interior lots of their typology on their face`, value: `${wideCorners} of ${corners} over`, pass: wideCorners === 0 });

  // 7. End, corner and knuckle lots: not too large, not too many.
  const byType = new Map<string, number[]>();
  lots.forEach((l) => (byType.get(l.typology) ?? byType.set(l.typology, []).get(l.typology)!).push(polygonArea(l.polygon)));
  const typeMedian = new Map([...byType].map(([t, a]) => [t, median(a)]));
  const ends = lots.map((_, k) => !interior[k]);
  const big = lots.filter((l, k) => ends[k] && polygonArea(l.polygon) > Q.endLotArea * typeMedian.get(l.typology)! + 1e-9).length;
  const endShare = pct(ends.filter(Boolean).length, lots.length);
  out.push({ id: 'end-lots', target: `end lots within ${Q.endLotArea} times the median area, at most ${Q.endLotShare}% of lots`, value: `${big} over, ${endShare.toFixed(0)}% end lots`, pass: big === 0 && endShare <= Q.endLotShare + 1e-9 });

  // 8. Non-lot blocks per lot.
  const perLot = lots.length ? nonLotBlocks / lots.length : 0;
  out.push({ id: 'blocks-per-lot', target: `${Q.blocksPerLotMin} to ${Q.blocksPerLotMax} non-lot blocks per lot`, value: perLot.toFixed(2), pass: perLot >= Q.blocksPerLotMin - 1e-9 && perLot <= Q.blocksPerLotMax + 1e-9 });
  return out;
}
