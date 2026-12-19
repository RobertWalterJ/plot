# Topographic surveys in Ontario: what Plot should import

Research date: 2026-12-19. Scope: reading a topographic survey to build an existing-ground surface. Grading, drainage and stormwater rules are covered elsewhere. Already covered, not repeated: plan-of-survey and R-plan content, O. Reg. 216/10 s. 14(2) accuracy, Toronto CADD manual, parser libraries (`open-source-survey.md` s. 3), Ottawa example drawing set.

Tags: **[READ]** read directly this session. **[SNIPPET]** from a search result excerpt only. **[VERIFY]** not confirmed. **[PRACTICE]** common practice, not a rule. **[ASSUMPTION]** a design choice for Plot.

Access limits: ontario.ca/laws pages returned a script shell or 403, so statute text below is from search excerpts. toronto.ca was readable. Not reachable: aols.org, mississauga.ca, hamilton.ca, documents.ottawa.ca, open.canada.ca, data.ontario.ca, download-telecharger.services.geo.ca. Mississauga, Hamilton, Ottawa, Brampton and Vaughan statements are from excerpts or from earlier supplied documents.

## 1. What the documents are, who prepares them, what municipalities ask for

| Product | What it is | Who | Source |
|---|---|---|---|
| Topographic survey (topo) | Measured existing ground and features: spot elevations, contours, structures, services, trees. Boundary is often shown but may be compiled, not surveyed. | No statutory monopoly found. See below. | Toronto Application Support Material ToR (free) [READ] |
| Plan of survey (boundary) | Legal boundary, monuments, easements, encroachments, signed and sealed. | Ontario Land Surveyor (OLS) only | Toronto ToR: "stamp and initials of an Ontario land surveyor" [READ] |
| Surveyor's real property report (SRPR) | Plan of survey plus building and fence locations relative to the boundary, for real estate. | OLS | Ottawa: SRPR and topographic plan called "similar products" [SNIPPET, VERIFY] |
| Reference plan (R-plan) | Deposited plan describing parts of a parcel. | OLS | See `ontario-plans-of-subdivision-and-survey.md` s. 5 |

**Who may prepare a topo.** The Surveyors Act defines the "practice of cadastral surveying" as measurement of land to "determine, locate, define, describe, establish, or re-establish a boundary" [SNIPPET]. The AOLS says only its licensed members may do cadastral (boundary) surveys [SNIPPET, https://www.aols.org/membership/branches-of-professional-surveying/cadastral-surveying, free]. A purely elevation survey is not cadastral, so an OLS is not legally required to measure heights. Practically, municipalities want the boundary certified, so the common product is an OLS-signed combined boundary and topographic survey. Mississauga's grading plan terms say the plan may be prepared by an engineer or an OLS, and lands outside a development agreement need OLS or engineer certification (index 2-1, 12-1) [SNIPPET, https://www.mississauga.ca/wp-content/uploads/2023/09/Grading-Plan-Terms-of-Reference.pdf, free, VERIFY]. O. Reg. 216/10 s. 24 sets standards when topographic information appears on an OLS survey: positions "determined by measurements at the intervals that the complexity of the topographic information demands" [SNIPPET, https://www.ontario.ca/laws/regulation/100216, free]. **Plot must not claim a topo is legally certified. Treat the sealing OLS or engineer as metadata.**

**Toronto** [READ, https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/application-support-material-terms-of-reference/, free]. The City's checklist lists "Boundary Plan of Survey" and "Topographic Survey" as required for all applications [SNIPPET, https://www.toronto.ca/wp-content/uploads/2025/02/9491-city-planning-application-checklist.pdf]. The Boundary Plan of Survey ToR requires:
- spot elevations "along the boundary of the site and in adjacent public boulevards";
- regulated trees on the site and on adjacent properties within 6 m of the property line (12 m in ravine-regulated areas);
- above- and below-grade utilities and hydrants within 5 m (site plan only);
- easements, widenings, existing construction with distances to lot lines.

The Conceptual Grading Plan uses the topo as base and asks for a benchmark description with its geodetic elevation. The draft plan ToR asks for "existing contours or elevations as may be required to determine the grade of the highways and the drainage", boundaries certified by an OLS, wooded areas within or adjacent, and NAD83 CSRS coordinates (at least four corners, tabulated). The hydrology ToR cites CGVD28 Pre-78 Adj. for borehole elevations. The ToR's Topographic Survey section (read in the 2026-12-19 verification) lists "Contour lines showing variations of 300 mm in ground elevations" and "Spot elevations (Canadian Geodetic Datum) for significant features and along the boundary of the site and in adjacent public boulevards", with no spot spacing, no layer names and no adjacent-lands distance; trees are only those "to be preserved", with grade (site plan only). The 6 m and 12 m tree distances above belong to the Boundary Plan of Survey ToR. The Conceptual Grading Plan ToR (zoning by-law amendments, effective 2 January 2025) asks for "existing/proposed elevations at 6 metre intervals along property lines, driveways, sidewalks, walkways and other paved areas"; see `rulesets/OPEN_QUESTIONS.md` G20.

**Other municipalities.** Mississauga: grading plans must show enough adjacent elevations to show existing drainage patterns; no distance found [SNIPPET, VERIFY]. Hamilton publishes a "survey plan" guideline (https://www.hamilton.ca/sites/default/files/2026-02/pedguidelines-survey-plan-ph1proposed.pdf) [SNIPPET, not read]. Ottawa: Plan of Survey Terms of Reference, https://documents.ottawa.ca/sites/documents/files/plan_survey_tor_en.pdf [not read]; its example drawing set shows a bench mark box and the note that elevations "are related to geodetic datum" (`ontario-plans-of-subdivision-and-survey.md` s. C). Brampton draft drawing standards were read earlier (same file, s. A). Vaughan: nothing found.

## 2. What a topo shows

### 2.1 Datums

- **Vertical.** Ontario adopted CGVD2013 as the official geodetic vertical datum (GO-ITS 544) with a five-year transition; CGVD28 stays accepted for existing and legacy projects and becomes historical (not accepted) five years after GO-ITS 544TES v1.0 (approved 2024-02-29) became official, about February 2029, and legacy data is transformed with the HTv2.0 method [READ in the 2026-12-19 verification, https://www.ontario.ca/page/go-its-544tes-cgvd2013-official-geodetic-vertical-datum-ontario, free]. The standard binds Ontario public service ministries and parties submitting data to them; municipalities need not comply individually unless they submit data to those ministries (2.5.2). **Toronto still specifies CGVD28 Pre-1978 Adjustment** for its integrated survey and geodetic network [READ, Engineering Survey Standards for Consultants, May 2024, Ch. 1 "Integrated Survey" and "Geodetic Control Network", https://www.toronto.ca/wp-content/uploads/2024/06/8f25-ecs-specs-surveys-engsrv-survey-standards-for-consultatns-May2024.pdf, free]. Do not assume a Toronto topo is CGVD2013.
- **CGVD28 to CGVD2013 shift.** Not a constant. In southern Ontario CGVD2013 heights are lower than CGVD28. A New Brunswick presentation gave about -0.42 m for Toronto as a preliminary value, sign convention unchecked [SNIPPET, https://www.pxw1.snb.ca/snb7001/e/PDF/presentationANBL-e.pdf, VERIFY]. An NRCan station report for a Cobourg benchmark shows CGVD28 79.917 m against CGVD2013 79.568 m, a difference of 0.349 m [SNIPPET, https://webapp.geod.nrcan.gc.ca/geod/data-donnees/station/report-rapport.php?id=71U019]. Expect a few tenths of a metre, varying by location. The official conversion is NRCan's gridded height-difference (HT2) tools [SNIPPET, GO-ITS 542]. Plot should convert only with a published grid or the user's stated offset, never a guessed constant.
- **Benchmarks.** Toronto: geodetic benchmark (GBM) and horizontal control monument values come from the NRCan/MTO COSINE database or the City; levelling starts and ends on GBMs, Class 2, closure 8 mm x sqrt(km), sights to 0.001 m [READ, Toronto standards Ch. 1 and Appendix A]. Deliverables list "geodetic bench marks and their COSINE sheets". Temporary benchmarks (TBM) are described and recorded.
- **Horizontal.** Toronto: MTM Zone 10, central meridian -79.5, scale 0.9999, false easting 304 800 m. The 2024 standard states NAD27 as horizontal datum and says it must supply NAD83 "when legislated by the Province of Ontario" [READ]; it does not name NAD83 (CSRS). An earlier version of this note assumed NAD83 (CSRS) / MTM 10 from a web snippet of the City's data catalogue; that is not in the standard and is not to be assumed for a Toronto engineering survey. GO-ITS 541TES makes NAD83 (CSRS) the Ontario horizontal datum, so a newer survey may use it. Read the datum from each file. Elsewhere: MTM zones 8 to 10 across the GTA, or UTM Zone 17 (Ottawa example) [PRACTICE]. A mixed NAD27/NAD83 file shifts position by tens of metres in Ontario [ASSUMPTION: check magnitude].

### 2.2 Content checklist

| Feature | What is normally shown | Notes |
|---|---|---|
| Spot elevations | Grid or along features: curb, edge of pavement, building corners, grade at walls, property line, swales | Toronto requires boundary and adjacent boulevard spots [READ]. Typical grid 10 to 20 m on open ground, tighter on slopes [PRACTICE, VERIFY]. |
| Contours | 0.25 m, 0.5 m or 1.0 m interval, major every 5th | [PRACTICE]; interval by project, not rule. Contours are derived from the TIN and are never the source of truth. |
| Slopes | Top of slope (TOS), toe of slope, top of bank (TOB) | TOB for valley and conservation authority work. |
| Breaklines | Curb, gutter, edge of pavement, ditch, swale, wall tops and bottoms | Toronto codes them with line connectivity (s. 3). |
| Buildings | Footprint, door sills, roof ridge and eave, floor (FFE) and top of foundation wall (TFW) | |
| Hard surfaces | Driveways, walks, steps, curb depressions | Toronto Appendix J shows catch basin and curb pick-up. |
| Structures | Catch basins, manholes, hydrants, valves with rim and invert elevations; utility poles, guy wires | Toronto gives rim elevation and inverts per structure; depth reports are CSV [READ, App. H]. |
| Trees | Location, DBH, species, drip line or canopy | Toronto: protected tree is 30 cm or larger DBH (earlier research); survey trees within 6 m of the line on adjacent property [READ]. |
| Fences, walls | Line plus top and bottom wall elevations (TW/BW) | |
| Adjacent lands | Elevations across the boundary: Toronto requires boulevard spots; 6 m for trees; Mississauga "sufficient" [SNIPPET]. Many consultants take 15 to 30 m [PRACTICE, VERIFY]. | |
| Water | Water edge, water level with date, top of bank, floodline | Floodlines usually come from a conservation authority, not the survey. |

**Accuracy.** O. Reg. 216/10 s. 14(2) requires coordinates at 95 percent confidence of 0.05 m in urban areas (already covered). It does not set a spot-height standard. Toronto requires levelling closure of 8 mm x sqrt(km) for control only [READ]. Typical engineering topo heights are +/-0.02 to 0.03 m on hard surfaces and 0.05 to 0.10 m on grass [PRACTICE, VERIFY].

**Abbreviations** [PRACTICE unless noted]: TC top of curb, BC bottom of curb or back of curb (confirm per drawing), TG top of grate, INV invert, FFE finished floor elevation, TFW top of foundation wall, BW/TW bottom and top of wall, CB catch basin, MH manhole, FH fire hydrant, HP high point, LP low point, TOS/TOB top of slope or bank, EP edge of pavement, CL centreline, UP utility pole, GBM/TBM. Toronto's own list is a numeric feature-code table that consultants must obtain from Engineering Surveys [READ].

## 3. Deliverable formats and how heights are stored

**Toronto's required deliverable set** [READ, Ch. 4 "Deliverables"]: 3D DGN, 2D DGN, elevation DGN (heights written as text), InRoads DTM, InRoads ALG, an ASCII point file (comma delimited: point number, northing, easting, elevation, feature code), a CSV utilities depth report, GNSS raw file and traverse report. Point numbers: HCMs by station number, control 100/200/300 series, topographic features from 1000. Feature coding is numeric with dots: `242.2.1` = feature 242 (curb, bottom at gutter), line 2 (right side), control code 1 (start of breakline); other control codes include PC and PT (`.3`, `.4`) for curves. A feature code list is supplied by the City, not public.

**Consultant files** are usually DWG, sometimes DXF, plus PDF, sometimes CSV and LandXML. Examples of how heights appear [PRACTICE, from common survey and civil CAD output; layer names vary by firm, VERIFY against real files]:

| Encoding | Typical layers or fields | Reading rule |
|---|---|---|
| 3D POINT entities (z in group code 30) | `SPOT`, `SPOT-ELEV`, `TOPO-PTS`, `V-NODE`, `C-TOPO-SPOT` (AIA/NCS style) | Best case. |
| Civil 3D points exported as POINT with attached label | `COGO-POINTS`, `CGPT`, `POINTS` | Elevation may be in z or only in label text. |
| INSERT blocks with attributes (ATTRIB: ELEV, DESC, PT_NO) | `SPOT-ELEV`, `TOPO-SPOTS`, `SPOTHT` | Parser must read ATTRIB (the shipped `dxf-parser` does not, see `open-source-survey.md`). |
| TEXT or MTEXT near a small cross or point, z = 0 | `SPOT-TEXT`, `ELEV-TXT`, `TOPO-TEXT` | The weakest case. Needs pairing by proximity. |
| 3D POLYLINE or LWPOLYLINE with per-vertex z | `BRKLN`, `CURB`, `EP`, `TOP-OF-BANK`, `SWALE`, `WALL` | Breakline. Keep vertex z, not the LWPOLYLINE `elevation`. |
| Contours as LWPOLYLINE with `elevation` (code 38) or 3D polylines at constant z | `CONT`, `CONTOUR-MAJOR`, `CONTOUR-MINOR`, `C-TOPO-MAJR`, `C-TOPO-MINR` | Use for fallback only. Major contours are often labelled. |
| 3DFACE or POLYFACE mesh | `TIN`, `SURFACE`, `DTM`, `C-TOPO-TIN` | Existing TIN. Use directly, check for outer slivers. |

Other formats: **LandXML** (`<Surfaces><Surface><Definition surfType="TIN"><Pnts><P id="1">N E Z</P>` then `<Faces><F>`; note northing first, and `<Breaklines>` for constrained edges; check `<Units>` and `<CoordinateSystem>`) [PRACTICE, schema at landxml.org, free]. **PNEZD CSV** (point, northing, easting, elevation, description), also PENZD and XYZ variants; no header, no CRS. **PDF**: vector PDFs carry elevation text with coordinates; scans need OCR (see `open-source-survey.md`).

Descriptions in CSV are the main semantic source: `TC`, `BC`, `EP`, `CB`, `MH`, `FFE`, `TFW`, `BW`, `TW`, `TOS`, `TOB`, `TREE`, `HYD`, `UP`, or numeric codes with a legend.

## 4. Quality issues an importer should detect

1. **Mixed or unstated vertical datum.** Look for notes such as "CGVD28", "CGVD2013", "geodetic", "assumed", "benchmark", or a bench mark box. Warn if none.
2. **Local assumed datum.** Elevations near 100.00 or 0.00 with the site obviously at 75 to 300 m above sea level (southern Ontario land is about 74 m on Lake Ontario to over 400 m at the escarpment) suggest an assumed benchmark. Flag when the median z is outside a plausible range for the location, or all z lie in 99 to 101.
3. **Units.** Millimetres or feet in a metric project. Check `$INSUNITS` and `$MEASUREMENT` in the DXF header, LandXML `<Units>`, and plausibility (building footprint 100 times too large or small). A median z near 250 with coordinates in feet-sized magnitudes is a hint.
4. **Horizontal CRS.** Easting 304 800 at the MTM 10 central meridian, northing near 4.83 million, UTM 17 eastings 600 000 to 700 000 in Toronto, or a local grid starting at 0,0. Detect MTM 10 versus UTM versus local, and warn on local.
5. **Elevation text not linked to points.** z = 0 on all points while TEXT holds numbers. Pair by nearest point within a tolerance and report unpaired text.
6. **Missing contours or sparse spots.** Contours only, no spot points; points but no breaklines; gaps over 30 m inside the site.
7. **Outliers.** Single z more than a set threshold above neighbours (spike), z = 0 or 999 or -9999, duplicate XY with different z, points far from the site (stray origin points).
8. **Mixed layers of proposed and existing.** Layers named `PROP-`, `NEW-`, `DESIGN` should be excluded by default.
9. **Contours versus points disagree.** Compare TIN elevation at contour vertices.
10. **TIN faults.** Long thin triangles at the hull, triangles over buildings or water; clip the TIN to the survey hull.

## 5. Open elevation data as fallback

| Source | Accuracy | Licence and access |
|---|---|---|
| NRCan HRDEM (1 m and 2 m, COG, CGVD2013) | Federal lidar guideline: RMSEz 10 cm or less on non-vegetated ground at acquisition, about 19.6 cm at 95 percent, about 30 cm in vegetation [SNIPPET, https://natural-resources.canada.ca/science-data/science-research/natural-hazards/flood-mapping/federal-airborne-lidar-data-acquisition-guideline]. HRDEM Edition 1.5 (2022-10-13) specification not read [VERIFY]. | Open Government Licence Canada; free. Bucket and CORS noted in `open-source-survey.md` s. 4. |
| Ontario Digital Terrain Model (Lidar-Derived), 2014 to 2019 data range | No published RMSE found in any excerpt [VERIFY in metadata and project reports] | Open Government Licence Ontario; free; data.ontario.ca [SNIPPET] |
| Ontario Provincial DEM (30 m) | Planning-scale only | Free [SNIPPET, https://www.publicdocs.mnr.gov.on.ca/mirb/PDEM_MethodsProcesses-TechnicalReport.docx] |
| City of Toronto contours / elevation data | Not open. Topographic mapping and elevation data are sold; the City's open-data licence is OGL-Ontario 1.0 [SNIPPET, https://www.toronto.ca/city-government/data-research-maps/maps/purchase-maps-data/]. Older 1 m and 10 m contours exist at the University of Toronto and Waterloo libraries (open for contours; other GTA surface layers are university-restricted) [SNIPPET, https://mdl.library.utoronto.ca/collections/geospatial-data/greater-toronto-area-surface-data-dem-tin-contours-break-lines-and-hulls]. | See links. Vintage and licence unverified. |

**Comparison.** Lidar bare earth at 10 to 20 cm is fine for catchment, slope and early layout. It misses curbs, swales under 0.3 m, walls and buildings (a bare-earth model smooths them), and it may be 5 to 15 years old. A topo is typically 2 to 5 cm on hard surfaces. **Plot should label lidar surfaces "planning only, not for grading design" and block export of grades from them without a user override.**

## 6. What Plot should read and check

**Import rules**
1. Accept DXF, DWG (via conversion, prompt the user), LandXML, CSV PNEZD, PDF (vector only, OCR as opt-in). Read POINT, 3D and LWPOLYLINE per-vertex z, 3DFACE, INSERT with ATTRIB, TEXT and MTEXT.
2. Read the DXF header for `$INSUNITS`, `$MEASUREMENT`, extents. Read LandXML `<Units>` and `<CoordinateSystem>`.
3. Classify layers by keyword and offer a mapping table the user can edit: points, breaklines, contours, buildings, curbs, structures, trees, boundary, proposed (excluded). Remember mappings per firm.
4. For each point, source z from geometry first, then block attribute, then paired text. Store `{x, y, z, code, source, layer, confidence}`.
5. Build the surface as a constrained TIN: all spot points plus breaklines. Use contours only if no points exist, and say so. Clip to the survey hull and cut out building footprints.
6. Parse descriptions: TC, BC, FFE, TFW, TOB, TOS, CB, MH, INV, with Toronto numeric codes mapped through a user-supplied legend.
7. Keep rim and invert as structure attributes, not terrain points.
8. Record datum, CRS, benchmark text, surveyor, date, and seal status as metadata. Show them on the import summary.

**Warnings (blocking unless noted)**
1. No vertical datum stated (warn).
2. Datum is CGVD28 and the project or open data layer is CGVD2013 (blocking until the user picks a conversion).
3. Likely assumed datum or implausible median z (blocking).
4. Units not millimetres or metres as expected, or feet suspected (blocking).
5. Horizontal CRS unknown or local (warn; georeferencing by hand needed to overlay lidar).
6. Elevation text not paired, z = 0 points, spikes, duplicates (list with locations).
7. No breaklines near curbs or no spot elevations on the boundary or adjacent boulevard where the municipality asks for them (warn, Toronto).
8. Survey date older than 12 months or survey not sealed by an OLS or engineer (warn, because municipalities want current surveys [ASSUMPTION]).
9. Surface derived from lidar or contours only (planning only label).
10. Proposed or design layers in the file (excluded, listed).

## 7. Documents the maintainer should download

1. **Toronto Engineering Survey Standards for Consultants (May 2024)**, free. https://www.toronto.ca/wp-content/uploads/2024/06/8f25-ecs-specs-surveys-engsrv-survey-standards-for-consultatns-May2024.pdf (read; keep a copy for the appendices on feature codes and catch basin pick-up). Also ask Engineering Surveys for the **Feature-Code List**.
2. **Toronto Application Support Material Terms of Reference**, free, HTML. Read the Conceptual Grading Plan and Topographic Survey sections, which I could not reach in the page. https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/application-support-material-terms-of-reference/
3. **Toronto City Planning Application Checklist**, free. https://www.toronto.ca/wp-content/uploads/2025/02/9491-city-planning-application-checklist.pdf
4. **Ottawa Plan of Survey Terms of Reference**, free. https://documents.ottawa.ca/sites/documents/files/plan_survey_tor_en.pdf
5. **Mississauga Grading Plan Terms of Reference**, free. https://www.mississauga.ca/wp-content/uploads/2023/09/Grading-Plan-Terms-of-Reference.pdf. Also Mississauga Site Plan Application Manual.
6. **Hamilton survey plan guideline**, free. https://www.hamilton.ca/sites/default/files/2026-02/pedguidelines-survey-plan-ph1proposed.pdf
7. **O. Reg. 216/10 consolidated text and AOLS Interpretive Guide** (topographic information section, p. 16 of the guide). https://www.ontario.ca/laws/regulation/100216 and https://www.aols.org/site_files/content/pages/guides/2022-11-08-interpretive-guide-approved-by-council.pdf (free).
8. **GO-ITS 544 CGVD2013 for Ontario** and **GO-ITS 542 National Transformation Tools**, free, for the transition dates and conversion method. https://www.ontario.ca/page/go-its-544tes-cgvd2013-official-geodetic-vertical-datum-ontario
9. **NRCan HRDEM Product Specification, Edition 1.5**, free (vertical accuracy table). https://download-telecharger.services.geo.ca/pub/elevation/dem_mne/highresolution_hauteresolution/HRDEM_Product_Specification.pdf
10. **Ontario Lidar DTM metadata and project reports** (accuracy), free. https://data.ontario.ca/dataset/ontario-digital-terrain-model-lidar-derived
11. **Real sample files, ideally from the maintainer's own practice**: two or three anonymised DWG or DXF topo surveys from Toronto and Ottawa firms, one LandXML, one PNEZD CSV. Layer names and encodings above are from general practice; real samples are the only reliable test.
12. **LandXML 1.2 schema**, free. http://www.landxml.org/
13. **NRCan geodetic tools** (HT2 and CGVD28/CGVD2013 grid files), free. https://natural-resources.canada.ca/maps-tools-publications/data
