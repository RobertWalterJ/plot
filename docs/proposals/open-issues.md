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
| 9 | **A strip between a row of lots and a fixed park.** The block is about two and a half lots deep from its main street to the park, so one row leaves a strip with no street. A planner would run a street along the park and back two rows against each other | `test/app/local-redesign.test.ts`, a 5 ha site | **Answered on request** (SPEC 26.4). The street round the park brings undecided land from 0.42 ha to 0.02 ha and lots from 28 to 31. A street is one answer among several: the whole block can also be made up of other rows or another form of housing (SPEC 26.5). The first layout still leaves the strip |
| 10 | **A long shallow strip between a street and a fixed block**, about 20 m deep | Any plan with a fixed block set that far back | Open, and a repair should not run. A new street fills it with lots too shallow for a house, so that change is refused. The street has to move, or the block has to take the land, and both are the planner's to decide |
| 11 | **A development block with empty arms.** Condominium townhouses on a block that wraps round a park fit 39 homes and left 5,354 m2 with nothing planned on it | "Park behind", below | **Answered for townhouses** (SPEC 26.7). Laid out part by part, the same block holds 53 homes and leaves 1,010 m2. Stacked townhouses: 88 homes and 548 m2. Apartments still have one arrangement |
| 12 | **A narrow block 180 m long between two streets**, 36 m wide | `test/generators/long-lots.test.ts` | No land is left since 2026-12-31: long lots stay lots (SPEC 26.4). They run far past the wanted depth and are marked for review. A street along it would take about half its width |
| 13 | **A narrow development block behind lots.** With lots on three sides, what is left is about 50 m deep and 140 m long. Two rows along it do not fit with the yards they need, so 12 homes stand at its ends and 1,151 m2 has nothing planned on it | `test/app/block-fit.test.ts`, 200 by 128 m | Open. Lots on the longest side only gives a better block (17 lots, 54 homes, 1,013 m2) but a much larger one. Other forms, or a shallower row, are to be tried |
| 14 | **A strip between a fixed park and the street.** A park typed as a rectangle stopped 1 m short of the street line, and its square corners held off the rounding of the street corner | `test/app/block-fit.test.ts`; the park of case 9 | **Answered** (SPEC 26.11). An exact outline is still kept to the last digit. A park whose shape may adapt, or that fills its street block, is offered the strip and the rounded corner, 4,726 to 4,784 m2 |

## Why land is left: controlled blocks (2026-12-29)

Each block is invented and small enough to judge by eye. The baseline is commit `bdb90b3`. "Too deep" is land in lots past 45 m, which reads as used but is not. `test/principles/block-composition.test.ts` holds the results.

| Block | Baseline | Whole-block design | Where the baseline fails |
|---|---|---|---|
| 180 by 102 m, streets on two long sides | 32 lots, 1,988 m2 too deep | Four rows on two streets across it: 35 lots, all sound, nothing over. The same block drawn by hand gave 37 with another mix | The answer was never among the candidates |
| 80 by 91 m, one street | 4 lots, 3 poor, 1,810 m2 too deep | Two rows on a court: 7 sound lots, 224 m2 too deep | Never among the candidates |
| 144 by 123 m with a park behind | 18 lots, 1,201 m2 too deep | Street beside the park: 21 lots, 180 m2 too deep. Or 16 lots and 15 condominium homes, nothing over | Fixed by an earlier step: streets are placed before the park's effect on depth is known |
| L-shaped, streets on two sides | 22 lots, 3,053 m2 undecided, 1,867 m2 too deep | 15 lots and 28 condominium homes, nothing undecided. No arrangement of lots alone was found | No row reaches the inside corner; only another form of housing does |
| 36 by 180 m between two streets | Part filled | Part filled | Not found yet. Rows on the two short streets leave the middle |
| 160 m strip, about 20 m deep | Undecided | Every option refused, with reasons | Too shallow for a house. The street has to move |
| 68 and 78 m deep, two streets | Complete | Not needed | None: ordinary blocks were already whole |

What this showed:

- **Widths are not the cause.** Spare frontage is already shared along a row.
- **Depth alone is not the answer.** Cutting the same rows shorter left more land undecided than it saved.
- **The make-up of the block is.** The existing lot generator fills a block well once its streets, rows and forms suit it.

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
