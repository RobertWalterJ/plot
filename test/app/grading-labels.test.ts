import { describe, expect, it } from 'vitest';
import { LabelPlacer, cardRect } from '../../src/app/drawGrading.ts';

describe('grading view label culling', () => {
  it('keeps a label only where it clears the ones already placed', () => {
    const p = new LabelPlacer();
    expect(p.place(100, 100, 40, 14)).toBe(true);
    expect(p.place(120, 104, 40, 14)).toBe(false);
    expect(p.place(160, 100, 40, 14)).toBe(true);
    expect(p.place(100, 130, 40, 14)).toBe(true);
  });

  it('keeps labels out from under the selection card, and lets a forced label through', () => {
    const card = cardRect({ x: 300, y: 300 }, { w: 1280, h: 800 }, true);
    expect(card.x).toBe(316);
    const p = new LabelPlacer([card]);
    expect(p.place(card.x + 50, card.y + 50, 40, 14)).toBe(false);
    expect(p.place(card.x - 100, card.y + 50, 40, 14)).toBe(true);
    expect(p.place(card.x + 50, card.y + 50, 40, 14, true)).toBe(true);
  });

  it('clamps the card inside the canvas', () => {
    const r = cardRect({ x: 1270, y: 790 }, { w: 1280, h: 800 }, true);
    expect(r.x + r.w).toBeLessThanOrEqual(1280);
    expect(r.y + r.h).toBeLessThanOrEqual(800);
  });
});
