# Roadmap and deficiency register

Updated 2026-12-31. The register says what is wrong or missing today. The roadmap says what comes next. Layout cases with drawings are in [open-issues.md](open-issues.md), and longer notes on each capability in [planned-work.md](planned-work.md).

## How the register is used

| Class | Meaning | Rule |
|---|---|---|
| **Critical defect** | A plan, figure or drawing is wrong, or work can be lost | Fixed before any new capability |
| **Planning quality** | The plan is valid, but a planner would want better | Taken in short rounds, each with a test site and a stopping point |
| **Usability** | It works, but is slow, unclear or awkward | Taken with the screen it belongs to |
| **Future capability** | Plot does not do it, and says so | Placed in the roadmap |

## Critical defects

| # | Defect | State |
|---|---|---|
| C1 | A street corner was left with a notch where a fixed block covered it, without a word | Fixed 2026-12-28 (SPEC 25.2) |
| C2 | Changing the shape of a fixed block left the old streets beside it | Fixed 2026-12-28 |
| C3 | Curbs and sidewalks stopped square where one street turned into another | Fixed 2026-12-28 |
| C4 | A mixed-use block that touched a wider street round its corner was drawn with one building and a car park, and its land then counted in net density | Fixed 2026-12-28 (SPEC 25.6) |
| C5 | Street and block numbers differed between the plan and other sheets | Fixed 2026-12-29 (SPEC 26.1). One register names everything, and a test compares every sheet and file with the plan |
| C6 | A fixed block with no street frontage was not reported | Fixed 2026-12-28 (SPEC 25.4) |
| C7 | The browser checks passed in separate runs only | Fixed: run in one unbroken pass 2026-12-28 |
| C8 | Net density counted a block for homes only where homes had been drawn on it, so the figure moved with the layout routine | Fixed 2026-12-29 (SPEC 26.2). Land with homes not set is stated and left out of both halves |
| C9 | Entering zero homes for a block was read as a blank, and Plot's estimate was used | Fixed 2026-12-29 (SPEC 26.2) |
| C12 | Undecided land that ran all the way round another block was left out of the list and total on the Check step, though the schedule counted it | Fixed 2026-12-29 (SPEC 26.1) |
| C13 | Taking a change back and making it again worked a large plan out from the start | Fixed 2026-12-29. The two parts of a cut block keep steady ids |
| C14 | The main menu opened under a selection card, so Save could not be reached | Fixed 2026-12-29 |
| C11 | The same project could lay out differently in another browser | Fixed 2026-12-29 for the engines tested (SPEC 26.12). Earlier entries here said Chrome and Safari differed. The runs compared Node with a browser engine. Safari, Firefox and phones themselves have not been run |
| C10 | A lot at the end of a street can show a frontage many times its street line, because a by-law measures it at the setback | Shown beside the frontage on the card and in the lot table. Such a lot is already flagged when no house plan fits |
| C15 | A whole strip of land could come out as one lot and pass: 166 m long on a 36 by 180 m block between two streets, 320 m long on a shallow strip beside a street. Nothing showed as left over | Changed 2026-12-31 by decision: such a lot stays a lot, marked for review, and its land past the wanted depth is counted (SPEC 26.4). Land that belongs to nothing is worse than a lot that is too large. Still open: Plot does not cut the rows it could at each end of such a block. `test/generators/long-lots.test.ts` |
| C16 | Old tracing hooks for the lot search are still in the lot generator. They do nothing in the app | Open, moved to M2 (seen again 2026-12-30). Left out of M1 so that a change to the generator stands alone |
| C17 | A block with a fixed place and an adaptable shape could grow by up to a quarter in a full layout without a word | Fixed 2026-12-29 (SPEC 26.11). It takes in rounding only (1%). More is offered with its area before and after |
| C18 | A layout of a block the person had chosen was cut again by a later edit elsewhere | Fixed 2026-12-29 (SPEC 26.9). It is put back as chosen, or named with the reason |
| C19 | On a townhouse block that wraps round a park, a lane could be drawn with no way to a street but across the park | Fixed 2026-12-29 (SPEC 26.7). A redesign refuses it. A first layout that has one says so in the block's services list |
| C20 | A housing block beside a park gets no path into it. The walk is measured by the street from the middle of the block, so homes touching a park can count as too far from one | Open. Propose a path where a housing block shares a side with a park, after E3 |
| C21 | Two fixed blocks could lie over each other, and a block drawn round a fixed one took its land, with nothing said. The totals still balanced | Fixed 2026-12-29 (SPEC 26.14). Overlaps, gaps and land outside the site are named on Check. Drawing round a block is refused. Nothing is mended |
| C22 | A redesign was joined to the plan if the total area agreed, so an overlap and a gap of one size passed | Fixed 2026-12-29 (SPEC 26.14). Each place is checked. The first fix let a gap take the place of an overlap; now each kind of fault is held apart, and the finished plan is checked too |
| C23 | **The plan depends on where the site is and which corner its outline starts from.** On an invented 32 ha site of 485 lots, moving everything gave 479 to 512 with nothing else changed, and moving it 1 mm gave 497. Settling the even choice at rounded corners narrowed that to 499 to 510, but cost plans elsewhere (SPEC 26.12). On another, moving it 100 m left 0.47 ha with no lot where there was none **Turning matters more:** a quarter turn took an invented 9.2 ha site from 171 lots on 7 streets to 111 on 3, one of 11.5 ha from 164 to 146, and one with fixed streets from 46 to 44 | Fixed 2026-12-30 (SPEC 26.15) for equal outlines. Each site is worked out in a frame of its own, so moving, turning, mirroring, another first corner or extra points give one plan. The project keeps the frame. Nearly equal outlines: C42 |
| C28 | A home could face a road outside with no rear lane behind it, which the plan's own rule forbids | Fixed 2026-12-30 (SPEC 26.16): found on an invented site, 5 homes of 168. Such a home is not laid out. Its land is undecided, with the reason. Next: lanes that reach every home that may face the road |
| C29 | The check on the land passed a real pocket at the end of a long hair as rounding, and an outline with two corners as sound. The generator dropped land by the same measure | Fixed 2026-12-29 (SPEC 26.14). The widest place decides |
| C30 | The shared sine and cosine were wrong past the range of a layout, and stood in for the built-in ones everywhere | Fixed 2026-12-29 (SPEC 26.12). Past the range the engine's own answer. No layout reached it |
| C31 | The check, the Results panel, the schedules, the yield and the GIS file each put the land together by itself, and disagreed on land the survey leaves out, apartment blocks and blocks with no lots | Fixed 2026-12-29 (SPEC 6.21). One list |
| C32 | Lots shaped by hand were lost when no chosen layout still held | Fixed 2026-12-29 (SPEC 26.9) |
| C33 | Two checks were on the same line as a comment and never ran. 11 property tests could fail and still be marked as passed, though the run ended with an error | Fixed 2026-12-29 (SPEC 26.13). None had failed |
| C34 | Lots shaped by hand can be up to 0.02 m² off the land they were drawn on, and a chosen layout is put back on land up to 2 m² different | Open, limit, kept 2026-12-30. The lots themselves are now exact, being in the project. What differs from the land is named or counted on Check |
| C35 | Blocks with a use but no lots, such as parking or a pond drawn as a program, have a line in the schedule and no block number on the drawing | Open, M2 |
| C36 | Whether land kept open, such as natural heritage, counts in the net developable area | Open, a planning definition. It counts today |
| C37 | A redesign could be taken up with a new street, or its corner, over a block the person fixed. On an invented site the corner took 13.7 m² of a park. The straight line of the street was tested, not the street as built | Fixed 2026-12-29 (SPEC 26.14). Tested as built, before it is offered |
| C38 | A site that crosses itself was accepted when drawn, dragged or opened, laid out, measured on an area that is not the land inside it, and called sound. On an invented site the figures disagreed by 4.6 ha | Fixed 2026-12-30 (SPEC 26.14). One test for every outline. Refused where it comes in, named where it is already in a project, and nothing is laid out or exported on it |
| C39 | A project file with a position missing, a street of an unknown type, or coordinates in the wrong units opened, and the layout then failed inside a library or ran out of memory. A second piece with no shape was not seen beside one exactly like it | Fixed 2026-12-30 (SPEC 26.14) |
| C40 | **A chosen block layout was not in the project, only in its finished plan.** Where that was missing the block was laid out again: on an invented site a layout of 31 lots came back as 34 | Fixed 2026-12-30 (SPEC 26.9). The project holds the layout whole. Limit: one chosen earlier, whose finished plan is gone, cannot be rebuilt, and is named |
| C41 | Land in lots far deeper than wanted counted as used in the figures and the lot checks, and as land with no use when a redesign was judged | Fixed 2026-12-30 (SPEC 26.16): one reading of a plan everywhere. The land itself is still laid out that way in places. Shallower blocks come from the choice of streets, now offered on request (SPEC 26.18) |
| C42 | **A nearly equal outline can still give a noticeably different plan, and the one plan of a site is not always its best.** With one corner 1 cm out, an invented site with a park and three building blocks went from 6 streets and 106 lots to 3 streets and 73, with 3,222 m² undecided. A six-sided site went from 182 lots to 172, and a rectangle from 135 to 129 (SPEC 26.15). Either the hair decides which of two street layouts is used, or the lots are filled in row after row and an early hair is carried along. **The limits held on the reference sites were read from one drawing of each.** Of 440 on 22 plans, 47 are not met now. The code before met all of them as drawn, and missed 63 to 90 of them once the sites were turned or mirrored. Three ranges in `test/app/reference-cases.test.ts` are not met either: 262 m² unresolved for 100 on the Sample suburb, and on the bent site 1,933 m² for 200 and 75.2% of lots at one depth for 77%. The largest single loss is 5,109 m² with no lot on one invented site (`test/app/hidden-corners.test.ts`). The browser checks name two more: the Sample suburb leaves one piece undecided in the hierarchy and cluster styles, where none was allowed | Open. Every old limit is kept and marked as not met, and what is reached now is held (SPEC 26.15). Keeping the best of all four ends takes about four times as long and still misses 31. For a decision, with E3 **2026-12-30, E3:** the part that comes from the lots is found (SPEC 26.17). With the streets held, a hair changes lots in blocks it never touched, because each block is cut to bring the whole site's count nearer its mix. **Lay out each block on its own** ends that, and settles two hairs in the street corners and row ends. It is a choice of the project and off by default, because it changes the reference plans: see C46. Still open either way: the block with the moved corner can change, and a hair can decide which of two street layouts is used. That is measured and said beside every comparison |
| C43 | A layout the person had accepted for one block changed lots in other blocks once the project was opened and laid out afresh: 34 lots elsewhere where 31 were accepted, 12 of them the same | Fixed 2026-12-30 where each block is laid out on its own (SPEC 26.17); **open by default until C46 is decided**. Each block's share of the housing mix is then in the project. Three such layouts are used, saved, opened and laid out again in the tests, with every other lot the same |
| C44 | On a site that looks the same from two ends, a stream, a slope, reserved land or what lies round the site did not tell the ends apart, so its frame, and its plan, could follow the drawing | Fixed 2026-12-30 (SPEC 26.15). Suspected by a review, then shown by eight tests that all fail on the code from before |
| C45 | Where a street enters the site beside one of its corners, the cut-off at the street corner could come and go with a hair's difference in the outline, up to 7 m2 of street | Fixed 2026-12-30 with the same choice (SPEC 26.17), `test/app/steady-ground.test.ts`; open by default until C46 is decided |
| C46 | Whether every project should lay out each block on its own. It ends three faults (C42 in part, C43, C45) and gives plans of about the same worth, but not the same plans: on the 22 reference plans 3,135 lots for 3,126, the same number sound, 4,149 m² undecided for 4,960, nine lots short of a rule for four, and 57 limits not met for 47 (SPEC 26.17) | **A decision for the maintainer.** Off until then. Both ways are kept and tested |
| C47 | An accepted layout could be lost when a project was saved and opened again: a block written without its optional details read as a changed block | Fixed 2026-12-31, `test/allocation/reopen.test.ts` |
| C48 | **A first layout can leave land that belongs to nothing**, most often behind a park, pond or parcel. The fill step found such land and refused it: the lots it tried bent behind the block, and a strip could be given to a neighbour only up to 12 m deep | Answered on request 2026-12-31 (SPEC 26.19). The first layout still leaves it until the step is switched on. Since 2027-01-01 wide lots are divided, lots no house fits are repaired or the plan is refused, and the better of two finished plans is given back. Open: lots behind a park can be very large where the street front is short, and the streets are not re-spaced before land is joined to a pond or school |
| C49 | The first layout can make a placed park or parcel much larger to take land beside it, and says nothing. A parcel on one test block grew 45% | Open. The step of SPEC 26.19 states it and counts it (2026-12-31). Decided 2026-12-31: one tolerance everywhere (SPEC 27.B2a). Built 2027-01-01 for the layout the land is shared out from, and a park takes none where the plan has more parkland than it needs. Ordinary layouts keep their limits until the step is switched on |
| C51 | The step of SPEC 26.19 can find no plan with a fixed park 10 m from a street, and find one at 12 m, on the same block. Nothing about the land explains it | Open 2027-01-01, a fault in the search. Repeat with the park moved in 1 m steps |
| C52 | On a 96 by 90 m block with a fixed use at its back, the step gives 10 lots with a rear lane and 12 nearer the size wanted without one. It does not try the plan without the lane, or lots facing the side streets | Open 2027-01-01 |
| C53 | **A street corner is not drawn about its own middle**, so a block the same both ways is cut two ways and 1 mm can move a side line 0.3 m. A corner lot's target also counts its front yard setback as its side yard's | In part 2027-01-02: corners are even in the second beginning of the allocation step (SPEC 26.20), which wins on six of the 27 test sites. An ordinary layout, and a plan that keeps the first beginning, still has the uneven corner. `test/generators/even-corners.test.ts`, `test/allocation/corner-target.test.ts` |
| C54 | **The score reads the area of a lot and not its shape**, nor what a lane is used for. A wedge and a plain lot of one size count the same | Shape closed 2027-01-02: it counts as much as size in the allocation step (SPEC 26.20). The use of a lane is shown and waits for its weight. `test/allocation/lane-faults.test.ts` |
| C55 | Kinds of home are shared out before the shape of the lots is known, and the search for a division stops early, so like halves get unlike homes and 1 m more depth can leave a lot across a whole block | Open 2027-01-01, recorded by tests in `test/allocation/lane-faults.test.ts` |
| C56 | A row exactly as deep as the least a lane lot needs is read 1 mm short, and the lane is not offered | Open 2027-01-01, same file |
| C57 | A lot drawn at exactly the least width the rules allow can read under it by less than a millionth of a metre. It is then widened by 1 m and the lot beside it is not: a row came out 7, 7, 7, 6, 7, 6 m | In part 2027-01-02: the rounding is allowed for in the second beginning of the allocation step. An ordinary layout is unchanged. The maintainer asks whether a narrow lot could take width from the lots beside it, or the whole row share it, which is the fuller answer: proposed with C55 |
| C58 | When a row is cut again, another kind of home is tried only where a lot there fails. A legal semi of 1,900 m² stays a semi, though the score would prefer a single. A park the planner has not locked is not moved along its street to make better lots either | In part 2027-01-02: where a semi or a townhouse lot is far over the size it wants, a single is tried. Choosing homes along a whole row, and moving an unlocked park, are open. Proposed with C55 |
| C59 | A role Plot wrote for a lot line while a lot had another shape stays on after the lot is cut again. On one test block a 50 by 20 m lot is left with no rear lot line, so it passes with a 1.2 m yard at its back. That plan is not legal | Closed 2027-01-02. A role that is not the person's own no longer takes a lot's last rear lot line. Of the 27 test sites that one plan changed (28 lots to 27) and is now legal; the other 26 are the same to the millimetre |
| C60 | The width check reads no width on an L-shaped lot, because its straight centre line runs outside the lot. It stops a 2,100 m² lot from being divided into about 1,470 and 630 m² | Open 2027-01-01 |
| C61 | The lane of a block is chosen before any lot is drawn, and sharing out the land does not correct it. On a block of 96 by 90 m with streets all round it ends at 50 m from the street, where finishing every whole metre from 24 to 52 finds 40 m much better. One metre further gives a failed lot | Open 2027-01-01. Proposed: finish a few lanes, no lane among them, and compare the finished plans |
| C62 | The allocation step works out the same lanes again for every trial. Kept in the block store that Plot already has, one block took 87 s in place of 328 s, with the same plan | Closed 2027-01-02. The trials of one allocation share a store. All 27 test sites come out the same with it |
| C63 | Shape counted equally and even corners, tried together: 16 test sites better, 3 the same, 8 worse. On six of those the better plan was never among the trials | Closed 2027-01-02 in that way: the first layout is kept as one beginning, and overlong land counts as shape. 26 test sites better, one sound plan unchanged, none worse. Pointed pairs remain at a corner on three sites, and the step takes about 1.7 times as long. `test/allocation/shape-counts.test.ts` |
| C64 | Land left over could join a lot and take it past a greatest depth the person had fixed: 10 of 32 plain invented blocks, one to three lots each | Closed 2027-01-02, `test/allocation/fixed-depth.test.ts`. Nothing changes where no depth is fixed |
| C50 | A new project starts with Toronto's parkland rule selected, wherever the site is, so a parkland figure can rest on a rule nobody chose | Decided 2026-12-31: a rule is always in force and the person chooses which (SPEC 27.B1a). To build. The figure in SPEC 26.19 names its source |
| C24 | A changed rule or preference laid out a chosen design again, where it should keep the design and list what it no longer meets | Fixed 2026-12-30 (SPEC 26.9). Every lot stays, is measured under the rules in force, and what it misses is listed with three choices |
| C25 | A redesign was offered only if it reduced the leftover piece it was asked about. The whole block and what is asked of it should decide | Fixed 2026-12-30 (SPEC 26.16). The land with no use over the whole block must fall |
| C26 | A rear lane that met another at a slant shaved a sliver off the block behind it | Fixed 2026-12-29 (SPEC 26.14) |
| C27 | Two parts of a block with the same area and middle could be taken for one | Fixed 2026-12-29. The whole outline is compared |

## Planning quality

| # | Deficiency | State |
|---|---|---|
| P1 | Land left beside fixed blocks | Built (SPEC 25.4): lots cut to the block's edge where sound ones fit, and a stated conflict where not. The whole street block can now be designed again, with other rows, streets or forms of housing (SPEC 26.5). Open: beside a fixed block that no row's depth suits, rows alone fill only part of the land, and the first layout does not try this. Answered on request by SPEC 26.19 (C48) |
| P2 | Streets did not know what was wanted round a park or school | Begun (SPEC 25.1). Housing type and lot depth are not yet inputs |
| P3 | Pedestrian links were judged by distance in places, not by a connected route | Built (SPEC 25.5). Open: Plot reports a place with no route but does not propose the link |
| P4 | Two turning circles close together; irregular lots between curves; poor lots beside a pond | Open (cases 2, 3, 6, 8 in open-issues.md) |
| P5 | Lots cut at a slant across the corner of a square block | Fixed where it costs little (SPEC 25.7). A mild pair is kept where squaring it would cost more lots |
| P6 | An edited or redesigned block does not rebalance the housing mix | Answered 2026-12-30 where each block is laid out on its own (SPEC 26.17), a choice of the project. Each block then keeps its share of the mix, so an edit to one leaves the others alone, also when the project is opened again, and how far the site has drifted is shown. **Share the homes out again** lays the whole site out, shows the plan and what would change, and replaces nothing until it is used. With the choice off, as now |
| P7 | Buildings inside large or irregular development blocks | Better 2026-12-29 (SPEC 26.7). Townhouse blocks are laid out part by part, so arms beside a park are used. Still open: a townhouse block about 50 m deep between two rows of lots fits only two short rows at its ends; apartments have one arrangement, up to 2 ha; a mixed-use block has one straight row of buildings (E4) |
| P8 | No suggestions yet from zoning, building feasibility or water balance | Open |
| P9 | A strip left between a single row of lots and a fixed park or block about two lots back from the street: the commonest large gap on the test sites | Cause established: the depth of a block is a by-product of the streets, and no candidate considers how the whole block is made up. Answered one block at a time (SPEC 26.4, 26.5). For the whole site on request 2026-12-30 (SPEC 26.18): the streets are set out for other depths of block, cut into lots, and the best few shown. The first layout still leaves it; SPEC 26.19 gives it a use on request |
| P10 | Rows laid across a block with no lanes put more driveways on the streets, main streets included | Answered on request 2026-12-29 (SPEC 26.8). Lanes and driveways on main streets can be required, preferred or not decided, and an arrangement against a requirement is listed apart. Other street layouts are read against it as well (SPEC 26.18). The first layout does not read it yet |
| P11 | A fixed park, school or development block kept its first rectangle whatever the streets round it did | Answered 2026-12-29 (SPEC 26.11). Four ways to settle a block. An adaptable one is designed with its street block on request. The first layout and the comparison of street layouts do not do it: it is asked for afterwards, block by block |
| P12 | A street that is there now could not be moved to settle the blocks beside it | Trial 2026-12-29 (SPEC 26.10). On the test site, moving a street did what a new street did with no added street land. One straight street shared by two blocks only; lanes are not moved |
| P13 | A park has a type, paths, planting and graded ground, but no facilities: play areas, courts and sports fields have no size, run-off, setback or level pad | Open. Planned (planting-mix-waste-parks-plan.md, step 4). The planting and the grading already keep an open middle for them |
| P15 | A public rear lane, a private condominium lane, a garage reached from a lane, and a walking link to the wider network were counted under one heading in places | Fixed 2026-12-30 (SPEC 26.16): four separate figures. Whether a private lane answers a request for garages on lanes is the planner's to say. It counts for now, with its number shown |
| P14 | Lots of the redesigned block that meet at a corner can be long wedges | Open. They pass, or are flagged where no house plan fits |

## Usability

| # | Deficiency | State |
|---|---|---|
| U1 | The first layout of a 60 ha site takes one to two minutes, and wishes round blocks can take two or three times that | Open. Repeated candidates are now read once |
| U2 | Grading findings are listed one by one, not by cause | Open |
| U3 | Walkway labels overlap, and bearings crowd on narrow lots | Open |
| U4 | A project with grading results saves to a large file | Better 2026-12-29 (SPEC 24.9): 1.50 to 0.82 MB on the graded test site, exact to the last digit. Not measured on a very large site |
| U5 | Checks and options are spread over long cards | Open. Wording and clutter pass |
| U6 | A block fitted to rounded street corners has many short sides, so its outline is fiddly to drag | Open. Corners should be handled as arcs |
| U8 | On a very large site, working out one block's options takes about a minute and accepting one takes 20 to 30 seconds on a busy machine | Open. Accept should reuse the finished blocks that did not change Laying out housing blocks part by part (SPEC 26.7) made the slowest test case about 45% slower |

## Roadmap

Work runs in two tracks. They share the same plan, the same undo and the same checks.

### Application track

| Step | What a planner gets | Closes | Needs | Done when |
|---|---|---|---|---|
| **A1. One set of documents** | The same names, numbers, areas and homes everywhere | C5, C8, C9 | | Built. A test compares sheets, tables and files with the plan |
| **A2. Projects and versions** | Versions with notes, and what became of each lot, block and street between two versions; then a project list | U4 | A1 | Built (SPEC 24.8, 24.9): notes, comparison lot by lot, a version that opens as it was kept, a list of projects, smaller files. Next: carrying one block from one version to another. Done when a plan can be handed to a colleague and picked up without explanation |
| **A3. A clearer interface** | Findings by cause, shorter cards, labels that do not overlap | U2, U3, U5 | | A new user takes a site to a drawing without help |
| **A4. Interoperability** | DXF, GeoJSON, GeoPackage and CSV opened in other programs and checked there | | A1 | Files open cleanly with the right layers, units and place |
| **A5. Speed** | A quick first plan, clearly marked, then the full one | U1 | | Full layouts have a stated time |

### Layout track

| Step | What a planner gets | Closes | Needs | Done when |
|---|---|---|---|---|
| **E1. Why land is left** | Each gap measured, with its neighbours and the likely cause | | | Built (SPEC 26.3). Next: gaps grouped by cause in the list |
| **E2. Redesign one block** | A few different layouts of the whole street block, compared on the plan and used in one step, exactly as shown | P1, P9 | E1 | Third version built (SPEC 26.5 to 26.11): the programme beside each arrangement, blocks that adapt, a trial that moves a street. Next: move lanes and bent streets, and compare a layout the person draws |
| **E3. Block make-up in the street layout** | Streets set out for blocks that can be filled, so fewer gaps to repair | P2, P9, C15 | E2 | Built 2026-12-30, for review (SPEC 26.17, 26.18). Homes can be shared out among the blocks before lots are cut, so blocks do not disturb each other: a choice of the project, off until C46 is decided. Streets are set out six ways, read by the lots they give, and up to three laid out in full to choose from. Next: a depth for each part of the site and not one for all of it, lanes switched as part of the comparison, and blocks that adapt inside it |
| **E3a. No land without a use** | A plan with every lot on a street, no land left over and no rule broken, or the reason there is none | P1, P9, C48 | E3 | Stage 1 built 2026-12-31, for review (SPEC 26.19): works on request, not switched on. Next, by agreement: least, wanted and greatest sizes for each kind of home, and a rear line shared across a block |
| **E4. Large blocks** | Streets and rows inside a large mixed-use or housing block | P7 | A1 | First part built (SPEC 26.7): townhouses part by part. Land set aside, capacity and drawn buildings are three separate figures |

A layout the person prefers to Plot's is kept as a case in [open-issues.md](open-issues.md): what was there, what they drew, why, and whether it holds elsewhere. A rule for every plan needs more than one case.

### Order

| Milestone | Application track | Layout track |
|---|---|---|
| **M1. Safe to hand over** (built 2026-12-29) | Project list, smaller files, ties broken the same way in both engines on eight of nine test sites | E4, first part: townhouse blocks of any shape. The programme beside each arrangement. Blocks that adapt. A trial that moves a street |
| **G0-A. Sound land and repeatable plans** (built 2026-12-29) | Land that does not add up is named. Drawing round a block is refused | One plan in every engine tested. Experiments that fail when a run is missing |
| **G0-A, corrections** (built 2026-12-29) | One account of the land. Every schedule agrees with the check | One rule for new faults, by kind and place. The widest place decides what is rounding. C29 to C33, C37 |
| **G0-A, second corrections** (built 2026-12-30) | An unsound site or project file is refused or named, with the reason | C38, C39, first part of C40 |
| **G0-B. Stable plans and one judge** (built 2026-12-30, for review) | A chosen design is kept and judged again when a rule changes | C23 on eleven sites and ten forms of each, with C42 left open; C24; C25; C28; C34; C40; C41; P15; a table of times |
| **M2. Clear to use** | A3 and the first part of A4. C16 | **E3**: the programme, lanes and the make-up of blocks enter the choice of streets, with small moves of streets inside that choice |
| **M3. Release candidate** | A5, limits stated in the app, a fault report that sends no project data | E2, rest: move lanes and bent streets by request, compare a layout the person draws |

**An engineering review came first (2026-12-29)** ([brief](../review/engineering-review-brief.md)). It led to G0, in two parts with a review after each. The review after G0-A asked for corrections before G0-B.

**The review after the corrections cleared G0-B (2026-12-30)**, once C38 to C40 were attended to. How G0-B is to be done:

- **Repeatable and robust are two things.** The same input gives the same plan today. The same site written down another way does not. The cause is looked for where the first decision differs, in the order the plan is made. A threshold or a corner rule is not adjusted to make cases agree.
- **Same problem, same plan.** Moving, turning, starting from another corner, or adding a corner along a straight side changes nothing about a complete planning problem. A real difference of place, direction, surroundings or requirement may change the plan, and stays.
- **The whole plan is compared:** land, streets, housing, access, lot quality and what was asked for. Lot count alone decides nothing.
- **A layout the planner chose is in the project**, and can be rebuilt without any stored calculation (C40). Older records that cannot be are named.
- **One evaluator** for first layouts, alternatives, redesigns, chosen layouts, hand edits, statistics and exports. It holds apart a rule not met, a building that does not fit, a preference, land poorly used, and land not decided. A lot deeper than preferred is not faulty for that: its actual shortcomings are measured. Land does not become used by being put in a lot, a reserve or a block with nothing planned on it.
- **E3 followed the review of G0-B (2026-12-30).** The review asked first how far the lots move when the streets do not. The answer changed the order of the work: homes had to be shared out among the blocks before street layouts could be compared by their lots.

**Moving streets comes forward.** The trial in M1 settled two blocks with no added street, where adding one cost land. E3 chooses streets, so small moves belong inside it and not after it.

## Every line of work

Nothing agreed earlier has been dropped. **Blocker** means the experimental release waits for it. **Quality** means the release can go out with the limit stated. **Later** means a new capability after the release or beside it by agreement.

| Line of work | State | Next | Class |
|---|---|---|---|
| Documents that agree | Built (A1) | Kept by a test | Blocker, met |
| Projects and versions | Built (A2) | Carry one block between versions | Blocker, met |
| Interface and workflow | Usable, dense | A3 | Quality |
| CAD and GIS exchange | Written, not opened in other programs here | A4 | Blocker in part |
| Speed | One to two minutes for a large first layout | A5 | Quality |
| Same result in every browser | Same on 24 layouts in the engines of Chrome and Safari, and on 8 in Firefox's (C11) | Checks in Safari and Firefox themselves | Quality |
| Design that follows the programme | Beside each arrangement of a block (SPEC 26.8) | E3 | Quality |
| Make-up of street blocks | On request (E2) | E3 | Quality |
| Layout and capacity of large blocks | Townhouses part by part (P7) | E4, rest | Quality |
| Grading | Preliminary, findings one by one (U2) | Findings by cause | Quality |
| Stormwater | Water quality size, places compared | Flood storage once a standard is given | Later |
| Servicing | Routes and checks, preliminary | Phases served one by one | Later |
| Building feasibility | House plans on lots; apartment and mixed-use buildings | Setbacks in layers | Quality |
| Zoning | Rules of several municipalities loaded | Block zoning, amendment plan | Later |
| Walking routes | Connected routes measured (P3) | Propose the missing link | Quality |
| Alternatives | Five aims, versions compared | Several goals at once | Later |
| Phasing | Phases drawn | Each phase tested on its own | Later |

## Experimental release

It needs the author's agreement.

**It cannot go out until these are true:**

- No critical defect is open, and all tests and browser checks pass on the release build.
- Sheets, tables and files agree with the plan (A1).
- A project saves, reopens and goes back a version without loss, and files from earlier builds open (A2, first part). Built 2026-12-29 and held by tests.
- Exports have been opened in at least two other programs (A4, first part).
- Limits are stated in the app: preliminary, not an engineering design or a planning approval, and which towns' rules are loaded.
- Sample sites are invented or openly licensed.
- There is a way to report a fault that sends no project data unless the person attaches it.

**It can go out with these, if they are stated:** undecided land that Plot leaves and shows, one straight row on a large mixed-use block, full layouts of large sites that take a minute or two, crowded labels on narrow lots, and suggestions that do not yet come from zoning or water balance.

Conservation subdivision, phasing, comparison of alternatives on several goals, and block zoning follow the release or run beside it by agreement.
