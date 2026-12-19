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
10. **Registered plan purpose labels versus O. Reg. 43/96 s. 11.** The
    registered plan sheet prints a purpose and area for park, walkway and other
    blocks by default (`purposeLabels`), because the Ottawa Terms of Reference
    ask for block purposes. O. Reg. 43/96 s. 11 says a plan shall not describe
    the purpose for which land is intended to be used, except as an Act
    requires. Please decide which governs for a plan to be registered, and
    whether the default should be off, with labels only on the draft plan.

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

G10. **Road grades. OPEN.** Toronto maximum and minimum road grade and K values are not in DIPS, the Curb Radii Guideline or the Design Criteria (which give sewer grades only). Grading reads `road.grade.max` and `road.grade.min` (percent, optionally by `roadClass`) if a ruleset supplies them and reports them as not checked otherwise. It also reads `road.pavement.width` from the DIPS ruleset when loaded, to place the boulevard rise.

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

## Survey datum (recorded 2026-12-19)

S1. **Toronto survey datum.** Recorded from the earlier verification of the City's survey documents (not re-read in this pass).
- Toronto Engineering Survey Standards for Consultants, 3rd edition, May 2024, Chapter 1 ("Integrated Survey", "Geodetic Control Network"): vertical datum "CGVD 1928 Pre-1978 Adjustment" (CGVD28); horizontal datum NAD27 on MTM Zone 10 (central meridian -79.5, scale 0.9999, false easting 304 800 m), with the requirement to supply NAD83 "when legislated by the Province of Ontario". NAD83 (CSRS) is not named in that standard. GNSS must not be used for elevations.
- Ontario GO-ITS 544TES v1.0 (approved 2024-02-29): CGVD2013 is the official provincial vertical datum. CGVD28 stays accepted for legacy projects and becomes historical (not accepted) five years after the standard became official, about February 2029; legacy data is transformed with the HTv2.0 method. The standard binds Ontario public service ministries and parties submitting data to them; municipalities need not comply individually unless they submit data to those ministries (2.5.2). NAD83 (CSRS) is the Ontario horizontal datum (GO-ITS 541TES).
- `research/topographic-surveys.md` assumed NAD83 (CSRS) for Toronto from a web snippet; it is corrected there.
- Open: the Plot default for a Toronto survey. Suggested: read and store the datum per file, default Toronto to CGVD28 (pre-1978) and MTM 10 (NAD27), warn that newer surveys may be NAD83 (CSRS) and CGVD2013, and never convert CGVD28 to CGVD2013 with a constant (only a published HT2 grid or a user offset). SPEC.md 308 still says "default NAD83 / UTM 17N for Toronto" and needs the maintainer's decision.
