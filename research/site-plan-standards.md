# Site plan and draft plan of subdivision drawing standards: Ontario first, with comparisons

Research for the `plot` site and subdivision layout tool. Compiled 2026-12-18.

## 0. Read this first: method, confidence and gaps

How this was researched, so readers can weigh each claim:

- **Fetched and read directly (primary, high confidence):** City of Toronto pages and PDFs on toronto.ca (Application Support Material Terms of Reference, the Site Plan Simplified Checklist, the Toronto Green Standard Statistics Template, the Committee of Adjustment checklist, the Part Lot Control checklist).
- **Known only through search-engine summaries (secondary, medium confidence):** Ottawa, Mississauga, Hamilton, Brampton, Vaughan, Markham, Peel, Vancouver, Calgary and the US checklists. The research environment could not open those hosts (ottawa.ca, mississauga.ca, hamilton.ca, brampton.ca, vaughan.ca, canlii.org, e-laws were unreachable, and ontario.ca returned HTTP 403 to the fetch tool). Statements from those sources are marked `[S]` (search summary of the cited document, not read in full). Anyone implementing a municipality-specific rule should open the cited PDF first.
- **Update, December 2026:** the Ottawa Site Plan, Landscape Plan and Plan of Subdivision Terms of Reference, the Hamilton site plan submission requirements and the Brampton draft drawing standards were later supplied and read in full. Items from those documents are now tagged `[C]` or `[X]` below, and the new section at the end of this file records what each document says.
- **Planning Act text:** The statute text itself could not be fetched. Only short fragments that appeared in search results are quoted, and they are marked as fragments. Full verbatim quotation of s. 41(4) and s. 41(7) is NOT done here and is listed under "Not confirmed". Do not paste statute wording into the tool from this document without checking e-Laws.
- Several results in the Markham search appeared on a domain that is not the City of Markham's usual one. Treat the Markham items as unconfirmed until checked on the City's own site.
- Many municipal documents carry 2026 revision dates in search results. Version dates are given where known. Municipal standards change often and each city says staff may add requirements at pre-consultation.

Legend used below:

- `[L]` legal requirement (statute or regulation)
- `[M:City]` municipal requirement, with source
- `[P]` common practice or recommendation, no single binding source
- `[S]` known through a search summary only
- `[C]` an `[S]` item later confirmed by reading the document itself (December 2026; see "Documents supplied for review" at the end)
- `[X]` an `[S]` item the document contradicts or corrects (same section gives the detail)

## 1. Ontario legal basis

### 1.1 Planning Act s. 41 (site plan control)

- Statute: Planning Act, R.S.O. 1990, c. P.13, https://www.ontario.ca/laws/statute/90p13 (not retrievable here; fragments below come from search results quoting it).
- Section 41(4) is the provision that says no development may proceed in a site plan control area until the approval authority (or the Tribunal on appeal) has approved required plans and drawings. Source describing it: https://www.deavo.ai/learn/glossary/site-plan-control (secondary), and the City of Toronto Act mirror text reported by search results.
- Fragment returned by search, attributed to s. 41(4): "Drawings showing plan, elevation and cross-section views for each building to be erected, except a building to be used for residential purposes containing fewer than 25 dwelling units." The same section also requires plans showing the location of all buildings and structures and of the facilities and works to be provided with them. [S] https://www.ontario.ca/laws/statute/90p13 and https://www.clarington.net/planning-and-development/site-plan-control/
- Practical reading used by municipalities: Ottawa states that building elevations are required under s. 41(4) for non-residential (including mixed-use) buildings and residential buildings with 25 or more units, and that for smaller residential buildings the City "may require" them under s. 41(5). [S] https://documents.ottawa.ca/sites/default/files/building_elevations_tor_en.pdf
- Section 41(7) limits the conditions a municipality may attach to site plan approval to the matters it lists (for example road widenings, access, parking, lighting, landscaping, waste facilities, grading and drainage). An Oakville staff report confirms the conditions "are limited to the matters set out in section 41(7)". [S] https://pub-oakville.escribemeetings.com/filestream.ashx?DocumentId=45522. The list itself was not retrieved verbatim.
- Ontario's own guide says site plan control is an optional tool for evaluating walkways, parking, landscaping and similar site elements. https://www.ontario.ca/page/site-plan-control-guide (some parts of it predate recent amendments, per the page's own banner).

### 1.2 Bill 109 (More Homes for Everyone Act, 2022) and Bill 23 (More Homes Built Faster Act, 2022)

- Bill 109: site plan decisions must be delegated to staff, the decision timeline moved from 30 to 60 days for non-decision appeals, and municipalities may mandate pre-consultation by by-law. Sources disagree on pre-consultation wording; one Burlington document says the City's ability to mandate it was removed, while a law firm summary says municipalities may now pass by-laws mandating it. Treat as unresolved. [S] https://www.airdberlis.com/insights/publications/publication/at-the-speed-of-lightning-bill-109-more-homes-for-everyone-act-2022-receives-royal-assent ; https://burlingtonpublishing.escribemeetings.com/filestream.ashx?DocumentId=93589 ; https://pub-oakville.escribemeetings.com/filestream.ashx?DocumentId=45522
- Bill 23: residential development of up to 10 units (excluding land lease communities) is exempt from site plan control, and matters of exterior design (character, scale, appearance, design features, sustainable design) were removed from site plan scope, with an exception for exterior access to buildings containing affordable units. [S] https://www.blg.com/en/insights/2022/12/bill-23-in-ontario-the-more-homes-built-faster-act-2022-receives-royal-assent ; https://www.goodmans.ca/insights/article/bill-23-seismic-changes-to-ontario-s-land-use-planning-framework-proposed (written pre-assent; verify).
- A later Ontario consultation proposes further site plan control reform: https://ero.ontario.ca/notice/026-0310 (proposal only; adoption not confirmed).
- Implication for the tool: a drawing set for a 10-unit-or-fewer residential project may not be required at all. Elevations are tied to the 25-unit threshold. These thresholds are legal facts the tool should not hide, but it must not decide applicability for the user.

### 1.3 Complete application, O. Reg. 544/06 and subdivisions

- O. Reg. 544/06 s. 2 says the material required for a subdivision application under Planning Act s. 51(17) is set out in Schedule 1. [S] https://www.canlii.org/en/on/laws/regu/o-reg-544-06/latest/o-reg-544-06.html ; https://www.ontario.ca/laws/docs/060544_eV011.doc
- Schedule 1 items surfaced: owner and agent contact details, a description of the land or a key map, application date, density figures shown on the draft plan. Municipal forms add that the s. 51(17) information must be shown "on the face of the plan" (Whitby) and that the draft plan is drawn to scale with OLS-certified boundaries and a small key map of adjacent owned land and adjacent subdivisions (Wellington). [S] https://www.whitby.ca/media/p0ids1js/pl-application_subdivisioncondominium.pdf ; https://www.wellington.ca/media/file/may-2023-subdivision-condominium-applicationpdf
- Complete application for site plan is a municipal matter driven by Official Plan and the municipality's checklist, not a prescribed drawing list in the Act. Toronto states this: the Planning Application Checklist after pre-application consultation (PAC) lists required materials, and staff may add items. https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/site-plan-control-applications
- Conclusion: the statute fixes WHAT may be required (plans, elevations, sections, facilities and works, and conditions within s. 41(7)). It does not fix sheet size, scale, title block or statistics table format. Those are all municipal.

## 2. Site plan drawing requirements by municipality

### 2.1 City of Toronto (read directly)

**Site Plan terms of reference (ToR), updated Sept 2026 per the page.** https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/application-support-material-terms-of-reference/?accordion=site-plan

- Scale: "Must be drawn to a standard metric scale, legible at 1:100 or 1:200 scale" (also stated for the Concept Site and Landscape Plan).
- Development statistics: "Site and project statistics" and the "Toronto Green Standard Statistics Template".
- Contents:
  - existing buildings shown dashed if to be demolished; proposed ground floor; retained versus new parts distinguished with notes and graphics
  - all property lines, abutting streets and boulevards, adjacent building footprints
  - driveways and parking on site and on adjacent properties
  - existing and proposed electric utilities with dimensioned relationships to the building
  - above-grade overhangs (cantilevers, canopies, balconies), underground structures and ramps
  - proposed buildings dimensioned above and below grade to property lines
  - "Identify grades, as per applicable Zoning By-law definition"
- Easements, reserves, widenings: existing and proposed; ravine by-law limit, top-of-bank setback, trees to be retained, 10 m setback or buffer; watercourses and natural heritage lines.
- Circulation: sidewalks, walkways, patios, stairs, ramps; pedestrian clearway width in plan and section; bicycle circulation, parking and access to storage; POPS and mid-block connections; transit stops; ramp and walkway grading including AODA.
- Driveways, parking: curb cuts, grading, turning radii, traffic signs; parking with tree planting, screening, car share, EV charging; driveways to adjacent properties.
- Waste and loading: loading and service areas and access; at-grade facilities for garbage, recyclables, organics.
- Fire: hydrants, watermain routing, fire routes, Siamese connections.
- Hard and soft landscape: retaining walls, fencing, railings; grading at property lines, driveways, walkways, entrances; plantings, street trees; protected trees within 6 m of the site and tree protection zones (details go on the Landscape and Planting Plan).
- Utilities: above-grade features (hydrants, transformers, poles, light standards), service connections, catch basins, manholes, underground structures.
- Streetscape plan and section with clearway dimensions.
- Toronto Green Standard compliance illustrated where applicable.
- The Site Plan section itself does not specify sheet size, title block, key plan, north arrow, survey reference or digital format. Those come from other sections and from the submission checklists below. (Fetch result noted this explicitly.)

**Landscape and Planting Plan ToR (same page).** Metric scale, preferably matching the Site Plan, with 1:100, 1:200 or 1:500 recommended; existing and proposed easements and encroachments; pedestrian clearway widths; paving materials; plant lists keyed to locations with species, size, height, root condition, native indicated; tree protection notes; soil volumes (Toronto Green Standard: 30 m3 per tree); separate plans for each landscaped roof level.

**Boundary Plan of Survey ToR (same page).** Metric scale (for example 1:100, 1:200, 1:500) preferably matching the site plan; legal description; Ontario Land Surveyor stamp and initials. **Conceptual Grading Plan:** 1:100 or 1:250, north arrow, key plan, legend, benchmarks, street names, prepared by a licensed professional engineer. **Building mass model:** SketchUp 2022 or earlier (preferred) or AutoCAD 2022 or earlier, NAD 1983 CSRS MTM 10 or WGS 84, under 75 MB. (Reported by the fetch of the ToR page.)

**Site Plan Simplified Checklist (4 pages).** https://www.toronto.ca/wp-content/uploads/2026/09/974c-terms-of-reference-site-plan-simplified-checklist.pdf . This is a graphic checklist for the drawing itself. Items read from the PDF:

- Drawing setup: show north arrow; remove revision clouds and notes; annotations legible and not overlapping; "Use consistent lineweights and colours to emphasize essential information"; legends, charts and tables displayed outside the floor plan area; no duplicated notes; metric units only; notes correctly oriented; no floating dimension lines, text consistently aligned.
- Property and site: "Highlight property lines with a thicker lineweight"; clearly delineate existing and proposed boundaries and easements; make diagrammatic lines less prominent; show adjacent building footprints with municipal addresses and primary use (for example "mixed use, 18 storey"); show setback distances to parkland.
- Dimensions: overall building length and depth; setbacks to property lines and adjacent curbs; building face to curb; projections and exterior elements; distances between separate buildings on the same lot; dimension exterior envelope and site features only.
- Built elements: canopies and upper-floor projections as dashed linetypes with projection depth stated; label major spaces with area in m2; show entrances, exterior door swings, fire exits.
- Parking, loading, bikes: dimension all vehicular parking and loading spaces and bike parking; label number of bike racks; show loading clear heights; show driveways, entrances, drop-off zones.
- Circulation: pedestrian, vehicle and service routes; vertical circulation; laneway width and centreline; widening areas; POPS, mid-block connections, transit stops.
- Utilities: manhole covers, hydro and lighting poles, hydrants, transformers, gas meters, vents (grate density), relocated infrastructure highlighted.
- Public realm: pedestrian clearway; tactile walking surface indicators; planters with dimensions; hardscape versus softscape extents; trees within 6 m of the site perimeter; POPS plaque.
- Fire: hydrants and siamese connections with dimension to building entrance; Central Alarm and Control Facility; fire access routes with measurements to entrances; two remotely located FDCs where applicable.
- Landscape detail to dedicated drawings (soil volume plan, planting plan); omit survey overlays and complex grading data from the site plan.
- Example text on the sheet uses mm dimension strings (for example "6000", "9700") and area labels in m2 (for example "63.0 m2").

**Toronto Green Standard (TGS) Statistics Template v4.0 (City Agency version read in full; mid-to-high-rise version exists).** https://www.toronto.ca/wp-content/uploads/2022/04/8e7d-CityPlanning-TGS-ACD-Statistics-TemplateApril2022.pdf . The instruction says to complete the table and "copy it directly onto the Site Plan". Structure (columns are Required / Proposed / Proposed %, except the first block):

- General Project Description, "Proposed": total GFA with breakdown retail, commercial, industrial, institutional/other (m2); total number of residential units.
- Section 1 (ZBA and Site Plan): number of parking spaces; EV spaces (residential and non-residential); long-term bicycle spaces (all uses) and where located (first storey, second storey, first, second, other below-ground levels); short-term bicycle spaces; shower and change facilities; total soil volume (40 percent of site area divided by 66 m2 times 30 m3), soil volume within site, soil volume in public boulevard.
- Section 2 (Site Plan only): short-term bicycle spaces at-grade or first level below grade; publicly accessible bicycle spaces; energized e-bike outlets; total site area (m2); total trees planted; surface parking spaces and shade trees in surface parking; total non-roof hardscape area and portion treated for urban heat island (minimum 75 percent) split by high-albedo, open-grid, tree shade, structure shade, energy structure shade; total plants and native plants; available roof space as green roof, cool roof, solar panels; bird collision deterrence glazing within 16 m of grade (minimum 85 percent treated) split by visual markers, non-reflective glass, building-integrated structures.
- Note: the mid-to-high-rise variants differ in fields. Confirm the current version at https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/toronto-green-standard-version-4/mid-to-high-rise-residential-non-residential-version-4/checklist-templates/

**General drawing rules from the Committee of Adjustment checklist (useful as Toronto's most explicit published drawing hygiene list, though for minor variance and consent, not site plan control).** https://www.toronto.ca/wp-content/uploads/2017/12/9361-Committee-of-Adjustment-Checklist-Digital-Requirements.pdf

- Metric only; imperial "will not be accepted".
- One diagram per page, standard scale (examples 1:100, 1:200, 1:500).
- Drawings must include: municipal address, name of adjacent streets, applicant name, name of firm preparing the plans, drawing title and number, preparation date, dates of revisions, site and project statistics.
- North arrow with cross-references to other plans, elevations and sections.
- "All symbols, hatching and shading must be contained within a legend with notations."
- Font size must be legible on a 215 x 279 mm (8.5 x 11 in) page.
- PDF, Acrobat version 7 or later; multi-page sets combined into one PDF; no password or restrictions; "Drawings must not have any layers"; each file under 10 MB.
- Site statistics on the plan must match the Preliminary Project Review, Zoning Certificate or waiver.
- Site plan content: existing and proposed buildings, setbacks to all lot lines, easements and rights-of-way, buildings on adjacent lots, protected trees (species and DBH) and tree protection zones.
- File naming example: "Survey_100_Main_Street.pdf".

**Toronto digital submission (Application Submission Tool).** Search reports PDF max 25 MB, no layers, PDF version 7 or later, no password, name pattern "File Description_address_st/rd/wy", multi-page sets combined; the full "Technical Requirements and Naming Conventions" document was not located. [S] https://www.toronto.ca/city-government/planning-development/application-forms-fees/application-submission-tool/ ; https://www.toronto.ca/wp-content/uploads/2025/09/8fc0-development-review-site-plan-control-applications-standard-application-checklist-part-lot-control.pdf (this checklist, read directly, instructs applicants to follow the "Technical Requirements and Naming Conventions" and says a Boundary Plan of Survey is always required for Part Lot Control).

**Not found for Toronto:** a prescribed sheet size, title block layout, line weight table or text height for site plans; an explicit mandatory colour rule. The Simplified Checklist's "consistent lineweights and colours" implies colour is accepted.

### 2.2 City of Ottawa [S; Site Plan and Landscape ToRs read directly in December 2026]

- Site Plan ToR ("Updated Dec. 2024" printed on page 1) `[C]`: a two-dimensional drawing based on a Plan of Survey; always required for a complete site plan control application. The ToR defines three components (Site Plan, Concept Plan, Facility Fit Plan); see the new section. https://documents.ottawa.ca/sites/default/files/site_plan_tor_en.pdf
- Mandatory set per the City's site plan control page: Site Plan, Landscape Plan, Grading and Drainage Plan, Site Servicing Plan, Plan of Survey (landscape and servicing may be combined). https://ottv5qa.ottawa.ca/en/planning-development-and-construction/residential-property-regulations/development-application-review-process/development-application-submission/development-applications/site-plan-control
- Site Plan contents surfaced `[C]`: metric units; area of the site; bearings and lengths of all property lines; limits of site development and building locations; natural and artificial features within 5 m of the site limit; dimensions needed for zoning compliance and AODA. `[X]` The qualification excerpt that was cut off reads in full: prepared by a licensed P.Eng., licensed architect or full-member landscape architect, or reviewed by a full CIP member or RPP (Site Plan ToR s. 4, p. 5), not P.Eng. only.
- Grading and Drainage ToR: title block, key plan, north arrow, legend, benchmarks, horizontal and vertical datums, stamped, signed and dated by a qualified professional. https://documents.ottawa.ca/sites/documents/files/grading_drainage_plan_tor_en.pdf
- Landscape Plan ToR `[C]` (with one correction `[X]`: the legend is for "graphic symbols used on the plan", not for lines): bar scale and written metric ratio scale, north arrow oriented to the top of the page, prepared signed and stamped by an OALA full member, retained trees always shown, plant list table with common and scientific names. https://documents.ottawa.ca/sites/default/files/landscape_tor_en.pdf
- `[X]` General site plan technical requirement reported: scale 1:500 or 1:250 metric with enlargements for congested areas. The Site Plan ToR itself gives no numeric scale: it asks only for a legend including "bar scale and written ratio scale" (p. 3). Treat 1:250 or 1:500 as practice, not an Ottawa Site Plan rule.
- Real Ottawa plan sheets show: zoning summary tables with Required and Provided columns, "survey information taken from" notes, KEY PLAN labelled NTS beside a scaled plan (for example 1:150 or 1:200), bar scale in metres, property line bearings and distances in degrees-minutes-seconds. Examples: https://webcast.ottawa.ca/plan/All_Image%20Referencing_Site%20Plan%20Application_Image%20Reference_2024-10-18%20-%20Site%20Plan%20-%20Block%2029%20-%20D07-12-24-0130.PDF ; https://webcast.ottawa.ca/plan/All_Image%20Referencing_Site%20Plan%20Application_Image%20Reference_2025-11-28%20-%20APPROVED%20Site%20Plan%20-%20D07-12-25-0079.PDF
- Now resolved `[C]`: the Site Plan ToR prescribes no sheet size and no title block layout (it lists title, location, date and party names as content). Digital rule: PDFs "unlocked and flattened"; georeferenced CAD/BIM/GIS may be requested (p. 6). Still not seen: Ottawa's Grading and Drainage ToR text (the item above stays `[S]`).

### 2.3 City of Mississauga [S]

- Site Plan Application Process Guidelines (versions 2017, 2019, 2022 and a later one exist; wording differs). https://www.mississauga.ca/wp-content/uploads/2026/08/24115141/Site-Plan-Application-Manual-and-Landscape-Manual.pdf
- Reported content: a "Drawing Requirements" section; standard notes; north arrow; scale; key location plan; the 2022 version adds construction north versus drawing north and the site plan application file number; spot elevations at property boundaries, corners of structures including finished floor elevations, base of significant vegetation to be preserved; limits of development; setbacks from all lot lines.
- Statistics: lot area, frontage, GFA (existing and proposed), unit types, parking required and provided, loading, landscaped areas, buffers.
- Parking and loading dimensions reported in the guidelines: typical parking space 2.6 m x 5.2 m, parallel 2.6 m x 6.7 m, loading 3.5 m x 9 m. Verify against the current manual and zoning by-law before the tool bakes in any number.
- Digital (ePlans): all drawings vector-based (not raster); each sheet as its own file; file names "discipline letter + three-digit sheet number + drawing type" such as "A100 Site Plan", matching the title block; landscape orientation; top right corner of every sheet left blank apart from the border for the City stamp. https://www7.mississauga.ca/Departments/PB/ePlans/Applicant%20Guide%20-%20PAM%20&%20SPA.pdf ; https://www7.mississauga.ca/Departments/PB/ePlansHelp/9.2/9.2%20Applicant%20Upload.pdf
- Not confirmed: mandated sheet size or scale (search found neither).

### 2.4 City of Hamilton [S; confirmed by reading the document, December 2026]

- Site Plan Application Submission Requirements and Information (the file name says May 2026, but every page footer of the document read says "April 2026" `[X]`; use the footer label; 2025 and earlier versions exist). https://www.hamilton.ca/sites/default/files/2026-07/pedapplication-submission-requirements-site-plan-may2026.pdf
- `[C]` for everything in this bullet; the document gives no numeric scale and no sheet size (see the new section). Reported: metric and a standard scale on all drawings; title block with key plan of the subject lands, north arrow, consultant contact details, signed and dated professional stamp, revision column, municipal address, project name, scale; survey plan by an OLS showing net lot area, bearings and dimensions, existing services; site plan drawing showing property lines with bearings and dimensions, right-of-way widenings, easements, existing and proposed buildings, entrances and exits; a Site Statistics Table comparing permitted or required against proposed (lot area, building coverage, GFA, height, parking, landscaped area); geodetic benchmark; building height labelled per the zoning by-law definition.

### 2.5 City of Brampton [S; Draft Drawing Standards read directly, December 2026]

- Draft Drawing Standards (updated May 2022) and Site Plan Review User Guide (appendix D, 2018 version). https://www.brampton.ca/EN/Business/planning-development/DevelopmentApplicationGuidelines/Draft%20Drawing%20Standards.pdf ; https://www.brampton.ca/EN/Business/planning-development/Documents/e-Forms/DevServ/SP-User-Guide-APPENDIX-D.pdf
- Reported, with findings from the document read in full: scale 1:200 for site plan applications `[C]` ("for Site Plan Application scale should be 1:200"); `[X]` no 1:500 option appears in the document; metric only `[C]`; `[X]` the document has no "title block" heading: it asks for a plan title and municipal address, and the City file number once issued; north arrow `[C]`; key plan relative to the nearest intersection of public roads `[C]`; summary statistics `[C]` except that "gross site area" is not listed (the list is lot area, lot coverage, building height, gross building floor area existing and proposed, floor area to be demolished, landscape area ratio, density and proportion of different uses).
- Brampton GIS requirement `[C]`: one 2D CAD file (MicroStation DGN or AutoCAD DWG), georeferenced to UTM Zone 17 NAD83, metres at 1:1, layers per the City's level structure (Appendix A), "preferably 24\" x 36\" (Architectural D size) landscape print format", for Official Plan Amendment, Zoning By-law Amendment and Site Plan applications only. Brampton digital standards exist (Appendix A, Digital Submission Standards, site plan; Appendix A itself was not supplied) and the Peel Group publishes a digital drawing submission manual intended to be accepted across Peel Region, Brampton, Caledon and Mississauga. [S] https://cspuatxwww.brampton.ca/EN/Business/planning-development/Documents/e-Forms/DevServ/AppendixA_Digital_Submission_Standards_SitePlan-1.pdf ; https://www.peelregion.ca/planning/development-services/resources.asp (contents not read)

### 2.6 City of Vaughan [S]

- Complete application list includes a site plan, a site plan accessibility checklist, a GIS-referenced AutoCAD site plan, and GIS-layered PDFs of site plan, landscape plan and elevations. PDFs "georeferenced and layered" per Vaughan's GIS Digital Drawing Submission Standards; applicants email drawings to Planning GIS first and receive a GIS Conformity Letter. https://www.vaughan.ca/sites/default/files/2022-12/Req%20Docs%20-%20Complete%20DP%20App.pdf ; https://www.vaughan.ca/about-city-vaughan/departments/development-and-parks-planning/development-application-submission-process
- Coordinate system: Engineering Design Criteria Appendix F says CAD files georeferenced to UTM on the North American Datum; the Vaughan Metropolitan Centre protocol says NAD83 UTM zone 17N for 2D models. MTM zone 10 was NOT found for Vaughan. https://www.vaughan.ca/sites/default/files/2024-11/Appendix%20F%20-%20Scanned%20Record%20Information.pdf ; https://www.vaughan.ca/sites/default/files/2024-05/VMC%20Submission%20Protocol%20Document.pdf
- The actual GIS Digital Drawing Submission Standards document (layer names) was not found. Engineering Design Criteria Section 3.2 and 1.1.7 hold drafting rules (not read).
- This is the strongest municipal precedent for georeferenced, layered PDF output, in direct contrast with Toronto's "no layers".

### 2.7 City of Markham [S, domain unverified]

- Site Plan Control submission lists: site plan, site statistics sheet, planning justification letter, legal property survey, building elevations, plus a reduced 8.5 x 11 in copy of the site plan; drawings begin with a key map; ePLAN file naming like "A1.0-Site-Plan.pdf"; top right corner reserved for the City's electronic stamp. The results came from a mirror-like domain, so verify at markham.ca. Section H3 "Drawing Requirements" likely holds scale and statistics rules (not read). https://www.markhammuseum.ca/sites/default/files/2025-03/SPC-Quick-Reference-Guide-2025%20.pdf ; https://markhammuseum.ca/sites/default/files/neighbourhood-sevices/ePLAN_Submission_Standards%2B-%2BPlanning%2BApplications.pdf

### 2.8 Regions

- Peel Region site plan process (2009 manual, may be superseded): road widening, daylight triangle (minimum 15 m x 15 m if not already in place) and 0.3 m reserves must be identified on a draft 43R reference plan by the applicant's surveyor and reviewed by the Region. [S] https://peelregion.ca/sites/default/files/2024-08/site-plan-process2009.pdf
- York Region: no drawing standard found.
- Digital drawing manual shared by the Peel Group: contents not read.

### 2.9 Smaller Ontario municipalities (default conventions)

- Dryden and Oxford County: all drawings black and white only unless otherwise specified; 24 x 36 in sheets; Dryden notes drawings larger than 11 x 17 may need standard PDF. [S] https://www.dryden.ca/media/itfbxcrz/site-plan-control-guideline-2024-approved.pdf ; https://webresources.oxfordcounty.ca/documents/zor_spc_guide.pdf
- Barrie: black and white or greyscale for technical drawings. [S] https://www.barrie.ca/planning/landscape-submission-requirements.pdf
- Mono: site plan legible at 1:250, seven full-size copies at 2 x 3 ft (the search quoted "660 cm x 990 cm", which looks like a unit error) plus one 11 x 17 reduction. [S] https://mono.civicweb.net/document/122787/
- Thorold: coloured 11 x 17 copy of site plan, landscaping and elevation rendering. [S] https://www.thorold.ca/en/business-services/resources/PLANNING/Site-Plan-Application-or-Amendment-updated-Jan-07-2021.pdf

## 3. Draft plan of subdivision

### 3.1 Legal basis

- Planning Act s. 51(17) lists the information an applicant must provide; O. Reg. 544/06 Schedule 1 prescribes the form of that information (see 1.3). Neither text was retrievable verbatim. Toronto's ToR paraphrase of the s. 51(17) items (below) is the best read-through available.

### 3.2 City of Toronto (read directly; ToR dated effective July 8, 2026 per the fetch)

https://www.toronto.ca/city-government/planning-development/application-forms-fees/building-toronto-together-a-development-guide/application-support-material-terms-of-reference/

- Draft approval certificate included on each plan submitted at application.
- Registered owner's name, signature and date; Ontario Land Surveyor's name, signature and date.
- State the intended use of the proposed lots and existing uses of adjoining lands.
- Legal address and description; OLS-certified boundaries; highways (including reserves); lot dimensions and layout; natural and artificial features; water supply; soil; contours; available municipal services; restrictions and easements (the s. 51(17) set).
- "Recommended" datum NAD 83 CSRS, with coordinates for at least the four main corners in tabular form.
- Key plan "on a scale of not less than one centimetre to 100 metres" showing applicant-owned adjacent land, adjacent subdivisions, and relationship to the original grant.
- Final approval plans: NAD 83 CSRS with corner coordinates, Final Approval Certificate on each plan submitted for registration, City file number upper right of Part 1, Sheet 1 (condominium wording).
- The ToR section did not state a main-plan scale, sheet size, land use table or digital format.
- Toronto's Official Plan Schedule 3 describes a plan of subdivision as a plan that identifies the legal description and illustrates how a property is proposed to be divided. https://www.toronto.ca/wp-content/uploads/2017/11/904d-cp-official-plan-Schedule-3.pdf
- Toronto's PAC is described as mandatory for draft plan of subdivision in an older City document (2023); confirm. [S] https://www.toronto.ca/wp-content/uploads/2023/03/946c-city-planning-changes-to-city-of-toronto-pre-application-consultation-process.pdf

### 3.3 City of Ottawa [S; Plan of Subdivision ToR read directly, December 2026]

- Plan of Subdivision ToR: must satisfy Planning Act s. 51 and carry the correct signature block; the ToR (p. 2) says the plan "must be referenced to the Horizontal and Vertical Control Network and signed by the property owner" `[X]` (vertical control was missing from the excerpt); the draft plan and revisions must be supplied in AutoCAD or MicroStation format, in metric units, with the reference bearing identified and labelled `[C]`; "If possible" georeferenced in grid format, "MTM zone 9, NAD83" `[C]`; linework must show the subdivision perimeter and every lot, block or part with a clear text label `[C]`. `[X]` The ToR does not itself list streets, lot dimensions or school and park sites; it defers to Planning Act s. 51(17) (p. 2) and requires "the correct signature block". https://documents.ottawa.ca/sites/default/files/plan_subdivision_tor_en.pdf ; https://app06.ottawa.ca/online_services/forms/ds/subdivision_en.pdf ; https://documents.ottawa.ca/sites/default/files/highlight_subdivision_en.pdf
- Conceptual landscape plan: must show road cross-sections leave room for tree planting.
- Resolved `[C]`: the ToR prescribes no scale, no key plan scale (that comes from s. 51(17)(c), one centimetre to 100 metres) and no land use table. It does require two paper copies of each draft plan iteration for legal staff, PDFs "unlocked and flattened", and states that a plan of subdivision "is not valid unless it is an embossed original copy issued by an Ontario Land Surveyor" (p. 2).

### 3.4 Other municipalities

- Wellington County: draft plan drawn to scale; OLS-certified boundaries; locations, widths and names of proposed and abutting highways; small key map. [S] link in 1.3.
- Richmond Hill form lists total units or dwellings per hectare shown on the draft plan. [S] https://www.richmondhill.ca/en/shared-content/resources/documents/2022-Development-Applications/2022-Consolidated-Development-Application-Form.pdf
- Brampton: the Draft Drawing Standards (May 2022) contain a draft plan section and a surveyor's certificate table; see the Brampton findings in the new section at the end of `ontario-plans-of-subdivision-and-survey.md`. Hamilton: the supplied document covers site plans only. Mississauga, Vaughan, Markham: no draft plan drawing standards were reached. Vaughan Block Plan appendix supplies a layer-structure spreadsheet and states UTM zone 17. [S] https://www.vaughan.ca/sites/default/files/2021%20BLOCK%20PLAN%20APPLICATION%20AND%20FEES_final.pdf
- A "land use schedule" table (lots, blocks, areas, units, density) is common on Ontario draft plans, but no municipal source in this research prescribes its layout. See the template in section 7.7, marked common practice.

## 4. Comparison outside Ontario (conventions only)

- Vancouver (development permit checklists): site plan items include address and street names, legal description, north arrow, site dimensions and area, location and dimensions of all buildings; scale varies by checklist (1:50 equivalent quarter-inch, not less than 1/8 in = 1 ft, 1/16 in = 1 ft). Site coverage is handled by a separate impermeable materials guideline. [S] https://vancouver.ca/files/cov/dp-checklist-commercial-and-industrial-buildings.pdf ; https://vancouver.ca/files/cov/dp-checklist-rs-zones.pdf ; https://vancouver.ca/files/cov/checklist-legal-survey-plan-requirements.pdf
- Calgary (development permit checklists): north arrow pointing to the top or left of the page; preferred scale metric 1:100; scale bar; municipal and legal address (plan, block, lot); every element labelled existing or proposed; curbs, driveways, sidewalks, garbage enclosures, overhead poles; photo locations on a key plan. [S] https://www.calgary.ca/content/dam/www/pda/pd/documents/carls/development-permit/rowhouse-new-addition-developed.pdf
- US municipal checklists (about 15 sampled): north arrow, graphic scale and written scale, date on every sheet; property lines with bearings and distances; setbacks and building-to-lot-line distances; required versus proposed lot dimensions and yards; lot coverage calculation; parking required versus provided by use (a parking schedule); scales vary (1 in = 20 ft, 1 in = 50 ft, 1 in = 100 ft). No standard zoning data table appeared, but required-versus-proposed columns are common. [S] https://www.wpb.org/files/assets/city/v/1/development-services/documents/site-plan-checklist.pdf ; https://salemva.gov/DocumentCenter/View/2678/Site-Plan-Checklist-PDF ; https://gloucestercountynj.gov/DocumentCenter/View/898/Site-Plan-Application-with-Checklist-PDF ; https://franklintn.gov/home/showpublisheddocument/31492/637159017132070000 ; https://www.minneapolismn.gov/media/-www-content-assets/documents/Site-Plan-Checklist.pdf
- Common conventions across all: metric (Canada) or US customary, north arrow, bar scale, legal description, dimensioned property lines, setbacks, a required-versus-provided table, existing versus proposed distinguished, municipal and legal address.

## 5. Visual conventions in practice

Most of this is practice, not rule. The only municipal statements found are those cited.

- **Colour:** many Ontario municipalities default to black and white (Dryden, Oxford, Barrie greyscale, Woodstock except facades), a few ask for a coloured reduced copy (Thorold). Toronto allows colour implicitly (Simplified Checklist asks for consistent colours). Design for greyscale legibility and treat colour as an enhancement. Toronto Committee of Adjustment: "All symbols, hatching and shading must be contained within a legend." Toronto's building permit scan guidance asks for 1-bit black and white at 300 dpi, which argues for solid hatches and line-weight distinction. [S] https://www.toronto.ca/services-payments/building-construction/building-permit/before-you-apply-for-a-building-permit/building-permit-application-guides/electronic-submission-guidelines/
- **Line weights (municipal guidance only):** property lines heaviest (Toronto: "thicker lineweight"); canopies and upper-floor projections dashed; diagrammatic lines (circulation arrows) less prominent; demolished buildings dashed. No municipal source gives mm values.
- **Text height:** only rule found is legibility on 8.5 x 11 reduction (Toronto CofA) and an 8.5 x 11 reduced site plan copy requirement (Markham). No mm values.
- **Dimensions:** Toronto example text uses millimetres on dimension strings (for example 6000) and square metres labels (for example 63.0 m2). Ottawa real plans use metres and degrees-minutes-seconds bearings. Ontario plan-of-survey convention is metres with bearings in degrees-minutes-seconds. Pick one linear unit per sheet and state it.
- **Statistics table layouts seen:** Ottawa real plans: "Zoning Summary" with columns Required and Provided plus site statistics. Hamilton: Site Statistics Table comparing permitted or required against proposed. Toronto TGS template: Required, Proposed, Proposed % columns. Brampton: a summary list.
- **Real plan examples to study (public Ottawa application PDFs, read only via search summaries, not described pixel by pixel):** the Block 28 and 29 site plans (file D07-12-24-0130) combine a zoning summary table, survey source note and NTS key plan; approved site plan D07-12-25-0079 shows property line bearings and lengths such as N 32 17 05 W. A detailed visual description of sheet layout could not be made because the PDFs were not openable here. Verify by opening those URLs.

## 6. What a tool must not claim

- Not sealed, signed, stamped or certified. Ontario professional seals (P.Eng., architect, OALA landscape architect, OLS) are professional acts. Municipal ToRs require stamps on grading, landscape and survey (Ottawa, Hamilton, Toronto). The tool must not draw a seal, a stamp or a signature as if executed. Provide an empty, clearly marked placeholder box.
- Not an approved plan, not approved for construction, not a plan of survey. Boundaries are user-entered or imported, not surveyed. Never print "Approved" or "Site Plan Approval" as a status (the Planning Act and Ontario practice reserve that to the approval authority).
- Not a zoning compliance review. Zoning "required" values come from the user. Do not state compliance, and do not assert that an application is complete. Toronto: "It is your responsibility to ensure compliance". https://www.toronto.ca/wp-content/uploads/2025/09/8fc0-development-review-site-plan-control-applications-standard-application-checklist-part-lot-control.pdf
- Not a survey, not a 43R, not a legal description. Do not invent bearings or areas. Bearings should be user-supplied or derived from user geometry and labelled "computed from drawing geometry, not surveyed".
- Do not invent depth, grades, services or tree data.
- Do not claim georeferencing accuracy or CRS conformity unless the tool has actually projected into that CRS.

Recommended disclaimer block (placeholder text, to be printed on the face of every sheet, small, bottom of title block area):

```
DRAFT FOR PROFESSIONAL REVIEW. Not a survey. Not sealed, signed or certified.
Not approved by any municipality or authority. Dimensions, areas and statistics
are computed from the input geometry and user-entered zoning values and must
be verified by the responsible professionals before any submission.
```

Recommended placeholders (empty and visibly marked): `[PROFESSIONAL SEAL]`, `[SIGNATURE / DATE]`, `[OLS SURVEY REFERENCE: plan no., surveyor, date]`, `[CITY FILE NO.]`, `[CITY STAMP AREA]` (leave top right corner clear, per Mississauga and Markham).

## 7. Specification for reproducing compliant Ontario site plan drawings

### 7.1 Legal, municipal and practice separation

| Layer | What it controls | Who is bound |
|---|---|---|
| `[L]` Planning Act s. 41(4), (7), O. Reg. 544/06 Sch. 1 | That plans, elevations and sections for buildings, plus facilities and works, may be required; subdivisions must show s. 51(17) information; conditions limited to s. 41(7) | All Ontario municipalities |
| `[M]` municipal ToRs and checklists | Scale, title block, statistics, digital format, stamps | Each municipality, cited per item |
| `[P]` practice | Line weights, text heights, layout, colour use | Nobody, but expected by reviewers |

### 7.2 Sheet layout diagram (recommended, ISO A1 landscape default, 841 x 594 mm; ARCH D 24 x 36 in alternative)

Common denominator derived from: Toronto (statistics on the plan, legend, north arrow), Hamilton and Brampton (key plan and title block), Ottawa (Required/Provided summary, key plan NTS, survey note), Mississauga and Markham (top right corner clear for City stamp).

```
+----------------------------------------------------------------------------------+
| (border, 10 mm margin; 20 mm binding margin left optional)                       |
|  +---------------------------------------------------------+-------------------+ |
|  |                                                         | [CITY STAMP AREA] | |
|  |                                                         |  (keep clear)     | |
|  |                                                         +-------------------+ |
|  |                                                         | KEY PLAN (NTS)    | |
|  |                                                         |   site marked,    | |
|  |                  DRAWING BODY                           |   nearest         | |
|  |   site plan at 1:200 (or 1:250 / 1:500),                |   intersection    | |
|  |   north arrow top left or right of body,                +-------------------+ |
|  |   bar scale below body,                                 | SITE STATISTICS   | |
|  |   property lines with bearings and distances,           | (Required /       | |
|  |   setbacks, buildings, parking, loading,                |  Provided /       | |
|  |   fire route, landscape, easements, adjacent            |  Compliance note) | |
|  |   streets and buildings                                 +-------------------+ |
|  |                                                         | LEGEND            | |
|  |                                                         +-------------------+ |
|  |                                                         | GENERAL NOTES     | |
|  |                                                         | SURVEY REFERENCE  | |
|  |                                                         +-------------------+ |
|  |                                                         | REVISIONS         | |
|  +---------------------------------------------------------+-------------------+ |
|  |  TITLE BLOCK: project name | municipal address | drawing title and number |   | |
|  |  firm | client | scale | date | revision dates | file no. | seal box |        | |
|  |  disclaimer line                                                          |   | |
|  +--------------------------------------------------------------------------------+
+----------------------------------------------------------------------------------+
```

Right-hand column about 20 to 25 percent of sheet width. For ISO A1 the title block strip is about 40 to 60 mm tall (practice).

### 7.3 Mandatory content checklist with source

Y means the municipality's cited document requires or lists it; blank means not confirmed (not "not required").

| # | Item | Toronto | Ottawa | Mississauga | Hamilton | Brampton | Vaughan | Source |
|---|---|---|---|---|---|---|---|---|
| 1 | Metric units only | Y | Y | Y | Y | Y | Y | CofA checklist; Ottawa ToR; Brampton standards |
| 2 | Standard scale (state it) | Y 1:100, 1:200 | Y, no value given (bar scale plus written ratio scale) [X] | Y | Y, "standard scale", no value [C] | Y 1:200 [C] | | Toronto ToR; Ottawa Site Plan ToR; Hamilton; Brampton; others [S] |
| 3 | North arrow | Y | Y (site plan, landscape, grading; "oriented to top of page") [C] | Y | Y | Y | | Simplified Checklist; ToRs |
| 4 | Bar scale | | Y (Site Plan and Landscape ToRs) [C] | | Y (in title block: "Scale of drawing") | | | Ottawa ToRs |
| 5 | Key plan | Y (grading, servicing) | Y (grading, landscape, Facility Fit) [C] | Y (key location plan) | Y [C] | Y [C] | | ToRs; Hamilton; Brampton |
| 6 | Title block: address, title, date, scale, firm | Y (CofA list) | Y | Y | Y (plus stamp, revision column) | Y (plus file no.) | Y (engineering drafting) | cited above |
| 7 | Property lines with bearings and dimensions | Y (all property lines) | Y | | Y | | | Toronto ToR; Ottawa ToR; Hamilton |
| 8 | Site area | Y (stats) | Y | Y (lot area) | Y (net lot area) | Y | | as above |
| 9 | Adjacent streets, boulevards, adjacent building footprints | Y | Y (features within 5 m) | | | | | Toronto ToR; Ottawa ToR |
| 10 | Existing and proposed buildings, demolition dashed | Y | Y | Y | Y | Y | | Toronto ToR |
| 11 | Dimensions to property lines, setbacks | Y | Y (zoning dims) | Y (all lot lines) | Y | | | Toronto; Ottawa; Mississauga |
| 12 | Entrances and exits | Y | | | Y | | | Toronto; Hamilton |
| 13 | Grades (zoning definition) / spot elevations | Y | | Y | Y (benchmark) | | | Toronto ToR; Mississauga; Hamilton |
| 14 | Parking: dimensioned stalls, accessible, EV | Y | Y (AODA) | Y (dimensioned, accessible) | Y | | | Simplified Checklist; Mississauga 2017 manual |
| 15 | Loading and waste facilities | Y | | Y | | | | Toronto ToR; Mississauga |
| 16 | Bicycle parking with dimensions and count | Y | Y | | | | | Toronto; Ottawa summaries |
| 17 | Fire route, hydrants, siamese | Y | | | | | | Toronto ToR |
| 18 | Sidewalks, walkways, ramps (AODA) | Y | Y | | | | | Toronto ToR; Ottawa ToR |
| 19 | Curb cuts and turning radii | Y | | | | | | Toronto ToR |
| 20 | Sight (daylight) triangles | | | | Y: widening or daylight triangles dimensioned; visibility triangles at every access driveway, with a prescribed note [C] | | | Peel (15 x 15 m, 2009) [S]; Hamilton |
| 21 | Easements, reserves, widenings | Y | Y | | Y | | | Toronto ToR; Hamilton |
| 22 | Landscaping: trees to be retained, trees within 6 m, TPZ | Y | Y (landscape) | Y | | | | Toronto ToR |
| 23 | Existing utilities: poles, hydrants, manholes | Y | | | Y (services) | | | Toronto; Hamilton |
| 24 | Site statistics table | Y | Y (zoning summary) | Y | Y | Y | | Toronto ToR; Ottawa plans; Hamilton |
| 25 | Legend with all symbols and hatches | Y (CofA) | Y (landscape ToR) | | | | | CofA checklist; Ottawa landscape ToR |
| 26 | Survey reference | | Y (based on Plan of Survey) | | Y (OLS) | | | Ottawa ToR; Hamilton; real Ottawa sheets |
| 27 | Professional stamp and signature | Y (grading, survey) | Y | | Y | | | ToRs |
| 28 | PDF, one sheet per file or combined | Y (combined, no layers) | Y (unlocked and flattened) [C] | Y (one sheet per file, vector) | Y (PDF, no password; named IndexNumber_CondensedAddress_CondensedName_Date) [C] | PDF/CAD per GIS requirement [C] | Y (layered, georeferenced) | conflicting: see 7.8 |
| 29 | Adjacent property driveways | Y | | | | | | Toronto ToR |
| 30 | TGS statistics on the plan | Y (if TGS applies) | | | | | | Toronto ToR, TGS template |

### 7.4 Common denominator Ontario site plan (default output)

Contents (all should render, each switchable, with placeholder fallbacks where the user has not supplied data):

1. Property boundary, heaviest line, bearings in degrees-minutes-seconds and lengths in metres on every segment, with corner labels or pins. Mark "bearings user-supplied" or "computed".
2. Setback lines and dimensioned setbacks from each building face to each lot line, required versus provided.
3. Building footprints with overall length and depth, height label, use label, area (m2), entrances, fire exits.
4. Existing buildings to be demolished: dashed, labelled "TO BE DEMOLISHED".
5. Parking: stall dimensions, aisle width, accessible stalls (counted separately), EV, bicycle (long and short term), loading with clear height.
6. Driveways with curb cuts, radii, sidewalk and walkway extents, fire route, hydrants.
7. Easements and widenings labelled with purpose and width; daylight triangles where entered by the user.
8. Landscape: soft landscape hatch, trees (existing retained, removed, proposed), tree protection zones; detail deferred to the landscape plan.
9. Abutting streets labelled with names and right-of-way width, adjacent building footprints with address and use.
10. North arrow, bar scale and written ratio, key plan, legend, general notes, survey reference, title block, revision table, disclaimer, placeholders (7.9).

### 7.5 Site statistics table template (columns and rows)

Columns: `Item | Zoning By-law reference | Required or permitted | Provided | Unit | Notes`. Toronto uses Required / Proposed / Proposed %. Ottawa and Hamilton use Required (permitted) versus Provided (proposed). This layout satisfies all three.

Rows (Toronto, Hamilton, Mississauga, Brampton, Ottawa union; `[P]` where no municipal source):

| Row | Basis |
|---|---|
| Municipal address and legal description | Toronto CofA list; Mississauga; Calgary and Vancouver |
| Zoning designation and by-law number | Ottawa plan tables; Hamilton `[P]` |
| Lot area (gross and net after widenings) | Hamilton, Mississauga, Brampton, Toronto TGS "total site area" |
| Lot frontage | Mississauga |
| Gross floor area, total and by use | Toronto TGS; Mississauga; Brampton |
| Floor area to be demolished | Brampton |
| Building coverage (m2 and percent) | Hamilton; Brampton |
| Building height (m and storeys, per zoning definition) | Hamilton; Brampton; Toronto "grades as per zoning" |
| Setbacks: front, rear, interior side, exterior side | Ottawa tables; Hamilton; Mississauga |
| Landscaped area (m2 and percent) | Hamilton; Brampton "landscape area ratio" |
| Number of dwelling units, by type, and density (units per hectare) | Toronto TGS; Mississauga; Richmond Hill form (draft plan) |
| Vehicle parking: required, provided, accessible, EV | Toronto TGS; Mississauga; Ottawa |
| Visitor parking | `[P]` |
| Bicycle parking: long-term, short-term | Toronto TGS |
| Loading spaces | Mississauga |
| Amenity area (indoor and outdoor) | Ottawa summaries `[S]` |
| Soil volume and trees (if Toronto) | Toronto TGS |

Footer line: `Values marked "user input" are not verified against the Zoning By-law.`

### 7.6 Symbols and labelling conventions

- Line types: solid heavy for property line; chain-dot (long dash, dot) for setback and easement lines `[P]`; dashed for demolished buildings, canopies and upper-floor projections (Toronto Simplified Checklist); thin for dimensions and leaders.
- Building footprint: solid fill (light grey) or diagonal hatch for proposed, dashed outline with no fill for demolished, outline only for adjacent buildings. Keep every hatch in the legend (Toronto CofA).
- Labels on every building: use, storeys and height, area in m2 (Toronto checklist example).
- Parking stalls drawn to scale, accessible stalls with the International Symbol of Access (confirm size with municipal accessible parking by-law) `[P]`.
- Dimension style: millimetres on site plan strings as in Toronto's checklist examples, or metres to two decimals (Ottawa plans); one unit per sheet, tick or arrow terminators, extension lines not touching objects `[P]`.
- Bearings: degrees-minutes-seconds (Ottawa real plans) with N or S first and E or W last.
- Tree symbols: circle with canopy radius; retained trees solid, removed trees crossed, proposed trees open; protection zone dashed.
- Street names in all-caps along the right-of-way, ROW width in metres.
- Notes numbered, not duplicated across the drawing set (Toronto).
- No revision clouds on submission copies of the Toronto concept plan view (Simplified Checklist); keep revision history in the revision table.

### 7.7 Draft plan of subdivision drawing

Common content (Toronto ToR, Ottawa ToR, Wellington, Whitby `[S]` where marked):

- Title: "Draft Plan of Subdivision of Part of Lot ..., Concession ..., Geographic Township of ..., now City of ..." (Ontario convention `[P]`; no source quoted).
- Owner's certificate: registered owner name, signature, date. Surveyor's certificate: OLS name, signature, date (Toronto ToR).
- Draft approval certificate on the plan (Toronto ToR).
- Boundary of the subdivision, dimensioned, with lot and block numbers; every lot, block or part labelled (Ottawa). Street names and widths, including reserves (Toronto, Wellington).
- Intended use of lots and existing uses of adjoining land (Toronto).
- Natural and artificial features, contours, services, easements (s. 51(17) via Toronto).
- Corner coordinates in NAD 83 CSRS in tabular form (Toronto "recommended"). Reference bearing identified and labelled (Ottawa).
- Key plan at 1 cm to 100 m or larger showing adjacent owned land and adjacent subdivisions (Toronto ToR).

Land use schedule `[P]` (no municipal source specifies layout; confirm with municipal ToR):

| Land use | Lots or blocks | Units | Area (ha) | Percent of gross area |
|---|---|---|---|---|
| Single detached residential | Lots 1-n | | | |
| Townhouse blocks | Blocks a-b | | | |
| Park | Block c | | | |
| Stormwater management | Block d | | | |
| Roads (local, collector) | | | | |
| Reserves 0.3 m | | | | |
| Total | | | | 100 |

### 7.8 Digital output recommendations and the conflict to handle

- Municipalities disagree. Toronto: PDF, no layers, 10 MB (CofA) or 25 MB (Application Submission Tool, reported), no password. Mississauga: vector PDFs, one sheet per file, file names by sheet number. Vaughan: georeferenced, layered PDFs plus a GIS-referenced AutoCAD file. Ottawa subdivision: AutoCAD or MicroStation CAD with labelled reference bearing.
- Recommended tool outputs: (a) a flattened vector PDF without layers or password as default; (b) one PDF per sheet and a combined PDF; (c) a layered, georeferenced PDF and a DXF with a documented layer scheme, using an export option; (d) naming per sheet (for example "A100 Site Plan"); (e) explicit coordinate system choice in export settings, with MTM zone 10 (EPSG:2952, NAD83(CSRS)) as a Toronto-area option and UTM zone 17N (EPSG:26917) as the Vaughan option, labelled as the user's choice. These EPSG codes are common knowledge, not cited from a municipal source in this research.
- Keep the top right corner of each sheet clear for a City stamp (Mississauga, Markham).

### 7.9 Recommended styling (practice, not rule; values at plot size on A1 at 1:200 unless stated)

No municipal source found gives mm values. These are conventional drafting recommendations and must be labelled as defaults the user can change.

| Element | Line weight (mm) | Notes |
|---|---|---|
| Sheet border | 0.7 | |
| Property line | 0.70 (heaviest on plan), chain line | Toronto asks for "thicker lineweight" |
| Proposed building outline | 0.50 | |
| Existing building to remain | 0.35 | |
| Demolished building | 0.35 dashed | |
| Setback and easement lines | 0.25 dash-dot | |
| Curbs, paving edges | 0.25 | |
| Parking stall lines | 0.18 | |
| Dimension and extension lines | 0.13 | |
| Hatch lines | 0.09 to 0.13 | Light, readable in 1-bit scan |
| Grid and key plan background | 0.09 | |

| Text | Height at plot size (mm) |
|---|---|
| Sheet title in title block | 6 to 8 |
| Section headings (LEGEND, NOTES) | 3.5 to 5 |
| Table body | 2.5 to 3 |
| Dimension text | 2.5 to 3 |
| Labels on plan (building use, street names) | 3.0 to 3.5, street names 3.5 to 5 |
| Notes | 2.0 to 2.5 |

- Fonts: single sans-serif, no more than two weights `[P]`. All text must remain readable when the sheet is reduced to 8.5 x 11 in (Toronto CofA and Markham). Check: at A1 plotted to Letter, the reduction factor is about 0.32, so a 2.5 mm height becomes about 0.8 mm (about 2.3 pt), too small. For reduced-copy legibility use 4.0 mm minimum or accept that the reduction is for context only. This is a real design tension and the tool should offer a "reduced copy" style with larger text.
- Colour: design greyscale first (distinct hatches, distinct line types). Add colour as an optional layer (tree green, water blue, accessible blue). Keep fills light so scans stay legible.
- Northing: north up by default. Calgary says north arrow pointing to the top or left of the page. Mississauga distinguishes construction north from drawing north. Offer both when the site is rotated.

## 8. Not confirmed (need a person with access to open the sources)

1. Verbatim text of Planning Act s. 41(4), (4.1) to (4.2), (7) and s. 51(17). Only fragments confirmed. Check https://www.ontario.ca/laws/statute/90p13 on the day of use.
2. Exact O. Reg. 544/06 Schedule 1 draft plan list (scale, key plan).
3. Bill 109 pre-consultation wording, current status of the 2026 site plan reform proposal at https://ero.ontario.ca/notice/026-0310.
4. Resolved in December 2026 (documents read): Ottawa Site Plan ToR, Landscape ToR and Plan of Subdivision ToR, Hamilton item list, Brampton Draft Drawing Standards. Neither Ottawa nor Hamilton nor Brampton prescribes a sheet size or numeric scale in these documents except Brampton's 1:200 and its preferred 24 x 36 in CAD print format. Still open: Mississauga Drawing Requirements section, Vaughan GIS Digital Drawing Submission Standards (layer names), Markham Section H, Brampton Appendix A level structure.
5. Any municipal rule giving line weights, text heights, hatch patterns for site plans (none found), or a mandated sheet size (none found; only Mono 2 x 3 ft, Oxford and Dryden 24 x 36 in, and Toronto's "legible at letter size").
6. Toronto's "Technical Requirements and Naming Conventions" document (not located) and exact PDF size limit (10 MB in CofA checklist vs 25 MB in search reports for the Application Submission Tool).
7. Sight triangle drawing requirements beyond Peel's 2009 15 m x 15 m daylight triangle. York Region standards.
8. Toronto mid-to-high-rise TGS template field list (only the City Agency variant read).
9. Real example site plan pages: the Ottawa PDFs cited could not be opened, so their visual layout is inferred from search summaries.
10. Markham domain authenticity (see section 0).

## Appendix: Planning Act text verified from e-Laws

Read from https://www.ontario.ca/laws/statute/90p13 (consolidation period from November 30, 2026 to the e-Laws currency date). Verbatim; this supersedes any summary above.

### s. 41(4)

> (4) No person shall undertake any development in an area designated under subsection (2) unless the authorized person referred to in subsection (4.0.1) or, where an appeal has been made under subsection (12), the Tribunal has approved one or both, as the authorized person may determine, of the following:
>
> 1. Plans showing the location of all buildings and structures to be erected and showing the location of all facilities and works to be provided in conjunction therewith and of all facilities and works required under clause (7) (a), including facilities designed to have regard for accessibility for persons with disabilities.
>
> 2. Drawings showing plan, elevation and cross-section views for each building to be erected, except a building to be used for residential purposes containing fewer than 25 dwelling units, which drawings are sufficient to display,
>
> (a) the massing and conceptual design of the proposed building;
>
> (b) the relationship of the proposed building to adjacent buildings, streets, and exterior areas to which members of the public have access;
>
> (c) the provision of interior walkways, stairs, elevators and escalators to which members of the public have access from streets, open spaces and interior walkways in adjacent buildings;
>
> (d) Repealed : 2026, c. 8, Sched. 1, s. 7 (1).
>
> (d.1) matters relating to exterior access to each building that will contain affordable housing units or to any part of such building, but only to the extent that it is a matter of exterior design, if the municipal by-law passed under subsection (2) and the official plan to which the by-law gives effect both include provisions relating to policies described in subsection 16 (4) and both include requirements or standards for exterior access to buildings that will contain affordable housing units;
>
> (e) the elements on any adjoining highway under a municipality’s jurisdiction, including trees, shrubs, hedges, plantings or other ground cover, paving materials, street furniture, curb ramps, waste and recycling containers and bicycle parking facilities, if an official plan and a by-law passed under subsection (2) that both contain provisions relating to such matters are in effect in the municipality, but only to the extent that such elements are necessary to address matters of health, safety, accessibility or the protection of adjoining lands; and
>
> (f) facilities designed to have regard for accessibility for persons with disabilities. R.S.O. 1990, c. P.13, s. 41 (4); 2002, c. 9, s. 56 (1); 2006, c. 23, s. 16 (3, 4); 2009, c. 33, Sched. 21, s. 10 (9); 2016, c. 25, Sched. 4, s. 5; 2017, c. 23, Sched. 5, s. 80; 2022, c. 12, Sched. 5, s. 7 (2); 2022, c. 21, Sched. 9, s. 11 (2); 2026, c. 8, Sched. 1, s. 7 (1); 2026, c. 8, Sched. 7, s. 8 (1).
>

### s. 41(7), clauses (a) to (c)

> (7) As a condition to the approval of the plans and drawings referred to in subsection (4), a municipality may require the owner of the land to,
>
> (a) provide to the satisfaction of and at no expense to the municipality any or all of the following:
>
> 1. Subject to the provisions of subsections (8) and (9), widenings of highways that abut on the land.
>
> 2. Subject to the Public Transportation and Highway Improvement Act , facilities to provide access to and from the land such as access ramps and curbings and traffic direction signs.
>
> 3. Subject to subsection (9.2), off-street vehicular loading and parking facilities, either covered or uncovered, access driveways, including driveways for emergency vehicles, and the surfacing of such areas and driveways.
>
> 4. Walkways and walkway ramps, including the surfacing thereof, and all other means of pedestrian access.
>
> 4.1 Facilities designed to have regard for accessibility for persons with disabilities.
>
> 5. Facilities for the lighting, including floodlighting, of the land or of any buildings or structures thereon.
>
> 6. Walls, fences, hedges, trees, shrubs or other groundcover or facilities for the landscaping of the lands or the protection of adjoining lands.
>
> 7. Vaults, central storage and collection areas and other facilities and enclosures for the storage of garbage and other waste material.
>
> 8. Easements conveyed to the municipality for the construction, maintenance or improvement of watercourses, ditches, land drainage works, sanitary sewage facilities and other public utilities of the municipality or local board thereof on the land.
>
> 9. Grading or alteration in elevation or contour of the land and provision for the disposal of storm, surface and waste water from the land and from any buildings or structures thereon;
>
> (b) maintain to the satisfaction of the municipality and at the sole risk and expense of the owner any or all of the facilities or works mentioned in paragraphs 2, 3, 4, 5, 6, 7, 8 and 9 of clause (a), including the removal of snow from access ramps and driveways, parking and loading areas and walkways;
>
> (c) enter into one or more agreements with the municipality dealing with and ensuring the provision of any or all of the facilities, works or matters mentioned in clause (a) or (d) and the maintenance thereof as mentioned in clause (b) or with the provision and approval of the plans and drawings referred to in subsection (4);
>

### s. 51(17)

> (17) The applicant shall provide the approval authority with the prescribed information and material and as many copies as may be required by the approval authority of a draft plan of the proposed subdivision drawn to scale and showing,
>
> (a) the boundaries of the land proposed to be subdivided, certified by an Ontario land surveyor;
>
> (b) the locations, widths and names of the proposed highways within the proposed subdivision and of existing highways on which the proposed subdivision abuts;
>
> (c) on a small key plan, on a scale of not less than one centimetre to 100 metres, all of the land adjacent to the proposed subdivision that is owned by the applicant or in which the applicant has an interest, every subdivision adjacent to the proposed subdivision and the relationship of the boundaries of the land to be subdivided to the boundaries of the township lot or other original grant of which the land forms the whole or part;
>
> (d) the purpose for which the proposed lots are to be used;
>
> (e) the existing uses of all adjoining lands;
>
> (f) the approximate dimensions and layout of the proposed lots;
>
> (f.1) if any affordable housing units are being proposed, the shape and dimensions of each proposed affordable housing unit and the approximate location of each proposed affordable housing unit in relation to other proposed residential units;
>
> (g) natural and artificial features such as buildings or other structures or installations, railways, highways, watercourses, drainage ditches, wetlands and wooded areas within or adjacent to the land proposed to be subdivided;
>
> (h) the availability and nature of domestic water supplies;
>
> (i) the nature and porosity of the soil;
>
> (j) existing contours or elevations as may be required to determine the grade of the highways and the drainage of the land proposed to be subdivided;
>
> (k) the municipal services available or to be available to the land proposed to be subdivided; and
>
> (l) the nature and extent of any restrictions affecting the land proposed to be subdivided, including restrictive covenants or easements. 1994, c. 23, s. 30; 1996, c. 4, s. 28 (3); 2016, c. 25, Sched. 4, s. 8 (1).
>


## Documents supplied for review (December 2026)

Five municipal documents were supplied after the first pass of this research and read in full: the City of Ottawa Site Plan, Landscape Plan and (for the subdivision file) Plan of Subdivision Terms of Reference, the City of Hamilton site plan submission requirements, and the City of Brampton draft drawing standards. This section covers the site plan, landscape and Hamilton material; the Brampton draft plan material and Brampton's full 21 item site plan checklist, the Ottawa Plan of Subdivision ToR, the Ottawa example subdivision drawing set and the Ottawa Park Development Manual are in the same-titled section of `ontario-plans-of-subdivision-and-survey.md`. Page numbers are the printed page numbers of each document. Quotes are short and only for prescriptive items. These are municipal publications and each one says staff may add requirements at pre-consultation.

### A. City of Ottawa, Site Plan Terms of Reference

- **Document:** "Site Plan Terms of Reference", City of Ottawa, "Updated Dec. 2024", 6 pages. https://documents.ottawa.ca/sites/default/files/site_plan_tor_en.pdf
- **Three components (p. 1):** Component 1 Site Plan; Component 2 Concept Plan; Component 3 Facility Fit Plan. A Site Plan is "based off a Plan of Survey" and is "the base for other drawing submissions, including the Grading and Drainage Plan, Landscape Plan, and Tree Conservation Report, with detail removed as appropriate" (p. 1). A Site Plan is always required for a complete site plan control application (p. 2). The Concept Plan applies to larger or multi-owner or phased sites (list on p. 2); the Facility Fit Plan applies where a Park Planner has identified land conveyance (p. 2).

Component 1, Site Plan, checklist (pp. 3 and 4; "in metric", "as applicable"):

- [ ] Title, location and date of project.
- [ ] Name and address of developer/owner and applicant; architect(s), designer(s), engineer(s) and surveyor(s).
- [ ] Legend including "bar scale and written ratio scale, and any graphic symbols used on the plan". No numeric scale and no sheet size are given.
- [ ] North arrow "oriented to top of page".
- [ ] Area of site, and "bearings and lengths of all property lines".
- [ ] Location, size and type of all existing and proposed buildings and structures, with their distance from front, rear and side lot lines.
- [ ] "Clear delineation of limits of the site development", with buildings, site features and landscape elements on adjacent land "within a 5-meter limit of the site development", and the public rights of way.
- [ ] Natural and artificial features "within 5 meters of limit of site development" (railways, watercourses, drainage ditches, banks, wetlands, trees, wooded areas, wells, septic tanks).
- [ ] Areas labelled by function, type or use (landscape, parking, access points).
- [ ] PIN(s) or legal description, and "a statement of where the property boundary information was derived from".
- [ ] Location, width and name of roads within or abutting the land, stating whether each is an unopened road allowance, a public travelled road, a private road or a right of way.
- [ ] Existing features to be retained, removed or relocated.
- [ ] Gross floor area of all buildings, with dwelling unit types and other uses by floor area.
- [ ] Pedestrian walking areas and surface treatment or materials.
- [ ] Dimensions of buildings, roads, radii of turns, overhead clearances, parking areas with defined spaces, electric vehicle charging, steps, terraces, fences, walks, aisles and private approaches.
- [ ] Dimensions required for zoning compliance and AODA.
- [ ] Existing and proposed fire hydrants, proposed fire route and fire route sign locations.
- [ ] Snow storage.
- [ ] Waste and recycling enclosure location, design details and dimensions.
- [ ] Bicycle parking location, design details and dimensions.
- [ ] Location and nature of easements.
- [ ] Phasing.

Component 2, Concept Plan (pp. 4 and 5), additional content: proposed uses, current adjacent uses, sidewalks, bicycle pathways and other transportation facilities, existing and proposed parks, schools, transit and community services, open spaces including privately owned public spaces, "building massing including heights and stepbacks", existing and proposed lotting patterns within adjacent blocks, building footprints on adjacent lands, development parcel layout with setbacks and entrances, service areas (ramps, loading, waste) and phasing.

Component 3, Facility Fit Plan (p. 5): the Site Plan items "but for the park block"; a key plan showing the park block within the development; optional overlay on an aerial photo; "critical dimensions of all park amenities including buffers and setbacks"; grading across the park block and its context; existing vegetation and special features to preserve. It "must be prepared, signed, and stamped by a full member of the Ontario Association of Landscape Architects" (p. 5).

Qualifications and submission:

- [ ] A Site Plan "should be prepared by a Licensed Professional Engineer (P.Eng.) or Licensed Architect or Landscape Architect (Full Member) or reviewed by a full Member of the Canadian Institute of Planners and/or Registered Professional Planner" (p. 5).
- [ ] Electronic copies "in Adobe .PDF format ... unlocked and flattened"; georeferenced CAD/BIM/GIS files "may be requested" (p. 6).

### B. City of Ottawa, Landscape Plan Terms of Reference

- **Document:** "Landscape Plan Terms of Reference", City of Ottawa, 7 pages, no date printed (file properties indicate mid 2023). https://documents.ottawa.ca/sites/default/files/landscape_tor_en.pdf
- **When required (p. 1):** site plan control, plans of subdivision and plans of condominium; a high-level conceptual plan may be asked for with zoning or official plan amendments. It must be "prepared, signed and stamped by a full member of the Ontario Association of Landscape Architects" (p. 2).

General plan elements (p. 2):

- [ ] Title, date and version of the plan.
- [ ] Name and address of the subject property; developer/owner and agent(s); designer(s), engineer(s) and surveyor(s).
- [ ] Legend with bar scale, written ratio scale in metric, graphic symbols, and north arrow "oriented to top of page".
- [ ] Key plan showing the location of the site.
- [ ] Professional seal of the landscape architect.
- [ ] Property boundary with property line and road right of way, limits of construction, legal description, easements.
- [ ] Surrounding landscape context on adjacent sites and the public right of way.

Vegetation (pp. 2 to 4):

- [ ] Existing trees and plants on site and in the adjacent road allowance, including boundary trees, each with species, size in centimetres, condition, ownership (City or private) and whether retained, removed or relocated. Retained trees are always shown on the Landscape Plan.
- [ ] Tree protection and mitigation described or drawn for retained trees, consistent with the Tree Conservation Report.
- [ ] Natural features and their setbacks from proposed site features.
- [ ] Proposed vegetation listed by type (trees, shrubs, ground cover) with common and scientific names, "the code or key used on the plan (i.e., 'QR' for Quercus rubra / Red Oak)", size at planting, quantity by species and by ownership, a native yes/no flag, and other specifications such as spacing.
- [ ] Tree planting details for soft and hard surface planting.
- [ ] Soil volume: "a marked off horizontal area of soil and expected depth of uncompacted soil to calculate volume" for each planted tree (p. 4).
- [ ] Low impact development elements where applicable.
- [ ] Canopy projection: "a projection of the future canopy cover for the site to 40 years", with the calculations "shown on the plan" (p. 4).

Site features and design details (pp. 5 and 6): unstable slopes, floodplain, watercourses, railway corridors, offsets and setbacks, existing pipes, services and utilities (overhead and underground), building footprints; transformer boxes, utility pedestals, light standards, street signs, mailboxes, bus stops, bike racks, snow storage, waste enclosures, stormwater management facilities, parking, EV charging; retaining walls, railings, stairs, accessibility indicators such as TWSIs, site furniture, play equipment, bike and stroller parking, food gardens, shade structures, public art, acoustical and wildlife fencing, recreation amenities, water features and signs; soft landscaped areas "noting seed, sod or other ground treatments"; pedestrian areas and multi-use pathways with surface materials. Details may go on a separate detail sheet. The plan "may be more than one page" (p. 6).

Consistency (p. 6): information must be consistent with the site plan, grading and servicing plans, tree conservation report, environmental impact study, composite utility plan and design briefs.

Digital submission (p. 7), for the final plan: a georeferenced CAD or GIS file in which "all trees to be planted shall be identified on one, or several, if necessary, trees only layer(s)" named such as `NEW_TREES` or `NEW_TREES1`; attribute table with identifying number, species (common and Latin), size at planting, lot location (front, side), ownership, season and year to be planted if known, and tree guard details; coordinate space stated, "Ottawa MTM, NAD 83, Zone 9"; species naming convention "<Genus Species>" for the common name (for example `Maple Sugar`) and `<Genus species>` for the Latin name (`Acer saccharum`).

### C. City of Hamilton, Site Plan Application Submission Requirements and Information

- **Document:** "Site Plan Application Submission Requirements and Information", Planning and Economic Development Department, City of Hamilton, page footers read "April 2026", 19 pages; the file name says May 2026. https://www.hamilton.ca/sites/default/files/2026-07/pedapplication-submission-requirements-site-plan-may2026.pdf
- **Application package (pp. 2 and 3):** cover letter, form, fee, Survey Plan, Site Plan, Building Elevations, Zoning Compliance Review Letter, and either the Formal Consultation outputs or a Complete Application Compliance Summary. All plans must be "in digital (PDF) format", "without a password and/or restrictions", "in metric measurement", and "prepared and stamped / signed by qualified professionals" (p. 3). File names: "IndexNumber_CondensedAddress_CondensedName_Date (with no spaces)", for example `04_71MainSTW_SitePlan_02-07-2025` (p. 4). Submitted through a link requested from the Planning Division.

A. General drawing requirements, all drawings (p. 6):

- [ ] All measurements metric; "All drawings must have a standard scale" (no value given).
- [ ] Title block containing: key plan (location of subject lands); north arrow; consultant's name and contact information; professional stamp, signed and dated; date of plan preparation with a revision column "(numbered and dated)"; municipal address; project name; scale of drawing.

B. Survey Plan by an OLS (p. 6): net lot area in metric; property bearings, dimensions and stakes; location and size of existing watermain, hydro poles, Bell vaults; location and type of the closest existing fire hydrants.

C. Site Plan drawing (pp. 6 to 9):

- [ ] Property lines with bearings and dimensions; front, side and rear lot lines identified.
- [ ] Right-of-way widenings and daylight triangles dimensioned, with the notation "lands to be dedicated to the City of Hamilton for right-of-way widening purposes".
- [ ] Easements, rights of way and road reserves; adjacent street names.
- [ ] Existing buildings and structures with a notation of retained or removed; existing and proposed hydro poles and vaults; outline of existing buildings on adjacent properties; entrances and exits.
- [ ] Phasing line, and a "Details of Development chart for each phase", when phased.
- [ ] The Undertaking (Schedule 4, p. 19) and the Site Plan notes (below) printed on the drawing.
- [ ] Site Statistics Table (below).
- [ ] Built form: location and dimensions of buildings, additions and accessory structures; setbacks to front, side and rear yards "(indicate min. / max. required by Zoning By-law)"; building blocks numbered with unit counts in the form "BUILDING NO. 2 / FOUR (4) DWELLING UNITS"; minimum distance between buildings. A note asks that dimensions be sufficient "to allow minor changes".
- [ ] Streetscape: municipal sidewalks "must be shown to be continuous through driveways"; removal of redundant driveways noted, with curb and boulevard restored to City standards.
- [ ] Pedestrian network: barrier-free access and designated parking.
- [ ] Vehicular network: all access driveways with width and radius; "visibility triangles at all access driveway entrances"; closest fire hydrant, existing and proposed; traffic circulation and fire route signs; fire access routes.
- [ ] Parking layout and ramps with minimum dimensions "(e.g. 6 m min.; 2.7 m min. - typical)"; underground parking layout for each level.
- [ ] Waste: location and screening, details on a separate sheet, interior garbage areas.
- [ ] Miscellaneous: interior walkways, stairs, entrances, interior amenity areas; landscaped areas and fences, barriers and retaining walls with heights; signs and setbacks; floor area breakdown including basements, cellars and mezzanines; floor plans where applicable; "existing vegetation with drip lines".

Site Statistics Table (pp. 6 and 7), two value columns:

| Row | Permitted / Required | Proposed |
|---|---|---|
| Net Lot Area (m2) | | |
| Building Coverage (max.) | | |
| Gross Floor Area (max.) | | |
| Building Height (max.) | | |
| Number of Storeys | | |
| Number of Residential Units (max.) | | |
| Number of Parking Spaces | | |
| Number of Loading Spaces | | |
| Landscaped Area (min.) | | |

Required "Notes on Site Plan" (pp. 8 and 9), ten notes, paraphrased except for numbers: (1) municipal services work to the satisfaction of the Director of Planning and Chief Planner; (2) fire route signs and 3-way fire hydrants to the satisfaction of the Fire Department at the owner's expense; (3) main driveway dimensions at the property line are "plus or minus 7.5 m unless otherwise stated"; (4) driveway grades "within 5% maximum grade" for the first 7.5 m from the property line and "within 10% maximum grades" thereafter; (5) the plan does not exempt the contractor from permits (a list: building, sewer and water, road cut, relocation of services, approach, encroachment, Committee of Adjustment, sign); (6) abandoned accesses removed and curb and boulevard restored with sod; (7) a visibility triangle note: "__ metre by __ metre visibility triangles in which the maximum height of any objects or mature vegetation is not to exceed a height of 0.60 metres above the corresponding perpendicular centreline elevation of the adjacent street"; (8) signage is not part of the site plan process and must comply with the City sign by-law; (9) lighting directed on site, no spill to neighbours or street; (10) a "CALL BEFORE YOU DIG" utility locate note.

D. Minimum grading information (pp. 9 and 10): description of the geodetic benchmark; existing and proposed elevations on the subject and adjacent lands showing drainage patterns; catch basins, swales, retaining walls, berms, accesses and drainage courses; ground floor and minimum basement floor elevations; how roof leaders drain (overland or to storm sewer); conceptual stormwater management detail.

E. Building elevations (p. 10): an elevation of each façade; building materials and colours labelled; height "as per Zoning By-law definition of 'height' and 'grade'"; average grade indicated; rooftop mechanical and its screening. A perspective or section is optional.

F. Lighting plan for public parking lots (p. 10): fixture locations, fixture type with wattage, voltage and lamp type, photometric data in foot-candles (a 5 F.C. level is named for the Hamilton Parking Authority outdoor lots), and the location of adjoining residential buildings.

Professional stamp (pp. 10 and 11): plans are stamped by qualified professionals (OAA, OLA, RPP, P.Eng. or a combination); elevations by an architect or engineer except minor projects (a BCIN designer may stamp Part 9 buildings); grading and landscape plans by an architect, engineer or landscape architect. "Plans without a Professional stamp will not be Final Approved." Undertaking (Schedule 4, p. 19): signed by the owner, with corporate seal if a corporation, one original with the final submission (p. 13).

### D. What the documents confirm or contradict in this file's `[S]` items

| Item (location in this file) | Result |
|---|---|
| Ottawa Site Plan ToR: based on a Plan of Survey, always required (2.2) | Confirmed. |
| Ottawa site plan contents: metric, site area, property line bearings and lengths, 5 m limit, AODA dimensions (2.2) | Confirmed. |
| Ottawa: "prepared by a P.Eng." (excerpt cut off) (2.2) | Corrected: P.Eng. or architect or landscape architect, or reviewed by CIP member or RPP. |
| Ottawa: scale 1:500 or 1:250 (2.2) | Contradicted for the Site Plan ToR: only bar scale and written ratio scale are required, no value. |
| Ottawa Landscape ToR: legend, bar scale, ratio scale, north arrow, OALA, retained trees, plant list (2.2) | Confirmed; legend covers symbols, not lines. |
| Ottawa: sheet size, title block, digital rules for site plans "not confirmed" (2.2) | Resolved: no sheet size, no title block layout, PDF flattened, CAD may be requested. |
| Hamilton: standard scale, title block, survey plan, site plan items, Site Statistics Table, benchmark, height per zoning definition (2.4) | Confirmed. Version label differs: footer says April 2026, file name says May 2026. |
| Hamilton: item list "reported" only (2.4) | Extended with the notes, undertaking, driveway grades, visibility triangle note, phasing chart, lighting plan and file naming above. |
| Brampton: 1:200 site plan scale (2.5, 7.3) | Confirmed ("should be 1:200"). |
| Brampton: optional 1:500 (2.5) | Contradicted: not in the document. |
| Brampton: statistics list including "gross site area" (2.5) | Corrected: no gross site area item; adds density and proportion of uses. |
| Brampton: "title block" with file number, date or version (2.5) | Corrected: the document asks for plan title, municipal address and the file number once issued, with no title block specification. |
| Peel 15 m x 15 m daylight triangle (7.3 row 20) | Not tested by these documents; Hamilton adds its own visibility triangle note (size left blank for the applicant). |

### Changes for the sheet builders

Site plan builder:

1. Add a configurable "jurisdiction note pack" for Hamilton: the ten required Site Plan notes (with the visibility triangle note's two blanks filled from user input), the widening dedication notation, and a printed Undertaking block as an empty placeholder form. Do not pre-fill any signature, seal or date.
2. Make the statistics table rows jurisdiction-driven. Hamilton's nine rows and two columns (Permitted / Required, Proposed) are now confirmed; keep Ottawa's Required and Provided layout and Brampton's list (lot area, lot coverage, height, GFA existing and proposed, GFA to be demolished, landscape area ratio, density, proportion of uses) as separate presets. Drop "gross site area" from the Brampton preset.
3. Replace the assumed Ottawa scale (1:250 or 1:500) with "any standard metric scale, stated as a bar scale and a written ratio" and put the numeric choice under practice defaults. Keep 1:200 as the Brampton default.
4. Always draw both a bar scale and a written ratio scale in the legend, and orient north to the top of the page for Ottawa presets (offer rotation only with a visible "construction north" note elsewhere).
5. Add an Ottawa "5 m context band": draw and label features and adjacent buildings within 5 m of the site development limit, and label each property line with bearing and length.
6. Label roads with their status (unopened road allowance, public travelled road, private road, right of way) for Ottawa; add a "boundary information source" note and a PIN or legal description line.
7. Building labels for Hamilton: "BUILDING NO. n" with a spelled-out unit count; show phasing lines and a per-phase development chart when phases exist; show vegetation drip lines.
8. Title block for Hamilton must include: key plan, north arrow, consultant contact, stamp placeholder, preparation date, numbered and dated revision column, municipal address, project name, scale.
9. Output rules: PDF unlocked, flattened and with no password for Ottawa and Hamilton; add Hamilton's file naming pattern (`01_71MainSTW_SitePlan_02-07-2025` style, no spaces) to the export presets.
10. Landscape plan (future scope): plant list columns (key, common and scientific name, size, quantity, native yes/no, ownership), a soil volume marking, a 40 year canopy projection block, and a `NEW_TREES` layer with the listed attribute table in CAD exports.
11. Facility Fit Plan (park block) is a site plan variant in Ottawa: key plan, critical dimensions of amenities with buffers and setbacks, and a grading overlay. See the park manual findings in the subdivision file for numeric guidelines.

Draft plan and registered-plan builders:

12. Nothing in the three site plan documents changes these sheets, except that the Ottawa Facility Fit Plan and the Landscape Plan ToR reference park blocks and tree data that the draft plan builder can export as a separate attribute table.
