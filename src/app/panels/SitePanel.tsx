import { useRef, useState } from 'react';
import { polygon, polygonArea, type Polygon, type Ring } from '../../geometry/index.ts';
import { importDxf } from '../../io/dxf.ts';
import { importGeoJson } from '../../io/geojson.ts';
import { bearingDeg, lengthM } from '../edges.ts';
import { SAMPLE_SITE } from '../sample.ts';
import { useStore } from '../store.ts';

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
  const canUndo = useStore((s) => s.undoStack.length > 0);
  const canRedo = useStore((s) => s.redoStack.length > 0);
  const message = useStore((s) => s.message);
  const st = useStore.getState;
  const file = useRef<HTMLInputElement>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);

  const ring = live ?? doc.boundary;
  const hasSite = ring.length >= 3;

  const adopt = (polys: Polygon[], names: string[], warnings: string[]) => {
    if (polys.length === 0) { setNotes([...warnings]); return; }
    const order = polys.map((p, i) => ({ p, i, a: polygonArea(p) })).sort((a, b) => b.a - a.a);
    const [main, ...rest] = order;
    st().loadBoundary(main!.p.outer, rest.map((r) => ({ label: names[r.i] ?? `Polygon ${r.i + 1}`, ring: r.p.outer })));
    setNotes(warnings);
  };

  const onFile = async (f: File) => {
    try {
      const text = await f.text();
      if (/\.dxf$/i.test(f.name)) {
        const r = importDxf(text);
        if (r.layers.length > 1) setPending({ text, layers: r.layers, chosen: '' });
        else setPending(null);
        adopt(r.polygons, r.polygons.map((_, i) => `${r.polygonLayers[i]} polygon ${i + 1}`), r.warnings);
      } else {
        setPending(null);
        const r = importGeoJson(text);
        adopt(r.polygons, r.polygons.map((_, i) => `Polygon ${i + 1}`), r.warnings);
      }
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

  const sel = selection.edge !== undefined && hasSite ? selection.edge : undefined;
  const a = sel !== undefined ? ring[sel] : undefined;
  const b = sel !== undefined ? ring[(sel + 1) % ring.length] : undefined;

  return (
    <section className="panel" aria-label="Site">
      <h2>Site</h2>
      <div className="row">
        <button onClick={() => st().startDrawing()} disabled={!!drawing}>Draw boundary</button>
        {doc.mode === 'subdivision'
          ? <button onClick={() => { st().loadSampleSubdivision(); setNotes([]); }} data-testid="sample-subdivision">Sample subdivision</button>
          : <button onClick={() => { st().loadBoundary(SAMPLE_SITE); setNotes([]); }}>Sample site</button>}
        <button onClick={() => file.current?.click()}>Import file</button>
        <input ref={file} type="file" accept=".dxf,.geojson,.json" hidden data-testid="file-input"
          onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
      </div>
      <div className="row">
        <button onClick={() => st().undo()} disabled={!canUndo} title="Ctrl+Z">Undo</button>
        <button onClick={() => st().redo()} disabled={!canRedo} title="Ctrl+Shift+Z">Redo</button>
        <button onClick={() => st().fit()}>Fit</button>
        <button onClick={() => { st().run('Clear site', { boundary: [], others: [] }, `clear:${Date.now()}`); st().select({}); }} disabled={doc.boundary.length === 0}>Clear</button>
      </div>
      <label className="check"><input type="checkbox" checked={gridOn} onChange={(e) => st().setGridOn(e.target.checked)} /> Snap to grid</label>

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

      {a && b && sel !== undefined && (
        <div className="edge" data-testid="edge-editor">
          <h3>Edge {sel + 1}</h3>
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
          <p className="muted">Editing moves the end node of this edge.</p>
        </div>
      )}
      {selection.node !== undefined && hasSite && (
        <p className="muted">Node {selection.node + 1} selected. Press Delete to remove it.</p>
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
    </section>
  );
}

function commitEdge(i: number, length: number, bearing: number, oldLen: number, oldBrg: number) {
  if (!(length > 0) || !Number.isFinite(bearing)) return;
  if (Math.abs(length - oldLen) < 0.005 && Math.abs(bearing - oldBrg) < 0.05) return;
  useStore.getState().setEdgeValues(i, length, bearing);
}
