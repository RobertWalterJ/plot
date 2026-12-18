# Plot

An open, browser-based tool for test-fitting sites and subdivisions: draw a
site, carve it into zones, give each zone a program, and let generators
produce layouts that comply with the zoning by-law you choose.

**Zoning is the input, not a constant.** Every dimension comes from a ruleset
file that cites the by-law clause it came from, so every output can answer
"why this number?". Toronto's Zoning By-law 569-2013 is the reference
ruleset; any other by-law can be added as data.

Created and designed by Robert Walter-Joseph
([@RobertWalterJ](https://github.com/RobertWalterJ)). Licensed under
[Apache 2.0](LICENSE). Forks, new municipal rulesets and new generators are
welcome.

> Plot produces planning-level drafts, not legal surveys. Check every value
> against the official by-law before relying on it.

## Status

**All six phases built (December 2026).** Every ruleset value still awaits review against the by-law. What works:

- A browser editor (`npm run dev`): draw a site boundary node by node with
  snapping and numeric edge entry, or import DXF or GeoJSON. Pick the by-law,
  set your parking design choices, and the surface parking generator lays out
  bays, islands and accessible spaces live as you edit, with a stats table
  that cites the clause behind every required value.
- Subdivision mode: sketch street centrelines, and the site is cut into
  blocks with rights-of-way from the road standard you choose. Give blocks a
  program (lot fabric, parking, open space, stormwater) and per-block rule
  overrides and compliance mode. Lot fabric blocks fill with detached,
  semi-detached and townhouse lots to your mix target, each lot checked
  against Toronto's residential zone rules, with its building envelope.
- Curved streets, corner lots and remnants. Flex and relief modes with a
  frontage slider per typology; relief mode builds a relief schedule (minor
  variance or rezoning, by thresholds you set) that exports as CSV.
- Scenarios: save, duplicate and compare layouts side by side with a delta
  table.
- Pattern presets (conventional, compact, cluster, TOD), a proposed street
  grid, mid-block walkways on long blocks, cluster open space, and a transit
  gradient that shifts the housing mix by walking distance from a station.
  Core blocks get a stepped apartment envelope from Toronto's RA zone rules.
  A metrics panel shows walkshed units, intersection density, route
  directness and more.
- Drafted output: a draft plan of subdivision or a parking site plan as DXF
  (AutoCAD R12, NCS-style layers), PDF at standard sheets and scales,
  GeoJSON and CSV.
- A ruleset editor: start a new municipality from the template, a preset or
  a CSV table, edit rules and citations with live validation, try any rule,
  and import or export JSON and CSV.

- A JSON Schema for rulesets ([schema/ruleset.schema.json](schema/ruleset.schema.json)),
  with conditional rules (for example, aisle width by parking angle) and a
  verbatim citation on every rule.
- Toronto 569-2013 Chapter 200: parking space dimensions, drive aisles,
  obstruction allowances, EV outlets and accessible parking
  ([rulesets/toronto-569-2013](rulesets/toronto-569-2013)). Transcribed from
  the City's office consolidation and **awaiting review**: see
  [rulesets/OPEN_QUESTIONS.md](rulesets/OPEN_QUESTIONS.md).
- Ontario O. Reg. 191/11 accessible parking: counts by facility size and the
  Type A / Type B split ([rulesets/ontario-191-11](rulesets/ontario-191-11)).
- A by-law picker list of presets ([rulesets/index.json](rulesets/index.json)),
  and custom rulesets for any jurisdiction, blank or copied from a preset.
- Options where a by-law can be read more than one way, each with a default,
  and overrides at project, zone or single-element level.
- An evaluator and compliance engine with three modes (as-of-right, flex,
  relief) and a relief schedule that sorts deviations into minor variance
  candidates and rezoning.

The full design and phase plan are in [SPEC.md](SPEC.md).

## Try it

Needs Node 20 or later.

```bash
npm install
```

```bash
npm test
```

```bash
npm run dev
```

```bash
npm run query -- rulesets/toronto-569-2013/chapter-200-parking.json parking.driveAisle.width stallAngle=60
```

```
Minimum drive aisle width: at least 5.5 m
City of Toronto Zoning By-law 569-2013, 200.5.1(3)(B) [By-law: 0559-2014 (OMB PL130592)]
"If the centreline of a parking space is at an interior angle from 50 to less than 70 degrees ..."
Status: transcribed (not yet verified by a reviewer)
```

## Adding a municipality

Copy [rulesets/template/template.json](rulesets/template/template.json), fill
in each rule from the by-law text with its clause and verbatim wording, and
run `npm run validate:rulesets`. Reuse the Toronto rule ids where the concept
is the same so generators work unchanged. Put anything uncertain in
`rulesets/OPEN_QUESTIONS.md` rather than guessing.

You can also keep a ruleset as a table: one row per rule, or one row per
case of a conditional rule, with the clause and verbatim text on each row.
Start from [rulesets/template/template-table.csv](rulesets/template/template-table.csv)
(the column format is described at the top of `src/rules/table.ts`), then
compile and check it:

```bash
npm run import:table -- my-bylaw.csv rulesets/my-town/zoning.json id=my-town/zoning name="My Town zoning" jurisdiction="My Town" document="My Town Zoning By-law"
```

This is also the way in for rulesets compiled from a zoning-as-code source:
have that source write the table.

## DWG drawings

Plot reads DXF and GeoJSON. Convert a DWG to DXF first with a converter you
trust, such as LibreDWG's `dwg2dxf` or the ODA File Converter, then import the
DXF. Plot does not bundle a DWG reader.

## Layout

```
schema/      ruleset JSON Schema
rulesets/    by-law rulesets (data, with citations)
src/rules/   expression language, loader, evaluator, compliance, relief schedule
scripts/     query and validation command-line tools
test/        Vitest tests, including property-based tests
```
