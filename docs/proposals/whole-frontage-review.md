Status: independent review of whole-frontage-cutter.md. Figures come from a throwaway census over 8 of the 11 measurement sites.

**Verdict: adopt with changes.** The per-face shortest-path core is sound and fixes a real defect. The proposal overstates what it will clear, its cost model is off by orders of magnitude, and its corner, rear-line and mix handling need rework. Build it incrementally, not as a replacement of everything in section 8.

I ran a throwaway census over 8 of the measurement site configurations (script in the scratchpad, since deleted; nothing in the repo changed). Figures below are from that run.

## Issues, most important first

**1. The diagnosis is half right (section 1).**
- The census found 11 unresolved lot-sized pieces and 19 splittable lots.
- Five of the 11 have a mean depth of 8 to 12.5 m. Four are on Sample suburb grid, 42 to 138 m long. Those are probably too shallow for any lot (front setback plus building depth plus rear setback); I did not compute `minDepth` for these sites, so confirm before relying on it.
- One is 45 m deep on a 30 m front, which is the corner-excess class.
- Only about four look like true run failures: 61 to 76 m of frontage at 17 to 21 m depth on the curvilinear and L sites, and two small ones on Sample suburb.
- The code supports the diagnosis for that last class. `solve` and `attempt` in `index.ts` are all-or-nothing per strip: one failing lot widens by 1 m, then the whole run drops a lot, then `splitParts` halves at an arbitrary midpoint. `cutStrip` returns null for the whole division if one side line crosses.
- Recommendation: commit the census as step 0 and state the target honestly. The solver clears run failures and splittable lots. Shallow strips belong to the street layout (section 7), which should move ahead of corners and mix.

**2. The cost model is wrong (section 6).**
- "Under 10 seconds, comparable to today" is false on both counts. Full layout runs took 1.5 to 176 s; Sample suburb with given streets took 77 s.
- `lotFaults` alone costs 0.4 to 2.6 ms per lot, before `buildLot` and the envelope.
- A 150-lot site has roughly 2 km of frontage, so about 2 million candidates on the proposal's own arithmetic. That is hours.
- The 2 m coarse lattice also breaks exactness: widths become multiples of 2 m, so a minimum-width run loses lots or reads as infeasible.
- Recommendation: validate lazily. Build the graph with arithmetic filters only (width at setback, depth, side-line crossing, area). Run the DP, gate only the edges on the best path, delete failures, re-solve. Gate calls fall to hundreds per face.
- Also: put stations in setback measure (`setbackMeasure`), find each node's feasible width interval by bisection, and make direction a per-span policy rather than five per station.

**3. Corners are not handled by "cells.ts stays" (sections 3.4, 8).**
- The decisions that shape corner lots live in `blockStrips` in `cutter.ts`: chain dissolve, corner square to the longer chain, pivot. The proposal lists that function as neither kept nor replaced.
- On raw cells, a short face's side lines end on the corner bisector, giving triangles. "No gaps by construction" holds only once the corner assignment is fixed.
- Recommendation: make corner assignment an explicit enumerated choice per corner (chain A, chain B, bisector) and generate corner-lot edges from it. Breaking the cycle at one corner is then correct and cheap, because edges are cached.
- Add a test that the result does not depend on which corner breaks the loop or where the ring starts.

**4. State is missing (sections 3.3, 4).**
- Semi-detached pairs and townhouse rows need position-in-group in the state. `openStart` and `openEnd` change side yards, so they change the envelope and the gate result.
- The neighbour area ratio is a hard gate fault (`uneven` in `fabricFaults`). Width buckets cannot guarantee it. Run the DP on consecutive edge pairs; the transitions are arithmetic and cheap.
- `runMin` needs a capped run-length counter.

**5. Rear line and cross-rear checks (open question 2, section 5).**
- Do not make rear points nodes. That couples both faces and loses the one-dimensional structure.
- Instead enumerate three or four rear alternatives per block: medial, offset at design depth from either face, single-loaded. Solve each and keep the best. A designer does this on a tapering block; today's dissolve works only on whole chains by mean depth.
- "Penalise and re-solve" for the lots-behind limit has no convergence guarantee. Solve the longer face first; the count of lots behind then becomes an edge-local property for the second face.
- T-junctions on the rear line need `matchJunctions`, or the 1e-6 claim fails across faces.

**6. Mix (open question 3).**
- Yes, it will oscillate. With linear prices each face flips wholesale between typologies, and a site has only 10 to 30 faces.
- Recommendation: have the DP return a small menu per face (all A, all B, A then B at a few split points), then choose one item per face with an exact multiple-choice knapsack over lot counts.
- This also removes the order dependence of the mutable `achieved` tally in `index.ts`.

**7. Corner excess (open question 4; section 1, third bullet).**
- The 0.41 (R + D) figure is right as the diagonal to a square outer corner. "Convex" there contradicts the usage in 3.4.
- Designers usually absorb it with deeper pie lots on the outside of an elbow, or an eyebrow bulb. The blocker here is the depth grace (`graceDepth` in `attempt`), not the cutter.
- Recommendation: raise a design default for elbow-lot depth in OPEN_QUESTIONS rather than calling the land unfillable.

**8. Bent side lines (open question 1).** Do not add them. Straight lines, radial or within the skew limit, are standard practice as far as I know, and `maxTurns` would penalise bends anyway.

**9. Contract and purity.**
- Open-edge "reasons" must be full violations (ruleId, citation, required, provided, delta, geometryRef), per CLAUDE.md.
- `index.ts` reads and writes `globalThis` debug hooks (`__rcOn`, `__lotDbg`, `__noTidy`, `__noRecut`). The new solver should return diagnostics as data.

## Published methods (open question 5)

- **Set partitioning over frontage intervals.** The constraint matrix has consecutive ones, so it is totally unimodular and the LP is a shortest path. This is why the per-face DP is exact, and why the mix, a side constraint, needs a master problem.
- **Knuth-Plass line breaking (1981).** The closest analogue: breakpoints, stretch and shrink, and "fitness classes" for adjacent-line contrast, which is the proposal's bucket idea. Its active-list pruning applies directly.
- **Lazy shortest path.** Evaluating expensive edges only on candidate paths (LazySP, Dellin and Srinivasa 2016, as far as I know) is the basis for issue 2.
- **Vanegas et al. 2012.** Nothing further to take; its strips are already here.
- **Wickramasuriya et al. 2011 and Dahal and Chow 2014** (both Environmental Modelling and Software, as far as I know). Rule-based block subdivision; neither optimises a whole frontage.
- **Land readjustment and consolidation tools.** They solve reallocation by area or value shares, a different problem.
- **Practice.** Civil 3D's slide-line and swing-line parcel tools with remainder redistribution (as far as I know) follow the designer's order: corners and bulbs first, then fill tangents and spread the remainder.

## Build plan changes (section 9)

0. Commit the census and tighten the stale `maxIrregular` bounds in `test/app/plan-metrics.test.ts`. They sit at 35 to 220, while the census found shape faults on one site only (four, on the L site).
1. Replace only `solve` and `solveSplit` with an open-run DP on existing strips, keeping `blockStrips`. One capability per PR, as CLAUDE.md requires.
2. Then corners and the closed loop, rear alternatives, the mix master, and last the removal of the leftover loop.
3. Change the switch criterion. "Clears the failed pieces" is unattainable while depth-limited pieces exist. Use: zero run failures, every open piece carries a rule-based violation, lot count within an agreed margin per site.

Tests to write first:
- A brute-force oracle on short faces (DP equals the enumerated optimum).
- Each currently unresolved piece pinned as a fixture with its expected cause.
- Loop-break and ring-start invariance; translation and rotation invariance.
- A partition property test across rear T-junctions on L-shaped, bulb and reflex blocks.
- Frontage of 1.9 lot widths yields one wider lot, not open land.
- Semi and townhouse group integrity.
- Lots-behind limit as a property.
- A per-site time budget.
- Mix determinism on a two-face site.

## Caveats on my run

- The census classifies pieces by mean depth (area over frontage) only; confirm causes before pinning fixtures.
- It left out sites the proposal counts (8 of 11, including curvilinear-narrow).
- Lot counts in the working tree are ahead of the SPEC 7.3 table (146 against 138 on Sample suburb).
- My first test-runner call pointed at the whole session scratchpad and also ran unrelated test files already there (`count.test.ts`, `dbg3.test.ts`, `n.test.ts`, `run/fuzz.test.ts`, which failed, and tests under `ref/`). I did not change or delete them.