/** The right-in, right-out only flag (SPEC 4.4): raised for a subdivision with no full-movement access, never a refusal. Synthetic points. */
import { describe, expect, it } from 'vitest';
import { checkRiroOnly, riroOnly, RIRO_ONLY_CITATION, type SiteAccess } from '../../src/app/access.ts';

const at = (id: string, movement: SiteAccess['movement']): SiteAccess => ({ id, at: { x: 0, y: 0 }, externalClass: 'major-local', movement });

describe('design.access.riroOnly', () => {
  it('is raised when the only access, or the only access carrying traffic today, is right-in, right-out', () => {
    expect(riroOnly([at('a', 'right-in-right-out')])).toBe(true);
    expect(riroOnly([at('a', 'right-in-right-out'), at('b', 'future-connection')])).toBe(true);
    const v = checkRiroOnly([at('a', 'right-in-right-out'), at('b', 'right-in-right-out')], 120);
    expect(v).toHaveLength(2);
    for (const x of v) {
      expect(x.ruleId).toBe('design.access.riroOnly');
      expect(x.citation).toEqual(RIRO_ONLY_CITATION);
      expect(x.required).toBe(1);
      expect(x.provided).toBe(0);
      expect(x.delta).toBe(-1);
    }
    expect(v.map((x) => x.geometryRef)).toEqual(['a', 'b']);
  });

  it('is not raised with a full-movement point, or with no right-in, right-out point', () => {
    expect(checkRiroOnly([at('a', 'right-in-right-out'), at('b', 'full')], 120)).toEqual([]);
    expect(checkRiroOnly([at('b', 'future-connection')], 120)).toEqual([]);
    expect(checkRiroOnly([], 120)).toEqual([]);
  });
});
