# What Plot does today, and how its parts connect

December 2026. Read from the code and from a run through the app on invented sites and one large site. "In the app" means a person can reach it from the screen, not only that the code exists.

## Summary

- Nearly every engine is built and reachable. The gaps are mostly **between** engines, not inside them.
- Decisions made on streets and blocks are kept well. Decisions made late (grading, stormwater, traffic, phases) mostly cannot send a problem back to the plan.
- Alternatives can be saved and compared, but the comparison leaves out grading, stormwater, natural land and phases.

## Function by function

| Area | In the app | Incomplete | What should pass on, and does not |
|---|---|---|---|
| Site and context | Boundary, survey, GIS, topographic files, surroundings, hazards, kept land, access points | Vector PDF and imagery tracing (SPEC Phases 8 and 18) | Nothing found missing: fixed streets, constraints, hazards and access points reach the layout |
| Rules and zoning | Municipal rulesets, own rulesets, zones by block, relief schedule | Setbacks in layers; some apartment and mixed-use zones; amendment plan | Two checks on homes allowed and parkland policy exist in code and nothing calls them |
| Streets and lanes | Three street patterns, fixed streets, one area redrawn, rear lanes, own widths, closures | Streets that suit an arterial or a plaza; infill | **Traffic volumes found after layout do not change a street's class.** The plain grid tool ignores kept land and fixed blocks |
| Blocks and lots | Block list, fixed and preferred blocks, lots, hand edits, accepted lots | Block mix chosen before lots are cut (trial below) | **Lots do not read the ground.** Slope reaches the streets only |
| Buildings and parking | Houses, townhouses, apartments, shops, mixed use, garages, waste, fire route, truck turning | Offices, building type choice | Checks on townhouse rows and on the main street exist in code and nothing calls them |
| Movement | Walking distances, routes, closures, traffic estimate, green route | Cycling facilities, traffic calming | Walking distance now joins the comparison (park only). Transit stops: one station |
| Natural land and grading | Kept land by standing, slope, street profiles, lot grading, cut and fill | Changing the plan to reduce fill | **A steep street or a failed lot grade cannot ask for a new street line.** It is a message only |
| Stormwater | Catchments, storage needed, pond estimate, low impact measures | Release rates and time of concentration cannot be entered | **Storage worked out in Analyse does not size the pond block** |
| Phasing | Phase areas, on the block plan | Each phase tested on its own; accepted phases locked | Phases are not in yield, CSV, GIS or the comparison |
| Scenarios | Save, load, compare, goals, which plan another beats | Generated sets of alternatives | Earthwork, pond, natural land and phases are not compared. Goals are not saved |
| Export | Sheets, DXF, PDF, SVG, GIS, CSV, project file | Reference plan sheets, XLSX | Assumptions reach the sheets; phases do not reach the data files |
| Hand editing | Lots: split, combine, delete, give land, move lines and corners, add and remove corners, snapping, preview, undo. Streets and blocks: move, reshape | Several lots at once; lot widths shared out along a row; depth moved for a whole row | Edits stay if their land stays, and a note says which were lost |

## Do decisions survive the next step?

| Decision | Survives a new proposal? |
|---|---|
| Fixed street, fixed block, own width, closure, access point, kept land | Yes, to the point |
| Class, corner radius or cul-de-sac set on a street Plot drew | **Now yes.** It was lost before; the street is now held like one whose width was set |
| Fixed block with a use this version does not know | **Now yes,** as "Decide later". It was dropped on opening the project before |
| Preferred streets, blocks and locations | Where they fit, with a note where they do not |
| Lots edited by hand | Where their land is unchanged, with a note otherwise |
| Accepted lot, or a lot line's role | Only while the lot is the same. Lost without a note |
| First floor level set for a lot | Kept by lot number, so it may move to another lot. To correct |
| What a phase holds | No. It is worked out again from the area drawn |

## Can a later problem go back to be solved?

| Found in | Leads back to | State |
|---|---|---|
| Lot checks | The lot, or the land beside it | Works |
| Block depth, traffic on a street | The street | **Now works.** "Show" did nothing before |
| Streets that meet badly | The place on the plan | **New.** Listed in Check, streets drawn by hand included |
| Block too small for its homes | The block, with a suggested shape to accept | Works for fixed blocks |
| Steep street, failed grade | Nothing | Next |
| Storage larger than the pond | Nothing | Next |
| Traffic too high for the class | The street, but no suggested class | Next |

## Found and put right in this review

1. A project could not be saved to a file. It lived only in the browser, and a large survey could push the ground out of it. Projects now save and open, with their scenarios and own rulesets.
2. The results strip, the statistics and the "Why" note counted homes and density in three ways. There is now one count, and net and gross are named wherever they show.
3. The street patterns could be reached only from the Curvilinear type. Every neighbourhood type now offers them.
4. Comparing two scenarios laid both out again, minutes on a large site. A scenario saved from a finished plan now compares at once, for as long as the page is open.
5. Unresolved land was listed piece by piece, with the same sentence each time. It is now grouped by cause, the most land first.
6. Internal street codes and note numbers showed in the checks.
7. A street type with no rule in the loaded rulesets left the drawing blank with no reason. Plot now says the plan could not be laid out, and why.

## Trial: a housing mix for each block before lots are cut

Today each block takes its mix from what the blocks before it left, so blocks are cut in order and one edit can change them all. The trial gives each block a share first, from its frontage, how straight its sides are, how near the centre it is and what the planner set, then balances the shares across the site (`src/principles/mixShares.ts`). It is **off by default**.

| Site | Lots | Farthest from the target mix (points) | Undecided (ha) | Blocks cut again after a street moves 1.5 m |
|---|---|---|---|---|
| Suburb, grid | 201 to 197 | 3.4 to 3.5 | none | all 6, both ways |
| Suburb, loops | 195 to 194 | 2.3 to 3.0 | none | all 4, both ways |
| Fixed street, 22 ha | 348 to 358 | 2.2 to 1.3 | 0.00 to 0.01 | 25 to 16 |
| Fixed street and block | 327 to 345 | 3.6 to 3.9 | 0.40 to 0.18 | 25 to 6 |
| Kept land at a corner | 379 to 379 | 3.1 to 3.3 | 0.32 to 0.30 | 28 to 28 |
| Kept land across the middle | 332 to 337 | 4.0 to 2.7 | 0.63 to 0.68 | 46 to 17 |

- **Sound direction.** Plans are as good or better, and an edit disturbs far fewer blocks where the street touches few of them. Moving one block's edge cut 1 block again instead of 3 to 26.
- **Not ready to be the default.** After an edit the mix can drift 5 to 7 points from the target, because shares already given are not balanced again. Full layouts are not reliably faster yet: from 29% less time to 62% more, site by site, with one processor cutting lots.
- **Parallel work is now possible** because no block waits for another. One large block still sets the least time (6 to 19 s on the sites measured).
- **Next step, if taken up:** balance the shares after an edit without touching blocks the edit did not reach, then share blocks among processors.
