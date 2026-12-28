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
| C4 | Street and block numbers can differ between the plan and other sheets | Open. First in stage A |
| C5 | The browser checks pass in separate runs, but have not been run in one unbroken pass | Open. Needed before a release |

## Planning quality

| # | Deficiency | State |
|---|---|---|
| P1 | Land left beside fixed blocks: rows start from the streets, not from the block's edge | Open. Next piece of layout work: rows set out from the block, other row directions and lot depths, and a stated conflict where nothing fits |
| P2 | Streets did not know what was wanted round a park or school | Begun (SPEC 25.1). Housing type and lot depth are not yet inputs |
| P3 | Pedestrian links are judged by distance in places, not by a connected route | Open. One network for walking and one for vehicles, with links that wait on an approval kept apart |
| P4 | Two turning circles close together; irregular lots between curves; poor lots beside a pond | Open (cases 2, 3, 6, 8 in open-issues.md) |
| P5 | An edited row does not rebalance the housing mix | Open |
| P6 | No suggestions yet from zoning, building feasibility or water balance | Open |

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
| **A. One set of documents** | The same names, numbers and areas on the plan, schedules, tables and exports | C4, U3 | A test compares every sheet and file with the plan |
| **B. Finish this round** | Lots cut from the edges of fixed blocks; one walking and one vehicle network | P1, P2, P3 | Each works on the invented sites, or says why it cannot |
| **C. Project management** | A project list, versions with notes, a decision log, and what waits on others | U4 | A plan can be handed to a colleague and picked up without explanation |
| **D. A clearer interface** | Findings by cause, shorter cards, plain wording, keyboard and screen reader use | U2, U5 | A new user takes a site to a drawing without help |
| **E. Interoperability** | DXF, GeoJSON, shapefile and CSV opened in other programs and checked there | | Files from the test sites open cleanly with the right layers and units |
| **F. Speed** | A quick first plan, clearly marked, then the full one | U1 | Editing answers at once; full layouts have a stated time |
| **G. Experimental release** | A public build with its limits stated, sample sites, and a way to report faults | C5 | No critical defect is open and all checks pass in one run |

Layout work is limited to stage B and to faults found along the way. Conservation subdivision, phasing, scenario comparison on several goals at once, and block zoning follow stage G or run beside it by agreement.
