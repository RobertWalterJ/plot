import { useState } from 'react';
import { AMENITY_PLACES, placeText, type AmenityEdit, type AmenityMade, type AmenityNeed, type AmenityPlace } from '../../principles/amenity.ts';
import type { PlanCheck } from '../../principles/limits.ts';
import type { PlacedBrief } from '../subdivide.ts';
import { useStore } from '../store.ts';
import { PlanChecks } from './CheckRow.tsx';

const n0 = (v: number) => Math.round(v).toLocaleString('en-CA'), n1 = (v: number) => v.toLocaleString('en-CA', { maximumFractionDigits: 1 });
const NAMES: Record<AmenityPlace, string> = { roof: 'Beside a roof terrace', ground: 'Ground floor', building: 'Shared amenity building' };

/** What amenity space the homes of a block need and have, where its rooms go, and the person's own rates. */
export function BlockAmenity({ block }: { block: PlacedBrief }) {
  const own = useStore((s) => s.doc.planned.find((p) => p.id === block.id)?.building?.amenity), set = useStore((s) => s.setPlannedBuilding), everywhere = useStore((s) => s.setAmenityEverywhere), many = useStore((s) => s.doc.planned.length > 1);
  const [typed, type] = useState({ indoor: own?.indoor === undefined ? '' : String(own.indoor), outdoor: own?.outdoor === undefined ? '' : String(own.outdoor) });
  const parts = [['Apartments', block.flats?.amenity], ['Townhouses', block.town?.amenity]].flatMap(([name, a]) => { const x = a as { need: AmenityNeed; made?: AmenityMade; checks: PlanCheck[] } | undefined; return x?.made ? [{ name: name as string, need: x.need, made: x.made, checks: x.checks, hall: (name === 'Apartments' ? block.flats?.amenity?.building : block.town?.hall)?.area ?? 0 }] : []; });
  if (!parts.length) return block.plan ? <p className="small" data-testid="amenity-main">Amenity space for the homes above the shops is not checked yet.</p> : null;
  const save = (patch: AmenityEdit) => { const next = Object.fromEntries(Object.entries({ ...own, ...patch }).filter(([, v]) => v !== undefined)) as AmenityEdit; set(block.id, { amenity: Object.keys(next).length ? next : undefined }); };
  const rate = (k: 'indoor' | 'outdoor', v: string) => { type({ ...typed, [k]: v }); const x = Number(v); save({ [k]: v.trim() === '' || !Number.isFinite(x) || x < 0 ? undefined : x }); };
  const first = parts[0]!.need, shown = (k: 'indoor' | 'outdoor') => (first[k] ? n1(first[k]!.area / first.homes) : first.state === 'not-found' ? 'not found' : 'no minimum');
  return (
    <div data-testid="card-amenity">
      {parts.map((p) => (
        <dl className="facts" key={p.name}>
          <dt>Indoor amenity{parts.length > 1 ? `, ${p.name.toLowerCase()}` : ''}</dt><dd data-testid="amenity-indoor">{placeText(p.made, p.hall)}</dd>
          <dt>Outdoor amenity{parts.length > 1 ? `, ${p.name.toLowerCase()}` : ''}</dt><dd data-testid="amenity-outdoor">{[...(p.made.terrace > 0 ? [`${n0(p.made.terrace)} m\u00b2 on the roof`] : []), ...(p.made.ground > 0 || !p.made.terrace ? [`${n0(p.made.ground)} m\u00b2 at the ground`] : [])].join(', ')}</dd>
        </dl>
      ))}
      {(block.flats?.amenity?.homes ?? 0) > 0 && <p className="small" data-testid="amenity-homes">The indoor rooms take the floor of about {n0(block.flats!.amenity!.homes)} homes.</p>}
      <details open={!!own}>
        <summary>Amenity settings</summary>
        {block.flats && (
          <label className="field"><span>Indoor amenity goes</span>
            <select value={own?.place ?? ''} data-testid="amenity-place" onChange={(e) => save({ place: (e.target.value || undefined) as AmenityPlace | undefined })}>
              <option value="">Plot decides</option>{AMENITY_PLACES.map((p) => <option key={p} value={p}>{NAMES[p]}</option>)}
            </select>
          </label>
        )}
        <label className="field"><span>Your indoor rate (m{'\u00b2'} a home)</span><input type="number" min={0} step={0.5} value={typed.indoor} placeholder={shown('indoor')} data-testid="amenity-rate-indoor" onChange={(e) => rate('indoor', e.target.value)} /></label>
        <label className="field"><span>Your outdoor rate (m{'\u00b2'} a home)</span><input type="number" min={0} step={0.5} value={typed.outdoor} placeholder={shown('outdoor')} data-testid="amenity-rate-outdoor" onChange={(e) => rate('outdoor', e.target.value)} /></label>
        {many && (own?.indoor !== undefined || own?.outdoor !== undefined) && <button type="button" data-testid="amenity-everywhere" onClick={() => everywhere(block.id)}>Use these rates on every block</button>}
      </details>
      {parts.map((p) => <PlanChecks key={p.name} checks={p.checks} id={p.name === 'Apartments' ? 'amenity' : 'amenity-rows'} name="amenity" />)}
    </div>
  );
}
