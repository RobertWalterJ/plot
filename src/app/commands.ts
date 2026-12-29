/**
 * Every action and setting as a command, for the palette (Ctrl+K). Commands
 * read the stores when they run, so the list can be built once per open.
 */
import { openProjectFile, saveProject } from './projectActions.ts';
import type { ProgramKind } from '../core/zones.ts';
import { HOUSE_STYLES, PATTERN_PRESETS } from '../principles/presets.ts';
import { patchPrinciples } from './pattern.ts';
import { exportNow } from './exportAction.ts';
import type { GisKind } from './exportGis.ts';
import type { ExportKind } from './exportPlan.ts';
import { SAMPLE_SITE } from './sample.ts';
import { allPresets, roadStandardsChange, zoningChange } from './rulesets.ts';
import { useStore } from './store.ts';
import { resolvedTheme } from './theme.ts';
import { STEPS, useUi, type Reveal, type Step } from './uiStore.ts';
import { newMeasure } from './measure.ts';
import { VIEWS } from './views.ts';
import { downloadText } from './download.ts';
import { GRADING_PRELIMINARY } from './gradingReport.ts';
import { quickYieldCsv, quickYieldFromForm, yieldFromLayout } from './yieldRun.ts';
import { yieldCsv, landBudgetCsv } from '../yield/index.ts';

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
  { label: 'Rear lanes: garages at the back', keywords: 'laneway alley principle', reveal: { step: 3, more: 'layout', focus: 'pr-lanes' } },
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
  { label: 'Relief thresholds: your limits', keywords: 'percent absolute schedule variance', reveal: { step: 4, tab: 'check', focus: 'relief-percent' } },
  { label: 'Scenario name', keywords: 'save compare', reveal: { step: 4, tab: 'yield', focus: 'scenario-name', yieldTab: 'scenarios' } },
  { label: 'Snap to grid', reveal: { step: 1, more: 'site', focus: 'snap-grid' } },
  { label: 'Topo datum and vertical offset', keywords: 'existing ground survey cgvd elevation convert', reveal: { step: 1, more: 'topo', focus: 'topo-datum' } },
  { label: 'Topo file units and shift', keywords: 'existing ground feet metres move place survey', reveal: { step: 1, more: 'topo', focus: 'topo-units' } },
  { label: 'Topo layer roles', keywords: 'existing ground contours spot heights breaklines ignore dxf', reveal: { step: 1, more: 'topo' } },
  { label: 'Quick zoning', keywords: 'standards yield setbacks lot area frontage coverage fsi parking user ruleset', reveal: { step: 2, more: 'quickzoning', focus: 'qz-name' } },
  { label: 'Grading standards loaded', keywords: 'not checked stormwater water balance excess soil rulesets', reveal: { step: 5, more: 'grading-settings' } },
  { label: 'Yield assumptions: floor area per unit, takeouts, parkland, density target', keywords: 'land budget jobs gfa', reveal: { step: 4, tab: 'yield', yieldTab: 'layout', more: 'yield-settings' } },
  { label: 'Sheet size', keywords: 'export A1 A2 A3 A4 ARCH-D', reveal: { step: 6, more: 'sheet-setup', focus: 'export-sheet' } },
  { label: 'Sheet orientation', reveal: { step: 6, more: 'sheet-setup', focus: 'export-orientation' } },
  { label: 'Plan scale', reveal: { step: 6, more: 'sheet-setup', focus: 'export-scale-select' } },
  { label: 'Title block: project title', reveal: { step: 6, more: 'sheet-setup', focus: 'export-project' } },
  { label: 'Lot numbers on the mock-up', reveal: { legend: true, focus: 'opt-numbers' } },
  { label: 'Houses on the mock-up', reveal: { legend: true, focus: 'opt-houses' } },
  { label: 'Building envelopes on the mock-up', reveal: { legend: true, focus: 'opt-envelopes' } },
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
  add('Edit', 'Fit the site in view', () => ui().fitPlan(), { keywords: 'zoom', shortcut: 'F' });
  add('Edit', 'Measure a distance or an area', () => { if (st().doc.boundary.length < 3) { ui().showToast('Add a site first'); return; } ui().setMeasure(newMeasure()); }, { keywords: 'ruler tape dimension length bearing perimeter', shortcut: 'M' });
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
  add('Site', 'Survey constraints: show or hide on the plan', () => { reveal({ step: 1 }); useUi.getState().setSurveyShow(!useUi.getState().surveyShow); }, { keywords: 'survey title easement reserve widening review overlay' });
  add('Site', 'Survey constraints: ignore all or respect them', () => { const s = useStore.getState(); if (s.doc.survey) s.setSurveyIgnoreAll(!s.doc.survey.ignoreAll); else useUi.getState().showToast('No survey review in this project'); }, { keywords: 'survey title easement ignore' });
  add('Site', 'Clear the site', () => { st().run('Clear site', { boundary: [], others: [] }, `clear:${Date.now()}`); st().select({}); });
  add('Site', 'Toggle snap to grid', () => st().setGridOn(!st().gridOn));

  add('Rules', 'Change the by-law', () => reveal({ step: 2, more: 'bylaw', focus: 'zoning-select' }), { keywords: 'zoning toronto' });
  for (const p of allPresets().filter((x) => x.kind === 'zoning' || x.kind === 'accessibility' || x.kind === 'engineering')) {
    const key = p.kind === 'zoning' ? 'zoningId' : p.kind === 'accessibility' ? 'accessId' : 'engineeringId';
    add('Rules', `Use ${p.kind === 'zoning' ? 'by-law' : p.kind === 'accessibility' ? 'accessibility standard' : 'road standards'}: ${p.label}`, () => st().run('Ruleset', p.kind === 'zoning' ? zoningChange(st().doc, p.id) : p.kind === 'engineering' ? roadStandardsChange(st().doc, p.id) : { [key]: p.id, settings: {} }, `ruleset:${p.kind}`), { keywords: p.kind });
  }
  add('Rules', 'Edit rulesets', () => st().setRulesetEditor(true), { keywords: 'custom municipality new import export csv json' });
  add('Rules', 'New municipality (custom ruleset)', () => st().setRulesetEditor(true), { keywords: 'copy template' });

  add('Layout', 'Parking mode', () => { st().setMode('parking'); ui().setStep(3); }, { keywords: 'surface parking stalls' });
  add('Layout', 'Subdivision mode', () => { st().setMode('subdivision'); ui().setStep(3); }, { keywords: 'streets lots blocks' });
  add('Layout', 'Draw a street', () => { st().setMode('subdivision'); ui().setStep(3); st().startStreet(); }, { keywords: 'centreline road' });
  add('Layout', 'Curve mode for streets: toggle', () => st().setStreetCurve(!st().streetCurve), { keywords: 'arc alt' });
  add('Site', 'Load the sample suburb (curved streets)', () => { st().setMode('subdivision'); st().loadSampleSuburb(); ui().setStep(3); }, { keywords: 'curvilinear crescent cul-de-sac example' });
  for (const s of HOUSE_STYLES) add('Layout', `House style: ${s.label}`, () => { st().setMode('subdivision'); st().applyHouseStylePreset(s.id); ui().setStep(3); }, { keywords: `preset lots ${s.description}` });
  for (const p of PATTERN_PRESETS) add('Layout', `Pattern: ${p.label}`, () => { st().setMode('subdivision'); st().applyPatternPreset(p.id); ui().setStep(3); }, { keywords: `preset ${p.id} ${p.description}` });
  add('Layout', 'Propose a street grid (replace streets)', () => { const c = st().doc.streets[0]?.roadClass ?? 'local'; st().proposeStreetGrid('replace', c); }, { keywords: 'assisted' });
  add('Layout', 'Add a proposed street grid', () => { const c = st().doc.streets[0]?.roadClass ?? 'local'; st().proposeStreetGrid('add', c); });
  add('Layout', 'Place the station', () => { ui().setStep(3); st().startPlacingStation(); }, { keywords: 'transit tod' });
  add('Layout', 'Clear the station', () => st().placeStation(null));
  const principle = (label: string, section: 'midblock' | 'lanes' | 'cluster' | 'tod', on: boolean) =>
    add('Layout', `${label}: ${on ? 'on' : 'off'}`, () => { const p = st().doc.principles; st().setPrinciples('Principles', patchPrinciples(p, section, { on } as never), `pr:${section}:on`); }, { keywords: `principle ${section} ${section === 'tod' ? 'transit station' : section === 'lanes' ? 'rear lane laneway garage' : section === 'midblock' ? 'walkway block length' : 'open space conservation'}` });
  for (const on of [true, false]) { principle('Mid-block connections', 'midblock', on); principle('Rear lanes', 'lanes', on); principle('Cluster open space', 'cluster', on); principle('Transit-oriented gradient', 'tod', on); }
  for (const p of PROGRAMS) add('Layout', `Set every block to: ${p.label}`, () => st().assignAllBlocks(p.kind), { keywords: 'program zone' });
  add('Layout', 'Leave every block unassigned', () => st().assignAllBlocks(null));
  for (const m of [['as-of-right', 'As of right'], ['flex', 'Flex within zoning'], ['relief', 'Relief / variance']] as const) {
    add('Layout', `Site compliance mode: ${m[1]}`, () => st().assignZoneMode(st().doc.zones.id, m[0]), { keywords: 'variance' });
  }
  add('Project', 'Projects in this browser', () => ui().setProjects(true), { keywords: 'list switch new recent' });
  add('Project', 'Save project to a file', saveProject, { keywords: 'download backup' });
  add('Project', 'Open a project file', openProjectFile, { keywords: 'load import' });
  for (const [mode, label] of [['typology', 'Colour by program'], ['status', 'Colour by compliance']] as const) add('View', label, () => st().setLotColour(mode), { keywords: 'relief hatch pass' });

  add('Check', 'Show the results tables', () => ui().setStep(4), { keywords: 'stats compliance metrics' });
  add('Check', 'Compare versions', () => reveal({ step: 4, tab: 'yield', yieldTab: 'scenarios', focus: 'scenario-name' }));
  add('Check', 'Save the plan as a version', () => reveal({ step: 4, tab: 'yield', yieldTab: 'scenarios', focus: 'scenario-name' }));
  add('Check', 'Relief schedule', () => ui().setStep(4), { keywords: 'variance deviation csv' });

  for (const v of VIEWS) add('View', `View: ${v.label}${v.ready ? '' : ' (coming later)'}`, () => {
    if (!v.ready) { ui().showToast(`${v.label} is coming later`); return; }
    if (v.requiresGround && !st().doc.ground) { ui().showToast('Import elevation data first (Site step)'); return; }
    if (!v.modes.includes(st().doc.mode)) { ui().showToast(`${v.label} needs ${v.modes.join(' or ')} mode`); return; }
    ui().setView(v.id);
    ui().setStep(v.id === 'grading' ? 5 : 6);
  });

  // Terrain, grading and yield.
  const needGround = (fn: () => void) => () => { if (!st().doc.ground) { ui().showToast('Import elevation data first (Site step)'); return; } fn(); };
  add('Terrain', 'Import topo (DXF, CSV or GeoTIFF)', () => { reveal({ step: 1 }); setTimeout(() => document.querySelector<HTMLElement>('[data-testid="import-topo"], [data-testid="topo-input"]')?.click(), 80); }, { keywords: 'existing ground survey elevation contours dem' });
  add('Terrain', 'Remove the topo', needGround(() => st().removeGround()));
  add('Terrain', 'Terrain view: show or hide', needGround(() => ui().setTerrainView({ on: !ui().terrainView.on })), { keywords: 'contours slope hillshade flow ponding', shortcut: 'T' });
  add('Terrain', 'Terrain shading: hillshade', needGround(() => ui().setTerrainView({ on: true, shade: 'hillshade' })));
  add('Terrain', 'Terrain shading: slope bands', needGround(() => ui().setTerrainView({ on: true, shade: 'slope' })), { keywords: 'colour blind safe' });
  add('Terrain', 'Terrain shading: none', needGround(() => ui().setTerrainView({ on: true, shade: 'off' })));
  for (const [key, label] of [['contours', 'Contours'], ['flow', 'Flow paths'], ['ponds', 'Ponding spots']] as const) {
    add('Terrain', `Terrain: ${label} show or hide`, needGround(() => ui().setTerrainView({ on: true, [key]: !ui().terrainView[key] })));
  }
  add('Grading', 'Grading: show on the plan', () => { if (!st().doc.ground) { ui().showToast('Import elevation data first (Site step)'); return; } st().setMode('subdivision'); ui().setView('grading'); ui().setStep(5); }, { keywords: 'drainage first floor swales cut fill lot grading' });
  add('Grading', 'Grading: results and violations', () => { ui().setStep(5); }, { keywords: 'earthwork stormwater water balance rules citations' });
  for (const [key, label] of [['ffe', 'First-floor levels'], ['types', 'Lot drainage types'], ['swales', 'Swales'], ['spots', 'Spot elevations']] as const) {
    add('Grading', `Grading: ${label} show or hide`, () => ui().setGradingShow({ [key]: !ui().gradingShow[key] }));
  }
  add('Grading', 'Grading: cut and fill map', () => ui().setGradingShow({ ground: 'cutfill' }), { keywords: 'earthwork' });
  add('Grading', 'Grading: catchments map', () => ui().setGradingShow({ ground: 'catchments' }), { keywords: 'inlets stormwater' });
  add('Grading', 'Grading: plain ground', () => ui().setGradingShow({ ground: 'none' }));
  add('Grading', 'Grading: clear all pins', () => st().patchGrading('Clear pins', { pins: [] }, 'pins-clear'), { keywords: 'unpin' });
  add('Grading', 'Grading: standards and settings', () => reveal({ step: 4, more: 'grading-settings' }), { keywords: GRADING_PRELIMINARY });

  add('Yield', 'Open yield', () => ui().setYieldOpen(true, 'layout'), { keywords: 'land budget density parkland people jobs units per hectare' });
  add('Yield', 'Quick yield (parcel area, no layout)', () => { ui().setYieldOpen(true, 'quick'); }, { keywords: 'estimate range low likely high fsi density lots' });
  add('Yield', 'Save the yield as a version', () => { ui().setYieldOpen(true, 'scenarios'); }, { keywords: 'compare scenarios' });
  add('Yield', 'Yield: download CSV', () => {
    const s = st(); const y = s.sub.fabric && s.sub.roads ? yieldFromLayout(s.doc, s.sub.roads, s.sub.fabric) : null;
    if (!y) { ui().showToast('Lay out a subdivision with lots first'); return; }
    downloadText('plot-yield.csv', yieldCsv(y), 'text/csv'); ui().showToast('Saved plot-yield.csv');
  }, { keywords: 'export' });
  add('Yield', 'Yield: download land budget CSV', () => {
    const s = st(); const y = s.sub.fabric && s.sub.roads ? yieldFromLayout(s.doc, s.sub.roads, s.sub.fabric) : null;
    if (!y) { ui().showToast('Lay out a subdivision with lots first'); return; }
    downloadText('plot-land-budget.csv', landBudgetCsv(y.land), 'text/csv'); ui().showToast('Saved plot-land-budget.csv');
  }, { keywords: 'export takeouts' });
  add('Yield', 'Quick yield: download CSV', () => {
    try { downloadText('plot-quick-yield.csv', quickYieldCsv(quickYieldFromForm(st().doc)), 'text/csv'); ui().showToast('Saved plot-quick-yield.csv'); } catch (e) { ui().showToast(e instanceof Error ? e.message : 'Quick yield is not ready'); }
  }, { keywords: 'export estimate' });
  add('Rules', 'Quick zoning form', () => reveal({ step: 2, more: 'quickzoning', focus: 'qz-name' }), { keywords: 'user ruleset standards yield' });
  const exports: [ExportKind, string][] = [['dxf', 'DXF drawing'], ['pdf', 'PDF sheet'], ['geojson', 'GeoJSON'], ['csv-schedule', 'CSV land use schedule'], ['csv-lots', 'CSV lot table'], ['csv-stats', 'CSV parking statistics']];
  for (const [k, label] of exports) add('Export', `Export ${label}`, () => void exportNow(k).then((m) => ui().showToast(m)), { keywords: 'download save draft plan site plan' });
  const gis: [GisKind, string][] = [['gpkg', 'GeoPackage'], ['shp', 'Shapefiles (zip)'], ['geojson-lonlat', 'GeoJSON in longitude and latitude']];
  for (const [k, label] of gis) add('Export', `Export ${label}`, () => void exportNow(k).then((m) => ui().showToast(m)), { keywords: 'gis qgis map layers download' });

  add('Interface', 'Toggle light and dark', () => ui().setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark'), { keywords: 'theme appearance' });
  add('Interface', 'Follow the system theme', () => ui().setTheme('system'));
  add('Interface', 'Clean view: hide the interface', () => ui().setClean(!ui().clean), { keywords: 'hide cards presentation screenshot', shortcut: 'H' });
  add('Interface', 'Isolate the selection', () => ui().setIsolate(!ui().isolate), { keywords: 'focus dim', shortcut: 'I' });
  add('Interface', 'Show keyboard shortcuts', () => ui().setHelp(true), { shortcut: '?' });
  add('Interface', 'Street centrelines on the plan: show or hide', () => ui().setShow({ showCentrelines: !ui().showCentrelines }), { keywords: 'dashed lines' });
  add('Interface', 'Boundary dimensions on the plan: show or hide', () => ui().setShow({ showEdgeDims: !ui().showEdgeDims }), { keywords: 'edge lengths' });
  add('Interface', 'Block labels on the plan: show or hide', () => ui().setShow({ showBlockLabels: !ui().showBlockLabels }));
  add('Interface', 'Lot numbers on the plan: show or hide', () => ui().setShow({ showNumbers: !ui().showNumbers }));
  add('Interface', 'Buildings and landscape: show or hide', () => ui().setShow({ showHouses: !ui().showHouses }), { keywords: 'houses homes footprints garages driveways' });
  add('Interface', 'Building envelopes on the plan: show or hide', () => ui().setShow({ showEnvelopes: !ui().showEnvelopes }));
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
