/** A row of lots taken together (SPEC 24.5): which lots stand beside one another, and how to divide the row for a type and a number of lots. */
import { bounds, type Pt, type Ring } from '../geometry/index.ts';
import { besidePairs, editable } from '../generators/lots/hand.ts';
import type { Lot } from '../generators/lots/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import { resolveIfApplicable } from '../rules/index.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { ccw, lineLength, stitch } from '../generators/lots/edit.ts';
import { frontOfRow } from '../generators/lots/rowEdit.ts';
import { cellsOfPlan, type LotEdit, type PieceRef } from './lotEdits.ts';
import { previewLots } from './lotPreview.ts';
import { lotInputs } from './neighbourhood.ts';
import { loadCombined } from './rulesets.ts';
import type { FabricResult } from './subdivide.ts';

type PlanLot = FabricResult['lots'][number];
export interface Row {
  /** Along the street, from one end to the other. */
  lots: PlanLot[];
  /** Those that can be divided again: corner lots keep their land and type. */
  inner: PlanLot[];
  /** The inner lots of the same type as this one that stand together round it. */
  alike: PlanLot[];
  /** Leftover land beside an end of the inner lots, on the same street. */
  beside: number[];
}
const meet = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) <= 0.05;
const feet = (l: Lot) => l.lines.filter((x) => x.role === 'front').flatMap((x) => [x.a, x.b]);

export function rowOf(f: Pick<FabricResult, 'lots' | 'remnants'>, id: string): Row | null {
  const me = f.lots.find((l) => l.id === id);
  if (!me) return null;
  const pairs = besidePairs(f.lots.filter((l) => l.blockId === me.blockId && !l.polygon.holes.length)), next = (l: PlanLot, not: ReadonlySet<PlanLot>) => pairs.flatMap((p) => (p.a === l ? [p.b] : p.b === l ? [p.a] : [])).filter((x) => !not.has(x));
  const seen = new Set([me]), lots = [me];
  for (const end of ['push', 'unshift'] as const) for (let at = me; ;) { const to = next(at, seen)[0]; if (!to) break; seen.add(to); lots[end](to); at = to; }
  // The run of lots round this one that are not on a corner.
  const i = lots.indexOf(me); let a = i, b = i;
  if (!me.corner) { while (a > 0 && !lots[a - 1]!.corner) a--; while (b < lots.length - 1 && !lots[b + 1]!.corner) b++; }
  // A home whose one partner is on the corner stays with it.
  const paired = (x: PlanLot, y: PlanLot | undefined) => !!y?.corner && pairs.some((p) => p.walled && ((p.a === x && p.b === y) || (p.a === y && p.b === x))) && !pairs.some((p) => p.walled && ((p.a === x && p.b !== y) || (p.b === x && p.a !== y)));
  if (a < i && paired(lots[a]!, lots[a - 1])) a++;
  if (b > i && paired(lots[b]!, lots[b + 1])) b--;
  let c = i, d = i;
  while (c > a && lots[c - 1]!.typology === me.typology) c--;
  while (d < b && lots[d + 1]!.typology === me.typology) d++;
  const inner = me.corner ? [] : lots.slice(a, b + 1), alike = me.corner ? [] : lots.slice(c, d + 1), ends = inner.length ? [...feet(inner[0]!), ...feet(inner.at(-1)!)] : [];
  const beside = f.remnants.flatMap((r, k) => { if (!editable(r)) return []; const q = bounds(r.polygon.outer); return ends.some((p) => p.x > q.minX - 1 && p.x < q.maxX + 1 && p.y > q.minY - 1 && p.y < q.maxY + 1 && r.polygon.outer.some((v) => meet(v, p))) ? [k] : []; });
  return { lots, inner, alike, beside };
}

/** The street line of the row's lots and the leftover land taken in with them (m); 0 where they make no one row. */
export function rowFront(doc: Doc, f: FabricResult | undefined, of: readonly PieceRef[], street?: readonly (readonly [Pt, Pt])[], part?: Ring): number {
  if (!f || !of.length) return 0;
  const all = cellsOfPlan(f, doc.handLots), cells = of.flatMap((r) => all.get('lot' in r ? r.lot : `piece-${r.piece}`) ?? []), land = part ? ccw(part) : cells.length === of.length ? stitch(cells.map((c) => ccw(c.ring))) : null;
  const line = land && frontOfRow(land, street ?? of.flatMap((r) => ('lot' in r ? f.lots.find((l) => l.id === r.lot)?.lines ?? [] : [])).filter((x) => x.role === 'front').map((x): [Pt, Pt] => [x.a, x.b]));
  return line ? lineLength(line) : 0;
}

export interface RowPlan { edit: Extract<LotEdit, { kind: 'row-cut' }>; count: number; width: number; /** Lots that would not meet a rule. */ short: number }
/** The most divisions tried for one request, and the steps by which the end lots of an attached row are made wider (m). */
const TRIES = 60, WIDER = [0, 0.6, 1.2, 1.5, 2, 3];

/** Row sizes for a number of attached homes, as even as they go. */
function groupsOf(n: number, least: number, most: number): number[] | null {
  const k = Math.ceil(n / most);
  if (n < least * k) return null;
  return Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
}
/**
 * The best division of a row for a type: the asked number of lots, or the most that all meet their rules. Every division
 * is measured by the plan's own rules before it is offered. Null where none can be drawn.
 */
export function planRow(doc: Doc, sub: { fabric?: FabricResult; roads?: RoadResult }, of: PieceRef[], typology: string, count?: number, street?: [Pt, Pt][], part?: { land: Ring; rest: Ring[] }): RowPlan | null {
  const t = doc.lotMix.typologies.find((x) => x.id === typology), front = rowFront(doc, sub.fabric, of, street, part?.land);
  if (!t || front <= 0) return null;
  const rules = loadCombined(defaultPresetIds(doc)), min = resolveIfApplicable(rules, 'lot.frontage.min', lotInputs(t))?.value ?? 0, aim = Math.max(min, t.targetFrontage ?? 0) || front / of.length;
  const semi = t.kind === 'semi-detached', town = t.kind !== 'detached' && !semi, least = semi ? 2 : t.unitsPerRow?.min ?? 1, most = semi ? 2 : town ? t.unitsPerRow?.max ?? Infinity : Infinity;
  let best: RowPlan | null = null, tries = 0;
  const top = count ?? Math.max(1, Math.floor(front / aim + 1e-6));
  for (let n = top; n >= (count ?? 1) && tries < TRIES; n--) {
    const rows = semi || town ? groupsOf(n, least, most) ?? (count ? [n] : null) : [];
    if (!rows) continue;
    for (const wider of town ? WIDER : [0]) {
      const ends = rows.reduce((s, r) => s + Math.min(2, r), 0), width = (front - ends * wider) / n;
      if (width <= 0 || (!count && width < min - 1e-6)) continue;
      const widths = town ? rows.flatMap((r) => Array.from({ length: r }, (_, i) => width + (i === 0 || i === r - 1 ? wider : 0))) : Array.from({ length: n }, () => width);
      let run = 0; const cuts = widths.slice(0, -1).map((w) => (run += w) / front), edit: RowPlan['edit'] = { kind: 'row-cut', of, cuts, typology, ...(rows.length ? { rows } : {}), ...(street ? { street } : {}), ...(part ? { part } : {}) };
      tries++;
      const p = previewLots(doc, sub, edit);
      if ('refused' in p) continue;
      // A lot beside the row that loses its partner counts too.
      const mine = p.lots.filter((l) => l.lot?.hand), short = p.lots.filter((l) => l.lot && l.lot.status !== 'pass').length + Math.max(0, n - mine.length);
      if (!best || short < best.short) best = { edit, count: n, width, short };
      if (!best.short) return best;
    }
  }
  return best;
}
/** The depth most of the lots are nearest to (m). */
export const depthOf = (lots: readonly Pick<Lot, 'depth'>[]) => { const d = lots.map((l) => l.depth).sort((a, b) => a - b); return d[Math.floor(d.length / 2)] ?? 0; };
