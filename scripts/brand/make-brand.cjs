// Builds the Plot logo SVGs (mark, wordmark, favicon, themable copies) into public/ and src/app/.
// The wordmark letterforms are outlined from Space Grotesk Bold (SIL Open Font License 1.1) with opentype.js (MIT). Credited in NOTICE.
// Run: npm run brand (then npm run brand:png for the PNG icons and social card).
const fs = require('fs');
const opentype = require('opentype.js');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const OUT = process.argv[2] || path.join(ROOT, 'public/brand');
fs.mkdirSync(OUT, { recursive: true });
const font = opentype.parse(fs.readFileSync(path.join(ROOT, 'node_modules') + '/@fontsource/space-grotesk/files/space-grotesk-latin-700-normal.woff').buffer.slice(0));
const INK = '#141414', RED = '#e0301e', INK_D = '#f2f2f2', RED_D = '#ff4a33';
// Mark geometry (120 box), centred: the five-sided site, active vertex first.
const PTS = [[18,92],[30,22],[98,14],[104,80],[56,104]].map(([x,y]) => [x + 0, y + 1]);
const f = (n) => +n.toFixed(2);
function markBody({ ink, red, paper, sw = 7, nr = 8, nsw = 4.5, rr = 10, s = 1, dx = 0, dy = 0, cls = false }) {
  const P = PTS.map(([x,y]) => [f(dx + x*s), f(dy + y*s)]);
  const d = 'M' + P.map(p => p.join(' ')).join(' L') + ' Z';
  const nodes = P.map(([x,y], i) => i === 0
    ? `<circle cx="${x}" cy="${y}" r="${f(rr*s)}" fill="${red}"/>`
    : `<circle${cls ? ' class="n"' : ''} cx="${x}" cy="${y}" r="${f(nr*s)}" fill="${paper}" stroke="${ink}" stroke-width="${f(nsw*s)}"/>`).join('');
  return `<path${cls ? ' class="i"' : ''} d="${d}" fill="none" stroke="${ink}" stroke-width="${f(sw*s)}" stroke-linejoin="round"/>${nodes}`;
}
const svg = (vb, body, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vb}">${extra}${body}</svg>\n`;
const T = (title) => `<title>${title}</title>`;
// Mark files
fs.writeFileSync(`${OUT}/plot-mark.svg`, svg('0 0 120 120', markBody({ ink: INK, red: RED, paper: '#fff' }), T('Plot')));
fs.writeFileSync(`${OUT}/plot-mark-dark.svg`, svg('0 0 120 120', markBody({ ink: INK_D, red: RED_D, paper: '#000' }), T('Plot')));
// Favicon: heavier line and handles for 16 to 32 px, follows the system theme.
const favBody = markBody({ ink: INK, red: RED, paper: '#fff', sw: 11, nr: 10, nsw: 7, rr: 14, cls: true });
fs.writeFileSync(`${OUT}/favicon.svg`, svg('-4 -4 128 128', favBody, `${T('Plot')}<style>@media (prefers-color-scheme: dark){.i{stroke:${INK_D}}.n{fill:#000;stroke:${INK_D}}}</style>`));
// Wordmark: "pl" + node o + "t", letterforms outlined from Space Grotesk Bold (SIL OFL 1.1).
function wordmark(ink, red, paper) {
  const size = 200;
  const scale = size / font.unitsPerEm;
  const xh = font.tables.os2.sxHeight * scale;
  const pl = font.getPath('pl', 0, 0, size, { kerning: true });
  const plAdv = font.getAdvanceWidth('pl', size, { kerning: true });
  const oG = font.charToGlyph('o'); const oAdv = oG.advanceWidth * scale; const ob = oG.getBoundingBox();
  const lb = font.charToGlyph('l').getBoundingBox(); const stem = (lb.x2 - lb.x1) * scale;
  // The site polygon fills the o's box; its vertices overshoot like an o's curves.
  const oW = (ob.x2 - ob.x1) * scale, oX = plAdv + ob.x1 * scale;
  const s = (xh * 0.96) / 90; // polygon height is about 90 units of the 120 box
  const polyW = 86 * s;
  const dx = oX + (oW - polyW) / 2 - 18 * s + stem * 0.08, dy = -xh - 15 * s + xh * 0.01;
  const o = markBody({ ink, red, paper, sw: stem / s * 0.62, nr: 8.5, nsw: 5.2, rr: 11, s, dx, dy });
  const t = font.getPath('t', plAdv + oAdv, 0, size, { kerning: true });
  const all = [pl, t].map(p => p.getBoundingBox());
  const x1 = Math.min(all[0].x1, dx + 8*s), x2 = Math.max(all[1].x2, dx + 114*s);
  const y1 = Math.min(all[0].y1, all[1].y1, dy + 4*s), y2 = Math.max(all[0].y2, all[1].y2);
  const pad = 2;
  const vb = `${f(x1 - pad)} ${f(y1 - pad)} ${f(x2 - x1 + 2*pad)} ${f(y2 - y1 + 2*pad)}`;
  const body = `<g fill="${ink}"><path d="${pl.toPathData(2)}"/><path d="${t.toPathData(2)}"/></g>${o}`;
  return svg(vb, body, T('Plot'));
}
fs.writeFileSync(`${OUT}/plot-wordmark.svg`, wordmark(INK, RED, '#fff'));
fs.writeFileSync(`${OUT}/plot-wordmark-dark.svg`, wordmark(INK_D, RED_D, '#000'));
// Themable copies for inline use in the app: colours come from the page's CSS.
fs.writeFileSync(`${OUT}/plot-wordmark-theme.svg`, wordmark('currentColor', 'var(--red)', 'var(--bg)').replace(/<title>Plot<\/title>/, ''));
fs.writeFileSync(`${OUT}/plot-mark-theme.svg`, svg('0 0 120 120', markBody({ ink: 'currentColor', red: 'var(--red)', paper: 'var(--bg)' })));
console.log('ok', fs.readdirSync(OUT).join(' '));
// Place the favicon at the site root and the themable copies beside the app code.
if (!process.argv[2]) {
  fs.renameSync(path.join(OUT, 'favicon.svg'), path.join(ROOT, 'public/favicon.svg'));
  for (const n of ['plot-wordmark-theme.svg', 'plot-mark-theme.svg']) fs.renameSync(path.join(OUT, n), path.join(ROOT, 'src/app', n));
}
