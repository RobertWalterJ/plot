import { describe, expect, it } from 'vitest';
import { pt, rect } from '../../src/geometry/index.ts';
import { createDrawing, addPolyline, addText, addLine, addCircle, addLayer } from '../../src/drafting/drawing.ts';
import { buildCommands, searchCommands, SETTINGS } from '../../src/app/commands.ts';
import { drawDrawing } from '../../src/app/drawDrawing.ts';
import { defaultPresetIds, freshDoc } from '../../src/app/docmodel.ts';
import { groupViolations, lotVerdict, targetFor, verdictText } from '../../src/app/ledger.ts';
import { barGeometry, inferComparator } from '../../src/app/limit.ts';
import { dragBoundary, nudge, percentages } from '../../src/app/mixbar.ts';
import { loadCombined } from '../../src/app/rulesets.ts';
import { boundsFit, fitInsets, resolveLotColour, useStore } from '../../src/app/store.ts';
import { colours, typologyFill } from '../../src/app/theme.ts';
import { STEPS, UI_KEY, loadUi, persistUi, useUi } from '../../src/app/uiStore.ts';
import { VIEWS, viewById, viewsFor, type ViewDef } from '../../src/app/views.ts';
import { rulesetOfRule, safeRules, whyStat, whyViolation } from '../../src/app/why.ts';
import type { Violation } from '../../src/rules/index.ts';

const mem = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }; };
const viol = (over: Partial<Violation> = {}): Violation => ({
  ruleId: 'lot.frontage.min', title: 'Minimum lot frontage', citation: { document: 'By-law', clause: '10.20.30.20(1)(B)', text: 'The minimum lot frontage is 12.0 metres.' },
  comparator: 'min', unit: 'm', required: 12, provided: 10, delta: -2, geometryRef: 'L7', ...over,
});

describe('mix bar maths', () => {
  it('rounds shares to whole percentages that always add to 100', () => {
    expect(percentages([40, 30, 30])).toEqual([40, 30, 30]);
    expect(percentages([1, 1, 1]).reduce((a, b) => a + b, 0)).toBe(100);
    expect(percentages([0, 0])).toEqual([0, 0]);
  });
  it('moves share between two neighbours only, keeping the total', () => {
    const r = dragBoundary([40, 30, 30], 0, 55);
    expect(r).toEqual([55, 15, 30]);
    expect(r.reduce((a, b) => a + b, 0)).toBe(100);
    expect(dragBoundary([40, 30, 30], 1, 0)).toEqual([40, 0, 60]); // clamped at the start of the pair
    expect(dragBoundary([40, 30, 30], 0, 500)).toEqual([70, 0, 30]);
    expect(nudge([40, 30, 30], 0, -5)).toEqual([35, 35, 30]);
  });
});

describe('limit-tick bars', () => {
  it('hatches the part over a maximum and the shortfall under a minimum', () => {
    const over = barGeometry(45, 40, 'max');
    expect(over.violates).toBe(true);
    expect(over.hatch!.from).toBeCloseTo(over.tickPct, 9);
    expect(over.hatch!.to).toBeCloseTo(over.fillPct, 9);
    const short = barGeometry(10, 12, 'min');
    expect(short.violates).toBe(true);
    expect(short.hatch!.from).toBeCloseTo(short.fillPct, 9);
    expect(short.hatch!.to).toBeCloseTo(short.tickPct, 9);
    expect(barGeometry(38, 40, 'max').hatch).toBeNull();
    expect(barGeometry(12, 12, 'min').violates).toBe(false);
  });
  it('keeps value and limit on the bar', () => {
    const g = barGeometry(100, 5, 'max');
    expect(g.fillPct).toBeLessThanOrEqual(100);
    expect(g.tickPct).toBeGreaterThan(0);
    expect(barGeometry(0, 0, 'min').fillPct).toBe(0);
  });
  it('reads the comparator from a row that does not say', () => {
    expect(inferComparator(30, 25, true)).toBe('min');
    expect(inferComparator(20, 25, true)).toBe('max');
    expect(inferComparator(20, 25, false)).toBe('min');
    expect(inferComparator(30, 25, false)).toBe('max');
  });
});

describe('compliance ledger', () => {
  const v = [viol(), viol({ geometryRef: 'L9', provided: 9, delta: -3 }), viol({ ruleId: 'lot.area.min', title: 'Minimum lot area', geometryRef: 'L7' })];
  it('groups by rule, most places first, with the worst delta', () => {
    const g = groupViolations(v);
    expect(g.map((x) => [x.ruleId, x.count])).toEqual([['lot.frontage.min', 2], ['lot.area.min', 1]]);
    expect(g[0]!.worst.delta).toBe(-3);
    expect(g[0]!.refs).toEqual(['L7', 'L9']);
  });
  it('counts pass, flex and relief and words it as a preliminary check', () => {
    const lots = [{ id: 'a', status: 'pass' }, { id: 'b', status: 'pass' }, { id: 'c', status: 'relief' }];
    const vd = lotVerdict(lots, new Set(['b']));
    expect(vd).toEqual({ pass: 1, flex: 1, relief: 1, total: 3 });
    expect(verdictText(vd)).toBe('1 PASS \u00B7 1 FLEX \u00B7 1 RELIEF');
    expect(verdictText({ pass: 0, flex: 0, relief: 0, total: 0 })).toBe('NO LOTS YET');
    expect(/approv/i.test(verdictText(vd))).toBe(false);
  });
  it('counts lots held for the person\'s action apart, and names them only when there are some', () => {
    const lots = [{ id: 'a', status: 'pass' }, { id: 'b', status: 'action' }, { id: 'c', status: 'relief' }];
    const vd = lotVerdict(lots, new Set());
    expect(vd).toEqual({ pass: 1, flex: 0, relief: 1, action: 1, total: 3 });
    expect(verdictText(vd)).toBe('1 PASS \u00B7 0 FLEX \u00B7 1 RELIEF \u00B7 1 TO FIX');
  });
  it('finds the geometry a violation points at', () => {
    const blocks = [{ id: 'b1', geometry: rect(0, 0, 10, 10) }];
    expect(targetFor('b1', undefined, undefined, blocks)?.kind).toBe('block');
    expect(targetFor('nope', undefined, undefined, blocks)).toBeNull();
  });
});

describe('why this number', () => {
  const rules = safeRules(() => loadCombined(defaultPresetIds(freshDoc())));
  it('fills the formula with the real inputs and cites the rule and ruleset version', () => {
    const w = whyViolation(viol(), rules, 'Lot 7');
    expect(w.result).toContain('Lot 7');
    expect(w.result).toContain('2 m short');
    expect(w.formula[1]).toBe('delta = 10 - 12 = -2 m');
    expect(w.excerpt).toContain('12.0 metres');
    expect(w.citation).toBe('By-law, 10.20.30.20(1)(B)');
    expect(w.ruleset).toMatch(/source version/);
    expect(w.refs).toEqual(['L7']);
  });
  it('finds which ruleset a rule came from', () => {
    const r = rulesetOfRule(rules, 'lot.frontage.min');
    expect(r?.name).toBeTruthy();
    expect(r?.version).toBeTruthy();
    expect(rulesetOfRule(rules, 'no.such.rule')).toBeNull();
    expect(rulesetOfRule(null, 'x')).toBeNull();
  });
  it('explains a statistic from its parts', () => {
    const fabric = { metrics: { lots: 5, units: 7, unitsPerHa: 14, lotBlockArea: 5000, relief: 1 }, lots: [{ units: 1, area: 800, id: 'L1', status: 'relief' }, { units: 1, area: 800 }, { units: 1, area: 800 }, { units: 1, area: 800 }, { units: 1, area: 800 }], massings: [{ units: 2, blockId: 'b', polygon: { outer: [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 50, y: 20 }, { x: 0, y: 20 }], holes: [] } }], mix: [{ lots: 3, typology: 'detached' }, { lots: 2, typology: 'semi' }], parking: [], remnants: [], openSpace: [], stalls: 0, violations: [] } as never;
    expect(whyStat('units', fabric, undefined)!.formula[1]).toBe('units = 5 + 2 = 7');
    expect(whyStat('density', fabric, undefined)!.formula[1]).toContain('7 / (5000 / 10 000) = 14.0');
    expect(whyStat('lots', fabric, undefined)!.formula[0]).toBe('3 detached + 2 semi = 5');
    expect(whyStat('relief', fabric, undefined)!.refs).toEqual(['L1']);
    expect(whyStat('units', undefined, undefined)).toBeNull();
  });
});

describe('command palette', () => {
  const cmds = buildCommands();
  it('lists every step, export, pattern and setting with unique ids', () => {
    expect(new Set(cmds.map((c) => c.id)).size).toBe(cmds.length);
    for (const s of STEPS) expect(cmds.some((c) => c.label.startsWith(`Step ${s.n}`))).toBe(true);
    expect(cmds.filter((c) => c.group === 'Export')).toHaveLength(9);
    expect(cmds.filter((c) => c.group === 'Setting')).toHaveLength(SETTINGS.length);
    expect(cmds.some((c) => c.label.includes('Pattern: TOD'))).toBe(true);
    expect(cmds.some((c) => c.label.includes('Edit rulesets'))).toBe(true);
  });
  it('finds commands by their words, labels first', () => {
    expect(searchCommands(cmds, 'lot depth')[0]!.label).toBe('Lot depth limit');
    expect(searchCommands(cmds, 'dark light')[0]!.label).toBe('Toggle light and dark');
    expect(searchCommands(cmds, 'export dxf')[0]!.label).toBe('Export DXF drawing');
    expect(searchCommands(cmds, 'zzzzqq')).toEqual([]);
    expect(searchCommands(cmds, '').length).toBeGreaterThan(10);
    expect(searchCommands(cmds, 'principle tod').some((c) => c.label.startsWith('Transit-oriented gradient'))).toBe(true);
  });
  it('has no em dashes and no "approval" in what the user reads', () => {
    for (const c of cmds) { expect(c.label.includes('\u2014')).toBe(false); expect(/approval/i.test(c.label)).toBe(false); }
  });
  it('runs: switching step and mode', () => {
    searchCommands(cmds, 'step 4')[0]!.run();
    expect(useUi.getState().step).toBe(4);
    searchCommands(cmds, 'subdivision mode')[0]!.run();
    expect(useStore.getState().doc.mode).toBe('subdivision');
    useStore.getState().setMode('parking');
  });
});

describe('interface state', () => {
  it('keeps the theme and view options under a plot: key', () => {
    const st = mem();
    persistUi({ theme: 'dark', showNumbers: false, showEnvelopes: true, showCentrelines: false, showEdgeDims: false, showBlockLabels: false, showHouses: false, kHintSeen: true, basemap: { on: true, provider: 'custom', opacity: 0.4, customUrl: 'https://t.example/{z}/{x}/{y}.png', customAttribution: 'Example' } }, st);
    expect([...st.m.keys()]).toEqual(['plot:ui']);
    expect(loadUi(st)).toEqual({ theme: 'dark', showNumbers: false, showEnvelopes: true, showCentrelines: false, showEdgeDims: false, showBlockLabels: false, showHouses: false, kHintSeen: true, basemap: { on: false, provider: 'custom', opacity: 0.4, customUrl: 'https://t.example/{z}/{x}/{y}.png', customAttribution: 'Example' } }); // the map starts off every session
    st.setItem('plot:ui', '{bad');
    // Saved by the old build (v1), lot numbers and envelopes were on by default and always written: they are not a choice.
    const old = new Map<string, string>([[UI_KEY, JSON.stringify({ v: 1, theme: 'light', showNumbers: true, showEnvelopes: true })]]);
    const oldLoaded = loadUi({ getItem: (k) => old.get(k) ?? null, setItem: () => {} });
    expect([oldLoaded.showNumbers, oldLoaded.showEnvelopes, oldLoaded.showEdgeDims]).toEqual([false, false, false]);
    expect(loadUi(st).theme).toBe('system');
  });
  it('reveal goes to a step, opens More and shows the card', () => {
    useUi.getState().setCardOpen(false);
    useUi.getState().reveal({ step: 3, more: 'layout' });
    const s = useUi.getState();
    // 'layout' stands for the three layout sections.
    expect([s.step, s.more['layout-mix'], s.more['layout-blocks'], s.more['layout-advanced'], s.cardOpen]).toEqual([3, true, true, true, true]);
  });
  it('a step click always shows the card', () => {
    useUi.getState().setCardOpen(false);
    useUi.getState().setStep(2);
    expect(useUi.getState().cardOpen).toBe(true);
  });
});

describe('colours and fitting', () => {
  it('has eight typology fills and the residential ramp runs pale to dark', () => {
    const c = colours();
    expect(c.typology).toHaveLength(8);
    expect(typologyFill(9)).toBe(c.typology[1]);
    const lum = (h: string) => { const n = parseInt(h.slice(1), 16); return 0.3 * ((n >> 16) & 255) + 0.59 * ((n >> 8) & 255) + 0.11 * (n & 255); };
    expect(lum(c.detached)).toBeGreaterThan(lum(c.semi));
    expect(lum(c.semi)).toBeGreaterThan(lum(c.town));
    expect(lum(c.town)).toBeGreaterThan(lum(c.apartment));
  });
  it('fits a site into the part of the canvas the cards leave free', () => {
    const ring = [pt(0, 0), pt(400, 0), pt(400, 250), pt(0, 250)];
    const ins = fitInsets(1280, 800);
    const v = boundsFit(ring, 1280, 800, ins);
    const left = v.ox, right = v.ox + 400 * v.scale;
    expect(left).toBeGreaterThanOrEqual(ins.left);
    expect(right).toBeLessThanOrEqual(1280 - ins.right);
    expect((left + right) / 2).toBeCloseTo(ins.left + (1280 - ins.left - ins.right) / 2, 6);
    const narrow = fitInsets(400, 800);
    expect(narrow.bottom).toBeGreaterThan(400); // the bottom sheet is kept clear
    expect(boundsFit([], 400, 800, narrow).scale).toBeGreaterThan(0);
  });
});

describe('views registry', () => {
  it('has every view ready, the formal ones marked and replacing the mock-up', () => {
    expect(viewById('mockup').ready).toBe(true);
    expect(VIEWS.filter((v) => !v.ready)).toEqual([]);
    expect(VIEWS.filter((v) => v.formal && v.replaces).map((v) => v.id)).toEqual(['block-plan', 'draft-plan', 'registered-plan', 'site-plan']);
    expect(viewsFor('parking').map((v) => v.id)).toEqual(['mockup', 'site-plan']);
    expect(viewsFor('subdivision').map((v) => v.id)).toEqual(['mockup', 'block-plan', 'draft-plan', 'registered-plan', 'site-plan']);
    expect(viewById('nope').id).toBe('mockup');
  });
  it('can render a Drawing model over the canvas', () => {
    const d = createDrawing(1000);
    addLayer(d, { name: 'A', color: 7, linetype: 'DASHED', description: '' });
    addPolyline(d, 'A', [pt(0, 0), pt(10, 0), pt(10, 10)], true);
    addLine(d, 'A', pt(0, 0), pt(5, 5));
    addCircle(d, 'A', pt(5, 5), 2);
    addText(d, 'A', pt(1, 1), 'LOT 1', 1.6, { align: 'center' });
    const calls: string[] = [];
    const g = new Proxy({}, { get: (_t, k: string) => (k === 'measureText' ? () => ({ width: 10 }) : (...a: unknown[]) => { calls.push(k + (a.length ? '' : '')); }), set: () => true }) as unknown as CanvasRenderingContext2D;
    drawDrawing(g, d, { ox: 0, oy: 100, scale: 10 });
    expect(calls).toContain('stroke');
    expect(calls).toContain('arc');
    expect(calls).toContain('fillText');
  });
});

describe('first blocks take the lot fabric', () => {
  it('assigns lot fabric to the first blocks the road generator returns, and not again', async () => {
    const s = useStore.getState();
    s.reset();
    s.setMode('subdivision');
    s.loadSampleSubdivision();
    const { computeRoads } = await import('../../src/app/subdivide.ts');
    const { bindingFor } = await import('../../src/app/docmodel.ts');
    const { polygon } = await import('../../src/geometry/index.ts');
    const doc = useStore.getState().doc;
    const roads = computeRoads({ site: polygon(doc.boundary), streets: doc.streets, binding: bindingFor(doc, doc.zones.id), minBlockArea: 100 });
    useStore.getState().applyRoads(roads, 1);
    const blocks = useStore.getState().doc.zones.children;
    expect(blocks).toHaveLength(8);
    expect(blocks.every((b) => b.program?.kind === 'lot_fabric')).toBe(true);
    useStore.getState().assignAllBlocks(null);
    useStore.getState().applyRoads(roads, 1);
    expect(useStore.getState().doc.zones.children.every((b) => b.program === undefined)).toBe(true);
    // Colour is automatic until the person picks one: Program, then Compliance once a lot needs flex or relief.
    expect(useStore.getState().lotColour).toBeNull();
    expect(resolveLotColour(null, false)).toBe('typology');
    expect(resolveLotColour(null, true)).toBe('status');
    expect(resolveLotColour('typology', true)).toBe('typology');
  });
});
