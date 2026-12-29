# Roadmap and deficiency register

Updated 2026-12-28. The register says what is wrong or missing today. The roadmap says what comes next. Layout cases with drawings are in [open-issues.md](open-issues.md), and longer notes on each capability in [planned-work.md](planned-work.md).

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
| C5 | Street and block numbers can differ between the plan and other sheets | Open. First in stage A |
| C6 | A fixed block with no street frontage was not reported | Fixed 2026-12-28 (SPEC 25.4) |
| C7 | The browser checks passed in separate runs only | Fixed: run in one unbroken pass 2026-12-28 |

## Planning quality

| # | Deficiency | State |
|---|---|---|
| P1 | Land left beside fixed blocks | Built (SPEC 25.4): lots cut to the block's edge where sound ones fit, and a stated conflict where not. Open: most strips are too shallow for any row, so the lane or street beside them has to move. Plot does not propose that yet |
| P2 | Streets did not know what was wanted round a park or school | Begun (SPEC 25.1). Housing type and lot depth are not yet inputs |
| P3 | Pedestrian links were judged by distance in places, not by a connected route | Built (SPEC 25.5). Open: Plot reports a place with no route but does not propose the link |
| P4 | Two turning circles close together; irregular lots between curves; poor lots beside a pond | Open (cases 2, 3, 6, 8 in open-issues.md) |
| P5 | Lots cut at a slant across the corner of a square block | Fixed where it costs little (SPEC 25.7). A mild pair is kept where squaring it would cost more lots |
| P6 | An edited row does not rebalance the housing mix | Open |
| P7 | A mixed-use block has one straight row of buildings, whatever its size | Open. Large blocks need streets or rows inside them |
| P8 | No suggestions yet from zoning, building feasibility or water balance | Open |

## Usability

| # | Deficiency | State |
|---|---|---|
| U1 | The first layout of a 60 ha site takes one to two minutes, and wishes round blocks can take two or three times that | Open. Repeated candidates are now read once |
| U2 | Grading findings are listed one by one, not by cause | Open |
| U3 | Walkway labels overlap, and bearings crowd on narrow lots | Open |
| U4 | A project with grading results saves to about 20 MB | Open |
| U5 | Checks and options are spread over long cards | Open. Wording and clutter pass |

## Roadmap

| Stage | What a planner gets | Closes | Done when |
|---|---|---|---|
| **A. One set of documents** | The same names, numbers and areas on the plan, schedules, tables and exports | C5, U3 | A test compares every sheet and file with the plan |
| **B. Finish this round** | Lots cut to the edges of fixed blocks; walking and vehicle routes to each place; housing type and lot depth as inputs to the streets; a lane or street moved to free a strip | P1, P2, P3 | The first two are built. The last two get one short round, or are left as they are |
| **C. Project management** | A project list, versions with notes, a decision log, and what waits on others | U4 | A plan can be handed to a colleague and picked up without explanation |
| **D. A clearer interface** | Findings by cause, shorter cards, plain wording, keyboard and screen reader use | U2, U5 | A new user takes a site to a drawing without help |
| **E. Interoperability** | DXF, GeoJSON, shapefile and CSV opened in other programs and checked there | | Files from the test sites open cleanly with the right layers and units |
| **F. Speed** | A quick first plan, clearly marked, then the full one | U1 | Editing answers at once; full layouts have a stated time |
| **G. Experimental release** | A public build with its limits stated, sample sites, and a way to report faults | | No critical defect is open and all checks pass in one run |

Layout work is limited to stage B and to faults found along the way. Conservation subdivision, phasing, scenario comparison on several goals at once, and block zoning follow stage G or run beside it by agreement.
