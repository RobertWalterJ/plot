import { useState } from 'react';
import { useStore } from '../store.ts';
import { GarageFacts } from './BlockBuilding.tsx';
import { PlanChecks } from './CheckRow.tsx';
import type { PlacedBrief } from '../subdivide.ts';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA');

/** The parking of a shops or apartment block: what is drawn, and the person's own settings. The layout reruns on each. */
export function BlockParking({ block }: { block: PlacedBrief }) {
  const own = useStore((s) => s.doc.planned.find((p) => p.id === block.id)?.parking), set = useStore((s) => s.setPlannedParking), flats = block.flats, lot = block.shops ?? flats;
  // Open while the person works in it, even when a box is cleared to type a new number.
  const [open, setOpen] = useState(!!own);
  // The parking behind a main street is drawn to the depth of its court, so there is a count and nothing to set.
  if (!lot) return block.plan?.stalls.length ? <dl className="facts"><dt>Parking behind</dt><dd data-testid="main-parking">{n0(block.plan.stalls.length)} spaces</dd></dl> : null;
  const notes = [...lot.editNotes, ...(own || flats?.garage || flats?.moreUnderground ? lot.notes : [])];
  return (
    <div data-testid="card-parking">
      <dl className="facts">
        <dt>Parking</dt><dd data-testid="parking-count">{n0(lot.stalls.length)} {flats?.garage ? 'surface spaces' : 'spaces'}, {n0(flats?.surfaceNeeded ?? lot.spacesNeeded)} needed</dd>
        <dt>Accessible</dt><dd>{lot.accessible.length}</dd>
        {flats?.pickup && <><dt>Pickup and drop-off</dt><dd data-testid="pickup-count">{1 + flats.pickup.spaces.length} {flats.pickup.spaces.length ? 'spaces' : 'space'}, one an accessible loading zone</dd></>}
      </dl>
      {flats && (
        <>
          <label className="field"><span>Resident parking</span>
            <select value={own?.level ?? ''} data-testid="parking-level" onChange={(e) => set(block.id, { level: (e.target.value || undefined) as 'surface' | undefined })}>
              <option value="">Plot decides</option><option value="surface">Surface</option><option value="underground">Underground</option>
            </select>
          </label>
          <GarageFacts id={block.id} garage={flats.garage} more={flats.moreUnderground} />
        </>
      )}
      {flats && flats.pickupChecks.length > 0 && <PlanChecks checks={flats.pickupChecks} id="pickup" name="pickup and drop-off" />}
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>Edit parking</summary>
        <label className="field"><span>Spaces</span>
          <input type="number" min={0} step={1} value={own?.spaces ?? ''} placeholder={String(lot.stalls.length)} data-testid="parking-spaces"
            onChange={(e) => set(block.id, { spaces: e.target.value === '' ? undefined : Number(e.target.value) })} />
        </label>
        {flats && (
          <label className="field"><span>Pickup and drop-off spaces</span>
            <input type="number" min={0} step={1} value={own?.pickup ?? ''} placeholder={String(flats.pickup ? 1 + flats.pickup.spaces.length : 0)} data-testid="parking-pickup"
              onChange={(e) => set(block.id, { pickup: e.target.value === '' ? undefined : Number(e.target.value) })} />
          </label>
        )}
        {flats && (
          <label className="field"><span>Pickup and drop-off location</span>
            <select value={own?.pickupAt ?? ''} data-testid="parking-pickup-at" onChange={(e) => set(block.id, { pickupAt: (e.target.value || undefined) as 'street' | undefined })}>
              <option value="">Plot decides</option><option value="street">On the street</option><option value="site">On the site</option>
            </select>
          </label>
        )}
        <label className="field"><span>Position</span>
          <select value={own?.place ?? ''} data-testid="parking-place" onChange={(e) => set(block.id, { place: (e.target.value || undefined) as 'behind' | undefined })}>
            <option value="">Plot decides</option><option value="behind">Behind the building</option><option value="beside">Beside the building</option>
          </select>
        </label>
        {(lot.sideStreet || own?.drive) && (
          <label className="field"><span>Drive from</span>
            <select value={own?.drive ?? ''} data-testid="parking-drive" onChange={(e) => set(block.id, { drive: (e.target.value || undefined) as 'front' | undefined })}>
              <option value="">Plot decides</option><option value="front">Front street</option><option value="side">Side street</option>
            </select>
          </label>
        )}
        {own && <div className="row"><button onClick={() => set(block.id, null)} data-testid="parking-reset">Reset parking</button></div>}
      </details>
      {notes.map((n) => <p className="small" key={n} data-testid="parking-note">{n}</p>)}
    </div>
  );
}
