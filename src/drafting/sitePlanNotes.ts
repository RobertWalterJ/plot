import type { Pt } from '../geometry/index.ts';
import { boxedBlock } from './sheetKit.ts';
import type { Sheet } from './sheet.ts';
import type { SheetStyle } from './styles.ts';
import type { SitePlanSheetInput, StatRow } from './sitePlanSheet.ts';
import { coordArea } from './drawing.ts';
import { loadRuleset, resolve, type LoadedRuleset } from '../rules/index.ts';
import hamiltonRules from '../../rulesets/hamilton-site-plan/submission-notes.json' with { type: 'json' };

/**
 * Jurisdiction note packs and statistics presets for the site plan sheet.
 * The Hamilton pack follows the ten "Notes on Site Plan" in the City of
 * Hamilton site plan submission requirements (paraphrased except for the
 * numbers) [VERIFY against the current document]. Its numeric values are
 * municipal boilerplate quoted from that document, not ruleset values; a
 * ruleset home for them is an open question. Nothing here fills a signature,
 * seal or date.
 */

export const WIDENING_NOTATION = 'LANDS TO BE DEDICATED TO THE CITY OF HAMILTON FOR RIGHT-OF-WAY WIDENING PURPOSES';

let hamilton: LoadedRuleset | undefined;
const hamiltonValue = (id: string): number => resolve(hamilton ??= loadRuleset(hamiltonRules), id).value;
/** Text of a ruleset number, with a fixed number of places when given. */
const num = (v: number, places?: number) => (places === undefined ? String(v) : v.toFixed(places));

export function hamiltonNotePack(vt: { a?: number; b?: number } = {}): string[] {
  const driveway = num(hamiltonValue('siteplan.hamilton.driveway.dimension'));
  const gradeLen = num(hamiltonValue('siteplan.hamilton.driveway.grade.firstLength'));
  const grade1 = num(hamiltonValue('siteplan.hamilton.driveway.grade.first'));
  const grade2 = num(hamiltonValue('siteplan.hamilton.driveway.grade.thereafter'));
  const vtHeight = num(hamiltonValue('siteplan.hamilton.visibility.height'), 2);
  const blank = (v: number | undefined) => (v === undefined ? '____' : String(v));
  return [
    '1. ALL MUNICIPAL SERVICES WORK TO BE TO THE SATISFACTION OF THE DIRECTOR OF PLANNING AND CHIEF PLANNER.',
    "2. FIRE ROUTE SIGNS AND 3-WAY FIRE HYDRANTS TO THE SATISFACTION OF THE FIRE DEPARTMENT, AT THE OWNER'S EXPENSE.",
    `3. MAIN DRIVEWAY DIMENSIONS AT THE PROPERTY LINE ARE PLUS OR MINUS ${driveway} m UNLESS OTHERWISE STATED.`,
    `4. DRIVEWAY GRADES WITHIN ${grade1}% MAXIMUM FOR THE FIRST ${gradeLen} m FROM THE PROPERTY LINE AND WITHIN ${grade2}% MAXIMUM THEREAFTER.`,
    '5. THIS PLAN DOES NOT EXEMPT THE CONTRACTOR FROM PERMITS: BUILDING, SEWER AND WATER, ROAD CUT, RELOCATION OF SERVICES, APPROACH, ENCROACHMENT, COMMITTEE OF ADJUSTMENT AND SIGN.',
    '6. ABANDONED ACCESSES ARE TO BE REMOVED AND THE CURB AND BOULEVARD RESTORED WITH SOD.',
    `7. ${blank(vt.a)} METRE BY ${blank(vt.b)} METRE VISIBILITY TRIANGLES IN WHICH THE MAXIMUM HEIGHT OF ANY OBJECTS OR MATURE VEGETATION IS NOT TO EXCEED A HEIGHT OF ${vtHeight} METRES ABOVE THE CORRESPONDING PERPENDICULAR CENTRELINE ELEVATION OF THE ADJACENT STREET.`,
    '8. SIGNAGE IS NOT PART OF THE SITE PLAN PROCESS AND MUST COMPLY WITH THE CITY SIGN BY-LAW.',
    '9. LIGHTING IS TO BE DIRECTED ON SITE, WITH NO SPILL TO NEIGHBOURS OR THE STREET.',
    '10. CALL BEFORE YOU DIG: LOCATE UTILITIES BEFORE EXCAVATION.',
    WIDENING_NOTATION + '.',
  ];
}

/** An empty undertaking form: no signature, corporate seal or date is filled in. */
export function undertakingBlock(s: Sheet, style: SheetStyle, at: Pt, widthMm: number): number {
  return boxedBlock(s, style, at, widthMm, 'UNDERTAKING (SCHEDULE 4): EMPTY PLACEHOLDER FORM', [
    '[UNDERTAKING PLACEHOLDER: wording to be supplied by the approval authority]',
    'Owner: ____________________   Signature: ______________   Date: __________',
    'Corporate seal, if a corporation: [LEFT EMPTY]',
  ], { layer: 'notes' });
}

export interface StatsTable { columns: { width: number; align?: 'left' | 'right' | 'center' }[]; rows: string[][] }

const UI = '[USER INPUT]';

/** Statistics layouts by jurisdiction preset. Values come from the base rows; unknown ones are marked as user input. */
export function statsTable(preset: NonNullable<SitePlanSheetInput['statsPreset']>, input: SitePlanSheetInput, base: StatRow[], widthMm: number): StatsTable {
  const find = (re: RegExp) => base.find((r) => re.test(r.item));
  const prov = (re: RegExp) => find(re)?.provided ?? UI;
  const req = (re: RegExp) => find(re)?.required ?? UI;
  const siteArea = coordArea(input.boundary);
  const soft = (input.parking?.metrics.landscapeArea ?? 0) + (input.landscape ?? []).reduce((a, p) => a + coordArea(p), 0);
  const m = input.massing;
  if (preset === 'hamilton') {
    return {
      columns: [{ width: widthMm * 0.5 }, { width: widthMm * 0.25, align: 'right' }, { width: widthMm * 0.25, align: 'right' }],
      rows: [
        ['SITE STATISTICS', 'PERMITTED / REQUIRED', 'PROPOSED'],
        ['Net Lot Area (m2)', '', siteArea.toFixed(2)],
        ['Building Coverage (max.)', req(/coverage/i), m ? `${m.coverage.toFixed(2)} %` : UI],
        ['Gross Floor Area (max.)', UI, m ? m.gfa.toFixed(2) : UI],
        ['Building Height (max.)', req(/height/i), m ? m.height.toFixed(2) : UI],
        ['Number of Storeys', UI, m ? String(m.storeys) : UI],
        ['Number of Residential Units (max.)', UI, m ? String(m.units) : UI],
        ['Number of Parking Spaces', UI, input.parking ? String(input.parking.metrics.stalls) : UI],
        ['Number of Loading Spaces', UI, UI],
        ['Landscaped Area (min.)', UI, soft > 0 ? `${soft.toFixed(2)} m2` : UI],
      ],
    };
  }
  if (preset === 'brampton') {
    const demolished = (input.buildings ?? []).filter((b) => b.status === 'demolish').reduce((a, b) => a + coordArea(b.footprint), 0);
    return {
      columns: [{ width: widthMm * 0.6 }, { width: widthMm * 0.4, align: 'right' }],
      rows: [
        ['SITE STATISTICS', 'VALUE'],
        ['Lot area (m2)', siteArea.toFixed(2)],
        ['Lot coverage (%)', m ? m.coverage.toFixed(2) : UI],
        ['Building height (m)', m ? m.height.toFixed(2) : UI],
        ['Gross building floor area, existing (m2)', UI],
        ['Gross building floor area, proposed (m2)', m ? m.gfa.toFixed(2) : UI],
        ['Floor area to be demolished (m2)', demolished > 0 ? `${demolished.toFixed(2)} (FOOTPRINT; FLOOR AREA IS USER INPUT)` : UI],
        ['Landscape area ratio', soft > 0 ? (soft / siteArea).toFixed(3) : UI],
        ['Density (units per ha)', m ? (m.units / (siteArea / 10000)).toFixed(1) : UI],
        ['Proportion of uses', UI],
      ],
    };
  }
  return {
    columns: [{ width: widthMm * 0.235 }, { width: widthMm * 0.224 }, { width: widthMm * 0.13, align: 'right' }, { width: widthMm * 0.13, align: 'right' }, { width: widthMm * 0.07 }, { width: widthMm * 0.211 }],
    rows: [
      ['ITEM', 'CLAUSE', 'REQUIRED', 'PROVIDED', 'UNIT', 'NOTE'],
      ...base.map((r) => [r.item, r.clause, r.required ?? '', r.provided ?? '', r.unit ?? '', r.note ?? '']),
    ],
  };
}
