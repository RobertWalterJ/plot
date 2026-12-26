import { describe, expect, it } from 'vitest';
import { blockPlanOf } from '../../src/app/blockPlanOf.ts';
import { buildBlockPlanSheet, phaseTable } from '../../src/drafting/blockPlanSheet.ts';
import { boxesMeet, textBox } from '../../src/drafting/labelRoom.ts';
import { writeDxf } from '../../src/io/dxfWrite.ts';
import { writePdfExact } from '../../src/io/pdfWrite.ts';
import { bounds } from '../../src/geometry/index.ts';
import { phaseNotes } from '../../src/principles/blockPlan.ts';
import { layout, texts } from './kit.ts';

const ten = layout('fixtures/subdivision-10ha.json'), b = bounds(ten.site.outer), x = b.minX + 0.45 * (b.maxX - b.minX);
const laid = { lots: ten.lots.lots.map((l) => ({ ...l, blockId: String(l.block) })), remnants: ten.lots.remnants, walkways: [], lanes: [], openSpace: [], placed: [] };
const west = { id: 'p', name: 'Phase 1', ring: [{ x: b.minX - 5, y: b.minY - 5 }, { x, y: b.minY - 5 }, { x, y: b.maxY + 5 }, { x: b.minX - 5, y: b.maxY + 5 }] };
const sheet = (phases: (typeof west)[], o: { plain?: boolean; colourByUse?: boolean } = {}) => {
  const plan = blockPlanOf(ten.site, ten.roads, laid, phases, [], () => 15);
  return { plan, ...buildBlockPlanSheet({ site: ten.site, plan, roads: ten.roads, lots: laid.lots, notes: phaseNotes(plan, (id) => id), ...o }) };
};

describe('block plan sheet', () => {
  it('colours the phases, names them and lists them, and never writes one word over another', () => {
    const { drawing, info, plan } = sheet([west], { plain: true });
    expect(plan.phases.length).toBe(2);
    const all = drawing.entities.slice(0, drawing.plan!.entities).filter((e) => e.kind === 'text'), words = texts(drawing).map((t) => t.text);
    expect(words.some((t) => t.startsWith('PHASE 1 '))).toBe(true);
    expect(words.some((t) => t.startsWith('LATER PHASE'))).toBe(true);
    const boxes = all.map((t) => textBox(t.at, t.text, t.height, t.rotation, t.align, 0));
    expect(boxes.flatMap((q, i) => boxes.slice(i + 1).filter((r) => boxesMeet(q, r)))).toEqual([]);
    expect(drawing.fills!.length).toBeGreaterThan(2);
    expect(info.phaseRows.map((r) => r[0])).toEqual(['Phase', 'Phase 1', 'Later phase', 'Total']);
    expect(info.key.entries.map((e) => e.label)).toEqual(expect.arrayContaining(['PHASE LIMIT', 'SITE ACCESS', 'STREET LIMIT', 'SITE BOUNDARY']));
  });

  it('colours by use without phases, with one row for the whole site', () => {
    const { drawing, info, plan } = sheet([], { plain: true });
    expect(phaseTable(plan).length).toBe(2);
    expect(info.key.entries.map((e) => e.label)).toContain('RESIDENTIAL LOTS');
    expect(texts(drawing).some((t) => t.text.includes('PHASE'))).toBe(false);
  });

  it('prints the full sheet with its tables, in colour in the PDF and as outlines in the DXF', () => {
    const { drawing } = sheet([west]);
    expect(texts(drawing).map((t) => t.text)).toEqual(expect.arrayContaining(['PHASES', 'BLOCKS', 'NOTES', 'BLOCK PLAN']));
    expect(new TextDecoder('latin1').decode(writePdfExact(drawing, { black: true }))).toMatch(/f\*/);
    expect(writeDxf(drawing)).toContain('C-PHAS');
  });
});
