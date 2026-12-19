import { useMemo, useState } from 'react';
import { sheetSize, type Orientation, type SheetSize } from '../../io/pdfWrite.ts';
import { downloadBytes } from '../download.ts';
import { exportSourceFrom } from '../exportAction.ts';
import { gisFile, lonLatAvailable, type GisKind } from '../exportGis.ts';
import { EXPORT_SCALES, SHEETS, buildExport, exportFile, type ExportKind, type ExportSource } from '../exportPlan.ts';
import { sheetFile } from '../sheetViews.ts';
import { useStore } from '../store.ts';
import { useFormalSheet } from '../useSheet.ts';

const mm = (n: number) => `${Math.round(n)} mm`;

export function ExportPanel() {
  const doc = useStore((s) => s.doc);
  const sub = useStore((s) => s.sub);
  const gen = useStore((s) => s.gen);
  const optionIndex = useStore((s) => s.optionIndex);
  const settings = useStore((s) => s.exportSettings);
  const set = useStore((s) => s.setExportSettings);
  const [error, setError] = useState('');

  const subdivision = doc.mode === 'subdivision';
  const layout = gen.result?.options[optionIndex] ?? null;
  const busy = subdivision ? !!sub.fabricStale || sub.status === 'running' : gen.status === 'running';

  const source = useMemo<ExportSource | null>(() => exportSourceFrom(doc, sub.roads, sub.fabric, layout), [doc, sub.roads, sub.fabric, layout]);

  const plan = useMemo(() => {
    if (!source) return null;
    try { return buildExport(source, settings); } catch (e) { return e instanceof Error ? e.message : String(e); }
  }, [source, settings]);

  const formal = useFormalSheet();
  const sheet = formal && formal.error === undefined ? formal : null;
  const ready = !!source && typeof plan === 'object' && plan !== null && !busy && (!formal || !!sheet);
  const go = (kind: ExportKind) => {
    if (!source || !plan || typeof plan === 'string') return;
    try {
      const f = sheet && (kind === 'dxf' || kind === 'pdf' || kind === 'geojson') ? sheetFile(kind, sheet) : exportFile(kind, source, settings, plan);
      downloadBytes(f.name, f.data, f.mime);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const goGis = async (kind: GisKind) => {
    if (!source) return;
    try {
      const f = await gisFile(kind, doc, source);
      downloadBytes(f.name, f.data, f.mime);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  const size = sheetSize(settings.sheet, settings.orientation);
  const t = settings.title;

  return (
    <section className="panel" aria-label="Export" data-testid="export-panel">
      <h2>Export</h2>
      {sheet ? <p className="muted small" data-testid="export-sheet-note">DXF, PDF and GeoJSON are of the sheet shown, at its own size and scale.</p> : <>
      <div className="grid2">
        <label className="field"><span>Sheet</span>
          <select value={settings.sheet} onChange={(e) => set({ sheet: e.target.value as SheetSize })} data-testid="export-sheet">{SHEETS.map((s) => <option key={s} value={s}>{s}</option>)}</select></label>
        <label className="field"><span>Orientation</span>
          <select value={settings.orientation} onChange={(e) => set({ orientation: e.target.value as Orientation })} data-testid="export-orientation"><option value="landscape">Landscape</option><option value="portrait">Portrait</option></select></label>
        <label className="field"><span>Plan scale</span>
          <select value={settings.scale ?? ''} onChange={(e) => set({ scale: e.target.value === '' ? null : Number(e.target.value) })} data-testid="export-scale-select">
            <option value="">Best fit for the sheet</option>
            {EXPORT_SCALES.map((s) => <option key={s} value={s}>1:{s}</option>)}
          </select></label>
      </div>
      {plan && typeof plan === 'object' && (
        <p className={plan.fit.fits ? 'muted small' : 'note error'} data-testid="export-fit" data-fits={plan.fit.fits ? '1' : '0'}>
          <span data-testid="export-scale">1:{plan.scale}</span>{plan.auto ? ' (best fit)' : ''} on {settings.sheet} {settings.orientation} ({mm(size.w)} by {mm(size.h)}).{' '}
          {plan.fit.fits
            ? `The drawing takes ${mm(plan.fit.widthMm)} by ${mm(plan.fit.heightMm)} of ${mm(plan.fit.availW)} by ${mm(plan.fit.availH)} available, so it fits.`
            : `Warning: the drawing needs ${mm(plan.fit.widthMm)} by ${mm(plan.fit.heightMm)} but only ${mm(plan.fit.availW)} by ${mm(plan.fit.availH)} is available. Choose a smaller scale or a larger sheet.`}
        </p>
      )}
      </>}
      {typeof plan === 'string' && <p className="note error">{plan}</p>}
      {!source && <p className="muted small">{subdivision ? 'Load a site and assign lot fabric to a block to draft a plan.' : 'Load a site with a parking layout to draft a plan.'}</p>}

      <h3>Title block</h3>
      <p className="muted small">Left blank, each field prints a generic placeholder.</p>
      <div className="grid2">
        <label className="field"><span>Project title</span><input value={t.project} placeholder="Project title" onChange={(e) => set({ title: { project: e.target.value } })} data-testid="export-project" /></label>
        <label className="field"><span>Drawn by</span><input value={t.drawnBy} placeholder="Drawn by" onChange={(e) => set({ title: { drawnBy: e.target.value } })} /></label>
        <label className="field"><span>Date</span><input value={t.date} placeholder="YYYY-MM-DD" onChange={(e) => set({ title: { date: e.target.value } })} /></label>
        <label className="field"><span>Sheet number</span><input value={t.sheet} placeholder="1 of 1" onChange={(e) => set({ title: { sheet: e.target.value } })} /></label>
      </div>

      <div className="row">
        <button disabled={!ready} onClick={() => go('dxf')} data-testid="export-dxf">DXF</button>
        <button disabled={!ready} onClick={() => go('pdf')} data-testid="export-pdf">PDF</button>
        <button disabled={!ready} onClick={() => go('geojson')} data-testid="export-geojson">GeoJSON</button>
        {subdivision ? (
          <>
            <button disabled={!ready} onClick={() => go('csv-schedule')} data-testid="export-csv-schedule">CSV schedule</button>
            <button disabled={!ready} onClick={() => go('csv-lots')} data-testid="export-csv-lots">CSV lot table</button>
          </>
        ) : <button disabled={!ready} onClick={() => go('csv-stats')} data-testid="export-csv-stats">CSV statistics</button>}
      </div>
      <h3>GIS</h3>
      <div className="row">
        <button disabled={!ready} onClick={() => void goGis('gpkg')} data-testid="export-gpkg">GeoPackage</button>
        <button disabled={!ready} onClick={() => void goGis('shp')} data-testid="export-shp">Shapefiles (zip)</button>
        <button disabled={!ready || !lonLatAvailable(doc)} onClick={() => void goGis('geojson-lonlat')} data-testid="export-geojson-lonlat">GeoJSON lon/lat</button>
      </div>
      <p className="muted small" data-testid="gis-note">{lonLatAvailable(doc) ? 'Layers are written in the project coordinate system, styled for QGIS.' : 'This project has no coordinate system, so longitude and latitude are off. Choose one under Site, More.'}</p>
      {busy && source && <p className="muted small">Waiting for the layout to finish.</p>}
      {error && <p className="note error">{error}</p>}
      <p className="muted small">Drawings are in the site{'\u2019'}s own metre coordinates. A plan to submit needs a surveyor{'\u2019'}s base and your own checks.</p>
    </section>
  );
}
