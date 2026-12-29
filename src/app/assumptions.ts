/**
 * What the plan takes for granted (SPEC 6.14): a width set for one street, an opening the road authority has not agreed
 * to, homes nobody has decided on. Each comes from where it is already kept in the project, so nothing is entered twice,
 * and each says who can settle it and which results rest on it.
 */
import { streetLabel } from './streetFaults.ts';
import { polygon, type Pt } from '../geometry/index.ts';
import type { RoadResult } from '../generators/roads/index.ts';
import type { LoadedRuleset } from '../rules/index.ts';
import { APPROVAL_LABEL, MOVEMENT_LABEL, openingsOf } from './access.ts';
import { BLOCK_LABELS, HOME_USES } from './brief.ts';
import { POND_STANDING, pondStanding } from './pondStanding.ts';
import { partialText } from '../yield/yield.ts';
import type { Doc } from './docmodel.ts';
import { closureAt } from '../principles/movement.ts';
import { MODE_LABEL } from './movementOf.ts';
import { landForWidths, rowWidth, widthText } from './streetWidths.ts';

export const SETTLED_BY = {
  planner: 'the planner', client: 'the client or operator', municipality: 'the municipality', road: 'the road authority', engineer: 'an engineer',
} as const;
export type SettledBy = keyof typeof SETTLED_BY;

export interface Assumption {
  id: string;
  kind: 'width' | 'closure' | 'opening' | 'homes' | 'pond';
  label: string;
  /** What is being taken for granted, in words. */
  text: string;
  /** Where it comes from, as the person gave it. */
  from?: string;
  by: SettledBy;
  /** The results that change with it. */
  affects: string;
  at: Pt;
  /** The street or block it is about, to show it on the plan. */
  street?: string; block?: string;
}

type Doc6 = Pick<Doc, 'boundary' | 'streets' | 'accessPoints' | 'planned' | 'brief'>;

export function assumptionsOf(doc: Doc6, rules: LoadedRuleset | null): Assumption[] {
  if (doc.boundary.length < 3) return [];
  const mid = (p: readonly Pt[]) => p[Math.floor(p.length / 2)]!;
  const widths = doc.streets.flatMap((s, i): Assumption[] => (s.width === undefined ? [] : [{
    id: `width:${s.id}`, kind: 'width', label: `${streetLabel(doc.streets, s.id)} is ${s.width} m wide`, text: rules ? widthText(s, rowWidth(rules, s.roadClass)) : '', ...(s.widthFrom ? { from: s.widthFrom } : {}),
    by: 'municipality', affects: 'street land, the rows of lots beside it, homes and density', at: mid(s.points), street: s.id,
  }]));
  const closures = doc.streets.flatMap((s, i) => (s.closures ?? []).map((c): Assumption => ({
    id: `closure:${s.id}:${c.id}`, kind: 'closure', label: `${streetLabel(doc.streets, s.id)} is closed part way`, text: c.open.length ? `May pass: ${c.open.map((m) => MODE_LABEL[m].toLowerCase()).join(', ')}.` : 'Nobody may pass.',
    by: 'municipality', affects: 'routes for cars and trucks, and traffic on other streets', at: closureAt(s.points, c), street: s.id,
  })));
  const openings = openingsOf(doc.boundary, doc.streets, doc.accessPoints), affects = 'where streets meet the site edge, traffic and phases';
  const points = doc.accessPoints.flatMap((a, i): Assumption[] => {
    if (a.approval === 'approved') return [];
    const streets = openings.filter((o) => o.access?.id === a.id).map((o) => o.label), use = streets.length ? `${streets.join(' and ')} ${streets.length === 1 ? 'uses' : 'use'} it.` : 'No street ends at it.';
    return [{ id: `access:${a.id}`, kind: 'opening', label: `Access ${i + 1}: ${APPROVAL_LABEL[a.approval ?? 'none'].toLowerCase()}`, text: `${MOVEMENT_LABEL[a.movement]}. ${use}`, ...(a.approvalFrom ? { from: a.approvalFrom } : {}), by: 'road', affects, at: a.at }];
  });
  const loose = openings.filter((o) => !o.access), names = loose.map((o) => `${o.label}, ${o.end}`).join('; ');
  const bare: Assumption[] = loose.length ? [{ id: 'open', kind: 'opening', label: `${loose.length === 1 ? '1 street end meets' : `${loose.length} street ends meet`} the site edge with no access point`, text: `${names}.`, by: 'road', affects, at: loose[0]!.at }] : [];
  const homes = doc.planned.flatMap((b): Assumption[] => (HOME_USES.includes(b.use) && doc.brief.find((x) => x.id === b.item)?.homesOpen ? [{
    id: `homes:${b.id}`, kind: 'homes', label: `${BLOCK_LABELS[b.use]}: homes not decided`, text: 'Left out of every total.', by: 'client', affects: 'homes, density, traffic, parking and parkland', at: b.ring[0]!, block: b.id,
  }] : []));
  // A pond Plot sized holds what cleans the water. The room a large storm needs is land still to be found, not none.
  const ponds = doc.planned.flatMap((b): Assumption[] => {
    if (b.use !== 'stormwater') return [];
    const i = doc.brief.find((x) => x.id === b.item), sized = i?.area === null && !i.flood, how = pondStanding(b, i), base = { kind: 'pond' as const, by: 'engineer' as const, affects: 'the size and place of the pond, and the lots beside it', at: b.ring[0]!, block: b.id };
    return [
      ...(sized ? [{ ...base, id: `pond:${b.id}`, label: 'Stormwater pond: sized for water quality only', text: 'Flood storage is not sized, so more land may be needed.' }] : []),
      ...(how !== 'supported' ? [{ ...base, id: `pond-place:${b.id}`, label: `Stormwater pond, location: ${POND_STANDING[how].label.toLowerCase()}`, text: POND_STANDING[how].text }] : []),
    ];
  });
  return [...widths, ...closures, ...points, ...bare, ...homes, ...ponds];
}

/** The same for a sheet: one line for each kind, only where there is something to say. */
export function assumptionNotes(list: readonly Assumption[], more?: { roads: Pick<RoadResult, 'roads'>; doc: Doc6; rules: LoadedRuleset; undecided: readonly { label: string; areaM2: number }[] }): string[] {
  const of = (k: Assumption['kind']) => list.filter((a) => a.kind === k), widths = of('width'), openings = of('opening');
  const extra = more && widths.length ? Math.round(landForWidths(polygon([...more.doc.boundary]), more.roads, more.doc.streets, (c) => rowWidth(more.rules, c))) : 0;
  const partial = partialText(more?.undecided ?? []);
  return [
    ...(widths.length ? [`Assumed right-of-way widths, to be confirmed by the municipality: ${widths.map((a) => `${a.label}. ${a.text}${a.from ? ` Source: ${a.from}.` : ' No source given.'}`).join(' ')}${extra ? ` Together they take ${Math.abs(extra).toLocaleString('en-CA')} m² ${extra > 0 ? 'more' : 'less'} than the class widths.` : ''}`] : []),
    ...(of('closure').length ? [`Street closures to be confirmed by the municipality: ${of('closure').map((a) => `${a.label}. ${a.text}`).join(' ')}`] : []),
    ...(openings.length ? [`Openings to be confirmed with the road authority: ${openings.map((a) => (a.id === 'open' ? a.text.replace(/\.$/, '') : a.label.replace(': permission not confirmed', ''))).join('; ')}.`] : []),
    ...(of('pond').some((a) => a.id.startsWith('pond-place:')) ? ['The stormwater pond is a preliminary location. No drainage study is recorded for it.'] : []),
    ...(of('pond').some((a) => a.id.startsWith('pond:')) ? ['The stormwater pond is sized for water quality only. Land for flood storage is still to be found.'] : []),
    ...(partial ? [partial] : []),
  ];
}
