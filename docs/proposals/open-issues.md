# Subdivision layouts that still fall short

A list of what is wrong, how to draw it again, and where to look. All sites are invented (`test/openIssues.ts`). An item leaves the list when a test holds the better result. Nothing here stops other work: Plot shows each of these on the plan, and none of them passes for a finished layout.

Lot counts are not goals. They are given so a change can be compared on the same site with the same housing mix.

## The cases

| # | What is wrong | Draw it again | State |
|---|---|---|---|
| 1 | **Street that turns back on itself.** Two streets ran together at a sharp point beside a fixed street. | `proposeOn('bend')`, 12.7 ha | **Fixed.** The point is opened into a loop and a court (`src/principles/hairpins.ts`): 164 lots and 0.46 ha undecided became 160 and 0.39 ha. Held by `test/principles/hairpins.test.ts`. A small kink stays near the north-east corner of the fixed block. |
| 2 | **Two turning circles close together** in the south-east | `proposeOn('bend')`, courts ending near (299, 119) and (360, 35) | Open. Each court is placed on its own, and nothing compares it with the next. Try one court or one loop serving both pockets. |
| 3 | **Irregular lots between two curved streets** | `proposeOn('bend')`, between the fixed street's bend and the loop | Open. The streets do not run parallel there, so the rows change depth along the block. The step that fits streets to rows (SPEC 6.23) moves whole streets, not one end. |
| 4 | **Land left round a fixed block** | `proposeOn('bend')`, west and north of the apartment block | **Answered where lots fit.** Lots are offered back to the block's edge, or the conflict is stated with its sizes (SPEC 25.4). A strip too shallow for any row stays until a street or lane moves. |
| 5 | **Band along the north edge** | `proposeOn('wide')`, 23.9 ha | **Answered, not automatic.** See below. |
| 6 | **Poor lots beside the pond** | `proposeOn('wide')`, pond at the north-west corner | Open. The pond is a rectangle placed before the rows. Its long side should line up with a row's rear line, or it should take the depth of the block. |
| 7 | **Land turned into landscape without being asked** | Any plan with a fixed block near a corner | **Fixed for corner points.** Pieces under 30 m2 beside a fixed block are now undecided, with landscape offered. Two uses are still given by Plot: strips behind lots join open land they touch, and the cluster style makes its own greens. |
| 8 | **A lone semi-detached lot and a lone townhouse, side by side** | `proposeOn('bend')`, near (355, 79) and (378, 80) | Open. Came with the repair in case 1: none failed before it, two do now. Plot holds both in red under "Lots to fix". Each is tried alone as a detached lot; the two together are not. |
| 9 | **A strip between a row of lots and a fixed park.** The block is about two and a half lots deep from its main street to the park, so one row leaves a strip with no street. A planner would run a street along the park and back two rows against each other | `test/app/local-redesign.test.ts`, a 5 ha site | **Answered on request** (SPEC 26.4). The street round the park brings undecided land from 0.42 ha to 0.02 ha and lots from 28 to 31. The first layout still leaves the strip |
| 10 | **A long shallow strip between a street and a fixed block**, about 20 m deep | Any plan with a fixed block set that far back | Open, and a repair should not run. A new street fills it with lots too shallow for a house, so that change is refused. The street has to move, or the block has to take the land, and both are the planner's to decide |

## Case 5: does a confirmed way in hold the whole street?

No. The way in stayed at the site edge and only the street inside moved, meeting it on a bend of 40 m radius (`northStreetMoved`).

| Street inside | Lots | Undecided land |
|---|---|---|
| Where Plot drew it, straight in from the way in | 332 | 0.63 ha |
| Moved north 12 m | 340 | 0.22 ha |
| Moved north 14 m | 341 | 0.22 ha |

The planner can do this today by moving the street's points. Plot does not, because it draws the first length straight from the way in to the first junction. The step that fits streets to rows could offer the move wherever only the way in is fixed. That is the next change to try, and it should help any site with a confirmed way in near an edge.

## Two different things to keep apart

- **Cleaning.** Joining slivers thinner than a drawing tolerance to the lot they belong to. It has no planning meaning and is done without asking.
- **Proposing a use.** Calling land landscape, a park or a walkway. It is a planning decision, whatever the size, and waits for the planner.
