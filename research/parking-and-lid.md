# Parking lot layout best practice and low impact development (LID) for parking lots and subdivisions

Research for Plot. Compiled 2026-12-19. Metric, Ontario first, Toronto first. It extends `rulesets/toronto-569-2013/chapter-200-parking.json` (stall sizes, aisles, accessible Type A/B, EV energized outlets) and does not repeat it. Another researcher covers stormwater manuals and water balance in general; this file covers LID design and its fit in parking lots and subdivisions.

## 0. Read this first: what was reached, and what was not

Tags used throughout:

- `[R]` reached and read in this session (a toronto.ca page or PDF). Highest confidence.
- `[S]` seen only in a search-engine summary of the cited page. Medium confidence; open the source before coding a rule.
- `[K]` from general professional knowledge, not checked in a source this session. Treat as a starting value and mark `[VERIFY]`.
- `[D]` derived by arithmetic in this file from stated inputs. The formula is shown.

Reachability (each host tried once, as instructed):

| Host | Result |
|---|---|
| www.toronto.ca (TGS v4 ecology, water, air quality pages; low-rise v4 checklist PDF; greening parking page) | Reached |
| wiki.sustainabletechnologies.ca, sustainabletechnologies.ca (STEP wiki, CVC/TRCA LID Guide PDFs) | Did not resolve; host not in the session's network allowlist |
| ero.ontario.ca (MECP draft LID Guidance Manual 2022) | Did not resolve |
| documents.ottawa.ca (Zoning By-law s. 110, landscape and parking plan terms of reference) | Did not resolve |
| www.ontario.ca (e-Laws, O. Reg. 191/11) | HTTP 403 |
| The 2013 "Design Guidelines for Greening Surface Parking Lots" PDF | The toronto.ca page has no PDF link; a guessed PDF URL returned 404. The City says the full guidelines are available by e-mail from Sustainable City |

Consequence: every LID design number below that comes from the STEP wiki or the CVC/TRCA guide is `[K]` or `[S]` and must be checked against those documents. The TGS numbers are `[R]`. Search summaries of the other documents are labelled.

Status caveat on the Toronto Green Standard `[R]`: the City's TGS page says Version 4 applies to applications received on or after 2022-05-01, and that Bill 98 (Royal Assent 2026-06-02) affects how it is implemented; applications are told to follow "Interim Version 4 checklists", and several measures are labelled "voluntary for applications submitted on or after June 2, 2026". Plot should store the TGS tier and a "mandatory or voluntary" flag per measure, and show the version date.

## 1. Parking lot layout

### 1.1 Rules with numbers

| Topic | Value | Basis | Source |
|---|---|---|---|
| Shade trees in lot interior | 1 large shade tree per 5 surface parking spaces (1:5). TGS v3 was 1:3 for the watering measure `[S]` | `[R]` TGS v4 EC 1.3 (Tier 1; voluntary after 2026-06-02 per page) | Source A, A2 |
| Tree reach | No stall more than 30 m from a tree | `[S]` TGS v3 ecology page; v4 says spacing and distribution are in "Specification 10", not read `[VERIFY]` | Source A |
| Soil per tree planting area | At least 30 m3 of soil per tree; trees may share a volume but 30 m3 per tree is kept regardless of spacing; soil depth min 0.8 m, max 1.6 m of quality soil over well-drained subsoil `[S]` | `[R]` EC 1.1 (30 m3); `[S]` depth range | Source A, A2 |
| Site total soil volume | 40 % of site area / 66 m2 x 30 m3. This equals 0.1818 m3 of soil per m2 of site `[D]`, so 1 ha needs 1 818 m3 | `[R]` EC 1.1 (v4 low-rise checklist and mid/high-rise page) | Source A, A3 |
| Soil under hardscape | Soil cells that also hold stormwater are recommended; method needs Urban Forestry sign-off | `[S]` v3/v4 wording | Source A |
| Paving heat island | Non-residential: treat at least 50 % of non-roof hardscape (shade, high-albedo, permeable) or provide soft landscaping of at least 20 % of lot area. Residential 75 % | `[R]` EC 2.1 | Source A2 |
| Exterior lighting | Dark Sky compliant fixtures | `[R]` EC 5.4 | Source A2 |
| EV charging | Non-residential and "all other cases": at least 25 % of spaces (or one, whichever is greater) with an adjacent energized outlet capable of Level 2 (208 to 240 V single phase, max 80 A). Residential non-visitor spaces in apartment or mixed-use buildings: 100 % | `[R]` AQ 1.2 (A), (B); "25 % or one space" wording `[S]` | Source A4 |
| Bicycle parking | Rates come from Zoning By-law 569-2013 Chapter 230 (not in the TGS page). Short-term: highly visible, at grade or first below-grade level, within 30 m of a pedestrian entrance. Long-term: secure, first or second storey or below. 10 extra short-term spaces within 500 m of a transit station entrance | `[R]` AQ 2.1 to 2.3, 2.6 | Source A4 |
| Parking space and aisle sizes | In the existing ruleset (Chapter 200). 90 degree space 5.6 x 2.6 m, aisle 6.0 m for 70 to 90 degrees, 5.5 m for 50 to under 70 degrees | `[R]` ruleset | Existing |

### 1.2 Accessible spaces under AODA (O. Reg. 191/11, Part IV.1 Design of Public Spaces, off-street parking)

Not read (e-Laws returned 403). The values below are `[S]` from municipal checklists that restate the regulation (Haliburton County checklist; Oakville procedure) and `[K]`; verify against e-Laws before coding.

| Item | Value | Tag |
|---|---|---|
| Type A (van accessible) width | 3.4 m min | `[S]` |
| Type B width | 2.4 m min | `[S]` |
| Access aisle | 1.5 m min, full length of the space, marked with high-contrast diagonal lines; may be shared by two spaces | `[S]` |
| Count by total spaces | 1 to 12: 1; 13 to 100: 4 % of total; 101 to 200: 1 + 3 %; 201 to 1000: 2 + 2 %; over 1000: 11 + 1 % (round up) | `[K]`, consistent with Oakville examples `[S]`: 75 spaces gives 3, 500 spaces gives 12 (6 A and 6 B) |
| Type split | Even number: half A, half B. Odd: one more Type B than Type A | `[K]`, consistent with Oakville's 75 spaces giving 1 A and 2 B |
| Relation to Toronto zoning | Chapter 200.15 already carries its own width (3.4 m under By-law 579-2017, 3.9 m under the earlier text) and counts (7 % in Parking Zone A for residential, etc.). The stricter of AODA and zoning governs. Plot should compute both and show the larger | Ruleset |

Placement practice `[P]` (no single number in a source I read): put accessible stalls on the shortest accessible route to the principal entrance, on the same level and surface as the entrance route, with the access aisle connecting to a curb ramp or the walkway; do not make the route cross a drive aisle where it can be avoided; Type A stalls get the more convenient position of each pair. Brampton publishes its own table under Traffic By-law 93-93 that differs from the provincial one `[S]`, so municipal parking by-laws need their own rule files.

### 1.3 Layout principles and efficiency

These are professional-practice items `[P]`/`[K]` from ULI/NPA "The Dimensions of Parking" (5th ed.), ITE site-design guidance and the Toronto greening guidelines. I could not open any of them. Numbers need checking against the document.

| Topic | Practice | Tag |
|---|---|---|
| Aisle orientation | Run stall rows (and so drive aisles) perpendicular to the building front where possible, so people walk along an aisle toward the entrance instead of across rows of parked cars. Put the pedestrian spine in line with the main entrance | `[P]` Toronto greening guidelines theme; verify |
| Pedestrian walkways | A marked, continuous walkway through large lots, usually between every few bays, tied to entrances and transit. Common range 1.5 to 2.0 m clear, wider where a vehicle overhang falls on it (stall length is normally credited with 0.6 m overhang only where the walkway is wider than 2.1 m) | `[K]` `[VERIFY]` |
| One way versus two way | One-way angled aisles are narrower and safer; two-way is needed for 90 degree stalls with 6.0 m aisles. Toronto's aisle table is already in the ruleset (6.0 m for 70 to 90 degrees, 5.5 m for 50 to under 70) | Ruleset `[R]` |
| Dead-end aisles | Avoid. Where unavoidable, extend the aisle 1.5 to 2.0 m past the last stall (a turn-around stub) so a driver can back out | `[K]` `[VERIFY]` |
| End islands | Terminate each bay with a landscape island the stall width; these hold the 1:5 trees and break up long rows. Common maximum run: 10 to 15 stalls between islands | `[K]` `[VERIFY]` |
| Perimeter | A landscape strip of 1.5 to 3.0 m along street frontages, 3.0 m favoured for tree planting. Ottawa gas station guideline: 3.0 m wide landscape area along public street edges `[S]`. Ottawa Zoning By-law s. 110: at least 15 % of a parking lot area as perimeter or interior landscaped plazas, with buffer widths by lot size in a table `[S]` | `[S]` `[VERIFY]` |
| Lighting | Illumination to IES RP-20 (parking facilities) with Dark Sky fittings (TGS EC 5.4 `[R]`). Light poles go in islands, not in stalls; keep clear of tree canopies | `[K]` `[VERIFY]` |
| Snow storage | Reserve about 10 to 15 % of the paved area, or a linear strip at the edge, away from catch basins, bioretention and trees. Salt-tolerant planting and no permeable-pavement or soil-cell areas used as snow piles | `[K]` `[VERIFY]` |
| Drop-off | A dedicated lane 3.0 m wide beside the entrance walkway with its own curb ramp, stacking length by use (school, long-term care) | `[K]` `[VERIFY]` |
| Shared and reduced parking | Reduced minimums and shared use are zoning matters; Toronto 569-2013 Chapter 200 (minimums largely removed city-wide in 2022) and ITE/ULI Shared Parking (3rd ed.) method | `[K]` `[VERIFY]` |

Stall efficiency benchmarks. `[D]` using Toronto 569-2013 sizes (stall 2.6 x 5.6 m, 90 degrees aisle 6.0 m). Gross lot figures from ULI/NPA are `[K]`.

| Layout | Module (stall + aisle + stall) | Net area per stall (bay area only) | Note |
|---|---|---|---|
| 90 degrees, double loaded, two-way aisle | 5.6 + 6.0 + 5.6 = 17.2 m | 17.2 x 2.6 / 2 = 22.4 m2 | Most efficient per stall |
| 60 degrees, double loaded, one-way aisle 5.5 m | Stall depth perpendicular to the aisle = 5.6 sin60 + 2.6 cos60 = 6.15 m; module 6.15 + 5.5 + 6.15 = 17.8 m; width along aisle 2.6 / sin60 = 3.0 m | 17.8 x 3.0 / 2 = 26.7 m2 | About 19 % more area per stall than 90 degrees |
| 45 degrees, one-way aisle (assumed 4.0 m, `[VERIFY]` against Chapter 200) | Depth 5.8 m; module 15.6 m; width along aisle 3.68 m | 15.6 x 3.68 / 2 = 28.7 m2 | About 28 % more |
| Whole lot, gross (aisles, ends, islands, walkways, landscaping) | n/a | Commonly 28 to 35 m2 per stall for surface lots; 30 to 35 m2 is a usual planning figure `[K]` | Check ULI Dimensions of Parking |

Angled stalls improve ease of entry and can fit narrow sites; they lower stall yield per hectare. A generator should offer both and show stalls per hectare as the metric.

US references: ITE and ULI (Dimensions of Parking, Shared Parking) are paywalled books. NACTO's guides are about streets, not parking lots; useful only for curbside and crossing treatments.

## 2. Low impact development (LID)

The STEP wiki and CVC/TRCA LID Planning and Design Guide (2010; sections 4.x per practice) could not be opened, so the table below is `[K]` unless marked, written from recollection of those documents. Every cell needs checking. The 4 m foundation setback without a liner and the infiltration-suitability caveats are `[S]` from the STEP bioretention poster.

### 2.1 Design criteria by practice

| Practice | Footprint, as share of contributing area | Max contributing area / ratio | Min native soil infiltration | Separation to seasonally high groundwater or bedrock | Foundation setback | Surface slope | Pretreatment |
|---|---|---|---|---|---|---|---|
| Bioretention (cell, planter) | 5 to 10 % of drainage area (about 1 % delivers 5 mm retention, see 3.3 `[D]`) | Typically up to 0.8 ha; imperviousness 5:1 to 20:1 to the cell | 15 mm/h for infiltration; below that, use an underdrain | 1.0 m below the facility bottom | 4 m with no liner `[S]`; none with an impermeable liner `[S]` | Cell bottom flat; inlet and side slopes 3:1 or flatter; ponding 0.15 to 0.30 m | Grass strip, forebay or sediment trap at the inlet |
| Bioswale and enhanced grass swale | Conveyance feature; bottom width 0.75 to 3 m | Up to 2 ha | 15 mm/h for infiltration swale; check dams where slope is steep | 1.0 m | 4 m | Longitudinal 0.5 to 4 %; side slopes 3:1 or flatter; design velocity under 0.5 m/s for the water quality event | Grass filter or inlet pad |
| Permeable pavement (pavers, porous asphalt or concrete) | Pavement is the practice. Receives run-on at no more than about 1.2:1 | Impervious run-on from adjacent area up to 1.2 times pavement area | 15 mm/h | 1.0 m | 4 m | Surface slope 1 to 5 %; flat subgrade (terrace on slopes) | Sediment-free run-on; no unpaved or unstabilized run-on |
| Infiltration trench or chamber | 2 to 5 % of drainage area | Up to 5:1 to the trench bottom | 15 mm/h | 1.0 m | 4 m | Flat bottom | Pretreat to protect the trench; oil-grit or grass filter |
| Rain garden | Small bioretention, residential scale | Roof and lot of one house | 15 mm/h | 1.0 m | 4 m, or 3 m `[VERIFY]` | Flat bottom | Grass strip |
| Soil cells and tree trenches | Sized to soil volume (30 m3 per tree, see section 1) | Inlet connected to adjacent pavement | Not required if lined or underdrained | 1.0 m if infiltrating | 4 m if infiltrating | Flat | Catch basin inlet with sump |
| Green roof | 100 % of the roof it covers | Not applicable | Not applicable | Not applicable | Not applicable | Roof slope up to about 20 % without restraint | Not applicable |
| Rainwater harvesting | Tank volume by roof area and demand | Roof area | Not applicable | Tank location follows OBC | OBC | n/a | Leaf screen and first flush |
| Downspout disconnection | None | Single roof leader | Pervious receiving area | Not applicable | Discharge a minimum distance from the foundation and away from the property line; Toronto sets its own rule (Municipal Code Ch. 681 covers harvesting) | Grade away from the building | Splash pad |

Additional siting rules `[K]`:

- No infiltration in areas of known or implied karst `[S]`, on contaminated soils, within wellhead protection areas without a hydrogeologist's review, or with high-salt run-off close to a drinking-water source.
- Winter: bioretention and swale outlets must drain and not freeze in place; pavement run-on from salted surfaces suits bioretention with an underdrain rather than deep infiltration.
- Drawdown: infiltration practices should empty within 48 h (design limit usually 72 h) `[K]`.

### 2.2 Where each practice fits

| Setting | Candidate practices | Fit rule for Plot |
|---|---|---|
| Surface parking lot | Bioretention in end and interior islands; swales along perimeter; permeable pavement in overflow stalls (not aisles under heavy turning); soil cells under stalls to share tree volume | Islands wide enough for bioretention (3 m or more) and drained to by curb cuts |
| Roof of a building on the site | Green roof; cistern; downspout to bioretention | 4 m from the foundation unless lined |
| Subdivision road boulevard | Enhanced grass swale and bioretention in the boulevard; tree trench with soil cells | Boulevard width 3.0 m where trees are planted `[R]` Toronto DIPS, in `engineering-standards.md` |
| Rear yards | Rain garden, downspout disconnection | Lots with enough pervious area and 4 m clear of buildings |
| Park block and SWM block | Bioretention, infiltration trenches under public space | Where soil tests allow infiltration |

### 2.3 Credits: first 5 mm and beyond

| Item | Value | Source |
|---|---|---|
| Toronto TGS v4 WQ 1.1 water balance (Tier 1) | Retain a minimum of 50 % of average annual rainfall volume, or 5 mm from each rainfall event | `[R]` Source A5 |
| TGS WQ 1.1 water quality | 80 % TSS removal on long-term annual loading; peak flow control per Wet Weather Flow Management Guidelines | `[R]` |
| TGS WQ 1.2 green streets | New streets capture and control runoff to the maximum extent possible | `[R]` |
| TGS WQ 1.3 bioretention | Capture and control 75 % of runoff from on-site hardscape (Tier 1, voluntary on applications from 2026-06-02) | `[R]` |
| TGS WQ 1.3 green roof | 80 % of available roof space; biodiverse green roof 50 % of that area | `[R]` |
| TGS WQ 1.3 pollinator planting | 25 % of lot area at or above grade | `[R]` |
| Rainwater harvesting | Must follow Toronto Municipal Code Ch. 681 and OBC; permitted uses are toilet and urinal flushing and subsurface irrigation or infiltration | `[R]` |
| Higher retention (10 mm, 25 mm) | Appear in higher TGS tiers in earlier versions; not found on the v4 page read | `[VERIFY]` |

Retention estimate method `[D]`: retained volume (m3) = retention depth (m) x contributing impervious area (m2). Facility storage per m2 of footprint = ponding depth + media depth x void ratio + reservoir depth x void ratio. Footprint share = retention depth divided by storage depth per m2.

| Facility | Storage depth per m2 of footprint | Footprint for 5 mm | Footprint for 25 mm |
|---|---|---|---|
| Bioretention: 0.30 m ponding + 0.6 m media x 0.35 void | 0.30 + 0.21 = 0.51 m | 5 / 510 = 1.0 % of impervious area | 4.9 % |
| Permeable pavement reservoir 0.45 m x 0.40 void | 0.18 m | 2.8 % | 13.9 % |
| Infiltration trench 1.0 m x 0.40 void | 0.40 m | 1.3 % | 6.3 % |

These are inputs-only estimates; native soil infiltration over the drawdown period caps what a facility can accept, and the credit for an underdrained cell is lower than for an infiltrating one.

## 3. What Plot could generate or check

| # | Generate or check | Governing rule and value | Source and status |
|---|---|---|---|
| 1 | Island and tree placement: one large shade tree per 5 stalls; place at row ends and every 10 to 15 stalls | 1:5 interior trees | TGS v4 EC 1.3 `[R]`; spacing `[K]` |
| 2 | Tree reach check: flag any stall over 30 m from a tree | 30 m | TGS v3 `[S]`, v4 Spec 10 `[VERIFY]` |
| 3 | Soil volume check per tree and site total: 30 m3 each; site total 0.4 A / 66 x 30; show area needed at chosen depth (30 m2 at 1.0 m depth `[D]`) | 30 m3; 0.8 to 1.6 m depth | EC 1.1 `[R]`; depth `[S]` |
| 4 | Heat island share: percent of non-roof hardscape with shade, permeable or reflective treatment; 50 % non-residential, or soft landscaping 20 % of lot | EC 2.1 | `[R]` |
| 5 | Accessible stalls: count from total, split Type A/B, size, aisle, route to entrance; compare AODA and zoning and show the larger | See 1.2 and ruleset | AODA `[S]`/`[K]`; zoning `[R]` |
| 6 | Walkway generation: spine from entrance through the lot, perpendicular to aisles, with crossings at islands | 1.5 to 2.0 m clear | `[K]` |
| 7 | EV energized outlet count: 25 % of non-residential stalls, or one; 100 % residential non-visitor | AQ 1.2 | `[R]`; Chapter 200 energized share already in the ruleset |
| 8 | Bicycle stalls: long and short term from Chapter 230 rates; short-term within 30 m of an entrance | AQ 2.1 to 2.3 | TGS `[R]`; Chapter 230 not read |
| 9 | LID footprint sizing from contributing area and chosen practice: footprint = area x retention depth / storage depth | Table 2.3 | `[D]` |
| 10 | Retention estimate against 5 mm target (and 50 % of annual rainfall) per site, showing area retained and balance | WQ 1.1 | `[R]` |
| 11 | Hard siting checks for each LID footprint: 4 m from buildings, 1.0 m above groundwater or bedrock, slope limits, soil infiltration 15 mm/h | Table 2.1 | `[K]`, verify against STEP and CVC |
| 12 | Bioretention share of hardscape runoff: percent of hardscape draining to bioretention (target 75 %) | WQ 1.3 | `[R]` |
| 13 | Subdivision: boulevard swale and tree trench width check against the 3.0 m boulevard where trees are planted | DIPS | In `engineering-standards.md` |

Plot should ask for the missing site inputs (native soil infiltration rate, groundwater depth) rather than assume them, and mark any LID result "planning aid; confirm with geotechnical and stormwater engineer".

## 4. Sources

Free means no payment needed. Paywalled means purchase or membership.

| ID | Title | Clause or page | URL | Access |
|---|---|---|---|---|
| A | Toronto Green Standard v4 and v3, ecology and biodiversity pages (EC 1.1 to 1.4, 2.1, 5.4) | EC measures | https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/toronto-green-standard-version-4/mid-to-high-rise-residential-non-residential-version-4/ecology-biodiversity/ | Free `[R]` |
| A2 | Same page, EC 2.1 and EC 5.4 | as listed | same | Free `[R]` |
| A3 | TGS v4.0 2022 Low-Rise Residential checklist (EC 1.1, 1.3, WQ 1.1 to 1.3) | pp. 3 to 5 | https://www.toronto.ca/wp-content/uploads/2022/04/8ff6-TGS-Version-4fApril142022.pdf | Free `[R]` |
| A4 | TGS v4 air quality page (AQ 1.2 EV, AQ 2.1 to 2.6 bicycle) | as listed | https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/toronto-green-standard-version-4/mid-to-high-rise-residential-non-residential-version-4/air-quality | Free `[R]` |
| A5 | TGS v4 water quality and efficiency page (WQ 1.1 to 1.3) | as listed | https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/toronto-green-standard-version-4/mid-to-high-rise-residential-non-residential-version-4/water-quality-efficiency/ | Free `[R]` |
| B | Design Guidelines for "Greening" Surface Parking Lots (2007, updated Jan 2013) | landing page only | https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/design-guidelines/greening-surface-parking-lots/ | Free page `[R]`; full PDF by e-mail request |
| C | CVC/TRCA/STEP Low Impact Development Stormwater Management Planning and Design Guide v1.0, 2010 (bioretention Section 4.5, Table 4.5.5 `[S]`) | s. 4.x | https://sustainabletechnologies.ca/app/uploads/2013/01/LID-SWM-Guide-v1.0_2010_1_no-appendices.pdf | Free; not reachable here |
| C2 | STEP LID Bioretention fact sheet and poster | whole | https://sustainabletechnologies.ca/app/uploads/2013/02/4.5-Bioretention.pdf | Free; not reachable here |
| D | MECP Draft LID Stormwater Management Guidance Manual (2022) | whole | https://ero.ontario.ca/public/2022-01/Draft%20LID%20Stormwater%20Management%20Guidance%20Manual%202022.pdf | Free; not reachable here |
| E | O. Reg. 191/11 Integrated Accessibility Standards, Part IV.1, off-street parking | ss. 80.31 to 80.36 | https://www.ontario.ca/laws/regulation/110191 | Free; 403 from here |
| F | Ottawa Zoning By-law 2008-250, Part 4 Section 110 (parking lot landscaping) | s. 110 | https://documents.ottawa.ca/sites/default/files/zoning_bylaw_part4_section110_en.pdf | Free; not reachable here |
| G | Mississauga Site Plan Application Manual and Landscape Manual | landscape chapters | https://www.mississauga.ca/wp-content/uploads/2026/08/24115141/Site-Plan-Application-Manual-and-Landscape-Manual.pdf | Free `[S]` (title only seen) |
| H | Toronto Zoning By-law 569-2013 Chapter 230 (bicycle parking) | 230.5 | https://www.toronto.ca/zoning/bylaw_amendments/ZBL_NewProvision_Chapter230.htm `[VERIFY URL]` | Free |
| I | ULI/NPA, The Dimensions of Parking, 5th ed. | stall and aisle tables | publisher site | Paywalled |
| J | ITE, Shared Parking, 3rd ed. | method chapters | publisher site | Paywalled |
| K | IES RP-20, Lighting for Parking Facilities | tables | publisher site | Paywalled |

## 5. Documents the maintainer should download

In priority order. Items 1 to 5 would convert most `[K]` values to verified rules.

1. CVC/TRCA/STEP LID Stormwater Management Planning and Design Guide v1.0 (Source C), with the bioretention, permeable pavement, swale and infiltration trench sections and their design-criteria tables.
2. MECP LID Stormwater Management Guidance Manual (Source D); check for a final version, since the copy found is the 2022 draft.
3. Toronto Design Guidelines for "Greening" Surface Parking Lots, 2013 (Source B): request by e-mail from Sustainable City (address on the landing page); gives island widths, spacing and walkway values.
4. O. Reg. 191/11 off-street parking sections (Source E), saved as PDF from e-Laws; confirms the 3.4 m and 2.4 m widths, 1.5 m aisle and the count table.
5. Toronto Green Standard v4: the Interim v4 checklists and full Specifications for mid-to-high-rise and non-residential (EC 1.3 "Specification 10", WQ 1.1 retention tiers, AQ 1.2 and AQ 2); also the TGS Statistics Template.
6. Toronto Zoning By-law 569-2013 Chapter 230 (bicycle parking rates) and the Chapter 200 landscaping provisions for parking areas.
7. Toronto Green Streets Technical Guidelines (boulevard LID widths) and the Wet Weather Flow Management Guidelines.
8. Ottawa Zoning By-law Part 4 s. 110 and the Ottawa Landscape Plan and Parking Plan Terms of Reference (Source F).
9. Mississauga Landscape Manual and Richmond Hill parking and landscape standards (Source G).
10. Hamilton LID guidance (not located in this pass).
11. Paywalled: ULI Dimensions of Parking 5th ed. and ITE Shared Parking 3rd ed., only if stall-yield benchmarks beyond the derived values in 1.3 are wanted.

The session's network allowlist would need sustainabletechnologies.ca, wiki.sustainabletechnologies.ca, ero.ontario.ca and documents.ottawa.ca for these to be fetched here.
