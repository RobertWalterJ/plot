/**
 * Pattern-driven lot layout. Runs the lot generator block by block with each
 * block's own housing mix from the TOD gradient, and places apartment massing
 * on the core blocks. Without a gradient every block takes the base mix,
 * which is the same as one lot generator run. Pure function.
 */
import { centroid, polygonArea, type Polygon } from '../geometry/index.ts';
import { generateLots, type Lot, type LotInput, type LotResult, type Typology } from '../generators/lots/index.ts';
import { placeMassing, type MassingContext, type MassingDesign, type MassingResult } from '../generators/massing/index.ts';
import type { Violation } from '../rules/index.ts';
import { buildGraph, type Graph, type NetLine } from './network.ts';
import { todGradient, type BlockGradient, type TodParams } from './tod.ts';
import { walkshed, type UnitPoint } from './metrics.ts';

export interface PatternLayoutInput extends Omit<LotInput, 'blocks' | 'startNumber'> {
  blocks: readonly Polygon[];
  /** Street and walkway centrelines for the pedestrian network. */
  network: readonly NetLine[];
  tod?: TodParams;
  massing?: { design: MassingDesign; context?: MassingContext };
  /** Walking radii for the walkshed metric (m). */
  walkshedRadii?: readonly number[];
}

export interface PatternLayout {
  lots: Lot[];
  remnants: LotResult['remnants'];
  massings: (MassingResult & { block: number })[];
  gradient: BlockGradient[] | null;
  /** Units on each block, lots and apartments together. */
  blockUnits: number[];
  walkshed: { radius: number; units: number; share: number }[] | null;
  metrics: { lots: number; units: number; apartmentUnits: number; blockArea: number; unitsPerHa: number };
  violations: Violation[];
  notes: string[];
}

export function patternLayout(input: PatternLayoutInput): PatternLayout {
  const graph: Graph = buildGraph(input.network);
  const gradient = input.tod ? todGradient(input.blocks, graph, input.tod) : null;
  const lots: Lot[] = [];
  const remnants: LotResult['remnants'] = [];
  const massings: PatternLayout['massings'] = [];
  const violations: Violation[] = [];
  const notes: string[] = [];
  const blockUnits = input.blocks.map(() => 0);
  let next = 1;

  input.blocks.forEach((block, b) => {
    const g = gradient?.[b];
    if (g?.apartment && input.massing) {
      const m = placeMassing({ id: `A${b + 1}`, lot: block, row: input.row, rules: input.rules, resolveOptions: input.resolveOptions, mode: input.mode, ...input.massing });
      massings.push({ ...m, block: b });
      violations.push(...m.violations);
      blockUnits[b] = m.units;
      return;
    }
    const typologies: Typology[] = g ? input.typologies.map((t) => ({ ...t, share: (g.mix[t.id] ?? 0) * 100 })).filter((t) => t.share > 0) : [...input.typologies];
    if (!typologies.length) return;
    const r = generateLots({ ...input, blocks: [block], typologies, startNumber: next });
    // Numbering carries on from block to block, so lot ids stay unique.
    for (const l of r.lots) lots.push({ ...l, block: b });
    remnants.push(...r.remnants);
    violations.push(...r.violations);
    blockUnits[b] = r.metrics.units;
    next += r.lots.length;
  });
  if (gradient && !input.massing && gradient.some((g) => g.apartment)) notes.push('Core blocks are marked for apartments, but no massing design was given, so they take the core mix as lots.');

  const blockArea = input.blocks.reduce((s, p) => s + polygonArea(p), 0);
  const units = blockUnits.reduce((s, u) => s + u, 0);
  const apartmentUnits = massings.reduce((s, m) => s + m.units, 0);
  let shed: PatternLayout['walkshed'] = null;
  if (input.tod) {
    const points: UnitPoint[] = [
      ...lots.map((l) => ({ at: centroid(l.polygon.outer), units: l.units })),
      ...massings.map((m) => ({ at: centroid(input.blocks[m.block]!.outer), units: m.units })),
    ];
    shed = walkshed(graph, input.tod.station, points, input.walkshedRadii ?? []);
  }
  return {
    lots, remnants, massings, gradient, blockUnits, walkshed: shed,
    metrics: { lots: lots.length, units, apartmentUnits, blockArea, unitsPerHa: blockArea > 0 ? units / (blockArea / 1e4) : 0 },
    violations, notes,
  };
}
