# Design precedents for Plot: interfaces, interactions and plan legibility

Research for the Plot redesign (neutral surface, hairline rules, Space Grotesk and Space Mono, floating "machine" cards, one red accent for focus, five-step rail, "More" for depth, Ctrl+K palette, colourful mock-up that can switch to formal black-and-white plan views). Compiled 2026-12-18.

## 0. Method, confidence and gaps (read first)

- **How sources were gathered.** The page fetcher could not resolve any outside host in the research environment (every WebFetch call failed with a name-resolution error), so no help page, product tour or case study was read in full. Everything below comes from web search result summaries of the cited pages. Each precedent therefore carries a confidence tag:
  - `[S]` known from a search summary of the cited page, not read in full. Treat as medium confidence.
  - `[V]` vendor or product marketing, so claims of speed or quality are unverified.
  - `[T]` third-party commentary or blog analysis, not from the product team.
  - `[I]` my own inference or design judgment, not a sourced fact.
- **Not found.** No usable material turned up for: Zoneomics, Cityzenith, UrbanFootprint (interface specifics), Excalidraw, Onshape, Mapbox Studio style editor, Observable, Apple Freeform toolbar, Playdate, Rhino/Grasshopper alternatives, TurboTax. Those are listed as gaps in section 7 rather than padded with guesses.
- **Palette numbers are computed, not cited.** Hex values in section 4 are my proposal. Colour-vision checks were run with a standard Machado-style simulation and CIELAB distance (details in section 4.4). LBCS colour values come from search summaries of APA tables, themselves partly reproduced on third-party sites, and must be checked against APA's current colour spreadsheet before being cited in docs.
- **Repo context used.** The current mock-up palette in `src/app/styles.css` and the stage 1 and stage 2 description in `SPEC.md` were read so proposals attach to what exists.

---

## 1. Principles distilled

1. **Canvas first, rail second.** The plan is always visible and always editable. The five steps are a place to stand and a summary of what is left, not a gate. (Linear stepper vs wizard distinction; Felt; tldraw.)
2. **Generate, then hand the pen back.** The generator proposes. Anything the person touches becomes pinned and survives regeneration. The cost of overriding the machine must be one gesture. (TestFit, Delve, Hypar.)
3. **Every number answers "why?".** A statistic is a link to its rule, formula and inputs, not a bare figure. (Bret Victor's explorable explanations; Modelur indicators.)
4. **Compliance is a quiet ledger, not an alarm.** One verdict line, one list, each row jumps to the geometry. Colour is not the only carrier of pass or fail. (Archistar report; Modelur live warnings; Things reserves colour for meaning.)
5. **Essentials first, then "More".** Show 3 to 5 controls for the current selection. Everything else is one click deeper, never in a different mode. (Shapr3D adaptive menu; SketchUp measurements box; Notion slash menu.)
6. **One verb layer.** The palette, toolbar and keyboard run the same actions, so power is discoverable without being on screen. (tldraw, Linear, Raycast.)
7. **Alternatives are objects.** A scenario is named, pinned, diffable and adoptable in parts, not an anonymous undo state. (Forma Compare; Figma branching, with its known all-or-nothing flaw; Lightroom snapshots vs virtual copies.)
8. **Restraint is the style.** Hairlines, a mono face for numbers, one accent. Decoration is data-ink only. (Rams, Tufte, Teenage Engineering, Nothing.)
9. **Redundant encoding.** Every colour distinction is also carried by a pattern, a label or a position. This is the only way to be colour-blind safe, and it is also what lets the same drawing print in black and white. (CVD guidance in the Okabe-Ito sources.)
10. **Same geometry, different style layer.** Mock-up, draft plan and registered-plan style are three renderings of one model, switched by a style, never by a re-draw. (Felt's layer hierarchy; ISO 128 line-width logic.)

---

## 2. Precedents studied

Format: what it does well, what transfers to Plot, source. Ordered by relevance to the Plot journey.

### 2.1 Site feasibility and planning tools

**TestFit** `[S][V]`
- Does well: a parameter column on one side, live development numbers (net rentable area, efficiency, yield) updating as inputs change, and goals set as targets (unit mix percentages, parking ratios) that drive the solve rather than being typed as results.
- Transfers: inputs as goals plus generated outputs; show the outputs next to the inputs in one view; unit-mix style targets for Plot's lot-type mix.
- Caveat noted by third parties: output is a starting point, not a finished scheme. Plot should say so by making pinning easy.
- Sources: https://www.testfit.io/product/real-time-ai, https://support.testfit.io/knowledge/testfit-release-5.2, https://www.engineering.com/a-first-look-at-testfit-generative-design/, https://support.testfit.io/knowledge/unit-editor

**Giraffe** `[S][V]`
- Does well: each option kept as its own scenario with results read side by side; map previews of the envelopes allowed by setbacks and heights; dashboard metrics scored against the user's own thesis.
- Transfers: scenario as a first-class object; "score against my targets" rather than a universal grade.
- Sources: https://intercom.help/giraffe-knowledgebase/en/articles/16804065-gplan-overview, https://architosh.com/2025/09/tooltalk-giraffe-reimagines-urban-design-and-development/amp

**Autodesk Forma (Site Design)** `[S][V]`
- Does well: a Compare tool reached from the left panel that runs the same criteria across all proposals; analyses run on the massing as you work; positioned for early, irreversible decisions.
- Transfers: identical criteria across scenarios, so differences are real differences; keep analysis on the live model, not an export.
- Source: https://www.autodesk.com/blogs/design-with-forma/compare-and-optimize-your-proposals-for-better-living-qualities/

**Delve (Sidewalk Labs)** `[S]`
- Does well: explores tens of thousands of variants, then surfaces a short ranked set (24 of more than 40,000 in a reported case) ranked by the user's priority metrics; the makers say it does not replace human-driven design, and critics worried it lets designers skip trade-offs.
- Transfers: never show the full search; show a handful of candidates with the trade-off named ("more units, less open space"). Keep the human choosing.
- Sources: https://engineering.com/sidewalk-labs-brings-machine-learning-to-urban-planning, https://urbanland.uli.org/economy-markets-trends/ul-interview-test-driving-delve-a-tool-for-designing-better-more-sustainable-cities?p=51

**Hypar** `[S]`
- Does well: building blocks ("functions") chained into workflows, with outputs that include pass or fail on design checks plus cost and carbon; Spaces defined in a requirements view.
- Transfers: checks as named, individually inspectable steps with typed outputs. Maps well to Plot's rule engine where each violation has a ruleId, citation, required, provided and delta.
- Source: https://docs.hypar.io/space-planning/how-to-use-spaces

**Modelur (SketchUp extension)** `[S]`
- Does well: work in urban parameters (FAR, parking, apartments) instead of raw geometry; real-time zoning compliance that warns instantly when FAR is exceeded or buildings are too close; parking requirement estimated from assigned uses.
- Transfers: the closest functional match to Plot's live check. The lesson is immediacy: warnings appear on the edit, not on a "run check" press.
- Source: https://en.wikipedia.org/wiki/Modelur (also https://modelur.com/)

**Archistar eCheck / AI PreCheck** `[S][V]`
- Does well: a standardised report with pass or fail per rule and guidance for correction, viewed in an interactive viewer (Surrey, Vancouver, Burnaby deployments); authorities state plainly that it is a preliminary review, not an approval.
- Transfers: pass or fail ledger with fix guidance; honest status wording ("preliminary check"). Plot must also avoid the word "approval" for its checks.
- Sources: https://www.archistar.ai/for-government/, https://vancouver.ca/home-property-development/echeck-compliance-made-easy.aspx

**Gridics** `[S][V]`
- Does well: computes the building envelope the zoning code allows for a parcel and renders it in 3D; API exposes zones, overlays, max buildable area, footprint, height, density.
- Transfers: show the "allowed envelope" as a ghost behind the thing being drawn.
- Source: https://patents.justia.com/assignee/gridics-llc (patent filings, so descriptive of method not UI)

**ArcGIS Urban** `[S]`
- Does well: a metrics dashboard that shows values per scenario, composed from other metrics with operators (add, divide, round), exportable to a spreadsheet; zoning parameters per zone.
- Transfers: derived statistics defined as formulas over base statistics (this is what makes "why this number" cheap to build); export of the stats table.
- Source: https://doc.arcgis.com/en/urban/latest/help/help-metrics-plan.htm

**LandTech / LandInsight** `[S][V]`
- Does well: constraint layers (flood, heritage, policy) as a toggle bundle on the site map.
- Transfers: grouped layer toggles in the Site step; constraints as a named bundle ("Policy constraints") rather than a flat list.
- Source: https://land.tech/features/quick-insights

**Envelope (NYC zoning 3D), Deepblocks** `[S][V]` Envelope pairs mapped zoning with a 3D massing engine, which confirms the "ghost envelope" pattern. Deepblocks adds demographic and pro forma data. Little interface detail was found. Sources: https://datadrivenaec.com/tools/envelope, https://datadrivenaec.com/tools/deepblocks

### 2.2 Simple, focused creative and mapping tools

**Felt** `[S]`
- Does well: explicit layer hierarchy (basemap soft, data above, drawing and annotation tools prominent in the foreground); advice to avoid clutter and to hide the UI when sharing; comments pinned on the map; presence cursors.
- Transfers: the canvas hierarchy rule for Plot's mock-up (context faint, proposal strong, selection strongest); a "clean view" toggle; pinned geometry comments.
- Sources: https://felt.com/blog/how-to-design-a-beautiful-map, https://felt.com/blog/comments-public-feedback-and-grouping

**Figma and UI3** `[S][T]`
- Does well: grouped properties by task, a header row of actions for the selected object, floating panels. Documented regret: simplifying the appearance panel hid blend modes behind tooltips and slowed work; users disliked a bottom-centre toolbar and controls hidden behind "...".
- Transfers: show a few grouped fields for the selection with a "More" that is a visible, labelled expansion, not an ellipsis. Do not hide frequently used values behind hover.
- Sources: https://www.figma.com/blog/our-approach-to-designing-ui3/, https://forum.figma.com/t/ui3-feedback/77610/14

**Figma branching** `[S]`
- Does well: review a branch against main as side by side (default) or overlay; per-property change details; a checkpoint is created in version history before a merge.
- Transfers: side by side plus overlay for scenarios; auto-checkpoint before any "adopt" action.
- Documented flaws: comparison is hard to read at layer level, and merge is all or nothing. Plot can beat this by allowing "adopt streets from B" or "adopt lot sizes from B".
- Sources: https://help.figma.com/hc/en-us/articles/5693123873687, https://help.figma.com/hc/en-us/articles/5691189138839/, https://forum.figma.com/t/merge-only-select-elements/4796/16

**tldraw** `[S]`
- Does well: one action reachable from toolbar, menu and shortcut; a style panel that holds only the properties of the selection; the UI can be hidden entirely while shortcuts keep working; thoughtful hover areas.
- Transfers: single action registry feeding toolbar, palette and keys; "hide UI, keep keys" for presentation; hit-target care on small lot edges.
- Sources: https://tldraw.dev/sdk-features/ui-components, https://tldraw.dev/blog/a-review-of-design-tool-hover-areas

**Linear (command menu)** `[S][T]`
- Does well: a command menu that can run any command in a few keystrokes; taught before anything else; single-letter mnemonic shortcuts shown next to commands.
- Transfers: palette entries display their shortcut; first-run coach mark for Ctrl+K; mnemonic keys in the rail (S, R, L, C, D for the steps is the obvious set).
- Sources: https://linear.app/changelog/2019-12-18-new-command-menu, https://blog.superhuman.com/how-to-build-a-remarkable-command-palette/

**Raycast, Things, iA Writer** `[S][T]`
- Raycast: three stated principles (fast, simple, delightful); extensions share the same action panel and navigation, so everything feels native. Transfer: one action panel pattern for every object. Source: https://raycast.com/blog/a-fresh-look-and-feel
- Things: roughly neutral interface with colour reserved for meaning (a design study reports yellow for Today, red for Deadline). Transfer: Plot's single red accent should keep meaning "focus", with compliance carried in ink and pattern. Source: https://blakecrosley.com/guides/design/things
- iA Writer: restraint and a Focus Mode. Transfer: an "isolate selection" mode that dims everything but the selected block or lot. Source: https://www.macsparky.com/blog/2024/10/ia-writer-improvements/

**Notion slash menu** `[S][T]`
- Does well: type "/" and filter; a drag handle appears on hover only; power features hidden until invoked.
- Transfers: a "/" quick-add on the canvas to place a street, park or lot type by name. Source: https://www.925studios.co/blog/notion-design-breakdown

**Kepler.gl** `[S]` Side panel with layers and filters; filters are bound to datasets and apply to all layers of that dataset, and cannot be switched off without deleting. Lesson by contrast: Plot filters (for example "show only non-compliant lots") must be toggleable without being destroyed. Source: https://docs.kepler.gl/docs/user-guides/e-filters

**Shapr3D** `[S]`
- Does well: an adaptive menu that offers tools based on what is selected (select a body and Move/Rotate is active; two faces from different bodies surface Align); explicit arrow handles for push-pull. Its founder is quoted: "Explicit is always better than implicit".
- Transfers: selection-driven toolbar on the card; keep handles visible rather than hover-revealed.
- Source: https://developer.apple.com/news/?id=i6qdbzn9 and https://www.shapr3d.com/blog/behind-the-shapr3d-user-interface-refresh

**SketchUp** `[S]` The Measurements box accepts a typed value for whatever the active tool is doing, with units typed inline, and Entity Info shows exact values of the selection. Transfer: type-to-set on any drag in progress ("40" then Enter during a street-width drag). Source: https://help.sketchup.com/en/using-measurements-box

**Scrubbable numbers (Blender, Figma, Bret Victor)** `[S]`
- Blender manual: drag a field to change it, Ctrl snaps to steps, Shift for precision, click to type. Implementation advice: make the label the drag handle, use pointer lock so the drag continues past screen edges, and always allow typing for accessibility.
- Victor's Scrubbing Calculator and Explorable Explanations (2011) are the origin of reactive text with draggable numbers.
- Sources: https://docs.blender.org/manual/en/4.5/interface/controls/buttons/fields.html, https://worrydream.com/ScrubbingCalculator/, https://worrydream.com/ExplorableExplanations/

**Teenage Engineering** `[S][T]` Constraint as the aesthetic: few controls, labelled, playful, yet deep when needed; the EP-133's "Commit" duplicates the current scene and moves you into it. Transfer: a "Commit" style fork action for scenarios ("keep this, continue on a copy"). Sources: https://blakecrosley.com/guides/design/teenage-engineering, https://soundonsound.com/reviews/teenage-engineering-ep-133-ko-ii

**Nothing OS** `[S][T]` A mostly monochrome system with a dot-matrix display face used "where it can define character rather than compromise readability", and a black, white and red palette per one summary. This is the nearest public precedent to Plot's chosen look. Lesson: the signature face is for display moments (a total, a verdict), never for body text. Sources: https://nothing.community/d/61774-nothing-os-evolution, https://www.shadcn.io/design/nothing

**Rams and Braun** `[S][T]` "As little design as possible" and "self-explanatory" are the two applicable principles; software commentators caution they are guides, not rules. Source: https://ixdf.org/literature/article/dieter-rams-10-timeless-commandments-for-good-design

### 2.3 Progressive disclosure, provenance, comparison, calm statistics

**Wizard vs branching vs non-linear stepper** `[S]` A wizard is a fixed sequence; a branched flow lets answers change what follows; a non-linear stepper lets experienced users move freely. Plot wants the third, with the first available as a "guide me" mode. Sources: https://www.shopify.com/partners/blog/progressive-disclosure, https://design.visa.com/patterns/wizard

**Explorable explanations** `[S]` Text with the model exposed so the reader can vary inputs and see consequences. Plot analogue: every statistic and every citation is a small explorable (change the setback in the popover, see the lot count change before committing). Source: https://worrydream.com/ExplorableExplanations/

**Lightroom snapshots vs virtual copies** `[S]` Snapshots are named history points and cannot be compared simultaneously; virtual copies are separate items that can be compared in Compare view, live in different folders, and export in batch. Transfer: Plot should make scenarios behave like virtual copies (comparable, listable) and keep named checkpoints for history. Source: https://photographylife.com/snapshot-vs-virtual-copy-in-lightroom

**Tufte: sparklines, small multiples, data-ink** `[S][T]` "Small, intense, simple, word-sized graphics"; small multiples share scale and axes so they are directly comparable; erase non-data ink; avoid mission-control metaphors in dashboards. Transfers: tiny comparable bars per scenario; no dials, gauges or skeuomorphic meters. Source: https://www.edwardtufte.com/notebook/sparkline-theory-and-practice-edward-tufte/ and https://www.edwardtufte.com/notebook/executive-dashboards/

**Stripe** `[S]` Rebuilt its colours in a perceptual space (CIELAB) so contrast is accessible by construction, with three goals: predictable accessibility, distinguishable hues, and equal visual weight across hues. A community summary adds: neutral-dominant UI, brand colour for actions and focus only, tabular numerals in numeric columns `[T]`. Source: https://stripe.com/en-ch/blog/accessible-color-systems

### 2.4 Plan and map legibility

**APA LBCS (Land-Based Classification Standards)** `[S]` Five dimensions, each with nine top-level colours, intended for maps, GIS and plotting. Function dimension values reported by APA material: 1000 residence yellow (255,255,0); 2000 sales or services red (255,0,0); 3000 manufacturing and wholesale purple (#A020F0); 4000 transportation, communication, utilities grey (#BEBEBE); 6000 education, public administration, health, institutions blue (0,0,255); 7000 construction-related dark cyan (#008B8B). The Activity dimension carries a forest-green natural-resources colour (34,139,34). Sources: https://www.planning.org/lbcs/standards/function/, https://www.planning.org/lbcs/standards, https://www3.uwsp.edu/cnr-ap/clue/Documents/Comprehensive_Planning/Land_Use_Resource_Guide_Appendix_C.pdf

**ColorBrewer (Cynthia Brewer, Mark Harrower)** `[S]` Palettes for maps in three families: qualitative (no perceived order), sequential, diverging; the colour-blind-safe filter leaves very few qualitative options (one palette of at most 4 colours per a data-visualisation guide). Lesson: do not expect 10 categorical colours to be CVD-safe by hue alone; use lightness ramps plus pattern. Sources: https://en.wikipedia.org/wiki/ColorBrewer, https://data.europa.eu/apps/data-visualisation-guide/colour-for-categories

**Okabe and Ito (colour universal design)** `[S]` Eight colours distinguishable under common colour-vision deficiencies (orange #E69F00, sky blue #56B4E9, bluish green #009E73, yellow #F0E442, blue #0072B2, vermillion #D55E00, reddish purple #CC79A7, black), with the explicit rule that information must always be encoded in more than one way. Source: https://siegal.bio.nyu.edu/color-palette/

**ISO 128** `[S]` The drawing-conventions family: part 2 covers line widths and configurations, part 23 covers construction drawings. Preview pages did not expose numeric widths or hatch rules, so the line-weight ladder in section 5 is my proposal, to be checked against the Ontario drafting expectations in `research/site-plan-standards.md`. Source: https://www.iso.org/standard/83355.html

---

## 3. Design proposals, ranked by impact over effort

Ranking uses a rough score: impact (1 to 5) divided by effort (1 to 5). "Step" is the rail step where it lives: Site, Rules, Layout, Check, Draft, or All.

| # | Proposal | Step | Impact | Effort | Score |
|---|---|---|---|---|---|
| 1 | "Why this number" provenance popover | Check | 5 | 2 | 2.5 |
| 2 | Quiet compliance ledger with jump-to-geometry | Check | 5 | 2 | 2.5 |
| 3 | Statistic rows with limit ticks (bullet bars) | Layout, Check | 4 | 1 | 4.0 |
| 4 | Ctrl+K as the single verb layer, shortcuts shown | All | 4 | 2 | 2.0 |
| 5 | Scrubbable labels and type-to-set during drags | Layout | 5 | 3 | 1.7 |
| 6 | Pin and regenerate (locks that survive) | Layout | 5 | 3 | 1.7 |
| 7 | Rail as a non-linear stepper with one-line summaries | All | 4 | 2 | 2.0 |
| 8 | Ghost allowed-envelope while dragging | Layout | 4 | 3 | 1.3 |
| 9 | Three-state plan style switch (Mock-up, Draft, Registered) | Draft | 5 | 3 | 1.7 |
| 10 | Scenario strip with delta table and partial adopt | Layout, Check | 5 | 4 | 1.25 |
| 11 | Selection card: 3 to 5 fields plus labelled "More" | Layout | 4 | 2 | 2.0 |
| 12 | Empty state as a worked example | Site | 4 | 1 | 4.0 |
| 13 | Redundant encoding: pattern plus colour, CVD preview | Layout, Draft | 4 | 2 | 2.0 |
| 14 | Clean view and Isolate mode | All | 3 | 1 | 3.0 |
| 15 | History filmstrip with named checkpoints | All | 3 | 3 | 1.0 |
| 16 | Rules step: searchable by-law picker with as-of date and override chips | Rules | 4 | 3 | 1.3 |
| 17 | Sheet sorter in Draft (live thumbnails, title block) | Draft | 4 | 3 | 1.3 |
| 18 | Slash quick-add on the canvas | Layout | 3 | 2 | 1.5 |
| 19 | Mono display moments: segmented readouts for totals | Check | 2 | 1 | 2.0 |
| 20 | Pinned comments on geometry and share link | All | 3 | 4 | 0.75 |

Details follow in rank order of score within groups, not table order. Each proposal states the problem, the pattern, the step, the precedents, and a sketch where useful.

### P3. Statistic rows with limit ticks (bullet bars)
- **Problem.** Plain numbers ("Coverage 38%") do not say whether 38 is fine. Colour-coded numbers fail for colour-blind users and fight the one-accent rule.
- **Pattern.** Each stat is a row: label (Grotesk), value in tabular Space Mono, and a 6 px bar with a single tick at the limit. Value inside limit: ink bar. Over limit: the bar overshoots the tick and is hatched, the value gets a trailing "+3.2" delta in mono. No red.
- **Step.** Layout (live), Check (full table).
- **Precedent.** Tufte (data-ink, sparklines) `[S]`, Stripe tabular numerals `[T]`, ArcGIS Urban metrics dashboard `[S]`.
```
 Lot coverage        38.2 %   |=======|====      |      max 40
 Landscaped open     27.9 %   |=====///|         |      min 30   -2.1
 Parking per unit     1.10    |======|=         |      min 1.00
```

### P12. Empty state as a worked example
- **Problem.** A blank canvas with a toolbar is intimidating, and the value (live lots, live check) is invisible until a boundary exists.
- **Pattern.** Before a boundary exists, the canvas shows a faint, labelled ghost site with three actions on one card: Draw, Import, Try a sample. "Try a sample" loads a synthetic fixture and runs the entire loop in 3 seconds. The first-run coach mark points at Ctrl+K once.
- **Step.** Site.
- **Precedent.** Linear teaches the command menu before anything else `[T]`; Notion's "/" discoverability `[T]`.
```
+--------------------------------------+
| START                                |
|  [ Draw a boundary ]                 |
|  [ Import DXF / GeoJSON ]            |
|  [ Try a sample site ]  <- red focus |
|  Ctrl+K opens every command          |
+--------------------------------------+
```

### P1. "Why this number" provenance popover
- **Problem.** Planners will not trust a figure they cannot trace. A violation that cites only a rule id is half an answer.
- **Pattern.** Any stat, lot label or violation opens a small machine card: the plain-language result, the formula with the real inputs filled in, the rule text excerpt with its citation, and the ruleset version. Inputs that are user-adjustable (for example persons per unit) are scrubbable inside the card with the dependent stat updating live ("explorable" behaviour) and a "Set for project" button to keep it. Only the fields the repo already guarantees (ruleId, citation, required, provided, delta, geometryRef) are shown by default; the formula is under "More".
- **Step.** Check, but reachable from Layout stats.
- **Precedent.** Victor's explorable explanations `[S]`; ArcGIS Urban metrics built from metrics with operators `[S]` (derived-stat definitions make this cheap); Modelur real-time indicators `[S]`; Archistar guidance text `[S]`.
```
+- WHY 27.9 % ----------------------+
| Landscaped open space             |
| provided   27.9 %  (1,284 / 4,600 m2) |
| required   30.0 %      delta -2.1 |
| By-law s.[x] (rule ldscp.min)     |
| "...not less than 30% of lot..."  |
| [Show lot]  [More: formula]       |
+-----------------------------------+
```

### P2. Quiet compliance ledger with jump-to-geometry
- **Problem.** Live checking can become a wall of alerts, and the one red accent is reserved for focus, so red cannot also mean "fail".
- **Pattern.** The Check step opens a single verdict line in mono ("212 pass / 9 flex / 3 relief") and a ledger list sorted by severity then by count, grouped by rule (not by lot): "Min frontage: 3 lots". Clicking a row frames the lots on the canvas and applies the ink marking (see P13: pass is plain, flex is a single diagonal hatch, relief is a cross-hatch with a small black corner tab). A row's right edge has a fix hint when one exists ("widen by 0.4 m"). Wording says "preliminary check", never "approval".
- **Step.** Check; a one-line verdict also floats on the Layout card.
- **Precedent.** Archistar pass or fail report with correction guidance `[S][V]`; Modelur instant warnings `[S]`; Things reserves colour for meaning `[T]`.
```
 CHECK   212 pass . 9 flex . 3 relief
 -------------------------------------
 min frontage        3 lots   [show]  widen 0.4 m
 rear yard           2 lots   [show]
 parkland dedication 1        [show]   -0.04 ha
```

### P4. Ctrl+K as the single verb layer
- **Problem.** Power users want speed; newcomers want to discover what exists; the rail and cards cannot show everything.
- **Pattern.** One action registry feeds buttons, the palette and shortcuts. Each palette row shows its shortcut at the right and its rail step as a tag. Palette also does navigation ("Go to rule: min frontage"), setting ("Set street width 20"), switching ("Style: Draft") and scenario verbs ("Commit as scenario"). Recent items first. A first-run hint, shown once, says "Ctrl+K".
- **Step.** All.
- **Precedent.** Linear command menu `[S]`; Superhuman palette guidance `[S]`; tldraw one action, three entry points `[S]`; Raycast action panel `[S]`.
```
+ Ctrl+K ----------------------------+
| > set street                       |
|   Set street width...     W        |
|   Add street              S  Layout|
|   Style: Draft            Alt+2    |
+------------------------------------+
```

### P14. Clean view and Isolate mode
- **Problem.** Screenshots and presentations need the machine UI out of the way; deep work on one lot needs the rest dimmed.
- **Pattern.** `H` hides all cards and rail but keeps keyboard and palette working. `I` isolates the selection: everything else drops to 15 percent ink and loses labels. A faint corner chip shows how to return.
- **Step.** All.
- **Precedent.** tldraw hide-UI-keep-shortcuts `[S]`; Felt "hide the UI when sharing" `[S]`; iA Writer focus mode `[S][T]`.

### P7. Rail as a non-linear stepper with one-line summaries
- **Problem.** Steps can feel like a TurboTax-style wizard (forced, linear, slow) or like decoration (no sense of progress).
- **Pattern.** The five steps are always clickable. Each shows a one-line summary and a state glyph in ink: empty ring, half ring (in progress), filled dot (has content), and a tiny numeral for open issues on Check. The current step uses the red focus outline only. A "Next:" chip under the rail names the single most useful action ("Pick a by-law to continue") and disappears when nothing is blocking. A one-time "Guide me" toggle enforces order for beginners.
- **Step.** All.
- **Precedent.** Non-linear stepper vs linear stepper distinction `[S]` (Visa wizard pattern, Shopify progressive disclosure); Linear mnemonic shortcuts `[T]`.
```
 (o) Site     39.8 ha, 4 edges
 (o) Rules    Toronto 569-2013, RD, 2 overrides
 (.) Layout   254 lots, 6 streets
 (!)3 Check   3 relief
 ( ) Draft    not started          Next: fix 3 relief lots
```

### P11. Selection card: 3 to 5 fields plus a labelled "More"
- **Problem.** Property panels grow until they are a form; hiding fields behind icons causes the frustration seen in Figma UI3 feedback.
- **Pattern.** Selecting a lot, block or street opens one machine card anchored near it (not a far sidebar) showing the 3 to 5 fields that matter (lot: frontage, depth, area, type, status). "More" is a visible text button that expands in place and remembers its state per object type. Card actions are filtered by selection, in the style of an adaptive menu, and handles on canvas are always visible, not hover-only.
- **Step.** Layout.
- **Precedent.** Shapr3D adaptive menu and explicit handles `[S]`; Figma UI3 header actions and its criticism `[S][T]`; tldraw style panel for the selection `[S]`.

### P5. Scrubbable labels and type-to-set during drags
- **Problem.** Sliders are vague and typed fields are slow. Planners think in round numbers (20 m street, 12 m frontage).
- **Pattern.** Every numeric label on canvas and in cards is a scrub handle: drag to change, Shift for fine steps, Ctrl to snap to round values, click to type. Pointer lock keeps the drag going at the screen edge. During any drag (street width, setback) the user can simply type digits and Enter, as in SketchUp's measurements box. The live dimension label shows value and limit ("12.0 m | min 12.0"). Always permit typing for keyboard and touch users.
- **Step.** Layout.
- **Precedent.** Blender and Figma-style fields `[S]`; Victor's scrubbing `[S]`; SketchUp measurements box `[S]`.
```
 frontage  <12.4 m>   drag the number
           |---o----|  limit 12.0 (tick)
```

### P6. Pin and regenerate
- **Problem.** Generative tools frustrate when a regenerate undoes what the user fixed.
- **Pattern.** Any manual edit pins that object (small ink pin glyph, visible on hover and in the ledger). Regenerate preserves pinned objects and re-solves the rest. After regeneration a one-line diff appears ("+6 lots, -1 street segment, 2 pinned lots unchanged") with Undo. "Try another" cycles a short set of 3 candidates, each labelled by its trade-off ("more lots", "more open space"), never a long search list.
- **Step.** Layout.
- **Precedent.** TestFit goal-driven generation with manual control `[S][V]`; Delve ranked short list and "does not replace human-driven design" `[S]`; Hypar named, inspectable steps `[S]`.

### P9. Three-state plan style switch
- **Problem.** The mock-up is colourful and fast; draft plans need hatch, line weights and annotation. Users should not feel they are exporting into a different tool.
- **Pattern.** One segmented control in the top card: Mock-up, Draft, Registered. It changes the style layer and annotation set only; the camera, selection and geometry stay. Draft previews at true sheet scale with line weights and text sizes as they will print; Registered uses the plan-of-subdivision look (section 5). A diagonal wipe, 200 ms, signals "same plan, different rendering". Keyboard 1, 2, 3 (also in the palette).
- **Step.** Draft, but available from anywhere.
- **Precedent.** Felt layer hierarchy `[S]`; ISO 128 line widths as a style system `[S]`; Nothing OS keeping a monochrome base under a colour layer `[S]`.
```
 [ Mock-up | Draft | Registered ]
```

### P13. Redundant encoding: pattern plus colour, with CVD preview
- **Problem.** The current fills include blue (semi-detached) and violet (apartment) that become nearly identical under deuteranopia in my simulation (distance 2.3 on a scale where 10 or more is comfortably separate), and compliance status is colour-coded in the SPEC.
- **Pattern.** Each land use gets a colour from section 4 plus a hatch or stipple used in Draft and in an optional "Patterns" toggle in Mock-up. Compliance is pass (plain), flex (single diagonal hatch), relief (cross-hatch plus corner tab), independent of colour. "More" holds a CVD preview (protanopia, deuteranopia, tritanopia, greyscale) so the author can test a print.
- **Step.** Layout and Draft.
- **Precedent.** Okabe-Ito rule to encode information in more than one way `[S]`; ColorBrewer's limit on colour-blind-safe qualitative sets `[S]`; Stripe's perceptual approach `[S]`.

### P10. Scenario strip with delta table and partial adopt
- **Problem.** SPEC section 10 already lists compare scenarios with a delta table; the open question is how to make it feel light and avoid Figma's all-or-nothing merge.
- **Pattern.** A thin strip at the bottom with scenario chips (A, B, C), each with a tiny sparkline-style bar set of 4 headline stats. Pin one as baseline. Compare opens side by side (default) or overlay, using identical criteria; the delta table shows signed differences from the baseline in mono. "Adopt from B" offers parts: streets, lot depths, parking layout, each applied to the current scenario, with an automatic checkpoint first. "Commit" forks the current state into a new scenario and moves you into it.
- **Step.** Layout and Check.
- **Precedent.** Forma Compare with the same criteria `[S][V]`; Giraffe scenarios `[S][V]`; Figma side by side or overlay and checkpoint before merge, with its all-or-nothing flaw `[S]`; Lightroom virtual copies vs snapshots `[S]`; Teenage Engineering EP-133 Commit `[S][T]`.
```
 [A baseline] [B] [C]      Compare: side by side | overlay
            units  lots  open %  parking
  B vs A     +14    +9   -1.2     +0.05
  Adopt from B:  ( streets ) ( lot depths ) ( parking )
```

### P8. Ghost allowed-envelope while dragging
- **Problem.** The result of a drag is only visible after the drop, and violations show after the fact.
- **Pattern.** While dragging a lot line, setback or street edge, show a faint dashed ghost of the limit (minimum frontage line, setback line, maximum depth) and a magnetic snap at the limit with a distinct tick sound or haptic where available. Releasing past the limit is allowed and results in a ledger row, never a blocked drop.
- **Step.** Layout.
- **Precedent.** Gridics computed envelope `[S]`; Envelope 3D zoning `[S]`; Modelur instant warnings `[S]`.

### P15. History filmstrip with named checkpoints
- **Problem.** Undo is linear and anonymous; users need "go back to the version I showed on Tuesday".
- **Pattern.** Autosave states are grouped by time in a horizontal strip of tiny plan thumbnails; users can name a checkpoint (a single keystroke, or "Commit"). An automatic checkpoint happens before regenerate, adopt and import. Restoring creates a new scenario instead of destroying the current one.
- **Step.** All.
- **Precedent.** Figma extra checkpoint before merge `[S]`; Lightroom history and snapshots `[S]`.

### P16. Rules step: searchable by-law picker, as-of date, override chips
- **Problem.** Choosing a by-law, a zone and applying exceptions is the most error-prone part of setup, and trust depends on version clarity.
- **Pattern.** A search box (type "RD", "Toronto", "569") with the chosen ruleset showing name, version and as-of date in mono. Site-specific changes appear as removable chips ("front yard 6.0 to 4.5 m, by-law s.x or minor variance") that feed directly into the Check ledger as "relief" rather than silently altering rules. A "Rules in force" list is one click away.
- **Step.** Rules.
- **Precedent.** Gridics and Zoneomics style zoning data lookups `[S][V]`; ArcGIS Urban per-zone parameters `[S]`; Hypar named functions `[S]`.

### P17. Sheet sorter in Draft
- **Problem.** Exports (draft plan, registered-plan style, site plan, DXF, PDF, GIS) are a big, unvisualised set of outputs.
- **Pattern.** The Draft step shows a row of sheet thumbnails with title block, scale bar and north arrow rendered live from the model, each with a check box and one line of status ("missing: boundary bearings"). One button exports the selected set. Missing items link to the step that fixes them.
- **Step.** Draft.
- **Precedent.** Lightroom filmstrip and compare patterns `[S]`; Archistar guidance for corrections `[S]`. (SPEC section 14 lists items not yet drawn, which the status line can surface.)

### P18. Slash quick-add on the canvas
- **Problem.** Placing a street or park by finding a tool is slower than naming it.
- **Pattern.** Pressing "/" on the canvas opens a tiny inline filter at the cursor ("street", "park", "swm", "lane"); Enter then click places it. Same entries are in the palette.
- **Step.** Layout.
- **Precedent.** Notion slash menu `[S][T]`.

### P19. Mono display moments
- **Problem.** The style needs a signature without turning into costume.
- **Pattern.** Use the dot or segmented display face (already referenced as a display font in the repo styles) only for single large figures: total units, verdict counts, scenario name. Everything else stays Grotesk or plain Mono. No animation beyond a 120 ms tick when a figure changes.
- **Step.** Check, Draft.
- **Precedent.** Nothing OS uses dot-matrix selectively `[S][T]`; Teenage Engineering `[T]`.

### P20. Pinned comments on geometry and a share link
- **Problem.** Reviews happen by screenshot and email.
- **Pattern.** A read-only link plus comments anchored to a lot, street or rule row. No live cursors in v1; later, presence cursors if the project becomes collaborative.
- **Step.** All, later phase.
- **Precedent.** Felt map comments and presence `[S]`.

---

## 4. Land-use colour palette for the mock-up view

### 4.1 Approach
- **Anchor to LBCS hues, not values.** LBCS Function colours are fully saturated and meant for thematic mapping of existing land use (residence yellow, commerce red, manufacturing purple, institutions blue, transport grey, utilities dark cyan). Plot draws proposed uses at lot scale where many colours touch, so the hues are kept as families and values are softened. Source of the family: APA LBCS Function dimension `[S]`.
- **Residential as one warm ramp ordered by density.** Detached to apartment steps from pale yellow to burnt orange. Lightness carries the order (sequential logic from ColorBrewer practice) so it survives colour-vision deficiency, and the existing hue-per-type scheme is replaced.
- **Other classes** take the LBCS-like family: commercial and mixed use in rose (LBCS red, shifted to rose so it is never mistaken for Plot's red focus accent), employment in purple (LBCS 3000), institutional in blue (LBCS 6000), parks in green (green for natural resources and open space is convention; the LBCS Activity dimension uses forest green for natural resources), stormwater in teal (LBCS 7000 is dark cyan, used here for utilities-like infrastructure `[I]`), roads and parking in neutral grey (LBCS 4000).
- **Open item.** The LBCS Function colour for arts, entertainment and recreation (5000) was not found; parks therefore use the green convention, not a cited LBCS code.

### 4.2 Light and dark values

| Class | LBCS anchor | Light | Dark | Pattern for Draft or "Patterns" |
|---|---|---|---|---|
| Detached residential | 1000 yellow | `#F6EBB0` | `#E8D983` | none |
| Semi-detached | 1000 yellow | `#EBCB7E` | `#DDB45F` | thin dots |
| Townhouse | 1000 yellow | `#DFA455` | `#CF8F43` | short dashes |
| Apartment | 1000 yellow | `#C26F34` | `#B65F2A` | diagonal lines |
| Commercial / mixed use | 2000 red (shifted rose) | `#CC5E86` | `#E07AA0` | cross-hatch |
| Employment / industrial | 3000 purple | `#7B55A3` | `#9B72C6` | vertical lines |
| Institutional | 6000 blue | `#5A9BD5` | `#79B0E8` | horizontal lines |
| Park and open space | green convention | `#6FB07F` | `#5FB47B` | tree stipple |
| Stormwater (SWM) | 7000 dark cyan family | `#A4D8D0` | `#3F9FC0` | wave lines |
| Parking | 4000 grey | `#B3AFA5` | `#77736A` | grid |
| Roads | 4000 grey | `#EEEDEA` | `#2E2D2A` | none |
| Walkways | neutral warm | `#E3D3A8` | `#5A5342` | fine dots |
| Water (context) | n/a | `#C9E3F2` | `#2B5878` | none |

Labels on any fill use ink with a 2 px halo in the surface colour. Outline for all classes is the ink hairline.

### 4.3 Compliance overlay (colour-independent)
- pass: plain fill. flex: single 45 degree hatch in ink at 25 percent. relief: cross-hatch at 35 percent plus a black corner tab. The red accent remains only for focus and selection.

### 4.4 Colour-vision check (how it was done, what it shows)
- Method: each hex converted to linear RGB, passed through standard protanopia, deuteranopia and tritanopia simulation matrices at full severity, then converted to CIELAB; the minimum pairwise CIE76 distance was computed per palette. Distance of about 10 means clearly distinct for adjacent fills, under 5 means likely confusable. This is a screening tool, not a clinical test, and CIE76 under-weights some hue differences `[I]`.
- Current repo palette (nine program classes in light theme): minimum distance 2.3 under deuteranopia (semi-detached blue vs apartment violet), 4.2 under protanopia (open space vs walkway), 5.7 under normal vision (parking vs road). These pairs are the first thing to fix.
- Proposed light palette (13 classes): minimum 11.0 normal, 9.5 protanopia, 10.0 deuteranopia, 7.9 tritanopia. The weakest pairs (detached vs walkway, swm vs road, apartment vs mixed under tritanopia) are either never adjacent at the same scale or are separated by pattern.
- Proposed dark palette: minimum 14.1 normal, 12.0 protanopia, 9.4 deuteranopia, 9.4 tritanopia. Weakest pairs are employment vs swm (deuteranopia) and institutional vs swm (tritanopia), both separated by pattern and by lightness difference to neighbours.
- Always keep the pattern layer available, as the Okabe-Ito sources insist that colour alone is never colour-blind safe `[S]`. Re-run the check whenever a hex changes; a small script in `scripts/` that reads the CSS variables would keep this from regressing `[I]`.

### 4.5 Status and special colours
- Selection and focus: the existing red (`#e0301e` light, `#ff4a33` dark) only, as 2 px outline.
- Warnings are not coloured. Hatch and glyph as in 4.3.
- Existing buildings (site context): light ink 12 percent fill with hairline, so proposals always lead.

---

## 5. Black-and-white plan view style

Purpose: Draft and Registered views must photocopy, fax-scan and print on a monochrome laser. Line weights below are a proposal to be reconciled with the municipal expectations in `research/site-plan-standards.md` and the ISO 128 line-width series `[S]`.

### 5.1 Line weight ladder (at print scale)
| Element | Weight | Style |
|---|---|---|
| Plan boundary | 0.70 mm | solid, with bearing and distance labels |
| Street edges and lot lines | 0.35 mm | solid |
| Easements and setbacks | 0.25 mm | long-short dash |
| Existing features | 0.18 mm | solid, ink at 60 percent |
| Dimension and leader lines | 0.13 mm | solid, small arrows or ticks |
| Grid and north reference | 0.09 mm | dotted |

### 5.2 Fills (hatch only, no tone)
- Residential lots: unfilled with lot numbers, so the plan stays readable. Blocks (reserves, SWM, parks, school) carry hatches from the table in 4.2, drawn at 0.09 mm, 45 percent coverage maximum so text stays legible.
- Roads: white with a single centre-line symbol; road allowance dimensioned.
- Parking in site plans: stalls as 0.18 mm cells with accessible stalls marked by a symbol, never by fill.

### 5.3 Typography and annotation
- Text in a single technical face at 2.5 mm, 3.5 mm and 5 mm cap heights for notes, lot labels and titles. Lot area and frontage in a mono face with the same decimals as the statistics table. Labels sit parallel to the line they describe and never cross a hatch without a white halo.
- Title block, key plan, scale bar, north arrow and legend are a fixed grid on each sheet; legend entries show the hatch swatch beside the class name, matching the mock-up "Patterns" view.
- One sheet shows one level of information: Registered-plan style carries bearings and distances and lots; the site plan carries stalls, landscaping and servicing symbols; neither duplicates the other.

### 5.4 Registered-plan look
- Heavy boundary, narrow lot lines, numbers in circles or plain numerals as the jurisdiction expects, reference plan tables at the margin, and a statements and certificate area. These elements depend on provincial requirements; see `research/site-plan-standards.md` and treat anything not confirmed there as an open question.

---

## 6. Anti-patterns to avoid

1. **Red for everything.** Red as both focus and failure collapses the one-accent system and fails for red-green deficiency. Use hatch and glyph for status.
2. **Hidden essential controls.** Figma UI3 feedback shows what happens when frequently used values hide behind "..." or hover. Keep "More" visible and labelled `[S][T]`.
3. **All-or-nothing merge.** Figma branching's inability to take selected parts is a known complaint. Do not copy it `[S]`.
4. **Filters you cannot switch off.** Kepler.gl filters can only be deleted, not suspended `[S]`.
5. **Showing the search, not the answer.** Dumping 40,000 variants (or even 40) teaches nothing. Show a handful with named trade-offs `[S]`.
6. **Mission-control dashboards.** Dials, gauges and a wall of tiles; Tufte warns against the cockpit metaphor `[S][T]`.
7. **Fake certainty.** Auto-compliance claims can be mistaken for authority. Wording is "preliminary check" and the ruleset version and as-of date are always visible; do not use "approval" for any state of any rule `[S]`.
8. **Linear wizards as the only way in.** Forced sequence frustrates experienced users `[S]`.
9. **Colour as the only channel.** Applies to land use, to compliance and to scenario identity `[S]`.
10. **Decorative signature type.** A dot-matrix face on body copy harms legibility; Nothing's own team narrowed its use for this reason `[S]`.
11. **Hover-only handles.** Shapr3D's founder describes switching from hidden to visible arrows because explicit beat implicit `[S]`.
12. **Over-playful constraint.** Teenage Engineering's charm depends on depth underneath; if "essentials only" prevents expert tasks, add the depth `[T]`.
13. **Mode confusion between views.** If Draft and Mock-up differ in geometry, not just style, users will not trust either.
14. **Unbounded palette growth.** Each new land use must fit the CVD check or arrive with a pattern.

---

## 7. Open gaps and suggested follow-up

- Re-run this research with page fetching available to read in full: TestFit release notes, the Giraffe gPlan overview, the Forma Compare post, the Figma UI3 design post, the Linear changelog, the tldraw hover-areas post, and the APA LBCS Function colour table (to confirm 5000 and 8000 and the exact RGB values).
- No usable material found: Zoneomics, Cityzenith, UrbanFootprint interface specifics, Excalidraw, Onshape, Mapbox Studio's style editor, Observable, Freeform's toolbar, Playdate, Rhino/Grasshopper alternatives, TurboTax-style interviews. Treat any claim about those as unsourced.
- Decide, in a short usability test with a handful of planners, between P5 (scrubbable numbers) and a simpler typed-only control for first release, and whether the three-state style switch (P9) should be a top-bar control or a Draft-step control.
- Verify numeric line weights and hatch conventions against Ontario expectations before they are baked into the Draft renderer.
