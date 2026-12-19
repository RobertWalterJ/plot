import { useState } from 'react';
import { findCrs, georefProblem, isGeoreferenced, LOCAL_CRS_ID } from '../../geo/crs.ts';
import { polygon, polygonArea } from '../../geometry/index.ts';
import { attributionFor, chooseBasemap } from '../basemap.ts';
import { sanitiseGeoref } from '../docmodel.ts';
import { crsOptions, crsTag } from '../georefTools.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';

const ha = (m2: number) => `${(m2 / 10000).toFixed(2)} ha`;

/** After a survey file is read: the coordinate system if the file does not name one, then the boundary candidates. */
export function ImportFlow({ onLocal, canLocal }: { onLocal: () => void; canLocal: boolean }) {
  const gis = useStore((s) => s.gis);
  const st = useStore.getState;
  const showRef = useUi((s) => s.showReference);
  const setShowRef = useUi((s) => s.setShowReference);
  if (!gis) return null;
  const r = gis.result;
  const options = crsOptions().filter((o) => o.id !== LOCAL_CRS_ID);
  const listed = new Set((r?.crsCandidates ?? []).map((c) => c.id));
  return (
    <section className="panel" aria-label="Import" data-testid="import-flow">
      <h2>Import: {gis.fileName}</h2>
      {gis.error && <p className="note error" data-testid="import-error">{gis.error}</p>}
      {r?.warnings.filter((w) => !/Choose one/.test(w)).map((w, i) => <p key={i} className="muted small">{w}</p>)}

      {r?.needsCrs && (
        <label className="field">
          <span>Which coordinate system is the file in?</span>
          <select value="" onChange={(e) => { if (e.target.value === LOCAL_CRS_ID) { onLocal(); return; } if (e.target.value) st().gisSetSourceCrs(e.target.value); }} data-testid="import-source-crs">
            <option value="">Choose...</option>
            {(r.crsCandidates.length > 0) && r.crsCandidates.slice(0, 6).map((c) => <option key={c.id} value={c.id}>{c.name} (fits the coordinates)</option>)}
            {options.filter((o) => !listed.has(o.id)).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            {canLocal && <option value={LOCAL_CRS_ID}>Local sketch, no coordinate system</option>}
          </select>
        </label>
      )}

      {r && !r.needsCrs && (
        <>
          <label className="field">
            <span>Project coordinate system</span>
            <select value={gis.targetCrs} onChange={(e) => st().gisSetTargetCrs(e.target.value)} data-testid="import-target-crs">
              {options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
            </select>
          </label>
          <h3>Boundary candidates</h3>
          {gis.preview?.candidates.length === 0 && <p className="muted small">No closed polygons in this file.</p>}
          <ul className="list" data-testid="candidates">
            {gis.preview?.candidates.slice(0, 8).map((c, i) => (
              <li key={c.id} onMouseEnter={() => st().gisHover(c.id)} onMouseLeave={() => st().gisHover(null)} className={gis.hover === c.id ? 'sel' : ''} data-testid="candidate" data-layer={c.layer} data-area={c.area.toFixed(3)}>
                <span>
                  <strong>{c.layer}</strong> {ha(c.area)}{i === 0 ? ', most likely' : ''}
                  <span className="muted small" style={{ display: 'block' }}>{c.reasons.join('; ')}</span>
                </span>
                <button onClick={() => st().gisUse(c.id)} data-testid="candidate-use">Use as site</button>
              </li>
            ))}
          </ul>
          <label className="check"><input type="checkbox" checked={showRef} onChange={(e) => setShowRef(e.target.checked)} data-testid="reference-toggle-import" /> Show the other survey layers as a quiet reference</label>
        </>
      )}
      <div className="row"><button onClick={() => st().gisCancel()} data-testid="import-cancel">Cancel import</button></div>
    </section>
  );
}

/** Coordinate system, survey reference, map and "Place on map", all under Site, More. */
export function CoordinatePanel() {
  const doc = useStore((s) => s.doc);
  const placeMap = useStore((s) => s.placeMap);
  const st = useStore.getState;
  const basemap = useUi((s) => s.basemap);
  const setBasemap = useUi((s) => s.setBasemap);
  const showRef = useUi((s) => s.showReference);
  const setShowRef = useUi((s) => s.setShowReference);
  const [placeCrs, setPlaceCrs] = useState('EPSG:26917');
  const [lon, setLon] = useState('-79.3841');
  const [lat, setLat] = useState('43.6534');
  const geo = isGeoreferenced(doc.georef);
  const problem = georefProblem(doc.georef);
  const chosen = chooseBasemap(basemap);
  const opts = crsOptions();
  return (
    <div data-testid="coordinate-panel">
      <label className="field">
        <span>Coordinate system</span>
        <select value={doc.georef.crs} onChange={(e) => st().setGeoref(sanitiseGeoref({ crs: e.target.value, transform: e.target.value === LOCAL_CRS_ID ? undefined : doc.georef.transform }))} data-testid="crs-select">
          {opts.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
          {!opts.some((o) => o.id === doc.georef.crs) && <option value={doc.georef.crs}>{findCrs(doc.georef.crs)?.name ?? doc.georef.crs}</option>}
        </select>
      </label>
      {problem && <p className="note error">{problem}</p>}
      {geo && !doc.georef.transform && <p className="muted small">The coordinates are small local numbers, so the site sits near the origin of this system. Use Place on map to put it on the earth.</p>}
      {doc.reference.length > 0 && (
        <label className="check"><input type="checkbox" checked={showRef} onChange={(e) => setShowRef(e.target.checked)} data-testid="reference-toggle" /> Survey reference layers ({doc.reference.reduce((n, l) => n + l.polygons.length + l.lines.length + l.points.length, 0)} features)</label>
      )}

      <h3>Map</h3>
      {!geo
        ? <p className="muted small">The map needs a coordinate system. Import a survey, or place this sketch on the map below.</p>
        : (
          <>
            <label className="check"><input type="checkbox" checked={basemap.on} onChange={(e) => setBasemap({ on: e.target.checked })} data-testid="basemap-on" /> Show the map under the plan</label>
            <label className="field"><span>Map source</span>
              <select value={basemap.provider} onChange={(e) => setBasemap({ provider: e.target.value as 'osm' | 'custom' })} data-testid="basemap-provider">
                <option value="osm">OpenStreetMap</option>
                <option value="custom">Custom XYZ tiles</option>
              </select></label>
            {basemap.provider === 'custom' && (
              <>
                <label className="field"><span>Tile URL, with {'{z}'} {'{x}'} {'{y}'}</span>
                  <input value={basemap.customUrl} onChange={(e) => setBasemap({ customUrl: e.target.value })} placeholder="https://tiles.example.org/{z}/{x}/{y}.png" data-testid="basemap-url" /></label>
                <label className="field"><span>Attribution</span>
                  <input value={basemap.customAttribution} onChange={(e) => setBasemap({ customAttribution: e.target.value })} data-testid="basemap-attribution-input" /></label>
                {chosen.problem && basemap.customUrl && <p className="note error">{chosen.problem}</p>}
              </>
            )}
            <label className="field"><span>Map opacity</span>
              <input type="range" min={0.1} max={1} step={0.05} value={basemap.opacity} onChange={(e) => setBasemap({ opacity: Number(e.target.value) })} data-testid="basemap-opacity" /></label>
            <p className="muted small">OpenStreetMap tiles are a shared community service: light use only, attribution is always shown, and nothing is requested while the map is off.</p>
          </>
        )}

      {!placeMap && (
        <>
          <h3>Place on map</h3>
          <div className="grid2">
            <label className="field"><span>System</span>
              <select value={placeCrs} onChange={(e) => setPlaceCrs(e.target.value)} data-testid="place-crs">{opts.filter((o) => o.id !== LOCAL_CRS_ID).map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select></label>
            <span />
            <label className="field"><span>Longitude</span><input type="number" step="any" value={lon} onChange={(e) => setLon(e.target.value)} data-testid="place-lon" /></label>
            <label className="field"><span>Latitude</span><input type="number" step="any" value={lat} onChange={(e) => setLat(e.target.value)} data-testid="place-lat" /></label>
          </div>
          <div className="row"><button disabled={doc.boundary.length < 3} onClick={() => st().startPlace(placeCrs, Number(lon), Number(lat))} data-testid="place-start">Place on map</button></div>
        </>
      )}
    </div>
  );
}

/** While placing: drag the site over the map, turn it with the slider, then keep or cancel. */
export function PlaceCard() {
  const p = useStore((s) => s.placeMap);
  const st = useStore.getState;
  if (!p) return null;
  return (
    <aside className="placecard machine" aria-label="Place on map" data-testid="place-card">
      <header><span>Place on map</span></header>
      <div className="body">
        <p className="muted small">Drag the site over the map. Turn it with the slider.</p>
        <label className="field"><span>Rotation {Math.round(p.rotationDeg)}{'\u00b0'}</span>
          <input type="range" min={-180} max={180} step={1} value={p.rotationDeg} onChange={(e) => st().placeRotate(Number(e.target.value))} data-testid="place-rotation" /></label>
        <div className="row">
          <button className="primary" onClick={() => st().placeDone()} data-testid="place-done">Keep this placement</button>
          <button onClick={() => st().placeCancel()} data-testid="place-cancel">Cancel</button>
        </div>
      </div>
    </aside>
  );
}

/** Attribution, always visible while the map is on. */
export function BasemapAttribution() {
  const basemap = useUi((s) => s.basemap);
  const geo = useStore((s) => isGeoreferenced((s.placeMap?.georef) ?? s.doc.georef));
  const placing = useStore((s) => !!s.placeMap);
  if (!(basemap.on || placing) || !geo) return null;
  return <div className="attribution" data-testid="basemap-attribution">{attributionFor(basemap)}</div>;
}

/** The project's coordinate system in small mono text in a corner of the canvas. */
export function CrsTag() {
  const g = useStore((s) => s.doc.georef);
  const has = useStore((s) => s.doc.boundary.length > 0);
  const step = useUi((s) => s.step);
  const mapNeedsOne = useUi((s) => s.basemap.on) && !isGeoreferenced(g);
  // Quiet by default: on the Site step, or when something needs a coordinate system and has none.
  if (!has || !(step === 1 || mapNeedsOne)) return null;
  return <div className="crs-tag" data-testid="crs-tag">{crsTag(g)}</div>;
}

/** The quiet Map toggle for the tool row. Only shown for a placed project. */
export function MapToggle() {
  const geo = useStore((s) => isGeoreferenced(s.doc.georef));
  const on = useUi((s) => s.basemap.on);
  const setBasemap = useUi((s) => s.setBasemap);
  if (!geo) return null;
  return <button role="menuitem" aria-pressed={on} onClick={() => setBasemap({ on: !on })} title="Map under the plan" data-testid="map-toggle"><span>{on ? 'Hide the map' : 'Show the map'}</span></button>;
}

export const areaHa = (ring: { x: number; y: number }[]) => ha(polygonArea(polygon(ring)));
