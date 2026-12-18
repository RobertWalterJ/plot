# Fixtures

Every file here is synthetic: made up for tests, not taken from any real
survey, parcel or client. Coordinates and names are invented.

- `site-lonlat.geojson`: a small irregular lot in longitude and latitude (a FeatureCollection with an outer lot and a smaller one).
- `site-metres.geojson`: the same idea in plain metres (a single Polygon with a hole).
- `site.dxf`: closed polylines on two layers plus one open line that must be ignored.
- `parking-site-1ha.geojson`: an irregular five-sided site of about 1.1 ha in metres, used by the parking generator tests and the Phase 1 acceptance test.
- `subdivision-10ha.json`: a 400 m by 250 m parcel (10 ha) with four sketched local street centrelines, used by the road, lot and zone tree tests and the Phase 2 acceptance test.
- `curved-site.json`: an irregular four-sided site of about 6 ha with a curved local street (meeting the site edge at a glancing angle) and a straight street, used by the irregular-site tests.
