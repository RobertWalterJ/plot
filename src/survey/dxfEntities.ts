/**
 * Read the entities the survey review needs from DXF text: polylines (closed
 * or open), LINE, TEXT and MTEXT with their positions. Units come from
 * $INSUNITS and are converted to metres, the same way the survey import does,
 * so a constraint lands where the layer it came from does. Pure.
 */
import DxfParser from 'dxf-parser';
import type { SurveyEntity } from './types.ts';

const INSUNITS: Record<number, number> = { 1: 0.0254, 2: 0.3048, 4: 0.001, 5: 0.01, 6: 1, 7: 1000, 21: 1200 / 3937 };

interface Raw {
  type: string;
  layer?: string;
  shape?: boolean;
  vertices?: { x: number; y: number }[];
  text?: string;
  startPoint?: { x: number; y: number };
  position?: { x: number; y: number };
  textHeight?: number;
  height?: number;
}

export function readSurveyEntities(text: string): { entities: SurveyEntity[]; warnings: string[] } {
  let dxf: { header?: Record<string, unknown>; entities?: Raw[] } | null;
  try {
    dxf = new DxfParser().parseSync(text) as typeof dxf;
  } catch {
    throw new Error('This file could not be read as DXF.');
  }
  const k = INSUNITS[Number(dxf?.header?.['$INSUNITS'])] ?? 1;
  const entities: SurveyEntity[] = [];
  for (const e of dxf?.entities ?? []) {
    const layer = e.layer ?? '0';
    if ((e.type === 'LWPOLYLINE' || e.type === 'POLYLINE' || e.type === 'LINE') && (e.vertices?.length ?? 0) >= 2) {
      entities.push({ type: 'polyline', layer, points: e.vertices!.map((v) => ({ x: v.x * k, y: v.y * k })), closed: e.type !== 'LINE' && !!e.shape });
    } else if ((e.type === 'TEXT' || e.type === 'MTEXT') && e.text) {
      const at = e.type === 'TEXT' ? e.startPoint : e.position;
      if (!at) continue;
      const h = e.type === 'TEXT' ? e.textHeight : e.height;
      entities.push({ type: 'text', layer, text: e.text, position: { x: at.x * k, y: at.y * k }, ...(h ? { height: h * k } : {}) });
    }
  }
  return { entities, warnings: Number.isFinite(Number(dxf?.header?.['$INSUNITS'])) && INSUNITS[Number(dxf?.header?.['$INSUNITS'])] ? [] : ['The DXF does not state its units. Metres were assumed.'] };
}
