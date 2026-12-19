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

## Addendum: second sample of Ontario grading plans, topographic surveys and plans of survey

**Sample and limits.** 21 grading plans (Ottawa, Oakville, Mississauga, Guelph and a rural township), 9 topographic surveys and 8 plans of survey or reference plans; one topographic plan sits in both survey folders, so 16 distinct survey-class documents. Read through the PDF text layer only: 8 of 21 grading plans, 13 of 16 survey-class documents (two had no usable text, one was not opened). **No page renders were examined**, so symbol shapes, colour versus monochrome and layer-like grouping were not assessed; every symbology statement below comes from legend wording and label text. Counts use "n of m" with m = documents that had the item in scope. Observations, not standards.

### 1. Grading plans

**Spot elevation formats (5 plans with spot text in the layer)**
- Two decimals in 5 of 5. No plan used one decimal for a spot.
- TC and BC as a suffix glued to the number with no space ("116.17TC") in 3 of 5; BC is usually the paired point about 0.15 m lower (2 of 5 show both). TW (top of wall) as a suffix in 1 of 5 grading plans and 1 of 5 topographic surveys, as a run of 8 to 10 consecutive values along a wall. BW (bottom of wall) in 0 of 8 plans: the foot of a wall is an unlabelled plain spot. TFW and TF in 0 of 8.
- Lot footing levels: "usf" (proposed underside of footing) and "musf" (minimum underside of footing) as a stacked pair on every lot of the one Ottawa subdivision plan read (about 60 lots); no FFE on that plan. "(S)" after a number marks a swale spot on the same plan. FFE or "FF=" on 2 of 8 (site plans only).
- Grate and structure data in the Ottawa site plan style: "T/G=60.35" with an equals sign, "INV.E=", "TOC=" on deck drains, door sills as "DOOR SILL ELEV=". Not seen elsewhere.
- Existing versus proposed: separate legend entries in 4 of 5. One rural-township plan marks existing and proposed by bracket type, "(387.27)" versus "[387.94]", and also suffixes "EX"; which bracket means which could not be confirmed from text.
- **Abbreviation collisions with topographic plans.** HP is "surface high point" on 1 grading plan (about 15 uses) and "hydro pole" on 1 topographic plan; LP is "lamp pole" on 1 topographic survey and "low point" on grading plans. Anything that reads tokens from an imported PDF needs the sheet type before it assigns meaning.

**Grades and runs**
- Percent with two decimals in the greenfield draft plan (2.00%, 0.50%, 1.43%), one decimal on the infill lot plan (2.0%, 4.8%, 8.3%).
- Run labels "length m @ percent" on 2 of 5 (a road or walk gradient run, and a pipe label "5.1m-250mmØ STM SEWER @1.0%"). Two spacing styles ("10.0m @ 0.50%" and "14.94m@0.72%") appear on the same sheet.
- Road stations "1+000, 1+050, 1+100" at 50 m on 1 of 5 (the draft plan); tick spacing is not 250 m.

**Drainage and swales**
- Overland flow is a named legend item in 4 of 5 ("major overland flow direction", "proposed overland flow route", "existing and proposed overland flow direction", plain "flow direction arrow" on the site plan). Confirms the earlier finding that a separate major-flow arrow is universal.
- Swale: a legend entry in 3 of 5 (one uses a letter "C" glyph for "swale and direction of flow"; one has "swale transition").
- Rear-lot catchbasin named in the legend of 1 of 5 ("street or rear lot catchbasin").
- **Lot drainage code letters in 0 of 8 plans** (0 of 23 with the earlier set). Lot grading is by spot elevations, arrows and footing pairs.
- Tie-in language at the road or property line: "tie into existing back of sidewalk grade", "tie into existing grades at the property line", "match ex. grade" on 3 of 8; the infill plan instead shows TC and BC pairs along the road with a driveway "DROP".
- 3:1 as the stated maximum slope (legend or note) in 3 of 8; "transition slope (3:1 or as noted)" wording once.

**Walls**
- 4 of 8 mention a retaining wall. Abbreviations CRW (concrete) and SRW (segmental) in 1 of 8 legends; the topographic set adds TRW (timber) and CW (concrete wall). One site plan carries a manufacturer typical section for a segmental wall (max height 1850 mm, surcharge, embedment, drain) marked "not for construction"; one carries a note "retaining wall (as required) to accommodate ramping".

**Sheets, scales, notes**
- Scales 1:200, 1:250, 1:300, 1:500 (2), 1:750 across 6 plans with a readable scale; the 1:750 plan is a draft plan on a 1000 x 707 mm (B1) sheet. A 25 mm check bar ("if this bar is not 25 mm long, adjust your plotting scale") on 1 of 8, implying a reduced-size set.
- Revision rows name the submission stage ("issued for site plan control", "SPA submission 3", "draft plan application", "for geotechnical coordination") in 5 of 8. A "for design review only" stamp on 1.
- General notes seen again: "this is not a plan of survey and shall not be used for transaction or mortgage purposes" (1 of 8); topsoil 150 mm landscaped and 200 mm boulevard (1); boilerplate carried over from another municipality's template inside one rural-township plan (19 general, 13 servicing and 19 erosion control notes, one referring to a different city), so notes cannot be trusted to name the approving authority.
- Constraint lines on grading plans (3 of 8): "20 m drain setback" with top of slope and normal water level, "15 m buffer to top of slope", "regional floodline", "3 m utility corridor", pipeline easement, "15 m front yard setback", "3 m landscape buffer strip", "limit of development". These are offsets from a feature, labelled "NN m <word>".
- CAD plot stamps with drive paths and author initials leak into the text layer on 4 of 21 files read; they contain words such as GRADING and PLAN.

**Benchmark note wording (5 grading plans and 6 topographic or survey documents with an elevation note)**
- Mississauga-style (4 of 4 Mississauga documents): "Elevations are geodetic and are referred to City of Mississauga Vertical Bench Mark Number nnn having an orthometric elevation of 000.000 metres ... CGVD28 pre-1978 adjustment". One of the 4 names a "City vertical datum" instead of CGVD28, and one topographic survey carries a correction "subtract 0.12 to obtain" 1978-adjustment values (OCR-garbled, probable).
- Rural-township style (1): GPS to reference stations, "CGVD28 (1978 adjustment) with geoid model HTv2.0", NAD83 (CSRS-2010), plus two site benchmarks (hydrant top nut, catch basin top).
- Guelph style (1): "elevations are based on City of Guelph benchmark #nnn ... elev.= 000.000" with no datum named. Another rural plan names a provincial control-network benchmark as "vertical calibration" plus an on-site iron bar and a temporary benchmark.
- Ottawa (2 grading plans): "site benchmark referenced to local geodetic datum", or no note in the layer.
- **CGVD2013 named in 0 of 11 documents with an elevation note.** CGVD28 named in 4; a specific adjustment (1978 or pre-1978) named in 2, with a third probable.

**Municipal differences observed.** Footing pairs and "(S)" swale suffix: Ottawa subdivision. TC and BC pairs, TW, and a city benchmark with published elevation: Mississauga. "T/G=", "INV.", "DD n" deck drains, "HP" high point over garage, length-diameter-slope pipe labels, grading and servicing on one sheet: Ottawa site plan. One decimal percent, bracketed existing elevations, 1:200 lot development plans: the rural township. Too few Oakville and Guelph labels were in the text layer to say anything beyond title-block content.

### 2. Topographic surveys

- **Coordinate systems (13 readable survey-class documents).** MTM zone 9 (central meridian 76°30' W), NAD83 (original): 8 of 8 Ottawa documents (zone numbered in 7; one engineering sheet says only "NAD83 original / MTM"). UTM zone 17 (81°00' W), NAD83 (CSRS) (2010.0): 3 of 3 for Mississauga and Guelph surveys. Astronomic bearings, not grid: 2 of 13 (a 2020 reference plan and a 2019 topographic plan). So the zone follows the municipality, and "(original)" versus "(CSRS) (2010.0)" must be kept as part of the datum label, not collapsed to "NAD83".
- **Combined scale factor note**, "distances are ground and can be converted to grid by multiplying by the combined scale factor of x": 8 of 13. Ottawa values 0.99991 to 0.99997 (MTM 9); UTM values 0.9996 to 0.999605. One template carried the placeholder "0.999xx". Surveys that give grid distances (rare) reverse the wording.
- **Rotation notes**: "for bearing comparisons, a rotation of 0°32'20" counter-clockwise was applied to plan P2 to convert to grid bearings", 5 of 13 (one plan has two). Angles seen were 0°23' to 1°02'.
- **Observed reference points table** (ORP or "Specified Control Points"): 8 of 13, with "coordinates to urban accuracy per section 14(2) of O. Reg. 216/10" and "coordinates cannot, in themselves, be used to re-establish corners or boundaries". **Column order differs: Northing then Easting in 7, Easting then Northing in 1.** Control point identifiers are 11-digit numbers on some Ottawa plans. Typical MTM 9 values are N about 5.0M, E about 3xx,xxx; UTM 17 values are N 4.8M, E 5xx,xxx or 6xx,xxx.
- **Spot heights**: two decimals in 4 of 4 topographic plans with elevations; 3 of the 4 (all Ottawa survey-company plans) and 1 Mississauga plan are spot-only with no contours. The one contoured site plan labels every 0.25 m at a 1:1500 scale. A TIN from spots must be the default for survey-company topographies.
- **Spot kinds**: legend entries "location of elevations", "top of concrete curb (or retaining wall) elevation", "top of grate", "invert", "top of slope", "bottom of slope", "ditch centre", "top of spindle", "underside of eave", "top of foundation", "top of parapet". Suffixes TC, TW as on grading plans; bare numbers elsewhere.
- **Trees**: separate deciduous and coniferous symbols with a trunk diameter marked "Ø" (3 of 4 survey-company plans); multi-stem counts "2 BOLES", "3 BOLES"; a caution that calipers are measured at 1.4 m and are not to arborist standard; canopy circles "drawn to scale" (1); a "tree line" polyline (2) that must not be read as a dripline.
- **Utilities**: survey-company plans list only visible surface features (maintenance holes labelled storm, sanitary, bell or unidentified, catch basin, hydrant, valve, pole, anchor, overhead wires, terminal box, light standard) under a three-line utility note and the line "Regulation 1026, section 29(3)" next to a plan submission form box; engineering base plans add underground storm, sanitary, water, power, gas, bell and cable lines, labelled with length, diameter and grade, with the caution that they come from utility records and are not guaranteed.
- **Pavement and site features surveyed**: solid white, dashed white, solid yellow line, stop line, "parking stations" with counts, balcony, "interior face of UG wall", "corner of ... wall", waste containers, boreholes and monitoring wells, drive points.
- **Boundaries and easements**: a topographic plan shows the property line, a proposed property line, a "limit of area to be zoned" and reference plans as legend items, with easements as in-plan labels ("subject to an easement as in Inst. xx"). A plan of survey states the same facts in a schedule, by part.
- **Constraint lines drawn on topographic surveys (5 of 8 with any)**: top of bank of channel, "30 m setback from top of bank", top of slope and "top of slope buffer (15 m)", meander belt (60.9 m), floodplain, stable-slope crest, dripline with "10.0 m setback from dripline", wetland with "10.0 m setback from wetland". Each names its source study and date.
- **Plot size and scale**: plans carry "the intended plot size of this plan is 914 mm in width by 610 mm in height when plotted at a scale of 1:500"; sizes seen 457 x 610, 610 x 355, 610 x 914, 1067 x 610. **The note can disagree with the scale bar**: one plan prints 1:500 in the note and 1:750 as its scale. Trust the bar.
- **Scales (topographic and survey)**: 1:200 (2), 1:250 (3), 1:300 (4), 1:400 (1), 1:500 (3), 1:750 (1), 1:1500 (1).

### 3. Plans of survey and reference plans

Compared with the survey review's pattern list.

- **"INST. NOS." breaks the instrument pattern.** "PARTS 2 & 4 ARE SUBJECT TO EASEMENTS PER INST. NOS. AB0000001 & AB0000002" yields the instrument "NOS" (confirmed by running the current pattern), and the second number is not captured. 2 of 8 plans use this form. Multiple instruments joined by "&" or "AND" occur in the same 2.
- **Easement statements are schedule notes, not labels near a line.** "PART 3 IS SUBJECT TO EASEMENT PER INST. NO. ...", "PARTS 2 & 4 ARE SUBJECT TO EASEMENTS", "PART 1 IS SUBJECT TO EASEMENT INST. ..." in 3 of 4 Ottawa reference plans. Linking must go through the part number, not proximity. Instrument prefixes seen: two letters plus digits (OC, GL, VS, PR, RO), all accepted by the current number shape.
- **Fence and building offsets as bare "0.07S" or "0.13W" beside the word FENCE, and "ON LINE"**: at least 20 labels on 2 of 13 documents (a survey and a topographic plan; the latter as "Fc 0.16S, 0.16E" and "on-line"). The unit is metres, the letter is the compass side of the line, and there is no "OF LINE". The current offset pattern needs the words "of line" and does not match; "on line" (zero offset) is not read at all.
- **Fence abbreviations**: FC (or Fc.), CLF chain link, BF board, PWF post and wire, "rail fence", "remains of post & wire fence", "end of fence".
- **Provenance tags**: "(P1&Meas)", "(P2,P3&Set)", "(P4)", "(Meas)", "(CALC)" after nearly every bearing and distance, with a legend "P1 denotes plan 99R-00001" (3 of 13). Where plans disagree the bearing is repeated with different tags, so any distance reading must strip the tag and prefer the measured value.
- **Plan number forms** (13 documents): NNR-nnnn with 3 to 5 digits in 5 prefixes (4R, 5R, 43R, 50R, 61R). Registered plans of subdivision and old registered plans appear as "4M-nnnn", "43M-nnn", "61M-nnn" (4 of 13), "M-nnn" alone as a shortened form (1), and "registered plan 500" with a bare number (5). **The current plan pattern reads R plans only; M plans do not match.** "PART 7, PLAN 99R-00001" is a reference to an adjoining plan's part, not a part of this plan (3 of 13), so part numbers and plan numbers in one string should not be paired as this plan's parts.
- **Parts schedule layouts**: (a) PART | LOT | CONCESSION | PIN | AREA (m²) with "PART OF" and "ALL OF" in the lot column (3 of 8); (b) the same with area first, "AREA (Sq.m.)" (1); (c) PART | LOT | REG'D PLAN nnn | PIN | AREA(m2) where one lot spans several parts (1); (d) no area column, PART | LOT | CONCESSION | PIN (1). PIN as nnnnn-nnnn with a register suffix "(LT)" or "(R)" in 4 of 8. Areas in square metres with one decimal; one plan adds a separate "area certificate" listing "Part 1 = 14454.1 sq.m." **The metres pattern does not read "m²", "sq.m." or "Sq.m."**
- **Deposit status**: "Received and deposited" with a date and a registrar's representative in 4 of 8; "I require this plan to be deposited under the Land Titles Act" with a blank date on 1; one draft has blank certificate dates ("_ _ day of _ _ _"). Status can be read from these words.
- **Surveyor's certificate and form number**: "the survey was completed on the 21st day of January, 2025" in 7 of 8 survey-class plans, and "plan submission form number V-nnnnn" in 6; the V number is not a plan, instrument or PIN and should be ignored. A "Surveyor's Real Property Report" in two parts (Part 1 plan, Part 2 location of building, eaves, utility buildings, decks, pools, fences, easements, driveway) in 2 of 13.
- **Road ownership labels** instead of "R.O.W.": "(public road by registered plan 000)", "known as X road", "by order-in-council, instrument no. ..." (3 of 13). The current right-of-way patterns do not match these.
- **False positive risk**: "Indian reserve" in a land description is matched by the reserve rule as a 0.3 m reserve (1 of 13).
- **Offsets from a feature** missed by the limit-line list: SETBACK, BUFFER, WETLAND, MEANDER BELT, NHWM, STABLE SLOPE, "TOS", "limit of development" (5 of 8 topographic plans and 3 of 8 grading plans carry at least one such line).
- **Monument legend glyphs and codes**: SIB, SSIB, IB, RIB, PB, CC, CP, WIT, O/U (origin unknown), MEAS, CALC; found drawn as a filled square and planted or set as an open square in the 2 documents where glyph order was readable (low confidence). A number in brackets after a monument, "IB (1155)", names the surveyor who set it, not a distance.
- **Rotated text**: rotated labels come out of the PDF text layer reversed or interleaved (for example a word with its letters reversed or split across fragments) on at least 6 of 21 files read, so a text-layer import will miss or garble rotated bearings and distances.
