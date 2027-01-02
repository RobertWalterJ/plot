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

#### Rules by municipality (stage 1, December 2026)

Lots, loading and waste collection for Toronto, Hamilton, Grand Valley, Clarington, Richmond Hill, Vaughan and Kitchener, and loading and waste storage for Ottawa. The plan and its later stages are in `docs/proposals/town-rule-sets.md`; gaps are in `rulesets/OPEN_QUESTIONS.md` Y54.

- **Choosing a by-law brings the rest.** The zoning by-law sets the lot rules. Each home type moves to the by-law's first zone that allows it, and the person can pick another. The municipal standards for blocks (planting, waste, loading, site services) follow the by-law, unless the person had chosen another municipality.
- **Status decides what a value can do.** *Checked* or *transcribed*: a rule, and a design can fail it. *Not confirmed* (`open-question`, on a rule or on one of its cases): it guides the layout, with a warning beside the by-law, and no lot fails on it (`Violation.unconfirmed`). For waste collection a value not confirmed is not applied at all: Plot's default stands and the municipality's figure is listed beside it. *Not found*: left blank and named, never zero.
- **Lots on a rear lane or beside a walkway** take their own sizes where the by-law sets them: Vaughan asks for a rear yard of 13 or 15 m on a lane, and a side yard of 3.5 m beside a walkway in most of its zones.
- **Appeals and exceptions.** A by-law with sites under appeal says so beside its name.
- **Lot width is measured by each by-law's own rule** (`lotFrontageBy`): square to the lot centreline, or parallel to the chord of the front lot line, at the distance the by-law gives.
- **Townhouse end and corner lots** are cut to their own widths where the by-law asks for more than the lots inside the row. An end lot, and each half of a semi-detached pair, is also wide enough for the narrowest house plan beside its side yard.
- **By-law minimums win over Plot's own limits.** A lot at the by-law's least width no longer fails Plot's building-width check: a detached lot is asked for no more than its two side yards leave. Before, such lots were widened a metre at a time to pass.
- **Sources are on screen.** "Lot standards in use" in the by-law panel lists each value for the home types of the plan with its document, page, link and status.
- **Shown, not checked:** the garage setback, building height and landscaped area of these by-laws. The concept houses keep their garage door 6 m from the lot line.
- **Borrowed, and said so:** parking spaces and apartment rules come from Toronto By-law 569-2013 until each municipality's own are loaded.

### 3.4 Compliance modes

Every zone runs in one of three modes:

| Mode | Behaviour |
|---|---|
| **As-of-right** | Generators never violate the bound ruleset |
| **Flex within zoning** | User sliders move values between ruleset minimum and maximum (e.g. lot frontage 9.0 to 15.0 m) |
| **Relief / variance** | User may set values beyond the ruleset; every violation is logged with the rule, required value, proposed value and delta |

Relief mode outputs a **relief schedule**: a table of every deviation, grouped as **within your limits** or **beyond your limits** by thresholds the user sets (a percentage of the required value, an absolute amount, or both, per rule if wanted). Plot never labels a deviation "minor": whether a variance is minor is a planning judgement under the Planning Act tests, not a number. It reports how far each deviation goes and, with section 23.3, what it gains. This is the output that makes the tool useful for planning rationale work.

---

## 4. Input and site setup

### 4.1 Imports (priority order)

1. **DXF** (survey line work, layers selectable). Must-have.
2. **GeoJSON / Shapefile** (parcel fabric, e.g. Toronto open data property boundaries).
3. **Vector PDF import, and PDF or image underlay.** A vector PDF is read as line work, weights, text and layer names (section 4.6); a scan stays an underlay with two-point scale and optional georeferencing, for tracing. Build step 2 (section 14, Phase 8).
4. **Coordinate list / bearings and distances** entry (metes and bounds).
5. **DWG**: later phase; convert via ODA File Converter or LibreDWG server-side.

### 4.2 Site features to capture

- Property boundary, easements, ROW widenings, top of bank / natural heritage limits (as no-build constraints), existing buildings to retain, access points (permitted driveway locations), adjacent streets with classification, transit stations/stops (for TOD scoring), utilities corridors.
- Constraint layers are polygons or lines with a buffer rule (e.g. 10 m from top of bank).

**How far site context reaches the generators (reviewed 2026-12-22).** The model is one project, not a separate GIS: what is imported or read becomes a suggestion, the person confirms it, and only confirmed facts reach a generator.

| Context | Read or entered | Reaches the generators |
|---|---|---|
| Outside street class at each access point | Entered by the person | Yes: main streets and the traffic estimate |
| Outside street alignment | Imported as a reference layer | Only as access suggestions; the class is not read |
| Easements, rights-of-way, limits (survey review) | Read, then confirmed | Lots: yes. Streets: only the cluster style keeps off them; hierarchy and grid do not |
| Parks reserved by the person | Drawn | Yes, all styles |
| Terrain | Imported | Grading only, after layout (Phase 16 feeds it forward) |
| Buildings to retain, trees, watercourses | Survey review, partly | As exclusions, where the person confirms them |
| Neighbouring uses, parcels, planned roads, parks and trails outside the site | Imported as an unlabelled reference layer | No |
| Aerial imagery | Basemap underlay | No (Phase 18 traces it, with confirmation) |

Closed (December 2026): streets keep off confirmed no-build regions in every style (6.3). To close, inside the phases already planned: an imported feature outside the site can be given a kind (street with a class, planned street, park, trail, school, homes, employment) on the same list that confirms survey features; those feed access suggestions, block placement and walkway targets (Phase 17). Nothing unconfirmed reaches a generator, and no new step or screen is added.

### 4.3 Drawing tools

- Node-based polygon pen (Illustrator-style): click to place nodes, drag nodes, insert node on edge, delete node, close shape.
- Bezier or arc segments for curved boundaries and road centrelines.
- Snapping: to nodes, edges, midpoints, perpendicular, parallel, angle increments, grid.
- Numeric entry for any edge (length and bearing).
- Split tool (cut a polygon with a line), offset tool, boolean union/subtract.
- Lock, pin and hide per node.

### 4.4 Access points

An **access point** is an input, stored on the site boundary or on a frontage edge, that tells the generators where traffic and servicing may enter.

- **Fields:** location on the boundary (a distance along the edge, or a point snapped to it), the external road it meets (street id and road class), the movement type (full, right-in right-out, emergency only, pedestrian only, servicing only) and an optional spacing (the least distance to the next access, from a ruleset or the user, never a literal in code).
- **Suggested, then confirmed.** Plot proposes access points where the boundary abuts an existing street (from the context streets and their classes), one per abutting street to start with. The user confirms, moves, adds or removes them; a suggestion never reaches a generator until it is confirmed. A single suggested point stays a suggestion until the user accepts it.
- **Single-access flag.** If the site has only one confirmed access point, the result carries a "single access" flag, shown once on the Check step and in the exports, because a single point of access is a layout constraint some municipalities and fire access rules treat specially. No threshold or rule is applied until a ruleset supplies one (`rulesets/OPEN_QUESTIONS.md`, D11).
- **The network stays inside the site except where the user opens it.** A generated street meets the site boundary only at a confirmed access point. Everywhere else the network is internal: streets loop back to other streets or end in a court with a turning circle inside the site, and no street runs to the boundary, stops at it, or is carried across a landscape edge to it. This holds for every layout style (hierarchy, grid, cluster, courts and crescents) and for repairs. With no confirmed access point the proposer does not invent one: it asks the user to set at least one and proposes nothing until they do.
- **Ingress and egress.** Every confirmed access point is routed to, not only the two full-movement points farthest apart. A full-movement point takes a through street or connector. A right-in right-out point takes a street that joins the internal network without crossing the median line of the external road. Whether it may be the only access depends on scale: in site plan mode a single right-in right-out access is allowed, with no flag beyond the single-access note; in subdivision mode, where the only access, or the only full-movement access, is right-in right-out, the network is still proposed and the advisory check `design.access.riroOnly` is raised on the Check step and in the exports. A unit threshold for it comes from a ruleset only (`access.riroOnly.units.max`, none shipped); with none it is an advisory note (`rulesets/OPEN_QUESTIONS.md`, D14). A future connection alone is never enough: with no point that carries traffic today the proposer draws nothing and asks for one. Spacing between access points, and between an access point and the first internal junction (the throat), comes from the point's `minSpacing` or a ruleset; where neither gives a value no check is applied and the open question stands (`rulesets/OPEN_QUESTIONS.md`, D11).
- **Future connections.** A connection to neighbouring land (a road stub for a later phase or an adjoining owner) is an access point of movement type *future connection*, set by the user like any other. The street ends at the boundary there with a temporary turning area, and the plan labels it. Plot never adds one on its own.
- **Status (December 2026):** built in Phase 7c for the street proposer (every layout style and the court repair): streets meet the boundary only at confirmed points, every full and right-in right-out point is connected, a right-in right-out only site gets a network (flagged in subdivision mode), `minSpacing` is checked at the throat and between points where set, and future connections end in a temporary turning area labelled on the plan. With no confirmed point Propose streets draws nothing and asks for one. A *pedestrian only* point takes no street: a walkway joins it to the nearest street or park (section 9). Not built: the emergency and servicing movement types, the 0.3 m reserve block at a future connection, and access points feeding the drawn-street road generator and sight triangles.
- **The outside road's class** is local, collector or arterial, set per access point (new points start as local; older saved names are read as the nearest of the three). The main street joins the two highest classes the site can use, so the busier roads feed it and not the side streets.
- **Traffic estimate (built December 2026, `src/principles/traffic.ts`).** From the homes on each street, Plot estimates the vehicles a day on it. Two cases are run, every home using its nearest access point and every home using the nearest one on the highest class of outside road, both by the shortest route, and each stretch keeps the larger: the greater of two cases, not the most a street could carry. Homes with no way out are counted and reported. Traffic passing through from outside, the turning limits of a right-in right-out point and peak hours are not counted: it is a screen, not a traffic study. A street over the ruleset's volume (`road.traffic.volume.local.max`, Toronto 2,500 a day) gets an advisory. The trips each home makes are a design default (OPEN_QUESTIONS Y24).
- **Feeds** the road network (section 6.1 connection points), the site plan entrance placement (section 20.5 step 3) and the sight triangle checks. Build step 1.

### 4.5 Lot line roles

Every lot line of a lot or block carries a **role**: front, exterior side (flankage), interior side, rear, or second front (a lot with frontage on two streets, as on a dual-frontage or through lot).

- **Auto-assigned** from the geometry and the by-law's definitions of front, rear, side and flankage lot lines, which are ruleset items with citations (Toronto 569-2013 Chapter 800 definitions where the ruleset has them). Where a ruleset gives no definition, Plot applies the plain geometric reading (the street frontage is front, the opposite line is rear, a second street frontage is exterior side) and says so, as a user-visible assumption.
- **User override.** Any line can be reassigned from the inspector; an override is pinned like any other hand edit.
- **Everything downstream recalculates** from the roles: yards and setbacks, building envelopes, coverage, frontage and depth measurement, sight triangles, driveway placement, garage and entrance sides, drainage direction and the labels on the draft plan.
- Build step 1, with the access points above and the constraint treatments of section 21.12. Open question D12 covers the by-law definitions.

### 4.6 Vector PDF import

A vector PDF (a draft plan, a topographic survey, a reference plan, an engineering sheet) is flattened to what the page draws, so a planner can reuse a consultant's drawing as input instead of tracing it. Research: `research/plan-conventions.md` section 7 and `research/engineering-drawing-conventions.md` section 6. Build step 2.

- **What is read:** polylines and arcs with their stroke weight, colour and dash state; filled shapes; text runs with position, rotation and size; PDF layer names (optional content) where the file keeps them (about 60 percent of sampled plans did); page size and rotation. Dashes that arrive as many short strokes are grouped back into one line by an assisted tool, never silently.
- **Layer map.** A table lists each PDF layer (or, with no layers, each weight, colour and dash class) with a guessed Plot role (boundary, lot lines, right-of-way, existing context, contours, spot heights, easements, text, ignore). The user changes the guess. Name matching is a hint, not a rule: a built-in map from common planner and survey layer names to Plot's layer keys seeds the guesses and is extended from real examples in the maintainer's practice.
- **No coordinate system.** A PDF carries no CRS and its viewports carry no scale. The user places it: two known points (a corner with coordinates, or a street on the base map) and a rotation, or the printed ratio and bar scale on a known paper size. Plot shows the residual and never claims a georeference it did not check. A north arrow is read for orientation.
- **Reading the content.** Closed polylines of the heaviest non-boundary weight become lot and block candidates, matched to the text inside them by point in polygon; the heaviest closed dash-dot line is the site boundary candidate; schedule rows, datum and benchmark notes, and title block fields come from text search; topographic spot heights come from value text near a small symbol. Every result carries a confidence and a "confirm" state; nothing is imported silently.
- **Not read:** text drawn as outlines (no text layer; the user enters it or uses an image mode), percent labels drawn as outlines, hatches as fills, pipe grades and inverts. A page with no text and no vectors is a scan.
- **Scans** (registered plans and reference plans are often 150 to 200 ppi images with no text) are underlays only: two-point scale, optional georeference, no geometry, no OCR in this version. Lot dimensions are keyed in by the user.
- **Privacy.** A real plan is read in the browser, is not uploaded, and is not stored in a project that will be shared unless the user chooses to embed it. Repository fixtures are synthetic redraws.

### 4.7 Topographic datum, benchmark and CRS presets

- **Datum and benchmark note.** On a topographic import (DXF, and PDF text), Plot reads the vertical datum text (CGVD28 with its adjustment year, or CGVD2013), the benchmark note (temporary benchmark, site benchmark, numbered municipal benchmark with its elevation), the contour interval note ("interval 1 m, 0.5 m interpolated") and the horizontal datum and zone, and stores them on the survey metadata. Every sampled topographic survey that names a vertical datum names CGVD28; none named CGVD2013. Plot warns when the project uses another datum and never converts between them with a fixed number (section 19.1; `rulesets/OPEN_QUESTIONS.md` S1).
- **Where an imported ground file goes (built 2026-12-26, `src/app/ground.ts`).** Where the site has a map position, a survey or DEM is placed by its own coordinates, turned with the project where its north is turned. A DEM in another projected system is converted, and only the site and 100 m round it are kept, so the cells stay as fine as the file size allows. A survey does not say its system, so it is read in the project's, and used only if it then falls on the site. Otherwise the file is centred on the site, as before, with a warning that levels may be read in the wrong place.
- **CRS presets.** MTM zone 9 NAD83 (original), MTM zone 10, and UTM zone 17 NAD83 (CSRS) join the CRS picker next to the existing options. A survey keeps its own CRS on import. The datum label is kept whole ("NAD83 (original)" is not "NAD83 (CSRS) (2010.0)"), and a survey on astronomic bearings is flagged as not on a grid (2 of 13 in the second sample). Elevation notes in the second sample named CGVD28 or a municipal benchmark and never CGVD2013 (0 of 11), so the CGVD28 adjustment and a free-text municipal benchmark with its published elevation are part of the preset. Most survey-company topographic plans carry spot heights and no contours (4 of 5 with elevations), so a TIN from spot heights is the default surface.
- **Ground to grid.** Surveys state ground distances and a combined scale factor to convert to grid. The importer reads the factor from the notes and the user can enter one; Plot applies it only when asked, labels distances "ground" or "grid" on the sheet, and prints the factor note on registered and reference plan sheets (section 11.1). The factor is a survey fact, not a constant in code.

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
- **Street hierarchy.** The generated network follows a hierarchy of **through streets first, then crescents, then courts**. Through streets (collector and local streets that connect to the external road at two access points, section 4.4) are laid first. Crescents (a local street leaving and rejoining a through street, or two court legs joined) serve land between through streets. Courts (a short stem ending in a turning circle) fill what is left. Each tier is placed only where the next tier up leaves land that is not served within a lot depth of a street (the existing `servedShare` measure in 6.3). The order and the share each tier may take are settings; the pattern count in the sample (grid or modified grid 5, loop or crescent with a spine 3, courts and cul-de-sacs 4, private lane loop 1 of 14 plans) is context, not a target. **Status (December 2026):** built in Phase 7a (section 14) as the *hierarchy* layout style, the default, in `src/principles/hierarchy.ts`; *grid* and *cluster* are the other two styles. The style is one segmented control in the Layout step, beside Propose streets (section 6.3).
- **Grid and cluster settings.** Two search-setting groups. *Grid:* block depth (observed 55 to 75 m between street centrelines, median 70), block length (observed 55 to 250 m, median 120), the largest block length before a mid-block connection (the maximum block length input already above), and orientation (a preference for alignment within 15 degrees of east-west for solar orientation, an observation from one guideline). *Cluster:* the share of land held as common open space, the central green size per unit, and the mews width (section 22.5). All are design defaults; the maximum block length and any orientation rule are ruleset items when a municipality sets them.
- **Observed ROW and turning circle defaults** (seed values for `rulesets/example/road-classes.json` and `patterns/presets.json`, labelled "observation, not a standard"): lane 7.5 m (6 m seen); local 17 to 20 m (median 18; 19 to 20 with townhouses and parking); minor collector or avenue 19 to 22 m; collector 22 to 24 m; strip widening of an existing street 2 to 6 m. Court bulb street-line radius 15.25 to 21.8 m (5 plans), tail street ROW 18 to 20 m, 6 to 10 lots on a bulb. Curb returns 5 to 9 m. Road area share of gross: 8.8 to 31 percent (median 18), by pattern 23.7 percent (cul-de-sacs) to 36.0 percent (square grid) in one published comparison; these are shown as outputs to compare, not targets.
- **Sight triangles by road class pair.** The corner treatment (sight triangle leg length, or daylight triangle block) is a table by **road class pair** (local to local, local to collector, collector to collector, and with an arterial) from the ruleset, with the curb return radius range alongside. The sampled sheets list 3.5, 7.5, 9 and 15 m for different pairs, in differing municipal wording; no value is shipped (open question D2). The triangle is drawn on the sheet as a chamfer and, where the municipality requires conveyance, generated as a numbered block (section 11.5).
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
- Where a stem meets its turning circle, the street line widens on an arc touching both, of the ruleset's radius (`road.culdesac.transition.radius.streetline`, Toronto 5.0 m, drawing DIPS-5), or the curb return radius where it gives none. A future connection's circle takes the temporary radii where the ruleset has them. A circle is checked against land cut out of the site as well as its edge.
- Where streets meet, the right-of-way edge is rounded by the curb return radius (design choice held to `road.curbReturn.radius.min` and `.max` where a ruleset has them). A street that ends on another stops at that street's centreline. Two streets that meet end to end, with none passing through, join with no gap, and the outside of the corner is filled in. Each four-way intersection (four or more street legs meeting) carries the advisory check `design.junction.trafficControl`, "Four-way intersection: traffic control to be reviewed (all-way stop or signal warrant)", with no warrant threshold (OPEN_QUESTIONS Y4, Y17).
- Minimum centreline radius, tangent between reverse curves, intersection angle and spacing, and maximum cul-de-sac length are checked only where a ruleset supplies them; otherwise the result lists them as "not checked: no standard loaded".
- Curvilinear, crescent and court patterns are in `src/principles/curvilinear.ts`; their lot depth, spacing, sway and tightest curve are design defaults in `patterns/presets.json`, not standards.
- The curvilinear proposer (`proposeCurvilinear`) works to serve the land, not to fill a template: (1) it places the collector's bends (within twice the sway of the long axis) so the land each side is either one lot deep or deep enough for a court, avoiding depths in between; (2) on each side it runs side streets straight and parallel, square to the long axis, a court spacing apart (two lot depths plus the local right-of-way), so the land between two of them is exactly two lot depths and their lots share one rear line; where the collector swings, a side street meets it a little off square (at most `maxTurn`, a search setting, since no intersection angle standard is loaded) rather than bending back into line, and the skew is scored like a turn; (3) each runs on until the lots round its turning circle back onto the site edge, and neighbouring legs may be joined into a crescent where that serves more, which also fits where a turning circle would not; (4) the position along the collector, court or crescent, and collector alignment are chosen by a score: land more than a lot depth (plus 10%) from any street, plus half a lot depth of land per metre of street, plus a cost for side streets that turn and for junctions across the collector that neither line up (within `LINED_UP`, 0.5 m, a drawing tolerance) nor sit `junctionSpacing` apart, the two sides being chosen together; (5) leftover land then gets streets one at a time (a court aimed at it, a court off a court, or two courts joined into a crescent) while each serves at least half a lot depth of land per metre. All of these are search settings, not standards. `servedShare` reports the share of block land within a lot depth of a street.
- **Layout styles** (`proposeStreetLayout`, Phase 7a). The setting `principles.layout.style` picks one of three; all their numbers are design defaults in `patterns/presets.json` (`layout`), logged in rulesets/OPEN_QUESTIONS.md. Lot depth comes from the lot typology (`designLotDepth`: the deepest active target depth, else the `lotDepth` default, capped at the maximum depth), not the preset.
  - *Lots wait for their streets* (December 2026): an edit that changes the streets and the lot settings together lays no lots until the new streets arrive, so lots of one layout are never drawn under another's streets.
  - *Main streets from the access points* (December 2026, `src/principles/mainStreets.ts`), the first step of the hierarchy style. Two access points are joined by a street that leaves each square to the boundary, straight or with one or two bends; a single access point gets a short stem and a loop, with cross streets inside it that leave two rows of lots between them. Every further point is joined by a through street that meets the network square, never through a court. Junctions are at 70 degrees or more, line up or stand `junctionSpacing` apart, and T junctions are preferred: a four-way crossing is charged for, and used where it serves enough more land. Several sets are laid out in full and the best is kept, by frontage facing land of a depth lots fit, land left unserved, street length, crossings and long dead ends. On a site over 25 ha half as many sets are tried. *Four-way crossings* are allowed only where T junctions leave land no street reaches, or where main streets cross (OPEN_QUESTIONS Y26). Where part of a large site lies farther from every main street than side streets reach, a through street into that land is tried (`intoDeepLand`). Since 2026-12-27 it has to earn its place: the site is laid out with it and without it, and it stays only where no more blocks are left without room and the network scores better. On the large test site it had left more land unused, and the layout without it is kept there.
  - *Hierarchy* (default). Reserved parks (section 22.6; `Doc.openSpace` with source `user`) are cut out of the site first. The through street (the collector) joins the access points; further access points get a through connector. A local street runs along each reserved park edge, offset half its right-of-way, so the park edge is frontage. Crescents then go in tiers: each leaves a street and runs on a band parallel to it, two lot depths (squeezed down to the maximum depth) plus the right-of-way out, or following the site edge one lot depth in, so both sides of it hold whole rows; a second tier runs off a crescent's band. Courts fill what is left (the repair step above). Junctions on opposite sides of a street line up or sit `junctionSpacing` apart. Where nothing is reserved the courts-and-crescents layout above also competes, and the one with more frontage facing land of a depth lots fit (one row to the site edge, two rows back to back, `goodFrontage`), less the frontage lost on land no street reaches (its area over a lot depth) and its street length, is kept; on an L-shaped site the courts win.
  - *Corners the streets reach* (December 2026). A crescent's leg may stand farther out than its far side, with the corner between them cut off along a slanted site edge, wherever a row of lots still fits outside it. A side street that lines up with one across the main street stays there, and the width left on each side of it is shared out evenly among the rest, so the last court does not stop short of the edge. Where crossings are allowed, the two sides of the main street are laid out in both orders and the better network is kept, since the second side has to line up with the first.
  - *Loop corners one lot deep from the edge* (December 2026, `principles/corners.ts`). A leg square to its street beside a slanted site edge leaves land too deep for one row of lots and too shallow for two: long wedges, or land with no lot. Once the best network is chosen, each end of a loop may move along its street and run its leg to a corner one lot deep from the edge. Two loops that meet the street across from each other move together. A move is kept only where the whole network is worth more with it, it brings site edge back within a deep lot of a street and pushes none out, the leg stays within 10 degrees of square, and junctions stay lined up or their spacing apart. Where some land lies a whole lot depth past that reach the rule stands aside: that land wants another street.
  - *No-build land* (December 2026). In every style, no street enters a respected limit-line area (top of bank, floodplain, dripline) or open space the person drew; lots back onto it. A main street bends round an area inside the site, a row of lots away. Where the area splits the site, each part takes its streets from the access points on its own edge, and a part with none is named in the notes: a street across no-build land is the person's decision, so Plot never draws one. Easements, widenings and kept through-ways may be crossed (21.13).
  - *Grid.* A perimeter street runs one lot depth plus half a right-of-way in from the boundary (and half a right-of-way out from each reserved park), as a loop of two pieces that meet end to end in the middle of a straight edge, with its corners rounded, so the outer row of lots backs onto the boundary and no back land is left beyond it. Inside it, long streets run about `2 x lot depth + right-of-way` apart and cross streets about `blockLength` apart (rounded to a whole number of lots of the mix's mean target frontage, plus the cross street), each spacing stretched or squeezed (within `SEARCH.squeeze`, and never past twice the maximum lot depth plus a street across) to a whole number of blocks between the perimeter's sides. A grid street that would meet the perimeter more than `SEARCH.maxTurn` off square turns to meet it square, where there is room. Orientation: `site` (parallel to the property lines along the site's long axis where they agree; otherwise the line between the full-movement ways in, else the long axis), `east-west` (turned to within `tolerance` degrees of east-west) or a bearing in degrees. The long street nearest the first entry point takes the collector class. Blocks over the maximum block length get mid-block walkways (section 9). Each access point is joined to the perimeter by `bindToAccess`; no other street reaches the boundary.
  - *The grid worked out from the lot* (December 2026, `proposeGridStyle`). Plot lays the grid several ways and keeps the one with the most street frontage on land of an even lot depth, less the cost of street and of land no street serves. (1) One lot depth for the whole site: a depth near the target is found that divides the site into whole blocks from edge to edge, so the rows round the edge and the rows inside are equally deep. (2) Where a long side of the site bends, the long streets may run parallel to that side. Neighbouring curves share a centre, so blocks keep their depth round the bend, and cross streets stand square to them. Where cross streets draw together, every other one stops at a long street; where they spread, another is added. (3) A right-angle turn in the street round the edge is a street bend: its outside street line takes the municipality's radius (`street.bend.radius.outside`: Vaughan R-108, Richmond Hill C-20), else the design default (OPEN_QUESTIONS Y68). It is held to that standard and not to the least curve radius. A bearing typed by the person keeps the streets straight. Rear lanes keep the first layout.
  - *Street ends put right* (2026-12-27, `metSquare`). A grid street that meets the street round the edge badly (6.4) has its end moved along that street and bent to meet it square. Only the last stretch of the street changes: a straight street stays two straights and a curve of the least radius, and one that already curves is kept as drawn up to the bend, so the rows beside it keep their depth. Of the places the end may go, the nearest is taken, less the lots a move would cost where it leaves less than two rows between street ends; it lines up with a street coming in from the other side or stays more than a street's width from any other end. Where one curve cannot do it, the street is aimed from farther back, and an S of two curves is the last resort. A move is kept only where fewer bad meetings are left, so the work ends by itself and the result is never worse than where it began. The earlier way, which aimed the whole street at the new place, is still run beside it (on a large site, on the best two layouts only). Its layout stays unless the other scores clearly better, by more than a twentieth of the street length in lot frontage, so sites that were laid out well before keep their layout and a large site takes the better one. The ends are put right at the widths the streets have when they are placed: a street that traffic later makes wider can still crowd the next one, which is the same order problem as 6.16 notes for kept land and is not yet solved here. Curved streets changed this way are stored point by point. Their radii are read back from the points for the minimum radius check (6.19), but the curve table of the registered plan does not yet list them.
  - *Street-line corners* (December 2026). Where a municipality gives neither a sight triangle nor a corner radius, the street line at a corner takes the design radius (Y68). Projects saved before this keep square corners until regular rows are switched on.
  - *Cluster: a conservation subdivision* (`src/principles/conservation.ts`). Compact development nodes are placed where the access points bring traffic in, and the rest of the site is kept as numbered **conservation blocks** (use `conservation`). A through street runs straight between the entry points (from the only one, it ends in a turning circle just past its node). Each node grows from its access point along it, a station at a time, from `junctionSpacing` (or the point's `minSpacing`) in: a comb of courts square to the street, one each side at a station, two lot depths plus a local right-of-way apart, so the lots of neighbouring courts meet back to back and the node reads as one block, with lots along the through street between them. Each court is as long as fits (up to twice `courtLength`) with its turning circle inside the site. Nodes grow, the smaller first, taking both courts, one or none at each station, whichever leaves the node land nearest `1 - openSpaceShare` of the land less natural features. Nodes keep `featureSetback` lot depths off natural features (reserved open space and the survey's respected regions), which stay whole and are not part of any block. Every node edge away from a street is the back of a lot depth, so lots back onto the conservation land; open space narrower than half a lot depth goes to the node, so no thin band of green is left behind lots. Every conservation block is reachable from a street or a walkway (section 22.1): where one has less than `conservationAccessWidth` of frontage, a trailhead of that width is opened between the lots at the nearest turning circle. The land use schedule reports conservation blocks as their own row. The style's open space is stored in `Doc.openSpace` with source `style` and replaced when streets are proposed again. Node size and the share kept are design defaults (`layout.cluster.openSpaceShare` 0.5, `featureSetback` 1; OPEN_QUESTIONS Y7). A thin strip of green between a node and the site edge joins the node where that takes a step out of the line behind the lots and leaves none; a strip that links two pieces of open space is kept.
- **Access points** (section 4.4, Phase 7c). `accessPoints` lists where the user says the site meets the external road network: `{ at, externalClass, movement: 'full' | 'right-in-right-out' | 'future-connection', minSpacing?, id? }`. Only confirmed points reach the proposer. Each point snaps to the nearest point on the site boundary. The collector runs between the two full-movement points farthest apart where the straight line between them stays inside the site (its axis and sway line follow them, its ends are pinned to them), or from one of them, ending in a court inside the site. With no confirmed point, or only future connections, every style returns no streets and a note asking the user to set one; with only right-in right-out points the network is proposed from them (section 4.4). The last step of every style is `bindToAccess` (`src/principles/boundary.ts`): a street end on the boundary away from an access point is walked back until a court fits inside the site (the tip a lot depth from the edge and the bulb a radius plus a lot depth), or dropped; each full or right-in right-out point with no street gets a connector to the nearest street; only the network piece reaching the most access points is kept; a future connection gets a stub to the boundary with a temporary turning area (`Bulb.temporary`, from the bulb rule) and a FUTURE CONNECTION label. `minSpacing`, where set, drops junctions within it of an entry (the throat) and notes access points closer than it; there is no ruleset value yet (OPEN_QUESTIONS D11).
- Frontage on curved lots under Toronto 569-2013 is the chord at the front yard setback (800.50(445)); see `src/generators/lots/frontage.ts`.
- A street that ends at a boundary or at land held for a later phase finishes with a **0.3 m reserve block across the end and a temporary lane or turning area** (seen on 3 plans; section 11.5), not a bare dead end. A permanent court takes the turning circle already described. Built (Phase 7c): the temporary turning area at a future connection; not built: the 0.3 m reserve block.
- The curvilinear and crescent rules keep the bulb range above as a search bound, not a standard.

**Strips beside streets.** Land a street leaves that is too small for a block goes in no lot. A note gives its area and says what can be done with it.

### 6.4 Street cross-sections (December 2026)

- **Road standards by municipality.** Toronto (DIPS), Vaughan, Kitchener, Richmond Hill and Grand Valley each have an engineering ruleset (`rulesets/toronto-dips`, `rulesets/street-standards`). Choosing a zoning by-law brings its municipality's road standards, unless others were chosen. Each street keeps its class where the new standards have it and otherwise takes the class nearest in width, a rear lane only for a rear lane. A class with no turning circle in the standards ends square, with a note.
- **Cross-section** (`src/principles/streetSection.ts`). Pavement width, sidewalk, and the places of trees, lights, hydrants and transformers between the street line and the curb come from the municipality's drawing for the class of street, then from its drawing for a right-of-way of that width (`rulesets/site-services`), then from the suggestions in `rulesets/plot-design-defaults/streets.json`. The street card says which, with the document, page and link. A right-of-way kept wider than the drawing shares the difference between its boulevards.
- **Street plan** (`src/principles/streetPlan.ts`). Streets that run on into each other are drawn as one. Curbs are rounded at each corner and where the pavement widens into a turning circle. A sidewalk on one side goes where there are fewer driveways, across from a park, pond or natural land; the person can move it. It widens beside shops, schools and parks. Driveways cross the boulevard as aprons. Hydrants are placed first, then transformers, lights and trees, each clear of driveways, corners and one another. Everything stays inside the right-of-way and no sidewalk lies on pavement. These parts show from the scale at which houses show, and never on the M-plan.
- **Sight triangles** (`sightTriangles` in `src/generators/roads/ends.ts`). Where the standards give a sight triangle, each block corner is cut straight, the length measured along both street lines at any angle. Otherwise the corner is rounded by the curb return radius (section 6.3).
- **Checks, as guidelines:** centreline radius by class, homes on a cul-de-sac, and whether the municipality's fire and garbage trucks get round each corner and turning circle at full lock using the whole pavement (`src/principles/truckTurns.ts`). The standards found give each truck's length, width and steering angle but not its wheelbase, so turns are not checked until the person enters it. A truck's width is never used as a fire route width.
- **Paths beside streets (December 2026).** Along the green route and main streets, a 3.0 m shared walking and cycling path takes the place of the sidewalk on the side with fewer driveways, inside the same right-of-way (`withPath`, `routeStreets`; METHODS section 15). It is joined round corners and to the walkways, parks and trails the route uses, with the crossings of pavement outlined. Streets with cycle tracks keep them. A street with no room is named with the width it lacks. The person can turn paths off, move one to the other side, and change the width and planted strip. Projects saved without a planned neighbourhood have none.
- **Where uses go (December 2026).** The person marks the sides of the site that have existing houses beside them. The largest lots of the mix go there, the shares of the whole site unchanged, and shops, apartments and stacked townhouses keep a row of lots away unless the person placed them. A civic site (community centre, library or place of worship) is a block use, placed only when asked for, beside a park near the shops. A school looks for two streets. The design review says whether shops are on a main street and at a corner, whether a school has two streets with one a main street, whether a civic site is beside a park, and how the plan meets the existing houses. None of these fails a design. A park and a civic site asked for together are placed as a pair (2026-12-26), so the civic site has room beside the park.
- **Blocks take the shape of the land (December 2026).** A block on a plan of subdivision is any numbered parcel that is neither a lot nor a street, of any shape. Parks, schools, civic sites, ponds and future phases therefore take leftover land beside them, up to 60% more than their own area, where the part taken is wide enough to use. Built blocks take less and stay close to a simple outline. A school beside the main street is placed before the other streets, which then run along it, so it cuts no land off behind it. Land no lot, block or street takes stays marked for the person. **Changed by 27 (A1, B1, B2):** no land may be left, a park grows only within the planner's tolerance, and a pond or school is enlarged last. The limits here are still what the first layout uses.
- **Real surroundings (December 2026).** On a site with a place on the map, the person can load what is round it: buildings, streets, parks, schools, shops, transit stops and water from OpenStreetMap, and in Ontario streams, water bodies, wetlands and the conservation authority from the Province's open data. Only the area of the map is sent. Plot draws it under the plan and uses it four ways: sides with existing houses beside them; access points, across from streets that end at the site and otherwise on each road beside it; the class of the road at each access point; and, where no ground levels are loaded, the end of the site a stormwater pond goes to (toward the nearest named stream, else the nearest stream). Each is a proposal the person can change. Plot names the water within 120 m and the authority to ask, and never supplies a setback or hazard limit. Air photos show under the plan from an address the person supplies: no open licence was found for Ontario's imagery service.
- **Land taken from maps (December 2026).** Four things drawn test sites did not show. (1) The grid stands parallel to the longest property line along the site's long axis where at least half of the lengthwise edges agree with it (within 2 degrees); the ways in join it and do not turn it. Where the edges do not agree, the grid follows the line between the first two full-movement ways in. (2) Land narrower than a row of lots, such as a sliver between a mapped creek and the property line, takes no street, and a street beside a ragged natural edge runs in eased lines (15% of a lot depth). (3) In the hierarchy, land farther than four rows of lots from every main street takes a through street of its own that leaves a main street and returns to one, up to three. (4) Natural land the person keeps counts in neither the land planned nor the homes, parkland and shops worked out from it; no way in is proposed on it; and each piece of land it separates is offered its own. A piece too narrow for a grid follows its own shape. All four are Plot's defaults, not standards.
- **No turning circle found (December 2026).** Where a municipality's standards give none, Plot asks for the radius to the street line and to the curb and leaves both blank. Until they are entered, cul-de-sacs end square, short ones are not tried, and the panel says why. Where the municipality's official plan discourages cul-de-sacs, a layout with them quotes the policy.
- **Sidewalks at corners (built 2026-12-26, `src/principles/streetCorners.ts`).** Where two streets meet, their sidewalks meet at a landing, set back into the corner until a ramp fits before the curb. From it the sidewalk crosses each street that has a sidewalk to reach on the far side, one crossing to a street at a junction, with a curb ramp and tactile strip at both curbs. Where there is nothing to reach it stops at the sidewalk it meets. Ramp width (1.2 m), slope (1:10) and the tactile strip (0.61 m deep, 0.15 m from the curb) come from O. Reg. 191/11, s. 80.26 (`rulesets/ontario-191-11/curb-ramps.json`); the curb height that sets the ramp's length is a suggestion. A crossing shows where the sidewalks line up. It does not mean paint, a stop sign or a signal.
- **How streets meet (built 2026-12-26, `src/principles/streetMeetings.ts`).** Two streets meet at an intersection or keep clear of each other. A bad meeting is any of: rights-of-way that run into each other away from an intersection; an intersection sharper than the municipality's limit (`road.intersection.angle.min`: Richmond Hill 80 degrees; else 70, see OPEN_QUESTIONS Y3); one street that turns back on itself in a corner; two streets that meet a third from opposite sides less than a street's width out of line. Before layouts are compared, a street end that meets the street round the edge badly is moved along it, to line up with an entry point where one is near, and bent to meet it square (`metSquare`). In the grid, a layout without bad meetings is always taken over one with them, however many lots that one has. One way of laying the grid sets it by the blocks inside the site, a street along each side of each block, so the rest of the grid meets those streets square. Sharp corners of a street round a block are cut off. A grid street close to an entry point lines up with it. The curved styles use the same test (built 2026-12-26): each bad meeting costs a curved layout more than the lots it brings, the street round the edge has its sharp corners cut, and in the cluster style two cul-de-sacs on the inside of a bend stop with a row of lots between them. On 18 invented sites with nothing drawn on them, neither curved style has a bad meeting left.
- **To build: the rest of corners and sidewalks.** Sidewalks carried round turning circles, where a municipality's drawing shows one; curb radius and daylight triangle by the pair of streets that meet for towns other than Vaughan and Richmond Hill, "not found" shown where there is none; 0.3 m reserves drawn where the standard asks for them; a municipality's own ramp standard where it asks for more than the Province.
- **Labels on the draft and registered plans (built 2026-12-26).** No label is drawn over another (`src/drafting/labelRoom.ts`). Lot, bearing, distance and curve labels take their places first. On the registered plan each curve, rounded street corners included, has its number with its radius, arc and chord (R, A, C) under it, the same figures as the curve table; where there is no room, the number alone. A rounded corner is one curve, however many lot lines meet it. A solid dot marks each end of every measured line and arc; the legend calls it a plan point, not a monument. On the draft plan each rounded street corner has its radius beside it in the street, where there is room, and a walkway block gives its width. Each street then has its name once, with its width under it, on its longest stretch clear of junctions, other centrelines and labels. Lot numbers sit in the middle of the lot; a corner lot is dimensioned along each of its streets. A limit too short for its label (under about 0.1 m, left by a rough outline) can still have one drawn over its neighbour's.
- **Order of drawing.** Streets and lots draw first. Houses, street parts and landscaping draw right after, so they never hold up the layout.
- **Driveways between the street line and the curb.** Each driveway is carried on in its own direction, at its full width, to the curb. On a turning circle it starts from the whole of the driveway's end on the curved street line. One that leans more than 45 degrees from square to the street is turned square to it. Trees round a turning circle are Plot's own suggestion: the municipal drawings read show none there.
- Settings for spacing are kept outside the layout principles, so changing one does not lay the lots out again.

### 6.8 Streets, blocks and locations the person decides (December 2026)

Three ways to say what stays or what goes where, from firm to general. Each works on its own, in every layout style.

- **Kept streets** (`Street.keep`). A street the person draws or moves is kept; the street card and the right-click menu set this for any street (6.10). Kept streets divide the site into areas. Each area is laid out as a site of its own (`src/principles/keptStreets.ts`), one row of lots back from the kept street, with ways in at least the junction spacing apart or lined up across the street. "Add to streets" treats every street and block there is as kept and fills only the land between them. One area can be redrawn on its own; everything outside it stays exactly as it was.
- **Kept and drawn blocks** (`PlannedBlock.keep`). The person draws a block of any use and shape, or reshapes a placed one by its corners. The outline is cut back to the site and to kept streets and blocks (`src/app/drawnBlocks.ts`), and Plot says so. Streets already on the plan that cross it are named, and are laid round it the next time the streets are drawn. A drawn park, pond or centre counts toward what the site needs. The lots may still square off its edge by a small strip, as they do for any block.
- **The streets round a kept street meet properly where the land allows (built 2026-12-26, `src/principles/keptStreets.ts`).** A kept street that stops partway across the land leaves an area that wraps round its end, which no style fits well. Where the streets of an area meet badly (6.4), Plot tries the other styles there, and one way in from the kept street fewer, then leaves out a street the others can do without. It also tries the kept street carried straight on across the land as a new cul-de-sac. The layout that reaches the most land is used, each bad meeting counting as 0.5 ha out of reach and streets side by side as one more for every 50 m; both are Plot's own settings. On 18 invented sites with a street drawn partway in, bad meetings fell from 83 to 15. What remains is where the land beside the drawn street is too narrow for a street and two rows of lots. The cost is some land: 74% of it is reached on average, 77% before. A drawn street's own sharp bend is the person's and is not changed.
- **A fixed block keeps its exact shape (built 2026-12-26, replaces "a kept block gives a little").** Plot never changes the outline of a fixed block, in the streets or in the lots. Where streets meet badly because of it (6.4), Plot works out a shape that would help and suggests it on the block's card, with the areas and what would improve. Land beside it that no lot can use is offered the same way. Nothing changes until the person accepts. A block whose shape is not among the things fixed (6.10) may still be squared to the grid about its middle and take in thin land beside it (`src/principles/fitBlocks.ts`), and a note gives the area before and after. Parkland drawn as reserved land keeps its shape.
- **Preferred locations** (`Doc.points`, `src/app/planPoints.ts`). A star with a use and the person's own label says about where a use should go. It is not a shape: the block of that use goes on the best land near it. The first park star takes the main park; a centre's blocks go to its star together; a use the block list has no block for gets one, which goes again when the star does. A star inside a kept block of its use is answered by it. Dragging the star of a centre Plot placed makes it the person's. The panel gives the distance from each star to its block, or says that none fits.

**Grid streets beside kept ones.** Every way of laying the grid is tidied before one is chosen: a stretch of street too close beside another for two rows of lots goes where the lots do better without it, and land too thin for a row counts against a layout. **Curved styles:** where curved streets would reach under 95% of an area and a grid reaches clearly more, that area takes the grid, and a note says so. The 95% is a search setting, not a standard.

**Where the blocks Plot adds go (December 2026).** A stormwater pond Plot adds is placed for the whole site, near the place most water leaves by the ground levels, or near the nearest mapped stream where no levels are loaded (the note says which, and that a map does not show low land), with distance from parks, shops, fixed blocks and main streets counted in its favour. Low ground weighs more, because land uphill cannot serve it. A note says how far it is from the point where most of the water leaves the site and from the nearest park, shops or fixed block. Shops Plot adds keep about a five minute walk (400 m) from shops the person fixed where the land allows. Both are Plot's own settings.

**Care beds.** An apartment or civic block can hold a number of care beds. They are counted apart from homes. Plot holds no rates for them, so traffic, parking and parkland leave them out and the panel says so. Left blank, the number is not known.

**Not built:** kept streets are not moved to improve the lots beside them, and nothing suggests that they should be.

### 6.9 Block plan and phases (December 2026)

The layout at the scale of blocks, for deciding structure and order before lots. Code: `src/principles/blockPlan.ts` (pure), `src/app/blockPlanOf.ts`, `src/drafting/blockPlanSheet.ts`, `src/app/panels/PhasesPanel.tsx`.

- **Numbered blocks.** Every piece of the site is one numbered block or a street: lots between the same streets as one block, each park, pond, school, civic, mixed-use or other placed block, natural land, lanes, walkways, and land still to be allocated. Numbers run phase by phase, lots and building blocks before parks, lanes and walkways, north to south and west to east. The blocks and streets add up to the site; any difference is a row of its own in the table.
- **Homes.** The homes on the plan, with a range beside them for a block of lots: the same frontage all in the widest, and all in the narrowest, house type on this plan. A block whose homes are not decided says "not set" and is never counted as none.
- **Phases** (`Doc.phases`). The person draws an area for each phase; the list is the order of building, and land in no area is the last phase. An area is kept as drawn, so it holds when the layout changes. Whole lots and blocks go to the phase with most of their land. A street is built with the first phase that has a lot or building on it, and stops where the phase line crosses it; a line within 30 m of a junction is read as at the junction (a drawing tolerance, not a standard).
- **What each phase needs.** Accesses open once it is built; streets that cannot be reached until a later phase; where a street stops, a temporary turning circle at the municipality's radius for that class of street, and the lots held until the street goes on. Where the standards in use give no radius, Plot says to ask the municipality and holds no lots.
- **Sheet.** "Block plan" in Export: phases in colour (or land uses, always when there are no phases), parks and ponds in their own colour, phase limits dashed, accesses as arrows, turning circles dashed, held lots hatched. The full sheet adds the phase and block tables, notes and title block. DXF carries the outlines, not the colours.

**Not built:** road widenings, 0.3 m reserves and daylight triangles are not numbered, since the layout does not make them yet. Phases are not proposed, and servicing order is not checked.

### 6.10 Fixed, preferred, open and unknown (December 2026)

Every street and block on the plan says how settled it is (`src/app/decisionMarks.ts`, `decisions.ts`). Set it on the card, in the right-click menu, or in the Decisions list on the Layout step.

| Decision | When Plot redraws the plan |
|---|---|
| Fixed | Keeps its place and exact shape, unless the person says only some things about it are fixed (below). What the person draws, moves or reshapes is fixed. |
| Preferred | Stays, unless something fixed is in its way: a fixed street or block, reserved land, or land streets stay off. A street then comes off the plan. A block goes as near as it can. Plot says which, and how far. |
| Open | Plot may move, reshape or remove it. What Plot proposed is open. |
| Unknown | Holds its place and is listed until it is settled, with what is needed to settle it. |

**Added by 27 (C1), not built: a directed street.** The planner has said where it goes and what it does. It keeps its connections and role, and its line may flex. Preferred is not the same: a preferred street keeps its exact line or comes off the plan.

- A preferred street that only crosses a fixed street stays. A preferred block also gives way to a preferred street that stays.
- Starred locations are preferred or unknown. Reserved land and access points are fixed or unknown.
- Each can carry a reason. Calling something open again removes it.
- While the Decisions list is open, the plan marks each one: a solid line is fixed, dashed is preferred, dotted with a question mark is unknown.
- Unknowns are listed on the Check step, and unknown and preferred ones in the notes of the block plan sheet.
- A decision moves nothing, so setting one does not redraw the plan. Calling a block that shares its line of the block list anything but open gives it a line of its own, which lays the lots out again.

**Not built:** a decision on a use the block list asks for before a block of it is placed (a star does this), and on the lots themselves.

**What is fixed about a block (built 2026-12-26, `PlannedBlock.hold`, `beside`).** There is still one decision for each thing on the plan. A fixed block has one more choice on its card: "Exact shape and location", the default and what every earlier project means, or "Only what I choose": location, area, land use, and homes, floor area and students, each on or off, and one thing it must stay beside (a fixed street or block, reserved land or a star). With its location, the block may change shape but still covers its middle. Without it, the block is placed again, near where it was or near what it must be beside, and keeps its name, use and choices. A fixed area is held to 1%, for rounding. Whatever cannot be kept is listed as "Needs a decision", with the amount.

**Sizes, and what a block shares a street block with (built 2026-12-28, `BlockAsk.least`, `most`, `blockAmongCells`).** A development block is a parcel for one use, as on a draft plan of subdivision. It is not a street block. What the person can say about one:

| What is said | Where | What Plot does |
|---|---|---|
| Boundary fixed | Decision: Fixed, exact shape | Never changes it. No street, bend or widened street takes any of it. |
| Some things fixed | Decision: Fixed, only what I choose | Holds those, and may change the rest. |
| Location and shape preferred | Decision: Preferred, or a star | Goes as near as it can, and says how far off it is. |
| Target area | Size, in the block list | Aims for it. |
| Location and use fixed, the shape may adapt | Decision: Fixed, location and use | Keeps its place and use. Takes in no more than 1% by itself; more is offered (26.11). |
| It fills its street block | Decision: Fixed, it fills the street block | The same, and the outline to aim for is the streets round it (26.11). |
| Range | No smaller than, no larger than | Stays within it, also when a block takes in land left beside it. The list says where a block is outside it. |
| No range | Left blank | No smaller than the target. Up to a quarter larger, only where that leaves no strip too thin for lots (`BLOCK_SEARCH.flex`, a design setting). |
| Not decided | Use: Decide later | Holds the land with no use assumed. |

- **On a grid a block takes part of a street block, or the whole of one or more**, whichever is nearer to where the use wants to be and to the size asked. A part is divided off by a straight line from street to street, and the rest stays wide enough for lots.
- **Shops stand at a corner** where one is near enough (`BLOCK_SEARCH.corner`), the two of a facing pair as well.
- Draft plans read for this mostly put several blocks in one street block, divided by one straight line, each on two or more streets. Rows of lots back onto larger parks, schools and apartment blocks. Beside a busy road the first street inside follows the depth of the blocks. The last is not built.

**What Plot adds.** Parks, a pond and shops that Plot adds to the block list are listed under "Added by Plot" with Keep and Remove, and a note names them each time the streets are drawn. Remove keeps that use off until the person adds it.

### 6.11 Natural hazards and natural heritage (December 2026)

Flood plains, valley and creek banks, steep slopes, watercourses, wetlands, woodland and habitat, on the Site step (`src/principles/naturalHazards.ts`, `src/app/hazards.ts`). Three kinds of land are kept apart:

| Land | What it does |
|---|---|
| Keep clear: the feature and its setback | Streets, lots, blocks and parks stay off it. It is reserved natural land and never counts as parkland. |
| Conservation authority permit | Drawn and counted. O. Reg. 41/24 s. 2: 15 m past a valley or flood plain, 30 m round a wetland. The authority's own map is used where it is loaded. |
| Study may be needed | Drawn and counted. The municipality's adjacent lands, such as 120 m. |

- **Features** come from a map file (shapefile zip, GeoJSON, GeoPackage, DXF), from the streams, wetlands and woods read with the surroundings, or drawn by the person. A layer whose name does not say what it is gets a question, never a guess.
- **Setbacks** come from `rulesets/natural-hazards/<town>.json`. A policy in force applies. One in a draft is shown and applies only when the person takes it. One not found is said so and is never read as zero. The person can set any distance.
- **Banks from the ground levels.** With a survey or elevation model, Plot reads steep ground beside a stream or ditch as its bank. It is a first reading, and the panel says who confirms it. With a bank on the plan, the setback starts there instead of at the line of the stream.
- **Tidy edge.** Notches too narrow for a lot are filled, and strips no lot fits on join the natural land. Land is only ever added. The distances are Plot's own (`LAND`).
- **The rest follows.** The land updates with the site, the features, the distances and the municipality, in the same undo step.
- **Checks:** a lot or block on land to keep clear is a Stop. Street crossings, a pond there, lots in the permit area and lots in the study area are Warnings. What is not known is listed: setbacks not found, a top of bank not entered, no habitat entered.

**Not built:** the setback, permit and study lines on the drawing sheets; the meander belt; the two-zone flood plain (floodway and flood fringe); reading the authority's layers straight from its map service; setbacks for municipalities other than Grand Valley.

### 6.12 One record for each neighbourhood (December 2026)

A fixed street through a neighbourhood is its main street. In the Grid style the land on both sides of it is laid out together (`src/principles/sharedGrid.ts`), not one side at a time, so streets cross it in line, or stop at it where a fixed block is in the way. A block fixed in its exact shape keeps all of it: the rounding of a street corner stops at its edge.

- **Neighbourhoods.** Fixed streets of the highest class, and fixed streets along the site edge, divide the site. The longest other fixed street in each part is its main street. A part with none is laid out as before. A fixed street that stops less than one lot depth short of the site edge, or of land kept clear, still divides the land there: no row of lots fits past its end.
- **Where the streets go.** Columns 8 m apart are taken through the land on each side. The street positions that leave the least land no row of lots can use, for the least street, are found over both sides at once, allowing for two rows between streets and the rear lane between them where lanes are on. Junctions keep the junction spacing (Y26). Several directions are tried for the cross streets: along the site's edges, along other fixed streets, and square to the main street.
- **A grid can lose.** The shared grid is set against the layout made piece by piece, both measured the same way: useful frontage, length of street, land out of reach, bad meetings, and street over the grade limit in use. The better one is used. A main street that turns more than 20 degrees takes the earlier layout.
- **The record** (`Doc.frames`): the main street, the direction of the streets across it and where they cross. When the streets are drawn again, crossings on record stay where they are unless something fixed is now in the way. The direction of its streets holds too. Redrawing one area lays it to the record and leaves every street and placed block outside it as it was. Lot lines outside it can still move, because the housing mix is balanced over the whole site.
- **Problems go back to the level that can fix them.** A fixed street over the grade limit in use (the municipality's where one is held, else Plot's own figure for comparing layouts) is named for the person to move or regrade. One Plot drew is named separately. A block that cannot keep what was fixed, or that leaves land with no lot, says so on its card.

- **A better place for a fixed block is offered, not taken.** Where a fixed block keeps the streets on the two sides of the main street from lining up, Plot tries it up to 36 m either way along that street, in the same shape. If that would save about 1,000 m² or more of land without lots, the block's card says so, and the person accepts the move or keeps the block where it is. Where the move would take the block away from a rear lane, the card gives that cost first, and keeping the block where it is becomes the first choice.
- **A fixed block over a fixed street.** Both were fixed by the person, so neither moves. The street keeps its width, and the note gives the area of the block inside the right-of-way.
- **Land left beside a fixed block is a failure of the rows round it.** The streets note says so, with each area, largest first.

The spacing, weights and limits above are Plot's own search settings, not standards.

**Not built:** the curved, cluster and hierarchy styles do not use the record; grading results do not yet move streets (27, D4, now asks for it); an accepted phase is not locked.

### 6.13 Sides of the site (December 2026)

What homes face, where their cars come in, and where streets open to the road outside are three separate things. Plot does not know which sides of a site are roads, or what their authority allows, so the person chooses for each side (`Doc.edges`, `src/principles/siteEdges.ts`, on the card of the side):

| Choice | Homes | Cars | Streets |
|---|---|---|---|
| Homes back onto it (default, as before) | Front an inner street | From that street | Meet the side at access points only |
| Homes face it | Front the road outside | From a rear lane; no driveway onto that road | Run to the side at the spacing of the grid; each opening is listed for the authority to approve |
| A street runs beside it | Front that street, across from the road outside | From that street or a rear lane | A street of the site runs along the side |

- A lot may face the road outside only directly behind a lane. With rear lanes off, "homes face it" has no effect and the card says so. The reason is beside each choice.
- It works in the Grid style round fixed main streets. The other styles do not use it yet.
- **Why the default draws a street along the edge.** The shared grid lays one row of lots inside the site edge, backing onto it, and that row needs a street in front. "Homes face it" lets the cross streets run through to the edge instead.
- **Streets and access points that do not meet.** A fixed street that stops 2 m to one lot depth short of the site edge is listed with the distance, as an extension to accept. It is never extended by Plot. An access point on the right-of-way of a fixed street counts as joined. One that opens onto land to keep clear is sent back for a decision, because a street there needs the approval of the authority for that land.
- **A street that ends in land to keep clear.** The right-of-way of a local street drawn to its end inside that land stops at the edge of it, and the note gives the area. The centreline stays as drawn. A street that crosses the land, or is of a higher class, stays and is listed.

**Not checked:** sight lines, spacing of openings and driveways on the road outside, and noise. No standard is held for how a street corner is rounded where it meets a road outside.

### 6.14 What the plan takes for granted (December 2026)

A concept is drawn before every fact is in. Plot keeps what the person wants apart from what somebody else still has to agree to, and says which results rest on it. Nothing here is entered twice: each item comes from the street, access point or block it is about.

**A right-of-way width for one street** (`Street.width`, `widthFrom`, `src/app/streetWidths.ts`). The street card takes a width in place of the one its class has in the road standards, with a source or reason. Class, centreline and width stay separate: changing the width moves no street and changes no class.

- The street is then fixed, so it stays when the plan is drawn again. Streets Plot adds take their class's width.
- The card gives the difference from the class, and the land it takes. That is the joined, clipped streets at one width less the same at the other, so a crossing counts once and nothing outside the site counts. Length times width would overstate it.
- A fixed block the wider street covers is listed with the area. Neither gives way.
- The cross-section keeps the pavement and sidewalks of the class and gives the rest to the boulevards. There is no cross-section editor.

**What the road authority has said** (`SiteAccess.approval`, `approvalFrom`). Each access point is not confirmed, given or refused, with the letter, drawing or meeting. Plot never sets it, and drawing the plan again never changes it. It is apart from fixed or unknown (6.10), which is the person's own intent.

- Every street that meets the site edge without an access point is listed, so an opening made by homes facing the road (6.13) can be given one and followed up.
- A refused point stays in the project. No new street, walkway, traffic or phase uses it, and a street already drawn to it is sent back for a decision.
- On the plan a mark is filled once permission is given, an outline until then, and struck through where refused.

**Homes not decided** (`BriefItem.homesOpen`). A blank number of homes is still estimated by Plot. Where the person says the number is not decided, nothing is estimated and no building is drawn. Totals then read as partial: homes, people, density, parking, parkland and traffic are for the rest of the plan. A density target the known homes fall short of is not tested, because homes still to come can only add. Blocks held for the future count as not decided too. Care beds and guest suites are counted apart and never become homes.

**The list.** The Decisions panel lists the assumptions in use, with who can settle each and what it affects, and shows it on the plan. The same goes on the block plan sheet. A stormwater pond Plot sized is on the list while flood storage is not sized: the land for it is still to be found, not none.

**Not built:** permission for driveways apart from streets, the legal frontage of a lot beside a lane or park, and dates by which an assumption lapses.

### 6.15 Who may pass (December 2026)

A street's land and the movement allowed on it are two things. A closure (`Street.closures`, `src/principles/movement.ts`) stops some people at one place on a street and moves nothing: the right-of-way, lots, frontages, lanes and services stay as they are. It is a setting for any street in any layout style, not a style of its own.

- **Five kinds of movement:** cars, emergency vehicles, waste and service trucks, cycling, walking. Each is read on its own network, so a change to one never changes another. A new closure lets people walk and cycle through and stops the rest. The person changes any of the five.
- **A street with a closure is kept** when the plan is drawn again, as one with its own width is. Plot never adds a closure.
- **Traffic (6.1) follows it:** the estimate sends cars round a closure. Walking measures use the walking network.
- **Lanes count.** A home on a rear lane is driven to by the lane, and a lane can be the way round a closure.
- **The list is on the Check step, under Movement.** Homes with no route to an access point, for cars and, where something is closed, for trucks; whether a route through local streets is shorter than the main streets, for each two access points; the mean route from a home to its nearest access point; and for a closed street, how far it runs back to a junction on each side, to ask about turning.
- **The same trips before and after.** Both use the same homes, the same place on the street and the same access points, and the mean is over homes with a route both times. Access points main streets do not join are left out and counted.
- **What it does not say.** Distances and routes only: not less traffic, more walking or more safety. Turn restrictions, routes on roads outside the site, and whether cycling is allowed on walkways are not counted. No standard is loaded for how often streets should be closed, or for the turning place a closed end needs.
- **Allowed is not the same as suitable.** For emergency, waste and service trucks a route here means no closure stops them. Width, turning, grade, overhead clearance and pavement strength are engineering questions, checked elsewhere or not at all, and the Movement list says so.
- A closure is on the list of what the plan takes for granted (6.14), for the municipality to settle.

**Not built:** movement at a crossing or junction, one-way streets, and Plot suggesting closures.

### 6.16 Land kept open (December 2026)

Natural land can be kept in every layout style, not only the cluster style. The person draws it on the Site step before the streets (`ReservedOpenSpace` with use `conservation`, `src/app/kept.ts`), and every style keeps streets and lots off it. A parking layout stays off it too.

- **Who says so is part of it.** Four standings: *must be kept* (a law, policy or by-law), *protected by an approval*, *needs study* (kept clear until the study says how much must stay) and *kept by choice*. Drawn land starts as kept by choice. Land the natural hazards take (6.11) counts as must be kept. A standing changes what is reported, never the layout.
- **Counted apart, and once.** Where two overlap the land counts under the first of: must be kept, approval, study, choice. Land kept by choice is also given as a share of the land nothing else holds. Plot assumes no share of a site to keep and scores none.
- **Asked for, never filled in:** the law or approval behind the first two, the study for the third, and who will own land that no street or public walkway reaches and how they get in.
- **No street or path along the edge is assumed.** Lots may back onto kept land. A main street runs right beside it only where no route leaves room for lots between. The public access check (22.1) is for the blocks the cluster style makes.
- **No street crosses it, in any style (2026-12-27).** A grid that would is not used, as one through a park is not, and a street drawn round a park stops short of land kept beside it. Before, a grid could run over land kept in the middle of a site (5,472 m² of a 1.4 ha piece on one invented site) and be counted as a good layout.
- **Lots may back onto it (2026-12-27).** The grid style also tries streets a row of lots away from the land, on each side, lined up with the rest of the grid, beside streets along its edge. The better layout is kept. On these sites the score counts frontage on land a little past the even lot depths for less, not for nothing: lots were cut on 14 candidate layouts, and the old measure turned down some that gave more lots.
- **Its outline stays its own (2026-12-27).** Land a person or a hazard keeps open takes in a strip left behind the lots, thinner than half a lot depth, so their rear lines can stay straight along its edge. It takes nothing deeper. Developable land beside it that no street reaches is shown as developable land with no lots, with what to do about it, and is never counted as land kept open. Before this, such land was joined to the kept land whatever its size: 11.7 ha on one invented site.
- **Streets keep off it by their full right-of-way,** close to an access point as well, and where traffic makes a street wider than it was placed for: the streets round the land are then placed again up to 6 m farther out (`HIERARCHY.edgeOff`). Where a street the person drew takes some of it, the Site and Check steps name the street and the area.
- A sheet lists the land kept by standing.

What runs beside it is chosen edge by edge (6.17).

**Not built:** changing the outline of kept land by dragging: release it and draw it again.

### 6.17 What runs beside kept land and parks (December 2026)

The person can ask for a street or a public path beside one edge of kept land, or of a park they fixed (`Doc.landEdges`, `src/principles/landEdges.ts`). With no choice the street style decides, as before. No edge has to have either, and Plot suggests neither: sensitive land may be better left with no public access.

- **An edge** runs corner to corner, is 30 m or longer, and has room beside it inside the site. Smaller steps in the outline belong to the edge they are on.
- **A street** is proposed by the same street style, tried a few ways: as it would be, with one street added along the edge and joined at both ends, and with the land read slightly larger. The one with the most street beside the edge is taken, then the one that leaves the most lot land. Streets stay in one piece, off kept land and fixed blocks, and no junction is made worse. Where there is no room, or only for part of the edge, a note says so and the rest of the plan does not change.
- **A path** is a public strip as wide as a walkway, cut from the lots beside it. It counts in the walking network. A path that ends at no street is noted.
- **Compare the choices** tries all three on the plan as it stands, each in its own worker, and shows what is beside the edge, the length and share of streets, the land for a path and the lots. No preference and a path leave the streets alone. A street is joined to the streets already there, and nothing else moves; only where none can be joined are the streets the person has not fixed laid out again, and the comparison says so. Where that gains nothing either, or a fixed block stands along the edge, the plan is left as it is. Lots are counted on the first layout, before the search that finishes leftover corners, so the three are alike and quick; the finished plan usually has more. Nothing changes until one is used, and undo brings the plan back.
- Fixed streets and blocks stay in every choice.

### 6.18 Places for a stormwater pond (December 2026)

A pond is sized for its land (`src/stormwater/pondSize.ts`) and placed near low ground (section 6 and Phase 16). This section is about how much is known of the place. Plot does not design ponds.

- **Four things kept apart.** *Water already there* is listed by itself and never counted as a pond. *Land set aside, preliminary* is a pond Plot placed. *Proposed facility* is a place a person chose or fixed. *Supported by a drainage study* needs the person to record the study; Plot never puts a pond there itself, has not checked the study, and drops it when the pond moves or changes size.
- **Compare places** (`src/app/pondStudy.ts`) sets the ponds on the plan beside up to three other places, each the nearest land with room to somewhere water leaves the site. Land kept open, fixed blocks and fixed streets are left out. No place is scored or called the best.
- **For each:** the land, and the lots, streets and blocks there now; how much of the site drains there on the ground as it is; the rise across it; the distance and drop to where water leaves; the run from the lots along the streets, on average and at most, as a stand-in for the length of storm sewer; the distance to kept land; the share in a regulated or study area; the street beside it, for maintenance; and the phase.
- **What the reason rests on is stated:** ground levels loaded, or a mapped stream, which does not show which way land falls. With neither, Plot suggests nothing. Levels over less than 90% of the site, or centred on it for want of a map position, are not used.
- **One pond, several ways out.** Where the size assumes the whole site drains to one pond and the ground sends water out at more than one main place, a note says so.
- **Not known is never zero.** Before the lots are laid out, or without levels, the line reads "Not known".
- **Land still to find.** The size cleans the water only. Flood storage, and storage to limit erosion downstream, are not sized and are listed as land with no place yet. No allowance is guessed.
- A pond with no study recorded is on the list of what the plan takes for granted (6.14) and in the notes of the sheets.

**Not checked:** soils, groundwater, the outlet's capacity, land off the site that drains through it, whether pipes can fall to the pond, and whether a maintenance truck can reach it and turn.

### 6.19 Land the first streets leave out of reach (December 2026)

A first network can leave developable land in one piece with no street near it: beyond land kept open, a park, a school or a placed block, or on the far side of a main street. The curvilinear style is the one most given to this, because it finds its side streets along unbroken stretches beside a main street, and whatever lies in the way breaks those up. It is one general step, not a rule about land kept open (`reachTheRest` in `src/app/pattern.ts`).

- **What counts.** Developable land only: the site less land kept open, parks, land no street may enter and placed blocks. Land more than a lot's reach from every street, in coherent pieces: necks and slivers narrower than half a lot depth are left out, and a piece smaller than one block of two rows and a street is not worth a street of its own (`REACH`, search settings).
- **How it is reached.** The first streets stay exactly as they are. Each area between them that holds such land is laid out again from the streets that bound it, on every side that has room for a way in, the way land between streets a person keeps is laid out (6.8). So land beyond an obstacle is reached from either side of it. Where curved streets reach less of an area than a grid would, that area is a grid, and the notes say so. It is looked at up to three times, each from the streets added before.
- **What is not asked.** No street is asked to run round land kept open or any other obstacle. A street beside it is still only the person's choice (6.17).
- **It has to earn its place.** The addition is kept only where it brings at least one block's worth of land into reach, no more streets meet badly (6.4), and no added street is steeper than its grade limit: land left out because the ground is too steep stays left out. Otherwise the first layout stands.
- **Said plainly.** A note gives the developable land the first streets left out of reach, and what is still out of reach. Land kept open and land that is constrained are never counted as land Plot failed to serve.
- **Left alone.** Layouts round streets or blocks a person keeps already work area by area. The cluster style leaves land open on purpose.
- **Known limits.** Pockets of about 0.7 to 2.3 ha beside an obstacle can stay out of reach where a cul-de-sac into them would stand too near a junction the first streets made across the street. The first streets are not moved to make room.

**Curves stored as points are still checked.** A street's least curve radius is read from its points where it has no stored radius (`leastSampledRadius`), so the minimum centreline radius applies to curved grid streets and to street ends that were bent (6.3), not only to streets stored with a radius. A bend cut short because its street is too short for the full curve is not made.

### 6.20 Routes for the main street (December 2026)

In the curvilinear style, where blocks are placed on the main street before the other streets, several routes compete before the network is settled.

- **Routes.** The direct ones, which join the ways in as straight as they can, as before (`mainStreets`), and ones square to the site (`squareMains`): every leg runs along or across the edges the ways in stand on, and turns part way across, a row of lots clear of land in the way, or beside a place the person marked for a block.
- **When.** Only where the usual route, finished, leaves land out of reach in one piece of a block or more, or a block without room. A site that is laid out well keeps its layout and its time.
- **How they are compared.** Each route has the blocks placed on it anew, because those are Plot's own and may move. All are laid out roughly; the best two and the usual one are finished, with the streets later added to land out of reach (6.19) counted, and compared as they end up.
- **On what.** Blocks with no room first. Then street frontage that suits lots, land no street reaches, length of street, bad meetings (6.4), turns of the main street, and planning relationships: a civic site or a school by a park, shops by the park and on the main street, a block near the place asked for (`relationsOf`). Likely homes follow from the frontage and are not a measure of their own.
- **Relationships are preferences.** One is worth about a block face of frontage, so a much better layout can outweigh it and a slightly better one cannot. Where one decides the matter, the notes say which.
- **The usual route stays** unless another is better by a twentieth of the street length in frontage, or has room for more blocks.
- **What the person fixed is not touched.** Layouts round streets or blocks the person keeps are worked out area by area (6.8) and do not come here.
- **The notes say** how many routes were compared, what the one used leaves without a street, and why it was used where it leaves more.
- **Known limits.** Routes are compared on streets, not on lots cut. The choice can cost lots: on an invented 22 ha site with land kept open in the middle, a route that folds back past the turning limit and parts the shops from the park gave 303 lots, and the one that replaces it 269.

### 6.21 Where the land goes (December 2026)

Every part of the site is in one class: lots, apartment blocks, streets, walkways and rear lanes, blocks for other uses, future or undecided blocks, parks, ponds and open space, land kept open, land the survey leaves out, and **developable land with no lots or use**, with how much of it could be a small park or walkway. The last is measured from the plan, not from how near a street is, and where there is any, the Check step says so in a line of its own.

**Changed by 27 (A1, 31 December 2026): a plan may not have a leftover piece.** What follows is what the first layout does until that is built into it. Plot still never calls land a park, a walkway or landscape to hide it.

**Plot gives a leftover piece no use (28 December 2026; it replaces the small parks of the day before).** Land is one of three things, and Plot keeps them apart: land with a use the person asked for, land a layout style proposes and says so (the cluster style's open space), and developable land with nothing on it yet. A leftover piece is the third, whatever its size. Where it would suit a small park, a parkette or a walkway (`could`), Plot says so on its card, with a button to make it a park. Until the person does, it counts as land with no lots or use, not as parkland, in distances to parks, or as an open space block on the draft plan. A piece over four square lot depths gets no suggestion: it is land for lots. A park, like land kept open, takes in only a thin strip behind the lots.

**One account of the land (29 December 2026).** `src/principles/landHoldings.ts` lists every piece that holds land on a plan, once, with its class. The check on the land (26.14), the Results panel, a comparison of options, the land use schedule, the draft plan and the yield all read that list. Before, each put its own together, and land the survey leaves out, apartment blocks and blocks with a use but no lots were "Unallocated" on a schedule while the check found them sound.

- **Each piece of land has one holder.** These lie over the land and are not in the account: building envelopes, driveways, parking and planting inside a lot or block, easements, housing mix areas, phases, and the land of a layout the person chose.
- Blocks with a use but no lots have a line for each use. Those with no use are "Blocks with no use chosen". Land the survey leaves out has its own line, is not in the land the yield is counted on, and is in the GIS file with the reason.
- "Unallocated" is left for land that nothing on the plan holds. It is an error, not a class.
- Such blocks take no block number on a drawing yet (planned work).
- **Land kept open still counts in the net developable area of the yield.** That is a definition for a planner to set, and is on the list of questions, not changed here.

### 6.22 Curvilinear streets from the edges in (December 2026)

The curvilinear style is laid out two ways, and the better kept:

- **From the edges in.** A street one lot depth in from the edge of the site and from land kept open, and the others two lot depths apart. It is the geometry of the grid style (`layGrid`, `edgeLed`), not a second engine: its corners are as wide as the curves of a local street, its streets bend where an edge of the site bends, and blocks of 1.5 and 2 times the length are tried too, with walkways cut across later.
- **Off a main street.** The earlier way, unchanged: a main street between the ways in, loops off it, then courts.

Rules:

- **The person can ask for one of them** (Loops and courts, under Street options: Let Plot choose, Site edges, Main street). With both, a note says which was used and why. Where only part of a plan is laid out, or streets or blocks are kept, the main street way is used, as before.
- **Both are compared as they end up**, at the widths their classes give, with land out of reach already served where it can be (6.19). A layout that takes land kept open loses to one that does not. Where the roads outside single out two busier than the rest, a main street that joins them is kept over a layout without one, however many lots that would give. Then the one with more of the blocks asked for, then the less steep, then the better score. The main street stays unless it leaves over 4 lot depths squared (about 0.4 ha) more land with no street near, and the other scores clearly better: with less left behind, lots take the land in, and on small sites the main street gave better lots.
- **No style keeps a layout whose streets take land kept open.** It is checked where every style passes (`aroundNoBuild`), at the final widths. The edge way is used instead, with a note. Where that crosses too, the plan says it needs a decision.
- **Tapers between two street widths, and corners where two streets meet end to end, stay off land kept open**, as rounded corners already did.
- **A strip behind land kept open that takes one row of lots and a street gets both** (`pastStrips`): the street round the edge runs along the kept land there. It serves the grid style too.
- **A block all round land kept open has two street fronts at least.** Whether its wide corners were read as corners used to depend on how finely they were drawn, and with none it held no lots.

**Round fixed streets and blocks (built 2026-12-28).** The edge way is used there too, unless the person chose the main street.

- Each side of a fixed street is laid out as a site of its own, with its ways in spaced along the street. Both sides also share one geometry where the fixed streets allow it (6.12), and the better of the two is used.
- A fixed street that crosses the main street counts as a street on both sides of it, so none is drawn over it.
- No layout with a street over a block fixed in its exact shape is used where another keeps off it. Where traffic widens a street beside such a block, or streets there meet badly, the streets round it are tried farther out (`clearOfFixed`).
- With rear lanes on, streets are still spaced for the lanes. Round a bent fixed street this can leave thin pieces between streets (open).

No curve is added for its own sake: on a site with straight edges this way looks like a modified grid.

### 6.23 Streets, blocks and rows fitted to one another (December 2026)

Strips beside a street, land beside a fixed block, blocks too deep for two rows and thin land along a rear lane have one cause: each street is placed for its own reasons, and nothing then looks at the street on the other side of the same land. `reconcile` (`src/principles/reconcile.ts`) is that second look. It runs once, after the streets and blocks are placed, in every style but the cluster.

- **What it looks for.** Land no row of lots can use (`landWithoutUse`): a band thinner than a shallow row (0.75 of the design depth), or land further from a street than a lot may be deep. Pieces under 150 m2 are left to the lots beside them. It also looks at places where streets meet badly (6.4).
- **What it may do.** Slide a straight run of street up to 0.6 of a lot depth, with the ends that join it and the edge of any block Plot placed that stands on it, within the size asked for. Take out a stretch between two junctions. Run a street through land too deep. The best change is made, and it looks again, up to ten times.
- **When a change counts.** It leaves at least 150 m2 less land without a use and puts at least 150 m2 more in rows. Paving a leftover is no gain. A change that only mends a junction may take no land from the rows.
- **What never changes.** Streets and blocks the person fixed, land kept open, and ways in. A change is refused if there would be more bad junctions, more loose ends, more street over a block or kept land, a longer block than the limit, steeper streets, or less street along a side of kept land where the person asked for one (6.17).
- **What it does not do.** It does not move a confirmed way in, or cut lots to test a change: that was tried, took up to 80 seconds more, and turned down changes that gave better plans.

A note says how many stretches were moved, left out or added.

**Corners for shops** are a preference, not a rule. On a main street a corner only decides between places that are otherwise alike, so shops may stand mid-block. Elsewhere a corner counts for more.

**A street is never drawn over a fixed block** (`clearOfBlocks`). Where no route keeps off one, the stretch between its junctions is left out and the plan says it needs a decision.

**A shape is offered for a fixed block where the land beside it is too thin for a row** (`takingIn`), with its new size, on the block's card. The block changes only if the person accepts it.

Measured on eight invented plans of about 22 ha, with lots cut (before, then after):

| Plan | Lots | Land in lots (ha) | Streets (ha) | Undecided land (ha) |
|---|---|---|---|---|
| Wide site, kept land | 322, 332 | 12.86, 14.10 | 6.77, 5.54 | 0.72, 0.63 |
| Kept land at a corner | 395, 379 | 14.05, 14.21 | 6.44, 6.38 | 0.41, 0.32 |
| Two fixed streets that cross | 361, 378 | 15.69, 15.75 | 5.75, 6.03 | 0.34 (drawn as park), 0 |
| Bent fixed street | 341, 348 | 15.43, 15.77 | 6.30, 6.02 | 0.06, 0 |
| Bent fixed street, rear lanes | 343, 359 | 14.40, 15.04 | 7.11, 6.43 | 0.17, 0.06 |
| Fixed street and block, rear lanes | 330, 340 | 13.61, 14.30 | 7.06, 6.41 | 0.26, 0.06 |
| Fixed street and block, grid | 335, 339 | 14.71, 14.78 | 6.14, 5.91 | 0.32, 0.36 |
| Fixed street and block | 319, 327 | 14.76, 14.68 | 6.13, 6.00 | 0.20, 0.40 |

The second has fewer lots on more land: more detached homes and fewer semi-detached. The last has more lots but more undecided land, and is still open. On the wide site a band about 20 m deep stays along the north, because the way in that sets it is confirmed.

### 6.24 Streets that meet badly: repaired, listed and opened (December 2026)
- **A street that turns back on itself.** Where two of Plot's own streets run together at a point (a turn of 135 degrees or more), the point is opened into a loop and a court once the streets are settled (`src/principles/hairpins.ts`). Of the ways to open it that leave junctions no worse, the one with the most land in reach of a street is taken; where there is none, nothing changes. It never moves a fixed street, crosses a fixed block, or runs where only one area is redrawn. Weighing the same thing during the street search was tried and lost a third of the lots on one site, so it is a repair at the end.
- **Listed in Check, whoever drew them** (`src/app/streetFaults.ts`): a turn back, rights-of-way that run into each other, junctions too sharp or nearly lined up. Each has its street names, the reason in one line, and Show, which frames the place. A street the person fixed is listed and left as it is.
- **Every check leads somewhere.** A check on a street, a junction or one side of a block now selects and frames the street. Streets go by the name on their card, never by an internal code.
- **What the person set on a street is kept.** Class, corner radius and cul-de-sac hold the street through the next proposal, as its width and shape already did.
- Known shortfalls are in docs/proposals/open-issues.md.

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
| **Dual-frontage townhouse** | Unit width (observed 6.0 m), frontage on a public street and on a private road or mews; garage faces the private road side; perimeter blocks of a condominium site (4 of 8 sampled sites); front yard on both; amenity rate for dual-frontage units differs in one sampled site |
| **Live-work townhouse** | Unit width (observed 6.1 m), depth (observed 27.4 m), ground-floor non-residential use fronting a collector or arterial, separate entrance, parking per use from the ruleset; appears as its own row in the land use schedule |

Users can create custom typologies.

Also extend the observed widths for the existing rows as design defaults: street townhouse 5.5 to 7.3 m (median 6.1; depth 27.4 to 28), rear-lane townhouse 6.05 to 6.5 m (depth 24 to 28), back-to-back townhouse 5.6 to 6.5 m (block depth 14 to 17 m), semi-detached 7.6 to 9.5 m per unit. Townhouse blocks of 3 to 14 units (median 6) with a length of 18 to 90 m. Stacked and back-to-back blocks around a mews: block depth 12.3 m and length 26 to 29 m (one site), mews 10 to 11 m. The land use schedule reports by frontage category and townhouse subtype (section 11.5).

### 7.2 Mix control

- User sets a target mix by **units**, **frontage share**, or **lot count**, per block (e.g. 40% detached, 30% semis, 30% townhouses).
- Optional **size mix** within a typology (e.g. detached: 30% 11 m, 50% 12.2 m, 20% 15 m lots).
- Placement rules: e.g. "townhouses front collectors", "larger lots on corners or abutting existing low-rise", "gradient: higher density toward the station", "no more than N identical lots in a row".
- Solver reports achieved mix versus target with the reason for any gap.
- An optional **SDE column** in the mix report when a ruleset supplies single detached equivalent factors (section 11.5).

### 7.3 Algorithm (v1)

**Legal and logical before yield: every layout Plot returns passes the validity gate; a less efficient clean layout beats a denser one with orphan pieces, slivers or jagged lines.**

**The validity gate (Phase 7e, `src/generators/lots/validity.ts`).** Leftover land: no orphan piece, and nothing left out of the lots but street right-of-way, a park or walkway block that meets its rules, or a conservation or open space block the person reserved or the cluster style placed (no block held for future development or back land unless the person draws one). Lot rules: frontage, area and shape rules all met. Shape regularity: side and rear lot lines turn by `jagTurnDeg` or more at no more than `maxTurns` points (a rectangle turns at two; three allows one bend where the rear line meets the lot behind at a run end, or a pie lot's two-edged rear); no reflex corner (a notch) of `reflexTurnDeg` or more away from the street, which also holds lots in a run to one continuous rear line; no part narrower than `narrowWidthShare` of the zone's minimum lot frontage (the lot eroded by half that width stays one piece, and opening it loses at most `narrowLoss` of its area); the lot meets the street along at least `minStreetContact`, whatever its frontage at the setback; and at most `maxVertices` corners, near-straight corners (under `straightDeg`) dropped and an arc, along the street or a rear line, counted as one edge. Form (Phase 7e): a building rectangle `buildWidth` by `buildDepth` (the width at most `buildWidthShare` of the zone's minimum frontage, for narrower typologies) fits inside the envelope after setbacks, square to the frontage; no interior angle under `minAngleDeg` but the rear apex; area at least `minHullRatio` of the convex hull; and clean topology (no edge under `minEdge` away from the street, no doubled point, no self-intersection). Shape and form faults are reported and bounded in the plan metrics; leftover land, orphans, hairline blocks and lot rules are asserted. Not built as gate checks: side lines within 15 degrees of square to the street, depth limits and a depth-to-width cap beyond the lot rules, neighbour area consistency and rear lines across a block, flag lots, driveway room, a 3 m label clearance, and byte-identical output. A stated minimum is always met or exceeded; a target (lot count, yield, back land share) may land a little either way. The thresholds are design defaults (rulesets/OPEN_QUESTIONS.md Y15, Y18).

1. For each street-fronting edge of a block, compute frontage segments (corner lots get flankage rules).
2. Determine lot depth from block depth (split at the block's medial line, or at lane for rear-lane product).
3. Allocate frontage to typologies to approach the target mix (integer programming or greedy with backtracking; start greedy).
4. Cut lots perpendicular to frontage; handle curved frontages by measuring at setback line (make this a ruleset option, since by-laws differ on where frontage is measured).
5. Resolve leftover pieces so that none is an orphan: every piece is exactly one of a lot with frontage, street right-of-way, a numbered public block (park, walkway, open space, 0.3 m reserve, road widening, natural heritage or environmental protection, stormwater), or a future development block fronting a public street or a future-connection point. The fallback order is under *Leftovers* below. **Hard since 31 December 2026 (27, A1).** The deepest lot is a preference and refuses no land (27, A2).
6. Place building envelope from setbacks; check coverage, landscape, driveway width and soft landscaping rules per lot.
7. Number lots and blocks.
8. **Numbered small blocks.** Residual pieces too small or the wrong shape for a lot become named, numbered blocks with areas, not unlabelled remnants: 0.3 m reserve, residential reserve (held for a future connection or lot addition; observed 0.003 to 0.07 ha), walkway (observed 3 to 6 m wide, 0.02 to 0.06 ha), road widening, daylight or sight triangle where conveyed, future development, access, and "walkway and servicing". The sample had about 5 residual blocks under 0.1 ha per plan on plans of 40 lots or more. Every such block has frontage on a public street (or a public walkway to one); a piece with none is never labelled a block, it goes back through the fallback order under *Leftovers*. They take their number from the numbering convention setting (section 11.5) and appear in the land use schedule. A lot is never created from a piece under the ruleset's minimum area.
9. **Pie lots on bulbs and courts.** Frontage on the arc or chord at the street line (the draft plan labels the arc length at the street line) widening toward the rear (observed 15 m at the arc widening to 19 to 30 m); the by-law frontage keeps its own measure (800.50(445) for Toronto). Lots on a bulb: observed 6 to 10.
10. **Lot line roles** (section 4.5) are assigned to every lot before the yards and envelopes of step 6 are placed; a corner lot's flankage and a second front come from the roles.

**Regular rows** (December 2026, `LotInput.regular`, *Regular lot rows* in the Housing mix panel). On for new projects; a saved project keeps its lots until the person switches it on. One kind of home runs along a block face for at least the design run length, and to its end where what is left would be a short run. Its lots all take one width: the target width plus a whole number of width steps, the longest runs going up a step first. The two end lots, or the corner lot where only one end is a corner, take the width left over, up to `design.lot.maxWidthFactor`. A side line that lands where the street line turns moves along to stand square, and so does a townhouse wall that would lean against the rest of its row. A row that does not pass the gate this way is divided evenly, as before. The lot rules, the gate and the mix target do not change. A semi-detached lot left alone beside a detached one is divided again with it, into two detached lots or one pair. The run length and width step are suggestions (OPEN_QUESTIONS Y67). On layouts of short cul-de-sacs a run of one kind can take a whole face, so the mix leans to detached houses and there are fewer lots than with varied rows (Sample suburb 137, not 146).

**When the search stops.** The search for lots on street land left in a block stops after `SEARCH_TRIALS` trial lots with nothing found, so a tapering block no longer holds up the plan. Land left is shown as before.

**A wide lot its own kind cannot divide** is cut into a whole row of another kind where one passes the gate, with the mix target set aside: land too shallow for a detached house may still hold townhouses.

How v1 does steps 1 to 5 (design decisions; none of these numbers is a by-law value):

- **Frontage chains.** Each block's street frontage is split into chains at street corners: a single bend of 60 degrees or more, or a curve tighter than half a lot depth. Gentler curves (a court's bulb, a crescent) stay in one chain, so pie lots run continuously from the stem round the bulb.
- **Bands and depth.** Each chain owns the land its frontage normals reach, the chain with the longest nearly straight run first (so a long court stem takes its junction corner and a short stem that opens straight into its bulb leaves the corner to the street it meets). A normal stops at the medial line, the locus equidistant from frontage facing it across the block, so a block shallower than two lot depths is split down its middle. Where the facing street is further than two maximum depths away, the rear tapers back to the target depth (`lotDepth`, a design default) and the interior is left as one labelled block. Where nothing faces the frontage but the site boundary is within the maximum depth, the lots run back to the boundary instead of stopping at the target depth, so no strip of back land is left along the edge. Bands shallower on average than half the target depth (a sliver between two court stems) get no lots. On a block with curved frontage the normals are also taken every 4 m of arc length along straight runs (a fixed lattice, so a band and the lots cut from it share rear points), so the rear follows the medial line where a turning circle bulges into the block; between straight streets the lattice would add only vertices, whose rounding leaves crumbs. Edges under 0.1 mm are dropped before chains are found, so the micro-edge where a stem meets its bulb does not split a chain, and a corner whose net turn over half a lot depth either side is under 60 degrees (a stem opening into its bulb) is not a corner. That bend is a **pinch** (Phase 7c): the curb return turns toward the block by 30 degrees or more (`PINCH_TURN`, a geometric setting) and the circle turns back about as far. Radial side lines would converge there, so the side lines through the curb return, and on round the circle until they stop converging, are kept square to the stem (the side with the longer straight run). That stretch is laid out on its own by its width square to those lines, so the stem's last lot keeps its width to the rear and the pie lots start where the rays diverge.
- **Corners.** The first chain at a corner takes it: its corner lot is widened by the flanking street setback less the interior side yard (from the ruleset, where it has one), and the chain across the corner starts where its normals clear that lot.
- **Side lot lines** run along the frontage normal (radial on arcs). Lots are spaced along the setback line and the remainder spread evenly. A lot that misses a minimum (frontage is the chord at the setback, 800.50(445)) or a shape rule (street frontage, width along the depth, smallest angle, compactness) is first reshaped: widened by taking width from the lots along the whole run, nearest first, as long as none of them then fails; given the free land between its own side lines carried on past its rear; or cut back by a straight rear line square to its centreline. Only if all of that fails is it merged with a neighbour, and a lot that would still fail when merged is left out (its land joins the leftover) rather than spoiling its neighbour. Shape is read twice, with the rear as the boundary between the side lot lines and as the boundary farthest from the front lot line, and the worse reading counts, so a lot that flares and then tapers to a point fails. A lot deeper than `maxDepthRatio` times its width (a design default) is widened the same way where its neighbours can spare it. Before a short lot is merged in a run of more than three, one lot is taken out of the run and its width spread over the rest, kept only if fewer lots then fall short. The frontage a lot reports never exceeds the 800.50(445) reading of the lot as drawn (each run of its boundary on the right-of-way as a front lot line, the far side as rear, the chord at the setback), and where that reading sets the frontage or agrees with the chain reading (within 0.5%), the shape rules are read on those lot lines too. Lot line roles (front, second front, exterior side, interior side, rear) are assigned by one function, `lotLineRoles`, which the envelope uses, so a user override can replace it later.
- **Drawing.** Each side lot line is drawn as one edge: straight-through vertices left by the boolean operations are dropped, and the same point moves in every neighbour so edges stay shared. Corners on the block outline go to the micron lattice point nearest it. A lot that took in a hairline left between lots backing onto each other keeps its vertices, since they are its neighbours' corners. Crumbs and hairlines of the boolean cutting join the lot or block beside them (bridging a lattice gap where need be), so the partition stays exact; a fold that the union loses (its outline runs straight over a crumb a lattice step wide) does not count as a fold. Lots whose outline moved are measured again as drawn.
- **Leftovers.** Pieces with enough frontage get a second pass. Land left behind a row of lots within the maximum depth is then spread over the lots it lies behind: each takes what lies between its own side lines carried on, if it still complies and keeps its depth ratio, and is not marked merged; a share that would cut a sliver off the land left behind is not taken. Pieces below the minimum lot area fold into a touching lot (a corner lot first, then one that takes the piece without a hairline tail) if it still complies, gains no second street, stays within the maximum depth and grows by no more than half; a piece of real size that would hang a hairline tail off the lot is not taken. A piece over 1 m² that no lot can take within its growth limit may still join one that keeps every rule. Taking in a sliver under 1 m², or leftover land of under a tenth of the lot's own area (`FOLD_MERGE_SHARE`, a reporting setting, Phase 7c), is not a merge. The rest are labelled: a *park block* (open to a public street for `accessWidth`, or joined to one by a public walkway block; a piece with no public access is never a park, 22.1; and at least 85% of it within `parkMinWidth`), a *walkway block* (joining two street frontages, at least `walkwayMinWidth` wide), or a *block held for future development* on a public street. No piece is left without frontage or a public purpose: a piece the steps above cannot place goes, in order, (1) into a lot that keeps every rule, (2) split among the lots beside it along their side lines carried on, (3) to lots whose side lines shift to take it, (4) to a lot of its own if it touches a street and is big enough, (5) into a touching park or open space block, and (6) last, to a numbered block only if it has frontage; failing all of these, the lot beside it gives up its land and the two become a block on the street (one lot fewer). **Phase 7e: leftover land always goes to lots.** A piece that is not street, a park or walkway block meeting its rules, or a reserved or cluster open space block is folded into the lots beside it, each taking what lies between its side lot lines carried on, even where that makes a lot larger than the rest (an oversized regular lot beats a leftover piece). Where a fold would break a lot's shape, the whole run beside the piece is cut again across the run and the piece together (`recut`), each lot between its own side lines carried on, so the run keeps straight side lines and one rear line. Then, in order: a join that keeps the lot within the working gate; and last, a join to the lot sharing the longest line with the piece wherever that lot keeps every lot rule, even if it gains a second street line (a through lot) or a bend the gate then reports. A park or walkway block of leftover land that no longer meets its rules after these passes is reported as land left out, never as a park. After the folds, shared lines are squared off (`regularise`): a corner on a line two lots share, away from the street and any third lot, is dropped from both outlines (the small triangle changes hands); a bent shared line is replaced by its chord; and a notch is cut back along its own edges carried on, each only where both lots still pass and the faults fall. Hairlines and crumbs of the boolean cutting join the lot or block beside them, across a lattice gap if need be, so the partition stays exact; a block that reaches a street only through a spike of no width does not count as fronting. `OpenSpaceParams` holds these widths (defaults 20 m, 6 m and 6 m; design parameters logged in rulesets/OPEN_QUESTIONS.md).
- **Validity gate** (`src/generators/lots/validity.ts`). Every result must have no orphan piece; every lot meeting its frontage, area and shape rules; no jagged side or rear lot line (no more than `maxTurns` turns of over `jagTurnDeg` degrees, after simplifying within `jagTolerance`; design defaults 4, 20 degrees and 0.5 m, OPEN_QUESTIONS Y15); and no hairline block (mean width under `thinWidth`, 0.1 m). A lot that fails gives its land to its neighbours, each taking it only within every rule, or the land is held as a block on the street: one lot fewer, never an invalid lot. The gate runs after the leftovers are settled, again after the side lot lines are straightened, and again after the last clean-up (lattice overlaps cut, gaps filled, spikes dropped, lots measured again), until it holds. Lot counts may come down; the plan metrics report each drop with its reason.
- **Phase 8 cutter (December 2026; it replaces the bands, corners, side lot line and leftover passes above, which cut first and then repaired).** It follows the skeleton method of Vanegas et al. (Eurographics 2012, see section 17 and NOTICE). Every candidate lot passes the full gate before it is kept. No repair pass follows.
  - *Chains.* A block's frontage is split at a vertex turning 20 degrees or more (`vertexTurn`), or at a bend whose vertices sit within the arc of the convex radius. Two right-angle corners at the ends of a short side are two corners, not one turning circle. Reflex corners do not split a chain.
  - *Cells.* Each chain owns the land nearest it (`cells.ts`). This is a Voronoi of 1 m samples, which is the straight skeleton on a convex block, cut at the deepest lot. So a block between two streets has one shared rear line down its middle. A chain whose cell is shallower than the minimum lot depth, or shorter than a lot, is dissolved and its land goes to its neighbours. The corner square goes to the longer chain. Where the corner square cannot be cut (a curved street, or a foot beyond the lot depth) and the line between the two cells is more than 15 degrees off square to either street, it is turned square to one street 2 m past the corner and the lot on the other street takes the wedge, as the first lot round a turning circle does. The lines between strips are then straightened where the partition still holds, and edges under 1 m are collapsed.
  - *Division.* Each strip (`cutter.ts`) is divided at stations of equal area, weighted by typology width. Each station is then held so that every lot keeps its typology width (plus corner widening) at the setback, and the driveway length (`design.lot.drivewayFrontage`) along the street outside the curb returns. That second measure matters at a reflex corner, where the setback line is much longer than the street. Side lot lines run along the frontage normal.
  - *Gate per candidate.* A lot that fails is widened 1 m from the run's spare frontage and the division is tried again. A neighbour pair over the area ratio is evened. After the tries run out, the run takes one lot fewer. A run whose lots would be more than twice their typology width (`design.lot.maxWidthFactor`) is left open. An end at a street corner or the end of a frontage may be left out as open land of at least the access width, never between lots. A long strip that no division passes is halved, up to 6 times, while each half still holds two lots. A part that no division passes stays open land on its street. Lots either side of a split must still meet the area ratio.
  - *Knuckle lots.* A lot over a reflex corner of its street takes the corner land behind it. It is exempt from the area ratio and the depth ratio, as corner lots are (OPEN_QUESTIONS Y19).
  - *Leftovers.* Land left by the strips that could be a park, walkway or landscape block, and fronts a street, is marked as such and has no use until the person gives it one (6.21). A hairline crumb of the boolean lattice joins the piece it touches. Landlocked land joins a lot beside it that still passes the whole gate and grows by no more than 0.4 of the area allowance; then an end lot within the end-lot area target (2.5 times). Land still landlocked behind several lots is shared among them: the side lot lines they share are carried on into it and each lot takes what lies between its own. A lot that takes such land at a site corner and then exceeds the neighbour area ratio is a pocket lot: it is exempt from the ratio but stays within the end-lot target of its typology's median area (OPEN_QUESTIONS Y19). Crumbs under 1e-4 m² that nothing can take are dropped.
  - *Checks added to the gate:* side lot lines within 15 degrees of square (C); depth per frontage at most 6 (D); same-typology neighbours within 1.5 times in area, and at most 3 lots behind a lot (E); through lots at most 5% of lots (F); driveway length clear of the curb return (G); a point 3 m inside every lot for its label (K); wedge lots, whose two frontages are neither parallel nor meeting at 60 degrees or more. Determinism (L) is a test.
  - *Quality report* (`quality.ts`): pass or fail against targets from a study of registered final plans (OPEN_QUESTIONS Y20). Not a gate.
- **Phase 9 (December 2026): leftover frontage to lots, large lots split, block depth advisory.**
  - *Strip depth.* A strip's lot depth is the median length of the side lines cut at five stations, not its area over its frontage, so a fan of pie lots at a bulb is not read as deep and given wide lots.
  - *Width menu.* A strip takes runs of one typology, each of at least `design.quality.runMin` lots (3) where the strip allows, the typology furthest behind its mix target first, so a block face keeps a short width menu. The site mix stays within `design.quality.mixGap` (5 points).
  - *Leftover frontage to lots.* Open land the strips leave on a street, with at least the smallest minimum frontage and area in the mix, becomes a lot where a legal lot fits: as drawn; else cut square to its street at both ends of its frontage, with a straight rear line, what is left over joining open land or a lot beside it; else re-divided with the lot beside it by a side line square to the street; else joined to that lot within 2.5 times the median area (a pocket lot). Every lot made passes the whole gate, and none brings a fabric fault on itself or its neighbours. Only then is land left open. Conservation land and open space reserved before the streets are never lotted.
  - *Large lots split.* A lot with twice the minimum frontage and area of its typology is cut in two, square to its street, where both halves pass the whole gate. (27, A4, replaces tests against the whole plan's median with each type's preferred size; not built.) One so large that its halves would still stand over the lots beside them is cut at once into the number nearest its typology's typical area. The split runs again at the end, since grouping and leftover land can make a large lot. Semi-detached and townhouse lots split into lots that stand alone.
  - *Block depth advisory* (`blockDepth.ts`, `design.block.depth`). Streets the person drew are never moved. Each block face is read along rays square to it; a ray ends at the block's edge, or halfway to another street that faces it across the block. A face whose median depth is off two lot depths (between streets) or one lot depth (to the site boundary) by more than `design.block.depthTolerance` (3 m), or past the maximum lot depth, is reported with the depth it has, the depth it needs and how far the street would move; so is a face whose depth runs off that band along part of it (a wedge between streets that are not parallel). Advisory only.
  - *Park land in the land budget.* Park blocks the street layout reserved or the lot fabric laid out now count as park land in the yield (`parkland.providedM2`); landscape strips, walkways and conservation blocks do not. Before, park land read 0 on every proposed layout, so the parkland check always failed.
- **Cutter redesign, Step 0 (December 2026): failure census.** The decision and step plan are in `docs/proposals/decision.md`. Before the cutter changes, every shortfall on the 11 measurement sites is classed by cause (`failureCensus` in `test/fabricChecks.ts`, pinned in `fixtures/failure-census.json`, made by `npm run census`): *run* (land deep enough for a lot along one street that the cutter failed to divide), *depth* (shallower than the least lot depth: front setback, the gate's building depth and rear setback, 25.5 m on every site), *corner* (frontage turning 60 degrees or more), *other*, *landlocked* (no frontage, no public use) and *split* (a lot with room for two). Depth is the median of rays square to the street. Lot-sized street land the cutter cannot divide is shown red as unresolved, never passed off as a park, so the plan metrics hold orphans and back land at today's counts, with 0 still the target.
  - *The census:* 23 splittable lots, 9 depth pieces, 9 landlocked pieces, 1 corner piece and 1 run piece; 1,361 lots over the 11 sites. Pieces 17 to 21 m deep that looked like run failures are depth failures against the 25.5 m least depth. So the cutter's share is the splittable lots and the run and corner pieces; the depth and most landlocked pieces belong to the street layout (Step 6).
  - *After the Step 0 fixes* (docs/proposals/step0-review-process.md): 23 splittable lots, 12 depth pieces, 7 other, 6 run, 2 corner and no landlocked piece; 1,359 lots. Land a re-cut lost is now accounted for; every merge keeps the shape rule's smallest angle (the gate spares a lot's rear point, the shape rule does not); a park behind a street neck too narrow for a lot and the park's access stays a park; and no cut leaves land behind the lots with no way in unless it joins an open space block beside it (`LotInput.openNeighbours`), so such land stays on the street, shown red, instead of becoming an orphan. Red land rose where land had been lost or hidden behind lots, most on the rectangle (22%) and trapezoid (13%) sites, whose deep land behind narrow necks is the street layout's to fix.
  - *Splittable, refined (decision.md, Step 1):* a lot counts as splittable only if its halves keep the design depth ratio and the oversized-lot split did not refuse it (`Lot.splitRefused`: no cut tried gave two lots that pass the gate). On that measure there are 0 splittable lots and 23 potentially splittable ones, which stay single lots.
  - *Wedge blocks (decided 2026-12-22).* A block between two converging streets takes through lots where it is too shallow for two rows: the houses front one street and the rear lot line on the other street is a fence. The tip, where the streets meet at a sharp angle, could be a parkette; since 28 December 2026 Plot suggests it and the person decides (6.21).
  - *No leftover street land (decided 2026-12-22).* Using the land comes before the generator's own size and shape targets. After every other step, street land no lot could be cut from joins a lot beside it, the one it shares the longest line with first. The joined lot is measured again on its final outline, since a strip along a side street makes it a corner lot with other requirements; it must meet every by-law rule and hold a building inside its setbacks, or the next neighbour is tried. The lot is marked for review (`Lot.review`, a dashed outline and a "TO REVIEW" count in the ledger); the gate still lists its own shape faults, tagged as review, and counts every other fault as before. A by-law minimum never gives way in strict mode. Land that would make a strip under 1 m wide in the lot (a hairline along the street in front of a neighbour) is not joined. Two kinds of land stay red: a piece no neighbour can take that way, and a piece the size of two or more typical lots, which is undivided land for the cutter or the street layout to fix, not an oversized lot. Over the 11 sites: 8 lots for review and 10 red pieces, 8 of them over 1,300 m².
  - *Groups (option `keepGroups`, on by default since 2026-12-21; `false` turns it off; OPEN_QUESTIONS Open item 16):* a semi-detached lot with no partner across a side line, or a townhouse row shorter than its least units per row, is rebuilt as detached or merged into a touching lot, each step held to the gate and the evenness check. A lot neither fixes stays a lot with status `action` and a `lot.group.units` violation (decided 2026-12-21): drawn with a red outline and cross-hatch, counted apart in the ledger ("TO FIX"), faulted by the gate, and listed for the person's action (Phase 13). It is never turned into open land or counted as a pass.
  - *Bends and turning circles (December 2026; OPEN_QUESTIONS Y38):* homes in a townhouse row share walls, so a row stands only where the side lot lines between its homes are within `design.lot.sharedWallTurn` of parallel. A street that bends is divided with rows on its straight stretches and other homes on the bend, and again with detached houses alone, which are kept where they make as many lots. Detached and semi-detached homes without townhouses are used where they make more lots than the mix. Neither may take the site mix further from its target. More lots on a bend can leave land behind them, so a block left with bad land is also divided with the mix on its bends and with detached houses on them, and the best way is kept. Where townhouses are the only type asked for, rows still go round the bend and the design review names them. The mix is made up on the streets cut after it. The 11 test sites went from 1,515 lots to 1,518, and from 20 townhouses on splayed lots to none.
- **Plan metrics** (test/app/plan-metrics.test.ts): lots per site, share of merged lots (counted now, and as before Phase 7c, when any fold over a sliver marked a lot merged), back land (blocks that are not a park, walkway or conservation block, including blocks held for future development) as a share of the site, orphan pieces (none allowed), the validity gate, red remnants over 1 m², and lots over 1.6 times the median area for their typology (bulb pie lots aside). Targets for the Sample suburb: at least 167 lots (175 ideally), under 5% merged, under 2% back land; the test holds today's results so a change that makes the plan worse fails. Results after Phase 7a, after the Phase 7c access-bound network (the same lot generator on the new streets; the sketched Sample suburb streets do not change), and after the Phase 7c lot changes (December 2026). Each cell is lots / merged / back land / red remnants over 1 m² / lots over 1.6x median:

| Site | After 7a | 7c: access-bound streets | 7c: lot changes | 7d: validity gate, perimeter grid, conservation cluster | 7e: leftovers to lots, shape gate | 8: cutter, gate per lot |
|---|---|---|---|---|---|---|
| Sample suburb (sample streets) | 171 / 20.5% / 3.2% / 19 / 1 | 171 / 20.5% / 3.2% / 19 / 1 | 174 / 9.8% / 2.6% / 21 / 3 | 163 / 6.7% (8%) / 7.1% / 0 / 2 | 162 / 6.8% (34%) / 0% / 0 / 5 | 123 / 0% (0%) / 0% / 0 / 0 |
| curvilinear-site, hierarchy (the Sample suburb proposed) | 178 / 18% / 3.1% / 14 / 3 | 168 / 16.7% / 3.6% / 18 / 3 | 182 / 8.8% / 2.8% / 22 / 3 | 173 / 3.5% (7.5%) / 6.2% / 0 / 2 | 172 / 3.5% (26%) / 0% / 0 / 4 | 123 / 0% (0%) / 0% / 0 / 0 |
| curvilinear-l-site, hierarchy | 127 / 10.2% / 5.4% / 9 / 5 | 124 / 13.7% / 3.6% / 8 / 3 | 130 / 10% / 5.5% / 12 / 4 | 117 / 5.1% (6%) / 9.3% / 0 / 3 | 117 / 5.1% (20.5%) / 0% / 0 / 6 | 82 / 6.1% (6.1%) / 0% / 0 / 2 |
| curvilinear-narrow-site | 117 / 0% / 0% / 0 / 0 | 116 / 0.9% / 0% / 0 / 1 | 116 / 0.9% / 0% / 0 / 1 | 114 / 0.9% (0.9%) / 0.8% / 0 / 1 | 114 / 0.9% (2.6%) / 0% / 0 / 3 | 114 / 0% (0%) / 0% / 0 / 0 |
| 10 ha site, hierarchy | 166 / 7.2% / 0.6% / 7 / 11 | 166 / 7.2% / 0.6% / 7 / 11 | 164 / 5.5% / 0.6% / 6 / 14 | 158 / 2.5% (3.2%) / 3.3% / 0 / 14 | 158 / 2.5% (12.7%) / 0% / 0 / 23 | 135 / 0% (0%) / 0% / 0 / 21 |
| 10 ha site, grid | 185 / 8.6% / 0% / 1 / 6 | 184 / 9.8% / 0.8% / 13 / 6 | 184 / 8.7% / 0.8% / 13 / 6 | 192 / 0.5% (3.1%) / 0.4% / 0 / 7 | 192 / 0.5% (3.6%) / 0% / 0 / 8 | 185 / 0% (0%) / 0% / 0 / 11 |
| 10 ha site, cluster | 113 / 5.3% / 0.1% / 5 / 3 | 75 / 0% / 4.3% / 1 / 1 | 75 / 0% / 4.3% / 1 / 1 | 84 / 6% (7.1%) / 3.2% / 0 / 0 (conservation) | 83 / 6% (19.3%) / 0% / 0 / 2 (conservation) | 62 / 0% (0%) / 0% / 0 / 0 (conservation) |
| Sample suburb, grid | 195 / 8.2% / 2.2% / 21 / 12 | 181 / 11.6% / 6.3% / 10 / 1 | 189 / 7.9% / 10% / 16 / 3 | 197 / 1.5% (2%) / 1.2% / 0 / 11 | 197 / 1.5% (4.1%) / 0.6% / 0 / 11 | 178 / 0% (0%) / 0% / 0 / 10 |
| Sample suburb, cluster | 118 / 11% / 0.7% / 5 / 3 | 85 / 10.6% / 1.4% / 5 / 4 | 87 / 6.9% / 1.4% / 6 / 2 | 95 / 2.1% (5.3%) / 2.9% / 0 / 3 (conservation) | 95 / 2.1% (21.1%) / 0% / 0 / 4 (conservation) | 61 / 0% (0%) / 0% / 0 / 0 (conservation) |

Phase 9 lot counts (December 2026; the table's last column is Phase 8): Sample suburb 138, curvilinear-site 143, curvilinear-l-site 90, curvilinear-narrow-site 114, 10 ha hierarchy 127, 10 ha grid 182, 10 ha cluster 67, Sample suburb grid 176, Sample suburb cluster 66. Back land 0, orphans 0 and no hard gate fault on every row; the plan metrics bound the lot-sized open land and splittable lots still left (target 0).

Phase 7e (last column): back land is 0 on every site but the grid style on the Sample suburb, which keeps three pieces (a triangle at the west corner below lot 1 and two slivers at the east row ends beside lots 47 and 103) that no lot can take within its rules. Merged as counted before Phase 7c rose because every lot that took leftover land counts; over-1.6x lots rose where leftover land went to lots (the 10 ha hierarchy most). Shape and form faults remain and are bounded in the test (counted per fault, a lot can carry several): 220 on the Sample suburb, 184 on the curvilinear site, 35 on the 10 ha grid; most are micro-edges under 1 m, envelopes that cannot hold the building rectangle, and lots over the corner budget. In the 7d column: In the last column merged is shown as counted now, then (in brackets) as counted before Phase 7c, and every site has no orphan piece and passes the validity gate. The perimeter grid meets its targets (at least 185 lots on the 10 ha site and 195 on the Sample suburb, back land under 2.5%). Back land rose on the curvilinear sites because pieces that were orphans or red remnants are now blocks held for future development on a street, which count as back land; the Sample suburb lot count (163, target 167) and its merged (target under 5%) and back land (target under 2%) targets are not met. Earlier: the access-bound network costs lots where streets used to run to the boundary: cluster courts no longer reach across the landscape edge, and the grid stops at its outer streets, leaving land beyond the outer rows deeper than the maximum lot depth as back land. On the Sample suburb the lot count target is met (174), and merged lots and back land are down by half, but the merged (under 5%), back land (under 2%) and red remnant (none over 1 m²) targets are still not met. What is left: lots on the very short court stems on the south side of the sketched streets, wedges at the site edge where two pie lot fans meet beyond the maximum lot depth, and slivers on the medial line between a stem's band and its pie lots.

**Other divisions of a block (December 2026).** Where the usual sharing of a block among its streets leaves bad land, or lots for the person to settle, Plot also tries the shorter street taking the corners and, on a block with few streets, each street in turn fronting no lots of its own. Each is cut quickly first and only the best is finished. The one with the most lots, less wasted land and faults between lots, is kept.

**Deep street land with a tail (December 2026).** Where land left on a street is legal as a lot but for its depth, or for a thin spur behind the lots beside it, it is cut where a neighbour's lot line carries on across it: the front is a lot, and the rest joins the lot it touches, if that lot has no more faults with it than without.

**Shared rear lines (December 2026).** Lots stop at the land's real rear boundary, not at a fixed depth, wherever a fixed depth would leave land nobody can use.

- *Rows.* Where land is still left over, the block is cut once more with each re-cut row's rear line moved back over land too shallow for a row of its own, up to the deepest a lot may run. It is kept where it scores better.
- *Side lines drawn afresh* (`relineate`). A piece no lot could be cut from is divided together with up to three lots beside it. Side lines start at points along the street and each ends wherever on the true rear boundary suits it, within the side line angle limit; the best set is a shortest path over those end points. The lots use the land up, every lot passes the whole gate, and none is lost.
- *One piece each.* A lot that takes leftover land stays one piece once parts under a metre wide are set aside, and leftover areas held together only by a hairline are treated as separate land.
- *One street round both ends of a block.* Where the street in front of one row curls round the block to run behind the other, the block still takes two rows back to back: its depth is read behind the middle of the longest straight, and the line between the rows runs along the streets, not from corner to corner. A lot with a street at both ends has its house at its front street, so no driveway crosses a whole lot.
- *Down the middle.* A rear line from one side of a block to the other follows the block's true middle, within 3 m, so the rows differ in depth by at most about 6 m. It takes a few gentle bends, none sharp enough to notch a lot. One straight line near the middle is used only where it saves at least one lot, and one that strays further only where it saves three or clears land nobody can use.
- *Corner lots.* A corner lot too shallow for a house on one street fronts the other. An attached corner lot no house fits becomes a detached lot, the line beside it moving a little along the street.
- *Not solved by lot lines.* A site corner farther from every street than the deepest lot stays red: the streets have to reach it (section 6.3). **Changed by 27 (A2, C2):** the streets move first where they may; where they may not, the lots take the land.

### 7.5 Rear lanes

An option for blocks served by a public rear lane, as several of the sampled draft plans show (rear-lane townhouse rows, and detached and semi-detached lots with lane garages).

- **Setting.** Off by default. On per block, or for the whole layout, and offered first on the grid style (section 6.1), where lanes fit naturally; a curvilinear or crescent block takes a lane only where it is long and straight enough for one. The lane's right-of-way and pavement come from the road class `rear-lane` in the engineering ruleset (Toronto DIPS: 6.0 m right-of-way, 6.0 m pavement, no sidewalk); with no such class loaded the option is offered with a user-entered width labelled "User input".
- **Geometry.** The lane runs along the block's medial line, so block depth becomes two lot depths plus the lane right-of-way (the existing 6.2 assisted-generation rule). Both ends connect to a street; a lane that cannot reach a street at both ends is not placed unless the ruleset allows a dead-end lane and supplies its turning or length limit. Lane intersections take the curb return and sight treatment for the lane and street class pair from the ruleset (section 6.1), where it has one.
- **Lots on both sides, always (user, December 2026).** A lane runs between two rows of lots that both back onto it. A lane behind a single row, along the edge of the site, was tried and taken out: it is a road with homes on one side only and it leaves odd pieces where it meets the entrance. The single row round the edge of a site keeps its garages at the street. The one exception is a lane beside a block or park the person placed: it has lots on one side and that block on the other. A lane one lot back from a road outside that homes face (6.13) has lots on both sides, and stops short of that road.
- **A lot off the lane costs something.** When ways of dividing a block are compared, a lot beside a rear lane that does not reach it counts as half a lot lost.
- **Thin points.** A thin point of land, under 30 m², left where a lot line meets the rounded corner of a fixed block becomes landscape.
- **Round a fixed block (December 2026, `src/principles/laneNetwork.ts`).** A lane down the middle of a street block would run into a block fixed inside it. There, lanes are laid beside the fixed block, or one lot depth behind a street, from a street to a street or into another lane. Up to four are tried together. The set kept gives the most land in lots, those on a lane counting for more, less the land the lanes take, with a little more for a lane that reaches a park. No lane may leave a strip that no lot can use, unless the strip is beside the fixed block, which can then take it in. **Lanes meet streets only** is a setting, off by default: on, no lane ends at another. One guideline asks for it (Clarington, Brookhill Urban Design Guidelines, section 2.4.5, item 3: "Rear Lanes must abut a public road and shall not immediately connect to another Rear Lane"). A single lane may still turn a corner.
- **Streets and lanes together (December 2026).** In the Grid style, where a neighbourhood has one main street (6.12), streets are tried both at the spacing two lots and a lane want and at a plain two-lot spacing. Each layout is read with the best lanes its blocks can take, and with how its streets meet and climb. The better one is used.
- **Street layout and lot cutter.** The grid spaces its streets for lanes: two lots about 33 m deep (never under 31) and the lane, the edge row giving up to 15% of its depth so the rows come out whole. Where the lane or street widths leave no whole number of rows one way, the rows run the other way, unless the person set the grid's bearing; where neither works the layout says so. The lot cutter is given the lanes: a line along one is marked from the first cut, a lot there is judged by whether a lane home stands on it, and it needs no room for a driveway at the street. The other layout styles are not yet spaced for lanes, so their blocks are mostly too shallow and say so.
- **Lots.** Lots front the street and back onto the lane. The lane-side line takes the role *rear* with the rear yard to a lane from the zoning ruleset where it differs from the ordinary rear yard; every garage is a building of its own that opens straight onto the lane, so the lot has no driveway at all, front or back, and no garage in the house. A corner lot keeps its flankage on the street, not the lane. Typologies: rear-lane townhouse (section 7.1), and lane-served detached and semi-detached variants with their own widths. Observed defaults, not standards: lane 6 to 7.5 m; rear-lane townhouse unit 6.05 to 6.5 m wide and 24 to 28 m deep.
- **Reporting.** Lanes are public right-of-way: they appear in the land use schedule as a road row with width and length, count in road area, and are drawn and labelled on the draft plan sheet like other streets. A lane is not frontage for a lot's by-law frontage and is not public access for a park (section 22.1) unless the ruleset says otherwise.
- **Checks only where a ruleset supplies the value:** maximum lane length, lane spacing from intersections, waste collection and fire access by lane. Otherwise each is listed as "not checked: no standard loaded".

### 7.6 Houses on lots (December 2026)

A lot is only good if an ordinary house fits it. Plot puts a house, garage and driveway on every detached, semi-detached and street townhouse lot (`principles/houses.ts`).

- **Plans, not shapes.** Builders bring a few plans to each lot width and repeat them, so a lot takes a plan from a short list for its type (`principles/houseModels.json`): five detached, three semi-detached, three townhouse. A house is always rectangular with a step or two. It is never bent to follow a slanted lot line, and a deeper lot gets a deeper yard, not a deeper house.
- **A wide library, a short list per plan.** A builder brings a few plans to a site. So each lot type takes at most three house widths (two for attached homes), chosen from the library to waste the least room across its lots, with up to four plans at the most common width and two at the others: the ones that fit most of those lots. A lot none of these fits takes any other house in the library. **A house on every lot comes before a short list.**
- **The lot cutter knows about houses.** When it compares ways to divide a block, a lot no house in the library fits counts as a whole lot lost (`takesHouse`). One that is still left is marked for review with that reason. Where such a lot, or one held for the person, opens to a street and is wide enough to use, the lot details offer to make it a parkette; it then counts as parkland. Plot offers this and never does it alone, so weak lots are not passed off as parks.
- **Sizes.** A detached house is the widest listed plan between the by-law side yards where the house begins, so a lot that fans out takes an ordinary house. Its depth, wall to wall with the porch left out, stays in the range read from 71 builder plans for that type and width (`depthRange`). Roof outlines, as in open data, are deeper: they take in the porch and eaves. A lot too shallow for any of these takes a short plan and is listed.
- **Parts.** Garage against one side, porch (1.5 to 1.8 m deep) and entrance beside it, level with the garage door or ahead of it. Each house carries its storeys, main floor without the garage, and an estimate of its floor area.
- **The by-law first.** The house stays inside the lot's envelope (yards, building length, easements) and under the lot coverage of the ruleset. Everything else is a design default (`plot-design-defaults/houses.json`, OPEN_QUESTIONS Y37).
- **Siting.** The house stands square to the street at the front yard, and moves back up to 3 m where that lets it fit. The garage is on one side with the entrance beside it, its door at least 6 m from the lot line. Neighbours are mirrored so driveways pair up. A corner garage is on the side away from the other street, and where the house is wide enough its entrance is in a porch cut into the wall facing that street. Attached homes stand on their shared wall and share a plan.
- **A semi-detached house is one building (built 2026-12-26).** Its two halves are placed together (`standPair`): one plan mirrored, one width, fronts in line, the shared wall on the lot line between them, garages together at that wall or, where the driveways cannot reach the street from there, at the two outer sides. On lots that fan out at a bend or a turning circle the house stands along the shared line, not each half along its own lot. Where no house can stand across the line, the lot cutter makes the two lots detached if they pass as detached (`takesPair`); if not, the design review lists them. A half left without a partner, because the lot beside it was joined or divided again, is paired with another such lot, made detached, or divided again with the detached lot beside it (`pairLoose`). A townhouse between two others fills its lot from wall to wall, and an end townhouse moves back only where it gains more in width than it gives up in front, so a row keeps its front line.
- **Variety.** Neighbours take turns through the short list. The same plan with the same front (A, B, C) is not repeated within 45 m; where a fourth front would be needed the lot takes its other plan, and if it has none the design review lists it. So does the same house more than three times in ten.
- **What it tells the person.** The lot card gives the house size, or says no plan fits. The lot details have a siting plan (`principles/siting.ts`): the house, garage, porch, driveway and door on the lot, its label (`Lot 34 | 9.5-1 | Elev B | REV | 2-car R | 9.5 x 15.2`, REV for a garage on the right) and each distance to the lot lines beside the yard needed. The design review lists the lots no plan fits, the shallow lots that take a short plan, and the attached homes whose side lot lines are not parallel. It is advice, not a violation.
- **Where it shows.** On the mock-up, with a switch in the legend. Lots and blocks share three levels of drawing, so a plan never mixes them: (1) areas and their labels; (2) from 1.8 pixels a metre, buildings, driveways, parking, walks and landscape; (3) from 3 pixels a metre, doors, single spaces and services. Never on a draft plan or a plan for registration, which show lots only.
- **Export.** The GIS export has a houses layer and a driveways layer, marked as concept.
- **Every driveway reaches a street (December 2026).** A house stands only where its driveway reaches the lot's own front line over the lot's own land: straight out from the garage door, or at an angle where the street turns a corner beside the lot. Where half of a semi-detached pair lands on such a corner and no house fits, the pair moves one lot along and a detached lot takes the corner. Tested on all 11 measurement sites.
- **On a rear lane (7.5).** A lot takes only a lane home: a house with no garage in it, a yard of at least 6 m, and a one- or two-car garage 0.5 m from the lane. There is no driveway. The siting plan gives the distance from the lane to the garage door and from the house to the garage. The design review lists any lot in a lane block that does not reach the lane.
- **House styles (built December 2026).** Three choices under Housing mix (`houseStyles` in `patterns/presets.json`) set lot widths, lot depths and lanes from measured places: measured suburb (Guelph), compact 2025 (one Oakville draft plan) and rear lanes (Cornell, on a grid). Each shows its source. Yards stay the by-law's, so a compact lot under a deep rear yard rule takes a shorter house. A typology with no measured width takes the by-law minimum. Tested on the 10 ha site: every style fills it with valid lots, and at least 97 in 100 take a house.
- **Back-to-back houses** are laid out as blocks (Phase 17), each home 6.4 m wide and 8.8 m deep, the size measured. Back-to-back lots on public streets are still to build.
- **Next:** the real house used in grading in place of the envelope. Tried December 2026 and held back: neighbours' houses end at different depths, so side access grades under the minimum went from 169 to 249 and shallow swales from 22 to 67 on the 10 ha sample until the lot grading allows for that.

### 7.4 Per-lot checks

Frontage, area, depth, every yard, coverage, landscaped open space, driveway width, parking per unit, corner sight triangle. Each lot gets a pass / flex / relief status, colour-coded.

Each lot reports the role of each line and the setback applied to it, so a user override of a role (section 4.5) is visible in the check.

---

## 8. Pattern presets

A preset bundles programs, typology mix, road style and principles into a one-click starting point that is then editable.

- **Conventional greenfield subdivision** (curvilinear, front-garage detached and semis)
- **Compact greenfield** (modified grid, rear-lane towns, mixed frontages)
- **Cluster / conservation subdivision** (smaller lots grouped, target % of site retained as common open space or natural area). When the form counts as achieved, and what follows, is in 27 (F)
- **TOD neighbourhood** (density gradient from a station point, mid-rise at the core, fine grid, reduced parking ratios)
- **Reurbanizing arterial / plaza redevelopment** (perimeter mid-rise, internal private streets, POPS, mid-block connections, surface parking phased out)
- **Infill townhouse site** (private road, POTL or condo blocks, visitor parking)

---

## 9. Planning principles as layout drivers

Principles are implemented as **constraints or scored objectives** that generators respect. Each has a weight slider and a visible metric. How weights are used in a search is in 27 (E).

| Principle | Implementation | Metric shown |
|---|---|---|
| Transit-oriented development | Density gradient by walking distance from station node; reduced parking rate zones | Units within 500 m / 800 m walk |
| Mid-block connections | Any street face over the max block length gets a pedestrian connection where one would lead somewhere | Max block length, % compliant |
| Active transportation | Path network continuity, connections to external trails, cycling facility on collectors | Intersection density, route directness ratio |
| Cluster development | Lot sizes reduced to preserve a target open space share | % site in common open space |
| Walkability to amenities | Distance from every lot to park, school block, commercial block | % lots within 400 m of a park |
| Parking minimization | Parking maxima, shared parking, phasing | Stalls per unit, surface parking area |

**Walkways** (December 2026, `src/principles/midblock.ts`) are placed for three reasons, in this order: from each pedestrian access point to a street or park; across street faces over the maximum block length, in as few even parts as fit; and from the end of a cul-de-sac to the next street or park, where that saves a long walk. A walkway always joins two places people walk to, never a bare site edge, and is short, near square and clear of corners (limits in `plot-design-defaults/walkways`, OPEN_QUESTIONS Y27). On a site whose streets are drawn as a neighbourhood the longest block is 200 m and the longest walkway 120 m, and a trail runs round each pond. They are cut before lots are drawn. A walkway is not a fire or service route.

Network metrics use a proper graph (pedestrian network built from sidewalks, paths and crossings), not straight-line distance.

**Street hierarchy.** The automatic layout builds out in order of preference: connected through streets that structure the site (from the access points, section 6.3, and to each other), then crescents to reach land left unserved, then cul-de-sac courts only to fill what remains; grid is a separate style. Every street keeps the band rule (two lot depths between parallel street lines, one lot depth against the site edge). Reserved park polygons are cut out first and fronted by a street (section 6.3, Layout styles; built in Phase 7a).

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

**The plan first, the paperwork on request.** Each formal view (draft plan, registered plan, site plan) opens as the drawing alone, with its legend and figures in the panel beside it. A "Full sheet" setting adds the title block, tables, certificates and notes. A plain plan carries no blanks to fill in, and exports with a scale bar, a north arrow and a line saying it is not a survey.

**Tools on every view.** A right-click, or press and hold, opens a short menu for what is under the pointer: zoom to it, copy its figures, change its use or street class, move or delete a block, add a block there, show it in another view, fit the plan. Measuring (M) snaps to corners, square to lines and along lines, and gives lengths, and an area when the shape is closed. Measuring never changes the plan.

### 11.1 Draft plan of subdivision output

Target the information a draft plan must show under **Planning Act s. 51(17)** (boundaries, lot and block layout and dimensions, street layout and widths, existing uses and features, adjacent land uses, services, etc.), plus a standard key plan and statistics table.

- Lots and blocks with frontage, depth and area labels; lot/block numbering.
- Street ROWs with widths, names (placeholders), centreline curve data (radius, arc length, chord).
- Daylight triangles, 0.3 m reserves, residential reserves and road widenings as **numbered blocks with areas** (section 11.5), and easements.
- Land use schedule table (lots, blocks, units, area, %), with the rows of section 11.5.
- Title block, north arrow, scale bar, owner's and surveyor's certificate placeholders, in the panel order of section 11.5.
- Sheet sizes, scale series, numbering conventions and colour option: section 11.5. Reference plan sheet and the registered plan control point table: section 11.6.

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

### 11.5 Draft plan sheet conventions

From the sample of 30 public draft plans (`research/plan-conventions.md`). The numbers below are observations used as defaults and options, not standards; municipal requirements go in rulesets. Build: Phase 10.

- **Sheet sizes.** ARCH D (24 x 36 in, 21 of 30), ARCH E (36 x 48 in), tabloid (11 x 17 in, for sites of about 0.2 to 14 ha) and **portrait** orientation, chosen from the site's aspect ratio (long narrow sites run portrait).
- **Scale series.** 1:250, 1:300, 1:400, 1:500, 1:750, 1:1000, 1:1250, 1:1500, 1:2000, 1:2500 (and 5000 for the registered sheet). The largest scale that fits is chosen; the ratio and a metric bar are always printed. Observed by site size: under 1 ha 1:250 to 1:500; 1 to 10 ha 1:750 to 1:2000; 10 to 40 ha 1:1500 to 1:2000; over 100 ha 1:2500.
- **Right-hand title column, top to bottom:** title and file number slot; legal description; owner's authorization (placeholder, never filled); surveyor's certificate placeholder; key plan; the Planning Act s. 51(17) information as a **lettered list a) to l)** with a short answer per item (the existing three-column checklist stays as the full form; the lettered list is the compact option); land use schedule; optional unit table; legend and notes; revision table and firm block. An optional municipal approval block (signature line, no text filled in) is offered for rural and mid-size city submissions. The seal and certificate boxes stay empty.
- **Land use schedule rows.** By use, with lot or block numbers, units, area in hectares to 2 or 3 decimals and an optional percent column: single detached **by frontage category**, semi-detached, street townhouse, rear-lane townhouse, back-to-back townhouse, live-work, apartment or mixed use, school, park, parkette or square, stormwater, natural heritage, walkway, road widening, residential reserve, 0.3 m reserve, future development, and **roads by ROW width with total length** ("17 m ROW (2,737 m)" and its area). A total row closes the table and checks against the sum of block areas.
- **Optional unit table (SDE).** Units by type with single detached equivalent factors when the ruleset provides them (observed on regional municipality sheets: detached 1.00, street townhouse 0.76 to 0.81, back-to-back 0.49). With no factors loaded the column is absent and says so.
- **Four numbering conventions** (a setting, replacing the boolean `blocksContinueLots`): (1) lots 1 to N and blocks continue the sequence (default, about two thirds of the sample); (2) lots 1 to N and blocks restart at 1; (3) lots numbered and blocks lettered; (4) blocks only, no lots (townhouse-only and large district plans). Blocks carry their use ("Block 45 Village Square 0.30 ha"), lots carry the number only, and townhouse blocks show the unit count in place of lot dimensions.
- **Numbered reserve, widening and daylight blocks.** Reserves (0.3 m and residential), road widenings, walkways and daylight triangles are real numbered blocks with an area, generated at street ends and along existing streets, and counted in the schedule, not only drawn strips. Their widths and sizes come from the ruleset or the user (section 21 gives how conveyed land is treated against lots).
- **Line types.** A **heavy dash-dot site boundary**, 0.7 to 1.0 mm (the observed norm; the draft style drew it continuous), lot lines 0.25 to 0.35, ROW 0.35 to 0.5, existing context 0.12 to 0.18 grey, contours 0.09 to 0.12; dashed for future ROW edges, easements, phase lines and setbacks (a dashed setback-from-limit line with a label).
- **Colour.** Monochrome print stays the default. A **coloured-by-use option** fills by use (low-density residential yellow, townhouses orange or tan, medium density pink or red, open space green, stormwater blue, natural heritage dark green, road grey) with a swatch legend.
- **Corner treatment table.** A note or table of sight triangle size and curb return by road class pair (values from the ruleset; section 6.3).

### 11.6 Reference plan sheet and the registered plan control table

- **Reference plan sheet type** (new, alongside the draft and registered plan sheets; Phase 10): a long-strip sheet with a **parts table** (Part, Lot or block, Concession or plan, PIN, area in hectares and, where wanted, acres, with a PIN cell merged across parts that share it), boxed part labels with area, a notes block (metric note, datum, combined scale factor note, bearing note), a monument legend, an optional detail inset at a larger scale, and empty deposit and surveyor certificate boxes. It describes conveyed blocks, widenings and easements so that the layout's proposed items (section 21.12) can be drawn as Parts. Plot never fills a certificate or registrar's box and the output is a planning-level draft, not a deposited plan.
- **Control point table on the registered plan sheet:** a table of control points with northing and easting (the user's entries or those read from a survey), the coordinate list of lettered plan points, the "to urban accuracy" and "coordinates cannot in themselves be used to re-establish corners" cautions as notes, and the combined scale factor note (section 4.7). Curve data as boxed call-outs as well as the table; block areas to 4 decimals of a hectare; lot areas not printed on the registered plan.

---

## 12. Out of scope for v1 (explicitly)

- Servicing design and final engineering. Preliminary grading, water balance and pond sizing are in scope (section 19).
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

Work asked for and not built that has no phase of its own is listed in `docs/proposals/planned-work.md`, with the current order of work. That order fits the neighbourhood work, the estimates and the interface between the phases below. It does not remove any of them.

Each phase ends with something usable. Do not start a phase until the previous one's acceptance criteria pass.

**Revised order (decided 2026-12-21, updated 2026-12-23 after an audit of this plan against the code).** Plot is meant to be worked by dragging: the person moves a block edge, a street or a lot line and sees what it does at once, with undo (section 24). Phase 16 and most of Phase 17 were built first. The generator is well advanced; the hands-on editing is not. The order from here is:

1. **Finish Phase 17:** a block's parking edited by hand (built), walking routes inside laid-out blocks (built), landscape inside them (built), the building mix of each block (built), waste and loading (built), site services (built), condominium rows on pedestrian walkways (built for condominium and stacked townhouses), parks and their program, proposed and movable entry points, and the parkland slider.
2. **A text pass only:** wordy notes and warnings are cut. Panels are not rearranged yet, because the next phases change them.
3. **Finish Phase 14, speed foundation:** independent blocks, a pool of workers, quick rejection checks, sites of 60 ha, and a fresh measurement of the slowdown since the bend rules.
4. **Phase 13, hand edits to lots, then Phase 15, dragging with live results and undo.**
5. **The main focus and clarity pass.** All wording is reviewed on screen, on sheets and in checks: each label is descriptive on its own, can be read only one way, and uses the standard term of Ontario planning, engineering and surveying practice (dwelling unit, loading space, collection vehicle, finished grade), with one term for one thing throughout. Each check gives what is provided, what is required and the source. Every panel, note and warning is reviewed: detail moves behind More or Why, and fewer controls show at once, at desktop and phone widths, in light and dark. It comes here because Phases 13 and 15 settle the main way of working, and an earlier pass would be redone.
6. **Phase 7d (zoning in use) and Phase 9 (park system), then Phase 12 (site plan mode),** the largest piece of interface still open.
7. **Phases 8, 10, 11 and 18.**
8. **A short final clarity and accessibility pass before release.**

Generator work that does not change the panels fits between these steps: lot quality (7a, 7c), rear lanes in the hierarchy and cluster styles (7b), Steps 2 to 7 of the cutter redesign (docs/proposals/decision.md), streets that follow contours, and basement and pond excavation.

**Decided (December 2026):** one project with three scales: community, lots, block (docs/proposals/user-journey-review.md). The steps are rearranged around them before Phase 13, so its tools have a home. Still proposed: an urban or suburban setting, styles compared on what they are good at, and options for each kind of public place.

**Approved (December 2026):** neighbourhood structure before the streets, in seven steps, each shown before the next (docs/proposals/neighbourhood-structure.md). **Steps 1 to 3 are built. Step 4 is in progress:** the centre stands on the main street and a street runs along every open edge of the parks and pond Plot places; more pedestrian links are still to come.
- **Walking measures** (Check): homes within a 400 m walk of a centre, park, shops, transit stop and school; the walk against a straight line; turning circles with a path through. Measures only: nothing passes or fails, and there is no single score.
- **Centre, parks, pond and street classes** (Layout): on new sites of 16 ha or more Plot sizes and places the parks, a stormwater pond and a mixed-use centre before the streets, and lists them with the other blocks, where the person can change or remove them. One switch turns this off, and saved projects open with it off. **A centre exists only where shops or a main park make one.** The highest class of street leads to it, homes are densest round it, and the person can drag it: the streets, blocks and lots are drawn again. Shops are sized to what the homes support. The share of homes near a centre is a result held against an adjustable goal (67%). Street classes and widths follow estimated traffic and what each street is for. This brings forward parts of steps 3 to 5; still to come are park types by municipality, the green route, streets along parks and ponds, and paths to the centre (docs/METHODS.md, section 14).

**Placed in the plan by the audit.** These were agreed or noted but had no phase:

| Item | Phase |
|---|---|
| Parks and busy edges: streets along them, not rear lots; back yards kept from facing them | 17 |
| Several neighbourhoods on a large site, a connected green network, a step down beside existing houses | 17 |
| Concept zoning by area target (within 2%, convex and concave sites), concept stage only | 17 |
| Mixed use block: rear parking drawn and counted by the parking rules; grocery plaza with a loading dock; shops below stacked or back-to-back townhouses once a precedent is found | 17 |
| Irregular grids and the lot faults known there with lanes on | 7b, 7c |
| Pie-lot width measured where each town's by-law says; Brampton tested against 270-2004, with 14-2026 as a warning until confirmed | 7d |
| Municipal road standards beyond Toronto | 7d |
| Open space quality score for clusters; parkettes counted against parkland still owed | 9 |
| Front walks to doors, a control for the number of house models, driveways pinched at angled corners | 13 |
| Comparison figures: street length per lot, conventional yield, connected open space | 15 |
| Draft plan label crowding, door symbols, mailboxes, snow storage and transformers | 10, 12 |
| The block panel checked at phone width | Main clarity pass |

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
  - Turning templates and pedestrian routes are not checked yet in site plan parking; every layout says so. Laid-out blocks have the vehicle turning check.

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
  - Relief entries are sorted into within and beyond the user's limits by thresholds the user sets (labels changed December 2026; Plot never labels a deviation minor). The starting thresholds are design defaults, not by-law values.
  - Scenarios are saved separately from the autosave; comparing two or more runs each one and shows a delta table against the first.
  - **Goals (December 2026).** The person can ask for more or less of any measure. A scenario is marked as beaten when another is at least as good on every goal and better on at least one (Pareto dominance). No score is shown and nothing is ranked for the person: several scenarios can stand unbeaten, and the choice is the person's. Inside the engine one weighted score may guide a search, after the hard rules (27, E1). A measure a scenario has no value for reads "Not known", never zero, and that scenario is then not compared on goals; the same holds for homes, people and density where homes are not decided (6.14). Scenarios on a different site, with different land that must be kept clear, or under different by-laws or standards are labelled and not marked against each other.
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

### Phase 6a: Survey constraint review (first version)
- Read a plan of survey or topographic survey for easements, rights-of-way, reserves, road widenings, encroachments, limit lines and possible unregistered constraints; a status for each and a global ignore switch; overlaps reported on the Check step and ignored constraints noted on exported sheets; vector PDF surveys reviewed as a checklist. Section 21.
- **Accept when:** the synthetic plan of survey fixture yields its seven constraints with the right kinds, instrument and part numbers and confidences; statuses and the global switch change the check and the sheet notes; a scanned PDF says no text was found.
- **Status (December 2026): built.** The generators do not yet take the respected areas as exclusions (section 21.5), so the layout is checked and reported, not changed. Phases 7 and 8 extend it.

The order of Phases 7 to 12 is the one approved after the four studies of public Ontario planning documents (December 2026; notes in `research/plan-conventions.md`, `research/engineering-drawing-conventions.md`, `research/site-plan-best-practice.md` and `research/title-and-survey-reading.md`). Each phase starts by writing its tests against fixtures, and none starts before the previous one's acceptance criteria pass. Each phase adds only the libraries listed against it in section 17, and ends with a clutter and focus pass on the interface it touched (control counts and screenshots at phone and desktop widths, with `@axe-core/playwright` checks once added).

### Phase 7: Constraint treatments, access points and lot line roles
- Sections 4.4, 4.5 and 21.12 to 21.14. Constraint treatment per type (keep, convey, release, ignore), the three separate fields (check status, treatment, computed evidence), type defaults from a ruleset, access point input with the single-access flag, lot line roles, and the generators taking respected regions as exclusions (they feed the road, lot and parking generators). The survey pattern fixes listed in section 21.12 land here, in code.
- **Accept when:** a layout with a kept easement through a block keeps buildings off it and leaves lots intact; a conveyed widening is removed from lot areas; changing a lot line role from interior side to exterior side changes its setback, envelope and label with no other edit; a confirmed access point is where the street solver connects; a single access point sets the flag.
- **Dependencies:** `flatbush` or `rbush` (section 17).
- **Status (December 2026): built.** Each acceptance test passes on the 10 ha test parcel (test/generators/respected-regions.test.ts, test/app/phase7.test.ts): a 3 m easement kept through a block leaves every lot and lot area unchanged and keeps every envelope off it; a 1 m widening is taken out of the lots; an interior side changed to an exterior side takes the flanking setback, a smaller envelope and the "ES" label with no other lot changed; the curved street proposer's collector ends on the confirmed access points; one access point puts the single-access note on the Check step and the exported sheets. The road, lot and parking generators take the survey's respected regions through `flatbush`. Parks with no public access are flagged (22.1). The About panel lists the credits read from `NOTICE`. A *pedestrian only* point takes no street: a walkway joins it to the nearest street or park (section 9). Not built: the emergency and servicing movement types, and access points feeding the drawn-street road generator and sight triangles.

### Phase 7a: Street hierarchy, grid and cluster styles
- Section 6.1 and 6.3: through streets between the access points first, then crescents on the parallel-band grid where land within a lot depth of a street is unserved, then courts; reserved park polygons (section 22) cut out before streets and their edges treated as frontage; the grid style (streets two lot depths apart one way, block length from the typology the other) and the cluster style as separate settings; lot depth taken from the lot typology, not the preset. Also lifts the lot fabric toward the Sample suburb targets in 7.3 (under 5% merged lots, under 2% back land, no red remnants over 1 m²).
- **Accept when:** the three styles give visibly different networks on the Sample suburb and the 10 ha fixture; plan metrics meet the 7.3 targets on the Sample suburb with no lot-count regression on the curvilinear, L-shaped and narrow fixtures; partition property tests pass.
- **Dependencies:** none new.
- **Status (December 2026):** partly done. Built: the hierarchy, grid and cluster styles, the layout style control, reserved parks cut out first and fronted, lot depth from the typology (test/principles/hierarchy.test.ts). The three styles give different networks on both sites; lot counts hold on every fixture and partition property tests pass. Not met: the 7.3 merged, back land and red remnant targets on the Sample suburb (section 7.3 table).

### Phase 7b: Rear lanes
- Section 7.5: the rear-lane setting per block and for the layout, lane geometry on the medial line with both ends on a street, lane-served typologies, garages and driveways from the lane, lane rows in the land use schedule and on the draft plan sheet.
- **Accept when:** turning lanes on for a grid block on the 10 ha fixture places a lane of the ruleset width on the medial line joined to streets at both ends, every lot fronts a street and backs onto the lane, block depth equals two lot depths plus the lane; a block where a lane cannot reach two streets gets none and says why; the land use schedule lists the lane with width, length and area; partition property tests pass.
- **Dependencies:** none new.

- **Status (December 2026):** built for the grid style (`src/principles/lanes.ts`, test/app/rear-lanes.test.ts), for the layout or block by block, with the lane homes of 7.6. On the 10 ha fixture 6 of 8 blocks take a lane and 90 of 190 homes are on one; the other two blocks are the single rows round the edge. To do: blocks spaced for lanes in the hierarchy and cluster styles; intersection sight treatment at lane ends; the checks that wait for a ruleset value (lane length, waste collection, fire access).

### Phase 7c: Access-bound network and lot quality
- Sections 4.4, 6.3 and 7.3. The street network meets the site boundary only at confirmed access points, in every layout style and in the court repair; elsewhere it loops back or ends in a court inside the site. No confirmed point: no streets and a prompt. Every confirmed point is routed to (full movement by a through street or connector, right-in right-out by a joining street that is never the only access), `minSpacing` honoured where given, and a *future connection* movement type that ends a stub at the boundary with a temporary turning area and a label. Then the lot fabric toward the 7.3 targets: wedges and slivers beside turning circles, oversized lots, remnants.
- **Accept when:** a property test over random four-sided sites with random access points finds no street end on the boundary away from a confirmed point, in every style; no access point gives no streets and a reason; each access point is connected; a right-in right-out point is never the sole access; a future connection ends in a temporary turning area; the Sample suburb meets the 7.3 targets with no lot-count regression on the curvilinear, L-shaped (129 or more) and narrow fixtures; partition property tests pass.
- **Dependencies:** none new.
- **Status (December 2026):** partly done. Built: `bindToAccess` (`src/principles/boundary.ts`) as the last step of every style; the no-access gate and prompt; connectors to every full and right-in right-out point; throat and spacing notes from `minSpacing`; the future-connection type with a temporary turning area, a FUTURE CONNECTION label and the Access panel choice; synthetic confirmed access points on the Sample suburb, the 10 ha site and the curvilinear fixtures (test/principles/access-bound.test.ts, test/app/phase7.test.ts, and an e2e check that Propose streets with no access point draws nothing and asks for one). Lot fabric: side lot lines kept square through a court's curb return (the pinch, 7.3), its stretch laid out by its true width, and small rear folds no longer counted as merges; the Sample suburb goes from 171 lots, 20.5% merged and 3.2% back land to 174, 9.8% and 2.6%, and the L-shaped site from 124 to 130 lots. Not met: the 7.3 merged, back land and red remnant targets on the Sample suburb; the narrow site has 116 lots against 117 before (the access-bound collector); the 10 ha hierarchy has 14 lots over 1.6 times the median (fans on the outside of the crescents running to the site corners); the grid and cluster styles lose lots and gain back land because their streets no longer run to the boundary (section 7.3 table). Not built: the 0.3 m reserve block at a future connection.
- **Status update (December 2026, with Phase 7d work):** the validity gate (7.3) holds on every sample and fixture site and on a property test over random sites, styles and access points: no orphan pieces, no failing or jagged lots, no hairline blocks. The grid is a perimeter street with an even grid inside it and meets its targets; the cluster is a conservation subdivision (6.3) with conservation blocks reported in the land use schedule and the `design.conservation.access` check; a right-in right-out only subdivision gets a network and the `design.access.riroOnly` advisory; four-way intersections carry `design.junction.trafficControl`. Lot counts came down where the gate removed lots (7.3 table). Not met: the Sample suburb lot count, merged and back land targets.

- **Status update (December 2026, Phase 7e):** leftover land goes to lots (7.3, *Leftovers*): back land is 0 on every sample and fixture site but the Sample suburb grid (0.6%, three pieces), with no orphan and no failing lot. The gate now also reads shape regularity: notches, jagged lines, parts narrower than the width floor, street contact under the minimum and the corner budget. Those faults are reported and bounded, not cleared: the run-end rule (spread the last piece over the last two or three lots, or re-cut the run with one lot fewer, and cut an irregular corner lot first) is not built. A random-site property test still finds at most one back land piece on some sites.

### Phase 7d: Zoning in use, relief gains and long-term self-maintenance
- Section 23. The zoning source question at project start, the always-visible zoning-in-use line, zoning map lookup configured in the app, the relief gains view, ruleset editions, projects that carry their own rules, the ruleset library file, format versioning with automatic upgrade, and the offline installable app.
- **Accept when:** a georeferenced site on the Toronto test parcel picks up its zone label, overlays and exception number from a synthetic zoning layer and shows them in the zoning-in-use line; a user loads a different zoning layer, maps its label field and gets the same result for another municipality with no code; editing a shipped by-law saves a new edition and an older project still opens with its own copy of the old one; a ruleset library exported, cleared from the browser and imported comes back whole; a ruleset file written in an older format version loads and upgrades; the relief gains view ranks binding standards by lots or units gained and never uses the word "minor"; the app loads offline after one visit.
- **Dependencies:** none new expected (map layers use the existing GeoJSON, Shapefile and GeoPackage readers).
- **Order:** after Phase 7c, before Phase 7b.

### Phase 8: Vector PDF import and the title layer
- Sections 4.6 and 4.7 (vector PDF import, layer map, placement, datum and benchmark reading, MTM and UTM presets) and sections 21.6, 21.11 and 21.15 (the title layer, joined to drawing constraints by instrument number, PIN and Part).
- **Accept when:** a synthetic vector PDF redraw of a draft plan yields its lots, blocks, boundary and schedule rows with confidences after two-point placement; the layer map changes what is imported; a scanned PDF becomes an underlay only; the invented register and survey fixture pair gives each of the four evidence states, and the conflict and title-only items are flagged.
- **Dependencies:** `tesseract.js`, loaded on demand, for scanned surveys and registers; OpenCV.js deferred (section 17).

### Phase 9: Park system
- Section 22: parkland requirement with user override, creditable ledger, four reported numbers, three styles, reservation before streets and lots.
- **Accept when:** every reserved park, parkette, square and trail corridor has public access by frontage or a public walkway, and one placed with none is flagged and left out of the ledger; switching the requirement from the ruleset to a per-1,000 rate changes the target and shows the delta; a pond block is excluded from the ledger by default; the three styles produce different reserved areas on the 10 ha fixture before streets are placed; the four numbers update.
- **Dependencies:** `graphology` and `graphology-shortest-path`; `highs` for parkland allocation and dwelling mix (section 17).

### Phase 10: Drafted sheet changes
- Section 11: sheet sizes and scales, title column order and the lettered s. 51(17) block, land use schedule rows, optional unit table, numbering conventions, numbered reserve, widening and daylight blocks, heavy dash-dot boundary, coloured option, reference plan sheet type and the control point table.
- **Accept when:** an exported DXF still opens cleanly with correct layers and label areas to 0.01 m2; each numbering convention numbers the 10 ha fixture as specified; reserve and widening blocks appear with areas that sum into the schedule total; a reference plan sheet lists its parts.
- **Dependencies:** `polylabel` (section 17).

### Phase 11: Grading changes
- Section 19: drainage arrows with percent, runoff coefficient method switch, block grading, overland flow route output, LID placeholder objects, new labels, servicing placeholders, municipal ruleset split.
- **Accept when:** the default display shows arrows with percent and no code letters outside the Toronto ruleset; each runoff coefficient method reports an area and C table; a block gets corner spots and one arrow; an overland route is drawn at a sag with an outlet.

### Phase 12: Site plan mode
- Stages S1 to S5 (entry and "Plan this block"; buildings, envelope and statistics; circulation, truck paths, loading and waste; parking, bicycle, amenity and landscape; sheet set) in section 20.9, with the layout rules and statistics forms added to section 20 after the best-practice study. Only the sheet of one laid-out block exists (`blockSitePlan.ts`); the editable mode is not started.
- **Dependencies:** `three` and `earcut`, loaded on demand; `suncalc` for shadow studies; turning paths built from a ruleset (section 17).


### Phase 13: Hand edits to lots
- **Why.** The generator shows what it cannot resolve in red (section 7.3) and never passes it off. The person then fixes it by hand, and Plot checks the fix against the same rules as a generated lot. Hand editing is a backstop for what the generator and the street layout leave, not a substitute for them.
- **Edits.** On a lot block's fabric: select and drag a node that lots share (every lot meeting at the node moves with it); move a side lot line along the frontage; split a lot (by a line the person draws, or square to the street at a chosen point); combine two or more touching lots; delete a lot, its land going to the lots beside it, each taking what lies between its side lot lines carried on, or to the neighbour the person picks; change a lot's building type (detached, semi-detached, townhouse), with the lot rebuilt to the new type's rules and its group (pair or row) re-checked. Every edit applies to any lot, generated or held, not only to red ones.
- **Rules.** Every edit keeps the block an exact partition (no gap or overlap beyond 1e-6 m², checked as the edit is committed, not after). Each lot an edit touches is rebuilt and re-checked by the same gate and lot rules as a generated lot, and its violations show at once; an edit that breaks a rule is allowed but shown red with the full violation, never refused silently.
- **Pinning.** An edited lot line or node is pinned (section 3.1). On regeneration the cutter treats a pinned side lot line as a fixed station on its run and a pinned lot as fixed land, and lays out the rest around them (the cutter redesign takes pinned stations as given from its Step 1, docs/proposals/decision.md).
- **Red pieces as a to-do list.** Unresolved, landlocked and splittable pieces, and lots with status `action`, are listed with their cause (the failure census classes, or the lot's violation), and selecting one zooms to it with the actions that apply.
- **Actions on a lot held for action** (decided 2026-12-21). The person can use any edit above, most often moving the side lot line at the frontage to take width from the lot beside it and then changing the lot to detached; delete it and merge its land with the lots around it; or **accept the deficiency**. Accepting records, in the project file, the lot, the rule, required and provided values and the date. The lot then shows as accepted rather than red, the gate lists it as an accepted deficiency instead of a fault, and the deficiency is listed in the relief schedule and reports so it stays visible. Accepting can be undone; regenerating keeps an acceptance only while the lot and its violation are unchanged.
- **Accept when:** on the measurement sites, every red piece can be resolved by hand edits alone into lots that pass the gate, the partition holds after every edit, and regenerating keeps every pinned line.
- **Later acceptance, whole pipeline.** A full run from a survey (section 4) and from a parcel or assembly traced over imagery, through access, streets, lots and the gate to the draft plan sheet, on synthetic or open-data inputs. Real inputs bring site edges, easements and constraints the synthetic sites do not, so the measurement sites gain survey-derived and imagery-traced cases at that point.
- **Time budget (2026-12-21).** A drag of a lot node or side lot line reshapes and re-checks only the lots meeting it; on the measurement sites the redraw with fresh violations stays within one animation frame at the median and 50 ms at worst, measured in the browser (Phase 14 harness).
- **Built (December 2026).** `src/generators/lots/edit.ts` (the shapes), `hand.ts` (edited lots laid over the plan and re-measured), `src/app/lotEdits.ts` (the edits, acceptances and what is saved), `lotPreview.ts` (what a drag would give), and the lot card, right-click menu, handles on the plan and "Lots to fix" list. How it differs from the text above, and what is left:
  - A deleted lot between two neighbours on the same street is divided square to the street from the middle of its front, not along its side lines carried on.
  - A lot the person's own edit left short of a rule is drawn red and listed, the same as one held for action. Lots that meet every rule but took in leftover street land, or are outside Plot's own shape guides, are listed apart, as worth a look.
  - Edits stand on the plan they were made on. If streets or blocks move so that an edited lot no longer has its land, the edits that still fit are kept, the rest are dropped, and a note says so.
  - Not built: pinning in the lots drawn early for the transit-area pattern; the acceptance date in the relief schedule's CSV; choosing several lots at once to combine; the whole-pipeline test from a survey.
  - *Corners and snapping (2026-12-28).* A corner or a line dragged near another corner, or near a boundary, snaps onto it exactly; Alt places it freely. A small dot on a side adds a corner, and a double-click removes one. Every lot that shares the corner moves with it. Land a drag closes off goes to the lot that closes it, and a drag that would cross a lot, a street, fixed land or land kept open, or leave a lot with no shape, is refused and the drawing stays as it was. The preview before release is the same edit, not a sketch of it, and one undo takes it back. A test on random drags holds that no lot overlaps another, no shape is broken and the block's land adds up. Next, in this order: lot widths shared out along a row, depth moved for a whole row, a boundary lined up with the next, several lots combined at once.

### Phase 14: Speed foundation
- **Why.** People using the app must not wait for a layout (section 24). Today a full run takes from under a second to about three minutes on the 6 to 11 ha measurement sites, and real plans of subdivision are often several times larger.
- **Measure first.** A timing harness in the browser and in Node: per stage (streets, blocks, strips, cuts, gate, cleanup) and per block, on every measurement site, written to a reference file (`npm run timing`, `fixtures/timing.json`; machine-dependent, so a reference for comparing changes, not a test bound). The census figures are not used for this; they add analysis the app never runs.
- **Per-block regeneration.** The lot fabric is computed block by block from a key (block polygon, frontage, typology mix share, rules and pins). Results are cached by key; an edit that changes one block recomputes that block only, and unchanged blocks keep their lots.
- **Cheap checks before the gate.** Frontage, area and depth arithmetic reject candidate cuts before any polygon work, never rejecting one the gate would pass (Step 2 of docs/proposals/decision.md). Repeated gate calls on the same lot are cached.
- **Workers.** Blocks are cut in parallel in a pool of workers; the first finished blocks draw at once, the rest fill in.
- **First layout at once, leftovers resolved behind it.** The strips are cut and drawn first. Leftover street land still being searched shows as "still working" and resolves piece by piece in the workers, each piece redrawn as it finishes. No search is cut short to save time: a shorter search would lose lots it finds.
- **Accept when:** the harness reports every measurement site; the median block regenerates in under 100 ms and the largest in under 1 s in the browser; a change to one block leaves every other block's lots identical; the plan metrics and gate tests pass unchanged; a property test shows the cheap checks never reject a cut the gate passes.
- **Status (2026-12-21): started.**
  - *Measured* (Node, one site at a time; `fixtures/timing.json`). Street proposal and blocks take under 2 s on every site. The lot fabric takes the rest: 0.2 s (narrow) to 134 s (Sample suburb, grid). On the slow sites 85 to 97% of it is the cleanup loop on leftover street land (`reclaim`, `recut`, `cornerFirst`, `rearShare`, `reshare`, `swing`). About 83% of the loop time goes on pieces every search fails on, which end red; the slowest successful search took 9 s.
  - *Exact speedups, output identical on all 11 sites* (a hash of every lot and remnant compared before and after): the gate's farthest-corner measure reads each corner once and skips right-of-way edges whose box is farther than the nearest found; the on-street test for an edge is answered once per edge; a leftover piece every search failed on is not searched again while its block is unchanged. Site times fell by 15 to 60% (Sample suburb grid 160 s to 134 s, c10 38 s to 26 s, rect 125 s to 79 s, Sample suburb 127 s to 70 s, curv 177 s to 85 s, Sample suburb cluster 138 s to 55 s).
  - *First layout, then leftovers.* `LotInput.leftovers: 'defer'` runs everything but the leftover search; land the search would try comes back as a remnant marked PENDING (outlined in blue, with a "still working" note), never as a lot or a park. The worker sends that layout first, then the full one; a first layout with nothing pending is the full one, and a newer edit stops the search. The first layout takes 0.2 to 7 s (Sample suburb, curv and Sample suburb cluster are the slow ones) and holds 78 to 100% of the final lots. A test holds that it passes the gate, tiles the same land and, with nothing pending, equals the full layout. Today the second run repeats the first pass; resuming from it is part of the per-block work.
  - *Store of finished blocks* (`src/generators/lots/pieceCache.ts`). The generator runs one block at a time and keeps each finished block in a store held by the worker; a later run takes a block from it when the block's land, the settings, what it reads from the blocks before it (the mix tally and, by typology, their lots' count, frontage and areas) and the street edges it reads are unchanged. Street edges it reads: those touching it, and those within each distance to the nearest street the gate measured from a point inside it (`withRowReads` in validity.ts). The worker gives way between blocks to a newer request instead of being restarted, so the store survives an edit; it is restarted only if a block takes longer than `GIVE_WAY_MS`. The leftover search runs in helper workers, one on a small site, so a large block does not hold this worker past that limit; the helpers carry on through an edit that changes only what a block of the block list holds (its storeys, parking, amenity space), as the lots stay the same. A small site whose blocks are all in the store is finished at once, with no helper (`LotCache.view`). A test drags every street of two layouts and holds that the result with the store equals a fresh run, and that a repeat is taken whole from the store. On the 10 ha site, a drag of a street beside two of its four blocks re-uses the other two and halves the time.
  - *Limit found:* a block reads the blocks before it (the site mix and the median lot area are site-wide), so a change in one block re-cuts every block after it, and the measurement sites have only 4 to 8 blocks. Letting each block balance its own mix (with a site-level top-up) would make an edit re-cut only the blocks it touches and let blocks run in parallel; it changes layouts slightly, so it is measured before it is proposed.
  - *Measured, blocks on their own* (`ownMix`, off): each block balancing its own mix keeps lot counts within -5 to +18 and red pieces about the same, but the site mix misses its target by more than the 5-point limit on 5 of 11 sites (grid styles worst: 10 ha grid 0.7 to 13.9 points, Sample suburb grid 1.7 to 11.6). Not adopted. A block's mix target would have to come from its own geometry (for example each block's share of the site target by frontage), never from other blocks' results, to keep blocks independent and the site mix on target.
  - *Measured, a share of the mix for each block (2026-12-28)* (`FabricRequest.shares`, off; `src/principles/mixShares.ts`). Each block's share comes from its own geometry and place, never from other blocks' lots, and the shares are balanced over the site before any lot is cut. On six invented plans the mix stays within the 5-point limit (1.3 to 4.0), lots and undecided land are as good or better, and an edit cuts far fewer blocks again where the street touches few. After an edit the mix can drift 5 to 7 points, and full layouts are not reliably faster. The present method stays the default and the fallback. Figures in docs/proposals/integration-audit.md.
  - *Streets worked out once (2026-12-28).* A street's rounded line is kept and shared (`roundedLine`), so what a search knows about a street is found again when the same street comes up in another layout; a layout already scored is not scored again; the nearest point on a line is found by squares; and a rule that does not apply no longer makes an error. Streets are drawn 1.4 to 3.4 times faster on eight 22 ha plans, with every street, lot and leftover piece identical.
  - *Each candidate lot built and checked once.* Within a search, a candidate lot with the same shape, street and sides is built and gate-checked once and copied after that (81% of the lots built on c10 were exact repeats). Output identical on all 11 sites; the full layout now takes 0.2 to 30 s (Sample suburb grid 134 s to 30 s, curv 85 s to 19 s, rect 79 s to 14 s) and the first layout 0.2 to 6 s.
  - *Measured, a 147-acre site* (`fixtures/large-site.json`, synthetic, about 59 ha; `SITES=big` or `bigGrid` in the timing harness, not in the regular suite). Grid style: 61 blocks of mostly 0.6 ha, 1037 lots, first layout 27 s, full 72 s. Hierarchy style: 28 streets but only 4 blocks of 10 to 14 ha, because its crescents and cul-de-sacs end inside a block rather than dividing it; 696 lots, street proposal 16 s, first layout 53 s, full 195 s. Two consequences: at this size a block is too coarse a unit of work when its local streets do not divide it (the unit has to be the land each local street serves), and the hierarchy street proposal needs its own speed work.
  - *Block requirements set by the person.* The mix is set per block (section 6, user journey steps 5 and 7) and Phase 17 adds the block brief and block programs. A block's target is therefore the person's own requirements where they set them, otherwise the block's share of the site target worked out from its own geometry (frontage and area by typology), never from other blocks' lots. Either way a block reads no other block, which is what lets an edit re-cut only the blocks it touches and lets blocks run in parallel. The generator takes a target per block (this phase); the person sets it in Phase 17.
  - *Blocks drawn as they finish.* The step-by-step generator yields each finished piece's lot outlines (`LotStep`); a piece's lots do not change once the next starts, so the worker sends them in batches (`PROGRESS_MS`) while the first layout is built and the canvas draws them at full strength over the dimmed old lots. A test holds that the streamed outlines are the first layout's lots in order; the browser test holds that finished blocks draw before the first layout arrives. On the Sample suburb grid the first blocks show within a second of the edit.
  - *Out-of-date answers ignored.* An answer for an earlier request is ignored from the moment an edit makes the lots out of date, not only once the regeneration delay has passed. Before, a style change that moves the streets in two steps could show the in-between layout as current (Sample suburb grid: 138 lots shown as done, then 192).
  - *More exact caches, output identical on all 11 sites and the four street fixtures:* a strip's depth and area profile by its shape (the leftover search measures the same strip many times); in the street proposal, the land a street serves, the court and leg fits, and a bounding-box lower bound that skips the spacing check against streets too far away to matter. The 147-acre hierarchy street proposal fell from 16 s to about 9 s. Keeping lot checks across edits was measured and not adopted: with every check reused a re-run was only 15 to 45% faster.
  - *Found, fixed 2026-12-22 for grid and cluster (section 7.3, no leftover street land); the hierarchy style's last two red pieces went when junctions were lined up:* the browser test's Sample suburb style check counts every red (unresolved) piece as a failure, with limits set before red pieces existed (grid at most 3, hierarchy and cluster none). The layouts hold 3 to 5 such pieces, the same in Node and the browser. Either the generator resolves them or the limit becomes "every unresolved piece is shown red and listed"; decided (2026-12-21): the generator resolves them, so the limit stands; a piece that truly has no legal answer is shown red and listed for the person.
  - *Next for streets and courts (decided 2026-12-22, ahead of the rest of this phase):* (1) a check of the finished street network, report only at first: junction angle, offset between junctions, curve radius after rounding and dead-end length, *done; near-miss junctions and streets drawn twice fixed 2026-12-22, dead-end length and curve radius still open*; (2) a court module: tangent shoulders, a count of the lots that fit round a bulb before the court length is fixed, and court lots divided by shared lot lines; (3) a cheap block-depth screen while streets are placed. Standards values come from a ruleset with a citation, or go to OPEN_QUESTIONS.
  - *Blocks finished side by side (built 2026-12-25).* On a 59 ha site the second run took over four minutes on one worker and showed nothing until its end, so most of the unsettled land people saw was land Plot had not reached yet. On a site over 25 ha every block is now cut quickly first, in turn; each is then finished against the quick cut of the blocks before it, never their finished cut, so no block waits for another. The worker shares the blocks among helper workers (one less than the cores, at most six), largest first, and redraws the plan as blocks come in (`leftovers: 'held'`). The results strip counts the pieces still being divided. A test holds that shares give exactly the plan one run gives. Because blocks no longer read each other's finished lots, the mix is held less closely and a plan can differ slightly, so smaller sites, which finish quickly, are still finished in turn: there the new order lost lots and left a faulty one in the cluster style.
  - *Land still left on a street (built 2026-12-25):* where every search failed, the searches run once more with the housing mix set aside, since the mix is a target; then the lot at the street is tried first, with the land behind it going to the lots it lies against. A division that already strands land behind its lots gets no such help, so it is not chosen for the lots it would gain. On the 59 ha site undivided land fell from 6.4% to 5.7% of the lot land.
  - *Short cul-de-sacs (built 2026-12-25, curved style, sites over 25 ha):* a cul-de-sac normally keeps two rows of lots between its turning circle and every street, its own included, so a band of land between about one deep lot and two rows plus a circle could take no street at all. On the plan chosen, where no full cul-de-sac fits, Plot now tries a short one whose circle stands half a lot depth from the street it leaves; every other street still keeps two rows. It is refused where it would pass the ruleset's grade limit. Each cul-de-sac is then taken out in turn and the land filled again, and the result is kept if the whole network is worth more, less land is out of reach and no more street is past its grade. Two cul-de-sacs join into a loop only where the block inside holds two rows of lots. The cause was found in an independent review (December 2026). No municipality's least length for a cul-de-sac is loaded (OPEN_QUESTIONS Y63). On the 59 ha site undivided land fell from 5.7% to 2.4% of the lot land (741 to 757 lots); the small measurement sites did not change. On sites under 25 ha the step is off: none of the measured ones gained, and on two irregular test sites the lots beside the new turning circles came out worse. Keeping a short cul-de-sac only where the network score rose was tried and dropped: it took out one that served 12 lots.
  - *Large shapes read near a lot only* (`src/geometry/nearby.ts`): each lot was measured against the outline of every street on the site. It now reads the part near it; a property test holds that the answers are the same.
  - *Streets off the page (`src/app/streetRun.ts`):* over 25 ha the street search runs in its own worker. The page was frozen for up to 25 seconds; it now stays free.
  - *Decided (2026-12-21):* blocks run on their own with a final site-level top-up that brings the site mix back within its 5-point limit by changing a few frontages; it is measured on every site and the numbers reviewed before it is adopted. The block brief stays in Phase 17.
  - *Next:* the per-block target above, measured against the site-wide mix (the site mix stays within its 5-point limit, or the shortfall is reported); the unit of work below the block on large sites; cheap tests that rule out a hopeless leftover piece before the gate, with a property test that they never reject a piece the gate passes; the worker pool; hide old lots inside a block once its new lots are drawn.
  - *Three exact shortcuts and a memory limit (2026-12-25), output identical on the 59 ha site and the 11 measurement sites.* The gate asked "does this lot have any fault" stops at the first fault, reads the checks taken off the lot's corners before those that need polygon offsets, and makes the building envelope only for a lot that has passed everything else (`lotFailsGate`). A block's strips are remembered by block, settings, way of dividing and streets, and handed out as a fresh copy (`blockStrips`). The short-edge collapse works out once what does not change between its tries: the area of the rings before, and each ring no move touches (`partitionCheck`). The store of lots already built and checked is emptied at 20,000 lots (`LOT_STORE`): the 59 ha site peaked at 3.4 GB without the limit and 0.8 GB with it. `test/generators/lot-shortcuts.test.ts` holds each to the long way's answer. Measured and not built, because they found nothing to save here: a test of area before a leftover is cut again (it never applied on the slow block), and remembering failed strip divisions (three quarters of the calls repeat, but they are the cheap ones). The slowest block still spends most of its time in searches that fail honestly (`reshare`, `swing`); its ways of dividing do not depend on each other, so sharing them among workers is the next step. In the browser, where blocks already run side by side, the gain is smaller than the spread between runs allows to say exactly: the 59 ha site settled in 148 and 172 s, against 174 and 185 s for the code before it, two runs each in turn.

### Phase 15: Dragging with live implications and undo
- **Why.** Section 24: the person drags between blocks and streets and sees what it means as it happens.
- **While dragging** a block edge, a street node or a street line, the street and block outlines move with the pointer, and the land budget, an estimated yield per block (lots and units from frontage, depth and the typology widths), parkland and pond area update every frame from arithmetic. The lots of the blocks being changed show faded.
- **On release** the changed blocks are cut again (Phase 14), nearest first, each drawn as it finishes; the estimate is replaced by the count.
- **Undo and redo** cover every step of the journey (site, constraints, terrain settings, access, streets, blocks, programs, lot edits), one action per drag; undo restores the cached blocks without recomputing them.
- **Accept when:** on the measurement sites a street drag holds 60 frames a second with the estimates updating; the estimate is within a stated share of the count after release on every block (the share is measured and recorded, then held); undo after a drag restores the earlier plan exactly; a drag back to an earlier position is served from the cache.
- Not started.

### Phase 16: Terrain read before streets
- **Why.** Section 24: with topography, the grading informs the streets and lots, not only checks them afterwards.
- **From the imported topo (section 19):** slope classes with steep land flagged, flow direction and accumulation, low points and likely outlets, and a preliminary cut and fill estimate for the site as a whole.
- **Feeds forward:** the street generators take slope as a cost (streets prefer following the contours within the road grade limits of the ruleset); low points are offered as pond locations (Phase 17); steep land is offered as conservation or reserve. After the layout, section 19's earthwork runs again on the actual streets and lots.
- **Accept when:** a synthetic sloped fixture gives the expected slope classes and low point; with slope cost on, street grades on that fixture fall within the ruleset limits where the cost-free layout broke them; the preliminary and post-layout cut and fill both report.
- **Built (December 2026).** `terrain/siteRead.ts` reads slope classes, the overall fall, steep areas, the low point, where drainage paths leave and a preliminary cut and fill (block-size pieces evened to planes within the street grade). The Site step shows it as "What the ground says", with two offers: a pond at the low point, and steep land kept as open space.
- **Streets.** A layout is made as it would be on level land first, and stands where its streets keep within the grades. Where they do not, it is made again with grade counted in every choice (a grid is turned 15, 30 or 45 degrees instead, unless the person set its bearing). The person chooses how far streets follow the land: keep the lots, balanced (the default) or follow the land. The new layout is taken only where it removes a quarter of the over-steep street and the lot frontage it costs is within that choice (`HIERARCHY.steepPrice`). Either way the message says how much street is over the limit and what the other layout would cost. Grades come from `road.grade.max` in a grading ruleset; without one, a 5% design default used only to compare layouts (OPEN_QUESTIONS Y40).
- **Ponds** are placed before other blocks when the low ground is known, along the low edge of the site where a street still reaches them.
- **Limits.** Where a whole site is steeper than the street limit, no street plan solves it and grading must. Curved streets do not yet bend to follow a contour: the choice is between candidate routes. The slope counts existing ground only, never the graded surface.

### Phase 17: Block programs, block access, pond and parkland estimates
- **Block brief (user journey step 5):** a list, entered before the layout, of uses with a block count each and optional size, share and rough location. The street and block generators take it as a target: blocks are sized and placed to deliver each item, then given the program. The plan reports the brief against what was laid out, item by item. The person can still change any block's use afterwards.
- **Block requirements:** the person can set a block's own typology mix (by units, frontage or lot count) and other requirements; a block without them takes its share of the site target (Phase 14). **Built December 2026** (`principles/blockParts.ts`). A lot block is cut to its own shares or number of lots. A placed block may hold condominium, stacked and back-to-back townhouses and apartments: rows of two kinds share their lanes, apartments take the end by the wider side street or a way in, and a block with a street behind it may instead be divided front to back, each part facing its own street. Shares that stop short of the whole leave the rest to the block's own kind. The card shows asked against drawn and says why a share was not met.
- **Block programs** the person can set or draw: apartments, condominium townhouses, stacked townhouses, back-to-back townhouses, mixed use, shops and future phase reserve, alongside detached, semi-detached and townhouse lots and conservation and environmental reserve. Each program carries its yield assumptions from a ruleset or the person's entry.
- **Placement (December 2026).** Blocks the person asks for are placed with the street proposal (`principles/blocks.ts`). A block that fits between streets is cut from the land once the streets are known, so the network stays whole and every block has frontage. A block too large for that (a school) is reserved first and the side streets go round it; in a grid it takes whole neighbouring street blocks. Shops and mixed use go to the busiest way in, on a main street only; apartments and townhouses step down from them; a park goes toward the middle and a school beside a park. A block with no room is reported, never dropped. A park or pond with no location from the person prefers a place open to two streets, or to a street along half its edge. Land behind the lots, and any strip a block's front stops short of the street by, joins the block beside it.
- **Blocks in the cluster style are a cluster of their own (December 2026).** Shops, mixed use, apartments and a school asked for in the block list gather in one group on the main street, the centre. The groups of houses keep `layout.cluster.groupGap` (30 m, a design default, OPEN_QUESTIONS Y31) of open land off it, and the centre counts toward the built share of the site. It goes where the most courts fit: the middle of the main street, or near a way in. The houses are small groups too: main street a group has to spare becomes `groupGap` of open land between its courts, and while the built share is under what the style asks for, a short court street runs through the open land to a group of its own, clear of the blocks and the other groups (at most twice `courtLength`, no closer to another junction than `junctionSpacing`). Parks and ponds go in the open land beside the centre and never inside a group of houses. The open land runs on under the blocks in the saved project, so land a moved block gives up is open again. A block the person moves goes where they put it. On a small site the centre takes main street frontage the courts would have used, so houses are lost where no street fits past it. Land beside the main street too shallow for a row of lots stays open.
- **No strip beside a block (December 2026).** A block takes the size asked for, and what is left of its street block may be too thin for lots. Before the lots are cut, lots are tried on a small piece left beside a block: where it holds none, or fewer than four with a poor one among them, the block takes it, up to 60% over its size, as a merged grid block may be. After the lots are cut, a leftover that touches a block joins it, up to 15% over. (27, B1 and B2, change these limits; not built into the first layout.) The block list reports the size on the plan. Rows of proper lots beside a block are never taken.
- **Mixed use is a main street, not a pad (December 2026).** The mixed use block has its own typology (`principles/mainStreet.ts`): it lines both sides of the main street from a junction, with shops below homes at the junction, live-work units past it, and parking, lane and rear yard behind. Dimensions and sources: `plot-design-defaults/main-street.json`, OPEN_QUESTIONS Y29. The app has the block list (uses, counts, sizes, contents, rough locations, an item-by-item report), draws the buildings, lets a placed block be moved or given another use, and counts its homes and shops in traffic and yield. **Shops are sized to local demand by default:** each mixed use block opens one shop front, then more in turn while the total stays within what the homes on the site and nearby support, and the rest of the ground floor is homes; a shops block takes the land its floor needs. Apartments left blank count as homes too, estimated from the size of the block. A floor from the person is planned as given, and what is past local demand is named as outside demand; Plot warns and never limits (docs/METHODS.md). Still to build: the main street buildings on the plan sheets and in the exports, and pairs of blocks for uses other than mixed use.
- **Three separate choices (December 2026).** Clustering the lots (the cluster layout style), concentrating density (the transit gradient, or apartment and townhouse blocks) and mixing uses (shops and mixed use blocks) are independent: none turns another on, and all are off until the person chooses.
- **Shops by kind of business (December 2026).** `yield/shopKinds.ts` gives the floor each kind of business could draw from the people on the site and nearby, how many typical shops that is, and whether one shop space drawn is large enough (docs/METHODS.md, section 12). It informs and never changes the layout. Planning rates from fifteen Ontario studies give the range; floor measured in towns is shown apart and never used to size. The person can enter the share of shopping done locally and the share of sales from outside.
- **The mixed use check (December 2026).** `yield/retail.ts` works out retail capacity with the new homes kept apart from the surrounding community, and `mixedUseGate` tests demand, frontage, walking and shops nearby (docs/METHODS.md, section 8). Plot suggests a mixed use block only where all four pass. A block the person asks for is always placed, with what does not pass said beside the list. Shops nearby left blank are not known and stop the check from passing.
- **Densities keep their measure (December 2026).** A limit in homes per hectare is gross, net or not stated, and is tested only on that land (`yield/densityLimits.ts`). `reference/density-limits.json` lists Ontario figures with their status and source, for comparison only.
- **Townhouse blocks are laid out inside (December 2026).** Condominium, stacked and back-to-back blocks are drawn with a row on the street, garages on a private lane, visitor spaces, a shared green and rows of at most 8 homes and 52 m (`principles/townhouseBlock.ts`, OPEN_QUESTIONS Y35). Homes left blank are counted from the rows drawn. The block takes a depth that rows fill.
- **Shops blocks are laid out inside (December 2026).** The first building stands at the street from the end nearest the way in, with parking behind it, or beside it in a shallow block. Where the floor needs more, a second building at the back faces the same parking: a small plaza. The drive uses a side street where there is one, and a 4 m planted strip faces the neighbours. Sizes, accessible spaces and islands come from the surface parking generator's rules (`rowStandards`); its perimeter loop is not used, since on these courts it costs a third or more of the spaces. The floor drawn never passes one parking space for each 20 m². A corner shop of up to 139 m² may stand with no parking. A floor the person gives is kept, and the plan says where the block cannot hold it (`principles/shopsBlock.ts`, OPEN_QUESTIONS Y44).
- **Apartment blocks are laid out inside, with shops below on request (December 2026).** Bars 18 m deep and at most 70 m long stand at the street, 15 m apart and 7.5 m off the neighbours, with surface parking behind on the shops block's layout. Storeys start at 4 and rise to 6 only where the homes do not fit. The homes drawn never pass what the spaces can serve, at 1.2 a home and one for each 20 m² of shops; the plan says when a number the person gave does not fit. Shops are off until the person gives a floor, and take the ground floor from the end nearest the way in (`principles/apartmentBlock.ts`, OPEN_QUESTIONS Y45).
- **A block's parking can be edited (built December 2026).** On the card of a shops or apartment block the person sets the number of spaces, whether the parking is behind or beside the building, and the street its drive uses. The same layout runs again on every edit, so sizes, accessible spaces and islands stay right. A setting that does not fit is kept and said, and the rest still hold. Fewer spaces than the rate asks for are drawn and flagged. The settings are saved with the block, stay with it when blocks are placed again, and undo. **Next:** the edges of the parking dragged by hand (Phase 15).
- **Walking routes inside blocks (built December 2026, `principles/blockWalks.ts`).** One check reads every kind of laid-out block the same way: each entrance, accessible space and bay of parking must have an unbroken walk, marked crossings included, to a street beside the block. The layouts draw the walks: paved ground in front of shops, a walk beside the parking and out to the side street, a walk through the rows to a second bay or a building at the back, front walks to townhouse doors, and a passage to the parking behind a main street. A public walkway that ends at the block is joined on by a straight walk where one fits. A gap is said on the block's card and in the notes, never hidden. A door on a shared townhouse lane counts as reached along the lane. **Not yet:** curb ramps and slopes, routes to parks and transit stops beside the block, and the bays of a mixed use block, whose parking has no spaces drawn.
- **Landscape inside blocks (built December 2026, `principles/blockLandscape.ts`, `principles/plantedBlocks.ts`).** Plan: docs/proposals/block-landscape-plan.md. Planting comes first by default. The layouts keep room before spaces are counted: a planted island wide enough for a tree at every row end an aisle passes, a strip where parking meets a street, a planted strip beside the walk through a lot of 200 spaces or more, and a waste pad beside the loading space. Then trees go in with their soil and their distance to paving, walks and buildings, and more islands are added only while the trees by the parking fall short of one for each 5 spaces. Hedges, a patio, bicycle racks, shared outdoor space and snow storage fill the open land left. The parking behind a main street is drawn space by space on the same row filler.
  - **Check:** each item meets the rule, is below it, or has "no rule found", with where the rule is written. In-force rows for Milton, Oakville, Markham, Clarington and Brampton are a setting (By-law, Advanced, Planting rules) and hold even when parking is favoured; everything else is an adjustable default from a guideline (OPEN_QUESTIONS Y47).
  - **Cost:** the same block is laid out again with parking first, and the card says what planting took. Over 335 test blocks: 2 to 4 percent of spaces, 1 percent of apartment homes, under 1 percent of shop floor. A switch on the card puts parking first.
  - **Planting in groups (built December 2026, `principles/plantGroups.ts`, `principles/parkPlanting.ts`).** Plan: docs/proposals/planting-mix-waste-parks-plan.md. Spacing, soil and counts are limits to check, never a pattern. Rows stand only in parking islands and along the edges of parking, and only as many as the checks ask for. Everywhere else trees stand in uneven groups of up to 7, each joined by a bed of shrubs and ground cover: evergreens round service places and on the north and west, small flowering trees by the doors, large shade trees at the ends of the street side, with the middle of lawns open. A test fails when planting outside the rows repeats its own spacing above 0.4 (1 is a grid). Low berms at 3 to 1 with 0.25 m contours where the land is wide enough, seat walls on shared lawns, planters on patios. Each group is drawn from its own place, so a small edit moves only what is near it. Snow storage is set aside before the groups. Park blocks are planted round the edge once the lots are settled.
  - **The ground of a park (built December 2026, `grading/parkGrade.ts`).** Each park is graded with the site. It meets the street and lot lines at their finished levels and open land beside it as it is, follows the land elsewhere, and eases only the open middle (5% at most where the edges allow). Every point falls at least 2% to a street, to lower ground or to a catch basin, and away from yards. It moves up or down as a whole until its own cut fills its own fill, berms included. Streets are balanced first and do not move for it. The Grading view draws its contours at 0.25 m, basins and levels; the check lists cut, fill and drainage for each park. A park that cannot meet these says so. Fields and courts will ask for their own slopes when the program is built.
  - **Rules:** a planting rule in force that a block falls short of is a violation and fails the design. Guidelines stay on the block's card.
  - **Not built:** the shared court between townhouse row ends and gaps through its spaces, shops with stacked townhouses behind, rain gardens in islands, planting plans by species, and dragging any of it by hand (Phase 15).
- **Waste and loading inside blocks (built December 2026, `principles/waste.ts`, `principles/truckRoute.ts`, `principles/wasteChecks.ts`).** Plan: docs/proposals/planting-mix-waste-parks-plan.md. Values and open points: OPEN_QUESTIONS Y50.
  - **Truck route.** One search over where a truck of the guide's size and turning radius can be, from the street in to each stop and out again going forward, with one straight reverse no longer than the guide allows. The path and the ground it covers are drawn. Turning off the street itself is not tested. Slope is listed as not checked, because a block has no levels yet.
  - **Homes with their own door** have a storage box at the back of the garage and a set-out spot beside the driveway, clear of spaces, walks and curb returns. A home without either is flagged. **Shared containers** have a staging area, paved, between the front of the truck and the gates, where they wait on collection day. Its size is the municipality's own (Toronto, Richmond Hill, Peel), else Toronto's as a suggestion; Hamilton's is shown but not applied until it is confirmed as in force. The enclosure moves back to make the room, or its bay for bulky items moves beside the bins. Without a side street the lanes make a loop with a drive at each end.
  - **Collection at an apartment building (built December 2026).** Containers are kept in the garbage room under the chute. On collection day staff roll them along the service corridor and out by a double door to a staging area beside the building. The collection truck pulls in there from the aisle, going forward, in a bay that also takes in the first loading space, so delivery trucks use it too. No outdoor enclosure is drawn. The room is sized by the municipality (Toronto, Richmond Hill Table J-4), else by Toronto's rule as a suggestion.
    - *When containers go outdoors.* Where the ground floor has no room for the garbage room, or the bay would cost more than 10% of the homes (a Plot choice); the block's notes say which. Stacked townhouses always have outdoor enclosures. The card lets the person choose either.
    - *Sizes from the turning check.* The bay is 30 m long from the cross aisle, and aisles on the collection route meet with curbs of at least 8.5 m radius. Both are suggestions found by driving Toronto's front-end truck through 16 layouts: before, it failed on nearly all of them; now it gets in and out of 12, has no stop on 2 blocks 60 m wide, and fails on 2 of 80 x 65 m, which the check says. Two parking bays are too close for the truck to turn back on itself, so those blocks have a second way out even where there is a side street. Over 60 block sizes this takes about 4% of the apartment homes.
  - **Shared bins** are counted from the homes, compacted for apartments. The enclosure stands at the end of a drive or cross aisle, so the straight approach is pavement and stays clear.
  - **Loading spaces** are drawn as the by-law in force asks, by floor area or homes, and are checked for number and for distance from homes. Where no rule was found, Plot draws one space and says so.
  - **What counts as a failure:** only a rule in force. A collector's guide is a warning on the card. A draft or unconfirmed value is a note and never shapes the layout.
  - **Cost:** the card says what the truck took, against the same block without it, and a setting gives the room back. Over the test blocks: 0.2 percent of shop floor, 0.3 percent of apartment homes; townhouses 9 percent without a side street, 3 to 4 percent with one, 1 percent with two. A shops or apartment block takes a way through only where that costs 10 percent of the floor or less; smaller blocks say there is no room.
  - **Homes that fit (December 2026).** A block that is laid out counts the homes its buildings hold, never more than were asked for. The plan label, block card, block list, site totals, traffic, shop demand, waste and loading all use that number; the number asked is shown beside it where fewer fit. A block with no layout keeps the number asked, or an estimate from its size.
  - **Not built:** circles at dead ends, enclosures sized by shop floor (no rule found), more than one enclosure on a drive for large stacked blocks, and a separate collection for the shops of a mixed block.
- **Mid-block connections through shops (built December 2026).** A commercial building longer than 50 m with parking behind is broken by a pedestrian connection, and the walk through the parking lines up with it, so people reach the main entrances on the street without going round the building. Entrances stay on the street; rear doors are for staff and deliveries and are not drawn yet.
- **Site services inside blocks (built December 2026, `principles/siteServices.ts`).** Values and open points: OPEN_QUESTIONS Y51.
  - *Fire route.* Every entrance must be within reach of the curb of a public street or of a route 6 m wide with a 12 m centreline radius: 45 m on foot for townhouses, 15 m for other buildings. The Ontario Building Code (`rulesets/ontario-building-code/fire-routes.json`) sets the least in every municipality, and a municipality's own stricter figure wins. The code is law for a building over 3 storeys or over 600 m² in building area; for smaller ones its figures are a suggestion. A dead end over 90 m needs a turnaround, tested with a 14.0 x 2.74 m fire truck; no standard gives its size, so the check asks for it to be confirmed with the fire department. The route is found by the search that drives the collection vehicle, so it is one a vehicle can follow, not a line drawn on the lane. It is checked for its setback from the entrances and for a turnaround on a dead end over 90 m, measured from the public street. Vertical clearance, grade change and hydrants are listed as not assessed. Lanes and aisles meet with the curb radius the route needs (9 m between 6 m lanes, where the truck needs 7.1): on 96 test townhouse blocks this took 2 of 4,331 homes, and about 1% of the floor of 18 shops blocks.
  - *Transformer.* The planting plan keeps one place for a transformer in each block, by a drive or the street, off the main front where it can, with its clear space free of buildings, spaces, entrances and planting. The utility decides the number, size and location.
  - *Yards.* Waste enclosures and loading spaces in the front or flankage yard fail only where a by-law in force says so.
  - *School sites.* Area, street frontage and a shared edge with a park are checked against the York Region public board's figures unless the person gives others; the area that education development charges can fund (Ontario Regulation 20/98) is a note. A school in the block list is elementary or secondary.
  - *Streets.* A selected street shows the municipality's own cross-section for its right-of-way width, or says none was found.
  - *Whose figure.* The municipality's value first, then the person's, then a suggestion; each check says which. Known gaps: larger shops blocks with a building at the back can have a dead end over 90 m or an entrance out of reach, and the check says so; curb lines and street trees are not drawn.
- **Turning round (built).** The lanes of a townhouse block form a loop, with a drive at each end, where a lane would run past 45 m with one way out or the loop costs no more than 5% of the homes. Elsewhere the lane and the drive form the turnaround, and the block's notes say how far a lane runs past it. Shared parking spaces open straight onto the drive or lane, and the sidewalk goes round behind them, so no car in a shared space crosses it. Private driveways still cross the sidewalk, as on a street. Known gap: waste enclosures stand only at the ends of the drives, so where the lot line leaves no room behind a drive a large stacked block holds fewer containers than it needs, with a long walk to them, and the waste checks say so. To build: enclosures beside the lanes; a hammerhead of its own at the end of a lane, and Toronto's private street limits (DIPS 4.2 and DIPS-6) in the Toronto rule set (Y53).
- **Rows that front a pedestrian walkway (maintainer, December 2026; built in part).** Only a street townhouse, on its own lot, needs direct street frontage. Every condominium form (condominium townhouses, stacked, back-to-back and stacked back-to-back) may have its entrances on a pedestrian walkway inside its own block. Built: where the green between two rows of condominium or stacked townhouses is at least 13 m, a row and 13 m deep, one more row stands in it with a walkway on each side and no lane. Stacked homes have an entrance on each side. Its homes need one shared space each, drawn along the lanes and where the drive crosses the green; the row is only as long as the spaces and visitor spaces allow, and gives up no more shared green than the block needs. The block's card can put that parking underground (condominium forms can have underground parking where the yield supports it), and says how many homes that adds and how many spaces it takes; the garage, its ramp and its cost are not drawn or estimated. To build: the same row for back-to-back homes and in a mix of ordinary and stacked rows; rows set end-on to the street; stacked back-to-back as a form; and a block with all its parking underground, so its lanes and driveways give way to homes and green. The fire route's walking distance (45 m) is checked for every row. To build: stacked rows of more than 600 m² kept shorter, or served on both sides, where their far entrances are over 15 m from the fire route; today the block's checks report it.
- **Underground parking (maintainer, December 2026; built).** For every condominium form and for apartments (`src/principles/undergroundParking.ts`). Parking is at the surface unless the person switches underground parking on, or it brings a large gain in homes: 50% more by default, a setting on the card, which also shows the homes gained. Plot draws the garage outline and its ramp, off a lane first and off a street where no lane serves, clear of the street line, corners, loading and walks. A townhouse row gives up as many homes as the ramp needs. Where no ramp fits, the card says so and Plot never chooses underground by itself. Spaces are counted by floor area; the aisles and columns of the garage are not drawn. Slopes are Richmond Hill's (15% heated, 6 m transitions of 7%), setbacks Vaughan's, the ramp width and landing Kitchener's. Kitchener's own slope, transition and curve sizes hold there (P12).
  - **Curved garage ramps (built December 2026, `src/principles/garageRamp.ts`).** A ramp is straight, a quarter turn, a half turn or a full circle. In an apartment block the ramp comes off the parking, beside a rear building, where that costs no more than 10% of the homes (a Plot choice); else off another street, and the block's notes say so. Plot tries a straight one first, then a quarter turn, then a half turn, and a circle only for a garage of three levels or more; the person can choose any of them, and the card says so where the chosen shape does not fit. The front street comes last. Where parking spaces stand in the only place for a ramp, the spaces are laid out again around it. A curve is held to the slope along the middle of its inside lane, which is steeper than the centre line. Sizes on a curve are what Toronto staff asked for on one site, shown as an example and not a rule; the card says "not found" for a municipality with no size of its own. The turning path and the sight line where the curve meets the garage are shown as not tested. Not built: a one-lane ramp with a signal for a small garage, and the ramps between lower levels.
  - **Vehicle turning check (built December 2026).** On request, Plot drives a collection truck, a delivery truck, a fire truck and a car through one laid-out block and back out, with every parking space full.
    - *Engine.* `src/principles/vehiclePath.ts` moves a vehicle, with a trailer where it has one, and gives two shapes: the body and the ground between the wheels. `turningSearch.ts` searches forward and reverse moves; reversing and changing direction cost more. A second step (`turningSmooth.ts`) drives the way found again with as little steering as it can, and is used only where it passes the same tests. The wheels stay on the pavement, the body clears everything solid, and a vehicle in reverse stays inside the property line.
    - *Published tests.* It comes within 1 m of all 51 corners tested from Toronto's Curb Radii guideline and matches 40 to the whole metre (`test/principles/vehicle-path.test.ts`). The route search gets round three printed corners at 0 to 1 m more than the printed radius, never less. Tests also hold it to a dead straight aisle, one swing at a corner, and left turns as good as right ones. A collection truck on an Ottawa turning template, driven through its 270 degree turn, comes within 0.03 m of the three radii printed. Published numbers are never adjusted.
    - *Results.* Pass, At risk or Fails, with the rule, the place and the distance (`vehicleCheck.ts`, `blockTurning.ts`). A vehicle that stands in for a municipality's own is at risk at best. A failed collection truck brings up the municipality's own words on private collection, or "not found".
    - *Vehicles.* 41, with sizes in `rulesets/vehicles` and limits by municipality in `rulesets/turning`. Where a size that turning needs was not found, such as a steering angle, Plot says whom to ask, takes the figure from the person and does not drive the vehicle until it has one. A truck from one project is an example to pick, not the usual one. The person picks and edits vehicles for the whole project; an edited one is marked custom.
    - *Winter.* Snow with no place on open land goes on spare spaces only, never a required or accessible one. Summer and winter counts are shown and the check runs again.
    - *Drawing.* The ground the body covers, the track of each wheel (rear solid, front dashed), reversing in red, and the vehicle from above, to scale, where it starts, stops and ends. The card shows each vehicle with its sizes.
    - *Contact is a fail (December 2026).* Room is tested under the whole body, thin walls and posts count, and close calls are settled on the shapes as drawn. `test/checks` holds tests written to prove the turning, stormwater and cut and fill results wrong.
    - *Label.* A planning check, not an engineer's swept path drawing.
    - *Not built.* The turn off the street, streets and turning circles (still `truckTurns.ts`), aisles inside a garage, the way containers are rolled across the staging area, overhead wires and trees, two trucks meeting, and moving the layout to fix a failure. The route check under waste collection uses one turning radius and can pass a truck that this check fails.
- **Apartment form (maintainer, December 2026; built).** `src/principles/apartmentForm.ts` sets the height from the municipality's apartment zone (`rulesets/apartment-buildings`), lowest zone first, or from the width of the street up to 45 m where none is chosen. Mid-rise buildings step back above the street wall, at the front, the flank and the rear; above the height that calls for a tower, a base carries towers held to a largest floor, a distance apart and a distance from lot lines. The person can set the storeys and the zone. A by-law figure can fail the block; a guideline is a warning. Still to do: the rear building of a deep block steps back toward the lane, not toward the street behind it; shadows; the distance to buildings on other lots (P22).
- **Zoning test (maintainer, December 2026; built).** `src/principles/zoningTest.ts` tries each storey in turn on the block: what is left after the yards, step-backs, angular plane and tower distances at that height, and the floor space, density and lot area limits. It names the first rule that stops the block and what easing it by a metre would add. Rules in force, rules in draft or under appeal, and guidelines each get their own answer and are never mixed (section 20.1). The card then measures what is drawn: yards at every height, distances between buildings and towers, lot width and area. A tower's distances come from the municipality's by-law first, then its guideline, then Toronto's tall building guideline as advice. A by-law can fail the block, a guideline only warns, a rule under appeal says so, and a height that is on a map is asked for, never guessed. The person can enter the height, floor space ratio and tower area. **Zoning table (CSV):** rule, required, proposed, result, difference, whose rule, source. It gives no planning opinion and never calls a deviation minor. Hamilton (R3, R4, R4a, TOC1, TOC3, TOC4, C4, C5, D1), Richmond Hill (centres and corridors) and Ottawa (section 207 towers, N4 to N6 from the published Part 8) are added. Still to do: one table for the whole plan; site exceptions for yards; landscaped area and facade rules; the Ottawa hub, main street and corridor zones (Part 9). Storeys set by hand always give a building where one fits: with more homes than the block holds, Plot draws the most that fit and says how many are left.
- **Apartment floor plans and pickup (maintainer, December 2026; built).** `src/principles/apartmentFloor.ts` draws a simple floor plan for each apartment building (corridor, homes, exit stairs that stack, lifts) and tests depth, window to corridor, dead ends, walking distance, exits, homes for each lift core, corridor daylight, blank sides and floor efficiency. `src/principles/pickup.ts` places pickup and drop-off near a lobby: a lay-by with an accessible loading zone (way in, stop and way out, driven forward with the curb on the right, never counted as parking) and ordinary spaces beside it. `src/principles/pickupStreet.ts` first looks for the lay-by on the street nearest a principal entrance: never on an arterial, clear of corners and driveways, the sidewalk carried round behind the level aisle. Where the street is an arterial, of unknown class or too tight, the lay-by goes on the site and the card says why. The person can choose either. It tests the count, lay-by, side aisle, vehicle space, height, distance to the door, turning, route and clashes. Each result reads Fine, Warning, Stop or Not tested, and names its basis: Building Code, guideline or Plot suggestion. Every limit is in `rulesets/plot-design-defaults/apartment-checks.json`. The card also shows the share of the zoning envelope used. Next: building types, office floors, column alignment, spacing between buildings and podium uses.
- **Amenity space (maintainer, December 2026; built).** `src/principles/amenity.ts`. Rates come from the municipality's own ruleset (`rulesets/amenity`) by zone, building type and number of homes, never one default, with indoor and outdoor space counted separately. A municipality or zone with no rate found reads "not found" and is never treated as zero; a by-law under appeal is a warning. The person may set an indoor and an outdoor rate for one block, or for every block at once, and may choose where the space goes.
  - **On an upper floor.** The room stands on the first floor above a base or step-back and opens onto the roof beside it, held back from the roof edge by the municipality's own distance. Homes given up are shown. A roof with no amenity room beside it is not counted.
  - **At the ground.** The room goes at the end or side of the building with the most open land, and the outdoor space starts at its door. Parking islands are not counted.
  - **In a building of its own.** Townhouse blocks, and sites that mix forms, may share one amenity building, no nearer a street than the homes, reached by a walk from the walkways or, where none is near, from the shared lane.
  - Checks give a warning or a stop where the space is short, where indoor and outdoor space are apart, or where the walk is long. The number of people a room or roof may hold and its exits are shown as not tested.
  - Not built: amenity space for homes above shops on main street blocks; several amenity buildings on one block; a mix of upper floor and ground in one building chosen by hand; private balconies and yards counted where a by-law allows it (Y57).
- **Zoning set block by block, and a zoning amendment plan (maintainer asked, December 2026; not built).** Three parts. (1) At the block planning stage the person gives each block a zone, or a proposed zone, as well as a use. A block with none keeps the zoning of the site. (2) Plot lists the site-specific provisions the design would need, for one block or across the site: each rule the design does not meet, with the clause, the amount required and the amount proposed. The person decides which become proposed provisions and which are design faults to fix. (3) At export, or just before the plan is final, Plot makes a draft zoning by-law amendment plan: the land by existing and proposed zone, zone boundaries dimensioned to the property lines, a table of proposed provisions, and a legend. It is a draft for a planner to review and never by-law text ready to adopt. It uses the zone lists already in the rulesets and the "required" and "provided" amounts every violation carries. It belongs with the subdivision and site plan scales (`docs/proposals/user-journey-review.md`), so settle that first.
- **Building cores and service rooms (maintainer, December 2026; built).** `src/principles/buildingCore.ts` lays out lifts, exit stairs, the garbage room with its chute, the electrical room and the pipe space, with their walls. A long floor has a stair near each end, at the outside wall, and a bank of lifts and rooms between them. A tower has one core with a corridor round it. Two separate conventional stairs are the usual choice, with their doors at the far ends of the core; a scissor stair is used where the floor plate is too small for them, or where the person picks it. Walls between homes stand over one another from floor to floor where they can, and a check gives the share. Where homes round a tower's core would be too deep, the corridor moves out and the middle is for lockers and amenity rooms. Homes are drawn round a tower's corridor as well as along a bar, and a wing beside the tower joins the same corridor. Every home has a door on the corridor. A conventional stair is drawn as two flights with a well between them and one line of travel that turns on the half landing; a scissor stair as two straight flights with a wall between them, each with its own arrow and a landing and door at each end. Doors are drawn. At the ground a conventional stair lets out by a passage beside it, which also has a door from the corridor so the ground floor uses the same exit, as its half landing leaves no headroom for a door in the outside wall. Lifts have a cross. A core is the same on every floor. `src/principles/serviceRooms.ts` lists rooms at the ground, below and on the roof, and warns where they do not fit. `src/principles/groundFloor.ts` plans the ground of every building: shops at the street, each with a rear door on a service corridor that leads to their garbage room and out by its own door near the loading space, apart from the lobby and the exit passages; a shop holds its own storage and takes the length of street its floor area needs; a rear entrance from the parking; and homes where there are no shops and the depth suits one, else amenity space. Every room and home has a door on the corridor; a transformer vault opens outside. A fire control room is for high buildings only. `src/drafting/entrances.ts` marks doors by kind on screen and on sheets, with a legend: solid triangle for a principal entrance, outlined triangle for a secondary one, arrow out for an exit only, and a pair of small triangles for service double doors. A size from one project or manufacturer is named as an example; a size not found stays blank for the person to enter. The person picks the floor drawn, the stairs, the lifts and any room size. Every figure is in `rulesets/plot-design-defaults/building-core.json`.
- **One setting for the rules inside blocks (December 2026).** `towns` in rulesets/index.json lists each municipality with its planting, waste, loading and site service rulesets. With none chosen a block is a representative example from defaults. With one chosen, its own rules replace the defaults where they were found, and every check says which it used.
- **Main street rows on a rear lane (December 2026).** A setting under Rear lanes. Where a lane runs through a block with its long side on the main street, the main street half takes rows of 7 to 12 narrow homes, each on its own lot 6.2 m wide or more, with a wider lot at each end. Garages stand on the lane with no driveways, and other homes always back onto the far side of the lane, so no lane has one side only. The main street is the widest class of street drawn, where there is a narrower one too. The rows come from the street, not the housing mix, so the mix table lists them beside it, and their homes count as townhouses. Every row home is a home. The person may make a number of them live-work units, with a work space in the front 9 m of the ground floor, from the shops already placed outward, else from the way in off the busiest outside road. A live-work unit suits an office, studio or salon: it has no customer parking or loading, so it counts as a home and never toward shop floor. Shops belong in a shops block, a mixed use block, or below apartments or stacked townhouses. A block can be left out by hand. Front yards follow the zoning loaded, which may hold the rows further back than main streets usually have. Dimensions and sources: `rulesets/plot-design-defaults/main-rows.json`, OPEN_QUESTIONS Y43. The hierarchy and cluster styles rarely give a block deep enough for a lane, so rows come with the grid laid out for lanes. Still to build: end lots shaped for a corner shop, and shops below stacked townhouses.
- **Design review (December 2026).** The Check step holds the plan against municipal design guidance, each line with its source (`app/designReview.ts`, OPEN_QUESTIONS Y36). It is advice and never a violation.
- **Houses on lots (December 2026).** Every freehold lot takes a house, garage and driveway from a short list of plans, and lots no plan fits are named in the design review (section 7.6).
- **Next from the design guides, in order** (`research/design-gaps.md` has the full list of 24): parks and ponds placed to pass the review; streets, not rear lots, along parks and busy edges; a green network joining them; more than one neighbourhood on a large site; step-down beside existing houses; rear lanes (section 7.5).
- **Block access:** every block the system makes gets proposed entry points (driveway or private road), placed to respect the corner clearance and intersection spacing of the ruleset; the person can move them, and blocks for site plan mode (Phase 12) start from them.
- **Stormwater pond estimate** on large sites: drainage area times a storage rate from a cited municipal criterion in a ruleset (or the person's entry until one is transcribed), placed at a low point (Phase 16) and labelled as an estimate. **Built (December 2026):** `stormwater/pondSize.ts`, from the Ontario manual's wet pond tables, for a pond left without a size in the block list (docs/METHODS.md, section 9). Flood storage is counted only where the person gives it.
- **Parkland:** a slider between land and cash-in-lieu within what the ruleset allows (section 22 and the parkland rulesets), with a caution on small sites where land dedication is rarely taken; the land budget and yield follow the slider.
- **Accept when:** each program places and reports on the 10 ha fixture; every generated block has an entry point meeting the clearance rules or a stated reason it has none; the pond estimate reports its area, rate and citation; moving the parkland slider changes the land budget and yield by the expected amounts.
- **Status (December 2026): mostly built.** Open: park types and program, proposed and movable entry points, the parkland slider, main street buildings on plan sheets, and the items the audit placed here (start of section 14).

### Phase 18: Imagery underlay and assisted tracing
- **Why.** Section 24: a person may start from an aerial image rather than a survey.
- A georeferenced image underlay from an open source with a compatible licence (or the person's own file); tracing of the parcel or assembly, existing buildings, driveways and tree lines with snapping to strong edges; the person confirms each traced line. Automatic extraction is not attempted: from imagery alone it is not reliable enough for planning.
- **Accept when:** an open-data orthophoto fixture can be placed by two points, a parcel traced with snapping, and the traced parcel runs through access, streets and lots like a surveyed one.
- Not started.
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

Check every licence before adding a dependency, and confirm it again on the package page at install time. Prefer MIT, ISC, BSD, Apache 2.0 or BSL-1.0. MPL-2.0 is acceptable for development tools only. Keep anything GPL, LGPL or AGPL out of the core. Add a library in the phase that needs it, not before, and load heavy ones (pdf.js, OCR, 3D) only when the feature that uses them is opened, so the app stays light and works offline.

**Credit and attribution**
Credit lives in the code and the repository, not in the interface. The one place in the app that shows it is the About panel.
- Every package the built app ships is credited in `NOTICE`: name, licence, copyright holder as the licence states it, and what Plot uses it for. A package that brings its own NOTICE file (some Apache 2.0 packages) has that text carried into Plot's NOTICE. The credit lands in the same change that adds the package; `npm run check:notice` fails when a runtime dependency has no entry, and runs with the other checks before every push.
- The module that wraps or first imports a third-party package opens with a one-line comment naming the package, its licence and "see NOTICE". Packages bundled inside a dependency (for example geotiff's decoders) are credited under that dependency. Development-only tools are listed once, together.
- Methods taken from published work are credited in a comment at the function that implements them and in `NOTICE`, with the reference, and say whether the code was written from the paper or adapted from a named implementation (only permissively licensed code may be adapted).
- Ruleset values keep their citation in the ruleset file; open data keeps its source and licence in the fixture notes and in GIS export metadata.
- **About panel** (the ⋯ menu): what Plot does (preliminary analysis prepared from user-provided inputs); the disclaimer, read from `NOTICE` (results are conceptual in nature only, for discussion purposes only, not to be relied upon or used in any submission to a public body, and are planning-level drafts, not legal surveys or engineering designs); the version (package version, build date and commit, set at build time); the edition of every bundled and custom ruleset with how many of its values have been checked against the source; how project data is kept (in the browser and exported files, no server, tile requests only when the map is on); the creator credit, licence and source repository; and the credited packages, fonts and data sources generated from `NOTICE`. No separate credits page, banner or per-screen credit. Built in Phase 7.
- **Exception required by a licence:** OpenStreetMap's ODbL and the tile usage policy require visible attribution wherever the map is shown, so the small map attribution stays on the canvas while the basemap is on, and on any sheet or image export that includes the basemap. Any other source that requires on-map attribution is treated the same way, and only those.

**In use**

| Need | Library | Licence | Notes |
|---|---|---|---|
| Offsets, booleans | `clipper2-ts` | BSL-1.0 | Setbacks, landscape strips, clipping bays to the site |
| Robust orientation tests | `robust-predicates` | Unlicense | Geometry kernel |
| Triangulation, breaklines | `delaunator`, `@kninnug/constrainautor` | ISC | Terrain TIN (section 19) |
| Projections | `proj4` | MIT | CRS presets (section 4.7) |
| DXF read | `dxf-parser` | MIT | DXF write is Plot's own `src/io/dxfWrite.ts` |
| GeoTIFF read | `geotiff` | MIT | DEM import |
| GeoPackage read and write | `sql.js` | MIT | With Plot's own WKB and QML writers |
| Zip (Shapefile sets) | `fflate` | MIT | |
| PDF read | `pdfjs-dist` | Apache 2.0 | Loaded on demand; survey review and vector PDF import (sections 4.6, 21.6). PDF write is Plot's own `src/io/pdfWrite.ts` |
| Ruleset validation | `ajv` | MIT | `npm run validate:rulesets` |
| Canvas, UI, state | `konva`, `react-konva`, `react`, `zustand` | MIT | Undo, workers and sheet output are Plot's own code |
| Property tests, end-to-end tests | `fast-check`, Playwright | MIT, Apache 2.0 | |

**Planned, by phase (not yet installed)**

| Phase | Need | Library | Licence | Notes |
|---|---|---|---|---|
| 7 | Spatial index for constraint, overlap and snapping queries | `flatbush` (static) or `rbush` (dynamic) | ISC / MIT | Lot, envelope and aisle against easements, widenings and reserves; keeps checks fast as lot counts and survey entities grow |
| 8 | OCR of scanned surveys and registers | `tesseract.js` with English trained data | Apache 2.0 | Loaded on demand (several MB). Text found by OCR enters the review at lower confidence than a text layer; a scan still never becomes geometry on its own |
| 8, later | Line detection on scans for tracing and georeferencing aids | OpenCV.js | Apache 2.0 | Only if OCR proves useful; large download |
| 9 | Street and trail network graph | `graphology` with `graphology-shortest-path` | MIT | Walking distance to parks, greenway continuity, block permeability (section 22) |
| 9 | Integer and linear programming | `highs` (HiGHS compiled to WebAssembly) | MIT | Parkland allocation and dwelling mix; replaces OR-Tools, which has no maintained browser build |
| 10 | Label points inside irregular lots, parks and blocks | `polylabel` | ISC | Pole of inaccessibility; sheets and the mock-up |
| 12 | 3D massing preview | `three` with `earcut` | MIT / ISC | Loaded on demand from the site plan mode |
| 12 | Sun position for shadow studies | `suncalc` | BSD-2-Clause | Shadow study dates and times come from a ruleset with a citation |
| Any | Accessibility checks in the end-to-end tests | `@axe-core/playwright` | MPL-2.0 | Development dependency only; used by each clutter and focus pass |
| Later | Basemap as one static file | `pmtiles` (Protomaps) | BSD-3-Clause (code), ODbL (OSM data) | Served from the app's own host; removes reliance on OSM's public tile servers, whose usage policy does not allow apps to lean on them |
| Later | Address search outside open address data | Photon, self-hosted | Apache 2.0 (code), ODbL (data) | Only if search must reach beyond the municipal address points below |

**No library exists; build from a ruleset**
- Vehicle turning paths (site plan mode, section 20): built from design vehicle dimensions held in a ruleset with a citation.

**Open data (each fixture or layer records its source and licence)**
- City of Toronto Open Data (Open Government Licence, Toronto): Zoning By-law 569-2013 GIS layer, property boundaries, address points (address search with no outside service or key), topographic contours, parks.
- Ontario GeoHub (Open Government Licence, Ontario): Ontario Road Network, elevation models, wetlands.
- Natural Resources Canada HRDEM (Open Government Licence, Canada): high-resolution elevation.
- Conservation authority regulated areas: confirm each authority's data licence before use (open question G31).
- OpenStreetMap (ODbL): attribution always; share-alike applies to any database derived from it that Plot distributes, which matters for GIS exports that mix OSM features with the layout.

**Keep out of the core**
- GPL or AGPL: `glpk.js`, LibreDWG, `cityseer`, CGAL builds under the GPL. A straight skeleton, if needed, is written in TypeScript on `clipper2-ts` and `robust-predicates`, not taken from CGAL.
- `gdal3.js`: licence and download size to be confirmed before any use; `geotiff` and `proj4` cover the current need.
- DWG: converted to DXF outside Plot with an external converter, never linked.
- Reference methods only, reimplemented in TypeScript: OSMnx, momepy (BSD/MIT) for street network and morphology metrics.
  - *Proposed, not built:* the prevailing direction of the streets around a site, from their bearings folded to a quarter turn and weighted by length (the idea behind OSMnx orientation order), with how strongly they agree. Nearer streets count more. It would be a choice for the grid beside the property lines, and never outrank a street the person drew.

**Considered for the lot cutter and not added (Phase 8, December 2026)**
- Straight skeleton: `straight-skeleton` 2.x and 3.x, `@matthewjacobson/str8` and forks of them: rejected. They are MIT wrappers, but the WebAssembly they ship is CGAL's `Straight_skeleton_2`, which is GPL-3.0 or commercial, and the bundles are about 2 MB. `straight-skeleton` 1.x (MIT, pure TypeScript, a port of a C# Felkel-Obdrzalek implementation): rejected as not robust enough. On 300 random star-shaped concave polygons, 10 (3.3%) threw or returned faces whose areas did not sum to the polygon. It passed 200 orthogonal staircase polygons. `straight-skeleton-geojson` (a port of the same code) says itself that it is not robust. Plot keeps its own skeleton in `src/generators/lots/cells.ts`. It is a generalised Voronoi of the frontage chains, built on `delaunator` from 1 m samples and clipped with `clipper2-ts`. On a convex block this is the straight skeleton. At a reflex corner it follows the medial axis, so the cut between two strips bends rather than running along the bisector. The partition and nearest-chain property tests in `test/generators/lotCutter.test.ts` exercise it on concave and acute polygons.
- `polylabel` (ISC): not added yet. The label check (K) is an exact erosion with `clipper2-ts` (`offset` by minus the label inset); polylabel would only approximate it. It stays planned for Phase 10 label placement.
- `simplify-js` (BSD-2-Clause): not added. Lot lines are simplified across shared walls (`simplifyPartition`, `straightenWalls`, `collapseShortEdges`), so that neighbours keep identical vertices. Simplifying each ring on its own, which is what simplify-js does, would open gaps between lots. Plot's own Douglas-Peucker already covers single lines.
- JSTS: not needed; `clipper2-ts` does the erosion tests.

**Prior art to study (not dependencies)**
- Vanegas et al., "Procedural Generation of Parcels in Urban Modeling" (Eurographics 2012): the standard skeleton and OBB lot subdivision methods. `stavguo/obb-parcelling` is a small readable implementation. The lot cutter (Phase 8) follows its skeleton method (strips to a shared spine, corner faces merged into a neighbouring strip, equal division along the street). It was written from the paper; it does not use OBB splitting, because OBB parcels can be cut off from the street.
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
3. **Lot grading (stage 1).** Lot drainage type (F, FS, BS, WO; R accepted as an override, graded as FS; a derived attribute whose letter codes are displayed only under the Toronto ruleset, section 19.7) from the fall of the existing ground and ruleset slopes. A lot free to drain front-and-side or back-and-side takes the design that stands closer to the existing ground (compared after removing one common offset, and averaged with the lots that share a side lot line); back-and-side puts the ridge at the front wall and drains the rear yard to a rear catch basin. First-floor and pad level from the street line, the driveway rule, the side swale reaching the street at its minimum slope with its full depth, and the basement rule (road centreline less 1.7 m when the HGL is unknown, HGL plus freeboard when it is). Pad and swales follow existing ground where the rules allow, which limits earthwork. Output: lot corners, house corners, swale high points, swale inverts with banks, rear catch basin locations.
4. **Proposed TIN.** Constrained triangulation of the designed lines, the road profile and existing ground outside the graded area (survey points, or a coarse sample).
5. **Grid analysis (stage 2).** Proposed surface sampled to a grid, swale inverts and road centrelines burned in, inlets (rear catch basins at rear swale low points, road sags, user inlets) treated as drains. Depressions not at an inlet are ponding.
6. **Checks (stage 2).** Lot and rear yard slopes, vertical transitions, swale slope, depth, side slope, alignment change, rear swale length and catchment, driveway slope and reverse grade, grade away from the house, basement floor, retaining walls implied by level changes (at the site boundary the change of level is first taken up by a slope no steeper than the swale side slope rule, 3:1, across the room between the boundary and the house; a wall is flagged only for the height left over), ponding, road grades.
7. **Earthwork.** Grid-method cut and fill between the existing and proposed surfaces over lots and right-of-way (the mean change over each cell, METHODS section 16), a balance (import or export) and an O. Reg. 406/19 note. The land asked for is shown beside the land measured, with a note where there is no data.
8. **Stormwater (stage 2) and water balance (stage 5 slice).** Catchments to inlets with area-weighted runoff coefficients (Table 21), Rational flow with the Toronto IDF (Table 20), modified Rational storage for the 100-year post flow held to the 2-year pre flow, and the first 5 mm retention estimate. A missing coefficient or inlet time gives "not found", never a flow of zero.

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
| Major overland route (19.7) | Check: a flow path only, with no depth or velocity |
| Block grade (19.7) | Rule-based proposal that the designer edits and pins |
| LID storage (19.7) | Estimate from user-supplied dimensions |

### 19.5 The UI
Built, except where noted. **Site step:** Import topo (DXF, CSV PNEZD, GeoTIFF), a layer role table (spot heights, contours, breaklines, ignore) with automatic guesses, datum, vertical offset, file units and horizontal shift fields, findings listed worst first (blocking ones stop grading), and a disabled "Use open elevation data" item (import a DEM file instead). The ground is stored in the project (`doc.ground`, migrated) as the file read it; roles, units, offset and shift are applied when the surface is built. **Terrain view** (off by default; `T`): hillshade or slope bands (a lightness ramp tested for colour-vision safety), contours with labels, flow paths and ponding spots. **Grading view** (registered in `views.ts`, offered once there is ground): lot drainage type arrows, first-floor levels, swales with their fall, spot elevations, and a cut and fill or catchment shading; click a lot or a spot to pin its level (scrubbable, saved in `doc.grading.pins`). **Check step:** violations and advisories grouped by rule with citations, rules with no standard loaded listed quietly, stormwater (peak flows, storage, release), earthwork (cut, fill, net, import, export, excess soil note) and water balance, each number with a Why card. `gradeSite` runs in `gen.worker.ts` (`terrain` and `grading` requests, `src/app/gradeRun.ts`), debounced, with a quiet status line. Every grading screen carries "Preliminary. A licensed engineer designs and seals the final grading plan." The GeoPackage, Shapefile and GeoJSON exports add `contours` and `swales` line layers; spot elevations are not exported (the writers have no point layers yet). A grading sheet for Draft and LID entries for the water balance are not built.

### 19.6 Not covered
Earth moved as a cost in the choice of streets, and a street pattern that traps water failing, are decided and not built (27, D4).

Whole-site optimization (stage 3 and 4 of the research plan: HiGHS), SWMM export, quality storage (MOE Table 3.2), annual water balance, overland flow depth and velocity, sewer design, sag overflow level, daylighting and cross-section corridors, TIN-native flow, road profile K values, and curved or irregular swale alignments beyond straight lot lines.

### 19.7 Changes from the engineering drawing study (Phase 11)

From a review of 45 public Ontario grading, drainage area and servicing plans (`research/engineering-drawing-conventions.md`). The values observed there are municipal or consultant conventions, not rules; a jurisdiction value goes in a ruleset with a citation or in `rulesets/OPEN_QUESTIONS.md` (G21 onward), and Plot adds none until a source is read.

- **Drainage display.** The default lot and block drainage display is a **pattern arrow with the percent** (one arrow per lot or block). The Toronto letter codes (F, FS, BS, WO, R) are shown only when the Toronto ruleset is bound; none of 15 sampled grading sheets from five other municipalities used them. The lot drainage type stays a derived attribute either way.
- **Jurisdiction settings.** Values such as the swale minimum (2 percent on urban lots, lower on commercial and rural swales in the sample), the maximum slope at property lines, the retaining wall engineering threshold, the driveway grade advisory, the private road minimum grade and the percent decimals are jurisdiction values read from the bound municipal ruleset. Driveway advisories are shown quietly.
- **Municipal ruleset split.** Municipal grading rulesets are separate files per municipality (Toronto, Mississauga, Ottawa, Guelph, Oakville, a rural township, and the others in `research/standards-backlog.md` section 3), not one Ontario set. A non-Toronto project with no grading ruleset reports each grading rule "not checked: no standard loaded".
- **Runoff coefficient method switch** (`runoffCoefficientMethod`): `landUse` (today's Toronto Table 21), `surface` (building, driveway, road, sidewalk, landscaped, external, with a composite per catchment), or `imperviousness` (user-supplied formula parameters, such as C = 0.70 I + 0.20 read in one sampled plan; whose formula Plot uses is an open question). Every catchment reports an area and C table (area, impervious and pervious, C, controlled or uncontrolled, release rate, storage) and a pre and post summary.
- **Block grading type.** The layout input gains `block` (polygon, kind: multi-unit, park, SWM, employment, private road) with a pad, **one drainage arrow with a slope, corner spot elevations** and walls (length and maximum height). This is how very large draft plans are graded in the sample. Condominium private roads and townhouse rows use it, with the private road at a minimum grade from the ruleset and the first floor level stepping with the ground along a row.
- **Overland flow route output.** A polyline per sag or block with a downstream outlet, as a plain flow path (no depth, no velocity), drawn as a large hollow arrow separate from the minor-flow arrows. It uses the ponding and flow path analysis already computed in stage 2.
- **LID placeholder objects**, each with user-supplied dimensions and credit only from depths the user supplies, as today: infiltration trench (length, width, depth and void ratio give storage in m3), soakaway pit, underground tank (volume), rooftop storage (roof area, ponding depth, release per drain), green roof area. Plot sizes none of them; the sheet says "final sizing at detailed design".
- **New labels** (section 19.5 Grading view): high point (HP) and low point (LP) words, driveway and yard percentages, "m @ %" for length and grade on a line, top and bottom of curb (TC, BC), wall top and bottom elevations and a length and height callout, 3:1 slope hatch, the infiltration trench symbol, and existing spot elevations in grey with the suffix "EX." beside proposed ones in bold.
- **Servicing placeholders only.** Named street-corridor lines for sanitary, storm and water along each right-of-way with an overridable default diameter and one outlet point per system; units and population per catchment (from section 18); a hydrant coverage overlay. No pipe sizing, inverts, grades or connection detail.
- **Grading sheet** (after the Draft sheet exists): title block, notes block, legend, key plan, benchmark note, and empty seal and certification boxes. Plot never fills a lot grading certification.
- **Still not covered:** overland depth and velocity, pipe sizing, hydrant layout, foundation drain and sump pump layout, existing and proposed section sheets, driveway culverts.

### 19.8 Gaps found in review (2026-12-23)

- **Low impact development has its entry (built December 2026).** The Analyse step lists rain gardens or bioswales, infiltration trenches, soakaway pits, underground tanks, rooftop storage and green roofs, each with the person's own dimensions and no defaults (`stormwater/lid.ts`). Sized features are drawn to scale on the mock-up and the grading view. Only features that keep water on the site count toward the water balance: rooftop storage, and a tank whose water is not reused, hold a storm back and let it go. **Suggested places** come with a reason and no size: the low side of parks, the low end of rear lanes, and boulevards beside corner lots where no driveway crosses. Still to build: LID on the grading sheet (which does not exist yet) and on a block's site plan, the release rate of rooftop drains, and soil and groundwater limits.
- **What the two estimates cover (December 2026).** Cut and fill compares existing with finished ground over the lots, streets and lanes. It leaves out basements, topsoil, road base, ponds, parks and other blocks, and the panel says so. The water balance counts the houses, garages and driveways drawn, blocks laid out for townhouses, a main street, shops or apartments, and the whole right-of-way; a block with no layout (a school) is named as not counted. Still to build: basement and pond excavation in cut and fill, and the paved share of the right-of-way.
- **Rear lanes are graded (built December 2026).** A lane has its own profile, held at the street lines where it meets them and following the ground between, with a catch basin at any sag. A lot on a lane (type FL, Plot's own code) drains to the street in front and to the lane behind, with no rear swale, rear yard basin or driveway test. The lane counts in cut and fill and as hard surface. Not modelled: the garage pad, whose floor follows the lane, and lane cross-section and drainage design. The change in level at each end is spread evenly along the lane, so there is no step beside a street that was cut or filled. A lane that ends at another lane takes that lane's level. No rule for the steepest lane is held, so lane grades are shown, not checked.
- **Streets that meet share one level (December 2026).** All the streets that meet at one place take one level there, the mean of theirs, or the pinned one. Streets that meet a street within 3 m of each other meet it at one place: a drawing tolerance, not a standard.
- **Terrain shapes the streets (built, Phase 16).** Lots still take no account of slope beyond the grading checks. **Limit found December 2026:** on an invented steep hill in the middle of a site, no street style found a better route, so 270 to 440 m of street stayed over the grade limit. Plot said so and the grading cut and filled it back within the limit. Only one other layout, or one set of turned grids, is tried.

### 19.9 Open questions

G1 to G30 in `rulesets/OPEN_QUESTIONS.md`; G21 to G30 come from the engineering drawing study.

---

## 20. Site plan mode

Beyond subdivisions and parking, once a parcel exists (a development block inside a subdivision, or a piece of urban land) Plot plans the site: buildings, private driveways and fire routes, loading and waste, parking and bicycle supply, amenity, landscape, and the statistics a site plan sheet carries. It is a third entry to the same engine, not a separate app: same zone tree, rulesets, compliance modes, workers, violation shape and 6-step rail. Research and sources: `research/site-plan-standards.md`, `research/subdivision-and-site-circulation.md`, `research/parking-and-lid.md`, `research/urban-design-guidelines.md` and `research/standards-backlog.md`. Code goes in `src/generators/site/` (pure functions, no UI imports, runnable in `gen.worker.ts`). Status: spec only, nothing built.

### 20.1 Principles

- **Law and guidance stay apart.** By-laws and regulations are rules with `status` and enforce through the three compliance modes. Design guidelines (Toronto mid-rise, tall building, townhouse and low-rise) are a separate ruleset kind, `guideline`. Their results are always `severity: 'advisory'`, labelled "Guidance, not law", listed in their own group, never counted in a pass or fail verdict and never in the relief schedule. A guideline can trim a layout only when the user turns "Apply guidance" on (flex mode); relief mode never applies it.
- **Every standard from a ruleset with a citation.** Code holds design choices only (floor-to-floor height, efficiency, average unit area, stalls per underground level, search steps), named as parameters. A missing rule is listed under "not checked: no standard loaded"; the pipeline never substitutes a number.
- **Reuse before writing.** Envelope: `placeMassing` (`src/generators/massing/index.ts`). Surface parking: `generateParking` on the land left over. Sheet and statistics: `sitePlanSheet` and `siteStatistics` in `src/drafting/sitePlanSheet.ts`. Pedestrian graph: section 9. Grading and water balance: section 19. Yield: section 18.
- **Quantities before layouts.** Where v1 cannot lay a thing out (underground parking, indoor bicycle rooms, indoor amenity), it carries the quantity, its citation and a location, and says so on the sheet.
- Every violation has ruleId, citation, required, provided, delta and geometryRef. Nothing is rounded until display or CSV export. A preliminary-design notice and an empty seal box appear on every sheet, as in section 19.

### 20.2 Entry

The first screen of the Site step asks **What are you laying out?** with three cards:

| Card | Opens | Notes |
|---|---|---|
| Subdivision | Today's subdivision mode | Unchanged |
| Site plan | Site plan mode, boundary drawn or imported | New. `EditorMode` gains `'site'` |
| Parking only | Today's parking mode | Kept as a first-class card. Internally a site plan whose program set is `surface_parking` only, so exports and statistics match section 11.2 exactly |

Saved projects open as before; a migration maps old `mode` values to the same cards and adds no new required fields.

**Plan this block.** In a subdivision, a block whose program is `apartment_block`, `lot_fabric` or `manual` offers one action in its inspector, "Plan this block". It creates a new project (a scenario copy of the block, not a live link) in site plan mode with:

- **Boundary** equal to the block polygon, to the micron.
- **Street frontages kept.** The edges that face a right-of-way are stored as `frontage` edges with the street id and class; the adjoining right-of-way polygons, sidewalks and existing streets come across as read-only context. This feeds `frontingEdges` in the massing placer, so front, rear and side yards are decided exactly as they are in the subdivision.
- **Zone and overrides kept.** The block's effective ruleset binding (`effectiveBinding`), compliance mode and overrides, plus the zone label values and overlay values (HT, ST, d, u, au, coverage) already entered.
- **Lot lines kept.** Where the block already has lot lines (townhouse or POTL lots), they come across as locked internal lines that buildings and drive aisles do not cross unless the user merges the parcels. v1 plans one parcel at a time.
- A quiet banner "From block B12 of Subdivision A, copy" names the origin. Changes do not flow back; "Open source plan" returns to the subdivision.

### 20.3 Domain model additions

The zone tree gains program `site_plan` (generator: the site planner) for a parcel node. `apartment_block` stays as the envelope-only program inside a subdivision. Elements under a parcel (all polygons or points in metres, each with `id`, `source: 'generated' | 'hand' | 'pinned'` and the usual pin behaviour of section 3.1):

| Element | Fields | Notes |
|---|---|---|
| `Building` | `footprint` (one polygon per tier, from the envelope), `type` (apartment, mixed use, podium and tower, stacked townhouse, townhouse block, point block), `storeys`, `height`, `podium` (storeys, footprint), `towers[]` (footprint, storeys, floor plate), `gfa` by use (residential, retail, office, other), `units` by type | Units are `bachelor` (split at 45 m2), `oneBed`, `twoBed`, `threePlus`, each with an average area. Table 200.5.10.1 needs these classes, so the unit mix carries them from the start |
| `Driveway` | `centreline`, `width`, `kind` (driveway, fire route, private street, lane), `oneWay`, `entrance` point | Fire routes and driveways may share a polygon; the kind decides which rules apply |
| `LoadingSpace` | rectangle, `type` (A, B, C, G), `building`, `approach` path | Required count and type by use and size |
| `WastePad` | `kind` (staging pad, bin room, curbside point), rectangle, `truck` design vehicle, `approach` path | A Type G space and its staging pad are one unit in the model |
| `Amenity` | `kind` (indoor, outdoor), `area`, `polygon` (outdoor) or `building` ref (indoor), `level` (grade, podium, roof) | Indoor amenity is a quantity with a location, not a room layout |
| `SoftArea` | polygon, `soilDepth`, `kind` (planting, lawn, bioretention, green roof) | Soft landscape share is area-weighted |
| `Tree` | point, `soilVolume`, `sharedGroup` | Soil volume is checked per tree and per shared group |
| `BicycleParking` | `term` (long, short), `count`, `form` (horizontal, vertical, stacked), `oversized`, `location` (building ref or point) | Long term is a quantity in a building; short term is placed as small racks |
| `UndergroundParking` | `levels`, `spaces` by kind (standard, accessible, visitor, EV), `extent` polygon, `ramp` point | A quantity and a footprint only. No aisles, columns or ramps drawn in v1 |
| `DesignVehicle` | length, width, wheelbase, front overhang, inside and outside turning radius, height, `source` | Data in a ruleset, never constants in code |

The elements and frontage roles added by the best-practice study are in section 20.12. `Parcel` extends the zone node with `frontage` edges, `context` (right-of-way, sidewalks, adjacent buildings in a 5 m band), `unitMix` target and `program` choices. Everything round-trips through `.plot.json` and the GeoJSON export.

### 20.4 Rulesets needed

Present means a file is in `rulesets/` today. To transcribe means the clause and value are in the research notes or the verification reports but no ruleset exists yet; each is transcribed with verbatim clause text and checked by a maintainer before a generator relies on it. Unknowns go to `rulesets/OPEN_QUESTIONS.md`, heading "Site plan (open)", ids P1 to P14.

| Ruleset (new files in italics) | Content and clauses | State |
|---|---|---|
| `toronto-569-2013/apartment-zones.json` | RA zone 15.10: lot frontage and area, coverage, FSI, units, height, storeys, setbacks by height 15.10.40.70, building separation 15.10.40.80(2), amenity 15.10.40.50(1) and (1)(B) | Present, verified |
| `toronto-569-2013/chapter-200-parking.json` | Stalls, aisles 200.5.1(3), accessible 200.15.1, Table 200.15.10.5, EV 200.5.1.10(14) | Present, verified |
| `toronto-569-2013/residential-zones.json` | RD, RS, RT (Chapter 10) for townhouse parcels | Present, verified |
| `ontario-191-11/accessible-parking.json` | 80.34, 80.35(2), 80.36(1) | Present |
| `toronto-green-standard/water-balance.json` | WQ 1.1 | Present |
| `toronto-design-criteria-sewers-watermains/grading.json` | Parking and driveway grading, spot elevations (DC p. 182) | Present |
| *`toronto-569-2013/chapter-200-rates.json`* | Table 200.5.10.1 resident and visitor rates by Parking Zone, 200.5.10.1(12), rounding 200.5.1.10(9), tandem 200.5.1.10(5) and (6), vehicle entrance and exit widths 200.5.1.10(12), apartment parking location 10.5.80.10(2) and 10.5.80.30(1), apartment driveway 10.5.100.1(4) | To transcribe (standards-backlog section 1) |
| *`toronto-569-2013/chapter-220-loading.json`* | Required spaces by use and size 220.5.10.1, Type A, B, C, G dimensions 220.5.1.10(8), approach and clearance 220.5.20.1(1)(B), PA1 clearance 220.5.1.10(7) | To transcribe (read in the circulation research; the verification report confirms the residential rows) |
| *`toronto-569-2013/chapter-230-bicycle.json`* | Rates 230.5.10.1(5), rounding 230.5.1.10(2) and (11), space and aisle sizes 230.5.1.10(4), (5), (14), mix and location 230.5.1.10(13), (15), short-term distance 230.20.1.20(2) | To transcribe. Bicycle Zone map is an input (P4) |
| *`toronto-569-2013/apartment-zones.json` additions* | 15.10.40.80(3) (15.0 m from RD and RS lots), 15.10.40.50(1)(A) and (C) (indoor amenity, green roof cap), RAC 15.20 | To transcribe |
| *`toronto-guidelines/urban-design.json`* | Draft of about 70 rules in `research/guidelines-draft/toronto-guidelines.json`: tall building (3.1.1, 3.2.1 to 3.2.3), mid-rise 2024 and 2010 Performance Standards (angular planes), townhouse and low-rise (4.1(g), 4.2), green streets soil volume, TGS parking trees | To move into `rulesets/` as kind `guideline` after review; schema and loader get the new kind |
| *`toronto-waste/collection-requirements.json`* | Solid Waste Management Services requirements, May 2023 revision: Type G space, staging pad area, access driveway widths and radii, grade, loads, no collection in a fire route (pp. 20 to 32); design vehicles (App. B, pp. 47 to 50) | To transcribe. Latest revision and the multi-residential section unread (P3) |
| *`toronto-municipal-code/driveways-and-fire-routes.json`* | Ch. 743-43 (driveway and loading limits), Ch. 880 (fire route designation) | To transcribe. 880 gives no geometry (P2) |
| *`ontario-building-code/fire-access.json`* | OBC Division B 3.2.5.5 and 3.2.5.6: route width, centreline radius, overhead clearance, change of gradient, dead end turnaround, entrance distance, path and hydrant distances | To transcribe from the OBC text in force; edition and values to be confirmed (P1) |
| *`toronto-green-standard/site-features.json`* | TGS v4 EC 1.1 (soil volume), EC 1.3 (parking trees), EC 2.1 (heat island), AQ 1.2 (EV), AQ 2.1 to 2.6 (bicycle), each with tier and a mandatory or voluntary flag and the version date | To transcribe |
| *`toronto-dips/private-streets.json`* | DIPS 4.2 private streets (mews): pavement, length, units, sidewalk, trees, hammerhead | To transcribe; diagrams are scans |
| *`ontario-191-11/exterior-paths.json`* | Part IV.1 exterior paths of travel, curb ramps, ramps | Blocked, text not read (P10) |

Other municipalities come in as custom rulesets or presets later; the generators take whatever the bound ruleset provides.

### 20.5 Generators

All are pure functions `(parcel, rules, params, pinned) => { geometry, metrics, violations, notes }`, orchestrated by `planSite(input)` in this order. Each stage can be run, pinned and hand-edited alone.

1. **`placeBuildings`**. Builds the zoning envelope by calling `placeMassing` (setbacks that grow with height, height and storey caps, FSI, coverage, unit caps). Then packs building forms inside it. Forms: street-wall bar along the frontage with a depth parameter, L or U (courtyard), point tower on a podium, townhouse rows along a private street. Footprints are clipped to each tier. Buildings keep the zoning separation (`apartment.separation.min`, 15.10.40.80(2)), which the placer does not check today and which this stage adds, and 15.0 m from RD and RS lots (15.10.40.80(3)) once transcribed. Units by type come from the target mix, average areas and efficiency (design parameters). GFA is the sum of floor plates, with the by-law's exclusions applied only once the definition is transcribed (P9).
2. **`checkTowerAndPlanes`** (guidance). For each tower: floor plate at or below `guideline.tower.floorplate.max` (3.2.1), step back from the base at least `guideline.tower.stepback.min` (3.2.2(b)), base height within `guideline.tower.base.height.min` to `.max` (3.1.1(b)), tower to tower distance at least `guideline.tower.separation.min` (3.2.3), tower to lot line at least `guideline.tower.setback.lot-line.min` (3.2.3). Separation is the least distance between tower footprints above the base, not centre to centre. **Angular planes** are a half-space test: a plane rises at the rule's angle from an origin line (front: the lot line or 0.8 times the right-of-way width up, per the 2010 Standard 4A rationale; rear: Standards 5A and 5B; tall building and low-rise 45 degrees, `guideline.tower.angular-plane.angle.max`, `guideline.lowrise.angular-plane.angle.max`). Because the plane is linear, the closest footprint vertex to the origin line governs, so each tier is tested exactly at its corners and the excess height is reported. Which document applies is set by the building type and the zone, and is shown on the row (P5, P6).
3. **`planCirculation`**. In this order: the site entrances (on frontage edges, kept out of the corner radii of two streets, 743-43F, and not backing loading onto arterials, 743-43D and E); the driveway to parking and loading (two-way and one-way minimum widths and the 6.0 m street setback from 200.5.1.10(12); apartment driveway 10.5.100.1(4)); the fire route (width, centreline radius, overhead clearance, change of gradient, dead end turnaround, 3 to 15 m from the principal entrance, 45 m path and 90 m hydrant limits, each from the OBC ruleset, with gradient and hydrant checks reported "not checked" until a surface or hydrant points exist); private streets and lanes (DIPS 4.2, Chapter 743); walkways from public sidewalk and transit stop to every entrance on the section 9 pedestrian graph with a penalty for crossing a drive aisle. The fire route and the waste and loading route are kept apart: a Type G space or staging pad may not lie in a designated fire route (waste requirements, p. 32).
4. **`sweptPaths`**. A truck path is a centreline of tangents and arcs (the section 6.3 alignment type). The design vehicle (from the ruleset) is stepped along it with a kinematic single-track model; the vehicle outline at each step is unioned into a swept envelope, which is tested against buildings, curbs, islands, the parcel boundary and trees. Two results: (a) a **radius check** against the published inside and outside radii (9.5 m and 14 m for Toronto waste trucks) and the 6 m entrance and 4.5 m interior widths; (b) an **envelope conflict list**. A closed-form screening version (rear axle radius, inside track, outside front corner) is available for fast feedback and is cross-checked against the stepped result. Forward entry and exit is the default; a reversing move is flagged unless the vehicle type allows it. **Labelled a screening estimate on screen and on every sheet.** Toronto submissions need a certified vehicle tracking drawing, one per truck type, to scale; Plot does not claim that (the SWMS asks for it, p. 31). The fire apparatus is a user-entered design vehicle until its dimensions are known (P2).
5. **`planLoadingAndWaste`**. Required loading spaces by use and size (220.5.10.1: residential 0 to 30 units none, 31 to 399 one Type G, 400 and over one G and one C; non-residential tables by floor area), placed against the building near the driveway and away from the principal entrance and main pedestrian spine, with the approach clearance. The Type G space, the 2 m buffer, the staging pad (area by unit count, minimum in front of the space from 100 units) and the truck approach come from the waste ruleset. Bin rooms and curbside points for townhouses (100 m maximum walk, lane and private road widths) are quantities with a location. A `waste` metric reports pad area required and provided.
6. **`supplyParkingAndBicycle`**. Required resident and visitor spaces from Table 200.5.10.1 for the unit mix and Parking Zone (minimums or maximums as the ruleset gives them), rounded per 200.5.1.10(9); accessible count the greater of the municipal and provincial counts (existing `allocateAccessible`); EV share. Surface stalls go to `generateParking` on the **residual polygon** (parcel minus buildings, setbacks, driveways, loading, waste, walkways, a clear strip from main walls per 10.5.80.30(1)). The balance goes underground, subject to at least half of apartment parking being in a building or underground (10.5.80.10(2)): the generator reports spaces, levels (extent divided by a design parameter for gross area per stall, labelled as an estimate), the extent polygon and a ramp point. Bicycle: long-term and short-term counts by Bicycle Zone, rounded up; long-term as an area quantity (space plus aisle dimensions from 230.5.1.10(4), (5), (14), at least 5 percent oversized, at least 40 percent not stacked once 8 or more are required) in a named level; short-term racks placed as small polygons nearest entrances, within the distance 230.20.1.20(2) gives, on a direct route not across soft landscaping.
7. **`planAmenity`**. Required indoor and outdoor amenity from 15.10.40.50(1) and (1)(B) (and (A) and (C) once transcribed). Outdoor amenity is placed as a contiguous polygon, preferring the sunniest side of the site (a design score, not a rule), clear of driveways and the 15.0 m-to-RD/RS zone; indoor is a quantity assigned to the podium or ground floor.
8. **`planLandscape`**. Soft area is the parcel minus every building, hardscape and underground-extent surface left at grade; it is partitioned exactly (property test: buildings, hardscape and soft area tile the parcel with no gaps or overlaps above 1e-6 m2). Trees: one per five surface stalls (`guideline.tgs.parking.trees.min`), none more than 30 m from a stall (`.tree-distance.max`), spacing from `.tree-spacing.min`, soil volume per tree from `guideline.tgs.tree.soil-volume.min`, with shared volumes tracked per group. Soft landscape rules from Chapter 10 (10.5.50.10) are not transcribed (P7), so a required percentage is "not checked" until they are; the share provided is always shown.
9. **`siteStatistics`** (extends the existing function) and **`checkSite`**, section 20.6.

Compliance modes apply exactly as in section 3.4. As-of-right holds every zoning value; flex lets the user move within the ruleset; relief logs each deviation into the relief schedule, now with site plan clauses (setbacks, height, FSI, parking, loading, amenity), and proposes minor variance or site-specific by-law candidates by the user's thresholds.

### 20.6 Site statistics and checks

Each row is a `Metric` with a source (ruleset rule with citation and status, user input, measured, assumption), in the section 18 shape, so Why cards work. Rows, grouped for the Analyse step and the sheet (output forms A, B and C in section 20.12):

| Group | Rows |
|---|---|
| Site | Parcel area, widening or dedication (input), net site area, frontage |
| Density | GFA by use, FSI against `apartment.fsi.max`, coverage, height and storeys against the maxima, units by type, units per hectare, persons and jobs using section 18 |
| Parking | Resident and visitor required (minimum or maximum) against provided, surface and underground, accessible by Type A and B, EV |
| Bicycle | Long-term and short-term required against provided, oversized and non-stacked shares |
| Loading and waste | Spaces required and provided by type, staging pad area, truck path radii and clearance results (screening) |
| Amenity | Indoor and outdoor required against provided |
| Landscape | Soft area and share, hardscape share, trees required and provided, soil volume against required, TGS rows |
| Circulation | Fire route width, radius, dead end length, entrance distances, driveway widths |
| Variances | Every violation in relief mode with clause, required, provided and delta (the relief schedule) |
| Guidance | Tower separation, floor plate, stepbacks, angular planes, as advisory rows with their document and clause |

Checks produce `Violation` objects with `severity: 'violation' | 'advisory'`. Rows whose rule is missing are listed once, quietly, as not checked. A "Site plan" CSV carries every row with its source.

### 20.7 UI journey

The existing 6-step rail stays: Site, Rules, Layout, Check, Analyse, Export. One primary action per screen, secondary controls disclosed on demand. **Overlays are off by default**; the canvas starts with buildings, drive aisles, stalls and soft areas only. Every added view registers in `views.ts` and appears in the one "Show on plan" menu, unchecked.

1. **Site.** "What are you laying out?" cards (20.2). Then draw, import or arrive from "Plan this block" with the boundary and frontages set. Primary action: confirm the site. Frontage edges are marked quietly and can be reassigned.
2. **Rules.** Zone and by-law preset, overlay and label values, Parking Zone and Bicycle Zone, compliance mode. "Quick zoning" (section 18.3) works unchanged. "Guidance" (the guideline rulesets) is a collapsed row, off by default, with "Show only" or "Apply" once opened. Primary action: continue.
3. **Layout.** One card: building type, storeys or height, unit mix (a few sliders), parking approach (surface, underground, mixed). Primary action: **Generate site plan**, giving one option, with "More options" beside it for the next best two. Under the card, collapsed sections Buildings, Circulation, Parking and bicycle, Amenity, Landscape, each with at most three controls and a "More" link. Hand edits: drag a footprint (re-clipped to the envelope), drag route nodes, pin anything. Regeneration is debounced and stale results dim.
4. **Check.** Violations grouped by rule with citations and "Why" cards; "Guidance" in its own collapsed group; not-checked rules listed quietly. Primary action: next unresolved item. Truck path and fire route diagnostics select the conflicting geometry; the swept envelope overlay turns on only when a row is opened.
5. **Analyse.** The statistics table (20.6), yield and population (section 18), the grading view and water balance (section 19), parking and bicycle supply, amenity and landscape totals. Primary action: choose what to export. Compare scenarios works as in section 10, with the site rows in the delta table.
6. **Export.** Sheet set, scale and sheet size, formats (20.8).

Narrow screens (400 px) get the same steps; the Layout card and sections stack, and nothing needs the overlays menu to be usable.

### 20.8 Outputs

The existing site plan sheet (`sitePlanSheet`, section 11.2) is extended, not replaced, so the parking-only output does not change. Sheet set, each carrying the disclaimer, seal box and "Swept paths are a screening estimate" where relevant:

| Sheet | Content |
|---|---|
| SP-1 Site plan | Boundary and setbacks, buildings with storeys and height, entrances, driveways and fire route, loading and waste spaces, parking with accessible stalls, bicycle racks, walkways, amenity, landscape areas, dimension strings, key plan |
| SP-2 Statistics | The statistics table (20.6) in the chosen preset (default, Ottawa, Hamilton, Brampton), TGS rows, relief schedule where used, notes |
| SP-3 Landscape | Soft areas with soil depth, trees with soil volumes and shared groups, hardscape, amenity, green roof areas. Planting schedules and species are out of v1 |
| SP-4 Grading | Reuse of section 19: spot elevations on paved areas and property lines, drainage arrows, ponding and swales. Depends on the section 19 grading sheet, which is not built yet |
| SP-5 Vehicle movements (optional) | One diagram per design vehicle, with dimensions, entry, exit and radii, as the waste requirements ask |

Formats: DXF on the existing NCS-style layer standard with new layers for buildings, fire route, loading, waste, bicycle, amenity, trees and soft area (closed polylines; areas recomputed from the file match labels to 0.01 m2); PDF at standard sheets and scales; GeoJSON by layer with element properties and source; CSV of statistics and violations.

### 20.9 Phases

Each stage ends with something usable, runs behind the entry cards, and starts by writing its tests against fixtures (synthetic or open data; each fixture notes its source). Do not begin a stage until the previous one's acceptance criteria pass. Section 14 lists these as Phase 12.

**S1. Entry and "Plan this block".**
- Build: `EditorMode 'site'`, the three entry cards, `blockToSite`, frontage edge storage, migration of saved projects.
- Fixtures: `fixtures/subdivision-10ha.json` (existing) with an apartment block; a rectangular block with two street edges; a lotted townhouse block.
- Tests first: boundary equals the block polygon within 1e-6 m2; frontage edges equal those `frontingEdges` finds on the same block; the effective binding and overrides match; lot lines count preserved and locked; old saved projects open; each card routes to the right mode (Playwright).
- Accept when: a block opened as a site gives the same setbacks and envelope that `placeMassing` gave in the subdivision.

**S2. Buildings, envelope and statistics.**
- Build: `placeBuildings` (bar, L or U, podium and tower, townhouse rows), separation checks, unit mix, `checkTowerAndPlanes` with the guideline kind in the schema and loader, statistics rows and the Check group "Guidance".
- Fixtures: `fixtures/site-ra-block.json` (about 1.2 ha, RA zone with overlay values); `fixtures/site-podium-tower.json`; analytic cases for angular planes.
- Tests first: every footprint lies inside its envelope tier (property test over random convex lots); building gaps meet `apartment.separation.min` read through `npm run query`, with one case just under and one at the value; units by type sum to total; FSI never above the maximum as-of-right; tower separation and floor plate flagged at the limit and one step either side; a 10 m wall from the origin line under a 45 degree plane has an allowed height of origin plus 10 m; guidance rows never change the pass or fail verdict; no standard appears as a literal in code.
- Accept when: the RA fixture yields buildings, units by type and a statistics table with citations, and the tower fixture reports separation and angular plane results as guidance.

**S3. Circulation, truck paths, loading and waste.**
- Build: `planCirculation`, `sweptPaths`, `planLoadingAndWaste`, the `chapter-220`, waste, driveway and OBC fire access rulesets, the design vehicle ruleset.
- Fixtures: `fixtures/site-apartment-loading.json` (a 150-unit block with one entrance), `fixtures/site-townhouse-private-street.json`, the Toronto front-end truck from the waste requirements, App. B.
- Tests first: loading counts at 30, 31, 399 and 400 units; staging pad area at 50, 100 and 500 units; the closed-form rear axle and inside radius for the front-end truck match the published 9.5 m within the tolerance the research gives (0.2 m) and the stepped envelope agrees with the closed form; a path with a tighter arc than the outside radius is flagged with required, provided and delta; a reversing exit is flagged; the Type G space never lies in the fire route; fire route width, radius and dead end length flagged at the ruleset values; "not checked" appears for gradient and hydrant limits when there is no surface or hydrant.
- Accept when: the loading fixture shows a compliant Type G space, pad, route and swept envelope, and the same site with a narrowed driveway shows each conflict with its citation.

**S4. Parking, bicycle, amenity and landscape.**
- Build: `supplyParkingAndBicycle` on the residual polygon, underground quantity, `planAmenity`, `planLandscape`, the rates, bicycle and TGS rulesets.
- Fixtures: `fixtures/site-ra-block.json` with three unit mixes; `fixtures/parking-site-1ha.geojson` (existing) as a parking-only regression.
- Tests first: required spaces for each mix by Parking Zone with the rounding rule; visitor formula; accessible count is the greater of municipal and provincial; bicycle counts rounded up in each zone; short-term racks within the ruleset distance of an entrance (property test); amenity totals against the by-law per unit; one tree per five surface stalls and soil volume at least the per-tree minimum; buildings, hardscape and soft area tile the parcel (no gaps or overlaps above 1e-6 m2); parking-only output identical to today's.
- Accept when: the RA fixture reports required against provided for parking, bicycle, amenity and landscape with every row sourced.

**S5. Sheet set and exports.**
- Build: SP-1 to SP-3 and SP-5 on the existing sheet engine, SP-4 once the section 19 grading sheet exists, new DXF layers, GeoJSON and CSV, UI polish (overlays off by default, one primary action per step).
- Tests first: DXF round trip (closed polylines, label areas to 0.01 m2, layer names), an independent DXF audit with no errors, PDF page count and sheet sizes, GeoJSON layer list, statistics CSV equal to the on-screen table, parking-only sheet unchanged, Playwright at 1440 and 400 px in light and dark that the first view has no overlays on and each step shows one primary button.
- Accept when: the RA fixture exports a sheet set that opens cleanly in AutoCAD and QGIS.

### 20.10 Not covered in v1

Architectural floor plans, unit layouts and building code analysis beyond fire access (spatial separation, exits, sprinklers); underground parking layout (aisles, columns, ramps, structure) beyond a quantity and extent; indoor amenity and bicycle room layouts; certified vehicle tracking, fire apparatus dimensions and turntables; hydrant placement; sun, shadow and wind studies; lighting photometrics; exterior path and ramp checks under O. Reg. 191/11 until the text is read; planting species, tree inventory and protection plans; snow storage and lay-by or drop-off rules (no Toronto number found); drive-through facilities and fuel stations; servicing and utilities; traffic and transportation studies; POPS, heritage and phasing; condominium and POTL legal descriptions; development charges and pro formas; non-Toronto waste, loading, bicycle and fire rules until their rulesets are transcribed; planning more than one parcel at a time; changes flowing back from a site plan to its subdivision.

### 20.11 Open questions

Items P1 to P14 in `rulesets/OPEN_QUESTIONS.md` under "Site plan (open)", and P15 onward from the best-practice study. They cover the OBC fire access edition, Toronto Fire Services apparatus, the waste requirements revision, parking and bicycle zone maps, guideline status and which document applies, angular plane origins, soft landscape rules, other zones, the coverage and gross floor area definitions, accessible exterior paths, private streets, underground parking, driveway spacing and sight triangles, snow storage and drop-off (no standard found), and Toronto Green Standard status.

### 20.12 Layout rules, statistics forms and elements from best practice

From a review of 40 public Ontario planning documents (17 site plan sheets, guideline extracts, community plans; `research/site-plan-best-practice.md`). Every value is an observation of what published examples show. Law and guidance stay apart as in 20.1: a rule below that has a number becomes a ruleset item (kind `rule` or `guideline`) with a citation and a maintainer check before a generator uses it; until then the generator uses the parameter the user enters, or the layout rule without a number. Build: Phase 12.

**Layout rules** (the generators in 20.5 follow them; each is a design preference unless a ruleset says otherwise):

1. **Servicing on the flanking street or an internal driveway.** Underground ramp, loading, waste and transformer go on the flanking street or an internal private driveway, never the principal frontage (7 of 8 sites with structured parking). A lot with one street only gets the smallest entrance the parking approach allows, with no ramp where a car elevator is chosen.
2. **No surface parking between a building and the principal street** (0 of 17 sheets show it). Buildings face every public frontage (13 of 17); parking goes behind, under or at the ends of blocks. A small block may take parking on one side.
3. **Entrance and racks on the principal street.** The principal entrance, lobby, retail door and short-term bicycle racks occupy the street face.
4. **Mews for townhouse blocks.** Stacked and back-to-back blocks sit in pairs around a landscaped pedestrian mews (observed 10 to 11 m) with parking on the outside; bars on a mid-rise site may be paired around a planted court (observed 8 to 13 m). A **frontage class** (principal, flanking, rear lane, servicing) decides what may face each street, and dual-frontage townhouses on a perimeter put garages on the private road side.
5. **Fire route** touches every entrance and the street frontage, and stays apart from waste and loading (20.5 step 3).
6. **Vehicle access** at the corner away from the busiest street, with a throat before the first conflict (a ruleset value; observed 25 to 30 m), shared mid-block driveways where possible.
7. **Visitor parking** clustered at block ends and corners, not along block fronts; **waste pad** at a block end or the loop entrance, clear of the fire route; **snow storage** after waste placement as a quantity and area (no standard found); **drop-off** as a lay-by or a courtyard loop, side or rear where guidance asks.
8. **Amenity.** One contiguous outdoor area of at least half the total, central, with direct access from indoor amenity; a children's area as a named subset; podium terrace and roof area as quantities.
9. **Constraint buffers** (top of slope, drip line, wetland, floodplain, conveyance line) are hard no-build bands read through an `importConstraints` pre-step (section 21 gives the constraint). The setback distance is a ruleset item, never a literal.

**New elements** (added to the table in 20.3; each with `id`, `source` and the usual pin behaviour): `Mews` (polygon, width, between block faces); `DropOff` (lay-by or loop); `SnowStorage` (rectangle and area); `SightTriangle`; `ServiceStructure` (transformer with clearance box, gas meter, Siamese connection, hydrant, community mailbox); `Easement` (polygon and width); `NaturalFeatureBuffer` (kind: top of slope, woodland drip line, wetland, floodplain, creek; distance from a ruleset or the user); `Phase` or severance boundary; `RetainedBuilding` (heritage); `ParkingStructureExtent` (already in the model as the underground extent); `Frontage.role` (principal, flanking, rear lane, servicing). `Building.type` gains `stacked_townhouse`, `back_to_back_townhouse`, `dual_frontage_townhouse` and `live_work`. Common area and amenity blocks (private) have their own block purpose and legend entries ("common area", "amenity area", "snow storage").

**Entry presets** (20.2): apartment (tower on podium), mid-rise, stacked and back-to-back townhouse community, street townhouse infill, mixed use with ground commercial, planned unit development. "Plan this block" gains a townhouse variant that carries the frontage edges and lot lines.

**Statistics, three output forms.** The row order of 20.6 follows the sampled sheets (site, zoning, height, floor area, coverage, landscape, units, density, parking, bicycle, amenity, setbacks, notes). `siteStatistics` renders three forms:

| Form | Layout | Use |
|---|---|---|
| **A** | A single-column list of rows, in the order above | Default; metric, with an m2 and ft2 toggle |
| **B** | Three columns, **requirement, required, provided**, with the clause reference in the first column and a delta column | Relief mode: each row carries the citation and delta of the violation shape, and a provided value beyond the control is a relief flag (the variance threshold defaults are open) |
| **C** | One column per lot or unit: lot area, frontage, unit width, front, rear and side yards, height, landscaped area percent, encroachments, parking, driveway width | Freehold townhouse and stacked-town sites |

Rows added: unit mix with average areas, density three ways (units per hectare net and gross, and FSI), parking required and provided with the printed ratio and a visitor row, bicycle long and short term, amenity by level (indoor, grade, podium, roof) with a per-unit figure and the communal share at grade, soft, hard and building shares (the ruleset names the landscaped area definition), snow storage area, waste pad area, hydrant and Siamese distances, and the list of tower separations.

**Sheet conventions** (20.8): general notes (waste, tree protection, fire route, site notes) at the left; a full-height right title block with revision table, empty seal box and key plan; statistics in form B; a landscape sheet with plant schedule, soil volume table and canopy calculation box; a scale series chosen by site area (observed 1:75 to 1:750); a legend of the observed symbols and hatches; the observed line types as the DXF layer standard (property line heavy dash-dot, setback thin dash, fire route red long-dash, underground extent red short-dash, severance or phase line magenta dash, easement dash-dot with its width, existing trees dotted); an optional aerial background layer.

**Not covered:** several parcels at a time, condominium and freehold lots inside one site reported together (open), phasing, and snow storage rates.

---

## 21. Survey and title constraint review

When a plan of survey or a topographic survey is imported, Plot reads it for the constraints it carries (easements, rights-of-way, reserves, road widenings, encroachments, limit lines and things that look like unregistered constraints), shows them as a short review on Step 1, lets the person decide what to do with each, and flags overlaps through the Check step and the exported sheets. Research: `research/topographic-surveys.md` (what a topo shows, layer and abbreviation habits), `research/ontario-plans-of-subdivision-and-survey.md` and `research/title-and-survey-reading.md` (parcel registers, how constraints appear on drawings, what planning does with them). Code: `src/survey/` (pure, no UI imports) and `src/app/` for the wiring. Status: first version built (December 2026); the title layer, constraint treatments, evidence states and generator exclusions of sections 21.11 to 21.15 are specified and not built (Phases 7 and 8 of section 14).

### 21.1 Principles

- **Survey facts, not standards.** A constraint is something the survey or title says exists. Nothing in this section sets a width, a distance or a setback that a by-law would, so no ruleset is involved. The only numbers in code are recognition heuristics (how far a label can sit from its line, the fallback width of a reserve drawn as a line), each named and commented in `src/survey/patterns.ts`.
- **Guesses are shown as guesses.** Every constraint carries a confidence (high, medium, low) and its source (layer, label text, instrument, part, plan). The person confirms or overrides each one.
- **The person decides.** Each constraint has one of three statuses, and a single global switch can set them all aside.
- **Nothing silent.** A label that matched but could not be tied to geometry is kept as a constraint with no geometry and low confidence, and an instrument label that belongs to nothing is listed as unplaced. Ignored constraints are noted on exported sheets.
- **Survey facts and title facts, kept apart.** A constraint's evidence lists which documents mention it (a survey, a reference plan, a draft plan, an engineering sheet, a pasted parcel register). The review never claims completeness: it shows what the supplied documents say.
- **Privacy.** Fixtures use invented values only (instrument `TEST-0001`, plan `66R-00001`). No real survey, name, address, firm, PIN or instrument number appears in code, fixtures or docs.

### 21.2 Detection

`reviewSurvey({ entities })` takes parsed DXF entities (polylines open or closed with their layer, and TEXT or MTEXT with position) in metres and returns `SurveyConstraint[]`, plus unplaced labels and counts. `readSurveyEntities(dxfText)` reads them with `dxf-parser`, applying `$INSUNITS` as the survey import does, so constraints land where their layers do.

Kinds and how they are recognised (all patterns in `src/survey/patterns.ts`, matched upper case after MTEXT codes are removed):

| Kind | Layer name | Label text |
|---|---|---|
| `easement` | EASE, ESMT, EASMT | EASEMENT, ESMT, EASMT, with INST. NO. / INSTRUMENT and PART n ON PLAN 66R-, 4R-, 43R- |
| `right-of-way` | ROW, R.O.W., RIGHT-OF-WAY (existing); PRIVATE ROAD or ROW; UNOPENED or ROAD ALLOWANCE | R.O.W., RIGHT OF WAY; PRIVATE R.O.W.; UNOPENED ROAD ALLOWANCE |
| `reserve` | RESERVE | 0.3 m RESERVE, RESERVE |
| `road-widening` | WIDEN | WIDENING, ROAD WIDENING, with part and plan |
| `encroachment` | FENCE, HEDGE, WALL, BLDG (association only; a layer alone is not an encroachment) | FENCE 0.4 m N OF LINE, BLDG 0.2 m OVER, ENCROACHMENT |
| `limit-line` | TOB, TOP-OF-BANK; FLOOD, REGUL, HAZARD; DRIPLINE | TOP OF BANK; FLOODPLAIN, REGULATION LIMIT; DRIPLINE, TREE PROTECTION ZONE |
| `possible-unregistered` | HYDRO line or corridor, utility corridor, pipeline, transmission; WATERCOURSE, CREEK, STREAM, DITCH | OVERHEAD HYDRO LINE, UTILITY CORRIDOR, PIPELINE, WATERCOURSE |

Right-of-way has sub-kinds (`existing-road`, `private-road`, `unopened-road-allowance`); limit lines have `top-of-bank`, `floodplain`, `dripline`; possible unregistered constraints have `utility-corridor`, `watercourse`; encroachments have `fence`, `structure` and record the subject, distance and direction the label states.

**Association.** A layer that says what it is makes a constraint out of every polyline on it. A label is then tied to (1) the nearest shape of its own kind within the association radius, else (2) the nearest shape that is not annotation, topography or the property boundary (a label inside a closed strip counts as distance zero, but only for strips under a quarter of the drawing's area, so lots and sites never swallow labels), else (3) a shape of its own kind on a matching layer up to three times that radius away. A label with an instrument number, part or plan reference and no kind word attaches to the nearest registered constraint (easement, right-of-way, reserve, widening) and is otherwise reported as unplaced. A line with no stated width has none; a reserve drawn as a line takes its stated width, or the usual 0.3 m.

**Possible unregistered constraints.** A hydro, pipeline or watercourse shape that lies within a metre of a registered constraint is taken to be that constraint and dropped. One that does not is kept at low confidence: the survey shows something there, and no easement label explains it.

**Confidence and default status.** High: the layer and a label agree. Medium: a layer alone, or a label whose shape is very close. Low: a label tied to a distant shape, a label with no shape, and any unlabelled possible unregistered constraint. Default status is `respect` for registered kinds and limit lines at high or medium confidence, and `needsDocumentation` for encroachments, possible unregistered constraints and anything at low confidence.

### 21.3 The constraint

```
SurveyConstraint {
  id               stable within one review ("sc-1")
  kind, subKind
  label            short plain text for lists
  geometry         polygon, or line with an optional width (m), or null
  source           { layer, text, texts[], instrument?, part?, plan? }
  confidence       high | medium | low
  defaultStatus    respect | needsDocumentation | ignore
  encroachment?    { subject, distance, direction }
}
```

Section 21.11 extends it with the title fields (`role`, `lifecycle`, `holderClass`, `inGross`, `statedWidth`, `statedPurpose`, `pin`, `evidence[]`, `match`) and section 21.12 with the treatment.

A line with a width covers a strip of that width centred on it. A line with no width covers no area and is checked by the length of it inside an element.

### 21.4 Status and project state

Each constraint has three separate fields (section 21.12): a **check status** that the person sets, a **treatment** that the person sets per type, and an **evidence** state that Plot computes. The check status is `respect`, `needsDocumentation` or `ignore` (with an optional reason). The project stores `doc.survey`, which is saved with the project, its scenarios and undo history under the existing `plot:` storage prefix:

```
doc.survey = { fileName, source: 'dxf' | 'pdf', constraints[], choices{ id -> { status, reason? } },
               ignoreAll, checklist[], note? }
```

`choices` holds only what the person changed; a change back to the default leaves no trace. The global switch `ignoreAll` ("Ignore all survey and title constraints") makes every constraint ignored for the checks and the sheet notes without losing the individual choices. Constraint geometry is kept in project local metres: on import it is reprojected and shifted exactly like the boundary and reference layers (or by the ground's shift for a topo). Saved projects without `survey` open with none. A malformed saved review is cleaned, never trusted.

A topographic survey DXF is reviewed too, when the project has no review yet; an existing review is never replaced.

### 21.5 Checks

`checkSurvey(survey, elements)` is pure. Elements are lots, apartment envelopes, parking (stalls and aisles) and streets (right-of-way polygons).

- **Respected** constraints with geometry produce a violation for each element that overlaps them: `ruleId` `survey.<kind>`, `citation` the survey (file, layer) with the instrument, part and plan where the plan names them, `comparator` max, `required` 0, `provided` the overlap (m2 for an area, m for a line), `delta` provided minus required, `geometryRef` the element id. Overlaps at or under the repository geometry tolerance (1e-6) are not overlaps.
- A street is not checked against a right-of-way or a road widening: a street is meant to meet them.
- **Needs documentation** items are listed as open items, not violations. A respected constraint with no geometry is an open item too ("no line on the survey to check").
- **Ignored** constraints are listed with their reasons. With the global switch on, nothing is a violation or an open item.
- `respectedRegions(survey)` returns the respected areas as keep-clear polygons. **No generator takes exclusions yet** (the road, lot and parking generators take a boundary and rules only), so today the layout is checked and reported, not changed. Feeding `respectedRegions` to the generators is Phase 7 and needs its own tests; the semantics it must follow, which also change the checks above, are in section 21.13 (an easement constrains building envelopes, not lot polygons).

### 21.6 PDF surveys

A PDF is read in the browser with pdf.js (`pdfjs-dist`, Apache 2.0), loaded only when a PDF is opened. `src/survey/pdfReview.ts` runs the same text patterns over the text runs, grouped into lines, with each hit attaching an instrument, part or plan found on the same line or just below. The result is a checklist, not geometry: kind, the text found, the page, an approximate place on it ("upper centre") and the instrument, part and plan where present. The person traces the item on the plan with the drawing tools or confirms it, or dismisses it; open items appear on the Check step. A PDF with no text (a scan or an image) is reported as such, with no OCR in this version. Phase 8 reads a PDF's layer names (optional content) into the same layer rules as DXF layers, reads rotated text and leader lines, and reads a parcel register PDF as text grouped by columns (a register scan with no text is reported as such); the vector import of section 4.6 gives a PDF geometry once the user has placed it.

### 21.7 The UI

- **Step 1.** After a survey import, "Survey review: N constraints found" with a list: label, kind, layer, confidence, label text, a status selector (and a reason box for ignored ones), a Show button that frames the constraint, the global switch, and a "Show constraints on the plan" switch. The overlay is on only while reviewing: it turns on after import and goes away when the person leaves Step 1. Hovering an item emphasises it on the plan even with the overlay off. There is no primary button in the panel; the step's one primary action stays Next.
- **Step 4, Check.** "Survey and title constraints": one verdict line (overlapped, open, ignored), overlaps by constraint with the citation and a Show button, open items, and a line naming what was ignored. It says the generators do not yet keep clear of constraints.
- **Palette.** "Survey constraints: show or hide on the plan" and "ignore all or respect them".
- **Colours.** Respected: red, light fill. Needs documentation: dashed orange. Ignored: faint dotted line.
- **Title section (Phase 8).** A second section beside the constraint list: the pasted register summary, the instrument list with each instrument's layout effect, a "Not matched on any drawing" list, and the evidence state on each constraint. The once-only statement of section 21.15 appears at its top.

### 21.8 Exports

Exported sheets (the draft plan, registered plan and site plan sheets, and the basic site and subdivision plans) add a note listing every ignored constraint with its layer and reason, in the sheet's capitals; with the global switch on, the note says all constraints read from the survey were ignored. Nothing is added when nothing is ignored.

### 21.9 Fixtures and tests

`scripts/make-survey-fixture.ts` writes `fixtures/survey-constraints-synthetic.dxf` (a made-up 120 m by 80 m lot with an easement carrying instrument `TEST-0001` and part 2 on plan `66R-00001`, a 0.3 m reserve, a road widening part 1, an existing right-of-way, a fence 0.4 m off the line, a top of bank line, an unlabelled hydro corridor and topographic noise), `fixtures/survey-constraints-synthetic.pdf` (the same labels as a vector PDF) and `fixtures/survey-scanned-synthetic.pdf` (one image, no text). All are synthetic and say so. Tests (`test/survey/`, `test/app/survey-review.test.ts`, and the Playwright run) cover detection on the fixture, label association, every pattern, the statuses and the global switch, saving and cleaning, the checks, the sheet notes, the PDF text review and the scanned PDF, and a property test that constraint geometry stays within the survey extent (a widened line within its half width).

### 21.10 Not covered

Layer names and labels in real surveys vary by firm, region and decade: the pattern lists are guesses to be extended against real, anonymised files from the maintainer's practice. Not read: DWG (convert to DXF), blocks and ATTRIBs as labels, arcs and bulges in polylines, text rotated along a line, leader lines, dimension text, hatches, imperial lengths in labels, non-English labels. A PDF review has no geometry, scans are not read, and a PDF's page is not tied to a coordinate system. A survey is not tied to a legal description except through the title layer of section 21.11: instrument numbers, PINs and Parts are copied as written and matched to drawing labels, never looked up or verified. Setback and buffer distances from limit lines (for example from a top of bank) are standards and belong in rulesets; this review only reports the line. Generators do not yet avoid constraints (Phase 7). A topo import does not replace an existing review, and constraints from two files are not merged.

### 21.11 The title layer

An optional second input. The person pastes (or opens as a PDF with a text layer) one or more parcel registers; Plot parses them locally into `TitleParcel` records and **joins them to the drawing constraints** by instrument number, PIN and Part. Nothing is looked up or fetched. Basis: `research/title-and-survey-reading.md`.

```
TitleParcel {
  pin, suffix, registryOffice?, estate, qualifier,
  description, descriptionParsed { lotConcession, blockPlan, parts[], excepted[], subjectTo[], togetherWith[] },
  lineage [{ kind, fromPin }], printedOn, noDealingsIndicator, pagesSeen, pagesTotal,
  instruments: TitleInstrument[]
}
TitleInstrument {
  number, date, type, instrumentClass, partiesFrom[], partiesTo[], remarks, deleted,
  roleForThisPin: burden | benefit | neutral | unknown,
  layoutEffect: geometry | possible | process | none,
  partRefs [{ parts[], plan }], linkedConstraintIds[]
}
```

- **Parsing.** Header and PIN, the description block, qualifier text (shown, never interpreted), lineage, instrument rows (columns split on runs of spaces), deleted markers (history, never constraining), the no dealings flag and the page count against the pages supplied. The description's `SAVE AND EXCEPT`, `SUBJECT TO` and `TOGETHER WITH` clauses give parts, excepted parts, burdens and benefits. Direction comes from the parties: the owner in "parties from" is burdened, in "parties to" benefits (a practice, tagged to verify in the research note). Party names are kept only as the user pasted them, in memory, and are left out of exports, saved fixtures and logs.
- **Instrument classes** (`instrumentClass`): easement, right of way, expropriation, covenant, agreement, notice, by-law, airport zoning notice, restriction, order, plan reference, declaration or certificate, lease, charge, charge-related, transfer, housekeeping, unknown. Each class has a `layoutEffect`; charges and leases have no geometry but are process items.
- **Extended constraint fields.** `role` (burden, benefit, adjoining burden, conveyed adjoining, unknown), `lifecycle` (existing, proposed, to release, to relocate, removed per drawing), `inGross`, `holderClass` (a class: municipality, region, utility, transit, conservation, neighbour, crown, unknown; never a name), `statedWidth`, `statedPurpose`, `pin`, `evidence[]` (source, document, label text, lifecycle word) and the computed `match`.
- **Kinds added or sharpened:** easement sub-kinds (utility, municipal service, access, drainage, right to enter, in gross, maintenance, overland flow, support); reserve (0.3 m, block); road widening (widening, daylight triangle, corner rounding, sight triangle; conveyed and proposed kept apart); covenant or agreement and height or use limit (airport zoning), both with no geometry unless an instrument or plan gives it; lease and charge (process only).
- **Title-only items** (an instrument of a layout-relevant class with no matching label) and **plan references on title that no drawing cites** are listed with their documentation prompts. A register that names no encumbrances at all reports "no encumbrance information was supplied", not "no constraints".
- **Project prompts:** no register supplied ("constraints on title are unknown; only what the survey shows has been read"); register print date beside survey date (flagged as older, without a number of years, which would be a standard); the qualifier; a page count mismatch; a topographic survey is not a boundary or encumbrance source; a PIN or Part on the survey that matches no supplied instrument.
- **Documentation prompts** per constraint (needed, have, not applicable): the registered instrument; the reference plan showing the Part; the holder and whether in gross; consent for a relocation; a registered release for a release; a crossing or encroachment agreement for a build-over; a surveyor to plot a sketch-only easement; for a covenant or agreement, who benefits and whether the proposal conflicts. Plot lists what a document would be needed; it never says an easement can be built over, relocated or released.

### 21.12 Check status, treatment and evidence

Three fields, set by different people for different reasons, never merged.

1. **Check status** (the person sets it; drives the geometry checks): `respect`, `needsDocumentation`, `ignore`, as in 21.4. The global switch stays and, when on, its exported note says title items were set aside too.
2. **Treatment** (the person sets it; says what the proposal does with the item). It is offered per **type**:

| Type | Treatments offered |
|---|---|
| Right-of-way | keep as road or driveway; keep as paved through-way; release or relocate by agreement; ignore |
| Easement | keep as open soft landscaping; count in landscaped area (soft, hard, parking and driveway allowed, no building); ignore |
| Reserve, road widening, daylight triangle | convey (the land leaves the lots and blocks) |
| Limit line (top of bank, floodplain, dripline) | keep outside, with a setback (the distance is a ruleset item with a citation or a user entry, never a label or a literal) |

   A proposed new easement or conveyance created by the layout carries lifecycle `proposed` and appears in the "to grant or convey" list; it is not tested against itself.

3. **Evidence** (computed and shown, never set by the person): `title and drawing` (the same instrument number, PIN or Part appears on a drawing and in the register supplied), `drawing only`, `title only`, `conflict` (two drawings give different lifecycle words, or a drawing and the register disagree). Plot shows "same instrument number appears on the drawing and in the register supplied", never "title confirmed".

**The person confirms the type.** Plot proposes a type (servicing, hydro or other utility, access, and the rest) from the label, purpose words and instrument class; a type stays a suggestion until the person confirms it. The type then sets the default treatment and the default limits.

**Default limits by type** come from a ruleset (kind `survey-constraint`; `rulesets/` file to be created), each with a source or an entry in `rulesets/OPEN_QUESTIONS.md`; none is invented in code:

| Type | Default limits (as the person has described them) |
|---|---|
| Servicing easement | no building; no trees over the pipe |
| Hydro or utility corridor easement | no building; low planting only |
| Access easement or right-of-way | passable and connected (a through-way that stays open and joins the street network) |

Until a maintainer has attached a source to a limit its status is `open-question`, it is shown as "no standard loaded", and no numeric height, depth or distance is assumed.

**Release and relocation.** A treatment of release or relocation keeps the old geometry **respected** until the person records that the document exists ("release registered", with a reference). Only then is the old geometry dropped from the checks, and it stays on the exports as "to be released" because the plan must still show it until it is registered. Conflicts between drawings and title-only items are flagged in the list and on the Check step, with the prompt asking which is current and for the registered release if an item is shown removed. Plot never picks one drawing over another.

### 21.13 Violation semantics

These replace the single keep-clear rule of 21.5 once Phase 7 is built.

- **Easements constrain buildings, not lots.** An easement overlapping a building envelope, building, apartment footprint or (by its type's default limits) a tree over a pipe is a violation of the type's limit. A **lot or block overlapping an easement is information**, "lot is burdened", and the draft plan shows it as "subject to easement".
- **Conveyed land is not lot land.** A widening, daylight triangle, corner rounding or reserve that is conveyed (or already conveyed and outside the parcel) overlapping a lot or block is a **violation**; lot and block areas exclude it.
- **Streets and parking over easements** are not violations. They are open consent items, "crossing or encroachment agreement needed", naming the holder class. Pipelines, high-voltage corridors and gas mains may need stronger handling (to verify, `rulesets/OPEN_QUESTIONS.md`).
- **Municipal servicing easements** may host trails or landscaping: the treatment "keep as open soft landscaping" is allowed and not blocking.
- **Access easements and rights-of-way** are checked for the treatment chosen (kept passable and connected, or released by agreement).
- **Generators.** `respectedRegions` becomes three kinds of input: holes in blocks (conveyed land and limit-line setbacks), building-only keep-clear regions (easements), and connected-through-way regions (access). How the lot placer takes the building-only regions without cutting the lots is an open question.

### 21.14 Survey pattern fixes (fixed in code in Phase 7)

The sampled documents showed these gaps in `src/survey/patterns.ts`. Phase 7 fixed them, with tests in test/survey/patterns.test.ts.

1. **Reserve matches tract names.** `\bRESERVES?\b` reads "... INDIAN RESERVE" as a 0.3 m reserve, and the layer pattern `RESERVE` matches any layer containing the word. Fix: reject tract names, accept "0.3 m RESERVE", "(0.30M RESERVE)" and "ONE FOOT RESERVE", and exclude "RESERVE FUND".
2. **Instrument numbers only after the word INST.** Real labels also use "AS IN AB000001" and "TOGETHER WITH 000004" with no word INST. Fix: accept a bare instrument after `AS IN` and `T/W` only, never as a free-standing match, so lot and drawing numbers are not read as instruments. Do not validate the prefix letters.
3. **No PIN pattern.** Fix: read "PIN 00000-0001 (LT)" with variable spacing and dashes, and the suffix (LT, R, LTC).
4. **Plan numbers need a hyphen.** `PLAN_PATTERN` requires "66R-00001". Fix: also read "66R00001" and "9R 1234", registered plans (`M-001`, `99M-001`, "PLAN 645"), keeping the written form and treating digits-equal forms as one plan.
5. **Part numbers can swallow plan digits.** `PART_PATTERN` can read the digits of "PART 1, 99R-00001" as a second part. Fix: look ahead so a plan number is never a part.
6. **Missing kinds and phrases.** Closed road ("CLOSED BY BY-LAW ... AS IN INST."), public highway by by-law ("ESTABLISHED" or "DEDICATED AS PUBLIC HIGHWAY BY BY-LAW"), right to enter (an easement-family item), easement in gross (sets `inGross`), "PROPOSED WIDENING" in a box, daylight and sight triangles and corner roundings, original road allowance as its own sub-kind (today grouped with unopened), spaced PIN digits.
7. **Base information creates a widening.** "DEDICATED BY REGISTERED PLAN", "WIDENING BY DEPOSITED PLAN" and "AS IN INST." widening wording describes land already conveyed. Fix: read it as conveyed-adjoining base information, not a new widening to respect.
8. **No direction.** "SUBJECT TO" and "S/T" mark a burden, "TOGETHER WITH" and "T/W" a benefit. Fix: set `role`.
9. **Width and purpose.** `WIDE_PATTERN` reads the width only. Fix: also read the purpose words in "6.0 M WIDE GRANULAR SERVICE EASEMENT" (storm, sanitary, watermain, service, hydro, utility, telecom, drainage, access, maintenance, pedestrian, walkway, trail, overland flow, support).
10. **Lifecycle words.** Read EX., EXISTING, PROPOSED, FUTURE, REMOVED, RETAINED and TO BE RELEASED, ABANDONED, DISCHARGED, CONVEYED, GRANTED, REGISTERED, RELOCATED, DELETED.
11. **False positives to test:** easement in notes that say what is not shown, "PART OF LOT" read as a plan Part, plan-shaped numbers in addresses and title blocks, instrument-shaped drawing numbers.
12. **PDF reading.** Layer names (optional content) are not fed to the layer rules, and rotated text and leader lines are not followed (21.6).

### 21.15 Exports and required statements

- **Exports.** The draft plan and site plan sheets add: a shaded polygon for each retained easement labelled "PART n PLAN xxRxxxxx SUBJECT TO EASEMENT AS IN INST. xxxxxx" when the person has supplied the part and the instrument; proposed easements labelled by purpose and width; an "easements, conveyances and reserves" table; the "to be released" note of 21.12; the note of ignored constraints of 21.8; and the Planning Act s. 51(17)(l) line (restrictions affecting the land, including restrictive covenants or easements), filled from the review, saying "as shown" only when every known item is drawn.
- **The statement, once.** One-time wording in the review panel (a banner the person dismisses), repeated on exports and in the docs: Plot is a planning tool and gives no title opinion. It does not search title or interpret instruments. Instrument, part and plan numbers are copied as written and never verified. A constraint list shows what the supplied documents say and is incomplete by nature; "no constraints detected" means none were found in the files read. A topographic survey is not a boundary or encumbrance survey, and a register is a snapshot as of its print date. Confirm locations, parts and boundaries with an Ontario land surveyor and title, easements, covenants, releases and registration with a lawyer.
- **Words Plot output avoids:** "approved", "cleared", "title confirmed", "free of easements", "registrable", "certified". It never turns an old right to enter or a sketch-only easement into a precise polygon without a surveyor's Part.
- **Fixtures (Phase 8).** An invented parcel register fixture, and an invented register and survey pair with deliberate mismatches: an instrument on title missing from the survey, an easement on the survey missing from title, a part number mismatch and a conflict between two drawings; tests for each new pattern, including tract-name false positives. Invented identifiers only.

### 21.16 Open questions

Which layer naming standards to add first (Toronto CADD, municipal and conservation authority conventions). Whether limit lines should take a user-entered buffer, with its citation, as a ruleset item. How generators should take exclusions (as holes in a block, as a keep-clear input to the lot placer, or both; building-only regions for easements). Whether PDF items should be traceable with a dedicated tool. Whether to read register PDFs or paste only. How to treat easements through proposed streets. Which holder classes need stronger treatment. How to show a lot burdened by an easement on the draft plan. The source for each default limit by type (21.12). Items T1 onward and D1 onward in `rulesets/OPEN_QUESTIONS.md`.

---

## 22. Park system

Plans the open space of a subdivision before its streets and lots: how much parkland is needed, which parcels count toward it, what the park system reports, and how its parks, trails and greens are arranged. Research: `research/site-plan-best-practice.md` section 4 and `research/plan-conventions.md` section 6. Code goes in `src/generators/parks/` (pure functions, no UI imports, runnable in `gen.worker.ts`); the land budget and parkland calculation stay in `src/yield/` (section 18). Status: spec only, nothing built (Phase 9 of section 14).

### 22.1 Principles

- **Every standard comes from a ruleset with a citation.** Observed defaults in this section (parkette and park sizes, walking distance, trail width, cluster values) are design defaults taken from published examples. They are labelled "Observation from published examples, not a standard", live in `patterns/presets.json` as pattern values and not in `rulesets/`, and are never shown as a requirement.
- **The user decides.** The requirement can be overridden, and every override is labelled "User input" with the ruleset result beside it.
- **Reserve first.** Parks and trail corridors are reserved before the streets and lots are generated (22.6), so the road and lot solvers work on what is left, not the other way round.
- **Nothing silent.** A parcel excluded from the ledger says why. A style that cannot be placed on the site says why.
- **Every park is publicly reachable.** Every park, parkette, square and trail corridor is reached from a public right-of-way: by its own frontage on a public street, or through a public walkway or trail block that itself fronts a public street. Private roads, rear lanes that are not public, and easements over private land do not count. A parcel with no public access is not labelled a park, is not counted in the ledger, and is flagged on the Check step with its geometry. The access width is the design parameter `accessWidth` until a municipality's minimum park frontage is loaded as a ruleset item.
- **Conservation blocks a layout style makes are publicly reachable too.** A conservation block of the cluster style (section 6.3) has at least `conservationAccessWidth` of street frontage (a design default of 10 m in `OpenSpaceParams`, maintainer-suggested, OPEN_QUESTIONS Y16) or a public walkway block of that width to a street. The check `design.conservation.access` flags each block that has neither, with its geometry. Land the person or a natural hazard keeps need not be open to the public: Plot asks who will own it and how they get in (6.16). No other frontage, width or shape rule applies to these blocks unless a ruleset supplies one.

### 22.2 Parkland requirement

The requirement comes from `computeParkland` (section 18: Planning Act s. 42 and s. 51.1, with any municipal policy such as Toronto Chapter 415) and is shown as before, with its citation and status. The user may override it with one of:

| Override | Input | Example use |
|---|---|---|
| Fixed area | hectares | A negotiated dedication |
| Percent of gross | percent of gross site area | A secondary plan target |
| Per 1,000 people | hectares per 1,000 population, using persons per unit from section 18 | A municipal target expressed per capita |
| Per unit | square metres or hectares per dwelling unit | A rate applied to the unit count |

The override is always labelled "User input"; the ruleset result stays visible beside it with the delta. No default rate is shipped in code. (A published example target of 4.0 ha per 1,000 population appears in the research note as an observation only.)

### 22.3 Parcels-that-count ledger

Every park, open space and related parcel carries a flag **counts toward parkland** or not, with a reason, in one ledger table beside the land budget.

- **Defaults counted:** parks, parkettes and urban squares or plazas that meet the ruleset's minimum size and frontage where it has one, and have public access (22.1).
- **Defaults not counted:** stormwater ponds and infiltration areas, utility access and installations, mid-block connections, natural hazard lands.
- **Toggles, each with a default and a citation or an open question:** retained tree groups inside parks, trails, plazas under the minimum. The defaults come from the municipal policy in force, not from the examples; where the ruleset is silent the toggle is off and an open question is listed (`rulesets/OPEN_QUESTIONS.md`, K heading).
- The user can flip any flag; the ledger records "User input" for the change.

### 22.4 Four reported numbers

Reported side by side, each a `Metric` with a source (section 18):

1. Park share of **gross** area (counted parcels over gross).
2. Park share of **net developable** area (after takeouts in the land budget).
3. **Total public greenspace** share of gross (adds natural features, stormwater, pathways and other open space to the counted parks).
4. **Greenspace per 1,000 people** (total public greenspace over population, persons per unit from section 18).

Example ranges from published plans, shown as observations and never as targets: park share 5 to 18 percent of gross; total greenspace about 29 percent on one greenfield community. Also reported: counted parkland by class (community, neighbourhood, parkette, square) against the style's hierarchy, percent of lots within the walking distance of a park by network distance (section 9), trail length per hectare, greenway continuity (fraction of loop closed), and parks adjacent to schools (count and percent).

### 22.5 Three styles

Each style is a pattern preset with editable parameters. The values below are defaults drawn from the published examples read for the research note and are **observations, not standards**.

| Style | Parameters | Observed defaults (observations) |
|---|---|---|
| **Interspersed parks and parkettes** on a fine grid | Hierarchy counts or per-hectare rates (community, neighbourhood, parkette, square), sizes, walking distance, block-sized parkettes on the grid | Parkette 0.3 to 0.9 ha (median 0.47); neighbourhood park 2.0 to 2.6 ha; community park 5 to 10 ha; walking distance about 400 m on the network; roughly one parkette per 20 ha and one neighbourhood park per 65 ha in one plan |
| **Connected greenway with trails** | Trail width, loop closure, node types (school, pond, park, trailhead), on-road and off-road split, minimum connectivity | 3.0 m off-road multi-use path; 1.5 m sidewalks; park next to a school (4 of 4 neighbourhood parks in one plan); pond as a node; greenway along a watercourse or utility corridor |
| **Cluster subdivision** | Common open space share, central green size per unit, mews width, natural edge retention | Children's area 5 to 6 m2 per unit; mews 10 to 11 m between block pairs; landscape share 31 to 41 percent; net density 46 to 68 units per hectare (townhouse-only clusters) |

Common to all styles (observations): a park block fronts a street on at least one side (8 of 8 in one sample; public access is required in every style, 22.1); ponds often sit beside a park so the open space reads as one; walkway blocks of 3 to 6 m link cul-de-sac ends, parks and ponds; a natural heritage block is bounded by a trail or buffer line.

### 22.6 Reservation before streets and lots

1. The land budget (section 18) removes natural heritage, hazard and stormwater takeouts first.
2. The park system generator reserves parcels for the chosen style and requirement: it places park, parkette, square and trail corridor parcels on the remaining land, each with public access (22.1): frontage on a public street on at least one side, or a public walkway or trail block to one, with frontage preferred, tree groups and natural edges to keep, and school blocks as neighbours where the user has placed them. The result is a set of reserved polygons with a program (`open_space`) and ledger flags.
3. The road network and lot generators (sections 6 and 7) take the reserved parcels as fixed blocks, so streets are laid around and to the parks, and block length and mid-block connections (section 9) count the trail corridors.
4. The user can drag, resize or pin any reserved parcel; the four numbers update. A reservation never changes a user-pinned street or lot.

### 22.7 Not covered

Play equipment detail, field lighting and drainage design (which play, sports fields and paths a park holds is planned in docs/proposals/planting-mix-waste-parks-plan.md, step 4), trail grading and structures, cost, cash-in-lieu valuation beyond section 18, credits for earlier conveyances, and any park requirement outside a ruleset or user entry.

## 23. Zoning in use and long-term self-maintenance

Plot will outlive any one maintainer. Zoning changes often, differs between municipalities, and Toronto's by-law will change in the coming years, so the zoning a project uses must be visible, settable and maintainable by the person using Plot, inside the app, with no code, repository or developer needed.

### 23.1 Principles
- **Rules are data, never code.** Every zoning standard lives in a ruleset with a citation and an edition date (section 3.3). Changing a by-law means changing a ruleset, never the program.
- **Plot does not read by-laws by itself.** No open source tool reads a whole zoning by-law reliably enough for a compliance check (research, December 2026: the tools that exist extract a few values per zone, mostly from US codes, with human review). Values come from a ruleset a person has entered or checked, from the user's own input, or from zoning map data. Text extraction, where used at all, is a maintainer aid that drafts candidate values for a person to verify; it is not part of the app.
- **The user always knows which zoning applies.** One line, always visible on the Rules step and in exports, names the by-law and its edition, the zone label, overlays and exceptions, the compliance mode, and how many values are checked against the by-law versus entered by the user.
- **Light touch.** One question at the start, sensible defaults, and the detail on request.

### 23.2 Where the zoning comes from
At the start of a project Plot asks one question with three answers:
1. **Look it up from the location.** Available when the site is georeferenced (from a survey, a georeferenced import or the map). Plot reads the zoning map layer for that municipality and fills the zone label, its values (for example frontage and area labels), height and coverage overlays and any exception number. Map data is dependable in a way text parsing is not. Exceptions and site-specific amending by-laws are flagged with their number for the user to read; Plot does not apply them.
2. **Choose the by-law and zone.** From the presets and the user's own rulesets.
3. **Enter the key standards.** Quick zoning (section 18.3): the user's values become a custom ruleset, cited as user input.
The answer can be changed at any time; changing it reruns the checks.

**Zoning map layers are configured in the app.** The user loads a municipality's zoning layer (GeoJSON, Shapefile or GeoPackage), picks the field that holds the zone label (and, where present, the exception and overlay fields), and maps labels to zones in a ruleset. The setup is saved and shared like a ruleset. Toronto 569-2013 ships as the first setup, mapped to the City of Toronto open data "Zoning By-law" layers (Open Government Licence - Toronto; details and attribution in OPEN_QUESTIONS Z1). Plot ships the field mapping and a small test extract, not the full city file: the City's download server does not allow a browser to fetch it directly, so the user downloads the GeoPackage from the City's portal and loads it once, and the zoning-in-use line shows its refresh date. Plot ships no zoning data it is not licensed to redistribute.

### 23.3 Relief gains
For a layout in relief or flex mode, Plot lists the standards that bind (the ones that stop another lot, unit or storey), and for each the gain from relaxing it: lots or units gained, by how much the standard would move, as a deviation size against the user's limits (section 3.4). Each standard can be relaxed in the scenario panel to compare. Where several standards together would need to move well beyond the user's limits, the view says so as a fact ("these deviations are beyond your limits"), and the user decides whether that points to variances or an amendment. Plot never labels a deviation minor and never recommends an application route. Results carry the conceptual-only disclaimer (About and NOTICE).

### 23.4 Self-maintenance
- **Editions.** Editing a ruleset, including one that ships with Plot, saves a new edition with its date, a note of what changed and the source checked. Older editions stay available.
- **Checked date and reminder.** Each ruleset records when it was last checked against the by-law. After a period the user sets (default 8 months, in the preferences; OPEN_QUESTIONS Z2) the zoning-in-use line suggests checking again. It never blocks work.
- **Projects carry their rules.** A saved project embeds a copy of every ruleset edition it used, so it opens and checks the same way years later even if the ruleset was changed or deleted. On opening, Plot offers to compare with the current edition.
- **The ruleset library file.** The user's rulesets, zoning map setups and quick zoning presets export and import as one library file. A firm can keep it in a shared folder so everyone uses the same rules; browser storage is a working copy, not the only copy, and Plot says so.
- **Format versioning.** Ruleset, library and project files carry a format version. Newer versions of Plot upgrade older files automatically and never drop a value they do not understand; a file from a newer version opens read-only with a note.
- **Plot outlives its hosting.** Plot needs no server. It installs as an offline app after one visit, and the repository builds to static files anyone can host or run locally (Apache 2.0).
- **Help for planners.** The ruleset editor explains each field in plain language with an example, and a guide in the repository describes how to add a municipality, update a by-law edition and share a library, written for planners, not developers.

## 24. User journey (decided 2026-12-21)

How a person works in Plot from start to finish. The stages are in order, and each feeds the next. A change at one stage recomputes only what depends on it (Phase 14), keeps the person's pinned edits, and can be undone (Phase 15).

1. **Start.** From a hypothetical parcel, a plan of survey or topographic survey (sections 4 and 21), or an aerial image (Phase 18).
2. **Constraints.** Boundaries, easements, rights-of-way, reserves and widenings are read and confirmed (sections 21 and 4.4), and become exclusions and treatments for the layout (Phase 7).
3. **Terrain.** Where there is topography: slopes, drainage, low points and a preliminary cut and fill (Phase 16).
4. **Access.** The person sets points of ingress and egress and future road stubs (sections 4.4 and 6.3).
5. **Block brief.** Before the layout, the person can say which blocks they need: for each use (residential lots with a typology mix, apartments, condominium or stacked townhouses, mixed use, school, park, conservation, stormwater pond, future phase), how many blocks and, optionally, a size or share of the site and a rough location (drawn, or near an access point, a station or an existing feature). With no brief, Plot proposes one from the site and the rulesets (Phase 17).
6. **Layout.** Plot generates a block plan across a large site that delivers the brief, or lots on a smaller one, or the person goes straight to a site plan (section 20, Phase 12). Where the brief cannot fit (too little land, or a size the rules do not allow), Plot says which item and by how much, and lays out what fits; it never drops an item silently.
7. **Blocks and programs.** The person adjusts the blocks the layout made: they set conservation and environmental reserve, residential blocks and their typology mix, and blocks of their own (apartments, condominium, stacked or back-to-back townhouses, mixed use, future phases). Plot estimates ponds on large sites and parkland, with the land or cash-in-lieu slider, and proposes access for each block (Phase 17).
8. **Lots.** Lots are cut within the residential blocks (section 7). A lot the generator cannot make whole is held red for the person (section 7.3).
9. **Editing by dragging.** The person drags block edges, streets and lot lines. Estimates update while dragging, exact lots follow on release, and every change can be undone (Phases 13 and 15).
10. **Output.** Drafted sheets, schedules and exports (sections 11 and 21.12).

**Settings behind the numbers** (`src/app/planSettings.ts`). The statistics list the settings a plan was made with: version, rules by document, housing mix, street layout, lot depth, lanes, sides of the site, what the person fixed and whether ground is loaded. Two people with the same project and settings get the same plan.

**Search results are not findings of law.** Where Plot finds no lot, street or layout, it says that it found none, not that none is possible. A lot that passes is said to pass the loaded checks.

**Ticks on the steps** mean the work of that step is there (a site, a layout), not that the person has moved past it.

### 24.1 Choices, figures and project files (December 2026)
- **Three questions, one at a time.** *Neighbourhood type* sets the housing mix, block length and open space. *Street pattern* (Loops and courts, Grid, Around greens) says how the streets run and is offered for every type. *Street options*, closed at first, holds where loops start from and what streets do on slopes.
- **After a proposal,** what Plot could not do shows first and in full. Why it did the rest opens on request.
- **One count of homes, two named densities** (`homesOf` in `src/app/yieldRun.ts`). Units are those on lots, in apartment blocks and in planned blocks. Net density is over the lots and the blocks that hold homes; gross is over the whole site. The strip, the statistics, the Why note and the yield use the same land.
- **Unresolved land is not open space.** It has its own list in Check, by cause, the most land first, with its largest pieces a click away. It takes a use only when the person gives it one.
- **A plan that cannot be laid out says so.** The strip reads "Could not be laid out", and Check opens with the reason and what to change. A blank drawing never stands for a fault.
- **Alternatives** (see 24.6). The comparison adds unresolved land, street length, gross density and the share of homes within the walk of a park. A scenario saved from a finished plan keeps its figures for the visit, so it compares at once. One that is not known shows as not known.
- **Project files** (`src/app/projectFile.ts`). Save and Open are in the menu and the command palette. A file holds the plan, everything fixed or edited on it, its scenarios and the person's own rulesets. Opening is one step that can be undone; the file's scenarios join the list; the person's own version of a ruleset is never replaced. A fixed block whose use this version does not know stays in place as "Decide later". Another kind of file, or one from a newer version, is refused with a plain message.

### 24.2 Parcels, and what is attached to them (December 2026)
- **A lot number is a label.** Each lot also has an identity (`src/app/parcels.ts`) taken from its land. Accepted shortfalls, floor levels and lot line roles are kept by identity and place, so renumbering moves none of them to another lot.
- **When a lot is edited, split or joined,** what was attached stays with the lot that keeps the land it was given for. Where no lot clearly does, it is listed as out of date (`StalePanel`), with the place, for the person to give again or remove. It is never dropped without a word or passed to a neighbour.

### 24.3 A finished plan stays finished (December 2026)
- **Project file version 2** keeps, with the inputs and decisions, the finished streets, lots and grading, the scenarios with their results, and the blocks the lots were put together from, compressed. Version 1 files still open.
- **Opening does not lay the plan out again.** The plan is shown as saved. If it was made by an earlier version of Plot, Check says so and offers to work it out again. Changing an input works out what depends on it.
- **The first edit after opening** cuts only the blocks the edit reaches. Lanes, walkways and paths are kept in the same way, by everything they were given (`LotCache.once`). The result is the one a full layout gives (`test/app/block-store.test.ts`).
- **What Plot does not recognize is kept.** Unknown attributes and uses in a file are written back as they came, and named on opening.

### 24.4 Late findings come back as suggestions (December 2026)
- `src/app/suggestions.ts` turns three findings into proposed changes: a street steeper than its standard (grading), a pond smaller than the storage worked out (stormwater), and a local street carrying more than its class (movement). Each has the problem and its place, the evidence and assumptions, the change, the decisions it touches, what to expect and what is not known.
- The person accepts, alters or turns down each one. **Try it first** lays the plan out with the change beside the present figures. An accepted change is an ordinary edit, can be undone, and is measured again once the checks are refreshed. One turned down stays down unless the finding gets clearly worse.
- A very short or very slight excess is not suggested. A pond that has the land it needs is said to have it.
- Not yet: suggestions from zoning, building feasibility or water balance.

### 24.5 Whole rows (December 2026)
- With a lot selected, **Edit the whole row** divides the row's land again for a chosen type and count, or gives the row one depth, which lines up its rear boundary (`src/generators/lots/rowEdit.ts`). It says before anything changes how many lots result and how many meet their rules.
- Rows keep the outer boundary of their land, so nothing beside them moves. An edit that would leave an overlap, a gap or land outside the row is refused with the reason. Fixed blocks and kept land are never drawn on.
- Not yet: one edit across several rows, or a balance of the housing mix after an edit.

### 24.6 Alternatives with a purpose (December 2026)
- `src/app/alternatives.ts` makes up to three plans from the present one, each for a stated aim: attached homes near parks and shops, every kind of home in every block, more homes, rear lanes on main streets, or more ways to walk through. Everything the person fixed stays. An aim that cannot change anything on this plan says why and is not made.
- The comparison names what each changed, says plainly where two plans are nearly the same and which fixed items cause it, and folds away the measures that are equal in all. There is no single score.
- **Waiting on others.** Permissions the plan needs, such as an access or a crossing of kept land, are listed apart from the person's own decisions. Making an access pedestrian only does not settle permission to cross.
- Not yet: park edges, movement permissions, stormwater strategies, mixed-use arrangements and phasing as aims; a Pareto view.

### 24.7 Drawings and schedules (December 2026)
- Undecided pieces under 20 m2 (`src/principles/slivers.ts`) take no block number. They are drawn, keep their area in every total and stand on one line of the schedule, with their count.
- Homes in planned blocks are in the land use schedule, so its units agree with the plan's. Lot text that does not fit at the drawing's scale is left out rather than printed over a line.

### 24.8 Versions (December 2026)
- Saved scenarios are called versions in the app. A version holds the project as it was, the finished streets, lots and grading, the figures, who laid it out, the version it was made from, a note, and the sheet and title block settings. The project file carries all of it.
- **A version opens as it was saved.** Its finished layout is shown; nothing is laid out again. Where that layout is no longer in the browser and was not in a file, Plot says so before it lays the plan out again, because the result can differ. Saving waits for the plan on screen to be finished. Opening one is a single step Undo takes back.
- Sheet and title block settings do not change by themselves when a version is opened. Its card offers them.
- **What changed** (`src/app/versionChanges.ts`) is read from the two finished plans: lots the same, with a new outline, divided, joined, no longer there or new; the same lot for another kind of home; streets and planned blocks added, removed or changed; and decisions whose lot is no longer the lot they were made for. It is drawn and listed beside the figures.
- A browser with no room left for a version says so, and points to the project file.
- Not yet: a list of projects, and carrying one version's block into another.

### 24.9 Projects kept in the browser, and smaller files (December 2026)
- **Projects** in the menu lists the projects kept in this browser (`src/app/projects.ts`, IndexedDB). A new, opened or duplicated project puts the present one away first, versions included. Remove asks twice. Undo never crosses from one project to another.
- They are in one browser on one computer. Clearing its site data removes them. The dialog says to save a file as the backup.
- **File format 3** (`src/app/levels.ts`). Finished ground levels are stored as differences between neighbours and packed, exact to the last digit. On the graded test site a file went from 1.50 to 0.82 MB. Files of formats 1 and 2 still open. Export settings travel with the project.

## 25. Programme-aware neighbourhood design (December 2026)

### 25.1 What the programme asks of the streets
- **A fixed block can carry what is wanted round it** (`PlannedBlock.round`, set on its card under *Around this block*): a rear lane beside it, garages on a lane for homes facing it, or no back yards against it. These are the person's own wishes, not standards. With none set, layouts are as before.
- **One reading, used twice** (`src/principles/programme.ts`). The outline of the block is walked and what lies on it, and across the street from it, is measured in metres. The same reading compares street sketches before any lot is cut and checks the finished plan, so the two cannot mean different things.
- **Streets drawn from the block.** Beside the usual candidates, cross streets and parallel streets are tried against the block, and one lane and one row of lots off it (`SharedGridInput.from`). On open land a street along each side of the block is tried as the starting line.
- **What wins.** The layout without the wishes stands unless another meets more of them in full. Among those, the usual score decides. Where none does, Plot says how many can be met, how many street plans it tried, and what is left to change. Fixed streets and blocks never move for a wish.
- **Candidates that come out the same are read once.**
- Not yet: housing type and lot depth as inputs to the candidates; wishes for pedestrian links.

### 25.2 Street corners
- Where two streets end on each other, their outer street lines run on until they meet, each at its own width. Before, the corner was filled to the narrower street only.
- Curbs, sidewalks and cycle tracks go round such a corner on arcs about one centre. A lone sidewalk stays on one side round it unless driveways, parks or the person decide otherwise.
- A fixed block is never drawn over. Where one covers part of a corner, the part is reported (`RoadResult.blocked`) and Check offers to trim the block. Nothing changes until the person accepts.
- Giving a fixed block another shape redraws the streets beside it.

### 25.3 Decisions and results that are no longer current
- A first floor level is listed for another look when its lot becomes another kind of home, even where the outline is the same. It stays in use until the person decides.
- Grading and stormwater figures from before the last change are marked *Not current* until new ones arrive, or if the new run fails.
- **Each alternative says whether it did what it set out to do** (`outcomeOf`): achieved, not achieved, went the other way, or not known, with the figure before and after.

### 25.4 Lots cut to the edge of a fixed block
- **The land is cut again with the street and the block both in mind** (`src/app/blockEdge.ts`). For each piece of undecided land beside a fixed block, the row in front of it is divided again back to the block's edge. The piece, and each arm of it where it goes round a corner of the block, is also divided on its own, facing each street it meets. Every type of home in the mix is tried.
- **Meeting the rules is not enough.** A lot can pass every rule and be long, shallow or wide only to use up a strip. New lots stay within the depths the plan's own lots have, near the width usual for their type, and never leave fewer homes than before.
- **What fits is a suggestion**, taken up as an ordinary edit of lots by hand. Nothing is moved, and no use is given to land.
- **What does not fit is said as a conflict** for the three largest pieces of 500 m2 and more (every piece is in the list of unresolved land): how wide the land is, how deep this plan's lots are, how many divisions were tried and how much more depth a row would need. The default is to leave the land undecided. Adding it to the block is offered as a choice and is never the default.
- **A fixed block that no street meets comes first.** Homes, shops, schools and parks need a way in, so this is said before any use for the land round the block, and no lots are offered that would shut it in. Ponds are left out of this.
- It runs in a worker once the lots are finished.
- Not yet: moving a lane or street to give a strip its depth; a type of home the mix does not have.

### 25.5 Getting to places
- **Every park, school, civic, shops and mixed-use block is read along the network** (`src/app/destinations.ts`), on foot and by vehicle apart. A walkway carries no vehicles, and a closure may stop one and not the other.
- For each: homes with a route and without, the mean and longest route, and homes that are near in a straight line and not by the route. A place no street, walkway or path touches is reported.
- **A route over land kept clear by somebody else's rule, or still to be studied, is counted apart** as open only if the crossing is allowed. It stays so until the person changes the standing of that land.
- Listed under Movement in Check. Distances and routes only.

### 25.6 The front of a mixed-use block
- Buildings on a mixed-use block stand in one straight row to its street. The front was the widest street the block touched. A large block that only met a wide street round its corner was drawn with a single unit there and the rest left as parking.
- **The front is now a street the block lies along** for at least a quarter of its longest street side. The widest of those is taken.
- Where that side bends so much that no straight piece is half of it, the block is shown without a layout, its homes are not counted, and a note says why.
- Not yet: rows along a bending street, or a layout for a block with room for more than one row.

### 25.7 Square ends of blocks
- A block is shared between its streets along the bisector of each corner. Where a short street meets a long one that leaves lots cut at a slant, even on a square block. Such lots can pass every rule.
- **Two or more slanted lots on a single row now make Plot try the ordinary division** (`squarer` in `src/generators/lots/index.ts`). It applies where the short street stops at land that is not a street, such as the site line. A block with streets all round and two rows back to back keeps its usual ends, as squaring those left pieces no lot could use. The lots all face the long street and the corner lot flanks the short one. It is taken where it leaves no slanted lot and no more land over, and gives up no more than three quarters of a lot for each slanted lot it removes. That share is a search setting, not a standard.
- Not yet: turning the end lots to the short street at an even depth, which may save some of the lots given up; slanted ends on blocks with two rows.

## 26. One plan in every document, and local redesign (December 2026)

### 26.1 One register of names and numbers
- `src/principles/planNames.ts` gives every street and block its name. The plan, cards, notes, sheets, schedules and files all read it. No sheet numbers anything for itself.
- **Streets** are Street A, Street B and so on. A street keeps its letter when others are added or removed; a new street takes the first letter free. The person can give a street its own name on its card, and every document then uses it.
- **Lots** keep the numbers the layout gives them. **Blocks** continue from the highest lot: planned blocks, parks, other land in use, walkways, then undecided land. Pieces too small to be blocks (24.7) have no number and stand in one line of the schedule.
- The block plan groups lots into blocks. Such a group goes by its lots ("Lots 1-24"), because a second set of block numbers would compete with the plan's.
- The land between streets is a "street block" in the files (`st_block`, `street_block`), so it is not mistaken for a numbered block.
- Undecided land is counted by one test everywhere (`undecided` in `src/generators/lots/hand.ts`), whatever its shape. A piece that runs all the way round a park cannot be cut by hand, but it is listed and counted like any other.
- A finished plan saved earlier keeps the drawing it was saved with. Numbers can change when a plan is laid out again. What became of each lot between two versions is shown in 24.8.

### 26.2 Land for homes
- What a block is for decides whether it is land for homes. Whether a building was drawn on it does not.
- **Net density** is homes over lots and blocks for homes whose number is known. Blocks for homes whose number is not set are left out of both halves, and their area is stated beside the figure. The Why card lists every part, block by block, with its area, its homes and where the number came from: given, drawn or estimated.
- Not set is never shown as zero. Sheets say "UNITS NOT SET" and schedules count the blocks not set. An entered zero is kept as zero.

### 26.3 Why a piece of land has no lot
- The card of an undecided piece gives its widest point, how much of it is on a street, how far back it runs and what it stands beside, with whether each neighbour is fixed. One sentence reads the likely cause from those measurements (`src/app/gapFacts.ts`).
- It is a reading of the measurements. It does not claim that no layout exists.

### 26.4 Laying out one area again
- Since 26.5 the unit is the whole street block, and the changes below are some of those tried.
- From that card the person can ask for other layouts of the area (`src/app/localRedesign.ts`). Plot tries up to about ten changes: a street round the fixed block beside the land, a street along one side of it, a court, a street through the middle, and each type of home on its own with the streets as they are.
- **Only the land a change reaches is laid out.** That is the land between streets and blocks that stay, before and after the change. The plan's own layout and rules do it; there is no second engine. Types of home are asked for as the whole plan still wants them, given the lots that stay.
- **A long lot stays a lot.** Until 2026-12-31 a lot longer end to end than two of the deepest lots allowed was given back as undecided. That is retired: a lot larger than wanted is legal and is preferred to land that belongs to nothing. Its land past the wanted depth is counted as idle and shown.
- **What is looked at is what is laid.** The land is laid beside the same fixed blocks as in the plan, so lanes run the same way, and it holds its mix of homes as its own (`areaMixes`, at a point inside the piece). Without that, the whole plan would share the types out afresh and the area would come back different. The hold ends when its street goes (so also with a new street layout), when the person sets a mix for the whole block, or from the notice above Housing mix.
- Fixed blocks, parks, kept land and present streets are not moved. A line that would cross one, or that meets a street badly, is refused with the reason.
- A change is offered only if it takes up at least a quarter of the piece itself, and leaves the whole area with at least that much less undecided. One that leaves more lots short of a rule, or that no house plan fits, is offered after the others and says so. Where such lots are as many as the lots it adds, it only fills the land, and is refused with the figures. The order is least undecided land, then least new street. Homes are shown and do not decide it.
- The person looks at each on the plan beside figures for now and with it. Using one is a single step that Undo takes back, and only the land shown changes (26.6).
- Land is never given a use to make a gap disappear. It goes to lots, or to a park or other block within the limits of 27 (B).
- Not yet: moving or bending a present street. A layout the person draws is compared by saving a version before and after (24.8).

### 26.5 One street block designed again as a whole
- Land left over, or a lot that does not work, draws attention to a block. **The block is what is designed again**, not the land left over: its lots, rows and lanes are all open, and its fixed blocks, parks, streets and hand-shaped lots are not. A block with hand-shaped lots is refused until the person releases them.
- `src/principles/blockComposition.ts` gives all of the block a purpose before a lot is cut. It draws lines and outlines only. The plan's own street, lane, lot and block layouts then do the work and its own checks judge it. There is no second engine.
- **Whole rows.** The block is read across from each direction its streets run, and between its ends where no street runs there. For none to three new streets, with and without rear lanes, the depth of each row is what is left shared equally. A division is tried only where that depth is one a lot may have. The card says in words what each division gives, so a block no number of rows fits says so.
- A new street stops short, as a court, of land that stays. One that would reach no other street is refused and listed.
- **Development blocks.** Condominium or stacked townhouses behind rows of lots on all sides but one, behind lots on the longest side, or on the whole block; and apartments on up to 2 ha. A form the programme does not have is offered and says so. It is never used without the person.
- **Homes are counted only where a layout draws them.** The usual number for the size of a block is shown beside it, as an estimate, and never counted. It no longer decides anything: a layout was once refused under 60% of it, which judged a design by an estimate. What the land of the block is used for is measured instead (26.7).
- **What is compared** is the whole block, now and then: land with no use, land in lots past the deepest a lot need be, lots that meet every rule and have a house plan that fits, lots short of a rule, lots with no house plan found yet, homes on lots, homes drawn on development blocks, lanes, driveways on main streets, street land and length, and the kinds of home. No house plan found does not mean none exists.
- Offered: an arrangement that leaves at least a quarter less land unused over the whole block, or, started from a lot that does not work, fewer such lots with no more land unused. The order is arrangements with no added faults, then those that use the whole block (2% or less without a use), then the least change: homes and rows, development blocks, new streets, a street drawn for one fixed block, and last those that take out every lot. Five are listed first.
- The first layout of a plan does not use any of this. It is asked for one block at a time.
- **Land is not given away.** A pond or a park that stays gains nothing in a redesign. Land it would have taken in is undecided, and is counted so.
- Measured apart, and never shown as one score (27, E1, allows one inside the engine): undecided land; land in lots past the deepest a lot need be, which is a preference and not a fault; lots that fail a rule; lots with no house plan found; homes drawn, and homes the land would usually take; a development block's land under buildings, in shared open space the homes need, and with nothing planned on it; new street land and length.
- Shortening rows alone was tried and not kept: at 33 to 40 m deep it only moved the leftover land.

### 26.6 The plan that was looked at is the plan that is used
- Taking up an arrangement joins the lots, lanes, walkways and undecided land that were shown to the rest of the plan as it stands (`acceptLocal`). No lot is cut again. Lots elsewhere keep their outline, home and number. Totals, checks, planting and traffic are worked out from the joined plan.
- The two parts must make up all the land for lots, with no new gap or overlap anywhere (26.14). The finished plan, with its streets, is then checked the same way against the plan as it was. If either check fails, the plan is laid out again and a message says that lots elsewhere can differ.
- A second block can follow the first without touching it.
- The housing mix is not balanced again. The card shows the kinds of home now and with the change, and Housing mix has a separate button to balance the rest.
- The lots, lanes and walkways of the block go into the project with it (26.9), so the choice does not hang on a finished plan being kept.

### 26.7 The inside of a development block
- One arrangement of rows answers one direction of a block, so the arms of an L, or of a block round a park, stayed empty. `src/principles/blockWings.ts` reads such a block as wings: parts that each have their own street, laid out by the plan's own townhouse layout at their own depth. The parts cover the block exactly and it stays one block on every plan.
- Condominium, back-to-back and stacked townhouses use it. Apartments have one arrangement, on blocks up to 2 ha.
- **What decides between arrangements is land with nothing planned on it, not the number of homes.** The land of a block is under buildings; in lanes, driveways, parking and walkways; in setbacks and yards beside a building or lane; in shared open space, up to what the homes need; or has nothing planned on it. The five add up to the block. The last is shown on the card and never called open space.
- **Every lane must reach a street inside the block** (`cutOff`). Rows are laid across the box round a block and cut to its outline, so a lane could be left behind a park with a drive that ended at the park. A part with such a lane is refused. On any other plan the block's services list says so.
- Used in the redesign of a block, and kept with a block taken up from one. The first layout of a block is as it was.
- The buildings are shown before a layout is taken up, apartments included, and they are the ones the plan then has.

### 26.8 What the plan is for
- Each arrangement is set beside the programme (`src/app/programmeFit.ts`), as a figure now and a figure with it: homes with a garage on a lane, driveways on main streets, walkways, what is wanted round each fixed block, the housing mix, and decisions it would replace.
- Each has a firmness. **Requirement** and **Decision made** are never traded for land or homes: an arrangement against one is listed apart, is not recommended, and is used only when the person sets that aside, which is kept on record. **Preference** is reported. **Not decided** is left as a question.
- Rear lanes and driveways on main streets each take one of these on the Principles panel: required, preferred, or not decided. The default is what earlier projects had. None of this is a rule of any town.

### 26.9 A layout the person chose stays chosen
- **The project holds the layout, not only the choice of it** (`DesignRecord`, `src/app/acceptedDesigns.ts`). For each layout taken up: its land; every lot with its corners, lines, home type, requirements and marks; its lanes and walkways; what was left undecided; the types of home it used; and marks of the rules and of what was asked. Its streets, blocks and mix are in the project already. A plan put together from the record is the plan that was chosen, to the last digit, with nothing cut again.
- It is saved, opened, undone, redone and kept in versions like any other part of the project. The finished plan in the browser is only a way to show it sooner: with it missing, out of date or cleared, the same lots come back.
- A record is about 2 KB a lot. What the lots share is written once. A record that is damaged is not used in part: the choice is then listed as one Plot cannot rebuild.
- **A changed rule does not replace the planner's layout** (`judgedAgain`, `src/app/heldDesigns.ts`). Every lot stays where it is and is measured under the rules in force. What it no longer meets is listed on Check, by rule and number of lots, with three choices: look at it, keep it as it is, or lay it out again.

| What changed | What happens |
|---|---|
| Land, streets or a mix elsewhere | The layout stays |
| A by-law, a setting, the depth limit or a type of home | The layout stays, is measured again, and what it misses is listed |
| What was asked of that land itself, such as its own mix or use | The land is laid out again, as asked. The layout is listed, and can be put back |
| A street or a block now crosses it | It cannot stand. It is listed with the reason, and comes back by itself if the street does |

- **Older projects.** A layout chosen before 2026-12-30 has no record. Where the project's finished plan is still there, the record is taken from it on opening. Where it is not, the lots cannot be rebuilt: the land is laid out again, and Check says so and why. Plot never calls what it lays out then the chosen layout.
- If the finished plan with the chosen layouts has a fault that the same plan without them does not, they give way and are listed. Lots shaped by hand stay in either case.
- Limit: a layout is put back on land up to 2 m2 different from its own. What differs is named or counted on Check (26.14).

### 26.10 Moving a street in place of adding one
- A trial, on request, from the list of other layouts. Where a block is too deep for its rows and the block across a street has depth to spare, the street between them is moved and both blocks are laid out again (`src/principles/streetShift.ts`). Streets that end on it follow.
- A street the person fixed or preferred is named, and the move is listed apart. No street is moved unasked.
- Limits: one straight street shared by two blocks. Lanes are not moved; blocks are tried with and without them.

### 26.11 Blocks whose shape may adapt
A fixed outline is one decision and a settled place is another. A block for one use can be settled in four ways (`shapeOf`):

| Card | Outline |
|---|---|
| Exact shape and location | Never changed, to the last digit. Streets give up their corner rounding to it. A strip left beside it is reported, and offered. |
| Location and use. The shape may adapt | Its edges may follow the streets and the lots beside it |
| Location and use. It fills the street block | Its edges are meant to be the streets round it |
| Not fixed | Plot may move or reshape it |

- **Part of the design of the street block, not a step after it.** `src/principles/blockFit.ts` gives such a block up to three outlines, and the redesign (26.5) lays out the whole street block with each: the whole street block; what it has and the strips beside it thinner than the shallowest row; or what is left behind rows of lots of a proper depth on some of the streets. The last uses the outlines of a new development block.
- An outline follows the right-of-way as drawn, rounded corners included. It never enters land with another use or land kept open, holds the middle of the block as it was, is the one nearest to the present outline, and keeps to a fixed area (1%) and to the range in the block list.
- **Rounding and decisions are kept apart.** A block whose place is fixed takes in no more than 1% by itself (`BLOCK_SEARCH.area`, a design setting). More is offered with its area before and after. Before this, such a block could grow by up to a quarter without a word.
- **Growing is not a use.** An outline is refused if it only takes land in, unless the person said the block fills its street block. Land a reserve for a later phase gains still counts as undecided in the comparison.
- **Place.** The card says how much of its present land stays in the block and how far its middle moves. An outline that leaves less than half of that land in it (`BLOCK_FIT.place`, a design setting) is a move, and is listed apart where the location is fixed.
- A smaller block, or one more than a quarter larger with no range given, is reported as moving away from the programme.
- **One outline everywhere.** Taking one up writes the outline on the plan to the project, so the land schedule, the block list, the buildings and every export read the same shape. One undo gives the old one back.
- When streets move later, the block is not changed by itself. Its card offers the new outline.
- Limits: a block in one street block only; it does not cross a street. A rounded corner is many short sides, so dragging one by hand is fiddly.

### 26.12 The same plan in every browser
**Why plans differed.** The language does not fix the last digit of sine, cosine, tangent, arctangent, logarithm or `hypot`, and engines differ in it. A layout makes thousands of choices between figures that are nearly equal, so a last digit can turn one, and with it a block.

- **One set of functions**, in `src/core/sameMath.ts`, made of adding, multiplying, dividing and square root, which the language does fix. The app, its worker, the tests and the polygon library all use them. They agree with the built-in ones to about one part in 10^15, and make a layout up to about 10% slower: 31 s became 34 s on the slowest of three sites timed.
- **They replace the built-in functions everywhere, so they keep the whole contract of those.** Sine, cosine and tangent are worked out up to 1.6 million radians, where they are as close to the exact value as Node's. Past that, and for anything that is not a number, the engine's own function answers. Before, sine of 10^20 came back as 2.7 x 10^27. No layout asks for an angle past 7.
- **Why everywhere, and not only in the layout code.** The polygon library calls `Math` by name, so functions passed in by the layout code would not reach it, and it makes choices too. Changing the library's code as it is built would work in the app and be easy to lose in a test, a script or an update. With the full contract kept, code that knows nothing of the change (maps, projections, terrain) gets answers as good as before. The file is read first by the app, its worker and the tests, and a test checks all three.
- `hypot` is worked out as Chrome and Node do it. A plain sum of squares is as good a length, but its other last digits left 0.47 ha with no lot on one test site.
- Near-equal scores count as equal (`steady`, in `src/geometry`), and the order the choices were made in decides. Only within a millionth (a thousandth of a millimetre for a length). A step of 1 cm reordered choices that really differ: it cost a lot on the sample suburb and left land with no use on the 10 ha site, so it was not kept.
- The order of the housing mix is still decided by the exact figure: counting near-equal shares as equal left two reference sites with lots that fail or land with no use, so it was not kept.
- `test/core/same-math.test.ts` holds the figures to the last digit, sets them against a 1,400-bit calculation inside and past the range, and fails if layout code uses a function whose last digit is left to the engine.
- **Tested 2026-12-29:** 24 layouts in Node 22, Chromium and JavaScriptCore on Linux (Safari's engine), and 8 of them in SpiderMonkey 115 on Linux (Firefox's engine), give the same lot corners to the last digit. Safari and Firefox themselves have not been run.
- **A correction.** This section said until 2026-12-29 that Chrome and Safari differed on one site in nine. The runs compared Node with a browser engine.

**The same everywhere is not the same as right.** Some choices are still even, and rounding still makes them. It now makes them alike in every engine. The one found so far is where a block face ends on a rounded corner: points along an even curve turn by the same angle, so none is the sharpest (`blockFaces`). A rule for it, the first point or the middle one, was tried on 2026-12-29 and **not kept**:

| | Shared functions alone | With the rule |
|---|---|---|
| Sample suburb, grid, with lanes | 183 lots, 36 on a lane | 178 lots, 50 on a lane |
| A site with roads outside that homes may face | Every such home has its lane | One home has no lane, against the plan's own rule |
| Large site, grid: lots at one depth | 74.9% | 73.9%, under the least allowed |

The rule did help in one way: on a 32 ha site moved about without other change, it narrowed the spread from 479 to 512 lots to 499 to 510. Neither column is known to be the better plan. The home without a lane is a fault of the layout that either answer can bring out: the app showed it in Chrome before the functions were shared. Both were settled later in December: a home there now has a lane or is not laid out (26.16), and a site that is moved keeps its plan (26.15).

### 26.13 One request, and experiments that say what they tested
- The app, the tests, a redesign and the reference plans build the request for streets and lots in one place (`roadsAsked` and `fabricAsked`, `src/app/subdivide.ts`). Before, the tests built their own and could differ from the app. Tests of one generator by itself still write a request by hand, because its input is what they test. No figure for a whole plan comes from one of those.
- An experiment lists its runs before it makes any (`test/experiments.ts`). A run with no subject, an error, or never made is a failure of the experiment.
- Its subject is found by a point on the site, never by its area or its place in a list: those are results of the code under test.
- Its record holds the commit, a mark for any change since in any file, a mark of the code itself, the settings, a mark of what each run worked on, and the engine that ran it. Two records with the same mark of the code come from the same code, whatever their commits.
- A record is complete only with every intended run in it once, with a result, and no other. A figure that is not a number is a failure: a file would turn it into nothing without a word.
- Two records are compared only if they are of one experiment, with the same settings and the same input for every run. Another engine is said, not refused.
- A property test is always waited for. fast-check reports a failure as a promise. One that nobody waited for ended the run with an error, but its own test was marked as passed. 11 were like that, and none had failed. A test now looks for them.
- `npm run plans` writes the 22 reference plans with every lot corner and sets them beside an earlier file, corners and figures. It is evidence of what a change does. A reference plan that changes is explained, not made to agree.

### 26.14 Land counted once, and only once
A total that balances proves nothing: an overlap and a gap of one size cancel. `src/geometry/landCheck.ts` looks at the shapes and finds, each by itself, land in two pieces, land in none, land outside the site, and an outline that crosses itself.

An outline that is not a shape (fewer than three corners, a corner that is not a number, or no area) is named as well. It holds no land, so no total can show it.

**Rounding is told from error by the widest place, not by area or average.** Coordinates are kept to a millionth of a metre. The width at a place is that of the largest circle that fits there (`src/geometry/width.ts`).

| | Widest place | |
|---|---|---|
| What rounding leaves between two pieces that share a line | Up to about 0.000004 m on the reference plans, and 0.00001 m on 3,000 layouts of random streets | |
| Limit for rounding (`ROUNDING_WIDTH`) | 0.00002 m | A shape goes through at most a dozen operations, and each moves a line by at most 0.0000007 m. Two lines each that far out have no wider circle between them, however long they are or sharp the corner |
| Listed one by one | 0.01 m and up | The finest distance a plan gives. This is about what a person can use, not about what is right |
| Between the two | | A real error, counted in one line, never passed over |

- **Neither an area nor an average can tell the two apart.** A strip of rounding along 10 km of outline has more land than a real overlap at one corner. Twice the area over the outline, used until 2026-12-29, is an average: a 10 cm pocket at the end of a hair 600 m long averaged out to a hair and was passed over.
- Where a pocket hangs on a hair, the pocket is the error, with its own area and place. The hair is counted as rounding. Nothing is left out of the count.
- The generator dropped land by the same average and the same limit, so the check could not see what it dropped. Both now use the widest place.

**No layout makes a fault.** One rule (`worsened`) holds wherever a layout is taken up, put back, or finished. At every place, a fault is an old one only if a fault of the same kind was there: a gap is not excused by an overlap, an overlap of two lots by one of two blocks, or land three deep by land two deep. An old fault can stay or shrink. It cannot grow, move or become another.

- What was there before is measured on the land as it was before. Measured on the land as asked for now, a lot left under a new street looked like an old fault.
- A new layout has to fill its own land, even where there was a gap.
- **One thing is passed over:** a gap of a square millimetre or less (`DROPPED`). The lot generator drops pieces that small as they arise. That is its own choice and not rounding: such a piece can be a tenth of a millimetre wide. The check still finds and counts each one. Overlaps and land beyond the site have no such allowance.
- **What is offered can be taken up.** A street tried beside a block that stays is tested as it would be built, with its corners where it meets other streets, before the layout is offered. One that would take land from the block is refused by name. Until 2026-12-29 only the straight line was tested, to 2 m², and a corner could take up to 14 m² of a fixed park. A street round a block turns a little tighter where its curve, drawn in short straight pieces, would touch the block.
- A layout chosen earlier is put back with the faults it had itself, and no others, and Check names them. A project with faults opens as before.

- **Where it is used.** On the plan on show, whatever made it: laid out, put together with a redesign, edited by hand, put back as chosen, or opened from a file. "Land that does not add up" names the pieces and shows the place. **Nothing is mended.** A project with a fault opens, can be edited, and is not called sound.
- The land use schedule shows land no line holds ("Unallocated") and land counted twice or outside the site on two lines, so neither hides the other.
- The check agrees with a count of points, which uses no polygon operation, on 200 random layouts, and the rule for new faults on 300 pairs of them.

**A site has to be one piece of land, gone round once.** An outline that crosses itself has an area that is not the land inside it. Until 2026-12-30 such a site was laid out, measured on the wrong area and called sound. `src/geometry/outline.ts` is the one test for an outline, and reads it the same way as the check above.

| Where | What happens |
|---|---|
| Drawn, dragged, typed, imported or swapped in | Refused, with the sides that cross, counted from corner 1. Points being drawn stay, so the last can be taken back |
| A block, phase or reserve being drawn | The same |
| A project kept earlier | It opens as it was and says so. No street, lot, parking space, figure or export is made until it is mended, which can be done a corner at a time |
| A project file with a corner or a street point that has no position, or land further across than 10 km or off every map | Refused with the reason. These are damage or the wrong units, and the layout would stop inside a library or run out of memory |
| A street of a type the road standards do not have | The project opens. The plan is not laid out, and the street is named |

An outline wound either way, with a corner given twice, or pinched together at one corner is sound, and is used as before. Two pieces that are not shapes and are exactly alike count as two.

**Land with a hole in it.** A block, a reserve or a site is kept as one outline, so a hole was lost and the land in it counted twice. Until blocks can have holes (planned work):

| Where | What happens |
|---|---|
| Drawing or reshaping a block, or keeping land open, all the way round something | Refused, with what it goes round |
| Kept streets or blocks split a drawn shape into parts | The largest is drawn, as before, and the message now says how many parts there were |
| Leftover land with a hole made into a park, or a redesign that needs such a block | Refused, with the reason |
| Hazard and steep land Plot keeps open itself | Kept exactly, as pieces with no holes. Refusing would leave the land unprotected |
| Leftover land with a hole, on the lot editing tools | Not offered |
| A boundary read from a file | The hole is filled, and the import says so |

- **Rear lanes.** The band a lane was cut with ran 6 m past its ends. Where a lane met another at a slant, a corner of that shaved a sliver off the block on the far side. A band now cuts only where its lane is (`laneCuts`).
- **Open land beside lots.** A lot line and the edge of open land that Plot made could be drawn 13 mm apart and overlap. The line is the lot's, as it already was beside a block. Open land kept by a person or a hazard is not changed.
- Every reference plan, in both row styles and with lanes, now passes with nothing found.

### 26.15 The same land gives the same plan
The same land can be drawn anywhere on the sheet, turned any way, mirrored, gone round from any corner, and with extra points along its straight sides. None of these is a planning decision. Until 2026-12-30 each could change the plan: an invented six-sided site of 9.2 ha had 171 lots on 7 streets as drawn and 111 on 3 after a quarter turn.

**Where the plans first parted.** The stages were followed in the order they run, and each cause was looked for at the first decision that differed.

| Stage | What differed | Why |
|---|---|---|
| Streets, first corner tried | The search steps along the outline from its first point, and round the compass from east | Both belong to the drawing, not the land |
| Streets, from the edges in or off a main street | The two scored closer together than the estimate can tell apart. On the six-sided site the one used after a quarter turn left 1.5 ha with no street near; the other left almost none | The score alone decided a near tie, and so the drawing did |
| Streets, bad meetings | A street drawn in two pieces counted a fault at the seam that one piece did not | The seam was read as a second street |
| Lots, taking parks, lanes and open land out of the blocks | A curve cut on the sheet's grid of a millionth of a metre leaves hairs. How many, and where a cut outline starts, changed with each turn, and the lots followed | The cut was made on the drawing's grid, after the streets had been laid in the site's own |
| Buildings, fire route | Pieces of one drive a hair apart were read as separate drives, so a second way out was missed and a dead end of 96 m reported | A joint in the drawing was read as a gap on the ground |
| Lots, order of blocks and rows | Each block is filled against the mix left by the ones before it, in the order the polygon library gives them | That order follows the sheet |

**What was done.**

- **A site has a frame of its own** (`src/geometry/siteFrame.ts`): along the longer side of the tightest rectangle round it, from a fixed end and side of the land. Streets, blocks and lots are each worked out in that frame and put back (`src/generators/roads/inFrame.ts`, `src/generators/lots/inFrame.ts`). It is taken from the corners alone, so a point part way along a side, or another first corner, changes nothing. Everything in the request goes in together. All work on shapes between those stages is done in the frame as well, at one place (`eachInFrame`). The generators are otherwise as they were.
- **Which end it starts from was chosen once, on all the sites together.** Any end is as right as another, so long as it is always the same one for the same land. The four were measured on 13 reference plans and six of the sites below. Starting at the end and side with less of the land gave the most lots on both, and on the six sites the least undecided and the least idle land. No end is best on every site.

| 13 reference plans | As each was drawn, before | More land first, near side | More land first, far side | **Less land first, far side** | Less land first, near side |
|---|---|---|---|---|---|
| Lots | 1,857 | 1,834 | 1,873 | **1,882** | 1,852 |
| Undecided land (m²) | 2,182 | 2,873 | 5,499 | **2,198** | 2,675 |
| Plans' lots short of a rule | 0 | 1 | 0 | **1** | 5 |

**The limits held on the reference sites belonged to one drawing of each.** `test/app/plan-metrics.test.ts` holds 440 limits on 22 plans, each read off the plan as its site happened to be drawn. The same sites were laid out turned and mirrored on the sheet, with the code from before, and against the limits:

| 440 limits on 22 plans | Not met | Plans with one or more |
|---|---|---|
| Before, as drawn | 0 | 0 |
| Before, turned a quarter, a half and three quarters | 90, 63, 76 | 21, 16, 22 |
| Before, mirrored | 63 | 17 |
| **Now, however drawn** | **51** | **12** |

- Four of the 51 are faults that were listed and no longer occur, so 47 are short. The old limits are all kept, each one not met is marked so in the test, and what is reached now is held so that it cannot slip further (roadmap, C42).
- **Planning from all four ends and keeping the best was not built.** Measured shortly before the work on shapes was moved into the frame, the end used now left 46, the others 53, 56 and 56, and the best of the four for each plan, chosen with hindsight, 31. It takes about four times as long. Cutting again, from its other ends, only the block that has land left over was tried as well: on one reference site 5,109 m² became 4,704, and on two others it took twice as long for 262 m² or less.
- **A row reads its mix half way along and half a lot in**, where its lots are counted. It was read on the street line at the row's far end, which is the drawing's end, so a row beside existing houses could take smaller lots than were asked for there. `test/generators/row-band.test.ts` fails on the code from before.

- **The project keeps its frame** (`Doc.frame`) once streets are on it, so shaping the outline afterwards does not turn the rest of the plan about. So a site brought to an outline step by step can have another frame, and another plan, than the same outline drawn at once. **Propose streets** chooses the frame again, and is how it is reset.
- **What tells the ends of an even site apart** (2026-12-30). On a site that looks the same from two ends, the first of these that differs decides: ways in, streets kept, blocks kept, open space the person drew, land kept by the survey, land Plot set aside, what was chosen for each side, low ground, the lowest corner, then the surroundings (`src/app/framed.ts`). The last six were not read before, so the frame of an even site fell back to how it was drawn, although a stream or a slope told its ends apart. `test/app/frame-marks.test.ts` fails eight of eight on the code from before. Where nothing at all differs, the plan may be the mirror image of the one from another drawing: neither is more right.
- **A near tie goes to the layout that reaches more of the land.** Where the layout off a main street leaves a good deal more land out of reach, and the two score within `HIERARCHY.steady` of the street length (5%), the one from the edges is used. The width of that band was there before, and was not changed. Land a block takes past the most it may be counts as land out of reach. Until this was added a block of 2 ha was laid at 3.2 ha, and the streets round it looked the better for it (`test/app/block-size.test.ts`).
- **What does belong to the ground stays.** Compass bearings, levels, roads outside, ways in, kept streets and fixed blocks are carried into the frame as they are. A site turned under a north arrow that stands still is another problem, and may have another plan.

**How it is measured.** `npm run forms` lays out eleven invented sites in ten equal forms each: as drawn, moved, at map coordinates, turned by quarters, turned by 7.3 degrees, mirrored, from another corner, and with extra points. It puts each plan back over the first and compares streets, lots, undecided and idle land, rules missed, homes that fit, the mix, access and every other figure of the statistics. `test/app/same-land.test.ts` holds a part of it in the tests.

| Invented site | ha | Streets | Lots | Undecided (m²) | Idle (m²) | Lots short of a rule | Equal forms with these streets and lots | One corner 1 cm out: streets, lots, undecided | 10 cm out |
|---|---|---|---|---|---|---|---|---|---|
| Six sides | 9.2 | 6 | 182 | 0 | 107 | 0 | 10 of 10 | 6, 172, 0 | 6, 165, 0 |
| The same, grid | 9.2 | 7 | 156 | 0 | 97 | 0 | 10 of 10 | 7, 158, 0 | 7, 151, 0 |
| The same, cluster | 9.2 | 4 | 74 | 37 | 346 | 0 | 10 of 10 | 4, 77, 133 | 4, 75, 0 |
| The same, parks, a pond and rear lanes | 9.2 | 7 | 111 | 0 | 1,099 | 0 | 10 of 10 | 7, 118, 0 | 7, 115, 0 |
| The same, a park and three building blocks | 9.2 | 6 | 106 | 0 | 201 | 0 | 10 of 10 | 3, 73, 3,222 | 3, 68, 1,638 |
| L-shape | 11.5 | 6 | 155 | 593 | 2,488 | 2 | 10 of 10 | 6, 150, 1,401 | 6, 149, 1,035 |
| Four sides | 7.8 | 4 | 142 | 0 | 2,363 | 0 | 10 of 10 | 4, 142, 0 | 4, 142, 1,181 |
| Rectangle, one street given | 7.7 | 5 | 135 | 0 | 4,042 | 0 | 10 of 10 | 5, 129, 0 | 5, 130, 0 |
| Slanted side | 7.8 | 6 | 139 | 0 | 1,190 | 1 | 10 of 10 | 6, 136, 229 | 6, 139, 0 |
| Fixed streets, park and school | 6.6 | 2 | 56 | 13,119 | 11,303 | 0 | 10 of 10 | 2, 51, 22,195 | 2, 46, 21,774 |
| Six sides, large | 33.1 | 13 | 589 | 0 | 279 | 1 | 10 of 10 | 13, 592, 0 | 13, 576, 0 |

In all 110 equal forms every street and every lot is the same, and so are the mix, homes, rules missed and undecided land. Areas agree within 0.2 m². What still differs is small, and is read off the finished plan by checks that step along a line from one end:

- The average walk from attached homes to a park, on three sites at map coordinates: 0.14 m at most.
- One lot of the site with rear lanes is said to have no house plan that fits when the site is mirrored, and not otherwise.
- One more note about block depth on the site with fixed streets, mirrored.

The last two columns are the limit that remains. **With one corner a centimetre out, the site with building blocks went from 6 streets and 106 lots to 3 streets and 73.** Which of two very different street layouts is used turned on that centimetre.

**What is not the same.** Two more forms move one corner by a centimetre and by ten. They are other sites, if only just, and their plans can differ by more than the land does (roadmap, C42). A place where a block becomes deep enough for two rows has to be somewhere.

**Times.** Seconds, one site at a time on one processor with nothing else running (`npm run timing`). In the app the lots are shared out among workers.

| Site | Lots, before and now | First layout, before | Now | Finished, before | Now |
|---|---|---|---|---|---|
| Sample suburb | 137, 137 | 5.0 | 5.6 | 24.3 | 25.0 |
| curvilinear-site | 195, 197 | 12.9 | 15.9 | 41.8 | 72.6 |
| curvilinear-narrow-site | 115, 116 | 0.8 | 0.8 | 1.2 | 1.3 |
| curvilinear-l-site | 105, 107 | 4.5 | 5.2 | 8.3 | 8.4 |
| Sample suburb, cluster | 87, 83 | 5.6 | 6.7 | 46.2 | 41.4 |
| 10 ha site, cluster | 79, 77 | 3.7 | 3.6 | 31.9 | 31.8 |
| 10 ha site, hierarchy | 190, 190 | 6.6 | 6.6 | 7.3 | 7.5 |
| 10 ha site, grid | 181, 181 | 2.9 | 2.8 | 3.4 | 3.7 |
| Sample suburb, grid | 201, 200 | 7.7 | 7.3 | 28.0 | 35.6 |
| rectangle, one access | 135, 135 | 2.5 | 2.4 | 3.1 | 3.4 |
| trapezoid, one access | 114, 141 | 4.5 | 6.5 | 9.3 | 10.7 |
| All 11 | 1,539, 1,564 | 57 | 63 | 205 | 241 |

Working in the frame costs next to nothing by itself. The time goes with the plan: some layouts are slower to divide into lots. One test site took 30 s as it was drawn before, 44 to 64 s with the same code once it was turned, and takes 59 s now.

**Rounding.** Most of the width the land check gave for rounding at map coordinates was its own reading. An area summed from coordinates in the millions is out by up to half a thousandth of a square metre, so a hair two millionths of a metre wide read as two thousandths. Areas in the check are now read from the corner of each piece.

### 26.16 One reading of a plan
Until 2026-12-30 three parts of Plot judged land by themselves. The land account called a lot 75 m deep land in use, a redesign called half of it idle, and the note on the lot appeared only if it had been joined to another. `src/app/planEvaluation.ts` is now the one reading, made from the finished plan as it is stored, whatever made it: a first layout, an alternative, a redesign, a chosen layout, lots cut by hand, or a file. The statistics, versions, suggestions, redesigns, lot card, sheet notes and lot table take their figures from it.

| Kept apart | What it is | What it asks for |
|---|---|---|
| Short of a rule | A lot that misses a rule in force | A change, or relief |
| No building fits | A lot no house plan fits, or a development block with no arrangement of buildings drawn | A change |
| A choice | A lot deeper than wanted that the person cut, accepted, took up in a layout, or asked for by setting no depth limit | Nothing |
| Idle land | The part of a lot past the depth wanted, that nobody chose. The lot itself is sound | A look: could a street, a lane or another use reach it |
| Undecided land | Land with no lots and no use, land held for later, and open land in a development block with nothing planned on it | A decision |

- **There is no total score.** The five are shown side by side.
- **How deep a lot runs is read from its outline**, from its front line to its farthest corner (`src/generators/lots/depth.ts`). The depth in the lot table is read near the front, so a lot that turns behind its neighbours read as shallow as they are.
- A deep lot is not called invalid. Its card gives the land past the depth wanted, and whether that land has the area of another lot of its type.
- **Land cannot be hidden.** The same piece counts as land with no use whether it is left over, put in the back of a lot, held for later, or in a development block with no building drawn. Moving it from one to another gains nothing. A layout the person chose is the one exception, and its deep land stays on show as a choice. When two layouts of a block are compared, deep land counts on both sides, chosen or not.
- **Undecided land farther from a street than the depth of a lot** is given by itself: no lot can settle it, only a street or a use.
- **The whole block decides a redesign** (26.5). Until 2026-12-30 one was refused unless it used up a quarter of the piece that was clicked, whatever it did for the rest of the block. Now it is the land with no use over the whole block that must fall.
- **Four facts about access are kept apart:** public rear lanes; lanes and drives inside a development block, which are private; homes with a garage on each; and public walkways. A walkway does not stand for a lane, or a private lane for a public one. Where the principles ask for garages on lanes, homes on either kind count, and the number on private lanes is given.
- **No home faces a road outside without a lane behind it** (`laneOnly`, `src/app/subdivide.ts`). The lots are looked at once they are cut. Each block with such a home is settled by itself: those homes are given back as undecided land, or the block is cut again with the road closed to them, whichever leaves less undecided. The reason is given on the land. Every other block stays as first cut. Lanes are not yet lengthened or moved to reach such a home.
- Limits: the depth wanted is one figure for the plan, not one for each type of home. The streets are still chosen before any lot is cut, from land out of reach and length of street, so the lots cannot yet hand land back to them. That belongs to E3.

### 26.17 Nearly the same land, nearly the same plan
Three things are kept apart. **Repeatable:** the same project gives the same plan. **Invariant:** the same land written down another way gives the same plan (26.15). **Steady:** land that differs by less than anyone can measure gives nearly the same plan. The first two held on every site tried. The third did not.

**How it is measured.** `npm run steady` holds the streets of a plan where they are, moves one corner of the site by 0.005 mm, 0.1 mm, 1 mm or 1 cm, and cuts the lots again. It sets whole outlines against whole outlines: lots in the same place with the same home, lots beside the same neighbours, blocks unchanged, rules missed, homes that fit, the mix, idle and undecided land. It also gives the lot land in blocks **the moved corner is not on** that changed all the same.

**Where the plans first parted.** Three decisions, each followed to where it was made:

| Decision | What a hair did | What was done |
|---|---|---|
| The corner of a street where it enters the site | The corner cut-off was left out where it met the corner of the site by a hair. Up to 7 m2 of street came and went, and the block beside it changed | The hair is read as the join it is (`cornerPieces`) |
| Where a block's front turns from one street to the next | It was split at the nearest drawn point of the rounded corner. Two points are often as near as each other. A hair decided which, a step of a metre or more, and both rows changed | Where two are as near, the first is taken (`LEVEL`), and a point along a straight side no longer ends a bend (`ALONG`) |
| Which home the next lot is | Each block was cut to bring the whole site's count nearer its mix, so it read every block cut before it. One lot changed in the first block changed all those after it | Each block is cut to a share of its own, as below |

`test/app/steady-ground.test.ts` holds the first two: 25 of its 64 cases fail on the code from before.

**All three are one choice of the project, and it is off unless asked for:** **Lay out each block on its own**, under Housing mix (`Doc.blockShares`). Off, Plot lays out exactly the plans it did. Any of the three changes where rows start, and so gives another plan of about the same worth, on almost every site. The reference plans have limits read off the plans as they were, so turning it on for everyone is a decision for the maintainer and not a repair to slip in. What it gives and what it costs, on the 22 reference plans together:

| | Off | On |
|---|---|---|
| Lots | 3,126 | 3,135 |
| Lots that meet every rule and hold a house | 3,105 | 3,105 |
| Lots short of a rule | 4 | 9 |
| Lots no house plan fits | 17 | 21 |
| Idle land in lots (m²) | 25,149 | 26,252 |
| Undecided land (m²) | 4,960 | 4,149 |
| Furthest from the mix, the mean of the plans (points) | 3.0 | 3.3 |
| Limits held that are not met | 47 | 57 |
| Time to lay out 11 invented sites, one after another (s) | 270 | 349 |

It is slower on eight of the 11 sites, on one from 6 s to 36 s, and quicker on three. The 57 are not the 47 and ten more: 24 are the same, 23 are now met and 33 others are not. Two faults were seen only with it on: a gap of 0.3 cm² between lots on one of the 22 plans, and one random site of eight in `test/app/validity-gate.test.ts` with 10.8 m² beside a corner of the site that no street reaches. On 24 other random sites neither way left any. With it off, nine invented sites give the plans they gave before, point for point.

**A programme for each block** (`src/app/blockProgramme.ts`, `src/principles/mixShares.ts`). The housing mix is a decision about the site, and with the choice on it is made for the site, before any lot is cut. The frontage is shared out among the blocks by kind of home. A block is then cut to its own share and reads no other block. Last, the lots of the whole site are counted. Where the mix is further off than the tolerance, a share is moved from the kind there is most of to the one there is least of, one block at a time and a fixed number of times, and kept only if the mix comes nearer and the block is no worse.

**The shares are part of the project** (`Doc.programme`) while the choice is on, and this is what they mean:

| When | What happens |
|---|---|
| The first layout is finished | The project takes the share each block was cut to |
| Looking at another layout of a block | Nothing in the project changes |
| That layout is used | The block has the new layout. Every other block keeps its share, so it keeps its lots |
| The project is closed, opened and laid out afresh | The same plan, lot for lot |
| Something in one block is edited | That block is cut again to its own share. The others are not touched, and the site can drift from its mix |
| The mix asked for is changed, or the streets are proposed again | Everything is shared out again: the question is a new one |
| The site has drifted past the tolerance | Plot says by how much, and offers to share the homes out again. The plan that gives is laid out in full and shown, with the lots that would change, before it is used (26.18) |
| The choice is turned on for a plan that has lots | The shares are read off its lots, and it is laid out again by them |
| The choice is turned off | The shares are dropped, and the blocks are laid out together as before |

Without it, a townhouse block used in place of undecided land comes back with 34 lots elsewhere where 31 had been accepted, and 12 of the 31 the same. With it, three such layouts are used, saved, opened and laid out afresh in `test/app/block-programme.test.ts`, and every other lot is the same.

**How far the plans move,** over 14 invented sites and eight moves on each: two corners, by 0.005 mm, 0.1 mm, 1 mm and 1 cm, with the streets held. The ranges take in the plan as drawn. *Fewest the same* is the least number of lots left in the same place with the same home. *Passed on* counts the moves, of eight, that changed a block the corner is not on.

| Site | Lots, off | Fewest the same | Idle (m²) | Undecided (m²) | Passed on | Lots, on | Fewest the same | Idle (m²) | Undecided (m²) | Passed on |
|---|---|---|---|---|---|---|---|---|---|---|
| Six sides | 182 to 184 | 83 | 107 | 0 | 5 | 182 | 111 | 107 | 0 | 0 |
| L shape | 147 to 155 | 60 | 2,210 to 2,498 | 593 to 1,690 | 4 | 150 to 156 | 67 | 1,908 to 3,212 | 0 to 2,171 | 2 |
| Trapezoid | 143 to 155 | 66 | 1,313 to 1,314 | 0 to 4,159 | 2 | 156 to 158 | 112 | 1,040 to 1,314 | 0 to 1,172 | 0 |
| Crossed by kept streets | 56 to 62 | 3 | 8,047 to 11,482 | 12,713 to 19,351 | 8 | 46 to 53 | 11 | 11,280 to 17,700 | 4,835 to 16,355 | 8 |
| Four sides, bent | 142 | 109 | 2,359 to 2,364 | 0 | 1 | 139 to 141 | 138 | 1,141 to 2,359 | 0 to 2,705 | 0 |
| Large site | 583 to 590 | 192 | 279 | 0 | 1 | 573 to 574 | 410 | 1,076 to 1,077 | 0 | 0 |
| Six sides, grid | 156 to 159 | 22 | 97 | 0 | 1 | 158 to 160 | 72 | 24 | 0 | 0 |
| Rectangle | 127 to 135 | 7 | 3,910 to 4,079 | 0 to 936 | 4 | 135 to 136 | 117 | 3,874 to 4,043 | 0 to 856 | 0 |
| Slanted | 135 to 140 | 7 | 1,022 to 1,190 | 0 to 1,221 | 8 | 137 to 142 | 74 | 1,022 to 1,190 | 821 to 1,826 | 0 |
| Six sides, cluster | 72 to 74 | 8 | 296 to 363 | 35 to 495 | 0 | 72 to 79 | 28 | 339 to 357 | 147 to 494 | 0 |
| Five sides | 161 to 162 | 82 | 539 to 541 | 106 | 0 | 166 to 167 | 87 | 540 to 541 | 174 | 0 |
| Rear lanes | 111 to 116 | 15 | 549 to 1,099 | 0 | 3 | 119 | 64 | 675 | 0 | 1 |
| Park and building blocks | 106 to 108 | 31 | 201 | 0 | 0 | 102 to 106 | 28 | 264 | 0 | 0 |
| Nearly square | 175 to 177 | 43 | 1,025 to 1,027 | 0 | 4 | 174 to 177 | 114 | 1,026 to 1,027 | 0 | 0 |

- **With each block on its own, 11 of 112 moves change a block the corner is not on, where 41 did.** The plan is the same lot for lot in 50, where it was in 44.
- **With the shares held, as a saved project holds them, none pass from block to block.** Measured on the three sites that still passed something on. On two of them nothing does. On the third the other blocks lie along the edge that moved, so their own land changed.
- **Inside the block it touches, a hair can still change most of the lots.** That is still open (C42). The figures above are how far it goes.
- **The site crossed by kept streets does worse with the choice on:** fewer lots, more undecided land, and further from its mix. It is why this is a choice.

**What this is used for.** A figure that moves by itself is not evidence for one layout over another. When Plot compares street layouts it measures this movement on that very site and says where a gain is no larger (26.18). A gain within it is still shown, because it may be real. The movement is a fault to be brought down, not a margin to be allowed.

**What was tried and left out.** Trying shares close to a block's own, by a quick cut, wherever the first left land over. On eight sites it settled no undecided land, on one it took twice as long and left 1,322 m² more, and on another 348 m² more. Doing the same once the lots were finished, only in blocks that still had land over, settled none on the three sites with most of it. Putting a new point at the middle of each rounded corner, so that rows part there, made the ground as steady, but left hairs a thousandth of a square metre or less between lots and one block with no street front.

### 26.18 Other arrangements of the whole site
A piece of land with no lots is often a sign that its block is the wrong size, and the streets decide the size of a block. A redesign of one block (26.5) works inside the streets there. **Compare street layouts** works on the streets, from the blocks and lots they give (`src/app/planOptions.ts`).

1. **Set out.** The streets are drawn six ways: for the usual depth of lot, for rows 8% and 15% shallower and 8% deeper, and from the other end and the other side of the site. What the person fixed stays in all of them.
2. **Read.** Each is cut quickly into lots, without the slow search for lots on land left over. The plan now is read the same way.
3. **Lay out in full.** At most three go on, and only those that leave clearly less land without a use: 200 m² less, and a tenth of the undecided and idle land. Land held for a later phase, and development blocks not planned yet, are no part of that tenth, as streets cannot settle them. They are laid out by the same engines as any plan.
4. **Look.** Each is drawn on the site beside the figures of the plan now, with the five readings of 26.16 on lines of their own, then lots, homes, streets, lanes, driveways on main streets, walkways and mix. How it stands to the requirements and preferences of the project is read as for one block (26.8).
5. **Use.** The plan used is the plan shown, lot for lot. It says first how many lots stay as they are and which decisions it would undo. One undo brings the other plan back.

- **Nothing is ranked by number of lots.** Those that undo a decision or miss a requirement come last, then those with more lots short of a rule or without a house, then the least land without a use.
- **Nothing is filled to look better.** Land without a use counts the same in a lot, a reserve or a block with nothing on it (26.16), so a layout gains nothing by moving it.
- **The first layout is unchanged.** The comparison is asked for. It takes several full layouts, and it replaces a plan, which is the person's decision.
- **Share the homes out again** is the same step with the streets held, where each block is laid out on its own (26.17).

**On nine invented sites,** the best that was offered, laid out in full. Land without a use is idle land in lots and undecided land together.

| Site | Lots | Without a use (m²) | Lots short of a rule or without a house | From the mix (points) |
|---|---|---|---|---|
| The one with 5,109 m² undecided | 106 to 130 | 8,461 to 981 | 0 to 0 | 4.2 to 6.2 |
| Trapezoid | 152 to 149 | 1,314 to 593 | 0 to 0 | 4.1 to 2.1 |
| L shape | 155 to 180 | 3,081 to 2,561 | 2 to 0 | 1.0 to 3.3 |
| Four sides, bent | 142 to 130 | 2,363 to 1,498 | 0 to 0 | 5.1 to 2.3 |
| Nearly square | 177 to 188 | 1,027 to 767 | 3 to 0 | 2.9 to 2.6 |
| Rectangle, slanted, five sides, six sides | none offered | | | |

Two of the five have fewer lots than the plan now, as nothing is chosen by lots. The quick reading is a guide and no more: of 18 laid out in full, 11 were turned down there, 8 because the full plan left too much land and 3 because their lots could not all be made whole.

- Limits: six ways, not every way. The whole site is set out to one depth in each, so one block that needs another depth is settled on its own (26.5, 26.10). Rear lanes are drawn as the project asks and are not switched on or off to compare. A block that adapts keeps its outline here and is fitted with its own street block afterwards (26.11).

### 26.19 Every piece of land in use
A plan is to start sound: every lot on a street, no land that belongs to nothing, fixed land as it was, and no rule broken. A lot larger than wanted is legal and is preferred to any of those. This step works on a plan after its lots are cut (`src/app/allocate.ts`). **It is not switched on in the app.** Nothing in the first layout calls it.

**In order:**
1. **A way to the street.** A park, school, pond or parcel that stands back from its street gets a way of its own: a piece of the same block, on the side nearest a street. It is as wide as the block may grow, no wider than the side, and at least 6 m. Both ends of the side are tried, and the one that leaves less land over is kept. The block's own outline does not change.
2. **Lots.** What is left goes to the lots beside it, by whole rows, corners and halves. Every lot is measured again by the rules.
3. **A park beside it.** What no lot can hold goes with the park, up to what the park may grow. Where there is more, the park takes its part from one end or the middle, and the lots take the rest.
4. **The rear lane.** Where that is not enough, and first beside a pond, school or parcel, the rear lane along the land is moved toward the block so the lots across the lane take the land as plain depth. It is tried up to the block, 1 m and 2 m short of it, and only as far as leaves what the block may take. What then lies between block and lane is settled before a lot is drawn.
5. **Rows and rear lanes that reach all of the land (2026-12-31).** The block is laid out again with `allLand` set, and taken through 1 to 4 the same way. A rear lane stands where both rows are the same percentage off the depth they aim for (`shareDepth`, `src/principles/lotSize.ts`), rows run as deep as it takes to use the land behind them, and land behind a lane is charged for when the lane is chosen. It is tried where land is left, or where rear lanes may be placed and a lot is more than half over the size it wants. `allLand` is saved with the project. A greatest depth the person fixed still holds, at any figure (below).
6. **Lots far from the size they want**, beside lots that could take some of their land, are opened one at a time and shared out again. What sharing could gain is worked out first, and a lot is opened only where that is more than half the size it wants. Four in a row with nothing gained ends it.
7. **Rows cut again (2027-01-01, 27.A4a and A4b).** Each run of up to six neighbours on one straight street line is read as the depth behind every half metre of it, and the best way to cut it is found exactly, over every way there is (`bestRowCut`, `src/principles/rowCut.ts`). A part has to be as wide as its kind wants, deep enough for the shortest house plan of its kind with its setbacks, and no deeper than 6 times its width (`design.lot.depthToWidth`; a corner lot is not held to it). So a wide lot is divided, a lot too narrow for its depth is widened, and uneven lots are evened out. The most promising cuts are then measured by the rules and with the real house plans, up to eight in a round and 120 a pass.
   - **A lot no house fits** is cut again with the lots beside it, as any kind of home the plan is made of. Where its neighbour runs on behind another lot, that tail goes to the lot it lies behind and the neighbour takes the lot no house fits.
   - **A lot that wraps round a block** and has a front on two streets is divided at the inward corner.
   - **Land behind a row that belongs to one lot of it** goes to the lots it lies behind. A lot in two parts joined only by a line with no width is divided there.
   - Lots the person drew, and accepted lots, are left alone. No flag lot is made.
   - Steps 6 and 7 are gone through twice.

**Two plans are finished, and the better is given back (2027-01-01).** One starts from the first layout and one from step 5. Each is taken to its end. A better start can come to a worse end, so they are compared there.

`largeLots` names each lot more than half over the size it wants and says why it was not divided: its street front is too short for two, two would be too deep for their width, or no division was found that holds a house in each part, meets the rules and comes nearer the size wanted.

**One comparison** makes every choice here: fewest lots past a depth the person fixed, then fewest failures (a lot that breaks a rule, has no street or holds no house, and a piece of land left over, each counting one), then least land left, then least land past 6 times a lot's width, then least land added to a pond or a school, then the lots that differ between the two plans nearer the size they want. The depth limit is left out while land is still being placed, because those steps move one line at a time; the rows are cut to it afterwards. That last is the squared difference from the wanted size over the wanted size, added over those lots, with the worst lot as tie-break (27.A4). Land behind a neighbour's lot, not behind the lot's own front, counts against it square metre for square metre. A lot both plans share says nothing, so lots elsewhere on a site do not change the verdict.

A plan is taken only if it comes out the same when laid out from its saved form.

**How much a block may grow** is 10% of its area as drawn: a design setting for the person, not a standard. The plan states for each block the land it took, in square metres and as a share. That is counted from the block as drawn, so land the first layout gave it counts too. **One tolerance (2027-01-01, 27.B2a).** The layout this step starts from holds every block to the same 10% (`oneTolerance`, saved with the project). An ordinary layout in the app, where nothing shares the land out afterwards, still has its own limits: 15% for a built block, 25% for a piece wide enough to build on, 60% for open land and for a whole piece that is not worth a row of lots. Without them, and without this step, that land would belong to nothing. They go when the step is switched on in the app.

**A park is held to the parkland the plan needs (2027-01-01, 27.B1).** Before land joins a park, the parkland on the plan is compared with what it has to have. Past that by more than the 10%, the park takes none and the land goes to the lots. Where no figure is asked for, the park as drawn is its own requirement. A park's way to its street is access: it is marked as that (`way`), stays within 10% of the block, and is reported apart from what the park grew by. The park in the first layout is measured against the homes laid out so far, so the need is never read too high.

**A greatest depth the person fixed is exact (2027-01-01, 27.A2).** "No lot deeper than this" is now said by the person and saved (`depthFixed`), so 45 m can be fixed like any other figure. It holds in an ordinary layout as well as here: no row runs past it, with no grace, and no rear lane is laid for deeper lots. In a project saved before this, a figure other than 45 is read as fixed. Depth is measured from any street, so a lot wider at the back than its front is not deeper for it, and a lot on two streets is measured from the nearer. Where the land cannot be used within it, no plan is given back and the land is named. A lot the person drew is left alone. Until 2027-01-02 the steps that give left-over land to a lot did not look at it, so on some blocks a lot with land joined behind it ran past the depth (on 10 of 32 plain blocks tried). One check (`pastStreets`, `src/generators/lots/depth.ts`) is now read wherever a lot is made or given land, and by the finished plan. Such land is left, and said.

**A house beside a lane (2027-01-01).** The home at the end of an attached row, with a rear lane along its side and not behind it, takes its driveway from the street as the rest of its row does, where no lane home fits.

`parklandOf` gives the parkland in the plan beside what it has to have, and who says so: the brief, or else the municipal rule the project uses, or else the Planning Act rate. The Act's rate is the most a municipality may ask for, not a requirement in itself. A new project starts with Toronto's rule selected, wherever it is, so the source is named beside the figure for the person to check.

**No plan is given back** where land is left, a lot has no street, a lot breaks a rule, a lot holds no house, or a block has no way to a street. The reason and the places are given instead. The land is checked against the site as a whole as well as against the plan's own list, so a block with no use set is not taken for finished.

**Lanes and rows line by line.** The land of a street block may be told its lanes and the pieces its lots are cut in (`areaMixes[].arrange`). It is saved with the project and known by the pieces it was given, so a park or parcel that changes beside it does not lose it.

**What it does on the test sites** (all invented, 27 of them). Every site ends with no land left over, no lot without a street, no lot that breaks a rule and no block cut off. These change:

| Site | Land left over (m²) | Lots, first layout to end | Lots, last build to this | Largest lot (m²), last build to this | Distance from the sizes wanted, last build to this | Land joined to blocks |
|---|---|---|---|---|---|---|
| A park and a parcel on a bent block with lanes | 3,482 to 0 | 30 to 33 | 29 to 33 | 1,850 to 1,276 | 29,920 to 16,237 | townhouse 263 m² (10.0%) |
| A park, a parcel and a pond on a block with a lane | 3,883 to 0 | 23 to 29 | 29 to 29 | 1,530 to 1,530 | 15,584 to 15,705 | pond 34 m² (3.3%) |
| Two fixed streets with a park and a school set back from them | 17,630 to 0 | 32 to 38 | 43 to 38 | 7,041 to 4,124 | 152,051 to 133,358 | park 300 m² (10.0%), school 540 m² (10.0%) |
| A park in the middle of a block | 148 to 0 | 24 to 19 | 26 to 19 | 938 to 1,767 | 6,936 to 15,618 | park 250 m² (10.0%) |
| A park 1.5 m short of its street | 712 to 0 | 46 to 49 | 48 to 49 | 907 to 907 | 5,024 to 4,494 | park 90 m² (3.8%) |
| A parcel on one side of a block | 1,037 to 0 | 27 to 28 | 28 to 28 | 1,000 to 1,000 | 4,520 to 4,520 | none |
| A park and a parcel, one street at a slope, a lane | 2,996 to 0 | 26 to 28 | 27 to 28 | 1,751 to 1,416 | 11,624 to 9,318 | none |
| The same at other sizes | 2,501 to 0 | 32 to 33 | 33 to 33 | 1,438 to 1,438 | 8,061 to 8,061 | none |
| The same, 86 to 90 m deep | 0 to 0 | 24 to 24 | 24 to 24 | 723 to 723 | 1,131 to 1,131 | townhouse 1,221 m² (44.6%) |
| The same, 118 to 128 m deep | 2,358 to 0 | 35 to 34 | 34 to 34 | 1,456 to 1,456 | 12,524 to 13,768 | none |
| A triangle with a park and a parcel | 1,479 to 0 | 24 to 27 | 22 to 27 | 1,315 to 975 | 16,327 to 8,079 | none |
| 139 by 336 m with a park and mixed use, lanes | 5,653 to 0 | 52 to 47 | 51 to 47 | 1,387 to 1,578 | 42,640 to 37,955 | none |
| 128 m deep, nothing on it | 301 to 0 | 38 to 39 | 38 to 39 | 1,261 to 1,018 | 17,498 to 12,123 | none |
| An L-shaped block | 133 to 0 | 36 to 39 | 36 to 39 | 892 to 706 | 9,354 to 7,488 | none |
| A site with a slanted side, streets by Plot | 0 to 0 | 139 to 144 | 140 to 144 | 1,140 to 1,140 | 15,918 to 14,824 | none |
| An L-shaped site, streets by Plot | 594 to 0 | 155 to 153 | 153 to 153 | 2,746 to 2,746 | 64,122 to 61,686 | none |
| A six-sided site with open space, streets by Plot | 37 to 0 | 74 to 78 | 75 to 78 | 1,409 to 1,409 | 18,408 to 17,105 | none |
| A block with sharp corners | 0 to 0 | 30 to 31 | 30 to 31 | 1,052 to 990 | 8,185 to 6,988 | none |
| A block that narrows | 0 to 0 | 40 to 41 | 40 to 41 | 991 to 677 | 3,104 to 1,810 | none |
| Two rows of blocks, the street between them at a slope | 0 to 0 | 67 to 68 | 67 to 68 | 764 to 764 | 1,350 to 1,094 | none |

"Last build" is commit baca87b. The townhouse parcel that gains 1,221 m² does so in the first layout and not by this step.

**What it does not do well yet:**
- Lots can still be very large where the streets are fixed. 520 lots over the 27 sites are more than half over the size they want, for 564 before. For 457 of them the street front is too short for two lots: the land is behind them, and only another lane, court or street would use it better.
- The distance from the sizes wanted went up on three sites, because their plans now meet something they did not: lots that held no house were repaired on one (a park in the middle of a block), and lots too deep for their width on two.
- The depth limit ranks ahead of the sizes wanted. On one trial, 30 m² of land past the limit outweighed a far better set of sizes. No site ends that way today.
- Four lots are still more than 6 times as deep as wide, one of them 110 m on 12 m. No cut was found that mends them. They are named, and they do not stop a plan.
- On the two blocks with a lane along their length beside a park and a parcel, the rear lane has not moved. Choosing the second lane by its whole value rather than by the land it leaves moves it 12 m further from the near street. On one of them that gave a largest lot of 2,261 m² against 1,416, so it is not used. A first lane that leaves nothing was also tried against a second by value: none of the four plans tried changed.
- Moving a block's edge by 1 cm can still change how a row is cut, though not where the lane stands.
- The streets are not re-spaced before land is joined to a pond or a school.
- It takes from under a second to about 22 minutes a site, and 2.1 times as long as the last build over all 27 (four sites at a time on a four-core machine). Two plans are finished in place of one.
- A piece under 0.5 m² can stay between two outlines that were rounded apart. The largest seen is 0.1 m².

### 26.20 The shape of a lot and the use of a lane
Two measures of a finished plan, built 2027-01-01. **The shape of a lot counts as much as its size** where the land is shared out (2027-01-02, below). The use of a lane is reported and chooses nothing: how much it counts is open (27.G).

- **How plain a lot is:** its area over the area of the smallest rectangle round it, at any angle. A plain rectangle is 100%, a triangle 50%. The land of that rectangle the lot does not fill is given in square metres.
- **What a lane is used for:** the length of its two sides beside lots with their garage on it, beside lots that could do without it, beside development blocks, and beside nothing. Its ends on a street are left out.

They are in the one reading of a plan (26.16, `form`) and on the Results panel. `src/generators/lots/lotForm.ts`. A low figure is a question and not a fault: a lot on a turning circle is a pie for a good reason, and a test site with four of them has 34 lots of its 78 under three quarters.

**How shape counts** (2027-01-02, `allocateAll`).
- A square metre a lot is short of a plain rectangle by costs as much as a square metre of it over or under the size wanted. The land of a lot past six times its width counts with it. A pie lot on a turning circle or the outside of a bend is left out.
- The allocation step takes two beginnings to their ends and keeps the better. One is the plan as laid out, shared out by size and then carried on with shape counted. The other is laid out with shape counted from the first cut and street corners drawn even (`Doc.shapeFirst`, saved only where that one wins).
- The second is tried only where the plan has something to put right: land left, a lot that fails, a lot far over the size its kind wants, or a pointed lot.
- Where a semi or a townhouse lot is far over the size it wants, a single is tried in its place.
- An ordinary layout is the same as before, lot for lot.

On the 27 test sites 26 finished plans are better, one that was already sound is unchanged, and none is worse. Six of them use the second beginning. Tests: `shape-counts`, `corners-drawn-even`.

**What is left.** Pairs of pointed lots remain at a street corner on three of the sites. The largest lot grew on three, and the land in overlong lots grew on four. Most blocks that are the same both ways are still cut two ways, since the first beginning keeps the uneven corner. The step takes about 1.7 times as long.

**The faults behind uneven plans.** Each was recorded by a test that failed, turned round when the fault was corrected.

| Fault | Test | State |
|---|---|---|
| A street corner is rounded from one end, with a short step left at the other, so its middle is to one side. A block the same both ways is cut two ways, and 1 mm can move a side line 0.3 m | `even-corners`, `corner-target` | Corrected in the second beginning only. An ordinary layout keeps the uneven corner, see below |
| The short chords of a corner past its middle read as a second street front, so a corner lot's target counts its front yard as its side yard | `corner-target` | Corrected with it, in the second beginning only |
| The score reads the area of a lot and not its shape | `lane-faults` | Corrected 2027-01-02 |
| Kinds of home are shared out before the shape of the lots is known, and the search for a division stops early | `lane-faults` | Open |
| A row exactly as deep as the least a lane lot needs is read 1 mm short | `lane-faults` | Open |
| A lot far over the size its kind wants is not offered as another kind unless it breaks a rule. The score already counts an oversized semi as worse than a single of the same size | `shape-counts` | In part 2027-01-02: a single is tried in the allocation step. Homes along a whole row are not chosen again |

**Why even corners are not used by themselves.** With a corner drawn evenly and its lot measured rightly, a block the same both ways is cut the same both ways and 10 mm moves no side line more than 11 mm. But the line from the middle of an even corner is then an exact diagonal, and the cutter takes it: two triangles at a street corner in place of a plain corner lot. The uneven corner kept most of these out by accident. Over the 27 test sites the lots filling less than three quarters of their rectangle went from 164 to 184. One site was left with 127 m² that belongs to nothing and a lot no house fits, and another with a lot no house fits. No site has either today.

**Why shape counts from the first cut as well.** Counted in the allocation step alone, tried at one and at four times the weight of size on four sites, it removed the wedges on one and some of them on another, and left the other two as they were. The corner is divided in the first layout, before that score is read. So shape counts where a block is first divided as well, and even corners go in with that.

**A lot keeps its rear yard** (2027-01-02). Plot writes down what each line of a lot is when the allocation step cuts it. Those notes stayed on when the lot was cut again, and could turn its only rear lot line into a side line, so a lot with its back to a neighbour passed with a side yard there. A note that Plot wrote no longer takes the last rear lot line of a lot. What the person sets by hand still does. Test: `rear-yard`.

**Lanes are worked out once** (2027-01-02). The trials of one allocation keep the lanes and walkways already worked out, by everything they were given. It changes no plan. Test: `lanes-once`.

## 27. Decisions of 31 December 2026: all land used, and a search that can say how good a plan is

These are the maintainer's decisions. Where an earlier passage says otherwise, this section governs, and the passage says so. Everything not named here stands. The table at the end says what is built.

### 27.A Land and lots
- **A1. All land is allocated.** Plot never returns a plan with land that belongs to nothing, as a finished plan or as a draft. Every lot fronts a public street. Homes inside a condominium parcel may front its private lanes and walkways; the parcel itself fronts a public street. A lot never takes land across a public lane. These are hard rules: a plan that breaks one is not scored.
- **A2. Lot depth is a preference.** Each housing type has a least depth and a preferred depth. The least depth is a hard limit: the point below which the house and its setbacks cannot be kept. It is worked out from the house and the setbacks in force, not from a share of the preferred depth. Below it a lot is not viable under any circumstance. Between the least and the preferred depth, a lot shorter than preferred counts the same as a lot deeper than preferred by the same percentage. The 0.8 share and the 33 m lane depth now in use are Plot defaults and are shown as such. There is no greatest depth unless the planner fixes one. Ontario lot provisions set minimums; a deeper lot breaks no rule. A lot past its preferred depth scores worse, so Plot looks for a better arrangement. If none is found, the land goes to the lots and is shared out. The 45 m default and the half-depth grace (`design.lot.depthGrace`) no longer cause land to be refused.
- **A3. Sharing extra depth.** Every lot in the group grows by the same percentage of its preferred depth. Between two opposing rows this fixes the rear line, or the rear lane, at one position. Many lots a little deeper is preferred to a few much deeper. Yards come from the zoning setbacks, which are hard requirements. Beyond them the only aim is the preferred lot depth: the planner is not asked for a yard or garden size. A plain deeper rear yard is preferred to an L-shape or a side strip.
- **A4. Judging a change.** A change is judged on the lots it touches, by the squared percentage difference from each type's preferred size, weighted by that size, with the worst lot as tie-break. It is then checked against the whole plan for anything made worse. The whole-plan median and a whole-plan percentage are not used as triggers.
- **A4a. Splitting.** A lot is divided where the parts come out closer to the preferred size, in percent, than the whole lot, and every part fronts a public street, meets the loaded rules and holds its house with its setbacks. Lots are chosen for splitting by width against the type's preferred frontage, counted on one straight street line at a time, not by area against the plan's median. Split first; share what cannot be split; give the reason for each lot that stays large. Fixed or accepted lots are not split without the planner's agreement. Plot does not propose a flag lot by itself.
- **A4b. A lot that cannot hold its house is a failure.** It is counted with the hard rules, not beside them.
- **A5. Lot size is the planner's variable.** Every dimensional setting carries its source: regulation, functional need, planner's instruction, design preference, or Plot default. Changing a preferred depth can change street spacing where streets are free.

### 27.B Land beside fixed blocks
- **B1. Park.** Before any land joins a park, the parkland on the plan is compared with the parkland required. Where the plan already has more than is required, the park does not grow: the land is shared across the adjoining lots by moving the lane or the rear line. Where the plan is at or under the requirement, land cut off beside the park joins it, within a tolerance the planner sets; beyond it the land goes to the lots. A way from a park to its street is access, not growth, and is reported. Every change to a park is reported in square metres and percent. The tolerance is 10% by default, and the same figure decides "over": a park grows only while the plan's parkland is within 10% of the requirement.
- **B1a. The parkland requirement.** A parkland rule is always in force on a project. It is never blank. The planner chooses which: the brief, the municipal rule, or the Planning Act rate. Plot does not select one municipality's rule for every project without saying so. Cash in lieu may reduce or remove the land requirement on smaller sites: Plot suggests it and the planner decides. The step that considers whether a site is better treated as a site plan or a subdivision makes the suggestion, with its reason, where a subdivision is small and constrained, under about 6 to 8 acres (2.4 to 3.2 ha). That size is a Plot setting, not a standard. Where cash in lieu takes the land requirement to nothing, a park the planner has drawn is its own requirement. The range is meant to capture urban land, where the municipality provides for the alternative rate or cash in lieu. Read for the build: under 6 acres (2.4 ha) Plot always raises the suggestion; between 6 and 8 acres (2.4 to 3.2 ha) it raises it where the loaded municipal rule provides for the alternative rate or cash in lieu.
- **B2. Pond and school.** Enlarging either has no benefit. In order: move the lane; re-space streets that are free or directed; blend the land into adjoining lots; join the pond or school only where nothing else gives a legal, regular result.
- **B2a. One tolerance everywhere.** The first layout keeps to the same tolerance as the allocation step. The older allowances that let a block take 15% and an open block 60% of leftover land are withdrawn.
- **B3. Civic requirements are hard.** Park, school and pond requirements are met first and are not traded against yield.

### 27.C Streets
- **C1. Three states (adds to 6.10).** Free: Plot may place it. Directed: the planner has said where it goes and what it does; it keeps its connections and role and its line may flex. Fixed: it stays exactly where it is.
- **C2. Order of response.** Block too deep and streets free or directed: move the streets first. Streets fixed: deepen the lots, spread over many; then add a lane or court where that is elegant and much land is unaccounted for.

### 27.D Optimisation
- **D1. The standard.** For the planner's stated aim Plot returns the best plan it can prove, states how far that plan is from the best possible, and returns a different best plan when a variable changes.
- **D2. Method.** Either/or choices (rows, lanes, streets, where a block goes) are listed and searched. Sliding choices (positions) are solved exactly. A floor is computed for each block before searching, and every plan reports its distance from the floor. A search limit is never reported as proof that no better plan exists; a plan with lots past preferred depth lists what was tried. A benchmark for one family of arrangements does not certify a plan that may use others.
- **D3. One loop.** Requirements, streets, blocks, lots, refinement, and back to streets, each returning its cost to the level above.
- **D4. Grading and water in the loop.** Earth moved is a cost in street choice. A street pattern that traps water with no way out fails. Limits come only from loaded rule sets; where none is loaded the check reads "not checked".

### 27.E Scoring
- **E1.** Inside the engine there is one weighted score, applied only after the hard rules, because an optimiser must minimise one number. On screen the measures stay separate, and a missing value reads "not known", never zero. The unbeaten set is still shown.
- **E2. Default measures, in physical units.** Frontage efficiency (lot frontage divided by street length, with park, school and open space frontage not counted as a loss); saleable share of the land left after civic requirements; street and lane per home; land in lots past or short of preferred depth; and walking distance, as the share of homes within a walk of a park, school, shops and a transit stop. Yield is not the main determinant. Weights are Plot settings, shown as such, with presets.
- **E3. Money.** The pro forma stays out of scope for now (section 12 stands).

### 27.F Conservation subdivision (adds to 6.3, 8 and 9)
- **F1. Achieved or not.** The form is achieved when the open space share meets the target, the open land is in few connected pieces, every conservation block has public street frontage, and homes are grouped with a stated share of lots beside or facing the open land. Otherwise the plan is scored as conventional.
- **F2. Premium.** Where achieved, each qualifying lot counts as 1 plus a premium inside the score only. It is never shown as a count of lots. The planner enters the premium with its source. Plot supplies none.
- **F3. Break-even premium.** Plot reports the premium at which the conservation plan equals the conventional one: the lots given up, divided by the lots that qualify for the premium. It is a sensitivity, never a market estimate.
- **F4. Alert.** Plot runs both forms, the second in the background or on request, and alerts the planner when a large share of the site must stay open anyway, the conventional plan is inefficient, much of the street is over the grade limit, or the break-even premium is at or below the entered premium. The alert gives its reason and both sets of figures.

### 27.G Open
Only these are open. A question not listed here is answered in 27.I or in the section itself.
- Alert thresholds and score weights, among them how much the use of a lane counts (26.20).
- Whether the score should measure a lot against the preferred frontage and depth of its kind as well as the area.
- When the allocation step is switched on in the app.
- Plans that change when a site is turned or nudged. This is a fault to fix, not a question for the maintainer.

### 27.H What is built (31 December 2026)
| Part | State |
|---|---|
| A1 | On request only (26.19), not in the first layout and not switched on in the app |
| A2 | In part. Long lots are no longer handed back (26.4). The 45 m default and the grace no longer limit a row or a rear lane in the allocation step (26.19); in an ordinary layout they still do. A depth the person fixed is exact in both, 45 m included (2027-01-01). The cutter's least depth is the front and rear setbacks plus one building depth for every housing type (`design.gate.buildDepth`), not the type's own house. The block search uses 0.8 of the preferred depth. Shorter lots are not scored |
| A4a | Built in the allocation step (26.19), by street front against what each kind wants. The first layout splits a lot with twice the frontage and area it needs (7.3), and 26.19 shares large lots out again. Before the change of 31 December to 26.19, 38 of the 73 lots over twice the median on the test sites still have street front enough for two, and plain straight cuts would divide 15 of them |
| A3 | On request (26.19), for the rear lane and for rows that reach the land behind them. Every block today has one mix of homes, so two rows that want different depths meet only where a block's pieces are set out line by line. `shareDepth` covers that case and is tested by itself |
| A4 | Built, in the allocation step (26.19) |
| A4b | Built in the allocation step (26.19): such lots are repaired where a repair is found, and a plan that still has one is not given back. The first layout still marks them only |
| A5 | Not built. The settings carry no source of this kind |
| B1 | Built on request (26.19): the parkland on the plan is compared with what it has to have before a park grows, and a way to the street is reported as access (2027-01-01). The 10% is one figure in the code and is not yet a setting the planner can change. In an ordinary layout a park still grows without the comparison |
| B1a | Not built. A new project starts with Toronto's rule selected |
| B2a | Built for the layout the allocation step starts from (2027-01-01). An ordinary layout keeps its own limits until the step is switched on in the app. Placing a block may still give it up to 25% more than asked for (`BLOCK_SEARCH.flex`): that is its size as placed, not land it takes afterwards |
| B2 | In part, on request. The lane is moved first. Streets are not re-spaced. A pond or school can take up to 10%, before every arrangement of the lots has been tried |
| B3 | In part. Blocks asked for are placed first; nothing trades them against yield |
| C1, C2 | Free and fixed only. Moving streets first is offered on request (26.10, 26.18) |
| E1 | In part. In the allocation step the shape of a lot counts as much as its size (2027-01-02, 26.20). The use of a lane is reported only |
| D, the rest of E, F | Not built, but for what 26.8, 26.18 and the cluster style already do |

### 27.I Settled: do not ask again
The maintainer has answered these. Read this list before asking a question. If something seems to conflict with an answer here, say what conflicts and go by the answer.

| Question | Answer | Where |
|---|---|---|
| May a plan, or a draft, have land that belongs to nothing? | No, never | A1 |
| May a lot have no public street front? | No, never | A1 |
| May a lot be larger than wanted? | Yes. It is legal and discouraged, and better than an illegal lot or unused land | A1, A2 |
| Where do front, rear and side yard sizes come from? | The zoning setbacks, which are hard requirements. The planner is not asked for a yard or garden size | A3 |
| What is aimed for beyond the setbacks? | The preferred lot depth, and nothing else | A3 |
| How do two rows share depth over or under what they want? | In proportion: each the same percentage off its own preferred depth | A3 |
| Is there a greatest lot depth? | No, unless the planner fixes one | A2 |
| Does too shallow count as too deep does? | Yes, down to where the house and its setbacks no longer fit. Below that the lot is not viable | A2 |
| Share a large lot's land, or split the lot? | Split first, wherever the parts come out closer to the preferred size and each holds its house | A4a |
| Does Plot propose flag lots? | Not by itself | A4a |
| Is a lot no house fits a pass? | No. It is a failure, counted with the rule breaks | A4b |
| Does land cut off beside a park join the park? | Only while the plan is not over its parkland requirement, within 10%. Otherwise it goes to the lots | B1 |
| May a project have no parkland rule? | No. One is always in force, and the planner chooses which | B1a |
| May a pond or school take leftover land? | Only as the last resort | B2 |
| Does the first layout have a tolerance of its own? | No. One tolerance everywhere | B2a |
| A block is too deep: lots or streets first? | Streets first where they may move. Fixed streets stay exactly where they are | C1, C2 |
| Do the default measures include walking distance? | Yes | E2 |
| Is money in the score? | Not for now | E3 |
| Is the pro forma in scope? | No. Geometry first | E3 |
| Who suggests cash in lieu of parkland, and when? | Plot suggests it and the planner decides, for small subdivisions under about 6 to 8 acres. The range is the answer, and no further definition of "constrained" is needed | B1a |
| Are park, school and pond requirements traded against yield? | No. They are hard and met first | B3 |
| With streets fixed, what comes after deepening lots? | A lane or court, where it is elegant and a lot of land is unaccounted for | C2 |
| What is a directed street? | One whose place and role the planner has given. It keeps its connections and role, and its exact line may flex | C1 |
| What is the last resort where lots must still be large? | Spread the land over many lots, switch the kind of home, or make a few large regular lots on a street. Not more park | A3, B1 |
| May unit count, mix and park size move? | Yes, inside tolerances the planner sets. Beyond them Plot shows a proposal | A5 |
| Is lot size the planner's variable? | Yes. One preferred depth for each kind of home, and changing it can move street spacing where streets are free | A5 |
| Is Plot to be an optimiser? | Yes. The best plan it can prove for the planner's aim, the distance from the best possible where that can be proven, and "unknown" where it cannot | D1 |
| One score or separate measures? | One score inside, after the hard rules. Measures are shown separately | E1 |
| How is efficiency measured? | In physical terms, not dollars: road against yield, infrastructure against saleable land | E2 |
| Does a conservation subdivision earn a premium in the score? | Yes, where the form is properly achieved. The planner enters the figure | F |
| What is a rear lane for? | To serve lots. How much of a lane lots can use counts in the score, and so does how plain the lots are. How much lane use counts is open (27.G) | E1, 26.20 |
| May a lane bend or jog? | Yes, where it gives a better design and the vehicles that use it can get round. Its corners may be sharper than a street's | 26.20 |
| Are wedge lots at a street corner a good result? | No. They are legal and not ideal, and a score that prefers them is missing something | E1, 26.20 |
| Where a lot must be far larger than wanted, which kind of home should have it? | A single. A very large semi or townhouse lot is worse than a single of the same size | A3, A4, 26.20 |
| How much does the shape of a lot count against its size? | Equally, when a block is first divided and in the score. Pie lots on a turning circle are left out | E1, 26.20 |
| Are both corners of a street end drawn alike? | Yes, together with the count of shape. If any test site gets worse, the step stops and is reported | 26.20 |
| May a proven bound rule out a trial plan? | Not yet. Bounds order the trials and are logged. None is dropped until the method is checked against every step of the comparison and the homes a block may really have | D1 |
