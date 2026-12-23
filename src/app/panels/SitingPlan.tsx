import type { Lot } from '../../generators/lots/index.ts';
import type { Pt } from '../../geometry/index.ts';
import type { House } from '../../principles/houses.ts';
import { houseLabel, sitingMeasures } from '../../principles/siting.ts';

const WIDTH = 260, PAD = 12;

/** One lot with its house, garage, porch and driveway, the street at the bottom, and the distances to the lot lines. */
export function SitingPlan({ lot, house }: { lot: Lot; house: House }) {
  // Turned so the street is at the foot of the drawing.
  const f = house.facing, turn = (p: Pt): Pt => ({ x: p.x * -f.y + p.y * f.x, y: p.x * f.x + p.y * f.y });
  const o = lot.polygon.outer.map(turn), x0 = Math.min(...o.map((p) => p.x)), x1 = Math.max(...o.map((p) => p.x)), y0 = Math.min(...o.map((p) => p.y)), y1 = Math.max(...o.map((p) => p.y));
  const k = Math.min((WIDTH - 2 * PAD) / (x1 - x0), 340 / (y1 - y0)), left = (WIDTH - k * (x1 - x0)) / 2, high = k * (y1 - y0) + 2 * PAD;
  const at = (p: Pt) => { const q = turn(p); return [left + (q.x - x0) * k, PAD + (q.y - y0) * k] as const; };
  const ring = (r: readonly Pt[]) => r.map((p) => at(p).map((v) => v.toFixed(1)).join(',')).join(' ');
  const measures = sitingMeasures(lot, house), [dx, dy] = at(house.door.at), tip = at({ x: house.door.at.x + house.door.out.x, y: house.door.at.y + house.door.out.y });
  const shown = measures.filter((m) => m.value > 0.05 && m.id !== 'wall');
  return (
    <figure className="siting" data-testid="siting-plan">
      <figcaption className="siting-value small" data-testid="house-label">{houseLabel(house, lot.number)}</figcaption>
      <svg viewBox={`0 0 ${WIDTH} ${high.toFixed(0)}`} role="img" aria-label={`Siting plan of lot ${lot.number}`}>
        <polygon className="siting-lot" points={ring(lot.polygon.outer)} />
        {lot.envelope && <polygon className="siting-envelope" points={ring(lot.envelope.outer)} />}
        {house.driveway && <polygon className="siting-drive" points={ring(house.driveway.outer)} />}
        <polygon className="siting-house" points={ring(house.footprint.outer)} />
        <polygon className="siting-garage" points={ring(house.garage.outer)} />
        <polygon className="siting-porch" points={ring(house.porch.outer)} />
        <line className="siting-door" x1={dx} y1={dy} x2={tip[0]} y2={tip[1]} />
        {shown.map((m) => {
          const a = at(m.from), b = at(m.to), side = m.id === 'left' || m.id === 'right';
          return (
            <g key={m.id}>
              <line className="siting-dim" x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} />
              <text className="siting-text" x={(a[0] + b[0]) / 2 + (side ? 0 : 3)} y={(a[1] + b[1]) / 2 + (side ? -3 : 3)} textAnchor={side ? 'middle' : 'start'}>{m.value.toFixed(2)}</text>
            </g>
          );
        })}
      </svg>
      <table className="req" data-testid="siting-measures">
        <thead><tr><th>Distance</th><th>House</th><th>Yard needed</th></tr></thead>
        <tbody>{measures.map((m) => <tr key={m.id}><td>{m.title}</td><td className="siting-value">{m.value.toFixed(2)} m</td><td className="siting-value">{m.required !== undefined ? `${m.required.toFixed(2)} m` : ''}</td></tr>)}</tbody>
      </table>
    </figure>
  );
}
