# Fixtures

Every file here is synthetic: made up for tests, not taken from any real
survey, parcel or client. Coordinates and names are invented.

- `site-lonlat.geojson`: a small irregular lot in longitude and latitude (a FeatureCollection with an outer lot and a smaller one).
- `site-metres.geojson`: the same idea in plain metres (a single Polygon with a hole).
- `site.dxf`: closed polylines on two layers plus one open line that must be ignored.
- `parking-site-1ha.geojson`: an irregular five-sided site of about 1.1 ha in metres, used by the parking generator tests and the Phase 1 acceptance test.
- `subdivision-10ha.json`: a 400 m by 250 m parcel (10 ha) with four sketched local street centrelines, used by the road, lot and zone tree tests and the Phase 2 acceptance test.
- `curved-site.json`: an irregular four-sided site of about 6 ha with a curved local street (meeting the site edge at a glancing angle) and a straight street, used by the irregular-site tests.
- `curvilinear-site.json`: an invented irregular nine-sided site of about 11 ha for curvilinear street pattern tests (no real parcel). The same outline is the "Sample suburb" in the app, and `streets` holds the layout the curvilinear proposer makes for it (`test/principles/curvilinear-layout.test.ts` checks that it still matches; regenerate it when the proposer changes).
- `curvilinear-l-site.json`: an invented L-shaped site of about 8 ha, used to check the curvilinear proposer on an irregular outline.
- `curvilinear-narrow-site.json`: an invented long, narrow site of about 6 ha (600 m by 100 m), used the same way.
- `failure-census.json`: generated output, not an input. Every lot-sized open piece, landlocked piece and lot with room for two on the 11 measurement sites (`test/measurementSites.ts`), classed by cause, with the plan metrics of each site. Made by `npm run census` (`scripts/failure-census.ts`); `test/app/plan-metrics.test.ts` holds each cause at these counts. Regenerate it when the cutter or the street layout changes on purpose.
- The three curvilinear fixtures carry `accessPoints`: invented confirmed access points (two full-movement points on opposite ends of each site, placed on the boundary where a street could plausibly meet it), since the street proposer draws nothing without one (SPEC 4.4). `accessNote` says the same in the file. The app's Sample suburb and 10 ha site take theirs from `src/app/sample.ts`.
- `survey-utm17.dxf`: invented survey-style drawing in NAD83 / UTM zone 17N metres: a five-sided lot on layer `PROP`, a building on `BLDG`, a street line on `ROAD-CL`, and a larger sheet frame on layer `0`. Made by `scripts/make-gis-fixtures.ts`.
- `survey-lonlat.geojson`: the same lot and building in WGS 84 longitude and latitude (RFC 7946), with a `layer` property.
- `survey-utm17-shp.zip`: the same lot and building as zipped Shapefiles with `.prj`, `.cpg` and `.qml`, written by `src/io/shpWrite.ts`.
- `survey-utm17.gpkg`: the same lot and building as a GeoPackage with QGIS styles, written by `src/io/gpkgWrite.ts`.

## Survey review fixtures

Made by `npx tsx scripts/make-survey-fixture.ts`. Every identifier in them is invented and obviously so (instrument "TEST-0001", reference plan "66R-00001"); they describe no real parcel, title or survey.

- `survey-constraints-synthetic.dxf`: a plan-of-survey style drawing with a boundary, an easement with an instrument number, a 0.3 m reserve, a road widening part, a fence off the line, a top of bank line, an existing right-of-way and an unlabelled corridor, with the label text a surveyor would write, used by the survey review tests.
- `survey-constraints-synthetic.pdf`: the same labels as a vector PDF with selectable text.
- `survey-title-synthetic.dxf`: a 100 m by 60 m plan-of-survey style drawing whose labels exercise the pattern fixes of SPEC 21.14 (Phase 7): a schedule note that ties Parts 2 and 4 to instruments `AB000001` and `AB000002` by number, PIN `00000-0001 (LT)`, an easement in gross (`AB000003`), a daylight triangle, a proposed widening, a widening already conveyed by plan `99R-00003`, a fence offset written "0.07E", a wetland limit, a part on an adjoining plan (`99R-00001`), provenance tags, and notes that must not become constraints (a tract name in the title block, a nature reserve, a reserve fund, "easements, if any, are not shown"). Every identifier is invented.
- `survey-scanned-synthetic.pdf`: an image-only PDF with no text layer, used to check that the review says it cannot read a scan rather than reporting no constraints.

## Terrain fixtures

Made by `npx tsx scripts/make-topo-fixtures.ts` from the invented surface in `scripts/synthetic-terrain.ts`: a 400 m by 300 m (12 ha) site with made-up MTM zone 10 style coordinates, sloping gently south, with a swale, a closed depression and a low hill. They describe no real place and come from no survey.

- `topo-synthetic.dxf`: 455 spot heights encoded three ways (POINT with z, POINT with z of 0 plus a TEXT label, INSERT with ATTRIB elevation), a 3D POLYLINE swale breakline, a datum note ("CGVD28"), a boundary, and a POINT on a `PROP-GRADING` layer that importers must leave out.
- `topo-synthetic.csv`: the same spot heights and swale as PNEZD rows with feature codes (`GR`, `SWALE`).
- `dem-synthetic.tif`: a 40 by 30 cell, 5 m, Float32 GeoTIFF window of the same surface in EPSG:2952 (NAD83(CSRS) / MTM zone 10), written with geotiff.js.
