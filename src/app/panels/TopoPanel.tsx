import { useMemo, useRef } from 'react';
import { labelPoint, pointInPolygon, polygon, polygonArea } from '../../geometry/index.ts';
import { gradingRules } from '../gradeRun.ts';
import { gradeLimit, siteRead, streetsOnGround } from '../siteGround.ts';
import { safeRules } from '../why.ts';
import { GROUND_ROLES, UNIT_LABELS, bySeverity, groundWarnings, layerTable, type FileUnits, type Ground, type GroundRole } from '../ground.ts';
import type { TerrainWarning } from '../../terrain/index.ts';
import { SLOPE_LABELS } from '../drawTerrain.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { colours } from '../theme.ts';
import { More } from './More.tsx';

const SEV_LABEL = { blocking: 'Blocks grading', warn: 'Check', info: 'Note' } as const;

/** Findings worst first, each with its severity and, where the importer knew, how many. */
export function WarningList({ warnings, testId = 'topo-warnings' }: { warnings: readonly TerrainWarning[]; testId?: string }) {
  if (!warnings.length) return null;
  const sorted = [...warnings].sort(bySeverity);
  const loud = sorted.filter((w) => w.severity !== 'info'), notes = sorted.filter((w) => w.severity === 'info');
  const item = (w: TerrainWarning, i: number) => (
    <li key={`${w.code}-${i}`} data-severity={w.severity}><span className="sev">{SEV_LABEL[w.severity]}</span><span>{w.message}</span></li>
  );
  return (
    <div data-testid={testId}>
      {loud.length > 0 && <ul className="warns" data-testid={`${testId}-main`}>{loud.map(item)}</ul>}
      {notes.length > 0 && <details className="quiet" open={loud.length === 0}><summary>Notes ({notes.length})</summary><ul className="warns">{notes.map(item)}</ul></details>}
    </div>
  );
}

function num(raw: string): number { const v = Number(raw); return Number.isFinite(v) ? v : 0; }

function TopoDetails({ g }: { g: Ground }) {
  const patch = useStore((s) => s.patchGround);
  const rows = layerTable(g);
  const units = g.survey?.metadata.unitsNote ?? '';
  return (
    <>
      <label className="field"><span>Vertical datum</span>
        <input type="text" value={g.datum} placeholder={g.datumInFile ?? 'For example CGVD2013'} onChange={(e) => patch('Ground datum', { datum: e.target.value }, 'ground-datum')} data-testid="topo-datum" />
      </label>
      {g.datumInFile && <p className="muted small">The file names {g.datumInFile}.</p>}
      <label className="field"><span>Vertical offset (m)</span>
        <input type="number" step="0.001" value={g.verticalOffset} onChange={(e) => patch('Ground offset', { verticalOffset: num(e.target.value) }, 'ground-offset')} data-testid="topo-offset" />
      </label>
      <p className="muted small">Added to every elevation, as typed. Plot never converts a datum itself: use a published conversion or the surveyor{'\u2019'}s offset.</p>
      <label className="field"><span>File units</span>
        <select value={g.fileUnits} onChange={(e) => patch('Ground units', { fileUnits: e.target.value as FileUnits, placed: undefined }, 'ground-units')} data-testid="topo-units">
          {(Object.keys(UNIT_LABELS) as FileUnits[]).map((u) => <option key={u} value={u}>{UNIT_LABELS[u]}</option>)}
        </select>
      </label>
      {units && <p className="muted small">{units}</p>}
      <div className="row">
        <label className="field" style={{ flex: 1, marginBottom: 0 }}><span>Shift east (m)</span>
          <input type="number" step="0.1" value={Number(g.shift.x.toFixed(3))} onChange={(e) => patch('Ground shift', { shift: { ...g.shift, x: num(e.target.value) }, placed: undefined }, 'ground-shift-x')} data-testid="topo-shift-x" />
        </label>
        <label className="field" style={{ flex: 1, marginBottom: 0 }}><span>Shift north (m)</span>
          <input type="number" step="0.1" value={Number(g.shift.y.toFixed(3))} onChange={(e) => patch('Ground shift', { shift: { ...g.shift, y: num(e.target.value) }, placed: undefined }, 'ground-shift-y')} data-testid="topo-shift-y" />
        </label>
      </div>
      {rows.length > 0 && (
        <>
          <h3>Layers</h3>
          <table className="req" data-testid="topo-layers">
            <thead><tr><th>Layer</th><th>Holds</th><th>Use as</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.layer} data-layer={r.layer}>
                  <td>{r.layer}</td>
                  <td className="small">{[r.points && `${r.points} pts`, r.breaklines && `${r.breaklines} lines`, r.contours && `${r.contours} contours`].filter(Boolean).join(', ')}</td>
                  <td>
                    <select value={r.role} aria-label={`Role of layer ${r.layer}`} onChange={(e) => patch('Layer role', { roles: { ...g.roles, [r.layer]: e.target.value as GroundRole } }, `ground-role:${r.layer}`)} data-testid={`topo-role-${r.layer}`}>
                      {GROUND_ROLES.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </>
  );
}

/** Terrain view controls, shown once there is ground. Off until asked for. */
export function TerrainControls() {
  const tv = useUi((s) => s.terrainView);
  const set = useUi((s) => s.setTerrainView);
  useUi((s) => s.theme);
  const K = colours();
  return (
    <div data-testid="terrain-controls">
      <label className="check"><input type="checkbox" checked={tv.on} onChange={(e) => set({ on: e.target.checked })} data-testid="terrain-toggle" /> Terrain view on the plan</label>
      {tv.on && (
        <>
          <div className="seg" role="group" aria-label="Shading" style={{ margin: '6px 0' }}>
            {([['hillshade', 'Hillshade'], ['slope', 'Slope bands'], ['off', 'No shading']] as const).map(([id, label]) => (
              <button key={id} className={tv.shade === id ? 'on' : ''} aria-pressed={tv.shade === id} onClick={() => set({ shade: id })} data-testid={`terrain-shade-${id}`}>{label}</button>
            ))}
          </div>
          <div className="chips">
            {([['contours', 'Contours'], ['flow', 'Flow'], ['ponds', 'Ponding']] as const).map(([id, label]) => (
              <button key={id} className={tv[id] ? 'on' : ''} aria-pressed={tv[id]} onClick={() => set({ [id]: !tv[id] })} data-testid={`terrain-${id}`}>{label}</button>
            ))}
          </div>
          {tv.shade === 'slope' && (
            <ul className="list swatches" data-testid="slope-legend">
              {SLOPE_LABELS.map((l, i) => <li key={l}><span className="swatch" style={{ background: K.slope[i] }} /><span>{l}</span></li>)}
            </ul>
          )}
        </>
      )}
    </div>
  );
}

const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
const ha = (m2: number) => `${(m2 / 10_000).toFixed(m2 < 10_000 ? 2 : 1)} ha`;
const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** What the ground says before the layout (SPEC Phase 16), and what it offers: a pond where water leaves, steep land kept open. */
export function SiteReadCard() {
  const doc = useStore((s) => s.doc), terrain = useStore((s) => s.terrain.result);
  const st = useStore.getState;
  const rules = useMemo(() => safeRules(() => gradingRules(doc.grading.standardIds)), [doc.grading.standardIds]);
  const read = useMemo(() => siteRead(terrain, doc.boundary), [terrain, doc.boundary]);
  const grades = useMemo(() => (terrain && doc.streets.length ? streetsOnGround(terrain, doc.streets, rules) : null), [terrain, doc.streets, rules]);
  if (!read) return null;
  const steep = read.steep.reduce((s, p) => s + polygonArea(p), 0), limit = gradeLimit(rules, doc.streets[0]?.roadClass ?? '');
  const kept = doc.openSpace.some((o) => o.source === 'user' && read.steep.some((p) => pointInPolygon(labelPoint(p), polygon([...o.ring]))));
  const pond = doc.brief.some((b) => b.use === 'stormwater');
  return (
    <div data-testid="site-read">
      <h3>What the ground says</h3>
      <dl className="facts">
        <dt>Falls</dt><dd data-testid="read-fall">{read.fall ? `to the ${COMPASS[Math.round(read.fall.bearing / 45) % 8]}, ${(read.fall.slope * 100).toFixed(1)}% over the whole site` : 'level overall'}</dd>
        <dt>Slopes</dt><dd data-testid="read-classes">{read.classes.map((a, i) => ({ a, l: SLOPE_LABELS[i]! })).filter((x) => x.a / read.area >= 0.005).map((x) => `${x.l}: ${Math.round((x.a / read.area) * 100)}%`).join(', ')}</dd>
        <dt>Low point</dt><dd data-testid="read-low">{read.low.elevation.toFixed(2)} m{read.outlets[0] ? `. The largest drainage path leaves with ${Math.round((read.outlets[0].drains / read.area) * 100)}% of the site` : ''}</dd>
        <dt>Evening it out</dt><dd data-testid="read-earth">about {n0(Math.round(read.earth.cut / 100) * 100)} {'m\u00b3'} each way, before any layout</dd>
        {grades && <><dt>Streets</dt><dd data-testid="read-streets">{grades.steep >= 1 ? `${n0(grades.steep)} of ${n0(grades.length)} m steeper than ${(limit.value * 100).toFixed(1)}%, up to ${(grades.max * 100).toFixed(1)}%` : `all within ${(limit.value * 100).toFixed(1)}%`} on this ground</dd></>}
      </dl>
      {read.covered < 0.98 && <p className="muted small">The survey covers {Math.round(read.covered * 100)}% of the site; the rest is not read.</p>}
      {grades && <p className="muted small">{limit.standard ? 'The grade limit is from the grading standards chosen.' : `${(limit.value * 100).toFixed(1)}% is Plot\u2019s own figure for comparing layouts, not a standard. Choose a road grade standard under grading.`}</p>}
      <div className="row">
        {!pond && <button onClick={() => st().addPondAt(read.low.at)} title="Adds a stormwater pond to the block list at the lowest ground. The size stays yours." data-testid="read-pond">Plan a pond at the low point</button>}
        {steep > 0 && !kept && <button onClick={() => st().keepSteepLand()} title="Streets and lots stay off it" data-testid="read-steep">Keep {ha(steep)} of steep land open</button>}
      </div>
    </div>
  );
}

/** Site step: import a topographic file, see what was found, and tell Plot the datum, units and layers. */
export function TopoPanel() {
  const ground = useStore((s) => s.doc.ground);
  const flow = useStore((s) => s.groundFlow);
  const terrain = useStore((s) => s.terrain);
  const importTopo = useStore((s) => s.importTopo);
  const remove = useStore((s) => s.removeGround);
  const file = useRef<HTMLInputElement>(null);
  const warnings = ground ? (terrain.result?.warnings ?? [...groundWarnings(ground), ...(ground.survey?.warnings ?? [])]) : [];
  const counts = terrain.result?.stats;
  return (
    <section className="panel" aria-label="Existing ground" data-testid="topo-panel">
      <h2>Existing ground</h2>
      <div className="row">
        <button onClick={() => file.current?.click()} disabled={flow.busy} data-testid="import-topo">{flow.busy ? 'Reading...' : ground ? 'Replace topo' : 'Import topo'}</button>
        <input ref={file} type="file" accept=".dxf,.csv,.txt,.tif,.tiff" hidden data-testid="topo-input"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.arrayBuffer().then((b) => importTopo(f.name, new Uint8Array(b))); e.target.value = ''; }} />
        {ground && <button onClick={remove} data-testid="remove-topo">Remove</button>}
      </div>
      {!ground && <p className="muted small">DXF, CSV or a GeoTIFF DEM. A CSV is read in the order its header names, or as point, northing, easting, elevation, description.</p>}
      {flow.error && <p className="note error" data-testid="topo-error">{flow.error}</p>}
      {ground && (
        <>
          <dl className="facts" data-testid="topo-facts">
            <dt>File</dt><dd>{ground.fileName}</dd>
            <dt>Holds</dt><dd data-testid="topo-counts">{ground.dem ? `DEM, ${ground.dem.nx} x ${ground.dem.ny} cells` : counts ? `${counts.points} spot heights, ${counts.breaklines} breaklines, ${counts.contours} contours` : 'Reading...'}</dd>
            {counts && <><dt>Relief</dt><dd data-testid="topo-relief">{counts.minZ.toFixed(2)} to {counts.maxZ.toFixed(2)} m</dd></>}
            <dt>Datum</dt><dd data-testid="topo-datum-line">{ground.datum || 'not recorded'}{ground.verticalOffset ? `, ${ground.verticalOffset > 0 ? '+' : ''}${ground.verticalOffset} m` : ''}</dd>
          </dl>
          <SiteReadCard />
          <WarningList warnings={warnings} />
          <More id="topo" label="Datum, units and layers"><TopoDetails g={ground} /></More>
        </>
      )}
    </section>
  );
}
