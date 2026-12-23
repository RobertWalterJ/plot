/** Rear lanes in the preliminary grading (SPEC 19.8): two rows of lots back to back on a lane between two streets. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { pt, rect } from '../../src/geometry/index.ts';
import { gradeSite, type GradingLayout, type GradingLot } from '../../src/grading/index.ts';
import { elevationAt, readDxfSurvey, surveyToTin } from '../../src/terrain/index.ts';
import { SITE } from '../../scripts/synthetic-terrain.ts';
import { root } from '../helpers.ts';
import { gradingRules } from './layout.ts';

const X0 = SITE.x0 + 60, Y = SITE.y0 + 80, N = 16, W = 9, D = 33, LANE = 8, S = 18;
/** Street, lots, lane, lots, street, with a street down each end of the block. */
function laneBlock(): GradingLayout {
  const x1 = X0 + N * W, y1 = Y + D, y2 = y1 + LANE, y3 = y2 + D, lots: GradingLot[] = [];
  for (let i = 0; i < N; i++) {
    const a = X0 + i * W, b = a + W;
    lots.push({ id: `S${i + 1}`, kind: 'detached', frontage: W, polygon: rect(a, Y, b, y1), envelope: rect(a + 1.2, Y + 4, b - 1.2, Y + 18) });
    lots.push({ id: `N${i + 1}`, kind: 'detached', frontage: W, polygon: rect(a, y2, b, y3), envelope: rect(a + 1.2, y3 - 18, b - 1.2, y3 - 4) });
  }
  return {
    lots,
    row: [rect(X0 - S, Y - S, x1 + S, Y), rect(X0 - S, y3, x1 + S, y3 + S), rect(X0 - S, Y, X0, y3), rect(x1, Y, x1 + S, y3)],
    roads: [
      { id: 'A', roadClass: 'minor-local', width: S, centreline: [pt(X0 - S / 2, Y - S / 2), pt(x1 + S / 2, Y - S / 2)] },
      { id: 'B', roadClass: 'minor-local', width: S, centreline: [pt(X0 - S / 2, y3 + S / 2), pt(x1 + S / 2, y3 + S / 2)] },
      { id: 'C', roadClass: 'minor-local', width: S, centreline: [pt(X0 - S / 2, Y - S / 2), pt(X0 - S / 2, y3 + S / 2)] },
      { id: 'E', roadClass: 'minor-local', width: S, centreline: [pt(x1 + S / 2, Y - S / 2), pt(x1 + S / 2, y3 + S / 2)] },
    ],
    lanes: [{ id: 'lane-1', roadClass: 'laneway', width: LANE, centreline: [pt(X0, y1 + LANE / 2), pt(x1, y1 + LANE / 2)], polygon: [rect(X0, y1, x1, y2)] }],
  };
}
const tin = surveyToTin(readDxfSurvey(readFileSync(root + 'fixtures/topo-synthetic.dxf', 'utf8'))).tin;
const layout = laneBlock(), r = gradeSite({ existing: tin, layout, rules: gradingRules() });
const lane = r.roads.find((p) => p.roadId === 'lane-1')!, z = (x: number, y: number) => elevationAt(r.proposed.tin, x, y);

describe('grading a rear lane', () => {
  it('gives the lane a profile that meets the street lines at both ends', () => {
    expect(lane.stations.length).toBeGreaterThan(5);
    for (const [end, road] of [[lane.stations[0]!, 'C'], [lane.stations.at(-1)!, 'E']] as const) {
      // The boulevard rises from the street's centreline to its line, so the lane's end stands at or a little above it.
      const street = r.roads.find((p) => p.roadId === road)!, near = street.stations.reduce((b, q) => (Math.abs(q.y - end.y) < Math.abs(b.y - end.y) ? q : b));
      expect(Math.abs(end.z - near.z)).toBeLessThan(0.35);
      expect(z(end.x, end.y)).toBeCloseTo(end.z, 6);
    }
  });

  it('drains every lot to the street and the lane, with no rear yard basin and no driveway', () => {
    for (const l of r.lots) {
      expect(l.type).toBe('FL');
      expect(l.drivewaySlope).toBeNull();
      expect(l.rearWallGround).not.toBeNull();
    }
    expect(r.swales.some((s) => s.kind === 'rear')).toBe(false);
    expect(r.inlets.some((i) => i.id.startsWith('RYCB'))).toBe(false);
    expect(r.violations.some((v) => /driveway/.test(v.ruleId))).toBe(false);
  });

  it('keeps the front to the street and the ground falling away from both walls', () => {
    for (const lot of layout.lots) {
      const e = lot.envelope!.outer, ys = e.map((p) => p.y), x = (e[0]!.x + e[1]!.x + e[2]!.x + e[3]!.x) / 4, south = lot.id.startsWith('S');
      const front = south ? Math.min(...ys) : Math.max(...ys), rear = south ? Math.max(...ys) : Math.min(...ys);
      const line = south ? Y : Y + 2 * D + LANE, back = south ? Y + D : Y + D + LANE;
      expect(z(x, front)).toBeGreaterThan(z(x, line));
      expect(z(x, rear)).toBeGreaterThan(z(x, back));
    }
  });

  it('holds the lane edge at the lane, so neighbours across a lot line agree', () => {
    for (let i = 1; i < N; i++) {
      const x = X0 + i * W, s = lane.stations, k = s.findIndex((q) => q.x >= x), a = s[Math.max(0, k - 1)]!, b = s[k]!;
      const at = b.x > a.x ? a.z + ((x - a.x) / (b.x - a.x)) * (b.z - a.z) : b.z;
      expect(z(x, Y + D)).toBeCloseTo(at, 6);
      expect(z(x, Y + D + LANE)).toBeCloseTo(at, 6);
    }
  });

  it('counts the lane in the cut and fill and as hard surface, and changes nothing where there is no lane', () => {
    const { lanes: _, ...bare } = layout, plain = gradeSite({ existing: tin, layout: bare, rules: gradingRules() });
    expect(r.stormwater.gradedArea).toBeGreaterThan(plain.stormwater.gradedArea + 0.9 * N * W * LANE);
    expect(plain.lots.every((l) => l.type !== 'FL')).toBe(true);
    expect(gradeSite({ existing: tin, layout: { ...bare, lanes: [] }, rules: gradingRules() }).earthwork).toEqual(plain.earthwork);
  });
});
