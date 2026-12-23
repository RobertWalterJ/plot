# Design gaps: what the reference library asks for and Plot does not yet do

December 2026. The design guides, community plans, engineering standards, site plans and research papers collected for Plot were compared with the code and SPEC. This is the full list of what was left off the table, with where each point comes from. Municipal figures are guidance or standards of the municipality named; none of them binds a site elsewhere.

"Built" was checked by keyword search of the code and by the tests. It is not a line-by-line audit.

## Built from this review

| Idea | Source | Where |
|---|---|---|
| Townhouse blocks laid out inside: rows, rear lanes, driveways, visitor spaces, shared green | Brampton Transit-Supportive Townhouse Guidelines (2015), Toronto Townhouse and Low-Rise Apartment Guidelines (2018) | `src/principles/townhouseBlock.ts` |
| A house, garage and driveway on every freehold lot, with garages paired, corner garages away from the intersection, and no two alike close together | Guelph and Brampton open data (measured); Clarington and other municipal guidelines, as advice | `src/principles/houses.ts`, SPEC 7.6 |
| 15 m between facing fronts; rows of at most 8 homes and 52 m | Brampton 2015, pp. 17, 20, 25 | `rulesets/plot-design-defaults/townhouse-block.json` |
| Design review on the Check step: homes on one way in, park frontage, walk to a park, lots backing onto parks and ponds, pond frontage, school frontage and the park beside it | Hamilton C.15; Brampton Design Guidelines Part B; Brampton Subdivision Design Manual; Ottawa, Building Better and Smarter Suburbs | `src/app/designReview.ts` |

The design review reports. The layout acts on one of its points so far: a park or pond in the block list goes where it is open to two streets, or to a street along half its edge, when the person gives no location and it costs little distance from the middle.

## Not built, ranked by effect on a layout

"Plans" is how many of nine community plans reviewed use the idea.

| # | Gap | What the sources say | Plans | State in Plot |
|---|---|---|---|---|
| 1 | Parks placed for the walk to them | A park within 400 m of homes; two streets or the longest side on one; at T junctions, to end a view (Ottawa; Brampton B2) | 8 | Placed when asked for, toward the middle and on two streets where it can (Bradford West Gwillimbury: parkettes on 2 sides or 50% of the perimeter; Kitchener: at least 2; Milton, draft: 2 sides or 50%). Not yet placed for the walk or to end a view |
| 2 | Edges that face out | No rear lots on parks, natural heritage or ponds; window streets or dual frontage along arterials (Brampton B; Ottawa) | 2 | Counted, not avoided. Dual frontage is in SPEC 7.1 only |
| 3 | A green network | Linear parks and paths join parks, ponds, schools and natural edges, laid out before streets | 7 | SPEC 22.5 only |
| 4 | Several neighbourhoods on a large site | Each walk-sized, with its own centre, park and school | 5 | One centre. Not in SPEC before this review |
| 5 | Response to what is next door | Density and height step down beside existing houses; strips buffer highways and industry | 5 | The gradient uses the station and shops only |
| 6 | Rear lanes for freehold lots | Lane lots front parks, schools and collectors (Brampton B; Cornell) | 4 | SPEC 7.5, built for the grid style; hierarchy and cluster styles still to do |
| 7 | Junction and access spacing by road class | Pickering 200, 60 and 40 m by class; SDG Counties 60 m, T intersections preferred; York 400 m on regional roads; Halton 250 to 400 m full, 115 m right-in right-out | n/a | One spacing for local streets |
| 8 | Daylight triangles by class pair | Hamilton 4.5, 9 and 12 m; Markham 5, 10 and 15 m; Brampton 5, 7.5 and 15 m; corner rounding 5 m (Pickering), 9 m (SDG Counties) | n/a | Toronto corner rounding only |
| 9 | Driveway placement | Pairs; 6 m between single driveways; 15 m from intersections; clear of walkways and T junctions (Brampton; Markham); 1.0 m between driveways, shared ones 6 m (Pickering) | n/a | Built with the houses (SPEC 7.6): paired, and corner ones kept from the intersection |
| 10 | Pond placement | Low point, beside a park or natural edge; not beside an elementary school (Brampton manual) | 5 | Placed by area. The review measures frontage |
| 11 | Block size by style | About 80 by 150 m, up to 250 m with a walkway part way (Brampton); 150 to 250 m (Ottawa) | 7 | One longest-block setting |
| 12 | Larger lots where they count | Corners, block ends, park fronts and view ends; end lots turned to face the side street | n/a | Corner lots only |
| 13 | Street standards beyond Toronto | Right-of-way, radius, angle and curb radius for Mississauga, Brampton, Markham, Hamilton, Pickering, Oakville, SDG Counties | n/a | Toronto only |
| 14 | Trucks and fire access inside blocks | Peel 13 m centreline radius on a 6 m road; Toronto 9.5 m inside, 14 m outside; 90 m dead end; Oakville 12.5 m turning (14 m over 3 storeys), a 7.5 m private road and no hammerheads | n/a | Dead end length only |
| 15 | Transit route shaping the streets | A through route with no dead ends, stops within 400 m | 6 | One station point |
| 16 | Civic square | Framed by streets and buildings, with school, library, stop | 5 | No such block use |
| 17 | A walking mesh | Paths line up through several blocks and parks (fused grid) | 5 | Walkways are placed one block at a time |
| 18 | Perimeter blocks | Mid-rise along the outer streets, townhouses and a green inside | 4 | One building shape for each apartment block |
| 19 | Sidewalks, street trees, on-street parking | Both sides (Brampton; Oakville, courts too); 0.4 spaces a home on the street (Hamilton) | 6 | Right-of-way and pavement only |
| 20 | Inside townhouse blocks | Mailboxes, snow storage, waste pickup, transformer, play area | n/a | Not placed |
| 21 | School size beside a park | 2 ha beside a park, up to 3.2 ha alone (Ottawa) | 5 | One size |
| 22 | Easements and reserves | 9 m for one sewer (Hamilton), 5 m (Brampton), 3 to 6 m (Oakville); 4 m pond access (Pickering); 0.3 m reserves | n/a | Kept where surveyed, not proposed |
| 23 | Culs-de-sac by municipality | Hamilton 18 and 13 m; Toronto 15.25 and 12.5 m; Pickering 13 m at the curb; SDG Counties avoids them where possible | n/a | Toronto only |
| 24 | Noise barriers and reverse frontage yards | 1.8 m barrier (Hamilton); 7.5 m rear yard (Brampton) | n/a | None |

## Where the sources disagree

- **Culs-de-sac and crescents.** Brampton discourages them. Plot's default style draws both, and the maintainer has asked for them. The style stays the person's choice.
- **Townhouse widths.** Brampton 2015 gives 6.0 m at the front and 5.5 m on a lane; its newer guidelines give 5.5 and 4.5 m.
- **Garage set back behind the front wall.** 1.5 m in the older Brampton guide, 1 m in the newer.
- **Facing distance.** 15 m in general; 12 to 15 m between back-to-back rows.
- **Block length.** No municipal maximum for a block or a cul-de-sac was found in the standards read. The figures above are guidance.

## What was read, and what was not

- **Read in full as text:** the Brampton, Markham and mid-rise guide extracts, Ottawa's suburbs guide, and the Mississauga, Brampton, Markham, Halton, York and Peel road and subdivision standards.
- **Read in part:** Hamilton's manual (278 pages; road, access, pond and grading sections read, the rest by keyword at most); Toronto and Peel waste standards (later pages by keyword); Toronto curb radii (one page missed); York's guide (only printed pages 114 to 151 are in the library); the mid-rise guide (section 2.5 only).
- **Looked at as drawings:** nine community plans and a sample of site plans. Some small labels could not be read.
- **Draft and registered plans:** a sample was measured in earlier work and a few were looked at again for how they draw a block (`plan-conventions.md`).
