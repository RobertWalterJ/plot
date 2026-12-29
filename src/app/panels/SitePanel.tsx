import { useRef, useState } from 'react';
import { polygon, polygonArea, type Polygon, type Ring } from '../../geometry/index.ts';
import { importDxf } from '../../io/dxf.ts';
import { importGeoJson } from '../../io/geojson.ts';
import { bearingDeg, lengthM } from '../edges.ts';
import { EDGE_LABEL, EDGE_WHY, edgeUses, sideOfEdge, type EdgeUse } from '../../principles/siteEdges.ts';
import { housesSides } from '../siteSides.ts';
import { SAMPLE_SITE } from '../sample.ts';
import { localGeoref } from '../../geo/crs.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { readGisFile } from '../../io/gisImport.ts';
import { CoordinatePanel, ImportFlow } from './GisPanels.tsx';
import { More } from './More.tsx';
import { TopoPanel } from './TopoPanel.tsx';
import { HazardPanel } from './HazardPanel.tsx';
import { KeptPanel } from './KeptPanel.tsx';
import { AccessPanel } from './AccessPanel.tsx';
import { SurveyReviewPanel } from './SurveyPanels.tsx';
import { readSurveyEntities } from '../../survey/dxfEntities.ts';
import { reviewSurvey } from '../../survey/review.ts';
import { newSurveyState } from '../../survey/state.ts';
import { reviewPdfBytes } from '../pdfSurvey.ts';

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
    setNotes([...warnings, ...(main!.p.holes.length ? [`This boundary has ${main!.p.holes.length === 1 ? 'a hole' : `${main!.p.holes.length} holes`} in it, which Plot cannot leave out of a site yet. The land inside counts as part of the site.`] : [])]);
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
        // A local sketch keeps the file's coordinates as they are, so the constraints do too.
        const review = reviewSurvey({ entities: readSurveyEntities(l.text).entities });
        if (review.constraints.length) st().setSurvey(newSurveyState(l.name, 'dxf', review.constraints));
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
      if (/\.pdf$/i.test(f.name) || (bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46)) {
        // A PDF survey: no linework to read, only text to list for the person to trace or confirm.
        setNotes([]);
        setPending(null);
        const r = await reviewPdfBytes(bytes);
        st().setPdfReview(f.name, r);
        useUi.getState().showToast(r.status === 'no-text' ? 'No text found in this PDF' : `${r.items.length} possible constraints found in the PDF`);
        return;
      }
      const src = await readGisFile(f.name, bytes);
      legacy.current = /\.(dxf|json|geojson)$/i.test(f.name) ? { name: f.name, text: new TextDecoder().decode(bytes) } : null;
      setNotes([]);
      setPending(null);
      // A DXF is also read for survey and title constraints, in the file's own coordinates; they move with the boundary choice.
      const review = src.format === 'dxf' ? reviewSurvey({ entities: readSurveyEntities(legacy.current!.text).entities }) : null;
      st().gisStart(f.name, src, review);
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

  const input = (
    <input ref={file} type="file" accept=".dxf,.geojson,.json,.zip,.gpkg,.pdf" hidden data-testid="file-input"
      onChange={(e) => { const f = e.target.files?.[0]; if (f) void onFile(f); e.target.value = ''; }} />
  );
  const loadSub = () => { st().setMode('subdivision'); st().loadSampleSubdivision(); setNotes([]); useUi.getState().setStep(3); };
  const loadParking = () => { st().setMode('parking'); st().loadBoundary(SAMPLE_SITE); setNotes([]); useUi.getState().setStep(3); };
  /** Nothing to show yet: one Start card, the only place the first actions live. */
  const starting = !hasSite && !drawing && !gis;

  return (
    <section className="panel" aria-label={starting ? 'Start' : 'Site'} data-testid={starting ? 'empty-state' : undefined}>
      {gis && <ImportFlow onLocal={importLocal} canLocal={!!legacy.current} />}
      {starting ? (
        <>
          <div className="stack">
            <button className="primary" onClick={() => st().startDrawing()} data-testid="empty-draw">Draw a boundary</button>
            <button onClick={() => file.current?.click()} data-testid="empty-import">Import DXF or GeoJSON</button>
            <button onClick={loadSub} data-testid="empty-sample" aria-label="Try a sample subdivision, 10 hectares with four streets">Try a sample subdivision</button>
          </div>
          <p className="links">
            <button className="link" onClick={loadParking} data-testid="empty-parking" aria-label="Sample parking lot, about 1 hectare">Sample parking lot</button>
            <span aria-hidden="true"> / </span>
            <button className="link" onClick={() => useUi.getState().setYieldOpen(true, 'quick')} data-testid="empty-quick-yield">Quick yield</button>
          </p>
          {doc.ground && <p className="note" data-testid="ground-without-site">Existing ground is loaded ({doc.ground.fileName}). Draw the boundary over it, then press T to see the terrain.</p>}
          <p className="muted small">Ctrl+K opens every command.</p>
          {input}
          <input type="file" accept=".dxf,.csv,.txt,.tif,.tiff" hidden data-testid="topo-input" aria-hidden="true" tabIndex={-1}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void f.arrayBuffer().then((b) => st().importTopo(f.name, new Uint8Array(b))); e.target.value = ''; }} />
        </>
      ) : (
        <>
          <h2>Site</h2>
          <dl className="facts">
            <dt>Area</dt>
            <dd data-testid="site-area" data-m2={hasSite ? areaOf(ring).toFixed(1) : ''}>{hasSite ? ha(areaOf(ring)) : 'No site yet'}</dd>
          </dl>
          <div className="row">
            <button onClick={() => st().startDrawing()} disabled={!!drawing} data-testid="draw-boundary">Draw again</button>
            <button onClick={() => file.current?.click()} data-testid="import-file">Import file</button>
            <button onClick={() => { st().run('Clear site', { boundary: [], others: [] }, `clear:${Date.now()}`); st().select({}); }} disabled={doc.boundary.length === 0} data-testid="clear-site">Clear</button>
            {input}
          </div>
        </>
      )}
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

      {selection.node !== undefined && hasSite && (
        <p className="muted small">Node {selection.node + 1} selected. Press Delete to remove it.</p>
      )}

      {doc.survey && <SurveyReviewPanel />}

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
      {hasSite && <TopoPanel />}
      {hasSite && !gis && <HazardPanel />}
      {hasSite && !gis && <KeptPanel />}
      {hasSite && !gis && <AccessPanel />}
      {hasSite && <More id="samples" label="Load a sample">
        <div className="row">
          <button onClick={loadSub} data-testid="sample-subdivision" aria-label="Load the sample subdivision, replacing this site">Sample subdivision</button>
          <button onClick={loadParking} data-testid="sample-site" aria-label="Load the sample parking lot, replacing this site">Sample parking lot</button>
        </div>
      </More>}
      {hasSite && <More id="site" label="Coordinates, grid and map">
        <label className="check"><input type="checkbox" checked={gridOn} onChange={(e) => st().setGridOn(e.target.checked)} data-testid="snap-grid" /> Snap to grid</label>
        <CoordinatePanel />
      </More>}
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
      <label className="check"><input type="checkbox" checked={housesSides(doc).includes(sel)} onChange={(e) => useStore.getState().setBesideHouses(sel, e.target.checked)} data-testid="edge-houses" /> Existing houses beside this edge</label>
      <p className="muted small">The largest lots of the mix go there, and shops, apartments and stacked townhouses keep a row of lots away.</p>
      <EdgeUseField edge={sel} />
    </div>
  );
}

/** What homes do along a side of the site (SPEC 6.13), with the reason beside the choice. */
function EdgeUseField({ edge }: { edge: number }) {
  const boundary = useStore((s) => s.doc.boundary), edges = useStore((s) => s.doc.edges), lanes = useStore((s) => s.doc.principles.lanes.on);
  const side = sideOfEdge(boundary, edge), use = edgeUses(boundary, edges)[side]?.use ?? 'back';
  return (
    <>
      <label className="field">
        <span>Homes along this side</span>
        <select value={use} data-testid="edge-use" onChange={(e) => useStore.getState().setEdge(side, e.target.value as EdgeUse)}>
          {(Object.keys(EDGE_LABEL) as EdgeUse[]).map((u) => <option key={u} value={u}>{EDGE_LABEL[u]}</option>)}
        </select>
      </label>
      <p className="muted small" data-testid="edge-why">{EDGE_WHY[use]} {use === 'face' && !lanes ? 'Rear lanes are off: turn them on for this choice to work.' : ''}</p>
      {use !== 'back' && <p className="muted small">It shapes the Grid layout round main streets you have fixed, the next time streets are drawn.</p>}
    </>
  );
}

function commitEdge(i: number, length: number, bearing: number, oldLen: number, oldBrg: number) {
  if (!(length > 0) || !Number.isFinite(bearing)) return;
  if (Math.abs(length - oldLen) < 0.005 && Math.abs(bearing - oldBrg) < 0.05) return;
  useStore.getState().setEdgeValues(i, length, bearing);
}
