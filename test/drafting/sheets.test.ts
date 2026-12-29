import { describe, expect, it } from 'vitest';
import { difference, offset, polygon, pt, rect, type Polygon } from '../../src/geometry/index.ts';
import { generateLots } from '../../src/generators/lots/index.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { placeMassing } from '../../src/generators/massing/index.ts';
import { insertMidblockConnections } from '../../src/principles/midblock.ts';
import { clusterOpenSpace } from '../../src/principles/openspace.ts';
import { combineRulesets, loadRuleset } from '../../src/rules/index.ts';
import { coordArea, type Drawing } from '../../src/drafting/drawing.ts';
import { buildDraftPlanSheet, draftPlanSheet, referenceBearing, lotTableRows, TO_BE_PROVIDED } from '../../src/drafting/draftPlanSheet.ts';
import { buildRegisteredPlanSheet, DEDICATION_SENTENCE, PLAN_BANNER, REGISTRATION_BOX, SHEET_LIMITS } from '../../src/drafting/registeredPlanSheet.ts';
import { buildSitePlanSheet, siteStatistics, sitePlanSheet } from '../../src/drafting/sitePlanSheet.ts';
import { buildSitePlanSet } from '../../src/drafting/sitePlanSet.ts';
import { blockSitePlan, siteBlocks } from '../../src/app/blockSitePlan.ts';
import { townhouseBlock, townhouseParams } from '../../src/principles/townhouseBlock.ts';
import { ringRuns, runKey } from '../../src/drafting/linework.ts';
import { CRS_PRESETS } from '../../src/drafting/sheetKit.ts';
import { STYLE_DRAFT, STYLE_REGISTERED, STYLE_SITE } from '../../src/drafting/styles.ts';
import type { ParkGuideline } from '../../src/drafting/parkAdvisories.ts';
import { writeDxf } from '../../src/io/dxfWrite.ts';
import { planPdf, writePdfExact } from '../../src/io/pdfWrite.ts';
import { drawingToGeoJson } from '../../src/io/geojsonExport.ts';
import { readJson, toronto } from '../helpers.ts';
import { allText, checkLotAreas, checkPdf, curvedLayout, entitiesOn, hasText, layerNames, layout, mix, parseDxf, rules, textSet, texts } from './kit.ts';

const tenHa = layout('fixtures/subdivision-10ha.json');

/** Every drawing a builder makes must go through the DXF, PDF and GeoJSON writers. */
function writersAccept(d: Drawing): { dxf: string; pdf: string } {
  const dxf = writeDxf(d);
  const parsed = parseDxf(dxf);
  const names = new Set(Object.keys(parsed.tables.layer.layers));
  expect(parsed.entities.every((e) => names.has(e.layer))).toBe(true);
  expect(/^[\x09\x0a\x0d\x20-\x7e]*$/.test(dxf)).toBe(true);
  expect(dxf).not.toContain('LWPOLYLINE');
  const pdf = checkPdf(writePdfExact(d));
  expect(drawingToGeoJson(d).features.length).toBeGreaterThan(100);
  expect(d.page).toBeDefined();
  return { dxf, pdf };
}

describe('style tables', () => {
  it('hold one text and weight table per sheet type, with the registered sheet black and white', () => {
    expect(STYLE_REGISTERED.monochrome).toBe(true);
    expect(STYLE_DRAFT.monochrome).toBe(false);
    expect(STYLE_REGISTERED.marginMm).toBe(15);
    expect(STYLE_REGISTERED.weights.siteBoundary!).toBeGreaterThan(STYLE_REGISTERED.weights.lots!);
    expect(STYLE_REGISTERED.weights.lots!).toBeGreaterThan(STYLE_REGISTERED.weights.existingRoad! - 1e-9);
    expect(STYLE_SITE.weights.siteBoundary!).toBeGreaterThan(STYLE_SITE.weights.buildings!);
    for (const st of [STYLE_DRAFT, STYLE_REGISTERED, STYLE_SITE]) for (const v of Object.values(st.text)) expect(v).toBeGreaterThanOrEqual(1.2);
  });
});

describe('draft plan of subdivision sheet (Planning Act s. 51(17))', () => {
  const open = clusterOpenSpace({ blocks: tenHa.roads.blocks, siteArea: coordArea(tenHa.site), targetShare: 0.03 });
  const lots2 = generateLots({ blocks: open.blocks, row: tenHa.roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });
  const reserve = rect(0, 0, 30, 0.3);
  const rounding = polygon([pt(0, 0), pt(5, 0), pt(0, 5)]);
  const guidelines: ParkGuideline[] = [{ type: 'parkette', label: 'Parkette', minHa: 0.4, maxHa: 1.2, minFrontageShare: 0.5, rectangular: true, citation: 'TEST GUIDELINE TABLE.' }];
  const input = {
    site: tenHa.site, roads: tenHa.roads, lots: lots2, blocks: open.blocks, openSpace: open.openSpace,
    legal: { lot: '12', concession: '3', township: 'TESTVILLE', municipality: 'CITY OF TESTVILLE' },
    abuttingStreets: [{ name: 'EXISTING AVENUE', width: 20, centreline: [pt(-60, -40), pt(-60, 300)], status: 'public travelled road' }],
    adjoining: { N: 'RESIDENTIAL', E: 'EMPLOYMENT' } as Partial<Record<'N' | 'E' | 'S' | 'W', string>>,
    info: { water: 'MUNICIPAL WATER', services: 'SANITARY AND STORM SEWERS AVAILABLE' },
    affordableLots: [1, 2],
    crsPreset: 'ottawa-mtm9' as const,
    reserves: [rect(0, -2, 30, -1.7)], cornerRoundings: [rounding],
    toronto: true, lotTable: true,
    parkBlocks: [{ openSpaceIndex: 0, type: 'parkette' }], parkGuidelines: guidelines,
    features: [{ kind: 'wooded' as const, geometry: rect(410, 20, 440, 60), label: 'WOODED AREA' }],
    contours: [{ elevation: 101.5, points: [pt(-10, 50), pt(200, 60), pt(420, 40)] }],
  };
  const r = buildDraftPlanSheet(input);
  const d = r.drawing;
  void reserve;

  it('puts a place for every s. 51(17) item (a) to (l), including (f.1), in the checklist block', () => {
    const t = textSet(d, 'C-ANNO-TABL');
    expect(t.has('INFORMATION REQUIRED UNDER S. 51(17) OF THE PLANNING ACT')).toBe(true);
    for (const k of ['(a)', '(b)', '(c)', '(d)', '(e)', '(f)', '(f.1)', '(g)', '(h)', '(i)', '(j)', '(k)', '(l)']) expect(t.has(k), k).toBe(true);
  });

  it('shows h, i, k, l as user text or "To be provided", never invented', () => {
    const t = textSet(d, 'C-ANNO-TABL');
    expect(t.has('MUNICIPAL WATER')).toBe(true);
    expect(t.has('SANITARY AND STORM SEWERS AVAILABLE')).toBe(true);
    expect(t.has(TO_BE_PROVIDED)).toBe(true);
    expect(hasText(d, /Lots 1-2 marked AH/, 'C-ANNO-TABL')).toBe(true);
  });

  it('labels the boundary as to be certified by an OLS, with a placeholder certificate, and no seal', () => {
    expect(hasText(d, /BOUNDARY OF THE LAND TO BE CERTIFIED BY AN ONTARIO LAND SURVEYOR/)).toBe(true);
    expect(hasText(d, "SURVEYOR'S CERTIFICATE (PLACEHOLDER)")).toBe(true);
    expect(hasText(d, /OLS CERTIFICATE PLACEHOLDER/)).toBe(true);
    expect(hasText(d, /SEAL PLACEHOLDER: EMPTY/)).toBe(true);
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/EMBOSSED ORIGINAL/);
    expect(hasText(d, "OWNER'S AUTHORIZATION (PLACEHOLDER)")).toBe(true);
  });

  it('shows highways with widths and placeholder names, and abutting existing streets with their status', () => {
    expect(hasText(d, 'STREET A')).toBe(true);
    expect(texts(d, 'C-ROAD-IDEN').some((x) => /^18 m$/.test(x.text))).toBe(true);
    expect(hasText(d, /EXISTING AVENUE \(20 m\), PUBLIC TRAVELLED ROAD/)).toBe(true);
    expect(entitiesOn(d, 'C-ROAD-EXST').length).toBeGreaterThan(0);
  });

  it('has a key plan at 1:10,000 or larger with site, adjacent-land and lot or concession placeholders', () => {
    expect(r.info.keyPlan!.scale).toBeLessThanOrEqual(10000);
    expect(hasText(d, /^KEY PLAN, SCALE 1:10,000$/)).toBe(true);
    expect(hasText(d, 'CONCESSION __', 'C-ANNO-KEYP')).toBe(true);
    expect(hasText(d, 'LOT __', 'C-ANNO-KEYP')).toBe(true);
    expect(hasText(d, /ADJACENT OWNED LAND/, 'C-ANNO-KEYP')).toBe(true);
    expect(hasText(d, /ADJACENT SUBDIVISIONS/, 'C-ANNO-KEYP')).toBe(true);
    // A smaller scale than 1 cm to 100 m is clamped.
    const clamped = buildDraftPlanSheet({ ...input, keyPlan: { scale: 25000 } });
    expect(clamped.info.keyPlan!.scale).toBe(10000);
    expect(clamped.info.keyPlan!.clamped).toBe(true);
    expect(buildDraftPlanSheet({ ...input, keyPlan: { scale: 5000 } }).info.keyPlan!.scale).toBe(5000);
  });

  it('labels adjoining uses (given text, placeholders otherwise) and lot purposes in the land use schedule', () => {
    expect(hasText(d, 'ADJOINING LAND (N): EXISTING USE: RESIDENTIAL')).toBe(true);
    expect(hasText(d, 'ADJOINING LAND (S): EXISTING USE: [TO BE PROVIDED]')).toBe(true);
    const t = textSet(d, 'C-ANNO-TABL');
    expect(t.has('LAND USE SCHEDULE')).toBe(true);
    expect(t.has('Detached residential')).toBe(true);
    expect(t.has('Park')).toBe(true); // One name for a park on every sheet (SPEC 26.1); it was "Park or open space" here.
    expect(Math.abs(r.info.schedule.total.area - r.info.schedule.siteArea)).toBeLessThan(0.01);
  });

  it('draws 0.3 m reserves and corner roundings when supplied, and not otherwise', () => {
    expect(entitiesOn(d, 'C-RSRV').length).toBeGreaterThan(0);
    expect(entitiesOn(d, 'C-ROAD-DAYL').length).toBeGreaterThan(0);
    expect(hasText(d, '0.3 m RESERVE')).toBe(true);
    expect(hasText(d, '5.0 x 5.0')).toBe(true);
    const bare = draftPlanSheet({ ...input, reserves: undefined, cornerRoundings: undefined });
    expect(entitiesOn(bare, 'C-RSRV')).toHaveLength(0);
    expect(entitiesOn(bare, 'C-ROAD-DAYL')).toHaveLength(0);
  });

  it('adds the coordinate note, the labelled reference bearing, the Toronto certificate on request, and the legend, north arrow, scale bar and title block', () => {
    expect(hasText(d, /COORDINATES ARE IN MTM ZONE 9, NAD83/, 'C-ANNO-NOTE')).toBe(true);
    expect(hasText(d, /MAIN CORNER COORDINATES: MTM ZONE 9, NAD83/)).toBe(true);
    expect(r.info.referenceBearing).toMatch(/^[NS] \d+\u00b0\d\d'\d\d" [EW]$/);
    expect(hasText(d, new RegExp(`REFERENCE BEARING ${r.info.referenceBearing!.replace(/[".]/g, '\\$&')} \\(COMPUTED`))).toBe(true);
    expect(hasText(d, 'DRAFT APPROVAL CERTIFICATE (PLACEHOLDER)')).toBe(true);
    expect(hasText(d, 'DRAFT APPROVAL CERTIFICATE (PLACEHOLDER)') && !hasText(draftPlanSheet({ ...input, toronto: false }), 'DRAFT APPROVAL CERTIFICATE (PLACEHOLDER)')).toBe(true);
    expect(hasText(d, 'LEGEND')).toBe(true);
    expect(hasText(d, 'N', 'C-ANNO-NRTH')).toBe(true);
    expect(hasText(d, 'SCALE 1:1000', 'C-ANNO-NRTH')).toBe(true);
    expect(hasText(d, 'DRAFT PLAN OF SUBDIVISION', 'C-ANNO-TTLB')).toBe(true);
    expect(hasText(d, /^CONCEPT DRAFT/)).toBe(true);
    expect(hasText(d, 'DRAFT PLAN OF SUBDIVISION OF')).toBe(true);
  });

  it('legend lists every line type and hatch drawn', () => {
    for (const must of ['SITE BOUNDARY (TO BE CERTIFIED BY AN OLS)', 'PROPOSED STREET LIMIT', 'BLOCK LIMIT', 'PARK BLOCK', '0.3 m RESERVE', 'CORNER ROUNDING (DAYLIGHT TRIANGLE)', 'EXISTING ABUTTING STREET', 'WOODED AREA', 'EXISTING CONTOUR (m)']) {
      expect(r.info.legend.some((l) => l.includes(must)), must).toBe(true);
    }
  });

  it('keeps lot polygons closed with labelled areas that match the coordinates to 0.01 m2', () => {
    const { dxf } = writersAccept(d);
    checkLotAreas(dxf, lots2.lots);
    const names = Object.keys(parseDxf(dxf).tables.layer.layers);
    for (const n of ['C-PROP-BNDY', 'C-ROAD-ROW', 'C-LOTS', 'C-LOTS-IDEN', 'C-LOTS-DIMS', 'C-OPEN', 'C-ANNO-FRAM', 'C-ANNO-KEYP', 'C-ANNO-LEGD']) expect(names, n).toContain(n);
  });

  it('draws the Brampton-style lot table: lot or block, area, frontage and land use, flagged as computed', () => {
    const rows = r.info.lotTable!;
    expect(rows[0]).toEqual(['LOT / BLOCK', 'AREA (m\u00b2)', 'FRONTAGE (m)', 'LAND USE']);
    expect(rows).toHaveLength(1 + lots2.lots.length + r.info.blocks.length);
    const l1 = rows[1]!;
    expect(l1[0]).toBe('LOT 1');
    expect(parseFloat(l1[1]!)).toBeCloseTo(coordArea(lots2.lots[0]!.polygon), 2);
    expect(parseFloat(l1[2]!)).toBeGreaterThan(5);
    expect(hasText(d, /COMPUTED FROM DRAWING GEOMETRY, NOT SURVEYED/)).toBe(true);
    expect(lotTableRows(input, []).length).toBe(1 + lots2.lots.length);
  });

  it('adds park block advisories as notes only: they never block the sheet', () => {
    expect(r.info.advisories).toHaveLength(1);
    const msgs = r.info.advisories[0]!.messages;
    expect(msgs.length).toBeGreaterThan(0);
    expect(msgs.every((m) => m.includes('TEST GUIDELINE TABLE.'))).toBe(true);
    expect(hasText(d, /PARK BLOCK ADVISORIES \(NON-BLOCKING, FOR REVIEW ONLY\)/, 'C-ANNO-NOTE')).toBe(true);
    // Without a guideline table no advisory is invented.
    const none = buildDraftPlanSheet({ ...input, parkGuidelines: undefined });
    expect(none.info.advisories[0]!.messages[0]).toMatch(/NO GUIDELINE SUPPLIED/);
  });

  it('fits the sheet it reports and sets the page for the writers', () => {
    expect(r.info.fits).toBe(true);
    expect(d.page!.w).toBe(r.info.sheetMm.w);
    expect(d.extents.max.x - d.extents.min.x).toBeCloseTo((r.info.sheetMm.w * r.info.scale) / 1000, 6);
    expect(d.layers.find((l) => l.name === 'C-PROP-BNDY')!.weight).toBe(0.7);
  });

  it('reference bearing is the longest boundary line in northward quadrant form', () => {
    const rb = referenceBearing(tenHa.site.outer)!;
    expect(rb.text).toBe('N 90\u00b000\'00" E');
  });
});

describe('registered plan sheet (illustrative only)', () => {
  const open = clusterOpenSpace({ blocks: tenHa.roads.blocks, siteArea: coordArea(tenHa.site), targetShare: 0.03 });
  const mid = insertMidblockConnections({ blocks: open.blocks, maxBlockLength: 150, walkwayWidth: 6 });
  const lots = generateLots({ blocks: mid.blocks, row: tenHa.roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });
  const r = buildRegisteredPlanSheet({ site: tenHa.site, roads: tenHa.roads, lots, openSpace: open.openSpace, walkways: mid.walkways, lroDivision: 66, crs: { label: 'MTM zone 10 NAD83(CSRS)', gridScaleFactor: 0.9999 } });
  const d = r.drawing;
  const mmOf = (v: number) => (v * 1000) / r.info.scale;

  it('is labelled prominently as illustrative only', () => {
    expect(PLAN_BANNER).toBe('ILLUSTRATIVE ONLY: NOT A PLAN OF SURVEY AND NOT FOR REGISTRATION');
    const banner = texts(d).find((t) => t.text === PLAN_BANNER)!;
    expect(banner).toBeDefined();
    const title = texts(d).find((t) => t.text === 'PLAN OF SUBDIVISION OF')!;
    expect(banner.height).toBeGreaterThanOrEqual(title.height * 0.9);
    expect(banner.at.y).toBeGreaterThan(title.at.y);
    expect(hasText(d, /^GENERATED BY PLOT\. ILLUSTRATIVE ONLY/)).toBe(true);
  });

  it('uses a sheet inside the regulation limits, with a 15 mm margin line', () => {
    expect(r.info.withinLimits).toBe(true);
    const { w, h } = r.info.sheetMm;
    expect(Math.min(w, h)).toBeLessThanOrEqual(SHEET_LIMITS.maxShort);
    expect(Math.max(w, h)).toBeLessThanOrEqual(SHEET_LIMITS.maxLong);
    expect(Math.min(w, h)).toBeGreaterThanOrEqual(SHEET_LIMITS.minShort);
    expect(Math.max(w, h)).toBeGreaterThanOrEqual(SHEET_LIMITS.minLong);
    const frame = entitiesOn(d, 'C-ANNO-FRAM').find((e) => e.kind === 'polyline' && e.closed);
    expect(frame && frame.kind === 'polyline').toBe(true);
    if (frame && frame.kind === 'polyline') {
      const xs = frame.points.map((p) => p.x), ys = frame.points.map((p) => p.y);
      expect(mmOf(Math.min(...xs) - d.extents.min.x)).toBeCloseTo(15, 6);
      expect(mmOf(d.extents.max.x - Math.max(...xs))).toBeCloseTo(15, 6);
      expect(mmOf(Math.min(...ys) - d.extents.min.y)).toBeCloseTo(15, 6);
      expect(mmOf(d.extents.max.y - Math.max(...ys))).toBeCloseTo(15, 6);
    }
  });

  it('reserves a blank 110 x 160 mm registration box at the upper right, enclosed by the margin and the certificate border', () => {
    const b = r.info.registrationBox!;
    expect(mmOf(b.x1 - b.x0)).toBeCloseTo(REGISTRATION_BOX.w, 6);
    expect(mmOf(b.y1 - b.y0)).toBeCloseTo(REGISTRATION_BOX.h, 6);
    expect(mmOf(d.extents.max.x - b.x1)).toBeCloseTo(15, 6);
    expect(mmOf(d.extents.max.y - b.y1)).toBeCloseTo(15, 6);
    // Nothing is drawn inside it: no text, and no line end point strictly inside.
    const inside = (p: { x: number; y: number }) => p.x > b.x0 + 1e-6 && p.x < b.x1 - 1e-6 && p.y > b.y0 + 1e-6 && p.y < b.y1 - 1e-6;
    for (const e of d.entities) {
      if (e.kind === 'text') expect(inside(e.at), e.text).toBe(false);
      else if (e.kind === 'polyline') expect(e.points.some(inside)).toBe(false);
      else if (e.kind === 'line') expect(inside(e.a) || inside(e.b)).toBe(false);
    }
    // Its lower and left borders are drawn on the frame layer.
    const border = entitiesOn(d, 'C-ANNO-FRAM').find((e) => e.kind === 'polyline' && !e.closed);
    expect(border && border.kind === 'polyline' && border.points.length).toBe(3);
    expect(hasText(d, '160 mm')).toBe(true);
    expect(hasText(d, '110 mm')).toBe(true);
    expect(hasText(d, /SPACE RESERVED FOR THE CERTIFICATE OF REGISTRATION, 110 mm HIGH BY 160 mm WIDE/)).toBe(true);
  });

  it('is black on white only', () => {
    expect(d.layers.every((l) => l.color === 7)).toBe(true);
    const { dxf, pdf } = writersAccept(d);
    const layers = parseDxf(dxf).tables.layer.layers;
    for (const [name, l] of Object.entries(layers)) expect((l.colorIndex ?? l.color), name).toBe(7);
    for (const m of pdf.matchAll(/([\d.]+) ([\d.]+) ([\d.]+) (RG|rg)\b/g)) expect([m[1], m[2], m[3]]).toEqual(['0', '0', '0']);
  });

  it('draws heavier lines for the boundary than for lots, and lots heavier than centrelines', () => {
    const w = (n: string) => d.layers.find((l) => l.name === n)!.weight!;
    expect(w('C-PROP-BNDY')).toBeGreaterThan(w('C-LOTS'));
    expect(w('C-LOTS')).toBeGreaterThan(w('C-ROAD-CNTR'));
  });

  it('numbers lots from 1 and lets blocks continue the sequence, with purpose and area on park and walkway blocks', () => {
    const maxLot = Math.max(...lots.lots.map((l) => l.number));
    expect(lots.lots.map((l) => l.number).sort((a, b) => a - b)[0]).toBe(1);
    const nums = r.info.numbering.blocks.map((b) => b.number);
    expect(nums[0]).toBe(maxLot + 1);
    expect(nums).toEqual(nums.map((_, i) => maxLot + 1 + i));
    for (const n of nums) expect(hasText(d, `BLOCK ${n}`), `BLOCK ${n}`).toBe(true);
    expect(hasText(d, 'PARK')).toBe(true);
    expect(hasText(d, 'WALKWAY')).toBe(true);
    const parkBlock = r.info.numbering.blocks[0]!;
    expect(hasText(d, `${(parkBlock.area / 10000).toFixed(4)} ha`)).toBe(true);
    // Purpose text can be switched off.
    const bare = buildRegisteredPlanSheet({ site: tenHa.site, roads: tenHa.roads, lots, openSpace: open.openSpace, walkways: mid.walkways, purposeLabels: false }).drawing;
    expect(hasText(bare, 'PARK')).toBe(false);
  });

  it('puts a bearing and a distance on every boundary and lot line, with curves numbered', () => {
    const byKey = new Map(r.info.limits.map((l) => [l.key, l]));
    const bearingText = textSet(d, 'C-ANNO-BRNG');
    const bearingRe = /^[NS] \d+\u00b0\d\d'\d\d" [EW]$/;
    for (const lot of lots.lots) {
      for (const run of ringRuns(lot.polygon.outer)) {
        const e = byKey.get(runKey(run));
        expect(e, `lot ${lot.number} limit`).toBeDefined();
        expect(e!.bearing).toMatch(bearingRe);
        expect(bearingText.has(e!.bearing)).toBe(true);
        if (e!.kind === 'straight') expect(bearingText.has(e!.distance), `distance ${e!.distance}`).toBe(true);
        else expect(bearingText.has(e!.curveId!)).toBe(true);
      }
    }
    // Every straight limit's collinear group has one bearing printed.
    expect(r.info.limits.filter((l) => l.kind === 'straight').every((l) => bearingText.has(l.bearing))).toBe(true);
    expect(r.info.limits.some((l) => l.bearingHere)).toBe(true);
    // Site boundary lines are included.
    expect(r.info.limits.some((l) => l.source === 'boundary')).toBe(true);
  });

  it('never prints a bearing, distance or label upside down', () => {
    for (const t of d.entities) if (t.kind === 'text') {
      expect(t.rotation, t.text).toBeGreaterThan(-90 - 1e-9);
      expect(t.rotation, t.text).toBeLessThanOrEqual(90 + 1e-9);
    }
  });

  it('labels lots with areas that match the written coordinates to 0.01 m2', () => {
    const { dxf } = writersAccept(d);
    checkLotAreas(dxf, lots.lots);
  });

  it('carries the notes, certificates and placeholders, quoting only the confirmed dedication sentence', () => {
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/BEARINGS ARE GRID BEARINGS AND ARE REFERRED TO MTM ZONE 10 NAD83\(CSRS\)\./);
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/COMPUTED FROM THE DRAWING GEOMETRY\. THEY ARE NOT FROM A SURVEY/);
    expect(hasText(d, 'DISTANCES SHOWN ARE IN METRES AND CAN BE CONVERTED TO FEET BY DIVIDING BY 0.3048.')).toBe(true);
    expect(hasText(d, /^The intended plot size of this plan is \d+mm in width by \d+mm in height when plotted at a scale of 1:500 \.$/)).toBe(true);
    expect(hasText(d, new RegExp(`^2\\. ${DEDICATION_SENTENCE.replace('.', '\\.')}$`))).toBe(true);
    expect(hasText(d, /^1\. \[OWNER'S CERTIFICATE PLACEHOLDER/)).toBe(true);
    expect(hasText(d, '[OLS CERTIFICATE PLACEHOLDER: to be completed and signed by an Ontario Land Surveyor]')).toBe(true);
    expect(hasText(d, '[AOLS PLAN SUBMISSION FORM No.: ______]')).toBe(true);
    expect(hasText(d, /APPROVAL AUTHORITY CERTIFICATE \(PLACEHOLDER\)/)).toBe(true);
    expect(hasText(d, 'PLAN 66M-____ [LEFT BLANK]')).toBe(true);
    expect(hasText(d, /LAND REGISTRY OFFICE DIVISION No. 66 \(TORONTO\)/)).toBe(true);
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/MONUMENTS ARE TO BE SET BY AN ONTARIO LAND SURVEYOR/);
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/MUST COME FROM THE SURVEYOR'S DATA/);
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/\[OLS TO CONFIRM: COORDINATES COMPLY WITH SUBSECTION 14 \(2\)/);
    expect(hasText(d, 'COORDINATES OF MONUMENTED POINTS (AT LEAST TWO)')).toBe(true);
    expect(hasText(d, 'MONUMENT TYPES (O. REG. 525/91, S. 3)', 'C-ANNO-LEGD')).toBe(true);
  });

  it('leaves the plan number empty and the LRO division to the input, and states no use on the plan when asked', () => {
    const none = buildRegisteredPlanSheet({ site: tenHa.site, roads: tenHa.roads, lots }).drawing;
    expect(hasText(none, 'PLAN __M-____ [LEFT BLANK]')).toBe(true);
    expect(buildRegisteredPlanSheet({ site: tenHa.site, roads: tenHa.roads, lots, lroDivision: 4 }).info.planNumber).toBe('PLAN 4M-____');
    expect(allText(none, 'C-ANNO-NOTE')).toMatch(/REFERRED TO \[USER INPUT: MAP PROJECTION/);
    expect(allText(none, 'C-ANNO-NOTE')).toMatch(/COMBINED SCALE FACTOR: \[USER INPUT\]/);
  });

  // About 30 s (December 2026): lots are generated in the test, and the leftover steps are slow until the
  // redesign's Steps 1 to 4 replace them (docs/proposals/decision.md).
  it('numbers curves C1, C2 and gives a curve table on the curved site, with radii that follow the street limits', () => {
    const c = curvedLayout();
    const cr = buildRegisteredPlanSheet({ site: c.site, roads: c.roads, lots: c.lots });
    expect(cr.info.curves.length).toBeGreaterThan(0);
    expect(cr.info.curves[0]!.id).toBe('C1');
    expect(hasText(cr.drawing, 'CURVE DATA (METRES)')).toBe(true);
    expect(hasText(cr.drawing, 'C1', 'C-ANNO-TABL')).toBe(true);
    expect(hasText(cr.drawing, 'C2', 'C-ANNO-BRNG')).toBe(true);
    // Curves concentric with the street arc take its radius plus a whole-metre offset (limits at 9 m, rear lines at 49 m), not a noisy fit.
    const conc = cr.info.curves.filter((x) => x.arc > 8 && Math.abs(x.radius - c.arc.radius) < 60);
    expect(conc.length).toBeGreaterThan(5);
    for (const k of conc) {
      const off = k.radius - c.arc.radius;
      expect(Math.abs(off - Math.round(off)), `radius ${k.radius}`).toBeLessThan(0.01);
    }
    checkLotAreas(writeDxf(cr.drawing), c.lots.lots);
    writersAccept(cr.drawing);
  }, 60_000);

  it('steps to a smaller scale rather than leave the size limits', () => {
    const big = buildRegisteredPlanSheet({ site: tenHa.site, roads: tenHa.roads, lots, scale: 250 });
    expect(big.info.withinLimits).toBe(true);
    expect(big.info.scale).toBeGreaterThanOrEqual(250);
  });
});

describe('site plan sheet', () => {
  // A lot with a street along its south side, an envelope from the massing placer, and its requirements.
  const apt = loadRuleset(readJson('rulesets/toronto-569-2013/apartment-zones.json'));
  const lot = rect(0, 0, 70, 60);
  const massing = placeMassing({ lot, row: [rect(-20, -30, 90, 0)], rules: apt, design: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 } });
  const ctx = { boundary: lot, massing, streets: [{ name: 'MAIN STREET', width: 20, centreline: [pt(-20, -10), pt(90, -10)], status: 'public travelled road' }] };
  const r = buildSitePlanSheet(ctx);
  const d = r.drawing;

  it('draws the property line heaviest, with computed bearings and lengths on every segment and corner pins', () => {
    const w = (n: string) => d.layers.find((l) => l.name === n)!.weight!;
    expect(w('C-PROP-BNDY')).toBe(0.7);
    for (const n of ['C-BLDG-PROP', 'C-PKNG-STRP', 'C-ROAD-ROW', 'C-ANNO-DIMS']) { const l = d.layers.find((x) => x.name === n); if (l) expect(w('C-PROP-BNDY')).toBeGreaterThan(l.weight!); }
    expect(d.layers.find((l) => l.name === 'C-PROP-BNDY')!.linetype).toBe('CENTER');
    const brng = textSet(d, 'C-ANNO-BRNG');
    expect([...brng].filter((t) => /^[NS] \d+\u00b0\d\d'\d\d" [EW]$/.test(t))).toHaveLength(2); // 0 and 90 degree lines share two distinct bearings
    for (const len of ['70.00', '60.00']) expect(brng.has(len)).toBe(true);
    expect(entitiesOn(d, 'C-PROP-MNMT').filter((e) => e.kind === 'circle').length).toBeGreaterThanOrEqual(4); // four corners plus the legend symbol
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/ARE COMPUTED FROM THE DRAWING GEOMETRY, NOT SURVEYED/);
  });

  it('hatches the building, dimensions setbacks to every lot line, and marks an entrance', () => {
    expect(entitiesOn(d, 'C-BLDG-PROP').length).toBeGreaterThan(0);
    expect(entitiesOn(d, 'C-BLDG-HTCH').filter((e) => e.kind === 'line').length).toBeGreaterThan(10);
    const sb = r.info.setbacks;
    expect(sb.map((x) => x.edge).sort()).toEqual([0, 1, 2, 3]);
    for (const x of sb) expect(x.provided).toBeGreaterThanOrEqual((x.required ?? 0) - 1e-6);
    const front = sb.find((x) => x.edge === 0)!;
    expect(front.required).toBe(6);
    expect(hasText(d, '6.00 (MIN 6.00)', 'C-ANNO-DIMS')).toBe(true);
    expect(hasText(d, 'ENTRANCE (ASSUMED)', 'C-BLDG-ENTR')).toBe(true);
    expect(hasText(d, /^PROPOSED BUILDING \(ENVELOPE\)$/)).toBe(true);
  });

  it('feeds the statistics table from the results, with a ruleset clause on every required row', () => {
    const rows = r.info.statistics;
    const front = rows.find((x) => x.item === 'Front yard setback')!;
    expect(front.clause).toBe('15.10.40.70(1)');
    expect(front.required).toBe('MIN 6.00');
    expect(front.provided).toBe('6.00');
    for (const row of rows.filter((x) => x.required !== undefined)) expect(row.clause.length, row.item).toBeGreaterThan(0);
    for (const row of rows.filter((x) => x.clause !== 'derived' && x.clause !== 'user input')) expect(row.clause).toMatch(/\d/);
    expect(rows.find((x) => x.item === 'Gross floor area')!.provided).toBe(massing.gfa.toFixed(2));
    expect(rows.find((x) => x.item === 'Site area')!.provided).toBe('4200.00');
    expect(rows.find((x) => x.item === 'Amenity space')!.provided).toBe('[USER INPUT]');
    const t = textSet(d, 'C-ANNO-TABL');
    expect(t.has('SITE STATISTICS')).toBe(true);
    expect(t.has('15.10.40.70(1)')).toBe(true);
    expect(hasText(d, 'Values marked "user input" are not verified against the Zoning By-law.')).toBe(true);
    expect(siteStatistics(ctx).length).toBe(rows.length);
  });

  it('has a key plan, a legend with every hatch, symbol and scale, north up, a survey reference placeholder, seal placeholder and stamp area', () => {
    expect(hasText(d, /^KEY PLAN, SCALE 1:10,000$/)).toBe(true);
    expect(hasText(d, 'LEGEND', 'C-ANNO-LEGD')).toBe(true);
    for (const must of ['PROPERTY LINE', 'PROPOSED BUILDING ENVELOPE (HATCHED)', 'BUILDING ENTRANCE (ASSUMED LOCATION)', 'PROPERTY CORNER', 'ABUTTING STREET']) expect(r.info.legend.some((l) => l.includes(must)), must).toBe(true);
    expect(hasText(d, new RegExp(`^WRITTEN SCALE 1:${r.info.scale}\\. NORTH IS TO THE TOP OF THE PAGE\\.`))).toBe(true);
    expect(texts(d, 'C-ANNO-NRTH').some((t) => t.text.startsWith('SCALE 1:'))).toBe(true);
    expect(allText(d, 'C-ANNO-NOTE')).toMatch(/BASED ON A PLAN OF SURVEY BY ____________, OLS, DATED ____________\. \[SURVEY REFERENCE PLACEHOLDER\]/);
    expect(hasText(d, '[PROFESSIONAL SEAL]   [SIGNATURE / DATE]')).toBe(true);
    expect(hasText(d, '[MUNICIPAL STAMP AREA: KEEP CLEAR]')).toBe(true);
    // The stamp area sits at the top right of the sheet, and nothing but its border is inside it.
    const s = r.info.stamp!;
    expect(s.x1).toBeCloseTo(d.extents.max.x - (10 * r.info.scale) / 1000, 6);
    expect(s.y1).toBeCloseTo(d.extents.max.y - (10 * r.info.scale) / 1000, 6);
    for (const t of texts(d)) expect(t.at.x > s.x0 + 1e-6 && t.at.x < s.x1 && t.at.y > s.y0 && t.at.y < s.y1, t.text).toBe(false);
    expect(hasText(sitePlanSheet({ ...ctx, stampArea: false }), '[MUNICIPAL STAMP AREA: KEEP CLEAR]')).toBe(false);
    expect(hasText(d, /^DRAFT FOR PROFESSIONAL REVIEW: NOT SEALED, NOT APPROVED, NOT A SURVEY$/)).toBe(true);
    expect(hasText(d, /APPROVED$/)).toBe(false);
  });

  it('labels road status, and the title block carries the fields', () => {
    expect(hasText(d, 'MAIN STREET, 20 m ROW, PUBLIC TRAVELLED ROAD')).toBe(true);
    for (const k of ['PROJECT', 'ADDRESS', 'DRAWING', 'SCALE', 'DATE', 'REVISIONS', 'FILE NO.']) expect(hasText(d, k, 'C-ANNO-TTLB'), k).toBe(true);
  });

  it('accepts both writers', () => { writersAccept(d); });
});

describe('site plan sheet with parking', () => {
  const f = readJson('fixtures/parking-site-1ha.geojson') as { geometry: { coordinates: number[][][] } };
  const boundary = polygon(f.geometry.coordinates[0]!.slice(0, -1).map(([x, y]) => pt(x!, y!)));
  const ontario = loadRuleset(readJson('rulesets/ontario-191-11/accessible-parking.json'));
  const bb = boundary.outer;
  const cx = bb.reduce((a, p) => a + p.x, 0) / bb.length, cy = bb.reduce((a, p) => a + p.y, 0) / bb.length;
  const building = rect(cx - 15, cy - 10, cx + 15, cy + 10);
  const remaining = difference([boundary], [offset([building], 3)[0]!]).sort((a, b) => coordArea(b) - coordArea(a))[0]!;
  const parking = generateParking({
    boundary: remaining, rules: combineRulesets(toronto(), ontario), mode: 'as-of-right',
    params: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6, use: 'other', parkingZone: 'none', maxOptions: 1 },
  }).options[0]!;
  const input = {
    boundary, parking, buildings: [{ id: 'B1', footprint: building, use: 'office', storeys: 3, height: 12 }],
    sidewalks: [rect(cx - 17, cy - 14, cx + 17, cy - 12)], tgs: true, scale: 500,
    extraRows: [{ item: 'Zoning designation', clause: 'user input', provided: 'TEST ZONE', unit: '' }],
  };
  const r = buildSitePlanSheet(input);
  const d = r.drawing;

  it('draws stalls, accessible stalls with aisles, islands, landscape, buildings and sidewalks, each in the legend', () => {
    for (const n of ['C-PKNG-STRP', 'C-PKNG-ACCS', 'C-PKNG-ISLD', 'C-PKNG-AISL', 'L-PLNT', 'L-PLNT-HTCH', 'C-BLDG-PROP', 'C-BLDG-HTCH', 'C-WALK-SDWK', 'C-BLDG-ENTR'].filter((n) => n !== 'C-BLDG-ENTR')) {
      expect(layerNames(d).has(n), n).toBe(true);
    }
    expect(entitiesOn(d, 'C-PKNG-STRP').length).toBeGreaterThanOrEqual(parking.metrics.standard); // plus the legend swatch
    expect(entitiesOn(d, 'C-PKNG-ACCS').filter((e) => e.kind === 'circle').length).toBeGreaterThanOrEqual(parking.metrics.accessibleA + parking.metrics.accessibleB);
    expect(entitiesOn(d, 'C-ANNO-DIMS').length).toBeGreaterThan(10);
    for (const must of ['PARKING STALL', 'DRIVE AISLE', 'ACCESSIBLE STALL', 'LANDSCAPE ISLAND', 'SOFT LANDSCAPE', 'SIDEWALK', 'PROPOSED BUILDING (HATCHED)']) expect(r.info.legend.some((l) => l.includes(must)), must).toBe(true);
    // Every hatch layer that has lines has a legend entry.
    for (const [layer, label] of [['C-BLDG-HTCH', 'HATCHED'], ['L-PLNT-HTCH', 'SOFT LANDSCAPE']] as const) {
      if (entitiesOn(d, layer).length) expect(r.info.legend.some((l) => l.includes(label)), layer).toBe(true);
    }
  });

  it('takes statistics and clauses from the parking metrics, and adds a Toronto Green Standard style table', () => {
    const rows = r.info.statistics;
    const acc = rows.find((x) => x.item === 'Accessible spaces')!;
    expect(acc.clause).toBe('200.15.10.5(1)(D),(E)');
    expect(acc.required).toBe(parking.metrics.table.find((x) => x.label === 'Accessible spaces')!.required!.toFixed(2));
    expect(rows.find((x) => x.item === 'Zoning designation')!.provided).toBe('TEST ZONE');
    const t = textSet(d, 'C-ANNO-TABL');
    expect(t.has('TORONTO GREEN STANDARD STATISTICS')).toBe(true);
    expect(t.has('PROPOSED %')).toBe(true);
    expect(r.info.tgs.find((x) => x.item === 'Number of parking spaces')!.proposed).toBe(String(parking.metrics.stalls));
    expect(r.info.tgs.find((x) => x.item === 'Number of parking spaces')!.required).toBe('[USER INPUT]');
  });

  it('accepts both writers', () => { writersAccept(d); });
});

describe('site plan jurisdiction presets and options', () => {
  const apt = loadRuleset(readJson('rulesets/toronto-569-2013/apartment-zones.json'));
  const lot = rect(0, 0, 70, 60);
  const massing = placeMassing({ lot, row: [rect(-20, -30, 90, 0)], rules: apt, design: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 } });
  const base = { boundary: lot, massing, widenings: [rect(0, -3, 70, 0)], storage: [rect(2, 52, 14, 58)] };

  it("Hamilton: nine-row Permitted/Required and Proposed table, the ten notes with the visibility triangle filled from input, widening notation and an empty undertaking", () => {
    const r = buildSitePlanSheet({ ...base, statsPreset: 'hamilton', notePack: 'hamilton', visibilityTriangle: { a: 5, b: 5 } });
    const rows = r.info.statsTable;
    expect(rows[0]).toEqual(['SITE STATISTICS', 'PERMITTED / REQUIRED', 'PROPOSED']);
    expect(rows).toHaveLength(10);
    expect(rows[1]).toEqual(['Net Lot Area (m2)', '', '4200.00']);
    expect(rows.map((x) => x[0])).toContain('Landscaped Area (min.)');
    expect(r.info.notePack).toHaveLength(11);
    expect(texts(r.drawing, 'C-ANNO-NOTE').some((t) => t.text.includes('7. 5 METRE BY 5 METRE VISIBILITY'))).toBe(true);
    expect(r.info.notePack[10]).toBe('LANDS TO BE DEDICATED TO THE CITY OF HAMILTON FOR RIGHT-OF-WAY WIDENING PURPOSES.');
    expect(hasText(r.drawing, 'UNDERTAKING (SCHEDULE 4): EMPTY PLACEHOLDER FORM')).toBe(true);
    expect(hasText(r.drawing, 'Corporate seal, if a corporation: [LEFT EMPTY]', 'C-ANNO-NOTE')).toBe(true);
    // Blanks stay blank without input.
    expect(buildSitePlanSheet({ ...base, notePack: 'hamilton' }).info.notePack[6]).toMatch(/^7\. ____ METRE BY ____ METRE/);
  });

  it('Brampton: list preset without gross site area; Ottawa keeps Required and Provided', () => {
    const b = buildSitePlanSheet({ ...base, statsPreset: 'brampton' }).info.statsTable;
    expect(b.map((x) => x[0])).toEqual(expect.arrayContaining(['Lot area (m2)', 'Lot coverage (%)', 'Floor area to be demolished (m2)', 'Landscape area ratio', 'Density (units per ha)', 'Proportion of uses']));
    expect(b.map((x) => x[0]!.toLowerCase()).some((x) => x.includes('gross site'))).toBe(false);
    const o = buildSitePlanSheet({ ...base, statsPreset: 'ottawa' }).info.statsTable;
    expect(o[0]).toEqual(['ITEM', 'CLAUSE', 'REQUIRED', 'PROVIDED', 'UNIT', 'NOTE']);
  });

  it('draws widenings and temporary storage, and lists them in the legend', () => {
    const r = buildSitePlanSheet({ ...base });
    expect(hasText(r.drawing, 'STREET WIDENING')).toBe(true);
    expect(hasText(r.drawing, 'TEMPORARY CONSTRUCTION AND MATERIAL STORAGE')).toBe(true);
    expect(r.info.legend.some((l) => l.startsWith('STREET WIDENING: LANDS TO BE DEDICATED'))).toBe(true);
  });

  it('Ottawa context: a 5 m band, with adjacent buildings and features inside it labelled and others left out', () => {
    const r = buildSitePlanSheet({ ...base, context: { band: true, items: [{ polygon: rect(72, 10, 80, 30), label: 'ADJACENT: 2 STOREY RESIDENTIAL' }, { polygon: rect(200, 200, 210, 210), label: 'TOO FAR' }] } });
    expect(hasText(r.drawing, 'ADJACENT: 2 STOREY RESIDENTIAL')).toBe(true);
    expect(hasText(r.drawing, 'TOO FAR')).toBe(false);
    expect(r.info.legend.some((l) => l.startsWith('5 m CONTEXT LIMIT'))).toBe(true);
  });

  it('multi-sheet set: cover with list of drawings, title column in order, status line, newest revision on top, file labels in the margin', () => {
    const set = buildSitePlanSet({ ...base, notePack: 'hamilton' }, { revisions: [{ no: 2, date: '2026-12-02', by: 'AB', description: '2ND SUBMISSION' }, { no: 1, date: '2026-11-01', by: 'AB', description: '1ST SUBMISSION' }] });
    expect(set.sheets.map((s) => s.name)).toEqual(['Cover', 'Site Plan', 'Notes and Statistics']);
    const cover = set.sheets[0]!.drawing;
    expect(hasText(cover, 'LIST OF DRAWINGS')).toBe(true);
    expect(hasText(cover, 'NOT FOR CONSTRUCTION')).toBe(true);
    expect(allText(cover, 'C-ANNO-TTLB')).toMatch(/\[SEAL\] \[SIGNATURE \/ DATE\]/);
    const y = (t: string) => texts(cover).find((x) => x.text === t)!.at.y;
    expect(y('2ND SUBMISSION')).toBeGreaterThan(y('1ST SUBMISSION'));
    expect(Math.max(...texts(cover).filter((t) => t.text === 'No.').map((t) => t.at.x))).toBeGreaterThan(0);
    const revHeader = texts(cover).filter((t) => t.text === 'No.').sort((a, b) => b.at.x - a.at.x)[0]!;
    expect(revHeader.at.y).toBeLessThan(y('1ST SUBMISSION')); // revision header sits at the bottom of the table
    // Title column order: review stamp, bench mark, revisions, seal, status.
    const order = ['REVIEW STAMP (EMPTY PLACEHOLDER)', 'BENCH MARK', 'REVISIONS', 'PROFESSIONAL SEAL (EMPTY PLACEHOLDER)', 'NOT FOR CONSTRUCTION'].map((k) => y(k));
    expect([...order].sort((a, b) => b - a)).toEqual(order);
    for (const s of set.sheets) {
      expect(texts(s.drawing).some((t) => t.text.startsWith('CITY FILE No.') && t.rotation === 90)).toBe(true);
      expect(texts(s.drawing).some((t) => t.text.startsWith('CITY PLAN No.') && t.rotation === 90)).toBe(true);
      writersAccept(s.drawing);
    }
    expect(set.sheets.every((s) => s.drawing.page!.w === set.sheets[0]!.drawing.page!.w)).toBe(true);
    expect(hasText(set.sheets[2]!.drawing, 'SITE PLAN NOTES (HAMILTON NOTE PACK, PARAPHRASED [VERIFY])')).toBe(true);
  });
});

describe('presets', () => {
  it('offers Ottawa MTM 9 and Brampton UTM 17 as labelled user choices', () => {
    expect(CRS_PRESETS['ottawa-mtm9'].label).toBe('MTM ZONE 9, NAD83');
    expect(CRS_PRESETS['brampton-utm17'].label).toContain('UTM ZONE 17, NAD83');
  });

  it('plan PDF writer still takes the sheet sizes it always did', () => {
    const d = draftPlanSheet({ site: tenHa.site, roads: tenHa.roads, lots: tenHa.lots });
    const p = planPdf(d, { sheet: 'A1', scale: 1250 });
    expect(Buffer.from(p.bytes).toString('latin1').startsWith('%PDF-1.4')).toBe(true);
  });
});

describe('curves on lot limits', () => {
  // A street limit that runs straight, turns on a 26 m circle and runs straight again, as one smooth chain.
  const R = 26, turn = Array.from({ length: 13 }, (_, i) => { const a = (i * Math.PI) / 24; return pt(50 + R * Math.sin(a), R * Math.cos(a)); });
  const ring = [pt(0, R), ...turn, pt(50 + R, -40), pt(0, -40)];
  it('takes a straight, a curve and a straight apart, and measures the curve once', () => {
    const runs = ringRuns(ring), curve = runs.filter((r) => r.kind === 'curve');
    expect(curve).toHaveLength(1);
    expect(curve[0]!.fit!.radius).toBeCloseTo(R, 3);
    expect(curve[0]!.fit!.arcLength).toBeCloseTo((R * Math.PI) / 2, 2);
    expect(runs.filter((r) => r.kind === 'straight')).toHaveLength(4);
  });
  it('knows a street curve from two of its pieces, and never calls a bent lot line a curve', () => {
    const piece = [turn[3]!, turn[4]!, turn[5]!, pt(50, 0)];
    const run = ringRuns(piece, [{ centre: pt(50, 0), radii: [R] }]).find((r) => r.kind === 'curve')!;
    expect(run.fit!.radius).toBeCloseTo(R, 6);
    expect(ringRuns([pt(0, 0), pt(20, 0.01), pt(40, 0.015), pt(60, 0.01), pt(80, 0), pt(80, 30), pt(0, 30)]).every((r) => r.kind === 'straight')).toBe(true);
  });
});

describe('a townhouse block in each view', () => {
  const block = { outer: [pt(0, 0), pt(110, 0), pt(110, 56), pt(0, 56)], holes: [] };
  const street = [pt(-20, -9), pt(130, -9)];
  const town = townhouseBlock({ block, form: 'backToBackTownhouse', streets: [{ points: street, width: 18 }], params: townhouseParams() })!;
  const placed = { id: 'b1', label: 'Back-to-back townhouses', use: 'back_to_back_townhouse', polygon: block, homes: town.homes, floor: 0, town } as never;
  const lots = { ...tenHa.lots, lots: [], remnants: [{ id: 'r1', polygon: block, planned: 'b1', use: 'back_to_back_townhouse' }] } as never;
  const roads = { ...tenHa.roads, remnants: [] };
  it('is a use, a number of homes and an area on the draft plan', () => {
    const d = buildDraftPlanSheet({ site: tenHa.site, roads, lots, blockUnits: { b1: town.homes } } as never).drawing;
    expect(hasText(d, 'BACK-TO-BACK TOWNHOUSES')).toBe(true);
    expect(hasText(d, `${town.homes} UNITS`)).toBe(true);
    expect(hasText(d, 'REMNANT')).toBe(false);
  });
  it('is a number alone on the registered plan', () => {
    const d = buildRegisteredPlanSheet({ site: tenHa.site, roads, lots, purposeLabels: false, areaLabels: 'none' } as never).drawing;
    expect(hasText(d, 'BLOCK 1')).toBe(true);
    expect(hasText(d, 'TOWNHOUSES')).toBe(false);
    expect(hasText(d, 'UNITS')).toBe(false);
  });
  it('is its buildings, homes, lanes and figures on the site plan', () => {
    expect(siteBlocks({ placed: [placed] })).toHaveLength(1);
    const { drawing, info } = buildSitePlanSheet(blockSitePlan(placed, [{ id: 's', centreline: street, width: 18 }]));
    for (const t of ['BUILDING 1', 'STREET A', 'PRINCIPAL ENTRANCE', 'DIVISION BETWEEN UNITS', 'VISITOR PARKING SPACE']) expect(hasText(drawing, t), t).toBe(true);
    expect(info.statistics.find((r) => r.item === 'Dwelling units')?.provided).toBe(String(town.homes));
    writersAccept(drawing);
  });
});

describe('plain plans', () => {
  const words = (d: Drawing) => d.entities.flatMap((e) => (e.kind === 'text' ? [e.text] : [])).join('\n');
  const blanks = /PLACEHOLDER|USER INPUT|TO BE PROVIDED|CERTIFIED|\[|____/;
  const layout = { site: tenHa.site, roads: tenHa.roads, lots: tenHa.lots };

  it('have no blanks to fill in, on the plan or in the legend', () => {
    for (const r of [buildDraftPlanSheet({ ...layout, plain: true }), buildRegisteredPlanSheet({ ...layout, plain: true })]) {
      expect(words(r.drawing)).not.toMatch(blanks);
      expect(r.info.key.entries.map((e) => e.label).join('\n')).not.toMatch(blanks);
      expect(words(r.drawing)).toMatch(/NOT A SURVEY|NOT A PLAN OF SURVEY|NOT A REGISTERED PLAN/);
    }
    expect(words(buildDraftPlanSheet(layout).drawing)).toMatch(blanks);
  });

  it('say the use of the land next to the site only where it is known', () => {
    expect(words(buildDraftPlanSheet({ ...layout, plain: true, adjoining: { N: 'FARM' } }).drawing).match(/ADJOINING LAND/g)).toHaveLength(1);
  });

  it('print in black, and keep their layer colours in the drawing', () => {
    const d = buildDraftPlanSheet({ ...layout, plain: true }).drawing, colours = d.layers.map((l) => l.color);
    const rgb = (x: Uint8Array) => new Set(Buffer.from(x).toString('latin1').match(/[\d.]+ [\d.]+ [\d.]+ RG/g));
    expect([...rgb(writePdfExact(d, { black: true }))]).toEqual(['0 0 0 RG']);
    expect(rgb(writePdfExact(d)).size).toBeGreaterThan(1);
    expect(d.layers.map((l) => l.color)).toEqual(colours);
  });
});
