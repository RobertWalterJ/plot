import { isEmptyExtents, type Drawing, type Entity, type Linetype } from '../drafting/drawing.ts';

/**
 * Write a drawing as AutoCAD R12 ASCII DXF (AC1009): POLYLINE/VERTEX/SEQEND,
 * TEXT, LINE and CIRCLE only, so every CAD and GIS reader opens it. Units are
 * metres. Coordinates are written to 8 decimals so areas recomputed from the
 * file agree with labels to well inside 0.01 m2.
 */

const DECIMALS = 8;
const num = (v: number) => {
  const t = v.toFixed(DECIMALS);
  return t.includes('.') ? t.replace(/0+$/, '').replace(/\.$/, '.0') : t;
};

/** Standard plot linetype definitions: dash patterns are in paper millimetres (scaled by $LTSCALE). */
const LTYPES: Record<Linetype, { description: string; pattern: number[] }> = {
  CONTINUOUS: { description: 'Solid line', pattern: [] },
  DASHED: { description: 'Dashed __ __ __ __ __ __ __ __ __ __', pattern: [0.5, -0.25] },
  CENTER: { description: 'Center ____ _ ____ _ ____ _ ____', pattern: [1.25, -0.25, 0.25, -0.25] },
};
const LTYPE_ORDER: Linetype[] = ['CONTINUOUS', 'DASHED', 'CENTER'];
/** Layer names allowed in R12: letters, digits, $, - and _. */
const sanitiseName = (n: string) => n.toUpperCase().replace(/[^A-Z0-9$_-]/g, '_').slice(0, 31) || '0';

/** Text safe for R12: control codes for degree, plus-minus and diameter, percent escaped, anything else ASCII-folded. */
export function dxfText(text: string): string {
  const mapped = text
    .replace(/%/g, '%%%')
    .replace(/\u00b0/g, '%%d').replace(/\u00b1/g, '%%p').replace(/\u2300|\u00f8|\u00d8/g, '%%c');
  // NFKD turns superscript two into 2 and strips accents; whatever is left outside ASCII becomes '?'.
  const folded = mapped.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  return folded.replace(/[\r\n\t]+/g, ' ').replace(/[^\x20-\x7e]/g, '?');
}

export function writeDxf(drawing: Drawing): string {
  const out: string[] = [];
  const g = (code: number, value: string | number) => { out.push(String(code), typeof value === 'number' ? num(value) : value); };
  const gi = (code: number, value: number) => { out.push(String(code), String(value)); };

  // Every layer used by an entity must exist in the LAYER table.
  const layerName = (n: string) => sanitiseName(n);
  const layers = drawing.layers.map((l) => ({ ...l, name: layerName(l.name) }));
  for (const e of drawing.entities) {
    const n = layerName(e.layer);
    if (!layers.some((l) => l.name === n)) layers.push({ name: n, color: 7, description: 'Layer', linetype: 'CONTINUOUS' });
  }

  const ext = isEmptyExtents(drawing.extents) ? { min: { x: 0, y: 0 }, max: { x: 0, y: 0 } } : drawing.extents;

  // HEADER
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009');
  g(9, '$INSUNITS'); gi(70, 6);
  g(9, '$EXTMIN'); g(10, ext.min.x); g(20, ext.min.y); g(30, 0);
  g(9, '$EXTMAX'); g(10, ext.max.x); g(20, ext.max.y); g(30, 0);
  g(9, '$LTSCALE'); g(40, drawing.scale / 1000);
  g(0, 'ENDSEC');

  // TABLES
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LTYPE'); gi(70, LTYPE_ORDER.length);
  for (const name of LTYPE_ORDER) {
    const lt = LTYPES[name];
    g(0, 'LTYPE'); g(2, name); gi(70, 0); g(3, lt.description); gi(72, 65); gi(73, lt.pattern.length);
    g(40, lt.pattern.reduce((s, v) => s + Math.abs(v), 0));
    for (const v of lt.pattern) g(49, v);
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); gi(70, layers.length + 1);
  g(0, 'LAYER'); g(2, '0'); gi(70, 0); gi(62, 7); g(6, 'CONTINUOUS');
  for (const l of layers) {
    g(0, 'LAYER'); g(2, l.name); gi(70, 0); gi(62, l.color); g(6, l.linetype ?? 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); gi(70, 1);
  g(0, 'STYLE'); g(2, 'STANDARD'); gi(70, 0); g(40, 0); g(41, 1); g(50, 0); gi(71, 0); g(42, 0.2); g(3, 'txt'); g(4, '');
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');

  // BLOCKS (empty)
  g(0, 'SECTION'); g(2, 'BLOCKS'); g(0, 'ENDSEC');

  // ENTITIES
  g(0, 'SECTION'); g(2, 'ENTITIES');
  const weight = new Map(drawing.layers.filter((l) => l.weight !== undefined).map((l) => [layerName(l.name), (l.weight! * drawing.scale) / 1000]));
  for (const e of drawing.entities) writeEntity(e, g, gi, layerName(e.layer), weight.get(layerName(e.layer)));
  g(0, 'ENDSEC');
  g(0, 'EOF');
  return out.join('\n') + '\n';
}

function writeEntity(
  e: Entity, g: (c: number, v: string | number) => void, gi: (c: number, v: number) => void, layer: string, width?: number,
): void {
  switch (e.kind) {
    case 'polyline':
      g(0, 'POLYLINE'); g(8, layer); gi(66, 1); g(10, 0); g(20, 0); g(30, 0); gi(70, e.closed ? 1 : 0);
      if (width !== undefined && width > 0) { g(40, width); g(41, width); }
      for (const p of e.points) { g(0, 'VERTEX'); g(8, layer); g(10, p.x); g(20, p.y); g(30, 0); }
      g(0, 'SEQEND'); g(8, layer);
      break;
    case 'line':
      g(0, 'LINE'); g(8, layer); g(10, e.a.x); g(20, e.a.y); g(30, 0); g(11, e.b.x); g(21, e.b.y); g(31, 0);
      break;
    case 'circle':
      g(0, 'CIRCLE'); g(8, layer); g(10, e.centre.x); g(20, e.centre.y); g(30, 0); g(40, e.radius);
      break;
    case 'text': {
      g(0, 'TEXT'); g(8, layer); g(10, e.at.x); g(20, e.at.y); g(30, 0); g(40, e.height); g(1, dxfText(e.text));
      if (e.rotation !== 0) g(50, e.rotation);
      if (e.align !== 'left') {
        gi(72, e.align === 'center' ? 1 : 2);
        g(11, e.at.x); g(21, e.at.y); g(31, 0);
        gi(73, 0);
      }
      break;
    }
  }
}
