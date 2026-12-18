/**
 * QGIS layer styles (.qml) from renderer-neutral style specs.
 *
 * Written to the structure QGIS 3.x saves itself: a <qgis> root with
 * <renderer-v2> (singleSymbol, categorizedSymbol or RuleRenderer) holding
 * <symbols> of SimpleFill, SimpleLine or SimpleMarker layers, and a simple
 * <labeling> block. References: QGIS User Manual "Vector layer properties:
 * Symbology and Labels", and the QGIS source (core/symbology/qgsrenderer*,
 * qgssinglesymbolrenderer.cpp, qgscategorizedsymbolrenderer.cpp,
 * qgsrulebasedrenderer.cpp). Colours are "r,g,b,a" with 0 to 255 channels;
 * widths are millimetres.
 */
import type { LabelStyle, RendererSpec, StyleSpec, SymbolStyle } from '../geo/symbology.ts';

export type QmlGeometry = 'Polygon' | 'LineString' | 'Point';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function rgba(hex: string, alpha = 1): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) throw new Error(`Bad colour ${hex}`);
  return `${parseInt(m[1]!, 16)},${parseInt(m[2]!, 16)},${parseInt(m[3]!, 16)},${Math.round(alpha * 255)}`;
}

const opt = (name: string, value: string) => `<Option name="${name}" type="QString" value="${esc(value)}"/>`;
const NO_DD = '<data_defined_properties><Option type="Map"><Option name="name" type="QString" value=""/><Option name="properties"/><Option name="type" type="QString" value="collection"/></Option></data_defined_properties>';

function dashStyle(s: SymbolStyle['outlineStyle']): string {
  return s ?? 'solid';
}

function symbol(id: string, s: SymbolStyle, geom: QmlGeometry): string {
  const alpha = s.opacity ?? 1;
  if (geom === 'Polygon') {
    return `<symbol type="fill" name="${esc(id)}" alpha="1" clip_to_extent="1" force_rhr="0">${NO_DD}<layer class="SimpleFill" enabled="1" locked="0" pass="0"><Option type="Map">`
      + opt('border_width_map_unit_scale', '3x:0,0,0,0,0,0')
      + opt('color', s.fill ? rgba(s.fill, alpha) : '0,0,0,0')
      + opt('joinstyle', 'bevel') + opt('offset', '0,0') + opt('offset_map_unit_scale', '3x:0,0,0,0,0,0') + opt('offset_unit', 'MM')
      + opt('outline_color', rgba(s.outline)) + opt('outline_style', dashStyle(s.outlineStyle)) + opt('outline_width', String(s.outlineWidth)) + opt('outline_width_unit', 'MM')
      + opt('style', s.fill ? 'solid' : 'no')
      + '</Option>' + NO_DD + '</layer></symbol>';
  }
  if (geom === 'LineString') {
    return `<symbol type="line" name="${esc(id)}" alpha="1" clip_to_extent="1" force_rhr="0">${NO_DD}<layer class="SimpleLine" enabled="1" locked="0" pass="0"><Option type="Map">`
      + opt('capstyle', 'square') + opt('joinstyle', 'bevel') + opt('line_color', rgba(s.outline)) + opt('line_style', dashStyle(s.outlineStyle))
      + opt('line_width', String(s.outlineWidth)) + opt('line_width_unit', 'MM') + opt('offset', '0') + opt('offset_unit', 'MM') + opt('use_custom_dash', '0')
      + '</Option>' + NO_DD + '</layer></symbol>';
  }
  return `<symbol type="marker" name="${esc(id)}" alpha="1" clip_to_extent="1" force_rhr="0">${NO_DD}<layer class="SimpleMarker" enabled="1" locked="0" pass="0"><Option type="Map">`
    + opt('color', rgba(s.fill ?? s.outline, alpha)) + opt('name', 'circle') + opt('outline_color', rgba(s.outline)) + opt('outline_style', 'solid')
    + opt('outline_width', String(s.outlineWidth)) + opt('outline_width_unit', 'MM') + opt('size', '2') + opt('size_unit', 'MM')
    + '</Option>' + NO_DD + '</layer></symbol>';
}

/** Deterministic GUID-shaped key for rule-based renderers. */
function guid(n: number): string {
  const h = (k: number) => Math.imul(n + 1, 2654435761 + k * 40503) >>> 0;
  const hex = (v: number, len: number) => v.toString(16).padStart(8, '0').slice(0, len);
  return `{${hex(h(1), 8)}-${hex(h(2), 4)}-${hex(h(3), 4)}-${hex(h(4), 4)}-${hex(h(5), 8)}${hex(h(6), 4)}}`;
}

function renderer(r: RendererSpec, geom: QmlGeometry): string {
  if (r.kind === 'single') {
    return `<renderer-v2 type="singleSymbol" forceraster="0" symbollevels="0" enableorderby="0" referencescale="-1"><symbols>${symbol('0', r.symbol, geom)}</symbols><rotation/><sizescale/></renderer-v2>`;
  }
  if (r.kind === 'categorized') {
    const cats = r.categories.map((c, i) => `<category value="${esc(c.value)}" label="${esc(c.label)}" symbol="${i}" render="true" uuid="${guid(i)}"/>`);
    cats.push(`<category value="" label="Other" symbol="${r.categories.length}" render="true" uuid="${guid(r.categories.length)}"/>`);
    const syms = [...r.categories.map((c) => c.symbol), r.fallback].map((s, i) => symbol(String(i), s, geom));
    return `<renderer-v2 type="categorizedSymbol" attr="${esc(r.field)}" forceraster="0" symbollevels="0" enableorderby="0" referencescale="-1"><categories>${cats.join('')}</categories><symbols>${syms.join('')}</symbols><rotation/><sizescale/></renderer-v2>`;
  }
  const rules = r.rules.map((x, i) => `<rule key="${guid(100 + i)}" filter="${esc(x.filter)}" label="${esc(x.label)}" symbol="${i}"/>`);
  const syms = r.rules.map((x, i) => symbol(String(i), x.symbol, geom));
  return `<renderer-v2 type="RuleRenderer" forceraster="0" symbollevels="0" enableorderby="0" referencescale="-1"><rules key="${guid(99)}">${rules.join('')}</rules><symbols>${syms.join('')}</symbols></renderer-v2>`;
}

function labeling(l: LabelStyle, geom: QmlGeometry): string {
  const placement = geom === 'Polygon' ? 1 : geom === 'LineString' ? 2 : 0;
  return `<labeling type="simple"><settings calloutType="simple"><text-style fieldName="${esc(l.field)}" isExpression="0" fontFamily="Sans Serif" namedStyle="Regular" fontSize="${l.size}" fontSizeUnit="Point" fontWeight="50" textColor="${rgba(l.colour)}" textOpacity="1" fontItalic="0" fontUnderline="0" fontStrikeout="0" fontLetterSpacing="0" fontWordSpacing="0" blendMode="0" multilineHeight="1" previewBkgrdColor="255,255,255,255" useSubstitutions="0"><families/><text-buffer bufferDraw="1" bufferSize="0.8" bufferSizeUnits="MM" bufferColor="${rgba(l.bufferColour)}" bufferOpacity="1" bufferJoinStyle="128" bufferNoFill="1" bufferBlendMode="0"/></text-style><placement placement="${placement}" dist="0" distUnits="MM" centroidWhole="0" centroidInside="1" repeatDistance="0" priority="5"/><rendering scaleVisibility="0" scaleMin="0" scaleMax="0" labelPerPart="0" obstacle="1" obstacleFactor="1" obstacleType="1" drawLabels="1" displayAll="0" limitNumLabels="0" maxNumLabels="2000" minFeatureSize="0" mergeLines="0" upsidedownLabels="0" fontLimitPixelSize="0" fontMinPixelSize="3" fontMaxPixelSize="10000" zIndex="0"/><dd_properties><Option type="Map"><Option name="name" type="QString" value=""/><Option name="properties"/><Option name="type" type="QString" value="collection"/></Option></dd_properties></settings></labeling>`;
}

/** The complete QML text for a layer style. */
export function styleToQml(spec: StyleSpec, geom: QmlGeometry): string {
  const geomCode = geom === 'Point' ? 0 : geom === 'LineString' ? 1 : 2;
  const cats = spec.label ? 'Symbology|Labeling' : 'Symbology';
  return `<!DOCTYPE qgis PUBLIC 'http://mrcc.com/qgis.dtd' 'SYSTEM'>\n`
    + `<qgis version="3.28.0-Firenze" styleCategories="${cats}" labelsEnabled="${spec.label ? 1 : 0}" hasScaleBasedVisibilityFlag="0" minScale="100000000" maxScale="0">`
    + `<flags><Identifiable>1</Identifiable><Removable>1</Removable><Searchable>1</Searchable><Private>0</Private></flags>`
    + renderer(spec.renderer, geom)
    + (spec.label ? labeling(spec.label, geom) : '')
    + `<layerGeometryType>${geomCode}</layerGeometryType></qgis>\n`;
}
