Status: independent design from first principles, written without sight of whole-frontage-cutter.md. Not built; nothing in it has been run.

# Lot division as a certified one-dimensional problem: design report

Read only: `CLAUDE.md`, `validity.ts`, `cells.ts`, the header and exports of `cutter.ts`, and the `LotInput` type. I did not open `docs/proposals/` or the repair functions. Nothing here has been run; every claim is argument, not measurement.

## 1. Formal statement

**Given**
- Block B (polygon, metres) and right-of-way; frontage chains γ_c(s) by arc length.
- Typologies t with w_t^min, A_t^min, d_t^min, setback σ_t, target width w_t*, share π_t.
- Gate G = `lotFaults` ∪ `fabricFaults`; D_max = `maxLotDepth`.

**Variables**
- Rear lines ρ: polylines splitting B into tiers, one per serving chain.
- A side-line direction ν̃_c(s) per chain.
- Stations s_0 < … < s_n per chain, and a typology per interval.
- A corner owner per corner; a use label for each non-lot face.

**Constraints**
- Faces partition B (area error at most 1e-6 m²).
- Every lot passes G.
- Every non-lot face is a named public block that is not thin.
- No face with frontage and a feasible lot stays unlabelled.

**Objective (lexicographic)**
1. Minimise land in non-lot faces.
2. Minimise mix deviation |share_t − π_t|.
3. Minimise Σ(w_i − w_t*)² plus area variance between neighbours.

## 2. Sub-problems and their mathematics

**S1. Rear line: minimum-link path in a depth corridor.** For facing chains a and b, the corridor is K = {x : d_min ≤ dist(x, γ_a) ≤ D_max and likewise for b}. Any rear line inside K gives legal depths on both sides. The medial axis (already built in `cellsOf`) lies in K when K is non-empty, but it bends at every frontage event. I would use the path through K with the fewest vertices, tie-broken by closeness to the medial axis.
- Each rear vertex becomes a turn in some lot (`maxTurns` is 3) or a notch if reflex, so fewer vertices means fewer forced constraints later.
- Certificate: for local block width W, K is empty when W < 2·d_min or W > 2·D_max. In D_max < W < 2·d_min neither one tier nor two is legal (through lots aside). This is the depth analogue of the frontage interval test.
- Where W > 2·D_max, K splits into two rear lines with an interior face, labelled public only if it meets the park or walkway rule and has access.

**S2. Side-line directions: a convex QP with a non-crossing constraint.** Let ν(s) be the true normal angle (a step function on a polyline) and d(s) the depth to ρ. Solve per chain:

min ∫(ν̃ − ν)² + μ∫(ν̃′)², subject to |ν̃ − ν| ≤ ψ_max − ε and ν̃′·d ≤ 1 − r_min

- ψ_max is `design.lot.sideSkew`. Discretised at 0.25 m this is a banded QP.
- The second constraint is the Jacobian of (s, τ) ↦ γ(s) + τ·u(ν̃(s)) staying positive. Adjacent lines at spacing ds and angle difference dν meet at distance ds/dν, which must exceed d. The map is therefore injective on the tier, so no two side lines cross and rear widths are at least r_min·w.
- **Corner certificate:** a bend of total turn θ toward the block over length ℓ is feasible only if ℓ ≥ d·(θ − 2ψ_max) (integrate the two constraints). If the QP is infeasible, the bend must be a corner. This replaces the `convexRadius` and `convexTurn` settings with a derived test.
- **Curve to straight:** on a G1 frontage the normal is continuous at the tangent point, so ν̃ = ν is feasible there. The transition is not a direction problem. Each side line is normal at its own foot, and the straddling lot has one radial and one square side. Only width must change to hold area, which S3 handles.

**S3. Exact areas as prefix differences (Steiner type).** With the family fixed, let G(s) be the area swept from station 0 to s. Because the map is injective, the area of lot [a, b] is exactly G(b) − G(a). Locally G′ = d − ½κ̃d², the tube formula with κ̃ = ν̃′. Frontage at the setback is U(b) − U(a) with U′ = 1 − κ̃σ, which `setbackMeasure` already computes. Every width and area test becomes O(1).

**S4. Feasible run lengths.** A run of setback length L holds n lots iff n·w_min ≤ L ≤ n·w_max.
- Intervals n and n+1 overlap iff n ≥ w_min/(w_max − w_min), so every L ≥ ⌈w_min/(w_max − w_min)⌉·w_min is feasible. The infeasible set is a finite union of gaps below that, computed in closed form.
- With several typologies the feasible set is the Minkowski sum of interval multiples, computed by a short DP.
- Corner lots have a width interval of their own, so a run's length is an interval, and the test is an interval intersection.

**S5. Stations: shortest path (Knuth–Plass style).** Nodes are candidate stations on a 0.25 m grid in U, plus forced nodes. The edge (i, j, t) exists if width, area G(j) − G(i) and depth pass.
- Rear knots: a reflex rear vertex must be a station (otherwise a notch); an interval may contain at most one convex rear vertex (the pentagon the gate allows).
- State (i, j) carries the previous lot, so the 1.5× neighbour-area rule and the rear-neighbour count are hard constraints.
- Cost: (w − w_t*)² + λ_t.
- **Gate as lazy cuts:** solve, build the real polygons, run `lotFaults` and `fabricFaults` on the winning path only, delete any failing edge or pair, and re-solve. Each round removes at least one of finitely many edges, so it terminates, with a legal path or an empty graph (a certificate).

**S6. Corners: a cyclic DP.** The chains of a block form a cycle. Each corner has a small state set: A owns, B owns, or the chain is dissolved into a flank (cutter step 2). Each run's feasible interval (S4) depends only on its two end states, so a cyclic DP over corners picks the assignment with the fewest infeasible runs, then the best S5 cost.

**S7. Mix.** Each run offers a short menu (one typology, or one split point) with cost and unit counts from S5. The site-level choice is a multiple-choice knapsack, exact and small. Lagrangian prices λ_t on S5 are the fallback for very large sites, with a duality gap of at most one run's change.

**S8. Exact partition by construction.** Emit one planar graph per block: outline vertices, stations, rear vertices and side segments, each snapped once to the 1e-6 lattice and stored once.
- Faces of a planar straight-line graph partition the region, so there are no booleans between lots.
- Planarity follows from S2 injectivity and is checked by a segment sweep before emission.
- Honest limit: the `no-envelope`, `hull` and `narrow` checks are 2D tests I cannot bound analytically, so legality rests on verify-then-emit (S5), not on proof. The guarantee is that no failing lot is emitted and no land is dropped. The cost of a hard block is yield, never legality.

## 3. Combined process

1. **Chains and tiers.** Reuse `cleanOutline`, `frontageChains` and `cellsOf` from `src/generators/lots/cells.ts`. Run S2 on each smooth run first; where it is infeasible, split into corners.
2. **Rear lines (S1).** New `rear.ts`, replacing the `simplifyPartition` call inside `cellsOf` with the corridor path. Emit interior faces and depth certificates.
3. **Charts (S2, S3).** New `chart.ts` returning ν̃, G, U and d per chain. It replaces the smoothed normal (`SMOOTH_SAMPLES`) in `cutter.ts` and reuses `stationAt` and `setbackMeasure`.
4. **Corner DP (S6)** over the block cycle. It replaces steps 2 and 3 of `blockStrips`.
5. **Stations (S5)** per run with lazy gate cuts. It replaces `moduleFor` and the station loop in `generateLots`. Sizing still comes from `size()` and `param()`, so no standards appear in code.
6. **Mix (S7)** across runs.
7. **Emit (S8).** Reuse `cutStrip`, which already builds lots from the strip outline, `matchJunctions` and `buildLot`. Label non-lot faces with `openSpaceUse`.
8. **Certificates.** For each infeasible run or depth band, return the missing or surplus metres and the piece's use, in the existing violation format.

The leftover-repair stage is removed, not replaced: nothing is produced that needs repair.

## 4. The known failure locations

- **Corners:** ownership is chosen jointly with run feasibility (S6), not fixed by chain length. A corner that leaves a run in a gap is not chosen while an alternative exists.
- **Turning circles:** κ̃ < 0, so lines diverge. A pie lot of angle φ needs φ·R ≥ `minStreetContact`, φ·(R + σ) ≥ w_min and ½φ((R + d)² − R²) ≥ A_min; the count is an S4 interval test on the arc angle. The throat is a corner exactly when S2 says so.
- **Curved meets straight:** no blending rule is needed (S2); widths adjust through G.
- **Lots shallower than their block:** the rear line is a variable (S1). Excess depth is shared between the two tiers, or declared as a depth certificate with a labelled interior face.
- **Unreachable pocket, about 0.41·(R + D):** this is {x : dist > D_max}. It is absorbed where the gate allows, by forcing a station or lot centre at the foot of the boundary corner, giving two quadrilaterals or one clean pentagon. Otherwise it is a named block with a walkway.
- **Short runs:** S4 decides before any cutting. The run becomes a flank, or returns a certificate with the exact length change needed.

## 5. Cost

- Medial axis: O(N log N) on 1 m samples (unchanged).
- QP: banded, linear in samples.
- S5: O(m·k²) per run, with m = L/0.25 and k about 30 widths, roughly 10⁶ cheap operations for 200 m.
- The dominant cost is the gate, which uses Clipper offsets. Keep it to the winning path, memoise by rounded outline, and cap the cut rounds (about 10); on reaching the cap the unresolved run is certified, not searched further.
- Blocks are independent and results cache by block hash. My estimate is well under 10 seconds for a 10 ha site, but it needs measuring.

## 6. Validation plan (tests first)

**Closed-form fixtures (synthetic)**
- Rectangle block.
- Annular sector: G must equal ½φ(R₂² − R₁²) to 1e-9.
- Bulb with stem.
- L block with a reflex corner.
- 90° outer bend backing onto a square boundary (the 0.41 pocket).
- Run lengths in and out of the S4 gaps.
- Block widths in the depth dead band.

**Property tests** (random blocks from perturbed grids and arcs)
- Σ face areas = block area within 1e-6, and pairwise intersections under 1e-6.
- No segment crossings.
- Every emitted lot has zero `lotFaults`.
- Each certificate is true (brute-force enumeration on small cases).
- Same input gives the same output; rotation and translation invariance.
- Certificate monotonicity: adding the stated metres makes the run feasible.

**Metrics on the 11 sites, against the current method**
- `validityFaults` by kind (target: zero `unresolved`, `orphan`, `back-land`, against about 20 now).
- Lot count and share of land in public blocks.
- Mix deviation.
- The `stats.skews` distribution.
- Count and total area of certified pieces.
- Runtime.

## 7. Novel and established

**Established**
- Medial axis and straight skeleton parcel strips (Vanegas et al. 2012, already cited in `cells.ts`).
- Steiner and Weyl tube formulas.
- Knuth–Plass shortest-path line breaking.
- Multiple-choice knapsack and Lagrangian relaxation.
- Minimum-link paths in polygons (Suri, as far as I know).
- Planar-graph (DCEL) face extraction.
- Lazy constraint generation from integer programming.
- The interval-overlap argument of S4, which is elementary.

**Novel, as far as I know**
- Choosing the rear line as a minimum-link path in a two-sided depth corridor, with the dead-band certificate.
- The side-line QP whose infeasibility defines a corner, and the resulting answer to the radial-to-square question. It should work because injectivity of the chart is exactly the non-crossing condition.
- Exact lot areas as prefix differences of a swept-area function, which makes station placement a true 1D problem.
- A cyclic corner DP coupled to interval feasibility.
- Using the production gate as a cut oracle inside the shortest path, with certificates fed back to the street layout.

**Main risks**
- The S1 corridor path where chains are strongly curved.
- Gate cut rounds on blocks where the envelope test dominates.
- The end-cap neighbour-area coupling in S6.