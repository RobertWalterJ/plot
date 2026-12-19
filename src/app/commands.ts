/**
 * Every action and setting as a command, for the palette (Ctrl+K). Commands
 * read the stores when they run, so the list can be built once per open.
 */
import type { ProgramKind } from '../core/zones.ts';
import { PATTERN_PRESETS } from '../principles/presets.ts';
import { patchPrinciples } from './pattern.ts';
import { exportNow } from './exportAction.ts';
import type { GisKind } from './exportGis.ts';
import type { ExportKind } from './exportPlan.ts';
import { SAMPLE_SITE } from './sample.ts';
import { allPresets } from './rulesets.ts';
import { useStore } from './store.ts';
import { resolvedTheme } from './theme.ts';
import { STEPS, useUi, type Reveal, type Step } from './uiStore.ts';
import { VIEWS } from './views.ts';

export interface Command {
  id: string;
  label: string;
  group: string;
  /** Extra words that should find this command. */
  keywords?: string;
  shortcut?: string;
  run: () => void;
}

const st = () => useStore.getState();
const ui = () => useUi.getState();
const reveal = (r: Reveal) => ui().reveal(r);

/** Controls that can be reached by name: step, More section, and the control to focus. */
export const SETTINGS: { label: string; keywords?: string; reveal: Reveal }[] = [
  { label: 'Lot depth limit', keywords: 'maximum depth back land', reveal: { step: 3, more: 'layout', focus: 'max-depth' } },
  { label: 'Mix basis (units, frontage, lots)', keywords: 'share target', reveal: { step: 3, more: 'layout', focus: 'mix-basis' } },
  { label: 'Target frontage', keywords: 'flex relief slider detached semi townhouse', reveal: { step: 3, more: 'layout', focus: 'target-detached' } },
  { label: 'Street grid spacing', keywords: 'propose grid angle', reveal: { step: 3, more: 'layout', focus: 'grid-x' } },
  { label: 'Mid-block connections: maximum block length', keywords: 'walkway principle', reveal: { step: 3, more: 'layout', focus: 'pr-midblock' } },
  { label: 'Cluster open space: share of site', keywords: 'principle conservation', reveal: { step: 3, more: 'layout', focus: 'pr-cluster' } },
  { label: 'Transit-oriented gradient: core and edge distance', keywords: 'tod station apartment', reveal: { step: 3, more: 'layout', focus: 'pr-tod' } },
  { label: 'Apartment massing: floor to floor height', keywords: 'storey', reveal: { step: 3, more: 'layout', focus: 'ms-ftf' } },
  { label: 'Apartment massing: efficiency', reveal: { step: 3, more: 'layout', focus: 'ms-eff' } },
  { label: 'Apartment massing: average unit size', reveal: { step: 3, more: 'layout', focus: 'ms-unit' } },
  { label: 'Zoning map inputs: HT, ST, d, u', keywords: 'height storeys density units overlay', reveal: { step: 3, more: 'layout', focus: 'ms-ht' } },
  { label: 'Metric distances: walk radius, park radius', keywords: 'walkshed', reveal: { step: 3, more: 'layout', focus: 'pr-r1' } },
  { label: 'Stall angles', keywords: 'parking 90 60 45 parallel', reveal: { step: 3, focus: 'angle-90' } },
  { label: 'Parking use', keywords: 'residential medical', reveal: { step: 3, focus: 'param-use' } },
  { label: 'Parking compliance mode', keywords: 'as of right flex relief', reveal: { step: 3, focus: 'parking-mode-select' } },
  { label: 'Perimeter strip', keywords: 'parking landscape', reveal: { step: 3, more: 'parking', focus: 'param-perimeter' } },
  { label: 'Landscape island spacing and width', keywords: 'parking', reveal: { step: 3, more: 'parking', focus: 'param-island-every' } },
  { label: 'Parking layouts to compare', reveal: { step: 3, more: 'parking', focus: 'param-layouts' } },
  { label: 'Parking zone', reveal: { step: 3, more: 'parking', focus: 'param-zone' } },
  { label: 'Type A accessible policy', keywords: 'accessible', reveal: { step: 3, more: 'parking', focus: 'param-typea' } },
  { label: 'Required stalls (minimum, maximum)', reveal: { step: 3, more: 'parking', focus: 'param-req-min' } },
  { label: 'Accessibility standard', reveal: { step: 2, more: 'rules', focus: 'access-select' } },
  { label: 'Road standards', keywords: 'engineering right of way', reveal: { step: 2, more: 'rules', focus: 'engineering-select' } },
  { label: 'Relief thresholds: minor variance limits', keywords: 'percent absolute schedule', reveal: { step: 4, focus: 'relief-percent' } },
  { label: 'Scenario name', keywords: 'save compare', reveal: { step: 4, focus: 'scenario-name' } },
  { label: 'Snap to grid', reveal: { step: 1, more: 'site', focus: 'snap-grid' } },
  { label: 'Sheet size', keywords: 'export A1 A2 A3 A4 ARCH-D', reveal: { step: 5, focus: 'export-sheet' } },
  { label: 'Sheet orientation', reveal: { step: 5, focus: 'export-orientation' } },
  { label: 'Plan scale', reveal: { step: 5, focus: 'export-scale-select' } },
  { label: 'Title block: project title', reveal: { step: 5, focus: 'export-project' } },
  { label: 'Lot numbers on the mock-up', reveal: { step: 5, focus: 'opt-numbers' } },
  { label: 'Building envelopes on the mock-up', reveal: { step: 5, focus: 'opt-envelopes' } },
];

const PROGRAMS: { kind: ProgramKind; label: string }[] = [
  { kind: 'lot_fabric', label: 'Lot fabric' }, { kind: 'surface_parking', label: 'Surface parking' }, { kind: 'open_space', label: 'Open space' },
  { kind: 'swm_facility', label: 'Stormwater facility' }, { kind: 'manual', label: 'Manual' },
];

export function buildCommands(): Command[] {
  const out: Command[] = [];
  const add = (group: string, label: string, run: () => void, extra: Partial<Command> = {}) => out.push({ id: `${group}:${label}`, group, label, run, ...extra });

  for (const s of STEPS) add('Go to', `Step ${s.n}: ${s.title}`, () => ui().setStep(s.n), { keywords: `${s.title} go step ${s.n}`, shortcut: `${s.n}` });

  add('Edit', 'Undo', () => st().undo(), { shortcut: 'Ctrl+Z' });
  add('Edit', 'Redo', () => st().redo(), { shortcut: 'Ctrl+Shift+Z' });
  add('Edit', 'Fit the site in view', () => st().fit(), { keywords: 'zoom', shortcut: 'F' });
  add('Edit', 'Deselect', () => st().select({}), { shortcut: 'Esc' });
  add('Edit', 'Delete selected node or street', () => st().deleteSelectedNode(), { shortcut: 'Del', keywords: 'remove' });

  add('Site', 'Draw the site boundary', () => { ui().setStep(1); st().startDrawing(); }, { keywords: 'polygon new' });
  add('Site', 'Load the sample subdivision site', () => { st().setMode('subdivision'); st().loadSampleSubdivision(); ui().setStep(3); }, { keywords: '10 ha example streets' });
  add('Site', 'Load the sample parking site', () => { st().setMode('parking'); st().loadBoundary(SAMPLE_SITE); ui().setStep(3); }, { keywords: '1 ha example' });
  add('Site', 'Import a DXF or GeoJSON file', () => { reveal({ step: 1 }); setTimeout(() => document.querySelector<HTMLElement>('[data-testid="import-file"]')?.click(), 60); }, { keywords: 'open upload' });
  add('Site', 'Import a survey (DXF, GeoJSON, Shapefile zip, GeoPackage)', () => { reveal({ step: 1 }); setTimeout(() => document.querySelector<HTMLElement>('[data-testid="import-file"]')?.click(), 60); }, { keywords: 'gis open upload georeferenced boundary candidates' });
  add('Site', 'Coordinate system', () => reveal({ step: 1, more: 'site', focus: 'crs-select' }), { keywords: 'crs utm mtm epsg georeference projection' });
  add('Site', 'Place on map', () => reveal({ step: 1, more: 'site', focus: 'place-start' }), { keywords: 'locate position rotate drag basemap sketch' });
  add('Site', 'Map: show or hide', () => useUi.getState().setBasemap({ on: !useUi.getState().basemap.on }), { keywords: 'basemap openstreetmap tiles' });
  add('Site', 'Map source: OpenStreetMap', () => useUi.getState().setBasemap({ provider: 'osm' }), { keywords: 'basemap tiles' });
  add('Site', 'Map source: custom XYZ tiles', () => reveal({ step: 1, more: 'site', focus: 'basemap-provider' }), { keywords: 'basemap tiles url attribution' });
  add('Site', 'Survey reference layers: show or hide', () => useUi.getState().setShowReference(!useUi.getState().showReference), { keywords: 'buildings lines imported' });
  add('Site', 'Clear the site', () => { st().run('Clear site', { boundary: [], others: [] }, `clear:${Date.now()}`); st().select({}); });
  add('Site', 'Toggle snap to grid', () => st().setGridOn(!st().gridOn));

  add('Rules', 'Change the by-law', () => reveal({ step: 2, more: 'bylaw', focus: 'zoning-select' }), { keywords: 'zoning toronto' });
  for (const p of allPresets()) {
    const key = p.kind === 'zoning' ? 'zoningId' : p.kind === 'accessibility' ? 'accessId' : 'engineeringId';
    add('Rules', `Use ${p.kind === 'zoning' ? 'by-law' : p.kind === 'accessibility' ? 'accessibility standard' : 'road standards'}: ${p.label}`, () => st().run('Ruleset', { [key]: p.id, ...(p.kind === 'engineering' ? {} : { settings: {} }) }, `ruleset:${p.kind}`), { keywords: p.kind });
  }
  add('Rules', 'Edit rulesets', () => st().setRulesetEditor(true), { keywords: 'custom municipality new import export csv json' });
  add('Rules', 'New municipality (custom ruleset)', () => st().setRulesetEditor(true), { keywords: 'copy template' });

  add('Layout', 'Parking mode', () => { st().setMode('parking'); ui().setStep(3); }, { keywords: 'surface parking stalls' });
  add('Layout', 'Subdivision mode', () => { st().setMode('subdivision'); ui().setStep(3); }, { keywords: 'streets lots blocks' });
  add('Layout', 'Draw a street', () => { st().setMode('subdivision'); ui().setStep(3); st().startStreet(); }, { keywords: 'centreline road' });
  add('Layout', 'Curve mode for streets: toggle', () => st().setStreetCurve(!st().streetCurve), { keywords: 'arc alt' });
  add('Site', 'Load the sample suburb (curved streets)', () => { st().setMode('subdivision'); st().loadSampleSuburb(); ui().setStep(3); }, { keywords: 'curvilinear crescent cul-de-sac example' });
  for (const p of PATTERN_PRESETS) add('Layout', `Pattern: ${p.label}`, () => { st().setMode('subdivision'); st().applyPatternPreset(p.id); ui().setStep(3); }, { keywords: `preset ${p.id} ${p.description}` });
  add('Layout', 'Propose a street grid (replace streets)', () => { const c = st().doc.streets[0]?.roadClass ?? 'local'; st().proposeStreetGrid('replace', c); }, { keywords: 'assisted' });
  add('Layout', 'Add a proposed street grid', () => { const c = st().doc.streets[0]?.roadClass ?? 'local'; st().proposeStreetGrid('add', c); });
  add('Layout', 'Place the station', () => { ui().setStep(3); st().startPlacingStation(); }, { keywords: 'transit tod' });
  add('Layout', 'Clear the station', () => st().placeStation(null));
  const principle = (label: string, section: 'midblock' | 'cluster' | 'tod', on: boolean) =>
    add('Layout', `${label}: ${on ? 'on' : 'off'}`, () => { const p = st().doc.principles; st().setPrinciples('Principles', patchPrinciples(p, section, { on } as never), `pr:${section}:on`); }, { keywords: `principle ${section} ${section === 'tod' ? 'transit station' : section === 'midblock' ? 'walkway block length' : 'open space conservation'}` });
  for (const on of [true, false]) { principle('Mid-block connections', 'midblock', on); principle('Cluster open space', 'cluster', on); principle('Transit-oriented gradient', 'tod', on); }
  for (const p of PROGRAMS) add('Layout', `Set every block to: ${p.label}`, () => st().assignAllBlocks(p.kind), { keywords: 'program zone' });
  add('Layout', 'Leave every block unassigned', () => st().assignAllBlocks(null));
  for (const m of [['as-of-right', 'As of right'], ['flex', 'Flex within zoning'], ['relief', 'Relief / variance']] as const) {
    add('Layout', `Site compliance mode: ${m[1]}`, () => st().assignZoneMode(st().doc.zones.id, m[0]), { keywords: 'variance' });
  }
  for (const [mode, label] of [['typology', 'Colour by program'], ['status', 'Colour by compliance']] as const) add('View', label, () => st().setLotColour(mode), { keywords: 'relief hatch pass' });

  add('Check', 'Show the results tables', () => ui().setStep(4), { keywords: 'stats compliance metrics' });
  add('Check', 'Compare scenarios', () => reveal({ step: 4, focus: 'scenario-name' }));
  add('Check', 'Save the project as a scenario', () => reveal({ step: 4, focus: 'scenario-name' }));
  add('Check', 'Relief schedule', () => ui().setStep(4), { keywords: 'minor variance csv' });

  for (const v of VIEWS) add('View', `View: ${v.label}${v.ready ? '' : ' (coming later)'}`, () => { if (v.ready) { ui().setView(v.id); ui().setStep(5); } else ui().showToast(`${v.label} is coming later`); });
  const exports: [ExportKind, string][] = [['dxf', 'DXF drawing'], ['pdf', 'PDF sheet'], ['geojson', 'GeoJSON'], ['csv-schedule', 'CSV land use schedule'], ['csv-lots', 'CSV lot table'], ['csv-stats', 'CSV parking statistics']];
  for (const [k, label] of exports) add('Export', `Export ${label}`, () => void exportNow(k).then((m) => ui().showToast(m)), { keywords: 'download save draft plan site plan' });
  const gis: [GisKind, string][] = [['gpkg', 'GeoPackage'], ['shp', 'Shapefiles (zip)'], ['geojson-lonlat', 'GeoJSON in longitude and latitude']];
  for (const [k, label] of gis) add('Export', `Export ${label}`, () => void exportNow(k).then((m) => ui().showToast(m)), { keywords: 'gis qgis map layers download' });

  add('Interface', 'Toggle light and dark', () => ui().setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark'), { keywords: 'theme appearance' });
  add('Interface', 'Follow the system theme', () => ui().setTheme('system'));
  add('Interface', 'Clean view: hide the interface', () => ui().setClean(!ui().clean), { keywords: 'hide cards presentation screenshot', shortcut: 'H' });
  add('Interface', 'Isolate the selection', () => ui().setIsolate(!ui().isolate), { keywords: 'focus dim', shortcut: 'I' });
  add('Interface', 'Show keyboard shortcuts', () => ui().setHelp(true), { shortcut: '?' });
  add('Interface', 'Show or hide the legend', () => ui().setLegend(!ui().legendOpen));
  add('Interface', 'Hide or show the step card', () => ui().setCardOpen(!ui().cardOpen));

  for (const s of SETTINGS) add('Setting', s.label, () => reveal(s.reveal), { keywords: s.keywords });
  return out;
}

/** Rank commands against a query: every word must match; earlier and whole-word matches rank higher. */
export function searchCommands(cmds: readonly Command[], query: string, limit = 60): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return cmds.slice(0, limit);
  const scored: { c: Command; score: number }[] = [];
  for (const c of cmds) {
    const label = c.label.toLowerCase();
    const hay = `${label} ${c.group.toLowerCase()} ${(c.keywords ?? '').toLowerCase()}`;
    let score = 0;
    let ok = true;
    for (const w of words) {
      const i = hay.indexOf(w);
      if (i < 0) { ok = false; break; }
      const inLabel = label.indexOf(w);
      score += inLabel >= 0 ? (inLabel === 0 || label[inLabel - 1] === ' ' ? 0 : 2) + inLabel * 0.01 : 6 + i * 0.01;
    }
    if (ok) scored.push({ c, score });
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((x) => x.c);
}

export type { Step };
