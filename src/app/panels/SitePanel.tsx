import { useRef, useState } from 'react';
import { polygon, polygonArea, type Polygon, type Ring } from '../../geometry/index.ts';
import { importDxf } from '../../io/dxf.ts';
import { importGeoJson } from '../../io/geojson.ts';
import { bearingDeg, lengthM } from '../edges.ts';
import { SAMPLE_SITE } from '../sample.ts';
import { localGeoref } from '../../geo/crs.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { readGisFile } from '../../io/gisImport.ts';
import { CoordinatePanel, ImportFlow } from './GisPanels.tsx';
import { More } from './More.tsx';
import { TopoPanel } from './TopoPanel.tsx';

const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha (${Math.round(m2).toLocaleString('en-CA')} m\u00b2)`;
const areaOf = (r: Ring) => polygonArea(polygon(r));

interface Pending {
  text: string;
  layers: string[];
  chosen: string;
}

export function SitePanel() {
  const doc = useStore((s) => s.doc);
  const live = useStore((s) => s.live);
  const drawing = useStore((s) => s.drawing);
  const selection = useStore((s) => s.selection);
  const gridOn = useStore((s) => s.gridOn);
  const message = useStore((s) => s.message);
  const st = useStore.getState;
  const file = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const gis = useStore((s) => s.gis);
  /** The text of a DXF or GeoJSON, kept in case the person says it is a local sketch with no coordinate system. */
  const legacy = useRef<{ name: string; text: string } | null>(null);

  const ring = live ?? doc.boundary;
  const hasSite = ring.length >= 3;

  const adopt = (polys: Polygon[], names: string[], warnings: string[]) => {
    if (polys.length === 0) { setNotes([...warnings]); return; }
    const order = polys.map((p, i) => ({ p, i, a: polygonArea(p) })).sort((a, b) => b.a - a.a);
    const [main, ...rest] = order;
    st().loadBoundary(main!.p.outer, rest.map((r) => ({ label: names[r.i] ?? `Polygon ${r.i + 1}`, ring: r.p.outer })));
    setNotes(warnings);
  };

  /** Local sketch: the old way, plain metres, no coordinate system. */
  const importLocal = () => {
    const l = legacy.current;
    if (!l) return;
    try {
      st().gisCancel();
      if (/\.dxf$/i.test(l.name)) {
        const r = importDxf(l.text);
        if (r.layers.length > 1) setPending({ text: l.text, layers: r.layers, chosen: '' }); else setPending(null);
        adopt(r.polygons, r.polygons.map((_, i) => `${r.polygonLayers[i]} polygon ${i + 1}`), r.warnings);
      } else {
        setPending(null);
        const r = importGeoJson(l.text);
        adopt(r.polygons, r.polygons.map((_, i) => `Polygon ${i + 1}`), r.warnings);
      }
      st().setGeoref(localGeoref());
    } catch (err) {
      setNotes([err instanceof Error ? err.message : 'Could not read this file.']);
    }
  };

  /** DXF, GeoJSON, zipped Shapefile or GeoPackage: read it, and let the person pick the boundary. */
  const onFile = async (f: File) => {
    try {
      const bytes = new Uint8Array(await f.arrayBuffer());
      const src = await readGisFile(f.name, bytes);
      legacy.current = /\.(dxf|json|geojson)$/i.test(f.name) ? { name: f.name, text: new TextDecoder().decode(bytes) } : null;
      setNotes([]);
      setPending(null);
      st().gisStart(f.name, src);
    } catch (err) {
      setNotes([err instanceof Error ? err.message : 'Could not read this file.']);
    }
  };

  const pickLayer = (layer: string) => {
    if (!pending) return;
    setPending({ ...pending, chosen: layer });
    const r = importDxf(pending.text, layer ? [layer] : undefined);
    adopt(r.polygons, r.polygons.map((_, i) => `${r.polygonLayers[i]} polygon ${i + 1}`), r.warnings);
  };

  const swapIn = (i: number) => {
    const other = doc.others[i]!;
    const rest = doc.others.filter((_, k) => k !== i);
    if (doc.boundary.length >= 3) rest.push({ label: 'Previous boundary', ring: doc.boundary });
    st().run('Swap boundary', { boundary: other.ring, others: rest }, `swap:${Date.now()}`);
    st().fit();
  };

  return (
    <section className="panel" aria-label="Site">
      <h2>Site</h2>
      {gis && <ImportFlow onLocal={importLocal} canLocal={!!legacy.current} />}
      <p className="muted small">Click the canvas to draw the boundary, or start from an example.</p>
      <div className="row">
        <button className="primary" onClick={() => { st().setMode('subdivision'); st().loadSampleSubdivision(); setNotes([]); useUi.getState().setStep(3); }} data-testid="sample-subdivision">Sample subdivision</button>
        <button onClick={() => { st().setMode('parking'); st().loadBoundary(SAMPLE_SITE); setNotes([]); useUi.getState().setStep(3); }} data-testid="sample-site">Sample site</button>
      </div>
      <div className="row">
        <button onClick={() => st().startDrawing()} disabled={!!drawing} data-testid="draw-boundary">Draw boundary</button>
        <button onClick={() => file.current?.click()} data-testid="import-file">Import file</button>
        <input ref={file} type="file" accept=".dxf,.geojson,.json,.zip,.gpkg" hidden data-testid="file-input"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
        <button onClick={() => { st().run('Clear site', { boundary: [], others: [] }, `clear:${Date.now()}`); st().select({}); }} disabled={doc.boundary.length === 0} data-testid="clear-site">Clear</button>
      </div>

      {pending && (
        <label className="field">
          <span>DXF layer</span>
          <select value={pending.chosen} onChange={(e) => pickLayer(e.target.value)}>
            <option value="">All layers</option>
            {pending.layers.map((l) => <option key={l} value={l}>{l}</option>)}
          </select>
        </label>
      )}
      {notes.map((n, i) => <p key={i} className="note">{n}</p>)}
      {message && <p className="note">{message}</p>}

      <dl className="facts">
        <dt>Area</dt>
        <dd data-testid="site-area" data-m2={hasSite ? areaOf(ring).toFixed(1) : ''}>{hasSite ? ha(areaOf(ring)) : 'No site yet'}</dd>
        <dt>Nodes</dt>
        <dd>{ring.length}</dd>
      </dl>

      {selection.node !== undefined && hasSite && (
        <p className="muted small">Node {selection.node + 1} selected. Press Delete to remove it.</p>
      )}

      {doc.others.length > 0 && (
        <div>
          <h3>Other polygons</h3>
          <ul className="list">
            {doc.others.map((o, i) => (
              <li key={i}>
                <span>{o.label} ({ha(areaOf(o.ring)).split(' (')[0]})</span>
                <button onClick={() => swapIn(i)}>Use</button>
              </li>
            ))}
          </ul>
        </div>
      )}
      <TopoPanel />
      <More id="site" label="More">
        <label className="check"><input type="checkbox" checked={gridOn} onChange={(e) => st().setGridOn(e.target.checked)} data-testid="snap-grid" /> Snap to grid</label>
        <CoordinatePanel />
      </More>
    </section>
  );
}

/** Length and bearing of the selected boundary edge. Lives on the selection card. */
export function EdgeEditor() {
  const doc = useStore((s) => s.doc);
  const live = useStore((s) => s.live);
  const selection = useStore((s) => s.selection);
  const ring = live ?? doc.boundary;
  const sel = selection.edge !== undefined && ring.length >= 3 ? selection.edge : undefined;
  const a = sel !== undefined ? ring[sel] : undefined;
  const b = sel !== undefined ? ring[(sel + 1) % ring.length] : undefined;
  if (!a || !b || sel === undefined) return null;
  return (
    <div data-testid="edge-editor">
      <label className="field">
        <span>Length (m)</span>
        <input key={`l${sel}-${a.x}-${a.y}-${b.x}-${b.y}`} type="number" step="0.01" min="0.01" defaultValue={lengthM(a, b).toFixed(2)} data-testid="edge-length"
          onBlur={(e) => commitEdge(sel, Number(e.target.value), bearingDeg(a, b), lengthM(a, b), bearingDeg(a, b))}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </label>
      <label className="field">
        <span>Bearing ({'\u00b0'} from north)</span>
        <input key={`b${sel}-${a.x}-${a.y}-${b.x}-${b.y}`} type="number" step="0.1" defaultValue={bearingDeg(a, b).toFixed(1)} data-testid="edge-bearing"
          onBlur={(e) => commitEdge(sel, lengthM(a, b), Number(e.target.value), lengthM(a, b), bearingDeg(a, b))}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
      </label>
      <p className="muted small">Editing moves the end node of this edge.</p>
    </div>
  );
}

function commitEdge(i: number, length: number, bearing: number, oldLen: number, oldBrg: number) {
  if (!(length > 0) || !Number.isFinite(bearing)) return;
  if (Math.abs(length - oldLen) < 0.005 && Math.abs(bearing - oldBrg) < 0.05) return;
  useStore.getState().setEdgeValues(i, length, bearing);
}
