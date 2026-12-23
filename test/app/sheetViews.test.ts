import { describe, expect, it } from 'vitest';
import { formalSheet, sheetFile } from '../../src/app/sheetViews.ts';
import { defaultExportSettings, type ExportSource } from '../../src/app/exportPlan.ts';
import { defaultSheetOptions } from '../../src/app/sheetOptions.ts';
import { pt, polygon } from '../../src/geometry/index.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { combineRulesets } from '../../src/rules/index.ts';
import { toronto } from '../helpers.ts';

describe('formal sheets of the Draft step', () => {
  const site = polygon([pt(0, 0), pt(120, 0), pt(120, 80), pt(0, 80)]);
  const parking = generateParking({ boundary: site, rules: combineRulesets(toronto()), mode: 'as-of-right', params: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6, use: 'other', parkingZone: 'none', maxOptions: 1 } }).options[0]!;
  const src: ExportSource = { mode: 'parking', boundary: site, layout: parking };
  const s = defaultExportSettings();

  it('builds the site plan sheet, memoizes it and writes PDF, DXF and GeoJSON from it', () => {
    const o = defaultSheetOptions();
    const a = formalSheet('site-plan', src, s, o);
    expect(a && a.error === undefined).toBe(true);
    if (!a || a.error !== undefined) return;
    expect(a.drawing.page).toBeDefined();
    expect(a.summary).toMatch(/mm at 1:\d+/);
    expect(formalSheet('site-plan', src, s, o)).toBe(a);
    expect(Buffer.from(sheetFile('pdf', a).data as Uint8Array).subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    expect(sheetFile('dxf', a).name).toBe('plot-site-plan-sheet.dxf');
    expect(JSON.parse(sheetFile('geojson', a).data as string).type).toBe('FeatureCollection');
  });

  it('is the drawing alone by default, with its figures beside it, and the whole sheet when asked', () => {
    const get = (full: boolean) => { const r = formalSheet('site-plan', src, s, { ...defaultSheetOptions(), fullSheet: full }); if (!r || r.error !== undefined) throw new Error('no sheet'); return r; };
    const plain = get(false), full = get(true), words = (d: typeof plain.drawing) => d.entities.flatMap((e) => (e.kind === 'text' ? [e.text] : [])).join('\n');
    expect(words(full.drawing)).toMatch(/PLACEHOLDER/);
    expect(words(plain.drawing)).not.toMatch(/PLACEHOLDER|USER INPUT|\[|____/);
    // The exported plan still says what it is not; the screen shows only the plan.
    expect(words(plain.drawing)).toMatch(/NOT A SURVEY/);
    expect(words(plain.screen)).not.toMatch(/NOT A SURVEY|SCALE/);
    expect(plain.screen.entities.length).toBeLessThan(plain.drawing.entities.length);
    expect(plain.drawing.page!.w * plain.drawing.page!.h).toBeLessThan(full.drawing.page!.w * full.drawing.page!.h);
    expect(full.screen).toBe(full.drawing);
    expect(plain.facts[0]!.rows.length).toBeGreaterThan(3);
    expect(plain.key.entities.length).toBeGreaterThan(3);
  });

  it('prints the Hamilton notes only when asked', () => {
    const text = (o: Partial<ReturnType<typeof defaultSheetOptions>>) => {
      const r = formalSheet('site-plan', src, s, { ...defaultSheetOptions(), ...o });
      return r && r.error === undefined ? JSON.stringify(r.drawing.entities) : '';
    };
    expect(text({})).not.toContain('UNDERTAKING');
    expect(text({ fullSheet: true, statsPreset: 'hamilton', hamiltonNotes: true })).toContain('UNDERTAKING');
  });

  it('reports a view that does not apply to the mode, and gives nothing for the mock-up', () => {
    const r = formalSheet('draft-plan', src, s, defaultSheetOptions());
    expect(r && r.error).toMatch(/does not apply/);
    expect(formalSheet('mockup', src, s, defaultSheetOptions())).toBeNull();
  });
});
