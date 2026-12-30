/**
 * Eleven invented sites, each drawn in ten equal forms, and in two that are nearly equal (SPEC 26.15): what the plan is in each,
 * put back and set beside the plan as drawn. Evidence, not a test of what is right.
 *   FORMS_FILE=a.json npm run forms          all of them, about 25 minutes on one processor
 *   SITES=six,ell FORMS=q1,mirror            only these. The form as drawn is always made
 */
import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { complete, experiment } from '../test/experiments.ts';
import { FORMS, NEARLY } from '../test/forms.ts';
import { areaOf, FORM_SITES, laidIn, outcome, type Laid, type Outcome } from '../test/formSites.ts';

const list = (s: string | undefined, all: readonly string[]) => { const w = s?.split(',').map((x) => x.trim()).filter(Boolean); const no = w?.filter((x) => !all.includes(x)) ?? []; if (no.length) throw new Error(`There is no ${no.join(', ')}. There are: ${all.join(', ')}`); return w?.length ? w : [...all]; };

it('measures the same land in every form', async () => {
  const file = process.env.FORMS_FILE; if (!file) throw new Error('Set FORMS_FILE to the file to write');
  const every = [...FORMS, ...NEARLY], sites = list(process.env.SITES, Object.keys(FORM_SITES)), forms = list(process.env.FORMS, every.map((f) => f.id)).filter((f) => f !== 'drawn');
  const runs = sites.flatMap((s) => ['drawn', ...forms].map((f) => ({ id: `${s} ${f}`, settings: { site: s, form: f } }))), as = new Map<string, Laid>();
  const now = await experiment('the same land in every form', runs, ({ site, form }, _, given): Outcome => {
    const f = every.find((x) => x.id === form)!, a = laidIn(site, f); given(a.doc.boundary); if (form === 'drawn') as.set(site, a);
    const base = as.get(site); if (!base) throw new Error('The plan as drawn was not made'); return outcome(a, f, base);
  });
  writeFileSync(file, JSON.stringify(now)); complete(now, runs.map((r) => r.id));
  const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');
  for (const s of sites) {
    const first = now.runs.find((r) => r.id === `${s} drawn`)!.result!, rows = now.runs.filter((r) => r.settings.site === s);
    process.stdout.write(`${s}, ${(areaOf(FORM_SITES[s]!) / 10000).toFixed(1)} ha\n`);
    for (const r of rows) { const o = r.result!, d = Object.entries(o.figures).filter(([k, v]) => Math.abs(v - (first.figures[k] ?? 0)) > 1e-4 * Math.max(1, Math.abs(v))).map(([k]) => k); process.stdout.write(`  ${r.settings.form.padEnd(7)} ${o.streets} streets (${(100 * o.sameStreets).toFixed(1)}% the same land), ${o.lots} lots (${o.sameLots} the same), ${n0(o.undecided)} m2 undecided, ${n0(o.idle)} m2 idle in lots, ${o.short} short of a rule, ${o.noHouse} with no house, mix ${o.mixGap.toFixed(1)} points off, ${o.faults} land faults, rounding ${(1e6 * o.rounding).toFixed(1)} millionths of a metre wide, ${((r.ms ?? 0) / 1000).toFixed(0)} s${d.length ? `. DIFFERENT: ${d.join(', ')}` : ''}\n`); }
  }
  expect(now.missing).toEqual([]);
});
