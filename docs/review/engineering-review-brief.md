# Engineering review brief

For an independent reviewer of Plot's code. It was prepared by the author of most of that code, so treat every statement here as a claim to test, not as a finding. The review comes before any further layout work. No implementation sequence has been chosen.

## The concern to test

1. Is time going into single symptoms, where a general solution is needed?
2. Are requirements that were settled earlier carried forward into later work, or lost?

## Terms of the review

- Read the code first, then the documents. Where they disagree, the code is the fact and the disagreement is a finding.
- Change nothing. Do not propose a rewrite as the starting point. If one part does need restructuring, say which, why a smaller change would not do, what it would break, and how it could be done in steps that can each be undone.
- Separate what you ran, what you read and what you infer. Give file and line for each finding.
- Say what is sound and should be kept, with the same care as what is not.
- Lot count is not a goal, and passing tests are not proof of a good plan.
- Every site in this repository is invented or from open data. Do not ask for client material.

## The code to review

Branch `claude/affectionate-allen-rksdw6`, at the commit named in the covering note. Node 20 or later.

```bash
npm ci
npm run typecheck
npx vitest run
npm run validate:rulesets
npx vite build && npm run test:e2e
```

The whole unit suite takes about 30 minutes on four cores, split into groups. In one run beside other heavy work, four tests ran past their time limits and failed. There is no continuous integration: suites are run by hand.

## How a plan is made

| Step | Where | What it does |
|---|---|---|
| Project | `src/app/docmodel.ts`, `store.ts` | The saved record, undo, versions |
| Streets | `src/app/pattern.ts`, `src/principles/hierarchy.ts`, `curvilinear.ts`, `keptStreets.ts` | Candidate layouts are drawn, scored and repaired |
| Rights-of-way and blocks | `src/generators/roads/index.ts` | Streets with width, corners, the land between them |
| Lots | `src/generators/lots/index.ts` (`lotSteps`) | Rows, lanes, leftovers, repairs |
| The whole layout | `src/app/subdivide.ts` (`layoutRequest`, `fabricSteps`) | Joins the parts, then checks, services, mix, planting |
| Inside blocks | `src/principles/townhouseBlock.ts`, `blockWings.ts`, `apartmentBlock.ts`, `shopsBlock.ts` | Buildings, parking, access |
| Redesign of one block | `src/app/localRedesign.ts`, `src/app/programmeFit.ts`, `src/principles/blockComposition.ts`, `streetShift.ts`, `blockFit.ts` | Alternatives for one street block, compared and accepted |
| Accepted work | `src/app/acceptedDesigns.ts`, `heldDesigns.ts`, `finished.ts` | What stays when something else changes |
| Geometry and rules | `src/geometry`, `src/rules`, `rulesets/` | Polygon operations; standards with sources |

## Measurements

Taken from the source with a script on 29 December 2026. They describe the code and do not judge it.

| Measure | Value |
|---|---|
| Source | 439 files, 72,359 lines, 4.9 MB |
| Tests | 222 files, 23,920 lines, 1.6 MB; 60 files use generated inputs (fast-check) |
| Tests with their own time limit | about 210 |
| Design record | `SPEC.md`, 2,240 lines, 130 numbered sections |
| Largest files | `generators/lots/index.ts` 264 KB; `principles/hierarchy.ts` 141 KB; `app/subdivide.ts` 125 KB; `app/store.ts` 95 KB |
| Changed most often (commits) | `subdivide.ts` 76, `lots/index.ts` 73, `store.ts` 56 |
| Lines over 300 characters | 692, of which 80 are over 500 |
| Files that import each other in a loop | 8 groups. The largest are 22 and 18 files, both in `src/app`. `generators/lots/index.ts` and `principles/houses.ts` import each other |
| Imports across layers | `principles` imports `generators` 31 times, `generators` imports `principles` once, `principles` imports `drafting` once |
| Imports of `src/app` from generators, principles, rules or geometry | None. No lint rule or test enforces this |

## Settled requirements, and what holds them

The author's reading. The last column is what to check first.

| Requirement | Held by | Gap the author knows of |
|---|---|---|
| Lots, leftovers, lanes and streets account for all the land, with no gap or overlap | Generated-input tests in `test/generators` | None known |
| Fixed streets and blocks stay to the point | `neighbourhood-record.test.ts`, `block-fit.test.ts`, `site-edges.test.ts` | Tested on chosen sites |
| No street or lot on no-build land | `no-build.test.ts` | Tested on chosen sites |
| Undecided land is never given a use by default | `block-edge.test.ts`, `one-plan.test.ts` | Two small cases are still given a use (open-issues.md, case 7) |
| Homes on both sides of every rear lane | `rear-lanes.test.ts` | Tested on chosen sites |
| A home that faces an outside road has a rear lane, where that was asked | `site-edges.test.ts`, one site | The result depends on where a block's corner is taken to be |
| Every lot takes a real house plan | `houses.ts`, the validity gate, `design-review.test.ts` | Shown in red where none fits |
| Lanes and driveways follow the programme | `src/app/programmeFit.ts`, in a redesign only | The first layout does not weigh them |
| Every private lane reaches a street inside its block | `blockWings.ts` refuses it; a services check reports it | Added after a drawing showed the fault. A first layout reports it and still draws it |
| The plan accepted is the plan shown | `block-composition.test.ts`, `block-fit.test.ts` | Apartments on blocks over 2 ha are an estimate |
| Accepted designs survive later edits | `heldDesigns.ts`, `versions.test.ts` | Block designs only |
| Same input, same plan | Tests in one engine | One of nine sites differs between two browser engines (roadmap C11) |
| Planning standards come from rulesets with a source | `validate:rulesets` | No check finds a number typed into code |

There is no register that ties each requirement to its code and its test. This table is the first.

## Cases from the last round

Each shows how a fault was made, found and answered. They are evidence for the first concern, for or against.

1. **A lane with no way out.** A new layout routine drew a lane that could be reached only across a park. Its figures were good and every test passed. It was found by looking at the drawing. The answer was a refusal in one routine and a report in the shared checks.
2. **Ties settled in steps of 1 cm.** Meant to make browsers agree, it cost lots on two reference sites. The reference tests found it. The step was made finer.
3. **Ties at rounded corners.** The same change put a house on an outside road without its lane. The code had been pushed before the full suite finished, so the fault was in the branch for a short time. The change was undone. The weakness under it, that this rule depends on the choice of a corner, was not addressed.
4. **An unfinished test run read as finished.** One group of tests had not ended when the results were read.
5. **Slower, unnoticed until a test ran out of time.** Laying out housing blocks part by part made one redesign case about 45% slower. No test measures time as such; the case reached its limit. The limit was raised and the cost listed (roadmap U8).
6. **A park that did not meet its street.** Blocks were stored as rectangles, whatever the streets round them did. Earlier rounds treated the gaps round fixed blocks one kind at a time. This round added four ways to settle a block.

## Questions for the reviewer

**Architecture**
1. Do the module boundaries match the ideas of the problem: programme, structure, street, block, lot, building?
2. Is there one source of truth for land, blocks and decisions, or several that must be kept in step?
3. What do the largest files hold that belongs elsewhere? What do the import loops cost?

**Algorithms**

4. How many separate repair and leftover passes are there? In what order do they run, can one undo another, and what does each assume?
5. Which passes answer a general cause, and which answer one shape or one site?
6. Are street choice, lot layout, block interiors and redesign scored by one set of objectives, or by several that can disagree?
7. Are hard constraints, preferences and scores kept apart in the code, or mixed in weights?
8. How sensitive is a plan to small changes of input, to order and to tolerance? Which tolerances exist, and do they agree?

**Integration**

9. Do the first layout, a redesign, a hand edit and a regeneration apply the same rules? Where does one know something another does not?
10. Which features are built but not joined to the steps that need them?

**Testing**

11. Which tests state a requirement, and which only record what the code did?
12. What kind of fault can pass the whole suite? Case 1 is an example.
13. Are the reference sites varied enough, and could the code have been fitted to them?
14. Can the suite be made fast and steady enough to run in full before every push?

**Process**

15. Can each settled requirement be traced to code and to a test? List those that cannot.
16. Does the design record help, or has it grown past use?
17. What should change in how work is specified, reviewed and accepted, so that a requirement is stated once and then kept?

## What to return

1. A one-page judgement on the two concerns, with the evidence.
2. Findings in order of consequence: what, where, how it was confirmed, what it affects, and whether it is a symptom or a cause.
3. What should be kept as it is.
4. The requirements table above, corrected.
5. Options for what comes next, with the cost, risk and reversibility of each. Do not assume the E3 step in the roadmap is right.
6. What was not reviewed.

## Where to look

- [roadmap.md](../proposals/roadmap.md): defects and plans. [open-issues.md](../proposals/open-issues.md): layouts that fall short, with how to draw each again.
- `SPEC.md`: sections 6 and 7 for streets and lots, 13 for the architecture, 24 to 26 for the latest work.
- [METHODS.md](../METHODS.md): how each estimate is worked out.
- `test/openIssues.ts`, `test/app/plan-metrics.test.ts`: the reference sites and what is measured on them.
