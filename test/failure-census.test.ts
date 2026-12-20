/**
 * The census classifier (docs/proposals/decision.md, Step 0) on synthetic pieces: a street strip along y = 0 (and
 * x = 0 for the corner case), and pieces of open land beside it.
 */
import { describe, expect, it } from 'vitest';
import { polygon, pt } from '../src/geometry/index.ts';
import { classifyOpenPiece } from './fabricChecks.ts';

const street = polygon([pt(-100, -20), pt(200, -20), pt(200, 0), pt(-100, 0)]);
const side = polygon([pt(-20, -20), pt(0, -20), pt(0, 200), pt(-20, 200)]);
const box = (w: number, d: number, x = 10) => polygon([pt(x, 0), pt(x + w, 0), pt(x + w, d), pt(x, d)]);

describe('failure census classifier', () => {
  it('reads depth square to the street', () => expect(classifyOpenPiece(box(20, 30), [street], 21, 45).depth).toBeCloseTo(30, 6));
  it('classes a deep piece on one street as a run failure', () => expect(classifyOpenPiece(box(20, 30), [street], 21, 45).cause).toBe('run'));
  it('classes a piece shallower than the least lot depth as depth', () => expect(classifyOpenPiece(box(40, 12), [street], 21, 45).cause).toBe('depth'));
  it('classes a piece deeper than the maximum lot depth as other', () => expect(classifyOpenPiece(box(20, 60), [street], 21, 45).cause).toBe('other'));
  it('classes a piece fronting two streets at a corner as corner', () => expect(classifyOpenPiece(box(25, 25, 0), [street, side], 21, 45).cause).toBe('corner'));
  it('reads the median depth of a wedge', () => {
    // Depth falls from 40 m to 20 m along a 20 m front: the median is near 30 m.
    const wedge = polygon([pt(0, 0), pt(20, 0), pt(20, 20), pt(0, 40)]);
    expect(classifyOpenPiece(wedge, [street], 21, 45).depth).toBeGreaterThan(29);
    expect(classifyOpenPiece(wedge, [street], 21, 45).depth).toBeLessThan(31);
  });
});
