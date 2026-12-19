# Grading, drainage and water balance (Ontario, Toronto first)

Research for Plot rulesets. Written 2026-12-19. Not committed. Metric. Complements `engineering-standards.md` (S-numbers below refer to its table) and `site-plan-standards.md`.

## 0. Method and confidence

- **Read** = full text downloaded and the clause checked. Only toronto.ca and ontario.ca (including e-Laws) were reachable. Tried once and refused: vaughan.ca, mississauga.ca, markham.ca, brampton.ca, hamilton.ca, trca.ca, cvc.ca (DNS), documents.ottawa.ca, sustainabletechnologies.ca, ero.ontario.ca file paths (403).
- **Snippet** = a web search summary of a document I could not open. Marked [VERIFY].
- Page numbers for G1 are the printed page numbers ("July 2026 NNN"), not PDF page indexes.
- Corrections made 2026-12-19 after re-reading the Design Criteria PDF (3rd Edition July 2026): the HGL freeboard text is Chapter 2, Sanitary Sewers, p. 53; the Rational Method equation and 40 ha limit are on p. 99; the TGS 5 mm and 50% wording below was not found in the TGS Tier 1 checklists (WQ 1.1 refers to the WWFM targets) and the numbers are in the WWFM, 2.2.1.1 and 2.2.2.1. See `rulesets/OPEN_QUESTIONS.md`, G1 to G3.

| ID | Document | URL | Status |
|---|---|---|---|
| G1 | Toronto, Design Criteria for Sewers and Watermains, 3rd ed., July 2026 (same file as S4). Chapter 5 Lot Grading pp. 179 to 190; Chapter 3 Storm Sewers | https://www.toronto.ca/wp-content/uploads/2026/07/8eaa-ecs-specs-dcm-design-criteria-sewers-watermains-July2026compressed.pdf | Free. Read |
| G2 | Toronto, Wet Weather Flow Management Guidelines, Nov 2006 (S16) | https://www.toronto.ca/wp-content/uploads/2017/11/9191-wwfm-guidelines-2006-AODA.pdf | Free. Read (text extracted) |
| G3 | Toronto, Lot Grading Requirements for Infill Housing (S5) | https://www.toronto.ca/services-payments/building-construction/apply-for-a-building-permit/building-permit-application-guides/renovation-and-new-house-guides/new-house/lot-grading-requirements-for-infill-housing/ | Free. Read |
| G4 | Toronto Green Standard v4, Low-Rise and Mid-to-High-Rise "Water Quality and Efficiency" pages | https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/toronto-green-standard-version-4/low-rise-residential-version-4/water-quality-efficiency/ (and the mid-to-high-rise path, same pattern) | Free. Read |
| G5 | MOE, Stormwater Management Planning and Design Manual, March 2003, ch. 3 "Environmental design criteria" | https://www.ontario.ca/document/stormwater-management-planning-and-design-manual-0/environmental-design-criteria | Free. Read |
| G6 | Ontario Building Code 2024 (O. Reg. 163/24), Part 9, via the 2024 Building Code Compendium | https://www.ontario.ca/document/2024-building-code-compendium/part-9-housing-and-small-buildings | Free. Read |
| G7 | O. Reg. 41/24; Conservation Authorities Act s. 28 | https://www.ontario.ca/laws/regulation/240041 ; https://www.ontario.ca/laws/statute/90c27 | Free. Read |
| G8 | O. Reg. 406/19, On-Site and Excess Soil Management | https://www.ontario.ca/laws/regulation/190406 | Free. Read |
| G9 | Municipal Act, 2001 s. 142; City of Toronto Act, 2006 s. 105 | https://www.ontario.ca/laws/statute/01m25 ; https://www.ontario.ca/laws/statute/06c11 | Free. Read |
| G10 | Professional Engineers Act, R.S.O. 1990, c. P.28 | https://www.ontario.ca/laws/statute/90p28 | Free. Read |
| G11 | Toronto Municipal Code ch. 681, Sewers (consolidated May 21, 2026) | https://www.toronto.ca/legdocs/municode/1184_681.pdf | Free. Partly read |

**Correction to earlier work.** `engineering-standards.md` section 2 gave Toronto swale slope as "at least 1.5%" and side slopes "33%" from the infill page (G3). Those apply to infill house permits only. For subdivisions and site plans, the City's own criteria are in G1 Chapter 5 (below): swales 2% to 5%, 3:1 side slopes, driveways 2% to 8%, and it already states "The lot grading criteria outlined in this chapter also applies to site plan applications" (G1 p. 179). Use G1 for Plot's default Toronto ruleset.

## 1. How a grading plan is made and what it shows

### 1.1 Workflow (practice, plus G1 requirements)

1. Survey: topographic survey by an Ontario Land Surveyor (OLS) with geodetic benchmark. G1 requires existing ground at half-metre contours over the whole site plus enough adjacent land to establish the drainage pattern.
2. Servicing design fixes road centreline elevations, sewer inverts and the minimum basement floor (G1 below).
3. The engineer sets lot drainage types, finished floor and top-of-foundation levels, swales and rear yard catch basins, then checks the major (overland) route for the 100-year storm.
4. Checks: slopes, depths, cut and fill balance, tie-ins to adjacent lands, tree protection.
5. Sealed by a P.Eng. (see section 5).

### 1.2 Required content (G1 Chapter 5, pp. 179 to 183, read)

| Item | Requirement |
|---|---|
| Sheet | Standard metric A1 (594 x 841 mm), scale **1:250**, revision table above title block, north arrow, key plan (p. 180) |
| Title | In a subdivision: "Subdivision Grading and Building Siting Control Plan" (p. 179). Otherwise "lot drainage and house siting control plan" |
| Datum | Nearest geodetic benchmark plus site benchmarks; all elevations geodetic (p. 179) |
| Lot drainage type label | **FS** front split, **F** front, **BS** back split or **WO** walkout, **R** rear (p. 180) |
| Existing | Contours at 0.5 m; flow direction outside the boundary; field-surveyed levels at lot corners of abutting properties and on lines 3 m and 6 m into the neighbour (large neighbour: 5, 10, 15 m lines at 15 m spacing max) (p. 180) |
| Proposed | Levels at all lot corners and grade breaks; on long blocks every 15 m along the frontage; front-of-dwelling ground level; rear or side level too where it differs by more than 0.4 m from the front (p. 181) |
| Finished floors | FFE for each dwelling; **minimum basement floor** per dwelling (p. 180 to 181) |
| Roads | Centreline elevation at grade changes, intersections, opposite each lot corner; every 15 m if frontage over 45 m; slope-direction symbols (p. 181) |
| Driveway | Envelope from street line to curb or edge of travelled surface (p. 181) |
| Rear yard catch basins | Location, leads, **top of grate and inverts** (p. 182) |
| Sections | Typical sections of drainage courses and swales; typical details of lot drainage types (p. 182) |
| Spot elevations (site plans) | Four corners of each row of parking; pavement changes; slope changes; driveway centres; tops of catch basins and maintenance holes; building entrances; top and bottom of curb at entrances; start and end of radii, crests and divides; at least three per lot line over 10 m (p. 182) |
| Driveways (site plans) | Both sides, centre 3 m from property line, at property line, back of sidewalk, gutter (p. 182) |
| Landscape features | Limits, top and bottom of slopes, 4 spots around a berm, contours (p. 183) |
| Slopes | Top and bottom elevations and ratio, for example 3:1 (p. 183) |
| Arrows | Surface drainage arrows on all lots and blocks; separate arrows for the **major storm overflow** route (p. 183) |
| Retaining walls | Location, details, cross-sections (p. 183) |
| Percentages | "Percent grades shown to one decimal place" (p. 183) |

G3 (infill) adds: existing drainage pattern and neighbours' problems, downspout, splash pad, sump and window-well locations, road crown level at lot centre, finished basement, first floor, garage, porch and deck levels, setbacks, siltation control.

### 1.3 Lot grading types and concepts

| Type | Meaning | Toronto code (G1 p. 180) |
|---|---|---|
| Front-to-back (rear) | Whole lot drains to the rear swale or catch basin | R |
| Back-to-front (front) | Whole lot drains to the street | F |
| Split | Front half to street, rear half to rear swale; ridge near the rear of the house | FS (front split), BS (back split) |
| Walkout | Basement exits at the rear; ground drops away from the rear wall | WO |

Plain definitions of top of foundation, swale, minor and major systems are standard practice. The City definition of the dual drainage system is at G1 p. 87: the **minor system** (sewers, ditches) carries frequent storms; the **major system** (streets, swales, watercourses) carries the less frequent, high-intensity storms. Rear yard catch basins must not be treated as part of the major route (see 2.4).

### 1.4 Usual sheets

| Sheet | Scale | Content | Source |
|---|---|---|---|
| Lot grading plan / grading and drainage plan (site plan) | 1:100 to 1:250 | Section 1.2 | G1; Ottawa ToR in `site-plan-standards.md` |
| Master (overall) grading plan | 1:500 to 1:1000 [VERIFY] | Subdivision contours, road profiles, outlets, external drainage, stages | practice [VERIFY] |
| Storm drainage area plan | 1:500 to 1:1000 [VERIFY] | Catchments, areas in ha, runoff coefficient per catchment, flow routes. G1 p. 83 (Rational Method) says area and C are shown for each sub-area | G1 |
| Conceptual grading plan (Toronto application) | 1:100 or 1:250 | Prepared by a P.Eng. | `site-plan-standards.md` s. 2.1 |

Symbol conventions beyond G1 (arrow style, "x 85.20" spot style, contour line weights) are practice, not rule. No published City symbol sheet was found [VERIFY with Toronto Standard Drawings].

## 2. Grading criteria numbers

### 2.1 Toronto, subdivisions and site plans (G1 Chapter 5, read)

| Criterion | Value | Page |
|---|---|---|
| Rear yard average slope | **Not over 10%**, measured by one of: house rear to rear lot line; house rear to lowest rear swale invert; side lot line to side lot line. If over 10%, City requires a retaining wall | 184 |
| Swale longitudinal slope | **2% minimum, 5% maximum** | 185 |
| Swale depth | 150 mm minimum; 300 mm maximum in side yards; 400 mm maximum in rear yards | 185 |
| Swale side slope | 3:1 maximum (sod cannot be maintained steeper). Side slopes over 5%, or 2:1, not to be used | 185 |
| Swale velocity | Above 1.5 m/s needs erosion protection | 185 |
| Swale alignment change | Not more than 45 degrees, else extra catch basins | 185 |
| Rear swale length | 50 m maximum for lots under 15 m wide | 185 |
| Swale flow limits | Side yard: 0.5 ha or three backyards (lots 15 m or wider), whichever is less. Rear yard: 0.5 ha. Swale onto a road: 0.5 ha, above that an inlet is needed | 185 to 186 |
| Rear lot line to swale centre | 1 m maximum | 186 |
| Driveway slope | **2% minimum; 4% recommended maximum; 8% absolute maximum** (written engineer justification above 4%). Measured from back of a City-standard sidewalk. Reverse-grade driveways prohibited | 182, 186 |
| Boulevard | 2% to 4% within the right-of-way | 186 |
| Transition slopes | Slopes between 5% and 33% (3:1) not used "to maximize usable land" (read with the swale clause: 3:1 is the hard limit). Max vertical transition across a front or rear yard 1.2 m; walkout side yard 2.5 m; 3:1 slopes max 0.6 m high in rear yards, offset 0.6 m from the line; top of slope at the property line | 186 to 187 |
| Side access strip | 0.6 m flat at 2% on at least one side, plus 150 mm apron around buildings | 189 |
| Boundary | 0.5 m undisturbed flat strip at boundaries; no regrading of adjacent land without written consent | 189 to 190 |
| Side yard under 1.2 m between buildings | Clear stone, not topsoil and sod | 190 |
| Front yard catch basins | Not permitted | 188 |
| Rear catch basin offsets | Centreline 0.9 m to 1.5 m from rear lot line; lead 0.6 m from side lot line; frame set at the invert of the lowest swale; leads concrete encased | 188 |
| Parking lot ponding | 0.3 m maximum; catch basins in drive lanes | 188 to 189 |
| Independent drainage | Each lot drains independently; through-draining only where backs share corners, with drainage rights on title | 184 |

### 2.2 Toronto infill house permits (G3, read)

Side yards 1.5% minimum; swale 1.5% minimum, side slopes 33% maximum; front line to curb average 2% to 6%; rear yard 10% maximum unless existing grades are unchanged; no downspout connection to a sewer for lots of 15.24 m frontage or more without General Manager approval. Cites OBC 9.14.6.1 and Sewers By-law (ch. 681).

### 2.3 Other municipalities (snippets only, none opened) [VERIFY ALL]

| Municipality | Values from search snippets | Document |
|---|---|---|
| Vaughan | Driveway 2% to 8%; yards within 5.0 m of dwelling 2% to 5%; swales 2% to 5%; rear swale depth 150 to 300 mm; 3:1 maximum | Engineering Design Criteria (Dec 2020), Section 2.1 and 2.2 Lot Grading; Lot Grading Notes (Sept 2024) |
| Markham | Yard slope 2% to 5%; driveway minimum 2%; any 3:1 slope starts at least 5.0 m from rear wall | Design Criteria Section F-1 Lot Grading (Nov 2012, Rev. 3; may be superseded) |
| Mississauga | Driveway 2.0% to 8.0%; swale minimum 2.0% "where achievable" | Grading Plan Terms of Reference (Sept 2023) |
| Brampton | Document exists ("Residential Surface Drainage Lot Grading Guidelines"); no numbers retrieved | see list at end |
| Ottawa | Grading and Drainage Plan ToR exists (content list only in `site-plan-standards.md`); no slope numbers retrieved | |
| Hamilton | No slope numbers retrieved | |

Toronto's driveway 2% to 8% matches Vaughan and Mississauga, which supports a shared GTA default of 2% minimum yard and swale, 5% maximum, 8% driveway, 3:1 maximum embankment.

### 2.4 Ontario Building Code (G6, read)

- **9.14.6.1 Surface drainage:** "The building shall be located or the building site graded so that water will not accumulate at or near the building and will not adversely affect adjacent properties." Performance only. **The OBC gives no minimum percentage.**
- **9.12.3.2 Grading of backfill:** "Backfill shall be graded to prevent drainage towards the foundation after settling."
- **9.14.6.4 Catch basin:** where driveway runoff is likely to accumulate or enter a garage, a catch basin is required. **9.14.6.3** window wells drained to footing level. **9.14.6.5** downspouts per 9.26.18.2.
- A "typical" 5% for 1.5 m to 2 m away from the foundation is widely quoted in consultant guides but is not an OBC clause [VERIFY]. The current Code is O. Reg. 163/24 (2024 Building Code); O. Reg. 332/12 was revoked on 1 January 2025. Older text citing "OBC 9.14.6.1" matches the 2024 numbering.

### 2.5 Elevations relative to road and sewers (G1, read)

| Rule | Value | Page |
|---|---|---|
| Default minimum basement floor | **1.7 m below road centreline** at the service connection, when HGL is unknown | 181 |
| Sanitary sewer minimum cover | 2.75 m, centreline of road to obvert | about 63 (in sanitary chapter) [VERIFY page] |
| If standard depth impossible | Sanitary invert at least 0.9 to 1.5 m below the basement floor; basement slabs within 900 mm of the invert shown on profile and lot grading plans | same |
| HGL at new sanitary connection | Greater than 1.8 m below road crown; basement floor freeboard to HGL 1.0 m desirable, 0.5 m absolute minimum | 53 (Chapter 2, Sanitary Sewers) |
| Foundation drain connected to storm sewer | Basement floor at least 1 m above storm sewer obvert, preferably 150 mm above the 100-year HGL; above the 100-year flood elevation near an outfall; exemption needs the General Manager | about 150 [VERIFY page] |
| Sag or depression overflow | Water depth controlled to 0.15 m below finished floor or top of foundation | 94 to 95 |
| Major flow near buildings | "No part of the major system flow should be allowed on private property or close to the finished floor elevation of a building" | 94 |
| Basement windows | Not permitted on the side facing an overland route between houses | 94 |

### 2.6 Retaining walls and slopes

- G1 p. 187: wall built wholly on the upper property; **over 1 m exposed height** next to public space or a building access needs a building permit; walls **over 1000 mm** need guards (OBC 4.4.4.1) and a structural design **sealed by a P.Eng.** (cites OBC 1.3.1.1(1)(a)); no walls in the road allowance, and no wood walls if an encroachment is granted.
- OBC 9.3.2.9(4) (G6) requires preservative-treated wood in retaining walls over 1.2 m high that support ground critical to foundations. This is a durability rule, not a permit threshold.
- Sodded slope limit: 3:1 (G1 p. 185). Transition slope rules in 2.1.

### 2.7 Overland flow and major system (G1, read)

- Greenfield roads: depth of flow the lesser of **0 cm above crown** or water up to the ROW edge, local and collector (Table 17, pp. 92 to 93). The 2006 WWFM allowed 0.15 m and 0.10 m; use 2026.
- Maximum ponding on major routes: **0.3 m** over road and rear-yard catch basins (p. 129). No ponding in the road allowance in the 2-year storm.
- Child-safety depth-velocity limits (Table 18, p. 94): 0.80 m at 0.5 m/s; 0.32 m at 1.0 m/s; 0.21 m at 2.0 m/s; 0.09 m at 3.0 m/s.
- Routes: roadways, open channels, ditches, rear yards or swales in easement. Not pathways designed for pedestrians and cyclists (p. 94).
- WWFM s. 2.2.3.2: ponding in paved areas 0.3 m; in landscaped areas 0.9 m; if no accepted overland route exists, store the 2-year to 100-year volumes on site.

## 3. Stormwater management

### 3.1 Toronto requirements

| Item | Value | Source |
|---|---|---|
| Water balance | Retain on site "typically 5 mm" runoff; WWFM sets the allowable annual runoff at pre-development level, capped at 50% of annual rainfall. Table 3 gives allowable annual runoff as a share of precipitation, for example 31%, 38%, 49% for high-density residential (70% imperviousness) on soil groups AB, BC, CD; 23, 28, 37 for medium (50%); 15, 17, 25 for low (30%) | G2 s. 2.2.1.1, p. 7; Table 3 |
| **TGS v4 (current)** | Tier 1 WQ 1.1: retain "a minimum of 50% of the total average annual rainfall volume (or equivalent 5 mm from each rainfall event)", 80% TSS removal annual loading, peak flow control per WWFM [VERIFY: this wording was not found in the Tier 1 checklists, which say to meet the WWFM water balance, water quality and water quantity targets]. WQ 1.3 (on-site green infrastructure: green roof on 80% of available roof, or bioretention capturing 75% of hardscape runoff) is voluntary for applications from 2 June 2026 | G4 |
| TGS status | v4 in force since 1 May 2022; after Bill 98 (Royal Assent 2 June 2026), applications follow the "Interim Version 4" checklists. Check before encoding | https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/ |
| Quality | Long-term average 80% TSS removal, annual loading, post-development imperviousness. Not applicable to infill under 0.1 ha | G2 s. 2.2.2.1, p. 17, note (2) |
| Quantity (flood) | Follow TRCA flood flow criteria map; 100-year storm adopted as the protection level; sites under 2 ha may use the Rational Method | G2 s. 2.2.3.1 |
| Release rate | 100-year post-development release not to exceed 2-year pre-development rate or the receiving sewer capacity, whichever is less. If pre-development imperviousness is over 50%, pre-development C is capped at 0.5 | G1 pp. 102 to 103 |
| Erosion control | Rouge tributaries: 30 mm for 24 h or 33 mm for 48 h detention. Large blocks over 5 ha near watercourses: Erosion Analysis Report. Otherwise "typically" **25 mm detained and released over at least 24 h**. Infill under 2 ha: detention normally not required if 5 mm retention is achieved | G2 s. 2.2.3.3, pp. 22 to 23 |
| Small design storm context | Storms of 5 mm or less give about 50% of annual rainfall volume; 20 mm or less about 90% (used for cash-in-lieu) | G2 pp. 7, cash-in-lieu section |
| Currency | The 2026 criteria still point to the 2006 WWFM for water balance (G1 pp. 85 to 86) and require an SWM report (p. 103) | G1 |

### 3.2 Runoff methods and IDF

- **Rational:** Q = 2.78 C I A (L/s; A in ha; I in mm/h). Not accepted above 40 ha where "storage, flooding, storm water quality and design of watercourses is involved" (G1 p. 99; p. 83 says the method is acceptable only under 40 ha and not for dual drainage).
- **Toronto IDF (G1 Table 20, p. 100; same in G2):** I = A T^C, T in hours; "use 10 minutes inlet time or initial time of concentration" (p. 100).

| Return period (yr) | A | C | I at 10 min (mm/h, computed) |
|---|---|---|---|
| 2 | 21.8 | -0.78 | about 88 |
| 5 | 32.0 | -0.79 | about 132 |
| 10 | 38.7 | -0.80 | about 162 |
| 25 | 45.2 | -0.80 | about 190 |
| 50 | 53.5 | -0.80 | about 224 |
| 100 | 59.7 | -0.80 | about 250 |

- **Runoff coefficients, 2026 (G1 Table 21, p. 102):** forest 0.10 to 0.25; parks 0.25; single family 0.65; semi-detached 0.70; townhouse 0.75; apartments 0.75 to 0.85; industrial 0.85; commercial 0.90; institutional 0.75; dense paved 0.90; roofs and asphalt 0.90; green roof 0.25 (non-saturated) or 0.85 (saturated); permeable pavement 0.15 to 0.25. Weighted by area for mixed use. The 2006 WWFM had single family 0.5, semi 0.6, townhouse 0.65 (G2 p. 30, cash-in-lieu formula). Use 2026 for design.
- **SCS curve number:** not mandated in the Toronto documents read (Rational for under 2 ha; modelling above). Typical CN by hydrologic soil group is textbook content [VERIFY source before encoding].
- **MTO IDF Curve Lookup tool:** exists for any location; URL and parameters not verified from this sandbox [VERIFY]. For Toronto sites use G1 Table 20. ECCC's IDF files are the underlying data [VERIFY URL].

### 3.3 Provincial manuals

- **MOE 2003 SWM Planning and Design Manual (G5, read):** "Enhanced" protection = long-term 80% suspended solids removal. Table 3.2 storage volumes in m3/ha for 35%, 55%, 70%, 85% impervious:

| Enhanced (80% TSS) facility | 35% | 55% | 70% | 85% |
|---|---|---|---|---|
| Infiltration | 25 | 30 | 35 | 40 |
| Wetland | 80 | 105 | 120 | 140 |
| Hybrid wet pond/wetland | 110 | 150 | 175 | 195 |
| Wet pond | 140 | 190 | 225 | 250 |

  Values assume 24 h drawdown; in wet facilities **40 m3/ha is extended detention**, the rest permanent pool. Interpolate between imperviousness levels; extrapolate below 35%. Normal (70%) and Basic (60%) levels have smaller volumes (Table 3.2). Peak flows: post must not exceed pre for 2 to 100 year storms.
- **MECP LID Stormwater Management Guidance Manual:** a draft dated January 2022 (ERO 019-4971) sets a runoff volume control target of the **90th percentile precipitation event** (snippet). Whether a final edition is published is unconfirmed [VERIFY]. https://ero.ontario.ca/notice/019-4971
- **Pond block sizing:** no City or TRCA area rule of thumb was found [VERIFY]. A first-cut block area = storage volume (Table 3.2, per ha of catchment) divided by an average active depth, plus forebay, access (4 m wide, 15% maximum slope per S17), 3 m planting buffer and 5:1 or 3:1 side slopes. Treat as sizing, not a rule. TRCA/CVC LID guide and STEP planning tools: blocked, see list.

## 4. Water balance

- **Meaning.** Precipitation = evapotranspiration + runoff + infiltration. Municipalities and conservation authorities want post-development infiltration (and so baseflow and recharge) kept near pre-development levels. G5 s. 3.2: reductions in infiltration from paving "should be infiltrated" through SWM practices where the loss is significant.
- **Thornthwaite-Mather (G5 s. 3.2.2):** needs monthly or daily precipitation, temperature, latitude, vegetation type and soil type, plus tables for heat index, potential evapotranspiration, soil water holding capacity and moisture retention. Output is water surplus; infiltration factors split the surplus into infiltration and runoff.
- **Infiltration factor** is the sum of three terms (MOE 1995, quoted in G5 Table 3.1 notes):

| Component | Class | Factor |
|---|---|---|
| Topography | Flat (under 0.6 m/km) | 0.3 |
| | Rolling (2.8 to 3.8 m/km) | 0.2 |
| | Hilly (28 to 47 m/km) | 0.1 |
| Soils | Tight impervious clay | 0.1 |
| | Medium clay and loam | 0.2 |
| | Open sandy loam | 0.4 |
| Cover | Cultivated | 0.1 |
| | Woodland | 0.2 |

  Cover values for lawn and bare ground were not captured [VERIFY]. G5 Table 3.1 (940 mm precipitation, latitude 45 degrees, rolling land) gives annual infiltration: pasture on fine sand 307 mm (WHC 100 mm, group A), silt loam 217 mm, clay 179 mm; mature forest on fine sand 315 mm; urban lawn on fine sand 276 mm (the worked example uses 276 mm for lawns). Worked example: 10 ha pasture on fine sand at 307 mm gives 30,700 m3; with 35% impervious and 6.5 ha lawn at 276 mm gives 17,940 m3; deficit 12,760 m3. This is the pre/post infiltration target logic.
- **Targets in practice:** Toronto: 5 mm per event or pre-development annual runoff (section 3.1). TRCA and CVC water balance policies, and the Credit Valley/TRCA LID guide (2010) treatment of volume control, were not reachable [VERIFY].
- **Feature-based water balance** (wetlands, watercourses): evaluates whether a wetland or stream feature keeps its hydroperiod and baseflow, using catchment-scale pre/post comparison and monitoring. Authority guidance (TRCA, CVC, CA planning policies) was blocked [VERIFY]. O. Reg. 41/24 prohibits development within **30 m of a wetland** (s. 2(3)) and sets valley limits with a 15 m allowance (s. 2(1)); see `engineering-standards.md` section 4.
- Plot should model a simple version: per-surface runoff depth for a 5 mm event, infiltration factor by soil class, and flag when retained volume falls short of the target.

## 5. Regulations touching grading

| Regime | Rule | Source |
|---|---|---|
| Conservation Authorities Act s. 28, O. Reg. 41/24 | "Development activity" includes "(c) site grading" and "(d) the temporary or permanent placing, dumping or removal of any material". Prohibited in hazardous lands, wetlands, river or stream valleys and Great Lakes hazard areas without a permit. Valley limit: stable top of bank plus 15 m; wetland 30 m | G7, O. Reg. 41/24 s. 1(1); CAA s. 28(1) para 2 |
| Municipal Act, 2001 s. 142 (local municipalities); City of Toronto Act, 2006 s. 105 (Toronto) | May prohibit or regulate placing of fill, removal of topsoil, alteration of grade; require permits and plans on grading. **Exempt:** grading imposed as a condition of site plan, plan of subdivision or consent approval, or required by those agreements (s. 142(5)(b); COTA s. 105 equivalent) | G9 |
| Toronto Municipal Code | Ch. 658 Ravine and Natural Feature Protection: permit for tree work, fill or grade alteration in protected areas (S12). Ch. 813 Trees (S13). Ch. 681 Sewers (storm water drainage s. 681-11S; downspouts s. 681-11S(2),(3) G11). A general Toronto site alteration or fill by-law chapter number was **not found** [VERIFY] | S12, S13, G11 |
| O. Reg. 406/19 | Registry notice before removing excess soil where, among other triggers, the project area is in an area of settlement and **2,000 m3 or more** will be removed, unless the whole area is residential, institutional, parkland or agricultural use (s. 8(1.1) para 2); requires an assessment of past uses by a qualified person (s. 11), and tracking. Reuse sites receiving 10,000 m3 or more have their own duties (s. 19). Dry soil movements of 5 m3 or less are exempt from tracking (s. 29(5)) | G8 (some amendments to O. Reg. 235/25 apply) |
| OBC | Section 2.4 above | G6 |
| ESC guideline | TRCA 2019, "Erosion and Sediment Control Guideline for Urban Construction", the GGH update of the 2006 guideline; municipalities cite the 2019 edition. Toronto requires a Sediment and Erosion Control plan and permit (G2, construction-phase section, near line 1379 of the extracted text) [VERIFY section number] | Snippet [VERIFY]; G2 |
| Professional Engineers Act s. 12(1) | No person may practise professional engineering without a licence. Practice includes evaluating, designing and advising where public welfare, property or the environment is at stake (s. 1) | G10 |
| Seals | Toronto and Ottawa ToRs require P.Eng. seals on grading and servicing; the OLS seals the topographic survey (`site-plan-standards.md`). Plot must show only an empty seal box | |

**Why cut and fill balance matters.** Under O. Reg. 406/19 every cubic metre exported becomes excess soil with tracking, testing and reuse-site rules, and large exports in settlement areas trigger Registry filing and past-use assessment. Site-plan and subdivision grading is exempt from the fill by-law (s. 142(5)(b)) but not from O. Reg. 406/19 or O. Reg. 41/24. Minimizing export saves cost and compliance steps.

## 6. What Plot can compute

### 6.1 Computable from a terrain surface and a layout

| Check | Rule and value | Source |
|---|---|---|
| Lot drainage type (F, FS, BS, WO, R) | Classify from fall direction of surface relative to house and street | G1 p. 180 |
| Rear yard average slope | Under or equal 10% by the three G1 methods | G1 p. 184 |
| Swale slope | 2% to 5% (Toronto subdivision/site plan); 1.5% infill | G1 p. 185; G3 |
| Swale depth | 150 to 300 mm side, 400 mm rear | G1 p. 185 |
| Embankment slope | At most 3:1 | G1 p. 185 |
| Swale length and catchment | Rear swale 50 m maximum for lots under 15 m; 0.5 ha catchment | G1 pp. 185 to 186 |
| Swale direction change | 45 degrees maximum | G1 p. 185 |
| Driveway grade | 2% min, 4% recommended, 8% max | G1 p. 186 |
| Yard and side slopes at house | Fall away from walls; 0.6 m flat access strip at 2%; 150 mm apron | G1 p. 189 |
| Max vertical transition | 1.2 m front or rear; 2.5 m walkout side; 0.6 m high 3:1 | G1 pp. 186 to 187 |
| Boulevard slope | 2% to 4% | G1 p. 186 |
| Minimum basement floor | Road centreline elevation minus 1.7 m (default) | G1 p. 181 |
| Sag overflow elevation | At least 0.15 m below FFE or top of foundation | G1 pp. 94 to 95 |
| Retaining wall flags | Height over 1.0 m (permit, guard, P.Eng.) | G1 p. 187 |
| Road and sewer slopes | See `engineering-standards.md` section 2 | S4 |
| Parking lot ponding | 0.3 m maximum | G1 p. 189 |
| Rational peak flow | Q = 2.78 C I A with Toronto IDF and Table 21 C | G1 pp. 99, 100, 102 |
| Release rate and storage | 100-year post to 2-year pre, C capped at 0.5; storage by modified Rational | G1 p. 102 |
| Quality storage | Table 3.2 m3/ha by imperviousness | G5 |
| 5 mm retention volume | 0.005 m x impervious area, compared to provided storage | G4 |
| Water balance infiltration | Thornthwaite-style annual or factor method | G5 |
| Cut and fill volumes | Terrain minus proposed grade, grid method; excess soil 2,000 m3 flag | G8 |
| CA regulated limits | Buffer geometry from provided layers: 15 m and 30 m allowances | G7 |
| Flow path and depression analysis | Overland routes and sags from the proposed surface | method |

### 6.2 Needs an engineer's judgement

- Whether through-drainage, shared swales or an overland route are acceptable, and written adjacent-owner consent.
- Soil infiltration capacity, groundwater, and the real feasibility of LID.
- HGL at connection, sewer capacity and surcharge risk; downstream overland route adequacy.
- Erosion Analysis Report outcomes, TRCA flood flow targets, stable slope and geotechnical setbacks.
- Retaining wall design, tie-backs, drainage ports; sealing.
- Exemptions (driveway over 4%, depths beyond limits), deviations approved by the General Manager.
- Variations with each municipality's current criteria and any site-specific conditions.

## 7. Documents the maintainer should download

1. **MOE 2003 SWM Planning and Design Manual, full PDF** (only chapter 3 HTML was read; chapters 4 to 6 and the appendices hold facility design): https://www.ontario.ca/document/stormwater-management-planning-and-design-manual-0 . The PDF path on ontario.ca returned 403.
2. **MECP LID Stormwater Management Guidance Manual** (draft 2022; check for a final): https://ero.ontario.ca/public/2022-01/Draft%20LID%20Stormwater%20Management%20Guidance%20Manual%202022.pdf and https://ero.ontario.ca/notice/019-4971 (blocked).
3. **TRCA/CVC Low Impact Development SWM Planning and Design Guide (2010)** and the **STEP** pages (https://sustainabletechnologies.ca; blocked). Also CVC's guide (cvc.ca did not resolve).
4. **TRCA 2019 Erosion and Sediment Control Guideline for Urban Construction**: https://sustainabletechnologies.ca/app/uploads/2020/01/ESC-Guide-for-Urban-Construction_FINAL.pdf (blocked).
5. **MOE 1995 Hydrogeological Technical Information Requirements for Land Development Applications**: for the full infiltration factor table including lawn and bare ground (no URL found).
6. **Toronto Lot Grading Criteria for Infill Housing** (named on G3 but not linked; ask Toronto Building), **Reverse Slope Driveway Guidelines** (G1 Appendix F, p. 225, same PDF as G1, free, not read), and **Toronto Green Standard v4 / Interim v4 checklists**: https://www.toronto.ca/wp-content/uploads/2022/04/8ff6-TGS-Version-4fApril142022.pdf
7. **Toronto Green Infrastructure Standards and Green Streets Technical Guidelines** (named in WQ 1.2, URLs not found).
8. **TRCA Flood Flow Criteria Map and Erosion Analysis Terms of Reference** (WWFM Appendices C.1 and E.2; the appendix text is in G2 but TRCA's current editions are not).
9. **Vaughan** Section 2.1 Subdivision Grading Control Plans, Section 2.2 Individual Lot Grading Plans, Lot Grading Notes (Sept 2024): https://www.Vaughan.ca/sites/default/files/Section%202.2%20Lot%20Grading%20-%20Individual%20Lot%20Grading%20Plans.pdf ; https://www.Vaughan.ca/sites/default/files/Section%202.1%20Lot%20Grading%20-%20Subdivision%20Grading%20Control%20Plans.pdf ; https://vaughan.ca/sites/default/files/2024-10/Lot%20Grading%20Notes%20-%20revised%20on%20Sept%202024.pdf
10. **Mississauga** Grading Plan Terms of Reference: https://www.mississauga.ca/wp-content/uploads/2023/09/Grading-Plan-Terms-of-Reference.pdf ; Subdivision Design Requirements https://www.mississauga.ca/wp-content/uploads/2020/08/17110706/Section-2-Subdivision-Design-Requirements-1.pdf
11. **Markham** Section F Lot Grading: the search hit sits on a museum domain, https://www.markhammuseum.ca/sites/default/files/2025-10/F%20-%20Lot%20Grading.pdf ; get the current edition from markham.ca.
12. **Brampton** Residential Surface Drainage Lot Grading Guidelines: https://www1.brampton.ca/EN/residents/Roads-and-Traffic/Permits-and-Applications/Documents/Residential Surface Drainage Lot Grading Guidelines.pdf ; Site Alteration By-law and applicant guide (brampton.ca).
13. **Ottawa** Grading and Drainage Plan ToR: https://documents.ottawa.ca/sites/documents/files/grading_drainage_plan_tor_en.pdf ; Ottawa Sewer Design Guidelines (no URL).
14. **Hamilton** Comprehensive Development Guidelines (URL in `engineering-standards.md` item 11) and Hamilton Site Servicing and Green Standards: https://hamilton.ca/sites/default/files/2025-02/pedpolicies-green-standards-guidelines-site-servicing.pdf
15. **Oakville** Building and Development Engineering Guidelines (URL in `engineering-standards.md` item 10).
16. **MTO IDF Curve Lookup** and ECCC IDF data: find from ontario.ca/mto pages; not verified.
17. **TAC Geometric Design Guide** (paywalled, see `engineering-standards.md`); **CSA and OPSD standard drawings** (OPSD 351.010 upgrade driveway, OPSD 400.020 and 400.070 frames): Ontario Provincial Standards, paywalled for some volumes [VERIFY].
18. **Toronto site alteration and fill provisions**: no general chapter found; ask Toronto Building or Legal. Also Municipal Code ch. 629 Property Standards (fences, retaining walls), URL pattern https://www.toronto.ca/legdocs/municode/1184_629.pdf [assumed from ch. 681 and 658, VERIFY].
