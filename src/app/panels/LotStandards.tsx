import { useMemo } from 'react';
import { inZones } from '../../generators/lots/zones.ts';
import { resolve, resolveIfApplicable, type Citation, type LoadedRuleset, type Requirement, type RuleStatus } from '../../rules/index.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { frontageInputs } from '../frontage.ts';
import { loadCombined } from '../rulesets.ts';
import { useStore } from '../store.ts';
import { More } from './More.tsx';

/** What a rule's status means, in words. */
export const RULE_STATUS: Record<RuleStatus, string> = { verified: 'Checked against the source', transcribed: 'Not yet checked against the source', 'under-appeal': 'Under appeal', 'open-question': 'Not confirmed' };

/** Document and clause, linked to the document where its address is known. */
export function Source({ c }: { c: Citation }) {
  const text = `${c.document}, ${c.clause}`;
  return c.url ? <a href={c.url} target="_blank" rel="noreferrer" title={c.text}>{text}</a> : <span title={c.text}>{text}</span>;
}

const UNIT: Record<string, string> = { m: ' m', m2: ' m\u00b2', percent: '%' };
const ROWS: [string, string][] = [
  ['lot.frontage.min', ''], ['lot.frontage.min', 'end'], ['lot.frontage.min', 'corner'], ['lot.frontage.min', 'lane'], ['lot.area.min', ''], ['lot.setback.front.min', ''], ['lot.setback.garage.min', ''],
  ['lot.setback.side.min', ''], ['lot.setback.walkway.min', ''], ['lot.setback.sideStreet.min', ''], ['lot.setback.rear.min', ''], ['lot.setback.rear.min', 'lane'], ['lot.driveway.width.min', ''], ['lot.driveway.width.max', ''], ['lot.landscape.driveYard.min', ''], ['lot.coverage.max', ''], ['lot.landscape.min', ''], ['lot.height.max', ''],
];

/** The by-law's values for one home type and its zone, each with where it is written. */
export function lotStandards(rules: LoadedRuleset, t: Parameters<typeof frontageInputs>[0], settings: Record<string, string>): { label: string; r: Requirement; note?: string }[] {
  const ctx = frontageInputs(t), out: { label: string; r: Requirement; note?: string }[] = [];
  let fr = 0;
  try { fr = resolve(rules, 'lot.frontage.min', ctx, { settings }).value; } catch { return []; }
  for (const [id, at] of ROWS) {
    if (!rules.rules.has(id)) continue;
    try {
      const r = resolveIfApplicable(rules, id, { ...ctx, ...(at === 'lane' ? { lane: true } : at ? { position: at } : {}), frontageRequired: fr, neighbourAverage: 0, adjacentLotFrontsSideStreet: true, lotDepth: t.targetDepth ?? 0 }, { settings });
      if (!r || (at && r.value === out.find((x) => x.r.ruleId === id)?.r.value)) continue;
      const rule = rules.rules.get(id)!.rule, note = (r.caseIndex !== undefined && rule.cases?.[r.caseIndex]?.note) || rule.notes;
      out.push({ label: r.title + (at ? { end: ', end unit', corner: ', corner lot', lane: ', on a rear lane' }[at] ?? '' : ''), r, ...(note ? { note } : {}) });
    } catch { /* a rule that asks for something not known here is left out */ }
  }
  return out;
}

/** The lot rules in use for each home type of the mix, with document, page and status. */
export function LotStandards() {
  const doc = useStore((s) => s.doc), rev = useStore((s) => s.rulesetRev);
  const list = useMemo(() => {
    try {
      const rules = loadCombined(defaultPresetIds(doc));
      return inZones(rules, doc.lotMix.typologies).filter((t) => t.share > 0).map((t) => ({ t, rows: lotStandards(rules, t, doc.settings) }));
    } catch { return []; }
  }, [doc, rev]); // eslint-disable-line react-hooks/exhaustive-deps
  if (doc.mode !== 'subdivision' || !list.some((x) => x.rows.length)) return null;
  return (
    <More id="lot-standards" label="Lot standards in use">
      {list.map(({ t, rows }) => {
        const key = (r: Requirement) => `${r.citation.document}|${r.citation.clause}|${r.status}`, one = rows.length > 0 && rows.every((x) => key(x.r) === key(rows[0]!.r)) ? rows[0]!.r : null, noted = !one || rows.some((x) => x.note);
        return (
        <div key={t.id} data-testid={`standards-${t.id}`}>
          <h3>{t.label ?? t.id}, zone {t.zone}</h3>
          {one && <p className="small"><Source c={one.citation} />{one.status !== 'verified' && <span className="unconfirmed"> {RULE_STATUS[one.status]}</span>}</p>}
          <table className="req">
            <thead><tr><th>Standard</th><th>Value</th>{noted && <th>{one ? 'Note' : 'Source'}</th>}</tr></thead>
            <tbody>
              {rows.map(({ label, r, note }) => (
                <tr key={label}>
                  <td>{label}</td>
                  <td>{Math.round(r.value * 100) / 100}{UNIT[r.unit] ?? ''}</td>
                  {noted && <td className="small">{!one && <><Source c={r.citation} />{r.status !== 'verified' && <div className="unconfirmed">{RULE_STATUS[r.status]}</div>}</>}{note && <div className="muted">{note}</div>}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        );
      })}
    </More>
  );
}
