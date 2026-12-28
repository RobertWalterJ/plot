import { describe, expect, it } from 'vitest';
import { sanitiseBrief } from '../../src/app/brief.ts';
import { freshDoc, migrateDoc } from '../../src/app/docmodel.ts';
import { clauseText } from '../../src/app/panels/LedgerPanel.tsx';
import { landToSettle } from '../../src/app/panels/ToFixPanel.tsx';
import { homesOf } from '../../src/app/yieldRun.ts';
import { rect } from '../../src/geometry/index.ts';

describe('what is left to settle', () => {
  it('lists land by what is wrong with it, the most land first and the largest piece first', () => {
    const piece = (key: string, area: number, cause: string, i: number) => ({ key, title: `${area}`, cause, piece: i, area });
    const g = landToSettle([piece('a', 1, 'corner', 0), piece('b', 400, 'room', 1), { key: 'L1', title: 'Lot 1', cause: 'narrow', lot: 'L1' }, piece('c', 2700, 'room', 2), piece('d', 9, 'corner', 3)]);
    expect(g.map((x) => [x.cause, x.area, x.pieces.map((p) => p.key)])).toEqual([['room', 3100, ['c', 'b']], ['corner', 10, ['d', 'a']]]);
  });
  it('leaves pointers to Plot\'s own notes out of a clause', () => {
    expect(clauseText('6.3; OPEN_QUESTIONS Y4')).toBe('6.3');
    expect(clauseText('Plot design default; see OPEN_QUESTIONS Y21')).toBe('Plot design default');
    expect(clauseText('Section 10.20.30')).toBe('Section 10.20.30');
  });
});

describe('a fixed block is never lost on opening a project', () => {
  const ring = rect(0, 0, 50, 40).outer, raw = (keep: boolean) => ({ ...freshDoc(), boundary: rect(0, 0, 300, 200).outer, brief: [{ id: 'i', use: 'a later version\'s use', count: 1, area: 2000 }], planned: [{ id: 'p', item: 'i', use: 'a later version\'s use', ring, ...(keep ? { keep: true } : {}) }] });
  it('keeps its land and place, to be decided again, with a line in the list', () => {
    const d = migrateDoc(JSON.parse(JSON.stringify(raw(true))));
    expect(d.planned).toMatchObject([{ id: 'p', item: 'i', use: 'undecided', keep: true, ring }]);
    expect(d.brief).toMatchObject([{ id: 'i', use: 'undecided', count: 1 }]);
    expect(migrateDoc(JSON.parse(JSON.stringify(d))).planned).toEqual(d.planned);
  });
  it('leaves out one Plot placed itself, which it can place again', () => {
    expect(migrateDoc(JSON.parse(JSON.stringify(raw(false)))).planned).toEqual([]);
    expect(sanitiseBrief(raw(false).brief)).toEqual([]);
  });
});

describe('homes and density are one figure wherever they show', () => {
  it('counts homes on lots and in blocks over the land that holds them, and over the whole site', () => {
    const f = { lots: [{ units: 1, area: 400 }, { units: 1, area: 600 }], massings: [], placed: [{ homes: 48, polygon: rect(0, 0, 40, 100) }, { homes: 0, polygon: rect(0, 0, 100, 100) }] } as unknown as Parameters<typeof homesOf>[0];
    const h = homesOf(f, 20000);
    expect(h).toMatchObject({ units: 50, onLots: 2, inBlocks: 48, net: 100, gross: 25 });
    expect(homesOf(f, null).gross).toBeNull();
  });
});
