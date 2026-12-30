/**
 * Lots cut in the site's own frame (SPEC 26.15). Blocks are cut one after another, and each is cut against the housing mix
 * of those before it, so the order they come in, and the corner each is read from, are the frame's and not the drawing's.
 */
import { inFrame, type InFrame, type SiteFrame } from '../../geometry/siteFrame.ts';
import type { Pt } from '../../geometry/index.ts';
import { lotSteps, type LotInput, type LotLine, type LotResult, type LotStep } from './index.ts';

const PLACED = ['blocks', 'row', 'pinned', 'exclusions', 'openNeighbours', 'buildingKeepClear', 'lanes', 'walkways', 'lotLineOverrides'] as const;

/** The lot steps, in a frame where one is given. */
export function* lotStepsIn(input: LotInput, frame: SiteFrame | null | undefined): Generator<LotStep, LotResult, void> {
  if (!frame) return yield* lotSteps(input);
  const f = inFrame(frame), bands = input.bands, placed = Object.fromEntries(PLACED.flatMap((k) => (input[k] ? [[k, f.into(input[k])]] : [])));
  const steps = lotSteps({ ...input, ...placed, ...(bands ? { bands: { ...bands, of: (p: Pt) => bands.of(f.ground(p)) } } : {}) });
  for (;;) {
    const s = steps.next();
    if (!s.done) { yield { done: s.value.done, lots: f.back(s.value.lots) }; continue; }
    const { lots, remnants, ...rest } = s.value;
    return { ...rest, remnants: f.back(remnants), lots: f.back(lots).map((l) => (f.mirrored ? { ...l, lines: turned(l.lines) } : l)) };
  }
}
/** The lines of a lot follow its outline, which runs the other way round once it is mirrored back. */
const turned = (lines: readonly LotLine[]): LotLine[] => [...lines].reverse().map((l) => ({ ...l, a: l.b, b: l.a }));

/** A step before the lots are cut, whose input and result hold nothing with a direction but places (lanes, walkways, park paths). */
export const madeIn = <I, O>(f: InFrame | null, make: (i: I) => O) => (input: I): O => (f ? f.back(make(f.into(input))) : make(input));
