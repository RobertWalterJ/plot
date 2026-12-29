# Open questions on ruleset values

Items a reviewer must settle before generators rely on them. Each names the
rule id, the clause, and what is uncertain. Close an item by recording the
answer under "Decided", and update the rule's `status` and `notes`.

Where a reading is a matter of judgement, the ruleset exposes it as an
**option** with a default, so users can switch readings without editing data.

Items marked **ANSWERED** (or **PARTLY ANSWERED**) were checked against the
source documents on 2026-12-19 and carry the answer with its citation. They stay
in place so item numbers keep their meaning; a reviewer can move them to
"Decided" once they agree. Printed page numbers are used for the Design
Criteria for Sewers and Watermains (3rd Edition July 2026) and the Wet Weather
Flow Management Guidelines (November 2006). DIPS pages are unnumbered, so PDF
page numbers are used.

## Open

1. **Rule ids not yet transcribed.** Chapter 200 parking rates (Table
   200.5.10.1, which also holds the "Visitor Requirement" rates; Section
   200.10 holds only identification, marking and dimensions: "A visitor
   parking space must comply with the parking space dimensions in Section
   200.5."), Chapter 230 bicycle parking, and landscaping of surface parking
   (no such rule was found in Chapter 200; 10.5.50.10 was not read). The
   Table 200.15.10.5 row for "Multiple Dwelling Unit Building" residents (0.05
   for each dwelling unit) is not transcribed either. In Chapter 10: major-street townhouse
   rules, 'au' (lot area per townhouse unit), front yard landscaping
   (10.5.50.10), the RD side yard shift (10.20.40.70(4)) and houseplex
   provisions.
2. **Semi-detached lot area with no 'a' value.** 10.40.30.10(1)(C) says the
   minimum lot area is "the required minimum lot frontage multiplied by 30
   metres". For one lot of a semi-detached house on two lots, the ruleset uses
   that lot's own required frontage (50 percent of 15.0 m, so 7.5 m x 30 m =
   225 m²), not the full 15.0 m (450 m²). Please confirm. (Quote checked
   2026-12-19; the reading stays open.)
3. **RS side yard for a semi-detached lot.** 10.40.40.70(3) keys the side yard
   to "the required minimum lot frontage for a permitted residential
   building". The ruleset reads that as the per-lot frontage (7.5 m gives
   0.9 m). If it means the whole building's frontage (15.0 m gives 1.5 m),
   change the cases. (Quote checked 2026-12-19; the reading stays open.)
4. **Common walls.** Semi-detached and townhouse lots get no side yard along
   the shared wall on the lot line. No clause found states this outright;
   it follows from the building type definitions in Chapter 800. Please
   confirm or point to the clause. Checked 2026-12-19: no clause states it
   outright; the definitions of semi-detached house ("two dwelling units, and
   no dwelling unit is entirely or partially above another") and its party
   wall wording support the inference only. Still open.
5. **Road classes. ANSWERED (2026-12-19).** Zoning by-laws do not set
   right-of-way widths. `rulesets/example/road-classes.json` holds the example
   widths from SPEC.md 6.1 (local 18 m, collector 23 m, laneway 8 m) and is
   marked as example values. The Toronto engineering source is DIPS Appendix A,
   3.1, Table 1 (PDF p. 5): ROW 20.0 m, 18.5 m, 16.5 m and 6.0 m for major,
   intermediate, minor local streets and rear lanes, pavement 8.5, 8.5, 8.0 and
   6.0 m. Both rules are now `verified` in `toronto-dips/local-streets.json`.
   DIPS has no collector class; the example 23 m has no Toronto source.
6. **RA zone height steps, read storey by storey.** 15.10.40.70(4) increases
   the rear and side yards "for each portion of the building above 11.0
   metres in height". The massing placer checks each storey at its top: a
   storey reaching 12 m takes 7.5 + 1.0 = 8.5 m, so the whole storey steps
   back, not only the part above 11.0 m. Please confirm this reading.
7. **RA zone items not yet used.** RAC (15.20) is not transcribed; its
   setbacks read the same as RA. The placer puts one building on each lot, so
   separation between buildings (15.10.40.80) is in the ruleset but not
   checked, and the 15.0 m separation from RD and RS lots (15.10.40.80(3))
   is not transcribed yet. Indoor
   amenity (2.0 m² per unit) and the 25 percent green roof cap are not
   checked. (RAC reads the same as RA and the 15.0 m separation quote was
   checked 2026-12-19.)
8. **Park block frontage, depth and slope limits.** The Ottawa Park
   Development Manual (2nd Edition, August 2017) gives size bands and a
   preferred share of street frontage per park type (pp. 15 to 26), now in
   `ottawa-park-development-manual/park-blocks.json`. It gives no minimum
   frontage in metres, no minimum depth or width, no length-to-width ratio and
   no slope limit for a park block as a whole. "Rectangular" appears only for
   Parkettes (p. 22) and Urban Parkettes (p. 24); the ruleset schema has no
   place for a qualitative shape guideline, so the shape advisory is not fed
   from the ruleset. Please say whether to add custom values, and whether the
   schema should gain a flag rule.
9. **Hamilton driveway dimension "plus or minus 7.5 m".** Note 3 of the Notes
   on Site Plan is read as a tolerance on main driveway dimensions at the
   property line. The schema has min and max comparators only, so
   `siteplan.hamilton.driveway.dimension` and `...grade.firstLength` (a
   distance over which a grade limit applies) are stored with `max` as the
   nearest fit. They are printed as note text and never checked against the
   drawing. Please confirm the reading against the current document (page
   footers say April 2026, the file name says May 2026).
10. **Registered plan purpose labels versus O. Reg. 43/96 s. 11. DEFAULT CHANGED,
    TO CONFIRM.** The registered plan sheet now prints block numbers alone. The
    regulation says a plan shall not describe the purpose for which land is
    intended to be used, except as an Act requires, and the plan for
    registration reviewed carries no purposes or areas. The Ottawa Terms of
    Reference ask for block purposes, so "Reviewer copy" on the Export step
    adds uses and areas. Please confirm the reading of the regulation.

### Development yield: parkland, persons per unit, density targets

Items Y1 to Y8 come from the development yield work (`src/yield`).

- **Y1. Toronto 20 per cent ceiling over 5 ha.** Chapter 415-23C and 415-24B(1)(c)
  allow up to 20 per cent for sites over 5 ha, above the 15 per cent in Planning
  Act s.42(3.3)(b). `computeParkland` applies the lesser, citing the Act, and
  notes it. Please confirm Toronto's practice under s.42(3.4) (deemed amendment).
- **Y2. Toronto counts "dwelling units proposed"; the Act counts net residential
  units.** The calculation uses net units (proposed less existing less affordable
  and attainable), because the Act's ceiling governs. Please confirm how Toronto
  counts units on a redevelopment site.
- **Y3. Cash-in-lieu rate under the alternative rate.** The Act values a payment
  at 1 ha per 1,000 net units (42(6.0.1)); Toronto 415-24B sets only ceilings and a
  5 per cent floor. The calculation takes the lesser of the by-law land rate, the
  Act's 1 ha per 1,000 units and the ceilings, and returns a land equivalent.
  Please confirm that reading.
- **Y4. Mixed use.** Toronto 415-22C allocates the rates by floor space. For the
  alternative rate the calculation applies it to the net residential units and
  keeps the base rate on the non-residential share. No source found; please confirm.
- **Y5. Non-residential rate.** All non-residential floor space is treated as
  commercial or industrial (2 per cent). Institutional and other uses take the
  higher rate under s.42(1). Please decide whether to split these.
- **Y6. Attainable units.** Whether "attainable residential units" (Development
  Charges Act, 1997, s.4.1(1)) are in force was not checked. The user enters the
  count of units to exclude.
- **Y7. Persons per unit outside Toronto.** No Peel, York, Halton or Durham
  values are shipped: their background studies could not be read. A reviewer
  should add `rulesets/ppu/<region>.json` from each study's PPU table. The
  Toronto forecast PPUs (3.69, 2.90, 1.75) are from the April 2022 draft and
  need checking against the final study.
- **Y8. Growth Plan status and density basis.** The Provincial Planning
  Statement, 2024 is understood to have replaced the Growth Plan; confirm before
  presenting the Growth Plan targets as current. Also confirm whether the
  default basis for people and jobs per hectare should be "gross less natural
  heritage and hazard lands" (as Growth Plan 2.2.7.3 measures) or plain gross
  (PPS 2.3.1.5).
11. **Toronto local street geometry: no published values found.** DIPS (Nov
    2005), the Curb Radii guideline and the Sewer and Watermain criteria give
    cross-sections, the turning circle and the curb return range (now in
    `toronto-dips/local-streets.json`), but none of the free Toronto documents
    read gives: minimum centreline radius, minimum tangent between reverse
    curves, minimum intersection angle, minimum intersection spacing, or a
    maximum cul-de-sac length. Probably TAC, Geometric Design Guide for
    Canadian Roads, or a Toronto Transportation Services direction. The road
    generator checks `road.centreline.radius.min`,
    `road.reverseCurve.tangent.min`, `road.intersection.angle.min`,
    `road.intersection.spacing.min` and `road.culdesac.length.max` when a
    ruleset supplies them, and reports "not checked: no standard loaded"
    otherwise. No value is assumed. Please supply the source and values.
    Re-checked 2026-12-19 in DIPS Appendix A, the Curb Radii Guideline and the
    Design Criteria for Sewers and Watermains: still none. (The Design Criteria
    give sewer grades, not road grades. The Curb Radii design tables assume an
    intersection angle between 70 and 110 degrees, 6.5.4, p. 27; that is a
    table assumption, not a minimum.) Still open.
12. **Curb return radius at the right-of-way edge.** The 4.0 m and 15.0 m
    values (Road Engineering Design Guidelines, 6.4.1) are *typical* curb
    radii for the pavement edge, not limits. Plot rounds the right-of-way edge
    at junctions with the minimum (user-adjustable) as a drafting
    simplification; the street line radius that follows from a curb radius
    and a 5.75 m boulevard is zero. Please say whether the right-of-way corner
    needs its own rule (a daylighting triangle or street line radius).
    Re-checked 2026-12-19: the Curb Radii Guideline, DIPS and the Design
    Criteria contain no sight triangle, daylighting or street line wording.
    The guideline also says (6.4.1, p. 18): "The final intersection curb radius
    may exceed 15.0m if there is clear evidence that a larger curb radius is
    required for the safe operation of the intersection or if there is a clear
    justification that truck traffic should be prioritized." The rule notes
    now say so. Still open.
13. **Cul-de-sac radius, "equals" read as a minimum. PARTLY ANSWERED
    (2026-12-19).** The Sewer and Watermain criteria say the street line radius
    "equals" 15.25 m and the curb radius "equals" 12.5 m (Cul-de-sacs, p. 14);
    DIPS 3.5 (PDF p. 7) says "a minimum radius of 12.5m to the curb and the
    boulevard will be a minimum of 2.75m wide". So the curb radius and the
    boulevard width are minimums in the source (both `verified`), and 12.5 m +
    2.75 m = 15.25 m supports the street line figure as a minimum too. The
    street line rule stays `transcribed` because its own text says "equals".
    A temporary turning circle (street line radius "will equal 15 metres",
    curb radius "will equal 12.5 metres", road to be extended) is not
    modelled.
14. **Lot centreline for frontage on curved lots (800.50(430), (445)).**
    Checked 2026-12-19: (430) is "Lot Centreline means a straight line joining
    the midpoint of the front lot line and the midpoint of the rear lot line";
    (435) is Lot Coverage, (440) Lot Depth and (445) Lot Frontage ("measured
    along a straight line drawn perpendicular to the lot centreline at the
    required minimum front yard setback"). The by-law wording is what the
    generator implements. Still open: the corner lot question below. The
    lot generator now measures frontage as the by-law defines it: a chord
    square to the line joining the midpoints of the front and rear lot lines,
    at the front yard setback, with the front lot line following the street
    line round a court stem onto its bulb (`lotFrontageAtSetback`). It never
    reports more than that definition. Corner lots take the street line the
    lot was cut for; please confirm the by-law rule for which line is the
    front (the shorter street line) should be applied to corner lots here.
15. **Lot shape: width along the depth, spikes and wedges.** The by-law sets a
    minimum frontage but no minimum width further back, no minimum interior
    angle and no compactness test. The generator rejects a lot whose width
    square to its centreline drops below 0.6 of the minimum lot frontage
    anywhere from the setback to the rear, whose interior angle is under 30
    degrees, or whose area is under 0.5 of widest width times depth. These are
    named generator parameters (`DEFAULT_SHAPE_PARAMS`), not standards. Please
    say whether a published minimum lot width at depth exists to replace them.
16. **Lone semi-detached and short townhouse lots (2026-12-21).** Both cutters
    can leave a semi-detached lot with no partner across a side line, or a
    townhouse row shorter than the typology's least units per row. Read with
    item 4, a semi-detached house is two units sharing a wall, so a lone lot
    cannot carry one as drawn. The option `keepGroups` rebuilds such lots as
    detached or merges them into a neighbour; it is off by default. Please
    confirm (a) that a semi-detached lot needs its pair on the abutting lot and
    (b) the least units in a townhouse row. (c) is decided (2026-12-21): a lot
    that can be neither rebuilt nor merged stays a lot with status `action`
    and a `lot.group.units` violation, shown red for the person to fix by hand
    or accept (SPEC Phase 13).

## Decided (2026-12-18)

1. **Accessible space width: By-law 579-2017 version.** Default is 3.4 m plus a
   1.5 m barrier free aisle, although 579-2017 is marked "Under Appeal". The
   earlier 3.9 m text remains selectable (option `accessibleStandard`). A space
   adjacent and parallel to the drive aisle is 2.6 m under both (200.15.1(2)(B)).

2. **Rounding of Table 200.15.10.5 rates: round up**, following the accessible
   rounding rule in 200.15.10.5(1)(E). (The general rule in 200.5.1.10(9)
   rounds *down*, with a minimum of one, but applies to required parking
   spaces, not accessible spaces.)

3. **"Each additional 100 square metres": pro rata, then round up.** 1,150 m²
   gives 1 + 0.05 x 6.5 = 1.325, so 2 accessible spaces.

4. **Parallel spaces and the 6.0 m maximum.** The parallel-space clause
   200.5.1.10(2)(C) is the specific provision and governs: the 6.0 m maximum in
   200.5.1.10(3)(A) does not apply to parallel spaces.

5. **Parallel space off an aisle narrower than 6.0 m.** (2)(C), the parallel
   provision, governs: 2.6 m wide. Chapter 200 and the Chapter 800 definitions
   do not vary parallel spaces by curb adjacency; custom rulesets can add that.

6. **EV outlets for surface parking.** 200.5.1.10(14)(B) requires outlets for
   25 percent of spaces "in a building". Default reads this literally (surface
   lots excluded); option `evSurfaceParking` includes them.

7. **Type A / Type B.** Counts and the A/B split come from O. Reg. 191/11,
   80.34 to 80.36. The default is the minimum Type A share (half, rounded down;
   the odd space may be Type B). Projects can provide more Type A or more
   accessible spaces in total, and later phases allow changes space by space.

8. **Toronto accessible spaces are 3.4 m, except parallel spaces (corrected
   2026-12-19).** Toronto requires 3.4 m for an accessible space that is not
   parallel (200.15.1(1), 579-2017 version), so a provincial Type B space
   (2.4 m) that is not parallel is held to 3.4 m, and the A/B split decides
   only "van accessible" signage. For a space "adjacent and parallel to a drive
   aisle from which vehicle access is provided" 200.15.1(2)(B) gives "width of
   2.6 metres" (By-law 579-2017, not marked under appeal), so a parallel Type B
   space is 2.6 m and a parallel Type A space stays at the provincial 3.4 m.
   `accessibleWidths` applies the greater of the municipal and provincial
   minimums for each type, with `parallel` in the context.

## Grading, drainage and water balance

Rules in `toronto-design-criteria-sewers-watermains/grading.json` and `stormwater.json`, `toronto-green-standard/water-balance.json` and `ontario-406-19/excess-soil.json`. Items are numbered G1 to G20. Source notes are in `research/grading-drainage-water-balance.md`. Checked on 2026-12-19 against the Design Criteria for Sewers and Watermains, 3rd Edition July 2026 (the PDF; "DC" below, printed page numbers), the Wet Weather Flow Management Guidelines, November 2006 ("WWFM"), DIPS Appendix A and the Curb Radii Guideline Version 1.1.1. The May 2022 amendment to Appendix I (pumping stations) was read and does not touch these rules.

G1. **Verbatim citation text. ANSWERED (2026-12-19).** Every clause text in `grading.json`, `stormwater.json` and the DC-based rules was re-read from the PDF and replaced by verbatim text with the section and printed page. Corrections found: the HGL freeboard text is Chapter 2, Sanitary Sewers, p. 53 (the rules said Chapter 3, pp. 53 to 54); the Rational Method equation and the 40 ha limit are on p. 99 (p. 83 only says the method is acceptable under 40 ha and cannot be used for dual drainage). No value changed. Still not transcribed: sanitary sewer cover and the foundation drain rules (the storm-side foundation drain text is DC p. 121). Not re-read in this pass because the sources were not among the PDFs: OBC 9.14.6.1 (ponding rule, stays `transcribed`) and the MOE infiltration factors.

G2. **2006 Wet Weather Flow Management Guidelines versus 2026 Design Criteria. PARTLY ANSWERED (2026-12-19).** Conflicts, now with citations:
- Runoff coefficients: WWFM p. 30 (formula term B) gives single family 0.5, semi-detached 0.6, townhouses 0.65 (and asphalt, concrete and roof areas 0.95); DC Table 21, p. 102 gives 0.65, 0.70, 0.75 (and 0.90). Option `runoffCoefficientEdition` (default 2026) selects either; both sets are verified.
- Overland flow depth on roads in the 100-year storm: WWFM 2.2.3.8(7), p. 26 allows 0.15 m above the crown on local roads and 0.1 m on collector and industrial roads; DC Table 17, p. 93 says "the lesser of 0 cm above the crown of the road or the water level up to the right-of-way" for local and collector roads and "No barrier curb overtopping" for arterials. Not encoded: Plot has no overland depth-velocity check yet.
- Rational Method size: DC p. 99 does not accept it above 40 hectares where "storage, flooding, storm water quality and design of watercourses is involved" (encoded); WWFM 2.2.3.1(d), p. 21 says development sites under 2 ha "may use a simplified approach such as the Rational Method / IDF curves" (not encoded).
- Water balance: DC p. 103 sends the water balance requirement to the WWFM ("as specified in the WWFM guidelines"). The WWFM caps allowable annual runoff at 50 percent of annual rainfall depth (2.2.1.1(c), p. 7) and points to Table 3 by land use and soil. Only the 5 mm target is modelled.
- Ponding: WWFM 2.2.3.8(3), p. 25 allows 0.3 m in paved parking areas and 0.9 m in depressed landscaping or grassed areas; DC says 0.3 m in parking lots (p. 189) and "up to 0.3 metre over street catchbasins and 0.3 metre over rear yard catchbasins" on major overland flow routes (p. 129). Neither is encoded as a depth limit; ponding on lots uses OBC 9.14.6.1.
- Erosion control: WWFM 2.2.3.3(c), p. 22: "we typically require that runoff from a 25 mm design storm be detained on-site and released over a minimum of 24 hours". 2.2.3.3(d): for small infill sites under 2 ha, detention is normally not required if the 5 mm retention is achieved. Not encoded.

G3. **Toronto Green Standard status of the water balance numbers. ANSWERED in part (2026-12-19).** The Tier 1 checklists (June 2026 interim mid-high rise, p. 5; 2022 low-rise, p. 3, as read in the earlier verification, not re-read here) have one row, WQ 1.1 "Water Balance, Quality Control & Quantity Control", which says "Design the site to achieve all Water Balance, Water Quality and Water Quantity control targets required by the Wet Weather Flow Management Guidelines". The numbers are therefore the WWFM's, and the rules now cite the WWFM: 5 mm in 2.2.1.1(d), p. 7 ("typically 5 mm"; `transcribed`), 50 percent in 2.2.1.1(c), p. 7 (stated as maximum runoff; `transcribed`), 80 percent TSS in 2.2.2.1(a), p. 17 (`verified`). The earlier clause labels "WQ 1.1 Water Balance" and "WQ 1.1 Water Quality" were not the checklist's. Still open: whether the Interim Version 4 checklists change Tier 1, and whether any TGS specification page states 5 mm or 50 percent itself (none was found).

G4. **Area for the 5 mm retention. PARTLY ANSWERED.** WWFM 2.2.1.1(d) says the proponent must "retain all runoff from a small design rainfall event", so the volume is the runoff the event produces, which is mostly from impervious area. It does not define the area. Default stays impervious area (option `retentionAreaBasis`). Please confirm with the City.

G5. **Lot drainage type triggers. OPEN.** DC p. 180 lists the codes FS, F, BS or WO, and R, and Chapter 5 (pp. 179 to 190, re-read) gives no numeric trigger for walkout or split. Plot decides from the existing ground using only ruleset slopes: walkout when the existing rear yard is steeper than the rear yard maximum, back-to-front (F) when the existing ground rises to the rear by at least the swale minimum slope, otherwise front split (FS). BS and R are accepted as overrides but graded as FS. Please supply the City's own triggers if they exist.

G6. **Where the driveway slope is measured. ANSWERED (2026-12-19).** DC p. 186: "Driveway slopes will be calculated based upon the back edge of a sidewalk constructed at the City's standard location and elevation, regardless of whether or not the sidewalk actually exists. For up grade slopes, see OPSD 351.010." Plot has no sidewalk, so it still measures from the street line (front lot line) to the front wall of the house; the result is close for a typical boulevard but not identical. That is a generator approximation, not an open source question.

G7. **Grade away from the house. ANSWERED in part (2026-12-19).** DC p. 189: "Provide a 0.6 metre wide flat access strip at a 2 percent slope along at least one side of the building where side yard setbacks permit". It is "in addition to the 150 mm apron required around buildings"; the text does not say whether the apron is a width or a height, so the apron is still not encoded. DC p. 184 says "Drainage flows shall be directed away from houses" and p. 110 says "The slope of the grading should be away from the building." OBC 9.14.6.1 gives no number. The City asks for the strip on one side; Plot applies the 0.6 m width and 2 percent fall to every side as a conservative reading, so `grading.sideAccess.*` stay `open-question`. Please confirm that reading.

G8. **Swale limits not modelled. Source text located (2026-12-19); modelling is separate.** DC p. 185: side yard swale flow is limited to "half hectare or three backyards" (lot widths 15 metres or greater), "whichever is less"; swales with velocity over 1.5 metres/second need erosion protection. DC p. 186: "The maximum distance from any rear lot line to the centre of any rear lot swale will be one metre." None is checked yet.

G9. **Table 21 ranges. OPEN (design decision).** Confirmed on DC p. 102: forest and dense wooded areas 0.10 - 0.25, apartments or hi-rise residential 0.75 - 0.85, permeable pavements 0.15 - 0.25 are ranges, so they are not transcribed. The table is "provided in absence of actual runoff coefficients" and a mix of land uses takes a weighted average. The green roof values (0.25 non-saturated, 0.85 saturated) apply "when 10 year storm is used"; the rule applies them regardless.

G10. **Road grades. OPEN.** Toronto maximum and minimum road grade and K values are not in DIPS, the Curb Radii Guideline or the Design Criteria (which give sewer grades only). The City of Waterloo Engineering and Landscape Manual (Table V4-1: 0.5% to 5% on its street classes, read 2026-12-23) is transcribed as an optional standard, `waterloo-engineering/road-grades`; it applies in Waterloo only. Grading reads `road.grade.max` and `road.grade.min` (percent, optionally by `roadClass`) if a ruleset supplies them and reports them as not checked otherwise. It also reads `road.pavement.width` from the DIPS ruleset when loaded, to place the boulevard rise.

G11. **Basement and floor levels. PARTLY ANSWERED (2026-12-19).** The 1.7 m below road centreline default (DC p. 181) and the HGL freeboards (Chapter 2, Sanitary Sewers, p. 53: "a free board of one metre ... is desirable with an absolute minimum of one half-metre") are verified. Also on DC p. 121: where foundation drains connect to the storm sewer, "the elevation of the basement floor will be at least one metre above the elevation of the storm sewer obvert" and preferably 150 mm above the 100-year hydraulic grade line; not encoded. The basement floor to first floor height is not in the sources, so it is a user input (`basementFloorToFirstFloor`); without it the basement rule is reported but cannot raise the house. Sanitary cover, invert and storm sewer obvert rules are not modelled.

G12. **Retaining walls. ANSWERED (2026-12-19).** DC p. 187: walls are built "entirely on the upper property"; a building permit is needed where the wall "exceeds one metre in exposed height and is adjacent to space used by the public, adjacent to access points to a building or private property to which the public is admitted"; walls "greater than 1000 mm in height will require guards according to OBC 4.4.4.1" and, as designated by OBC 1.3.1.1(1)(a), "a structural design sealed, signed and dated by a professional engineer". No retaining walls are allowed in the road allowance. The 1.0 m exposed height is a flag, not a violation; Plot flags every wall over 1.0 m whether or not the permit conditions apply. The 1.2 m in OBC 9.3.2.9(4) is a durability rule and is not used. A wall is implied where the change in level across a yard exceeds what the rule slope allows: 10 percent for rear yards, 3:1 for sides, and any level difference at the site boundary.

G13. **O. Reg. 406/19 trigger. OPEN (source not available).** "2,000 m3 or more" is inclusive; the note treats a volume at or above 2,000 as reaching it. The trigger does not apply where the whole area is residential, institutional, parkland or agricultural, which a residential subdivision is, but other triggers may apply. Plot reports a note only.

G14. **Infiltration factor. OPEN (source not available).** MOE 1995 values for lawn and bare ground were not captured, and the MOE Stormwater Management Planning and Design Manual (Chapter 3) was not among the documents. An urban lawn infiltration factor is not available (`infiltrationFactor` returns null). Annual water surplus needs climate normals that are not in the repository.

G15. **IDF outside Toronto. OPEN.** DC p. 100 applies Table 20 "to all districts across the City"; only Toronto Table 20 is encoded. Other places need ECCC or MTO IDF data.

G16. **Time of concentration. PARTLY ANSWERED (2026-12-19).** DC p. 100: "T = time of concentration in hours (use 10 minutes inlet time or initial time of concentration)"; Figure 5, p. 101: "Use 10 minutes inlet time". No other Toronto method was found. Plot uses 10 minutes unless the user gives `tcMinutes`; reading it as a minimum is Plot's, so `stormwater.inletTime.min` stays `transcribed`.

G17. **Curve numbers. OPEN (none mandated).** Neither the DC nor the WWFM sets SCS curve numbers (the WWFM only names CN as a modelling parameter), so none are encoded.

G18. **Pre-development runoff coefficient. OPEN.** DC pp. 102 to 103 limit the pre-development C to 0.5 where pre-development imperviousness is higher than 50 percent (encoded, verified), and Table 21 is "in absence of actual runoff coefficients". No default pre-development C was found. Unless the user gives one, Plot uses the "park" coefficient (0.25), which is an assumption.

G19. **Site alteration by-law. OPEN.** No general Toronto site alteration or fill by-law chapter was found in the Design Criteria or the WWFM. Site plan and subdivision grading is exempt under Municipal Act s. 142(5)(b) and the City of Toronto Act equivalent, but conservation authority permits (O. Reg. 41/24) still apply.

G20. **Conceptual Grading Plan spot interval (note, 2026-12-19).** The City's Conceptual Grading Plan Terms of Reference (zoning by-law amendment applications, effective 2 January 2025) ask for "existing/proposed elevations at 6 metre intervals along property lines, driveways, sidewalks, walkways and other paved areas". That differs from the 15 m `grading.spot.*` values, which come from the DC for subdivision and site plan grading (pp. 181 and 182: also "a minimum of three spot elevations along each property line or lot line greater than 10 metres in length"). Plot should expose 6 m as a separate setting for a conceptual plan rather than replace the 15 m value. Read in the earlier verification of the Terms of Reference page; not re-read in this pass.

G21. **Default (non-Toronto) grading and drainage conventions. OPEN.** A review of 45 public Ontario engineering sheets (`research/engineering-drawing-conventions.md`) shows municipal conventions that differ from Toronto's. Which conventions should the default non-Toronto ruleset use, and who supplies the citations for each municipality (the municipalities in `research/standards-backlog.md` section 3, Ottawa, Guelph, Oakville and rural townships)? Until a source is read Plot adds no value and reports "not checked".

G22. **Maximum slope at property lines and the wall threshold. OPEN.** A note "grades will be met within 3:1 at property lines" and a note that structural design of a wall over 0.60 m on a property line is shown and approved appear on sampled sheets from one municipality. Is 3:1 at property lines general or specific to it? Is the 0.60 m wall threshold a requirement or a plan note?

G23. **Private road and condominium driveway grades. OPEN.** Private roads were drawn at 0.50 to 0.72 percent (minimum 0.50) and condominium driveways at 2.00 percent in the sample. Is there a rule for a private road minimum grade or a condominium driveway grade?

G24. **Runoff coefficient from imperviousness. OPEN.** One plan derived C as 0.70 I + 0.20. Whose formula is it, for which return period, and may a Toronto plan use it? Until answered, `runoffCoefficientMethod` `imperviousness` takes user-supplied parameters only.

G25. **Infiltration trench storage credit. OPEN.** The sampled plans show 0.9 m of clear stone at a 40 percent void ratio with groundwater at least 1 m below the trench. How should the storage credit be computed (void ratio, depth, water table clearance)? Plot uses only depths the user supplies.

G26. **Rooftop ponding. OPEN.** Ottawa-area sheets show a 0.15 m ponding depth and 1.89 L/s per drain. Treat as user inputs; confirm no rule applies.

G27. **Persons per unit for sanitary catchments. OPEN.** One regional table gave 4.2 persons per single-family unit. Should Plot output unit counts only, with population from section 18?

G28. **Block-level grading limits. OPEN.** Acceptable block slopes (1.1 percent was common on one large plan; 2.5 to 3.6 percent on steeper blocks) and when a retaining wall is implied between blocks.

G29. **First floor above the street outside Toronto. OPEN.** A condominium row showed FFE about 1.0 m above top of curb; Toronto uses road centreline less 1.7 m for the basement floor (G11). Which default for non-Toronto lots?

G30. **Sections as an output. OPEN.** Should sections (H 1:250, V 1:100, where a site meets a valley) be an output at all, before an elevation profile tool exists?

G31. **Conservation authority data licences. OPEN.** Regulated area and hazard mapping from conservation authorities (for example TRCA) would feed the survey and constraint layers, but each authority publishes under its own terms. Confirm the licence of each dataset before it becomes a layer or a fixture (SPEC section 17).

## Survey datum (recorded 2026-12-19)

S1. **Toronto survey datum.** Recorded from the earlier verification of the City's survey documents (not re-read in this pass).
- Toronto Engineering Survey Standards for Consultants, 3rd edition, May 2024, Chapter 1 ("Integrated Survey", "Geodetic Control Network"): vertical datum "CGVD 1928 Pre-1978 Adjustment" (CGVD28); horizontal datum NAD27 on MTM Zone 10 (central meridian -79.5, scale 0.9999, false easting 304 800 m), with the requirement to supply NAD83 "when legislated by the Province of Ontario". NAD83 (CSRS) is not named in that standard. GNSS must not be used for elevations.
- Ontario GO-ITS 544TES v1.0 (approved 2024-02-29): CGVD2013 is the official provincial vertical datum. CGVD28 stays accepted for legacy projects and becomes historical (not accepted) five years after the standard became official, about February 2029; legacy data is transformed with the HTv2.0 method. The standard binds Ontario public service ministries and parties submitting data to them; municipalities need not comply individually unless they submit data to those ministries (2.5.2). NAD83 (CSRS) is the Ontario horizontal datum (GO-ITS 541TES).
- `research/topographic-surveys.md` assumed NAD83 (CSRS) for Toronto from a web snippet; it is corrected there.
- Open: the Plot default for a Toronto survey. Suggested: read and store the datum per file, default Toronto to CGVD28 (pre-1978) and MTM 10 (NAD27), warn that newer surveys may be NAD83 (CSRS) and CGVD2013, and never convert CGVD28 to CGVD2013 with a constant (only a published HT2 grid or a user offset). SPEC.md 308 still says "default NAD83 / UTM 17N for Toronto" and needs the maintainer's decision.

S2. **Ground to grid scale factor. OPEN.** Sampled surveys and plans state ground distances and a combined scale factor of the form 0.9999xx. Where should Plot apply it (import, on request, on sheets), and should the sheet label distances "ground" or "grid" by default? No factor is assumed.

S3. **MTM zone 9 and zone 10 and UTM zone 17 presets. OPEN.** The CRS picker gains these presets. Please confirm the parameters and the realization for each (NAD83 original, NAD83 (CSRS) with its epoch, NAD27 for Toronto engineering surveys) and which is the default for Ottawa, the GTA and Toronto surveys. Related to S1.

S4. **Vertical datum reading. OPEN.** Every sampled topographic survey that names a vertical datum names CGVD28 (several with the 1978 adjustment); none named CGVD2013. Confirm the warning wording when a project and a survey differ, and that no constant conversion is offered.

## Site plan (open)

Raised while specifying site plan mode (SPEC.md section 20, 2026-12-19). No values are proposed here: each item says what is missing. Until an item is answered, the generator reports the rule as "not checked: no standard loaded".

P1. **OBC fire access route values. OPEN.** OBC Division B 3.2.5.5 (location of access routes, entrance and hydrant distances) and 3.2.5.6 (route width, centreline radius, overhead clearance, change of gradient, dead end turnaround, surface and loads) are in `rulesets/ontario-building-code/fire-routes.json` (2024 Compendium), transcribed from a separate reading and used for blocks; the verbatim text was not checked. Please confirm the edition in force on the application date, whether Toronto applies the same figures, and give the verbatim text and page for each so `ontario-building-code/fire-access.json` can be transcribed. Gradient and hydrant distance checks also need a proposed surface and hydrant points.

P2. **Toronto Fire Services apparatus and route minimums. OPEN.** Municipal Code Ch. 880 leaves minimums to what Fire Services vehicles need, and the fire route designation form carries no geometry. The Toronto Aerial Fire Truck dimensions (Curb Radii Guideline 6.0, p. 7; tables on pp. 23 to 25 are images) are not published in reachable text. Until answered the fire apparatus is a user-entered design vehicle, marked unverified. Please obtain the apparatus drawing and turning radii from Fire Services.

P3. **Waste collection requirements revision. PARTLY ANSWERED.** The Solid Waste Management Services requirements were read at the May 2023 revision (pp. 20 to 32, 47 to 50). The web page says later revisions exist, and the multi-residential curbside section (pp. 23 to 27) was not captured. Please confirm the current revision and read pp. 23 to 27 before the waste ruleset is relied on. Bin room sizing for multi-residential buildings is not captured at all.

P4. **Parking Zone and Bicycle Zone boundaries. OPEN.** Table 200.5.10.1 depends on Parking Zone A, B or other, and Chapter 230 on Bicycle Zone 1 or 2 (Zone 1 is described as bounded by the Humber River, Lawrence Ave., Victoria Park Ave. and Lake Ontario in the backlog). Plot has no zone polygons. Default: the user picks the zone on the Rules step. Please say whether to ship the schedule maps as data and where the authoritative boundaries are published.

P5. **Which guideline governs a building, and its status. OPEN.** The Mid-Rise Building Design Guidelines (2024) cover still reads DRAFT; no Council adoption date was found. No source read says by height or type which of the mid-rise, tall building or townhouse and low-rise documents applies to a given building. Plot shows each guideline row with its document and status, and lets the user choose the document. Please confirm the 2024 status and any applicability thresholds.

P6. **Angular plane origins. OPEN.** The 2024 mid-rise guidelines contain no angular planes; the 2010 Performance Standards 4A and 5A to 5B do, and 5B was not adopted by Council in 2010 (2024 guidelines p. 4). The origin of the front plane (0.8 times the right-of-way width) comes from a rationale paragraph, not the standard heading. Please confirm whether the 2010 planes are still applied and which origin is used for each.

P7. **Soft landscaping rules in Chapter 10. OPEN.** A text search of Chapter 200 finds no surface parking landscaping rule, and 10.5.50.10 was not read in the zoning verification. Soft landscape shares and buffers are therefore "not checked". Please read 10.5.50.10 and the landscaping provisions for the RA, RT and commercial residential zones and transcribe them.

P8. **Zones beyond RD, RS, RT and RA. OPEN.** RAC (15.20, said to match RA) and the Commercial Residential and other mixed-use zones are not transcribed, and mixed-use sites need them. Please say which zones to support first.

P9. **Gross floor area and lot coverage definitions. OPEN.** The massing placer sums whole floor plates for GFA and measures coverage on the first storey plate. The Chapter 800 definitions of "gross floor area" (exclusions for mechanical, parking, amenity and so on) and "lot coverage" were not read. FSI and coverage rows are labelled estimates until they are.

P10. **Accessible exterior paths of travel. OPEN (source not read).** O. Reg. 191/11 Part IV.1 returned 403. Search summaries give a 1,500 mm clear width, 1:20 running slope and 1:15 ramps, with section numbers that disagree (80.21 to 80.27), so none is encoded. Please save the text as PDF and confirm widths, slopes, curb ramps and rest areas.

P11. **Private streets and common element roads. OPEN.** DIPS 4.2 (mews: pavement, length, unit cap, sidewalk, trees, hammerhead per DIPS-6) is read but its diagrams are scans, and the hammerhead geometry is not captured. Whether a POTL or condominium road is held to the same standard is not stated. Please confirm.

P12. **Underground parking structure. OPEN.** Plot draws an outline, a ramp and a count of spaces by floor area. Curved ramps (December 2026): the centre line radius of 7.5 m and lanes of 4.0 and 3.5 m are conditions City of Toronto staff asked for on one site (tribunal decision PL171166), not a by-law. Kitchener's Urban Design Manual gives a two-way curve 9.10 m wide with a 0.50 m median but no radius for it, so Plot uses the 5.5 m inside radius the manual gives for a one-way ramp. No curved size was found for Ottawa, Mississauga, Hamilton, Vaughan, Brampton, Markham or Oakville. The 6 m radius below which a curve fails, the 12% warning in the inside lane, measuring slope there at all, and trying a circle from three levels are Plot suggestions. Kitchener's figures come from a separate study's reading of the manual and were not checked again. To confirm: those suggestions, with a traffic engineer; the 50% gain in homes at which Plot goes underground by itself, and the cost of a space (Brampton, 2021 dollars), which are defaults and not standards. Requirements for ramp grade, headroom, ramp width and the structure itself (OBC and the zoning text) are not transcribed. 10.5.80.10(2) says at least 50 percent of apartment parking, other than required visitor parking, must be "in a building or underground structure"; whether a podium garage above grade counts as "in a building" for the layout generator needs confirming.

P13. **Driveway spacing, sight triangles, snow storage, lay-by and drop-off. OPEN.** Municipal Code 743-43A leaves sight distances to the General Manager with no number; no Toronto driveway spacing, snow storage allowance or lay-by dimension was found. These stay advisory or "not checked". Please say whether Toronto Transportation Services publishes them.

P14. **Toronto Green Standard status for site plan rows. PARTLY ANSWERED.** The TGS page says Version 4 applies to applications received on or after 2022-05-01, with Interim Version 4 checklists and some measures voluntary from 2026-06-02 (Bill 98). The `site-features.json` ruleset needs the tier and mandatory or voluntary flag per measure, and EC 1.3 Specifications 9 and 10 (tree spacing and distance) were taken from the draft guideline transcription. Please confirm each against the current checklists.

P15. **Landscaped area definition. OPEN.** Sampled site plans count walkways, retaining walls and berms as landscaped, soft surface only, or report both. The ruleset must name its definition; statistics show soft, hard and total. Related to P7 and T7.

P16. **Amenity rate and user override. OPEN.** Observed per unit: 4.0 to 6.2 m2 (apartments), 30 m2 for common-element townhouses, 5 percent of area for back-to-back townhouses, 2.5 m2 per bedroom for a tot lot. Which does the ruleset use, and how is a user override validated?

P17. **Visitor parking and on-street credit. OPEN.** Required rates differ (0.25 per unit, 0.1 per unit after 12 units) and provided is often lower than required. Does the check allow an on-street credit as visitor parking (one guideline credits it)?

P18. **Snow storage rate. OPEN.** No standard found (see P13). Sampled sites draw 0.6 to 2.7 m2 per unit and one 184-unit site trucks snow off. Keep as an optional quantity with a user-entered rate?

P19. **Fire route geometry as drawn. OPEN.** Sampled sheets label 6.0 m width, 12 m centreline radius and 6 to 9 m curb radii; the code's values (6 m, 12 m, 5 m, 1 in 12.5, 90 m) are now in `rulesets/ontario-building-code/fire-routes.json`, transcribed and not yet checked against the text. See P1.

P20. **Facing block separation geometry. OPEN.** Guideline separations (15 m between facing townhouse blocks across a lane or open space; 6.0, 4.5 and 3.0 m along walkways) apply to different geometries. Which geometry does each test?

P21. **Condominium and freehold statistics. OPEN.** Many sites mix common-element and freehold lots and print separate tables. Section 20 plans one parcel at a time: how should freehold lots inside a condominium site be reported (form C)?

P22. **Tower separation to neighbouring buildings. OPEN.** Plot checks towers on the same block and the distance to lot lines. Sheets dimension separation to an existing neighbouring building, not only the site's own towers. Include neighbouring buildings in the check?

P23. **Background imagery. OPEN.** Some sheets overlay the site plan on aerial photos with grading percentages. Is an aerial layer an export option, and under what licence?

P24. **Phase and severance lines. OPEN.** Multi-parcel sites show severance boundaries and retained buildings on the severed lots; the generator plans one parcel.

P25. **Variance threshold defaults for relief flags. OPEN.** In form B some "provided" cells exceed the control (a height of 28 m against 14.5 m in one sample). Confirm the minor variance threshold defaults.

P26. **Automatic scale. OPEN.** Sampled site plans use 1:75 to 1:750 because sites vary 100 times in area. Should the scale be chosen automatically per sheet size?

P27. **Guideline values from the best-practice study. OPEN.** The values listed in `research/site-plan-best-practice.md` section 3 (guideline values, soil volume by tree size, canopy spreads, spacing) come from public guideline extracts. Each must go through the verification step and be given a status before it becomes a `guideline` row.

## Plans and drafted sheets (open)

Raised while specifying the drafted sheet changes and the access point and lot line inputs (SPEC.md sections 4.4, 4.5 and 11.5 to 11.6, from `research/plan-conventions.md`). Observed values are observations from published plans, not standards. No value is proposed here.

D1. **Sheet sizes and scale series. OPEN.** Which sheet sizes and scales do municipalities require for draft plans (the sample used ARCH D on 21 of 30, ARCH E, tabloid, and 1:250 to 1:2500)? Is an automatic "largest scale that fits" acceptable as the default?

D2. **Sight triangle and corner treatment by road class pair. OPEN.** Sampled notes give 3.5, 7.5, 9 and 15 m for different class pairs and curb returns of 5 to 9 m, in municipal wording that differs. A source is needed for each pair before it becomes a ruleset item (`road.sightTriangle.*`).

D3. **Example ruleset road class defaults. OPEN.** Observed ROW widths (lane 7.5, local 17 to 20, minor collector 19 to 22, collector 22 to 24 m) could seed `rulesets/example/road-classes.json`. They are design defaults, not standards. Confirm that seeding is wanted and how they are labelled.

D4. **Single detached equivalent factors. OPEN.** Factors (detached 1.00, street townhouse 0.76 to 0.81, back-to-back 0.49) were seen on sheets from one regional municipality. Who publishes them, and are they by-law, policy or development charge values?

D5. **Wording of the s. 51(17) lettered block and the approval block. OPEN.** The lettered list a) to l) and the optional approval block differ by municipality. Confirm the item wording to use and that Plot leaves every certificate and approval box empty.

D6. **Reserve, residential reserve and widening blocks. OPEN.** When is a 0.3 m reserve required, how wide is a widening on each road class, and when is a residential reserve block used? The sample shows widenings of 2 to 6 m and reserves at street ends and arterial frontages. Municipal conditions are needed.

D7. **Default numbering convention. OPEN.** Convention (1), lots then blocks continuing, was about two thirds of the sample. Is that the right default, and does any municipality require another?

D8. **Street names on drafts. OPEN.** Lettered placeholder names ("Street A") were the norm. Confirm the placeholder scheme and whether names are user entries.

D9. **Reference plan sheet content. OPEN.** Which statements and boxes must a draft reference plan show, and which Plot must always leave empty (deposit statement, registrar's box, certificate)? The sampled sheets carry a deposit statement and a certificate quoting the Surveys Act and the Land Titles Act.

D10. **Control point table and accuracy wording. OPEN.** Sampled registered plans print a control point table, a "to urban accuracy" note citing a regulation and a coordinates caution. Confirm the wording and regulation reference Plot may print, and that Plot never claims a coordinate accuracy.

D11. **Access point rules. OPEN.** Is there a municipal or fire access rule that a single access point triggers (units served, length, emergency access)? Which minimum spacings to the next access and to intersections apply, by road class? No threshold is assumed.

D14. **Right-in, right-out only access in a subdivision. OPEN (see D11, Y10).** In subdivision mode, where the only access, or the only full-movement access, is right-in, right-out, Plot still proposes the street network and raises the advisory check `design.access.riroOnly` on the Check step and in the exports (SPEC 4.4). In site plan mode a single right-in, right-out access is allowed with only the single-access note. Is there a municipal, fire or transportation rule that sets when a right-in, right-out only subdivision is not acceptable (units served, street length, a second full-movement or emergency access)? A threshold would be a ruleset item, `access.riroOnly.units.max` (the check then fires only above it, with its citation); none is assumed.

D12. **Lot line role definitions. OPEN.** The by-law definitions of front, exterior side, interior side and rear lot lines for corner, through and irregular lots (Toronto Chapter 800 and other municipalities) are not transcribed. Which line is the front of a corner lot, and which setbacks apply to a second front? Until then Plot applies the plain geometric reading and says so.

D13. **User-supplied plans and copyright. OPEN.** A real plan is read in the browser and not uploaded. Confirm that embedding a user's PDF in a saved project is the user's choice, and whether the project file should warn before it is shared.

## Park system (open)

Raised while specifying the park system (SPEC.md section 22, from `research/site-plan-best-practice.md`). Observed values are observations, not standards.

K1. **Parkland creditability. OPEN.** Whether retained tree groups, trails and plazas under a minimum count toward parkland varies by municipality (one plan excluded 3.3 ha of tree groups from 23.0 ha of parks). Each toggle needs a default and a citation.

K2. **School and park pairing. OPEN.** All neighbourhood parks in one plan sat next to schools. Should Plot treat a school block as a required neighbour in the greenway style, or only a preference?

K3. **Population basis for per-1,000 and per-unit overrides. OPEN.** Which persons per unit and which unit count (net or gross) apply when a target is expressed per 1,000 people or per unit? Related to Y2 and Y7.

K4. **Hierarchy classes and walking distance. OPEN.** Size classes (community, neighbourhood, parkette, square) and the walking distance (about 400 m observed) vary by municipal parks plan. Sources are needed before they are rules.

K5. **Minimum size and frontage for plazas and squares. OPEN.** One secondary plan requires 0.3 ha and two public frontages for an urban plaza to count. Confirm, and say how it relates to item 8 (park block frontage) and the Ottawa manual.

K6. **Definition of total public greenspace. OPEN.** Which parcels (natural features, major open space, stormwater, pathways, school fields) belong in the greenspace share and the per-1,000 figure?

K7. **Stormwater blocks beside parks. OPEN.** Ponds sit beside parks so the space reads as one (4 of 7 in the sample) yet do not count as parkland. Confirm that a shared edge never changes the ledger.

K8. **Private common open space in cluster plans. OPEN.** Do condominium common elements count toward parkland or only toward a landscaped open space share?

K9. **Minimum public access width for a park. ANSWERED.** Plot flags a park, open space or park block with no public access (own frontage on a public street, or a public walkway block that fronts one; SPEC 22.1, check id `design.park.publicAccess`). The access width used is the design parameter `OpenSpaceParams.accessWidth` (6 m), not a standard. No municipal minimum park frontage or minimum walkway access width has been sourced. If one is found it becomes `park.frontage.min` in a ruleset, and the check uses it with its citation. Related to item 8, K5 and Y1. Answered (maintainer, December 2026): the 6 m default stands as a design default.

## Title layer and constraint treatments (open)

Raised while specifying the title layer and treatments (SPEC.md sections 21.11 to 21.15, from `research/title-and-survey-reading.md`). Statute and regulation references in that note are tagged to verify. No value is proposed.

T1. **Default limits by easement type. OPEN.** Servicing easement (no building, no trees over the pipe), hydro or utility corridor (no building, low planting), access (passable and connected): who publishes each limit, and what are the numeric values (planting height, clearance from a pipe, minimum clear width)? Until sourced they are `open-question` and "no standard loaded".

T2. **Register PDFs or paste only. OPEN.** Should Plot read register PDFs (text grouped by columns) or accept pasted text only?

T3. **Easements through proposed streets. OPEN.** Streets and parking over easements are open consent items. Is that right for every holder class, and what does a municipality accept?

T4. **Holder classes needing stronger treatment. OPEN.** Pipelines, high-voltage corridors and gas mains may block streets and parking, not only buildings. Which holder classes, and on what authority?

T5. **Building-only keep-clear regions in the generators. OPEN.** How does the lot placer take a region that constrains buildings but not lots (hole, overlay on the envelope, or a post-check)?

T6. **Showing a burdened lot on the draft plan. OPEN.** The wording and symbol for "subject to easement" on a lot, and whether the part and instrument are printed.

T7. **Landscaped area credit over an easement. OPEN.** The treatment "count in landscaped area" depends on the landscaped area definition (P15). Which municipal rule allows soft, hard, parking and driveway over an easement, if any?

T8. **Right-of-way treatments. OPEN.** What standard applies to "keep as road or driveway" and "keep as paved through-way" (private street width, connection)? Related to P11.

T9. **Plan number forms. OPEN.** Treating `99R00001`, `99R-00001` and older registered plans without a division prefix as one plan when the digits match: confirm with a practitioner.

T10. **Direction and capacity codes on a register. OPEN.** The rule that the owner in "parties from" is burdened and in "parties to" benefits, and the meaning of capacity codes such as BENO, are practice, not read from a source.

T11. **Qualifier effects. OPEN.** Whether a Land Titles conversion qualified parcel needs the qualifier dealt with before a plan of subdivision.

T12. **Conditions of draft approval and site plan agreements. OPEN.** The Planning Act s. 51(25), s. 51.1 and s. 41 items in the research note were read from descriptions, not the statute text. Verify before they appear as prompts.

T13. **Release or relocation supersession. OPEN.** Does a subdivision agreement usually supersede older obligations on title, and what evidence does Plot ask for before dropping a released item from the checks?

T14. **Register age. OPEN.** Whether any age of a register print is a standard. Plot shows the print date and survey date side by side and no number of years.

T15. **Airport zoning and similar notices. OPEN.** A notice names a regulation but carries no geometry. How should a height limit surface be entered and shown?

T16. **Type default limits in `rulesets/survey-constraint/type-defaults.json`. OPEN.** The default treatment per easement type (keep as open soft landscaping for servicing, utility and other; count in landscaped area for access; keep as road for an existing right-of-way) is a Plot design default, and the six limit rules there (no building, no trees over the pipe, low planting only, passable and connected) are `open-question` with no value. They wait on T1, T7 and T8.

T17. **Private roads kept as roads. OPEN.** A right-of-way labelled private road or private lane and kept as a road is taken out of lot land and kept clear of buildings, but it never joins the public street network, so it gives no park access and no street frontage. Is that right where a municipality accepts a private road as frontage (for example a common element condominium road)?

T18. **Survey's own plan number. OPEN.** "PART 7, PLAN 99R-00001" on a survey is paired with a part on the survey only when the plan matches the survey's own reference plan. Plot reads the own plan from the title block text ("PLAN OF SURVEY OF ... PLAN 99R-...") or the input. A practitioner should confirm how adjoining parts are labelled in practice.

T19. **HP and LP point codes. OPEN.** Plot reads HP and LP as high and low point on a grading plan and as hydro pole and lamp pole on a survey or topographic plan. The codes are survey-company practice, not a published standard; confirm, and say whether a legend on the sheet should override.

## Subdivision layout parameters (open)

These are generator parameters (design judgement), not by-law values. Each should either become a cited standard or stay a design default.

Y1. **Park block minimum width. ANSWERED.** Leftover land counts as a deliberate park block when at least 85% of it lies within a 20 m wide usable shape and it opens onto a street for at least 6 m (`OpenSpaceParams.parkMinWidth`, `minUsableShare`, `accessWidth` in src/generators/lots/index.ts). Is there a municipal parkland standard for the least width or frontage of a dedicated park block (for example a parkland dedication by-law or parks design guideline)? Answered (maintainer, December 2026): 20 m usable width and 6 m access stand as design defaults.

Y2. **Walkway block minimum width. ANSWERED.** A leftover strip joining two streets counts as a walkway block at 6 m wide or more (`OpenSpaceParams.walkwayMinWidth`). Which standard sets the width of a mid-block pedestrian connection block, and does it depend on length? Answered (maintainer, December 2026): 6 m stands as a design default.

Y3. **Intersection angle tolerance. OPEN.** The curvilinear proposer lets a side street meet the collector up to `SEARCH.maxTurn` off square (src/principles/curvilinear.ts), a search setting. No intersection angle standard is loaded for Toronto local streets; what minimum angle (or maximum skew) applies, and should the proposer read it from the engineering ruleset? **Partly answered (December 2026).** Richmond Hill: 80 to 100 degrees between street centre lines (Standards and Specifications Manual, Division C, C1.3.3), loaded as `road.intersection.angle.min`. Elsewhere Plot uses 70 degrees (`design.street.intersection.angle`), the least angle Toronto's Curb Radii Guideline sizes corners for (6.5.4), which is the range of its tables and not a stated minimum. The City of Waterloo's Volume 4, Table V4-1, gives 90 degrees and a straight approach of 30 m on a local street and 60 m on a collector or arterial; it is not loaded, as no Waterloo street standard is. Kitchener, Vaughan, Hamilton, Clarington and Grand Valley: not found yet. Reported by a web search and not read at the source, so not used: Milton 85 to 90, Kawartha Lakes 80 to 90, Pickering 70 or 80 to 90 by class, Durham Region 70, the ITE Traffic Engineering Handbook 75 and the AASHTO Green Book 60 (US). The straight length before an intersection is not checked.

Y4. **Offset junctions. ANSWERED.** Courts on either side of the collector are placed independently, so their junctions can be offset by a few metres (about 7 m on the Sample suburb). Is there a minimum offset between junctions on opposite sides of a local or collector street (or should they line up as a four-way intersection)? Answered (maintainer, December 2026): junctions either line up or sit apart (Y5). Lined-up junctions make four-way intersections, which need traffic control: an all-way stop, or a signal where warrants are met. Plot flags each four-way intersection it creates as needing a traffic control review; it does not do warrant analysis (that needs traffic volumes).

Y5. **Junction spacing. ANSWERED.** The hierarchy style keeps junctions on opposite sides of a street either lined up or at least 60 m apart (`layout.junctionSpacing` in patterns/presets.json), a design default. Which standard sets the minimum offset between junctions on a local or collector street? Answered (maintainer, December 2026): lined up or at least 60 m apart is fine as a design default; see Y4 for the traffic control flag on lined-up junctions. Both paths of the hierarchy style hold to this since 2026-12-22; before, junctions up to half a street apart counted as lined up. The grid style does not yet: where a site edge is askew its streets can meet the perimeter less than 60 m apart.

Y6. **Grid block length and orientation. OPEN.** The grid style uses a 120 m block length (`layout.grid.blockLength`, rounded to whole lots of the mix's mean target frontage plus the cross street) and, when asked for east-west streets, turns them to within 15 degrees of east-west (`layout.grid.tolerance`). Both are observations (median block length; one solar orientation guideline), not cited standards.

Y7. **Cluster (conservation subdivision) node size and share kept. OPEN.** Since Phase 7d the cluster style is a conservation subdivision (SPEC 6.3): compact development nodes of courts grow from the access points until they hold `1 - layout.cluster.openSpaceShare` of the land less natural features (default share kept 0.5), keeping `layout.cluster.featureSetback` lot depths (default 1) off natural features; the rest is conservation blocks. Courts are at most twice `courtLength` long. Design defaults (replacing the earlier 30% open space, `greenShare` and `greenDepth`). Does any municipality or conservation authority set a share of land to keep, a node size, or a setback of development from natural heritage features for a conservation subdivision?

Y8. **Hierarchy search settings. OPEN.** `HIERARCHY` in src/principles/hierarchy.ts (station step, crescent worth, band depths tried, crescents per side, collector options, connector reach, and the frontage a metre of street must earn when two networks are compared) are search settings, not standards. Recorded so a reviewer can see what drives the layout.

Y9. **Access-bound network settings (Phase 7c). OPEN.** Streets meet the boundary only at confirmed access points (SPEC 4.4). The numbers that drive it are drawing tolerances and search settings, not standards: an end within 2 m of the boundary is on it, within 1 m of a point is at it (`NETWORK` in src/principles/boundary.ts); a street end on the boundary elsewhere is walked back until a court fits with its tip a lot depth from the edge and its bulb centre a bulb radius plus a lot depth from it, keeping a stem of at least twice the bulb radius or a local right-of-way; two full-movement points are joined by the collector only where the straight line between them stays at least 1 m inside the site from 10% to 90% of its length (`SEARCH.pairClear`, `pairMargin`). Should a court's least stem length, or its clearance from the site edge, come from the engineering ruleset?

Y10. **Access spacing and throat length. OPEN (see D11, D14).** `minSpacing` on an access point is applied as the least distance to the next access point and to the first internal junction (the throat). No ruleset supplies a value, so nothing is checked unless the user sets one. Which spacing and throat length apply, by external road class and movement type?

Y11. **Future connections. OPEN.** A future connection's temporary turning area takes the bulb (turning circle) rule of the engineering ruleset (`road.culdesac.*`); a temporary turning area may be smaller, or a hammerhead. The 0.3 m reserve block across the end (SPEC 6.3) is not built. Which standard sets a temporary turning area, and is the reserve always required?

Y12. **Grid extent. OPEN.** With the network kept inside the site, the grid stretches or shrinks its block length to a whole number of blocks so the outer cross streets sit a row of lots in from the edge, and a street stops at the outermost street it crosses unless the stretch beyond holds a court (bulb radius plus a lot depth plus half the other street plus a stem). Land beyond the outer rows deeper than the maximum lot depth is left as back land. Design defaults.

Y13. **Lot fabric settings (Phase 7c). OPEN.** A court's curb return is a pinch when it turns toward the block by 30 degrees or more and the circle turns back about as far (`PINCH_TURN` in src/generators/lots/index.ts); side lot lines there are kept square to the stem. A lot that takes in leftover land of under a tenth of its own area is not reported as merged (`FOLD_MERGE_SHARE`). The by-law reading of a lot's lines counts for the shape rules when its frontage agrees with the chain reading within 0.5% (`BYLAW_AGREE`). Geometric and reporting settings, not standards.

Y14. **Collector pinned to one access point (tried, not kept).** Letting the collector pin to one access point at a time and connect the other was tried in Phase 7c: the unserved-land score picked layouts with fewer lots (113 on the Sample suburb, 115 on the narrow site), so the collector still joins the two farthest full-movement points where the line between them stays inside the site. A reviewer may want the score to weigh lots, not only served land.

Y15. **Validity gate settings (Phase 7d). OPEN.** Every layout passes the validity gate (SPEC 7.3). A side or rear lot line is jagged when, after simplifying within 0.5 m (`jagTolerance`), it has more than 3 turns (`maxTurns`, Phase 7e; 4 while laying out, `WORKING_VALIDITY_PARAMS`) of over 20 degrees (`jagTurnDeg`); a reflex corner (a notch) of 10 degrees or more (`reflexTurnDeg`) away from the street fails the lot (not checked while laying out); a spike back on itself (a turn over 150 degrees, `HAIR_TURN`) enclosing under 0.01 m² (`HAIR_AREA`) is read as the line it sits on; a block narrower on average than 0.1 m (`thinWidth`) is a hairline (src/generators/lots/validity.ts). A lot may run past the maximum depth by half again (`ORPHAN_DEPTH_GRACE` 0.5) where that keeps a piece from being left without frontage. Design defaults, not standards. Drawing tolerances used by the clean-up (hairline width `THIN_WIDTH` 0.1 m, lattice bridge `LATTICE_BRIDGE` 1 mm, spike tolerance) are not planning values. Is there a municipal or practice rule for the number of bends in a lot line, or for how far a lot may run past a target depth?

Y16. **Conservation block access width. OPEN (maintainer-suggested default).** A conservation, natural heritage or environmental protection block needs at least 10 m of street frontage, or a public walkway of that width to a street (`OpenSpaceParams.conservationAccessWidth`; check `design.conservation.access`, SPEC 22.1). Suggested by the maintainer as a design default; no other frontage, width or shape rule is applied. Does a municipality or conservation authority set an access width (for maintenance vehicles or trail access) for such blocks?

Y17. **Four-way intersection traffic control. OPEN (see Y4).** Each four-way intersection carries the advisory `design.junction.trafficControl` ("traffic control to be reviewed (all-way stop or signal warrant)"). No warrant analysis or threshold is applied; which warrant (for example an all-way stop warrant or a signal warrant by volume) should a ruleset supply, if any?

Y18. **Lot width floor, street contact and corner budget (Phase 7e). OPEN.** The validity gate (SPEC 7.3, src/generators/lots/validity.ts, `DEFAULT_VALIDITY_PARAMS`, cited as `VALIDITY_CITATION`) fails a lot with any part narrower than 0.75 of its zone's minimum lot frontage (`narrowWidthShare`: the lot eroded by half that width must stay one piece, and opening it may lose at most 10% of its area, `narrowLoss`, since corners always lose a little), a lot meeting the street along under 4.5 m (`minStreetContact`; pie lots on a turning circle meet the arc for about 5 m), and a lot with more than 6 corners (`maxVertices`), a corner turning under 3 degrees (`straightDeg`) not counted and an arc, along the street or a rear line, counted as one edge. The maintainer asked for the full minimum frontage as the floor across the buildable depth; read over the whole lot that fails about 35 lots on the test sites (pie lots narrow toward the rear yard), so the share is 0.75 until the gate reads the buildable depth only. Block labels too small for three lines are set on one line (`LABEL_GRID` 12, the label search grid, is a drafting setting). Design defaults, not standards; there is no design-defaults ruleset file yet, so these sit in code with a citation. The same gate fails a lot whose envelope (after the zone setbacks) cannot hold a 9 m by 12 m building rectangle square to its frontage (`buildWidth`, `buildDepth`; for narrower typologies the width is 0.75 of the zone minimum frontage, `buildWidthShare`, so a 6 m townhouse lot needs 4.5 m; and never more than the two side yards leave on a detached lot of the by-law's least width), an interior angle under 30 degrees but the rear apex (`minAngleDeg`), area under 0.9 of its convex hull (`minHullRatio`), and an edge under 1 m away from the street, a doubled point or a self-intersection (`minEdge`). The rectangle search steps (`RECT_STEP` 1.5 m, `RECT_SEARCH` 12 placements) are search settings, not planning values. Is there a municipal or practice rule for a minimum lot width along its depth, a minimum street contact for pie lots, the number of corners a lot may have, a minimum buildable rectangle per typology, or a minimum lot corner angle?

Y18 (Phase 8 update). The gate's limits and the lot cutter's limits now sit in rulesets/plot-design-defaults/lot-layout.json, each cited "Plot design default, see OPEN_QUESTIONS Y18". The lot cutter adds these rules:
- `design.lot.sideSkew` 15 degrees: a shared side lot line must be within this of square to the street. A through lot's side line needs to be square at one street end only.
- `design.lot.depthToWidth` 6: the most depth per metre of frontage.
- `design.lot.neighbourArea` 1.5: the largest area ratio between two lots of one typology beside each other. Corner and knuckle lots are exempt; lots of different typologies are not compared.
- `design.lot.rearNeighbours` 3: the most lots behind one lot.
- `design.lot.throughShare` 5%: the largest share of through lots.
- `design.lot.drivewayFrontage` 4.5 m: the street length each lot keeps clear of the curb returns.
- `design.lot.labelInset` 3 m: the depth inside a lot that must hold its label.
- `design.lot.cornerExtra` 1.5 m: extra width for corner lots, added to the by-law's side-street yard difference.
- `design.lot.maxWidthFactor` 2: a run is not cut into lots wider than twice their typology width. Such a run is left as an open space candidate instead.
- `design.lot.cornerFrontAngle` 60 degrees: two street frontages of one lot must be either about parallel (within the side skew, a front and a back) or meet at this angle or more (a corner). Anything between is a wedge and fails.

Settings in code that are not planning values:
- `AREA_STEP` 1 m, `WIDEN_STEP` 1 m, `WIDEN_TRIES` 8, `ATTEMPT_BUDGET` 240, `SPLIT_LEVELS` 6 (search settings).
- `PIVOT_EDGES` 2: a line between two cells too far off square is turned square this many shortest edges (`design.gate.minEdge`) past the corner.
- `WALL_MATCH` 0.05 m and `SAME_POINT` 1e-3 m: how near two copies of one wall corner lie in two cells or two lots (lattice tolerances).
- `LANDLOCKED_SHARE` 0.4: how far a lot may grow, as a share of the neighbour area allowance, when it takes in landlocked land behind it.
- `LATTICE_CRUMB` 1e-4 m²: hairline crumbs of the boolean lattice this small that no piece can take are dropped, not kept as land.

Open questions:
- Is there a practice rule for these values?
- Should a large knuckle lot at an inside bend be allowed (see Y19)?

Y19. **Knuckle lots at an inside bend (Phase 8). OPEN.** Where a street bends round a block at a reflex corner (the perimeter block outside a ring street, for example), the block's corner land behind the bend can only reach the street through the lot that wraps the corner. Plot gives that land to the knuckle lot. The lot is exempt from the neighbour area ratio and the depth-to-width check, as corner lots are, so on a 32 m deep block it is about 4 times the area of its neighbours. The alternatives are worse: a 45 degree side line fails the side skew, and land left behind the lots is back land. Is a large knuckle lot acceptable, or should the street layout chamfer or round the inside bend so that the corner land is smaller? Pocket lots raise the same question: a lot that takes landlocked land at a site corner behind it is exempt from the neighbour area ratio up to 2.5 times the median lot of its typology (`design.quality.endLotArea`). Is that acceptable, or should such land become a numbered future block?

Y20. **Quality targets from final plans (Phase 8). OPEN.** The per-site quality report (src/generators/lots/quality.ts, `design.quality.*`) compares a layout with targets taken from a study of registered final plans of subdivision. These targets are reported, not gate failures:
- interior depth within 1.5 m of the block face depth for 95% of interior lots;
- at most 3 widths per face, with frontage variation under 0.12 along a row of one typology;
- side lines within 5 degrees of square, with 15 kept as the hard fail;
- at least 80% of lots with 4 corners, at most 20% with 5 or more, and none over 7;
- corner lots at most 3.5 m wider than the interior lots of their typology;
- end lots at most 2.5 times the median area and at most 20% of lots;
- 0.1 to 0.25 non-lot blocks per lot.

These parts of the study are not implemented yet:
- a 0.30 m reserve across every street stub at the site boundary;
- a 3 m daylight chamfer on corner lots at right-angle intersections;
- the court geometry: 16.5 m right-of-way, about 15.25 m bulb radius, 5 m entry flares;
- the leftover width rule: under 6 m merged into the end lots, about 6 m a walkway block, 8 to 15 m an access block, and at least 15 m by one lot depth with no frontage a numbered future block;
- frontage drawn from a short menu of widths in runs of 3 or more, rather than an equal share of the spare length.

The corner width target can conflict with the by-law. Toronto's side-street yard adds its difference over the side yard to every corner lot, and the by-law wins. Are these targets right for Ontario practice, and which should become rules in an engineering-standards ruleset?

Y21. **Block depth advisory and leftover frontage lots (Phase 9). OPEN.** The advisory `design.block.depth` (src/generators/lots/blockDepth.ts) reports a block face whose median depth is more than 3 m (`design.block.depthTolerance`) off two lot depths between streets or one lot depth to the site boundary, or deeper than the maximum lot depth, or whose depth runs off that band for more than 5% of its readings (`design.quality.depthShare`) over at least the narrowest lot the depth-to-width ratio allows. Is 3 m the right tolerance, and should a face against the boundary allow up to the depth grace rather than the maximum depth? The lot cutter now makes a lot of any street-fronting leftover piece with the smallest minimum frontage and area in the mix where a legal lot fits, and splits a lot with twice the minimum frontage and area of its typology. A strip takes runs of at least 3 lots of one typology (`design.quality.runMin`), and the site mix is held within 5 points (`design.quality.mixGap`, the Phase 2 acceptance test). Small park blocks the lot fabric lays out (some under 600 m²) now count as park land in the land budget: would a municipality accept such blocks as parkland conveyance, or should a minimum park block size apply before they count?

Y22. **Through lots and block tips (2026-12-22). OPEN.** Decided for layout: a wedge block between converging streets takes through lots with a fenced rear on the second street, and its tip becomes a parkette. Still to confirm per municipality: which street is the front in the by-law, the setback and fence height that apply along the second street, and whether the municipality accepts a small tip parkette as parkland or only as a landscape block. The gate's limit of 5% through lots per site can be exceeded on a small site with a wedge block; is 5% the right limit? The Sample suburb grid has 11 through lots, 5.8%, since its junctions were squared up (2026-12-22).

Y23. **Lots marked for review (2026-12-22). ANSWERED.** Leftover street land joins the lot beside it, which keeps every by-law minimum and is marked for review. The limit on a piece that may join (under two typical lots, `JOIN_LOTS`) is a design setting. Is it the right point to say land is undivided rather than left over? Answered (maintainer, 2026-12-22): yes. Land the size of two or more typical lots stays red until Plot can divide it properly. Since the same day this holds for land behind the lots that no street reaches as well: it is shared among the lots along it by carrying their side lines through, and where that fails and it is the size of two lots, it is red.

Y24. **Trips per home. OPEN.** The traffic estimate takes 9.43 vehicle trips a day per home, the daily rate for a detached house (ITE land use 210), read on 2026-12-22 in City of Portland, Appendix: Development Review Land Use Categories and Trip Rates (from ITE Trip Generation, 11th Edition). The ITE manual itself was not read. The same table gives 6.74 for attached houses and apartments; Plot uses 9.43 for semis and townhouses too, which keeps the estimate on the high side. Should attached homes take the lower rate, and is there an Ontario source to prefer? The Transportation Tomorrow Survey was read in December 2026: it counts residents' own trips, not every vehicle at the site, so it can stand beside these rates but not replace them (`docs/proposals/travel-survey.md`).

Y25. **Traffic volume by street class. OPEN.** Toronto divides local streets from collectors at 2,500 vehicles a day (Road Classification System, Table 1), which Plot reports as an advisory. Oakville Standard 8-4 (July 1995) is stricter: 400 for a minor local road or cul-de-sac, 1,000 for a local road and 3,000 for a collector. Should a ruleset for Oakville or another municipality be added, and how do its classes match the Toronto street types?

Y26. **T junctions or four-way crossings. ANSWERED (maintainer, December 2026):** in the hierarchy style, T junctions at least 60 m apart are used, and a four-way crossing is allowed only where T junctions would leave land without lots, or where main streets from the access points cross. Every one is flagged for a traffic control review. Plot lays the streets out with T junctions first and tries crossings only while more than one lot depth squared of land is left that no street reaches. That measure is an estimate made before lots are drawn, not proof that no T layout exists. The rule does not apply to the grid style, whose streets cross by design.

Y27. **Walkway limits. OPEN.** Four design defaults set where a walkway may go (`plot-design-defaults/walkways`): at most 80 m long, within 20 degrees of square to the street or park at each end, 15 m or more from a block corner, and from a cul-de-sac end only where it saves a walk of 200 m or more. No municipal standard was found for them. Are they the right values, and should a link to a park be allowed for a smaller saving? On a site planned as a neighbourhood (added 2026-12-25) a walkway may be up to 120 m long, two deep lots back to back, and a block over 200 m takes one (`design.neighbourhood.block.max`, the middle of Ottawa's 150 to 250 m guideline). The 120 m is Plot's own figure.

## Rear lanes (recorded 2026-12-19)

L1. **Lane limits. OPEN.** Maximum rear lane length, the shortest distance from a lane entrance to an intersection, and whether a dead-end lane is ever allowed (and its turning area): needed per municipality before Plot checks them (SPEC 7.5).

L2. **Waste collection and fire access by lane. OPEN.** Whether collection and fire routes may use a 6.0 m lane, and what that does to lane width or the street frontage of lane-served lots.

L3. **Rear yard to a lane. OPEN.** Whether the zoning by-law in each ruleset sets a different rear yard, or a garage setback, where the rear lot line abuts a lane.

## Zoning in use and self-maintenance (SPEC 23)

Y28. **Block sizes proposed for the block brief.** When the person asks for a block and gives no size, `plot-design-defaults/blocks.json` supplies one: shops and mixed use 0.5 ha, apartments and townhouse blocks 0.6 ha, a park 0.6 ha, a school 2.4 ha with 140 m of front. The shops and school figures come from search extracts of the Windsor County Road 42 Secondary Plan and the York Region District School Board criteria; the documents have not been read in full. The others are Plot choices. A pond has no default: its size depends on the land draining to it. To confirm: the figures, and which board's school standard to use.

Y29. **The main street block (mixed use typology).** `plot-design-defaults/main-street.json` gives the dimensions, each with its source: Toronto Mid-Rise Building Design Guidelines (2024), Toronto Retail Design Manual (2019), Brampton Transit-Supportive Townhouse Design Guidelines (2015), SmartCode 9.2 and the Urban Design Compendium, all read December 2026. They are guidance, not by-law standards. Plot choices with no source read: the 60 m stretch of mixed use buildings from the junction, the walkway and driveway widths, the parking court depth and the share of the ground floor that is shops. Not read: the ULI Ten Principles for Rebuilding Neighborhood Retail and the Richmond Hill at-grade retail guide (not available to this session). To confirm: the stretch, and the storeys (4 at the junction, 3 past it). Shop floor is compared with what homes can support but never held to it (maintainer, December 2026; Y30). The CNU retail primer puts a corner store of 140 to 280 m2 at about 1,000 homes and a convenience centre of 930 to 2,790 m2 at about 2,000 homes; passing traffic lowers the first figure.

Y30. **Local shop demand. OPEN.** Plot compares shop floor with what homes on the site and nearby would support, by two published methods (docs/METHODS.md, section 1): 0.84 m² a person from two Ontario market studies, and 0.63 m² a home from a worked spending example by the Congress for the New Urbanism, all read December 2026. The maintainer decided that Plot warns and never limits, since outside demand can carry the rest. To settle: Canadian household spending and sales figures in place of the American example, whether homes nearby should hold a different number of people, and whether existing shops should be counted.

Y31. **Open land between the centre and the groups of houses in the cluster style. OPEN.** Plot keeps 30 m (`layout.cluster.groupGap` in `patterns/presets.json`), a design default and not a standard. A web search summary of the Lower Salford Township (Pennsylvania) cluster provisions gives 100 feet (30.5 m) between neighbourhoods of the same development; the document itself could not be opened from the build environment, so the figure is not verified. What separation should Plot use, and does an Ontario source give one?

Y32. **Default size of shops. OPEN.** The maintainer decided that shops are sized to local demand unless the person directs more. A shops block takes four times its shop floor in land (`design.block.shops.coverage`, 25%), a Plot choice with no source read, and no less than a 139 m² corner store needs. Homes on the ground floor of a mixed use building may need relief where a zone asks for shops at grade. To settle: an Ontario source for the coverage, and whether ground floors without shops should be built so they can become shops later.

Y33. **Homes in an apartment block left blank. OPEN.** The maintainer decided (December 2026) that Plot estimates them by default, with the person's own number replacing the estimate. Plot uses 75 homes a net hectare (`design.block.homes.apartment`), inside the 50 to 80 Markham sets for stacked townhouses and apartments of 2 to 6 storeys in Angus Glen and Berczy Glen (read), though over the 70 it allows where buildings stop at 4 storeys. Clarington, Collingwood and Saugeen Shores were compared too, at the maintainer's request (docs/METHODS.md, section 2). Townhouse blocks are estimated the same way (maintainer, December 2026): 45 homes a net hectare for condominium, 60 for back-to-back and 70 for stacked townhouses. The back-to-back figure rests on one project and one draft plan. To settle: whether the figures should follow the storeys the person has in mind.

Y34. **Retail capacity and the mixed use check. OPEN.** `plot-design-defaults/retail.json` holds spending, capture and sales figures from the Southeast Courtice Commercial Needs Assessment, checked against the study's own tables in December 2026. The study gives no year or source for its spending, and one sentence credits it to "Regina residents", so the spending figures need a better source. The check's limits (300, 1,000 and 3,000 m², and a 400 m walk) are design proposals with no published source. The brief asks for "enough homes" in the walk and gives no number, so Plot asks that they support one 139 m² corner store. The low and high cases (25% either way) are a Plot choice. To settle: current Ontario spending figures, and whether section 1 of docs/METHODS.md should size shops by this method too.

Y35. **Inside a townhouse block. OPEN.** `plot-design-defaults/townhouse-block.json` holds the dimensions Plot draws rows with, taken mostly from Brampton's 2015 townhouse guidelines and Toronto's 2018 ones. To confirm: the back-to-back building depth of 18 m is worked out from draft plans (each home's lot is 13.5 to 17 m deep, less a 6 m driveway), not read from a standard; widths are 6.4 m back to back and 6.5 m stacked, from draft and site plans and Brampton; the 1.5 m sidewalk along a lane is Oakville's, which also asks for a 7.5 m private road where Plot draws 6 m; in a block under about 94 m deep a back-to-back building has driveways to the street on one side, which a busy road may not allow; stacked townhouses are given surface parking on a rear lane, where many real ones park underground; Brampton's 2015 widths (6.0 m front, 5.5 m lane) differ from its newer ones (5.5 and 4.5 m). A municipality's own guideline governs where it has one. Checked against approved plans on public file in Ottawa and Toronto (December 2026, one project's own numbers each, some read from the drawing): stacked back-to-back buildings are 11.4 to 20.5 m deep, which holds the 18 m; facing fronts are 12 to 15 m apart with one at 24.3 m across parking, which holds the 15 m; approved visitor parking is 0.13 to 0.20 spaces a home, under the 0.25 Plot asks for, so Plot's figure is on the cautious side. Oakville's by-law gives 0.25 for stacked homes. No approved plan found gives the width of a home, so that stays a default the person can change.

Y36. **Design review. OPEN.** `plot-design-defaults/design-review.json` holds eight pieces of municipal advice from Hamilton, Brampton and Ottawa, shown on the Check step for any site. They are advice, never violations. To confirm: whether these eight are the right ones to show everywhere, and which the layout should act on by itself. `research/design-gaps.md` lists the rest.

Y37. **Houses on lots. OPEN.** `plot-design-defaults/houses.json` and `src/principles/houseModels.json` hold how a house sits on a lot. The depths come from 71 builder floor plans in Oakville, Ottawa, King and Mississauga, scaled from the printed garage size by about 0.2 m either way (December 2026): precedents from a few builders, not standards. Semi-detached depths rest on one lot width. That measuring was done outside Plot and has not been repeated here. Widths come from the by-law side yards. The garage, driveway and variety figures come from municipal guidelines and are advice. The plans are Plot's own, and the short ones (11.5 and 9.4 m deep, and 14 m for semi-detached) are not measured from built houses. The number of widths and plans per lot type follows how often footprints repeat in Guelph and Brampton; the split between common and other widths is Plot's own. To confirm: a two-car garage from 11 m of frontage (Clarington uses 11.3 m); the 45 m between two houses with the same plan and front, where guidelines count houses or a share of the block; townhouses up to 12 m wide between two others (Plot's own limit, 9 m until December 26, 2026); and whether a lot no plan fits should be advice, as now, or a reason to cut the lot differently.

Y38. **Townhouse rows on bends and turning circles. OPEN.** `design.lot.sharedWallTurn` (1.5 degrees) is how far from parallel the side lot lines of a street townhouse row may be. Round a turning circle they turn about 15 to 25 degrees a lot, so homes cannot stand wall to wall; those lots go to detached houses, or to semi-detached pairs, which share only one wall, where pairs fit more homes. It is Plot's own figure, not a standard: it matches the check that places houses (section 7.6). Measuring done outside Plot on open data (December 2026, not repeated here) agrees: of 166 turning circles in Guelph, 2 have semi-detached homes and 2 have townhouses; circles in newer plans take 7 to 12 lots, 9 in the middle. So pairs on a circle are rare, and Plot's use of them there is still to settle. Each by-law measures the frontage of a pie-shaped lot on its own line (6 m back in Brampton By-law 270-2004 and Clarington By-law 84-63, 7.5 m in Oakville By-law 2014-014, 8 m in Markham, the required front yard in Milton and North Oakville); that line is to be a setting of each ruleset when those towns are added. On a gentle curve, a row could also keep its side lines parallel instead of square to the street; Plot does not draw that yet.

Y39. **Rear lanes. OPEN.** `plot-design-defaults/lanes.json` holds how Plot lays out a lane where the road standards say nothing: 6 m wide when they have no lane class, lots 31 to 45 m deep on each side and 33 m wanted, at least 40 m long, meeting the street within 25 degrees of square, and turning no more than 45 degrees in all. The 33 m, the 6 m yard between house and garage, the garage of 5.6 by 7 m and its 0.5 m from the lane come from lane blocks in Cornell, Markham, measured from York Region open data; they are precedent, not a by-law. To confirm for each municipality: the rear yard to a lane, garage size and setback, lane width and longest length, corner sight areas, and waste collection and fire access by lane.

Y40. **Reading the ground before the layout. OPEN.** `plot-design-defaults/terrain.json` holds Plot's own slope classes (2, 5, 10 and 15%), the smallest steep area worth naming (400 m2) and a 5% street grade used to compare layouts where no grading standard with a street grade is chosen. None is a by-law. To confirm for each municipality: the largest street grade by class, any lower limit near intersections, and the slope at which land is kept from development (a conservation authority's steep slope or erosion hazard rules are separate and need their own study).

Y41. **Land for a stormwater pond. OPEN.** `plot-design-defaults/pond.json` assumes 55% hard surface before there is a layout and a pool 1.5 m deep on average (the middle of the Ontario manual's 1 to 2 m). The rest is from the manual, which is guidance and not a by-law. To confirm for each municipality: the protection level asked for (Plot uses enhanced, 80% long-term removal of suspended solids), its own pond design standard, flood and erosion storage, and whether pond land counts toward anything else. Next: read the hard surface from the layout once there is one, and offer the grading step's storage estimate as the flood storage.
Y42. **House styles. OPEN.** Lot widths and depths for the measured suburb, compact and lane styles (`patterns/presets.json`) are precedents from Guelph, one Oakville draft plan and Cornell. Not found: semi and townhouse lot widths in Guelph, semi lot widths in Cornell, and the housing mix of Cornell or of current compact plans. Those stay at the by-law minimum, the person's own mix or a design default. Confirm, or give preferred widths and mixes.

Y43. **Main street rows. OPEN.** Lot width 6.2 m, depth 33 m and 7 to 12 homes a row are measured on one street (Bur Oak Avenue, Cornell, Markham; York Region open data), so they are a precedent and never a standard. The 9 m work space depth is Plot's own. There the buildings stand about 2.9 m from the street line (roof edge), nearer than many townhouse zones allow: Plot keeps the front yard of the zoning loaded, and a closer front is a zoning change or variance. In force for that municipality only: By-law 177-96 exception *145 (live-work townhouse frontage 3.8 m, three storeys at most, home occupations in all of the first storey). To confirm for a real site: whether the zone allows live-work units, and the parking they need. Not found: a measured plan of stacked townhouses with shops below. Use and vacancy (a commercial study filed with the Town of Oakville for Block 297, Joshua Creek, May 2025, prepared for an applicant): of 67 live-work units in four North Oakville blocks, 33% were hair, nail and beauty, 16% health care, 16% offices, 7% food service and 4% vacant. The units are about 500 sq ft (46 m²), have no rear loading and rely on street parking. The study calls them no replacement for planned retail sites, says shops do best at the gateway to a neighbourhood where a collector meets an arterial, and puts the low vacancy down partly to a shortage of retail sites there. So Plot treats live-work units as homes and never as local shops.

Y51. **Site services in blocks. OPEN.** `rulesets/site-services` holds what was found for Oakville, Clarington, Hamilton, Brampton and York Region; `plot-design-defaults/site-services.json` holds Plot's suggestions, which the person can replace. Only five rows are by-laws in force and can fail a plan: where Oakville allows no waste enclosure (front and flankage yards) and no loading space (front and flankage yards), and where Clarington allows no loading space (front yard). Everything else is a guideline or a suggestion and only warns; rules under appeal (Hamilton loading, Brampton By-law 14-2026) are notes. The values were read by a separate study and not checked again against the documents. **Plot's own choices:** a townhouse entrance may be 45 m on foot from the fire route (Pickering), other entrances 15 m from its edge; the public street counts as a fire route; its curb is taken from the municipal cross-section, or 45% of the right-of-way from the middle where none was found; a route is a loop where its pavement has a hole or two ways out; one transformer to a block. **Not assessed:** vertical clearance, grade change, hydrants, the strength of the pavement, no-parking signs, and the class of street a school faces. Transformer clearances suggested everywhere are from Hydro Ottawa and Alectra drawings; Oakville's are its own planting guideline. **Not found or not loaded:** fire route figures of the other municipalities in the list; clearances published by Oakville Hydro and Elexicon; cross-sections for Oakville and Ottawa local streets; site sizes of the Halton, Peel, Hamilton and Durham school boards (York's is suggested everywhere). **To confirm:** the turnaround sizes with the local fire service, and the number and size of transformers with the utility.

Y52. **Condominium rows on a pedestrian walkway. OPEN.** Such rows need no street frontage (maintainer, December 2026). Plot's defaults: shared surface parking, or underground where the person chooses it; one space a home, a Plot choice; and 13 m between facing rows, from Toronto's Townhouse and Low-Rise Apartment Guidelines, Table 1, for faces 9.5 to 11.5 m high. Brampton's guideline asks for 15 m. To settle: the spaces for each home by municipality, what makes underground parking worth its cost, and the size of a stacked back-to-back home. Precedent: a Toronto block of stacked rows set end-on behind a street building, 12.8 m apart.

Y53. **Turnarounds on private lanes. OPEN.** Toronto's DIPS (November 2005) limits a private street to 45 m from the public street, 10 homes and 8.0 m of pavement, and asks for a turning circle (DIPS-5) or a hammerhead (DIPS-6) at a dead end. DIPS-6, read from the drawing: a head 34 m long and 5 m deep, curbs of at least 9.5 m radius, and a stem as wide as the private street. Plot joins the lanes of a townhouse block into a loop where a lane would run past 45 m with one way out, or where the loop costs no more than 5% of the homes (a Plot choice). It measures the 45 m from the drive, not the public street, and its lanes are 6.0 m wide, from the Ontario Building Code. To settle: which municipalities hold a condominium block to the DIPS limits, and whether a short lane left with one way out needs its own hammerhead.

Y54. **Lots, loading and waste by municipality. OPEN.** Lot values for Hamilton, Grand Valley, Clarington, Richmond Hill, Kitchener and Vaughan were checked against the by-law pages cited (Vaughan: the consolidation to February 24, 2026). Not found, so left blank:
   - *Lots:* Toronto, coverage in the R zone and any minimum lot depth; Ottawa, lot rules by zone.
   - *Vaughan, to settle:* the size of a fire route turnaround (confirm with Vaughan Fire and Rescue Service; the 6 m width is in Parking By-law 064-2019, consolidated May 28, 2024, and the other sizes are the Building Code's). Table 7-7 gives a standard townhouse lot an exterior side yard of 2.4 m and its footnote gives 3.0 m beside a road; Plot uses 3.0 m. Plot cuts lots on a rear lane at the ordinary width, though the by-law allows 0.5 to 6.0 m less for most. Side yards beside a greenway or pond are not widened to 3.5 m; those beside a walkway are. Shown but not checked: driveway width, landscaped share of the yard with the driveway, garage setback. Numbers of parking spaces (Table 6-2) are not loaded.
   - *Loading:* Hamilton, number and size; Grand Valley, any requirement for homes, clearance and yards; Clarington, any requirement for townhouses and distance from homes; Richmond Hill, distance from homes; Kitchener, size and clearance.
   - *Waste:* Durham, reversing distance and room size; Waterloo Region, truck size and grade; Dufferin County, truck, grade and containers.

   Also to settle: (1) Hamilton's by-law gives the width of a townhouse *unit*; Plot adds the side yards to get the end and corner lots. (2) The semi-detached values of Clarington and Richmond Hill are half of what the by-law asks for the pair, and are marked not confirmed. (3) Garage setback, height and landscaped area are shown and not checked. (4) Rear-lane, back-to-back and stacked townhouse zones were read for some municipalities and are not loaded. (5) Parking and apartment rules are Toronto's until each municipality's own are loaded. (6) Site exceptions, common in new neighbourhoods, are never loaded. (7) A townhouse lot exactly 6.0 m wide fails Plot's label check (a point 3 m from every side), so rows are often cut at 7.0 m inside, in Toronto too. Letting the by-law width through gives a few more lots on a grid, but one lot fewer and more joined lots on one cluster site, so it needs its own measured change. (8) Parts of Richmond Hill By-law 93-25 are under appeal on listed sites.

Z1. **Toronto zoning map data. ANSWERED (checked 2026-12-19).** City of Toronto Open Data, dataset "Zoning By-law" (City Planning): active, refreshed "as available", last refreshed 23 November 2026. Layers: Zoning Area (zone categories), and the Policy Area, Policy Road, Rooming House, Height, Lot Coverage, Parking Zone, Building Setback, Priority Retail Street and Queen St W Eat Community overlays, each as GeoPackage, Shapefile, GeoJSON and CSV in EPSG:2952 (NAD83(CSRS) / MTM zone 10) and EPSG:4326. The Zoning Area fields give the zone label (ZN_STRING), frontage (FRONTAGE), lot area (ZN_AREA), units, density, coverage, FSI totals, holding status, exception flag and number (ZN_EXCPTN, EXCPTN_NO) and the by-law chapter and section; features with ZN_STATUS 5 are not part of 569-2013 and are skipped. Licence: Open Government Licence - Toronto, which allows copying, modifying and redistributing for any lawful purpose, including commercially, with the attribution "Contains information licensed under the Open Government Licence – Toronto." and a link to the licence where possible; no use of City logos or any suggestion of endorsement; provided as is. The City notes the spatial file must be read with the by-law text. **Decision:** Plot ships the field mapping (the lookup setup) and a small clipped test extract, credited in NOTICE and fixtures/README.md, not the full city file (about 20 MB as GeoPackage). The download server sends no cross-origin header, so the browser cannot fetch it directly: the user downloads the GeoPackage from the City's portal and loads it once; Plot keeps it in the browser under its own prefix, shows its refresh date in the zoning-in-use line, and the 8-month reminder (Z2) covers re-downloading.

Z2. **Ruleset re-check reminder. ANSWERED.** After how long should the zoning-in-use line suggest checking a ruleset against the by-law again? Answered (maintainer, December 2026): every 8 months, as the default in the preferences; the user can change it.

Y44. **Shops blocks. OPEN.** Front setback 3 m, planted strip 4 m and one space for each 20 m² follow Milton's local commercial zone, in force there only. Building depth 17 m is one Guelph strip; the 7.2 m unit, 2.7 by 5.5 m spaces and 6.7 m aisles are one Ingersoll plaza, used only where the zoning loaded gives none; the 3.5 by 9.0 m loading space is one Woodstock drawing. The 2.1 m walkway and the 139 m² limit for a corner shop without parking are Plot choices. A commercial building with parking behind is broken by a mid-block pedestrian connection at about every 50 m (Toronto Retail Design Manual, 2.2), in line with the walk through the parking; its 4 m width is a Plot choice, and a gap of about 8 m beside a building of about 80 m on King Street South, Waterloo, is a precedent for a wider one (scaled from an air photo). Rear service doors are not drawn. Not found: the size at which a shop needs a loading space, how far an aisle may run to a dead end, and the depth of a small grocery store. The zoning of the site governs.

Y45. **Apartment blocks. OPEN.** Depth 18 m, 15 m between buildings and the 7.5 m rear yard are Toronto guidelines; the 70 m longest building is a Kitchener guideline; 1.2 spaces a home is in force in Milton only; the 3 m strip beside parking is from Brampton By-law 14-2026, not confirmed. The 20 m shortest building is a Plot choice. Shops behind a front take 80% of the ground floor, as in main street blocks. Not found: a built apartment of 4 to 6 storeys with shops below and surface parking in an Ontario suburb (one proposed project in Kitchener is held), and how its shops have been taken up. The zoning of the site governs.

Y46. **Walks inside blocks. OPEN.** Walks beside shops and apartments are 1.8 m, from Oakville's guideline for a walk beside parking spaces (they were 2.1 m, a Plot choice; the townhouse path and lane sidewalk from their guideline). Where a walk is placed, and marking every crossing of an aisle or lane, are Plot choices. Ontario Regulation 191/11 sets requirements for exterior paths of travel (width, slope, curb ramps); its text could not be read automatically, so Plot applies none of them and does not claim compliance. **Needed:** the current text of its exterior path sections, and measured suburban site plans for the spacing of walks through parking. A study of site plans has since read section 80.23: 1.5 m clear width, against 1.1 m in the Building Code. Plot's walks are at least 1.5 m except where a by-law or guideline above says otherwise; slopes and curb ramps are still not drawn, and which rule governs is for a code consultant.

Y47. **Planting inside blocks. OPEN.** Two kinds of number. (1) `rulesets/block-planting` holds in-force rows of five municipalities, transcribed by a separate study and not checked again against the by-laws; where zones differ the largest value is used, so the zone of a real site must be checked. Oakville's 3.0 m strip along a road has a footnote that was not read. Brampton's By-law 14-2026 is under appeal and is not used. The study read that Markham's mixed use amenity is the greater of 5.0 m² a home and 10 percent of the lot: only the first is held. (2) `block-landscape.json` holds guideline values as defaults. **No rule was found** for the most spaces between two islands, a tree's distance to a building, a waste enclosure's size, a patio's size or the width of snow storage: those are Plot choices or left blank. Trees count toward the parking when they stand in it or within the 3.0 m strip along it; Oakville's guideline does not say. **Needed:** the zone columns and the footnote checked against each by-law, and the current Guelph and Vaughan rules.

Y48. **Planting in groups. OPEN.** `rulesets/plot-design-defaults/plant-groups.json` holds guideline values from Oakville, Mississauga, Toronto, Markham and Ottawa, read by a separate study and not checked again. **No Ontario number was found** for the spacing of trees inside a group, the size and soil of an evergreen, the size of a planter, the length of a seat wall or how far a tree stands from the corner of two streets (Oakville gives 7.0 m from a stop sign, used from the block corner): those are Plot suggestions. The 0.4 limit on repeated spacing is a design test, not a standard. Berms in parks are in the site's cut and fill; berms inside building blocks are not yet. Species, and the limits on one genus, are not chosen or checked yet.

Y49. **Grading of parks. OPEN.** Two values are Oakville guidelines: a fall of at least 2% so grass drains, and 25% (4 to 1) as the steepest mowed slope. **No municipal limit was found** for the slope of an open lawn, how far from a lot line the ground should fall away, or how much a park may be filled before it needs a catch basin. The 5% open middle, 3 m and 0.3 m are Plot suggestions. Catch basins are shown where the ground needs one; pipes, sizes and outlets are not designed.

Y50. **Waste and loading in blocks. OPEN.** Defaults follow the Region of Peel's collection guide, with a truck of 10 x 3.15 m from Durham. A town's own guide replaces them where it was found (Durham, Halton, Hamilton, Toronto). These are guidelines and never fail a design. **To confirm:** (1) Peel shows a 3 x 1 m set-out spot beside the driveway, but at a home 5.5 m wide with a 3 m driveway the gap is 2.5 m; Plot then turns the spot to run back from the curb, which the guide does not mention. (2) Toronto gives an inside and an outside turning radius; Plot uses 11.75 m, midway. (3) Curb returns inside a block are sized to the truck's path with 0.75 m to spare, about 7 m on 6 m lanes; Peel's drawing of a T has 13 m curves. Behind apartments and shops the least is 8.5 m, found with the turning check. (4) Loading rules for Brampton are under appeal, so they are notes only. Ottawa's came from a by-law since replaced by 2026-50 and were removed; the new table could not be read. (5) **Not found, left blank:** enclosure size by shop floor area; Milton's loading space size; loading rules for Ottawa and Hamilton; any planting, waste or loading rule for Grand Valley, Richmond Hill, Vaughan or Kitchener. (6) **Staging areas** come from collection standards, not zoning by-laws: Toronto's Zoning By-law 569-2013 and Municipal Code Chapter 844 give no size. Hamilton's June 2026 document takes effect when Council endorses it, and that date was not found. No size was found for Durham, Halton, Vaughan, Waterloo Region, Ottawa or Dufferin. Toronto places the pad directly in front of its Type G loading space, so that space is where the collection truck stops; Plot does the same where containers are kept in the building; an outdoor enclosure still has its own loading space elsewhere. Richmond Hill's cart pads (1 m2 for each garbage or recycling cart, 0.5 m2 for each organics cart, within 15 m of the curb) are not drawn. (7) Plot's own choices: the truck serves a bin within 4 m of its side, and a way through is dropped where it takes more than 10 percent of the shop floor or homes; containers go outdoors where keeping them in the building costs more than 10 percent of the homes; the bay beside the building is kept open for 30 m.

Y55. **Street cross-sections. OPEN.** Vaughan, Kitchener, Richmond Hill, Grand Valley and Toronto drawings were read from standard drawings and give guidelines, not law; Toronto's are scans, so its offsets need a check against the originals. **Not found, so suggested by Plot and editable:** spacing of street lights, homes for each transformer, and curb radius where the municipality gives none. **Not found, so blank:** the wheelbase and front overhang of the fire and garbage trucks; without them turns are not checked. Kitchener: no rear lane or sight triangle found. Grand Valley: no cross-section or turning circle found. Richmond Hill: the place of the cycle track in the boulevard to confirm. Vaughan: older criteria (2020) give other curve radii; the 2026 values are used and both are shown. Not modelled: Vaughan's widened pavement at a 90-degree bend, 20 m straight between curves, and wider sidewalks at hospitals and bus bays. Toronto's limits for private streets (8.0 m pavement, 45 m long, 10 homes) are not yet warned about.

Y56. **Apartment floors, pickup and drop-off. OPEN.** **No size found, so blank:** generator, fire pump and main electrical rooms by number of homes; the garbage room outside Toronto and Richmond Hill; the bicycle rate outside Toronto and Clarington; the rooftop room outside Toronto. **No Ontario rule found:** the number of lifts, so Plot suggests one and a lift consultant sets it. Lift shafts are one manufacturer's, and the chute, electrical, moving, bulky waste, fire control, mechanical and water rooms are each measured on one project. **To confirm:** (1) the exit, dead-end and walking-distance limits are quoted second-hand from older editions of the Building Code, so check them against the 2024 Code; (2) outside Toronto, the 7 m vehicle and 10 m turning circle are the Toronto transit agency's, used as a stand-in until the municipality's transit service confirms its own; (3) the turning check compares a circle and the collection truck's route, not a swept path; (4) no municipal rule was read for a lay-by on the street, so its distances from corners (9 m), driveways and hydrants (3 m each) are Plot's suggestions and the municipality has to approve it; (5) the lay-by lengths are the transit agency's for a busy street, as none was found for a private drive, and a fire department should confirm that a stopped vehicle leaves the fire route clear; (6) the barrier-free route is drawn without steps but grades are not tested; (7) the zoning envelope guide of about 70% is from New South Wales, not Ontario; (8) no source read gives the width of a service corridor (1.8 m drawn), the 18 m floor height that makes a building a high building needs checking against the current Code, and residents and shops share the ground floor corridor, which a code consultant should confirm; (9) the pipe space inside each home is not drawn; (10) the ways out of a tower's core at the ground go through the corridor, and no dedicated passage is drawn.

Y57. **Amenity space. OPEN.** Rates are held by municipality, zone, building type and number of homes in `rulesets/amenity`. **Not found, so blank:** Grand Valley (all), Oakville (rates), Milton outside its RO zone, and townhouse rates in Toronto and Richmond Hill. **To confirm:** (1) Mississauga's 3.0 m2 a home replaced 5.6 m2 in 2026 (By-law 055-2026), so check the date a project is judged at. (2) Brampton's new by-law is under appeal, so its rates are warnings only. (3) Clarington's rates are a 1993 guideline, not a by-law. (4) Whether Markham's 36 m2 a townhouse may include private yards. (5) How far private balconies count in Vaughan (up to 10%), Hamilton, Kitchener and Ottawa; Plot counts shared space only. (6) Whether a residents' party room or gym is an assembly occupancy under the Building Code, which sets its exits; a Code consultant should confirm. (7) Hamilton's separate rates for homes above shops (4.0 and 6.0 m2 by size of home) are not loaded. **Suggested by Plot and editable in `plot-design-defaults/amenity.json`:** the roof edge where the municipality gives none, the least width of a terrace, and the distance to lifts and to a shared building. No municipality read gives a walking limit.

Y58. **Vehicle turning. OPEN.** Rows are in `rulesets/vehicles` and `rulesets/turning`, read by a separate study and not yet checked again against each document. **Not found, so blank:** an official wheelbase and steering angle for every collection truck outside Toronto; the steering angle of the fire trucks in service in Markham, Vaughan and Richmond Hill; the fire truck in service in Hamilton, Oakville, Brampton, Kitchener, Clarington and Grand Valley; the height of most vehicles; the longest reverse in Durham Region; private collection in Vaughan, Markham and Ottawa; snow storage in Toronto, Mississauga, Brampton, Vaughan, Richmond Hill and Grand Valley. **To confirm:** (1) Toronto prints no steering angle for its collection trucks; it is worked out from the 14 m outside radius. (2) Richmond Hill gives 21 m and 16.5 m as the longest reverse; the shorter is used. (3) Vaughan's 11 m was read by a page-reading tool. (4) Ottawa's and Dufferin County's rows come from single sites and are examples. (5) An Ottawa aerial truck prints radii that do not match its sizes: it can be picked, says so, and is never a test. (6) The Vaughan platform sheet is marked as a demonstration truck, and its front overhang is to the raised bucket. (7) The Durham, Whitby and United States sizes and the 2017 heavy truck were not checked against their documents. (8) The Toronto articulated buses are 18.82 and 18.69 m long: the joint is 0.81 m on each side of the pivot, which the study counted once. **Loaded:** 41 vehicles. For 19 of them a size that turning needs was not found: Plot asks for it and does not drive the vehicle until it is entered. A truck from one project can be picked but is never the usual one, except the Mississauga fire truck, whose sizes came from the fire department. **Suggestions by Plot:** 0.3 m to spare everywhere, 15 m of reversing where none was found, at most three reverse moves, 3 percent for snow. **Layouts to fix, shown by the check:** loading spaces are placed beside lanes 6 m wide, and the medium truck needs a 7 m lane to get into one; some waste enclosures in shop and main street blocks leave no way out but reversing over the property line.

Y59. **Shops by kind of business. OPEN.** Floor for each resident, local shares and outside sales are in `plot-design-defaults/shop-kinds.json`, read from the tables of fifteen Ontario studies in December 2026, and in `docs/data/shop-floor-per-person.csv` with the floor measured in towns. All are consultants' judgement. **To confirm:** the shop sizes. They are the middle sizes in two full shop lists, Peterborough in 2007 and Strathroy-Caradoc in 2021. Peterborough's was counted again from its list and is almost 20 years old; two larger sizes rest on few stores (one fitness club, four clinics). **Not found:** the size of a daycare centre (only the floor for each child), an average LCBO, and studies by kind for Markham, Richmond Hill, Ottawa or London. **Limit of the method:** a town's floor divided by its own people says nothing where people shop across the boundary (The Blue Mountains and Collingwood), so measured rates are only fair for a whole trade area. **Newer sales figures, not used:** section 8 of METHODS takes spending and sales from one 2020 study (Clarington) so the two agree. St Thomas (2025) and Caledon (2026) give food stores about 700 dollars a square foot where that study has 465, which would cut everyday floor by about a quarter; Plot's low estimate already goes further. **Idea, not decided:** Plot's own inventory for a trade area, from Statistics Canada's business counts by municipality and kind of business (counts and staff, no floor area), mapped shops and building footprints, checked against the towns in the table. **To add when they can be read:** the Milton, Windsor and Vaughan studies. Six studies are cited without a link because their address names an applicant or a file.

Y60. **Zoning of apartment buildings. OPEN.** (1) **Heights on maps, not read:** Hamilton D1 (Schedule F, Figure 1), Richmond Hill (Schedule C; floor space on Schedule B), Ottawa N6. Plot asks for them. (2) **Ottawa:** the area for tower rules is on Schedule A12, so the person picks it. Section 207 figures come from a separate study, because the City page refuses automatic reading. N4 to N6 now come from the City's published Part 8 (December 2026), not the council draft. Under appeal (OLT-26-000364): N4 to N6 heights and rear yards, and the Area B lot line distance. The stricter of By-laws 2008-250 and 2026-50 applies there; **the 2008-250 values are not loaded**, so these show as notes and never pass or fail a design. A suffix, schedule or exception on the zoning map can replace a zone's height, so the person enters it. Part 9 (hub, main street and corridor zones) is published but not loaded. Distances to lot lines in Area D were not found. (3) **Hamilton:** street setback and lot width in R4a are marked "not final and binding" (By-law 26-178). Distances between buildings in the mixed-use and transit corridor zones, and the base height in Figure 15, were not found. (4) **Richmond Hill:** the by-law has no general distance between towers; 25 m is the City's 2013 guideline. Some sites are still under appeal. The LC-V angular planes across Yonge Street and Church Street are not drawn. (5) **Corrected in December 2026:** Hamilton R4 now has its 10 m rear yard above 14 m, and its 10 m side yard applies only above 14 m, not from the ground.
Y61. **Neighbourhood centres and walking. OPEN.** `plot-design-defaults/neighbourhood.json`. (1) The 400 m walk is Ottawa's guideline for transit and destinations; North Oakville says about five minutes, for most of a neighbourhood, with no number. (2) Plot's own suggestions, no published value found: the 67% goal, planning a site as a neighbourhood from 16 ha, 60% of land in lots, parks of at least 0.4 ha with 60% in the main one, one pond for each 60 ha, and the 70% step in density. (3) The limit of 1.5 for a walk against a straight line, and trips of 200 to 800 m, need a Canadian source; the measured Ontario neighbourhoods run from 1.37 to 1.74. (4) The middle local street starts at 1,000 vehicles a day (Oakville Standard 8-4); Toronto's street standard describes that street without a number. (5) Toronto's street standard has no collector: Plot draws one 20 m wide, the least of the 20 to 27 m in the City's road classification. Which width should it use? (6) Where a street changes class, Plot narrows the wider right-of-way over 15 m for each metre a side loses. That length is a drawing setting; no published value was looked for.

Y62. **Park types and the green route. OPEN.** Sizes are guidelines held for Toronto, Ottawa, Oakville and Brampton. (1) **Draft only, so not used:** Markham (2013) and Milton (2010). **Not found:** Hamilton, London and Guelph; not yet looked for in Vaughan, Richmond Hill, Clarington, Grand Valley and Mississauga. Kitchener has a trail width but no sizes. Ottawa's sizes stand in, and Plot says so. (2) **Toronto gives no walking distance** by type in the report read, so 400 m is used. (3) Brampton has no type between 1.2 and 10 ha. Is a park of that size accepted there, and under what name? (4) **Plot's own suggestions, no published value found:** a path cut where 0.8 ha of homes each save 60 m, 100 m between paths across a park, 20% of the site in streets when parkland is estimated, and the weights of the green route.

Y63. **Shortest cul-de-sac. OPEN.** Plot draws cul-de-sacs of about 55 m where land is too shallow for a longer one. **Not found:** a least length in the standards held; Toronto's DIPS section 3.5 gives the turning circle and no least length. Ask the municipality's engineering department, along with how close a turning circle may stand to the street it leaves. The gap of half a lot depth (`SEARCH.shortGap`) is a search setting, not a standard.

Y64. **Where uses go, and pupils from new homes. OPEN.** `plot-design-defaults/design-review.json`, `blocks.json`, `schools.json`. (1) **Beside existing houses:** the Ottawa guideline asks for a transition in height and gives no distance. Plot reads it as a row of lots between, and gives the largest lots of the mix to the land beside the houses. Both are suggestions. (2) **Shops within 400 m of a transit stop** is a suggestion; Toronto's study measures shops on transit routes, not a walk. (3) **Civic site of 0.5 ha:** no Ontario standard for the land a community centre, library or place of worship takes was found. (4) **Pupils per home** come from two studies, York Region and Halton. **Not read:** the studies of the Ottawa-Carleton and Clarington boards. Ask the board that serves the site. (5) How far from a second frontage or a collector a school may be was not found.

Y65. **Real surroundings. OPEN.** (1) **Which way the land drains** is not on the map. Without ground levels the pond goes toward the nearest named stream within 120 m, and the panel says to confirm it with a survey. (2) **Hazard limits and setbacks from water** are the conservation authority's; none is supplied. Whether streams and wetlands on the site should be held out of the layout by default is open. (3) **Search distances** (buildings 400 m, schools, shops and stops 800 m, a house within 60 m of a side) are settings of the search, not standards. (4) **Two access points on a long road front, at least 200 m apart,** is a proposal; municipal spacing on the road outside comes first. (5) **Air photos:** Ontario's imagery notice (April 28, 2026) reserves all rights, so the service stays off. Ask imagery@ontario.ca whether a public tool may show it.

Y66. **Turning circles where the municipality gives none. OPEN.** Grand Valley's engineering standards give no turning circle and its Official Plan discourages cul-de-sacs (Amendment 8, s. 8.8 a) ix, PDF p. 79). The person enters the size. Ask the town for the size it accepts.

Y67. **Regular lot rows. OPEN.** `plot-design-defaults/lot-layout.json`. The 60 m run of one kind of home and the 0.6 m width step are Plot's suggestions. They follow the way draft plans of subdivision reviewed in the Toronto area are laid out: a few standard widths, one kind of home along a block face, and the odd width in the corner lots. No municipal standard was found for either.

Y68. **Street bends and street-line corners. OPEN.** (1) **Right-angle bends:** Vaughan's R-108 (16 m outside radius at the street line) and Richmond Hill's C-20 (16.75, 17.3 or 18.3 m by right-of-way) were read by eye from drawings. Plot uses Richmond Hill's figure for a 20 m street. Neither the 1.5 m of pavement widening in Vaughan nor the 30 m flare in Richmond Hill is drawn. **Not found:** Toronto, Kitchener, Grand Valley and the other municipalities; Vaughan's 16 m stands in as a design default and the street card says that no standard was found. (2) **Street-line corners:** where a municipality gives neither a sight triangle nor a corner radius, 5 m is used, from one draft plan. Ask the municipality.

Y69. **Curb ramps and crossings. OPEN.** `ontario-191-11/curb-ramps.json` holds the Province's minimums, read from e-Laws. The 0.15 m curb height is Plot's suggestion. **Not loaded:** municipal ramp drawings, which can ask for a wider ramp, a flare or a separate ramp for each crossing, and any rule on which crossings of a collector need a stop sign, signal or pedestrian crossover. Ask the municipality.

Y70. **Natural hazards and heritage. OPEN.** `natural-hazards/ontario.json` and `natural-hazards/grand-valley.json`. (1) **Grand Valley:** which watercourses count as tributaries under policy 5.3.1.3 (30 m from the top of bank), and whether a municipal drain does. Plot applies the 30 m to streams and not to ditches. (2) **Draft by-law of May 2026, not applied by itself:** 15 m from streams, drains and slopes over 25%, 30 m from cold-water streams and unevaluated wetlands, 120 m from provincially significant wetlands. Confirm whether it has passed. (3) **Not found:** a setback from woodland or habitat; an environmental impact study sets it. (4) **Not looked for yet:** the other municipalities' setbacks, and conservation authority policies on what may be built inside the regulated area. (5) The slope read as a bank is the draft by-law's 25% there and Plot's 15% elsewhere. (6) The flood plain has no setback of its own; the regulation's 15 m is a permit area.

Y71. **Wide landscaped streets, and openings onto roads outside. OPEN.** (1) **Width:** no municipal standard loaded gives a right-of-way for a landscaped boulevard with more green on one side, so a width the person sets for one street is compared with its class only and is never reported as meeting a standard. (2) **Openings:** no road authority's rule for the spacing, sight lines or number of new street openings is loaded, so an opening is "not confirmed" until the person records an answer (see D11, Y10). (3) **Homes not decided:** no rates are loaded for the traffic, parking or parkland of care beds or guest suites, so both are counted and left out of those totals.

Y72. **Streets closed to cars, and lanes that join. OPEN.** (1) **Closures (SPEC 6.15):** no standard is loaded for where a street may be closed to cars, how far apart closures may be, what barrier lets emergency vehicles through, or the turning place a closed end needs. Each closure is on the list for the municipality to confirm. (2) **Lanes:** Clarington's Brookhill Urban Design Guidelines (https://www.clarington.net/media/2uqjxci4/brookhill-urbandesignguidelines-aoda.pdf, section 2.4.5, item 3) say a rear lane must abut a public road and not immediately connect to another. It is a guideline for one neighbourhood, so it is a setting the person turns on. **Not found:** what other municipalities say. Ask each one.

Y73. **Land kept open, in the net developable area. OPEN.** The yield takes streets, parks, ponds and land the survey leaves out off the site to get the net developable area. Land kept open, such as natural heritage and hazard land, is still in it, though no lot can use it. Official plans define net area differently, and no definition is loaded. It is a planner's decision, by municipality. Until then the area is counted as it has been, and the land kept open has its own line in the Results panel.
