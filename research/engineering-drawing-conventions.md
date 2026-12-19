# Engineering drawing conventions: grading, drainage area and servicing plans

Drawn from a review of publicly posted Ontario application documents: 45 engineering PDFs (13 grading, 19 drainage area, 13 servicing) from five Ontario municipalities (cities in and around the GTA, Ottawa, and one rural township). Seven project sets were read in depth, eight at sheet level, the rest by text and metadata. Projects range from a nine-unit townhouse row to a very large greenfield draft plan. No document is named here and none is stored in the repository. There are no Toronto drawings in the sample, so Toronto's own conventions (for example lot drainage codes) could only be compared with other Ontario practice.

**How to read this note.** Values were read from text where the PDF has text and from zoomed renders where it does not, so counts ("n") are labelled and some are approximate. Everything is an **observation** of a municipal or consultant convention, not a design standard and not a rule Plot should hard-code. A value becomes a rule only through a ruleset with a citation (CLAUDE.md), and unknowns go to `rulesets/OPEN_QUESTIONS.md` (G21 onward).

Used by SPEC section 19. Related: `research/grading-drainage-water-balance.md`, `research/grading-algorithms.md`.

## 1. Grading plans

### What every grading plan carries

- **Sheet and scale.** About 914 x 610 mm (36 x 24 in) or A1. Scales: 1:200 (functional townhouse), 1:250 to 1:300 (site plans), 1:500 (small subdivision or condominium block), 1:1000 (rural conceptual), 1:2000 (very large draft plan, block level). Drainage area plans run 1:750 (small) to 1:4500 (large).
- **Title block.** Key plan, legend, benchmark note, revision table, consultant block with engineer stamp, project and sheet title, drawing number, scale, designed, drawn, checked, date. Some carry a "functional design, not for construction" or "for review only" banner.
- **Notes block.** Typically: surface drainage is self-contained and discharged at an approved location; existing drainage pattern maintained except where noted; boulevard portions of driveways paved; excess material removed; works in the ROW need a permit. Municipal notes seen: grades met within 3:1 at property lines; structural design of a retaining wall over 0.60 m on a property line shown and approved; minimum 2 percent on grass; maximum terracing 3:1; curb grades are edge-of-pavement grades; all elevations geodetic.
- **Benchmark note.** Geodetic datum named, tied to a numbered municipal benchmark with its elevation.
- **Certification note.** One municipality prints a lot grading certification statement with a signature line. Plot must never fill it in.
- **Legend.** Existing and proposed elevation, top and bottom of curb, catch basins (single and double), storm and sanitary manholes, hydrant, valve, light standard, retaining wall, 3:1 slope, overland flow route, surface drainage arrow with grade, infiltration trench, limit of development, limit of grading, property boundary.

### Elevation and grade symbology

| Item | Convention seen |
|---|---|
| Proposed spot | Bold black "x 116.43" with the point marked, two decimals |
| Existing spot | Grey or italic, suffix "EX." |
| Curb | "TC" and "BC" on the same point pair, or "G" for gutter |
| Finished floor | Boxed "F.F.E. 117.46" at the house centre; one box per townhouse unit |
| Apartment levels | FFE, top of foundation wall (TF) and underside of footing (USF) in the building callout |
| High and low points | "HP" on the rear or side lot line between two lots; "LP" at sags and swale low points |
| Grade on a line | Percentage over a flow arrow ("2.00%", "2.4%"); length and grade for roads and pipes ("28.67 m @ 0.55%") |
| Lot or block drainage | One arrow, often with the average percent; no code letters on any of 15 grading sheets |
| Overland flow route | Large hollow, dotted or cyan block arrow at low points, across blocks and at road sags; separate from the small minor-flow arrows |
| Slope | Hatch with long and short ticks (long at the top) and "3:1" |
| Retaining wall | Heavy line with top and bottom of wall elevations; large plans give length and maximum height |
| Limit of grading, tie-in | Dashed grey line, "match existing grades" callouts |
| Infiltration trench | Cross-hatched strip, usually behind the rear lot line |
| Sump pump lots | Oval "SP" by the lot number |
| Driveway culverts | Table by lot where the street has ditches |

### Typical lot grading (observed)

- **Detached lots on a public street:** spots at lot corners and every grade break; FFE only on the house; side swales 1.4 to 4.7 percent; rear swales 1.0 to 2.8 percent; a 3.0 m easement with a rear catch basin where two rear swales meet.
- **Urban infill and townhouses:** an HP on the rear lot line, the rear swale falling both ways at about 2.0 to 2.4 percent, the rear yard at 2.0 percent, often a 150 mm perforated sub-drain under the swale to a rear yard catch basin; driveways as shaded strips with grade arrows. FFE steps down a townhouse row with the ground (0.12 m per 6 m unit, which is 2 percent).
- **Condominium detached block on a private road:** fronts, driveways, rear yards and side swales almost all at 2.00 percent (142 of 204 grade labels on one sheet), private road 0.50 to 0.72 percent, FFE about 1.0 m above top of curb.
- **Industrial, commercial and institutional or apartment site:** curb and aisle grades at top and bottom of curb every 5 to 10 m; entrances and ramps labelled; underground parking limit dashed; major overland arrows at the edge.
- **Block-level preliminary plans (very large draft plans):** blocks are not lot-graded. Each block has corner spot elevations (in brackets), one arrow with a percent (1.1 percent common; 2.5 to 3.6 on steeper blocks), 3:1 embankments, labelled walls, high and low points on roads, and cyan major flow arrows along every street. Stormwater ponds are blocks with a footprint and top and bottom elevations. Future grades along an existing arterial are labelled "FUT.".
- **Sections.** Subdivisions beside valleys add H 1:250, V 1:100 profiles through the boundary with top of bank, limit of development and bank slopes (26 to 53 percent labelled).

## 2. Measured values (observations)

| Quantity | n | Range | Typical |
|---|---|---|---|
| Driveway grade, condominium and townhouse LID sets | 142 labels plus 9 unit driveways | 2.00 (one apron 3.30) | 2.00 |
| Driveway or front-yard grade, hillside infill | 29 | 4.1 to 7.4 | 5.0 |
| Apartment site entrances, ramps, walks | 37 | 4.0 to 8.0 | 5.0 |
| Mid-rise entrances and aprons | 5 | 4.2 to 5.2 | 4.2 |
| Rear yard, house to rear swale | all lots in LID and condominium sets | 2.00 | 2.00 |
| Rear swale beside an HP | about 12 | 2.0 to 3.1 | 2.2 |
| Rear yard swale, rural lots | about 6 | 1.0 to 2.8 | about 2.0 |
| Side lot swale | about 14 | 1.4 to 4.7 | about 2.0 |
| Flat-bottom grass swale, commercial and rural commercial | 4 | 0.5 to 1.0 | 0.6 |
| Maximum terrace and tie-in slope (notes) | 5 | 3:1 | 3:1 |
| Private road grade | about 20 | 0.50 to 0.72 | 0.50 |
| Public local road and block street grade | about 30 | 0.5 to 1.9 (some 2.5) | 1.0 |
| FFE above top of curb, condominium block | 23 lots | 0.99 to 1.21 m | 1.07 m |
| FFE above top of curb, mid-rise | 1 | about 0.4 m | |
| FFE minus top of foundation wall; minus underside of footing | 2 | 0.15 m; 2.4 m | |
| Existing valley bank slopes in sections | 3 | 26, 28, 53 percent | |
| Retaining walls on a large draft plan | 4 | length 43 to 179 m, height 2.1 to 5.4 m | |
| Overland flow route depth | 0 | no plan dimensions it | |
| Swale section | 1 | about 0.4 m deep, 0.5 m bottom, 3:1 sides | |
| Parking and roof ponding depth (100-year) | 40 | 0.13 to 0.30 m (roofs 0.13 to 0.15) | 0.15 m |

Observations: condominium and LID plans draw almost everything at 2.00 percent, as if designed to the minimum; hillside driveways reach 5 to 7 percent, so a "recommended 4 percent" advisory would flag most of them (an advisory by jurisdiction, not a violation); labels use one to three significant digits, with two decimals common outside Toronto.

## 3. Drainage area plans

- **Pairs.** Each project has pre- and post-development plans of the same extent, base and scale; existing contours in grey on both.
- **Catchments.** Heavy closed outline (solid post, dashed pre), cut at lot lines, roads and blocks; external areas drain on as separate catchments (C = 0.30); an "uncontrolled" area is called out.
- **Labels, three styles.** (a) circle with ID and area in hectares on large sites; (b) circle with area and C stacked on small sites; (c) circle with ID, area and C in three cells on urban site plans. Existing is dashed, proposed solid. Some plans leave C to the report.
- **Runoff coefficients seen.** A table by surface (building, driveway, road, sidewalk 0.90; landscaped 0.25; external 0.30) with a composite (0.52, 0.55); grass 0.25, asphalt 0.90, roof 1.00 with composites 0.33 to 0.74; one LID plan derived C from imperviousness as C = 0.70 I + 0.20; natural areas 0.20 to 0.30; existing developed 0.40 to 0.55.
- **Area tables.** Per catchment: total, impervious and pervious (or building, landscape, driveway, road), C, controlled or uncontrolled, release rate (L/s), storage (m3); a post-development summary by surface.
- **Minor and major systems.** Minor system on storm sheets; major system as overland arrows; a 100-year ponding contour on parking lots and roofs in two municipalities.
- **Outlets and control.** Culverts, a street storm manhole, a swale to a roadside ditch; a 125 mm orifice plate at 0.5 percent, an underground tank (900 m3) with an oil and grit separator.
- **LID features.** Rear lot line infiltration trench (0.30 m topsoil and sod, at least 0.90 m stone, 150 or 200 mm perforated sub-drain with filter sock to a rear yard catch basin, groundwater at least 1 m below, non-woven geotextile; "final sizing at detailed design"); subsurface trench by length x width x depth x void ratio (5.5 x 15.0 x 0.60 m at 40 percent void gives 19.8 m3); soakaway pits 4 x 2 x 1 m with building area reduced in the C table; underground tanks (905 m3); green roof (1126 m2); rooftop ponding with 15 to 18 adjustable drains per building, 0.15 m depth, 1.89 L/s per drain; flat-bottom grass swales at 0.5 percent minimum with 3:1 sides and check dams; "enhanced" swales at 0.6 to 1.0 percent. No stand-alone bioretention cell appeared. Large sites show three SWM facilities as separate blocks with tributary catchments coloured.

## 4. Servicing plans (planning-level reading)

- **Storm.** Heavy dashed pipes with diameter, material and grade ("525 mm @ 0.4%"), manhole numbers and a structure table, catch basins, leads (200 mm at 1.0 percent), rear yard catch basins, control manholes, oil and grit separator, tank, outlet inverts; large plans label each node with finished grade, obvert and depth (minimum cover 2.7 m repeated).
- **Sanitary.** Pipes 200 mm at 0.5 to 1.0 percent, 250 mm at 0.5 percent, services at 2.0 percent; a separate sanitary drainage area plan gives area, population and units per catchment (4.2 persons per single-family unit in one regional table).
- **Water.** Mains by diameter (150 private, 200 local, 300 collector, 400 to 1050 existing), valves, chambers, hydrants with 75 m coverage rings, services 19 to 50 mm, minimum cover 1.7 m below road centreline except at crossings.
- **Connections and crossings.** Service stubs per unit or pair; storm to watermain clearances 0.50 to 1.17 m; sanitary below storm.
- **Plan and profile.** For crossings and private roads only; not needed at planning level.
- **What Plot needs now.** Named corridor lines for sanitary, storm and water along each right-of-way with an overridable default diameter (placeholders) and one outlet per system; units and population per catchment; the 75 m hydrant coverage overlay. No pipe sizing, inverts or connection detail. Pipe grade minimums (0.25 to 0.5 percent storm, 0.5 to 1.0 sanitary) belong to a later phase.

## 5. Where Plot differs from the plans

What matches: lot corner and swale spots, boxed FFE, swale fall labels and arrows; swale minimum 2 percent for urban lots, 3:1 as the common maximum; walls flagged where level change exceeds the slope-out; catchment to inlet with area-weighted C, Rational flow and storage; the preliminary label and empty seal box.

What is missing or Toronto-specific:

1. Lot drainage codes (F, FS, BS, WO, R) are Toronto's; none appears on any sampled sheet. Patterns are arrows, often with percent.
2. A 2 percent swale minimum is wrong outside urban lots (0.5 to 1.0 percent on commercial and rural swales; 1.0 to 2.8 on rural lots). A jurisdiction setting is needed.
3. Driveway advisories trigger often on hillside infill; keep them quiet.
4. No major overland route layer; every plan draws one.
5. No block grading (corner spots, one arrow and percent, wall length and height).
6. Condominium private roads (0.5 percent minimum observed) and townhouse rows stepping FFE at 2 percent.
7. LID: infiltration trench, sub-drain, soakaway pit, tank and rooftop ponding exist as objects on the plans; Plot takes user depths only.
8. Runoff coefficient method: Plot has land use only; plans use surface tables with a composite, or an imperviousness formula.
9. TC, BC, TW, BW, TF, USF, HP, LP and "m @ %" labels are not drawn; existing and proposed spots are not styled differently.
10. No section sheet (not recommended before an elevation profile tool).
11. Percent decimals: Toronto uses one decimal, other plans one or two.

## 6. PDF import findings

All 45 sheets are vector PDFs from CAD (tens of thousands of segments per sheet; none scanned; a few have raster hatch tiles). Elevation labels are real text on about two thirds of sheets; in the rest numbers or percentages are outlines. The files carry no CAD layers (re-saved without), so line type, colour and weight are the only classification. Realistic order: (1) underlay for tracing with scale calibration from two points or the printed bar; (2) optional extraction of elevation tokens with positions, georeferenced from two or three known points and marked low confidence (works on about two thirds of sheets); (3) catchments by heavy closed polylines matched to the nearest ID circle, needing user confirmation, or click-to-flood-fill on a render; leave OCR, percent labels drawn as outlines and any pipe grade or invert reading alone. Never store a real plan in the repository: fixtures are synthetic redraws.
