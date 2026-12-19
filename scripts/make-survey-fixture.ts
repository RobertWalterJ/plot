/**
 * Regenerates the synthetic survey and title constraint fixtures in /fixtures:
 *   survey-constraints-synthetic.dxf   a made-up plan of survey of a 120 m by 80 m lot with the constraints
 *                                      the review looks for: an easement with an instrument number, a 0.3 m
 *                                      reserve, a road widening part, a fence off the line, a top of bank
 *                                      line, an existing right-of-way and an unlabelled hydro corridor,
 *                                      plus topographic noise (contours, spot heights, a tree label)
 *   survey-constraints-synthetic.pdf   a vector PDF carrying the same labels as text (no linework)
 *   survey-scanned-synthetic.pdf       a PDF that is one image and no text, standing for a scan
 *   survey-title-synthetic.dxf         a made-up 100 m by 60 m lot whose labels exercise the title and pattern
 *                                      fixes of SPEC 21.14: a schedule note tying parts to instruments, a PIN,
 *                                      a tract name and a reserve fund that are not reserves, a daylight
 *                                      triangle, a proposed widening, a widening already conveyed, a fence
 *                                      offset as "0.07E", a wetland limit, an easement in gross, a part on an
 *                                      adjoining plan, provenance tags and a "not shown" note
 * Everything is invented: coordinates, instrument numbers (TEST-0001, AB000001 to AB000003), plan numbers
 * (66R-00001, 99R-00001 to 99R-00003), PIN 00000-0001, text.
 * It describes no real place, parcel, person or firm. Run with: npx tsx scripts/make-survey-fixture.ts
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Made-up easting and northing of the lot's south-west corner (UTM zone 17 style). */
const O = { x: 630400, y: 4834200 };

const g = (code: number, value: string | number) => `${code}\n${value}`;

export function surveyDxfText(): string {
  const ents: string[] = [];
  const lw = (layer: string, pts: [number, number][], closed: boolean) =>
    ents.push(['0\nLWPOLYLINE', g(8, layer), g(90, pts.length), g(70, closed ? 1 : 0), ...pts.map(([x, y]) => `${g(10, O.x + x)}\n${g(20, O.y + y)}`)].join('\n'));
  const text = (layer: string, x: number, y: number, s: string) => ents.push(['0\nTEXT', g(8, layer), g(10, O.x + x), g(20, O.y + y), g(30, 0), g(40, 1), g(1, s)].join('\n'));
  const mtext = (layer: string, x: number, y: number, s: string) => ents.push(['0\nMTEXT', g(8, layer), g(10, O.x + x), g(20, O.y + y), g(30, 0), g(40, 1), g(71, 1), g(1, s)].join('\n'));
  const strip = (layer: string, x0: number, y0: number, x1: number, y1: number) => lw(layer, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);

  lw('PROP-BOUNDARY', [[0, 0], [120, 0], [120, 80], [0, 80]], true);
  // Existing right-of-way, south of the lot.
  strip('ROAD-ROW', -10, -20, 130, 0);
  text('SURV-TEXT', 60, -10, 'R.O.W.');
  // Road widening part along the south edge, inside the lot.
  strip('ROAD-WIDENING', 0, 0, 120, 3);
  mtext('SURV-TEXT', 20, 6, 'ROAD WIDENING\\PPART 1 ON PLAN 66R-00001');
  // Easement strip north to south with its instrument number.
  strip('EASEMENT', 40, 3, 46, 80);
  mtext('SURV-TEXT', 41, 40, 'EASEMENT\\PINST. NO. TEST-0001');
  text('SURV-TEXT', 48, 30, 'PART 2 ON PLAN 66R-00001');
  // A 0.3 m reserve along the east edge.
  strip('RESERVE-03M', 119.7, 3, 120, 80);
  text('SURV-TEXT', 108, 60, '0.3 m RESERVE');
  // A fence 0.4 m north of the north line.
  lw('FENCE', [[10, 80.4], [60, 80.4]], false);
  text('SURV-TEXT', 20, 83, 'FENCE 0.4 m N OF LINE');
  // Top of bank across the north-east corner.
  lw('TOP-OF-BANK', [[70, 80], [85, 55], [110, 45], [120, 40]], false);
  text('SURV-TEXT', 88, 58, 'TOP OF BANK');
  // A corridor with no label and no easement under it.
  strip('HYDRO-CORRIDOR', 60, 20, 114, 28);
  // Topographic noise that must not become constraints.
  lw('CONTOUR-MINOR', [[0, 10], [40, 14], [90, 12], [120, 16]], false);
  lw('CONTOUR-MINOR', [[0, 50], [40, 54], [90, 52], [120, 56]], false);
  text('SPOT-TEXT', 15, 30, '131.45');
  text('TREE', 95, 70, 'MAPLE 40');
  text('TITLE', 5, 100, 'SYNTHETIC FIXTURE. NOT A REAL SURVEY.');

  return ['0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$INSUNITS\n70\n6\n0\nENDSEC', '0\nSECTION\n2\nENTITIES', ...ents, '0\nENDSEC\n0\nEOF'].join('\n') + '\n';
}

/** The title and pattern fixture (SPEC 21.14 and the later additions). Local metres, invented throughout. */
export function titleDxfText(): string {
  const ents: string[] = [];
  const lw = (layer: string, pts: [number, number][], closed: boolean) =>
    ents.push(['0\nLWPOLYLINE', g(8, layer), g(90, pts.length), g(70, closed ? 1 : 0), ...pts.map(([x, y]) => `${g(10, x)}\n${g(20, y)}`)].join('\n'));
  const text = (layer: string, x: number, y: number, s: string) => ents.push(['0\nTEXT', g(8, layer), g(10, x), g(20, y), g(30, 0), g(40, 1), g(1, s)].join('\n'));
  const strip = (layer: string, x0: number, y0: number, x1: number, y1: number) => lw(layer, [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], true);

  lw('PROP-BOUNDARY', [[0, 0], [100, 0], [100, 60], [0, 60]], true);
  // Title block: a tract name and a plan-shaped drawing number that must not be read.
  text('TITLE', 0, 90, 'PLAN OF SURVEY OF PART OF LOT 1, CONCESSION 1, ADJOINING INDIAN RESERVE NO. 00');
  text('TITLE', 0, 86, 'DWG NO. 99R-00345. SYNTHETIC FIXTURE. NOT A REAL SURVEY.');
  // Notes that mention reserves and easements without being constraints.
  text('SURV-NOTES', 0, -30, 'LANDS NORTH ARE A NATURE RESERVE');
  text('SURV-NOTES', 0, -34, 'RESERVE FUND CONTRIBUTION PAID');
  text('SURV-NOTES', 0, -38, 'EASEMENTS, IF ANY, ARE NOT SHOWN');
  text('SURV-NOTES', 0, -42, 'PIN 00000-0001 (LT)');
  text('SURV-NOTES', 0, -46, 'P1 DENOTES PLAN 99R-00001');
  text('SURV-NOTES', 0, -50, 'N 72 30 40 E 30.48 (P1) 30.50 (P1&MEAS)');
  // Parts tied to instruments by a schedule note placed far from them.
  strip('PARTS', 20, 0, 26, 60);
  text('PARTS', 22, 30, 'PART 2');
  strip('PARTS', 70, 40, 100, 46);
  text('PARTS', 85, 43, 'PART 4');
  text('SURV-NOTES', 0, -20, 'PARTS 2 & 4 ARE SUBJECT TO EASEMENTS PER INST. NOS. AB000001 & AB000002');
  // An easement in gross with its purpose.
  strip('EASEMENT', 50, 0, 56, 40);
  text('SURV-TEXT', 51, 20, 'HYDRO EASEMENT IN GROSS AS IN AB000003');
  // A daylight triangle at the south-west corner.
  lw('DAYLIGHT-TRIANGLE', [[0, 0], [5, 0], [0, 5]], true);
  text('SURV-TEXT', 1, 1.5, 'DAYLIGHT TRIANGLE');
  // A proposed widening along the north edge, in a box.
  strip('ROAD-WIDENING', 0, 58, 60, 60);
  text('SURV-TEXT', 10, 59, 'PROPOSED WIDENING');
  // Land already conveyed south of the lot: base information.
  strip('WIDENING-EXIST', 0, -3, 100, 0);
  text('SURV-TEXT', 40, -1.5, 'WIDENING BY DEPOSITED PLAN 99R-00003');
  // A fence just east of the east line, offset as a bare number and letter.
  lw('FENCE', [[100.07, 10], [100.07, 30]], false);
  text('SURV-TEXT', 101, 20, '0.07E');
  // A wetland limit.
  lw('WETLAND-LIMIT', [[60, 60], [80, 50], [100, 48]], false);
  text('SURV-TEXT', 80, 52, 'WETLAND LIMIT');
  // A part on an adjoining plan, outside the lot.
  text('SURV-TEXT', 110, 30, 'PART 7, PLAN 99R-00001');

  return ['0\nSECTION\n2\nHEADER\n9\n$ACADVER\n1\nAC1015\n9\n$INSUNITS\n70\n6\n0\nENDSEC', '0\nSECTION\n2\nENTITIES', ...ents, '0\nENDSEC\n0\nEOF'].join('\n') + '\n';
}

// ---- PDF ---------------------------------------------------------------------------------------------

/** Build a one-page PDF 1.4 from content stream operators and optional extra objects. Ascii only. */
function buildPdf(width: number, height: number, content: string, opts: { fonts?: boolean; image?: boolean } = {}): Uint8Array {
  const objs: string[] = [];
  const add = (body: string) => { objs.push(body); return objs.length; };
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  const res = [opts.fonts ? '/Font << /F1 5 0 R >>' : '', opts.image ? '/XObject << /Im1 6 0 R >>' : ''].filter(Boolean).join(' ');
  add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents 4 0 R /Resources << ${res} >> >>`);
  add(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  if (opts.fonts) add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  else add('<< >>');
  if (opts.image) add('<< /Type /XObject /Subtype /Image /Width 2 /Height 2 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length 4 >>\nstream\n\u0080\u00c0\u00c0\u0080\nendstream');
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((b, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${b}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0) & 255);
}

const esc = (s: string) => s.replace(/[\\()]/g, (c) => `\\${c}`);

/** Labels of the vector PDF: [x, y in PDF points from the lower left, text]. A4 portrait. */
export const PDF_LABELS: [number, number, string][] = [
  [60, 790, 'SYNTHETIC FIXTURE. NOT A REAL SURVEY.'],
  [60, 760, 'PLAN OF SURVEY OF A MADE-UP LOT'],
  [300, 640, 'EASEMENT INST. NO. TEST-0001'],
  [300, 625, 'PART 2 ON PLAN 66R-00001'],
  [300, 400, '0.3 m RESERVE'],
  [80, 300, 'ROAD WIDENING PART 1 ON PLAN 66R-00001'],
  [80, 520, 'FENCE 0.4 m N OF LINE'],
  [420, 560, 'TOP OF BANK'],
  [80, 180, 'OVERHEAD HYDRO LINE'],
  [450, 60, 'SCALE 1:500'],
];

export function surveyPdfBytes(): Uint8Array {
  const ops = ['0.5 w 60 60 475 700 re S', 'BT /F1 9 Tf'];
  let cx = 0, cy = 0;
  for (const [x, y, s] of PDF_LABELS) { ops.push(`${x - cx} ${y - cy} Td (${esc(s)}) Tj`); cx = x; cy = y; }
  ops.push('ET');
  return buildPdf(595, 842, ops.join('\n'), { fonts: true });
}

export function scannedPdfBytes(): Uint8Array {
  return buildPdf(595, 842, 'q 475 0 0 700 60 60 cm /Im1 Do Q', { image: true });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const here = new URL('../fixtures/', import.meta.url);
  writeFileSync(new URL('survey-constraints-synthetic.dxf', here), surveyDxfText());
  writeFileSync(new URL('survey-constraints-synthetic.pdf', here), surveyPdfBytes());
  writeFileSync(new URL('survey-scanned-synthetic.pdf', here), scannedPdfBytes());
  writeFileSync(new URL('survey-title-synthetic.dxf', here), titleDxfText());
  console.log('wrote survey-constraints-synthetic.dxf, survey-constraints-synthetic.pdf, survey-scanned-synthetic.pdf, survey-title-synthetic.dxf');
}
