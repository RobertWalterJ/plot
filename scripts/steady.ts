/**
 * How far the lots move when a corner of the land does, by a distance no one could measure, with the streets held (SPEC 26.17).
 *   STEADY_FILE=a.json npm run steady         every site, about an hour on one processor
 *   SITES=six,five                            only these
 *   SHARES=1                                  each block laid out on its own, or, left out, against a count of the lots before it
 */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { complete, experiment } from '../test/experiments.ts';
import type { Laid } from '../test/formSites.ts';
import { cornersOf, laidOn, NUDGES, nudged, proposed, steadiness, steadySite, STEADY_SITES } from '../test/steady.ts';

it('measures how far lots move', async () => {
  const file = process.env.STEADY_FILE; if (!file) throw new Error('Set STEADY_FILE to the file to write');
  const sites = process.env.SITES?.split(',') ?? [...STEADY_SITES], no = sites.filter((s) => !STEADY_SITES.includes(s)); if (no.length) throw new Error(`There is no ${no.join(', ')}. There are: ${STEADY_SITES.join(', ')}`);
  const on = process.env.SHARES === '1' ? { blockShares: true as const } : {}, docs = new Map(sites.map((s) => [s, { ...proposed(steadySite(s)), ...on }])), as = new Map<string, Laid>();
  const runs = sites.flatMap((s) => [{ corner: -1, by: 0 }, ...cornersOf(docs.get(s)!).flatMap((corner) => NUDGES.map((by) => ({ corner, by })))].map((x) => ({ id: `${s} ${x.by ? `corner ${x.corner} by ${x.by}` : 'as it is'}`, settings: { site: s, ownShares: process.env.SHARES === '1', ...x } })));
  const now = await experiment('lots on held streets, one corner moved', runs, ({ site, corner, by }, _, given) => {
    const own = docs.get(site)!, doc = by ? nudged(own, corner, by) : own; given(doc.boundary);
    const a = laidOn(doc); if (!by) as.set(site, a);
    const r = steadiness(a, as.get(site)!, by ? own.boundary[corner]! : null);
    process.stdout.write(`${site.padEnd(11)} ${by ? `${corner} by ${by}` : 'as it is'} | ${r.lots} lots, same ${r.sameHome} | blocks same ${r.sameBlocks}/${r.blocks} | carried ${Math.round(r.carried)} | beside ${r.sameBeside}/${r.beside} | idle ${Math.round(r.idle)} undecided ${Math.round(r.undecided)} | short ${r.short} no house ${r.noHouse} | mix ${r.mixGap.toFixed(1)} | street ${(100 * r.sameStreets).toFixed(4)}% | ${Object.entries(r.types).map(([k, v]) => `${k} ${v}`).join(', ')}\n`);
    return r;
  });
  writeFileSync(file, JSON.stringify(now)); complete(now, runs.map((r) => r.id)); expect(now.missing).toEqual([]);
});
