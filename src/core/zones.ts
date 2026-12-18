/**
 * The zone tree (SPEC section 3.1). Everything is a nested polygon: a site
 * holds blocks, blocks hold sub-areas, sub-areas hold lots, lots hold
 * elements. Each node has a program and an optional ruleset binding; children
 * inherit the binding and add their own overrides on top.
 *
 * Pure data and functions; no UI.
 */
import { difference, intersection, polygonArea, totalArea, type Polygon } from '../geometry/index.ts';
import type { ComplianceMode, OverrideLayer, Overrides } from '../rules/index.ts';

export type ZoneKind = 'site' | 'block' | 'subarea' | 'lot' | 'element';

export type ProgramKind =
  | 'surface_parking' | 'road_network' | 'lot_fabric' | 'apartment_block' | 'open_space'
  | 'swm_facility' | 'pedestrian_network' | 'landscape' | 'road' | 'manual';

export interface Program {
  kind: ProgramKind;
  /** Generator parameters (design choices, not by-law values). */
  params?: Record<string, unknown>;
}

export interface RulesetBinding {
  /** Preset ids; when set, replaces the inherited list. */
  presetIds?: string[];
  /** Option choices; merged over inherited ones. */
  settings?: Record<string, string>;
  /** Rule value overrides at this level; stacked over inherited layers. */
  overrides?: Overrides;
  /** Compliance mode; inherited when absent. */
  mode?: ComplianceMode;
}

export interface ZoneNode {
  id: string;
  name: string;
  kind: ZoneKind;
  geometry: Polygon;
  program?: Program;
  rules?: RulesetBinding;
  /** drawn: by hand. generated: by a generator. edited: generated, then changed by hand. */
  source: 'drawn' | 'generated' | 'edited';
  /** Pinned nodes survive regeneration unchanged. */
  pinned?: boolean;
  /** Free-form facts for checks and labels (lot number, typology, status ...). */
  props?: Record<string, unknown>;
  children: ZoneNode[];
}

export interface EffectiveBinding {
  presetIds: string[];
  settings: Record<string, string>;
  overrides: OverrideLayer[];
  mode: ComplianceMode;
}

let counter = 0;
export const newId = (prefix = 'z') => `${prefix}${(++counter).toString(36)}${Date.now().toString(36).slice(-4)}`;

export function zone(kind: ZoneKind, name: string, geometry: Polygon, extra: Partial<ZoneNode> = {}): ZoneNode {
  return { id: extra.id ?? newId(kind[0]), name, kind, geometry, source: 'drawn', children: [], ...extra };
}

/** Depth-first walk. */
export function* walk(node: ZoneNode, path: ZoneNode[] = []): Generator<{ node: ZoneNode; path: ZoneNode[] }> {
  yield { node, path };
  for (const c of node.children) yield* walk(c, [...path, node]);
}

export function find(root: ZoneNode, id: string): { node: ZoneNode; path: ZoneNode[] } | undefined {
  for (const w of walk(root)) if (w.node.id === id) return w;
  return undefined;
}

/**
 * The binding in force at a node: preset ids and mode from the nearest node
 * that sets them, settings merged down the path, and one override layer per
 * node that has overrides (named after the node), root first so deeper wins.
 */
export function effectiveBinding(root: ZoneNode, id: string, defaults: { presetIds: string[]; mode: ComplianceMode }): EffectiveBinding {
  const hit = find(root, id);
  if (!hit) throw new Error(`No zone ${id}`);
  const chain = [...hit.path, hit.node];
  const out: EffectiveBinding = { presetIds: defaults.presetIds, settings: {}, overrides: [], mode: defaults.mode };
  for (const n of chain) {
    const b = n.rules;
    if (!b) continue;
    if (b.presetIds) out.presetIds = b.presetIds;
    if (b.mode) out.mode = b.mode;
    if (b.settings) out.settings = { ...out.settings, ...b.settings };
    if (b.overrides && Object.keys(b.overrides).length) out.overrides.push({ name: `${n.kind} ${n.name}`, values: b.overrides });
  }
  return out;
}

export interface AreaRollup {
  id: string;
  name: string;
  kind: ZoneKind;
  program?: ProgramKind;
  area: number;
  /** Area covered by children. */
  assigned: number;
  /** Area of the node not covered by any child. */
  unassigned: number;
  children: AreaRollup[];
}

/** Area accounting rolled up the tree. */
export function rollup(node: ZoneNode): AreaRollup {
  const area = polygonArea(node.geometry);
  const kids = node.children.map(rollup);
  const assigned = node.children.length ? totalArea(intersection(node.children.map((c) => c.geometry), [node.geometry])) : 0;
  return { id: node.id, name: node.name, kind: node.kind, program: node.program?.kind, area, assigned, unassigned: Math.max(0, area - assigned), children: kids };
}

/** Total area by program across the whole tree (leaf-most programmed nodes). */
export function areaByProgram(root: ZoneNode): Record<string, number> {
  const out: Record<string, number> = {};
  const visit = (n: ZoneNode) => {
    const programmedKids = n.children.filter((c) => c.program);
    if (n.program && !programmedKids.length) out[n.program.kind] = (out[n.program.kind] ?? 0) + polygonArea(n.geometry);
    n.children.forEach(visit);
  };
  visit(root);
  return out;
}

export interface PartitionProblem {
  kind: 'outside-parent' | 'overlap';
  ids: string[];
  area: number;
}

/** Children must sit inside their parent and must not overlap each other (beyond tol m2). */
export function checkPartition(node: ZoneNode, tol = 1e-6): PartitionProblem[] {
  const out: PartitionProblem[] = [];
  const kids = node.children;
  for (const c of kids) {
    const outside = totalArea(difference([c.geometry], [node.geometry]));
    if (outside > tol) out.push({ kind: 'outside-parent', ids: [c.id], area: outside });
  }
  for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
    const a = totalArea(intersection([kids[i]!.geometry], [kids[j]!.geometry]));
    if (a > tol) out.push({ kind: 'overlap', ids: [kids[i]!.id, kids[j]!.id], area: a });
  }
  return out;
}

/**
 * Replace a node's generated children with new ones, keeping pinned and
 * hand-drawn children. New children that overlap a kept child are clipped
 * around it, so hand edits always win.
 */
export function replaceGenerated(node: ZoneNode, generated: ZoneNode[]): ZoneNode {
  const kept = node.children.filter((c) => c.pinned || c.source !== 'generated');
  const keptGeom = kept.map((c) => c.geometry);
  const clipped: ZoneNode[] = [];
  for (const g of generated) {
    const parts = keptGeom.length ? difference([g.geometry], keptGeom) : [g.geometry];
    parts.forEach((geometry, k) => {
      if (polygonArea(geometry) > 1e-6) clipped.push({ ...g, id: parts.length > 1 ? `${g.id}.${k}` : g.id, geometry, source: 'generated' });
    });
  }
  return { ...node, children: [...kept, ...clipped] };
}

/** Immutable update of one node by id. */
export function updateNode(root: ZoneNode, id: string, fn: (n: ZoneNode) => ZoneNode): ZoneNode {
  if (root.id === id) return fn(root);
  let changed = false;
  const children = root.children.map((c) => {
    const u = updateNode(c, id, fn);
    if (u !== c) changed = true;
    return u;
  });
  return changed ? { ...root, children } : root;
}

export function removeNode(root: ZoneNode, id: string): ZoneNode {
  const has = root.children.some((c) => c.id === id);
  const children = has ? root.children.filter((c) => c.id !== id) : root.children.map((c) => removeNode(c, id));
  return { ...root, children };
}
