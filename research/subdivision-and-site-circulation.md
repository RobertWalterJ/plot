# Subdivision layout, site organisation and circulation geometry

Research for Plot rulesets and checks. Written 2026-12-19. Not committed. Metric. Complements `urban-design-guidelines.md`, `engineering-standards.md`, `site-plan-standards.md` and `design-precedents.md`; it does not repeat their tables (DIPS widths, OBC 3.2.5.6, Townhouse Guidelines, curb radii, hydrants are already there).

## 0. Method and confidence

- **Read** means the text was downloaded and the value checked. Only toronto.ca was reachable. ontario.ca returned 403 to the fetch tool, and ottawa.ca, documents.ottawa.ca and publications.gc.ca did not resolve (they need to be allowed in the session network settings). Each was tried once.
- **Snippet** means a search summary of a document I could not open. **Memory** means my own recollection of the literature. Both carry [VERIFY].
- Nothing in sections 1 to 3 should become a hard-coded rule unless its row says Read.

| ID | Document | URL | Access | Status |
|---|---|---|---|---|
| R1 | Toronto Zoning By-law 569-2013, ch. 220 Loading Space Regulations | https://www.toronto.ca/zoning/bylaw_amendments/ZBL_NewProvision_Chapter220.htm | Free | Read |
| R2 | Same by-law, ch. 200 Parking Space Regulations | https://www.toronto.ca/zoning/bylaw_amendments/ZBL_NewProvision_Chapter200.htm | Free | Read |
| R3 | Same by-law, ch. 230 Bicycle Parking | https://www.toronto.ca/zoning/bylaw_amendments/ZBL_NewProvision_Chapter230.htm | Free | Read |
| R4 | Same by-law, ch. 150.80 Drive Through Facility | https://www.toronto.ca/zoning/bylaw_amendments/ZBL_NewProvision_Chapter150_80.htm | Free | Read (under s. 34(19) appeal; office consolidation) |
| R5 | Toronto SWMS, Requirements for Garbage, Recycling and Organics Collection Services for New Developments and Redevelopments, last revised May 2023 | https://www.toronto.ca/wp-content/uploads/2022/05/97c6-SWMS-Development-Requirements.pdf | Free | Read (pp. 20 to 32, 47 to 50). A later revision may exist [VERIFY] |
| R6 | Toronto Municipal Code ch. 743 Streets and Sidewalks, Oct 9, 2025 | https://www.toronto.ca/legdocs/municode/1184_743.pdf | Free | Read |
| R7 | Toronto Road Engineering Design Guidelines, 6.0 Curb Radii v1.1.1 | https://www.toronto.ca/wp-content/uploads/2018/05/90c8-Curb-Radii-Guideline-Version-1.1.1-May-2018.pdf | Free | Read, but the vehicle dimension tables (pp. 23 to 25) are images |
| R8 | Toronto, Landscape Design Guidelines for Stormwater Management Ponds, Sept 2015 | https://www.toronto.ca/wp-content/uploads/2017/11/913f-ecs-specs-landscape-Landscape_Design_Guidelines_SWM_Ponds_Sep2015.pdf | Free | Read |
| R9 | Toronto Fire Services, Application for Fire Route Designation (2025, 2026 versions) | https://www.toronto.ca/wp-content/uploads/2025/11/99bb-Application-for-Fire-Route-Designation-2025.pdf | Free | Read; it is a form with no dimensions |
| R10 | O. Reg. 191/11 Integrated Accessibility Standards, Part IV.1 | https://www.ontario.ca/laws/regulation/110191 | Free | Not read (403) |
| R11 | CMHC, Fused Grid research highlight (NH18-23/108-012E) | https://publications.gc.ca/collections/collection_2008/cmhc-schl/nh18-23/NH18-23-108-012E.pdf | Free | Not read (host not allowed) |
| R12 | Ottawa, Building Better and Smarter Suburbs (2015) and Urban Design Guidelines for Greenfield Neighbourhoods | https://documents.ottawa.ca/sites/default/files/documents/BBSS_final_en.pdf ; https://ottawa.ca/en/urban-design-guidelines-greenfield-neighbourhoods/design-guidelines | Free | Not read (host not allowed); snippet only |
| R13 | Southworth and Ben-Joseph, "Reconsidering the Cul-de-sac", Access 24, 2004 | https://www.accessmagazine.org/wp-content/uploads/sites/7/2016/07/Access-24-06-Reconsidering-the-Cul-de-sac.pdf | Free | Snippet only |
| R14 | Southworth and Ben-Joseph, Streets and the Shaping of Towns and Cities (Island Press, 1997 and 2003) | Bookstore | Paywalled | Not read |
| R15 | Ontario MTO, Ontario Transit-Supportive Guidelines (2012) | https://www.ontario.ca (search the title) | Free | Not read |
| R16 | TAC, Geometric Design Guide for Canadian Roads (2017; vehicle dimensions in the 1999 edition) | https://www.tac-atc.ca | Paywalled | Not read |

## 1. Subdivision design best practice

### 1.1 Network pattern, block size and connectivity

The evidence is contested and mostly American. Treat it as direction, not as a limit.

| Topic | Finding or value | Source | Status |
|---|---|---|---|
| Fused Grid | Continuous grid for through traffic at district scale, discontinuous (cul-de-sac and loop) streets inside each cell, with a connected pedestrian and park network. CMHC reports lower street length, less land in streets and more open space than conventional and neo-traditional layouts. Percentages not retrieved | R11 | Snippet. Numbers [VERIFY] |
| Cul-de-sac safety | Nine matched California neighbourhoods (grid, loop, cul-de-sac): cul-de-sac streets, especially end lots, performed best on traffic safety. The authors say the harm comes from poor connectivity and land use mix, not the bulb | R13, R14 | Snippet |
| Counter-evidence | Marshall and Garrick (2009 to 2011) found more intersections per area and a more connected network associated with fewer severe crashes per capita, while cul-de-sac density also lowered crash rates. Design tension: connect the network, end the local streets | Memory | [VERIFY] before citing |
| Ottawa greenfield blocks | Local streets laid out so development blocks are 150 to 250 m long | R12 (Greenfield Neighbourhoods guideline text) | Snippet [VERIFY] |
| Ottawa collector spacing on arterials | About 400 m, as close as 250 m where back-to-back left turn lanes are needed | R12 (corridor guidelines) | Snippet [VERIFY] |
| Ottawa collector side-street frequency | Highly urban collectors: side streets every 50 to 100 m | R12 | Snippet [VERIFY] |
| Link-node ratio | Links (street segments) divided by nodes (intersections and cul-de-sac ends). 1.4 is the usual threshold for a walkable network; grid about 2.0; branching suburban 1.0 to 1.2 | Ewing, Handy and others; Portland and Oregon street connectivity standards | Memory [VERIFY] |
| Intersection density | Common targets 60 to 100 or more intersections per km2 of net area; compare against LEED-ND thresholds | LEED ND; Frank and others | Memory [VERIFY] |
| Block perimeter | Walkable blocks are commonly held under 450 to 550 m perimeter; arterial-bound superblocks of 1,000 m or more are the failure case | LEED ND; Ewing | Memory [VERIFY] |
| Transit access | Ontario Transit-Supportive Guidelines frame a 400 m (5 minute) walk to a bus stop and 800 m to rapid transit; they ask for a street grid in transit corridors | R15 | Memory [VERIFY] |
| Toronto and GTA community guidelines (Markham, Vaughan, Brampton) | No block-length or connectivity figures retrieved | none | Gap |

### 1.2 Lots, orientation and frontage

| Topic | Rule of thumb | Source | Status |
|---|---|---|---|
| Solar access | Prefer streets running east to west so long lot axes face south, with the main facade within about 15 to 20 degrees of due south; keep south-side separation so winter sun reaches ground floors. Canada has no mandatory orientation rule | NRCan and CMHC passive solar notes | Memory [VERIFY] |
| Toronto lot frontage test | Chord at the setback line (800.50(445)) | already in `engineering-standards.md` s. 6 | Read |
| Window streets and single-loaded roads | Single-loaded street boulevard may be reduced to 1.0 m on the side without utilities or sidewalk (3.0 m where trees are planted) | DIPS s. 3.1, already in `engineering-standards.md` s. 1 | Read |
| Rear lanes | 6.0 m ROW and pavement, 0.5 m setback to structures; Toronto garbage trucks need 6 m for new lanes and 3.5 m clear for existing lanes, plus 0.5 m buffer each side at collection points (R5 p. 21) | DIPS; R5 | Read |
| Rear lane and townhouse driveways | Driveway plus walkway at most 3.0 m; driveways 6.0 m apart to keep on-street parking | Townhouse Guidelines 3.4(k), in `urban-design-guidelines.md` s. 6 | Read |
| Corner lots, priority lots, gateways | No numeric standard found. Practice: wrap the corner with a side-facing facade, no blank side walls toward the street, garage off the flanking street, upgraded materials | Practice; GTA community guidelines not retrieved | Gap |
| Mid-block walkways | Townhouse and low-rise: 6.0 m separation and 2.1 m clear path (primary), 4.5 m and 2.1 m (mid-block link), 3.0 m and 1.7 m (service); building breaks every 36 m | Townhouse Guidelines 3.1(n), 3.3(g) | Read |
| Boulevard trees | At least 1.5 m from curb; street tree soil 30 m3 per front yard tree | DIPS s. 3.3; Townhouse Guidelines 3.4(k)(ii) | Read |

### 1.3 Parks, schools, commercial, ponds, noise, transitions

| Topic | Value | Source | Status |
|---|---|---|---|
| Park walk distance | Common GTA target: a park within 400 to 500 m (5 to 10 minute walk) of every home; Toronto Parkland Strategy uses its own gap analysis | Memory | [VERIFY]; Toronto Official Plan and Parkland Strategy not read |
| School and commercial placement | Elementary school central to a 400 to 800 m catchment on a collector, sharing a block with a park; retail at collector and arterial intersections, facing the street | Memory (Ottawa BBSS, Ontario transit guidelines) | [VERIFY] |
| Pond as amenity: side slopes | 3H:1V or flatter generally; 5H:1V or flatter for at least 3 m beyond the permanent pool (safety bench) | R8, Zone text (page not recorded) | Read |
| Pond depth | Average permanent pool 1 to 2 m, maximum 3 m (preferably 2 m); active storage 1 m preferred, 1.5 m limit; 0.3 m freeboard | R8 | Read |
| Pond upland buffer | At least 3 m planting buffer from maximum design water level; 3 m native planting zone around the pool | R8, Zone 5 | Read |
| Pond fencing | Full-perimeter fencing discouraged. 1.8 m black vinyl chain link along the block line where it abuts private lots, continuous, no gates, 0.15 m inside the block. A 1.2 m fence only where water is deeper than 0.6 m and interior slopes are steeper than 3H:1V | R8 | Read |
| Pond maintenance route and trail | Access at least 4 m wide, maximum 15 percent slope, boulders every 15 m or trees at 1.5 m offset to demarcate; where a trail shares it, trail portion 2.4 m (p. 36 and following) | R8 | Read |
| Noise attenuation along arterials | Provincial noise guidance (MECP NPC-300) sets 55 dBA outdoor living area limits; options are setback, berm, wall, or a second row of buildings. A mid-rise or lane-served wall of buildings is an alternative to a wall | NPC-300 | Memory [VERIFY]; not read |
| Transition to existing neighbourhoods | Match lot width and height at the boundary; 45 degree angular plane at the property line next to Neighbourhoods (low-rise guideline 4.1(g)); 10 m rear setback to a park in the mid-rise guidelines | `urban-design-guidelines.md` ss. 4 and 6 | Read |

## 2. Site organisation for site plans

### 2.1 Planning principles that map to checks

Source for most of these is practice and the Toronto guidelines already in `urban-design-guidelines.md`. None has a single national number.

- Put the building at the street line; entrances face the street; parking and servicing behind or beneath. The Townhouse Guidelines already limit curb cuts and put garages at rear or underground.
- Keep pedestrian routes from the street and transit stop to each entrance separate from the vehicle drive aisle and from the loading and waste route.
- Place the loading and waste area away from the principal entrance and from the main pedestrian spine. R5 forbids waste collection in a fire route (item 12, p. 32), so the two routes cannot be the same strip.
- Keep drop-off and lay-by outside the through drive aisle. No Toronto dimension found for lay-bys [VERIFY].
- Snow storage: Ottawa's site plan checklist asks for it (see `site-plan-standards.md`); Toronto gives no number. A planning allowance of 10 to 15 percent of the paved area is common practice [VERIFY].
- Townhouse blocks on a private street: pavement at least 8.0 m, length at most 45 m, at most 10 units, 1.7 m sidewalk or none, hammerhead DIPS-6 (DIPS s. 4.2, already in `engineering-standards.md`). Common-element roads must still serve R5 collection: 8.0 m for new private roads (R5 p. 21).

### 2.2 Loading (Toronto ZBL 569-2013 ch. 220, read)

| Type | Length | Width | Min. vertical clearance | Clause |
|---|---|---|---|---|
| A | 17.0 m | 3.5 m | 4.4 m | 220.5.1(8)(A) |
| B | 11.0 m | 3.5 m | 4.0 m | 220.5.1(8)(B) |
| C | 6.0 m | 3.5 m | 3.0 m | 220.5.1(8)(C) |
| G | 13.0 m | 4.0 m | 6.1 m | 220.5.1(8)(D) |

PA1 buildings with no dwelling units need 4.4 m clearance at a required loading space (220.5.1(7)). Driveway clearances to loading spaces are in 220.5.20.1(1)(B).

| Use | Required loading spaces (220.5.10.1) |
|---|---|
| Residential, 0 to 30 units | None |
| Residential, 31 to 399 units | 1 Type G |
| Residential, 400 or more units | 1 G and 1 C |
| Retail, eating establishment, personal service: under 500 m2 | None; 500 to 1,999 m2: 1 B; 2,000 to 4,999: 2 B; 5,000 to 9,999: 3 B; 10,000 to 19,999: 1 A and 3 B; 20,000 and over: 1 A, 3 B, 1 C |
| Grocery or supermarket | Under 500 m2: none; 500 to 999: 1 B; 1,000 to 1,999: 1 A; 2,000 to 4,999: 1 A, 1 B; 5,000 to 9,999: 1 A, 2 B; 10,000 to 19,999: 2 A, 2 B; 20,000 and over: 2 A, 3 B |
| Office | Under 500: none; 500 to 999: 1 B; 1,000 to 1,999: 1 B, 1 C; 2,000 to 3,999: 1 B, 2 C; 4,000 to 27,999: 2 B, 2 C; 28,000 and over: 2 B, 3 C |
| Hotel | Under 5,000: 1 B; 5,000 to 9,999: 1 B, 1 C; 10,000 to 19,999: 2 B, 1 C; 20,000 to 49,999: 2 B, 2 C; 50,000 and over: 1 A, 1 B, 2 C |
| Manufacturing or warehouse | Under 100: none; 100 to 499: 1 C; 500 to 999: 1 B; 1,000 to 4,999: 1 A; 5,000 to 9,999: 2 A; 10,000 and over: 3 A |
| Passenger terminal, hospital, similar | Under 500: none; 500 to 2,299: 1 B; 2,300 to 7,499: 2 B; 7,500 to 13,999: 3 B; 14,000 to 21,999: 4 B; 22,000 to 29,999: 5 B |

Toronto Municipal Code 743-43 (R6, read): no depressed driveway or loading dock may extend into the street; no loading area may require a truck to back in from, or back out onto, a major or minor arterial (743-43D, E); no driveway within the corner radii of two streets (743-43F); no driveway flaring into the boulevard fronting the neighbour without consent (743-43G); no new driveway to a controlled access highway (743-43I). Driveway stopping and turning sight distances are "as required by the General Manager" (743-43A), with no number.

### 2.3 Garbage collection (Toronto SWMS requirements, read)

| Requirement | Value | Page |
|---|---|---|
| Type G loading space | On private property; 13 m long, 4 m wide, 6.1 m unencumbered clearance; 2 m buffer between front of the Type G and any wall; extra width if inside to suit turning | p. 28 |
| Staging pad | Directly in front of the Type G; 6.1 m clearance; 5 m2 for up to 50 units, then 0.10 m2 per added unit (formula ((units - 50) / 50) x 5 + 5; 100 units 10 m2, 500 units 50 m2, 1,000 units 100 m2) | p. 28 |
| Pad arrangement | From 100 units, at least 8 m2 in front of the Type G, the rest along the side; no jockeying of bins by the driver | pp. 28 to 29 |
| Pad and Type G construction | 200 mm reinforced concrete, level within 2 percent, no pavers; pad no more than 0.6 m above the Type G; 6.1 m clearance limits containers to 2.3 m3 | p. 29 |
| Truck movement | Front-end truck enters the Type G forward; rear-pack oversized truck may reverse in; reversing onto a public road only at the General Manager's discretion | p. 31 |
| Access driveway | At least 6 m wide at the site entrance, at least 4.5 m throughout, 4.4 m clearance, 9.5 m inside and 14 m outside turning radii through the route | p. 31 |
| Access slope | Up to plus or minus 8 percent with transitions; more only on written request | p. 31 |
| Structure loading | 35,000 kg design load; 5 percent impact factor to 15 km/h, 30 percent above | p. 31 |
| Turntable | 12 m diameter minimum (13 m if collecting on it), 1 m buffer, dock master, redundant drive | pp. 31 to 32 |
| Fire route | Waste collection not permitted in a designated fire route | p. 32 |
| Curbside collection points (townhouses on roads or lanes) | Walk no more than 100 m from storage to collection point; 4.4 m clearance; forward entry and exit with 9.5 m and 14 m radii; new private roads 8.0 m, new lanes 6 m, existing lanes 3.5 m clear plus 0.5 m buffer each side; bins 0.5 m apart at set-out | p. 21 |
| Drawing content | Separate vehicle movement diagram for each of the two truck types, with dimensions, entry, exit and turning radii, to scale | p. 31 |

### 2.4 Parking, bicycles, drive-throughs and driveways (Toronto ZBL, read)

| Item | Value | Clause |
|---|---|---|
| Drive aisle, 70 to 90 degree parking | 6.0 m | 200.5.1(3)(A) |
| Drive aisle, 50 to under 70 degrees | 5.5 m | 200.5.1(3)(B) |
| Drive aisle, under 50 degrees | 4.0 m | 200.5.1(3)(C) |
| Driveway, apartment, mixed use or non-residential with 2 or more vehicles | Two-way 5.5 m minimum; one-way 3.5 m minimum; set back 6.0 m from the street lot line. No maximum on this page | 200.5.1.10(12) |
| Direct access | Parking area needs direct, unobstructed driveway access to a street or lane (stacked and tandem excepted) | 200.5.1.10(13) |
| Drive-through stacking space | 3.0 m x 6.5 m; at least 10 spaces with a food or beverage use, 4 otherwise | 150.80.20.1(3), (4) |
| Drive-through location | Stacking aisle not in a front or side yard abutting a street (corner lot exception with a fuel station); 30 m from Residential-category lots | 150.80.20.1(5), (6); 150.80.40.1(1) |
| Bicycle space | 1.8 m x 0.6 m, 1.9 m clear; oversized 2.4 m x 1.0 m; stacked 1.2 m per space; aisle 1.8 m (2.5 m for stacked or oversized) | 230.5.1.10(4), (14) |
| Bicycle placement | Long-term inside a building on the same lot, first or second storey or below grade; short-term for visitors; direct unobstructed route from street or lane, not across soft landscaping; at least 5 percent of long-term spaces oversized; at least 40 percent not stacked once 8 or more are required. No distance-from-entrance figure on the page | 230.5.1.10(6) to (16) |
| Fences and walls near intersections and driveways | Solid fence or wall within 70 m of an intersection and within 3 m of a driveway: 1 m maximum height | Mun. Code 743 fence provisions (section number not recorded) |

### 2.5 Fire routes, emergency access, accessibility

- OBC 3.2.5.6 and hydrant tables: see `engineering-standards.md` s. 3 (6 m width, 12 m centreline radius, 5 m clearance, 15 m gradient change, turnaround for dead ends over 90 m, 3 to 15 m from entrance, 45 m path, 90 m hydrant).
- Toronto Fire Services fire route designation (R9) is a form under Municipal Code ch. 880 and gives no geometry. Toronto's own design vehicle for corners is "Toronto Aerial Fire Truck" (R7 p. 7) with turning speeds of 10 to 15 km/h (Table 6.2.4.A). Its dimensions are not in the text layer; I could not find a published TFS apparatus drawing.
- Benchmarks from other cities, not Toronto: Burnaby 13 m centreline radius; Surrey 12 m; District of North Vancouver 15.3 m for cul-de-sacs. Spruce Grove lists a 13 m, 3 m wide aerial platform [VERIFY all].
- AODA exterior paths (O. Reg. 191/11 Part IV.1). Search snippets give: clear width 1,500 mm (reducible to 1,200 mm as a turning space at a curb ramp), running slope 1:20 or flatter except sidewalks that follow the road, ramps 1:15 with 1:50 cross slope. Section numbers were inconsistent in the snippets (80.21 to 80.25, curb ramps 80.26 or 80.27). All [VERIFY]; the rest-area spacing and curb ramp slope I could not confirm.

## 3. Site circulation geometry

### 3.1 Design vehicles

| Vehicle | Length | Width | Wheelbase | Inside / outside turning radius | Height | Source | Status |
|---|---|---|---|---|---|---|---|
| Toronto front-end garbage truck | 10 m (12 m forks down) | 2.4 m | 5.49 m; front overhang 1.6 m; rear wheel spread 1.4 m | 9.5 m / 14 m | 4.2 m | R5 App. B p. 47 | Read |
| Toronto rear-pack oversize truck | 12 m | 2.4 m | 6.9 m; overhang 1.3 m | 9.5 m / 14 m | 4.2 m | R5 App. B p. 48 | Read |
| Toronto automated side-load | 10 m | 2.4 m | 5.61 m; overhang 1.7 m | 9.5 m / 14 m | 4.0 m | R5 App. B p. 49 | Read |
| Toronto rear-load curbside | not captured (overhang 1.6 m, wheelbase 5.61 m) | 2.4 m [VERIFY] | 5.61 m | 9.5 m / 14 m [VERIFY] | n/a | R5 App. B p. 50 | Partly read |
| P, LSU, MSU, HSU, WB-20, B-12, TTC articulated buses | Dimensions "as per TAC 1999" | | | | | R7 s. 6.5.1, pp. 23 to 25 (images) | Not read |
| Typical TAC values I recall: P about 5.8 x 2.1 m, minimum radius 7.3 m; single unit truck about 9 m, 12.8 m radius; WB-20 about 23 m, radius about 13.7 m | | | | | | Memory | [VERIFY] |
| Toronto Aerial Fire Truck | not published in reachable text | | | | | R7 p. 7 | Gap |

Toronto's corner design rules (R7 Table 6.2.3.A, already in `engineering-standards.md`) assign design and control vehicles by street type. Turning speeds are 5 km/h for large trucks, 5 to 10 km/h for other vehicles, and 10 to 15 km/h for fire trucks and TTC vehicles.

### 3.2 How a swept path check works, and a cheap version for Plot

1. **Path.** The driver steers the front axle centre (or the front outside corner) along a centreline. AutoTURN-style tools take a path as a sequence of arcs, tangents and clothoid-like transitions, or let the user drag it.
2. **Kinematic model.** At low speed, with no tyre slip, a two-axle vehicle follows the Ackermann (bicycle) model. The rear axle centre runs inside the front axle centre. For a front axle radius R and wheelbase L, the rear axle radius is sqrt(R^2 - L^2) (steady state).
3. **Trailers.** The hitch point pulls the trailer axle along a tractrix, which converges to the steady-state inside radius. Articulated buses and semis chain this for each unit.
4. **Sweep.** At small distance steps, place the vehicle outline (a polygon including overhangs and mirrors) at the computed pose, and union the polygons. The union is the swept envelope; compare it to curbs, buildings and landscape polygons.
5. **Output.** Envelope, plus clearance and conflict flags. The City of Toronto also expects a stated speed (R7 Table 6.2.4.A).

A fast closed-form check suits Plot's first version. For a vehicle of width w, wheelbase L and front overhang F, on a constant front-axle radius R:

- rear axle radius R_r = sqrt(R^2 - L^2)
- inside track radius = R_r - w/2
- outside front corner radius = sqrt((R_r + w/2)^2 + (L + F)^2)

Check with the Toronto front-end truck (L 5.49, F 1.6, w 2.4): choosing the front corner at 14 m gives R_r about 10.87 m and an inside radius about 9.67 m, within 0.2 m of the published 9.5 m. The same arithmetic therefore reproduces Toronto's published radii from its own dimensions, which supports using the formula as a screening check, not as a certified swept path.

Open implementations to study (licences from memory, all [VERIFY]):

| Project | Use | Licence |
|---|---|---|
| PythonRobotics (Dubins, Reeds-Shepp, kinematic bicycle) | Path and vehicle model reference | MIT |
| OMPL | Dubins and Reeds-Shepp spaces in C++ | BSD-3 |
| CommonRoad vehicle models | Documented kinematic single-track model | BSD-3 |
| SUMO | Vehicle dynamics and tracking | EPL-2.0 |
| turf.js, polygon-clipping, Clipper2 | Polygon union and buffers in TypeScript or JS | MIT, MIT, Boost |
| AutoTURN, Autodesk Vehicle Tracking | Industry practice | Proprietary |

### 3.3 Driveways, sight triangles, queuing

| Topic | Value | Source | Status |
|---|---|---|---|
| Driveway width, non-residential | 5.5 m two-way, 3.5 m one-way minimum; 6.0 m set back from street line | R2 200.5.1.10(12) | Read |
| Garbage truck access | 6 m at the site entrance, 4.5 m inside | R5 p. 31 | Read |
| Driveway spacing from intersections | No Toronto number found. Corner radius exclusion only (743-43F). TAC and Toronto Transportation Services govern | R6; R16 | Gap |
| Driveway sight triangles | Peel 15 m x 15 m daylight triangle (see `site-plan-standards.md`); Toronto: "as required by the General Manager" | R6 743-43A | Partly read |
| Fence and wall height near driveway | 1 m within 3 m of a driveway and within 70 m of an intersection | R6 | Read |
| Drive-through queue | 10 spaces x 3.0 x 6.5 m (65 m aisle length) with food or beverage, 4 otherwise | R4 | Read |

## 4. What Plot could generate or check

**Generate**

1. Block layout with a target length band (default 150 to 250 m, [VERIFY]) and perimeter limit, and report link-node ratio and intersection density for the draft plan (computed from the street graph).
2. Cul-de-sac or hammerhead ends sized to Toronto: 12.5 m curb radius turning circle (DIPS), and a check that a 9.5 m / 14 m truck fits.
3. Single-loaded streets next to parks, ponds and valleys, and window-street edges, using the 1.0 m and 3.0 m boulevard rules.
4. Pond block with 3 m buffer, 5H:1V safety bench, 4 m maintenance route (R8) and a lot-side 1.8 m fence line.
5. Type G loading, staging pad (formula above) and the approach route on apartment and townhouse sites.
6. Fire route polyline with 6 m width, 12 m centreline radius, 15 m grade spacing, 90 m dead-end rule, and entrance distance 3 to 15 m.

**Check (rule candidates, in order of value)**

| Rule | Basis | Confidence |
|---|---|---|
| Loading space count and type by use and GFA | ZBL 220.5.10.1 | High |
| Type G dimensions, 6.1 m clearance, 2 m buffer, pad area from units | SWMS pp. 28 to 29 | High |
| Garbage truck path: 9.5 m inside and 14 m outside radii, 6 m entrance, 4.5 m on site, 8 percent slope, 100 m bin walk | SWMS pp. 21, 31 | High |
| Drive aisle and driveway minimums, 6.0 m street setback | ZBL 200.5.1(3), 200.5.1.10(12) | High |
| Drive-through stack of 10 or 4 spaces, not in a street-facing yard, 30 m from residential | ZBL 150.80 | High; appeal pending |
| Bicycle space and aisle dimensions, direct route, 5 percent oversized | ZBL 230 | High |
| No driveway in corner radii; loading not backing onto arterials | Mun. Code 743-43 | High |
| Fire route per OBC 3.2.5.6 | In `engineering-standards.md` | High |
| Pond slope, buffer, depth and fence rules | R8 | Medium: guideline |
| Pedestrian path width, slope and rest areas | O. Reg. 191/11 | Blocked until text is read |
| Sight triangle at driveways | TAC and region standards | Blocked |
| Fire truck swept path | TFS vehicle drawing | Blocked |
| Block length and connectivity warnings | Literature | Advisory only, labelled [VERIFY] |

Keep the swept path check labelled a screening estimate. Toronto submissions need a certified AutoTURN-type drawing, and R5 asks for two vehicle diagrams to scale.

## 5. Documents the maintainer should download

1. **O. Reg. 191/11, Part IV.1 (exterior paths of travel, curb ramps, rest areas, ramps).** Free. https://www.ontario.ca/laws/regulation/110191 (403 to the fetch tool; open in a browser). Confirm section numbers, widths, slopes and rest area spacing.
2. **TAC, Geometric Design Guide for Canadian Roads.** Paywalled (about $75 to $89 per chapter, or about $575 to $749 for the set, from `engineering-standards.md` [VERIFY]). Needs the design vehicle tables, intersection sight distance, driveway spacing and minimum radii.
3. **Toronto Road Engineering Design Guidelines 6.0 Curb Radii, pages 23 to 25 (images).** Free, R7. Read the vehicle dimension tables by eye, including the Toronto Aerial Fire Truck.
4. **Toronto SWMS requirements, latest revision** (the web page says it was revised in 2023 and 2024). Free. https://www.toronto.ca/services-payments/recycling-organics-garbage/city-waste-collection-requirements-for-new-developments-redevelopments . Compare with the May 2023 PDF read here, and read the multi-residential curbside section (pp. 23 to 27) that I did not capture.
5. **Toronto Fire Services apparatus dimensions and access requirements for site plans.** Request from TFS (contact details are on the fire route form). Not published in anything reachable.
6. **CMHC Fused Grid research highlight and full report** (R11). Free but the host is not allowed here. Get the block length, street length per hectare and land-in-streets percentages.
7. **Ottawa Building Better and Smarter Suburbs (2015) and Urban Design Guidelines for Greenfield Neighbourhoods** (R12). Free; hosts not allowed. Confirm the 150 to 250 m block figure and cul-de-sac text.
8. **Ontario Transit-Supportive Guidelines (2012)** (R15). Free. Confirm the walking distances and street grid guidance.
9. **Vaughan Waste Collection Design Standards (Jan 2022)** https://www.vaughan.ca/sites/default/files/Waste%20Collection%20Design%20Standards%20January%202022.pdf ; **Hamilton** https://www.hamilton.ca/sites/default/files/2026-06/pedpolicies-waste-requirements-new-development-design-jun2026.pdf ; **Mississauga** https://mississauga.ca/wp-content/uploads/2022/10/04170501/W4_325_Waste_Management_Phase_2_July_2022.pdf . Free, from search results, not opened. Needed for non-Toronto garbage rules.
10. **Toronto Zoning By-law 569-2013 ch. 200 (full text for loading access and 200.5.10 pick-up and drop-off)** and the loading space clause 220.5.20.1. Free. The page read gave no lay-by rule.
11. **Toronto Official Plan and Parkland Strategy** for park walking distance and park hierarchy. Free.
12. **MECP NPC-300 Noise Guidelines for Land Use Planning.** Free. For attenuation along arterials.
13. **Southworth and Ben-Joseph (1997/2003) and Marshall and Garrick papers.** Book is paywalled; Access 24 article is free (R13).
14. **Markham, Vaughan, Brampton community design guidelines.** Not retrieved. Request each City's current greenfield community design guideline.
