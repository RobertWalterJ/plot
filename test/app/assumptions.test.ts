/** Widths set for one street, what the road authority has said of each opening, and homes not decided (SPEC 6.14). The sites are invented. */
import { beforeEach, describe, expect, it } from 'vitest';
import { polygon, pt, type Pt } from '../../src/geometry/index.ts';
import { openingsOf, riroOnly, singleAccess, solverAccess, type SiteAccess } from '../../src/app/access.ts';
import { assumptionNotes, assumptionsOf } from '../../src/app/assumptions.ts';
import { parcelsOf } from '../../src/app/blockPlanOf.ts';
import { blockLoad, guestSuites, sanitiseBrief } from '../../src/app/brief.ts';
import { asDrawn } from '../../src/app/decisionMarks.ts';
import { bindingFor, centrelinesOf, defaultPresetIds, migrateDoc, type Doc } from '../../src/app/docmodel.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { curvedStreets } from '../../src/app/pattern.ts';
import { loadCombined, roadClasses } from '../../src/app/rulesets.ts';
import { useStore } from '../../src/app/store.ts';
import { landForWidths, rowOverlaps, rowWidth, streetWidth } from '../../src/app/streetWidths.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { undecidedHomes, yieldFromLayout } from '../../src/app/yieldRun.ts';
import { findPattern } from '../../src/principles/presets.ts';
import { fabricRequest, layoutStreets } from '../fabricChecks.ts';

const SITE = [pt(0, 0), pt(500, 0), pt(500, 300), pt(0, 300)];
const NS = { id: 'ns', points: [pt(250, 0), pt(250, 300)], roadClass: 'major-local', keep: true }, EW = { id: 'ew', points: [pt(0, 150), pt(500, 150)], roadClass: 'major-local', keep: true };
const A: SiteAccess = { id: 'a', at: pt(250, 0), externalClass: 'collector', movement: 'full' };
const FLATS: Pt[] = [pt(275, 175), pt(355, 175), pt(355, 255), pt(275, 255)];
const base = layoutStreets(SITE, [], 'curvilinear', 'grid').doc;
const flats = (more: object) => ({ planned: [{ id: 'p', item: 'b', use: 'apartment' as const, ring: FLATS, keep: true }], brief: [{ id: 'b', use: 'apartment' as const, count: 1, area: null, ...more }] });
const doc = (more: Partial<Doc> = {}): Doc => ({ ...base, streets: [NS, EW], accessPoints: [A], ...more });
const rulesOf = (d: Doc) => loadCombined(defaultPresetIds(d));
const roadsOf = (d: Doc) => computeRoads({ site: polygon([...d.boundary]), streets: centrelinesOf(d.streets), binding: bindingFor(d, d.zones.id), minBlockArea: DEFAULTS.minBlockArea, regular: d.lotMix.regular });
const propose = (d: Doc) => curvedStreets(d, findPattern('curvilinear')!, rulesOf(d), roadClasses(defaultPresetIds(d)));
const st = () => useStore.getState();
const CLASS = rowWidth(rulesOf(base), 'major-local')!;

describe('a right-of-way width for one street', () => {
  const wide = doc({ streets: [{ ...NS, width: CLASS + 10 }, EW] });
  it('changes that street and no other, and keeps the class width for comparison', () => {
    const [was, now] = [roadsOf(doc()), roadsOf(wide)], at = (r: typeof was, id: string) => r.roads.find((x) => x.id === id)!;
    expect(at(now, 'ns').width).toBe(CLASS + 10);
    expect(at(now, 'ns').requirement.value).toBe(CLASS);
    expect(at(now, 'ew').width).toBe(CLASS);
    expect(at(now, 'ns').centreline).toEqual(at(was, 'ns').centreline);
  });
  it('counts the land once where streets cross: length times width would count it twice', () => {
    const more = landForWidths(polygon(SITE), roadsOf(wide), wide.streets, (c) => rowWidth(rulesOf(wide), c));
    expect(more).toBeCloseTo(10 * (300 - CLASS), 0);
    // It is the change in the streets' own area, less what the rounded corners do.
    expect(roadsOf(wide).metrics.roadArea - roadsOf(doc()).metrics.roadArea).toBeCloseTo(more, -2);
    const narrow = doc({ streets: [{ ...NS, width: CLASS - 4 }, EW] });
    expect(landForWidths(polygon(SITE), roadsOf(narrow), narrow.streets, (c) => rowWidth(rulesOf(narrow), c))).toBeCloseTo(-4 * (300 - CLASS), 0);
    expect(landForWidths(polygon(SITE), roadsOf(doc()), doc().streets, () => CLASS)).toBe(0);
  });
  it('keeps the width and the fixed block when the streets are drawn again, and lists where they meet', () => {
    const d = doc({ streets: [{ ...NS, width: CLASS + 40, widthFrom: 'Concept drawing' }, EW], ...flats({}) }), r = propose(d);
    expect(r.streets.find((s) => s.id === 'ns')).toEqual(d.streets[0]);
    expect(r.planned.find((b) => b.id === 'p')!.ring).toEqual(FLATS);
    expect(rowOverlaps(d, (s) => streetWidth(rulesOf(d), s)!, 'ns')[0]!.area).toBeCloseTo((250 + CLASS / 2 + 20 - 275) * 80, 3);
    expect(r.notes.join(' ')).toContain('fixed blocks and fixed streets overlap');
    // No street Plot adds takes the width of the one that was set.
    expect(r.streets.every((s) => s.id === 'ns' || s.width === undefined)).toBe(true);
  }, 60_000);
  it('is saved with its source, and a width out of range is not', () => {
    const again = (s: object) => migrateDoc(JSON.parse(JSON.stringify(doc({ streets: [{ ...NS, ...s }, EW] })))).streets[0]!;
    expect(again({ width: 30, widthFrom: 'Letter' })).toMatchObject({ width: 30, widthFrom: 'Letter' });
    expect(again({ width: 0, widthFrom: 'Letter' })).not.toHaveProperty('width');
    expect(again({ width: 0, widthFrom: 'Letter' })).not.toHaveProperty('widthFrom');
  });
});

describe('what the road authority has said', () => {
  const [ok, no] = [{ ...A, approval: 'approved' as const }, { ...A, approval: 'refused' as const }];
  it('leaves a refused point out of the layout and the access checks, and keeps it in the project', () => {
    expect(solverAccess([A], SITE)).toHaveLength(1);
    expect(solverAccess([no], SITE)).toHaveLength(0);
    expect(singleAccess([ok, { ...no, id: 'b', at: pt(0, 150) }])).toBe(true);
    expect(riroOnly([no, { ...A, id: 'b', movement: 'right-in-right-out' }])).toBe(true);
    expect(migrateDoc(JSON.parse(JSON.stringify(doc({ accessPoints: [{ ...no, approvalFrom: 'Letter, 3 May' }] })))).accessPoints[0]).toMatchObject({ approval: 'refused', approvalFrom: 'Letter, 3 May' });
  });
  it('stays unconfirmed however often the plan is drawn, and a refused opening in use is sent back', () => {
    const d = doc(), r = propose(d), after = { ...d, streets: r.streets };
    expect(d.accessPoints).toEqual([A]);
    expect(assumptionsOf(after, rulesOf(d)).find((a) => a.id === 'access:a')).toMatchObject({ by: 'road', label: 'Access 1: permission not confirmed' });
    expect(propose(doc({ accessPoints: [no, { ...A, id: 'b', at: pt(500, 150) }] })).notes.join(' ')).toContain('the road authority has refused permission');
  }, 60_000);
  it('lists every street that meets the edge, with a point or without', () => {
    const o = openingsOf(SITE, [NS, EW, { id: 'in', points: [pt(100, 150), pt(100, 200)] }], [A]);
    expect(o.map((x) => [x.street, x.at.x, x.at.y, x.access?.id ?? null])).toEqual([['ns', 250, 0, 'a'], ['ns', 250, 300, null], ['ew', 0, 150, null], ['ew', 500, 150, null]]);
    const list = assumptionsOf(doc({ accessPoints: [ok] }), rulesOf(doc()));
    // The three without a point are one line, each end told apart.
    expect(list.filter((a) => a.kind === 'opening').map((a) => a.text)).toEqual(['Street 1, north end; Street 2, west end; Street 2, east end.']);
  });
  it('an edge in the app never sets it, and only a refusal makes the layout old', () => {
    useStore.getState().run('test', { ...doc() }, 'test');
    const was = st().doc.accessPoints;
    st().setApproval('a', 'approved', 'Meeting notes');
    expect(st().doc.accessPoints[0]).toMatchObject({ approval: 'approved', approvalFrom: 'Meeting notes', movement: 'full' });
    expect(asDrawn(st().doc.accessPoints)).toBe(asDrawn(was));
    st().updateAccessPoint('a', { externalClass: 'arterial' });
    expect(st().doc.accessPoints[0]).toMatchObject({ approval: 'approved' });
    st().setApproval('a', 'refused');
    expect(asDrawn(st().doc.accessPoints)).not.toBe(asDrawn(was));
    st().setApproval('a', null);
    expect(st().doc.accessPoints[0]).not.toHaveProperty('approval');
    expect(st().doc.accessPoints[0]).not.toHaveProperty('approvalFrom');
  });
});

describe('homes not decided', () => {
  const laid = (more: object) => { const d = doc(flats(more)), roads = roadsOf(d), f = computeFabric(fabricRequest(d, roads)); return { d, roads, f, y: yieldFromLayout(d, roads, f)! }; };
  const open = laid({ homesOpen: true }), given = laid({ homes: 40 }), blank = laid({});
  it('adds nothing to the totals, draws no building, and says the totals are partial', () => {
    const b = open.f.placed!.find((x) => x.id === 'p')!;
    expect(b).toMatchObject({ homes: 0, trips: 0, homesOpen: true });
    expect(b.flats ?? null).toBeNull();
    expect(undecidedHomes(open.f)).toHaveLength(1);
    expect(open.y.partial).toContain('the number of homes is not decided for Apartments');
    expect(open.y.byKey['units.total']!.value).toBe(open.f.metrics.units);
    expect(parcelsOf(open.roads, open.f).find((x) => x.use === 'apartment')!.homes).toBeNull();
  });
  it('is not what a blank count means, and goes once a number is given', () => {
    for (const x of [given, blank]) { expect(x.y.partial).toBeUndefined(); expect(x.f.placed!.find((b) => b.id === 'p')!.homes).toBeGreaterThan(0); }
    expect(given.y.byKey['units.total']!.value!).toBeGreaterThan(open.y.byKey['units.total']!.value!);
    // The land, streets and lots round it are the same either way.
    expect(given.f.lots.map((l) => l.polygon)).toEqual(open.f.lots.map((l) => l.polygon));
  });
  it('does not fail a density target on homes still to come', () => {
    const y = yieldFromLayout({ ...open.d, yield: { ...open.d.yield, densityTarget: 'gp-mtsa-subway' } }, open.roads, open.f)!;
    expect(y.violations.some((v) => v.ruleId.startsWith('density.target'))).toBe(false);
    expect(y.notes.join(' ')).toContain('The density target is not tested');
  });
  it('guest suites are never homes', () => {
    const [b] = sanitiseBrief([{ id: 'x', use: 'commercial', count: 2, area: null, suites: 30 }]);
    expect(guestSuites([b!])).toBe(60);
    expect(blockLoad(b).homes).toBe(0);
  });
});

describe('the list of assumptions', () => {
  beforeEach(() => { useStore.getState().run('test', { ...doc(flats({ homesOpen: true })) }, 'test'); });
  it('follows a change of width or a number supplied, and leaves what is fixed', () => {
    const list = () => assumptionsOf(st().doc, rulesOf(st().doc));
    expect(list().filter((a) => a.kind === 'width')).toHaveLength(0);
    st().setStreetWidth('ns', CLASS + 4, 'Concept drawing');
    expect(list().find((a) => a.kind === 'width')).toMatchObject({ from: 'Concept drawing', text: `4 m wider than the road standards for this class (${CLASS} m).` });
    expect(list().some((a) => a.kind === 'homes')).toBe(true);
    st().updateBrief('b', { homesOpen: undefined, homes: 40 });
    expect(list().some((a) => a.kind === 'homes')).toBe(false);
    expect(st().doc.planned[0]!.ring).toEqual(FLATS);
    expect(st().doc.streets[0]!.points).toEqual(NS.points);
    st().setStreetWidth('ns', null);
    expect(st().doc.streets[0]).toEqual(NS);
  });
  it('goes on a sheet with the land it takes', () => {
    const d = doc({ streets: [{ ...NS, width: CLASS + 10, widthFrom: 'Concept drawing' }, EW] }), rules = rulesOf(d), notes = assumptionNotes(assumptionsOf(d, rules), { roads: roadsOf(d), doc: d, rules, undecided: [] });
    expect(notes[0]).toContain('Source: Concept drawing.');
    expect(notes[0]).toMatch(/Together they take 2,\d{3} m² more/);
    expect(notes[1]).toContain('Openings to be confirmed with the road authority: Access 1;');
  });
});
