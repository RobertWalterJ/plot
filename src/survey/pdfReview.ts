/**
 * Review of a vector PDF survey (SPEC section 21.6). Takes the text a PDF
 * reader found, with positions, and runs the same label patterns as the DXF
 * review. There is no geometry in the result: each hit is a checklist item
 * with the text, the page and an approximate place, for the person to trace
 * on the plan or confirm. A PDF with no text (a scan) is reported as such;
 * there is no OCR. Pure: the PDF reader itself lives in src/app/pdfSurvey.ts.
 */
import { INSTRUMENT_PATTERN, MIN_LABEL_LENGTH, PART_PATTERN, PLAN_PATTERN, TEXT_RULES } from './patterns.ts';
import { cleanText, firstMatch, grab } from './text.ts';
import { KIND_LABEL, type PdfChecklistItem, type PdfPageText, type PdfReviewResult } from './types.ts';

interface Line { page: number; x: number; y: number; width: number; height: number; text: string }

/** Items whose baselines are within this many PDF points are one line of text. */
const SAME_LINE_PT = 2;
/** A line just below a label (within this many points) can carry its instrument, part or plan. */
const CONTEXT_BELOW_PT = 24;

export function linesOf(pages: readonly PdfPageText[]): Line[] {
  const out: Line[] = [];
  for (const p of pages) {
    const items = [...p.items].filter((i) => i.str.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
    let row: typeof items = [];
    const flush = () => {
      if (!row.length) return;
      row.sort((a, b) => a.x - b.x);
      const text = cleanText(row.map((r) => r.str).join(' '));
      if (text) out.push({ page: p.page, x: row[0]!.x, y: row[0]!.y, width: p.width, height: p.height, text });
      row = [];
    };
    for (const it of items) {
      if (row.length && Math.abs(row[0]!.y - it.y) > SAME_LINE_PT) flush();
      row.push(it);
    }
    flush();
  }
  return out;
}

export function describePlace(fx: number, fy: number): string {
  const v = fy < 1 / 3 ? 'upper' : fy < 2 / 3 ? 'middle' : 'lower';
  const h = fx < 1 / 3 ? 'left' : fx < 2 / 3 ? 'centre' : 'right';
  return `${v} ${h}`;
}

export function reviewPdfPages(pages: readonly PdfPageText[]): PdfReviewResult {
  const lines = linesOf(pages);
  const characters = pages.reduce((n, p) => n + p.items.reduce((m, i) => m + i.str.trim().length, 0), 0);
  if (characters === 0) {
    return {
      status: 'no-text', pages: pages.length, characters: 0, items: [],
      message: 'No text found in this PDF. It looks like a scan or an image, and Plot does not read images yet (no OCR). Trace the constraints on the plan by hand, or import the DXF.',
    };
  }
  const items: PdfChecklistItem[] = [];
  lines.forEach((ln, idx) => {
    if (ln.text.length < MIN_LABEL_LENGTH) return;
    const up = ln.text.toUpperCase();
    const rule = firstMatch(TEXT_RULES, up);
    if (!rule) return;
    const near = lines.filter((o, j) => j !== idx && o.page === ln.page && ln.y - o.y > 0 && ln.y - o.y <= CONTEXT_BELOW_PT && !firstMatch(TEXT_RULES, o.text.toUpperCase())).map((o) => o.text.toUpperCase());
    const joined = [up, ...near].join(' ');
    const instrument = grab(INSTRUMENT_PATTERN, joined);
    const part = PART_PATTERN.exec(joined);
    const plan = PLAN_PATTERN.exec(joined);
    const at = { x: ln.x / ln.width, y: 1 - ln.y / ln.height };
    items.push({
      id: `pdf-${items.length + 1}`, kind: rule.kind, ...(rule.subKind ? { subKind: rule.subKind } : {}), label: KIND_LABEL[rule.kind], text: ln.text, page: ln.page, at, where: describePlace(at.x, at.y),
      ...(instrument ? { instrument } : {}), ...(part ? { part: part[1]!.replace(/\s+/g, ' ') } : {}), ...(plan ? { plan: `${plan[1]}-${plan[2]}` } : {}), state: 'open',
    });
  });
  const message = items.length
    ? `${items.length} possible ${items.length === 1 ? 'constraint' : 'constraints'} found in the PDF text. A PDF has no geometry Plot can use, so trace each on the plan or confirm it.`
    : 'Text was found in this PDF, but none of it reads as an easement, right-of-way, reserve, widening, encroachment or limit line.';
  return { status: 'ok', pages: pages.length, characters, items, message };
}
