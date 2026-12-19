/** Text helpers for the survey review. Pure. */
import { boxOf, type Box } from './geom.ts';
import type { SurveyEntity } from './types.ts';

/** Strip DXF MTEXT formatting codes and collapse white space. */
export function cleanText(raw: string): string {
  return raw
    .replace(/\\P/g, ' ').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/%%[dDpPcC]/g, '').replace(/\\~/g, ' ')
    .replace(/\s+/g, ' ').trim();
}

export function firstMatch<T extends { pattern: RegExp }>(rules: readonly T[], upper: string): T | null {
  for (const r of rules) if (r.pattern.test(upper)) return r;
  return null;
}

/** First capture group of a pattern, or undefined. */
export function grab(pattern: RegExp, text: string): string | undefined {
  const m = pattern.exec(text);
  return m ? m[1] : undefined;
}

export function boxOfEntities(entities: readonly SurveyEntity[]): Box | null {
  return boxOf(entities.flatMap((e) => (e.type === 'polyline' ? e.points : [e.position])));
}

export const boundsArea = (b: Box | null): number => (b ? (b.maxX - b.minX) * (b.maxY - b.minY) : 0);
