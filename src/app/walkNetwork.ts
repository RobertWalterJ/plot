import type { NetLine } from '../principles/network.ts';
import type { Doc } from './docmodel.ts';
import type { FabricResult } from './subdivide.ts';

/** Every way on foot in a layout: its streets, walkways and paths in parks, joined where they meet. A layout saved without them has its streets and the walkways alone. */
export const walkNetwork = (doc: Pick<Doc, 'streets'>, fabric: Pick<FabricResult, 'walkways' | 'network'>): NetLine[] =>
  fabric.network ?? [...doc.streets.map((s): NetLine => ({ id: s.id, points: s.points, kind: 'street' })), ...fabric.walkways.map((w): NetLine => ({ id: w.id, points: w.centreline, kind: 'walkway' }))];
