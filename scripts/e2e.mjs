// End-to-end check: starts `vite preview` on a free port, draws a site, loads the sample.
// Set E2E_EXPECT_STALLS=1 to also require stalls once the real generator is in.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';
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

  // Subdivision mode: sample 10 ha site with sketched streets, lot fabric on every block.
  await page.getByTestId('mode-subdivision').click();
  await page.getByTestId('sample-subdivision').click();
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="site-area"]')?.getAttribute('data-m2')) > 99000);
  check(true, 'sample subdivision site loads at 10 ha');
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="zone-row"]').length >= 9, null, { timeout: 15000 });
  check((await page.getByTestId('zone-row').count()) === 9, 'zone tree lists the site and eight blocks');
  check(await page.getByTestId('example-note').count() === 1, 'road widths are flagged as example values');

  await page.getByTestId('assign-all').selectOption('lot_fabric');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) > 200, null, { timeout: 30000 });
  const lots = Number(await page.getByTestId('stat-lots').innerText());
  console.log(`lots: ${lots}`);
  check(lots > 200, 'lots render and are counted in the stats panel');
  const readStats = () => page.evaluate(() => ({
    lots: Number(document.querySelector('[data-testid="stat-lots"]')?.textContent),
    gap: document.querySelector('[data-testid="mix-gap"]')?.getAttribute('data-value'),
    mix: [...document.querySelectorAll('[data-testid="mix-row"]')].map((r) => r.textContent),
  }));
  const before = await readStats();
  const gap = Number(await page.getByTestId('mix-gap').getAttribute('data-value'));
  check(gap <= 5, `mix gap is ${gap} points (5 or less)`);
  check((await page.getByTestId('mix-row').count()) === 3, 'mix table shows three typologies');

  // Click a lot: the detail panel shows its frontage and clauses.
  const canvasBox = await page.locator('[data-testid="canvas"]').boundingBox();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 120, canvasBox.y + canvasBox.height / 2 - 70);
  await page.waitForSelector('[data-testid="lot-detail"]', { timeout: 5000 });
  check(/\d/.test(await page.getByTestId('lot-frontage').innerText()), 'clicking a lot shows its frontage and requirements');

  // Colour by status, then draw a new street and see the blocks change.
  await page.getByTestId('colour-status').click();
  const blocksBefore = await page.getByTestId('zone-row').count();
  await page.getByTestId('draw-street').click();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 60, canvasBox.y + 30);
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 60, canvasBox.y + canvasBox.height - 30);
  await page.keyboard.press('Enter');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="zone-row"]').length > n, blocksBefore, { timeout: 15000 });
  check(true, 'a newly drawn street cuts more blocks');
  await page.keyboard.press('Control+z');
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="zone-row"]').length === n, blocksBefore, { timeout: 15000 });
  check(true, 'undo removes the street and restores the blocks');
  // Lots and mix must return exactly to the values from before the street was drawn.
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) === n && document.querySelector('[aria-label="Statistics"]')?.getAttribute('data-stale') === '0', before.lots, { timeout: 30000 });
  const after = await readStats();
  check(after.lots === before.lots, `after undo the lot count is back to ${before.lots} (${after.lots})`);
  check(JSON.stringify(after.mix) === JSON.stringify(before.mix) && after.gap === before.gap, 'after undo the mix table equals the one before');
  await page.getByTestId('colour-typology').click();

  // Back to Parking mode: the single-zone flow still works.
  await page.getByTestId('mode-parking').click();
  await page.waitForSelector('[data-testid="stall-count"]', { timeout: 15000 });
  check(Number(await page.locator('[data-testid="stall-count"]').innerText()) > 0, 'parking mode still lays out stalls');
  await page.getByTestId('mode-subdivision').click();
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) === n, before.lots, { timeout: 30000 });
  await page.waitForTimeout(500);

  // ---- Phase 3: scenarios, relief, curved streets ----
  check((await page.getByText('Where lot frontage is measured').count()) > 0, 'by-law panel shows the frontage measurement option');
  const unitsOf = () => page.evaluate(() => Number(document.querySelector('[data-testid="stat-units"]')?.textContent));
  const settled = () => page.waitForFunction(() => document.querySelector('[aria-label="Statistics"]')?.getAttribute('data-stale') === '0', null, { timeout: 30000 });
  const unitsBase = await unitsOf();
  await page.getByTestId('scenario-name').fill('As of right');
  await page.getByTestId('scenario-save').click();
  await page.getByTestId('zone-row').first().click();
  await page.getByTestId('mode-select').selectOption('relief');
  await page.getByTestId('target-detached').fill('10');
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-units"]')?.textContent) > n, unitsBase, { timeout: 30000 });
  await settled();
  check((await unitsOf()) > unitsBase, 'relief with a 10 m detached target frontage adds units');
  check((await page.getByTestId('slider-detached').getAttribute('min')) === '6', 'in relief the slider reaches half the by-law minimum');
  check((await page.getByTestId('below-min-detached').count()) === 1, 'the part of the slider below the minimum is marked');
  await page.getByTestId('scenario-name').fill('Reduced frontage');
  await page.getByTestId('scenario-save').click();
  await page.getByTestId('scenario-compare').nth(0).check();
  await page.getByTestId('scenario-compare').nth(1).check();
  await page.waitForSelector('[data-testid="compare-table"]', { timeout: 30000 });
  const unitDelta = Number(await page.locator('[data-measure="units"] [data-testid="compare-delta"]').getAttribute('data-delta'));
  check(unitDelta > 0, `compare shows a positive unit delta (+${unitDelta})`);

  const relief = page.getByTestId('relief-panel');
  check((await relief.innerText()).includes('10.20.30.20(1)(B)'), 'relief schedule lists lots citing 10.20.30.20(1)(B)');
  check((await page.getByTestId('relief-entry').count()) > 0, 'relief schedule has entries');
  await page.getByTestId('relief-entry').first().click();
  await page.waitForSelector('[data-testid="lot-detail"]', { timeout: 5000 });
  check(true, 'clicking a relief entry selects that lot');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('relief-csv').click()]);
  check(download.suggestedFilename() === 'plot-relief-schedule.csv', 'CSV file is named plot-relief-schedule.csv');
  const csv = readFileSync(await download.path(), 'utf8');
  check(csv.startsWith('category,geometry,rule,clause,requirement,unit,required,provided,delta,delta_percent'), 'CSV starts with the header row');

  // A curved street: Curve toggle, then a through point and an end point.
  const lotsBeforeCurve = await page.evaluate(() => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent));
  const zonesBeforeCurve = await page.getByTestId('zone-row').count();
  await page.getByTestId('draw-street').click();
  await page.getByTestId('curve-toggle').check();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 + 100, canvasBox.y + 30);
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 + 150, canvasBox.y + canvasBox.height / 2);
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 + 100, canvasBox.y + canvasBox.height - 30);
  await page.keyboard.press('Enter');
  await page.getByTestId('curve-toggle').uncheck();
  await page.waitForFunction((n) => document.querySelectorAll('[data-testid="zone-row"]').length > n, zonesBeforeCurve, { timeout: 15000 });
  check(true, 'a curved street cuts more blocks');
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) !== n, lotsBeforeCurve, { timeout: 30000 });
  await settled();
  check(true, 'lots regenerate along the curved street');

  // ---- Phase 4: pattern preset, principles, station, apartment blocks ----
  await page.getByTestId('sample-subdivision').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="zone-row"]').length >= 9, null, { timeout: 15000 });
  await page.getByTestId('assign-all').selectOption('lot_fabric');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) > 200, null, { timeout: 30000 });
  await settled();
  const metric = (id) => page.evaluate((i) => document.querySelector(`[data-testid="${i}"]`)?.textContent ?? '', id);
  check((await metric('m-apartment-blocks')) === '0', 'no apartment blocks before any principle is on');
  const plainLots = Number(await page.getByTestId('stat-lots').innerText());
  check(plainLots === 254 || plainLots > 200, `plain lot count with no principle on (${plainLots})`);

  // Mid-block connections on the long blocks.
  await page.getByTestId('pr-midblock').check();
  await page.getByTestId('pr-maxblock').fill('100');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="m-walkways"]')?.textContent) > 0, null, { timeout: 30000 });
  await settled();
  check(Number(await metric('m-walkways')) > 0, 'mid-block connections appear on the long blocks');
  check((await metric('m-faces')).startsWith('100.0%'), 'every block face is within the maximum length once connections are in');

  // TOD preset, then a station.
  const unitsBeforeTod = Number(await page.getByTestId('stat-units').innerText());
  await page.getByTestId('pattern-select').selectOption('tod');
  await page.getByTestId('pattern-apply').click();
  await page.getByTestId('place-station').click();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 240, canvasBox.y + canvasBox.height / 2 - 145);
  await page.waitForSelector('[data-testid="station-at"]');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="m-apartment-blocks"]')?.textContent) > 0, null, { timeout: 30000 });
  await settled();
  const apartments = Number(await metric('m-apartment-blocks'));
  check(apartments > 0, `apartment blocks appear around the station (${apartments})`);
  check(Number(await page.getByTestId('stat-units').innerText()) !== unitsBeforeTod, 'the TOD preset and station change the unit count');
  const walkA = Number(await page.getByTestId('m-walk-500').getAttribute('data-units'));

  // Apartment block detail on click.
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 195, canvasBox.y + canvasBox.height / 2 - 143);
  await page.waitForSelector('[data-testid="massing-detail"]', { timeout: 5000 });
  check(Number(await page.getByTestId('massing-storeys').innerText()) > 0, 'clicking an apartment block shows its tiers and storeys');

  // Move the station to the far corner: the 500 m walkshed changes.
  await page.getByTestId('place-station').click();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 + 240, canvasBox.y + canvasBox.height / 2 + 145);
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="m-walk-500"]')?.getAttribute('data-units')) !== n, walkA, { timeout: 30000 });
  await settled();
  const walkB = Number(await page.getByTestId('m-walk-500').getAttribute('data-units'));
  check(walkB !== walkA, `moving the station changes units within 500 m (${walkA} to ${walkB})`);

  // Back to the first station position for the screenshot.
  await page.getByTestId('place-station').click();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 240, canvasBox.y + canvasBox.height / 2 - 145);
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="m-walk-500"]')?.getAttribute('data-units')) === n, walkA, { timeout: 30000 });
  await settled();
  await page.mouse.click(canvasBox.x + canvasBox.width / 2 - 195, canvasBox.y + canvasBox.height / 2 - 143);
  await page.locator('.side.right').evaluate((el) => { el.scrollTop = 0; });

  // ---- Phase 6: ruleset editor ----
  await page.getByTestId('sample-subdivision').click();
  await page.waitForFunction(() => document.querySelectorAll('[data-testid="zone-row"]').length >= 9, null, { timeout: 15000 });
  if (await page.getByTestId('pr-tod').isChecked()) await page.getByTestId('pr-tod').uncheck();
  if (await page.getByTestId('pr-midblock').isChecked()) await page.getByTestId('pr-midblock').uncheck();
  await page.getByTestId('assign-all').selectOption('lot_fabric');
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) > 200, null, { timeout: 30000 });
  await settled();
  const lotsToronto = Number(await page.getByTestId('stat-lots').innerText());

  // ---- Phase 5: export ----
  const { default: DxfParser } = await import('dxf-parser');
  const exportReady = (id) => page.waitForSelector(`[data-testid="${id}"]:not([disabled])`, { timeout: 30000 });
  const grab = async (id) => {
    await exportReady(id);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.getByTestId(id).click()]);
    return { name: dl.suggestedFilename(), bytes: readFileSync(await dl.path()) };
  };
  check((await page.getByTestId('export-fit').getAttribute('data-fits')) === '1', `the best-fit scale ${await page.getByTestId('export-scale').innerText()} fits the A1 sheet`);
  await page.getByTestId('export-sheet').selectOption('A4');
  await page.getByTestId('export-scale-select').selectOption('250');
  check((await page.getByTestId('export-fit').getAttribute('data-fits')) === '0' && (await page.getByTestId('export-fit').innerText()).includes('Warning'), 'a scale that does not fit the sheet shows a warning');
  await page.getByTestId('export-sheet').selectOption('A1');
  await page.getByTestId('export-scale-select').selectOption('');
  await page.getByTestId('export-project').fill('Test project');

  const dxf = await grab('export-dxf');
  check(dxf.name === 'plot-draft-plan.dxf', `DXF is named ${dxf.name}`);
  const parsed = new DxfParser().parseSync(dxf.bytes.toString('utf8'));
  const closedLots = parsed.entities.filter((e) => e.layer === 'C-LOTS' && (e.type === 'POLYLINE' || e.type === 'LWPOLYLINE') && e.shape === true);
  check(closedLots.length === lotsToronto, `the DXF has ${closedLots.length} closed polylines on C-LOTS (${lotsToronto} lots)`);
  const layerNames = Object.keys(parsed.tables.layer.layers);
  for (const l of ['C-PROP-BNDY', 'C-ROAD-ROW', 'C-ROAD-CNTR', 'C-LOTS', 'C-LOTS-IDEN', 'C-ANNO-TTLB']) check(layerNames.includes(l), `the DXF layer table has ${l}`);
  check(parsed.entities.some((e) => e.type === 'TEXT' && /Test project/.test(e.text ?? '')), 'the title block carries the project title that was typed');

  const pdf = await grab('export-pdf');
  check(pdf.name === 'plot-draft-plan.pdf' && pdf.bytes.subarray(0, 8).toString('latin1') === '%PDF-1.4', 'the PDF starts with %PDF-1.4');
  const gj = await grab('export-geojson');
  const gjson = JSON.parse(gj.bytes.toString('utf8'));
  check(gj.name === 'plot-draft-plan.geojson' && gjson.type === 'FeatureCollection' && gjson.features.length > lotsToronto, 'the GeoJSON is a feature collection with the drawing');
  check(gjson.features.filter((f) => f.properties.layer === 'C-LOTS' && f.geometry.type === 'Polygon').length === lotsToronto, 'the GeoJSON has a polygon per lot');
  const sched = await grab('export-csv-schedule');
  check(sched.name === 'plot-land-use-schedule.csv' && sched.bytes.toString('utf8').startsWith('description,lots_or_blocks,units,area_m2,percent_of_site'), 'the land use schedule CSV has its header row');
  const lotsCsv = await grab('export-csv-lots');
  check(lotsCsv.name === 'plot-lot-table.csv' && lotsCsv.bytes.toString('utf8').split('\r\n').filter(Boolean).length === lotsToronto + 1, 'the lot table CSV has one row per lot');
  await page.getByTestId('export-panel').scrollIntoViewIfNeeded();
  mkdirSync(dirname(SHOT), { recursive: true });
  await page.screenshot({ path: SHOT });
  console.log('screenshot: ' + SHOT);

  // Parking mode: a site plan DXF.
  await page.getByTestId('mode-parking').click();
  await page.waitForSelector('[data-testid="stall-count"]', { timeout: 15000 });
  const pdxf = await grab('export-dxf');
  check(pdxf.name === 'plot-site-plan.dxf', `Parking mode DXF is named ${pdxf.name}`);
  const pParsed = new DxfParser().parseSync(pdxf.bytes.toString('utf8'));
  check(pParsed.entities.filter((e) => e.layer === 'C-PKNG-STRP' && e.shape === true).length > 0, 'the parking DXF has stall polylines');
  const pcsv = await grab('export-csv-stats');
  check(pcsv.bytes.toString('utf8').startsWith('item,required,provided,unit,check'), 'the parking statistics CSV has its header row');
  await page.getByTestId('mode-subdivision').click();
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) === n, lotsToronto, { timeout: 30000 });

  await page.getByTestId('edit-rulesets').click();
  await page.waitForSelector('[data-testid="ruleset-editor"]');
  check((await page.getByTestId('preset-item').count()) >= 3, 'the ruleset editor lists the presets');
  await page.getByTestId('new-municipality').click();
  await page.getByTestId('new-source').selectOption('preset:toronto-569-2013');
  await page.getByTestId('new-id').fill('custom/my-town');
  await page.getByTestId('new-name').fill('My town');
  await page.getByTestId('ruleset-create').click();
  await page.waitForSelector('[data-testid="valid-badge"]');
  check((await page.getByTestId('custom-item').count()) === 1, 'a custom ruleset is created from the Toronto preset');

  await page.locator('[data-testid="rule-item"][data-rule="lot.frontage.min"]').click();
  check((await page.getByTestId('rule-badge').first().innerText()).length > 0, 'rules show status badges');
  await page.getByTestId('case-value-1').fill('10');
  await page.waitForSelector('[data-testid="valid-badge"]');
  await page.getByTestId('tryit').scrollIntoViewIfNeeded();
  check((await page.getByTestId('try-value').innerText()) === '10', 'Try it resolves RD detached frontage to the edited 10 m, with its citation');
  check((await page.getByTestId('try-result').innerText()).includes('10.20.30.20(1)(B)'), 'Try it shows the clause used');

  // An invalid edit is kept as a draft and never becomes active.
  const when0 = await page.getByTestId('case-when-0').inputValue();
  await page.getByTestId('case-when-0').fill('zone ==');
  await page.waitForSelector('[data-testid="ruleset-problems"]');
  check((await page.getByTestId('ruleset-problems').innerText()).length > 0, 'an invalid edit shows its problems inline');
  check((await page.getByTestId('valid-badge').count()) === 0, 'the invalid draft is not marked as in use');
  await page.getByTestId('case-when-0').fill(when0);
  await page.waitForSelector('[data-testid="valid-badge"]');
  check(true, 'fixing the draft makes it valid again');

  // Export downloads.
  const [dj] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-json').click()]);
  check(dj.suggestedFilename() === 'plot-ruleset-custom-my-town.json', `JSON export is named ${dj.suggestedFilename()}`);
  check(JSON.parse(readFileSync(await dj.path(), 'utf8')).id === 'custom/my-town', 'JSON export holds the ruleset');
  const [dc] = await Promise.all([page.waitForEvent('download'), page.getByTestId('export-csv').click()]);
  check(dc.suggestedFilename() === 'plot-ruleset-custom-my-town.csv', `CSV export is named ${dc.suggestedFilename()}`);
  check(readFileSync(await dc.path(), 'utf8').startsWith('rule_id,title,unit,comparator,inputs,when,value,expr,clause,text,url,status,description'), 'CSV export starts with the header row');

  // CSV import: the template succeeds; a bad table reports lines.
  await page.getByTestId('import-csv').click();
  await page.getByTestId('new-csv-file').setInputFiles('rulesets/template/template-table.csv');
  await page.getByTestId('new-id').fill('custom/csv-template');
  await page.getByTestId('new-name').fill('CSV template');
  await page.getByTestId('ruleset-create').click();
  await page.waitForFunction(() => document.querySelector('[data-testid="import-result"]')?.textContent?.includes('Created'));
  check((await page.getByTestId('custom-item').count()) === 2, 'the CSV template imports as a custom ruleset');
  await page.getByTestId('import-csv').click();
  await page.getByTestId('new-csv-file').setInputFiles({ name: 'bad.csv', mimeType: 'text/csv', buffer: Buffer.from('rule_id,title,unit,comparator,clause,text,value\nr.a,A,m,min,1,text,x\n') });
  await page.getByTestId('new-id').fill('custom/bad');
  await page.getByTestId('ruleset-create').click();
  await page.waitForSelector('[data-testid="import-problems"]');
  check((await page.getByTestId('import-problems').innerText()).includes('line 2'), 'CSV problems are listed with line numbers');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await page.getByTestId('custom-item').first().click();
  await page.locator('[data-testid="rule-item"][data-rule="lot.frontage.min"]').click();
  await page.locator('.editor-main').evaluate((el) => { el.scrollTop = 0; });
  if (process.env.E2E_SHOT_EDITOR) {
    mkdirSync(dirname(process.env.E2E_SHOT_EDITOR), { recursive: true });
    await page.screenshot({ path: process.env.E2E_SHOT_EDITOR });
    console.log('screenshot: ' + process.env.E2E_SHOT_EDITOR);
  }

  // Use the custom ruleset: the layout regenerates with the edited frontage.
  await page.getByTestId('ruleset-close').click();
  await page.getByTestId('zoning-select').selectOption('custom/my-town');
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) > n, lotsToronto, { timeout: 30000 });
  await settled();
  const lotsCustom = Number(await page.getByTestId('stat-lots').innerText());
  check(lotsCustom > lotsToronto, `a 10 m minimum frontage gives more lots (${lotsToronto} to ${lotsCustom})`);

  // Editing the ruleset in use regenerates the layout.
  await page.getByTestId('edit-rulesets').click();
  await page.getByTestId('custom-item').first().click();
  await page.locator('[data-testid="rule-item"][data-rule="lot.frontage.min"]').click();
  await page.getByTestId('case-value-1').fill('14');
  await page.getByTestId('ruleset-close').click();
  await page.waitForFunction((n) => Number(document.querySelector('[data-testid="stat-lots"]')?.textContent) < n, lotsCustom, { timeout: 30000 });
  await settled();
  check(Number(await page.getByTestId('stat-lots').innerText()) < lotsCustom, 'editing the ruleset in use regenerates the layout');

  const stored = await page.evaluate(() => Object.keys(localStorage));
  check(stored.every((k) => k.startsWith('plot:')), `storage keys are prefixed (${stored.join(', ')})`);
  check(errors.length === 0, `no console errors ${errors.join(' | ')}`);

} catch (err) {
  fail(String(err?.stack ?? err));
} finally {
  await browser?.close();
  stop();
}
