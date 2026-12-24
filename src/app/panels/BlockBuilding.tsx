import { useState } from 'react';
import type { ApartmentPlan } from '../../principles/apartmentBlock.ts';
import { garageParams, type Garage } from '../../principles/undergroundParking.ts';
import { useStore } from '../store.ts';
import { CheckRow, PlanChecks } from './CheckRow.tsx';
import { CHECK_RULES, limitRow } from '../../principles/apartmentFloor.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
const PLOT = garageParams();

const SHARE = limitRow(CHECK_RULES, 'envelope');

/** The size of a tower's core, which no source gives: tested once both sides are in. */
function CoreSize({ id, core }: { id: string; core: { length: number; width: number } | undefined }) {
  const set = useStore((s) => s.setPlannedBuilding), [own, type] = useState({ length: core ? String(core.length) : '', width: core ? String(core.width) : '' });
  const edit = (k: 'length' | 'width', v: string) => { const next = { ...own, [k]: v }; type(next); const length = Number(next.length), width = Number(next.width); set(id, { core: length > 0 && width > 0 ? { length, width } : undefined }); };
  return (
    <>
      <label className="field"><span>Tower core length (m), lifts and stairs</span><input type="number" min={0} step={0.5} value={own.length} placeholder="not found" data-testid="core-length" onChange={(e) => edit('length', e.target.value)} /></label>
      <label className="field"><span>Tower core width (m)</span><input type="number" min={0} step={0.5} value={own.width} placeholder="not found" data-testid="core-width" onChange={(e) => edit('width', e.target.value)} /></label>
    </>
  );
}

/** The apartment building: its height and zone, the person's own storeys, and what it is checked against. */
export function BlockBuilding({ id, flats }: { id: string; flats: ApartmentPlan }) {
  const own = useStore((s) => s.doc.planned.find((p) => p.id === id)?.building), set = useStore((s) => s.setPlannedBuilding), below = flats.checks.filter((c) => c.status === 'below'), rest = flats.checks.filter((c) => c.status !== 'below');
  return (
    <div data-testid="card-building">
      <dl className="facts">
        <dt>Storeys</dt><dd data-testid="building-storeys-drawn">{flats.storeys} ({n1(flats.height)} m)</dd>
        {flats.floors[0] && <><dt>Floor plan drawn</dt><dd>{flats.floors[0].from === flats.floors[0].to ? `Floor ${flats.floors[0].from}` : `Floors ${flats.floors[0].from} to ${flats.floors[0].to}`}</dd></>}
        <dt>Zoning envelope used</dt><dd data-testid="envelope-share">{n0((100 * flats.envelope.used) / flats.envelope.room)}%; about {n0(SHARE.value)}% is a guide, not a target <span className="muted">({SHARE.basis}, <a href={SHARE.url} target="_blank" rel="noreferrer">{SHARE.source}</a>, outside Ontario)</span></dd>
        {flats.zone && <><dt>Apartment zone</dt><dd data-testid="building-zone-drawn">{flats.zone}</dd></>}
      </dl>
      <label className="field"><span>Set storeys</span>
        <input type="number" min={1} step={1} value={own?.storeys ?? ''} placeholder={String(flats.storeys)} data-testid="building-storeys" onChange={(e) => set(id, { storeys: e.target.value === '' ? undefined : Number(e.target.value) })} />
      </label>
      {flats.zones.length > 1 && (
        <label className="field"><span>Set apartment zone</span>
          <select value={own?.zone ?? ''} data-testid="building-zone" onChange={(e) => set(id, { zone: e.target.value || undefined })}>
            <option value="">Lowest zone that fits</option>{flats.zones.map((z) => <option key={z} value={z}>{z}</option>)}
          </select>
        </label>
      )}
      {(own?.core || flats.floors.some((f) => f.parts.some((p) => p.kind === 'core'))) && <CoreSize id={id} core={own?.core} />}
      <PlanChecks checks={flats.floorChecks} id="floor" name="floor plan" />
      {below.map((c) => <CheckRow key={c.item} check={c} testid={`building-${c.item}`} />)}
      {rest.length > 0 && <details><summary data-testid="building-checks">{rest.length} building {rest.length === 1 ? 'check' : 'checks'} met</summary>{rest.map((c) => <CheckRow key={c.item} check={c} testid={`building-${c.item}`} />)}</details>}
    </div>
  );
}

/** The garage below a block, or what one would add. */
export function GarageFacts({ id, garage, more }: { id: string; garage?: Garage | undefined; more?: number | undefined }) {
  const uplift = useStore((s) => s.doc.planned.find((p) => p.id === id)?.parking?.uplift), level = useStore((s) => s.doc.planned.find((p) => p.id === id)?.parking?.level), set = useStore((s) => s.setPlannedParking);
  if (!garage && !more) return null;
  return (
    <>
      {garage && (
        <dl className="facts" data-testid="card-garage">
          <dt>Underground parking</dt><dd>{n0(garage.spaces)} spaces on {garage.levels} {garage.levels === 1 ? 'level' : 'levels'}</dd>
          <dt>Garage ramp</dt><dd>{n1(garage.ramp.length)} m long, {n1(garage.ramp.width)} m wide, {n1(garage.ramp.slope)}% heated</dd>
          <dt>Garage cost, 2021 dollars</dt><dd>${n1(garage.cost[0] / 1e6)} to ${n1(garage.cost[1] / 1e6)} million</dd>
        </dl>
      )}
      {!level && (
        <label className="field"><span>Go underground when it adds at least (% more homes)</span>
          <input type="number" min={0} step={5} value={uplift ?? ''} placeholder={String(PLOT.uplift)} data-testid="garage-uplift" onChange={(e) => set(id, { uplift: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </label>
      )}
    </>
  );
}
