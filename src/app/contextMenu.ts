/**
 * The right-click (or long press) menu on the plan. It offers what applies to
 * the thing under the pointer and stays short: anything with more to it opens
 * the card or view that already does the job.
 */
import { streetLabel } from './streetFaults.ts';
import { DECISION_LABEL, decisionOf, type Marked } from './decisionMarks.ts';
import { DECISION_CHOICES } from './decisions.ts';
import { polygonArea, type Pt, type Ring } from '../geometry/index.ts';
import { BLOCK_USES } from '../principles/blocks.ts';
import { siteBlocks } from './blockSitePlan.ts';
import { BLOCK_LABELS, defaultBlockArea } from './brief.ts';
import { defaultPresetIds } from './docmodel.ts';
import { areaText, metres, newMeasure } from './measure.ts';
import { className, roadClasses } from './rulesets.ts';
import { useStore } from './store.ts';
import { POINT_USES, pointLabel } from './planPoints.ts';
import { closestOnSegment } from '../geometry/index.ts';
import { useUi } from './uiStore.ts';
import { viewsFor, type ViewId } from './views.ts';

export interface MenuItem { id: string; label: string; hint?: string; on?: boolean; run?: () => void; sub?: MenuItem[] }
export interface PlanMenu { title: string; detail: string; items: MenuItem[] }

const st = () => useStore.getState();
const ui = () => useUi.getState();

/** Copy text, and say so. */
export async function copyText(text: string): Promise<void> {
  try { await navigator.clipboard.writeText(text); ui().showToast('Copied'); } catch { ui().showToast('This browser did not allow copying'); }
}

/** The street whose right-of-way a point lies in. */
export function pickStreet(p: Pt, roads: readonly { id: string; centreline: readonly Pt[]; width: number }[]): string | undefined {
  let best: string | undefined, bestD = Infinity;
  for (const r of roads) for (let i = 0; i + 1 < r.centreline.length; i++) {
    const d = closestOnSegment(p, r.centreline[i]!, r.centreline[i + 1]!).dist;
    if (d <= r.width / 2 && d < bestD) { best = r.id; bestD = d; }
  }
  return best;
}

export function openView(id: ViewId): void {
  ui().setView(id);
  if (id === 'grading') ui().setStep(5); else if (id !== 'mockup') ui().setStep(6);
}

/** Show the site plan of one block. */
export function openSitePlan(block: string): void {
  ui().setSheetOptions({ siteBlock: block });
  openView('site-plan');
}

interface Target { title: string; detail: string; ring: readonly Pt[]; items: MenuItem[] }

/** What is selected, in words, with the actions that belong to it. */
function target(): Target | null {
  const { selection: sel, sub, doc, gen, optionIndex } = st(), f = sub.fabric;
  const lot = sel.lot ? f?.lots.find((l) => l.id === sel.lot) : undefined;
  if (lot) {
    const of = { lot: lot.id }, types = doc.lotMix.typologies;
    const items: MenuItem[] = [
      { id: 'lot-type', label: 'Building type', sub: types.map((t) => ({ id: `lot-type-${t.id}`, label: t.label ?? t.id, on: t.id === lot.typology, run: () => st().editLot({ kind: 'retype', of, typology: t.id }) })) },
      { id: 'lot-split', label: 'Split in two', run: () => st().editLot({ kind: 'split-square', of }) },
      { id: 'lot-join', label: 'Combine with...', run: () => st().startLotTool({ kind: 'join', of }) },
      { id: 'lot-delete', label: 'Delete lot', hint: 'Del', run: () => st().editLot({ kind: 'remove', of }) },
    ];
    if (lot.violations[0]) items.push({ id: 'why', label: 'Why it is flagged', run: () => ui().setWhy({ kind: 'violation', violation: lot.violations[0]! }) });
    return { title: `Lot ${lot.number}`, detail: `${metres(lot.frontage)} frontage, ${metres(lot.depth)} deep, ${areaText(lot.area)}`, ring: lot.polygon.outer, items };
  }
  const m = sel.massing !== undefined ? f?.massings[sel.massing] : undefined;
  if (m) return { title: `Apartments ${m.id}`, detail: `${m.storeys} storeys, ${m.units} units`, ring: m.polygon.outer, items: [] };
  const r = sel.remnant !== undefined ? f?.remnants[sel.remnant] : undefined;
  if (r) {
    const b = r.planned ? f?.placed?.find((x) => x.id === r.planned) : undefined, area = areaText(polygonArea(r.polygon));
    if (!b) return { title: 'Undecided land', detail: area, ring: r.polygon.outer, items: [] };
    const items: MenuItem[] = [
      { id: 'use', label: 'Change use', sub: BLOCK_USES.map((u) => ({ id: `use-${u}`, label: BLOCK_LABELS[u], on: u === b.use, run: () => st().setPlannedUse(b.id, u) })) },
      decisionItem('block', b.id, doc.planned.find((p) => p.id === b.id) ?? {}),
      { id: 'move', label: 'Move block', run: () => st().startPlacingBlock({ block: b.id }) },
    ];
    if (b.shops ?? b.flats) {
      const place = doc.planned.find((p) => p.id === b.id)?.parking?.place;
      items.push({ id: 'parking', label: 'Parking', sub: ([['Plot decides', undefined], ['Behind the building', 'behind'], ['Beside the building', 'beside']] as const).map(([label, v]) => ({ id: `parking-${v ?? 'auto'}`, label, on: place === v, run: () => st().setPlannedParking(b.id, { place: v }) })) });
    }
    if (f && siteBlocks(f).some((x) => x.id === b.id)) items.unshift({ id: 'site-plan', label: 'Open its site plan', run: () => openSitePlan(b.id) });
    return { title: b.label, detail: [area, b.homes > 0 ? `${b.homes} homes` : '', b.floor > 0 ? `${areaText(b.floor)} of shops` : ''].filter(Boolean).join(', '), ring: r.polygon.outer, items };
  }
  const i = sel.street ? doc.streets.findIndex((x) => x.id === sel.street) : -1, s = doc.streets[i];
  if (s) {
    const road = sub.roads?.roads.find((x) => x.id === s.id);
    return {
      title: streetLabel(doc.streets, s.id), detail: road ? `${metres(road.length)} long, ${metres(road.width)} wide` : '', ring: road?.centreline ?? s.points,
      items: [
        { id: 'class', label: 'Change class', sub: roadClasses(defaultPresetIds(doc)).map((c) => ({ id: `class-${c}`, label: className(c), on: c === s.roadClass, run: () => st().setStreetClass(c) })) },
        decisionItem('street', s.id, s),
        { id: 'delete', label: 'Delete street', hint: 'Del', run: () => st().deleteSelectedStreet() },
      ],
    };
  }
  const stall = sel.stall ? gen.result?.options[optionIndex]?.stalls.find((x) => x.id === sel.stall) : undefined;
  if (stall) return { title: `Stall ${stall.id}`, detail: `${stall.angle}\u00b0`, ring: stall.ring, items: [] };
  const z = sel.zone && sel.zone !== doc.zones.id ? doc.zones.children.find((c) => c.id === sel.zone) : undefined;
  if (z) return { title: z.name, detail: areaText(polygonArea(z.geometry)), ring: z.geometry.outer, items: [] };
  return null;
}

const decisionItem = (kind: 'street' | 'block', id: string, x: Marked & { keep?: boolean }): MenuItem => ({
  id: 'decision', label: 'Decision', sub: DECISION_CHOICES[kind].map((d) => ({ id: `decision-${d}`, label: DECISION_LABEL[d], on: d === decisionOf(x), run: () => st().decide(kind, id, { state: d }) })),
});

/** The menu for the current selection, opened at a point on the plan. */
export function planMenu(at: Pt): PlanMenu {
  const t = target(), { doc } = st(), u = ui(), hasSite = doc.boundary.length >= 3;
  const items: MenuItem[] = [...(t?.items ?? [])];
  if (t) {
    items.push({ id: 'zoom', label: 'Zoom to it', run: () => st().frameTo([...t.ring] as Ring) });
    items.push({ id: 'copy', label: 'Copy figures', run: () => void copyText(`${t.title}: ${t.detail}`) });
  }
  if (hasSite) items.push({ id: 'measure', label: 'Measure from here', hint: 'M', run: () => ui().setMeasure(newMeasure([at])) });
  if (hasSite && doc.mode === 'subdivision' && doc.streets.length > 0) {
    items.push({ id: 'add', label: 'Add a block here', sub: BLOCK_USES.filter((x) => x === 'stormwater' || defaultBlockArea(x) !== null).map((x) => ({ id: `add-${x}`, label: BLOCK_LABELS[x], run: () => st().addBlockAt(x, at) })) });
  }
  if (hasSite && doc.mode === 'subdivision') {
    items.push({ id: 'star', label: 'Put a star here', sub: POINT_USES.map((x) => ({ id: `star-${x}`, label: pointLabel({ use: x }), run: () => st().addPoint(x, at) })) });
    items.push({ id: 'draw-phase', label: 'Draw a phase', run: () => st().startPhase() });
    items.push({ id: 'draw-block', label: 'Draw a block', sub: BLOCK_USES.map((x) => ({ id: `draw-${x}`, label: BLOCK_LABELS[x], run: () => st().startBlock(x) })) });
    if (doc.streets.some((s) => s.keep || s.mark)) items.push({ id: 'redo-area', label: 'Redraw the streets in this area', run: () => st().redoArea(at) });
  }
  if (hasSite) {
    const formal = u.step === 6 ? u.view : 'mockup';
    items.push({ id: 'view', label: 'Show as', sub: viewsFor(doc.mode, !!doc.ground).filter((v) => v.ready).map((v) => ({ id: `view-${v.id}`, label: v.label, on: v.id === (u.view === 'grading' && u.step === 5 ? 'grading' : formal), run: () => openView(v.id) })) });
    items.push({ id: 'fit', label: 'Fit the plan', hint: 'F', run: () => u.fitPlan() });
  }
  return { title: t?.title ?? (hasSite ? 'Plan' : 'No site yet'), detail: t?.detail ?? '', items };
}
