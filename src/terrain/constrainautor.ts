// Uses @kninnug/constrainautor (ISC, Marco Gunnink). Credited in NOTICE.
/**
 * Typed entry for @kninnug/constrainautor (ISC). The package ships its
 * TypeScript source as its type entry, which does not compile under this
 * project's strict index checks, and tsconfig path mapping would break tsx
 * scripts. So the compiled ES module is imported by relative path and given
 * the narrow type this project uses.
 */
// @ts-expect-error: no declaration file for the compiled module; typed below.
import Impl from '../../node_modules/@kninnug/constrainautor/lib/Constrainautor.mjs';
import type Delaunator from 'delaunator';

export interface ConstrainautorInstance {
  del: Delaunator<ArrayLike<number>>;
  constrainOne(p1: number, p2: number): number;
  untriangulatedPoints(): number[];
}

export const Constrainautor = Impl as new (del: Delaunator<ArrayLike<number>>, edges?: readonly [number, number][]) => ConstrainautorInstance;
