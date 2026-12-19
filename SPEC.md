# Plot: Automated Site and Subdivision Layout Tool

**Working name:** Plot (rename freely)
**Created and designed by:** Robert Walter-Joseph
**Status:** Spec v0.1, December 2026
**Purpose of this document:** The build spec for the project. Section 14 is a phased build plan; Section 15 is a starter `CLAUDE.md`.

---

## 1. Vision

A browser-based tool where a planner draws or imports a site, carves it into nested zones, assigns each zone a development program, and lets generators produce compliant layouts in real time. It covers two scales with one engine:

- **Site scale:** surface parking lots, drive aisles, pedestrian routes, landscape islands, lighting zones (the TestFit-style use case).
- **Community scale:** draft plans of subdivision and reurbanizing sites, with blocks, roads, lots, and a controllable mix of housing types from detached to high-rise blocks.

Two principles drive the design:

1. **Zoning is the input, not a constant.** Every dimension comes from a ruleset (Toronto 569-2013 Chapter 200 out of the box, any by-law by user entry or import). Users can vary within the rules, or deliberately break them to see what a variance or site-specific by-law would unlock.
2. **Sketch first, draft second.** Stage 1 is a coloured, manipulable mock-up. Stage 2 converts the accepted mock-up into dimensioned line work at draft plan or site plan level.

The tool should understand development *patterns* (suburban greenfield, cluster, TOD, infill and reurbanization), not just geometry.

---

## 2. Users and core use cases

| User | Use case |
|---|---|
| Planning consultant | Test-fit a parking lot or subdivision on a client's survey in an hour instead of a week |
| Planning consultant | Show a client or municipality what base zoning yields versus a requested rezoning |
| Developer / non-profit | Compare unit yield and mix across scenarios before hiring a full design team |
| Municipal planner | Stress-test a draft by-law: what pattern does this standard actually produce? |
| Educator / writer | Illustrate how standards shape urban form |

**Signature workflows**

1. Import survey, draw a parking area by nodes, pick Toronto 569-2013, get a compliant lot with stall count, accessible spaces, pedestrian routes and landscape ratio.
2. Import a greenfield parcel, draw blocks for residential, park, school, commercial and stormwater pond, assign a 40/30/20/10 mix of detached, semis, townhouses and stacked towns, generate roads and lots, review yield, export a draft plan.
3. Take the same plan, flip "variance mode" on lot frontage, and see how many units a reduced frontage adds and which lots would need relief.

---

## 3. Core concepts (domain model)

### 3.1 The zone tree

Everything is a nested polygon. A parent's area is partitioned (fully or partly) by its children.

```
Site (survey boundary, georeferenced)
 └─ Block (draft plan block: residential, park, school, SWM pond, commercial, road allowance, future development)
     └─ Sub-area (pattern zone: e.g. "rear-lane townhouses", "surface parking", "cluster green")
         └─ Lot / Parcel (generated or hand-drawn)
             └─ Elements (building envelope, driveway, yard, landscape, parking stall, aisle, walkway, light standard)
```

Rules:
- Any node can be hand-drawn, generated, or generated then hand-edited (edits are preserved as "pinned" geometry on regeneration).
- Each node carries a **program** (what it is for) and a **ruleset binding** (which standards apply, with optional overrides).
- Children inherit the parent's ruleset unless overridden.
- Area accounting rolls up the tree at all times.

### 3.2 Programs

A program is a typed instruction to a generator. Initial set:

| Program | Generator | Typical parent |
|---|---|---|
| `surface_parking` | Parking solver | Block or sub-area |
| `road_network` | Street solver | Site or block |
| `lot_fabric` | Lot solver (with housing mix) | Residential block |
| `apartment_block` | Massing placer (envelope, podium/tower, parking estimate) | Block |
| `open_space` | None (sized, checked against parkland rules) | Block |
| `swm_facility` | None (area target, placeholder shape) | Block |
| `pedestrian_network` | Path solver (overlay across siblings) | Any |
| `landscape` | None or island filler | Any |
| `manual` | None | Any |

### 3.3 Rulesets

A ruleset is a versioned, structured set of standards. Toronto 569-2013 is the reference implementation, not a special case.

- Stored as data (JSON/YAML), validated by a schema.
- Every rule carries a **citation** (by-law, section, clause) so outputs can show "why this dimension".
- Rules can be **conditional** (e.g. aisle width depends on stall angle; landscape requirement depends on lot size; parking rate depends on policy area).
- **Zoning-as-code compatibility:** the ruleset format should be designed so it can later be compiled from a zoning-as-code source language. For v1, treat the JSON schema as that compile target; keep rules declarative and avoid hard-coding logic in generators.

### 3.4 Compliance modes

Every zone runs in one of three modes:

| Mode | Behaviour |
|---|---|
| **As-of-right** | Generators never violate the bound ruleset |
| **Flex within zoning** | User sliders move values between ruleset minimum and maximum (e.g. lot frontage 9.0 to 15.0 m) |
| **Relief / variance** | User may set values beyond the ruleset; every violation is logged with the rule, required value, proposed value and delta |

Relief mode outputs a **relief schedule**: a table of every deviation, grouped as "minor variance candidates" (user-defined thresholds) versus "site-specific by-law / rezoning". This is the output that makes the tool useful for planning rationale work.

---

## 4. Input and site setup

### 4.1 Imports (priority order)

1. **DXF** (survey line work, layers selectable). Must-have.
2. **GeoJSON / Shapefile** (parcel fabric, e.g. Toronto open data property boundaries).
3. **PDF or image underlay** with two-point scale and optional georeferencing, for tracing.
4. **Coordinate list / bearings and distances** entry (metes and bounds).
5. **DWG**: later phase; convert via ODA File Converter or LibreDWG server-side.

### 4.2 Site features to capture

- Property boundary, easements, ROW widenings, top of bank / natural heritage limits (as no-build constraints), existing buildings to retain, access points (permitted driveway locations), adjacent streets with classification, transit stations/stops (for TOD scoring), utilities corridors.
- Constraint layers are polygons or lines with a buffer rule (e.g. 10 m from top of bank).

### 4.3 Drawing tools

- Node-based polygon pen (Illustrator-style): click to place nodes, drag nodes, insert node on edge, delete node, close shape.
- Bezier or arc segments for curved boundaries and road centrelines.
- Snapping: to nodes, edges, midpoints, perpendicular, parallel, angle increments, grid.
- Numeric entry for any edge (length and bearing).
- Split tool (cut a polygon with a line), offset tool, boolean union/subtract.
- Lock, pin and hide per node.

---

## 5. Parking generator (`surface_parking`)

### 5.1 Inputs (all from ruleset, all overridable)

- Stall dimensions by type: standard, small car (if permitted), accessible (Type A / Type B), barrier-free access aisle, EV, loading.
- Stall angle options: 90, 75, 60, 45, 30, parallel. User selects allowed set.
- **Aisle width as a function of angle and one-way / two-way.** This is a lookup table in the ruleset, not a constant.
- Obstruction adjustments (e.g. extra width where a stall side abuts a wall or column).
- Curb radii at entrances and internal turns; design vehicle turning template (passenger car, garbage truck, fire route if required).
- Entrance/exit widths and locations; driveway throat length.
- Landscape requirements: perimeter strip width, island frequency (e.g. one island every N stalls), minimum island size, percentage of lot landscaped, tree count.
- Pedestrian requirements: walkway width, routes from stalls to building entrances, crossings.
- Lighting: pole spacing, setback from property line, placement in islands; output as a point layer with spacing check (photometrics out of scope; see Section 12).
- Required counts: minimum/maximum parking rates, accessible ratio, EV-ready ratio, bicycle parking (Toronto Chapter 230 as a sibling ruleset).

### 5.2 Algorithm (v1)

1. Offset boundary inward by perimeter landscape strip.
2. Choose a primary axis (test candidate orientations: longest edge, each edge, user-set).
3. Fill with **bays** (stall row + aisle + stall row modules) along the axis; module depth = 2 x stall depth (angle-adjusted) + aisle width.
4. Clip modules to the polygon; fill residual edges with single-loaded rows or landscape.
5. Insert islands at the ruleset interval; insert accessible stalls nearest designated entrances.
6. Route pedestrian paths (shortest path on a grid with penalty for crossing aisles).
7. Check turning templates at every aisle end and entrance; flag conflicts.
8. Score: stall count, compliance, landscape ratio, circulation efficiency (aisle length per stall). Return top N options.

### 5.3 Outputs

Stall count by type, required versus provided table, landscape area and percentage, conflicts list, option comparison.

---

## 6. Road network generator (`road_network`)

### 6.1 Inputs

- Road classes with ROW width, pavement width, boulevard and sidewalk configuration (e.g. local 18 m, collector 23 m, laneway 8 m; all user-defined).
- Connection points to existing streets (user-placed), intersection spacing minimums, intersection angle tolerance, corner rounding / daylight triangles, curve radii by class.
- Maximum block length (drives mid-block connections, see Section 9), cul-de-sac permitted yes/no and maximum length.
- Target pattern: grid, modified grid, loop-and-lollipop, curvilinear, user sketch.

### 6.2 Algorithm (v1)

- **User-guided first.** User sketches centrelines; tool snaps to standards (radii, ROW, intersection angles) and builds ROW polygons.
- **Assisted generation second.** Given block depth (from the lot solver: 2 x lot depth, or 2 x lot depth + lane for rear-lane product), propose parallel streets at that spacing across a block, connected to fixed access points. Score by developable area, block length compliance, connectivity index.
- Fully automatic network design for irregular sites is a later phase and should not block v1.

---

### 6.3 Curved streets, turning circles and corners

- A centreline is a chain of tangents and circular curves (`src/geometry/alignment.ts`). A sketched street keeps its vertices; corners are rounded by a radius (a design default, editable per street, 0 for sharp) and sampled to a polyline for the generators.
- A street end that is not joined to anything can take a turning circle. Its street line and curb radii, and the boulevard width, come from the engineering ruleset (`road.culdesac.*`); with no such rules the end stays square and a note says so.
- Where streets meet, and where a stem meets its turning circle, the right-of-way edge is rounded by the curb return radius (design choice held to `road.curbReturn.radius.min` and `.max` where a ruleset has them). A street that ends on another stops at that street's centreline.
- Minimum centreline radius, tangent between reverse curves, intersection angle and spacing, and maximum cul-de-sac length are checked only where a ruleset supplies them; otherwise the result lists them as "not checked: no standard loaded".
- Curvilinear, crescent and court patterns are in `src/principles/curvilinear.ts`; their lot depth, spacing, sway and tightest curve are design defaults in `patterns/presets.json`, not standards.
- The curvilinear proposer (`proposeCurvilinear`) works to serve the land, not to fill a template: (1) it places the collector's bends (within twice the sway of the long axis) so the land each side is either one lot deep or deep enough for a court, avoiding depths in between; (2) on each side it runs side streets parallel, square to the long axis, a court spacing apart (two lot depths plus the local right-of-way), each leaving the collector square for a corner lot's depth and then turning on a gentle curve (1.5 times the tightest local curve) to run parallel; (3) each runs on until the lots round its turning circle back onto the site edge, and neighbouring legs may be joined into a crescent where that serves more, which also fits where a turning circle would not; (4) the position along the collector, court or crescent, and collector alignment are chosen by a score: land more than a lot depth (plus 10%) from any street, plus half a lot depth of land per metre of street, plus a cost for side streets that turn and for short jogs across the collector; (5) leftover land then gets streets one at a time (a court aimed at it, a court off a court, or two courts joined into a crescent) while each serves at least half a lot depth of land per metre. All of these are search settings, not standards. `servedShare` reports the share of block land within a lot depth of a street.
- Frontage on curved lots under Toronto 569-2013 is the chord at the front yard setback (800.50(445)); see `src/generators/lots/frontage.ts`.

## 7. Lot fabric generator (`lot_fabric`)

This is the heart of the subdivision side.

### 7.1 Housing typologies (each a parameterised type, all dimensions from ruleset)

| Typology | Key parameters |
|---|---|
| Detached (S, M, L variants) | Min frontage, min depth, setbacks (front, side, exterior side, rear), coverage max, landscape min, garage type (front/rear) |
| Semi-detached | Pair frontage, per-unit frontage, side yard on open side |
| Street townhouse | Unit width, block length min/max (units per block), end-unit side yard |
| Rear-lane townhouse | Unit width, lane width, rear yard to lane |
| Back-to-back townhouse | Unit width, block depth, max units per block, end setbacks |
| Stacked townhouse | Unit width, stack depth, amenity requirement |
| Back-to-back stacked | As above combined |
| Low-rise apartment block | Envelope, height, angular plane, amenity, parking |
| Mid-rise block | As above plus stepbacks |
| High-rise block | Podium/tower, tower separation, floor plate max |

Users can create custom typologies.

### 7.2 Mix control

- User sets a target mix by **units**, **frontage share**, or **lot count**, per block (e.g. 40% detached, 30% semis, 30% townhouses).
- Optional **size mix** within a typology (e.g. detached: 30% 11 m, 50% 12.2 m, 20% 15 m lots).
- Placement rules: e.g. "townhouses front collectors", "larger lots on corners or abutting existing low-rise", "gradient: higher density toward the station", "no more than N identical lots in a row".
- Solver reports achieved mix versus target with the reason for any gap.

### 7.3 Algorithm (v1)

1. For each street-fronting edge of a block, compute frontage segments (corner lots get flankage rules).
2. Determine lot depth from block depth (split at the block's medial line, or at lane for rear-lane product).
3. Allocate frontage to typologies to approach the target mix (integer programming or greedy with backtracking; start greedy).
4. Cut lots perpendicular to frontage; handle curved frontages by measuring at setback line (make this a ruleset option, since by-laws differ on where frontage is measured).
5. Resolve irregular remnants: merge into neighbours, assign as walkway / landscape block, or flag.
6. Place building envelope from setbacks; check coverage, landscape, driveway width and soft landscaping rules per lot.
7. Number lots and blocks.

How v1 does steps 1 to 5 (design decisions; none of these numbers is a by-law value):

- **Frontage chains.** Each block's street frontage is split into chains at street corners: a single bend of 60 degrees or more, or a curve tighter than half a lot depth. Gentler curves (a court's bulb, a crescent) stay in one chain, so pie lots run continuously from the stem round the bulb.
- **Bands and depth.** Each chain owns the land its frontage normals reach, longest chain first. A normal stops at the medial line, the locus equidistant from frontage facing it across the block, so a block shallower than two lot depths is split down its middle. Where the facing street is further than two maximum depths away, the rear tapers back to the target depth (`lotDepth`, a design default) and the interior is left as one labelled block. Where nothing faces the frontage but the site boundary is within the maximum depth, the lots run back to the boundary instead of stopping at the target depth, so no strip of back land is left along the edge. Bands shallower on average than half the target depth (a sliver between two court stems) get no lots.
- **Corners.** The first chain at a corner takes it: its corner lot is widened by the flanking street setback less the interior side yard (from the ruleset, where it has one), and the chain across the corner starts where its normals clear that lot.
- **Side lot lines** run along the frontage normal (radial on arcs). Lots are spaced along the setback line and the remainder spread evenly. A lot that misses a minimum (frontage is the chord at the setback, 800.50(445)) or a shape rule (street frontage, width along the depth, smallest angle, compactness) is first reshaped: widened by taking width from the lots along the whole run, nearest first, as long as none of them then fails; given the free land between its own side lines carried on past its rear; or cut back by a straight rear line square to its centreline. Only if all of that fails is it merged with a neighbour, and a lot that would still fail when merged is left out (its land joins the leftover) rather than spoiling its neighbour. Shape is read twice, with the rear as the boundary between the side lot lines and as the boundary farthest from the front lot line, and the worse reading counts, so a lot that flares and then tapers to a point fails. A lot deeper than `maxDepthRatio` times its width (a design default) is widened the same way where its neighbours can spare it.
- **Drawing.** Each side lot line is drawn as one edge: straight-through vertices left by the boolean operations are dropped, and the same point moves in every neighbour so edges stay shared. Corners on the block outline go to the micron lattice point nearest it. A lot that took in a hairline left between lots backing onto each other keeps its vertices, since they are its neighbours' corners. Crumbs of the boolean cutting under a square centimetre that no lot can take are dropped rather than labelled. Lots whose outline moved are measured again as drawn.
- **Leftovers.** Pieces with enough frontage get a second pass. Pieces below the minimum lot area fold into a touching lot (a corner lot first) if it still complies, gains no second street, stays within the maximum depth and grows by no more than half; the rest are labelled: a *block* (park, walkway or future development) or a small *remnant*.

### 7.4 Per-lot checks

Frontage, area, depth, every yard, coverage, landscaped open space, driveway width, parking per unit, corner sight triangle. Each lot gets a pass / flex / relief status, colour-coded.

---

## 8. Pattern presets

A preset bundles programs, typology mix, road style and principles into a one-click starting point that is then editable.

- **Conventional greenfield subdivision** (curvilinear, front-garage detached and semis)
- **Compact greenfield** (modified grid, rear-lane towns, mixed frontages)
- **Cluster / conservation subdivision** (smaller lots grouped, target % of site retained as common open space or natural area)
- **TOD neighbourhood** (density gradient from a station point, mid-rise at the core, fine grid, reduced parking ratios)
- **Reurbanizing arterial / plaza redevelopment** (perimeter mid-rise, internal private streets, POPS, mid-block connections, surface parking phased out)
- **Infill townhouse site** (private road, POTL or condo blocks, visitor parking)

---

## 9. Planning principles as layout drivers

Principles are implemented as **constraints or scored objectives** that generators respect. Each has a weight slider and a visible metric.

| Principle | Implementation | Metric shown |
|---|---|---|
| Transit-oriented development | Density gradient by walking distance from station node; reduced parking rate zones | Units within 500 m / 800 m walk |
| Mid-block connections | Any block edge exceeding max block length gets a pedestrian connection inserted | Max block length, % compliant |
| Active transportation | Path network continuity, connections to external trails, cycling facility on collectors | Intersection density, route directness ratio |
| Cluster development | Lot sizes reduced to preserve a target open space share | % site in common open space |
| Walkability to amenities | Distance from every lot to park, school block, commercial block | % lots within 400 m of a park |
| Parking minimization | Parking maxima, shared parking, phasing | Stalls per unit, surface parking area |

Network metrics use a proper graph (pedestrian network built from sidewalks, paths and crossings), not straight-line distance.

---

## 10. Stage 1: the coloured mock-up

- Fast, interactive, rough. Regeneration under ~1 second for a single block, a few seconds for a full site.
- Colour by program (residential types, parking, landscape, road, park, SWM) with a toggle to colour by compliance status (pass / flex / relief).
- Live statistics panel: site area, area by block and use, units by type, density (units/ha, people/ha with configurable persons-per-unit), parkland dedication required versus provided, parking provided versus required, landscape %, road %.
- Scenario manager: duplicate, rename, compare two or more scenarios side by side with a delta table.
- Undo/redo and autosave.

---

## 11. Stage 2: drafted output

Triggered when the user "locks" a scenario. Converts schematic geometry into drafting-grade line work.

### 11.1 Draft plan of subdivision output

Target the information a draft plan must show under **Planning Act s. 51(17)** (boundaries, lot and block layout and dimensions, street layout and widths, existing uses and features, adjacent land uses, services, etc.), plus a standard key plan and statistics table.

- Lots and blocks with frontage, depth and area labels; lot/block numbering.
- Street ROWs with widths, names (placeholders), centreline curve data (radius, arc length, chord).
- Daylight triangles, reserves (0.3 m reserves as an option), easements.
- Land use schedule table (lots, blocks, units, area, %).
- Title block, north arrow, scale bar, owner's and surveyor's certificate placeholders.

### 11.2 Site plan level output (parking and blocks)

- Stall striping, stall numbering optional, dimension strings for stalls and aisles, radii callouts, accessible symbols, pedestrian routes, landscape areas, light standard symbols, site statistics table.

### 11.3 Formats

- **DXF** with a defined layer standard (configurable; default layer naming loosely after NCS / AIA conventions). Must-have.
- **PDF** at standard sheet sizes and scales.
- **GeoJSON** of every layer (for GIS and zoning-as-code analysis).
- **CSV/XLSX** statistics and the relief schedule.
- DWG later via conversion.

### 11.4 Precision requirements

- Internal geometry in metres, double precision, in a projected CRS (default NAD83 / UTM 17N; user-selectable. Toronto engineering surveys use NAD27 MTM zone 10 with CGVD28, so survey imports keep the survey's own CRS and datum: see rulesets/OPEN_QUESTIONS.md S1).
- Closure checks on every lot (area by coordinates must match label to 0.01 m²).
- Dimensions rounded only at labelling, never in stored geometry.

---

## 12. Out of scope for v1 (explicitly)

- Grading, servicing design, stormwater calculations (placeholder SWM blocks only).
- Lighting photometrics (pole placement and spacing only).
- Architectural floor plans or unit layouts.
- Cost estimating and pro formas (a simple yield export is enough; pro forma could be a later module).
- Legal survey accuracy: output is a planning-level draft, not a registered plan. State this on every exported sheet.

---

## 13. Technical architecture (recommended)

### 13.1 Stack

| Layer | Choice | Why |
|---|---|---|
| App | TypeScript, React, Vite | Mainstream, Claude Code works well with it |
| Canvas | Konva.js or PixiJS for editing; optional MapLibre underlay for real-world context | Node editing performance; map context when georeferenced |
| Geometry | Clipper2 (offsets, booleans, via WASM), Turf.js / JSTS (spatial ops), a straight-skeleton library for medial lines | Robust polygon ops are the whole game |
| Solvers | TypeScript in Web Workers; option to move heavy solvers to Python (Shapely, OR-Tools) behind an API later | Keeps v1 client-only and fast |
| Rules | JSON Schema-validated ruleset files; small expression evaluator for conditional rules | Declarative, ready to be a compile target |
| State | Zustand or Redux Toolkit, with command pattern for undo/redo | Scenario and history management |
| Storage | Local first (IndexedDB), project export as a single `.plot.json` | No backend needed for MVP |
| Export | `dxf-writer` or `makerjs` for DXF; `pdf-lib` or server-side render for PDF | Proven libraries |
| Import | `dxf-parser`, `shpjs`, PDF.js for underlays | |
| Tests | Vitest for unit/geometry, Playwright for UI flows | Geometry needs heavy test coverage |

### 13.2 Module layout

```
/src
  /core        zone tree, programs, scenario model, area accounting
  /geometry    wrappers around Clipper2/Turf, skeleton, snapping, precision utils
  /rules       ruleset schema, loader, evaluator, compliance engine, relief schedule
  /generators
    /parking
    /roads
    /lots
    /massing
    /paths
  /principles  scoring functions and metrics
  /editor      canvas, pen tool, node editing, selection, snapping UI
  /panels      stats, mix controls, ruleset editor, scenario compare
  /io          importers and exporters (dxf, geojson, pdf, csv)
  /drafting    stage 2 line work, dimensioning, labelling, sheet layout
/rulesets
  toronto-569-2013/   chapter-200-parking.json, chapter-230-bicycle.json, residential-zones.json
  template/           blank ruleset for other municipalities
/fixtures      sample surveys and expected outputs for tests
```

### 13.3 Key design rules for the codebase

- Generators are **pure functions**: `(zone, ruleset, params, pinned) => { geometry, metrics, violations }`. No UI code in generators.
- Every number a generator uses must come from the ruleset or params, never a literal. Lint for this.
- Every violation object includes `ruleId`, `citation`, `required`, `provided`, `delta`, `geometryRef`.
- Geometry functions get property-based tests (e.g. lots always partition the block with no gaps or overlaps above tolerance).

---

## 14. Build plan (phases for Claude Code)

Each phase ends with something usable. Do not start a phase until the previous one's acceptance criteria pass.

### Phase 0: Ruleset foundation (before any UI)
- Define the ruleset JSON Schema, including conditional rules (angle-dependent aisle widths) and citations.
- Transcribe Toronto 569-2013 Chapter 200 (parking space and aisle dimensions, accessible parking, related provisions) into `chapter-200-parking.json` directly from the current consolidated by-law text. A maintainer reviews every value against the by-law before Phase 1 relies on it.
- Build the evaluator and compliance engine with unit tests.
- **Accept when:** a test can ask "aisle width required for 60 degree, one-way" and get the right value with its citation.
- **Status (December 2026): built, awaiting by-law review.** The acceptance test passes (5.5 m, 200.5.1(3)(B)). Notes from the build:
  - Toronto does not vary aisle width by one-way or two-way operation, so the Toronto rule ignores direction; the schema still supports it for other by-laws (see the template).
  - Rules carry a `status` (`transcribed`, `verified`, `under-appeal`, `open-question`) so unreviewed or contested values are visible in every output.
  - Rule conditions and formulas use a small, safe expression language (no `eval`) and may only read inputs the rule declares; the loader rejects anything else.
  - Chapter 200 parking rates (Table 200.5.10.1), visitor parking and Chapter 230 bicycle parking are not transcribed yet.
- **Decisions after review (December 2026):**
  - **Every jurisdiction is user-configurable.** The by-law picker lists presets (`rulesets/index.json`); users can also start a custom ruleset, blank or copied from a preset, and enter their own parking rates, dimensions and accessible rules. The ruleset editor UI therefore moves forward from Phase 6 to sit alongside Phase 1.
  - **Options inside a ruleset.** Where a by-law can be read more than one way (a clause under appeal, an ambiguous rounding), the ruleset declares an option with a default and the user can switch it. Toronto defaults are recorded in `rulesets/OPEN_QUESTIONS.md`.
  - **Override layers.** Values can be overridden for the project, a zone, or a single element; later layers win and every requirement reports which layer set it.
  - **Rulesets combine.** A municipal zoning ruleset is used alongside a provincial accessibility standard (Ontario O. Reg. 191/11 is the first). Clashing rule ids are an error, not a silent win.
  - **Accessible Type A / Type B.** The total comes from the by-laws (the greater requirement governs); the split defaults to the minimum Type A share, with controls for more Type A, more accessible spaces in total, and per-space changes once the editor exists.

### Phase 1: Editor and parking MVP
- Canvas with node-based pen, snapping, numeric edge entry, DXF and GeoJSON import.
- Single zone with `surface_parking` program; bay-packing solver; islands; accessible stalls; stats panel.
- **Accept when:** a drawn irregular polygon of about 1 ha produces a compliant layout with correct counts in under 2 seconds, and editing a node regenerates live.
- **Status (December 2026): built.** The 1.1 ha test site gives 289 stalls with no violations in about 0.6 s; the editor regenerates in a Web Worker on every node edit. Notes:
  - Bays are packed inside a circulation loop as wide as the 90 degree aisle, so every bay aisle connects; single-loaded rows fill leftover bands.
  - The accessible count is the greater of the municipal and provincial requirements, recomputed as the stall count settles; accessible spaces go in the rows nearest an access point (the site centre by default).
  - Accessible spaces in angled rows are laid at 90 degrees within the row depth, or flagged when they do not fit.
  - Turning templates and pedestrian routes are not checked yet; every layout says so.

### Phase 2: Zone tree and road + lot basics
- Nested zones, program assignment, ruleset inheritance and overrides.
- User-sketched road centrelines snapped to ROW standards.
- Lot solver for one typology on rectilinear blocks, then multiple typologies with mix targets.
- **Accept when:** a 10 ha rectangular parcel with sketched streets yields a lot fabric hitting a 3-type mix within 5% of target, with per-lot compliance.
- **Status (December 2026): built.** The 10 ha test parcel with four sketched streets gives 254 lots at 40.2 / 29.9 / 29.9 against a 40 / 30 / 30 target, every lot compliant, in about 40 ms. Notes:
  - Toronto 569-2013 Chapter 10 (RD, RS, RT lot frontage, lot area, setbacks, coverage, building length and depth) is transcribed with verbatim citations; zone label values (f, a) and the Lot Coverage Overlay value are inputs read from the zoning map.
  - Zoning by-laws do not set right-of-way widths, so road classes live in a separate, clearly labelled example ruleset (`rulesets/example/road-classes.json`) for the user to replace.
  - A by-law preset can load several ruleset files together (Toronto loads Chapter 200 and Chapter 10).
  - Each run of street frontage claims the land within a lot depth limit (a design choice); frontages facing each other across a block split it at mid-depth; land no frontage reaches is reported as back land.
  - Side lot lines are cut perpendicular to the frontage, so curved and angled streets work. Frontage is measured where the ruleset says (Toronto: across the lot centreline at the required front yard setback, 800.50(445)) and depth along the lot centreline. Short lots at irregular ends merge into a neighbour; anything still short is flagged as a remnant.
  - Overrides are proposed values: as-of-right ignores them, flex accepts them within the rule, relief accepts them and logs each lot's deviation.

### Phase 3: Irregular sites, flex and relief modes
- Curved frontages, corner lots, remnant handling.
- Flex sliders and relief mode with the relief schedule export.
- Scenario manager and side-by-side compare.
- **Accept when:** the same block can be shown as-of-right versus reduced frontage, with a unit delta and a relief schedule listing every affected lot.
- **Status (December 2026): built.** On the 10 ha test parcel, a reduced-frontage scenario compared with the as-of-right one gives +27 units, and the relief schedule lists all 111 lots that need relief, with clause, required, provided and delta, exported as CSV. Notes:
  - Streets can be drawn as arcs (a through point, then an end point); arcs are cut into straight pieces no more than 2 m apart.
  - Each typology's target frontage is a slider. Flex holds it at or above the by-law minimum; relief lets it go below and logs the deviation.
  - Relief entries are sorted into minor variance candidates and site-specific by-law or rezoning by thresholds the user sets. The starting thresholds are design defaults, not by-law values.
  - Scenarios are saved separately from the autosave; comparing two or more runs each one and shows a delta table against the first.
  - Lots, parking and remnants dim while a regeneration is pending, so stale results are never read as current.

### Phase 4: Patterns and principles
- Pattern presets, pedestrian network graph, mid-block connection insertion, TOD gradient, cluster open space target, metrics panel.
- Apartment block massing placer (envelope only).
- **Accept when:** toggling the TOD preset with a station point visibly changes density distribution and the walkshed metric updates.
- **Status (December 2026): built.** On the 10 ha test parcel, applying the TOD preset and placing a station turns the nearest blocks into stepped apartment envelopes, density falls away with walking distance, and moving the station changes the 500 m walkshed count (356 to 1,077 units in the browser test). Notes:
  - Toronto 569-2013 Section 15.10 (RA zone) is transcribed with verbatim citations for the apartment massing placer: frontage, lot area, height and storeys from the overlay, FSI, unit cap, setbacks that grow with height, separation and amenity space.
  - The placer is envelope only: one building per lot, floor plates cut back storey by storey from the setbacks at that height. Separation between buildings is not checked yet.
  - Walking distances use a pedestrian network built from street centrelines and walkways, never straight lines.
  - Pattern presets live in `patterns/presets.json`; every value there is a design default, not a standard.

### Phase 5: Drafting output
- Stage 2 line work, dimensioning, curve data, labelling, statistics tables, title block, DXF layer standard, PDF sheets.
- **Accept when:** an exported DXF opens cleanly in AutoCAD / QGIS with correct layers, closed lot polygons and areas matching labels.
- **Status (December 2026): built.** An Export panel in both modes picks the sheet and the largest scale that fits (the drawing is built at the scale it prints at) and downloads DXF, PDF, GeoJSON and CSV. The draft plan of subdivision and parking site plan go to AutoCAD R12 DXF on an NCS-style layer standard, PDF at standard sheets and scales, GeoJSON by layer and CSV. On the 10 ha test layout all 254 lots are closed polylines on C-LOTS whose label areas match the areas recomputed from the DXF to 0.01 m2, and an independent DXF reader audits the file with no errors. Not yet drawn: daylight triangles, 0.3 m reserves, easements, existing features, adjacent land uses, services, key plan, boundary bearings and distances.

### Phase 6: Extensibility
- Ruleset editor UI and a "new municipality" template; import of rulesets compiled from a zoning-as-code source.
- DWG import via conversion; optional Python solver service.
- **Status (December 2026): built, except the optional solver service.** A ruleset editor creates a new municipality from the template, a copy of any preset or a CSV table, edits rules, inputs, cases and citations with live validation (an invalid edit stays a draft and the last valid version stays in use), resolves any rule from a "Try it" box, and imports and exports JSON and CSV. Rulesets compiled from a zoning-as-code source come in as CSV tables (`npm run import:table`, format in `src/rules/table.ts`). DWG is converted to DXF outside Plot with an external converter. The Python solver service is not built.

---

## 15. Starter `CLAUDE.md` for the repo

```markdown
# Plot: project instructions

## What this is
A site and subdivision layout tool. Read SPEC.md before any work. This is a public repository: see Privacy below. Follow the phase plan in SPEC.md section 14; do not jump ahead.

## Non-negotiables
- Generators are pure functions. No UI imports in /generators, /rules, /geometry.
- No numeric literals for planning standards in code. Every standard comes from a ruleset file with a citation.
- All geometry in metres in a projected CRS. Round only at display/label time.
- Every violation includes ruleId, citation, required, provided, delta, geometryRef.
- Geometry changes need tests, including property-based tests for partitioning (no gaps, no overlaps beyond 1e-6 m²).

## Privacy (public repository)
- No client data, ever. Fixtures are synthetic or from open data with a compatible licence (e.g. City of Toronto open data), and each fixture notes its source.
- Other than the creator credit, no personal names, email addresses, local file paths, firm names or client project names in code, comments, fixtures, docs or commit messages.
- Saved projects (`*.plot.json`), surveys and exports stay out of git; .gitignore covers them.
- No API keys or tokens in the repo; use environment variables and keep `.env` ignored.

## Workflow
- Before writing a generator, write its tests against a fixture in /fixtures.
- Keep each PR to one capability. Update SPEC.md if a design decision changes.
- When a by-law value is uncertain, add it to /rulesets/OPEN_QUESTIONS.md for maintainer review; do not guess.

## Commands
- npm run dev, npm test, npm run test:e2e, npm run lint
```

---

## 16. Open questions

1. Is the primary user a single practitioner first, or many firms from day one? This changes how much effort goes into the ruleset editor UI early. **Answered:** users in any jurisdiction must be able to enter their own by-law values, so the ruleset editor comes early.
2. Which second by-law should be encoded first to prove portability: Richmond Hill, Hamilton, or a Region of Peel municipality?
3. For subdivision outputs, do you want POTL / condominium block distinctions in v1 (common element roads, visitor parking), or freehold only?
4. Should a zoning-as-code language be the ruleset source from the start, or follow once the JSON schema stabilizes? (Recommendation: JSON first, the language compiles to it later.)
5. Hosting: local-only desktop-style app, or a hosted web app that can be shared with clients?

---

## 17. Open source building blocks

Check every licence before adding a dependency. Prefer MIT, BSD, Apache 2.0 or BSL-1.0. Keep anything GPL or AGPL out of the core.

| Need | Library | Licence | Notes |
|---|---|---|---|
| Offsets, booleans, triangulation | `clipper2-ts` (TypeScript port of Clipper2) or `clipper2-wasm` | BSL-1.0 | Setbacks, landscape strips, clipping bays to the site. Core dependency |
| Straight skeleton / medial lines | `straight-skeleton` (CGAL via Wasm) or `@matthewjacobson/str8` | Wrapper MIT; confirm the bundled CGAL package licence before shipping | Splitting blocks into lot depths, curved frontages |
| General spatial ops | Turf.js | MIT | Areas, buffers, nearest points, GeoJSON handling |
| Node pen / Bezier editing | Paper.js (path editing) or Konva (canvas performance) | MIT | Paper.js is closest to Illustrator-style node editing |
| DXF read | `dxf-parser` (most 2D entities, layers; no block inserts) or `dxf` (denormalises blocks) | MIT | Use `dxf` when surveys use blocks |
| DXF write | `@tarikjabiri/dxf` | MIT | Tested in AutoCAD and LibreCAD |
| DWG | ODA File Converter (freeware, CLI) as an external step; LibreDWG is GPLv3 | Freeware / GPL | Call as a separate process, never link |
| Optimisation | Google OR-Tools | Apache 2.0 | Housing mix allocation as integer programming (Phase 3+) |
| Pedestrian network metrics | cityseer (Python), OSMnx, momepy | AGPL / MIT / BSD (check) | Reference methods for walkshed and centrality; reimplement simple metrics in TypeScript rather than bundling |

**Prior art to study (not dependencies)**
- Vanegas et al., "Procedural Generation of Parcels in Urban Modeling" (Eurographics 2012): the standard skeleton and OBB lot subdivision methods. `stavguo/obb-parcelling` is a small readable implementation.
- Parking Solver (free Grasshopper plugin) and the McNeel forum parking generator script: bay-packing logic.
- TestFit and Giraffe help pages: UI patterns for islands, open edges and per-edge handles.

---

## 18. Development yield and preliminary site analysis

A planner can test a parcel quickly, with or without a layout. Code is `src/yield/` (pure functions, no UI imports); research and sources are in `research/development-yield.md`.

### 18.1 Principles
- Every number is a `Metric` with a `source`: a ruleset rule with its citation and status, user input, measured from layout, an assumption, or derived from named metrics.
- Standards live in rulesets, never in code: Planning Act parkland (`rulesets/ontario-planning-act/parkland.json`), Toronto Chapter 415 (`rulesets/toronto-parkland/`), persons per unit (`rulesets/ppu/`), density targets (`rulesets/ontario-growth-planning/`). Uncertain values go to `rulesets/OPEN_QUESTIONS.md` (items Y1 to Y8). Development charge rates are never shipped; the user enters a table.
- A broken limit is a `Violation` (ruleId, citation, required, provided, delta, geometryRef), the same shape the relief schedule reads.
- Nothing is rounded until display or CSV export.

### 18.2 API
- `buildLandBudget({ gross, takeouts, nonResidentialBlocks?, residentialArea? })`: takeout kinds natural-heritage-hazard, buffer, row, stormwater, park, school, walkway, reserve, other. Lines (area, percent of gross, source) add up to gross; net developable and net residential follow. Over-allocation is reported, not hidden.
- `computeYield(input)`: units by type, floor area (layout total or per-unit averages), FSI and coverage, density three ways (gross, net developable, net residential), population (persons per unit from a ruleset or a user table), jobs (entered or floor area per job), people and jobs per hectare against a ruleset target, parking required (ruleset rate rules; not available for Toronto until Table 200.5.10.1 is transcribed) and provided, amenity area, parkland (below), optional development charge estimate from a user table. Returns `metrics`, `byKey`, `land`, `parkland`, `violations`, `notes`.
- `computeParkland(...)`: Planning Act s.42 or s.51.1 path, optional municipal policy on top (Toronto provided). Base rate, alternative rate (1 ha per 600 net units; cash at 1 ha per 1,000), ceilings of 10 and 15 per cent, affordable A/B ratio, exemptions, greater-of, land equivalent and an optional cash value from a user land value. The lesser of the by-law and the Act governs.
- `quickYield({ parcelAreaM2, takeouts, mix, method, ... })`: no layout. Each assumption is a (min, likely, max) range; low takes the least productive value of each, so low <= likely <= high by construction. Methods: density, fsi, lots. Always labelled an estimate.
- `compareScenarios([yieldA, yieldB, ...])`: rows with values, deltas and percent deltas against the first.
- Export: `yieldReport` (plain object, sources spelled out), `yieldCsv`, `landBudgetCsv`, `comparisonCsv`.
- `quickZoningRuleset(form)` and `quickZoningFromRuleset(rules)`: the dozen standards a yield test needs, as a form, converted to a valid ruleset with "User input" citations that the lot, massing and yield modules read unchanged.

### 18.3 The UI
Built. The Yield card opens from the YIELD cell in the results strip, the Check step or the palette (`src/app/panels/YieldPanels.tsx`, `src/app/yieldRun.ts`). Layout tab: land budget table (gross, takeouts, net), metrics grouped by topic with a source tag (`describeSource`) and a "why this number" card for each, parkland (land and cash-in-lieu), people and jobs per hectare against the chosen density target, parking and amenity, limits broken, CSV downloads. Quick yield tab: parcel area or the drawn site, a takeout range, a mix and one method (density, FSI or lot sizes) as min, likely and max, giving a low, likely and high column labelled an estimate. Scenarios tab: the existing scenario panel; saved scenarios compare yield measures too. Rules step, "Quick zoning": the `QUICK_ZONING_STANDARDS` fields, filled from the by-law in force where it has a plain value; the fields you fill replace the by-law's rules (cited "User input") and the result becomes a custom zoning preset that is the active by-law, editable later in the ruleset editor. Rulesets are in `rulesets/index.json` under the supporting kinds (parkland, persons per unit, density targets, grading, stormwater, water balance, excess soil); the yield and grading modules read them, a project does not pick them yet.

### 18.4 Not covered
Development charge rates and indexing, parking rates for Toronto, persons per unit outside Toronto, school and open-space needs by population, and credits for earlier parkland conveyances (s.42(7)).

---

## 19. Grading, drainage and water balance

Preliminary lot grading, drainage checks and stormwater estimates on an existing-ground surface. Code is `src/terrain/` (stage 0), `src/grading/` (stages 1 and 2) and `src/stormwater/` (stages 2 and 5). Pure functions with no UI imports, so they run in a Web Worker. Research and sources: `research/grading-algorithms.md`, `research/grading-drainage-water-balance.md`, `research/topographic-surveys.md`. **A P.Eng. must design and seal the final grading plan; an Ontario Land Surveyor prepares the topographic survey.** Plot shows an empty seal box and never certifies a survey.

### 19.1 Principles
- All geometry is in metres in a projected CRS; elevations in metres; nothing is rounded except at display (percent grades to one decimal place, per the Toronto rule `grading.display.percentDecimals`).
- Standards live in rulesets with citations: `toronto-design-criteria-sewers-watermains/grading.json` and `stormwater.json`, `toronto-green-standard/water-balance.json`, `ontario-406-19/excess-soil.json`. Code holds modelling tolerances and defaults only (grid cell, station spacing, node spacing). A missing rule is reported in `notChecked`; the pipeline never substitutes a number. Uncertain values are in `rulesets/OPEN_QUESTIONS.md` (G1 to G19).
- Every violation carries ruleId, citation, required, provided, delta and geometryRef, plus `severity` ('violation', or 'advisory' for a flag to the designer such as a driveway over the recommended 4 percent). Provided values are read from the proposed TIN, so user pins and edits are what is tested.
- Datum, units and survey quality are warnings with a severity (info, warn, blocking). Plot never converts a vertical datum with a fixed number; the caller gives an offset.

### 19.2 Data model
- `Survey` (stage 0 import): `points` (x, y, z, code, source of the height, confidence), `breaklines`, `contours`, `structures` (rim and invert kept apart from terrain), `metadata` (datum, benchmark text, units, horizontal candidates, seal, surveyor, date, provenance, `planningOnly`, layer roles) and `warnings`.
- `Tin`: typed arrays (x, y, z, triangles, hull) plus accepted constraints and warnings. `Grid`: cell-centred, row-major, NaN for no data. Both transfer cleanly between threads.
- Layout input (`GradingLayout`): lots (polygon, optional envelope, kind), right-of-way polygons, road centrelines. The lot and road generators' outputs satisfy it.
- `Pin`: `ffe` (lot first-floor level), `spot` (any elevation on a node, such as a swale invert) and `roadStation`. A pinned value is never moved.
- Design nodes (internal): street-line, swale invert, ridge, rear corner, rear mid, bank, pad. Shared lot lines have one node per place; where two lots disagree the node takes the more demanding value (lower ridge and rear corner, higher rear mid), so minimum swale slopes hold for both.

### 19.3 Pipeline: `gradeSite(input)`
1. **Existing ground (stage 0).** `readDxfSurvey`, `readPnezdCsv` or `readGeoTiffDem`, then `surveyToTin` (spot heights and breaklines; contours only when there are no spot heights, or on request) and `tinToGrid`. Grid analysis: `slopeAspect`, `tinContours`, `analyseDrainage` (Priority-Flood with epsilon after Barnes, Lehman and Mulla 2014, written from the paper; D8 steepest descent; flow accumulation; depressions with area, depth, volume and spill level; catchments; `flowPath`).
2. **Road profiles (stage 1).** Existing ground at stations, smoothed, held to `road.grade.max` and `road.grade.min` where a ruleset has them. Without them the profile only follows smoothed ground and the checks are "not checked". Streets that cross share a station and one level there (the mean of the two, eased out over three station intervals). Each street is then moved up or down as a whole (grades unchanged) by an iterative trial: a full lot design and surface per trial, cut and fill tallied in the ground nearest each street, each street shifted by its mean excess fill depth until net earthwork is within 3 percent of cut plus fill (at most 8 trials, shift limited to 1.5 m, pinned streets fixed). `GradeSiteResult.balance` reports the before and after volumes and the shifts. These are modelling controls (`GradingParams`), not standards.
3. **Lot grading (stage 1).** Lot drainage type (F, FS, BS, WO; R accepted as an override, graded as FS) from the fall of the existing ground and ruleset slopes. A lot free to drain front-and-side or back-and-side takes the design that stands closer to the existing ground (compared after removing one common offset, and averaged with the lots that share a side lot line); back-and-side puts the ridge at the front wall and drains the rear yard to a rear catch basin. First-floor and pad level from the street line, the driveway rule, the side swale reaching the street at its minimum slope with its full depth, and the basement rule (road centreline less 1.7 m when the HGL is unknown, HGL plus freeboard when it is). Pad and swales follow existing ground where the rules allow, which limits earthwork. Output: lot corners, house corners, swale high points, swale inverts with banks, rear catch basin locations.
4. **Proposed TIN.** Constrained triangulation of the designed lines, the road profile and existing ground outside the graded area (survey points, or a coarse sample).
5. **Grid analysis (stage 2).** Proposed surface sampled to a grid, swale inverts and road centrelines burned in, inlets (rear catch basins at rear swale low points, road sags, user inlets) treated as drains. Depressions not at an inlet are ponding.
6. **Checks (stage 2).** Lot and rear yard slopes, vertical transitions, swale slope, depth, side slope, alignment change, rear swale length and catchment, driveway slope and reverse grade, grade away from the house, basement floor, retaining walls implied by level changes (at the site boundary the change of level is first taken up by a slope no steeper than the swale side slope rule, 3:1, across the room between the boundary and the house; a wall is flagged only for the height left over), ponding, road grades.
7. **Earthwork.** Grid-method cut and fill between the existing and proposed grids over lots and right-of-way, with a balance (import or export) and an O. Reg. 406/19 note.
8. **Stormwater (stage 2) and water balance (stage 5 slice).** Catchments to inlets with area-weighted runoff coefficients (Table 21), Rational flow with the Toronto IDF (Table 20), modified Rational storage for the 100-year post flow held to the 2-year pre flow, and the first 5 mm retention estimate.

### 19.4 Check or estimate
| Output | Kind |
|---|---|
| Violations and advisories against ruleset values | Check (preliminary: the rules are transcribed, not yet verified) |
| Swale, driveway, lot and rear yard slopes, depths, transitions | Check on the proposed TIN |
| Ponding, depressions, catchment areas | Check on a grid; accuracy limited by the cell size |
| Retaining walls | Flag of where a wall is implied; not a design |
| Lot drainage type, pad and first-floor levels, road profile | Rule-based proposal that the designer edits and pins |
| Cut and fill, import and export | Estimate |
| Inlet flows, storage volume, release rate | Estimate (Rational Method; minimum inlet time unless the user gives a time of concentration) |
| Water balance, 5 mm retention | Estimate, labelled so; LID and pervious credits use only depths the user supplies |
| Basement floor, HGL freeboard | Check if the user gives the basement height; otherwise reported only |

### 19.5 The UI
Built, except where noted. **Site step:** Import topo (DXF, CSV PNEZD, GeoTIFF), a layer role table (spot heights, contours, breaklines, ignore) with automatic guesses, datum, vertical offset, file units and horizontal shift fields, findings listed worst first (blocking ones stop grading), and a disabled "Use open elevation data" item (import a DEM file instead). The ground is stored in the project (`doc.ground`, migrated) as the file read it; roles, units, offset and shift are applied when the surface is built. **Terrain view** (off by default; `T`): hillshade or slope bands (a lightness ramp tested for colour-vision safety), contours with labels, flow paths and ponding spots. **Grading view** (registered in `views.ts`, offered once there is ground): lot drainage type arrows, first-floor levels, swales with their fall, spot elevations, and a cut and fill or catchment shading; click a lot or a spot to pin its level (scrubbable, saved in `doc.grading.pins`). **Check step:** violations and advisories grouped by rule with citations, rules with no standard loaded listed quietly, stormwater (peak flows, storage, release), earthwork (cut, fill, net, import, export, excess soil note) and water balance, each number with a Why card. `gradeSite` runs in `gen.worker.ts` (`terrain` and `grading` requests, `src/app/gradeRun.ts`), debounced, with a quiet status line. Every grading screen carries "Preliminary. A licensed engineer designs and seals the final grading plan." The GeoPackage, Shapefile and GeoJSON exports add `contours` and `swales` line layers; spot elevations are not exported (the writers have no point layers yet). A grading sheet for Draft and LID entries for the water balance are not built.

### 19.6 Not covered
Whole-site optimization (stage 3 and 4 of the research plan: HiGHS), SWMM export, quality storage (MOE Table 3.2), annual water balance, overland flow depth and velocity, sewer design, sag overflow level, daylighting and cross-section corridors, TIN-native flow, road profile K values, and curved or irregular swale alignments beyond straight lot lines.
