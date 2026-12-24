import { useEffect, useMemo, useState } from 'react';
import { WINTER } from '../../principles/blockTurning.ts';
import type { TurnResult } from '../../principles/vehicleCheck.ts';
import { EDIT_RANGE, VEHICLE_IDS, vehicleName, type EditKey, type TestVehicle, type VehicleChoice, type VehicleUse } from '../../principles/vehicles.ts';
import { turningVehicles } from '../../principles/blockTurning.ts';
import { turnQuery } from '../blockTurn.ts';
import { useStore } from '../store.ts';
import type { PlacedBrief } from '../subdivide.ts';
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
  // A plan or a setting that changed leaves an older result out of date: it goes, and the check is asked for again.
  useEffect(() => { if (turn && turn.key !== key) setTurn(null); }, [turn, key, setTurn]);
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
          {now.shown && <p className="small muted" data-testid="turning-key">On the plan: light blue is the ground the body covers, darker blue the ground between the wheels. The red line is reversing. The red ring is the tightest place.</p>}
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

/** One vehicle: which one, and its sizes. A size that was changed marks it as custom. */
function Editor({ use, v, own, set }: { use: VehicleUse; v: TestVehicle; own?: VehicleChoice; set: (c: VehicleChoice | null) => void }) {
  const at = (k: EditKey | 'trailer') => (k === 'trailer' ? v.vehicle.trailer?.length : k === 'height' ? v.height ?? undefined : v.vehicle[k]);
  const [typed, type] = useState<Partial<Record<string, string>>>({});
  const size = (k: EditKey | 'trailer', t: string) => {
    type({ ...typed, [k]: t });
    const x = Number(t), [lo, hi] = EDIT_RANGE[k], { [k]: _, ...rest } = own?.edit ?? {};
    if (t.trim() === '') set({ id: v.id, edit: rest }); else if (Number.isFinite(x) && x >= lo && x <= hi) set({ id: v.id, edit: { ...rest, [k]: x } });
  };
  return (
    <fieldset data-testid={`vehicle-${use}`}>
      <legend>{USES[use]}{v.custom ? ', custom' : ''}</legend>
      <select value={own ? v.id : ''} aria-label={USES[use]} data-testid={`vehicle-${use}-pick`} onChange={(e) => set(e.target.value ? { id: e.target.value } : null)}>
        <option value="">Usual: {own ? 'Plot decides' : v.name}</option>{VEHICLE_IDS.map((id) => <option key={id} value={id}>{vehicleName(id)}</option>)}
      </select>
      <details>
        <summary>Sizes</summary>
        {SIZES.filter(([k]) => k !== 'trailer' || v.vehicle.trailer).map(([k, label]) => (
          <label className="field" key={k}><span>{label}</span><input type="number" step="any" min={EDIT_RANGE[k][0]} max={EDIT_RANGE[k][1]} value={typed[k] ?? at(k) ?? ''} placeholder="not found" data-testid={`vehicle-${use}-${k}`} onChange={(e) => size(k, e.target.value)} /></label>
        ))}
      </details>
      <p className="small muted">{v.standIn ? `${v.standIn} ` : ''}{v.url ? <a href={v.url} target="_blank" rel="noreferrer">{v.source}</a> : v.source}</p>
    </fieldset>
  );
}
