// Uses pdfjs-dist (PDF.js, Apache License 2.0, Mozilla Foundation). Credited in NOTICE.
/**
 * Reads the text of a vector PDF survey in the browser with pdf.js
 * (Apache 2.0) and hands it to the pure review in src/survey. pdf.js is
 * loaded on demand, so it costs nothing until a PDF is opened. No OCR: a
 * scan has no text and the review says so.
 */
import { reviewPdfPages } from '../survey/pdfReview.ts';
import type { PdfPageText, PdfReviewResult } from '../survey/types.ts';

/** The part of pdf.js this file uses. */
export interface PdfLib {
  getDocument(src: { data: Uint8Array; useSystemFonts?: boolean; isEvalSupported?: boolean }): { promise: Promise<PdfDocument>; destroy?: () => Promise<void> };
  GlobalWorkerOptions?: { workerSrc: string };
}
interface PdfDocument {
  numPages: number;
  getPage(n: number): Promise<{
    getViewport(o: { scale: number }): { width: number; height: number };
    getTextContent(): Promise<{ items: ({ str?: string; transform?: number[] })[] }>;
  }>;
  destroy?: () => Promise<void>;
}

/** Text runs with positions for every page. Positions are PDF points from the lower left of the page. */
export async function extractPdfPages(lib: PdfLib, bytes: Uint8Array): Promise<PdfPageText[]> {
  // pdf.js takes ownership of the buffer it is given, so give it a copy.
  const task = lib.getDocument({ data: bytes.slice(), useSystemFonts: true, isEvalSupported: false });
  const doc = await task.promise;
  const pages: PdfPageText[] = [];
  try {
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 1 });
      const content = await page.getTextContent();
      const items = content.items.flatMap((i) => (typeof i.str === 'string' && i.transform && i.transform.length >= 6 ? [{ str: i.str, x: i.transform[4]!, y: i.transform[5]! }] : []));
      pages.push({ page: n, width: vp.width, height: vp.height, items });
    }
  } finally {
    await doc.destroy?.();
  }
  return pages;
}

let cached: Promise<PdfLib> | undefined;

/** Load pdf.js and its worker the first time a PDF is opened. */
export function loadPdfjs(): Promise<PdfLib> {
  cached ??= Promise.all([import('pdfjs-dist/build/pdf.mjs'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([m, worker]) => {
    const lib = m as unknown as PdfLib;
    if (lib.GlobalWorkerOptions) lib.GlobalWorkerOptions.workerSrc = worker.default;
    return lib;
  });
  return cached;
}

/** Read a PDF survey and review its text. Throws a plain message when the file is not a readable PDF. */
export async function reviewPdfBytes(bytes: Uint8Array, lib?: PdfLib): Promise<PdfReviewResult> {
  let pages: PdfPageText[];
  try {
    pages = await extractPdfPages(lib ?? (await loadPdfjs()), bytes);
  } catch {
    throw new Error('This file could not be read as a PDF.');
  }
  return reviewPdfPages(pages);
}
