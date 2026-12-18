# Urban design guidelines research for the plot ruleset

Research date: 2026-12-18. Purpose: identify measurable urban design guidelines (separate from zoning by-law rules) that shape apartment massing and surface parking, with verbatim citations, for a "guidelines" ruleset.

## 1. Coverage and limits

| # | Document | Read in full from source? | Draft ruleset |
|---|---|---|---|
| 1 | Toronto Mid-Rise Building Design Guidelines (2024) and Performance Standards for Mid-Rise Buildings (2010) | Yes (both PDFs) | Yes |
| 2 | Toronto Tall Building Design Guidelines (May 2013) | Yes | Yes |
| 3 | Toronto Townhouse and Low-Rise Apartment Guidelines (January 2018) | Yes | Yes |
| 4 | Mississauga urban design guidelines and built form standards | No. The sandbox network blocks the City's hosts (HTTP 403 from the proxy, DNS failure for WebFetch). | No |
| 5 | Vaughan City-wide Urban Design Guidelines and VMC | No. Same block. | No |
| 6 | Richmond Hill urban design and parking area guidelines | No. Same block. | No |
| 7 | Toronto Design Guidelines for Greening Surface Parking Lots (2013) | No. The City page has no PDF link (copies are on request). Candidate copies sit on hosts that are blocked or returned 404. The 2007 Committee staff report was read, but its attachment was not the guidelines text. | No. Adjacent Toronto Green Standard values are included instead and labelled as such. |
| 8 | Toronto Green Streets Technical Guidelines (Version 1.0, November 2017) | Yes (main document and appendices), but it holds almost no dimensions | Yes (3 rules) |

Rule: no value is listed as confirmed unless it was read in the source document. Items 4 to 7 are therefore reported as gaps. Section 8 lists leads taken from search result summaries; those are secondary and unverified, and none is in the JSON.

To close the gaps, these hosts need to be allowed in the session network settings: www.mississauga.ca, www.vaughan.ca, www.richmondhill.ca, pub-richmondhill.escribemeetings.com, pub-mississauga.escribemeetings.com, pub-vaughan.escribemeetings.com, web.toronto.ca, www1.toronto.ca.

Page convention: printed page number, with the PDF page in brackets where they differ. Mid-Rise 2024: printed page = PDF page minus 6. Tall Building 2013 and Townhouse 2018: printed = PDF. 2010 Performance Standards: printed (study) page = PDF page plus 28.

## 2. Corrections to the brief

- There is no "2023 updated Mid-Rise Buildings Design Guidelines". The current document is the Mid-Rise Building Design Guidelines (2024). Its cover is still marked "DRAFT" in the published PDF.
- The 2024 guidelines do not contain front or rear angular planes. A text search of the PDF finds no "angular" or "45 degree" provisions. They use a front streetwall of 80 percent of ROW width (max 25.5 m) with a 3.0 m step-back, a 7.5 m rear setback, and a 2.5 m rear step-back above 20 m. The 45 degree planes are in the 2010 Performance Standards (Standards 4A, 5A, 5B), kept in the draft JSON under `guideline.midrise2010.*`.
- The "45 degree plane from 10.5 m above the rear property line" is Standard 5B (shallow lots): from a height of 10.5 m above the 7.5 m setback line. Standard 5A (deep lots) takes the plane from the property line.
- Front angular plane: the 2010 rationale text says the plane starts at 80 percent of ROW width and is 45 degrees. The Standard 4A heading itself only states the 5-hour sunlight objective.

## 3. Application and status of each document

| Document | Status as found | How it says it applies | Superseding or companion |
|---|---|---|---|
| Mid-Rise Building Design Guidelines (2024) | City web page: "On December 5, 2024, the Planning and Housing Committee adopted the recommendation to publish". No Council adoption date found. PDF cover reads "DRAFT". | Intro, p. 9 (PDF p. 15): "as guidelines, they should also be afforded some flexibility in application". Applied in OPA, ZBA, plan of subdivision and site plan control applications. | Replaces the 2010 Performance Standards. The 2016 Addendum stays in effect "until such time as Council considers and adopts updated Mid-Rise Building Design Guidelines" (web page wording as returned by the fetch tool). A 2026 consultation on "Key Updates" ran in March 2026; a search summary says committee and Council in Q1 2027 (not verified in the source). |
| Performance Standards for Mid-Rise Buildings (2010) and 2016 Addendum | Adopted by Council July 2010 (except Standard 5B), per 2024 guidelines p. 4 (PDF p. 10). Addendum adopted 2016. | Addendum: "The Performance Standards are flexible, their importance varies by site." | Replaced by the 2024 guidelines per the City page. |
| Tall Building Design Guidelines | Cover: "Adopted by Toronto City Council May 2013". | p. 16 (iv): "as guidelines, they should also be afforded some flexibility in application, particularly when looked at cumulatively." p. 16 (iii): where City documents conflict, "the more restrictive or prescriptive of these measures will prevail. In all cases, Official Plan and Heritage Conservation District Plan policies prevail". | Applies together with the Downtown Tall Buildings Vision and Supplementary Design Guidelines in the downtown study area. No later city-wide replacement found. |
| Townhouse and Low-Rise Apartment Guidelines | City page (via search summary): adopted by Council March 26, 2018; replaces the 2003 Infill Townhouse Guidelines. Not re-verified in the PDF. | p. 9: apply to low-rise multi-unit buildings of 4 storeys or less; "as guidelines, they should also be afforded some flexibility in application". Sections 4.3 to 4.5 also guide townhouse bases of mid-rise and tall buildings. | A 2021 monitoring report said no revisions recommended (search summary, not verified). |
| Greening Surface Parking Lots | City page: "The Guidelines were approved for public release by Council in 2007" and "minor updates were completed in January 2013". | Not read. | Toronto Green Standard now carries parking tree requirements (section 7). |
| Green Streets Technical Guidelines | Version 1.0, November 2017 (file name carries "v2 17-11-08"). Council adoption not verified. | Not stated in the parts read. | Not found. |

Terms: all measurable items below use "should" language unless noted. No "must" appears for the Toronto massing values, with one exception: Mid-Rise 2010 Standard 2 uses "must achieve a minimum height of 10.5 metres".

## 4. Toronto Mid-Rise Building Design Guidelines (2024) and 2010 Performance Standards

URLs: 2024 guidelines https://www.toronto.ca/wp-content/uploads/2025/01/8e11-city-planning-mid-rise-building-design-guidelines.pdf ; 2010 Performance Standards https://www.toronto.ca/wp-content/uploads/2017/08/960c-Performance-Standards-for-Mid-Rise-Buildings.pdf ; 2016 Addendum https://www.toronto.ca/wp-content/uploads/2017/08/96be-Mid-Rise-Building-Performance-Standards-Addendum.pdf

### 4.1 Measurable guidelines (2024)

| ID | Title | Value | Condition | Verbatim quote | Section, page |
|---|---|---|---|---|---|
| guideline.midrise.height.max | Maximum height | Equal to ROW width (16.5 m to 45 m, 5 to 14 storeys) | Contextual; more on deep lots if criteria met | "Mid-rise building scale is contextual and maximum building height corresponds to the right-of-way (ROW) width ranging from 5 storeys (16.5m) up to 14 storeys (45m)." | 3.1(a), p. 50 (PDF 56) |
| guideline.midrise.streetwall.height.min | Minimum streetwall | 10.5 m (3 storeys) | No existing or planned streetwall context | "provide a streetwall height between 3 storeys (10.5m) and 80% of the adjacent street right-of-way width, up to a limit of 8 storeys (25.5m) in height." | 3.2.2(d), p. 55 (PDF 61) |
| guideline.midrise.streetwall.height.max | Maximum streetwall | min(80% of ROW, 25.5 m) | Same | Same sentence | 3.2.2(d) |
| guideline.midrise.streetwall.height.max-narrow-row | Increased streetwall | 20 m (6 storeys) | ROW under 27 m, "may be appropriate" | "An increased streetwall height, up to 6 storeys (20m), may be appropriate along the streets with a ROW width of less than 27metres" | 3.2.2(e), p. 55 |
| guideline.midrise.stepback.front.min | Step-back above streetwall | 3.0 m | | "should be no less than 3.0 metres to maintain the legibility and prominence of the streetwall" | 3.2.2(g), p. 55 |
| guideline.midrise.sidewalk-zone.min | Sidewalk zone | 6.0 m | "wherever possible" | "providing a sidewalk zone at least 6.0 metres in width wherever possible." | 3.2.4, p. 60 (PDF 66); 4.1(a), p. 92 |
| guideline.midrise.pedestrian-clearway.min | Clearway | 2.1 m | | "minimum dimension of 2.1 metres" | 4.1(b), p. 92 |
| guideline.midrise.planting-zone.width.min | Tree planting zone | 1.9 m | | "a minimum planter width of 1.9 metres" | 4.1(c), p. 92 |
| guideline.midrise.setback.front.residential.min | Landscaped front setback | 3.0 m | Residential contexts | "should provide a minimum 3.0-metre landscaped setback" | 3.2.4(j), p. 61 |
| guideline.midrise.setback.rear.min | Rear setback | 7.5 m | Abutting properties to rear; lane width may count | "This transition should include a minimum setback of 7.5 metres from the rear property line to the mid-rise building face." | 3.3.1(a), p. 63 (PDF 69) |
| guideline.midrise.stepback.rear.min | Rear step-back | 2.5 m | Height over 20 m (6 storeys) | "For mid-rise buildings with heights greater than 20 metres (6 storeys), a 2.5-metre stepback should be provided along the rear of the building," | 3.3.1(c), p. 63 |
| guideline.midrise.setback.rear.landscape.min | Landscaped rear strip | 2.5 m | "wherever possible" | "A minimum 2.5-metre unencumbered landscaped setback should be provided along the rear property line, wherever possible" | 3.3.1(k), p. 65 |
| guideline.midrise.setback.rear.park.min | Rear setback to park or open space | 10 m (6 m if no lane and no vehicle access) | Plus 2.5 m step-back between storeys 3 and 7 | "a minimum rear setback of 10 metres to the building face from the property line" | 3.3.2(a), p. 67 (PDF 73); (b), (e), p. 68 |
| guideline.midrise.separation.min | Separation between mid-rise buildings | 15 m up to 6 storeys; 20 m above | Same site or adjacent site | "Up to a height of 6 storeys, a minimum separation distance of 15 metres should be provided;" and "taller than 6 storeys, a minimum separation distance of 20 metres should be provided;" | 3.3.1(f), p. 64 (PDF 70) |
| guideline.midrise.setback.side.no-windows.min | Side yard, no primary windows | 2.4 m | Height 20 m or less | "a minimum side yard setback of 2.4 metres should be provided where no primary windows are located along the side elevations." | 3.4.2(c), p. 77 (PDF 83) |
| guideline.midrise.setback.side.primary-windows.min | Side yard, primary windows | 5.5 m | | "a minimum side yard setback of 5.5 metres should be provided from the side property line" | 3.4.2(d), p. 77 |
| guideline.midrise.setback.side.perpendicular.min | Side yard, long elevations | 7.5 m | Perpendicular to street or long side elevations with primary windows | "a minimum setback of 7.5 metres should be provided from the side property line." | 3.4.2(e), p. 77 |
| guideline.midrise.setback.side.above-streetwall.min | Side set back above streetwall | 5.5 m | Buildings over 6 storeys | "floors above the streetwall should be set back from the side lot lines by a minimum of 5.5 metres" | 3.4.1(e), p. 72 (PDF 78) |
| guideline.midrise.separation.wings.min | Separation between wings | 11 m (facade under 25 m); 15 m (over 25 m) | Primary windows facing side lines | "a minimum separation distance of 11 metres should be provided." / "15 metres should be provided." | 3.4.2(i), p. 78 (PDF 84) |
| guideline.midrise.courtyard.width.min | Courtyard width | max(15 m, 1:1 to wing height) | Deep courtyard sites; 1.5:1 encouraged where possible | "at an approximate ratio of 1:1, or a minimum of 15 metres, whichever is greater." | 1.3.1(e), p. 28 (PDF 34) |
| guideline.midrise.setback.side.wing.min | Mid-block wing side setback | 7.5 m (15 m separation) | Deep mid-block sites | "Provide a minimum setback of 7.5 metres from the side property line to achieve a minimum separation distance of 15 metres" | 1.3.1, p. 27 (PDF 33) |
| guideline.midrise.wing.height.max | Mid-block wing height | 20 m (about 6 storeys) | | "should generally not be taller than 20 metres (or approximately 6 storeys)." | 1.3.1, p. 27 |
| guideline.midrise.ground-floor.height.min | Ground floor height | 4.5 m floor to floor | May be reduced if residential at grade | "should be a minimum of 4.5 metres (floor to floor, measured from average grade)" | 3.6(a), p. 82 (PDF 88) |
| guideline.midrise.frontage.width.max | Frontage before articulation | 60 m | | "Where mid-rise building frontages are more than 60 metres in width, building massing should be articulated" | 3.5, p. 79 (PDF 85) |
| guideline.midrise.penthouse.height.max | Mechanical penthouse | up to 5 m above height limit | Respect step-backs | "Mechanical penthouses may exceed the maximum height limit by up to 5 metres" | 3.8, p. 85 (PDF 91) |
| guideline.midrise.balcony.tree-clearance.min | Balcony clearance from tree zone | 3 m | | "at least 3 metres of horizontal clearance is maintained from tree planting zones." | 3.7(c), p. 83 (PDF 89) |
| guideline.midrise.lot-depth.ideal.min | Ideal lot depth | ROW 20 m: 30 m; 27 m: 34 m; 30 m: 34 m; 36 m: 36 m; 45 m: 37 m | Double-loaded bar, 18 m upper storey depth | "Table 1: Ideal Lot Depth in relation to the adjacent Right-of-Way Width and Building Height*" | 1.3, p. 25 (PDF 31) |

Building depth: the guidelines assume "an upper storey depth of 18 metres" for a double-loaded corridor (1.3, p. 24 and 3.3.3 rationale, p. 70). Not stated as a requirement, so not in the JSON.

Corner sites: Official Plan wording repeated on p. 27: "Mid-rise buildings on corner sites with different right-of-way widths will have building heights along each street edge that relate to their corresponding right-of-way width". Guideline 3.2.2(i): continue the step-back along the side street. Through-lots: transition to "a maximum of 6 storeys or 19 metres facing local streets" (1.3.2(d), p. 30). Side street rear setback may drop to 2.5 m on some corner sites if conditions in 3.3.1(e) are met.

### 4.2 2010 Performance Standards values (superseded in part)

| ID | Value | Verbatim quote | Standard, page |
|---|---|---|---|
| guideline.midrise2010.height.max | min(ROW, 36 m), 11 storeys | "no taller than the width of the Avenue right-of-way, up to a maximum mid-rise height of 11 storeys (36 metres)." | 1, p. 36 |
| guideline.midrise2010.height.min | 10.5 m | "must achieve a minimum height of 10.5 metres (3 storeys) at the street frontage." | 2, p. 42 |
| guideline.midrise2010.angular-plane.front.* | 45 degrees from 80% of ROW | "An angular plane will be taken from a height equivalent to 80% of the R.O.W. width and subsequent storeys must fit within a 45-degree angular plane from this point." | 4A rationale, p. 47 |
| guideline.midrise2010.stepback.front.min | 1.5 m, buildings over 23 m | "The minimum step-back dimension is 1.5 metres." | 4B, p. 48 |
| guideline.midrise2010.setback.rear.min and angular-plane.rear.angle.max | 7.5 m and 45 degrees | "a minimum setback of 7.5 metres to the building face and a 45-degree angular plane from the property line to a maximum height of 1:1." | 5A, p. 52 |
| guideline.midrise2010.angular-plane.rear.shallow-origin-height | 10.5 m above the 7.5 m setback line | "a 45-degree angular plane from a height of 10.5 metres above the 7.5 metre setback line to a maximum height of 1:1." | 5B, p. 54 |
| guideline.midrise2010.window.rear-distance.min | 10 m | "principal windows should not be located closer than 10 metres from the rear property line and balconies should not be below 10.5 metres from grade" | 5A, p. 52 |

Other 2010 items read but not coded: 75 percent of frontage built to the setback line for the first 3 storeys, remaining 25 percent up to 5 m back (4C, p. 50); 4.5 m ground floor (3, p. 36); mechanical penthouse up to 5 m "but may not penetrate any angular planes" (13, p. 37).

### 4.3 Layout-relevant guidance without a number
- Mid-rise gets address from public streets; main entrances face the street (2.1).
- Rear lane continuity is a goal (3.3.1(l)); mid-rise on deep sites should frame accessible open space (1.3.1).
- Active edge (grade-related units) on rear facades and park edges (3.3.1(h), 3.3.2(e)).
- Projecting balconies should not sit in the pedestrian perception zone or below the first step-back; recessed balconies, Juliet balconies and terraces are acceptable (3.7 rationale).
- Mechanical penthouse: keep within a 1:1 ratio of its height to the step-back from the roof edge, away from public streets (3.8 rationale).
- Five hours of sunlight on the opposite sidewalk is the underlying test for the street proportion rules (1.3, p. 24; 2010 Standard 4A).

## 5. Toronto Tall Building Design Guidelines (May 2013)

URL: https://www.toronto.ca/wp-content/uploads/2018/01/96ea-cityplanning-tall-buildings-may2013-final-AODA.pdf

| ID | Title | Value | Condition | Verbatim quote | Section, page |
|---|---|---|---|---|---|
| guideline.tower.floorplate.max | Tower floor plate | 750 m2 | All built area, excluding balconies; flexibility for non-residential floors and very tall buildings | "Limit the tower floor plate to 750 square metres or less per floor, including all built area within the building, but excluding balconies." | 3.2.1, p. 50 |
| guideline.tower.stepback.min | Tower step-back | 3 m | Along street, park and open space frontages; includes balconies | "Step back the tower, including balconies, 3 metres or greater from the face of the base building" | 3.2.2(b), p. 51 |
| guideline.tower.frontage.to-grade.max | Tower frontage to grade | one third | Within the step-back | "up to one third of a point tower frontage along a street or open space may extend straight down to the ground." | 3.2.2(d), p. 51 |
| guideline.tower.setback.lot-line.min | Setback from side and rear lines | 12.5 m | From lane centreline where a lane abuts | "Setback tall building towers 12.5 metres or greater from the side and rear property lines or centre line of an abutting lane." | 3.2.3, p. 52 |
| guideline.tower.separation.min | Tower separation | 25 m | Same site, wall to wall, excluding balconies; more for larger plates | "Provide separation distance between towers on the same site of 25 metres or greater, measured from the exterior wall of the buildings, excluding balconies." | 3.2.3, p. 52 |
| guideline.tower.base.height.min | Base height, minimum | 10.5 m | No consistent streetwall context | "provide a minimum base building height between 10.5 metres and 80% of the adjacent street right-of-way width (A), up to a limit of 24 metres* in height." | 3.1.1(b), p. 42 |
| guideline.tower.base.height.max | Base height, maximum | min(80% of ROW, 24 m) | Same | Same sentence | 3.1.1(b) |
| guideline.tower.base.height.max-with-stepback | Base height with step-back | min(100% of ROW, 24 m) | Step-back of at least 3 m | "Additional base building height may be appropriate with a stepback of at least 3 metres, provided that the total height does not exceed 100% of the adjacent street right-of-way width (A), up to a limit of 24 metres* in height." | 3.1.1(b), p. 42 |
| guideline.tower.first-floor.height.min | First floor height | 4.5 m | Floor to floor from average grade | "Provide a minimum first floor height of 4.5 metres, measured floor-to-floor from average grade." | 3.1.3, p. 45 |
| guideline.tower.sidewalk-zone.min | Sidewalk zone | 6 m | Primary frontages | "secure a sidewalk zone at least 6 metres wide or greater" | 4.2(a), p. 63 |
| guideline.tower.base.residential-entrance.setback.min | Private residential entrances | 3 m from front line; grade separation up to 0.9 m | | "distance separation (3 metres minimum from the front property line, or greater where required by the existing context or Zoning By-law)" | 3.1.5(b), p. 48 |
| guideline.tower.angular-plane.angle.max | Transition plane | 45 degrees from the relevant property line | Unless a Secondary Plan or other City document says otherwise; "typically used" | "a 45 degree angular plane, measured from the relevant property line(s), is typically used to provide transition in scale" | 1.3 rationale, p. 24 |
| guideline.tower.balcony.depth.preferred | Balcony depth | over 1.5 m preferred | | "balconies greater than 1.5 metres in depth and rectangular in shape are generally preferred" | 3.2.5(c), p. 58 |
| guideline.tower.height-variation.min | Tower height variation | 5 storeys | Multiple towers | "variation of 5 storeys or more provides a difference in height that can be perceived at street level." | 3.2.4(e), p. 56 |

Not stated in the source:
- Minimum lot size for a tower. The guidelines give none. p. 55 says to apply the 12.5 m setbacks and 3 m step-backs and "evaluat[e] the resultant floor plate size"; "if it is not feasible to construct a tower on a site after applying these setbacks and stepbacks, the site may be too small". Treat as derived (setbacks minus lot dimensions against the 750 m2 plate), not a number.
- Sky view, wind and shadow have no numeric tests, except 5 hours of sunlight on the opposite side of the street at the equinoxes (1.4, p. 25).
- Height transition: 45 degree plane only (above); no lot-size test.

Layout-relevant bullets:
- Where towers on a site cannot achieve 25 m, "may not be appropriate for multiple towers" (3.2.3(d)); sites that cannot meet the setbacks and step-backs "may not be appropriate for tall buildings" (3.2.3(c)).
- Test proposals by replicating them on adjacent sites or blocks (3.2.3 rationale, p. 54).
- Services and parking go underground or in the building mass, accessed from a lane or shared driveway; avoid new curb cuts (2.3, p. 32).
- Staggered tower heights, orientation offsets and non-parallel walls are encouraged (3.2.3(f), 3.2.4(e)).

## 6. Toronto Townhouse and Low-Rise Apartment Guidelines (January 2018)

URL: https://www.toronto.ca/legdocs/mmis/2018/pg/bgrd/backgroundfile-112536.pdf

| ID | Title | Value | Condition | Verbatim quote | Section, page |
|---|---|---|---|---|---|
| guideline.lowrise.facing-distance.min | Facing distance (Table 1) | 11.0 m (face under 9.5 m); 13.0 m (9.5 to 11.5 m); 15.0 m (over 11.5 m); plus 1.0 m for below-grade entrances or amenity on the first two rows | Average the two heights where they differ | "Provide separation between facing buildings according to Table 1, Facing Distance." Table cells: "Less than 9.5m | 2 - 2.5 | 11.0m*", "9.5m - 11.5m | 3 - 3.5 | 13.0m*", "More than 11.5m | 3.5 - 4 | 15.0m" | 4.2(a), Table 1, p. 42 |
| guideline.lowrise.facing-distance.side-factor | Facing distance to side wall or lot line | half of Table 1 | Primary living space facing the side | "Provide half the distance specified in Table 1, Facing Distance, between the face of a building containing primary living spaces ... and the side of another building or property line." | 4.2(d), p. 42 |
| guideline.lowrise.setback.rear.min | Rear yard | 7.5 m | Lane or driveway may count | "Provide a minimum 7.5m rear yard setback from the rear property line." | 4.2(c), p. 42 |
| guideline.lowrise.angular-plane.angle.max | Angular plane | 45 degrees at the property line | Next to Neighbourhoods, Parks, Natural Areas, Other Open Space | "Apply a 45 degree angular plane measured at the property line adjacent to properties designated Neighbourhoods, Parks, Natural Areas, or Other Open Space Areas." | 4.1(g), p. 40 |
| guideline.lowrise.setback.front.min | Front yard, parking underground or rear | 3.0 m | Or zoning or neighbour average | "the minimum front yard setback from the property line is the applicable zoning by-law, 3.0m or the average of the existing front yard setbacks" | 3.1(i), p. 29 |
| guideline.lowrise.setback.front.integral-garage.min | Front yard with integral garage | 4.5 m; garage face 6.0 m | | "4.5m or the average of the existing front yard setbacks ... (with the garage portion of the building setback 6.0m)" | 3.1(j), p. 29 |
| guideline.lowrise.walkway.separation.min | Walkway building separation | 6.0 m primary access; 4.5 m mid-block link; 3.0 m service | | "provide a minimum building separation of 6.0m and a clear minimum path width of 2.1m" | 3.1(n)(i)-(iii), p. 31 |
| guideline.lowrise.walkway.path-width.min | Walkway clear path | 2.1 m, 2.1 m, 1.7 m | Same three cases | "a clear path width of at least 1.7m with landscaping and pedestrian scale lighting." | 3.1(n)(iii), p. 31 |
| guideline.lowrise.building-break.spacing.max | Breaks between buildings | 36 m | "Generally" | "Generally, provide breaks between buildings every 36m" | 3.3(g), p. 34 |
| guideline.lowrise.amenity.indoor-adjacent.min | Shared outdoor amenity | 40 m2 next to indoor amenity; 50% in one contiguous area | | "a minimum 40m2 adjoining or directly accessible to the indoor amenity space." | 3.2(a)(iii), p. 32 |
| guideline.lowrise.driveway.width.max | Driveway plus front walkway | 3.0 m | Front integral garage units | "provide a maximum width of 3.0m for a driveway and a walkway leading to the front door" | 3.4(k)(i), p. 37 |
| guideline.lowrise.driveway.spacing.min | Driveway spacing | 6.0 m | | "provide a minimum of 6.0m between individual driveways to accommodate on-street parking" | 3.4(k)(iv), p. 37 |

Other values read: 30 m3 soil per front yard tree within the 50 percent soft landscaped front yard (3.4(k)(ii), p. 37); minimum 5.5 m unit width for street-side multi-door entrances (4.3(e), p. 44); stoop encroachment "3.0m or 50% of the setback distance, whichever is less" (4.3(f), p. 44); 4.5 m ground floor for retail (4.3(b)). Back-to-back and stacked forms are covered by the same facing distance and rear rules; no separate back-to-back number was found.

Layout bullets: orient primary facades and front doors parallel to the street; avoid front doors facing rear yards and avoid a rear yard facing any street (3.3(h)); consolidate parking and servicing at the rear or underground; limit curb cuts (3.4).

## 7. Toronto Design Guidelines for Greening Surface Parking Lots (2013)

Not retrievable (see section 1). No island frequency, island width, walkway width, or perimeter strip value is confirmed from this document. Search summaries say the guidelines cover trees, soil, pedestrian and cycling routes, stormwater, heat island and materials. The 2007 Committee report summary says the same.

Closest confirmed source, which is a different document: Toronto Green Standard Version 4 (mid to high-rise), Ecology and Biodiversity, https://www.toronto.ca/city-government/planning-development/official-plan-guidelines/toronto-green-standard/toronto-green-standard-version-4/mid-to-high-rise-residential-non-residential-version-4/ecology-biodiversity/ . Text below came from a page-extraction tool on 2026-12-18 and should be re-read on the page before relying on it.

| ID | Value | Quote as returned | Item |
|---|---|---|---|
| guideline.tgs.parking.trees.min | 1 tree per 5 surface spaces | "at a minimum ratio of 1:5 (one tree planted for every five surface parking spaces supplied)" | EC 1.3 |
| guideline.tgs.parking.tree-distance.max | 30 m from any space to a tree | "no parking space is more than 30 m from a tree" | EC 1.3, Spec. 10 |
| guideline.tgs.parking.tree-spacing.min | 8 m between trees | "A minimum of 8 m spacing between trees is required." | EC 1.3, Spec. 9 |
| guideline.tgs.tree.soil-volume.min | 30 m3 per tree planting area | "Each separate new or retained tree planting area must have access to a minimum volume of 30m3 of soil." | EC 1.1, Spec. 2 |

The page lists EC 1.3 as Tier 1, voluntary for applications submitted on or after June 2, 2026. Shared soil volume is permitted for private-property trees (Spec. 7); Green Streets gives 20 m3 per tree when soil is shared (section 8).

## 8. Toronto Green Streets Technical Guidelines (Version 1.0, November 2017)

URLs: main document https://www.toronto.ca/ext/digital_comm/pdfs/transportation-services/green-streets-technical-guidelines-document-v2-17-11-08.pdf ; appendices https://www.toronto.ca/ext/digital_comm/pdfs/transportation-services/green-streets-technical-guidelines-appendices-v2-17-11-08.pdf

The main document is qualitative (green infrastructure types by street zone). Dimensions found:

| ID | Title | Value | Verbatim quote | Location |
|---|---|---|---|---|
| guideline.green-streets.soil-volume.per-tree.min | Soil volume per street tree | 30 m3 (20 m3 sharing soil) | "Bioretention with trees - minimum depth 1.0m. Total volume 30m³/tree or 20m³/tree for trees sharing soil." | Appendices, Bioretention Planters sheet, PDF p. 32 |
| guideline.green-streets.bioretention.depth.min | Bioretention depth with trees | 1.0 m | Same sentence | Same |
| (not in JSON) | Soil volume range | 20 to 30 m3 per tree | "adequate soil volumes (20 - 30 m3 /tree) in order to grow trees to maturity" | 3.2.6, p. 25 (PDF 39) |

No tree spacing along the street and no zone widths were found in the documents read. The schema has no cubic metre unit, so the soil volume rules use unit "none" with the unit stated in the title.

## 9. Mississauga, Vaughan, Richmond Hill: unverified leads only

Everything in this section comes from search result summaries, not from the guideline text, and must not be coded until read in the source.

- Mississauga: downtown built form standards are Official Plan schedules (Downtown Core, Schedule 12A; Downtown Fairview, Cooksville and Hospital). Leads: tower floor plate 750 m2 for 0 to 30 storeys and 800 m2 for 31 to 49 storeys (site plan control by-law, per summary); tower separation 30 m in the built form standards (per a 2023 staff report summary), while a December 2024 draft Official Plan amendment proposes 24 m. A May 2018 draft Urban Design Guidelines applies a 45 degree angular plane from all property lines except the front street line. Adoption status of that draft is unknown.
- Vaughan: leads point to 30 m tower separation (VMC draft plan and 2018 guidelines, jumbled source), 750 m2 floor plate (VMC and draft Official Plan 2025), 850 m2 in 2015 Council extracts, 3 m tower set back from podium edges, VMC podium 3 to 6 storeys, and Draft Vaughan Official Plan 2025 Policy 4.3.3.12 at 25 m separation. Zoning By-law 212-2024 overrides some VMC sites (21.0 m between certain buildings).
- Richmond Hill: leads point to a tower floor plate of about 750 m2, 25 m tower separation (12.5 m from each lot line), a 45 degree plane from 10 m above grade at the neighbourhood lot line in the zoning by-law, mid-rise defined as 5 to 8 storeys. Parking aisle widths from zoning by-laws: 6.0 m two-way (By-law 30-25 per summary); older by-law 5.5 m (50 to 70 degree angle) and 6 m (over 70 degrees); space size 2.75 m x 5.8 m (older by-law). No Richmond Hill landscape island, walkway or screening standard was found. A "parking area design guidelines" document was not located.

## 10. Cross-jurisdiction comparison

"Not confirmed" means the source could not be read in this session. Toronto values are confirmed in the sources above.

| Metric | Toronto (confirmed) | Mississauga | Vaughan | Richmond Hill |
|---|---|---|---|---|
| Tower separation | 25 m or greater, wall to wall (Tall 3.2.3) | Not confirmed (lead: 30 m) | Not confirmed (leads: 25 m to 30 m) | Not confirmed (lead: 25 m) |
| Tower floor plate | 750 m2 max (Tall 3.2.1) | Not confirmed (lead: 750 m2) | Not confirmed (lead: 750 m2) | Not confirmed (lead: about 750 m2) |
| Podium or base height | 10.5 m to min(80% ROW, 24 m); streetwall 10.5 m to min(80% ROW, 25.5 m) for mid-rise | Not confirmed | Not confirmed (lead: VMC 3 to 6 storeys) | Not confirmed |
| Tower step-back from base | 3 m (Tall 3.2.2) | Not confirmed | Not confirmed (lead: 3 m) | Not confirmed |
| Tower setback to side and rear lot lines | 12.5 m (Tall 3.2.3) | Not confirmed | Not confirmed | Not confirmed (lead: 12.5 m) |
| Mid-rise rear setback | 7.5 m (2024); 7.5 m (2010) | Not confirmed | Not confirmed | Not confirmed |
| Mid-rise angular planes | None in 2024 guidelines. 2010: 45 degrees from 80% ROW (front); 45 degrees at rear from the line (deep) or from 10.5 m above the setback line (shallow) | Not confirmed (lead: 45 degrees from all lines except front) | Not confirmed | Not confirmed (lead: 45 degrees from 10 m above grade, zoning by-law) |
| Mid-rise separation | 15 m up to 6 storeys; 20 m above (2024) | Not confirmed | Not confirmed | Not confirmed |
| Townhouse facing distance | 11.0, 13.0, 15.0 m by height; rear 7.5 m (2018) | Not confirmed | Not confirmed | Not confirmed |
| Parking lot landscape island frequency and width | Not confirmed (guidelines unread) | Not confirmed | Not confirmed | Not confirmed |
| Trees per parking stall | 1 per 5 surface spaces; no space over 30 m from a tree (TGS v4 EC 1.3, not the Greening Guidelines) | Not confirmed | Not confirmed | Not confirmed |
| Walkway widths | Townhouse walkways: path 2.1 m (primary, mid-block) and 1.7 m (service). Sidewalk clearway 2.1 m. Parking lot walkway width not confirmed | Not confirmed | Not confirmed | Not confirmed |
| Sidewalk zone | 6 m (Mid-Rise 3.2.4, Tall 4.2) | Not confirmed | Not confirmed | Not confirmed |
| Ground floor height | 4.5 m floor to floor (Mid-Rise 3.6, Tall 3.1.3) | Not confirmed | Not confirmed | Not confirmed |

## 11. Notes for the ruleset

- All values are "should" guidelines with stated flexibility. Compliance results from these rules should read as advisory, not as by-law violations.
- The draft JSON is at `research/guidelines-draft/toronto-guidelines.json` (69 rules, status "transcribed"). It passes `loadRuleset`. Tested: `guideline.lowrise.facing-distance.min` (face 10 m, below-grade entrance true) gives 14 m; `guideline.lowrise.walkway.path-width.min` for a service walkway gives 1.7 m.
- Schema gaps: no cubic metre unit (soil volume), no way to mark a rule as superseded (2010 Performance Standards rules carry that in `notes`), and no field for the printed versus PDF page (both are in the `clause` string).
- Two readings made by this draft rather than stated in the source are flagged in the rule notes: the in-between ROW widths for the ideal lot depth table, and the 25 m facade length boundary for wing separation.
- Items to confirm with a reviewer: the Mid-Rise 2024 Council adoption date (only the Committee decision was found), the Townhouse 2018 adoption date (from a search summary), and the TGS v4 wording (from a page extraction).
