# Development yield and preliminary site analysis: research notes

Checked 2026-12-19. Sources are named with the date or consolidation shown by
the source. `[VERIFY]` marks anything not read from a primary source in this
pass. Numbers here are for rulesets and tests only, never for code.

## 1. Planning Act parkland: s.42 and s.51.1

Source: e-Laws, Planning Act, R.S.O. 1990, c. P.13, consolidation period from
November 30, 2026 to the e-Laws currency date, last amendment 2026, c. 11,
Sched. 7. https://www.ontario.ca/laws/statute/90p13

The clause text is copied verbatim into `rulesets/ontario-planning-act/parkland.json`.
Summary of what the statute says (not a substitute for the clauses):

| Topic | s.42 (site plan, rezoning, building permit) | s.51.1 (plan of subdivision) |
|---|---|---|
| Base rate | 2 per cent for commercial or industrial purposes, 5 per cent in all other cases, of the land (42(1)) | Same, of the land included in the plan (51.1(1)) |
| Alternative land rate | 1 ha for each 600 net residential units, or a lesser by-law rate (42(3)) | Same, as an alternative to the (1) conveyance (51.1(2)) |
| Alternative payment in lieu | Value of 1 ha for each 1,000 net residential units, or lesser (42(6.0.1)) | Same (51.1(3.1)) |
| Ceiling on alternative | 10 per cent of the land or its value for sites of 5 ha or less; 15 per cent over 5 ha (42(3.3)) | Same (51.1(3.4)) |
| Net residential units | Proposed units less units on the land immediately before (42(3.0.2)); affordable, attainable and DCA 4.3(2) units excluded (42(3.0.3)) | 51.1(3.0.1) and (3.0.2) |
| Affordable or attainable units in the development | Land required is capped at 5 per cent x A/B, A = units that are not affordable, attainable or 4.3(2), B = all units (42(1.1)) | 51.1(1.1) |
| Non-profit housing | By-law does not apply (42(1.2)) | Condition may not be imposed (51.1(1.2)) |
| Extra residential units | No by-law application to a second or third unit in a house, or one ancillary unit, in the cases in 42(1.3) | No equivalent clause found in 51.1 |
| Value of land for cash | Day before the first building permit (42(6.4)) | Day before draft plan approval (51.1(4)) |
| Timing of rate | Rate in force on the site plan application date, else rezoning application date, else first building permit (42(2.1) to (2.5)) | Not applicable |

Amendment trail on the clauses: More Homes Built Faster Act, 2022 (S.O. 2022,
c. 21, Sched. 9) and More Homes for Everyone Act, 2022 (S.O. 2022, c. 12,
Sched. 5) for the ceilings in 42(3.3) and 51.1(3.4); 2023, c. 10, Sched. 6 for
42(1.3); 2026, c. 8, Sched. 7 for the interest-in-land provisions in 42(4.32)
onward. The alternative rate may be used only where a by-law and official plan
policies provide for it (42(4)).

Two points to confirm [VERIFY]:

- "Affordable residential units" and "attainable residential units" are defined
  by reference to s.4.1(1) of the Development Charges Act, 1997. Whether the
  attainable definition is in force was not checked. Plot lets the user enter
  the count and does not decide eligibility.
- The user's brief said 1 ha per 1,000 units applies "for cash-in-lieu". The
  statute says a payment in lieu is calculated at a rate of one hectare for each
  1,000 net residential units, valued as land. Plot returns the land equivalent
  (in m2) and a value only when the user enters a land value per hectare.

## 2. Toronto parkland by-law (Municipal Code Chapter 415, Article III)

Source: https://www.toronto.ca/legdocs/municode/1184_415.pdf (page footers show
July 30, 2026). Article III was enacted by By-law 1144-2022 under Planning Act
s.42. Verbatim clauses are in `rulesets/toronto-parkland/chapter-415-article-iii.json`.

- 415-22: 5 per cent for residential uses, 2 per cent for non-residential;
  mixed parcels are allocated proportionally by floor space (415-22C).
- 415-23: in a parkland acquisition priority area, the greater of the 5 per cent
  rate or 0.4 ha for each 300 dwelling units proposed, with ceilings of 10 per
  cent (sites under 1 ha), 15 per cent (1 to 5 ha) and 20 per cent (over 5 ha) of
  the development site net of road conveyances. Transit-oriented community land:
  at least 5 and at most 10 per cent (5 ha or less), at most 15 per cent (over 5 ha).
- 415-24B: cash-in-lieu in a priority area, ceilings as a share of site value,
  and a floor of 5 per cent of the site or its value.
- 415-26E: environmental lands do not count as a conveyance.
- 415-30: exemptions include non-profit housing, industrial uses, long term care
  homes, second to sixth units within the primary or an ancillary building (up to
  six units, or seven with a garden or laneway suite), and several institutional
  and public owners. The applicant has to show entitlement (415-30C).

Conflicts to settle (also in `rulesets/OPEN_QUESTIONS.md`): the 20 per cent
ceiling over 5 ha is above the Act's 15 per cent (42(3.3)(b)); the by-law counts
"dwelling units proposed" while the Act counts net residential units; the
0.4 ha per 300 units rate is lower than the Act's 1 ha per 600 (0.5 ha per 300),
so it is allowed. Plot applies the lesser of the by-law and the Act and says so.

## 3. Persons per unit (PPU)

Toronto, from the development charge background study (Hemson Consulting,
consolidated report dated May 30, 2023, Table 9, note (1), "Based on Persons Per
Unit Of"):
https://www.toronto.ca/wp-content/uploads/2023/06/983d-Toronto-DCBStudy-30May23.pdf

| Unit type | PPU |
|---|---|
| Singles and semis | 3.69 |
| Multiples, 2 or more bedrooms | 3.05 |
| Multiples, 1 bedroom and bachelor | 1.53 |
| Apartments, 2 or more bedrooms | 2.16 |
| Apartments, 1 bedroom and bachelor | 1.41 |
| Dwelling room | 1.00 |

These reproduce the ratios between the unit-type charges in Chapter 415
Schedule A-3 (for example 113,271 / 137,040 x 3.69 = 3.05). The April 2022 draft
study also states forecast PPUs for newly constructed units: single and semi
3.69, rows 2.90, apartments 1.75 (Appendix A.1). The 2016 Census is the basis.
Both are in `rulesets/ppu/toronto-dc-background-study.json`. The forecast set
should be checked against the final study [VERIFY].

Other GTA regions: Peel, York, Halton and Durham studies were not readable from
this session (the hosts were blocked, or a search did not surface the table). No
numbers are shipped for them [VERIFY]. Users can enter a PPU table; the yield
module marks it "User input". Peel's small-unit definition (70 m2 or less) came
up in search but is a charge category, not a PPU.

## 4. Land budget takeouts, as practice ranges

[VERIFY] These are rules of thumb from general planning practice, not read from
a source in this pass, and not standards. They are not in code or rulesets. The
land budget takes whatever percentages or measured areas the user gives it.

| Takeout | Typical range as a share of gross | Notes |
|---|---|---|
| Local and collector roads (rights-of-way) | about 20 to 30 per cent in greenfield subdivisions; less in dense grids | Set by the road standards, so measure from the layout |
| Natural heritage, hazard lands and buffers | 0 to 30 per cent or more | Site specific: top of bank, floodplain, wetlands, woodlots, buffers set by the conservation authority and the municipality |
| Stormwater management pond blocks | about 3 to 6 per cent | Falls with low-impact development and with filtration or underground storage |
| Parks | 5 per cent base (Planning Act), more under the alternative rate | See section 1 |
| School blocks | one block per several thousand units, in the region of 2 to 4 ha | Set by the school boards, and only where a site is requested |
| Walkways, reserves, utilities | 0 to 2 per cent | |

Toronto's own definition of "environmental lands" (415-21) is a useful checklist
of what usually counts as a constraint: valley land and buffers, natural heritage
in the official plan, provincially significant lands, woodlots, protected
features under Chapter 658, stormwater facilities, and rail berms and noise walls.

## 5. Definitions Plot uses

- **Gross site area**: the whole parcel or plan area before any takeout.
- **Net developable area**: gross less every takeout (constraints, buffers,
  rights-of-way, stormwater, parks, schools, walkways, reserves, other).
- **Net residential area**: net developable less non-residential blocks, or the
  measured area of residential lots and blocks. Any gap is shown as "not in any
  category", so the lines always add up to the gross area.
- **Gross floor area (Toronto 569-2013)**, 800.50(320): "the sum of the total area
  of each floor level of a building, above and below the ground, measured from
  the exterior of the main wall of each floor level." Zone chapters then subtract
  items (for example below-ground parking) before computing FSI, so the by-law
  FSI can be lower than GFA over area. Plot reports the plain ratio and uses the
  ruleset's own limit; the user adjusts GFA for exclusions.
- **Floor space index**: no single Chapter 800 definition; each zone chapter
  sets it (for RA, 15.10.40.40). Plot reports total GFA over net developable
  area and over gross area.
- **Lot coverage**, 800.50(435): "the portion of the lot that is covered by any
  part of any building or structure on or above the surface of the lot."
- **Lot area**, 800.50(425): "the horizontal area within all the lot lines of a lot."
- **Density, units per hectare**: reported three ways (gross, net developable,
  net residential) because municipalities define "net" differently [VERIFY the
  local official plan definition before comparing to a limit].
- **People and jobs per hectare**: residents plus jobs over a hectare basis.
  Plot reports gross and gross less natural heritage and hazard lands. Growth
  Plan 2.2.7.3 excludes natural heritage features, floodplains, utility and
  freeway rights-of-way, employment areas and cemeteries when it measures the
  greenfield target; PPS 2024 2.3.1.5 says "per gross hectare".

## 6. Density targets

Verbatim in `rulesets/ontario-growth-planning/density-targets.json`.

- Growth Plan for the GGH (office consolidation August 28, 2020), 2.2.7.2:
  designated greenfield areas at least 50 residents and jobs per hectare for
  Barrie, Brantford, Guelph, Hamilton, Orillia, Peterborough and the Regions of
  Durham, Halton, Niagara, Peel, Waterloo and York; 40 for Kawartha Lakes and the
  counties of Brant, Dufferin, Haldimand, Northumberland, Peterborough, Simcoe
  and Wellington. 2.2.4.3: major transit station areas 200 (subway), 160 (light
  rail or bus rapid transit), 150 (GO rail). Urban growth centres have their own
  targets (2.2.3); not transcribed.
- Provincial Planning Statement, 2024: 2.3.1.5 encourages large and fast-growing
  municipalities to plan for 50 residents and jobs per gross hectare in
  designated growth areas; 2.4.2.2 sets 200, 160 and 150 for major transit
  station areas on higher order transit corridors.
- Status [VERIFY]: the PPS 2024 took effect October 20, 2024 and is understood to
  replace the Growth Plan. The Growth Plan page still showed the 2020 consolidation
  when read. Official plans may keep these targets. Targets apply over a planning
  area, so Plot shows a comparison for one site, not a pass or fail.

## 7. Development charges

Plot ships no rates. The user enters a rate table (per unit by category, and
optionally per m2 of non-residential floor area) with a note on where it came
from. The estimate multiplies unit counts by those rates. It does not model
indexing, exemptions, credits, phasing, local service or area-specific charges.
Toronto's current schedule is Chapter 415 Schedule A-3 (May 1, 2024), indexed by
415-11; it is a reference for the user, not data in the repository.

## 8. Existing zoning input, and a proposed "Quick zoning" form

What exists today:

- `src/app/panels/RulesetEditor.tsx`: edits any rule's inputs, cases, citation and
  status, with a "try it" box. It is complete but built for transcribers; a
  planner who wants a yield test in two minutes has to learn rule ids, cases and
  citations first.
- `src/rules/table.ts`: CSV import and export (`rulesetFromTable`,
  `rulesetToTable`), one row per rule or case.
- `rulesets/template/template-table.csv`: a starter table.

Proposal: a Quick zoning panel with one field per standard, no rule ids, no
cases. Twelve standards plus one optional:

1. Minimum lot area (m2)
2. Minimum lot frontage (m)
3. Front, rear and side yard setbacks (m): three fields
4. Maximum height (m)
5. Maximum storeys
6. Maximum lot coverage (%)
7. Maximum floor space index
8. Maximum units per hectare
9. Resident parking, spaces per unit
10. Visitor parking, spaces per unit (optional)
11. Amenity space per unit (m2)

plus the name of the document the values came from, which becomes the citation's
document. Blank means "no limit entered".

How it maps onto the existing schema: `quickZoningRuleset(form)` in
`src/yield/quickZoning.ts` writes unconditional rules with the same ids the
Toronto rulesets use (`lot.area.min` and `apartment.lot.area.min`, `lot.coverage.max`,
`apartment.fsi.max`, and so on), so the lot and massing generators read the result
unchanged. Each rule cites "User input", states the value in its citation text,
and stays `transcribed`. Amenity space becomes `units * value`. Two ids are new:
`density.units.perHa.max` and `parking.required.perUnit.min` (with
`parking.visitor.perUnit.min`), which the yield module reads.
`quickZoningFromRuleset` reads the form back, so the panel can reopen a saved
form. The panel itself is for the UI agent: fields from
`QUICK_ZONING_STANDARDS` (label, unit, field), a "Use these limits" button that
calls `quickZoningRuleset` and adds the result as a custom zoning ruleset
(`addCustom`), and a link to the full editor for conditional rules. Blank fields
that matter to a test should show "not entered" in the yield table rather than
zero.

Limits of the form: it cannot express conditional rules (different setbacks by
zone or storey), per-use parking rates, or stepbacks. Those stay in the full
editor or the CSV import.
