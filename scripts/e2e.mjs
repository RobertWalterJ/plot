// End-to-end check: starts `vite preview` on a free port, draws a site, loads the sample.
// Set E2E_EXPECT_STALLS=1 to also require stalls once the real generator is in.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const SHOT = process.env.E2E_SHOT ?? 'plot-editor.png';
const expectStalls = process.env.E2E_EXPECT_STALLS === '1';

const freePort = () => new Promise((resolve, reject) => {
  const s = createServer();
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
  s.on('error', reject);
});

const fail = (msg) => { console.error('FAIL: ' + msg); process.exitCode = 1; };
const check = (cond, msg) => { if (!cond) fail(msg); else console.log('ok: ' + msg); };

const port = await freePort();
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', 'preview', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
const stop = () => { server.kill('SIGTERM'); };
process.on('exit', stop);

let browser;
try {
  const url = `http://127.0.0.1:${port}/`;
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(url)).ok) break; } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 200));
    if (i === 99) throw new Error('preview server did not start (run npm run build first)');
  }

  browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.waitForSelector('[data-testid="canvas"] canvas');

  // Draw an irregular 5-node site, about 1 ha at the default 4 px/m.
  const box = await page.locator('[data-testid="canvas"]').boundingBox();
  const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
  const pts = [[-210, -185], [220, -205], [230, 65], [0, 220], [-220, 130]];
  for (const [dx, dy] of pts) await page.mouse.click(cx + dx, cy + dy);
  await page.keyboard.press('Enter');
  const area = page.locator('[data-testid="site-area"]');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="site-area"]')?.getAttribute('data-m2')) > 0);
  const m2 = Number(await area.getAttribute('data-m2'));
  console.log(`drawn area: ${m2} m2`);
  check(m2 > 8000 && m2 < 12500, `drawn boundary is about 1 ha (${(m2 / 10000).toFixed(2)} ha)`);
  check(/ha/.test(await area.innerText()), 'area text shows hectares');

  // Edge editing: select the first edge by clicking its middle, then change length.
  // Closing the shape refits the view: bounding box centred, scaled to leave 60 px padding.
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
  const k = Math.min((box.width - 120) / bw, (box.height - 120) / bh);
  const mx = (Math.max(...xs) + Math.min(...xs)) / 2, my = (Math.max(...ys) + Math.min(...ys)) / 2;
  const at = (px, py) => [cx + (px - mx) * k, cy + (py - my) * k];
  const [ex, ey] = at((pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2);
  await page.mouse.click(ex, ey);
  await page.waitForSelector('[data-testid="edge-editor"]');
  check(true, 'edge editor opens on edge click');

  // Undo removes the boundary; redo brings it back.
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+z');
  await page.waitForFunction(() => document.querySelector('[data-testid="site-area"]')?.textContent === 'No site yet');
  check(true, 'undo removes the drawn boundary');
  await page.keyboard.press('Control+Shift+z');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="site-area"]')?.getAttribute('data-m2')) > 0);
  check(true, 'redo restores it');

  // Sample site.
  await page.getByRole('button', { name: 'Sample site' }).click();
  await page.waitForFunction(() => {
    const m = Number(document.querySelector('[data-testid="site-area"]')?.getAttribute('data-m2'));
    return m > 9000 && m < 12000;
  });
  check(true, 'sample site loads at about 1 ha');

  await page.waitForSelector('[data-testid="stall-count"], [data-testid="no-layout"]', { timeout: 15000 });
  const stalls = await page.locator('[data-testid="stall-count"]').count()
    ? Number(await page.locator('[data-testid="stall-count"]').innerText()) : 0;
  console.log(`stalls: ${stalls}`);
  if (expectStalls) check(stalls > 0, 'layout has stalls');

  const stored = await page.evaluate(() => Object.keys(localStorage));
  check(stored.every((k) => k.startsWith('plot:')), `storage keys are prefixed (${stored.join(', ')})`);
  check(errors.length === 0, `no console errors ${errors.join(' | ')}`);

  mkdirSync(dirname(SHOT), { recursive: true });
  await page.screenshot({ path: SHOT });
  console.log('screenshot: ' + SHOT);
} catch (err) {
  fail(String(err?.stack ?? err));
} finally {
  await browser?.close();
  stop();
}
