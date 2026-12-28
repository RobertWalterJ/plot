import { describe, expect, it } from 'vitest';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { projectFileName, readProject, writeProject } from '../../src/app/projectFile.ts';
import { addScenario } from '../../src/app/scenarios.ts';
import { rect, pt } from '../../src/geometry/index.ts';

const doc = migrateDoc({
  ...freshDoc(), boundary: rect(0, 0, 300, 200).outer, streets: [{ id: 's', points: [pt(150, 0), pt(150, 200)], roadClass: 'local', keep: true, width: 26 }],
  brief: [{ id: 'i', use: 'park', count: 1, area: 2000 }], planned: [{ id: 'p', item: 'i', use: 'park', ring: rect(10, 10, 60, 50).outer, keep: true }],
} as Parameters<typeof migrateDoc>[0]);

describe('a project saved to a file and opened again', () => {
  it('is the same project, with its fixed streets and blocks and its scenarios', () => {
    const scenarios = addScenario([], 'First', doc), f = readProject(writeProject(doc, scenarios, []));
    expect(f.doc).toEqual(doc);
    expect(f.scenarios).toEqual(JSON.parse(JSON.stringify(scenarios)));
    expect(f.notes).toEqual([]);
  });
  it('says plainly when a file is something else, newer, or cannot be read in part', () => {
    expect(() => readProject('PK not json')).toThrow('could not be read');
    expect(() => readProject('{"type":"FeatureCollection"}')).toThrow('not a Plot project');
    const raw = JSON.parse(writeProject(doc, [], []));
    expect(() => readProject(JSON.stringify({ ...raw, v: 3 }))).toThrow('newer version');
    raw.doc.planned.push({ id: 'x', item: 'i', use: 'park', ring: [] }); raw.rulesets = [{ id: 'custom/x', kind: 'zoning', ruleset: { rules: 'none' } }];
    expect(readProject(JSON.stringify(raw)).notes).toEqual(['1 block in the file could not be read.', 'A ruleset in the file does not load, so its rules are left out.']);
  });
  it('names the file from the project title', () => {
    expect(projectFileName(' North Farm, Phase 2 ')).toBe('north-farm-phase-2.plot.json');
    expect(projectFileName('', new Date('2026-01-02T00:00:00Z'))).toBe('project-2026-01-02.plot.json');
  });
});
