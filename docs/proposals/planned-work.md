# Planned work not built yet

The current order of work and the list of known faults are in [roadmap.md](roadmap.md).

Kept so that nothing asked for is lost between working sessions. SPEC section 14 gives the order of the main phases; this list holds the rest. An item leaves the list when SPEC describes it as built. Nothing here is a promise of a date.

## Order of work

Set in December 2026 after reading every request, review and source document again. Each stage ends with something to look at. Work marked "go-ahead" is shown as a short proposal first.

| Stage | What | Why here |
|---|---|---|
| 1. Finish the neighbourhood layout | Links between parks; rows sized to a fixed block; project checks inside the app; changing one part only | The largest gaps between a planner's concept and what Plot draws. They use the lanes, walkways and blocks already built. |
| 2. Correct the estimates | The items under "Estimates" below | Small, and they affect numbers people already read |
| 3. Carry the whole brief (go-ahead for each) | Heart as a set; block with a program; main street character; coach houses and garden suites; more house forms; accepted phases held and each phase tested on its own | Each adds something new to the record of a project |
| 4. A clearer interface | Brief before layout, selection trail, issue groups, map views, then the wording and clutter pass | After stage 3, so new controls are placed once. Issue groups may come earlier, with the project checks. |
| 5. Dragging and speed | Phase 15, with live results and undo; a large site in less time | The aim is a tool worked by dragging. Changing one part only (stage 1) is its base. |
| 6. Rules by municipality | Setbacks in layers; the missing apartment and mixed-use zones; block zoning and a zoning amendment plan (Phase 7d) | Needs source checks and answers from the person |
| 7. The rest of the plan | Parks program and sports fields, walking and cycling detail, starting points from other movements, building types and offices, costs, then Phases 8 to 12 and 18 | Order as in SPEC section 14 |
| 8. Last pass | Wording, clarity and accessibility before release | |

Every stage keeps the existing street styles, lot generation, checks and engineering tools.

### Next, in short rounds (proposed 2026-12-28)

The table above still gives the whole order. These rounds come first, because the integration audit (docs/proposals/integration-audit.md) found the gaps between engines to matter more now than the engines themselves. Each round has one part a planner sees and one part of the engine, and is tested on a real workflow.

| Round | What a planner gets | Engine work beside it | Done when |
|---|---|---|---|
| 1. A plan that is safe to work on (begun) | Project files, checks that lead to the place, unresolved land by cause, one count of homes, corner snapping | Sharp points in streets opened | Built 2026-12-28 (SPEC 24.1 to 24.3) |
| 2. Late findings come back | A steep street offers a new line, needed storage offers a pond size, traffic offers a street class. Each is a suggestion to accept | A confirmed way in holds only the way in, so the street inside can move (open issue 5) | First three examples built 2026-12-28 (SPEC 24.4). Zoning, building feasibility and water balance remain |
| 3. Alternatives worth comparing | Ask for two or three plans that differ on purpose, each saying what it favours, side by side | Mix shares balanced after an edit, blocks shared among processors | Five aims built 2026-12-28 (SPEC 24.6). Park edges, movement, stormwater, mixed use, phasing and the Pareto view remain |
| 4. Editing whole rows | Share widths out along a row, move a row's depth, line up a boundary, combine several lots | Pond and fixed blocks lined up with rows (open issues 4 and 6) | Rows built 2026-12-28 (SPEC 24.5). Combining across rows, fixed blocks lined up with rows, and mix balance remain |
| 5. Conservation subdivision | Start from the land to keep, then homes, then streets, then lots, with conventional yield beside it | Lots read slope; connected open space measured | One plan drawn this way and one conventional plan on the same site, compared |
| 6. Phases and change over time | Homes, land and services by phase; blocks that can change use later | Phases in yield and data files; infill patterns | A first phase works without the rest |

**The programme informs the streets, in any order.** The brief, the neighbourhood structure, the layout and the checks stay open to change at any time, in the steps there are now. What is missing is one link: homes and blocks asked for in the brief should weigh in the choice between street layouts, and a change to the brief after layout should say what it would alter, not start the plan again. This follows round 3.

**Found by drawing a real plan through the app.** In order: land left round fixed parks and blocks; the wait for a first full layout on a large site; an edit on a large site still takes some seconds to settle; attached homes were not brought nearer to parks where fixed streets decide the block sizes; streets are named by number in the app and by letter on the sheets; block numbers differ between sheets; small walkway blocks print their labels over one another; the grading checks list each small shortfall by itself.

**Where this meets the two tracks (2026-12-29).** [roadmap.md](roadmap.md) now gives the order of the next milestones and one table of every line of work. This file keeps the detail behind each. Two rows above have moved on: versions with notes and a lot-by-lot comparison are built (SPEC 24.8), and a whole street block can be designed again (SPEC 26.5). What a block is made up of becomes an input to the streets in E3.

Mathematical optimization follows round 3, once the measures and alternatives it would search are trusted. It needs no new library until then.

### After M1 (2026-12-29)

- **E3, the next round.** The first choice of streets should read what a planner now has to ask for: which blocks may adapt, whether lanes are required, where driveways are not wanted, and how many rows each block takes. Small moves of streets belong in the same choice.
- **Development blocks.** Narrow blocks behind lots, apartments in more than one arrangement, and mixed-use blocks with more than one row.
- **Blocks that adapt.** A block that takes more than one street block; two adaptable blocks sharing one line; arcs at corners.
- **Moving streets.** Lanes, bent streets, and streets shared by more than two blocks.
- **Browsers.** A check in Firefox, Safari and on phones themselves. Their engines agree on the reference plans (SPEC 26.12).

### After G0-A (2026-12-29)

- **Blocks with holes and in several parts.** Drawing one is refused for now (SPEC 26.14). To do: a block, a reserve and a site boundary that keep their holes and parts through the project file, editing, the schedule, planting, grading and every export, and older projects that open unchanged.
- **G0-B: a plan that does not depend on how the site was written down.** Built (SPEC 26.15), with `npm run forms` to measure it. To do: outlines that differ by a centimetre or more, which are different sites and can still settle a close choice the other way.
- **Block numbers for every block.** A block with a use but no lots has a line in the schedule and no number on the drawing (roadmap, C35).
- **G0-B: one evaluator.** Built (SPEC 26.16), used for a layout, an alternative, a redesign, a chosen design, a hand edit, the statistics and the exports. A chosen design is in the project, and is kept when a rule changes (SPEC 26.9). To do: a depth wanted for each type of home.
- **G0-B: choosing between redesigns** by the whole block. Built (SPEC 26.16).
- **E3: lots that hand land back to the streets.** Built, on request (SPEC 26.18): streets are set out six ways, read by the lots they give, and up to three laid out in full to choose from. To do: a depth of block for each part of the site and not one for all of it; lanes switched on or off as part of the comparison; blocks that adapt inside it; and the first layout reading its own blocks before it is shown.
- **E3: blocks laid out each on its own.** Built as a choice of the project (SPEC 26.17). To do: the decision whether it is for every project (roadmap, C46), and the changes a hair can still make inside the block it touches.
- **Lanes and walking.** Each kind is recorded by itself (SPEC 26.16). To do: lanes lengthened or moved to reach every home that may face a road outside.

## Capabilities to restore and hold

Measured in December 2026 by running the same public test sites through earlier versions and today's. The lots cut on a given set of streets are the same as at the best earlier version. The street layouts were not, and two causes were found and put right on 2026-12-27. A few layouts are now held to ranges (`test/app/reference-cases.test.ts`).

| Item | What was found | State |
|---|---|---|
| Grid on a large irregular site (`large-site`, Grid) | 1,040 lots at `a8eccdc` with 16 bad meetings by today's rule; 854 with none after street ends were put right by aiming the whole street, which reshaped the rows. | Ends now bend on their last stretch only: 996 lots in about a quarter of the time. The earlier way still runs beside it, and its layout stays unless the other is clearly better, so smaller sites keep the layouts they had. |
| Curvilinear on the same site | A through street into far land, added at `769a40b`, left more land unused. | It now has to score better than the layout without it. The streets of `55a0c84` come back, with less land unused than then. |
| Deep lots in the curvilinear style on large sites | Lots there average about 43 m deep against a 32 m target. Holding side streets to blocks near the target depth was tried and gained nothing: 739 lots against 737, with more land unused. The depth comes from the shapes of the blocks, not from the spacing alone. | Open. Needs its own study before anything is changed. |
| Land the first streets leave out of reach | On invented sites of 10 and 22 ha with a piece kept open, the curvilinear style laid 2 to 8 streets and left up to half the land with no street near. | A general second step now reaches such land from the streets that face it, on either side of whatever lies between (SPEC 6.19): 12.4 ha out of reach becomes 0.7 ha, and 11.1 ha becomes 4.7 ha. Still open: pockets of 0.7 to 2.3 ha where a cul-de-sac would stand too near a junction across the street. Moving the first streets to make room is not done. |
| Even row depth with rear lanes on | The search for one lot depth across the site is skipped in Grid when lanes are on, as it always was. | Open. To be judged block by block, not as one depth for a whole site. |
| Sample suburb grid | The layout with rows at one depth scores only a little better there and is not taken. It was tried: 206 lots against 201 and tidier rows, but 0.3 km more street, two single-row blocks with through lots, a wedge of about 470 m2, and the civic site no longer beside the park. | Open. The score does not see through lots, wedges or where blocks will go. |
| Streets widened after they are placed | Confirmed as the only cause of the bad meetings left on the large grid (one, 2 m) and the Sample suburb (two): at the width streets are placed with there are none. They appear where two streets converge at 29 to 37 degrees and a class set by traffic widens one to 20 m. Putting ends right again after classing was tried and broke settled layouts. | Open, with the same order problem noted for kept land (SPEC 6.16): the class would have to be known, or estimated, before the street is placed. |
| Rear-lane grids | Street ends were not put right at all with lanes on. They are now: bad meetings on four invented sites went from 2, 0, 2 and 4 to 0, 0, 0 and 2. | Done. |
| Land kept open, developable land and land left without lots | Developable land beside kept land that no street reached was joined to the kept land and shown as kept, whatever its size. | Fixed: kept land takes only a thin strip behind the lots. The rest is shown as developable land with no lots. |
| Time for the large curvilinear layout | Settling loop corners scored the whole network 1,636 times, the check of every junction included. | Scoring now stops as soon as a move cannot win, and routes are compared before the finishing steps, which are done once. The streets are the same. Open: the search for side streets and the last corner pass are now the larger parts. |
| Streets drawn round a park or block | A street along a block follows its outline point by point, so a step of a few metres in the outline makes a kink in the street, and the blocks beside it copy the kink. Seen on the 22 ha site with land kept open in the middle: a 4 m step with two square corners. | Open: draw the street along the block's plain shape and give the block the land up to it. |
| Curve table | Streets stored point by point (curved grid streets, and ends that were bent) are now held to the minimum curve radius, read from their points. The registered plan still does not list their radii. One inner curve of the large grid's curved streets is 30 m where the others are 40 m; no standard loaded for that site sets a minimum, so nothing flags it. | Open: list the radii, and decide what the inner curve of a family should be held to. |

### How the plan is put together, and where that shows (review of 2026-12-27)

Read from the code, to explain plans that pass their checks and still look unresolved. Nothing here is built yet.

| Finding | Standing |
|---|---|
| Order of decisions. Parks, pond and centre are sized from a first count of homes, before any street. In the grid style the streets are laid first and each programmed block then takes whole cells of the grid. In the curvilinear style the main streets come first, the larger blocks are placed on them, the other streets are laid round those blocks, and the smaller blocks go in last. Lots come after all of it. | Confirmed in the code |
| What can be revisited. Blocks that found no room are tried once more, placed first. A fixed block that makes streets meet badly gets a suggestion. Land out of reach gets streets added (SPEC 6.19). Nothing goes back to move a main street or a block once lots show a problem. | Confirmed in the code |
| What the street scores see. They count frontage on land of a workable depth, land out of reach, street length, crossings, dead ends and slope. They do not see what a block is for, whether two blocks belong together, or how many lots the land would give. Whether the civic site faces the park is checked after the plan is made, not while layouts are compared. | Confirmed in the code |
| Blocks placed in relation to each other. Shops go on the main street by the busiest way in, with the rest of a centre across the street; the main park beside the shops; a school beside a park; a civic site beside a park near the shops; a pond on low ground; taller blocks a row of lots away from existing houses. | Confirmed: built and working |
| A preferable layout exists and the curvilinear style does not find it. On the invented 22 ha site with land kept open near one side, the curvilinear style gives 162 lots with 3.8 ha unresolved. The grid on the same inputs gives 315 lots with 0.8 ha unresolved. With the land in the middle the two are close: 303 and 324. | Confirmed by running both |
| Why, on that site. The main street joined the two ways in on a diagonal across a site whose edges are square, and only diagonal routes were ever proposed. | Tested by moving the street: a square route leaves 4.8 ha out of reach before any repair, against 9.8 ha, and gives 197 lots with 2.4 ha unresolved, against 162 with 3.8 ha. Better, and still short of the grid's 315: the side streets and deep lots of the style are the rest of the gap. Built (SPEC 6.20). |
| Land within reach of a street is not the same as land that takes lots. The two measures agree on the kept-land sites (4.7 ha out of reach, 3.8 ha unresolved) but differ on the large curvilinear site (4.1 ha against 0.8 ha). | Confirmed |
| Unresolved land given another use. The review first said this never happens. It was wrong: a leftover piece of any size that had a street and enough width was made a park, 1.4 ha on one site. | Fixed: only small pieces are (SPEC 6.21), and the Results panel shows developable land with no lots or use. |

### Can the engines carry a coherent plan? (controlled test, 2026-12-27)

Two invented 22 ha sites with land kept open, same rules, ways in, housing mix targets and block programme. Streets and blocks were drawn by hand the way ordinary draft plans do it, and Plot cut the lots.

| Site | Layout | Lots | Land in lots | No lots or use | Street |
|---|---|---|---|---|---|
| Land near one side | Drawn by hand | 406 | 14.1 ha | 0.10 ha | 3,663 m |
| | Generated, grid | 320 | 12.8 ha | 1.12 ha | 3,732 m |
| | Generated, curvilinear | 197 | 12.4 ha | 2.42 ha | see SPEC 6.20 |
| Land in the middle | Drawn by hand | 373 | 14.2 ha | 0.07 ha | 3,966 m |
| | Generated, grid | 354 | 13.3 ha | 0 | 4,104 m |

Lot counts depend on how near each plan comes to the housing mix, so land in lots is the fairer figure.

- **The lot engine carries a coherent plan.** No lot needed action on either hand-drawn plan.
- **Candidates were missing.** No generated layout stood a row of lots off the kept land. Added for the grid.
- **The score turned good layouts down.** Frontage counted for nothing just outside an even lot depth: blocks 53.5 m deep scored zero against a limit of 54.4 m. A hand-drawn plan of 373 lots scored below a generated one of 348. Graded on sites with kept land. Tried on every grid it gave 349 lots against 302 on one site and 189 against 201 on another, so it is not used there yet.
- **What draft plans do** (four plans of 24 to 39 ha studied, three of them with a park, pond or natural land): streets stand one lot depth from an edge and two lot depths from each other; curves are corners, or follow a natural edge one lot depth off; loops are rounded rectangles; there is one cul-de-sac in the four; parks and ponds take the odd-shaped land beside natural land; larger blocks take a corner on the outside road.

### Curvilinear streets from the edges in (built 2026-12-28, SPEC 6.22)

Same two sites, rules and block programme. Lots cut by Plot.

| Site | Layout | Lots | Land in lots | No lots or use | Streets, then lots |
|---|---|---|---|---|---|
| Land near one side | Curvilinear before | 197 | 12.4 ha | 2.42 ha | 6 s, 61 s |
| | Curvilinear now | 375 | 13.7 ha | 0 | 9 s, 53 s |
| | Grid before | 320 | 12.8 ha | 1.12 ha | |
| | Grid now | 353 | 13.1 ha | 0 | 1 s, 9 s |
| Land in the middle | Curvilinear before | 269 | 13.0 ha | 1.77 ha | |
| | Curvilinear now | 359 | 14.2 ha | 0 | 14 s, 67 s |
| | Grid (unchanged) | 354 | 13.3 ha | 0 | 1 s, 24 s |

- On the 59 ha site it gives 1,066 lots against 737, on slightly less land in lots (37.8 ha against 39.9 ha): regular lots in place of oversized ones. It takes more street land to do it (16.2 ha against 13.1 ha, and 9.7 km against 7.6 km) and has no courts, so it is not better on every count. The main street way can be asked for by name. On the Sample suburb the main street is still better (195 lots against 165) and is still used.
- On five of six ways into a 12 ha rectangle it gives 235 to 252 lots against 137 to 196, in place of 0 to 0.9 ha unresolved, and takes about 0.6 to 1.1 ha more street. On the sixth, where two outside roads are busier, the main street that joins them is kept (172 lots against 243): yield does not decide its alignment.
- Four other shapes of kept land, from the edges against off a main street: 400 and 190 lots, 388 and 208, 364 and 296, 307 and 234.

| Open | Next |
|---|---|
| A long strip of kept land (300 by 50 m) leaves 1.2 ha in bands about 20 m deep between two streets, and a piece near a corner of the site leaves 0.4 ha. | The score cannot tell close layouts apart: five ways of charging for such land were tried on 12 cases, and none did better on all. Cutting lots on the best two or three would settle it, and needs faster lots first. |
| Lots take 10 to 70 s on 22 ha. | Find where the time goes, then share blocks among workers. |
| The graded score on every grid. | Find why it fails on the Sample suburb: it passes over junctions made worse when streets are widened. |

**Milestone.** The edge-led layout is commit eb75337. Every browser and unit check passed on it (one unit test ran out of time with many suites at once and passes alone). Its layouts, with the conventional, curvilinear, cul-de-sac and rear lane ones, are the references in `test/app/reference-cases.test.ts` and `main-routes.test.ts`.

### Development blocks, and streets round fixed items (built 2026-12-28, SPEC 6.10 and 6.22)

One 22 ha synthetic site, curvilinear, the same block programme. Lots cut by Plot.

| Fixed by the person | Lots, before and now | No lots or use | Poor junctions | Fixed block under streets |
|---|---|---|---|---|
| A bent main street | 354, 341 | 0.29 ha, 0.06 ha | 2, 0 | |
| Two streets that cross | 349, 361 | 0.05 ha, 0 | 0, 0 | |
| One block | 348, 347 | 0, 0 | 0, 0 | 270 m2, 0 |
| A street and a block | 346, 319 | 0.23 ha, 0.20 ha | 2, 0 | |
| The same, as a grid | 360, 335 | 0.20 ha, 0.32 ha | 1, 1 | 1,574 m2, 0 |

- The counts before are not like for like where a street ran over the fixed block: that land was not there to use.
- Of 112 invented fixed blocks on a second site, 111 have no street over them and 91 have no poor junctions. The one with a street over it is offered another shape.
- A block of 0.5 ha asked for as mixed use is now 0.5 ha. It was 0.56 to 0.78 ha. Asked for at a corner, shops get one.

### Streets, blocks and rows fitted to one another (built 2026-12-28, SPEC 6.23)

The strips, the land beside fixed blocks, the blocks too deep for two rows and the thin land along lanes had one cause: nothing looked at the streets on both sides of the same land together. One step now does, in every style but the cluster. On eight invented plans, seven have more lots, seven have more land in lots, seven have less street, and none has a poor junction. The table is in SPEC 6.23. Of 112 invented fixed blocks, none has a street over it (one had) and 14 have a poor junction (21 had).

| Open | Next |
|---|---|
| A fixed street and block, curvilinear: 0.40 ha undecided, where 0.20 ha was. Rows south of the block do not fit the land left there. | Fit the rows to the block, or offer the block that land. |
| Wide site: a band 20 m deep stays north of the kept land, and some lots beside the pond are poor shapes. | The way in can stay. Moving only the street inside by 12 m takes the band from 0.63 to 0.22 ha (docs/proposals/open-issues.md). Offer that move. |
| Strip beside kept land at a corner, 0.32 ha | One row of lots does not fit there. A street edge or a path beside the kept land may. |
| Thin strip between a walkway and lots, rear lanes on | Look at how lanes are set in a block |
| A 12.7 ha site with a fixed street, a fixed block and rear lanes: the sharp point is gone (SPEC 6.24), 0.39 ha is undecided | Cases 2 to 4 in docs/proposals/open-issues.md |
| A street that mends a junction but takes land from the rows is not moved | Show it as a choice |

**What the tests hold.** Three kinds, changed for different reasons only.

| Kind | Examples | May change when |
|---|---|---|
| Geometry that is always true | No lot overlaps another or a street; land adds up; fixed streets and blocks stay to the point; no street over a fixed block; a suggestion never applies itself | Never |
| Quality of the plan | Land without a use, poor junctions, lot shape, land in streets, on the reference plans | The new plan is better on the housing mix, usable land and quality together, and the reason is written down |
| What one site happens to give | Lot counts, which corner a block takes, how many suggestions it gets | The plan changed for a stated reason |

This round changed no limit of the first two kinds. Tests that read a leftover's use now read what it could be, and tests on moving a block along a main street now name that suggestion, because a block may be offered the thin land beside it as well.

**What Plot turns into another use by itself.** Leftover land became small parks, parkettes, walkways and landscape, and counted as parkland and on the draft plan. It no longer does. Corner points under 30 m2 by a fixed block are undecided too, with landscape offered. What remains, on purpose: strips behind lots join the open land they touch, never land a person fixed; leftover land joins a block Plot placed, within the size asked for; and the cluster style, where chosen, makes its own open space.

**Where the time goes** (profile of one 22 ha plan, streets and lots, 58 s with other work running):

| Step | Share |
|---|---|
| Dividing street blocks into lots, one at a time | 57% |
| Of which cutting lots again to use what is left over | 26% |
| Streets | 23% |

Polygon clipping is about 17% of the whole, and clearing memory 14%. No single function is worth rewriting: one that looked wasteful was changed as a trial and saved nothing. Each street block is divided on its own, but starts from the count of house kinds left by the blocks before it (see Speed), so blocks can share work among processors only for part of it.

### Estimates that feed the layout

The first count of homes, made before any street exists, sets the street classes and the size of the parks, and both change how many lots fit. On the large test site that count is about 1,100 homes against 850 to 1,000 lots built. Recorded for later: a better first estimate, or one bounded pass back from the lots to the classes and parks. Not part of the street work above.

## Neighbourhood structure

| Item | What it means | Today |
|---|---|---|
| Neighbourhood heart as a set | A park, the denser block across from it and the street between them, placed and moved together | Placed one at a time |
| Block with a program | A large mixed block that holds a list of uses and sizes, with an internal street, and reports which uses found room | One mixed-use block with homes and shop floor |
| Movement apart from streets | Permissions at crossings and junctions, one-way streets, and closures Plot suggests | A closure on any street, for each kind of movement, with the routes it leaves (SPEC 6.15) |
| Land kept open in every style | Dragging its outline. The hierarchy style can leave the strip between kept land and the site edge with no street, where moving the land a few metres gives it one. | Drawn before the streets, with who says so, counted apart (SPEC 6.16); a street or path beside it chosen edge by edge, with the lots and streets of each (SPEC 6.17) |
| Links between parks | Landscaped links that join each park to the next and to the trails. Lanes line up across a street and carry on as walkways through the outer rows, crossing each main street at one marked place. | The green route joins parks by streets and paths. Lanes are not lined up for it. |
| Rows sized to a fixed block | Lot rows beside a fixed block take a depth that fits it, so less land is left | The leftover land is reported as a fault of the rows |
| Each side of the site in more detail | Front, cars and walking links chosen apart for a side, or for part of one | One choice for a whole side: back onto it, face it with cars from a rear lane, or a street beside it |
| Coach houses and garden suites | A small second home on a lot, over a lane garage or in a rear yard without a lane, counted apart, where the municipality allows it | Lane garages only |
| House forms | Bungalows, including barrier-free ones, and a ground floor work space in a street townhouse, each with its own share of the mix | Detached, semi-detached and townhouse forms. Live-work homes in main street buildings. |
| Main street character | A main street, or a stretch of it, set to attached homes and low-rise buildings with shops at one end | Shops and mixed-use blocks take main street land. House lots are not steered by type. |
| Uneven street edges | A boulevard with a wide green side and a narrow one | One cross-section, the same on both sides |
| Features to keep | A hedgerow or row of trees kept as a strip that streets run beside and cross only where shown | Drawn as no-build land |
| Care homes | Rates for beds: traffic, parking, parkland | Beds are counted apart from homes, with no rates |
| Locking an accepted phase | A phase the person has accepted stays exactly as it is when the rest is drawn again. Each phase is also tested alone: access, parks, walks and a pond before the next is built. | Fix its streets and blocks one by one. The phases panel lists accesses, dead ends and turning circles for each phase. |
| Change one part only | Redraw round one park, street or block without changing lots elsewhere | Streets outside the area stay. Lots can still move, because the mix is balanced over the whole site. |
| Other street styles | The neighbourhood record and the choice for each side of the site, in the curved and cluster styles | Grid only |
| Grading that moves the plan | Grading results suggest a change to a street or block | Steep streets are named, and nothing moves |

## Checks

| Item | What it means | Today |
|---|---|---|
| Project checks | The person's own intentions for a project (a lane for every lot, straight streets, a walk between parks), kept apart from rules and each set to must or prefer | Run outside the app |
| Walking network | Distance between homes, parks and trails over sidewalks, lanes and paths together, and the major streets crossed | Walk to centres and parks by streets |
| Setbacks in layers | One table for each municipality that keeps the permit area, the conservation authority's policy, and the regional and local plans apart, with what each is measured from | Ontario and one municipality |
| Search limits stated | Every place that says something does not fit also says it is Plot's search that did not find it | Lots, access points and layouts say so |

## Estimates

From an independent review of the methods. The methods stay; what they are called and what they count needs correcting.

| Item | Correction |
|---|---|
| Traffic | The first street classes use the rate for a detached house for every home. Use the rate for each type, and show local survey rates beside it. |
| Traffic, two cases | The larger of two cases is an upper limit, not a forecast. Say so. |
| Stormwater pond | The size covers water quality only, and now says so. Flood and erosion storage are not sized. They are listed as land with no place yet, and candidate places are compared side by side (SPEC 6.18). Still to come: a size for that storage once a municipal standard or a study gives one, and drainage from land off the site. |
| Parkland | Keep three things apart: what the law requires, what is drawn, and whether people can reach it. Check whether street land may be taken off first. |
| Residents and jobs | Give the place and date of the household sizes used, and show the total as incomplete while jobs are unknown. |
| Walking | Measure to real park entrances, and weigh new links by the homes they serve. |
| Shops | Keep local demand, outside customers and existing shops apart. |
| Truck turning | Show a close result as uncertain, not as a pass. |

## Interface

From an independent review in December 2026, read against the current app. Done so far: a tick on a step means its work is there; street styles are named for what they draw; map colours are named "Land use" and "Rule checks"; every unmet rule can be listed; the settings behind the numbers are shown with them.

| Item | What it means |
|---|---|
| Brief before layout | Blocks needed and housing mix come before the street style (`user-journey-review.md`) |
| One place for style | Development pattern and street style overlap. "Cluster" is in both. |
| What is this, where is it | Site, neighbourhood, block and lot as a short trail on the selection card, each part selects its parent |
| Issue groups | Decisions, rules, access, preferences, engineering flags and what was not checked, kept apart. Picking one shows it on the plan. |
| Map views by task | Context, structure, layout, review, grading and draft as presets of the layers there now |
| Legend by status | When the plan is coloured by rule checks, the legend shows those marks as swatches |
| Comparing versions | Built: one drawing of what changed, with lists (SPEC 24.8). Still to come: the settings of each beside one another |
| One glossary | The same name for a thing on the plan, in the panels and in exports |

No function is to be removed to make room for these.

## Speed

Three different times, measured with four plans running at once on a four-core machine (22 ha, before and after 2026-12-28, plans identical):

| | Before | Now |
|---|---|---|
| Streets, eight plans | 8 to 128 s | 4 to 46 s |
| Lots, eight plans | 31 to 251 s | 25 to 188 s |
| Nothing changed, lots taken from the store (11 ha) | 0.3 s | 0.3 s |

- The gain is from work done once: a street's rounded line and what it meets, a street layout already scored, and rules that do not apply.
- **An edit still costs too much.** A block's lots depend on the running count of house kinds in the blocks before it, so a change in one block cuts every later block again. With one block of six changed on an 11 ha site, two others that had not changed were cut again, in 11 s. The way out is to give each block its share of the mix before any lot is cut. Then an edit cuts one block, and blocks can be cut side by side. It changes every plan a little, so it is a decision, not a speedup. Letting each block balance its own mix with no share given missed the site mix on 5 of 11 sites (SPEC, Phase 14).

A test that runs past its time limit is given more time only when what it checks is correct. The time itself stays recorded: about 2.5 to 3.5 minutes for a whole 60 ha site, 15 to 20 seconds for a 12 ha quarter of it.
