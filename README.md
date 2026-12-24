<p><img src="public/brand/plot-wordmark.svg" alt="Plot" height="56"></p>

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

> Plot prepares preliminary analysis from the inputs you provide. Results are
> conceptual in nature only and for discussion purposes only: they are not to
> be relied upon, or used in any submission to a public body. They are
> planning-level drafts, not legal surveys or engineering designs.

## Status

**In development (December 2026).** The first phases are built; hand edits to lots, live dragging, full site plan mode and PDF import are not ([SPEC section 14](SPEC.md)). Every ruleset value still awaits review against the by-law. What works:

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
  frontage slider per typology; relief mode builds a relief schedule (within
  or beyond the limits you set) that exports as CSV.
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
- Lot rules of Hamilton, Grand Valley, Clarington, Richmond Hill, Vaughan (not
  confirmed) and Kitchener, with loading and waste collection rules by
  municipality. What was not found is listed, never guessed.
- Ontario O. Reg. 191/11 accessible parking: counts by facility size and the
  Type A / Type B split ([rulesets/ontario-191-11](rulesets/ontario-191-11)).
- A by-law picker list of presets ([rulesets/index.json](rulesets/index.json)),
  and custom rulesets for any jurisdiction, blank or copied from a preset.
- Options where a by-law can be read more than one way, each with a default,
  and overrides at project, zone or single-element level.
- An evaluator and compliance engine with three modes (as-of-right, flex,
  relief) and a relief schedule that sorts deviations into within and
  beyond the limits the user sets.

The full design and phase plan are in [SPEC.md](SPEC.md). How each estimate is worked out, with sources and limits, is in [docs/METHODS.md](docs/METHODS.md).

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

## Using the editor

The canvas fills the screen. A rail at the top left has five steps, and each shows one card with the essentials:

1. **Site**: draw a boundary, import DXF or GeoJSON, or try a sample.
2. **Rules**: the by-law as one line. More holds the accessibility and road standards; the ruleset editor is here too.
3. **Layout**: choose Parking or Subdivision. Subdivision has streets, pattern chips and a mix bar you can drag. More holds the mix details, principles, blocks and parking options.
4. **Check**: the compliance ledger, tables, relief schedule and scenarios. A strip at the bottom always shows lots, units, units per hectare, stalls and relief. Each figure opens "Why this number" with the formula, the rule excerpt and the ruleset version.
5. **Draft**: the view switcher (Mock-up, and Grading once a topo is imported; the formal plan views are registered in `src/app/views.ts` and will arrive later) and the export card.

Import a topographic file (DXF, CSV or GeoTIFF) under Site to get a Terrain view (contours, hillshade or slope bands, flow, ponding) and a preliminary Grading view with first-floor levels you can pin; the Check step lists grading violations by rule, earthwork, stormwater and water balance. The YIELD cell in the results strip opens the land budget, yield, parkland and people and jobs per hectare, with Quick yield for a parcel with no layout. Under Rules, Quick zoning turns a short form into your own by-law. Every grading screen says it is preliminary: a licensed engineer designs and seals the final grading plan.

Click anything on the plan to get a small card with its key numbers and Details. `Ctrl+K` opens a palette that lists every action and setting, `?` lists the keys, `Esc` deselects and then backs out of the tool in use.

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

## GIS

Plot places a project on the earth, reads real-world survey files, and writes
files that open in QGIS already styled. The pure parts live in `src/geo/`
(coordinate systems, tile maths, basemap list, symbology) and `src/io/`
(readers and writers).

- **Coordinate systems.** `src/geo/crs.ts` holds NAD83 and NAD83(CSRS) UTM
  zones (15N to 18N and more), Ontario MTM zones 8 to 13, NAD27(76) MTM 10
  (flagged approximate), WGS 84, Web Mercator and "Local (unreferenced)". All
  project geometry stays in projected metres; a geographic system is refused
  with a message to pick a projected one. Zone codes were checked against the
  PROJ 9.8 EPSG database.
- **Import.** DXF (real coordinates, units from `$INSUNITS`), GeoJSON
  (lon/lat per RFC 7946, or a legacy `crs` member), zipped Shapefile and
  GeoPackage. The coordinate system comes from the `.prj`, the GeoPackage SRS
  table or the lon/lat range, or the person chooses one. Coordinates are
  converted to the project system and never shifted to an origin. Closed
  polygons come back ranked as site boundary candidates (layer names such as
  PROP, BOUNDARY or PL rank first), with the other layers alongside.
- **Export.** A GeoPackage (one table per layer, plus QGIS styles in
  `layer_styles`), zipped Shapefiles (with `.prj`, `.cpg` and a `.qml`
  sidecar), and GeoJSON in lon/lat (RFC 7946) or in the project system. A
  named `crs` member in GeoJSON is not part of RFC 7946; it is offered because
  GDAL and QGIS still read it. Colours come from one file, `src/geo/symbology.ts`.
- **Basemaps.** Only OpenStreetMap standard tiles and a paste-your-own XYZ
  entry are on by default. Imagery providers are listed with their licence
  notes and stay off until a person has checked the terms. OpenStreetMap's tile
  policy forbids heavy use, so switch provider for anything beyond light use.
  No keys are stored in the repo.
- **Weight.** SQLite (sql.js) loads only when a GeoPackage is read or written.

In the editor, Site, More has the coordinate system, the Map (OpenStreetMap or your own XYZ template; off until switched on, attribution always shown) and Place on map. Import accepts DXF, GeoJSON, zipped Shapefile and GeoPackage: the person is asked for the coordinate system only when the file does not name one, the ranked boundary candidates show on the canvas, and the other layers stay as a quiet reference. The project keeps small local coordinates and a georeference that adds the survey origin back on export. The Draft step exports GeoPackage, Shapefiles in a zip and GeoJSON in longitude and latitude.

Placing an unreferenced sketch on a map uses a similarity transform
(`ProjectGeoref` in `src/geo/crs.ts`). Fixtures are regenerated with
`npx tsx scripts/make-gis-fixtures.ts`.

## DWG drawings

Plot reads DXF and GeoJSON. Convert a DWG to DXF first with a converter you
trust, such as LibreDWG's `dwg2dxf` or the ODA File Converter, then import the
DXF. Plot does not bundle a DWG reader.

## Development yield

`src/yield/` tests a parcel quickly. Give it a land budget (gross area and takeouts), a unit mix and, optionally, a layout's measured areas, and it returns units, floor area, FSI, coverage, density, population, jobs, parking, amenity space and parkland dedication, each with its source and citation. With no layout, `quickYield` returns a low, likely and high estimate from ranges you enter. `compareScenarios` sets two or more yields side by side. Results export as a plain object or CSV. Parkland uses Planning Act s.42 and s.51.1 and Toronto Chapter 415, read from rulesets. Persons per unit come from the Toronto development charge study, or from a table you enter. Development charge rates are not shipped; enter your own. The Quick zoning helper turns a short form of limits into a ruleset. See SPEC.md section 18 and `research/development-yield.md`.

## Grading (preliminary)

`src/terrain`, `src/grading` and `src/stormwater` take an existing-ground survey and a lot layout and return a rule-based preliminary grading: lot drainage types, house pad and first-floor levels, swales, a proposed surface, checks against the Toronto lot grading criteria (Design Criteria for Sewers and Watermains, July 2026, Chapter 5), catchments and flows to inlets (Rational Method, Toronto IDF), a modified Rational storage estimate, cut and fill, and a first 5 mm retention estimate for the Toronto Green Standard.

**A P.Eng. must design and seal the final grading plan, and an Ontario Land Surveyor prepares the topographic survey.** Plot's output is a planning aid: the volumes, flows and retention figures are estimates, and the rules are transcribed but not yet verified (see `rulesets/OPEN_QUESTIONS.md`, items G1 to G19).

```ts
import { readDxfSurvey, surveyToTin } from './src/terrain/index.ts';
import { gradeSite } from './src/grading/index.ts';

const survey = readDxfSurvey(dxfText, { datum: 'CGVD28' });   // also readPnezdCsv, readGeoTiffDem
const { tin } = surveyToTin(survey);                          // warnings are on survey.warnings
const result = gradeSite({ existing: tin, layout, rules: [grading, stormwater, waterBalance, excessSoil] });
result.violations;       // ruleId, citation, required, provided, delta, geometryRef, severity
result.earthwork;        // cut, fill, import, export, O. Reg. 406/19 note
result.stormwater;       // catchments by return period, storage estimate
```

Import checks datum, units, assumed benchmarks, unlinked elevation labels, spikes and proposed-layer contamination, and returns them as warnings. It never converts a vertical datum on its own: Toronto surveys are usually CGVD28, so give a `verticalOffset` only from a published conversion or the surveyor. Surfaces from a DEM or from contours alone are labelled planning-only. Fixtures are in `fixtures/` (`npx tsx scripts/make-topo-fixtures.ts`).

## Credits

Created and designed by Robert Walter-Joseph. Plot is built on open source
work by others, credited in full, with licences and copyright holders, in
[NOTICE](NOTICE). The main building blocks are Clipper2 (offsets and
booleans), PDF.js (PDF reading), proj4js (coordinate systems), sql.js and
SQLite (GeoPackage), geotiff.js (elevation rasters), Delaunator and
Constrainautor (terrain), Konva and React (the editor). Map tiles are
(c) OpenStreetMap contributors under the ODbL. Interface type is Space
Grotesk, Space Mono and Doto under the SIL Open Font License 1.1.
`npm run check:notice` keeps NOTICE complete.

## Layout

```
schema/      ruleset JSON Schema
rulesets/    by-law rulesets (data, with citations)
src/yield/   land budget, yield, parkland, quick yield, scenario comparison
src/rules/   expression language, loader, evaluator, compliance, relief schedule
src/geo/     coordinate systems, tile maths, basemap list, symbology
src/io/      DXF, GeoJSON, Shapefile and GeoPackage readers and writers, PDF, CSV
scripts/     query and validation command-line tools
test/        Vitest tests, including property-based tests
```
