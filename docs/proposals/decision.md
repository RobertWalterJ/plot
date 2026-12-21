Status: decision between whole-frontage-cutter.md (as corrected by whole-frontage-review.md) and certified-1d-design.md, with a literature check. Step 1 is in progress (see its progress notes in section 4).

**Decision.** Build design A as corrected by the review, and take only three things from B. The spine is a per-run shortest path over side-line stations, with the production gate applied lazily to the winning path. From B, take the prefix tables as cheap filters, the closed-form certificates as full violation records, and the planar-graph emit. Do not build B's side-line QP or its minimum-link rear line: both are unvalidated, the QP's constraint is wrong as written, and the pair is circular. The cutter can honestly clear splittable lots and true run failures; shallow strips and corner excess belong to the street layout.

## 1. Literature

Nothing I found does frontage-wide optimal lot division with hard legal constraints. Neither design duplicates a published method, and neither misses a better one, as far as I know.

- **Procedural parcels.** Vanegas et al. 2012 (DOI 10.1111/j.1467-8659.2012.03047.x; https://www.cs.purdue.edu/cgvlab/papers/aliaga/eg2012.pdf) gives skeleton and oriented-bounding-box subdivision. I found no parcel follow-up from that group; later work reuses the bounding-box split (https://arxiv.org/pdf/2212.06783, https://arxiv.org/pdf/2210.03060). The PDF was too large to fetch, so I relied on abstracts.
- **Cross fields.** Yang, Wang, Vouga and Wonka 2013, "Urban Pattern" (DOI 10.1145/2508363.2508405), splits regions along cross-field streamlines or warped templates. This is the nearest published answer to side-line directions. I could not open the paper (host blocked), so I cannot say it enforces frontage or area minimums.
- **Quad meshing.** Bommes et al., "Quad-Mesh Generation and Processing: A Survey" (https://cgg.unibe.ch/media/papers/1272/QuadMeshingSurveyCGF.pdf), and Integer-Grid Maps (DOI 10.1145/2461912.2462014). A later paper notes that re-entrant corners cause small regions and limit cycles in streamline layouts (https://arxiv.org/pdf/1905.09097). That is the corner problem again, and a reason not to import a field solver for strips one lot deep.
- **Optimisation-based layout.** Sahebgharani and Wiśniewski 2024 (DOI 10.3390/ijgi13070224) use Voronoi parcels on reference lines with a memetic algorithm. Area is a penalty, not a constraint, and corners, curves and cul-de-sacs are not discussed. Hua et al. 2019, "Integer programming for urban design" (https://ideas.repec.org/a/eee/ejores/v274y2019i3p1125-1137.html), works on a regular grid. I found no dynamic programme or set-partitioning model for lots along a frontage.
- **Land consolidation.** Demetriou, See and Stillwell 2013 (DOI 10.1080/13658816.2013.819977) use a genetic algorithm on shape, size and value. It is a reallocation problem, not this one.
- **Rule-based tools.** Dahal and Chow 2014 is confirmed by title only. Wickramasuriya et al. 2011 I saw only as a secondary citation; verify it before citing.
- **Line breaking.** Knuth and Plass 1981 (DOI 10.1002/spe.4380111102) is confirmed. I could not confirm the "fitness classes" detail the review relies on.
- **Lazy shortest path.** Dellin and Srinivasa 2016 (https://arxiv.org/abs/1603.03490) is confirmed. Haghtalab et al. 2019 (https://ijcai.org/proceedings/2019/855) show LazySP can be suboptimal in evaluation count on some instances, so the edge selector matters.
- **Not found.** Anything on Civil 3D's parcel tools, on Parcel Manager (Colomb 2022, seen only as a citation), or on a minimum-link path in a two-sided depth corridor.

## 2. Comparison

**Checks on B's mathematics** (a scratch numeric check agrees with each correction):

- **Non-crossing condition: wrong when skew is non-zero.** The Jacobian of the chart is cos ψ − τ·ν̃′, with ψ the skew and τ the length along the side line. B writes 1 − τ·ν̃′ and uses normal depth. At 15 degrees of skew, lines cross at 27.99 m of normal depth where B's constraint allows 30 m. The error is on the unsafe side.
- **Injectivity is overclaimed.** A positive Jacobian gives a local guarantee only. Skewed lines from stations far apart can still cross on a frontage that wraps, so the segment sweep must stay.
- **Corner certificate: valid as a necessary condition only.** The exact form is ℓ ≥ d(θ − 2ψ_max)/(cos ψ − r_min). It also depends on depth d, which comes from the rear line, which depends on the chains; B's step 1 runs it before either exists.
- **Prefix areas: the principle holds, the formula does not.** Areas are additive if G is accumulated by shoelace over the actual quadrilaterals. B's rate G′ = d − ½κ̃d² drops the cos ψ term (22.50 against a true 21.96 in my test). B's annular-sector fixture has zero skew, so it would not catch this.
- **Setback width is a filter, not the truth.** U′ = 1 − κ̃σ is first-order. The gate reads frontage as a chord (SPEC 7.3), which is not additive on curves.
- **Depth dead band: the algebra is right, the usefulness is limited.** The corridor is non-empty exactly when 2·d_min ≤ W ≤ 2·D_max. The band D_max < W < 2·d_min exists only if D_max < 2·d_min. One tier between two streets is a through lot, capped at 5%.
- **Run-length test: correct but nearly vacuous here.** `design.lot.maxWidthFactor` is 2, so the threshold n is 1 and every run of at least one minimum width is feasible in width terms. Real run failures are therefore gate or depth failures, not arithmetic gaps.
- **Cut-round cap is not a certificate.** B calls a run "certified" after 10 cut rounds. That is giving up, not proof, and must be reported differently.

**Point by point:**

| Point | A as corrected | B |
|---|---|---|
| Correctness | Every emitted lot gated; no failing lot emitted | Same in practice; B concedes legality rests on verify-then-emit |
| Run failures | Lazy DP replaces the all-or-nothing `solve` | Same DP |
| Splittable lots | Width cap makes them impossible | Same |
| Shallow strips | Reported to the street layout | Depth certificate; better record, same outcome |
| Corners | Enumerated owner per corner | Cyclic DP on interval feasibility, which is weak given the vacuous run test |
| Turning circles | Existing pinch logic, gated | Closed-form pie counts; useful as a filter |
| Curve to straight | Direction policy per span | QP; true in the continuum, flawed as written |
| Short runs | DP decides | Run test decides nothing at current defaults |
| Cost | Hundreds of gate calls per face | Same, plus QP and corridor path |
| Risk | Low for the first step; `blockStrips` kept | High; three new modules replace `cellsOf` internals |
| Non-negotiables | Fits once open edges carry full violations | Fits; the planar emit helps the 1e-6 rule |

**Cost.** At 0.4 to 2.6 ms per `lotFaults` call, a 150-lot site needs roughly 150 lots × 2 ms × 3 rounds × 8 menu items × 3 rear alternatives, about 20 s. The worst case at 10 rounds is about 70 s. That sits inside today's 1.5 to 176 s. A's original eager model (hours) is dead.

**Two code facts that bear on both designs:**

- `minDepth` in `index.ts` is front setback plus `buildDepth` (12 m) plus rear setback. The review counted pieces 17 to 21 m deep as true run failures without computing it. If `minDepth` exceeds 21 m on those sites, they are depth failures and the cutter's share shrinks further.
- `test/app/plan-metrics.test.ts` lists 9 sites, not 11. Its bounds sum to 35 lot-sized open pieces and 19 splittable lots.

## 3. Novel and solved

**Solved; use as published:**
- Skeleton strips.
- Interval shortest path, exact because the constraint matrix has consecutive ones.
- Lazy edge evaluation.
- Multiple-choice knapsack for the mix.
- Planar-graph face extraction.

**Novel, and needed:**
- **The gate as a lazy cut oracle with fault generalisation.** Deleting one failing edge leaves its neighbours 0.25 m away to fail the same way. A failure must prune a family, for example "frontage short at width w" removes all narrower edges from that node. Validate it by running lazy and eager solves on short faces (identical optimum) and logging rounds per face before relying on it.
- **Truthful certificates.** Every "infeasible" claim is tested against brute-force enumeration on small cases. A capped search reports "not found", not "infeasible".

**Novel, and not needed yet:**
- **B's QP.** Enumerated direction policies (normal, chord-square, averaged) cover it. Revisit only if skew or crossing cuts dominate the logs, and then with the corrected constraint.
- **B's minimum-link rear line.** Three or four enumerated rear alternatives do the job.

## 4. Build plan

**Step 0. Census and fixtures (tests only).**
- Replaces: nothing.
- Tests first: pin every unresolved piece and splittable lot on all sites as a fixture, with cause, depth against the computed `minDepth`, frontage and block.
- Accept: every piece classed as run, depth, corner or other; plan-metrics bounds tightened to actual counts.
- Revise if: true run failures plus splittable lots come to under about a quarter of the total. Then step 6 moves ahead of steps 3 to 5.

**Step 1. Open-run lazy DP on existing strips.**
- Replaces: `solve`, `solveSplit`, `splitParts`, `attempt`, and `splitLarge` for strip lots. `blockStrips` and the leftover loop stay.
- State: station, previous edge, group position for semis and towns, capped run length.
- Tests first:
  - brute-force oracle on faces up to about 40 m;
  - lazy equals eager;
  - a frontage of 1.9 lot widths gives one wide lot;
  - group integrity for semis and townhouses;
  - the partition property at 1e-6 m²;
  - determinism, and translation and rotation invariance.
  - a pinned side lot line (a hand edit, SPEC Phase 13) is a fixed station: every path passes through it.
- Accept: splittable lots 0 on every site; run-class pieces 0; lot count not below today's on any site; runtime at most 1.25 times today's per site; median cut rounds per face at most 3.
- Abandon if: more than a quarter of faces hit the round cap after fault generalisation, or lot counts fall on three or more sites.
- *Progress (first measurement).* The search is `src/generators/lots/runDP.ts` and `cutRun` in `index.ts`, behind `LotInput.runCutter` (off by default). It cuts block strips only; the leftover loop keeps the old cutter. Choices made while measuring:
  - one typology per strip, the one furthest below its share, then the next;
  - open land at least a lot wide unless it is the whole strip, and never at an end beside another strip's lots (an earlier version left 0.5 to 1.5 m slivers between lots);
  - a failed lot also rules out lots of its kind with both ends within 1 m;
  - edges held in flat arrays, and a new search starts at the first station a forbidden edge touches.
- Census with it on, against the Step 0 census:

  | Measure | Before | After |
  |---|---|---|
  | Lots | 1,359 | 1,394 |
  | Splittable lots | 23 | 18 |
  | Run pieces | 6 | 5 |
  | Corner | 2 | 0 |
  | Other | 7 | 4 |
  | Depth | 12 | 19 |
  | Census time | 878 s | 1,122 s (1.28×) |

  Median search rounds per strip are 1. Lots fell on two sites (suburb 148 to 146, L 108 to 102) and rose on eight (narrow 114 to 130, h10 137 to 140, gS 192 to 198). No abandon test is met, and neither are the accept tests.
- What holds it back:
  - One typology per strip loses lots where the mix wants narrower lots. On a plain 100 m block with a 60/40 detached and semi mix it cuts 8 detached lots, where the old cutter cuts 9 mixed ones. The fix is every typology in one search, with a price per typology that moves the strip toward the mix (Step 5's mix, brought forward).
  - Where no lot passes, the search leaves a lot-wide stretch of open land mid-run. The leftover loop then spends most of the extra time on it (trap 10 s to 90 s).
- *Progress (mix brought forward).* Every typology is now in one search.
  - **Prices do not work.** A price per typology, moved toward the mix between searches, swings each strip between all of one typology and all of another. At the tie price every mix costs the same, so the search lands on an extreme.
  - **Bands instead.** Each typology gets a band of the frontage, wider lots first, sized to bring the site toward its mix. A lot outside its band pays per metre. The search tries three strengths, from one where an out-of-band lot costs more than open land down to a weak one. It keeps the division with the most lots within the mix tolerance (`design.quality.mixGap`, 5 points), or the nearest to it.
  - **The band strength matters.** At strengths where an out-of-band lot still paid for itself, gS reached 238 lots at a 37.5-point mix gap (47% townhouses against 10%). Detached lots there fail as wedges on a curved frontage, and narrow townhouse lots filled in.
  - **Then each block strip is cut by both cutters.** The run cutter's division is kept where it has at least as many lots and keeps the site mix within tolerance (or no further from target than the old division).
- Census (Step 0 census, bands alone, then both cutters per strip):

  | Measure | Step 0 | Bands | Both cutters |
  |---|---|---|---|
  | Lots | 1,359 | 1,381 | 1,404 |
  | Splittable lots | 23 | 17 | 22 |
  | Run pieces | 6 | 3 | 4 |
  | Depth | 12 | 18 | 19 |
  | Corner / other / landlocked | 2 / 7 / 0 | 2 / 4 / 0 | 1 / 5 / 0 |
  | Sites with fewer lots | n/a | narrow −3, L −6, rect −4 | rect −2 |
  | Census time | 878 s | 1,063 s | 967 s (1.10×) |

  With both cutters, lots rose on eight sites (curv 148 to 156, h10 137 to 145, g10 183 to 192, cS 83 to 90). Bands alone met the abandon test (fewer lots on three sites), so both cutters is the version behind `runCutter`.
- **Not yet met:**
  - splittable lots and run pieces are not 0;
  - rect has 2 fewer lots, and its mix ends 6.9 points from target (1.1 with the old cutter): its strips pass the mix test one by one, but the leftover loop cannot balance what they leave;
  - per-site time is over 1.25× on suburb (183 to 458 s), trap, g10 and h10;
  - depth pieces rose (12 to 19).

  Splittable lots barely fell with both cutters because the old division wins many strips, and splittable lots also come from the leftover loop and `splitLarge`, which the run cutter does not touch yet.
- *Progress (splittable measure, leftover land).*
  - **Where the splittable lots come from.** Tagging each lot with the code that made it found them from every source: the run cutter, the old cutter, the leftover loop and `splitLarge` itself. All had been offered to `splitLarge`, and for every one, no cut it tried gave two lots that both pass the gate.
  - **The measure now says so.** A lot `splitLarge` refuses carries `splitRefused`. The census counts a lot as genuinely splittable only if it has twice the minimum frontage and area, its halves keep the design depth ratio, and it was not refused. The rest are potentially splittable, counted apart (`potentiallySplittable` in the census metrics). This is the outside review's second point. "Refused" is for the cuts `splitLarge` tries; a cut it does not try might still pass.
  - **Result.** Genuinely splittable lots are 0 with either cutter. Potentially splittable lots are 23 with the old cutter and 22 with both cutters.
  - **The run cutter on leftover land was tried and taken out.** Used only where the old cutter found no lot, with a 20-search budget, it added 2 lots and removed 1 run piece across the census, but made the census 1.6 times slower. That is not worth it.
- **Where Step 1 stands** (both cutters, against the old cutter, same machine, same measure):

  | Measure | Old cutter | Both cutters |
  |---|---|---|
  | Lots | 1,359 | 1,404 |
  | Genuinely splittable lots | 0 | 0 |
  | Run pieces | 6 | 4 |
  | Lots on any site below the old cutter | n/a | rect −2 |
  | Census time | 767 s | 1,011 s (1.32×); suburb 148 to 480 s |
  | Median search rounds per strip | n/a | 1 |

  Still to meet: run pieces 0, rect, and time.

  *Run pieces, diagnosed (2026-12-21).* The four left with both cutters are not search failures:
  - c10: 6.9 m of frontage. Only one townhouse lot fits once squared, and the mix check refuses a lone townhouse.
  - curv: the whole piece is jagged (42 vertices). A squared lot passes for every typology, but the slivers left (441 and 88 m²) cannot merge into any neighbour without making it jagged or notched.
  - rect: the piece has a 4.2 m neck. A squared semi or townhouse lot passes, but a 19 m² sliver cannot merge.
  - trap: not yet traced.

  So these are shape questions for the leftover and the street layout (Steps 3, 4 and 6), not for the run search.

  *Group integrity.* Both cutters can leave a semi-detached lot with no partner across a side line, or a townhouse row shorter than its least units per row (3). Across the 11 census sites the old cutter leaves 15 such lots and the new one 5. Rect's −2 against the old cutter is exactly the old cutter's two lone townhouse lots, so on this measure rect is not worse.

  The option `keepGroups` (on by default since 2026-12-21) fixes them in this order:
  1. a short group is rebuilt as one detached lot;
  2. otherwise each lot is rebuilt as detached on its own;
  3. otherwise it is merged into a touching lot;
  4. otherwise it stays a lot with status `action` and a `lot.group.units` violation, held for the person (decided 2026-12-21; see below).

  Every step is held to the gate and the neighbour evenness check. Census with it on:

  | | Old cutter | Both cutters |
  |---|---|---|
  | Lots, off → on | 1,359 → 1,350 | 1,404 → 1,390 |
  | Run pieces, off → on | 6 → 6 | 4 → 6 |
  | Potentially splittable, off → on | 23 → 17 | 22 → 18 |
  | Largest site loss | suburb −4 | cS −6 |

  The table above was measured with step 4 as unresolved land. The decision (2026-12-21) is to keep that lot as a lot, shown red, for the person to fix by hand or accept: such a lot has street frontage and meets its frontage and area minimums, and only its building type cannot be built as drawn. A person usually fixes it by moving the side lot line at the frontage to widen it, then making it detached. The generator does not try that re-cut itself; it refers the lot to the person (SPEC Phase 13). Census with step 4 as held lots:

  | | Old cutter | Both cutters |
  |---|---|---|
  | Lots, off → on | 1,359 → 1,356 | 1,404 → 1,400 |
  | Lots held for action | 8 | 3 |
  | Run pieces, off → on | 6 → 4 | 4 → 5 |

  Switched on by default (2026-12-21). The plan metrics bounds move with it (Sample suburb 145 lots, curv 147, L 107; a few more merged lots), and each site holds its count of lots held for action (`maxHeld`, target 0). The census fixture is regenerated to match.

  *Speed comes next (2026-12-21).* People using the app must not wait for a layout. Today a large test site takes one to two minutes with the default cutter, longer with the run cutter. Before Steps 2 to 7, the work is: profile where the time goes; cheap arithmetic checks before the full gate (part of Step 2); regenerate only the block an edit touches; draw a fast first layout and refine it in the worker; cut independent blocks in parallel. Targets, measured in the browser: a first result in under a second on a typical site, and a single-block edit that feels instant.

**Step 2. Arithmetic tables and certificates.**
- Replaces: the `UNRESOLVED` and `OPEN_SPACE_CANDIDATE` strings with full violations, and the `globalThis` debug hooks with returned data.
- Tests first:
  - sector and rectangle fixtures, including a skewed family so the cos ψ term is exercised;
  - filters never reject an edge the gate would pass;
  - certificate truth by enumeration;
  - certificate monotonicity (adding the stated metres makes the run feasible).
- Accept: every open piece carries ruleId, citation, required, provided, delta and geometryRef; gate calls fall by at least half.
- Revise if: a filter gives a false rejection. Loosen it to a bound; never trust it as truth.

**Step 3. Corner ownership and the closed loop.**
- Replaces: the chain-dissolve and corner steps of `blockStrips`, plus `cornerFirst` and `swing`.
- Tests first: invariance to which corner breaks the loop and where the ring starts; corner, bulb, reflex-knuckle and L-block fixtures.
- Accept: corner-class pieces cleared, or certified with the elbow-depth question logged in OPEN_QUESTIONS; no new shape faults.
- Abandon if: the per-block cost multiplies beyond the time budget. Fall back to greedy corner choice with one alternative.

**Step 4. Rear alternatives.**
- Replaces: dissolve by mean depth, plus `rearShare` and `reshare`.
- Options per block: medial, offset from either face, single-loaded; the longer face is solved first.
- Tests first: tapering block; partition across rear T-junctions through `matchJunctions`; the lots-behind limit as a property.
- Accept: depth-class pieces fall wherever an alternative is legal; partition error stays within 1e-6 m².
- Revise if: rear-vertex faults persist. Only then prototype the minimum-link path.

**Step 5. Mix menu and knapsack.**
- Replaces: the mutable `achieved` tally.
- Tests first: determinism on a two-face site; block-order independence.
- Accept: mix within `design.quality.mixGap` on all sites.

**Step 6. Street layout feedback.**
- Replaces: nothing; extends `blockDepth.ts` with the depth and corner certificates.
- Accept: every remaining lot-sized open piece traces to a certificate naming the street move.

**Step 7. Retire the leftover loop.**
- Replaces: `reclaim`, `recut` and most of `tidyBlock`, moved to `_obsolete`; lots are emitted as planar faces.
- Accept: zero unexplained pieces, with all metrics held.

**Honest target.** The cutter should clear all 19 splittable lots, the true run failures (about four, fewer if the `minDepth` check reclassifies them), and some corner pieces. The roughly five shallow strips, the corner excess and anything under `minDepth` stay open until the street layout moves; the cutter's job there is to certify them, not to fill them.

**Limits of this review.** I ran no site measurements, since the tests are not mine to run. Every site figure comes from the review's census, which covered 8 sites.