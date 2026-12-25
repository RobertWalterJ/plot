# User journey review (2026-12-23)

**Decided 2026-12-25:** one project, three scales (community, lots, block). The rest is still a proposal.

Read from the app, step by step, on the Sample suburb with four planned blocks. Compared with the journey in SPEC section 24.

**Works:** the plan stays in view throughout, each step has one main action, detail starts closed, and results sit along the bottom.

**Does not match the way Plot now works**

| Finding | Seen |
|---|---|
| Layout holds most of the tool | 73 controls on the page with sections closed, 154 with all open; the other steps have 17 to 41 |
| The brief comes after the action it feeds | "Blocks you need" and "Housing mix" are below "Propose streets"; section 24 puts them before it |
| Two rows of style choices overlap | "Cluster" is in both the pattern row and the street style row |
| The kind of project is asked late | Parking or subdivision is chosen in step 3 |
| Ground reads as an afterthought | Step 5 asks for a topo file, though ground now shapes the streets in step 3 |
| Yield is hard to find | It is a tab inside Check, while Analyse can be nearly empty |
| Block editing is hidden | Parking, use and walks appear only after clicking a block; its site plan is one chip in Export |
| Internal wording reaches the person | Street codes such as "scf6ym", "OPEN_QUESTIONS Y21", "worst +32.37 m" |

**Proposed steps, still six**

1. **Site:** kind of project, boundary, ground, constraints, access points.
2. **Rules.**
3. **Brief:** blocks needed, housing mix, one choice of layout style. Main action: lay it out.
4. **Design:** the plan itself. Select a street, block or lot and edit it; tools follow the selection.
5. **Review:** compliance, yield, grading and drainage, each a short summary that opens.
6. **Export.**

**Timing:** agree and move the steps before hand edits (Phase 13), so new tools have a home. Visual polish stays in the main clarity pass after Phase 15.

# One tool, three scales (2026-12-23, proposal, not decided)

The person should not have to choose between "subdivision" and "site plan" at the start. They are two scales of the same place, and a large site needs both.

| Scale | Question | What is decided | Plan it leads to |
|---|---|---|---|
| **Community** | How does the land fit together? | Streets, blocks, parks, ponds, schools, centre, future phases | Concept or block plan |
| **Lots** | How is each residential block divided? | Lots, houses, lanes | Draft plan of subdivision |
| **Block** | How does one parcel work? | Buildings, parking, walks, landscape, loading | Site plan |

Plot can say which plan a layout points to, as a suggestion to confirm with the municipality: new public streets or new lots for sale point to a plan of subdivision; buildings on one parcel, with private drives, point to a site plan. A large infill site often has both. A small site opens at the block scale and a large one at the community scale.

**One project, nothing lost between scales.** All three scales are in one file, nested: a site holds blocks, a block holds lots or a site plan, and a lot or several joined can become a site plan of their own. The person moves in and out of a scale by opening a piece and going back up.

- **Switching a block keeps both.** A block changed from lots to a site plan, or back, puts the earlier version aside with all its settings, and returning restores it.
- **Changes above are carried down.** When a street or block edge moves, the plan inside is laid out again with the person's settings. What no longer fits is named, never dropped.
- **Results add up.** Homes, floor area, parkland and hard surface from every block feed the totals for the whole site.
- **Future phases** are blocks with a use and an estimate, and no layout until they are opened.

**Setting.** One question, urban or suburban, sets starting values: building types, setbacks, parking approach, street style. Plot may suggest an answer from the site size and any streets loaded, and says why. The person decides.

**Styles are chosen for what they are good at.** Each style states its strengths and its cost, and the layouts are compared on the same measures for the site at hand.

| Style | Good for | Watch for |
|---|---|---|
| Curved | Following the ground, gentler grading | Longer walks, harder to find the way, harder to line with shops and lanes |
| Grid | Walking, wayfinding, lanes, main streets | More cut and fill on sloping ground |
| Cluster | Keeping natural land whole | Shared land needs an owner; longer streets to each group |

**Good places are the aim, not only yield.** One scorecard beside the yield: walk to a park, shops and school; connected streets; homes facing parks and ponds; natural land kept; cut and fill; runoff; mix of homes. Plot shows the trade and never hides one score inside another. Walkways, lanes and parkettes can be added to any style to lift it.

**Public places are reserved, each with its own options.** The person picks a kind, and Plot shows only what matters for it. Requirements come from the ruleset of the municipality or school board, with their source. "Not found" stays blank and can be typed in.

| Kind | Options | Checked |
|---|---|---|
| School | Elementary or secondary, board, site size, shared with a park | Size, street frontage, collector street, walking distance, not beside a main road. A pupil estimate where the board's rates are entered; the board decides on the site |
| Park | Parkette, neighbourhood, community, regional; facilities | Minimum size and frontage, street edge, slope, walking distance, what counts toward parkland |
| Community centre, library, fire station, place of worship | Size, shared with a park or school | Frontage, transit, parking |
| Stormwater pond | Size from the estimate, beside a park | Low ground, access for upkeep, open edge to a street |

**Ponds beside parks.** The default is to place a pond next to a park, with a street or path along the water, so the open view is longer. A pond is still not counted as parkland unless the municipality's rule says so.

**Representative first, precise when needed.** The same plan serves two purposes, and the person can move from one to the other at any time.

- **Representative.** No municipality is needed. Plot uses its defaults and gives a believable example of what a site could hold. Results are labelled as an example.
- **Precise.** The person picks a municipality, and its rules replace the defaults where Plot has them. Anything they type for the site, such as a figure from a pre-consultation letter, replaces both.
- **Always shown:** which of the three each number came from, and which rules were not found, so a precise test fit never rests on a default without saying so.
- **Any municipality.** One that Plot has no rules for starts from the defaults and can be filled in by hand. Rules are data, so adding a town needs no change to the program. First to check and complete: Toronto, Hamilton, Grand Valley, Clarington, Richmond Hill, Vaughan and Kitchener.
