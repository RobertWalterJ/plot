# Plan conventions: draft plans, registered plans, reference plans and topographic surveys

Drawn from a review of publicly posted Ontario application documents (municipal application and council portals): 30 draft plans of subdivision, about 21 registered plan and reference plan files and 14 topographic surveys. No document is named here and none is stored in the repository. Settings covered: Ottawa (urban, suburban, rural), the Greater Toronto Area and surrounding regions, mid-size cities, rural and small-town counties.

**How to read this note.** Every number below is an **observation** from a sample, not a standard. Counts are plans, not repeated labels. "Scaled" values were measured off the sheet with its printed scale (about plus or minus 5 to 10 percent); everything else is a printed label or schedule value. Registered plans and reference plans were mostly low-resolution scans, so their content is read coarsely. Where a value could become a rule it goes through the ruleset and `rulesets/OPEN_QUESTIONS.md` first (CLAUDE.md: no standards as literals in code).

Used by SPEC sections 4, 6, 7, 11, 21 and the planned build steps in section 14. See also `research/ontario-plans-of-subdivision-and-survey.md` and `research/topographic-surveys.md`.

## 1. Draft plan of subdivision (30 sheets)

### Sheet and scale

| Item | Observed |
|---|---|
| Sheet | ARCH D (24 x 36 in) on 21 of 30; ARCH E (36 x 48 in) on 2; 30 x 36 and 30 x 42 on 1 each; 22 x 34 on 1; tabloid (11 x 17 in) on 4 (sites of 0.2 to 14 ha) |
| Orientation | Landscape on about four in five; portrait on the rest, usually long narrow sites |
| Scale | 1:250 (2), 1:300 (2), 1:400 (1), 1:500 (2), 1:750 (1), 1:1000 (2), 1:1250 (3), 1:1500 (2), 1:2000 (6), 1:2500 (3); a few show only a graphic bar |
| Scale by site size | Under 1 ha: 1:250 to 1:500. 1 to 10 ha: 1:750 to 1:2000. 10 to 40 ha: 1:1500 to 1:2000. Over 100 ha: 1:2500 |
| Scale bar | Metric bar with "metres" on nearly every sheet |
| Key plan | On all but a few single-block sheets; 1:3000 to 1:50 000 (typical 1:10 000 to 1:20 000); subject lands hatched or filled |
| North arrow | In the plan area or title block; some repeat it on the key plan |
| Metric note | "All dimensions are in metres" on about a third; a conversion note (divide by 0.3048) on others |

### Panels, in order on a right-hand column (about three quarters of sheets; a bottom strip is second)

1. Title and a file or draft plan number slot.
2. Legal description (part of lot and concession, township, municipality, county or region; registered plan references).
3. Owner's authorization (most common), owner's certificate or owner's consent.
4. Surveyor's certificate (signature and date lines left blank on circulated drafts about half the time).
5. Key plan.
6. The Planning Act s. 51(17) information, as a lettered list a) to l) with a short answer per item (often "shown on plan" for a, b, e, f, g, j, l; c is the key plan; d land uses; h water supply; i soil; k services).
7. Land use schedule ("Schedule of Land Use", "Land Use Statistics", "Area Schedule").
8. Optional: unit and single detached equivalent (SDE) table, development statistics, legend, notes.
9. Revision table and firm block (logo, scale, date, drawn by, checked by, drawing number).

A municipal approval block ("approved subject to conditions under s. 51(31)") appears on some rural and mid-size city sheets; two carry a blank approval stamp box.

### Land use schedule

Columns: land use | lots or blocks (numbers or ranges) | lot or block total | units | area (ha). A percentage column appears on about 1 in 6 sheets. Rows by use, then roads by width and total length ("17 m ROW (2,737 m)" with area), then a total. Use rows seen: single detached by frontage category, semi-detached, street townhouse, rear-lane townhouse, back-to-back townhouse, live-work, apartment or mixed-use, school, park, parkette, urban square, stormwater management (SWM), natural heritage or environmental protection (EP), walkway, road widening, residential reserve, 0.3 m reserve, future development, roads. Areas in hectares to 2 or 3 decimals; very small blocks show 0.00 ha.

A second table of unit counts with SDE factors appears on sheets from one regional municipality (detached 1.00, street townhouse 0.76 to 0.81, back-to-back townhouse 0.49).

### Numbering (four conventions)

1. Lots 1 to N, then blocks continue the sequence (about two thirds).
2. Lots 1 to N, blocks restart at 1 (a few, mostly tiny sheets).
3. Lots numbered, blocks lettered (a few).
4. Blocks only, no lots (large district plans and townhouse-only sheets; about one in five).

Blocks carry the use on the plan ("Block 45 Village Square 0.30 ha"); lots carry the number only. Townhouse blocks show the unit count in place of lot dimensions ("6 Units").

### Streets

Street names are lettered ("STREET A") except the arterial and collector. ROW width is printed as a bare number at intervals on most sheets. Centreline radius is printed on about a third ("R=210 m"). Lanes carry "LANE" and the width.

### Reserves, widenings, walkways, corners

- 0.3 m reserves are numbered blocks at street ends, along arterial frontages and where a street meets existing lands. "Residential reserve" blocks (0.003 to 0.07 ha) hold small pieces for a future connection or lot addition.
- Road widening: a strip block 2 to 6 m wide with its area.
- Walkway: a block 3 m (rural) to 6 m (urban) wide.
- Sight and daylight triangles: corner chamfers on a few sheets, listed by size in a note (3.5, 7.5, 9 and 15 m by road class appear); one sheet makes a sight triangle a numbered block of about 27 m2. Curb returns 5 to 9 m.
- SWM and park blocks: named, with area; SWM often tinted blue.

### Line types and weights (paper mm, measured on four vector sheets)

| Type | Boundary | Lot or block lines | ROW | Existing context | Contours |
|---|---|---|---|---|---|
| Draft plan | 0.7 to 1.0 (thick dash-dot or thick solid) | 0.25 to 0.35 | 0.35 to 0.5 | 0.12 to 0.18, grey | 0.09 to 0.12 |
| Registered plan (coarse) | heavy, about 0.7 | 0.35 | 0.35 | 0.18 | not shown |
| Reference plan | heavy, 0.7 to 1.0 | 0.35 | 0.5 | 0.18 to 0.25 | not shown |
| Topographic survey | 0.7 | 0.35 | 0.35 | 0.12 to 0.25 | 0.09 to 0.18 |

Dashes are common for future ROW edges, easements, phase boundaries (thick dash), setbacks and future lands. In the sampled PDFs dashes were many short separate strokes, not a dash attribute.

### Colour, hatching, notes

- About a fifth of drafts are "coloured": yellow low-density residential, orange or tan townhouses and detached, pink or red medium density, green open space, blue SWM, dark green EP, grey road, with a legend of swatches. Most are black, white and grey.
- Hatching marks easements, road widenings and EP on some sheets; existing buildings take a single diagonal hatch.
- Notes in this order on most sheets: units and metric note, contour datum and interval, "pavement illustration is diagrammatic", widths of local streets at arterials, daylight triangle sizes, corner radii.
- Adjacent lands are drawn pale and named by use (item e). Natural heritage limits, top of bank, floodplain and setback lines are drawn with a legend.

### Regional differences (observations)

| Aspect | GTA regions | Ottawa | Mid-size city | Rural and small-town |
|---|---|---|---|---|
| Typical scale | 1:1500 to 1:2000 greenfield; 1:250 to 1:1000 infill | 1:300 to 1:400 on small plans, drawn like a survey | 1:500 to 1:2500 | 1:1250 to 1:2000 |
| Schedule | Many frontage categories, townhouse subtypes, SDE table, reserve blocks | Parts and PINs on the draft; area schedule in m2 | Blocks only, or lots with units; density ranges | Lot sizes in m2 or ha; septic blocks; 3 m walkways |
| Street ROW | lane 7.5; local 17; minor 19; collector 22 to 24 | 18 to 20 typical | 18 to 32 | 18 to 20 |

## 2. Registered plan of subdivision (coarse reading of scans)

Sheet 24 x 36 in or longer at 1:400 to 1:500. A registration box top right (about 160 by 110 mm, empty of plan content); a certificate stack (surveyor, approval authority, owner); title "plan of subdivision of ..."; left or right notes (metric conversion, ground-to-grid scale factor, bearings grid-derived from stated control points on an MTM zone and NAD83 (CSRS), a table of two control points to urban accuracy, a "coordinates cannot in themselves be used to re-establish corners" caution, a short lettered coordinate list); a monument legend (SIB, SSIB, IB, CC, found and set symbols, witness, measured); block areas to 4 decimals of a hectare inside the block, lot areas not shown; curves as boxed call-outs (radius, arc, chord, chord bearing); a total area line.

## 3. Reference plan

Detail from two vector drafts: very long strips (24 x 48 to 18 x 48 in); scale 1:300 for narrow strips, 1:1500 for a large parcel, with a 1:500 detail inset; a deposit statement and registrar's box top right; a schedule of parts (Part | Lot | Concession | PIN, a PIN cell merged across parts sharing it); parts labelled in a rectangle with area in hectares and acres ("0.002 ha" for small parts); lot-like parts list frontages; a notes block (metric note, combined scale factor, grid bearings from named control, a control point table, coordinate accuracy caution, rotation note); a monument legend; a surveyor's certificate. Easements, rights of way and rights to enter use the same "subject to ... as in inst. no." pattern; widenings are boxed "proposed widening".

## 4. Topographic survey (14 sheets)

- Sheet 18 x 30 to 36 x 48 in landscape; title block at right or bottom right. Scale 1:200 (3), 1:250 (3), 1:300 (6), 1:750 (1); median 1:300; a bar scale always.
- Title block, top to bottom: type and title, legal description, firm, scale and bar, metric note, distance note (ground distances, combined scale factor), bearing note, elevation note and benchmark, utility notes, caution note, legend, certificate, firm block, revisions, "not valid unless embossed".
- Notes order (Ottawa): metric, distance, bearing, elevation, utility, caution, notes and legend. GTA: notes, temporary benchmarks, coordinates, area of site, legend, sewer invert note.

| Feature | Convention |
|---|---|
| Spot elevation | Small cross or dot, value to 0.01 m; suffixes TC, BC, T/G, Inv., U/Eave, TpFdn. About 200 to 600 per sheet |
| Contours | Thin grey, every 0.5 m or 1 m; index every 5 m on rural sites; "interval 1 m, 0.5 m interpolated" noted |
| Trees | Deciduous: circle with centre dot; coniferous: starburst; trunk diameter in metres beside it; symbol size is not canopy |
| Catch basin, manholes | Open square (CB, SICB); open circle with a letter code (STM, SAN, telephone, hydro, water) |
| Hydrant, valves, poles | Cross in circle; filled circle (WV); circle with dot (UP, LS, HP); anchor, transformer, pedestal |
| Underground utilities | Dashed or dot-dashed with codes in the line (ST, S, W, G, UE, UT, FO, UC); some give quality level A to D; some are "from records, not field verified" |
| Overhead wires | Long dash with ticks, poles at intervals |
| Buildings | Hatched outline with storeys, material, number |
| Walls, fences | Type in the line, offset from boundary; retaining walls with top and bottom elevations |
| Slope | Hachures with TOS and BOS |
| Monuments | Square found, open square set; SIB, SSIB, IB, CC; source plan in brackets |

A legend of 20 to 50 abbreviations with mini symbols is on 11 of 13 sheets.

### Datum and coordinates (observations)

- Vertical: every sheet that names a datum names CGVD28 (several the 1978 adjustment), with a benchmark note ("TBM1 cutcross ... elevation ...", a boxed site benchmark, or a table). No CGVD2013 reference was found in 13 topographic surveys.
- Horizontal: MTM zone 9 NAD83 (original) in Ottawa; UTM zone 17 NAD83 (CSRS) in the GTA; MTM zone 10 in Toronto reference and registered plans; some state astronomic bearings.
- Distances are ground distances; "convert to grid by the combined scale factor" (values of the form 0.9999xx or 0.99970). Coordinates appear only for control points; a "to urban accuracy" caution and a rotation note are common.

## 5. Constraints on surveys and plans

| Item | How it appears |
|---|---|
| Easement | Dashed or dash-dot strip, light hatch or tint; "subject to easement as in inst. no. ..."; instrument prefix letters then digits |
| Easement in gross | "easement in gross", sometimes with instrument and part |
| Right of way, right to enter | Dashed lines with leader; "as in inst. no." |
| Road widening | Strip along the street, boxed "part n proposed widening", or "dedicated or established as public highway by by-law ... as in inst." |
| Closed road | "closed by by-law ... as in inst. ..." |
| Original or unopened road allowance | Italic spaced text on the strip |
| Reserve | 0.3 m strip drawn as a line with a label and leader, often with its own PIN and block number |
| Parts and plans | "PART 5, PLAN 4R-xxxxx" (also 43R, 66R, 51R, 20R) in the part or a rectangle with a leader |
| PIN | "PIN 00000 - 0001 (LT)" (invented) with spacing and dash variants |
| Encroachments | Small offsets ("0.18 SW") and building overhangs ("0.2 over") at the boundary |
| Limit lines | Top of bank, top of slope, dripline, floodplain, regulation limit; long dash with symbols; a legend entry; a setback (for example 6 m) often drawn beside the limit |

Ottawa vector surveys and reference plans that keep named layers use one scheme: a discipline prefix with an existing group and a legal group (boundary, bearings and distances, PIN text, part text, monument symbols, ties, vegetation, utilities by letter, drainage, buildings, hatching).

## 6. Measured layout statistics (about 20 draft plans; observations)

### Street widths

| Street type | Values seen (m) | n | Median |
|---|---|---|---|
| Lane | 6, 7.5 | 4 | 7.5 |
| Local (low and medium density) | 17, 17.5, 18, 19, 20 | 13 | 18 |
| Local with townhouses and parking | 19, 20 | 4 | 19 |
| Minor collector or avenue | 19, 22 | 4 | 22 |
| Collector | 22, 24 | 4 | 23 |
| Strip widening of an existing street | 2, 4.5, 6 | 3 | 4.5 |

Road share of gross area: 8.8 to 31 percent (median 18, n = 9). Compact GTA townhouse neighbourhoods 18 to 31 (with lanes); mid-size city districts 13 to 21; rural and estate plans 9 to 14. Curb returns 5 to 9 m; printed centreline radii 50 to 250 m.

### Lot types

| Type | Frontage (m) | Depth (m) | n |
|---|---|---|---|
| Single detached, urban (minimum frontage) | 9.15 to 18.6; median 13.3 | 23.2 to 28; median 27.4 | 12 |
| Single detached, small town | 15.0 to 15.2 | 31 to 34 | 4 |
| Single detached, estate or rural (septic) | 30 to 38 | 50 to 60 (0.21 to 0.48 ha) | 3 |
| Semi-detached, per unit | 7.6 to 9.5 | 27 to 33 | 4 |
| Street townhouse | 5.5 to 7.3; median 6.1 | 27.4 to 28 | 8 |
| Rear-lane townhouse | 6.05 to 6.5 | 24 to 28 | 4 |
| Back-to-back townhouse | 5.6 to 6.5 | 13.5 to 17 for each home's lot (27 to 34 for the pair) | 4 |
| Live-work townhouse | 6.1 | 27.4 | 1 |

Corner lots add the flanking side yard and a sight triangle or rounding. Court and bulb "pie" lots: frontage 15 m on the arc or chord at the street line, widening to 19 to 30 m at the rear; 7 to 10 lots per bulb.

### Blocks, courts and open space

| Measure | Range | Median | n |
|---|---|---|---|
| Townhouse block, units | 3 to 14 | 6 | 8 |
| Townhouse block length | 18 to 90 m | 40 m | 8 |
| Street block length (scaled) | 55 to 250 m on grids; to 400 m on some curved collectors | 120 m | 8 |
| Block depth (street centreline to centreline) | 55 to 75 m | 70 m | 6 |
| Large non-residential blocks | 0.5 to 5.7 ha | 1.7 ha | 3 |
| Bulb street-line radius | 15.25, 18.0, 20.0, 20.1 to 21.8 m | | 5 |
| Tail street ROW | 18 to 20 m | | 4 |
| Walkway width and block area | 3 to 6 m; 0.02 to 0.06 ha | 6 m; 0.03 ha | 4 |
| Park, parkette, square share of gross | 2.3 to 11.2 percent | 5.4 | 8 |
| Park block | 0.3 to 4.3 ha | 1.5 | 8 |
| SWM share of gross; SWM block | 1.9 to 8.6 percent; 0.9 to 6.1 ha | 5.2; 2.2 | 7 |
| Natural heritage or EP share | 8 to 23 percent (greenfield with valley or woodland) | 18 | 6 |
| Gross density (units per gross ha) | 1 (rural) to 34 to 40 (mixed use district) | 14.5 | 12 |

Street pattern of 14 plans with a network: grid or modified grid 5, loop or crescent with a spine 3, courts and cul-de-sacs 4, private lane loop 1, infill strips 1.

Leftover land: slivers and residuals are named blocks (0.3 m reserve, residential reserve, future development, access, walkway and servicing); about 5 residual blocks under 0.1 ha per plan on plans with 40 lots or more. Dead ends use a 0.3 m reserve across the end plus a temporary lane or turning area (3 plans). Existing homes to remain are drawn with a heavy boundary excluding them.

Park connections: all 8 park blocks front a street on at least one side (4 on two); SWM ponds sit next to a park in 4 of 7; walkways of 3 to 6 m link cul-de-sac ends, parks and ponds; natural heritage blocks are bounded by a trail, setback or a 6 to 15 m buffer line.

## 7. PDF import findings (for SPEC 4.1 and 21.6)

| Input | Vector or scan | Text | Georeference | Layers kept |
|---|---|---|---|---|
| Draft plan PDF (30) | 29 vector, 1 with text as outlines | 29 with text | none embedded; viewport entries on about 70 percent carry no scale or CRS | 18 of 30 |
| Topographic survey PDF (13) | vector | all | none; coordinates only in a note table | 6 of 13 |
| Reference plan PDF (2) | vector | text in several rotations | none | both |
| Registered plan scans (8) and reference plan scans (2) | raster, 150 to 200 ppi at best, 1300 to 2100 px wide | none | none | none |

- CAD output is clean: closed polylines for lots and blocks, circular arcs, straight lot lines. Dashes arrive as separate short strokes, hatches as short parallel strokes or fills. Text is upright, rotated 90 degrees or along a line.
- Page rotation metadata (90 or 270) is common; plan north is rarely vertical; the printed ratio and bar give paper-to-ground scale on a known paper size.
- Layer names exist on about 60 percent of files and follow the firm's scheme: a hint, not a rule.
- Reliable by text search: sheet size, scale, title block fields, schedule rows, datum and benchmark notes. Reasonable by geometry: closed polylines of the heaviest non-boundary weight matched to text inside them; the boundary is the heaviest line. Needs the user: georeferencing (two known points and a rotation), grouping short dashes into one easement line, unlabelled corridors, crowded notes, outlined text, scans (underlay only; OCR would not read the dimensions).

## What each view shows

One block of townhouses, as the plans reviewed draw it. Checked in December 2026 against a coloured and an uncoloured draft plan, a plan prepared for registration, and two townhouse site plans, on top of the measured sample above. Plot's views follow this table.

| | Coloured mock-up | Draft plan of subdivision | Registered plan (M-plan) | Site plan of the block |
|---|---|---|---|---|
| **Question it answers** | What is this place like? | What land is divided, for what use? | Where exactly is each limit? | What is built on this block, and does it fit? |
| **The block** | Filled in the colour of its use, named, with its homes | Heavy limit, number, use, number of units, hectares | Number only | The whole sheet |
| **Buildings, doors** | Drawn | Not drawn | Not drawn | Drawn and dimensioned |
| **Division between homes** | Drawn | Dashed, only where each home will be its own parcel on a street | Not drawn | Drawn |
| **Lanes, driveways, visitor spaces, walks** | Drawn | Not drawn | Not drawn | Drawn, with widths |
| **Use** | Colour and legend | Words and a schedule; about a fifth are also coloured | None (O. Reg. 43/96 s. 11 [VERIFY]) | In the title and statistics |
| **Measurements** | Few | Approximate frontage and depth, right-of-way widths | Bearing and distance on every limit; curves in one table by radius, arc, chord | Setbacks, building sizes, lane widths, curve data |
| **Tables** | Legend | Land use schedule, s. 51(17) list | Curve schedule, coordinates, certificates | Site statistics, required and provided |

**Plot shows the plan first.** Each of the three formal views opens as the plan alone: no title block, certificates, tables or blanks to fill in, with the legend and figures in the panel beside it. "Full sheet" adds the paperwork back. A plain plan leaves out the building envelopes (a draft plan does not show them), names the landscape areas in place of a hatch, and prints in black. The exported plain plan still carries its scale bar, north arrow and a line saying it is not a survey.

**Checked again in December 2026** against a second collection of municipal checklists, the survey regulations and plans on public file. It agrees with the table on uses and buildings staying off a registered plan, curves in one table, and unit doors marked by a solid triangle on a site plan. It adds two points: a monument found is a solid square with a short tick from each side and one planted is the same square left open (not the square and circle Plot's notes had assumed), and part of the regulation for registered and reference plans changes on January 1, 2027, so the sheet's sizes and wording need another look then.

Not built: dashed divisions, with each home's frontage, for street and back-to-back townhouses that are to be freehold. Plot treats a townhouse block as one parcel with private lanes, so its draft plan shows the count alone. A coloured draft plan is not offered either.
