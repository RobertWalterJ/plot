# Roadmap and deficiency register

Updated 2026-12-29. The register says what is wrong or missing today. The roadmap says what comes next. Layout cases with drawings are in [open-issues.md](open-issues.md), and longer notes on each capability in [planned-work.md](planned-work.md).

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
| C11 | The same project can lay out slightly differently in another browser, or in Node | Open, cause established 2026-12-29. Sines, tangents and the like differ in their last digit between JavaScript engines, and two candidates that score almost the same are then decided by that digit. Changing only that digit gave identical layouts on six invented sites of 127 to 195 lots, and a slightly different one on a large site. A kept version holds its finished plan, so it does not move. Next: scores that are nearly equal count as a tie, with a fixed way to break it. Trigonometry of Plot's own only if that is not enough |
| C10 | A lot at the end of a street can show a frontage many times its street line, because a by-law measures it at the setback | Shown beside the frontage on the card and in the lot table. Such a lot is already flagged when no house plan fits |
| C15 | A whole strip of land could come out as one lot and pass: 166 m long on a 36 by 180 m block between two streets, 320 m long on a shallow strip beside a street. Nothing showed as left over | Hidden waste fixed: such land is now undecided. Land past the depth of a lot is counted in a redesign (SPEC 26.5). Still open: Plot does not cut the rows it could at each end of such a block, and a lot of about 90 to 120 m still passes in a first layout without a flag. `test/generators/long-lots.test.ts` |
| C16 | Old tracing hooks for the lot search are still in the lot generator. They do nothing in the app | Open. Take out on their own, with no other change to the generator |

## Planning quality

| # | Deficiency | State |
|---|---|---|
| P1 | Land left beside fixed blocks | Built (SPEC 25.4): lots cut to the block's edge where sound ones fit, and a stated conflict where not. The whole street block can now be designed again, with other rows, streets or forms of housing (SPEC 26.5). Open: beside a fixed block that no row's depth suits, rows alone fill only part of the land, and the first layout does not try this |
| P2 | Streets did not know what was wanted round a park or school | Begun (SPEC 25.1). Housing type and lot depth are not yet inputs |
| P3 | Pedestrian links were judged by distance in places, not by a connected route | Built (SPEC 25.5). Open: Plot reports a place with no route but does not propose the link |
| P4 | Two turning circles close together; irregular lots between curves; poor lots beside a pond | Open (cases 2, 3, 6, 8 in open-issues.md) |
| P5 | Lots cut at a slant across the corner of a square block | Fixed where it costs little (SPEC 25.7). A mild pair is kept where squaring it would cost more lots |
| P6 | An edited or redesigned block does not rebalance the housing mix | Shown: a redesign states the mix before and after. The rest is balanced only when asked for (Housing mix, "Balance the rest again") |
| P7 | A mixed-use block has one straight row of buildings, whatever its size, and a large or irregular housing block fits fewer homes than its land usually takes | Open, and the main limit on designing whole blocks. A development block shows the homes its layout fits beside the homes its land usually takes. A block with narrow arms leaves them empty. Large blocks need streets and rows inside them (E4) |
| P8 | No suggestions yet from zoning, building feasibility or water balance | Open |
| P9 | A strip left between a single row of lots and a fixed park or block about two lots back from the street: the commonest large gap on the test sites | Cause established: the depth of a block is a by-product of the streets, and no candidate considers how the whole block is made up. Answered one block at a time (SPEC 26.4, 26.5). The first layout still leaves it (E3) |
| P10 | Rows laid across a block with no lanes put more driveways on the streets, main streets included | Shown in the redesign table. Plot does not yet choose a lane for a new row because the street in front is a main one |
| P11 | Lots of the redesigned block that meet at a corner can be long wedges | Open. They pass, or are flagged where no house plan fits |

## Usability

| # | Deficiency | State |
|---|---|---|
| U1 | The first layout of a 60 ha site takes one to two minutes, and wishes round blocks can take two or three times that | Open. Repeated candidates are now read once |
| U2 | Grading findings are listed one by one, not by cause | Open |
| U3 | Walkway labels overlap, and bearings crowd on narrow lots | Open |
| U4 | A project with grading results saves to about 20 MB | Open |
| U5 | Checks and options are spread over long cards | Open. Wording and clutter pass |

## Roadmap

Work runs in two tracks. They share the same plan, the same undo and the same checks.

### Application track

| Step | What a planner gets | Closes | Needs | Done when |
|---|---|---|---|---|
| **A1. One set of documents** | The same names, numbers, areas and homes everywhere | C5, C8, C9 | | Built. A test compares sheets, tables and files with the plan |
| **A2. Projects and versions** | Versions with notes, and what became of each lot, block and street between two versions; then a project list | U4 | A1 | First part built (SPEC 24.8): notes, comparison lot by lot, and a version that opens as it was kept. Next: a list of projects, smaller files, and carrying one block from one version to another. Done when a plan can be handed to a colleague and picked up without explanation |
| **A3. A clearer interface** | Findings by cause, shorter cards, labels that do not overlap | U2, U3, U5 | | A new user takes a site to a drawing without help |
| **A4. Interoperability** | DXF, GeoJSON, GeoPackage and CSV opened in other programs and checked there | | A1 | Files open cleanly with the right layers, units and place |
| **A5. Speed** | A quick first plan, clearly marked, then the full one | U1 | | Full layouts have a stated time |

### Layout track

| Step | What a planner gets | Closes | Needs | Done when |
|---|---|---|---|---|
| **E1. Why land is left** | Each gap measured, with its neighbours and the likely cause | | | Built (SPEC 26.3). Next: gaps grouped by cause in the list |
| **E2. Redesign one block** | A few different layouts of the whole street block, compared on the plan and used in one step, exactly as shown | P1, P9 | E1 | Second version built (SPEC 26.5, 26.6). Next: move or bend a street that is there now, and compare a layout the person draws |
| **E3. Block make-up in the street layout** | Streets set out for blocks that can be filled, so fewer gaps to repair | P2, P9, C15 | E2 | A cheap reading of each block (how many rows its depth takes, and what is left over) enters the choice between street layouts. One short round, kept only if gaps shrink on the test sites and nothing else gets worse |
| **E4. Large blocks** | Streets and rows inside a large mixed-use or housing block | P7 | A1 | Land set aside, capacity and drawn buildings are three separate figures |

A layout the person prefers to Plot's is kept as a case in [open-issues.md](open-issues.md): what was there, what they drew, why, and whether it holds elsewhere. A rule for every plan needs more than one case.

### Order

| Milestone | Application track | Layout track |
|---|---|---|
| **Built this round** | A2, first part: notes, comparison of versions, versions that open as kept | E2, second version: whole-block redesign |
| **M1. Safe to hand over** | A2, rest: a project list, smaller files. C11: ties broken the same way in every browser. C16 | E4, first part: rows and lanes inside irregular housing blocks |
| **M2. Clear to use** | A3 and the first part of A4 | E3: the reading of blocks enters the choice of streets |
| **M3. Release candidate** | A5, limits stated in the app, a fault report that sends no project data | E2, next: move a present street, compare a layout the person draws |

M1 comes before E3 because a development block that leaves its arms empty would otherwise look like a finished answer.

## Every line of work

Nothing agreed earlier has been dropped. **Blocker** means the experimental release waits for it. **Quality** means the release can go out with the limit stated. **Later** means a new capability after the release or beside it by agreement.

| Line of work | State | Next | Class |
|---|---|---|---|
| Documents that agree | Built (A1) | Kept by a test | Blocker, met |
| Projects and versions | First part built (A2) | Project list, smaller files | Blocker in part |
| Interface and workflow | Usable, dense | A3 | Quality |
| CAD and GIS exchange | Written, not opened in other programs here | A4 | Blocker in part |
| Speed | One to two minutes for a large first layout | A5 | Quality |
| Same result in every browser | Cause known (C11) | Fixed way to break ties | Blocker in part (M1) |
| Design that follows the programme | Round parks and schools only (P2) | E3 | Quality |
| Make-up of street blocks | On request (E2) | E3 | Quality |
| Layout and capacity of large blocks | One simple layout per block (P7) | E4 | Quality |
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
