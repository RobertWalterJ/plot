import { planBlocks } from '../../principles/planNames.ts';
import { streetLabel } from '../streetFaults.ts';
import { toFix } from '../lotEdits.ts';
import { editable, undecided } from '../../generators/lots/hand.ts';
import { LotActions } from './LotActions.tsx';
import { decisionOf } from '../decisionMarks.ts';
import { DecisionField } from './DecisionField.tsx';
import { BlockAmenity } from './BlockAmenity.tsx';
import { BlockBuilding, GarageFacts } from './BlockBuilding.tsx';
import { BlockParking } from './BlockParking.tsx';
import { BlockMix } from './BlockMix.tsx';
import { BlockPlanting } from './BlockPlanting.tsx';
import { BlockTurning } from './BlockTurning.tsx';
import { BlockServices } from './BlockServices.tsx';
import { BlockWaste } from './BlockWaste.tsx';
import { centroid, polygonArea, type Pt } from '../../geometry/index.ts';
import { lineLength } from '../../geometry/index.ts';
import type { ProgramKind } from '../../core/zones.ts';
import { defaultPresetIds } from '../docmodel.ts';
import { worldToScreen } from '../draw.ts';
import { cardRect } from '../drawGrading.ts';
import { DEFAULTS } from '../defaults.ts';
import { deepLot } from '../planEvaluation.ts';
import { className, loadCombined, loadTown, roadClasses, townOf } from '../rulesets.ts';
import { planParks } from '../parksPlan.ts';
import { routeStreets, sectionFor, streetChecks } from '../streetModel.ts';
import { freeEnds } from '../streets.ts';
import { useStore } from '../store.ts';
import { WidthField } from './WidthField.tsx';
import { ClosureField } from './ClosureField.tsx';
import { BLOCK_USES, type BlockUse } from '../../principles/blocks.ts';
import { MAIN_ROW_ID } from '../../principles/mainRows.ts';
import { housesOf } from '../../principles/houses.ts';
import { BLOCK_LABELS } from '../brief.ts';
import { useUi } from '../uiStore.ts';
import { LotDetail } from './LotDetail.tsx';
import { MassingDetail } from './MassingDetail.tsx';
import { EdgeEditor } from './SitePanel.tsx';
import { GapDiagnosis, LocalRedesign } from './LocalRedesign.tsx';
import { LimitBar } from './LimitBar.tsx';
import { ZonePanel, PROGRAM_LABELS } from './ZonePanel.tsx';
import { LotGradingFields, Preliminary, SpotFields } from './GradingPanels.tsx';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : (Math.round(n * 100) / 100).toString());
const BLOCK_PROGRAMS: ProgramKind[] = ['lot_fabric', 'surface_parking', 'open_space', 'swm_facility', 'manual'];

type Kind = 'lot' | 'massing' | 'remnant' | 'stall' | 'street' | 'edge' | 'block' | 'spot';

/** Where the card stands beside a drawn drive: from the right and the top, on a screen at least this wide (px). */
const DOCK = { width: 250, top: 70, from: 900 };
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
  const detailsOpen = useUi((s) => s.detailsOpen);
  const viewId = useUi((s) => s.view);
  const grade = useStore((s) => s.grade);
  const st = useStore.getState;

  const fabric = sub.fabric;
  const lot = selection.lot ? fabric?.lots.find((l) => l.id === selection.lot) : undefined;
  const massing = selection.massing !== undefined ? fabric?.massings[selection.massing] : undefined;
  const docked = useUi((x) => !!x.turn?.shown);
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
  const tall = viewId === 'grading' && (kind === 'lot' || kind === 'spot');
  // While a vehicle's drive is drawn on the block, the card stands at the side so the drive can be seen.
  const { x: left, y: top } = kind === 'remnant' && (docked || undecided(remnant!)) && viewport.w > DOCK.from ? { x: viewport.w - DOCK.width, y: DOCK.top } : cardRect(s, viewport, tall);
  const hasDetails = kind === 'lot' || kind === 'massing' || kind === 'remnant' || kind === 'block';

  const placed = remnant?.planned ? fabric?.placed?.find((b) => b.id === remnant.planned) : undefined;
  const number = kind === 'remnant' ? planBlocks(fabric!, sub.roads?.remnants).find((b) => b.of === 'remnant' && b.at === selection.remnant)?.number : undefined;
  const work = kind === 'lot' ? fabric?.liveWork?.find((x) => x.lot === lot!.id) : undefined;
  const deep = kind === 'lot' && lot ? deepLot(lot, useStore.getState().doc, (fabric?.designs ?? []).flatMap((d) => d.land)) : null;
  const house = kind === 'lot' && fabric ? housesOf(fabric.lots).houses.find((h) => h.lot === lot!.id) : undefined;
  const title = kind === 'spot' ? 'Spot elevation' : kind === 'lot' ? `Lot ${lot!.number}` : kind === 'massing' ? `Apartments ${massing!.id}` : kind === 'remnant' ? placed?.label ?? (undecided(remnant!) ? 'Undecided land' : 'Block') : kind === 'stall' ? 'Stall'
    : kind === 'street' ? streetLabel(doc.streets, street!.id) : kind === 'edge' ? `Edge ${selection.edge! + 1}` : block!.name;

  return (
    <aside className={`selcard machine${hasDetails && detailsOpen ? ' wide' : ''}`} style={{ left, top, maxHeight: `max(260px, calc(100% - ${Math.round(top) + 8}px))` }} aria-label="Selection" data-testid="selection-card" data-kind={kind}>
      <header><span>{title}</span><button onClick={() => select({})} aria-label="Close and deselect" title="Close (Esc)" data-testid="selection-close">{'\u00d7'}</button></header>
      <div className="body">
        {kind === 'lot' && (
          <>
            {lot!.requirements.frontage
              ? <LimitBar label="Frontage" value={Math.round(lot!.frontage * 100) / 100} limit={lot!.requirements.frontage.value} unit="m" comparator={lot!.requirements.frontage.comparator} valueTestId="lot-frontage" />
              : <dl className="facts"><dt>Frontage</dt><dd data-testid="lot-frontage">{fmt(lot!.frontage)} m</dd></dl>}
            {lot!.requirements.area && <LimitBar label="Area" value={Math.round(lot!.area * 10) / 10} limit={lot!.requirements.area.value} unit="m2" comparator={lot!.requirements.area.comparator} />}
            <dl className="facts">
              <dt>Type</dt><dd>{lot!.typology === MAIN_ROW_ID ? 'Main street row' : lot!.typology}</dd>
              {work && <><dt>Live-work</dt><dd data-testid="card-work">{Math.round(work.floor)} m{'\u00b2'} work space</dd></>}
              <dt>Depth</dt><dd>{fmt(lot!.depth)} m</dd>
              {deep && <><dt>Past the depth wanted</dt><dd data-testid="card-past">{Math.round(deep.past).toLocaleString('en-CA')} m{'\u00b2'}{deep.chosen ? ', as you chose' : deep.room ? `, the area of ${deep.room} more ${deep.room === 1 ? 'lot' : 'lots'} of this type` : ''}</dd></>}
              {lot!.status !== 'action' && <><dt>House</dt><dd data-testid="card-house">{house ? `${house.width.toFixed(1)} x ${house.depth.toFixed(1)} m` : 'No plan fits'}</dd></>}
              <dt>Units</dt><dd>{lot!.units}</dd>
              <dt>Status</dt><dd>{lot!.status === 'pass' ? 'Plain (passes)' : lot!.accepted ? 'Accepted as it is' : toFix(lot!) ? 'Red (to fix)' : 'Cross-hatch (relief)'}</dd>
            </dl>
            {viewId === 'grading' ? <><LotGradingFields lotId={lot!.id} /><Preliminary /></> : <LotActions of={{ lot: lot!.id }} lot={lot!} />}{viewId !== 'grading' && (lot!.review || lot!.depth > (useStore.getState().doc.maxLotDepth ?? DEFAULTS.maxLotDepth)) && <LocalRedesign piece={lot!.id} />}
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
            <dl className="facts">{number !== undefined && <><dt>Block</dt><dd data-testid="card-block-number">{number}</dd></>}<dt>Area</dt><dd>{Math.round(polygonArea(remnant!.polygon)).toLocaleString('en-CA')} m{'\u00b2'}</dd>
              {placed?.homesOpen && <><dt>Homes</dt><dd data-testid="card-homes">Not decided</dd></>}
              {placed && (placed.homes > 0 || placed.homesAsked) && <><dt>Homes</dt><dd data-testid="card-homes">{placed.homes}{placed.homesAsked ? ` of ${placed.homesAsked} asked` : ''}</dd></>}
              {placed && placed.floor > 0 && <><dt>Shop floor</dt><dd>{Math.round(placed.floor)} m{'\u00b2'}</dd></>}
              {placed && placed.students > 0 && <><dt>Students</dt><dd>{placed.students}</dd></>}
            </dl>
            {!placed && undecided(remnant!) && <><p className="small" data-testid="card-cause">{remnant!.reason}</p>{polygonArea(remnant!.polygon) >= 20 && <GapDiagnosis piece={selection.remnant!} />}{(remnant!.could === 'park' || remnant!.could === 'landscape') && <div className="row"><button onClick={() => useStore.getState().parkFromPiece(selection.remnant!)} data-testid="piece-to-park">Make it a park</button><span className="muted small">It then counts as a park on the block list.</span></div>}<LocalRedesign piece={selection.remnant!} />{editable(remnant!) ? <LotActions of={{ piece: selection.remnant! }} /> : <p className="small muted">It runs all the way round other land, so it cannot be cut or combined by hand as one piece.</p>}</>}
            {placed?.estimated && <p className="muted small">{placed.plan || placed.town || placed.shops || placed.flats ? 'Worked out from the block layout.' : 'Estimated from the block size.'} Enter your own figures in the block list.</p>}
            {placed?.town && (
              <div data-testid="card-town">
                <dl className="facts">
                  <dt>Rows</dt><dd>{placed.town.rows.length}</dd>
                  <dt>Visitor spaces</dt><dd>{placed.town.visitors} of {placed.town.visitorsNeeded}</dd>
                  {placed.town.shared && <><dt>Homes on walkways</dt><dd data-testid="walkway-homes">{placed.town.shared.homes}</dd><dt>Shared parking</dt><dd>{placed.town.shared.spaces} spaces, {placed.town.shared.underground ? 'underground' : 'surface'}</dd></>}
                  <dt>Shared green</dt><dd>{Math.round(placed.town.greenArea)} m{'\u00b2'}</dd>
                </dl>
                {placed.homesAsked && <p className="small">{placed.mix ? 'The buildings' : 'The rows'} drawn hold {placed.homes} homes, fewer than the {placed.homesAsked} you entered.</p>}
                {(placed.town.shared || placed.town.moreUnderground) && (
                  <label className="field"><span>Parking for homes on walkways</span>
                    <select value={st().doc.planned.find((p) => p.id === placed.id)?.parking?.level ?? ''} data-testid="walkway-parking" onChange={(e) => st().setPlannedParking(placed.id, { level: (e.target.value || undefined) as 'underground' | undefined })}>
                      <option value="">Plot decides</option><option value="surface">Shared surface spaces</option><option value="underground">Underground</option>
                    </select>
                  </label>
                )}
                <GarageFacts id={placed.id} garage={placed.town.garage} more={placed.town.moreUnderground} />
                {placed.town.notes.map((n) => <p className="small" key={n}>{n}</p>)}
              </div>
            )}
            {placed?.walk && (placed.walk.gaps.length
              ? <p className="small" data-testid="card-walks">{placed.walk.gaps.join(' ')}</p>
              : <dl className="facts"><dt>Walks</dt><dd data-testid="card-walks">All joined to the street</dd></dl>)}
            {placed && <BlockMix key={`${placed.id}-mix`} id={placed.id} use={placed.use} report={placed.mix} />}
            {placed?.flats && <BlockBuilding key={`${placed.id}-building`} id={placed.id} label={placed.label} flats={placed.flats} />}
            {placed && <BlockAmenity key={`${placed.id}-amenity`} block={placed} />}
            {placed && <BlockParking key={placed.id} block={placed} />}
            {placed && <BlockPlanting key={`${placed.id}-planting`} block={placed} />}
            {placed && <BlockWaste key={`${placed.id}-waste`} block={placed} />}
            {placed && <BlockServices key={`${placed.id}-services`} block={placed} />}
            {placed && <BlockTurning key={`${placed.id}-turning`} block={placed} />}
            {placed && (
              <>
                <label className="field"><span>Use</span>
                  <select value={placed.use} onChange={(e) => st().setPlannedUse(placed.id, e.target.value as BlockUse)} data-testid="card-block-use">
                    {BLOCK_USES.map((u) => <option key={u} value={u}>{BLOCK_LABELS[u]}</option>)}
                  </select>
                </label>
                <div className="row"><button onClick={() => st().startPlacingBlock({ block: placed.id })} data-testid="card-block-move">Move</button></div>
                {(() => { const b = st().doc.planned.find((p) => p.id === placed.id); return b && <DecisionField kind="block" id={b.id} state={decisionOf(b)} why={b.why} />; })()}
                <p className="muted small">Drag a corner to reshape it. Drag from the middle of a side to add a corner, and double-click a corner to remove it.</p>
              </>
            )}
            <p className="small" hidden={!!placed || undecided(remnant!)} data-testid="remnant-reason">{remnant!.reason}</p>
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
            {block!.program?.kind === 'lot_fabric' && <BlockMix key={`${block!.id}-mix`} id={block!.id} report={fabric?.blockMix?.[block!.id]} />}
          </>
        )}
        {hasDetails && (
          <div className="more">
            <button className="more-toggle" aria-expanded={detailsOpen} onClick={() => setDetails(!detailsOpen)} data-testid="selection-details"><span>Details</span><span aria-hidden="true">{detailsOpen ? '\u2212' : '+'}</span></button>
            {detailsOpen && <div className="more-body" data-testid="details-card"><DetailsBody /></div>}
          </div>
        )}
      </div>
    </aside>
  );
}

function StreetBody({ id }: { id: string }) {
  const doc = useStore((s) => s.doc);
  const roads = useStore((s) => s.sub.roads);
  const fabric = useStore((s) => s.sub.fabric) ?? null;
  const st = useStore.getState;
  const street = doc.streets.find((x) => x.id === id);
  if (!street) return null;
  const classes = roadClasses(defaultPresetIds(doc));
  const road = roads?.roads.find((r) => r.id === id);
  const width = road?.width;
  const corner = street.corner ?? DEFAULTS.cornerRadius;
  const canBulb = (() => { try { return loadCombined(defaultPresetIds(doc)).rules.has('road.culdesac.radius.streetline'); } catch { return false; } })();
  const free = freeEnds(street, roads, doc.boundary);
  const beside = roads && road && fabric ? routeStreets(doc, roads, fabric, planParks(doc, roads, fabric)?.ways) : null, on = beside?.streets.get(id), path = on?.kind === 'path';
  const section = road ? on?.section ?? sectionFor(doc, road.roadClass, road.width) : null, one = !!section && !section.a.walk && !!section.b.walk, checks = roads ? streetChecks(doc, roads, fabric, id) : [];
  const { a, b } = section ?? { a: null, b: null }, wider = section && a!.boulevard > b!.boulevard ? a : b, narrower = wider === a ? b : a;
  return (
    <>
      <label className="field"><span>Name</span><input type="text" maxLength={60} value={street.name ?? ''} placeholder={streetLabel(doc.streets.map((x) => (x.id === id ? { id: x.id, no: x.no } : x)), id)} onChange={(e) => st().nameStreet(id, e.target.value)} data-testid="card-street-name" /></label>
      <dl className="facts">
        <dt>Length</dt><dd>{Math.round(road?.length ?? lineLength(street.points))} m</dd>
        <dt>ROW</dt><dd>{width === undefined ? '' : `${fmt(width)} m`}</dd>
        {section && <><dt>Pavement</dt><dd data-testid="card-street-pavement">{fmt(section.pavement)} m</dd><dt>Boulevards</dt><dd>{Math.abs(a!.boulevard - b!.boulevard) < 0.005 ? `${fmt(a!.boulevard)} m each side` : `${fmt(narrower!.boulevard)} and ${fmt(wider!.boulevard)} m`}</dd></>}
        {section && b!.walk > 0 && <><dt>Sidewalk</dt><dd data-testid="card-street-walk">{fmt(b!.walk)} m, {one ? 'one side' : 'both sides'}</dd></>}
        {path && <><dt>Path</dt><dd data-testid="card-street-path">{fmt(beside!.width)} m, shared by pedestrians and cyclists, in place of the sidewalk on one side</dd></>}
      </dl>
      {section && (
        <p className="muted small" data-testid="card-street-section">
          {section.basis === 'suggestion' ? 'Suggested cross-section. No municipal one is loaded for this street.' : <>Municipal cross-section: {section.url ? <a href={section.url} target="_blank" rel="noreferrer">{section.source}</a> : section.source}.{section.basis === 'part' ? ' Positions it does not give are suggested.' : ''}</>}{section.note ? ` ${section.note}` : ''}
        </p>
      )}
      {on?.kind === 'short' && <p className="muted small" data-testid="card-street-short">A path is wanted along this street, but a {fmt(beside!.width)} m one needs {fmt(Math.ceil(on.short * 10 - 1e-6) / 10)} m more right-of-way.</p>}
      {(one || path) && (
        <button onClick={() => { const { [id]: was, ...rest } = doc.streetDesign.flip; st().run(path ? 'Path side' : 'Sidewalk side', { streetDesign: { ...doc.streetDesign, flip: was ? rest : { ...rest, [id]: true } } }, `walk-side:${id}`); }} data-testid="card-street-flip">Move {path ? 'path' : 'sidewalk'} to the other side</button>
      )}
      {checks.length > 0 && (
        <ul className="list small" data-testid="card-street-checks">
          {checks.map((c) => <li key={c.id} data-status={c.status}><span><strong>{c.label}: {c.status === 'meets' ? 'meets the guideline' : c.status === 'below' ? 'below the guideline' : 'to confirm'}.</strong> {c.text} {c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.source}</a> : c.source}</span></li>)}
        </ul>
      )}
      <WidthField id={street.id} />
      <ClosureField id={street.id} />
      <label className="field"><span>Corner radius (m)</span>
        <input type="number" min={0} max={500} step={1} value={corner} onChange={(e) => st().setStreetProps(street.id, { corner: Math.max(0, Number(e.target.value) || 0) })} data-testid="card-street-radius" />
      </label>
      <label className="check" title={canBulb ? 'A turning circle sized by the road standards' : 'The selected road standards have no turning circle size'}>
        <input type="checkbox" checked={!!street.culDeSac} disabled={!canBulb || (!free && !street.culDeSac)} onChange={(e) => st().setStreetProps(street.id, { culDeSac: e.target.checked })} data-testid="card-street-culdesac" /> Cul-de-sac end
      </label>
      {!canBulb && <p className="muted small">Choose road standards with a turning circle (such as those of Toronto or Vaughan) to use a cul-de-sac end.</p>}
      <label className="field"><span>Class</span>
        <select value={street.roadClass} onChange={(e) => st().setStreetClass(e.target.value)} data-testid="card-street-class">
          {classes.map((c) => <option key={c} value={c}>{className(c)}</option>)}
        </select>
      </label>
      <DecisionField kind="street" id={street.id} state={decisionOf(street)} why={street.why} />
      <div className="row"><button onClick={() => st().deleteSelectedStreet()} data-testid="card-delete-street">Delete street</button></div>
    </>
  );
}

/** The full table for what is selected: the existing detail panels, as a section of the selection card. */
function DetailsBody() {
  const selection = useStore((s) => s.selection);
  const fabric = useStore((s) => s.sub.fabric);
  const isMassing = selection.massing !== undefined && !!fabric?.massings[selection.massing];
  const isLotOrRemnant = !!selection.lot || selection.remnant !== undefined;
  return isMassing ? <MassingDetail /> : isLotOrRemnant ? <LotDetail /> : <ZonePanel />;
}
