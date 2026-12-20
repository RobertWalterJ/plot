# Step 0 review: how the remaining failures were diagnosed, checked and fixed

This records the process behind the Step 0 fixes (docs/proposals/decision.md), so another reviewer can compare it
with their own method without the working conversation. Everything here was measured on the synthetic measurement
sites in test/measurementSites.ts. No real parcel or client data was used.

## 1. The standard being worked to

- Every lot logical and legal, every time: no slivers, orphans or jagged lines. Some inefficiency is acceptable.
- Stated minimums round up. Lot-sized land with street frontage must be lots. Oversized lots must be split.
- A failure is shown red, never passed off as a park or open space.
- The cutter is judged on 11 sites by a failure census (`npm run census`, fixtures/failure-census.json) that classes
  every shortfall by cause: *run* (the cutter failed to divide land deep enough for a lot), *depth* (shallower than
  the least lot depth, 25.5 m: a street layout problem), *corner*, *other*, *landlocked* (no frontage, no public use)
  and *split* (a lot with room for two).

## 2. The method

1. **Measure first.** Run the full test suite and the census, and list every failure with its numbers.
2. **Triage each failure** as one of: (a) a regression to fix in the code; (b) an honest red result the test must
   now accept, held as a ratchet towards zero; (c) the test environment (time limits, machine load).
3. **Get an independent diagnosis.** A separate agent, with read-only access to the repository, was given a written
   brief: the project and its standard, how the work is done, the history, the census, every failing test with my
   triage, my two fixes and the timing numbers. It was asked to challenge the triage, find other ways land can be
   lost, and recommend on speed. It worked on read-only copies of three commits, with each experimental fix behind
   a switch that is off by default.
4. **Check every claim before acting on it.** For each claim: read the code it points to, then reproduce it with a
   targeted run, with the switch off and on. Where it made a claim about sites it had not run, run those sites.
5. **Apply only what held up**, re-measure, and reverse anything that made the plan worse even if it made a test
   pass.
6. **Compare like with like.** When a number looks worse, check the baseline it is compared with is valid before
   blaming the change.

## 3. Fixes made before the review

| Problem | Cause | Fix |
|---|---|---|
| Land vanished from the partition (6,181 m² on one site, 1,054 m² on another) | Two leftover steps (reshare, rearShare) could hand scraps to the very piece being re-cut, which was then deleted as solved | Those steps no longer offer the piece being resolved as a home for scraps |
| The mix of house types drifted past its 5-point limit (5.6) | reshare never checked the mix | reshare and rearShare keep the mix gap no worse than before the step (`mixHolds`) |

## 4. The agent's claims, and what checking found

| Claim | How it was checked | Verdict |
|---|---|---|
| The orphans on the random-sites tests and an 18° spike on the L site come from cuts that leave land behind lots with no way in | Ran the shape, property and fuzz tests with those cuts switched off | **Held.** L-site spike gone; fuzz orphan gone; the property test's orphan became two honest unresolved pieces |
| The angle check has a legality hole | Read the gate (validity.ts) and buildLot | **Held.** The gate skips a lot's rear point; the shape rule does not; merges never re-checked shape, so a merge could break the angle rule with no violation recorded |
| A deep piece behind lots with a narrow street neck should be a park, not unresolved | Ran the 10 ha open-space test with the switch on | **Held.** The test went from failing (share 0) to passing |
| My land-loss fix covers every path | Read each path that hands land to open pieces | **Consistent** with my own review |
| recut, called from the main loop, never checks the mix | Read recut | **Partly.** It steers the mix by typology choice but has no hard gap check. No test shows harm |
| Swing never changes the output, so drop it for speed | It ran 4 sites. I compared the exact lot shapes with and without swing on the other 7 | **Did not hold.** 5 matched exactly; the cluster-style suburb lost 1 lot and the rectangle lost 3. Swing stays |

## 5. What was applied

1. **Every merge is checked against the shape rule** (`mergeBad`): a merge is refused if the grown lot fails the
   gate, or if it makes the lot's sharpest corner worse than the angle limit. This closes the legality hole for good,
   not only on the L site.
2. **A park behind a neck stays a park** (`parkAtNeck`): land that qualifies as a usable park and whose only frontage
   is too narrow for both a lot and the park's access. Being at least 20 m wide over 85% of its area behind a
   frontage of 10 to 16 m, it cannot be a lot-shaped piece the cutter missed, so this hides no cutter failure.
3. **Cuts that leave land with no way in are refused**, except where that land touches a park, conservation or
   landscape block already laid out beside it, which it then joins (the subdivision step passes these in as
   `openNeighbours`). Where a cut is refused, the piece stays on the street and is shown red as unresolved.
   The generator tests "touches" exactly as the subdivision step joins: the piece overlaps the open block and the two
   unite as one piece. A looser test let slivers of 16 to 107 m² stay behind lots on a cluster layout that the
   subdivision step then could not join, so they became orphans.
4. **Tests:** the random-sites property test counts unresolved street land apart from orphans, held at today's count
   (target 0), because unresolved land is an honest red failure, not an orphan.

### Two steps that were applied and then reversed

- **Refusing those cuts everywhere**, as the agent recommended, removed even the land behind lots that the
  subdivision step joins to an open space block beside it. On the cluster sites that cost lots and turned legal land
  red. The open-neighbour exception above put it back (10 ha cluster 79 → 80 lots, red land 1.8% → 0.7%).
- **A last resort** that allowed the stranding cut when nothing else resolved a piece restored the lots lost on the
  rectangle and trapezoid (73 → 75, 93 → 94). But on the random-sites property test it brought orphans back on 4 of
  the first 6 layouts, and one layout took nearly 4 minutes. No orphans is the stricter rule, so it was dropped. The
  cost is 2 lots on the rectangle and 3 on the trapezoid, where a larger piece shows red instead of lots with an
  orphan behind them.

### A baseline that was wrong

After the changes the rectangle showed 21% red land against 2.8% before. Two temporary switches ruled out both new
rules. Running the committed code from before these changes showed the same 13,391 m² red piece. The old census
was taken while the land-loss bug was still deleting land, so it undercounted red land. The rise is land that was
vanishing and is now shown honestly.

## 6. Before and after (11 sites)

The "before" census predates the land-loss fix, so its red and back-land figures are low wherever land was lost.

| Site | Lots before → after | Red pieces before → after | Back land before → after |
|---|---|---|---|
| curvilinear-narrow | 114 → 114 | 0 → 0 | 0.0% → 0.0% |
| Sample suburb | 146 → 148 | 2 → 5 | 0.5% → 2.7% |
| curvilinear-site | 148 → 148 | 3 → 2 | 2.5% → 2.6% |
| curvilinear-l | 107 → 108 | 3 → 3 | 3.3% → 5.7% |
| 10 ha hierarchy | 137 → 137 | 1 → 1 | 3.4% → 6.5% |
| 10 ha grid | 183 → 183 | 0 → 0 | 0.0% → 0.0% |
| 10 ha cluster | 80 → 80 | 0 → 1 | 0.0% → 0.7% |
| Sample suburb grid | 192 → 192 | 4 → 4 | 2.9% → 2.9% |
| Sample suburb cluster | 83 → 83 | 4 → 4 | 0.6% → 2.2% |
| rectangle | 75 → 73 | 1 → 3 | 2.8% → 22.2% |
| trapezoid | 96 → 93 | 2 → 3 | 4.3% → 12.9% |
| **Total** | **1,361 → 1,359** | | |

Census by cause, before → after: landlocked 9 → 0, depth 9 → 12, run 1 → 6, corner 1 → 2, other 0 → 7,
split 23 → 23.

## 7. What this does not fix

- The large red pieces on the rectangle, trapezoid and 10 ha hierarchy are deep land behind lots with a narrow neck,
  or land too shallow for a lot. They belong to the street layout (decision.md, Step 6), not the cutter.
- Splittable lots (23) are the cutter's main remaining shortfall; Step 1 (the per-run shortest-path cutter) targets
  them.
- Speed: the leftover steps take up to 3.5 minutes on the heavy sites. Swing earns lots on some sites, so it stays
  until Steps 1 to 4 replace it.

## 8. Notes from an outside review

A second model reviewed this document, the sources and the redesign, and supported the plan. Its observations, and
where each lands:

| Observation | Assessment | Where it lands |
|---|---|---|
| Make land conservation an invariant: commit a cut, merge or reassignment only if the pieces still exactly partition the land | Agreed. Today the partition is checked by tests after the fact; the land-loss bug got past the leftover steps for that reason | Step 2: check the partition at every commit, not only in tests |
| "Splittable" (twice the minimum frontage and area) is a screen, not proof that two compliant lots fit | Correct for the census, which uses only the screen. The cutter's own split does test both halves against the gate | Step 1: count a lot as splittable only where a compliant split exists |
| Derive least depth from the typologies, setbacks and building envelope, not from the lots produced | Correct: the census reads setbacks off the generated lots (the rear setback depends on lot depth) | Step 1: compute it from the rules alone |
| The largest failures may come from the street layout, not the cutter; the cutter should tell the street layout what would fix them | Agreed; this is Step 6 | Step 6: report, per failure, the frontage and depth the street layout would need |

## 9. How to reproduce

- Census: `npm run census` (SITES=key,key limits it to some sites).
- The failing tests: `npx vitest run test/app/validity-gate.test.ts test/generators/lot-shape.test.ts`.
- Exact-output comparisons: hash every lot polygon and remnant per site with and without a change; equal hashes mean
  the change does nothing there.
