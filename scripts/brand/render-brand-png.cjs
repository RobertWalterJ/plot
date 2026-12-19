// Renders the PNG app icons and social card from public/brand/*.svg with Playwright. Run: npm run brand:png
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
const B = path.join(ROOT, 'public/brand') + '/';
const F = path.join(ROOT, 'node_modules/@fontsource');
const mark = fs.readFileSync(B + 'plot-mark.svg', 'utf8');
const word = fs.readFileSync(B + 'plot-wordmark.svg', 'utf8');
const page = (w, h, body, bg = '#fff') => `<html><head><style>@font-face{font-family:SM;src:url(file://${F}/space-mono/files/space-mono-latin-400-normal.woff2)}body{margin:0;width:${w}px;height:${h}px;background:${bg};display:flex;align-items:center;justify-content:center;font-family:SM;color:#141414}svg{display:block}</style></head><body>${body}</body></html>`;
const sized = (s, w) => s.replace('<svg ', `<svg width="${w}" `);
(async () => {
  const b = await chromium.launch();
  const shot = async (name, w, h, html) => { const p = await b.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 }); fs.writeFileSync(require('os').tmpdir() + '/plot-brand.html', html); await p.goto('file://' + require('os').tmpdir() + '/plot-brand.html'); await p.waitForTimeout(200); await p.screenshot({ path: B + name, omitBackground: false }); await p.close(); };
  await shot('../apple-touch-icon.png', 180, 180, page(180, 180, sized(mark, 132)));
  await shot('icon-192.png', 192, 192, page(192, 192, sized(mark, 116)));
  await shot('icon-512.png', 512, 512, page(512, 512, sized(mark, 310)));
  await shot('social-card.png', 1200, 630, page(1200, 630, `<div style="display:flex;flex-direction:column;align-items:flex-start;gap:34px;width:960px">${sized(word, 560)}<div style="font-size:30px;line-height:1.4">Preliminary site, subdivision and parking analysis<br>from the inputs you provide.</div><div style="font-size:18px;color:#6b6b6b">Conceptual only. For discussion purposes.</div></div>`, '#f4f3ef'));
  await b.close();
})();
