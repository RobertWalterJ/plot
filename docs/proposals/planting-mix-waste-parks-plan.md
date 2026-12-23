# Plan: planting in groups, building mix, waste and loading, parks

**Status: approved December 2026. Steps 1 (planting), 2 (building mix) and 3 (waste and loading) are built; step 4 is not.** The research behind it is kept out of this repository (reference only). Values reach Plot through rulesets, each with its municipality, status, page and link.

## Why
Spacing, soil and tree counts are limits to check. `planLandscape` uses them as a pattern: a row at 12 m along every side of the block and a 10 m grid round the edge of each lawn. Scored with the study's grid test (1 is a perfect grid; 0.4 is its suggested limit) on test blocks, all trees included:

| Block | Median score | Highest | Over 0.4 |
|---|---|---|---|
| Shops | 0.47 | 0.79 | 54 of 80 |
| Apartments | 0.50 | 1.00 | 51 of 62 |
| Main street | 0.48 | 0.69 | 53 of 65 |

These include parking rows, which may stay regular. Townhouse blocks were not scored. Parks have no planting at all today, and street trees are not drawn.

## 1. Planting (first)
**Remove:** the row on every side of a block, the lawn grid, the unbroken hedge along neighbours, the single tree symbol, and one soil volume for every size of tree. **Keep rows** at parking islands and edges, street trees, promenades and formal squares.

**Add:**
- `principles/plantGroups.ts`: uneven groups of 3, 5 or 7, one bed joining each, and `gridScore`. A test fails when planting outside the allowed rows scores above 0.4.
- Order: landform, open spaces, evergreen and large shade groups, small trees, beds, seats, then the checks.
- Five symbols on the plan and the sheet: deciduous, evergreen, small flowering tree, shrub, ground cover.
- Low curved berms with 0.25 m contours where there is room: a 1 m berm at 3:1 needs over 6 m. Narrower strips take shrubs or a low wall.
- Seat walls, planters and benches at the edge of beds, facing a door, a path or play.
- A fixed seed for each group from its block and place, so a small edit moves only what is near it.
- Soil by tree size: 24, 15 and 8 m3 (Oakville), or a shared volume where a municipality allows it.
- Parks: planting round the park as it is now; the program follows in step 4.

**Files:** new `plantGroups.ts` and `rulesets/planting/*`; changed `blockLandscape.ts`, `plantedBlocks.ts`, `subdivide.ts`, `drawSub.ts`, `sitePlanSheet.ts`, `blockSitePlan.ts`, `BlockPlanting.tsx`, their tests and the browser checks.

**Accept when:** the grid test passes on every test shape; the tree count by the parking is no lower than today; a small edit leaves distant groups in place; before and after pictures of one park, one townhouse block and one plaza are shown.

## 2. Building mix of each block

**Built, December 2026.** See SPEC Phase 17.
- A block may hold its own mix: a share of homes, of frontage or a count, for detached, semi-detached and townhouse lots, or condominium, stacked and back-to-back rows in one townhouse block, and apartments beside townhouses.
- Blank means the block takes its share of the site's mix. The card reports asked against drawn, and why a share could not be met.
- Few house models in one plan and every lot buildable still hold.
- Before waste, because the number and kind of homes decides the bins.

## 3. Waste and loading
- Truck route check: width, turning radius, clear height, slope, longest reverse, and a T or circle at dead ends. The swept path is drawn.
- Townhouses with their own door: a storage box and a set-out spot for each home, and a flag where either is missing.
- Stacked townhouses and apartments: bins, enclosure or room, pad, and an 18 m straight approach kept clear of parking, buildings and trees.
- Shops and mixed use: loading spaces from floor area, off the front yard and away from homes.
- The card says what this costs in spaces and homes, as it does for planting.

## 4. Parks
- Types and sizes by municipality; where there is none, Ottawa's, and the screen says so.
- Program that fits the size, then one loop path, trail links, then planting in groups.
- **Sports fields and courts, each with its run-off and setbacks:** cricket (full, league, community, a one-direction strip, a batting cage), ball diamonds by age, soccer by size, football, tennis, pickleball, basketball. The field and its run-off keep paths and trees out; the setback to homes, roads and property lines is checked.
- **Shared fields:** a cricket outfield may lie over two soccer fields, with the wicket turned between them so it is clear of both. Diamonds may share an outfield. The land is counted once.
- **Direction:** the person can turn a field. The sources disagree on which way a diamond should face, so direction never fails a design.
- **Pizza ovens and tandoors:** an option the person adds, never placed by Plot. Then 3.04 m from anything that burns and from tree canopies, and 30 m from homes, are checked.
- **Status holds here too:** Toronto's cricket sizes are drafts and are notes only; Oshawa's cricket size and the size of a public tandoor were not found and stay blank.
- Ponds and protected land are never counted as parkland. The ledger already says this; a test will hold it.

## Conflicts with what is in Plot
1. **Clips.** The prompt asks for them in the project documents, but this repository is public and the same prompt says never to publish them. They stay in an ignored folder.
2. **Out of scope today.** SPEC 22.7 leaves out park programming and planting. Step 4 changes that section.
3. **The tables hold sentences, not only numbers** ("31 to 399: 1 Type G"). Rulesets stay the only source of numbers. A script turns rows into rulesets, and a test traces each value to its row.
4. **New York plaza rows are marked "in force".** They are law in New York only, so here they are suggestions and can never fail a design.
5. **A default that is not confirmed.** The 3 m apartment strip cites Brampton By-law 14-2026, which is under appeal. It becomes a labelled Plot default.
6. **Checks that never fail.** Planting rules in force only show "below" today. They become violations, guidelines become warnings, and draft or not confirmed rows become notes.
7. **Parkland law.** Plot already holds the Planning Act sections. They stay, because the study read a city's summary.
8. **Space.** The truck approach and turnaround are larger than the 3 m waste pad drawn today, so some blocks will lose parking or homes. This will be measured before it becomes the default.
9. **Berms and grading.** Berms are drawn with contours and their volume reported. Settled in December 2026: parks are now graded with the site and their berms counted in its cut and fill. Berms inside building blocks are not, because those blocks are not graded yet.

## Not known, left blank
Tree spacing inside a group and planter sizes with seats (no Ontario number), enclosure size for a plaza, and waste rules for Guelph, Ottawa, Oshawa and Whitby.
