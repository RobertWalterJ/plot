import { centroid, type Polygon } from '../geometry/index.ts';
import type { ProgramKind } from '../core/zones.ts';
import { COLOURS, drawLayout, fillPolys, ringPath, worldToScreen } from './draw.ts';
import { DEFAULTS } from './defaults.ts';
import type { Street } from './docmodel.ts';
import type { LotColour, View } from './store.ts';
import type { BlockParking, PlacedLot } from './subdivide.ts';

export const TYPOLOGY_COLOURS = ['#f4b183', '#9dc3e6', '#a9d18e', '#ffd966', '#c9a7e8', '#8fd3d0', '#f0a3b8', '#c7c7c7'];
export const STATUS_COLOURS = { pass: '#a9d9b0', relief: '#f2b86b' };
export const PROGRAM_COLOURS: Record<string, string> = {
  lot_fabric: '#f3f1e7', surface_parking: '#e6e8eb', open_space: '#cfe8c4', swm_facility: '#bcd9ee', manual: '#f1e7d0', none: '#f6f6f3',
};
export const SUB_COLOURS = { row: '#b8bcc2', rowLine: '#7b8189', centre: '#ffffff', lotLine: '#5b6168', envelope: '#3d444b', select: '#f08c00', remnant: '#e5484d' };

export interface SubScene {
  w: number;
  h: number;
  blocks: { id: string; polygon: Polygon; program?: ProgramKind; name: string }[];
  lots: PlacedLot[];
  remnants: { polygon: Polygon }[];
  parking: BlockParking[];
  row: Polygon[];
  streets: Street[];
  typologyIndex: Map<string, number>;
  colourBy: LotColour;
  selectedLot?: string;
  selectedRemnant?: number;
  /** The lots are out of date: draw them dimmed. */
  stale?: boolean;
  selectedZone?: string;
  selectedStreet?: string;
  violatedLots: boolean;
}

/**
 * Blocks, parking, lots and envelopes, then rights-of-way above them, then
 * labels on top (lot numbers appear once they are legible).
 */
export function drawSubdivision(g: CanvasRenderingContext2D, s: SubScene, v: View) {
  for (const b of s.blocks) fillPolys(g, [b.polygon], v, PROGRAM_COLOURS[b.program ?? 'none'] ?? PROGRAM_COLOURS.none!);

  if (s.stale) g.globalAlpha = 0.5;
  for (const p of s.parking) if (p.layout) drawLayout(g, p.layout, v, new Set(p.violations.map((x) => x.geometryRef)));

  const onScreen = (poly: Polygon) => {
    const xs = poly.outer.map((q) => v.ox + q.x * v.scale), ys = poly.outer.map((q) => v.oy - q.y * v.scale);
    return Math.max(...xs) >= 0 && Math.min(...xs) <= s.w && Math.max(...ys) >= 0 && Math.min(...ys) <= s.h;
  };
  const lots = s.lots.filter((l) => onScreen(l.polygon));

  g.lineJoin = 'round';
  g.lineWidth = 0.8;
  g.strokeStyle = SUB_COLOURS.lotLine;
  for (const l of lots) {
    g.beginPath();
    ringPath(g, l.polygon.outer, v);
    g.fillStyle = s.colourBy === 'status'
      ? STATUS_COLOURS[l.status]
      : TYPOLOGY_COLOURS[(s.typologyIndex.get(l.typology) ?? 0) % TYPOLOGY_COLOURS.length]!;
    g.fill();
    g.stroke();
  }

  for (const r of s.remnants) {
    g.beginPath();
    ringPath(g, r.polygon.outer, v);
    g.fillStyle = 'rgba(229,72,77,0.25)';
    g.fill();
  }

  if (v.scale >= DEFAULTS.envelopeScale) {
    g.setLineDash([3, 2]);
    g.lineWidth = 0.8;
    g.strokeStyle = SUB_COLOURS.envelope;
    for (const l of lots) {
      if (!l.envelope) continue;
      g.beginPath();
      ringPath(g, l.envelope.outer, v);
      g.stroke();
    }
    g.setLineDash([]);
  }

  const sel = s.lots.find((l) => l.id === s.selectedLot);
  if (sel) {
    g.beginPath();
    ringPath(g, sel.polygon.outer, v);
    g.lineWidth = 3;
    g.strokeStyle = SUB_COLOURS.select;
    g.stroke();
  }

  const rem = s.selectedRemnant !== undefined ? s.remnants[s.selectedRemnant] : undefined;
  if (rem) {
    g.beginPath();
    ringPath(g, rem.polygon.outer, v);
    g.lineWidth = 3;
    g.strokeStyle = SUB_COLOURS.select;
    g.stroke();
  }
  g.globalAlpha = 1;

  // Rights-of-way above blocks and lots.
  fillPolys(g, s.row, v, SUB_COLOURS.row);
  g.lineWidth = 1;
  g.strokeStyle = SUB_COLOURS.rowLine;
  for (const p of s.row) {
    g.beginPath();
    ringPath(g, p.outer, v);
    g.stroke();
  }
  g.setLineDash([8, 6]);
  g.lineWidth = 1.2;
  g.strokeStyle = SUB_COLOURS.centre;
  for (const st of s.streets) {
    g.beginPath();
    st.points.forEach((p, i) => { const q = worldToScreen(p, v); if (i === 0) g.moveTo(q.x, q.y); else g.lineTo(q.x, q.y); });
    g.stroke();
  }
  g.setLineDash([]);

  const zone = s.blocks.find((b) => b.id === s.selectedZone);
  if (zone) {
    g.beginPath();
    ringPath(g, zone.polygon.outer, v);
    g.lineWidth = 2.5;
    g.setLineDash([8, 4]);
    g.strokeStyle = SUB_COLOURS.select;
    g.stroke();
    g.setLineDash([]);
  }

  // Labels last.
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (v.scale >= DEFAULTS.lotLabelScale) {
    g.font = `${Math.min(12, Math.max(8, v.scale * 0.9))}px system-ui, sans-serif`;
    g.fillStyle = '#1d2125';
    for (const l of lots) {
      const c = worldToScreen(centroid(l.polygon.outer), v);
      g.fillText(String(l.number), c.x, c.y);
    }
  }
  g.font = '600 12px system-ui, sans-serif';
  for (const b of s.blocks) {
    const c = worldToScreen(centroid(b.polygon.outer), v);
    if (v.scale >= DEFAULTS.lotLabelScale && s.lots.some((l) => l.blockId === b.id)) continue;
    const t = b.name.replace('Block ', 'B');
    const tw = g.measureText(t).width + 8;
    g.fillStyle = 'rgba(255,255,255,0.8)';
    g.fillRect(c.x - tw / 2, c.y - 8, tw, 16);
    g.fillStyle = COLOURS.label;
    g.fillText(t, c.x, c.y);
  }
}
