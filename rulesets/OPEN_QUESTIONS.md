# Open questions on ruleset values

Items a reviewer must settle before generators rely on them. Each names the
rule id, the clause, and what is uncertain. Close an item by recording the
answer under "Decided", and update the rule's `status` and `notes`.

Where a reading is a matter of judgement, the ruleset exposes it as an
**option** with a default, so users can switch readings without editing data.

## Open

1. **Rule ids not yet transcribed.** Chapter 200 parking rates (Table
   200.5.10.1), visitor parking (200.10), Chapter 230 bicycle parking, and
   landscaping of surface parking. In Chapter 10: major-street townhouse
   rules, 'au' (lot area per townhouse unit), front yard landscaping
   (10.5.50.10), the RD side yard shift (10.20.40.70(4)) and houseplex
   provisions.
2. **Semi-detached lot area with no 'a' value.** 10.40.30.10(1)(C) says the
   minimum lot area is "the required minimum lot frontage multiplied by 30
   metres". For one lot of a semi-detached house on two lots, the ruleset uses
   that lot's own required frontage (50 percent of 15.0 m, so 7.5 m x 30 m =
   225 m²), not the full 15.0 m (450 m²). Please confirm.
3. **RS side yard for a semi-detached lot.** 10.40.40.70(3) keys the side yard
   to "the required minimum lot frontage for a permitted residential
   building". The ruleset reads that as the per-lot frontage (7.5 m gives
   0.9 m). If it means the whole building's frontage (15.0 m gives 1.5 m),
   change the cases.
4. **Common walls.** Semi-detached and townhouse lots get no side yard along
   the shared wall on the lot line. No clause found states this outright;
   it follows from the building type definitions in Chapter 800. Please
   confirm or point to the clause.
5. **Road classes.** Zoning by-laws do not set right-of-way widths.
   `rulesets/example/road-classes.json` holds the example widths from
   SPEC.md 6.1 (local 18 m, collector 23 m, laneway 8 m) and is marked as
   example values. A Toronto engineering ruleset needs its own source.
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
   checked.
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
12. **Curb return radius at the right-of-way edge.** The 4.0 m and 15.0 m
    values (Road Engineering Design Guidelines, 6.4.1) are *typical* curb
    radii for the pavement edge, not limits. Plot rounds the right-of-way edge
    at junctions with the minimum (user-adjustable) as a drafting
    simplification; the street line radius that follows from a curb radius
    and a 5.75 m boulevard is zero. Please say whether the right-of-way corner
    needs its own rule (a daylighting triangle or street line radius).
13. **Cul-de-sac radius, "equals" read as a minimum.** The Sewer and Watermain
    criteria say the street line radius "equals" 15.25 m and the curb radius
    "equals" 12.5 m; DIPS 3.5 says "minimum radius of 12.5m". All three are
    stored as minimums. A temporary turning circle (15 m street line, road to
    be extended) is not modelled.
14. **Lot centreline for frontage on curved lots (800.50(430), (445)).** The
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
   earlier 3.9 m text remains selectable (option `accessibleStandard`).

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

8. **Toronto accessible spaces are all 3.4 m.** Toronto requires 3.4 m for
   every accessible space, so a provincial Type B space (2.4 m) is held to
   3.4 m in Toronto; the A/B split decides only "van accessible" signage.
   `accessibleWidths` applies the greater of the municipal and provincial
   minimums for each type.

## Grading, drainage and water balance (open)

Rules in `toronto-design-criteria-sewers-watermains/grading.json` and `stormwater.json`, `toronto-green-standard/water-balance.json` and `ontario-406-19/excess-soil.json`. Items are numbered G1 to G19. Source notes are in `research/grading-drainage-water-balance.md`.

G1. **Verbatim citation text.** Every clause text in the four files is the research notes' wording of the City table or clause, with the printed page number ("July 2026 NNN"), not a fresh transcription from the PDF. Please compare each against the Design Criteria for Sewers and Watermains (3rd edition, July 2026) and replace the text where it differs. Pages not captured: sanitary sewer cover and the foundation drain rule (around pp. 63 and 150 in the notes), not transcribed.

G2. **2006 Wet Weather Flow Management Guidelines versus 2026 Design Criteria.** Conflicts and how they are handled:
- Runoff coefficients: 2006 gives single family 0.5, semi-detached 0.6, townhouse 0.65; 2026 Table 21 gives 0.65, 0.70, 0.75. Option `runoffCoefficientEdition` (default 2026, per the notes' advice to use 2026 for design) selects either.
- Overland flow depth on greenfield roads: 2006 allowed 0.15 m and 0.10 m, 2026 (Table 17) says 0 above crown. Not encoded: Plot has no overland depth-velocity check yet.
- Rational Method size: 2026 does not accept it above 40 ha where storage, quality or watercourse design is involved (encoded); 2006 said sites under 2 ha may use it (not encoded).
- Water balance: the 2026 criteria still point to the 2006 allowable annual runoff (Table 3, capped at 50 percent of rainfall); the Toronto Green Standard says 5 mm. Only the 5 mm target is modelled.
- Ponding: 2006 allowed 0.3 m in paved and 0.9 m in landscaped areas; 2026 gives 0.3 m over road and rear yard catch basins. Neither is encoded as a depth limit; ponding on lots uses OBC 9.14.6.1.
- Erosion control (typically 25 mm detained for 24 h, 2006 s. 2.2.3.3) is not encoded.

G3. **Toronto Green Standard status.** v4 has applied since 1 May 2022; after Bill 98 (Royal Assent 2 June 2026) applications follow "Interim Version 4" checklists. Please confirm that Tier 1 WQ 1.1 (50 percent of annual rainfall, or 5 mm per event) is unchanged before the water balance rule is marked verified. Rule `waterBalance.retention.depth.min` is `open-question`.

G4. **Area for the 5 mm retention.** "5 mm from each rainfall event" does not say whether it applies to the whole site or to impervious area. Default is impervious area (as the notes' table reads); option `retentionAreaBasis` switches to the whole site.

G5. **Lot drainage type triggers.** The City codes are F, FS, BS, WO and R (p. 180) but no numeric trigger for walkout or split was found. Plot decides from the existing ground using only ruleset slopes: walkout when the existing rear yard is steeper than the rear yard maximum, back-to-front (F) when the existing ground rises to the rear by at least the swale minimum slope, otherwise front split (FS). BS and R are accepted as overrides but graded as FS. Please supply the City's own triggers if they exist.

G6. **Where the driveway slope is measured.** The City measures from the back of a City-standard sidewalk. Plot has no sidewalk, so it measures from the street line (front lot line) to the front wall of the house. The result is close for a typical boulevard but not identical.

G7. **Grade away from the house.** OBC 9.14.6.1 gives no number. Plot applies the 0.6 m width and 2 percent fall of the side access strip (p. 189) to every side of the dwelling as a conservative reading. Please confirm. The "150 mm apron around buildings" is not encoded because the notes do not say whether it is a width or a height.

G8. **Swale limits not modelled.** The "three backyards (lots 15 m or wider)" alternative to the 0.5 ha swale catchment, the 1 m maximum from rear lot line to swale centre, and the 1.5 m/s velocity limit (erosion protection) are not checked.

G9. **Table 21 ranges.** Forest (0.10 to 0.25), apartments (0.75 to 0.85) and permeable pavement (0.15 to 0.25) are ranges and need a design decision, so they are not transcribed.

G10. **Road grades.** Toronto maximum and minimum road grade and K values were not found in free documents. Grading reads `road.grade.max` and `road.grade.min` (percent, optionally by `roadClass`) if a ruleset supplies them and reports them as not checked otherwise. It also reads `road.pavement.width` from the DIPS ruleset when loaded, to place the boulevard rise.

G11. **Basement and floor levels.** The 1.7 m below road centreline default (p. 181) and the HGL freeboards (pp. 53 to 54) are encoded. The basement floor to first floor height is not in the sources, so it is a user input (`basementFloorToFirstFloor`); without it the basement rule is reported but cannot raise the house. Sanitary cover, invert and storm sewer obvert rules are not modelled.

G12. **Retaining walls.** The 1.0 m exposed height (p. 187: permit, guard, P.Eng. design) is a flag, not a violation. The 1.2 m in OBC 9.3.2.9(4) is a durability rule and is not used. A wall is implied where the change in level across a yard exceeds what the rule slope allows: 10 percent for rear yards, 3:1 for sides, and any level difference at the site boundary.

G13. **O. Reg. 406/19 trigger.** "2,000 m3 or more" is inclusive; the note treats a volume at or above 2,000 as reaching it. The trigger does not apply where the whole area is residential, institutional, parkland or agricultural, which a residential subdivision is, but other triggers may apply. Plot reports a note only.

G14. **Infiltration factor.** MOE 1995 values for lawn and bare ground were not captured, so an urban lawn infiltration factor is not available (`infiltrationFactor` returns null). Annual water surplus needs climate normals that are not in the repository.

G15. **IDF outside Toronto.** Only Toronto Table 20 is encoded. Other places need ECCC or MTO IDF data.

G16. **Time of concentration.** Toronto methods were not found. Plot uses the minimum inlet time (10 minutes) unless the user gives `tcMinutes`.

G17. **Curve numbers.** The Toronto documents read do not mandate SCS curve numbers, so none are encoded.

G18. **Pre-development runoff coefficient.** Unless the user gives one, Plot uses the "park" coefficient (0.25) for the pre-development state, which is an assumption. The 0.5 cap above 50 percent imperviousness is encoded.

G19. **Site alteration by-law.** No general Toronto site alteration or fill by-law chapter was found. Site plan and subdivision grading is exempt under Municipal Act s. 142(5)(b) and the City of Toronto Act equivalent, but conservation authority permits (O. Reg. 41/24) still apply.
