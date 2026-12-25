import { useState } from 'react';
import type { ApartmentPlan } from '../../principles/apartmentBlock.ts';
import { garageParams, type Garage } from '../../principles/undergroundParking.ts';
import { RAMP_NAMES, RAMP_SHAPES, type RampShape } from '../../principles/garageRamp.ts';
import { useStore } from '../store.ts';
import { useUi } from '../uiStore.ts';
import { zoningTableCsv } from '../../io/csvExport.ts';
import { picksZone, towerAreas } from '../../principles/apartmentForm.ts';
import { stopWords, zoningTable } from '../../principles/zoningTest.ts';
import { downloadText } from '../download.ts';
import { loadTown } from '../rulesets.ts';
import { BASIS, CheckRow, PlanChecks } from './CheckRow.tsx';
import { CHECK_RULES, limitRow } from '../../principles/apartmentFloor.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
const PLOT = garageParams();

const SHARE = limitRow(CHECK_RULES, 'envelope');

/** The size of a tower's core: what Plot lays out unless the person enters both sides. */
function CoreSize({ id, core, drawn }: { id: string; core: { length: number; width: number } | undefined; drawn: { length: number; width: number } | undefined }) {
  const set = useStore((s) => s.setPlannedBuilding), [own, type] = useState({ length: core ? String(core.length) : '', width: core ? String(core.width) : '' });
  const edit = (k: 'length' | 'width', v: string) => { const next = { ...own, [k]: v }; type(next); const length = Number(next.length), width = Number(next.width); set(id, { core: length > 0 && width > 0 ? { length, width } : undefined }); };
  return (
    <>
      <label className="field"><span>Tower core length (m)</span><input type="number" min={0} step={0.5} value={own.length} placeholder={drawn ? n1(drawn.length) : ''} data-testid="core-length" onChange={(e) => edit('length', e.target.value)} /></label>
      <label className="field"><span>Tower core width (m)</span><input type="number" min={0} step={0.5} value={own.width} placeholder={drawn ? n1(drawn.width) : ''} data-testid="core-width" onChange={(e) => edit('width', e.target.value)} /></label>
    </>
  );
}

const PLACE = { ground: 'Ground floor', below: 'Below ground', roof: 'Roof' } as const, WHOSE: Record<string, string> = { example: 'example, one project', guideline: 'guideline', code: 'Building Code', 'by-law': 'by-law', suggestion: 'suggestion' };

/** The service rooms: where each goes, its size, and whose figure that is. */
function ServiceRooms({ id, flats }: { id: string; flats: ApartmentPlan }) {
  const own = useStore((s) => s.doc.planned.find((p) => p.id === id)?.building?.rooms), set = useStore((s) => s.setPlannedBuilding), found = flats.service.rooms.filter((r) => r.area !== null).length;
  const edit = (k: string, v: string) => { const next = { ...own }, area = Number(v); if (area > 0) next[k] = area; else delete next[k]; set(id, { rooms: Object.keys(next).length ? next : undefined }); };
  return (
    <details data-testid="service-list">
      <summary>Service rooms: {found} sized, {flats.service.rooms.length - found} not found</summary>
      {(['ground', 'below', 'roof'] as const).map((f) => { const rows = flats.service.rooms.filter((r) => r.floor === f); return rows.length > 0 && (
        <div key={f}>
          <p className="small"><strong>{PLACE[f]}</strong></p>
          {rows.map((r) => (
            <div key={r.id} data-testid={`room-${r.id}`}>
              <label className="field"><span>{r.label} (m&#178;)</span><input type="number" min={0} step={1} value={own?.[r.id] ?? ''} placeholder={r.area === null ? 'not found' : n0(r.area)} onChange={(e) => edit(r.id, e.target.value)} /></label>
              {(r.text || WHOSE[r.basis]) && <p className="muted small">{r.text} {WHOSE[r.basis] && <>({WHOSE[r.basis]}{r.source && r.basis !== 'suggestion' && <>, {r.url ? <a href={r.url} target="_blank" rel="noreferrer">{r.source}</a> : r.source}</>})</>}</p>}
            </div>
          ))}
        </div>
      ); })}
    </details>
  );
}

const NUMBER = (v: string) => (v === '' ? undefined : Number(v)), ZONE_WORDS = { below: 'Does not meet', warn: 'Warning', note: 'Does not meet a draft rule', ask: 'Not tested', meets: 'Meets' };
/** Zoning: the first rule that stops the building, the limits the person enters, and each rule against what is drawn. */
function Zoning({ id, label, flats }: { id: string; label: string; flats: ApartmentPlan }) {
  const own = useStore((s) => s.doc.planned.find((p) => p.id === id)?.building), set = useStore((s) => s.setPlannedBuilding), town = useStore((s) => s.doc.principles.planting), areas = towerAreas(loadTown(town, 'apartments'));
  const level = (c: ApartmentPlan['checks'][number]) => (c.status === 'below' && (c.basis === 'guideline' || c.basis === 'suggestion') ? 'warn' as const : c.status), rows = flats.checks.map((c) => ({ ...c, level: level(c) })), look = (['below', 'warn', 'note', 'ask'] as const).flatMap((l) => rows.filter((c) => c.level === l)), met = rows.filter((c) => c.level === 'meets'), { stop, draft, waiting, guidance: guide } = flats.zoning;
  return (
    <div data-testid="card-zoning">
      <p className="small" data-testid="zoning-stop"><strong>First zoning limit in force. </strong>{!stop && !flats.zone ? 'No apartment zone is chosen, so no by-law limit was tested.' : stopWords(flats.zoning)} {stop && <span className="muted">({BASIS[stop.figure.basis] ?? stop.figure.basis}{stop.figure.basis !== 'set' && <>, {stop.figure.url ? <a href={stop.figure.url} target="_blank" rel="noreferrer">{stop.figure.source}</a> : stop.figure.source}</>})</span>}{stop && flats.storeys < flats.zoning.storeys && ` This building has ${flats.storeys}, so zoning is not what limits its height.`}</p>
      {waiting.length > 0 && <p className="small" data-testid="zoning-draft"><strong>{draft ? 'Rules not yet final stop it sooner. ' : 'Rules not yet final. '}</strong>{draft ? stopWords(draft) : `${waiting.map((w) => w.label).join(', ')}: in draft or under appeal, and not counted above.`} <span className="muted">({[...new Set(waiting.map((w) => w.figure.source))].join('; ')})</span></p>}
      {guide && <p className="small" data-testid="zoning-guidance"><strong>Guidelines stop it sooner. </strong>{stopWords(guide)} <span className="muted">({BASIS[guide.stop!.figure.basis] ?? guide.stop!.figure.basis}, {guide.stop!.figure.url ? <a href={guide.stop!.figure.url} target="_blank" rel="noreferrer">{guide.stop!.figure.source}</a> : guide.stop!.figure.source})</span></p>}
      {look.map((c) => <CheckRow key={c.item} check={c} words={ZONE_WORDS} testid={`building-${c.item}`} />)}
      {met.length > 0 && <details><summary data-testid="building-checks">{met.length} zoning {met.length === 1 ? 'rule' : 'rules'} met</summary>{met.map((c) => <CheckRow key={c.item} check={c} words={ZONE_WORDS} testid={`building-${c.item}`} />)}</details>}
      <details data-testid="zoning-set" open={look.some((c) => c.level === 'ask') || undefined}>
        <summary>Set zoning</summary>
        {flats.zones.length > 0 && (
          <label className="field"><span>Apartment zone</span>
            <select value={own?.zone ?? ''} data-testid="building-zone" onChange={(e) => set(id, { zone: e.target.value || undefined })}>
              <option value="">{flats.zones.some((z) => picksZone(loadTown(town, 'apartments'), z)) ? 'Lowest zone that fits' : 'Not chosen'}</option>{flats.zones.map((z) => <option key={z} value={z}>{z}</option>)}
            </select>
          </label>
        )}
        {areas.length > 0 && (
          <label className="field"><span>Tower area on the by-law map</span>
            <select value={own?.area ?? ''} data-testid="building-area" onChange={(e) => set(id, { area: e.target.value || undefined })}><option value="">Not chosen</option>{areas.map((a) => <option key={a} value={a}>Area {a}</option>)}</select>
          </label>
        )}
        <label className="field"><span>Greatest height from a zoning map or site exception (m)</span><input type="number" min={0} step={0.5} value={own?.height ?? ''} data-testid="building-height-most" onChange={(e) => set(id, { height: NUMBER(e.target.value) })} /></label>
        <label className="field"><span>Greatest floor space ratio from a zoning map or site exception</span><input type="number" min={0} step={0.1} value={own?.fsr ?? ''} data-testid="building-fsr-most" onChange={(e) => set(id, { fsr: NUMBER(e.target.value) })} /></label>
      </details>
      <div className="row"><button type="button" data-testid="zoning-csv" onClick={() => downloadText('plot-zoning-table.csv', zoningTableCsv(label, flats.zone, zoningTable(flats.checks)), 'text/csv')}>Download zoning table (CSV)</button></div>
    </div>
  );
}

/** The apartment building: its height and zone, the person's own storeys, and what it is checked against. */
export function BlockBuilding({ id, label, flats }: { id: string; label: string; flats: ApartmentPlan }) {
  const shown = useUi((s) => (s.floorShown?.id === id ? s.floorShown.level : '')), show = useUi((s) => s.setFloorShown), core = flats.cores.find((c) => c.tower) ?? flats.cores[0], own = useStore((s) => s.doc.planned.find((p) => p.id === id)?.building), set = useStore((s) => s.setPlannedBuilding);
  return (
    <div data-testid="card-building">
      <dl className="facts">
        <dt>Storeys</dt><dd data-testid="building-storeys-drawn">{flats.storeys} ({n1(flats.height)} m)</dd>
        {core && <><dt>Lifts</dt><dd>{flats.cores.length > 1 ? flats.cores.map((c) => c.lifts).join(' and ') : core.lifts}</dd></>}
        {flats.service.bikes && <><dt>Bicycle spaces</dt><dd>{n0(flats.service.bikes.long)} long-term, {n0(flats.service.bikes.short)} short-term</dd></>}
        <dt>Zoning envelope used</dt><dd data-testid="envelope-share">{n0((100 * flats.envelope.used) / flats.envelope.room)}%; about {n0(SHARE.value)}% is a guide, not a target <span className="muted">({SHARE.basis}, <a href={SHARE.url} target="_blank" rel="noreferrer">{SHARE.source}</a>, outside Ontario)</span></dd>
        {flats.zone && <><dt>Apartment zone</dt><dd data-testid="building-zone-drawn">{flats.zone}</dd></>}
      </dl>
      <label className="field"><span>Floor plan drawn</span>
        <select value={shown || String(flats.floors[0]?.from ?? 'ground')} data-testid="floor-shown" onChange={(e) => show({ id, level: e.target.value })}>
          <option value="ground">Ground floor</option>
          {flats.floors.filter((f) => f.building === (core?.building ?? 0)).map((f) => <option key={f.from} value={String(f.from)}>{f.from === f.to ? `Floor ${f.from}` : `Floors ${f.from} to ${f.to}`}</option>)}
          <option value="roof">Roof</option>
        </select>
      </label>
      <label className="field"><span>Set storeys</span>
        <input type="number" min={1} step={1} value={own?.storeys ?? ''} placeholder={String(flats.storeys)} data-testid="building-storeys" onChange={(e) => set(id, { storeys: e.target.value === '' ? undefined : Number(e.target.value) })} />
      </label>
      <label className="field"><span>Set lifts in each building</span><input type="number" min={1} step={1} value={own?.lifts ?? ''} placeholder={core ? String(core.lifts) : ''} data-testid="building-lifts" onChange={(e) => set(id, { lifts: e.target.value === '' ? undefined : Number(e.target.value) })} /></label>
      {core?.tower && (
        <label className="field"><span>Exit stairs in the tower</span>
          <select value={own?.stairs ?? ''} data-testid="building-stairs" onChange={(e) => set(id, { stairs: (e.target.value || undefined) as 'scissor' | 'separate' | undefined })}>
            <option value="">Plot decides ({core.stairs === 'scissor' ? 'scissor stair' : 'separate stairs'})</option><option value="scissor">Scissor stair</option><option value="separate">Two separate stairs</option>
          </select>
        </label>
      )}
      {(own?.core || core?.tower) && <CoreSize id={id} core={own?.core} drawn={core?.size} />}
      <Zoning id={id} label={label} flats={flats} />
      <PlanChecks checks={flats.service.checks} id="service" name="service room" />
      <ServiceRooms id={id} flats={flats} />
      <PlanChecks checks={flats.floorChecks} id="floor" name="floor plan" />
    </div>
  );
}

/** The garage below a block, or what one would add. */
export function GarageFacts({ id, garage, more }: { id: string; garage?: Garage | undefined; more?: number | undefined }) {
  const uplift = useStore((s) => s.doc.planned.find((p) => p.id === id)?.parking?.uplift), level = useStore((s) => s.doc.planned.find((p) => p.id === id)?.parking?.level), shape = useStore((s) => s.doc.planned.find((p) => p.id === id)?.parking?.ramp), set = useStore((s) => s.setPlannedParking);
  if (!garage && !more) return null;
  return (
    <>
      {garage && (
        <dl className="facts" data-testid="card-garage">
          <dt>Underground parking</dt><dd>{n0(garage.spaces)} spaces on {garage.levels} {garage.levels === 1 ? 'level' : 'levels'}</dd>
          <dt>Garage ramp</dt><dd>{RAMP_NAMES[garage.ramp.shape]}, {n1(garage.ramp.length)} m long, {n1(garage.ramp.width)} m wide, {n1(garage.ramp.slope)}% heated</dd>
          {garage.ramp.curve && <><dt>Ramp curve</dt><dd>{n1(garage.ramp.curve.radius)} m radius, {n1(garage.ramp.curve.insideSlope)}% in the inside lane</dd></>}
          <dt>Garage cost, 2021 dollars</dt><dd>${n1(garage.cost[0] / 1e6)} to ${n1(garage.cost[1] / 1e6)} million</dd>
        </dl>
      )}
      {garage && (
        <label className="field"><span>Shape of the garage ramp</span>
          <select value={shape ?? ''} data-testid="garage-ramp" onChange={(e) => set(id, { ramp: (e.target.value || undefined) as RampShape | undefined })}>
            <option value="">Plot decides{shape ? '' : ` (${RAMP_NAMES[garage.ramp.shape].toLowerCase()})`}</option>
            {RAMP_SHAPES.map((s) => <option key={s} value={s}>{RAMP_NAMES[s]}</option>)}
          </select>
        </label>
      )}
      {garage && <PlanChecks checks={garage.checks} id="ramp" name="garage ramp" />}
      {!level && (
        <label className="field"><span>Go underground when it adds at least (% more homes)</span>
          <input type="number" min={0} step={5} value={uplift ?? ''} placeholder={String(PLOT.uplift)} data-testid="garage-uplift" onChange={(e) => set(id, { uplift: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </label>
      )}
    </>
  );
}
