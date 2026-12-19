import { centroid, polygonArea, type Pt } from '../../geometry/index.ts';
import { lineLength } from '../../geometry/index.ts';
import type { ProgramKind } from '../../core/zones.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { worldToScreen } from '../draw.ts';
import { DEFAULTS } from '../defaults.ts';
import { loadCombined, roadClasses } from '../rulesets.ts';
import { freeEnds } from '../streets.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { LotDetail } from './LotDetail.tsx';
import { MassingDetail } from './MassingDetail.tsx';
import { EdgeEditor } from './SitePanel.tsx';
import { LimitBar } from './LimitBar.tsx';
import { ZonePanel, PROGRAM_LABELS } from './ZonePanel.tsx';
import { LotGradingFields, Preliminary, SpotFields } from './GradingPanels.tsx';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString());
const BLOCK_PROGRAMS: ProgramKind[] = ['lot_fabric', 'surface_parking', 'open_space', 'swm_facility', 'manual'];

type Kind = 'lot' | 'massing' | 'remnant' | 'stall' | 'street' | 'edge' | 'block' | 'spot';

/** A small machine card next to whatever is selected, with its key numbers and a Details button. */
export function SelectionCard() {
  const selection = useStore((s) => s.selection);
  const doc = useStore((s) => s.doc);
  const view = useStore((s) => s.view);
  const viewport = useStore((s) => s.viewport);
  const sub = useStore((s) => s.sub);
  const gen = useStore((s) => s.gen);
  const optionIndex = useStore((s) => s.optionIndex);
  const select = useStore((s) => s.select);
  const setDetails = useUi((s) => s.setDetails);
  const viewId = useUi((s) => s.view);
  const grade = useStore((s) => s.grade);
  const st = useStore.getState;

  const fabric = sub.fabric;
  const lot = selection.lot ? fabric?.lots.find((l) => l.id === selection.lot) : undefined;
  const massing = selection.massing !== undefined ? fabric?.massings[selection.massing] : undefined;
  const remnant = selection.remnant !== undefined ? fabric?.remnants[selection.remnant] : undefined;
  const layout = gen.result?.options[optionIndex];
  const stall = selection.stall ? layout?.stalls.find((x) => x.id === selection.stall) : undefined;
  const street = selection.street ? doc.streets.find((x) => x.id === selection.street) : undefined;
  const block = selection.zone && selection.zone !== doc.zones.id ? doc.zones.children.find((c) => c.id === selection.zone) : undefined;
  const spot = selection.spot !== undefined ? grade.run?.result?.spotElevations[selection.spot] : undefined;
  const hasEdge = selection.edge !== undefined && doc.boundary.length >= 3;

  let kind: Kind | null = null;
  let anchor: Pt | null = null;
  if (spot && viewId === 'grading') { kind = 'spot'; anchor = spot; }
  else if (lot) { kind = 'lot'; anchor = centroid(lot.polygon.outer); }
  else if (massing) { kind = 'massing'; anchor = centroid(massing.polygon.outer); }
  else if (remnant) { kind = 'remnant'; anchor = centroid(remnant.polygon.outer); }
  else if (stall) { kind = 'stall'; anchor = centroid(stall.ring); }
  else if (street) { kind = 'street'; anchor = street.points[Math.floor(street.points.length / 2)] ?? null; }
  else if (hasEdge) {
    const a = doc.boundary[selection.edge!]!, b = doc.boundary[(selection.edge! + 1) % doc.boundary.length]!;
    kind = 'edge'; anchor = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  } else if (block) { kind = 'block'; anchor = centroid(block.geometry.outer); }
  if (!kind || !anchor) return null;

  const s = worldToScreen(anchor, view);
  const left = Math.min(Math.max(8, s.x + 16), Math.max(8, viewport.w - 248));
  const tall = viewId === 'grading' && (kind === 'lot' || kind === 'spot');
  const top = Math.min(Math.max(8, s.y - 24), Math.max(8, viewport.h - (tall ? 500 : 220)));
  const hasDetails = kind === 'lot' || kind === 'massing' || kind === 'remnant' || kind === 'block';

  const title = kind === 'spot' ? 'Spot elevation' : kind === 'lot' ? `Lot ${lot!.number}` : kind === 'massing' ? `Apartments ${massing!.id}` : kind === 'remnant' ? 'Remnant' : kind === 'stall' ? 'Stall'
    : kind === 'street' ? `Street ${doc.streets.findIndex((x) => x.id === street!.id) + 1}` : kind === 'edge' ? `Edge ${selection.edge! + 1}` : block!.name;

  return (
    <aside className="selcard machine" style={{ left, top }} aria-label="Selection" data-testid="selection-card" data-kind={kind}>
      <header><span>{title}</span><button onClick={() => select({})} aria-label="Deselect" data-testid="selection-close">Esc</button></header>
      <div className="body">
        {kind === 'lot' && (
          <>
            {lot!.requirements.frontage
              ? <LimitBar label="Frontage" value={Math.round(lot!.frontage * 100) / 100} limit={lot!.requirements.frontage.value} unit="m" comparator={lot!.requirements.frontage.comparator} valueTestId="lot-frontage" />
              : <dl className="facts"><dt>Frontage</dt><dd data-testid="lot-frontage">{fmt(lot!.frontage)} m</dd></dl>}
            {lot!.requirements.area && <LimitBar label="Area" value={Math.round(lot!.area * 10) / 10} limit={lot!.requirements.area.value} unit="m2" comparator={lot!.requirements.area.comparator} />}
            <dl className="facts">
              <dt>Type</dt><dd>{lot!.typology}</dd>
              <dt>Depth</dt><dd>{fmt(lot!.depth)} m</dd>
              <dt>Units</dt><dd>{lot!.units}</dd>
              <dt>Status</dt><dd>{lot!.status === 'pass' ? 'Plain (passes)' : 'Cross-hatch (relief)'}</dd>
            </dl>
            {viewId === 'grading' && <><LotGradingFields lotId={lot!.id} /><Preliminary /></>}
            {lot!.violations[0] && <div className="row"><button onClick={() => useUi.getState().setWhy({ kind: 'violation', violation: lot!.violations[0]! })} data-testid="lot-why">Why</button></div>}
          </>
        )}
        {kind === 'spot' && <><SpotFields index={selection.spot!} /><Preliminary /></>}
        {kind === 'massing' && (
          <dl className="facts">
            <dt>Storeys</dt><dd data-testid="massing-storeys">{massing!.storeys}</dd>
            <dt>Units</dt><dd>{massing!.units}</dd>
            <dt>Height</dt><dd>{fmt(massing!.height)} m</dd>
            <dt>FSI</dt><dd>{fmt(massing!.fsi)}</dd>
          </dl>
        )}
        {kind === 'remnant' && (
          <>
            <dl className="facts"><dt>Area</dt><dd>{fmt(polygonArea(remnant!.polygon))} m{'\u00b2'}</dd></dl>
            <p className="small" data-testid="remnant-reason">{remnant!.reason}</p>
          </>
        )}
        {kind === 'stall' && (
          <dl className="facts">
            <dt>Kind</dt><dd>{stall!.kind === 'standard' ? 'Standard' : stall!.kind === 'accessible-a' ? 'Accessible A' : 'Accessible B'}</dd>
            <dt>Angle</dt><dd>{fmt(stall!.angle)}{'\u00b0'}</dd>
            <dt>Id</dt><dd>{stall!.id}</dd>
          </dl>
        )}
        {kind === 'street' && <StreetBody id={street!.id} />}
        {kind === 'edge' && <EdgeEditor />}
        {kind === 'block' && (
          <>
            <dl className="facts">
              <dt>Area</dt><dd>{fmt(polygonArea(block!.geometry))} m{'\u00b2'}</dd>
              <dt>Lots</dt><dd>{fabric?.lots.filter((l) => l.blockId === block!.id).length ?? 0}</dd>
            </dl>
            <label className="field"><span>Program</span>
              <select value={block!.program?.kind ?? 'none'} onChange={(e) => st().assignProgram(block!.id, e.target.value === 'none' ? null : (e.target.value as ProgramKind))} data-testid="card-program">
                <option value="none">Unassigned</option>
                {BLOCK_PROGRAMS.map((p) => <option key={p} value={p}>{PROGRAM_LABELS[p]}</option>)}
              </select>
            </label>
          </>
        )}
        {hasDetails && <div className="row"><button onClick={() => setDetails(true)} data-testid="selection-details">Details</button></div>}
      </div>
    </aside>
  );
}

function StreetBody({ id }: { id: string }) {
  const doc = useStore((s) => s.doc);
  const roads = useStore((s) => s.sub.roads);
  const st = useStore.getState;
  const street = doc.streets.find((x) => x.id === id);
  if (!street) return null;
  const classes = roadClasses(defaultPresetIds(doc));
  const road = roads?.roads.find((r) => r.id === id);
  const width = road?.width;
  const corner = street.corner ?? DEFAULTS.cornerRadius;
  const canBulb = (() => { try { return loadCombined(defaultPresetIds(doc)).rules.has('road.culdesac.radius.streetline'); } catch { return false; } })();
  const free = freeEnds(street, roads, doc.boundary);
  return (
    <>
      <dl className="facts">
        <dt>Length</dt><dd>{Math.round(road?.length ?? lineLength(street.points))} m</dd>
        <dt>ROW</dt><dd>{width === undefined ? '' : `${fmt(width)} m`}</dd>
      </dl>
      <label className="field"><span>Corner radius (m)</span>
        <input type="number" min={0} max={500} step={1} value={corner} onChange={(e) => st().setStreetProps(street.id, { corner: Math.max(0, Number(e.target.value) || 0) })} data-testid="card-street-radius" />
      </label>
      <label className="check" title={canBulb ? 'A turning circle sized by the road standards' : 'The selected road standards have no turning circle size'}>
        <input type="checkbox" checked={!!street.culDeSac} disabled={!canBulb || (!free && !street.culDeSac)} onChange={(e) => st().setStreetProps(street.id, { culDeSac: e.target.checked })} data-testid="card-street-culdesac" /> Cul-de-sac end
      </label>
      {!canBulb && <p className="muted small">Choose road standards with a turning circle (such as Toronto DIPS) to use a cul-de-sac end.</p>}
      <label className="field"><span>Class</span>
        <select value={street.roadClass} onChange={(e) => st().setStreetClass(e.target.value)} data-testid="card-street-class">
          {classes.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
      </label>
      <div className="row"><button onClick={() => st().deleteSelectedStreet()} data-testid="card-delete-street">Delete street</button></div>
    </>
  );
}

/** The full table for what is selected: a floating card with the existing detail panels. */
export function DetailsCard() {
  const open = useUi((s) => s.detailsOpen);
  const setDetails = useUi((s) => s.setDetails);
  const selection = useStore((s) => s.selection);
  const sub = useStore((s) => s.sub);
  const hasThing = !!selection.lot || selection.massing !== undefined || selection.remnant !== undefined || (!!selection.zone && !selection.street);
  if (!open || !hasThing) return null;
  const fabric = sub.fabric;
  const isMassing = selection.massing !== undefined && !!fabric?.massings[selection.massing];
  const isLotOrRemnant = !!selection.lot || selection.remnant !== undefined;
  return (
    <aside className="details machine" aria-label="Details" data-testid="details-card">
      <header><span>Details</span><button onClick={() => setDetails(false)} aria-label="Close details" data-testid="details-close">Close</button></header>
      <div className="body">
        {isMassing ? <MassingDetail /> : isLotOrRemnant ? <LotDetail /> : <ZonePanel />}
      </div>
    </aside>
  );
}
