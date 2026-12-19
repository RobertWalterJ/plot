# Grading, drainage and stormwater algorithms for Plot

Date: 2026-12-19. Scope: how existing tools and published work compute a proposed grading surface, drainage and stormwater, and what Plot should build. Not repeated here: the open-source survey (`open-source-survey.md`), which already covers Delaunator, Constrainautor, geotiff.js, d3-contour, Clipper2 and the GPL status of RichDEM.

## How this was checked

- **Licences**: read from the repository's LICENSE or COPYING file via raw.githubusercontent.com unless marked "npm only" or "not verified".
- **Network limits**: Autodesk help, arxiv.org and crossref pages could not be fetched, so commercial-tool statements rest on search excerpts of vendor pages. DOIs appear only where a search result showed them or where marked "from memory".
- **Not found**: the "Kolb, Dorn, Lindner and Moll" site grading papers named in the brief. No search result matched that author set, so I have not cited it. It may be a mis-remembered author list; please send the title if you have one.
- Nothing was installed or run.

## Licence red flags (read first)

| Item | Problem |
|---|---|
| `glpk.js` (jvail) | GPL-3.0 (LICENSE verified; npm says GPL-3.0). The older hgourvest/glpk.js is GPL-2.0. GLPK itself is GPL. Avoid; HiGHS replaces it. |
| RichDEM, pysheds, GRASS | GPL-3.0 (RichDEM and pysheds LICENSE verified), GRASS is GPL. Reference only. |
| Barnes2013-Depressions reference code | No LICENSE file found at the repo root and the README states no licence. Treat as all rights reserved; write Priority-Flood from the paper. |
| `@fileops/swmm-wasm` | MIT on npm, but no repository link, 0.0.5, last published 2023-02, described as "for a node environment". Provenance unclear; do not adopt without reading its build. |
| HEC-HMS | Java desktop program; I could not verify a public source repository or licence. Do not plan on embedding it. |
| Patents on automated grading | Search results show US 9,477,789 (road design optimization), US 10,380,270 and US 9,721,043 (computer-implemented land planning), US 11,816,396 and US 12,561,492 (constraint-based automatic terrain surface design). I did not read the claims. LP earthwork minimization is decades-old academic art, but ask a patent professional before copying any vendor's specific workflow. |
| OSQP | C core is Apache-2.0 (verified), fine. But no official JS or WASM package was found; the only npm wrapper (`osqp` 0.0.2, TheSeamau5, Apache-2.0 on npm) looks abandoned. Building our own Emscripten target is possible, not free. |

## 1. How commercial tools do it

### Data model in plain terms

All of these tools share one idea: **a surface is a triangulated network (TIN) built from points plus lines the triangulation must not cross.** A designer draws 3D lines that carry elevations, and the software fills the triangles between them.

| Concept | Plain meaning |
|---|---|
| Breakline / feature line / design string | A 3D polyline. Every vertex has x, y, z; the segment between has a grade. The TIN is forced to keep these edges, so the crest of a swale or the edge of a pad stays sharp. |
| Existing surface | TIN from survey points and breaklines (or a DEM). Never edited. |
| Proposed surface | A second TIN built from the designer's feature lines plus daylight lines. |
| Target | What a slope projects toward: a surface, a fixed level, or a distance. |
| Daylight | The line where a graded slope meets the existing ground. Found by sweeping from the footprint until proposed height equals existing height. Cut slopes go up, fill slopes go down; a search order decides which to try first. |
| Pad | A flat or single-plane polygon at a set elevation (house, parking). Its edge is a footprint feature line. |
| Corridor | A road: a horizontal alignment, a vertical profile, and a cross-section "assembly" (lanes, curbs, boulevard, side slopes) swept along the alignment at stations. The assembly's last piece daylights to the existing surface. |

### Tool by tool

- **Civil 3D feature lines and grading objects.** A grading object is made by applying *grading criteria* (a target plus a cut slope and a fill slope) to a footprint, which may be a feature line, a lot line or the daylight line of another grading ([Autodesk, Criteria Tab](https://help.autodesk.com/cloudhelp/2025/ENU/Civil3D-UserGuide/files/GUID-13F6FA40-7BB5-460D-B786-7503C3440004.htm)). The daylight of a slope grading cannot be edited by hand; only its criteria can change. Chained gradings use the previous daylight line as the next footprint (bench, then slope). A set of gradings forms a grading group, which produces one surface.
- **Civil 3D Grading Optimization** (free extension, Civil 3D 2024 and later, per Autodesk's AU class and help pages: [overview](https://help.autodesk.com/cloudhelp/ENG/C3DGO-Help/files/about.html), [objectives](https://help.autodesk.com/cloudhelp/ENG/C3DGO-Tutorials/files/tutorials/objectives.html)). The user tags grading elements (building pads, footpaths, ADA routes, drainage) and sets global and per-element constraints. The solver adjusts a TIN toward three weighted objectives:
  1. **Minimize earthwork** (sum of cut plus fill; it avoids changing any elevation unless forced).
  2. **Balance cut and fill** (target net volume, default zero).
  3. **Smooth surface** (minimize grade change between adjacent triangles).
  The objectives conflict (smoothing disturbs the original triangles; minimizing earthwork preserves them), so weights decide. Grading limit zones have fixed boundaries, so slope limits can be unreachable there; an infeasible problem returns a best approximation. A convergence dialog tracks feasibility and volumes, and the result is sent back as an ordinary TIN. The solver type is not documented in what I could read.
- **Corridors.** Targets include alignments, profiles, polylines and survey figures; the corridor ties to the first target it meets. Not read in detail.
- **Bentley OpenSite Designer / SITEOPS.** A "patented" generative engine compares many layout, grading and piping combinations; users set min and max slopes, link heights and elevation control ([SITEOPS](https://www.bentley.com/en/products/product-line/civil-design-software/siteops), [OpenSite](https://www.bentley.com/products/opensite)). OpenSite+ advertises one-click earthworks balancing cut and fill while minimizing haul. The algorithm is undisclosed; treat as a black box.
- **12d Model, TestFit, Autodesk Civil Site Design, Carlson.** 12d uses strings (3D polylines with attributes) and TINs built from them, the same mental model as Civil 3D. No public algorithm documentation was found for the others; claim nothing about their methods.

**Lesson for Plot.** Commercial tools separate (a) designer-authored 3D lines and pads, (b) a deterministic surface build from them, and (c) an optional optimizer that moves elevations subject to constraints. Plot should copy that split; it makes the result editable.

## 2. Optimization formulations

### Site grading as a linear program

Let the site be a grid (or TIN vertices) with existing heights z0 and designed heights z. Cut and fill become two non-negative variables per node:

- minimize  Σ aᵢ (cᵢ + fᵢ),  with  zᵢ = z0ᵢ − cᵢ + fᵢ,  cᵢ, fᵢ ≥ 0 (aᵢ is the node's tributary area; the split makes |zᵢ − z0ᵢ| linear).
- Maximum slope: for each neighbour pair, |zᵢ − zⱼ| ≤ s_max · dᵢⱼ (two linear inequalities).
- Minimum drainage slope: zᵢ − zⱼ ≥ s_min · dᵢⱼ along an edge *if* its flow direction is fixed. Direction is a choice, so the exact problem is non-convex or MILP.
- Pads: equality or bound constraints on pad nodes; pad elevation may be one free variable per pad.
- Balance: Σ aᵢ (fᵢ − cᵢ) = target (a single linear equality, with a shrink or swell factor).

This is a standard LP. A smoothness term, Σ (zᵢ − zⱼ)², makes it a convex QP. Practical trick for the drainage-direction problem: fix flow directions from a first rule-based or priority-flood pass, solve the LP, recompute directions, repeat a few times; or use binary direction variables only for the few ambiguous edges (MILP).

**Literature** (all abstract-level only; I could not open the full texts):

| Work | Relevance |
|---|---|
| Easa 1988, linear programming for roadway grades minimizing earthwork cost | Classic precursor; venue and DOI not verified |
| Moreb 1996, "Linear programming model for finding optimal roadway grades that minimize earthwork cost", Eur. J. Oper. Res. 93(1):148-154. [RePEc](https://ideas.repec.org/a/eee/ejores/v93y1996i1p148-154.html) | LP for vertical profiles; no DOI checked |
| Koch and Lucet, 2010, corrected slope constraints in Moreb's model | Cited by Sadhukhan et al.; no DOI found |
| Hare, Koch and Lucet 2011, "Models and algorithms to improve earthwork operations in road design using mixed integer linear programming", Eur. J. Oper. Res. 215(2):470-480. DOI 10.1016/j.ejor.2011.06.011 | MILP with haul and cut/fill allocation |
| Hare, Lucet and Rahman 2015, Eur. J. Oper. Res. 241(3):631-641. [EconPapers](https://econpapers.repec.org/RePEc:eee:ejores:v:241:y:2015:i:3:p:631-641) | Mixed-integer vertical alignment; no DOI checked |
| Sadhukhan, Hare and Lucet 2025, "A unified vertical alignment and earthwork model in road design with a new convex optimization model for road networks", [arXiv:2508.15953](https://arxiv.org/pdf/2508.15953) | Convex model for networks; closest to a subdivision road network |
| Yi, University of Alberta thesis on rough-grading haul and earthmoving MILP ([ERA](https://era.library.ualberta.ca/items/11c4f37a-c0f0-448d-9e8c-281b5160eb97)) | Site rough grading cost; allocation more than slopes |
| Jong and Schonfeld 2003, genetic algorithm for 3D highway alignment | Heuristic alternative; no DOI checked |

No paper found that formulates residential lot grading (pads, swales, drainage direction) as an optimization with open code. This is a gap, and a modest research opportunity for Plot.

**Road vertical alignment as LP.** Variables are profile heights at fixed stations. Grade between stations is linear in the heights; grade-change bounds (a linearized stand-in for K-value) are linear in second differences; earthwork by end-area is linear when cross-sections are approximated by a fixed shape. Hare et al. add haul. For Plot, begin with a rule-based profile (follow ground within grade limits, forced low points at inlets) and offer the LP as the optimizer.

### Solvers in the browser

| Solver | Licence | Type | Notes |
|---|---|---|---|
| HiGHS ([ERGO-Code/HiGHS](https://github.com/ERGO-Code/HiGHS), LICENSE verified) via `highs` npm ([ERGO-Code/highs-js](https://github.com/ERGO-Code/highs-js), LICENSE verified) | MIT | LP, MILP, convex QP; WASM | 1.16.1, published 2026-12-17; 4.6 MB unpacked. **Adopt.** Run in a worker. |
| `javascript-lp-solver` ([JWally](https://github.com/JWally/jsLPSolver), LICENSE verified) | Unlicense | LP, MILP; pure JS simplex | 1.2.0, 2026-11. Fine for small road-profile LPs; weak at thousands of rows. |
| `yalps` (npm) | MIT (npm only) | LP, MILP; pure JS | 0.6.4, last release 2025-12; 240 kB. Small and tidy; fallback. |
| OSQP ([osqp/osqp](https://github.com/osqp/osqp), LICENSE verified) | Apache-2.0 | QP; C | No maintained official WASM; a Pyodide demo exists. Not needed if HiGHS QP suffices. |
| `glpk.js` | GPL | LP, MILP | Avoid. |

Scale check: a 100 m by 200 m site on a 2 m grid is 5,000 nodes, about 15,000 variables and 20,000 constraints. HiGHS WASM should handle that in seconds [VERIFY by benchmark]. A TIN-vertex formulation is far smaller.

## 3. Rule-based lot grading

How a lot grading designer works, in order. Every number below belongs in a ruleset, not code; the values already collected for Ontario are in `engineering-standards.md` section 2 (swale 1.5% or more, side slopes no steeper than 3:1, rear yard 10% maximum, and so on).

1. **Fix the road first.** Road centreline profile, curb lines and sewer inverts come from the engineering design.
2. **Set the front control.** Garage slab or driveway at the property line is a set height above the curb or gutter, plus a minimum driveway grade up or down to the garage.
3. **Set the finished first floor (FFE)** from the highest of: the height needed for the driveway to reach the garage; the minimum height above the road crown or gutter; and the underside of footing at least a ruleset distance above the sewer obvert or the hydraulic grade line (so the basement drains by gravity).
4. **Classify the lot** by comparing existing ground across the pad:
   - **Back to front / front to back** (rear higher or lower), drain mainly to one side.
   - **Split drainage**: a ridge behind the house sends the front to the street and the rear to a rear swale, with the rear swale leading to a rear yard catch basin or an easement swale. This is the default in many Ontario subdivisions.
   - **Walkout**: the rear is much lower than the front, so the basement door opens at grade at the back. Triggered by a fall across the house footprint above a ruleset threshold [VERIFY thresholds with municipal standards; none were found in free sources].
   - **Lookout**: a variation in which the rear is slightly lower.
5. **Place swales.** Side-yard swales run along lot lines at a minimum slope between adjacent house corners. Rear swales collect two lots and drain to a rear yard catch basin or easement swale. Overland flow must reach a legal outlet and stay below the ponding limit (Toronto: 0.3 m over street or rear catch basins, per `engineering-standards.md`).
6. **Check** pad and swale slopes, ponding, outlets and steps between lots (retaining wall height).

**Published automation.** No academic paper or open code found for automated residential lot grading. Vendors do it internally and file patents (see red flags). A rule-based first pass is therefore standard practice made explicit, and original work for Plot; no copying risk if built from municipal criteria.

## 4. Drainage on surfaces

| Method | Source | Notes for Plot |
|---|---|---|
| D8 flow direction | O'Callaghan and Mark 1984, "The extraction of drainage networks from digital elevation data", Comput. Vis. Graph. Image Process. 28(3):323-344 (no DOI checked); Jenson and Domingue 1988, Photogramm. Eng. Remote Sens. 54(11):1593-1600 | Each cell sends all flow to its steepest of eight neighbours. Simple, fast; produces parallel-line artifacts. Right for flow paths and checks. |
| D-infinity | Tarboton 1997, Water Resour. Res. 33(2):309-319, DOI 10.1029/96WR03137 (DOI from memory, not checked this session) | Flow direction as an angle, split between two cells. Better dispersion; use for catchment shading, not for a legal outlet check. |
| Priority-Flood depression filling | Barnes, Lehman and Mulla 2014, Comput. Geosci. 62:117-127, DOI 10.1016/j.cageo.2013.04.024; [arXiv:1511.04463](https://arxiv.org/pdf/1511.04463). O(n) for integers, O(n log n) for floats | Floods inward from the edges with a priority queue. Also labels watersheds and can compute directions while carving. **Port from the paper.** |
| Flow accumulation | Count upstream cells in topological order | Linear time after sorting by elevation. |
| Watershed / catchment to inlet | Label each cell by the inlet it drains to (Priority-Flood labelling) | Direct source for catchment area A and runoff coefficient C. |

**Two design points specific to grading.**

- **Do not blindly fill depressions.** On a proposed surface, a depression is either a real defect (ponding behind a pad) or a designed feature (a pond, a rear-yard catch basin sump). Report the depression, its volume and its spill elevation as a check, then fill only a copy for flow routing. Inlets are modelled as sinks with a stored volume.
- **Grid versus TIN.** Grid algorithms are robust and simple, and the proposed TIN can be rasterized at 0.25 to 1 m for analysis. Flow on a TIN follows steepest descent across triangle faces and along breaklines; it respects swale lines exactly but is harder to implement (flow path tracing across edges, plus handling flat triangles). Recommendation: **analyze on a grid sampled from the proposed TIN, burn swale and sewer lines into it as lowered cells (or as fixed direction edges), and draw results back onto the TIN.** Revisit TIN-native tracing only if grid artifacts mislead users.

Existing libraries: WhiteboxTools is MIT (verified, Rust); compiling it to WASM likely costs more than a 600-line TypeScript module. No JS Priority-Flood package with a clear licence was found.

## 5. Stormwater calculations in code

All simple enough to write as pure functions with ruleset inputs (IDF coefficients, runoff coefficients, curve numbers, design storm).

| Method | Formula and inputs | Ontario note |
|---|---|---|
| Rational | Q = 2.78 · C · i · A (Q in L/s, i in mm/h, A in ha) | Minor system sizing, small catchments. IDF curve and C from the municipal ruleset. |
| Time of concentration | Sum of overland (Airport or kinematic) and channel time; minimum from ruleset | Methods vary by municipality [VERIFY]. |
| SCS curve number | Q = (P − Ia)² / (P − Ia + S), S = 25400/CN − 254 (mm), Ia = 0.2 S by default; USDA TR-55 (1986) | Runoff depth for a storm; pair with a unit hydrograph for peaks. Ia ratio is a known sensitivity; make it a parameter. |
| Modified rational (storage) | Release rate fixed to predevelopment peak; storage = max over durations of (inflow − outflow) × duration | Quick storage sizing for ponds and tanks; one-line search over duration. |
| Water balance (Thornthwaite-Mather) | Monthly: PET from temperature and daylength; soil moisture accounting; surplus feeds runoff and infiltration. Thornthwaite and Mather 1957, Publications in Climatology 10(3) (no DOI) | Used for infiltration targets and LID credit. Needs climate normals as data. |

**Engines.**

| Engine | Licence | Browser? |
|---|---|---|
| EPA SWMM ([USEPA/Stormwater-Management-Model](https://github.com/USEPA/Stormwater-Management-Model)) | Public domain: README says the C source is "released in the Public Domain". No LICENSE file at the repo root was retrievable. | No official WASM. `@fileops/swmm-wasm` exists (MIT, npm, 2023, Node-oriented, no repo link). Building SWMM to WASM with Emscripten is plausible; untested here. |
| PySWMM ([pyswmm/pyswmm](https://github.com/pyswmm/pyswmm), LICENSE verified) | BSD-2-Clause | Python wrapper; browser only via Pyodide. Not worth it. |
| HEC-HMS | Not verified | No browser build found. |

Recommendation: write the five methods above in TypeScript for the preliminary plan (they are formulas, not engines), and treat a SWMM WASM build as a later validation feature (dynamic pipe network, hydrographs), kept behind a clean interface so an `.inp` file can be exported as well. Exporting SWMM input is useful even if it is never run in the browser.

## 6. Earthwork

| Method | How | When |
|---|---|---|
| Grid (cell) method | Volume = Σ cell area × (z_proposed − z_existing); cut and fill tallied separately | Default; fast on a shared grid; accuracy limited by cell size. |
| Prism method on TINs | Overlay the two triangulations (or insert each surface's vertices into the other), then for each triangle the volume is area × mean of the three height differences; sign changes inside a triangle are split along the zero line | Exact for TINs; more code. Use for the report. |
| End-area / prismoidal | Cross-sections at stations along a road; V = L (A1 + A2)/2, corrected for curvature | Road corridors and trenches. |
| Mass haul | Cumulative cut minus fill (after shrink or swell factor) against station; the curve crosses zero at **balance points**; free haul distance and overhaul beyond it | Linear alignments; for a subdivision, a per-block or per-lot-group net with an import or export total is the useful form. |

## 7. Proposed architecture for Plot

### Data model (all metres, projected CRS)

```
GradingModel
  existing: SurfaceRef            // TIN or grid, immutable
  featureLines: FeatureLine[]     // { id, kind, vertices:[{x,y,z|null}], gradeLocks, source:'auto'|'user' }
  pads: Pad[]                     // { id, lotId, footprint, mode:'flat'|'plane', elev|plane, ffe, lotType, source }
  roadProfiles: Profile[]         // { roadId, stations:[{s,z}], pvis, source }
  swales: Swale[]                 // { id, line:FeatureLineId, section, inletId? }
  structures: Inlet[]             // catch basins, headwalls: { id, rim, sump, location }
  pins: Constraint[]              // user locks: elevation, grade, or "do not change"
  proposed: SurfaceRef            // derived, never stored as truth
```

`kind` values: pad edge, road edge, curb, swale invert, ridge, daylight, grading limit. Anything with `source:'user'` is a lock the generator and the optimizer may not move. This is what "edit" means: users drag a vertex or type a grade, the item flips to `'user'`, and everything downstream recomputes.

### Pipeline (generators stay pure: `(inputs, ruleset, params, pinned) => { geometry, metrics, violations }`)

1. **Existing surface**: TIN from survey (Delaunator plus Constrainautor) or DEM sampled to a grid.
2. **Road profiles**: rule-based (grade limits, K, minimum at low points), optionally LP.
3. **House pads and FFE**: rules in section 3.
4. **Lot type and lot grades**: classify, place pad planes, side and rear swale lines, rear catch basins.
5. **Proposed TIN**: constrained triangulation of feature lines, pad edges and daylight lines.
6. **Drainage**: rasterize to a grid, burn swales, Priority-Flood, D8 paths and catchments, depression report.
7. **Checks**: slopes, ponding, outlets, steps; each violation carries ruleId, citation, required, provided, delta, geometryRef (per CLAUDE.md).
8. **Volumes**: grid method live, prism method for the report.
9. **Stormwater**: rational flows per catchment, SCS runoff, storage, water balance.

### Worker versus main thread

- **Worker**: stages 1 to 9, split into two so the edit loop stays responsive. A fast worker runs stages 3 to 5 plus grid drainage on edit (target under 200 ms for a typical subdivision). A slow worker runs HiGHS, prism volumes and stormwater on idle or on request.
- **Main thread**: rendering, dragging, showing violations. Transfer typed arrays; do not clone big TINs.
- **User edits**: pad elevation or FFE, lot type override, swale and feature line vertices, road profile points (PVIs), inlet locations, pins. Outputs (surface, arrows, volumes) are never edited directly.

### Staged delivery, smallest useful first

| Stage | Deliverable | Why this order |
|---|---|---|
| 0 | Existing surface, slope map, contours, flow paths and depressions (Priority-Flood plus D8), volumes between two grids | Pure analysis, no design decisions; builds the grid and TIN plumbing everything else needs. |
| 1 | Rule-based lot grading: FFE from road profile, lot type, pads, side and rear swales with arrows, proposed TIN, cut and fill total | The core preliminary grading plan; fully rule-driven and explainable. |
| 2 | Checks and catchments: slope and ponding violations, catchments to inlets, rational flows, SCS runoff, modified rational storage | Turns stage 1 into a compliance tool; formulas only. |
| 3 | Road profile optimizer (LP in HiGHS WASM) and per-block mass haul | First optimization, small and well studied (Moreb, Hare et al.). |
| 4 | Whole-site LP or QP (grid), with pins and objective weights as in Civil 3D (earthwork, balance, smoothness) | Needs the pin and editing model proven first; add the flow-direction iteration. |
| 5 | Water balance, SWMM `.inp` export, optional SWMM WASM run | Heavy and optional; validate the output against hand calculations first. |

Ruleset inputs: grade limits, K values, driveway and swale slopes, FFE offsets above curb and sewer, side slopes, ponding depth, lot-type thresholds, IDF curves, C values, curve numbers, release rates, shrink and swell factors. Uncertain values go to `rulesets/OPEN_QUESTIONS.md`.
