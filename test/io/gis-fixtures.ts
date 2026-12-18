import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DOMParser } from '@xmldom/xmldom';
import { polygon, pt, rect } from '../../src/geometry/index.ts';
import { generateLots, type Typology } from '../../src/generators/lots/index.ts';
import { placeMassing } from '../../src/generators/massing/index.ts';
import { generateParking } from '../../src/generators/parking/index.ts';
import { generateRoads, type Centreline } from '../../src/generators/roads/index.ts';
import { combineRulesets, loadRuleset, type Ruleset } from '../../src/rules/index.ts';
import { buildGisLayers, type GisLayerSet } from '../../src/io/gisLayers.ts';
import { loadSql, type SqlJsStatic } from '../../src/io/sqlite.ts';
import { readJson, root, toronto } from '../helpers.ts';

export const fixtureBytes = (name: string): Uint8Array => new Uint8Array(readFileSync(root + 'fixtures/' + name));
export const fixtureText = (name: string): string => readFileSync(root + 'fixtures/' + name, 'utf8');

let sqlP: Promise<SqlJsStatic> | null = null;
/** sql.js with the wasm read from node_modules. */
export const sql = (): Promise<SqlJsStatic> => (sqlP ??= (() => {
  const wasm = createRequire(import.meta.url).resolve('sql.js/dist/sql-wasm.wasm');
  return loadSql({ wasmBinary: new Uint8Array(readFileSync(wasm)) });
})());

export function parseXml(text: string): Document {
  const errors: string[] = [];
  const doc = new DOMParser({ onError: (_l: string, m: string) => { errors.push(m); } }).parseFromString(text, 'text/xml') as unknown as Document;
  if (errors.length) throw new Error(`XML not well formed: ${errors[0]}`);
  return doc;
}

const rules = combineRulesets(
  loadRuleset(readJson('rulesets/toronto-569-2013/residential-zones.json')),
  loadRuleset(readJson('rulesets/example/road-classes.json')),
);
const fx = readJson('fixtures/subdivision-10ha.json') as { site: number[][]; centrelines: { id: string; roadClass: string; points: number[][] }[] };
const mix: Typology[] = [
  { id: 'detached', kind: 'detached', zone: 'RD', share: 40 },
  { id: 'semi', kind: 'semi-detached', zone: 'RS', share: 30 },
  { id: 'town', kind: 'townhouse', zone: 'RT', share: 30, unitsPerRow: { min: 3, max: 6 }, individualDriveway: true },
];

/** A full layer set from the generators on the synthetic 10 ha fixture, placed in UTM 17N. */
export function sampleSet(crs = 'EPSG:26917', placement = { origin: { x: 620000, y: 4840000 }, rotation: 0, scale: 1 }): GisLayerSet {
  const site = polygon(fx.site.map(([x, y]) => pt(x!, y!)));
  const centrelines: Centreline[] = fx.centrelines.map((c) => ({ ...c, points: c.points.map(([x, y]) => pt(x!, y!)) }));
  const roads = generateRoads({ site, centrelines, rules });
  const lots = generateLots({ blocks: roads.blocks, row: roads.row, typologies: mix, mixBasis: 'units', rules, mode: 'as-of-right' });
  // force one relief lot so the status rule has something to show
  lots.lots[0]!.status = 'relief';
  const apt = loadRuleset(JSON.parse(readFileSync(root + 'rulesets/toronto-569-2013/apartment-zones.json', 'utf8')) as Ruleset);
  const massing = placeMassing({ lot: rect(0, 0, 60, 50), row: [rect(-20, -20, 80, 0)], rules: apt, design: { floorToFloor: 3, efficiency: 0.8, averageUnitArea: 70 } });
  const pk = combineRulesets(toronto(), loadRuleset(readJson('rulesets/ontario-191-11/accessible-parking.json')));
  const pf = readJson('fixtures/parking-site-1ha.geojson') as { geometry: { coordinates: number[][][] } };
  const parking = generateParking({
    boundary: polygon(pf.geometry.coordinates[0]!.slice(0, -1).map(([x, y]) => pt(x!, y!))), rules: pk, mode: 'as-of-right',
    params: { stallAngles: [90], perimeterStrip: 3, islandEvery: 10, islandWidth: 2.6, use: 'other', parkingZone: 'none', maxOptions: 1 },
  }).options[0]!;
  return buildGisLayers({
    georef: { crs, transform: placement }, site, roads, lots,
    walkways: [{ id: 'W1', centreline: [pt(0, 0), pt(30, 0)], polygon: [rect(0, -3, 30, 3)] }],
    openSpace: [rect(10, 10, 40, 40)], massings: [{ ...massing, block: 2 }], parking,
    typologyLabels: { semi: 'Semi-detached' },
  });
}
