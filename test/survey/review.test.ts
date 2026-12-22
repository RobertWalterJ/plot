import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as fc from 'fast-check';
import { PDF_LABELS, scannedPdfBytes, surveyDxfText, surveyPdfBytes } from '../../scripts/make-survey-fixture.ts';
import { readSurveyEntities, reviewSurvey, surveyExtent, constraintRegion, type SurveyEntity, type SurveyConstraint } from '../../src/survey/index.ts';
import { root } from '../helpers.ts';

const fixtureText = readFileSync(root + 'fixtures/survey-constraints-synthetic.dxf', 'utf8');

const poly = (layer: string, pts: [number, number][], closed = false): SurveyEntity => ({ type: 'polyline', layer, points: pts.map(([x, y]) => ({ x, y })), closed });
const text = (layer: string, x: number, y: number, s: string): SurveyEntity => ({ type: 'text', layer, text: s, position: { x, y } });
const strip = (layer: string, x0: number, y0: number, x1: number, y1: number) => poly(layer, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);
const review = (...entities: SurveyEntity[]) => reviewSurvey({ entities });
const byKind = (cs: SurveyConstraint[], kind: string) => cs.filter((c) => c.kind === kind);

describe('fixture', () => {
  it('is the output of the generator script (synthetic, regenerated, not edited by hand)', () => {
    expect(fixtureText).toBe(surveyDxfText());
    expect(new Uint8Array(readFileSync(root + 'fixtures/survey-constraints-synthetic.pdf'))).toEqual(surveyPdfBytes());
    expect(new Uint8Array(readFileSync(root + 'fixtures/survey-scanned-synthetic.pdf'))).toEqual(scannedPdfBytes());
  });
  it('carries only invented identifiers', () => {
    expect(fixtureText).toContain('TEST-0001');
    expect(fixtureText).toContain('SYNTHETIC FIXTURE');
  });
});

describe('detection on the synthetic plan of survey', () => {
  const { entities } = readSurveyEntities(fixtureText);
  const r = reviewSurvey({ entities });
  const kinds = r.constraints.map((c) => c.kind);

  it('finds exactly the seven constraints and nothing from the topographic noise', () => {
    expect(r.constraints).toHaveLength(7);
    expect(kinds).toEqual(['easement', 'right-of-way', 'reserve', 'road-widening', 'encroachment', 'limit-line', 'possible-unregistered']);
    expect(r.constraints.map((c) => c.source.layer)).not.toContain('CONTOUR-MINOR');
    expect(r.constraints.map((c) => c.source.layer)).not.toContain('PROP-BOUNDARY');
    expect(r.unplaced).toEqual([]);
  });

  it('reads the easement with its instrument number, part and plan', () => {
    const e = byKind(r.constraints, 'easement')[0]!;
    expect(e.source).toMatchObject({ layer: 'EASEMENT', instrument: 'TEST-0001', part: '2', plan: '66R-00001' });
    expect(e.geometry?.type).toBe('polygon');
    expect(e.confidence).toBe('high');
    expect(e.defaultStatus).toBe('respect');
    expect(e.label).toContain('TEST-0001');
  });

  it('reads the reserve, the widening part and the existing right-of-way', () => {
    expect(byKind(r.constraints, 'reserve')[0]).toMatchObject({ confidence: 'high', defaultStatus: 'respect', source: { layer: 'RESERVE-03M' } });
    const w = byKind(r.constraints, 'road-widening')[0]!;
    expect(w.source).toMatchObject({ part: '1', plan: '66R-00001' });
    expect(byKind(r.constraints, 'right-of-way')[0]).toMatchObject({ subKind: 'existing-road', confidence: 'high' });
  });

  it('reads the fence as an encroachment with its offset, needing documentation', () => {
    const f = byKind(r.constraints, 'encroachment')[0]!;
    expect(f.encroachment).toEqual({ subject: 'FENCE', distance: 0.4, direction: 'N' });
    expect(f.geometry?.type).toBe('line');
    expect(f.defaultStatus).toBe('needsDocumentation');
  });

  it('reads the top of bank as a limit line', () => {
    expect(byKind(r.constraints, 'limit-line')[0]).toMatchObject({ subKind: 'top-of-bank', confidence: 'high', defaultStatus: 'respect' });
  });

  it('flags the unlabelled hydro corridor as a possible unregistered constraint, low confidence', () => {
    const h = byKind(r.constraints, 'possible-unregistered')[0]!;
    expect(h).toMatchObject({ subKind: 'utility-corridor', confidence: 'low', defaultStatus: 'needsDocumentation' });
    expect(h.source.text).toBeNull();
  });

  it('gives stable ids and repeats exactly', () => {
    expect(r.constraints.map((c) => c.id)).toEqual(['sc-1', 'sc-2', 'sc-3', 'sc-4', 'sc-5', 'sc-6', 'sc-7']);
    expect(reviewSurvey({ entities })).toEqual(r);
  });

  it('puts the easement where the file says (coordinates kept as metres)', () => {
    const g = byKind(r.constraints, 'easement')[0]!.geometry!;
    expect(g.type === 'polygon' && g.polygon.outer.map((p) => p.x).sort((a, b) => a - b)[0]).toBeCloseTo(630440, 6);
  });
});

describe('label association', () => {
  it('ties a label to the nearest shape of its own kind', () => {
    const r = review(
      strip('EASEMENT', 0, 0, 4, 50), strip('EASEMENT', 100, 0, 104, 50),
      text('T', 8, 25, 'EASEMENT INST. NO. AB12345'), text('T', 96, 25, 'EASEMENT INST. NO. CD67890'),
    );
    const es = byKind(r.constraints, 'easement');
    expect(es).toHaveLength(2);
    expect(es.find((c) => c.source.instrument === 'AB12345')!.geometry).toMatchObject({ type: 'polygon' });
    const left = es.find((c) => c.source.instrument === 'AB12345')!;
    const gl = left.geometry!;
    expect(gl.type === 'polygon' && Math.max(...gl.polygon.outer.map((p) => p.x))).toBe(4);
    const right = es.find((c) => c.source.instrument === 'CD67890')!.geometry!;
    expect(right.type === 'polygon' && Math.min(...right.polygon.outer.map((p) => p.x))).toBe(100);
  });

  it('reads a label inside a closed strip as belonging to it, without a layer hint', () => {
    const r = review(strip('0', 0, 0, 6, 60), text('T', 3, 30, 'ESMT'), strip('PROP-BOUNDARY', -50, -50, 150, 150));
    expect(r.constraints).toHaveLength(1);
    expect(r.constraints[0]).toMatchObject({ kind: 'easement', source: { layer: '0' }, confidence: 'medium' });
  });

  it('never ties a label to the property boundary or to annotation and topography', () => {
    const r = review(strip('PROP-BOUNDARY', 0, 0, 100, 100), poly('CONTOUR-MAJOR', [[0, 50], [100, 50]]), text('T', 50, 52, 'EASEMENT'));
    expect(r.constraints).toHaveLength(1);
    expect(r.constraints[0]!.geometry).toBeNull();
    expect(r.constraints[0]).toMatchObject({ confidence: 'low', defaultStatus: 'needsDocumentation' });
  });

  it('leaves a label with nothing near it as a constraint without geometry', () => {
    const r = review(poly('0', [[0, 0], [10, 0]]), text('T', 500, 500, 'RESERVE'));
    expect(r.constraints).toHaveLength(1);
    expect(r.constraints[0]!.geometry).toBeNull();
  });

  it('lets a label reach a farther shape on a layer that agrees with it', () => {
    const r = review(strip('RESERVE-03M', 0, 0, 0.3, 100), text('T', 30, 50, '0.3 m RESERVE'));
    expect(r.constraints).toHaveLength(1);
    expect(r.constraints[0]).toMatchObject({ confidence: 'high', source: { layer: 'RESERVE-03M' } });
  });

  it('attaches a stand-alone instrument label to the nearest registered constraint only', () => {
    const r = review(strip('EASEMENT', 0, 0, 5, 40), strip('EASEMENT', 60, 0, 65, 40), text('T', 8, 20, 'INST. NO. QQ55555'));
    const withInst = byKind(r.constraints, 'easement').filter((c) => c.source.instrument);
    expect(withInst).toHaveLength(1);
    expect(withInst[0]!.geometry!.type === 'polygon' && Math.min(...(withInst[0]!.geometry as { polygon: { outer: { x: number }[] } }).polygon.outer.map((p) => p.x))).toBe(0);
  });

  it('keeps an instrument label that belongs to nothing in the unplaced list', () => {
    const r = review(strip('EASEMENT', 0, 0, 5, 40), text('T', 400, 400, 'INST. NO. QQ55555'));
    expect(r.unplaced).toEqual(['INST. NO. QQ55555']);
  });

  it('strips MTEXT formatting before matching', () => {
    const r = review(strip('EASEMENT', 0, 0, 5, 40), text('T', 7, 20, '{\\fArial|b1;EASEMENT}\\PINST. NO. ZZ99999'));
    expect(r.constraints[0]!.source).toMatchObject({ instrument: 'ZZ99999', text: 'EASEMENT INST. NO. ZZ99999' });
  });
});

describe('patterns', () => {
  const kindOf = (s: string, layer = '0') => {
    const r = review(strip(layer, 0, 0, 10, 10), text('T', 5, 5, s));
    return r.constraints.map((c) => `${c.kind}${c.subKind ? '/' + c.subKind : ''}`);
  };
  it.each([
    ['EASEMENT', 'easement'], ['ESMT INST. NO. AB12345', 'easement'], ['RIGHT-OF-WAY EASEMENT', 'easement'],
    ['R.O.W.', 'right-of-way/existing-road'], ['RIGHT OF WAY', 'right-of-way/existing-road'], ['PRIVATE R.O.W.', 'right-of-way/private-road'], ['UNOPENED ROAD ALLOWANCE', 'right-of-way/unopened-road-allowance'],
    ['0.3 m RESERVE', 'reserve'], ['RESERVE', 'reserve'], ['ROAD WIDENING PART 3 ON PLAN 43R-00007', 'road-widening'],
    ['TOP OF BANK', 'limit-line/top-of-bank'], ['REGULATION LIMIT', 'limit-line/floodplain'], ['FLOODPLAIN', 'limit-line/floodplain'], ['DRIPLINE', 'limit-line/dripline'],
    ['OVERHEAD HYDRO LINE', 'possible-unregistered/utility-corridor'], ['WATERCOURSE', 'possible-unregistered/watercourse'],
  ])('%s reads as %s', (s, expected) => { expect(kindOf(s)).toEqual([expected]); });

  it.each(['PART OF LOT 5', 'BEARINGS ARE ASTRONOMIC', 'ROW HOUSES', 'HYDRO POLE', 'INSTALLATION DATE 2020', 'SPOT 131.45'])('%s is not a constraint', (s) => { expect(kindOf(s)).toEqual([]); });

  it('reads parts on 66R, 4R and 43R plans', () => {
    for (const plan of ['66R-00001', '4R-00002', '43R-00003']) {
      const r = review(strip('ROAD-WIDENING', 0, 0, 20, 3), text('T', 5, 8, `PART 3 ON PLAN ${plan}`));
      expect(r.constraints[0]!.source).toMatchObject({ part: '3', plan });
    }
    const multi = review(strip('EASEMENT', 0, 0, 5, 40), text('T', 8, 20, 'PARTS 1, 2 AND 3 ON PLAN 66R-00009'));
    expect(multi.constraints[0]!.source.part).toBe('1, 2 AND 3');
  });

  it('reads fence and structure offsets, in each direction and over the line', () => {
    const run = (s: string, layer = 'FENCE') => review(poly(layer, [[0, 0], [40, 0]]), text('T', 20, 3, s)).constraints[0]!;
    expect(run('FENCE 0.40 m NORTH OF LINE').encroachment).toEqual({ subject: 'FENCE', distance: 0.4, direction: 'NORTH' });
    expect(run('FENCE 1.2m SE FROM P.L.').encroachment).toEqual({ subject: 'FENCE', distance: 1.2, direction: 'SE' });
    expect(run('BLDG 0.2 m E OF LINE', 'BLDG').encroachment).toMatchObject({ subject: 'BLDG', distance: 0.2, direction: 'E' });
    expect(run('FENCE 0.5 m OVER').encroachment).toEqual({ subject: 'FENCE', distance: 0.5, direction: 'OVER' });
  });

  it('gives a reserve line its stated width, a default when none, and an easement line its "wide" width', () => {
    const width = (r: ReturnType<typeof review>) => { const g = r.constraints[0]!.geometry!; return g.type === 'line' ? g.width : 'polygon'; };
    expect(width(review(poly('RESERVE', [[0, 0], [0, 40]]), text('T', 3, 20, '0.3 m RESERVE')))).toBe(0.3);
    expect(width(review(poly('RESERVE', [[0, 0], [0, 40]]), text('T', 3, 20, '0.6 m RESERVE')))).toBe(0.6);
    expect(width(review(poly('RESERVE', [[0, 0], [0, 40]])))).toBe(0.3);
    expect(width(review(poly('EASEMENT', [[0, 0], [0, 40]]), text('T', 3, 20, '3.0 m WIDE EASEMENT')))).toBe(3);
    expect(width(review(poly('EASEMENT', [[0, 0], [0, 40]])))).toBeUndefined();
  });
});

describe('possible unregistered constraints', () => {
  it('drops a corridor that lies on a registered easement', () => {
    const r = review(strip('EASEMENT', 0, 0, 10, 100), text('T', 12, 50, 'EASEMENT INST. NO. AB12345'), strip('HYDRO-CORRIDOR', 2, 20, 8, 60));
    expect(r.constraints.map((c) => c.kind)).toEqual(['easement']);
  });
  it('keeps a corridor clear of any registered constraint, and a watercourse with no easement label', () => {
    const r = review(strip('EASEMENT', 0, 0, 10, 100), strip('HYDRO-CORRIDOR', 40, 20, 60, 40), poly('CREEK', [[70, 0], [90, 60]]));
    expect(r.constraints.map((c) => c.kind)).toEqual(['easement', 'possible-unregistered', 'possible-unregistered']);
    expect(r.constraints.slice(1).every((c) => c.defaultStatus === 'needsDocumentation' && c.confidence === 'low')).toBe(true);
  });
});

describe('PDF text review', () => {
  it('lists the fixture labels as a checklist with page and place, and no geometry', async () => {
    const { reviewPdfBytes } = await import('../../src/app/pdfSurvey.ts');
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never;
    const r = await reviewPdfBytes(new Uint8Array(readFileSync(root + 'fixtures/survey-constraints-synthetic.pdf')), lib);
    expect(r.status).toBe('ok');
    expect(r.pages).toBe(1);
    expect(r.items.map((i) => i.kind).sort()).toEqual(['easement', 'encroachment', 'limit-line', 'possible-unregistered', 'reserve', 'road-widening']);
    const e = r.items.find((i) => i.kind === 'easement')!;
    expect(e).toMatchObject({ text: 'EASEMENT INST. NO. TEST-0001', page: 1, instrument: 'TEST-0001', part: '2', plan: '66R-00001', state: 'open' });
    // The label sits at x 300 of 595 and y 640 of 842 from the bottom: upper centre.
    expect(e.at.x).toBeCloseTo(300 / 595, 3);
    expect(e.at.y).toBeCloseTo(1 - 640 / 842, 3);
    expect(e.where).toBe('upper centre');
    expect(r.items.every((i) => !('geometry' in i))).toBe(true);
    expect(PDF_LABELS.length).toBeGreaterThan(r.items.length);
  });

  it('says plainly that a scanned PDF has no text and is not read', async () => {
    const { reviewPdfBytes } = await import('../../src/app/pdfSurvey.ts');
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never;
    const r = await reviewPdfBytes(new Uint8Array(readFileSync(root + 'fixtures/survey-scanned-synthetic.pdf')), lib);
    expect(r).toMatchObject({ status: 'no-text', characters: 0, items: [] });
    expect(r.message).toMatch(/No text found/);
    expect(r.message).toMatch(/no OCR/);
  });

  it('rejects a file that is not a PDF with a plain message', async () => {
    const { reviewPdfBytes } = await import('../../src/app/pdfSurvey.ts');
    const lib = (await import('pdfjs-dist/legacy/build/pdf.mjs')) as never;
    await expect(reviewPdfBytes(new TextEncoder().encode('not a pdf'), lib)).rejects.toThrow('could not be read as a PDF');
  });

  it('joins split runs into lines and attaches a part line just below a label', async () => {
    const { reviewPdfPages } = await import('../../src/survey/index.ts');
    const r = reviewPdfPages([{ page: 2, width: 600, height: 800, items: [
      { str: 'EASEMENT', x: 100, y: 700 }, { str: 'INST. NO.', x: 160, y: 700 }, { str: 'AB12345', x: 210, y: 700 },
      { str: 'PART 4 ON PLAN 4R-00005', x: 100, y: 690 }, { str: 'PART 9 ON PLAN 4R-99999', x: 100, y: 300 },
    ] }]);
    expect(r.items).toHaveLength(1);
    expect(r.items[0]).toMatchObject({ page: 2, text: 'EASEMENT INST. NO. AB12345', instrument: 'AB12345', part: '4', plan: '4R-00005' });
  });

  it('reports text with no constraint wording as such', async () => {
    const { reviewPdfPages } = await import('../../src/survey/index.ts');
    const r = reviewPdfPages([{ page: 1, width: 600, height: 800, items: [{ str: 'PLAN OF SURVEY OF PART OF LOT 5', x: 50, y: 700 }] }]);
    expect(r.status).toBe('ok');
    expect(r.items).toEqual([]);
    expect(r.message).toMatch(/none of it reads as/);
  });
});

describe('property: constraints stay within the survey extent', () => {
  const layers = ['EASEMENT', 'RESERVE-03M', 'ROAD-WIDENING', 'ROAD-ROW', 'TOP-OF-BANK', 'HYDRO-CORRIDOR', 'CREEK', 'FENCE', 'BLDG', 'PROP-BOUNDARY', 'CONTOUR', '0'];
  const labels = ['EASEMENT INST. NO. AB12345', '0.3 m RESERVE', 'ROAD WIDENING', 'R.O.W.', 'TOP OF BANK', 'FENCE 0.4 m N OF LINE', 'PART 2 ON PLAN 66R-00001', 'HYDRO LINE', 'WATERCOURSE', 'NOTES'];
  const coord = fc.double({ min: -200, max: 200, noNaN: true, noDefaultInfinity: true });
  const point = fc.record({ x: coord, y: coord });
  const entity = fc.oneof(
    fc.record({ type: fc.constant('polyline' as const), layer: fc.constantFrom(...layers), points: fc.array(point, { minLength: 2, maxLength: 6 }), closed: fc.boolean() }),
    fc.record({ type: fc.constant('text' as const), layer: fc.constant('TEXT'), text: fc.constantFrom(...labels), position: point }),
  );

  it('every vertex, and every widened region within half its width, lies inside the extent', async () => {
    await fc.assert(fc.property(fc.array(entity, { minLength: 1, maxLength: 24 }), (entities) => {
      const input = { entities };
      const ext = surveyExtent(input)!;
      const r = reviewSurvey(input);
      const slack = 1e-9;
      for (const c of r.constraints) {
        if (!c.geometry) continue;
        const pts = c.geometry.type === 'polygon' ? c.geometry.polygon.outer : c.geometry.points;
        for (const p of pts) {
          expect(p.x).toBeGreaterThanOrEqual(ext.minX - slack); expect(p.x).toBeLessThanOrEqual(ext.maxX + slack);
          expect(p.y).toBeGreaterThanOrEqual(ext.minY - slack); expect(p.y).toBeLessThanOrEqual(ext.maxY + slack);
        }
        const half = c.geometry.type === 'line' ? (c.geometry.width ?? 0) / 2 : 0;
        for (const poly of constraintRegion(c.geometry)) for (const p of poly.outer) {
          // A mitred join can reach past the half width; four times is the miter limit the geometry kernel uses.
          const m = half * 4 + slack;
          expect(p.x).toBeGreaterThanOrEqual(ext.minX - m); expect(p.x).toBeLessThanOrEqual(ext.maxX + m);
          expect(p.y).toBeGreaterThanOrEqual(ext.minY - m); expect(p.y).toBeLessThanOrEqual(ext.maxY + m);
        }
      }
      // Ids are unique and the result does not depend on the input being run twice.
      expect(new Set(r.constraints.map((c) => c.id)).size).toBe(r.constraints.length);
      expect(reviewSurvey(input)).toEqual(r);
    }), { numRuns: 150 });
  });
});
