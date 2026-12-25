import { useEffect, useMemo, useState } from 'react';
import { WINTER } from '../../principles/blockTurning.ts';
import type { TurnResult } from '../../principles/vehicleCheck.ts';
import { EDIT_RANGE, SIZE_WORDS, VEHICLE_KINDS, askFor, vehicleName, vehicleOf, type EditKey, type TestVehicle, type VehicleChoice, type VehicleUse } from '../../principles/vehicles.ts';
import { turningVehicles } from '../../principles/blockTurning.ts';
import { turnQuery } from '../blockTurn.ts';
import { useStore } from '../store.ts';
import type { PlacedBrief } from '../subdivide.ts';
import { planView, poseAt } from '../../principles/vehiclePath.ts';
import { runTurning } from '../turnRun.ts';
import { useUi } from '../uiStore.ts';
import { CheckRow } from './CheckRow.tsx';

const WORDS = { fine: 'Pass', warn: 'At risk', stop: 'Fails', ask: 'Not tested' };
const USES: Record<VehicleUse, string> = { waste: 'Collection truck', loading: 'Delivery truck', fire: 'Fire truck', car: 'Car' };
const SIZES: [EditKey | 'trailer', string][] = [['length', 'Length (m)'], ['width', 'Width (m)'], ['front', 'Front overhang (m)'], ['wheelbase', 'Wheelbase (m)'], ['steer', 'Steering angle (degrees)'], ['height', 'Height (m)'], ['trailer', 'Trailer length (m)']];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Each truck and car driven through the block on request, with the vehicles to test and the spaces winter snow takes. */
export function BlockTurning({ block }: { block: PlacedBrief }) {
  const principles = useStore((s) => s.doc.principles), settings = useStore((s) => s.doc.turning), save = useStore((s) => s.setTurning);
  const turn = useUi((s) => s.turn), setTurn = useUi((s) => s.setTurn);
  const query = useMemo(() => turnQuery(block, principles, settings), [block, principles, settings]), key = useMemo(() => JSON.stringify([block.id, query]), [block.id, query]);
  const now = turn?.key === key ? turn : null;
  // A change by the person leaves an older result out of date: it goes. Where only the layout was finished in the background, the check runs again.
  const doc = useStore((s) => s.doc);
  useEffect(() => {
    if (!turn || turn.key === key) return;
    if (query && turn.block === block.id && turn.doc === doc) runTurning(block.id, key, query, query.town?.id ?? null); else setTurn(null);
  }, [turn, key, setTurn, query, block.id, doc]);
  if (!query) return null;
  const vehicles = turningVehicles(query), r = now?.result, list = r ? (now!.winter && r.inWinter ? [...r.inWinter.results, ...r.report.results.filter((x) => !r.inWinter!.results.some((y) => y.id === x.id))] : r.report.results) : [];
  const count = (l: TurnResult['level']) => list.filter((x) => x.level === l).length, bad = [[count('stop'), 'fails', 'fail'], [count('warn'), 'at risk', 'at risk'], [count('ask'), 'not tested', 'not tested']] as const;
  const status = !now ? 'Not checked' : now.status === 'running' ? 'Checking\u2026' : now.status === 'error' ? 'Could not be checked' : !list.length ? 'Nothing to test' : bad.filter(([n]) => n > 0).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(', ') || 'All pass';
  const privately = now?.winter ? r?.inWinter?.privately : r?.report.privately, winter = settings.winter ?? WINTER, setWinter = (p: object) => save({ winter: { ...winter, ...p } }), months = `${MONTHS[winter.from - 1]} to ${MONTHS[winter.to - 1]}`;
  return (
    <div data-testid="card-turning">
      <dl className="facts"><dt>Vehicle turning</dt><dd data-testid="turning-status">{status}</dd></dl>
      <div className="row"><button type="button" data-testid="turning-run" disabled={now?.status === 'running'} onClick={() => runTurning(block.id, key, query, query.town?.id ?? null)}>{now?.status === 'done' ? 'Check again' : 'Check vehicle turning'}</button></div>
      {now?.status === 'error' && <p className="small" data-testid="turning-error">{now.error}</p>}
      {now?.status === 'done' && (
        <>
          {!list.length && <p className="small">{query.block.room ? 'This layout has no enclosure, loading space, fire route or ramp to drive to.' : 'This layout leaves no way in for a collection truck, so there is no route to test.'}</p>}
          {list.map((x) => (
            <div key={x.id}>
              <CheckRow check={x.check} words={WORDS} testid={`turning-${x.id}`} />
              {(x.path.length > 0 || x.spot) && <p className="small"><button type="button" className="link" aria-pressed={now.shown === x.id} data-testid={`turning-show-${x.id}`} onClick={() => setTurn({ ...now, shown: now.shown === x.id ? null : x.id })}>{now.shown === x.id ? 'Hide on plan' : 'Show on plan'}</button></p>}
            </div>
          ))}
          {privately && <CheckRow check={{ ...privately, level: undefined }} testid="turning-private" />}
          {now.shown && <p className="small muted" data-testid="turning-key">On the plan: blue is the ground the body covers. Solid lines are the rear wheel tracks and dashed lines the front ones. The vehicle is drawn to scale where it starts, stops and ends. The red line is reversing. The red ring is the tightest place.</p>}
          <p className="small muted" data-testid="turning-label">A planning check, with every parking space full. It does not replace a swept path drawing by a traffic engineer, and the turn off the street is not tested. It can fail a truck that passes the route check under waste collection, which uses one turning radius.</p>
        </>
      )}
      <details>
        <summary>Vehicles to test</summary>
        {(Object.keys(vehicles) as VehicleUse[]).map((use) => {
          const own = settings.vehicles?.[use];
          return <Editor key={`${use}-${own?.id ?? vehicles[use]!.id}`} use={use} v={vehicles[use]!} own={own} set={(c) => { const { [use]: _, ...rest } = settings.vehicles ?? {}; save({ vehicles: c ? { ...rest, [use]: c } : rest }); }} />;
        })}
      </details>
      <details open={!!settings.winter?.on}>
        <summary>Winter snow</summary>
        <label className="check"><input type="checkbox" checked={!!settings.winter?.on} data-testid="turning-winter" onChange={(e) => setWinter({ on: e.target.checked })} /> Store snow on spare parking spaces and check turning again</label>
        {settings.winter?.on && (
          <>
            <div className="row">
              {(['from', 'to'] as const).map((k) => <label className="field" key={k}><span>{k === 'from' ? 'From' : 'To'}</span><select value={winter[k]} data-testid={`turning-winter-${k}`} onChange={(e) => setWinter({ [k]: Number(e.target.value) })}>{MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}</select></label>)}
            </div>
            {r?.winter ? (
              <>
                <dl className="facts">
                  <dt>Parking spaces in summer</dt><dd data-testid="turning-summer-count">{r.winter.summer}</dd>
                  <dt>Parking spaces, {months}</dt><dd data-testid="turning-winter-count">{r.winter.winter}</dd>
                  <dt>Spaces asked for</dt><dd data-testid="turning-required">{r.winter.required === null ? 'Not known' : Math.ceil(r.winter.required)}</dd>
                </dl>
                {r.winter.checks.map((c) => <CheckRow key={c.item} check={c} words={WORDS} testid={`turning-${c.item}`} />)}
                <label className="check"><input type="checkbox" checked={!!now?.winter} data-testid="turning-show-winter" onChange={(e) => now && setTurn({ ...now, winter: e.target.checked })} /> Show the results with snow in place</label>
              </>
            ) : <p className="small">Run the check to see the winter count.</p>}
          </>
        )}
      </details>
    </div>
  );
}

/** The vehicle from above with its sizes: length, width, front overhang, wheelbase and rear overhang. */
function VehiclePicture({ v }: { v: TestVehicle }) {
  const c = v.vehicle, view = planView(c, poseAt({ x: 0, y: 0 }, 0)), xs = view.outline.flat().map((p) => p.x), left = Math.min(...xs), right = Math.max(...xs), k = 190 / (right - left), X = (x: number) => 8 + (x - left) * k, H = c.width * k, Y = (y: number) => 16 + H / 2 - y * k;
  const ring = (r: { x: number; y: number }[]) => r.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' '), m = (x: number) => x.toLocaleString('en-CA', { maximumFractionDigits: 2 }), low = 16 + H + 8;
  const axles = c.trailer ? [-c.trailer.hitch - c.trailer.wheelbase, -c.trailer.hitch, c.wheelbase] : [0, c.wheelbase], at = [left, ...axles.filter((a, i) => i === 0 || a - axles[i - 1]! > 0.01), right];
  return (
    <svg viewBox={`0 0 206 ${(low + 32).toFixed(0)}`} role="img" aria-label={`${v.name}: ${m(right - left)} m long and ${m(c.width)} m wide`} data-testid="vehicle-picture" fill="none" stroke="currentColor" strokeWidth={1} fontSize={9} style={{ width: '100%', display: 'block' }}>
      {view.outline.map((r, i) => <polygon key={i} points={ring(r)} />)}
      {view.tires.map((r, i) => <polygon key={i} points={ring(r)} fill="currentColor" stroke="none" />)}
      {view.lines.map((r, i) => <polyline key={i} points={ring(r)} />)}
      <text x={103} y={10} textAnchor="middle" fill="currentColor" stroke="none">{m(c.width)} m wide, {Number.isNaN(c.steer) ? 'steering angle not found' : `wheels turn ${m(c.steer)}\u00b0`}</text>
      <path d={at.map((a) => `M${X(a).toFixed(1)} ${low - 4}v8`).join('') + `M${X(left)} ${low}H${X(right)}`} />
      {at.slice(1).map((a, i) => (a - at[i]! > 0.01 ? <text key={i} x={(X(a) + X(at[i]!)) / 2} y={low + 13} textAnchor="middle" fill="currentColor" stroke="none">{m(a - at[i]!)}</text> : null))}
      <text x={103} y={low + 27} textAnchor="middle" fill="currentColor" stroke="none">{m(right - left)} m long</text>
    </svg>
  );
}

/** One vehicle: which one, and its sizes. A size that was changed marks it as custom. */
function Editor({ use, v, own, set }: { use: VehicleUse; v: TestVehicle; own?: VehicleChoice; set: (c: VehicleChoice | null) => void }) {
  const at = (k: EditKey | 'trailer') => (k === 'trailer' ? v.vehicle.trailer?.length : k === 'height' ? v.height ?? undefined : Number.isNaN(v.vehicle[k]) ? undefined : v.vehicle[k]);
  const theirs = v.own ? vehicleOf({ id: v.own }) : null, [typed, type] = useState<Partial<Record<string, string>>>({});
  const size = (k: EditKey | 'trailer', t: string) => {
    type({ ...typed, [k]: t });
    const x = Number(t), [lo, hi] = EDIT_RANGE[k], { [k]: _, ...rest } = own?.edit ?? {};
    if (t.trim() === '') set({ id: v.id, edit: rest }); else if (Number.isFinite(x) && x >= lo && x <= hi) set({ id: v.id, edit: { ...rest, [k]: x } });
  };
  return (
    <fieldset style={{ minWidth: 0 }} data-testid={`vehicle-${use}`}>
      <legend>{USES[use]}{v.custom ? ', custom' : ''}</legend>
      <select value={own ? v.id : ''} aria-label={USES[use]} style={{ width: '100%', minWidth: 0 }} data-testid={`vehicle-${use}-pick`} onChange={(e) => set(e.target.value ? { id: e.target.value } : null)}>
        <option value="">Usual: {own ? 'Plot decides' : v.name}</option>{VEHICLE_KINDS.map((k) => <optgroup key={k.name} label={k.name}>{k.ids.map((id) => <option key={id} value={id}>{vehicleName(id)}</option>)}</optgroup>)}
      </select>
      {(['length', 'width', 'front', 'wheelbase'] as const).every((k) => !v.missing.includes(k)) && <VehiclePicture v={v} />}
      {v.missing.length > 0 && <p className="small" role="status" data-testid={`vehicle-${use}-ask`}><strong>Not tested.</strong> {askFor(v)}</p>}
      {v.asked.map((k) => <label className="field" key={k}><span>{SIZES.find(([s]) => s === k)![1]}</span><input type="number" step="any" min={EDIT_RANGE[k][0]} max={EDIT_RANGE[k][1]} value={typed[k] ?? at(k) ?? ''} placeholder="not found" data-testid={`vehicle-${use}-ask-${k}`} onChange={(e) => size(k, e.target.value)} /></label>)}
      {theirs && <><p className="small" data-testid={`vehicle-${use}-own`}>{theirs.name}: {askFor(theirs)}</p><div className="row"><button type="button" data-testid={`vehicle-${use}-use-own`} onClick={() => set({ id: theirs.id })}>Enter its {SIZE_WORDS[theirs.missing[0]!]}</button></div></>}
      <details>
        <summary>Sizes</summary>
        {SIZES.filter(([k]) => (k !== 'trailer' || v.vehicle.trailer) && !v.asked.some((a) => a === k)).map(([k, label]) => (
          <label className="field" key={k}><span>{label}</span><input type="number" step="any" min={EDIT_RANGE[k][0]} max={EDIT_RANGE[k][1]} value={typed[k] ?? at(k) ?? ''} placeholder="not found" data-testid={`vehicle-${use}-${k}`} onChange={(e) => size(k, e.target.value)} /></label>
        ))}
      </details>
      <p className="small muted">{v.standIn ? `${v.standIn} ` : ''}{v.note ? `${v.note} ` : ''}{v.radius ? `Its printed turning radius is ${v.radius.toLocaleString('en-CA')} m. ` : ''}{v.url ? <a href={v.url} target="_blank" rel="noreferrer">{v.source}</a> : v.source}</p>
    </fieldset>
  );
}
