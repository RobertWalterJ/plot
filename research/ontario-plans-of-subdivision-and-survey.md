# Ontario plans of subdivision and survey: research and reproduction spec

Purpose: give the `plot` tool enough verified detail to generate drawings that look like, and are structured like, Ontario draft plans of subdivision, registered plans of subdivision (M-plans), reference plans (R-plans) and plans of survey. Research date: 2026-12-18.

## 0. How to read this document

Tags used inline:

- **[LAW]** a legal requirement, with the clause. Text was read from the official e-Laws API (the same text as www.ontario.ca/laws) unless noted.
- **[PRACTICE]** common practice seen in real plans, municipal terms of reference or search-result excerpts. Not a legal requirement.
- **[VERIFY]** not confirmed from a primary source in this research. Check before relying on it.
- **[ASSUMPTION]** a design decision for the tool, not a sourced fact.

Source access limits (important for judging confidence):

- Read directly: Planning Act, O. Reg. 544/06, O. Reg. 43/96 (current consolidation including the not-yet-in-force 2027 notes), O. Reg. 254/26, O. Reg. 216/10, O. Reg. 525/91, Registry Act, Land Titles Act, registry and land titles division regulations, ServiceOntario land registration bulletins, City of Toronto Terms of Reference, City of Toronto CADD and survey manuals, City of Toronto staff-report attachments including a real 66R reference plan.
- Not reachable from the research environment (blocked hosts): AOLS (aols.org), files.ontario.ca (prescribed form PDFs), Ottawa, Brampton, Mississauga, Oakville, Markham, York Region, Teraview and OnLand sites. Statements about those sources come only from web-search result excerpts and are tagged [VERIFY].
- **Update, December 2026:** the Brampton Draft Drawing Standards, the Ottawa Plan of Subdivision Terms of Reference, an Ottawa example subdivision engineering drawing set and the Ottawa Park Development Manual were later supplied and read in full. Items they resolve are marked `[RESOLVED Dec 2026]` below; the findings are in the section "Documents supplied for review (December 2026)" at the end.
- The prescribed forms (surveyor's certificate, owner's certificate, registration certificate, schedule) were revoked from O. Reg. 43/96 in 2011 and are now issued as "prescribed forms" by the land registration authority. Their exact current text was not read. Wording quoted below comes from real plans and ministry memos, as stated.
- Unusual date note: O. Reg. 254/26 (filed 2026-07-27) comes into force on the later of 2027-01-01 and its filing date. At research date it is not yet in force. Both the "before 2027" and "on or after 2027-01-01" rules are given below.

## 1. Legal framework at a glance

| Instrument | What it governs for these drawings | URL |
|---|---|---|
| Planning Act, s. 51 | Draft plan content (s. 51(17)), conditions (s. 51(25)), final approval (s. 51(58)), duplicates and registration certificate (s. 51(60)) | https://www.ontario.ca/laws/statute/90p13 |
| O. Reg. 544/06 (Plans of Subdivision) | Prescribed information and material that accompanies a draft plan application (Schedule 1) | https://www.ontario.ca/laws/regulation/060544 |
| Registry Act, s. 78 | A plan of subdivision cannot be registered unless prepared by a surveyor and compliant with the regulations; owner endorsement and mortgagee consent | https://www.ontario.ca/laws/statute/90r20 |
| Land Titles Act, ss. 144, 145 | Plans of subdivision in a land titles division are registered under the LTA with absolute title; plan must be prepared by an Ontario land surveyor and signed by the person registering | https://www.ontario.ca/laws/statute/90l05 |
| O. Reg. 43/96 (Surveys, Plans and Descriptions of Land), Registry Act | Plan sheet limits, certificates, numbering, reference plans, plans of subdivision, electronic plans (Part XIII) | https://www.ontario.ca/laws/regulation/960043 |
| O. Reg. 254/26 | Amends 43/96 from 2027-01-01: plot-size note, certificate-of-deposit box, 15 mm margin for reference plans, "Land Registry Office No." statement | https://www.ontario.ca/laws/regulation/r26254 |
| O. Reg. 216/10 (Performance Standards for the Practice of Professional Land Surveying), Surveyors Act | What every plan must show: bearings, curves, north point, scale bar, coordinates, units, title, line weights | https://www.ontario.ca/laws/regulation/100216 |
| O. Reg. 525/91 (Monuments), Surveyors Act | Monument types, symbols and letter codes, subdivision monumentation rules | https://www.ontario.ca/laws/regulation/910525 |

Note on the user's list: O. Reg. 216/10 is the Surveyors Act performance-standards regulation (it replaced the older O. Reg. 42/96). The "Surveys Act" regulation that matters for symbols is O. Reg. 525/91 (Monuments), made under the Surveyors Act per its current text. The "Land Titles counterpart" of 43/96: there is no separate full counterpart found. O. Reg. 43/96 is made under the Registry Act but its text expressly applies to plans "registered or deposited under the Registry Act or the Land Titles Act" (s. 1, s. 2), and Part XIII (electronic) applies to Land Titles plans of subdivision and reference plans (s. 69(1)).

## 2. Ontario land registry context

- **Two systems.** Registry (old: instruments indexed by lot) and Land Titles (new: title guaranteed, parcel register). A plan of subdivision in a land titles division must be registered under the Land Titles Act with absolute title, with narrow exceptions [LAW] LTA s. 144(1), (2). A plan of subdivision under the Registry Act "shall not be registered unless it has been prepared by a surveyor and unless it complies with the regulations" [LAW] Registry Act s. 78(1).
- **PIN** (property identifier number). Format seen on a real Toronto plan: `PIN 07488-0230 (LT)`, where the `(LT)` suffix marks a Land Titles parcel [PRACTICE, real plan]. Plans must show PINs of the land surveyed and of adjoining land [LAW] O. Reg. 216/10 s. 21(1)(d), (e). On plans that create new units (reference plans), PINs and related data may be shown in the schedule instead of the title [PRACTICE, Examiner of Surveys memo EM199301] https://www.ontario.ca/land-registration/em199301-pins-plans-registration-or-deposit
- **Systems and agencies.** Teraview and OnLand are the electronic registration channels named in ministry bulletins (https://www.ontario.ca/land-registration/2023-01-plan-filing-update, https://www.ontario.ca/land-registration/eplans-and-lt-applications). The Examiner of Surveys (Land Registration Services Branch) pre-approves plans. POLARIS and Teranet were not discussed in any source read [VERIFY].
- **Division numbers (verified from O. Reg. 549/20 Registry Divisions and O. Reg. 550/20 Land Titles Divisions).** Toronto 66, York Region 65 (Aurora/Newmarket), Peel 43, Halton 20, Durham 40, Wentworth (Hamilton) 62, Ottawa-Carleton 4, Simcoe 51, Waterloo 58, Middlesex 33, Niagara North 30, Niagara South 59. The user's guess "65 = York" is correct. A 2025 Examiner assignments excerpt lists Toronto as "64 & 66" (search excerpt only) [VERIFY the role of 64]. Sources: https://www.ontario.ca/laws/regulation/r20550 , https://www.ontario.ca/laws/regulation/r20549 , https://www.ontario.ca/land-registration/2023-01-plan-filing-update (Appendix B lists LRO 66 Toronto, 65 York Region, 43 Peel, etc.).
- **Plan number formation.**
  - Plans of subdivision: "numbered consecutively in order of receipt in a separate series of numbers and each number shall incorporate, as a prefix, the number of the land titles division followed by 'M-'" [LAW] O. Reg. 43/96 s. 27(1). Examples: 66M-2589 (a 2023 Toronto subdivision, City of Toronto staff report https://www.toronto.ca/legdocs/mmis/2024/sc/bgrd/backgroundfile-249560.pdf), 66M-2530, 66M-2473, 65M-4207 and 58M-series (search excerpts) [PRACTICE].
  - Reference plans: "each number shall incorporate, as a prefix, the number of the registry or land titles division followed by 'R'" [LAW] s. 21(3). Examples: 66R-22829 (seen on a real plan), 66R-29633 (search excerpt).
  - A combined registry and land titles office may number in one series [LAW] s. 21(4).
- **M-plan vs R-plan.** An M-plan is a plan of subdivision creating lots, blocks and streets, registered after Planning Act final approval (Planning Act s. 51(58), (60)). An R-plan (reference plan) is a deposited plan that describes parcels as numbered "PART"s to support conveyances and easements; it creates no subdivision under the Planning Act [LAW] O. Reg. 43/96 ss. 10(2)(c), 17 to 20. Units on a plan of subdivision must not be called "Part" (s. 10(2)(c)) and must be numbered consecutively from 1 (s. 10(1)); no vincula (s. 10(3)); must not be called "parcel" or "unit" (s. 10(2)(b), (d)).
- **Ownership of streets.** The owner's certificate dedicates "The streets and street widenings and lanes are dedicated as public highways." (Form 9 dedication paragraph, quoted in ministry bulletin 2008-06). The bulletin says the dedication wording should not be extended to words like "walkways". https://www.ontario.ca/land-registration/2008-06-dedication-land-public-highway-plan-subdivision . A 1987 bulletin gives an acceptable modified form: "2. The streets and street widenings and lanes are hereby dedicated to the Corporation of the City of [ ] as public highways." https://www.ontario.ca/land-registration/87007-plans-subdivision-ownership-roads-owners-certificate

## 3. Draft plan of subdivision

### 3.1 Planning Act s. 51(17), verbatim (current consolidation, includes clause f.1)

> (17) The applicant shall provide the approval authority with the prescribed information and material and as many copies as may be required by the approval authority of a draft plan of the proposed subdivision drawn to scale and showing,
> (a) the boundaries of the land proposed to be subdivided, certified by an Ontario land surveyor;
> (b) the locations, widths and names of the proposed highways within the proposed subdivision and of existing highways on which the proposed subdivision abuts;
> (c) on a small key plan, on a scale of not less than one centimetre to 100 metres, all of the land adjacent to the proposed subdivision that is owned by the applicant or in which the applicant has an interest, every subdivision adjacent to the proposed subdivision and the relationship of the boundaries of the land to be subdivided to the boundaries of the township lot or other original grant of which the land forms the whole or part;
> (d) the purpose for which the proposed lots are to be used;
> (e) the existing uses of all adjoining lands;
> (f) the approximate dimensions and layout of the proposed lots;
> (f.1) if any affordable housing units are being proposed, the shape and dimensions of each proposed affordable housing unit and the approximate location of each proposed affordable housing unit in relation to other proposed residential units;
> (g) natural and artificial features such as buildings or other structures or installations, railways, highways, watercourses, drainage ditches, wetlands and wooded areas within or adjacent to the land proposed to be subdivided;
> (h) the availability and nature of domestic water supplies;
> (i) the nature and porosity of the soil;
> (j) existing contours or elevations as may be required to determine the grade of the highways and the drainage of the land proposed to be subdivided;
> (k) the municipal services available or to be available to the land proposed to be subdivided; and
> (l) the nature and extent of any restrictions affecting the land proposed to be subdivided, including restrictive covenants or easements.

Source: https://www.ontario.ca/laws/statute/90p13 (s. 51(17); amendments 1994 c.23 s.30, 1996 c.4 s.28(3), 2016 c.25 Sched. 4 s.8(1)). Related: s. 51(16) "An owner of land or the owner's agent duly authorized in writing may apply"; s. 51(18) approval authority may require other information if the official plan so provides; s. 51(25) conditions, including dedication of highways (b), widenings (c), agreements (d); s. 51(57) after draft approval the person may lay out the plan "certified by an Ontario land surveyor"; s. 51(58) final approval; s. 51(59) approval may be withdrawn if not registered within 30 days; s. 51(60) duplicate(s) for the approval authority, on which the land registrar endorses "a certificate showing the number of the plan and the date when the plan was registered".

The "key plan scale not less than one centimetre to 100 metres" is 1:10,000 or larger (1 cm : 100 m = 1:10,000). [ASSUMPTION: this arithmetic is mine.]

### 3.2 O. Reg. 544/06 Schedule 1 (prescribed information)

Read verbatim from https://www.ontario.ca/laws/regulation/060544 . Items that affect the drawing:

- s. 1: owner and agent name, address, telephone, email; s. 2 date; s. 3 description of subject land "municipality, or the geographic township in unorganized territory, concession and lot numbers, reference plan and part numbers, and street names and numbers"; ss. 4, 5 easements and restrictive covenants.
- s. 7: "The total number of lots or blocks shown on the draft plan, and the number of lots or blocks shown on the draft plan for each of the following uses": 1 Detached residential, 2 Semi-detached residential, 3 Multiple attached residential, 4 Apartment residential, 5 Seasonal residential, 6 Mobile home, 7 Other residential, 8 Commercial, 9 Industrial, 10 Institutional, 11 Park or open space, 12 Roads, 13 Other.
- s. 8: total units or dwellings, per use (except 11 and 12). s. 9: "In hectares, the total area of land shown on the draft plan, and the area of land shown on the draft plan for each of the uses". s. 10: units per hectare per use. s. 11: parking spaces. s. 13: description if a use is "other residential", "institutional" or "other".
- s. 30: owner's written authorization if applicant is not the owner. s. 30.1 public consultation strategy. s. 31: applicant's affidavit or sworn declaration that the information is accurate.
- Note: the regulation does not prescribe a sheet size, scale, title block or certificate wording for the draft plan. Those are municipal practice.

### 3.3 Certificates on a draft plan (common wording)

- **Surveyor's certificate on a draft plan.** The statute requires the boundaries to be "certified by an Ontario land surveyor" [LAW] s. 51(17)(a). AOLS guidance (search-result excerpt of the AOLS Interpretive Guide) says a member should sign a draft plan certificate only where "the boundaries of the lands to be subdivided and their relationship to the adjacent lands are correctly shown", with "correctly" meaning sufficiently accurate for the draft plan's purposes. Ottawa draft plans use the fuller "accurately and correctly shown" form [PRACTICE, excerpt only, [VERIFY] against https://www.aols.org/site_files/content/pages/guides/2022-11-08-interpretive-guide-approved-by-council.pdf and any municipal template].
- **Owner's authorization on a draft plan.** Typical practice (Oakville, Markham, Pickering, Scugog, Niagara-on-the-Lake examples in search excerpts): the owner authorizes a named firm "to prepare and submit this draft plan of subdivision to the [municipality] for approval". Signature, name, date. No statutory wording [PRACTICE, [VERIFY]].
- **Approval certificates.** City of Toronto requires a "Draft Approval Certificate" on each draft plan at time of application and a "Final Approval Certificate" on each plan submitted for registration, plus owner name/signature/date and OLS name/signature/date [PRACTICE, read directly] https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/application-support-material-terms-of-reference/ (section "Draft Plan of Subdivision, Effective July 8, 2026"). Certificate wording is not on that page [VERIFY].
- **Ottawa and Brampton [RESOLVED Dec 2026].** The Ottawa ToR asks for "the correct signature block" without giving wording, and says the plan is not valid unless it is "an embossed original copy issued by an Ontario Land Surveyor" (p. 2); the "accurately and correctly shown" wording above therefore stays unconfirmed. Brampton asks for "the applicants' certificate" on the draft plan and an OLS certification of the boundaries, again without wording (Draft Drawing Standards p. 1), plus a separate Surveyor's Certificate lot table for subdivision and condominium files (see the section at the end).

### 3.4 Toronto Terms of Reference for the draft plan (read directly, effective July 8, 2026)

- Show the S. 51(17) items; legal address and legal description; "proposal reserves" on proposed highways.
- Recommended datum: "NAD 83 CSRS datum definition with coordinates expressed in 3-degree Modified Transverse Mercator projection", with coordinates "for, at minimum, the 4 main corners of the property and listed in tabular form".
- Key plan per s. 51(17)(c).
- Boundary plan of survey (a separate submission): drawn to a standard metric scale (1:100, 1:200, 1:500), stamped and initialled by an OLS.
- The City's engineering survey standards define Toronto's MTM Zone 10: longitude of origin minus 79.5, false easting 304800 m, scale 0.9999 (https://www.toronto.ca/wp-content/uploads/2024/06/8f25-ecs-specs-surveys-engsrv-survey-standards-for-consultatns-May2024.pdf). The City's application checklist lists "Draft Plan of Subdivision" as a required item for SUB applications (https://www.toronto.ca/wp-content/uploads/2025/02/9491-city-planning-application-checklist.pdf).

### 3.5 Real draft plan observations

Two City of Toronto staff-report attachments were rendered and inspected (extracts only, not full sheets):

- Block-based urban plan (https://www.toronto.ca/legdocs/mmis/2026/ph/bgrd/backgroundfile-288871.pdf , attachment 3): blocks labelled `BLOCK 03` over `(0.50 ha - 1.26ac)` (hectares and acres on one label), street names in bold caps along the street centre, widths printed as plain metres (`40.0`, `30.0`, `20.0`), dedicated pedestrian blocks labelled by name (`PEDESTRIAN ACCESS BLOCK 21`), blocks owned by others hatched and labelled "OWNED BY OTHERS (NOT SUBJECT TO APPLICATION)", north arrow with plan name. Not a complete sheet.
- Small infill plan (https://www.toronto.ca/legdocs/mmis/2017/ny/bgrd/backgroundfile-99334.pdf): bold dash-dot boundary of the subdivision, block labels with use and area (`BLOCK 1 TOWNHOUSES / APARTMENTS 0.838 ha`, `BLOCK 3 PRIVATE ROAD 0.201 ha`), context base map in light grey, title strip along the left side.

### 3.6 Reserves, widenings, daylight triangles

- **0.3 m reserves.** Not defined in the Planning Act text read. Appear as draft-approval conditions. Toronto condition wording: "The owner shall convey to the City all 0.3 metre (one foot) reserves shown on the plan of subdivision." (https://www.toronto.ca/legdocs/mmis/2024/sc/bgrd/backgroundfile-244243.pdf ) and "The Owner shall be required to convey to the City all 0.3 metre (one foot), if any, reserves shown on the plan." (https://www.toronto.ca/legdocs/mmis/2025/ny/bgrd/backgroundfile-253685.pdf ). Another Toronto condition says an existing 0.30 m reserve inside a proposed widening must be lifted before registration. On a real 66R plan a block is labelled `BLOCK B 0.30 RESERVE` [PRACTICE]. Registry Act s. 78(3) and LTA s. 151(2) refer to "any land designated as a reserve that is conveyed to the corporation of the municipality" [LAW].
- **Road widenings and corner roundings.** Toronto condition: "The Owner shall dedicate all roads, corner roundings and road widenings shown on the plan." (https://www.toronto.ca/legdocs/mmis/2024/te/bgrd/backgroundfile-244461.pdf ). Planning Act s. 51(25)(c) allows a widening condition. "Corner rounding" is the Toronto term; other municipalities say "daylighting triangle" or "sight triangle" (search excerpts only, term usage [VERIFY]). [RESOLVED Dec 2026 in part] Hamilton's site plan requirements use "daylight triangles" for right-of-way widening areas and "visibility triangles" for driveway sight lines, as two different things (Hamilton p. 6 and 7).
- **Labelling.** No regulation text. [PRACTICE]: show as narrow blocks along street limits, labelled "0.3 m RESERVE", with block number if numbered as a block on the plan; widenings as blocks or as "WIDENING" labels with width in metres; corner roundings as small tinted triangles with the leg lengths (e.g. 5.0 x 5.0). Mark these as [ASSUMPTION] for the tool.

### 3.7 Typical sheet content and layout [PRACTICE]

Municipal examples examined (excerpts only, hosts blocked): Ottawa, Oakville, Mississauga, Markham, Pickering, Brampton. Common to all: plan body at a metric scale, key plan, north arrow, legend, notes, land use schedule table, owner's authorization and surveyor's certificate blocks, title ("Draft Plan of Subdivision of Part of Lot x, Concession y, Geographic Township of z, Town/City of ..."), preparer title block with date and revisions. Scales: 1:500 or 1:1000 on a large sheet is typical (West Lincoln requires 1:1000 per search excerpt; Toronto boundary plans 1:100 to 1:500). Ottawa form: CAD in AutoCAD or MicroStation, metric, labelled reference bearing, signed by the property owner; [RESOLVED Dec 2026] the Ottawa ToR (p. 2) says "referenced to the Horizontal and Vertical Control Network" and that, if possible, the plan is georeferenced "in grid format ie. co-ordinated in MTM zone 9, NAD83". Brampton: [RESOLVED Dec 2026, corrected] the "preferably 24\" x 36\" (Architectural D size) landscape print format" and UTM Zone 17 NAD83 georeferencing sit in Brampton's GIS Requirement, which applies to Official Plan Amendment, Zoning By-law Amendment and Site Plan applications, not to subdivision; Brampton's draft plan section prescribes no sheet size or scale. Sheet size is not regulated for draft plans.

## 4. Registered plan of subdivision (M-plan)

### 4.1 Legal requirements (all read directly)

Sheet and format

- Hard copy: rectangular, not more than 915 x 1500 mm and not less than 216 x 356 mm; translucent linen or durable plastic; drawn to a drafting standard permitting legible copies; one sheet only (except condominium and strata plans); no copyright-restriction notes [LAW] O. Reg. 43/96 s. 9(1). Drawn and signed in black adhesion-type ink; not coloured; only handwriting is signatures and dates [LAW] O. Reg. 216/10 s. 17.
- Electronic (Part XIII, Land Titles plans of subdivision and reference plans): produced directly from CAD at the intended plot size; PDF; same size limits "regardless of orientation"; "depict all features in black on a white background"; "a straight margin line placed 15 millimetres inside and parallel to the outside edge"; "intended plot size" includes the 15 mm margin [LAW] s. 68, 71(1). No colour [LAW] O. Reg. 216/10 s. 17.1(b).
- **Plot-size note (from 2027-01-01 for all s. 9 plans, already in force for Part XIII plans via s. 71(1)(g)).** Below the scale bar: "The intended plot size of this plan is __mm in width by __mm in height when plotted at a scale of 1:__ ." [LAW] O. Reg. 254/26 s. 1, 43/96 s. 71(1)(g).

Registration space

- A plan of subdivision submitted for registration under Part XIII "shall have a 110 millimetre high by 160 millimetre wide blank space located at the upper right corner of the plan reserved for the placement of the certificate of registration", "enclosed by the plan margin on the upper and right sides and by the certificate border on the lower and left sides" [LAW] s. 81. "Certificate border" means "the solid lines enclosing the space reserved" (s. 68).
- Hard copy: "a certificate of registration in the prescribed form shall be included on the plan in the upper right corner" [LAW] s. 13. Examiner of surveys approval and date "in the prescribed form near the upper right corner" if approval is required [LAW] ss. 6(3), 6(8), 12.

Certificates and notes on the plan

- Surveyor's certificate in the prescribed form [LAW] s. 9(2) (hard copy) and s. 74(1) (electronic). An electronic surveyor's certificate "has the same effect for all purposes as a certificate on a plan that is physically signed by a surveyor" (s. 74(2)).
- Statement immediately below the surveyor's certificate: "This plan of survey relates to AOLS Plan Submission Form Number _____." (English or French) [LAW] ss. 4.1 and 75. The AOLS form is an association-issued numbered form (https://ontario.ca/land-registration/em199508-aols-plan-submission-form , AOLS fee and by-law details in search excerpts [VERIFY]).
- Owner's certificate of every owner, in the prescribed form; corporate owners: signed by officers with authority to bind, "include a statement that the signing officers have the authority to bind the corporation" [LAW] s. 24(a); electronic equivalent s. 82. Dedication sentence: see section 2.
- "in a conspicuous place beneath or adjacent to the certificate of registration, a note in the prescribed form that relates the land included in the plan to the whole or part of the land described in the existing underlying property identifiers" [LAW] s. 24(b).
- "in a conspicuous place either below or to the left of the certificate of registration, a note in the prescribed form setting out the subdivision units that are subject to an easement, together with the registration number of the applicable instrument for the easement" [LAW] s. 24(c).
- Plan Document (separate instrument) registered immediately before the plan (s. 25(1)(a), 82(3)); registrar places the Plan Document registration number and certificate of registration on the plan (ss. 27(2), 84).
- Plan Planning Act approval: the approval authority approves the final plan (Planning Act s. 51(58)); the Examiner or registrar may require the Minister's consent to be indicated on the plan [LAW] 43/96 s. 9(7). The wording of the municipal approval certificate is not prescribed in the text read [VERIFY].
- A plan "shall not contain information describing the purpose for which any portion of the land on the plan is intended to be used" except as required by an Act [LAW] s. 11. So a registered M-plan carries no land-use labels, unlike a draft plan.
- No "purpose" or zoning text; units numbered consecutively from 1; unique designations (s. 10).

Survey content (O. Reg. 216/10, all [LAW])

- s. 18(1): easements and rights of way; bearing and length of each straight limit (schedule form allowed if no space, s. 18(2)); radius, arc length, chord length and chord bearing of each curved limit; perpendicular or radial widths of streets where limits are parallel or concentric; straight-line distance and bearing between street-limit intersection points and curve data of intersection curves; cul-de-sac radial centre; "an accurately plotted simple north point"; "the scale, expressed in numerical form, to which the plan is drawn and a scale bar clearly identified as representing either feet or metres"; survey evidence found; source of any set distance or direction; data to calculate closure; name of the holder of the certificate of authorization.
- s. 18(1)(i): if integrated with a coordinate system: "a table containing the coordinates of at least two monumented points", "a note stating that the coordinates cannot, in themselves, be used to re-establish the corners or boundaries shown on the plan", "a note stating that the coordinates comply with subsection 14 (2)", "a note stating the source from which the coordinates were derived and specifying the map projection, zone, datum and if applicable, adjustment epoch". Section 14(2): accuracy at 95 percent confidence "0.05 metres in urban areas; 0.2 metres in rural areas; or one metre in remote areas". This resolves the user's phrase: the plan states compliance with s. 14(2) of O. Reg. 216/10 (not 10(2)); the "urban accuracy" wording itself is common practice [VERIFY exact phrasing].
- s. 14(1): surveys for plans to be registered or deposited must be integrated with a coordinate system. s. 31 to 35: NAD83 (Original) or NAD83 (CSRS); UTM zones 15 to 18 (central meridians 93, 87, 81, 75 W; scale 0.9996; false easting 500,000) or MTM zones 8 to 17 (3 degree zones; scale 0.9999; false easting 304,800).
- s. 19: distances in metres (or feet). Mandatory bold note in a conspicuous position: distances and coordinates "are in metres and can be converted to feet by dividing by 0.3048". If integrated: a note that distances "are ground and can be converted to grid by multiplying by the stated combined scale factor" (or are grid and can be converted to ground by dividing).
- s. 20: "The origin of the bearings shall be noted on a plan." Grid bearings from control: note must say bearings "are grid bearings and are referred to the stated map projection, zone, datum and if applicable adjustment epoch". Other origins have their own notes (s. 20(2), (3)).
- s. 21: "light, broken or unbroken, lines of uniform width" for existing limits, adjoining units, identifying numbers; PINs of land surveyed and adjoining. s. 22: boundaries of the surveyed land and limits of new units "by solid lines of uniform width significantly heavier than the lines mentioned in section 21", with identifying numbers.
- s. 23: where a measurement differs from a prior plan, show the measured value and the prior value with its source and a rotation note or table.
- s. 24: only boundary-related topography on a registered plan.
- s. 25, 26: stopped-up highway references; confirmed boundary references.
- s. 27: title must include existing unit designations, geographic township (if any, "except in the case of patented land within a registered plan"), and "the name of the local municipality and of the upper-tier municipality where the land was situate on the day the plan was signed" [LAW]. Where new units are created, these may go in "a schedule near the upper right corner" (s. 27(2)).
- s. 16: the word "survey" may not be used in a plan title unless the plan is from a survey.

Monuments (O. Reg. 525/91, [LAW])

- Types and letter codes: concrete pin CP; cut cross CC; iron bar IB; plastic bar PB; rock bar RB; rock plug RPL; rock post RP; short standard iron bar SSIB; standard iron bar SIB (s. 3(1) table). Dimensions: s. 1(1) (iron bar 15 mm square, 15 cm min; SSIB 25 mm square, 60 cm; SIB 25 mm square, 120 cm; cut cross 75 mm; etc.).
- Planted monuments shown by a prescribed symbol plus the letters; found monuments by a symbol plus letters plus the identification stamped on the monument or the name of the surveyor who planted it (s. 3(1), (2)). The symbol glyphs did not survive text extraction. On the real 66R plan inspected, the legend shows a solid square for "SURVEY MONUMENT FOUND" and a solid circle-type mark for "SURVEY MONUMENT SET" [VERIFY glyphs against s. 3 of the regulation image and the AOLS legend].
- Subdivision surveys (s. 5): every exterior corner and angle, every street-intersection angle, start and end of every curve, and every street boundary angle "by a cut cross, rock bar, rock post, rock plug or standard iron bar"; every unit corner by a monument from s. 2(1); monuments not more than 150 m apart. If space is short and monuments are all one type, a bold statement may list them on the face (s. 5(5)).

Numbering and distribution: M-series numbering (s. 27(1)); registrar completes the registration certificate; copies to AOLS, the municipal clerk, the Minister of Municipal Affairs and Housing (s. 27(3), 85).

Pre-approval and electronic submission: Part XIII plans go to the land registrar for approval before submission (s. 73), the registrar gives an approval number; examiner approval where required (s. 6). ServiceOntario made email pre-approval of all plan types mandatory in 2020 (https://www.ontario.ca/land-registration/2020-02-plan-approval-and-filing). ePlans via Teraview exist for Land Titles reference plans; the subdivision registration option was marked "not available" in the guide excerpt found [VERIFY]. From 2027-01-01 a new digital paper-plan route is planned (Teraview/OnLand bulletin excerpts) [VERIFY].

### 4.2 Real M-plan appearance [PRACTICE, from search excerpts]

- Title block heading: `PLAN OF SUBDIVISION OF PART OF LOT 26 CONCESSION 4 ...` (Ottawa plan; Part of Lots, Concession, Geographic Township of ..., City/Town of ..., Regional Municipality of ...).
- Certificates in a column: Owner's Certificate, Surveyor's Certificate, a "Representative for Land Registrar"/approval line, the land registrar's registration certificate with blanks for time and date and "I certify that this plan is registered in the Land Registry Office for the Land Titles Division of ..." (excerpt, partial) [VERIFY wording].
- Notes: bearings are grid bearings derived from control points, UTM Zone 17 NAD83 (Original) or (CSRS), combined scale factor of the form 0.9998835 or 0.999586; Ottawa plans use MTM Zone 9 with factor about 0.999946 (search excerpts).
- Surveyor's certificate wording (verified on a real 66R plan, 2008, Toronto): see section 5.3. Same two-paragraph form appears on Ottawa subdivision plans; the minister memo EM2008-02 reproduces the same form with example date wording: `Surveyor's Certificate / I certify that: / This survey and plan are correct in accordance with the Surveys Act, the Surveyors Act and the Land Titles Act and the regulations made under them. / The plan was completed on the 10th day of January, 2006. / Date signed: ... Signature: ... Ontario Land Surveyor` (https://www.ontario.ca/land-registration/em2008-02-certificate-surveyor-ltcq-ltplus).

## 5. Reference plan (R-plan)

### 5.1 Purpose

Deposited plan describing land as numbered "PARTs" for conveyances, easements and descriptions; may be compiled only with Examiner approval (s. 19(2)) [LAW] O. Reg. 43/96 ss. 17 to 21. Deposited, not registered; numbered `<division>R-<n>`.

### 5.2 Requirements [LAW unless noted]

For plans executed before 2027-01-01 (s. 20(1)):

- Parts "consecutively numbered parts beginning with the number 1" preceded by "PART" or "PARTIE"; each portion of an existing easement included in a new unit shown as a separate part.
- Receipt (prescribed form) in the upper right corner; requisition for deposit immediately below or adjacent, signed by the depositor; a schedule in the prescribed form "beneath or adjacent to" them relating parts to existing subdivision units and instrument numbers or PINs, to the land identified by the PIN (whole or part), to new abstract-index headings if any, and to the perpendicular or radial width of compiled easement parts; a list of parts subject to easements and the instrument numbers; a statement under each PIN whether the parts are the whole or part of the PIN's land.

For plans executed on or after 2027-01-01 (O. Reg. 254/26, new s. 20(1.1), s. 80(d)):

- 15 mm straight margin line inside the outer edge.
- A blank space 110 mm high by 85 mm wide at the upper right corner for the certificate of deposit, bounded by the plan margin on the upper and right sides and by the certificate border on the lower and left sides.
- The schedule "in a conspicuous place beneath or adjacent to" that space, the easement list, the PIN statements, and "immediately below the Plan Schedule, the statement, 'Land in this plan is in Land Registry Office No.' followed by the applicable Land Registry Office number."
- The requisition and receipt are replaced by the registrar's certificate of deposit (new s. 21(5.1)).
- Electronic reference plans (Part XIII, LTA) already use the 110 x 85 mm box (s. 77, 80), 15 mm margin, PDF, black on white, plot-size note, AOLS form number statement.
- Wholly or partially compiled plans need a surveyor's certificate; partially compiled plans need a note naming the sources (s. 19(3), (4)); compiled easement plans carry a "compiled easement plan" heading in the title (s. 19(5)(e)).

### 5.3 Real example inspected

A 66R plan from 2008 (City of Toronto, https://www.toronto.ca/legdocs/mmis/2009/gm/bgrd/backgroundfile-18847.pdf), sheet about 560 x 830 mm portrait. Layout:

- Top right block: left cell `I REQUIRE THIS PLAN TO BE DEPOSITED UNDER THE LAND TITLES ACT. DATE ____ [signature line, OLS]`; right cell `PLAN 66R-____ RECEIVED AND DEPOSITED DATE ____ LAND REGISTRAR FOR THE LAND TITLES DIVISION OF THE TORONTO REGISTRY OFFICE (No. 66)`.
- Below it a `SCHEDULE` table with columns `PART | PLAN | LOT | P.I.N. | AREA (m2)`, rows for parts 1 to 7, e.g. `PART OF 17`, `PART OF 07488-0192 (LT)`, areas to one decimal (95.9, 70.8, 149.5 ...); a note under it: `NOTE: PARTS 6 & 7 SUBJECT TO EASEMENT AS SET OUT IN INST. No. ...`.
- Title: `PLAN OF SURVEY OF / PART of LOT 7 / REGISTERED PLAN 3939 / AND PART of LOT 17 / REGISTERED PLAN 789 / CITY OF TORONTO / FORMERLY CITY OF ETOBICOKE`, then a scale bar (0 to 24 m) labelled `SCALE: 1:300`, then `METRIC DISTANCES SHOWN ARE IN METRES AND CAN BE CONVERTED TO FEET BY DIVIDING BY 0.3048.`
- Right column: a detail inset ("DETAIL 'A' NOT TO SCALE"), a LEGEND table of `symbol | DENOTES ...` plus short codes for found/set monuments and every source plan (`P1 DENOTES PLAN 66R-22829`, `MEAS DENOTES MEASURED`, `WIT DENOTES WITNESS`, `OU DENOTES ORIGIN UNKNOWN`, `NI DENOTES NOT IDENTIFIED`, `IT DENOTES IRON PIPE`, `CLF DENOTES CHAINLINK FENCE`), a note `THIS IS AN INTEGRATED SURVEY PLAN`, the bearing note, control-monument coordinate table (point ID, easting, northing), the combined-scale-factor note, and the surveyor's certificate with date line and OLS signature block.
- Bottom right: municipal title block (firm, job number, plan number, project address, drawn/checked/date).
- Body: parts shaded by heavy outlines with bold `PART n` labels, bearings with `(P1 & MEAS)`-style source tags, distances to two decimals, PINs in bold italic `(LT)`, lots with spaced letter labels, a plan margin all around.
- Certificate text (verbatim from the plan): `SURVEYOR'S CERTIFICATE / I CERTIFY THAT: / 1. THIS SURVEY AND PLAN ARE CORRECT AND IN ACCORDANCE WITH THE SURVEYS ACT, THE SURVEYORS ACT AND THE LAND TITLES ACT AND THE REGULATIONS MADE UNDER THEM. / 2. THE SURVEY WAS COMPLETED ON THE 14th DAY OF APRIL 2008.`
- Bearing and scale notes (verbatim, 2008 NAD27 era, so datum text is outdated): `BEARINGS HEREON ARE GRID BEARINGS AND ARE DERIVED FROM THE HORIZONTAL CONTROL MONUMENTS AS LISTED IN THE FOLLOWING TABLE ... AND ARE REFERRED TO THE CENTRAL MERIDIAN 79 30' W LONGITUDE ZONE 10, ONTARIO COORDINATE SYSTEM, NAD 27 (1974 ADJUSTMENT).` and `DISTANCES SHOWN ON THIS PLAN ARE ADJUSTED GROUND DISTANCES AND CAN BE USED TO COMPUTE GRID DISTANCES BY MULTIPLYING BY THE COMBINED SCALE FACTOR OF 0.999882.`

Today's layouts differ: the receipt and requisition are gone, the top right is a 110 x 85 mm blank for the certificate of deposit, and the 15 mm margin is mandatory.

## 6. Plans of survey generally (symbols and notes only)

- Surveyor's real property report: s. 28 to 30 of O. Reg. 216/10 (plan plus written report). Monuments at the front corners per O. Reg. 525/91 s. 8.
- Source tags on dimensions: bearings and distances carry a source in brackets, e.g. `(P1)`, `(MEAS)`, `(P1 & MEAS)`, `(SET)`, `(RP)`, `(P2, P3 & MEAS)`; the legend defines `P1`, `P2` and so on as prior plans with the surveyor and date. This satisfies s. 18(1)(j), (l) and s. 23 [PRACTICE, real plan].
- Other legend codes seen in real plans: IB, SIB, SSIB, CC, CP, RB, `WIT`, `OU`, `NI`, `FNE`, `MEAS` [PRACTICE; letter codes for monuments are [LAW] O. Reg. 525/91 s. 3].
- Heavy outline parts, light adjoining lines, dashed lines for easements, `x` fence lines, building footprints with offsets: practice.

## 7. CAD and drafting standards found

No AOLS or Surveyor General published text-height or line-weight standard for plans was found (AOLS pages blocked). The regulation only fixes line hierarchy (s. 21 light lines, s. 22 significantly heavier boundary lines), black ink, 15 mm margin and legibility on copies.

Municipal digital standards found (search excerpts unless noted):

- City of Toronto Engineering and Construction Services CADD Specification Manual (read directly, https://www.toronto.ca/wp-content/uploads/2022/01/8d0e-ecs-specs-cadd-CADD-Specification-Manual.pdf): all text uppercase, north arrow on every drawing in the top right of the plan view, a legend on every drawing, text parallel to the sheet; MicroStation weight to metric width table (wt0 0.13 mm, wt1 0.18, wt3 0.25, wt4 0.30, wt7 0.45, wt10 0.70, wt12 1.00, wt15 1.50, wt20 3.00); recommended full-size plot weights 0.13, 0.18, 0.25, 0.35, 0.50, 0.70, 1.50 mm; fonts Segoe UI Light for existing features and Arial for proposed. This is for capital-works drawings, not plans of subdivision. Use only as an analogue.
- Kitchener: level-based symbology; files named with the plan series prefix `58M-` (excerpt) [VERIFY].
- Muskoka: layers such as `SP-BOUNDARY_LINE`, `CENTRELINE`, `LOT_TXT`, `ROAD_TXT`, `PHASE_TXT`; text insertion point inside its lot or block (excerpt).
- Richmond Hill Division F: numbered layers for draft-approved M-plans, one for subdivision unit boundary linework and one for unit numbers and road names (excerpt).
- London, Middlesex: single AutoCAD .dwg, one layer per feature class, georeferenced NAD83 UTM Zone 17N (excerpt). Vaughan: georeferenced CAD in UTM NAD83 Zone 17 (excerpt). Ottawa: AutoCAD or MicroStation, metric, reference bearing labelled [RESOLVED Dec 2026, ToR p. 2]. Brampton: MicroStation DGN or AutoCAD DWG 2D, UTM Zone 17 NAD83, metres at 1:1, City level structure in an Appendix A that was not supplied, for OPA, ZBA and site plan files only [RESOLVED Dec 2026].

## 8. Reproduction specification

Dimensions are mm at plot size. All sizes below marked [ASSUMPTION] are design recommendations, not sourced rules.

### 8.1 Common styling [ASSUMPTION unless tagged]

- Colour: registered plans and reference plans must be black on white [LAW] (216/10 s. 17(1)(f), 17.1(b); 43/96 s. 71(1)(d)). Draft plans may use light colour or grey tints [PRACTICE]; the tool should offer a "registration style" that is strictly black and white.
- Line hierarchy [LAW for the relative rule: s. 21 light uniform lines, s. 22 significantly heavier boundary lines]:
  - Boundary of the subdivided land: 0.70 mm solid (draft plans often dash-dot, 0.5 to 0.7).
  - New lot, block and street limits: 0.50 mm solid.
  - Existing lines, adjoining lots, source plan limits: 0.18 to 0.25 mm solid.
  - Easements: 0.25 mm dashed. Centrelines: 0.18 mm long-dash dot. Reserves 0.3 m: draw as a 0.35 mm strip, tint or hatch in draft only.
  - Plan margin line and certificate border: 0.50 mm solid (margin line is mandatory at 15 mm inset for reference plans and Part XIII plans).
- Text heights (plot size): lot and block numbers 3.5 to 5.0, street names 3.5 to 5.0 caps with letter spacing, bearings and distances 2.0 to 2.5 along the line (readable but not touching), curve table 2.0, notes 2.0 to 2.5, certificate text 2.0, headings 3.5, title 5.0 to 7.0. Minimum 1.8 for anything. Single sans or simple roman font, all caps for notes (Toronto CADD uses all caps).
- Bearings: `N 17 45' 20" W` style, quadrant bearings as written on real plans; distances to two decimals; angles to the nearest 5 seconds or 10 seconds as input data.
- Units: metres. Add the bold metric note. Areas on registered plans in m2 or ha as appropriate; draft plans usually ha (with acres in Toronto's example).
- North arrow: simple north point [LAW s. 18(1)(g)]. Bearing origin note [LAW s. 20].

### 8.2 Draft plan of subdivision sheet (ASCII, [PRACTICE + ASSUMPTION])

Landscape, e.g. 914 x 610 mm (ARCH E) or 841 x 594 mm (A1); scale 1:500 or 1:1000; border 10 mm.

```
+--------------------------------------------------------------------------------------------+
| DRAFT PLAN OF SUBDIVISION OF PART OF LOT __ CONC __, GEOGRAPHIC TWP OF __, CITY OF __      |
|                                                                   +----------------------+ |
| +----------------------------------------------------------+      | KEY PLAN (>=1:10,000)| |
| |                                                          |      |  site, owned adjacent|
| |                                                          |      |  land, adjacent subs,|
| |                                                          |      |  lot/concession lines|
| |                  PLAN BODY                               |      +----------------------+ |
| |   proposed streets (name, width m), lots 1..n,           |      | LEGEND               | |
| |   blocks (use + area ha), 0.3 m reserves, widenings,     |      | line types, symbols  | |
| |   daylight triangles, existing features, contours,       |      +----------------------+ |
| |   easements, adjacent uses labelled, N arrow, scale bar  |      | LAND USE SCHEDULE    | |
| |                                                          |      | Use | Lots/Blks | Units|
| |                                                          |      |     | Area ha | %    | |
| +----------------------------------------------------------+      | Total                | |
|                                                                   +----------------------+ |
| NOTES (datum, bearing ref, services, soils, supply, units)         | OWNER'S AUTHORIZATION| |
| SCHEDULE OF EXISTING USES OF ADJOINING LANDS                       | SURVEYOR'S CERT.     | |
|                                                                    | DRAFT APPROVAL CERT. | |
|                                                                    +----------------------+ |
|                                                                    | TITLE BLOCK: preparer| |
|                                                                    | date, revisions, file| |
+--------------------------------------------------------------------------------------------+
```

Land use schedule columns [PRACTICE, categories from O. Reg. 544/06 Sched. 1 s. 7 to 10]: `LAND USE | LOTS/BLOCKS (numbers) | NO. OF LOTS/BLOCKS | UNITS | AREA (ha) | % OF TOTAL | UNITS/ha`. Rows: Detached residential, Semi-detached, Multiple attached (townhouse), Apartment, Commercial, Institutional, Park or open space, Roads (street, widenings, 0.3 m reserves), Other (stormwater, walkways), Total. Show total area in hectares [LAW s. 9]. "% of total" is common practice only [VERIFY with a full sample].

Draft plan mandatory checklist:

| Item | Source |
|---|---|
| Drawn to scale | Planning Act s. 51(17) |
| Boundaries certified by OLS | s. 51(17)(a); surveyor's certificate block |
| Locations, widths, names of proposed and abutting highways | s. 51(17)(b) |
| Key plan with adjacent owned land, adjacent subdivisions, township lot relationship, scale not less than 1 cm to 100 m | s. 51(17)(c) |
| Purpose of proposed lots | s. 51(17)(d) |
| Existing uses of adjoining lands | s. 51(17)(e) |
| Approximate lot dimensions and layout | s. 51(17)(f) |
| Affordable housing units if proposed | s. 51(17)(f.1) |
| Natural and artificial features within and adjacent | s. 51(17)(g) |
| Water supply, soil nature and porosity, contours, services, restrictions and easements | s. 51(17)(h) to (l) (may be as notes) |
| Use, count, area, density schedule by prescribed use categories | O. Reg. 544/06 Sched. 1 ss. 7 to 10 |
| Legal description with township/concession/lot, reference plan and parts, street numbers | Sched. 1 s. 3 |
| Owner authorization if agent applies; applicant declaration | Sched. 1 ss. 30, 31 (separate documents) |
| Owner's signature, OLS signature and date; draft approval certificate (Toronto) | Toronto ToR [PRACTICE] |

### 8.3 Registered plan of subdivision sheet (M-plan) ([LAW] positions where cited)

Landscape or portrait, within 216 x 356 to 915 x 1500 mm; typical 600 x 900 mm to 914 x 1500 mm; scale 1:500 or 1:1000; 15 mm margin.

```
+--(15 mm margin line)--------------------------------------------------------------------+
|                                                              +--------------------------+|
|                                                              | CERTIFICATE OF           ||
|                                                              | REGISTRATION (blank,     ||
|                                                              | 110 mm high x 160 mm wide||
|  TITLE:                                                      | enclosed by margin top   ||
|  PLAN OF SUBDIVISION OF PART OF LOT __ CONCESSION __         | and right, border below  ||
|  GEOGRAPHIC TWP OF __ / TOWN OF __ / REGIONAL MUN. OF __     | and left)                ||
|  SCALE bar + 1:__ + plot-size note (below scale bar)         +--------------------------+|
|                                                              | NOTE: relation to PINs   ||
|  +-----------------------------------------------+           | (24(b)); EASEMENT NOTE   ||
|  |                                               |           | (24(c)) below or left of ||
|  |  PLAN BODY                                    |           | the registration box     ||
|  |  streets (name, width), lots 1..n, blocks,    |           +--------------------------+|
|  |  0.3 m reserve blocks, bearings and distances |           | OWNER'S CERTIFICATE      ||
|  |  curve data, monuments, adjoining plans, PINs |           | (+ corporate authority   ||
|  |  north point                                  |           |  statement if needed)    ||
|  |                                               |           | APPROVAL AUTHORITY CERT. ||
|  +-----------------------------------------------+           | SURVEYOR'S CERTIFICATE   ||
|  CURVE TABLE | LOT/BLOCK AREA TABLE (optional)               | AOLS Plan Submission Form||
|  COORDINATE TABLE (>= 2 monumented points)                   | No. statement (below)    ||
|  LEGEND (monuments, abbreviations, source plans)             | METRIC NOTE (bold)       ||
|  NOTES (bearing origin, coordinates, combined scale factor)  | FIRM / SURVEYOR / DATE   ||
+---------------------------------------------------------------------------------------------+
```

Positions: registration box upper right and size are [LAW] (s. 81). The 110 x 160 mm box is for the Part XIII electronic Land Titles route; for hard copy s. 13 only says "upper right corner" [LAW]. All other block positions are [PRACTICE/ASSUMPTION]. The "Representative for Land Registrar" approval line was seen on Brampton and Waterloo plans (excerpt) [VERIFY].

M-plan mandatory checklist:

| Item | Source |
|---|---|
| Prepared by a surveyor; consistent with regulations; compliance with Surveys Act, Surveyors Act | Registry Act s. 78(1); LTA s. 145(2); O. Reg. 43/96 s. 5(1) |
| Prepared from a current survey | O. Reg. 43/96 s. 23 |
| Sheet size 216 x 356 to 915 x 1500 mm, rectangular, one sheet | s. 9(1); s. 71(1)(c) |
| 15 mm margin; black on white; PDF at intended plot size (electronic) | s. 71(1) |
| Blank 110 x 160 mm certificate of registration space, upper right | s. 81 |
| Plot size note below scale bar | O. Reg. 254/26 s. 1; s. 71(1)(g) |
| Title with existing unit designation(s), township, local and upper-tier municipality | O. Reg. 216/10 s. 27 |
| Lots, blocks numbered consecutively from 1, unique, no "parcel", "part", "unit", no vincula | O. Reg. 43/96 s. 10 |
| No purpose or use text | s. 11 |
| Owner's certificate for every owner (corporate authority statement) | s. 24(a), 82 |
| Surveyor's certificate; AOLS Plan Submission Form statement below it | ss. 9(2), 74, 4.1, 75 |
| Relation to PINs note; easements note | s. 24(b), (c) |
| Examiner approval in prescribed form near upper right, if required | ss. 6, 12 |
| North point, numeric scale, scale bar in metres | O. Reg. 216/10 s. 18(1)(g), (h) |
| Bearing and length of every straight limit; radius, arc, chord length, chord bearing for curves | s. 18(1)(b), (c) |
| Street widths, intersection ties, cul-de-sac centres | s. 18(1)(d) to (f) |
| Easements and rights of way affecting the land | s. 18(1)(a) |
| Survey evidence, sources of set or compared values, closure data | s. 18(1)(j) to (m), s. 23 |
| Coordinates table (at least 2 points) and the three notes | s. 18(1)(i) |
| Metric note, bold, conspicuous; combined scale factor note if integrated | s. 19(2), (3) |
| Origin of bearings note | s. 20 |
| Boundary lines significantly heavier than other lines; uniform width | ss. 21, 22 |
| PINs of land and adjoining land | s. 21(1)(d), (e) |
| Monuments planted and found, with symbol and code | O. Reg. 525/91 s. 3, 5 |
| Name of the certificate of authorization holder | s. 18(1)(n) |

### 8.4 Reference plan sheet (R-plan), post-2027 layout

```
+--(15 mm margin)---------------------------------------------------------------+
|                                                        +----------------------+|
|                                                        | CERTIFICATE OF DEPOSIT||
|                                                        | blank 110 h x 85 w   ||
|                                                        +----------------------+|
|                                                        | PLAN SCHEDULE        ||
|  PLAN OF SURVEY OF                                     | PART|PLAN/LOT|PIN|   ||
|  PART OF LOT __ CONC __ (or REG. PLAN __)              |     |        |AREA||  |
|  GEOGRAPHIC TWP / MUNICIPALITY / UPPER TIER            +----------------------+|
|  SCALE bar; plot-size note                             | Land in this plan is  ||
|  METRIC note                                           | in Land Registry      ||
|                                                        | Office No. __         ||
|  +-----------------------------------+                 | Easements list;       ||
|  |  PLAN BODY: PART 1..n, heavy      |                 | PIN statements        ||
|  |  outlines, sources tags, monuments|                 +----------------------+|
|  +-----------------------------------+                 | LEGEND               ||
|  NOTES: bearing origin, coordinates,                    | NOTES / coordinates  ||
|  combined scale factor, integrated survey              | SURVEYOR'S CERT.     ||
|                                                        | AOLS form statement  ||
|                                                        | FIRM TITLE BLOCK     ||
+-------------------------------------------------------------------------------+
```

Positions of the box and schedule are [LAW] (O. Reg. 254/26 new s. 20(1.1), s. 80). The remaining arrangement follows the real 66R plan in section 5.3 [PRACTICE]. The schedule columns `PART | PLAN | LOT | P.I.N. | AREA (m2)` come from that real plan; the exact prescribed schedule form is [VERIFY].

R-plan checklist: parts numbered from 1 as "PART n"; easement portions as separate parts; schedule per s. 20(1.1)(e); list of parts subject to easement and instrument numbers; PIN statements; Land Registry Office No. statement; 15 mm margin; certificate box; surveyor's certificate; AOLS form statement; plus all common survey content from section 4.1 (216/10 ss. 18 to 27). Compiled easement plan heading and partial-compilation notes where applicable.

### 8.5 Standard note wording to reuse

Verbatim from primary sources:

- Plot size: "The intended plot size of this plan is __mm in width by __mm in height when plotted at a scale of 1:__ ." [LAW]
- AOLS form: "This plan of survey relates to AOLS Plan Submission Form Number _____." [LAW]
- Land Registry Office: "Land in this plan is in Land Registry Office No." followed by the number [LAW from 2027-01-01]
- Metric: distances (and coordinates) "are in metres and can be converted to feet by dividing by 0.3048" [LAW, in bold]. Real plan form: "DISTANCES SHOWN ARE IN METRES AND CAN BE CONVERTED TO FEET BY DIVIDING BY 0.3048."
- Dedication: "The streets and street widenings and lanes are dedicated as public highways." [Form 9, ministry bulletin]
- Surveyor's certificate (two paragraphs) as in section 5.3 [PRACTICE, verified on a real plan and a ministry memo].
- Grid bearing note, required content [LAW]: bearings "are grid bearings and are referred to the stated map projection, zone, datum and if applicable adjustment epoch"; plus a table of the control points used. Typical 2020s wording from search excerpts: "BEARINGS ARE UTM GRID. DERIVED FROM SPECIFIED CONTROL POINTS ... UTM ZONE 17, NAD83 (CSRS)" [PRACTICE, [VERIFY]].
- Combined scale factor note, required content [LAW]; real wording: "DISTANCES SHOWN ON THIS PLAN ARE ADJUSTED GROUND DISTANCES AND CAN BE USED TO COMPUTE GRID DISTANCES BY MULTIPLYING BY THE COMBINED SCALE FACTOR OF 0.999882."
- Coordinates, required content [LAW]: coordinates "cannot, in themselves, be used to re-establish the corners or boundaries shown on the plan"; they "comply with subsection 14 (2)" of O. Reg. 216/10; source and projection, zone, datum. Exact conventional phrasing [VERIFY].

### 8.6 Symbol set to implement

| Symbol | Meaning | Source |
|---|---|---|
| Solid square (found), solid circle or dot (set or planted) | Survey monument found / planted | O. Reg. 525/91 s. 3; glyph [VERIFY] |
| Code beside monument: CP, CC, IB, PB, RB, RPL, RP, SSIB, SIB | Type | 525/91 s. 3(1) |
| Found monument annotated with ID stamped or surveyor name | Found | 525/91 s. 3(2) |
| (P1), (MEAS), (SET), (P1 & MEAS), (RP) | Source of dimension | real plan, 216/10 s. 18(1)(j), (l) |
| WIT, OU, NI, FNE, IT | Witness, origin unknown, not identified, found no evidence, iron pipe | real plans [PRACTICE] |
| Heavy solid line | Boundary and new unit limits | 216/10 s. 22 |
| Light solid line | Existing limits, adjoining | s. 21 |
| Dashed line | Easements, [ASSUMPTION] | practice |
| Simple north point | North | s. 18(1)(g) |
| Scale bar labelled in metres | Scale | s. 18(1)(h) |
| (LT) after PIN | Land titles PIN | real plan |
| Arc with R, A, C, CB table or in-line data | Curve | s. 18(1)(c) |

### 8.7 Labelling conventions

- Lots and blocks: bold numeral centred, area below on draft plans (`BLOCK 12 0.65 ha`), no use text on registered plans.
- Streets: name between limits, width in metres on the street (draft and registered), "STREET A" style working names on drafts.
- Bearings and distances: above or below the line, parallel to it, reading from the bottom or right of the sheet; `(P1)`-style tags in brackets.
- Curves: radius, arc, chord, chord bearing in a table keyed to curve numbers (C1, C2 ...) or inline (s. 18(2) allows schedule form when space is short).
- Existing lot lines of adjoining plans light, labelled with plan number and lot number, spaced capitals along limits.

## 9. What the tool must not claim, and placeholder conventions

Legal facts (read from statute):

- Only an Ontario land surveyor can certify a boundary or a registrable plan. Draft plan boundaries must be "certified by an Ontario land surveyor" [Planning Act s. 51(17)(a)]; a plan of subdivision "shall not be registered unless it has been prepared by a surveyor" [Registry Act s. 78(1)]; land being subdivided for sale "shall register ... a plan of the land prepared by an Ontario land surveyor" [LTA s. 145(2)]; a plan cannot be registered or deposited without the surveyor's certificate in prescribed form [O. Reg. 43/96 s. 9(2), 74]. Plans must come from a current survey (s. 23) with field notes and monuments (O. Reg. 216/10, O. Reg. 525/91).
- A registered plan needs the owner's certificates, the Plan Document, the municipal approval, the Examiner or registrar pre-approval and the AOLS form number, none of which software can supply.

Recommendations for `plot`:

- Never output wording such as "certified", "registered", "approved", "survey" (O. Reg. 216/10 s. 16 restricts the word "survey" in a plan title to real survey-based plans), "plan of survey", a real plan number, an OLS name, licence number, seal, AOLS form number or approval date unless the user supplies it and the output is clearly marked as a draft carrying their own signature.
- Do not call output a "registered plan", "reference plan" or "M-plan" in a way that implies it is registrable. Title suggestions: "CONCEPT DRAFT PLAN OF SUBDIVISION (NOT FOR SUBMISSION)", "ILLUSTRATIVE REFERENCE PLAN LAYOUT (NOT A SURVEY)".
- Diagonal or footer disclaimer on every sheet: "Generated by plot. Not a plan of survey. Not certified by an Ontario Land Surveyor. Not for registration, deposit, submission or construction. Dimensions are illustrative." [ASSUMPTION wording]
- Placeholders in the certificate blocks, visibly empty or boxed: `[OLS CERTIFICATE PLACEHOLDER: to be completed and signed by an Ontario Land Surveyor]`, `[OWNER'S CERTIFICATE PLACEHOLDER]`, `[APPROVAL AUTHORITY CERTIFICATE PLACEHOLDER]`, `[REGISTRATION CERTIFICATE: RESERVED SPACE 110 x 160 mm, DO NOT FILL]`, `[AOLS PLAN SUBMISSION FORM No.: ______]`, `PLAN 66M-____` / `PLAN 66R-____` left blank. The registration and deposit boxes should be drawn empty with their dimensions.
- If the tool reproduces certificate wording, show it as sample text inside a clearly labelled "specimen" box, and cite that the prescribed forms are issued by the land registration authority, not by this tool.
- Do not invent coordinate systems, control monuments, combined scale factors, PINs or monument identifications; show `[ASSUMPTION]` style placeholders such as `COMBINED SCALE FACTOR: [USER INPUT]`.
- Do not invent depths or topography; the tool should show only what the user has input.

## 10. Items not confirmed (need follow-up)

- Exact current text of the prescribed forms: surveyor's certificate for plans of subdivision, owner's certificate (only paragraph 2, the dedication sentence, is confirmed), approval authority certificate, land registrar's registration certificate, plan schedule form, PIN relation note (s. 24(b)) and easement note (s. 24(c)). The forms were removed from O. Reg. 43/96 in 2011 (O. Reg. 433/11) and live on files.ontario.ca, which was not reachable.
- The monument symbol glyphs in O. Reg. 525/91 s. 3.
- AOLS-published text heights, line weights, standard notes and the AOLS plan submission form specifics (aols.org blocked). The Ontario Land Surveyors' Interpretive Guide wording is known only from an excerpt.
- Complete real draft plan and M-plan sheets: municipal hosts were blocked, so layouts in 8.2 and 8.3 combine statute positions, a real R-plan, Toronto's terms of reference and excerpts.
- Whether "Toronto 64" is a valid division number alongside 66 (Examiner assignments excerpt).
- POLARIS and Teranet history (not covered by any source read).
- How plans of subdivision will be submitted after 2027-01-01 (bulletin excerpts only).
- Daylight triangle / corner rounding labelling convention outside Toronto.
- Whether the 110 x 160 mm registration box also applies to hard-copy plans of subdivision (s. 81 is in the electronic Part XIII; s. 13 says only "upper right corner").
- Percent column in land-use schedules. Still open after the December 2026 documents: none of them prescribes a land use schedule.
- [RESOLVED Dec 2026] Ottawa Plan of Subdivision ToR text (scale none, key plan scale none, georeference MTM zone 9 NAD83), Brampton Draft Drawing Standards. Still open: Brampton Appendix A level structure, Ottawa's application form text.

## 11. Sources

Primary (read):

- Planning Act: https://www.ontario.ca/laws/statute/90p13
- O. Reg. 544/06: https://www.ontario.ca/laws/regulation/060544
- O. Reg. 43/96: https://www.ontario.ca/laws/regulation/960043 (plus historical version showing revoked Forms 1 to 15 titles)
- O. Reg. 254/26: https://www.ontario.ca/laws/regulation/r26254
- O. Reg. 433/11 and O. Reg. 435/11 (forms replaced by "prescribed form"): https://www.ontario.ca/laws/regulation/r11433 , https://www.ontario.ca/laws/regulation/r11435
- O. Reg. 216/10: https://www.ontario.ca/laws/regulation/100216
- O. Reg. 525/91: https://www.ontario.ca/laws/regulation/910525
- Registry Act: https://www.ontario.ca/laws/statute/90r20 ; Land Titles Act: https://www.ontario.ca/laws/statute/90l05
- Registry and Land Titles divisions: https://www.ontario.ca/laws/regulation/r20549 , https://www.ontario.ca/laws/regulation/r20550
- ServiceOntario land registration bulletins: https://www.ontario.ca/land-registration/2020-02-plan-approval-and-filing , https://www.ontario.ca/land-registration/2023-01-plan-filing-update , https://www.ontario.ca/land-registration/eplans-and-lt-applications , https://www.ontario.ca/land-registration/em2008-02-certificate-surveyor-ltcq-ltplus , https://www.ontario.ca/land-registration/2008-06-dedication-land-public-highway-plan-subdivision , https://www.ontario.ca/land-registration/87007-plans-subdivision-ownership-roads-owners-certificate , https://www.ontario.ca/land-registration/em199301-pins-plans-registration-or-deposit
- City of Toronto: application support material Terms of Reference (https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/application-support-material-terms-of-reference/), draft plan page (https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/draft-plan-of-subdivision/), CADD manual and survey standards (URLs in section 7), staff-report attachments (URLs in sections 2, 3.5, 3.6, 5.3).

Primary, read in December 2026 (documents supplied):

- Brampton Draft Drawing Standards (last updated May 10, 2022): https://www.brampton.ca/EN/Business/planning-development/DevelopmentApplicationGuidelines/Draft%20Drawing%20Standards.pdf
- Ottawa Plan of Subdivision Terms of Reference: https://documents.ottawa.ca/sites/default/files/plan_subdivision_tor_en.pdf
- Ottawa subdivision example drawing set ("ideal submission"): https://documents.ottawa.ca/sites/default/files/subdivision_plan_ideal_submission_en.pdf
- Ottawa Park Development Manual, 2nd Edition, August 2017: https://documents.ottawa.ca/sites/default/files/park_development_manual_en.pdf

Secondary (search-result excerpts only, [VERIFY]):

- AOLS Interpretive Guide: https://www.aols.org/site_files/content/pages/guides/2022-11-08-interpretive-guide-approved-by-council.pdf
- Ottawa application form: https://app06.ottawa.ca/online_services/forms/ds/subdivision_en.pdf (excerpt only)
- Municipal sample plans (Ottawa webcast, Oakville, Mississauga, Markham, Pickering), Muskoka, Kitchener, London, Middlesex, Richmond Hill digital standards (URLs surfaced by search; hosts blocked).
- Teraview/OnLand bulletins on 2027 digital plan processes: https://www.teraview.ca/wp-content/uploads/2026/09/Bulletin-2026-06-Digital-Plans.pdf

## Documents supplied for review (December 2026)

Four documents were supplied after the first pass and read in full: the City of Brampton Draft Drawing Standards, the City of Ottawa Plan of Subdivision Terms of Reference, an Ottawa example subdivision drawing set labelled as the "ideal submission", and the Ottawa Park Development Manual (2nd Edition). Site plan, landscape and Hamilton material from the same batch is in the same-titled section of `site-plan-standards.md`. Page numbers are printed page numbers (for the park manual, the PDF page is the printed page plus 3). Quotes are short and limited to prescriptive items.

### A. City of Brampton, Draft Drawing Standards

- **Document:** "Drawing Standards", Planning, Building and Growth Management, City of Brampton, "Last Updated: May 10, 2022", 3 pages. https://www.brampton.ca/EN/Business/planning-development/DevelopmentApplicationGuidelines/Draft%20Drawing%20Standards.pdf
- **Scope:** draft plan (p. 1), site plan (conceptual site development plan) (p. 2), elevations and roof plans (p. 2), floor plans, property survey, surveyor's certificate and GIS requirement (p. 3).

Draft plan checklist (p. 1):

- [ ] Show all information prescribed in Planning Act s. 51(17) (the standards cite "Section 16.1 and 34 (10.1 & 10.2)" as well; the cross reference is as printed).
- [ ] "drawn to scale with boundaries certified by an Ontario Land Surveyor and include the applicants' certificate".
- [ ] "All drawing dimensions must be shown in metric units."
- [ ] The twelve s. 51(17) items, reproduced as a numbered list: certified boundaries; locations, widths and names of proposed and abutting highways; a small key plan "on a scale of not less than one centimetre to 100 metres" with adjacent land owned by the applicant, adjacent subdivisions, and the relation to the township lot or original grant; purpose of the lots; existing uses of adjoining land; approximate dimensions and layout of lots; natural and artificial features within or adjacent; domestic water supply; nature and porosity of soil; existing contours or elevations; municipal services; restrictions, covenants and easements. This matches the verbatim statute text in section 3.1 above and confirms the key plan scale `[RESOLVED Dec 2026]`.

Surveyor's Certificate (subdivision and condominium files only, p. 3): "Lot/Block Number, Area (in Metres) with minimum 1 decimal, Frontage (in Metres) with minimum 1 decimal, Land Use Type". The same four columns are listed under "Residential" and under "All other lot/blocks". The document does not say whether this is a table on the plan or a separate certificate. "Area (in Metres)" is ambiguous; square metres is the reasonable reading `[ASSUMPTION]`.

Site plan checklist (p. 2), 21 numbered items, in brief: title and municipal address; City file number once issued; scale (for a Site Plan Application "should be 1:200"); metric only; north arrow; summary statistics (lot area, lot coverage, building height, gross building floor area existing and proposed, floor area to be demolished, landscape area ratio, density, proportion of uses); location and dimensions of buildings including porches, garbage facilities and accessory structures; setbacks to all lot lines; key plan "within the City of Brampton with reference to nearest intersection of public roads"; current use of abutting lands; existing and proposed street widenings; all proposed access locations and widths plus existing accesses on abutting properties and across the road; parking, aisles and driveways with dimensions; landscape areas; hard surface driveways, walkways and patios with dimensions; "the full width of the municipal roadway, including all existing pavement markings"; easements; service lines; "temporary construction and material storage"; artificial or man-made features on or adjacent; and existing and proposed contours "when significant alterations to grade are proposed (Only for Official Plan Amendment and Zoning By-law Amendment applications)".

Elevations and roof plans (p. 2): title and scale, grade level, type and colour of materials, roof slopes, building dimensions. Floor plans (p. 3): title and scale, overall and room dimensions, use of rooms, structural members, assemblies, plumbing fixtures. Property survey (p. 3): boundaries and dimensions, buildings with distances to lot lines, natural and artificial features including wells and septic tanks, certified by an OLS.

GIS requirement, for Official Plan Amendment, Zoning By-law Amendment and Site Plan applications only (p. 3):

- [ ] One 2D CAD file, "MicroStation DGN (2D) or AutoCAD DWG (2D)".
- [ ] "georeferenced", "Universal Transverse Mercator (UTM) Zone 17 with the North American Datum 1983 (NAD83)".
- [ ] Map units "metric, set to metres and un-scaled (1:1)"; a base seed file is available from the City on request.
- [ ] Formatted to be "clear and legible in preferably 24\" x 36\" (Architectural D size) landscape print format", scaled proportionally by the applicant.
- [ ] Layers or levels as set out in "the Level Structure (as shown in Appendix A)". Appendix A was not part of the document supplied.

### B. City of Ottawa, Plan of Subdivision Terms of Reference

- **Document:** "Plan of Subdivision Terms of Reference", City of Ottawa, 3 pages, no date printed (file properties indicate mid 2023). https://documents.ottawa.ca/sites/default/files/plan_subdivision_tor_en.pdf
- **Three stages (p. 1):** Draft Plan (submitted with the application), Approved Draft Plan (required before a zoning by-law amendment that depends on the subdivision is accepted, pp. 1 to 3), Registered Plan (created after conditions are cleared and registered in the Land Registry Office; shows "exact surveyed boundaries, dimensions and numbering of lots and blocks", street locations and widths, and blocks for schools, parks, stormwater ponds, hydro corridors, hazard lands, environmental lands and infrastructure parcels).
- **Contents (p. 2):** "detailed in Section 51 (17) of the Planning Act"; the City assesses against s. 51(24).
- **Qualification (p. 2):** only holders of a Certificate of Authorization from the Association of Ontario Land Surveyors may offer cadastral surveying; "A Plan of Subdivision is not valid unless it is an embossed original copy issued by an Ontario Land Surveyor."

Component 1, all applications (pp. 2 and 3):

- [ ] Meet all s. 51 draft plan requirements and incorporate "the correct signature block" (no wording is given).
- [ ] PDF "unlocked and flattened"; georeferenced CAD/BIM/GIS "may be requested".
- [ ] "referenced to the Horizontal and Vertical Control Network and signed by the property owner".
- [ ] Draft plan and every revision in AutoCAD or MicroStation, metric, "with reference bearing identified and labelled"; "If possible" georeferenced "in grid format ie. co-ordinated in MTM zone 9, NAD83".
- [ ] "Linework must clearly indicate perimeter of subdivision and each lot, block or part internal to the subdivision with clear text labels."
- [ ] "Two paper copies of all Draft Plan iterations" for legal staff.

Component 2 is a process rule: a zoning by-law amendment tied to a subdivision is deemed complete only after draft approval of the subdivision (p. 3). The ToR lists "Subdivision Engineering Drawings - Ideal Drawings (except ponding of intersections)" as its resource (p. 3), which is the example set described in section C below. It prescribes no scale, key plan scale, sheet size, land use table or certificate wording.

### C. City of Ottawa, example subdivision drawing set ("ideal submission")

**What it is.** The ToR above links this file as its resource, and the user brief called it an example draft plan. It is not a draft plan of subdivision. It is an eleven page, 36 x 24 in (914 x 610 mm, landscape) set of subdivision engineering drawings for a fictional "SUBDIVISION PHASE 1" by a placeholder consultant and developer: a cover sheet, general notes and legend, standard road cross sections, details, a general plan of services, a plan and profile, erosion and sediment control plans, sanitary and storm drainage plans and a ponding and inlet control device plan. Its value for this project is the sheet furniture (cover, title block, legend, key plan, notes) and the lot and block labelling, not the legal content of a draft plan. The file properties date it September 2020; the sample dates printed on the sheets are placeholders ("DECEMBER 2000", "2nd SUBMISSION 01-02-15"). The grading plan is listed as sheet 6 and marked "NOT INCLUDED IN THIS SET". The sheet numbers below are the drawing numbers printed in the title block; the PDF page is the sheet number plus one for sheets 1 to 5 and equal to the sheet number from sheet 7 on. Measurements below are read off the rendered pages and are approximate (about plus or minus 5 percent).

**Page 1, cover sheet (no sheet number).**

- Border: a heavy outer frame with a thin inner frame, inset about 20 mm top and bottom and about 35 mm right; boxed panels carry a thick offset drop shadow at the lower right.
- Top centre: "SUBDIVISION" in very large bold capitals (box height about 90 pt, roughly 30 mm) with "PHASE I" below at about two thirds of that size. Replace with the subdivision name and phase.
- Left panel, "LIST OF DRAWINGS": a boxed table about 145 mm wide under the title, with a header row and columns `No.`, `TITLE`, `REV. No.`, `DATE`; the title column is wide, the other three narrow; rows are numbered 1 to 11 and list: General Notes; Standard Roadway Cross Sections; Details and Sections; General Plan; Street 2 (with stationing "STA. 0+360.000 TO STA. 0+580.833"); Grading Plan (not included in this set); Erosion and Sediment Control Plan (twice); Sanitary Drainage Plan; Storm Drainage Plan; Ponding Area and ICD Plan. The table box runs well below its last row (empty space reserved for more sheets).
- Centre and right: a large framed key map (about 350 x 400 mm) with a compass-style north arrow in the upper right, tilted about 30 degrees clockwise from vertical, because the plan is rotated; "SCALE 1:2500" at the lower right inside the frame. On the map, the subdivision is outlined with a heavy solid black line, split into labelled areas "PHASE 1", "PHASE 2", "FUTURE PHASE" (twice) and "PARK" in sans-serif capitals; surrounding streets are drawn as thin grey linework with rotated street name labels.
- Bottom row: three equal framed boxes with drop shadows: the municipality's logo and name; the consultant's name (large), address, telephone, fax and website at the right, a rule, and "PROJECT No. 10-100"; the developer's company name in a large serif face with address and telephone.
- Right margin outside the frame: two vertical labels reading bottom to top, "CITY FILE No. ____" near the bottom and "CITY PLAN No. ____" above it, each with a blank rule.

**Standard title block column (all other sheets).** A column about 155 to 160 mm wide fills the right of the frame from top to bottom, about 17 percent of the sheet width, in this order from the top (sheet 4 onward adds the key plan; sheets 1 to 3 start with the review box):

1. Key plan box about 70 mm tall with "KEY PLAN" and "SCALE 1:12500" beneath it, north arrow in its upper right, the whole project outline shaded to show the area of the current sheet.
2. Legend area (sheets 4 and later; on sheet 1 the legend is in the notes area, see below).
3. Review stamp box, about 78 mm wide by 44 mm: "REVIEWED BY DEVELOPMENT REVIEW BRANCH", then `SIGNED ____`, `DATE ____` (printed with a sample "MONTH DAY, 2015"), `PLAN NUMBER ____` (sample "XXXXX"), and below it a file number pattern `#DXX-XX-XX-XXXX`.
4. "TOPOGRAPHIC INFORMATION" (bold heading) with a two-line source note naming the OLS firm, project number and survey date; "LEGAL INFORMATION" with a source note naming the calculated plan, project number and survey date.
5. Submission line, for example "2nd SUBMISSION 01-02-15", and below it "NOT FOR CONSTRUCTION" in large capitals (about 7 mm tall).
6. Bench mark box: heading "BENCH MARK No. 001196530048" with "ELEVATION = 117.957 m" at the right, a note that "elevations shown on this plan are related to geodetic datum", and a short physical description of the bench mark.
7. Revision table, columns `No.`, `DATE`, `BY`, `DESCRIPTION`; header at the bottom, newest revision at the top; about six rows of 5 mm each, two filled in the sample ("1. 00-12-12 X.X 1st SUBMISSION", "2. 01-02-15 X.X 2nd SUBMISSION").
8. Municipality logo and name across the full width.
9. Two boxes side by side, about 50 mm tall: a left blank box with "PROJECT No. 10-100" along its bottom, and a right box holding the engineer's seal graphic (circular, "LICENSED PROFESSIONAL ENGINEER, PROVINCE OF ONTARIO", with a signature and date placeholder). The tool must draw an empty, marked placeholder here, never a seal.
10. Drawing title box, one or two lines in capitals about 6 to 7 mm high (for example "GENERAL PLAN OF SERVICES").
11. Two boxes: developer's company name in a serif face at the left, and "SUBDIVISION" over "PHASE 1" at the right.
12. Consultant's name (about 6 mm) with address, telephone, fax and website right aligned.
13. Bottom grid, three rows by four columns: `DRAWN BY`, `CHECKED BY`, `DRAWING NO.`, `SHEET NO.`; `DESIGNED BY`, `CHECKED BY`; `SCALE`, `DATE`. The sheet number is large and centred in its cell. Scales used on the sheets: "N.T.S.", "1:1000 MAX" (general plan), "H=1:500/V=1:50" (plan and profile), "1:1000" (erosion control) and "1:750 MAX" (ponding plan).
14. Outside the frame in the right margin, the two vertical "CITY PLAN No." and "CITY FILE No." labels repeat on every sheet.

**Page 2, sheet 1, General Notes and Legend.** All text in uppercase. Four columns of numbered notes under bold underlined headings in this order: "GENERAL NOTES & SPECIFICATIONS", "STORM SEWERS", "SANITARY SEWERS", "WATER SUPPLY", "ROADWORK SPECIFICATIONS", "GRADING SPECIFICATIONS", "RETAINING WALLS", "GEOTECHNICAL REPORT". Body text about 7 pt box height (2.6 mm), headings about 22 pt box height (about 8 mm). Note 8 of the general notes: "ALL DIMENSIONS ARE IN METERS UNLESS OTHERWISE SPECIFIED." A boxed notice at the top right, in large type: "THESE NOTES ARE PROVIDED FOR EXAMPLE ONLY. FINAL NOTES TO BE PREPARED AT THE DISCRETION OF THE DESIGN ENGINEER." Below the notes, a "LEGEND" in sub-blocks headed WATERMAIN, SANITARY, STORM and BUILDING ENVELOPE, each row being a label text, a thin leader line ending in an arrowhead, and the drawn symbol at the right; a column of linework samples (curb and depressed curb, sidewalks, fences, noise barrier, phasing limits, property boundary, contour, spot elevations, flow direction, major overland flow arrow, ponding area, silt fence, rip rap, utility symbols). Pavement structure is given as a layered list by road class ("COLLECTOR ROADS", "LOCAL ROADS") with thicknesses and a total.

**Page 3, sheet 2, Standard Roadway Cross Sections.** Four boxed cross sections (14.0 m, 16.5 m, 18.0 m and 24.0 m road allowances), each with dimension strings (for example 4.25 m lanes, 1.8 m sidewalk, 1.0 and 1.5 m boulevard offsets), utility positions (water, sanitary, storm, gas, joint utility trench, hydro transformer, light pole, tree), a mini title block at the lower right naming the standard drawing and its date, and a caption beneath the box listing the station range of the street it applies to (for example "STREET 2 (STA. 0+135.000 TO STA. 0+325.000)"). A fifth boxed panel carries numbered standard notes for the road allowance.

**Page 4, sheet 3, Details and Sections.** Boxed typical details (service connections for townhouses and single family homes with a small table of lot width against driveway width, offset and connection position; an interconnected rear lot catch basin detail with notes), each titled in bold with "N.T.S." beneath it.

**Page 5, sheet 4, General Plan of Services (the sheet closest to a subdivision plan).** Scale 1:1000 maximum.

- Plan area fills the left of the frame, bleeding to the top. A boxed key plan at the top right of the title column; north arrow with a circled N, tilted with the plan.
- Limit of subdivision: heavy dashed line labelled "LIMIT OF SUBDIVISION". Phasing limits: heavy grey dashed line with short dashes; the legend shows "PHASING LIMITS" and "PROPERTY BOUNDARY" as separate samples (thick dashes against a thin solid line).
- Lot numbers: plain numerals centred in each lot, all lots numbered consecutively across the phase (1 to about 123), with rectangles for lot lines; blocks as "BLOCK 153" and so on, text rotated to the block's long axis. Street names "STREET 2" in capitals centred along the street, rotated to follow it. Existing adjoining registered plan labelled "EXISTING RESIDENTIAL (REG. PLAN NO. 4M-XXX)". Future phases and park labelled in larger capitals. Street labels about 11 to 14 pt box height (4 to 5 mm); the lot numerals about 8 to 10 pt box height.
- Services drawn with thin line weights and small labelled symbols; the legend (headed "LEGEND" in bold) repeats the symbol set from sheet 1 in two columns.
- Two data tables sit in the white space left of the title column: "INLET CONTROL DEVICE (ICD) DATA" with sub-tables "1. STREET CATCHBASIN" (columns street name, CB no., ICD type, max. release rate L/s) and "2. REAR LOT CATCHBASIN" (street name, RLCB no., ICD type, max. release rate), and a note "3. ICD TYPES AS PER CITY STANDARD". A table is drawn with thin grid lines, centred bold header, small centred text.

**Page 6, sheet 5, Plan and Profile.** Plan view on the upper half at 1:500 with lot numbers and service labels; profile on the lower half at vertical 1:50, a boxed grid with elevations labelled at both left and right edges, and a table of rows beneath ("PROPOSED GRADES", "TOP OF WATERMAIN", "STORM INVERT", "SANITARY INVERT", "CENTERLINE CHAINAGE") with values written vertically. "MATCHLINE STA. 0+360.000" and "REFER TO DWG No. 20" annotations mark continuation.

**Pages 7 and 8, sheets 7 and 8, Erosion and Sediment Control.** Plan at 1:1000 with contours, silt fence and flow direction symbols in the legend, a boxed "TEMPORARY SEDIMENT BASIN" volume summary, boxed numbered notes, a "MONITORING OF SEDIMENT AND EROSION CONTROLS" box and a boxed disclaimer that the plan is only a construction aid.

**Pages 9 and 10, sheets 9 and 10, Sanitary and Storm Drainage Plans.** Plan with drainage area boundaries as heavy solid black lines; each drainage area labelled with a circle split into two (upstream and downstream manhole above, area in hectares and population below for sanitary; area and runoff coefficient for storm); external areas in dashed boxes with "A=", population and flow, and a note "PER FUNCTIONAL SERVICING REPORT DATED ____".

**Page 11, sheet 11, Ponding Area and ICD Plan.** Plan at 1:750 maximum; ponding areas as hatched shapes tagged "PA-1" to "PA-30" in small boxes; a "PONDING AREA TABLE" (columns: area number, maximum static ponding depth (m), maximum static ponding elevation (m), maximum static ponding volume (m3), maximum static ponding area (m2), maximum 100 year ponding depth), and the ICD data tables repeated.

**General features worth copying for any sheet set from this example:** uppercase text throughout; a consistent title column on the right at the same position on every sheet; the key plan, legend, review box, bench mark, revisions, seal placeholder and title boxes in a fixed vertical order; every plan with a north arrow and a stated scale in the bottom grid; the sheet list on the cover with revision number and date columns; and a status line ("NOT FOR CONSTRUCTION") on every sheet.

### D. City of Ottawa, Park Development Manual (2nd Edition, August 2017)

- **Document:** "Park Development Manual, 2nd Edition", City of Ottawa, August 2017, 106 pages. https://documents.ottawa.ca/sites/default/files/park_development_manual_en.pdf Chapters read: 2 (park and pathway classification), 3 (process, skimmed), 4 (submission standards) and 5.1 (design criteria), plus the glossary.
- **Role in a draft plan:** the City Park Planner "comments on park block size, shape, and location" at draft plan review (p. 37); park block sizes and locations are approved on the 4M-plan (p. 38). A Facility Fit Plan is a subdivision requirement that shows the proposed amenities, buffers and setbacks fit within the park block (p. 60).
- **Unsuitable land (p. 12):** the City may refuse as parkland "hazardous or flood prone lands; wetlands and woodlots retained for conservation purposes; steep or unstable slopes; ... hydro rights-of-way or easements" and land for stormwater facilities, roads and walkways. At its discretion it may also refuse valley lands, watercourse corridors, environmental constraint lands and buffers, and transportation corridors.

**Measurable park block guidelines (pp. 15 to 26).** All are guidelines or "preferred" values, not by-law minimums, except where the word "shall" is used.

| Park type | Size | Frontage on abutting streets | Service radius | Location and shape |
|---|---|---|---|---|
| District Park | 10 ha minimum | "Preferred minimum 75% continuous frontage" | city and district wide | serves several communities; along an arterial with a major transit route where possible |
| Community Park | 3.2 ha minimum, 10 ha maximum | "Preferred minimum 50% continuous frontage" | community wide | along collector roads, generally at major intersections; near a transit stop |
| Neighbourhood Park | 1.2 ha minimum, 3.2 ha maximum | "Preferred minimum of 50% frontage" | about 10 minutes or 800 m walk | generally along local roads; in an offset grid pattern, integrated "as a complete block or part of a block" |
| Parkette | 0.4 ha minimum, 1.2 ha maximum | "Preferred minimum of 50% frontage" | about 2 to 5 minutes or 200 to 450 m | along local roads; "Rectangular in shape" (guideline, p. 22); also integrated as a complete block or part of a block |
| Urban Parkette | 0.2 ha to 0.4 ha | preferred minimum 50% | 200 to 450 m in residential areas | rectangular (p. 24); inner urban, mixed use, main streets |
| Urban Plaza | 400 m2 minimum | preferred minimum 50% | varies | as above |
| Woodland Park | 1.2 ha minimum, 3.2 ha maximum | "Minimum 25% street frontage" | about 800 m, where needed | only where an established woodland exists |

Other numeric targets: canopy target 30 percent for District, Community, Neighbourhood parks and Parkettes (20 to 50 percent for Urban Parkettes); naturalization target 20 percent for District and Community Parks, "site specific" for the others (pp. 15 to 24). Parking: on site for District Parks; on site or in a lay-by for Community Parks; on street preferred for Neighbourhood Parks; none for Parkettes and Urban Parkettes. Sidewalks along street frontages (Neighbourhood, Community, District) or "in new neighbourhoods" (Parkette).

**What the manual does not give.** There is no minimum frontage in metres, no minimum depth or width, no length-to-width ratio and no slope limit for a park block as a whole. "Rectangular" is stated only for Parkettes and Urban Parkettes. "Shape" is judged case by case by the Park Planner. These are open questions for maintainers, not values to invent.

**Other measurable criteria usable as layout checks:**

- Zoning for park blocks (p. 89): zone O1; minimum front yard setback for park structures 7.5 m; maximum structure height 11 m; maximum lot coverage 20 percent.
- Sports fields (p. 92): preferred north-south long axis; set back at least 20 m from property lines or adjacent facilities and at least 10 m from plantings; drainage cross slopes not over 2 percent.
- Outdoor rinks (pp. 91 and 92): an ice surface should have no drain and not sit on a slope; boarded rinks at least 1.2 km apart; double un-boarded surfaces at least 0.6 km apart.
- Pathways (pp. 28 to 30, 89): recreational path width 2.0 to 3.0 m, clearance 4.0 to 5.0 m (1.0 m each side), vertical clearance 3.0 m, desirable grades 0 to 5 percent, one main path per park designed for maintenance vehicles at least 2.4 m wide of asphalt with 3.5 m vertical clearance; nature trail width 1.5 to 2.0 m. Older adult guidance recommends at most 7 percent where possible; paved areas drained at 1 to 2 percent; verges beside paths under 5 percent (pp. 100 to 102).
- Planting (p. 89): conifers 4.5 m and deciduous trees 1.5 m from path edges, benches and entries. Critical root zone is "DBH × 10cm" (p. 90). Distinctive trees are those over 50 cm dbh (p. 76). A Park Woodlot Management Plan is required if a preserved continuously treed area exceeds 0.25 ha (2,500 m2) (p. 76).
- Developer block preparation (p. 13): 1.5 m chain link fence without gates adjacent to residential lots and ravine lands; sanitary, stormwater, 50 mm minimum water service and hydro stubbed 2 m inside the property line; grading for positive surface drainage in line with the subdivision grading plan.
- Demonstration plan sizes (pp. 79 to 84): a 0.04 ha plaza, 0.8 ha Parkette, 1.2 ha Neighbourhood Park and 3.2 ha Community Park, with a mini soccer field of about 36.5 m x 54.8 m (the concept plan sample prints 37.5 m x 55 m), a full soccer field of 54.8 m x 91.8 m plus run-off zone, and a double tennis court area of 31 m x 37 m.

**Park drawing submissions (pp. 60 to 75):**

| Drawing | Sheet size | Scale | Required content (selected) |
|---|---|---|---|
| Facility Fit Plan (p. 60) | varies with the park | 1:300 for urban parkettes, parkettes and neighbourhood parks; 1:500 for community and district parks; woodland parks vary | north arrow, legend, scale bar, date, key plan "showing location with respect to the street network", address, concept plan title block, critical dimensions of all amenities; may overlay an aerial photo |
| Community Overview Plan (p. 62) | A3 minimum | "1:500 max" | north arrow "oriented to top of page", legend, scale bar, revision date, key plan, title block; each park numbered with its size; land uses, school blocks, open space types and path types differentiated in the legend |
| Concept Plan (p. 66) | A1 minimum | "1:500 max" | as above plus notes or design intent, existing plants retained, removed or relocated, easements, adjacent stormwater facilities, turf treatments |
| Presentation Plan (p. 68) | A1 minimum | "1:500 max" | coloured rendering with bilingual labels |
| Working drawings, first to third submission and as-built (pp. 70 to 74) | A1 minimum | "1:500 max" | north arrow, legend, key plan, City standard title block (owner or applicant, consultant, project name and address, drawing title and number, scale bar, date, revisions, landscape architect's stamp), plant table with common and botanical names, size and quantity |

"1:500 max" is read as no smaller than 1:500. Title sheet (p. 75): owner, municipality, key plan, development name "including Planning Subdivision File Number and 4M-plan number", park name and address, consultants, list of drawings, date. The Area Parks Plan (p. 64) is a document: cover, table of contents, community overview plan, a table of areas, budgets and status per park (columns park, type, area (ha), budget or status), an amenity matrix per park, and cost estimates. The sample plan sheets show a title block along the right edge, a revision table, a plant list, a City approval stamp area and a bilingual disclaimer.

### E. What the documents confirm or contradict in this file's `[VERIFY]` and excerpt items

| Item | Result |
|---|---|
| Ottawa: draft plan tied to horizontal control, owner signature (3.7) | Confirmed and extended: horizontal and vertical control network. |
| Ottawa: MTM zone 9 (4.2 note on grid bearings) | Confirmed for the draft plan ("MTM zone 9, NAD83"), as a preference ("If possible"). The combined scale factor was not in the document. |
| Brampton: digital PDF 24 x 36 in, georeferenced, DGN or DWG (3.7, 7) | Corrected: applies to OPA, ZBA and site plan files, not to subdivision; UTM Zone 17 NAD83. |
| Draft plan key plan scale (3.4) | Confirmed in Brampton's list: "not less than one centimetre to 100 metres". |
| Brampton "Representative for Land Registrar" line (8.3) | Not addressed by any supplied document; stays `[VERIFY]`. |
| Surveyor's certificate wording on draft plans (3.3) | Not provided by Ottawa or Brampton; stays `[VERIFY]`. |
| Land use schedule layout and the percent column (8.2) | No supplied document prescribes one; Brampton's lot table (lot or block number, area, frontage, land use) is the only tabular rule found. |
| Daylight or sight triangle terminology (3.6) | Hamilton separates "daylight triangles" (widening) from "visibility triangles" (driveways). |

### Changes for the sheet builders

Draft plan of subdivision builder:

1. Keep the key plan at a scale of 1 cm to 100 m or larger (1:10 000 or larger). Do not copy the 1:12 500 key plan on the Ottawa example sheets: it is an engineering drawing set, not a draft plan.
2. Add an optional "Surveyor's Certificate lot table" schedule in the Brampton form: lot or block number, area in square metres to at least one decimal, frontage in metres to at least one decimal, land use type. Compute frontage from the street-line segment of each lot and label it "computed from drawing geometry, not surveyed".
3. Label the reference bearing, state the coordinate reference in a note, and add an Ottawa preset (MTM zone 9, NAD83) and a Brampton CAD preset (UTM zone 17, NAD83, metres at 1:1). Present both as user choices.
4. CAD and PDF output: one closed polygon per lot, block or part plus the subdivision perimeter, each with a text label placed inside; flattened, unlocked PDF for Ottawa; no sheet size is mandated for draft plans, so default to the user's choice and offer 24 x 36 in landscape only as a preference.
5. Draw the signature and certificate blocks as empty, marked placeholders ("the correct signature block" has no wording here). Never draw a seal; add the note that an Ontario Land Surveyor issues the embossed original.
6. Park block advisories (non-blocking): flag a park block whose area is outside the size band of its chosen type, whose frontage share on abutting streets is below the preferred minimum (75 percent District, 50 percent Community, Neighbourhood, Parkette and Urban Parkette, 25 percent Woodland), or whose shape is not rectangular for Parkettes. Cite the manual page. Put the missing numeric limits (minimum frontage in metres, depth, slope) in the rulesets open questions list.
7. Lot and block labelling, following the Ottawa example: consecutive lot numerals centred in each lot; block labels rotated to the block's long axis; street names in capitals along the centreline; adjoining registered plans labelled "EXISTING ... (REG. PLAN NO. 4M-XXX)"; phase areas ("PHASE 1", "FUTURE PHASE", "PARK") in larger capitals on the key map.

Registered-plan style builder:

8. Keep "PLAN 4M-____" (Ottawa-Carleton series) as an empty placeholder and show the registered plan's lot, block and part numbering exactly as the draft plan produced it. The ToR says the legal document shows "exact surveyed boundaries, dimensions and numbering", so values must come from user-supplied survey data, not computed geometry, and the sheet must say so.
9. Show park, school, stormwater and other blocks by purpose label (the ToR lists them), with area, so the Park Planner's size check can be read from the plan.

Site plan builder (see also the same-titled section of `site-plan-standards.md`):

10. Add the Brampton site plan items missing from the common set: full width of the adjoining municipal roadway with existing pavement markings, accesses on abutting properties and across the road, temporary construction and material storage, existing and proposed street widenings, and floor area to be demolished.
11. Offer a multi-sheet "engineering set" template modelled on the Ottawa example: a cover with list of drawings (number, title, revision, date), a fixed right-hand title column in the order above, a status line, a revision table with the newest row on top, a bench mark note, and vertical file number labels in the right margin. All seal, review stamp and signature areas stay empty placeholders.
12. Facility Fit Plan preset for Ottawa park blocks: 1:300 for parkettes and neighbourhood parks, 1:500 for community and district parks, with critical dimensions, a key plan to the street network, and a rink, field and path layout checker using the setbacks, cross slopes and path widths above.
