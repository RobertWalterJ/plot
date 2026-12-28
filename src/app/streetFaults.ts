/** Places where the streets on the plan meet badly, whoever drew them, for the person to look at (SPEC 6.24). */
import { filletPolyline } from '../geometry/alignment.ts';
import type { Pt } from '../geometry/index.ts';
import { badMeetings, doublesBack, type BadMeeting } from '../principles/streetMeetings.ts';
import { DEFAULTS } from './defaults.ts';
import { defaultPresetIds, type Doc } from './docmodel.ts';
import { junctionAngle } from './pattern.ts';
import { loadCombined } from './rulesets.ts';
import { streetWidth } from './streetWidths.ts';

export interface StreetFault { ids: string[]; at: Pt; title: string; cause: string; /** Every street in it is one the person fixed or drew. */ own: boolean }

/** A street by the name it goes by on its card: its place in the list. */
export const streetLabel = (streets: readonly { id: string }[], id: string): string => { const i = streets.findIndex((s) => s.id === id); return i < 0 ? 'Street' : `Street ${i + 1}`; };
/** Words with street ids in them, as the checks write them, with the streets' names in their place. */
export function withStreetNames(text: string, streets: readonly { id: string }[]): string {
  return text.replace(/\bstreet ([A-Za-z0-9_-]+)/g, (all, id: string) => (streets.some((s) => s.id === id) ? streetLabel(streets, id) : all));
}
/** What a check about streets is about: "A+D", or a block and the street it faces. Null where it is about neither. */
export function streetRef(ref: string, streets: readonly { id: string }[]): string | null {
  const ids = (ref.includes(':') ? [ref.slice(ref.lastIndexOf(':') + 1)] : ref.split('+')).filter((id) => streets.some((s) => s.id === id));
  return ids.length ? `${ref.includes(':') ? 'Block along ' : ''}${ids.map((id) => streetLabel(streets, id)).join(' and ')}` : null;
}

const CAUSE: Record<BadMeeting['kind'], (n: number) => string> = {
  overlap: () => 'The two rights-of-way run into each other away from an intersection.',
  slant: () => 'They meet at a sharper angle than the municipality allows.',
  jog: () => 'They meet the street between them almost, but not quite, across from each other.',
  corner: () => 'It turns back on itself. The land inside the turn can hold nothing, and a vehicle cannot make it.',
};

export function streetFaults(doc: Pick<Doc, 'streets' | 'zoningId' | 'accessId' | 'engineeringId'> & { streetDesign?: Doc['streetDesign'] }): StreetFault[] {
  const rules = loadCombined(defaultPresetIds(doc)), lines = doc.streets.map((s) => ({ id: s.id, points: s.points, shape: filletPolyline([...s.points], s.corner ?? DEFAULTS.cornerRadius), width: streetWidth(rules, s) ?? 0 }));
  const out: StreetFault[] = [];
  for (const m of [...doublesBack(lines), ...badMeetings(lines, junctionAngle(rules))]) {
    // One place, said once: a street that doubles back also runs into itself or the street it joins.
    if (out.some((f) => Math.hypot(f.at.x - m.at.x, f.at.y - m.at.y) < 2 * DEFAULTS.lotDepth && m.ids.some((id) => f.ids.includes(id)))) continue;
    out.push({ ids: m.ids, at: m.at, title: m.ids.map((id) => streetLabel(doc.streets, id)).join(' and '), cause: CAUSE[m.kind](m.ids.length), own: m.ids.every((id) => !!doc.streets.find((s) => s.id === id)?.keep) });
  }
  return out;
}
