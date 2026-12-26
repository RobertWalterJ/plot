# Methods for Plot's estimates

How Plot works out each number that is an estimate, where the method comes from, and what it leaves out. A figure measured from the drawing (an area, a length, a count of lots) is not listed. Every value is a rule in `rulesets/` with its source, so it can be changed without changing the method.

These estimates are for early planning. None replaces a traffic study, a retail market study or an appraisal.

## 1. Local shop demand

**Question.** How much of the shop floor in the layout could homes nearby support, and how much needs outside demand?

**Homes counted.** Homes on the site, plus the homes nearby that the person enters. Homes nearby are taken to hold as many people as homes on the site.

**Two methods, shown as a range:**

| Method | Formula | Value |
|---|---|---|
| Floor space per person | people x local floor space each | 0.84 m² (9 sq ft) a person |
| Household spending | homes x main street floor space each | 0.63 m² (6.75 sq ft) a home |

- **Floor space per person** is the usual method in Ontario retail studies: people x typical floor space each, less what they buy elsewhere (capture), plus trade from outside (inflow), less shops already there. Altus Group (Oakville, 2022) gives about 3,600 sq ft for 400 residents. urbanMetrics (Mississauga, 2022, Figure 5-2) gives 17.0 sq ft a person for neighbourhood shops and services, 9.25 after capture. Plot uses the lower of the two, after capture.
- **Household spending** is: income x share disposable (60%) x share spent on retail (35%) x share spent close to home (15%), divided by the sales a shop needs for each square foot. The CNU article works this through for Cambridge, Massachusetts: 75,000 US dollars of income and 350 dollars a square foot give 4,444 homes for 30,000 sq ft.

**Outside demand.** Shop floor past the top of the range. Plot does not estimate it. For context, the CNU article says 25 to 75% of a main street's trade is generally local, and up to 100% in an isolated new community:

| Middle of the local demand range, as a share of the shop floor | What Plot says |
|---|---|
| Shop floor is within the top of the range | Within local demand |
| 25% or more | Needs outside demand; common for a main street |
| Under 25% | Needs more outside demand than usual; a market study would test it |

**What Plot plans by default.** Shops are sized to the top of the local demand range. Each mixed use block opens one shop front, then one more in turn while the total stays within the range; the rest of the ground floor is homes. A block for shops alone is sized before any homes are laid out, so more cautiously: homes = site area x the likely density of the Quick yield form, shop floor = the spending method, land = shop floor / 25%, no less than a corner store of 139 m² needs and no more than half a hectare. More than local demand is planned only where the person enters a shop floor or homes nearby.

Plot informs and never limits what the person asks for.

**Worked example.** 200 homes of 2.5 people support 126 m² (spending) to 420 m² (per person). Of 2,000 m² of shops, 1,580 m² needs outside demand.

**Left out.** Existing shops nearby, incomes, walking distance, passing traffic, jobs nearby, and vacancy. The spending example is American and from 2004; it is a ratio of income to sales, so inflation matters less than local differences. The Mississauga study's text gives 563,800 sq ft where its table adds to 569,800; Plot's note uses the table.

**Sources.** [Altus Group, Oakville](https://www.oakville.ca/getmedia/0538db2a-a90f-446d-bafe-e778ac03476a/da-141514-RetailandServiceNeedsAssessmentReport.pdf); [urbanMetrics, Mississauga](https://www.mississauga.ca/wp-content/uploads/2022/12/W8_4099_Retail-Market-Study_November_2022.pdf); [CNU, How to calculate demand for retail](https://www.cnu.org/node/3455); [CNU, A primer on retail types](https://www.cnu.org/publicsquare/primer-retail-types-and-urban-centers). Open question Y30.

## 2. What mixed use and apartment blocks hold

Used where the person gives no figures of their own.

**Mixed use.** The block is laid out first (SPEC Phase 17), then:

- shop floor = ground floor behind the open shop fronts x 0.8 (the rest is lobby, stairs and service); section 1 says how many open
- homes = upper floors and the ground floor with no shop x efficiency / average home size, plus one for each live-work unit. A live-work unit is a home with a work space, never shop floor, so a floor the person asks for carries the shop buildings farther along the street: live-work units suit an office, studio or salon (OPEN_QUESTIONS Y43)

Efficiency and average home size are the project's own massing settings (0.8 and 70 m² to start). Building dimensions and their sources are in `plot-design-defaults/main-street.json`. **Left out:** a parking check. Open question Y29.

**Apartments.** Homes = area of the block x 75 homes a net hectare (`design.block.homes.apartment`), rounded. That is a low-rise building with its own parking. Ontario figures for the kinds of land that hold low-rise apartments. Read in the documents themselves:

| Source | Buildings | Homes a hectare |
|---|---|---|
| Markham, Berczy Glen and Angus Glen secondary plans, Residential Mid Rise II | Stacked townhouses and apartments, 2 to 6 storeys | 50 to 80 net |
| Markham, the same plans, Residential Mid Rise I | Townhouses to apartments, 2 to 4 storeys | 40 to 70 net |
| Clarington, staff report PDS-044-21, proposed medium density local corridor | 4 to 6 storeys | at least 40 net |
| Collingwood, former Official Plan, medium density (staff report PDA2025-08) | Houses to apartments | 20 to 55 gross |
| Saugeen Shores, Water and Wastewater Master Servicing Plan Update (2025), Table 3.2 | Apartments, assumed for servicing | 100, basis not stated |

Collingwood's 2024 Official Plan limits mid-rise buildings by floor space (3.5 times the net land), not by homes. From search extracts only, the documents not read:

| Source | Homes a hectare |
|---|---|
| Hamilton, secondary plan density chart, Medium Density 2 | 60 to 75 net |
| Ottawa, planning report, September 2020: 188 low-rise apartments and stacked townhouses | 77 net |
| Oshawa, Medium Density II | 60 to 85, basis not stated |
| Clarington, draft Soper Hills Secondary Plan, medium density | at least 60 net |
| Clarington, Southeast Courtice, medium density regional corridor | 85 net on average, at least 60 |
| Saugeen Shores, R4 zone, apartments: most allowed, from a news report | 90 gross |

75 is inside Markham's range for stacked townhouses and apartments, and a little over its most for buildings of 4 storeys or fewer. Net and gross are not the same measure, so the rows are a guide and not a scale.

Three stacked and back-to-back townhouse projects in Toronto's guideline case studies (read; 167, 196 and 148 homes) work out to 132, 90 and 115, with underground parking and city lots, so they are a ceiling here and not a default. **Worked example.** 0.6 ha holds 45 homes: 303 vehicle trips a day, and local demand for 28 m² of shops by the spending method. **Left out:** storeys, parking and the zone's own limits; a taller building holds far more. Open question Y33.

**Planting inside blocks.** Trees are placed, not estimated: each stands in open land with 15 m³ of soil at 1 m deep, 1.5 m from paving for vehicles, 0.5 m from a walk, 3 m from a building and 6 m from the next tree. The parking needs one tree for each 5 spaces, counting trees in it or in the 3 m strip along it. Snow storage asked for is 15 percent of the paved area. What planting costs is the difference between two full layouts of the same block, one with planting first and one with parking first (`src/principles/plantedBlocks.ts`; sources in `rulesets/plot-design-defaults/block-landscape.json`, OPEN_QUESTIONS Y47).

**Townhouse blocks.** Plot draws the rows, lanes, visitor spaces and shared green inside the block and counts the homes drawn (`src/principles/townhouseBlock.ts`; dimensions and sources in `rulesets/plot-design-defaults/townhouse-block.json`, OPEN_QUESTIONS Y35). The densities below size the block when the person gives a number of homes, and give the count where no rows fit:

**Shops blocks.** Left blank, the shop floor is what the buildings drawn hold, and never more than one parking space for each 20 m² can serve (`src/principles/shopsBlock.ts`; dimensions and sources in `rulesets/plot-design-defaults/shops-block.json`). Where no layout fits, it is 25% of the block. Space and aisle sizes, accessible spaces and planted islands come from the zoning loaded, by the same rules as a surface parking lot. **Left out:** bicycle and waiting spaces, electric charging, waste, drive-throughs, truck turning and a loading dock for a large store. Open question Y44.

**Apartment blocks.** Left blank, the homes are the smaller of the density estimate and what the buildings and their surface parking hold (`src/principles/apartmentBlock.ts`; `rulesets/plot-design-defaults/apartment-block.json`). Shops below count toward shop floor, demand and trips. **Left out:** parking under the building, amenity space, waste, fire routes and shadows. Open question Y45.

**Main street rows.** Each home is a townhouse on its own lot and counts as one, a live-work unit included. Its work space is the front 9 m of the house drawn on that lot (`src/principles/mainRows.ts`) and is reported on its own. **Left out:** the work space is not in the shop floor, the jobs or the trips, and whether the zone allows the work use is not checked. Open question Y43.

| Block | Homes a net hectare | Why |
|---|---|---|
| Condominium townhouses (private road) | 45 | Two Richmond Hill staff reports: 44 and 44.9, basis not stated. Markham Mid Rise I allows 40 to 70 net |
| Back-to-back townhouses | 60 | A Burlington site of street and back-to-back townhouses: 67.4 net. Soper Hills draft (Clarington): at least 60 net. Few sources separate this form |
| Stacked townhouses | 70 | Projects at 56 (Cambridge), 74 and 91 (Ottawa). Markham Mid Rise II allows 50 to 80 net |

**Worked example.** 0.6 ha holds 27, 36 and 42 homes. The project figures come from a table compiled for Plot; the staff reports have not been read a second time. **Left out:** the by-law's own limit. In Saugeen Shores, for one, townhouses are limited by lot area for each home and not by density.

**Net, gross and floor space index.** A density means nothing without the land it divides by, so Plot keeps the measure with each limit (`reference/density-limits.json`) with its status, wording and source, and compares a plan only on the same measure. A figure not found is unknown: not zero, and not unlimited. Drafts, replaced plans and guidelines are labelled and never binding. Nothing in that table is applied to a layout. A limit typed into Quick zoning is tested on the land the person says it divides by; where the by-law does not say, Plot reports it broken only if it is broken both ways, and otherwise says that the two measures disagree.

[Markham, Angus Glen](https://www.markham.ca/sites/default/files/economic-development-business/official-plan-2014/MOP2014_AngusGlenSP_July2024OfficeConsolidation.pdf) (8.2.2.2.3, 8.2.2.3.3); [Markham, Berczy Glen](https://www.markham.ca/sites/default/files/economic-development-business/official-plan-2014/MOP2014_BerczyGlenSP_July2024OfficeConsolidation.pdf); [Clarington PDS-044-21](https://weblink.clarington.net/weblink/0/edoc/364085/PDS-044-21.pdf); [Collingwood PDA2025-08](https://www.collingwood.ca/media/file/pda2025-08-site-plan-approval11283-hwy-26-terrazzo-finalpdf); [Saugeen Shores servicing plan](https://media-002-ca.cdn.govstack.com/saugeenshores-016-ca/media/zajbpisb/w-ww-master-plan-report-1.pdf); [Toronto case studies](https://www.toronto.ca/wp-content/uploads/2018/06/98ff-City-Planning-Appendices-Townhouse-and-Low-Rise-Apartment-Guidelines-Case-Studies-7.0.pdf).

## 3. Traffic on the streets

Vehicles a day on each street = homes, shops and students x a daily trip rate, sent by the shortest route to an access point. Two cases are run (nearest access point; nearest on the highest class of road) and the larger is kept.

| Use | Trips a day |
|---|---|
| House, semi or street townhouse | 9.43 a home |
| Home in an apartment, mixed use or townhouse block | 6.74 a home |
| Shops | 39.84 for each 100 m² |
| School | 2.10 a student |

**Source.** ITE Trip Generation, 11th edition, as reprinted by the City of Portland; the manual itself was not read. **Left out:** traffic passing through, trips between uses on the site, transit, walking. Open questions Y24 and Y25.

## 4. People, jobs and density

- People = homes x persons per unit for the kind of home (City of Toronto Development Charges Background Study, `rulesets/ppu`).
- Jobs are entered by the person. Plot does not estimate jobs from shop floor.
- Density = homes, or people and jobs, over gross, net developable or net residential land, compared with the target the person picks (Growth Plan 2019 or Provincial Planning Statement 2024).

**Left out:** persons per unit outside Toronto, which may differ.

## 5. Parkland

The rates and caps of the Planning Act (sections 42 and 51.1) or Toronto Municipal Code Chapter 415, applied to the land and homes in the layout. The rules are transcribed law; the result is an estimate because land value and the homes that count are the person's to confirm.

## 6. Quick yield

With no layout: parcel area less takeouts, then homes from a density, a floor space index or a lot size. Each input is a low, likely and high value, and the low case takes whichever end gives fewer homes. The starting values are Plot's assumptions, all editable.

## 7. Block sizes

A block asked for with no size takes a starting size from `plot-design-defaults/blocks.json`. The school and shop sizes come from extracts of published criteria that have not been read in full; the rest are Plot's choices. Open question Y28.

## 8. Retail capacity and the mixed use check

**Question.** How much everyday shopping is there room for, and does a mixed use block suit the place? Section 1 sizes the shops in a plan; this section decides what Plot suggests.

**Retail capacity.** For each kind of goods, with the new homes kept apart from the community round them:

- spending kept = spending a person x (new people x share kept + surrounding people x share drawn in) / (1 - share of all sales that comes from further away)
- shop floor = spending kept / sales a shop needs for each square metre
- room left = everyday shop floor / (1 - vacancy) - everyday shops nearby, empty units included

The outside share is a share of all sales, as in section 12: 20% makes sales 1.25 times the local part, not 1.2 times. Plot counts no outside trade and no vacancy here, because no panel asks for them yet.

Only groceries and convenience, personal services and restaurants count as everyday shops. The low case keeps 25% less spending and needs 25% more sales; the high case keeps 25% more.

**Worked example.** Southeast Courtice: 6,531 people in the plan area and 21,494 round it keep $46,013,145 a year, 13,299 m² of shops. The plan area alone supports 5,232 m². Everyday shops are 7,850 m² of the total, 3,172 m² of it from the plan area: 0.49 m² for each new resident. That sits between the two methods of section 1 (about 0.25 and 0.84 m² a person).

**The check.** Four tests, all of which must pass:

| Test | Passes when |
|---|---|
| Demand | there is room for at least 300 m² of everyday shops in the base case |
| Frontage | the shops would face a collector or arterial, the main street in from one, or a station within a 400 m walk |
| Walking | new homes within 400 m, by streets and walkways, support the smallest corner store (139 m²) by themselves |
| Shops nearby | the person has entered them. Blank is not known, which is not none |

The suggestion follows the room there is: under 300 m², homes with one flexible corner unit; to 1,000 m², a corner cluster; to 3,000 m², a main street block; past that, a centre that needs a market study. **The check never removes a block the person asked for.** It says what does not pass.

**Left out.** Shops nearby are taken off in full, whatever their quality. The walk covers only streets on the plan, not homes outside it. Open question Y34.

**Checked against the study (December 2026).** Every rate matches its tables, and the method gives its six category totals to the dollar. Three cautions about the study itself: it gives no year for its spending figures, and one sentence credits them to "Regina residents"; Table C-6 swaps its two floor space columns (13,299 m² is the base result and 10,639 m² the one with sales 25% higher); and the same table lists restaurants at $2,500 a square metre while its result uses the $3,000 of Table C-5.

**Source.** [Southeast Courtice Commercial Needs Assessment](https://www.clarington.net/media/soyfor1m/appendix-c-commercial-needs-assessment-aoda.pdf), Tables C-1 to C-6.

## 9. Land for a stormwater pond

`stormwater/pondSize.ts` estimates the block a wet pond needs when the person gives no size. Every step uses the Ontario Stormwater Management Planning and Design Manual (2003), transcribed in `rulesets/ontario-swm-manual/wet-pond.json`.

1. **Land draining to it.** The whole site, shared equally between the ponds asked for, or the hectares the person gives.
2. **Storage to clean the runoff.** Table 3.2, wet pond, enhanced protection: 140, 190, 225 and 250 m3 a hectare at 35, 55, 70 and 85% hard surface, interpolated between. Of this, 40 m3 a hectare is held above the pool after rain and the rest is the permanent pool. Hard surface is taken as 55% until the person gives a figure (OPEN_QUESTIONS Y41).
3. **Shape.** A pool 1.5 m deep on average and three times as long as wide. Water above it stays within 1 m for cleaning runoff and 2 m in all; the pool grows until it does. Banks rise 1 in 5 for 3 m, then 1 in 4 (Table 4.6).
4. **Buffer.** Where no land drains to a pond there is no pond. Otherwise 7.5 m outside the highest cleaning level, or 3 m outside the highest flood level, whichever reaches further.

Example: 10 ha at 55% needs 1,900 m3 and about 2,700 m2 of land.

**What it leaves out.** Flood and erosion storage are separate. They depend on what the receiving stream and municipality allow, and often make a pond larger. The person can enter a flood storage volume and the block grows for it. Ground water, soils, the forebay and maintenance access are not considered. Under 5 ha the manual says a wet pond may not stay wet, and Plot says so. It is an estimate for planning the land, and an engineer sets the size.

## 10. Amenity space

**Question.** How much shared indoor and outdoor space do the homes of a block need, and does the plan hold it?

**Method.**

1. Count the homes by building type and find the municipality's rate for that type, zone and number of homes. Below the number that triggers the rule, none is asked for.
2. Work out the total, the indoor share and the outdoor share separately. A rate the person types replaces the one it stands for.
3. Count rooms by floor area, roof terraces after the setback from the roof edge, and land at the ground only where it is wide enough to use. Parking islands, and roofs with no amenity room beside them, are not counted.
4. Homes given up are the area of the rooms divided by the average home with its share of corridor.

Example: 60 stacked townhouses in Clarington at the guideline's 2.0 m2 indoor and 4.0 m2 outdoor need 120 m2 indoors and 240 m2 outdoors.

**What it leaves out.** Private balconies and yards, the number of people a room may hold and its exits, wind, sun, and homes above shops on main street blocks. Rates not found stay blank (OPEN_QUESTIONS Y57).

## 11. Vehicle turning

**Question.** Can each truck and car reach its stop in a block and leave again?

**Method.**

1. The rear wheels follow the vehicle's heading and the front wheels steer it. On a steady curve the rear wheels run at wheelbase / tan(steering angle) from the centre. The wheels take 6 seconds to go from full left to full right, at 5 km/h.
2. The search starts in the street, square to the drive, and tries 1 m moves forward and in reverse until the vehicle reaches its stop, then until it is back in the street facing out. Room is measured on a 0.25 m grid, under the whole body as well as round it, and a solid thinner than the grid still counts. Where the grid says a place just fails, the shapes as drawn decide.
3. It asks first for 0.3 m to curbs and solid objects, then for none. If both fail, it lets go of the reverse limit, then the property line, then the room, to say which one stands in the way and by how much.

Example: a vehicle with a 6.69 m wheelbase and 37.4 degrees of steering turns in 12.0 m curb to curb; its maker prints 11.99 m.

4. The way found is driven again as a whole with the least steering, bending and length that keep it clear and end it in place. That drive replaces the first only where it passes the same tests. Reverses shorter than 3.1 m are left out where the drive works without them.

**Against published results.** Of 51 corners in Toronto's Curb Radii guideline, 40 match to the whole metre and 11 differ by 1 m: 9 for the medium truck, where Plot's radius is the smaller, and 2 for the car, where it is the larger. The platform fire truck comes out 0.24 m larger wall to wall than its maker prints. A front-end collection truck on an Ottawa turning template was driven through the same 270 degree turn: 12.52 m to the outer corner of the body (12.5 printed) and 7.49 m to the inner wheel (7.472 printed). Its steering angle is not printed; it was worked out from the third radius on the sheet, 11.751 m to the outer wheel, so that one is not a test. The route search itself was tried on three printed corners for the medium truck: the least radius it manages is 0 to 1 m larger than printed, never smaller.

**What it leaves out.** The turn off the street, slopes, other traffic, and a driver's preference for easier moves. The search does not try every way, so a fail means no way was found. The least room shown is read from the grid and may be out by up to about 0.2 m. A drive that touches something solid, or takes a wheel off the pavement, is a fail and never shown as having no room. A size that was not found is never assumed: the person is asked for it, and the vehicle is not driven until it is entered. Sizes and limits not found are listed in OPEN_QUESTIONS Y58.

## 12. Shops by kind of business

**Question.** What kinds of shops could the people on the site and nearby support, how many, and can the shop spaces drawn hold them? Section 1 still sizes the shops; this section only informs.

**Method**, as Ontario market studies do it, for each of 17 kinds:

- floor supported = people x floor for each resident x share they buy locally / (1 - share of sales from outside)

| Step | Where the number comes from |
|---|---|
| Floor for each resident | Planning rates in fifteen Ontario studies, 2019 to 2026, shown from lowest to highest. A planning rate is a consultant's judgement, never a rule |
| Share bought locally | The middle of the figures in those studies, by kind, until the person enters one share for all. Also judgement |
| Sales from outside | None, until the person enters a share. Plot does not estimate it |
| Size of a shop | The middle size of the shops in two full shop lists: Peterborough (urbanMetrics, 2007) and Strathroy-Caradoc (Watson, 2021). The smaller and larger of the middles are used. Where a kind has two sorts, such as fast food and cafes, both are used. Banks stand for the office kind; physiotherapists and clinics for health |

**What Plot says.** *Supported*: the low estimate holds one typical store. *Possible*: the high estimate holds one with the trade from outside the person entered, or the middle of the studies' where none was. *Too few people*: neither. Where no store size was found, the floor is shown with no judgement. A kind with no local share is blank.

**Fit.** A store fits where one building's shop floor is at least the smaller typical store. Many small shops do not add up to a large one.

**Worked example.** Meaford, supermarkets: 32,450 people x 3.5 sq ft x 65% / 80% = 92,300 sq ft. The study then takes off 58,500 sq ft of existing stores, which leaves 33,800.

**General table.** `docs/data/shop-floor-per-person.csv` holds 482 figures, in square feet and square metres, with the source, page and link, and says which ones Plot uses and why not. Planning rates and measured floor are kept apart, on the panel too. Collingwood and Peterborough are listed and left out of the ranges, because both serve a wider area: they would raise the measured high for supermarkets from 5.1 to 8.0.

| Sq ft a person: low, middle, high (places) | Planning rate | Measured |
|---|---|---|
| Supermarkets | 3.0, 3.5, 3.6 (11) | 3.3, 4.1, 5.1 (9) |
| Convenience and specialty food | 0.8, 1.5, 2.0 (13) | 0.7, 1.3, 3.8 (10) |
| Beer, wine and liquor | 0.4, 0.5, 1.0 (11) | 0.4, 0.5, 1.3 (9) |
| Pharmacy and personal care | 1.0, 1.5, 2.0 (13) | 0.9, 1.3, 3.5 (10) |
| Restaurants and bars | 3.0, 3.5, 5.2 (14) | 2.7, 4.4, 8.0 (10) |
| Hair, beauty and laundry | 1.5, 2.0, 2.5 (15) | 1.0, 1.6, 4.9 (10) |
| Banks, insurance, legal and real estate | 1.0, 2.0, 2.9 (13) | 0.8, 1.7, 5.4 (9) |
| Health and social services | 1.5, 1.5, 3.7 (14) | 1.6, 2.9, 6.7 (9) |

What a town has is not what its residents need: a centre that serves the country round it has more. Plot therefore sizes by the planning rates and only shows the measured floor. The middle values mix years and trade areas, so they give scale and no more.

**Not used, and marked so in the table.** Two Kitchener station areas that draw a whole region (Fairway and Sportsworld). A second copy of the Bolton inventory. Forecasts for 2031 and 2036. Rows where a study cuts the kinds differently: entertainment counted with other services, department stores counted apart, or other shops split over several rows. The totals of some studies do not equal their rows, so Plot uses rows only.

**Cross-check.** Everyday kinds together come to 8.2 to 15.2 sq ft a person after the local share. Section 1 uses 9, from two other studies, so it stays as it is.

**Left out.** Existing shops by kind (only their total is entered, in section 8), incomes, jobs nearby, online shopping, and ceiling height, kitchens and docks for each kind. People two sites share are counted in both. Open question Y59.

## 13. Zoning test

**Question.** Which zoning rule stops an apartment building first, and what would one more metre give?

**Method.** Each storey is tried in turn on the whole block. The yards, the step-back above the street wall, the angular plane and the distance from a tower to a lot line are taken off at that height. A storey stands where a circle as wide as the narrowest floor Plot draws (12 m, a Plot suggestion) still fits. The first storey that does not stand names its rule: the one that opens the floor most when eased by a metre. Floor space, density and lot area limits are reached when the floors, each filled to 18 m deep, use them up. The test runs again with the rule eased by one step to give the storeys and floor gained.

**Up to three answers.** The first uses rules in force and the person's own entries. Rules in draft or under appeal are named beside it, with a second answer that counts them where they stop the block sooner. A third adds guidelines, and is shown only where a guideline stops it sooner still. Where a rule under appeal is the only one found, the first answer says none in force was found; the zoning it would replace may still apply, so check with the municipality.

**Limits.** It tests the block, not the building drawn, so it leaves out parking, loading, landscaping and the homes asked for. Floor gained is about right for a simple block and less so for an odd shape. Side and rear yards assume windows face the lot line. It is a planning check, not a zoning review by the municipality.

## 14. Neighbourhood structure: centre, parks, pond, street classes and density

**What it answers:** what a large site needs before its streets are drawn, where its centre goes, which streets are wide, and where homes are densest. Code: `src/app/neighbourhood.ts`, `src/principles/{centres,streetClasses,densityStep,blocks}.ts`, `src/app/centres.ts`. Settings and sources: `rulesets/plot-design-defaults/neighbourhood.json`, `rulesets/toronto-road-classification/traffic-volume.json`.

Applies to sites of 16 ha or more on new projects, or where the person switches it on.

1. **Homes** are estimated before any lot exists: 60% of the land planned in lots, at the lot depth and the frontages of the mix, each kind of house under the zone the municipality's by-law puts it in. Natural land the person keeps is left out of the land planned, and so of the parkland and shops worked out from it. Whether a municipality counts such land when it takes parkland is for its own by-law: ask.
2. **Parks:** the parkland the settings require, less parks the person drew. Where the by-law takes it from the site less its streets, streets are taken as 20% of the site until they are drawn. The number and size of parks follow the municipality's own park types (section 15).
3. **Stormwater pond:** one for each 60 ha or part of it, sized as in the block list (water quality only). Flood storage is not included unless entered.
4. **Shops:** the everyday floor the homes support (section 8). Under 300 m² there are no shops, and the main park is the centre. Two blocks face each other where there is at least 1,000 m² for each centre, otherwise one.
5. **Centre:** the shops and the main park go together beside a main street, where the average distance from the land is least, or where the person drags them. Other parks go to the homes farthest from one. **A centre is only ever something on the plan:** shops, or the main park. With neither there is none.
6. **Street classes:** the homes are spread evenly over the land and sent to the nearest way in, at 9.43 trips a day each (US rate, Y24). A stretch over 2,500 vehicles a day is a collector, joined to the other collectors and on to a way in. A local street over 1,000 a day, or one that meets a way in, takes the standard's middle width where it has one. The rest take the narrowest. A way in over 8,000 a day needs another way in or an arterial road, and Plot says so. Classes change at junctions only.
7. **Streets beside parks and ponds:** in the curved style a street follows every open edge of the parks and pond Plot places, so homes face them. A cul-de-sac placed early gives up its place where another reaches more land. Land too shallow for a full cul-de-sac takes a short one, its turning circle half a lot depth from the street it leaves (a search setting, not a standard).
8. **Density:** land falls in three bands by the walk to the centre: 200 m, 400 m and beyond. Each band takes 70% of its homes in order of density and 30% from the even mix, so the shares of the whole site stay as set. Strips of lots follow their own band.
9. **Walks** follow the street and walkway lines. Each home joins the network at the nearest line. Sidewalks, crossings and slopes are not counted.
10. **What holds the share near a centre back:** homes within 400 m in a straight line but not on foot point to indirect streets; homes beyond 400 m even in a straight line point to distance and density.
11. **Walk against a straight line:** the middle value for trips of 200 to 800 m from 60 evenly spread homes to all others.

**Limits:** traffic passing through from outside is not counted, nor trips made by the shops when classes are set. It does not know shops, parks or stops outside the site unless they are entered. The floor supported is an estimate with a wide range (section 1). A traffic study sets the classes.

## 15. Parks, paths and the green route

**What it answers:** what type each park is in its municipality, who can walk to it, how paths cross it, and which one route joins the parks, pond, school and centre. Code: `src/principles/{parkTypes,parkPaths,greenRoute,midblock}.ts`, `src/app/{townParks,parksPlan,walkNetwork}.ts`. Settings and sources: `rulesets/park-types`, `rulesets/ottawa-park-development-manual/park-blocks.json`, `rulesets/plot-design-defaults/{neighbourhood,walkways}.json`.

1. **Park types** are the municipality's own: a name, a least and a greatest size, and a walking distance where one is published. A size with no type is said to have none. Where no sizes were found for a municipality, Ottawa's are used and the panel says so.
2. **Size and number:** the fewest parks that use the parkland, each a size the municipality has a type for, and that together reach the site at its walking distance. None is under 0.4 ha, and the main one takes 60% where there is more than one.
3. **Walk to a park:** along streets and paths to the edge of the park, for the walk the municipality gives that type. Where it gives none, 400 m is used and the panel says so.
4. **Paths in a park:** a loop round the open middle, joined to the street junctions, corners and walkways at its edge, and straight across where streets end on both sides, at least 100 m apart. The width is the municipality's trail width.
5. **Paths to the centre and parks:** a 6 m walkway is cut between two lots where the homes on at least 0.8 ha of land each walk at least 60 m less. On a site planned as a neighbourhood a block over 200 m also takes one (Ottawa's guideline is 150 to 250 m), and a walkway may be up to 120 m long.
   **Round a pond:** one trail runs just inside the edge of the pond's block and out to the streets beside it. The pond's grading is not checked against it.
6. **Green route:** starts at the largest park and joins the nearest place not yet joined, along the network. A metre of path counts as 0.6 and a metre of main street as 1.5, so it prefers parks and quiet streets. It is a good short route, not the shortest possible. A place it cannot reach is named.
7. **Paths beside streets:** along the green route and the whole of each main street, a shared walking and cycling path takes the place of the sidewalk on one side. It is 3.0 m wide (Richmond Hill and Vaughan both use that) with at least 2.0 m planted between it and the curb. The right-of-way, the pavement width and the other sidewalk stay as they are, so no lot changes. Where the side is too narrow the pavement moves over, as in Richmond Hill's drawing C-2, but not beside a lay-by. The path takes the side with fewer driveways, and the person can move it. Streets that already have cycle tracks keep them. Where there is no room, Plot says how much more right-of-way is needed. Code: `src/principles/{streetSection,streetPlan}.ts`, `src/app/streetModel.ts`.
8. **Beside existing houses:** the homes of the mix are sorted by the street front each takes. The land within a lot's depth of a marked side is filled from the largest down, and the rest of the site keeps what is left, stepped down from the centre as in section 14. The totals of each kind therefore do not change; a small site may hold a few homes fewer because rows end differently.
9. **Pupils from new homes:** homes of each kind times the pupils per new home that the York Region (2022) and Halton (2023) public boards publish. The middle value of their review areas is shown, with the lowest and highest beside it, because the rates vary fourfold between areas. Catholic board pupils are not in the count. A board, not Plot, decides whether a school is needed.
   Example: Toronto's 16.5 m local street has 5.3 m on its wider side and 3.2 m on the other. A path needs 0.5 + 3.0 + 2.0 = 5.5 m, and the other side has nothing to spare beside its sidewalk, so the street needs 0.2 m more.
10. **Parkland:** the pond, walkways and natural land are never counted.

**Limits:** the route stops at the site edge unless a pedestrian access point is set there. Crossings, slopes and the parks outside the site are not counted. The weights and savings are Plot settings, not published values. The 2.0 m planted strip is a suggestion. Sight lines at driveways, signals and markings at crossings, and which cycling facility suits each street's traffic are not checked.

## 16. Runoff, and cut and fill

**Runoff** (`stormwater/rational.ts`, `stormwater/catchments.ts`). Q = 2.78 C I A for the land draining to each inlet. The storm is read at the time of concentration, or at the municipality's least inlet time where that is longer. Three things are never filled in:

- With no time of concentration and no least inlet time, there is no flow.
- Where a land use in a catchment has no runoff coefficient, that catchment has no coefficient and no flow, and the land use is named.
- Where one catchment has no flow, no total is given for the site, and no storage where its coefficient is missing.

**Cut and fill** (`grading/earthwork.ts`). The land is divided into 2 m cells unless the person changes the size.

1. The net change in each cell is exact: both surfaces are averaged over the cell from their own triangles, so a wall or step counts wherever it falls in the cell.
2. Sixteen points in each cell tell cut from fill where a cell has both.
3. The land asked for is shown beside the land measured. Where a surface has no data, that land is left out and the result says how much.

Example: a 1 m step across a 40 m square, with 23 m of it above the step, is 920 m3 of fill. Cells of 1, 2, 4 and 5 m all come within 1%. On a 10 ha layout, cut and fill come within 0.1% of a grid five times finer.

**What it leaves out.** Basements, topsoil, road base, ponds and blocks with no layout. Cut and fill smaller than half a metre across, inside one cell, can cancel.

## Adding a method

State the question, the formula, each value with its source, a worked example, what is left out, and the open question number. A test should repeat the worked example.
