/**
 * Multi-sheet site plan set, modelled on the sheet furniture of the Ottawa
 * example subdivision drawing set (research: a cover with a list of drawings,
 * a fixed right-hand title column, a status line, a revision table with the
 * newest row on top, a bench mark note, vertical file number labels in the
 * right margin). The Ottawa example is an engineering set, not a draft plan:
 * nothing here models a draft plan on it.
 *
 * Sheets: 1 cover, 2 site plan, 3 notes and statistics. All seal, review stamp,
 * signature and undertaking areas are empty placeholders.
 *
 * Overridable defaults: status line "NOT FOR CONSTRUCTION", six empty revision
 * rows, the title column order (stamp, revisions, bench mark, seal, status,
 * title grid), 155 mm title column [ASSUMPTION from rendered pages].
 */
import type { Pt } from '../geometry/index.ts';
import type { Drawing } from './drawing.ts';
import { Paper, boxedBlock, drawKeyPlan, labelValueBlock, paragraphs, th } from './sheetKit.ts';
import { Sheet, addTable } from './sheet.ts';
import { STYLE_SITE, styledLayers, withStyle } from './styles.ts';
import { buildSitePlanSheet, marginFileLabels, siteStatistics, SITE_PLAN_DEFAULTS, type SitePlanSheetInfo, type SitePlanSheetInput } from './sitePlanSheet.ts';
import { hamiltonNotePack, statsTable, undertakingBlock } from './sitePlanNotes.ts';

export const SET_DEFAULTS = { status: 'NOT FOR CONSTRUCTION', revisionRows: 6, titleColumnMm: 155 } as const;

export interface SitePlanSetOptions {
  status?: string;
  /** Newest first. */
  revisions?: { no: number; date: string; by: string; description: string }[];
  benchMark?: string;
}

export interface SitePlanSet {
  sheets: { name: string; drawing: Drawing }[];
  list: { no: number; title: string; rev: string; date: string }[];
  sitePlan: SitePlanSheetInfo;
}

export function buildSitePlanSet(input: SitePlanSheetInput, o: SitePlanSetOptions = {}): SitePlanSet {
  const status = o.status ?? SET_DEFAULTS.status;
  const style = input.style ?? withStyle(STYLE_SITE);
  const layers = styledLayers(style, input.layerMap);
  const pack = input.notePack === 'hamilton';
  const plan = buildSitePlanSheet({ ...input, notePack: undefined, marginLabels: true });
  const { w: W, h: H } = plan.info.sheetMm;
  const margin = style.marginMm;
  const list: SitePlanSet['list'] = [
    { no: 1, title: 'COVER AND LIST OF DRAWINGS', rev: '', date: input.title?.date ?? 'YYYY-MM-DD' },
    { no: 2, title: 'SITE PLAN', rev: '', date: input.title?.date ?? 'YYYY-MM-DD' },
    { no: 3, title: 'NOTES AND STATISTICS', rev: '', date: input.title?.date ?? 'YYYY-MM-DD' },
  ];

  // Cover and notes sheets are drawn in paper millimetres (scale 1:1000, so one millimetre is one model metre).
  const mk = () => { const s = new Sheet(1000, layers); return { s, P: new Paper(s, { x: 0, y: 0 }) }; };
  const finish = (s: Sheet, P: Paper) => {
    s.rect('frame', P.x(margin), P.y(margin), W - 2 * margin, H - 2 * margin);
    marginFileLabels(s, P, W, margin, style);
    s.drawing.extents = { min: P.pt(0, 0), max: P.pt(W, H) };
    s.drawing.page = { w: W, h: H, margin };
    return s.drawing;
  };
  const colW = SET_DEFAULTS.titleColumnMm;

  // Fixed right-hand title column, in the Ottawa order.
  const titleColumn = (s: Sheet, P: Paper, drawingTitle: string, sheetNo: number) => {
    const x = P.x(W - margin - colW);
    let y = P.y(H - margin) - 4;
    const g = 4;
    y -= boxedBlock(s, style, { x, y }, colW, 'REVIEW STAMP (EMPTY PLACEHOLDER)', ['REVIEWED BY: [PLACEHOLDER]', 'SIGNED: ______   DATE: ______   PLAN NUMBER: ______'], { layer: 'titleBlock' }) + g;
    y -= boxedBlock(s, style, { x, y }, colW, 'BENCH MARK', [o.benchMark ?? '[BENCH MARK No., ELEVATION AND DESCRIPTION: USER INPUT]', 'ELEVATIONS ARE RELATED TO THE GEODETIC DATUM [USER TO CONFIRM].'], { layer: 'notes' }) + g;
    const rev = o.revisions ?? [];
    const rows: string[][] = [];
    for (let i = 0; i < SET_DEFAULTS.revisionRows; i++) { const r = rev[i]; rows.push(r ? [String(r.no), r.date, r.by, r.description] : ['', '', '', '']); }
    rows.push(['No.', 'DATE', 'BY', 'DESCRIPTION']); // header at the bottom, newest revision on top
    y -= addTable(s, { x, y }, [{ width: 14 }, { width: 28 }, { width: 14 }, { width: colW - 56 }], rows, { textMm: 2, title: 'REVISIONS' }) + g;
    y -= boxedBlock(s, style, { x, y }, colW, 'PROFESSIONAL SEAL (EMPTY PLACEHOLDER)', ['[SEAL]   [SIGNATURE / DATE]', '', ''], { layer: 'titleBlock' }) + g;
    s.text('titleBlock', { x, y: y - th(s, style, 'title') }, status, th(s, style, 'title'));
    y -= th(s, style, 'title') * 2.2;
    y -= labelValueBlock(s, style, { x, y }, colW, [['DRAWING', drawingTitle]], { emphasiseRow: 0 }) + g;
    const t = input.title ?? {};
    y -= addTable(s, { x, y }, [{ width: colW / 4 }, { width: colW / 4 }, { width: colW / 4 }, { width: colW / 4 }], [
      ['DRAWN BY', t.drawnBy ?? 'PLACEHOLDER', 'DRAWING NO.', `${sheetNo}`],
      ['DESIGNED BY', '[PLACEHOLDER]', 'SHEET NO.', `${sheetNo} OF ${list.length}`],
      ['SCALE', sheetNo === 2 ? `1:${plan.info.scale}` : 'N.T.S.', 'DATE', t.date ?? 'YYYY-MM-DD'],
    ], { textMm: 2 });
  };

  // Sheet 1: cover.
  const c = mk();
  const ct = th(c.s, style, 'title');
  c.s.text('titleBlock', { x: c.P.x(margin + 8), y: c.P.y(H - margin - 14) }, (input.title?.project ?? 'PROJECT TITLE').toUpperCase(), ct * 1.8);
  c.s.text('titleBlock', { x: c.P.x(margin + 8), y: c.P.y(H - margin - 26) }, 'SITE PLAN SET', ct);
  addTable(c.s, c.P.pt(margin + 8, H - margin - 40), [{ width: 14 }, { width: 100 }, { width: 18 }, { width: 28 }], [['No.', 'TITLE', 'REV. No.', 'DATE'], ...list.map((l) => [String(l.no), l.title, l.rev, l.date])], { headerRows: 1, title: 'LIST OF DRAWINGS', textMm: 2.4 });
  const kp = drawKeyPlan(c.s, style, c.P.pt(margin + 8, H - margin - 120), 160, input.boundary, { scale: SITE_PLAN_DEFAULTS.keyPlanScale, ...(input.keyPlan ?? {}), streets: input.keyPlan?.streets ?? input.streets });
  void kp;
  titleColumn(c.s, c.P, 'COVER AND LIST OF DRAWINGS', 1);
  const cover = finish(c.s, c.P);

  // Sheet 3: notes and statistics.
  const n = mk();
  const stats = siteStatistics(input, plan.info.setbacks.length ? {} : {});
  const st = statsTable(input.statsPreset ?? 'default', input, plan.info.statistics.length ? plan.info.statistics : stats, 200);
  let y = n.P.y(H - margin) - 14;
  const x0 = n.P.x(margin + 8);
  n.s.text('titleBlock', { x: x0, y }, 'NOTES AND STATISTICS', th(n.s, style, 'title'));
  y -= 10;
  y -= addTable(n.s, { x: x0, y }, st.columns, st.rows, { headerRows: 1, title: 'SITE STATISTICS', textMm: 2, wrap: true }) + 6;
  y -= boxedBlock(n.s, style, { x: x0, y }, 200, 'GENERAL NOTES', [
    'ALL DIMENSIONS ARE IN METRES UNLESS NOTED. BEARINGS AND DISTANCES ARE COMPUTED FROM THE DRAWING GEOMETRY, NOT SURVEYED.',
    'REQUIRED VALUES COME FROM THE CITED RULESET CLAUSES OR ARE USER INPUT. THIS SET DOES NOT STATE COMPLIANCE.',
    'Values marked "user input" are not verified against the Zoning By-law.',
  ], { layer: 'notes' }) + 6;
  if (pack) {
    y -= boxedBlock(n.s, style, { x: x0, y }, 200, 'SITE PLAN NOTES (HAMILTON NOTE PACK, PARAPHRASED [VERIFY])', hamiltonNotePack(input.visibilityTriangle), { layer: 'notes' }) + 6;
    y -= undertakingBlock(n.s, style, { x: x0, y }, 200) + 6;
  }
  paragraphs(n.s, 'titleBlock', { x: x0, y }, 200, [SITE_PLAN_DEFAULTS.disclaimer], th(n.s, style, 'note'));
  titleColumn(n.s, n.P, 'NOTES AND STATISTICS', 3);
  const notes = finish(n.s, n.P);

  return {
    sheets: [{ name: 'Cover', drawing: cover }, { name: 'Site Plan', drawing: plan.drawing }, { name: 'Notes and Statistics', drawing: notes }],
    list, sitePlan: plan.info,
  };
}
export type { Pt };
