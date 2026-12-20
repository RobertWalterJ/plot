# Proposal: whole-frontage lot cutter

Status: draft for review. Not built. Replaces the strip-then-repair parts of the Phase 8 and 9 cutter (SPEC 7.3) if adopted.

## 1. Why

The Phase 8 cutter divides each strip of a block on its own, then tries to rescue the land left between strips. Every rescue step added since (reclaim, recut, cornerFirst, rearShare, reshare, swing, splitLarge) clears one or two more pieces. On the 11 test sites the failed pieces went 36, 27, 24, 28, 25, 22, 20 across seven rounds of fixes. The rate of progress shows the method, not the tuning, is the limit:

- Leftovers are structural. Strips meet at corners, at turning circles and where curved and straight frontage join. Cutting each strip greedily and patching what remains guarantees wedges there.
- A patch sees one piece and its neighbours. It cannot move a side line three lots away to make room, which is what a designer does.
- Some leftovers are set by the street layout. Outside a convex corner of radius R, lots of depth D leave a corner excess of about 0.41 (R + D) that no cutting of that block can fill. Those need a different street geometry (or a deliberate park or knuckle), not a better cutter.

## 2. The idea in one paragraph

Lay out a block's whole frontage in one optimisation. Side lot lines are the decisions. A lot is the land between two side lines, the street in front and the block's rear line behind. Choosing side lines along a frontage is a one-dimensional problem: model each candidate side line as a node and each legal lot as an edge between two nodes, and the best division of the frontage is the best path through that graph. Dynamic programming finds it exactly. Every edge is a lot that has already passed the full gate, so every lot in the answer is legal. Because consecutive lots share a node, they share their side line exactly, so the partition has no gaps by construction. Where no path exists the result says so before cutting, and says where and why.

## 3. Geometry

### 3.1 Frontage loop and rear line

- Frontage chains and cells come from `cells.ts` as now. The cells' shared boundaries are the block's rear lines: the Voronoi of the frontage (the straight skeleton on a convex block), cut at the deepest lot. This decouples the two sides of a block: lots on either side of a rear line never interact except through the gate's lots-behind check.
- The frontage of one block face is a polyline parameterised by arc length s, measured along the setback line where the ruleset measures frontage there (`setbackMeasure`, existing).
- Where a block is deeper than two maximum lot depths, the rear line is the offset at the design depth (existing taper), and the interior is an interior block, as now.

### 3.2 Nodes: candidate side lines

A node is a side line: a station s on the frontage and a direction. Directions per station come from a small set:

1. The frontage normal (square to a straight street, radial on an arc).
2. The normal averaged over one and two lot widths (the "swing" that eases the turn from radial to square; existing `smooth` in `cutStrip`).
3. Square to the chord of the run the station sits in.
4. At a corner, square to each of the two streets.

Each node's line runs from the front point to where it first meets the rear line (or the block outline). A node is dropped if its line crosses the block outline or leaves the cell beyond a tolerance. Stations sit on a lattice along s (search setting, say 0.5 m), plus the exact ends of each chain and each curb return.

### 3.3 Edges: candidate lots

An edge joins node i to a later node j along the frontage. Its polygon is: front from s_i to s_j, side line j, the rear line between the two side lines' rear points, side line i back to the front. An edge exists only if:

- Its width at the setback is within the typology's range (minimum frontage plus corner widening where it is a corner lot, up to `design.lot.maxWidthFactor` times the typology width). This bounds the edges per node to a few dozen.
- The two side lines do not cross inside the lot.
- The lot passes the per-lot gate: lot rules (frontage, area, depth), shape (jagged, notched, vertices, hull, topology, sharp angle), a building envelope, label point, side lines within the skew limit, driveway clear of the curb return.

Edges are evaluated lazily and cached per (node, node, typology).

### 3.4 Corners and the closed loop

A block's frontage is a closed loop when streets surround it, else one or more open runs ending at the site boundary or open space.

- A corner lot is an edge whose front spans the curb return. Its two side lines are nodes of type 4 (square to each street), as `cornerFirst` builds them now. Its width carries the corner widening from the ruleset.
- For a closed loop, break the cycle at one corner: for each candidate corner lot covering that corner, fix it and solve the remaining open run. Keep the best. The cost is a factor of the corner candidates, typically under 50.
- Reflex corners (the street bending round the block) produce knuckle lots: an edge spanning the reflex vertex whose rear takes the corner land behind it. These are exempt from the area and depth ratios, as now (OPEN_QUESTIONS Y19).

### 3.5 Open land in the path

Some frontage legitimately holds no lots: a park or walkway block, the end of a run against conservation land, land at a corner that cannot hold a corner lot. These become "open" edges, allowed only where they meet their rules (park or walkway rules, at least the access width of frontage, at a run end or corner, never between two lots). They score below any lot, so the solver uses them only when no lot path exists.

## 4. Scoring

The path maximises, in this order (lexicographic, or weights far apart):

1. No open edge that is lot-sized (a lot-sized open piece is a failure; it should be rare and reported).
2. Number of lots, priced per typology (see mix below).
3. Evenness: penalty on the width difference between consecutive lots of the same typology, and on lots over the neighbour area ratio (1.5). Pairwise terms make the state (node, previous edge's typology and width bucket); a handful of buckets keeps this small.
4. Side lines as close to square or radial as possible (penalty by skew angle).
5. Corner and end lots within their targets.

### Mix

The site mix is global, so it cannot be scored inside one block exactly. Price each typology with a weight, solve every block, measure the mix, and adjust the weights (Lagrangian relaxation, a few rounds). Within a block, runs of one typology of at least `design.quality.runMin` are scored as a bonus, so a block face keeps a short width menu.

## 5. What it guarantees and what it does not

Guaranteed by construction:

- Every lot passed the full per-lot gate before it was a candidate.
- Adjacent lots share one side line exactly; rear lines are the cells' shared boundaries. The partition holds at 1e-6 m² without repair.
- No oversized lot: an edge wider than the width cap does not exist, so `splitLarge` is unnecessary.
- Infeasibility is explicit: if no full path exists, the best path with the fewest open edges is returned, and each open edge carries its reason (too shallow for an envelope, corner excess, too short for one lot).

Not guaranteed, still checked afterwards:

- Fabric checks across the rear line: at most 3 lots behind a lot, through lots at most 5% (a post-check; on failure, penalise and re-solve that face).
- Land the cells did not reach (interior or corner excess). It becomes an interior block, a park, or a knuckle lot. Where it cannot, it is reported against the street layout (section 7).

## 6. Cost

Per block face: stations N (about 2 per metre of frontage), directions per station k (up to 5), edges per node E (width range over lattice, about 20 to 40 per typology). Edges evaluated: N × k × E × typologies, each a polygon build plus a gate check. For 300 m of frontage: 600 × 5 × 30 × 3, about 270,000 candidates before pruning. That is too many at today's gate cost (about 1 ms). Pruning:

- Coarse to fine: solve on a 2 m lattice with directions 1 and 2 only, then refine within ±2 m of each chosen node.
- Cheap filters first (width, side-line crossing, depth) before the boolean operations and the envelope.
- Cache gate results; most candidates along a straight run are translates of each other.

Target: a site under 10 seconds, comparable to today.

## 7. Feedback to the street layout

The solver's best score per block (lots, open frontage, interior land and its causes) is the true yield of that block. The street layout (`principles/hierarchy.ts`, `curvilinear.ts`) currently scores unserved area plus street cost, which ignores how well blocks cut. Two uses:

- Score candidate layouts by the solver's yield on a coarse lattice.
- Report corner excess and depth mismatch per block face (extends the block depth advisory, `blockDepth.ts`), so the person or the layout generator can move a street or add a knuckle.

## 8. What it replaces and what stays

Replaced: `solveSplit`, `solve` and `attempt` per strip; the leftover loop (`reclaim`, `recut`, `cornerFirst`, `rearShare`, `reshare`, `swing`); `splitLarge`; the hole fill and most of `tidyBlock`.

Stays: `cells.ts` (chains, cells, rear lines), `cutStrip` and `stationAt` (to build side lines and polygons), `buildLot` and the envelope, the validity gate and fabric checks, landlocked homing for interior land, the quality report, rulesets.

## 9. Build plan

1. Tests first, against the existing fixtures: a straight double-loaded block, a corner block, a crescent, a turning circle, a reflex knuckle. Property-based test: random convex and mildly concave blocks partition with no gap or overlap over 1e-6 m².
2. Build the solver behind a setting (`cutter: 'frontage'`), leaving the Phase 9 cutter as default.
3. Run the 11 measurement sites both ways; compare lots, failed pieces, gate faults, quality report, time.
4. Switch the default when the new cutter is at least as good on every site and clears the failed pieces. Move the old leftover passes to `_obsolete`.
5. Then the street layout feedback (section 7) and the arterial frontage / future development blocks idea.

## 10. Open questions for review

1. Is the node/edge formulation right, or does a side line need more state (for instance a bent side line, which designers sometimes draw on a curve)?
2. Is fixing the rear line at the cell boundary too rigid? A designer sometimes moves the rear line to suit both sides. An alternative is to make rear-line points nodes too, which couples the two sides of the block.
3. Is Lagrangian pricing enough for the mix, or does it oscillate on small sites?
4. Can the corner excess on convex curves be absorbed by pie-shaped corner lots alone, or is a street change unavoidable?
5. Is there published work that does this better (parcel generation, constrained polygon partition, land readjustment)?
