# Standards backlog

Standards found while verifying the Toronto rulesets (2026-12-19) that Plot does not carry yet. Each row gives the clause and the value so a ruleset can be built later. Nothing here is a ruleset; every value must be re-read from the source when it is transcribed, with the verbatim clause text and page. Quotes are kept short on purpose.

Sources:

- **ZBL** = Toronto Zoning By-law 569-2013 office consolidation, July 31, 2024, including City-wide amendments to April 30, 2026 (Chapters 10, 15, 200, 220, 230, 800).
- **DC** = Toronto Design Criteria for Sewers and Watermains, 3rd Edition July 2026 (printed page numbers).
- **DIPS** = Toronto Development Infrastructure Policy and Standards, Appendix A (November 2005; PDF page numbers).
- **WWFM** = Toronto Wet Weather Flow Management Guidelines, November 2006.
- **CRG** = Toronto Road Engineering Design Guidelines, 6.0 Curb Radii, Version 1.1.1, May 2018.
- Municipal grading documents are named in section 3. Their vintage is stated because several are old copies.

## 1. Toronto zoning by-law 569-2013 (not yet in `rulesets/toronto-569-2013/`)

| Standard | Clause | Value or wording (short) | Notes |
|---|---|---|---|
| Apartment building parking maximums | Table 200.5.10.1 | Parking Zone A: 0.3 per bachelor unit up to 45 m2, 1.0 per bachelor over 45 m2, 0.5 per one bedroom, 0.8 per two bedroom, 1.0 per three or more bedroom. Zone B: 0.7, 1.0, 0.8, 0.9, 1.1. All other areas: 0.8, 1.0, 0.9, 1.0, 1.2 | Detached, semi-detached, townhouse, houseplex: "None". "Multiple Dwelling Unit Buildings": 1.0 per dwelling unit. Tier 2 and Tier 4 maximums per 100 m2 GFA: Tier 2 PZA 0.8, PZB 1.0, other 3.5; Tier 4 PZA 3.5, PZB 4.0, other 6.0 |
| Parking rate rounding | 200.5.1.10(9) | rounded down, "but there may not be less than one parking space" | Applies to required and maximum spaces, not accessible spaces |
| Visitor parking | Table 200.5.10.1, "Visitor Requirement"; 200.5.10.1(12) | Minimum 2.0 plus 0.01 per dwelling unit in PZA; 2.0 plus 0.05 per unit in PZB and elsewhere. Maximum 1.0 per unit for the first five units and 0.1 per unit for the sixth and later units | 200.5.10.1(12): an apartment building with 60 or fewer units in the Residential Zone category on a lot abutting a major street needs 1 visitor space. Section 200.10 holds only identification, marking and dimensions |
| Accessible rate for "Multiple Dwelling Unit Building" residents | Table 200.15.10.5 | 0.05 for each dwelling unit | Missing from `parking.accessible.count.*` |
| Vehicle entrance and exit widths | 200.5.1.10(12) | Two-way driveway into a building 5.5 m minimum; one-way 3.5 m minimum; entrance at least 6.0 m from the lot line abutting the street | |
| Residential driveway widths | 10.5.100.1 | (1)(A) minimum 2.0 m; (1)(B) maximum 2.6 m for frontage under 6.0 m; (1)(C) frontage 6.0 to 23.0 m inclusive: the lesser of 6.0 m and a frontage share; (1)(D)(i) 9.0 m for frontage over 23.0 m; (4) apartment building: 3.0 m minimum for each lane, 6.0 m maximum total | 10.5.80.40(1): combined width of vehicle entrances through the front main wall is at most 6.0 m where required frontage is under 24.0 m. Read the full text before transcribing (1)(C) and (1)(D) |
| Tandem parking spaces | 200.5.1.10(5) and (6) | A required space may not be tandem except for a secondary suite, group home or duplex building; tandem space minimum 5.6 m long, 2.6 m wide, 2.0 m clear | |
| Bicycle parking rates, dwelling units | 230.5.10.1(5); 230.5.1.10(2), (11) | Bicycle Zone 1: 1.1 per unit (0.9 long-term, 0.2 short-term). Zone 2: 0.75 per unit (0.68 long-term, 0.07 short-term). Rounded up | Zone 1 is bounded by the Humber River, Lawrence Ave., Victoria Park Ave. and Lake Ontario; Zone 2 is everywhere else. Text is By-law 839-2022 as consolidated |
| Bicycle space dimensions and aisles | 230.5.1.10(4), (5), (14) | Horizontal: 1.8 m long, 0.6 m wide, 1.9 m clear. Vertical: 1.9 m, 0.6 m, 1.2 m horizontal clearance from the wall. Stacked 1.2 m. Width 0.4 m where one wheel is at least 0.25 m higher than the next space. Oversized 2.4 m by 1.0 m. Area clearance 2.4 m (stacked) or 1.9 m. Aisle 2.5 m (stacked or oversized) or 1.8 m | |
| Bicycle parking mix and location | 230.5.1.10(13), (15); 230.20.1.20(2) | At least 5 percent of long-term spaces oversized; with 8 or more long-term spaces, at least 40 percent must not be stacked or vertical; short-term space within 30 m of a pedestrian entrance to an apartment building | |
| Loading spaces | 220.5.10.1(2); 220.5.1.10(8) | 0 to 30 units none; 31 to 399 units one Type "G"; 400 or more one Type "G" and one Type "C". Type "G" 13.0 m by 4.0 m by 6.1 m; Type "C" 6.0 m by 3.5 m by 3.0 m; Type "B" 11.0 m by 3.5 m by 4.0 m; Type "A" 17.0 m by 3.5 m by 4.4 m | Chapter 220 is inside the Volume 1 consolidation, not a separate file |
| RS building length and depth | 10.40.40.20(1); 10.40.40.30(1) | 17.0 m maximum length; rear main wall at most 19.0 m from the required front yard setback | RD equivalents are already in `residential-zones.json` |
| RD wide-lot side yard | 10.20.40.70(5) | 7.5 m side yard for any portion of a building farther from the front lot line than the lesser of 17.0 m from the front main wall or 19.0 m from the required front yard setback | Applies where frontage is over 18.0 m |
| Apartment parking location | 10.5.80.10(2); 10.5.80.30(1) | At least 50 percent of apartment parking (other than required visitor spaces) in a building or underground structure; a surface space at least 3.0 m from all main walls | |
| Major-street townhouse rules | 10.20.30.20(1)(C),(D); 10.40.30.20(1)(D),(E); 10.20.40.70(4) or (7); RT 10.60.30.20(1)(D),(E) | Separate frontage, coverage and setback rules for lots abutting a major street; RT 30.0 m; RT houseplex 6.0 m | Also lot coverage 10.20.30.40(1)(C) (50 percent on a major street) and (D) (45 percent floor) |
| RAC zone | 15.20.40.70(1) to (4) | Same values as RA | |
| RA separation from RD and RS | 15.10.40.80(3) | At least 15.0 m from a lot in an RD or RS zone | |
| RA indoor amenity and green roof cap | 15.10.40.50(1)(A), (C) | 2.0 m2 per unit indoor, at or above established grade; 25 percent green roof cap | |

## 2. Toronto engineering standards not yet in rulesets

| Standard | Clause | Value (short) | Notes |
|---|---|---|---|
| Swale centre offset from rear lot line | DC p. 186 | 1 m maximum | Not modelled (G8) |
| Swale erosion protection | DC p. 185 | Velocity over 1.5 m/s needs erosion protection | |
| Side yard swale: three backyards | DC p. 185 | Half hectare or three backyards, whichever is less (lots 15 m or wider) | Only the half hectare limit is checked |
| Transition slopes | DC pp. 186 to 187 | 3:1 slopes at most 0.6 m high in rear yards; offset 0.6 m from the property line; none in side yards between dwellings except walkouts | |
| Undisturbed boundary strip | DC p. 189 | Flat area half a metre wide at boundary limits | |
| Clear stone side yards | DC p. 190 | Less than 1.2 m between buildings: clear stone instead of topsoil and sod | |
| Rear lot catchbasin offsets | DC p. 188 | Centre line 0.9 m minimum and 1.5 m maximum from a rear lot line; lead 0.60 m from a side lot line; 3 m maintenance easement where a lead crosses other properties | |
| Parking lot ponding | DC pp. 188 to 189 | 0.3 m maximum | WWFM 2.2.3.8(3) also gives 0.9 m in depressed landscaped areas |
| Major system ponding at catchbasins | DC p. 129 | Up to 0.3 m over street and rear yard catchbasins | |
| Major system flow depth | DC Table 17, p. 93; Table 18, p. 94 | Local and collector: lesser of 0 cm above crown or water level to the right-of-way; arterial: no barrier curb overtopping. Permissible depth by velocity 0.80, 0.32, 0.21, 0.09 m at 0.5, 1.0, 2.0, 3.0 m/s | |
| Spot elevations on site plans | DC p. 182 | Four corners of each row of parking spaces; at least three along each property line over 10 m | Also driveway spot elevations at both sides, centre 3 m from the property line, property line, sidewalk and gutter |
| Existing ground survey at the perimeter | DC p. 180 | Field survey at lot corners and along lines about 3 m and 6 m into the adjoining property; large adjoining property: lines 5, 10 and 15 m in at 15 m spacing | |
| Foundation drains to storm sewer | DC p. 121 | Basement floor at least 1 m above the storm sewer obvert, preferably 150 mm above the 100-year HGL | |
| Storm service connection | DC p. 121 | 150 mm minimum at 2 percent | |
| Fences in the boulevard | DC p. 189 | 1.9 m maximum behind the front wall, 1 m in front; set back 0.46 m from the sidewalk or 2.1 m from the curb | |
| Plan scale and contours | DC p. 180 | A1 sheet, 1:250; existing contours at half metre intervals | |
| Conceptual Grading Plan spot interval | Toronto Terms of Reference (ZBA, effective 2 January 2025) | 6 m along property lines, driveways, sidewalks and paved areas | Read in the earlier verification, see OPEN_QUESTIONS G20 |
| Single-loaded street boulevard | DIPS 3.1, PDF p. 5 | May be reduced to 1.0 m on the side with no utilities or sidewalk; 3.0 m where trees are planted | |
| Rear lane setback | DIPS 3.2, PDF p. 5 | 0.5 m minimum setback to any structure | |
| Boulevard trees | DIPS 3.3 note 8, PDF p. 6 | At least 1.5 m from the curb | |
| Private streets (mews) | DIPS 4.2, PDF p. 9 | 8.0 m pavement; 45 m maximum length from the curb of a public street; 10 units maximum; one 1.7 m sidewalk or none; one tree per 8 m of frontage with 15 m3 of soil per tree; hammerhead per DIPS-6: head 34 m by 5 m, curb radius at least 9.5 m, stem as wide as the street (read from the drawing) | The diagrams are scanned images |
| Curb radius at one-way and no-right-turn corners | CRG 6.4.1, p. 18 | 1.0 m radius | Fire trucks must still manoeuvre right turns |
| Curb radius design tables | CRG 6.5.4, p. 27 | Tables assume intersection angle 70 to 110 degrees | Use vehicle tracking software outside the tables |
| Water quality exemption | WWFM 2.2.2.2(2), p. 17 | 80 percent TSS not applicable to residential infill or intensification with site area under 0.1 ha | |
| Erosion control | WWFM 2.2.3.3, p. 22 | 25 mm storm detained and released over at least 24 h (typical); Rouge tributaries 30 mm for 24 h or 33 mm for 48 h; sites over 5 ha near watercourses need an Erosion Analysis Report | |
| Cash-in-lieu formula | WWFM 2.4, pp. 29 to 30 | Site area x runoff coefficient x 0.020 m x $1,000 per m3, reduced in proportion to on-site controls | |

## 3. Other municipalities' lot grading (selectable rulesets to build)

Read from the City documents in the project's shared folder during the 2026-12-19 verification. Section references use each document's own numbering. Only Hamilton and the Mississauga and Markham sections were read in full; Mississauga DRM Appendix A (pp. 2-35 to 2-39) is image only and was not readable. Ottawa has no lot slope numbers in the files found, so offer an Ottawa plan-content ruleset only until the Sewer Design Guidelines are available.

| Item | Mississauga (DRM Section 2, March 2026; ToR September 2023) | Markham (Section F, Nov 2012 Rev 3, older copy) | Brampton (Subdivision Design Manual, Dec 2008, Sections V and VIII) | Hamilton (CDG 2019, Sections J and C.19) |
|---|---|---|---|---|
| Minimum yard slope | 2 percent (2.3.0) | 2 percent (F2.2) | 2 percent lawns and swales (V(1)(a)) | 2 percent sodded areas (J.8 Table J.1); 1.0 percent finished backyard as built (J.7.2) |
| Maximum yard slope | 75 percent of rear yard usable at 2 to 4 percent (2.3.2) | 5 percent (F2.2); blocks 2 to 5 percent (F2.3) | 6 percent (V(1)(a)) | 5 percent next to building over the required 6.0 m backyard (J.2.1); grassed areas 7 percent (J.8) |
| Embankment | 3:1 (2.3.0, 2.3.3(B)) | 3:1, starting at least 5.0 m from the rear wall (F2.2) | 3:1, on the lower lot (V(1)(b)) | 3:1 or flatter (J.2.1); 4:1 at adjoining properties (J.9) |
| Swale grade | Minimum 2 percent (2.3.3(A)) | 2 to 5 percent (F2.6) | 2 to 6 percent (V(1)(a)) | 2 to 33 percent; 1.5 percent with 150 mm subdrain; wrap-around 1.0 percent minimum (J.4) |
| Swale depth | Side 150 to 250 mm (450 mm if combined side yard over 3.6 m); rear 150 to 450 mm (2.3.3(C), (D)) | Side 150 to 250 mm; rear 150 to 300 mm (F2.6) | Side 0.2 m; rear 0.3 m maximum (V(1)(d), (e)) | Not found |
| Rear swale length and catchment | 3 lots (under 12 m frontage) or 2 lots (12 m and over); centre at most 1.0 m from the rear lot line (2.3.3(C)) | 4 lot widths or 50 m, whichever is less; 4 rear yards or 0.1 ha per swale (F2.2, F2.6) | 6 rear yards, swale at most 3 lot widths; townhouses 8 yards and 4 widths (V(1)(j), (k)) | 50 m; 4 lots each side; 3,600 m2 per private rear catchbasin (J.3) |
| Driveway grade | 2 to 8 percent from the standard sidewalk location (2.3.0); boulevard 2 to 8 percent (2.1.0.2) | 2 to 8 percent (F2.2) | 2 to 8 percent (V(1)(l); VIII(2)) | 2.0 to 7.0 percent (C.19); 7 percent private residential (J.8) |
| Side access strip | 0.60 m flat at 2 percent on at least one side (2.3.0) | 0.60 m flat at 2 percent on at least one side; 0.15 m from grade to top of foundation (F2.2) | 0.6 m level at 2 percent on at least one side yard; rear crossfall 2 percent maximum; 5.0 m at 2 percent behind houses; 150 mm brickline to grade (V(1)(f), (g), (h), (i), (n)) | Positive drainage away from building (J.2.2); backyard apron gradient on the plot plan (J.7.1) |
| Adjacent lot floor difference | Not found | Not found | Rear walls: not more than a 3 percent grade between first floors (V(2)(a)); rear to front only with 2.4 m between units | Back to front only if combined side yard is 2.0 m or more and 1.2 m on the garage side (J.2.1) |
| Retaining walls | Over 0.6 m: P.Eng. details (2.3.4); wall at a lot line over 0.6 m needs structural certification (ToR item 9) | Over 0.9 m: P.Eng., peer review, Letter of Credit (F2.7) | All walls P.Eng. designed, concrete only; fence 1.2 m where exposed face over 0.6 m (V(1)(c), V(3)(a), (j)) | 1.0 m and over by P.Eng.; 0.6 m and over need a safety rail; face at least 0.45 m inside the property line (J.9) |
| Ponding | 0.35 m overland flow route (2.3.0); parking areas 250 mm (ToR item 7) | Overland flow 250 mm (F2.5) | Rear yard catchbasin 0.3 m (V(1)(m)) | 0.33 m desirable over rear catchbasin (G.2.2); parking 0.25 m |
| Existing grades beyond the line | "Sufficient distance" (ToR detailed item 1) | 5.0 m beyond boundaries for infill (F5.4) | Not found | 5 m interval, 15 m (urban) or 30 m (rural) beyond the boundary (J.7.1) |
| Datum | 1928 Canadian Geodetic Datum, Mississauga benchmark, no shift (2.5.0) | Subdivision plan benchmark; geodetic benchmark for infill (F5.3) | Not found | UTM NAD83 (Original) Zone 17 (A.9.4); geodetic datum acceptable to the City |

Other differences worth a rule or an option:

- Mississauga allows a reverse-slope driveway if it is connected to a storm sewer with a high point at the property line (2.3.0). Toronto prohibits construction of reverse driveways (DC p. 182).
- Ottawa (Grading and Drainage Terms of Reference, February 2026): note the horizontal and vertical datums on the plan (example NAD83 (CSRS), MTM Zone 9, CGVD2013); existing elevations at least 10 m into adjacent properties; detailed plans about 20 m on the road centreline; subdivision road centreline every 10 m.
- Back-to-front drainage thresholds: Mississauga 2.3.1 side yard setback of 1.2 m on each lot (2.4 m total); Brampton V(2)(b) 2.4 m between units; Hamilton J.2.1 combined side yard 2.0 m or more.
- Brampton III(8): 0.3 m between the underside of footing and the 100-year HGL, and 2.6 m between the HGL and the road centreline. Mississauga ToR item 6: 1.0 m above the storm sewer obvert.

## 4. Topographic survey and datum conventions for import

| Item | Source | Value |
|---|---|---|
| Toronto Topographic Survey content | Application support material Terms of Reference, Topographic Survey section (page dated 8 December 2026) | Contours at 300 mm; spot elevations on significant features, the site boundary and adjacent public boulevards; utilities in the adjacent boulevard and trees to be preserved with grade for site plan control only; easements and encroachments. No spot spacing, layer names or adjacent-lands distance |
| Toronto survey datum | Engineering Survey Standards for Consultants, May 2024, Chapter 1 | CGVD28 pre-1978 adjustment; NAD27 on MTM Zone 10 (NAD83 when legislated by the Province). See OPEN_QUESTIONS S1 |
| Toronto deliverables | Same, Appendices C and F | Point numbering (control 100, 200, 300 series; topographic features from 1000); DGN, InRoads DTM and ALG, ASCII point file (point number, northing, easting, elevation, feature code); layers keyed on feature codes, not layer names |
| Provincial vertical datum | GO-ITS 544TES v1.0, approved 2024-02-29 | CGVD2013; CGVD28 historical about February 2029 |
| Ontario horizontal datum | GO-ITS 541TES | NAD83 (CSRS) |

## 5. Provincial exceptions not modelled

- O. Reg. 191/11, 80.33(1) and (2): exempt facilities (buses, delivery, law enforcement, medical transportation vehicles, impound lots) and, from O. Reg. 69/26, facilities not on a barrier-free path of travel under O. Reg. 163/24 where the organization has multiple facilities on a single site. No value changes; Plot could add an exemption flag.

## LID sizing and erosion control (sources on hand, not yet read)

- Ontario Ministry of the Environment, Conservation and Parks, *Low Impact Development Stormwater Management Guidance Manual*, draft, January 2022 (ERO 019-4971; no final version published). For LID practice sizing, the runoff volume control target and infiltration design.
- Toronto and Region Conservation Authority, *Erosion and Sediment Control Guideline for Urban Construction*, 2019. For erosion and sediment control measures on grading plans.
