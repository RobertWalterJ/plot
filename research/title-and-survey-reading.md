# Reading Ontario title documents together with surveys and plans

A guide for Plot's survey and title constraint review (SPEC section 21). It is drawn from a review of publicly posted Ontario application documents and public descriptions of the registration system; no document is named here. It is general guidance, **not legal advice, not a title opinion and not a survey standard**.

Every identifier below is **invented** and obviously so: PIN `00000-0001 (LT)`, instruments `AB000001` and `LT000002`, reference plans `99R-00001`, registered plans `99M-001` and `M-001`. Never put a real identifier in this file, a fixture, a test or a comment.

Tags: **[OBSERVED]** seen in real public documents while preparing this guide (no identifying detail kept); **[PRACTICE]** common practice; **[VERIFY]** believed correct, to be checked against the statute or a practitioner before it becomes product behaviour.

## 1. Parcel registers in plain terms

### Two registration systems

| | Land Titles | Registry |
|---|---|---|
| Records | The parcel, in a parcel register, with the state guaranteeing title subject to listed exceptions | Instruments indexed to the lot, no guarantee |
| Reader sees | A parcel register for one PIN | An abstract index and instruments, or a "title search report" |
| Qualifier | On the register | None |

[OBSERVED] A registry-style report can list only the chain of owners and deed numbers, with no easements or covenants. That gives Plot nothing to flag. The right output is "no encumbrance information was supplied", never "no constraints". Most urban parcels are Land Titles, many converted from Registry.

### Anatomy of an abbreviated register (invented)

```
PARCEL REGISTER (ABBREVIATED) FOR PROPERTY IDENTIFIER
LAND REGISTRY OFFICE #99                00000-0001 (LT)          PAGE 1 OF 2
PROPERTY DESCRIPTION:  PART LOT 5, CONCESSION 2 EXAMPLE, SAVE AND EXCEPT PART 1, PLAN 99R-00001;
                       SUBJECT TO AN EASEMENT OVER PART 2, 99R-00001 AS IN AB000001; EXAMPLE TOWNSHIP
PROPERTY REMARKS:
ESTATE/QUALIFIER:   FEE SIMPLE / LT CONVERSION QUALIFIED      RECENTLY: DIVISION FROM 00000-0002
OWNERS' NAMES: EXAMPLE HOLDINGS INC.     CAPACITY: BENO
REG. NUM.   DATE        INSTRUMENT TYPE     AMOUNT   PARTIES FROM      PARTIES TO     CERT/CHKD
99R-00001   2018/11/30  PLAN REFERENCE
AB000001    2018/12/10  TRANSFER EASEMENT            EARLIER OWNER     EXAMPLE UTILITY   C
```

| Field | What it tells Plot |
|---|---|
| Registry office number | Reference plans and registered plans carry the same division prefix (`99R-`, `99M-`) |
| PIN and suffix | The parcel key; `(LT)` marks Land Titles; `(R)` is seen on drawings for registry parcels [VERIFY other suffixes] |
| Property description | The authoritative description, with `SAVE AND EXCEPT`, `SUBJECT TO` and `TOGETHER WITH` clauses |
| Property remarks | Free-text corrections and history |
| Estate and qualifier | Fee simple, leasehold; quality of title |
| Recently | Lineage: division, consolidation, re-entry, first conversion, with the parent PIN |
| Owners, capacity | Registered owner; capacity codes such as BENO [VERIFY meaning] |
| Instrument list | Number, date, type, amount, parties from and to, remarks; includes plan references |
| Header and footer | "Includes all document types (deleted instruments not included)"; page counts; "no dealings indicator is in effect" |
| Printed on | A snapshot. Registers go stale; drawings can be years newer or older |

Instruments marked `*** COMPLETELY DELETED ***` or `*** DELETED AGAINST THIS PROPERTY ***` are history. They never constrain the layout, though their remarks can explain the description.

### Qualifiers

| Qualifier | Effect on layout work |
|---|---|
| Absolute | None directly |
| LT Conversion Qualified | Converted from Registry; extra risks (adverse possession, boundary by convention, old interests). A survey matters more, and a plan of subdivision may need the qualifier dealt with first [VERIFY] |
| Others (absolute plus, possessory, leasehold) | Exist [VERIFY names]; not observed |

Plot shows the qualifier text and does not interpret it.

### PIN structure

Nine digits shown as five and four (`00000-0001`). The first five name a geographic block in a registry office, the last four a parcel in it [PRACTICE]. A division or consolidation creates a new PIN and records the parent. A PIN points to a legal description; it is not one.

### Description formats

| Form | Invented example | Reading |
|---|---|---|
| Part of lot and concession | `PT LT 8, CON 1 SDS EXAMPLE` | Part of a lot in a geographic township; tract abbreviations vary (`NDS`, `SDS`, `EHS`, `BF`, `RANGE n`) |
| As in an instrument | `PT LT 15 CON 1 NDS AS IN RO000003` | Described by an older instrument; no Parts |
| Part of lot on a reference plan | `PT LT 8 CON 1 SDS, PARTS 2 & 3, 99R-00001` | Numbered parts on a deposited plan |
| Part of block on a registered plan | `PART BLOCK 34, PLAN 99M-001, BEING PARTS 5 & 6 ON PLAN 99R-00001` | A subdivision block divided by a reference plan |
| Older parcel keying | `PCL BLOCK 100-3 SEC M-001, PT BLK 100 PL M-001` | "PCL" and "SEC" |
| Compound | `FIRSTLY: ...; SECONDLY: ...` | Several tracts in one PIN, often after consolidation |
| Save and except | `... SAVE AND EXCEPT PART 1, PLAN 99R-00001` | Removes a part (commonly a widening or earlier conveyance); the excepted part is not this parcel and often has its own PIN |
| Subject to | `S/T EASEMENT OVER PART 3, 99R-00001 AS IN AB000001` | A burden on this parcel |
| Together with | `T/W EASEMENT AS IN LT000002`, or `T/W 000004` | A benefit over other land; often only a bare number |

Rules of thumb:

- The description and the instrument list overlap but neither holds everything: an easement can be in one and not the other (for example registered against a parent PIN). Read both.
- Plan numbers carry a hyphen on drawings (`99R-00001`) and often not on registers (`99R00001`); older registered plans may lack the division prefix (`M-001` beside `99M-001`). Treat as the same plan when the digits match and keep the written form.
- `PT` means part of a lot in `PT LT 8` and Part 1 in `PT 1 PL 99R-00001`; context decides.
- The legal description on a draft plan or site plan is usually the register description with the `as in` and `save and except` language smoothed away. Compare, do not assume equal.

### Instrument types and whether they matter to layout

| Group | Register types seen [OBSERVED] | Affects layout? |
|---|---|---|
| Easements | `TRANSFER EASEMENT`, `EASEMENT`, easement text inside a transfer or expropriation | Yes. Burdens: no buildings, possible limits on trees, grade, fences. Benefits: rights the design may rely on |
| Rights of way and rights to enter | `RIGHT OF WAY`, easements described as a right to enter | Yes: access or maintenance entry |
| Expropriation | `PLAN EXPROPRIATION` with remarks naming parts | Yes: takes a part, may leave an easement over another |
| Restrictive covenants | `APL ANNEX REST COV`, covenants in transfers | Yes, content unknown; needs the instrument |
| Agreements by notice | `NOTICE AGREEMENT`, `AGREEMENT`, `NOTICE` with a municipality | Possibly (site plan, subdivision, servicing, encroachment agreements); contents never on the register |
| By-laws | `BYLAW` | Process (part-lot-control exemption, designations) |
| Airport zoning | `NOTICE` naming a zoning regulation | Yes for height or use; no geometry on the register |
| Restrictions and orders | `RESTRICTION-LAND`, `APL GOVT ORDER`, `APL COURT ORDER`, `NO DEALINGS INDICATOR` | Process or blocking |
| Plan references | `PLAN REFERENCE` | Indirect: the Parts on those plans define easements, widenings and parcels |
| Declarations and certificates | `DECLARATION`, `CERTIFICATE` | Possibly |
| Leases | `NOTICE OF LEASE`, `LEASE` | Process; geometry only if a part is demised |
| Charges | `CHARGE`, `POSTPONEMENT`, `DISCH OF CHARGE`, assignments of rent | No geometry; lender consent, postponement or partial discharge for any conveyance or easement |
| Ownership and housekeeping | `TRANSFER`, `APL (GENERAL)`, `APL ABSOLUTE TITLE`, `APL CH NAME INST` | Rarely; remarks can explain description changes |

Crown reservations ("subject to reservations in Crown grant") appear on every register and do not affect layout.

### Easement vocabulary

- **Over a Part:** the land burdened. **In gross:** held by a person or agency with no neighbouring land that benefits (utilities, transit, public bodies). **Appurtenant:** benefits specific neighbouring land; a `TOGETHER WITH` clause is the benefit side.
- **Direction.** In a transfer easement the "parties from" are the grantors (owners of the burdened land) and "parties to" the grantee. If this parcel's owner is in "from", the parcel is burdened; in "to", it benefits [PRACTICE].
- **Right to enter** and **right of way** are easements in effect; a register may call it a transfer easement while a drawing calls it a right to enter. One family.
- **Sketch attached** in remarks marks an old easement described only by a sketch, with no Part. It needs a surveyor to locate it.

## 2. How constraints appear on drawings

| Document | Burden shown as | Notes |
|---|---|---|
| Plan of survey | Hatched part; `PART 2 SUBJECT TO EASEMENT AS IN INST. NO. AB000001`; dimensions | Expected to show easements from the title given to the surveyor |
| Reference plan | Numbered parts, a schedule (part, lot or block, PIN, area), a note listing parts subject to easements with instruments | Defines the Part geometry |
| Topographic survey | Often a few labels; usually says it is not a plan of survey | A missing easement is not evidence of none |
| Draft plan of subdivision | Shaded polygon with a legend entry; the s. 51(17)(l) item covers restrictions including covenants and easements | Shows retained and sometimes proposed easements |
| Site plan | Small shaded rectangles or hatches, building set back | Often copies the survey |
| Engineering plans | Existing: "EX. EASEMENT" without instrument. Proposed: "6.0 m wide granular service easement" with width and purpose, no instrument | Frequently disagree with planning drawings on whether an easement remains |

Styles [OBSERVED / PRACTICE]: easement as grey or light fill with dashed or dash-dot edges, label inside or rotated along a long edge, width dimensioned; `PART 2` labels with the plan number; an excepted widening drawn outside the boundary with its own PIN; `0.30 m RESERVE` as a thin numbered block; daylight and sight triangles as small triangular blocks, hatched triangles with leg lengths, or a note ("9 m sight line"); lifecycle words (`EX.`, `EXISTING`, `PROPOSED`, `REMOVED`, `RETAINED`, `TO BE RELEASED`); PINs printed in parcels with the suffix.

## 3. Text patterns for detection

These extend `src/survey/patterns.ts`. They are recognition heuristics, not law, and were tested only against invented strings and a handful of real labels. Assume upper-cased text with MTEXT codes removed and JavaScript regular expressions.

```js
// PIN, optional suffix, spaced digits allowed: "00000-0001 (LT)", "00000 - 0001"
/\b(\d{5})\s?-\s?(\d{4})\s*(?:\((LT|R|LTC)\))?/g
// Reference plan, hyphen and spaces optional: "99R-00001", "9R00001"
/\b(\d{1,2})\s?R\s?-?\s?(\d{3,6})\b/g
// Registered plan: "REGISTERED PLAN M-001", "PLAN 99M-001"
/\b(?:REGISTERED\s+)?(?:PLAN|PL\.?)\s+((?:\d{1,2})?M\s?-?\s?\d{2,5})\b/g
// Instrument with the word INST: "INST. NO. AB000001"
/\bINST(?:RUMENT)?S?\.?\s*(?:NOS?\.?|NUMBERS?|#)?\s*:?\s*([A-Z]{0,3}\d{3,8}[A-Z]?)\b/g
// Bare number after AS IN, or after T/W
/\b(?:AS\s+(?:SET\s+OUT\s+)?IN|SEE)\s+((?:[A-Z]{1,3}\d{3,8}[A-Z]?|\d{5,8}))\b(?!\s*,?\s*\d)/g
/\b(?:T\/W|TOGETHER\s+WITH)\s+((?:[A-Z]{1,3}\d{3,8}[A-Z]?)|\d{5,8})\b/g
// Burden and benefit clauses, kind in group 1
/\b(?:SUBJECT\s+TO|S\/T)\s+(?:AN?\s+)?(EASEMENT|RIGHT[- ]OF[- ]WAY|RIGHT\s+TO\s+ENTER|RESTRICTIVE\s+COVENANT|RIGHT)\b/g
/\b(?:TOGETHER\s+WITH|T\/W)\s+(?:AN?\s+)?(EASEMENT|RIGHT[- ]OF[- ]WAY|RIGHT)\b/g
// In gross; width and purpose: "6.0 M WIDE GRANULAR SERVICE EASEMENT"
/\bIN\s+GROSS\b/g
/(\d+(?:\.\d+)?)\s*M(?:ETRES?)?\s*WIDE\s+((?:[A-Z]+\s+){0,3})EASEMENT\b/g
// Lifecycle words
/\b(EX\.?|EXISTING|PROP(?:OSED)?\.?|FUTURE|REMOVED|RETAINED|TO\s+BE\s+(?:RELEASED|ABANDONED|DISCHARGED|CONVEYED|GRANTED|REGISTERED|RELOCATED|DELETED))\b/g
// Reserve, rejecting tract names such as "... INDIAN RESERVE"
/\b0?\.30?\s*M(?:ETRES?)?\s*\.?\s*RESERVE\b|\bONE[- ]FOOT\s+RESERVE\b|(?<!\bINDIAN\s)\bRESERVE\b(?!\s+(?:FUND|ACCOUNT))/g
// Widening, daylight and sight triangles, corner roundings
/\b(?:ROAD|STREET|HIGHWAY)?\s*WIDENING\b/g
/\b(?:DAYLIGHT(?:ING)?|SIGHT|VISIBILITY)\s+(?:LINE\s+)?TRIANGLE\b|\bCORNER\s+ROUNDING\b|\b\d+(?:\.\d+)?\s*M\s+SIGHT\s+LINE\b/g
// Base information, not a new constraint
/\bDEDICATED\s+(?:BY|AS)\s+(?:REGISTERED\s+)?PLAN\b|\b(?:STREET|ROAD)\s+WIDENING\s+(?:BY|AS\s+IN)\s+(?:DEPOSITED\s+PLAN|INST)/g
```

Parts, descriptions and registers use longer patterns (parts with lookaheads so a plan number is not read as another Part; part of lot and concession; part of block on a plan; save and except; the register header, description block, qualifier, lineage, instrument rows, deleted markers and the no dealings flag). Build them from the forms in section 1 and test each against invented strings.

Instrument number shapes seen: one to three letters then three to eight digits, sometimes a trailing letter (`AB000001`, `LT000002Z`), or digits only on older registry instruments. The letters are an office and era code: do not validate the prefix against a list.

Invented inputs and results:

| Input | Result |
|---|---|
| `PART 2, PLAN 99R-00001 SUBJECT TO EASEMENT AS IN INST. NO. AB000001` | burden easement; part 2; plan 99R-00001; instrument AB000001 |
| `SUBJECT TO RIGHT TO ENTER AS IN INST. NO. LT000002` | burden, right to enter (easement family) |
| `TOGETHER WITH AN EASEMENT AS IN 000004` | benefit easement |
| `PARTS 5 & 6 ON PLAN 9R00001` | parts 5 and 6; plan written without hyphen |
| `PT LT 8, CON 1 SDS EXAMPLE; SAVE AND EXCEPT PART 1, PLAN 99R-00001` | lot 8 con 1; excepted part 1 |
| `BLOCK 9 DAYLIGHT TRIANGLE 0.011 HA` | daylight triangle conveyance block |
| `PART OF LOT 1, EXAMPLE INDIAN RESERVE` | not a reserve constraint |
| `EXAMPLE EASEMENT (REMOVED)` | easement, lifecycle removed |
| `6.0M WIDE GRANULAR SERVICE EASEMENT` | proposed-style service easement, 6.0 m, purpose service |

False positives to expect: tract names containing RESERVE; base-map text copied from neighbouring plans; `PART` inside "PART OF LOT"; plan-shaped numbers in addresses or title blocks; instrument-shaped strings that are drawing or lot numbers (a bare `[A-Z]{1,3}\d{3,8}` counts only after `AS IN`, `T/W`, `INST` or on a register row); "easement" in notes that say what is not shown.

## 4. What planning and approval do with them

Wording of conditions varies by municipality; items marked [VERIFY] need checking against current conditions and the Planning Act.

| Existing item | Default treatment in a layout | Alternatives and what they need |
|---|---|---|
| Easement burdening a lot or block | Respect: no building on it; lots may include it; plan fences, trees and grading with the holder in mind | Relocate (holder's consent, new easement, old one released, reference plan); release (registered release after the holder confirms); build over or cross (encroachment or crossing agreement) |
| Easement benefiting this parcel | Keep; rely on it only if the instrument supports the use | A new or amended easement from the neighbour |
| Municipal servicing easement | Respect; municipalities often prefer services in road allowances | Relocation at the owner's cost by agreement |
| Right of way over or for the parcel | Respect; keep access working or replace it | Relocation by agreement |
| Restrictive covenant | Respect until released or modified | Release, modification or court application; needs the benefiting party |
| Agreements on title (site plan, development, servicing, encroachment) | Respect; read for layout terms | Amend, release or replace; a subdivision agreement usually supersedes older obligations if the municipality agrees [VERIFY] |
| 0.3 m reserve owned by the municipality | Not your land; no access across it | A request to lift it, usually when the road connection is intended |
| Already-conveyed widening or daylight triangle | Outside the parcel; exclude from lot and block areas | None |
| Airport zoning or similar notice | Respect height or use limits | Reduce height; consult the regulator |
| Part-lot-control exemption by-law | Not geometry | Enables severance of freehold units |
| Charge, lease | Not geometry | Lender consent, postponement, partial discharge; tenant surrender |

Draft plan conditions (Planning Act s. 51(25)) commonly include, in some wording: enter and register a subdivision agreement; convey or dedicate roads, widenings, daylight triangles and corner roundings; convey 0.3 m reserves and lift existing reserves inside a new widening; grant easements for services, drainage, utilities, access and maintenance as shown on a reference plan; provide evidence that existing easements are released or relocated before final approval where the layout builds over them; lender consents; deposit a reference plan describing conveyed blocks and easements; part-lot-control exemption for freehold townhouse blocks; parkland dedication or cash in lieu (s. 51.1) [VERIFY]. Site plan control agreements (s. 41) may require widenings and easements and are registered on title [VERIFY].

**New items a layout creates.** A servicing, utility, maintenance, reciprocal access, overland flow or support easement (a strip with a stated width and purpose; the width comes from a ruleset or the user, never from code); walkway, trail and stormwater blocks (blocks, not easements); widenings, daylight triangles, corner roundings and 0.3 m reserves (blocks or Parts, dedicated by plan or conveyed). A registered plan of subdivision dedicates streets, widenings and reserves by the plan itself; blocks and easements outside the plan need a transfer and a reference plan [VERIFY].

**Usual sequence [PRACTICE].** Pull the register and a current survey and read both; identify items that burden or benefit and any that cannot be located; design to avoid, relocate, release or accept; draft plan or site plan shows existing items and proposed conveyances, easements and reserves; conditions; registration.

**Contradictions.** Drawings can disagree on one easement (retained on the draft plan, removed on a servicing plan). Neither is the registered fact; the evidence is the title instrument or a release. Plot surfaces the disagreement and asks for the release; it never picks one.

## 5. Model, statuses and prompts (basis for SPEC 21)

Two layers joined by instrument number, PIN and Part: an optional `TitleParcel` (PIN and suffix, qualifier, description parsed into lot and concession, block and plan, parts, excepted parts, subject-to and together-with items; lineage; print date; no dealings flag; page counts; instruments with class, parties as free text never looked up, remarks, deleted flag, role for this PIN, layout effect, part references) and the `SurveyConstraint` of section 21.3 extended with role (burden, benefit, adjoining burden, conveyed adjoining), lifecycle (existing, proposed, to release, to relocate, removed per drawing), in gross, holder class (a class such as municipality, utility, transit, neighbour; never a name), stated width and purpose, instrument, part, plan, PIN, evidence list and computed match. The design points:

- Evidence lists every drawing that mentions the same item, so conflicts become data. Show "same instrument number appears on the drawing and in the register supplied", never "title confirmed".
- Party names beyond what the user pastes are never stored; they stay out of exports, fixtures and logs.
- Instrument classes: easement, right of way, expropriation, covenant, agreement, notice, by-law, airport zoning notice, restriction, order, plan reference, declaration or certificate, lease, charge, charge-related, transfer, housekeeping, unknown.
- Constraint kinds to add or sharpen: easement (utility, municipal service, access, drainage, right to enter, in gross, maintenance, overland flow, support), right of way, reserve (0.3 m, block), road widening (widening, daylight triangle, corner rounding, sight triangle; existing conveyed separate from proposed), covenant or agreement (no geometry unless an instrument or plan gives it), height or use limit (airport zoning), lease and charge (process only), limit line (buffer widths are standards in a ruleset, not labels), encroachment, possible unregistered.

**Documentation prompts** per constraint (state needed, have, not applicable): the registered instrument; the reference plan showing the Part; holder and whether in gross; whether the survey and the title both show it; for relocation the holder's consent; for release a registered release; for build-over a crossing or encroachment agreement; for a sketch-only easement a surveyor to plot it; for a benefit easement whether the design relies on it; for a covenant or agreement who benefits and whether the proposal conflicts; for a reserve who owns it and whether lifting is needed; for a widening or daylight triangle the municipal requirement, the reference plan part, the conveyance and a lender's partial discharge; for a charge, lease or restriction the consent, surrender or reading; for a plan reference on title that no drawing cites, the plan itself.

**Project-level prompts:** no register supplied ("constraints on title are unknown; only what the survey shows has been read"); register supplied but the survey omits instruments of layout-relevant classes; register print date beside survey date (older registers flagged without a number of years, which would be a standard); the qualifier; page count mismatch; a topographic survey is not a boundary or encumbrance source; a PIN or Part on the survey with no instrument in the register supplied.

**Checks.** Easements lie inside lots all the time, so they constrain buildings and envelopes, not lot polygons (a lot overlapping an easement is information: "lot is burdened"). Widenings, daylight triangles and reserves are not part of any lot, so a lot or block overlap is a violation. Streets and parking over easements are usually a consent and crossing item, reported as open items naming the holder class (pipelines, high-voltage corridors and gas mains may be stronger [VERIFY]). Municipal servicing easements may host trails or landscaping. Proposed new constraints are generated by the layout, listed with their width source and not tested against themselves.

## 6. Limitations and required statements

Say once in the review panel, and in exports and docs:

- Plot is a planning tool. It does not search title, interpret instruments or give legal advice or a title opinion.
- Instrument, part and plan numbers are copied as written, never looked up or verified.
- A constraint list shows what the supplied documents say and is incomplete by nature. "No constraints detected" means none were found in the files read, never that none exist.
- A topographic survey is not a boundary or encumbrance survey.
- A register is a snapshot as of its print date.
- Confirm locations, parts, boundaries and certification with an Ontario land surveyor and title, easements, covenants, releases and registration with a lawyer.

Avoid in Plot output: "approved", "cleared", "title confirmed", "free of easements", "registrable", "certified"; any statement that an easement can be built over, relocated or released (Plot lists only what a document would be needed); turning an old right to enter or sketch-only easement into a precise polygon without a surveyor's Part.

Handling: registers contain owner and lender names. Process in the browser, do not upload, and write no register, party name or instrument number to logs, fixtures, saved test data or analytics. Fixtures use invented identifiers. Plot reads files the user supplies and does not fetch registry data.

Limits of this guide: instrument contents were not available (effects are inferred from type, remarks and parties); statute references are tagged [VERIFY] where not read directly; municipal condition wording varies; the patterns need more anonymized real samples before they are trusted.

A second sample of plans of survey and reference plans (plan number forms, instrument lists, part-based easement notes, provenance tags, fence offsets) is in the addendum at the end of `engineering-drawing-conventions.md`, section 3.
