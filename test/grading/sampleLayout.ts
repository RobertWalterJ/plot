/** The 10 ha sample subdivision with the synthetic topographic survey, built the way the app builds it. */
import { readFileSync } from 'node:fs';
import { polygon } from '../../src/geometry/index.ts';
import { freshDoc, bindingFor, centrelinesOf, makeRoot, syncBlocks, setAllBlocks } from '../../src/app/docmodel.ts';
import { importGround, type Ground } from '../../src/app/ground.ts';
import { gradingLayoutFrom, type GradingRequest } from '../../src/app/gradeRun.ts';
import { computeFabric, computeRoads } from '../../src/app/subdivide.ts';
import { SAMPLE_SUBDIVISION_SITE, SAMPLE_SUBDIVISION_STREETS } from '../../src/app/sample.ts';
import { DEFAULTS } from '../../src/app/defaults.ts';
import { toParkingParams } from '../../src/app/params.ts';
import { walk } from '../../src/core/zones.ts';
import { root } from '../helpers.ts';

export async function sampleGround(): Promise<Ground> {
  return importGround('topo-synthetic.dxf', new Uint8Array(readFileSync(root + 'fixtures/topo-synthetic.dxf')), SAMPLE_SUBDIVISION_SITE);
}

export function sampleLayout(): GradingRequest['layout'] {
  let doc = { ...freshDoc(), mode: 'subdivision' as const, boundary: SAMPLE_SUBDIVISION_SITE, streets: SAMPLE_SUBDIVISION_STREETS.map((s) => ({ ...s })) };
  doc.zones = makeRoot(doc.boundary, 'subdivision');
  const roads = computeRoads({ site: polygon(doc.boundary), streets: centrelinesOf(doc.streets), binding: bindingFor(doc, doc.zones.id), minBlockArea: DEFAULTS.minBlockArea });
  doc = { ...doc, zones: setAllBlocks(syncBlocks(doc.zones, doc.boundary, roads.blocks), 'lot_fabric') };
  const jobs = [...walk(doc.zones)].filter((w) => w.node.kind === 'block').map(({ node }) => ({ id: node.id, name: node.name, polygon: node.geometry, program: node.program?.kind, binding: bindingFor(doc, node.id) }));
  const fabric = computeFabric({ blocks: jobs, row: roads.row, typologies: doc.lotMix.typologies, mixBasis: doc.lotMix.mixBasis, parkingParams: toParkingParams(doc.params), maxLotDepth: doc.maxLotDepth ?? undefined, lotDepth: DEFAULTS.lotDepth, maxDepthRatio: DEFAULTS.maxDepthRatio });
  return gradingLayoutFrom(polygon(doc.boundary), fabric, roads);
}
