# Open-source survey for Plot: streets, lots, terrain and drafting

Date: 2026-12-19. Scope: libraries, projects, papers and open datasets for a no-server, browser-only, Apache-2.0 app.

## How this was checked

- **Licence**: read from the repository's own LICENSE or COPYING file via raw.githubusercontent.com, not from badges. Where the file could not be fetched I say "npm metadata only".
- **Release date and size**: from the npm registry (latest version, publish date, unpacked size). Unpacked size is the package on disk, not the bundle cost. Weekly download counts were not reachable from this session.
- **Not verified**: the Ontario, Toronto and NRCan data services (hosts were blocked in this session; findings come from search snippets, except the S3 CORS test). Nothing was installed or run.
- Verdict key: adopt, port (reimplement the algorithm), reference, avoid.

## Licence red flags (read first)

| Item | Problem |
|---|---|
| `straight-skeleton` v3 (StrandedKitty) and `@matthewjacobson/str8` | Both wrap CGAL `Straight_skeleton_2` compiled to WASM. The wrappers are MIT, but the CGAL package is `GPL-3.0-or-later OR LicenseRef-Commercial` (CGAL's own file header and package licence file). The WASM binary would carry GPL into the bundle. The first README admits "Straight_skeleton_2 is GPL". Avoid. |
| `geos-wasm` | npm says LGPL-3.0-or-later; GEOS itself is LGPL-2.1 (COPYING verified). A statically linked WASM blob in an Apache bundle is a poor fit. Avoid. |
| `opencascade.js`, `gdal3.js` | LGPL (npm metadata). Avoid. |
| RichDEM | GPL-3.0 (LICENSE.txt verified). Reference only. |
| ProbableTrain/MapGenerator (tensor-field streets, TypeScript) | GPL-3.0 (COPYING verified). Read the algorithm, copy no code. |
| Streetmix and forks | AGPL-3.0 (LICENSE says it replaced the earlier BSD-3). Reference only. |
| BlenderGIS, bss116/citygenerator | GPL-3.0 (verified). Reference only. |
| `@rodeo.build/landxml` | npm says MIT OR Apache-2.0, but the parent repo is AGPL-3.0. The repo README says the file-format packages are dual-licensed except five named ones (landxml is not among them). Probably fine, but read the package's own licence file before adopting. v0.1.1, 11 days old. |
| `jsts` | Dual EPL-1.0 / EDL-1.0. EDL-1.0 is BSD-3-style, so choose EDL and record that choice in NOTICE. |
| `artem-ogre/CDT` (C++) and its WASM wrapper `cdt-js` | MPL-2.0 core (verified). File-level copyleft; workable if unmodified, but adds obligations. Prefer the ISC alternative below. |
| `clipper2-ts` (already used) | BSL-1.0 (verified). Permissive; keep the notice. |

## 1. Curvilinear street networks and alignment

### Papers and algorithms (no usable code found)

| Work | Code status | Verdict |
|---|---|---|
| Parish and Mueller 2001, "Procedural Modeling of Cities" (L-system roads) | No maintained permissive JS implementation found | Reference |
| Chen et al. 2008, "Interactive Procedural Street Modeling" (tensor fields) | Only the GPL MapGenerator above | Port the algorithm, clean room |
| Vanegas et al. 2012, "Procedural Generation of Parcels in Urban Modeling" (CGF 31(2)) | No code located | Port: OBB recursive split is short to build on Clipper2 |
| Yang et al. 2013, "Urban Pattern: Layout Design by Hierarchical Domain Splitting" (ACM TOG) | No code located; PDF on the authors' site | Reference |
| Peng et al. 2016, "Computational Network Design from Functional Specifications" | No code located | Reference |
| Chen, Song and Ortner 2024, "Hierarchical Co-generation of Parcels and Streets in Urban Modeling" (Eurographics) | No code located | Reference; closest to Plot's block-then-lot flow |

Plot's current approach (sketched centrelines, blocks cut by ROW) is already closer to a design tool than to these generators. The papers matter most for later "suggest a street layout" work; start with Chen 2008 and Vanegas 2012.

### Libraries

| Name / URL | Licence | Runtime | Browser | Status | Size | Verdict |
|---|---|---|---|---|---|---|
| `@matthewjacobson/ess` https://github.com/matthewjacobson/ess | MIT (verified) | TS | Yes | 0.2.0, 2026-06; single author | 163 kB | Adopt or port: evenly spaced streamlines of a 2D field, the core of tensor-field street tracing |
| Bertolazzi and Frego, Clothoids https://github.com/ebertolazzi/Clothoids | BSD-2-style text (license.txt verified) | C++, MATLAB | No | Active repo; no releases | n/a | Reference: the authoritative G1/G2 clothoid, biarc and spline method |
| `clothoid-rust` https://github.com/AlexandreBinninger/clothoid-rust | BSD-2-Clause (verified) | Rust to WASM, on npm | Yes | 0.1.0, 2026-12-09; 10 days old, one author | 209 kB | Reference now; re-evaluate in six months. Keeps the Bertolazzi credit requirement |
| `cornu-spline` https://github.com/QuiteQuinn/cornu-spline | MIT OR Apache-2.0 (npm only; repo LICENSE not found) | JS/WASM | Yes | 0.6.0, 2026-06 | 488 kB | Reference: Euler-spiral interpolating splines |
| `bezier-js` https://github.com/Pomax/bezierjs | MIT (verified) | JS | Yes | 6.1.4, 2023-07 | 119 kB | Reference for offset curves and arc approximation |

Practical guidance: circular curves with tangent-continuous spirals only need the Fresnel-type clothoid formulas; Bertolazzi's G1 fitting is about 300 lines to port in TypeScript and keeps Plot dependency-free. Fillets and curb returns are plain arc geometry (tangent circle at a given radius), better written in-house so arcs stay arcs rather than polylines.

### Arc-aware offset and booleans

- Clipper2 (already in use) offsets with round joins but returns polylines, and has no arc type. For arc-preserving work keep centrelines as arc and line segments and offset analytically, then hand tessellated rings to Clipper2 for booleans.
- `@flatten-js/core` https://github.com/alexbol99/flatten-js: MIT (verified), JS with types, 1.7.1 on 2026-12-05, 1.4 MB. Its README advertises arc and segment shapes with boolean operations. Verdict: reference now; test whether its booleans preserve arc segments before depending on it (v2.0 rewrite is announced, so pin the version).
- `makerjs` https://github.com/microsoft/maker.js: Apache-2.0 (verified), 0.19.2, 2026-01, 1.1 MB, 10 dependencies. Models lines, arcs and circles, combines models and exports DXF and SVG. Verdict: reference; possible drafting helper, but it overlaps Plot's own DXF writer.
- `polygon-clipping` (MIT, last release 2023), `martinez-polygon-clipping` (MIT, 2026-11), `offset-polygon`, `polygon-offset`: redundant with Clipper2. Avoid adding.

## 2. Lot subdivision on curved frontages

- Straight skeleton (medial lines, setback inference): `straight-skeleton` v1 branch (StrandedKitty), pure TypeScript, package.json licence MIT, version 1.1.0 on the v1 branch. The README calls it "less robust but faster" than the CGAL build. Verdict: adopt cautiously for non-critical medial-line use, with tests on slivers. Never the v3 or str8 builds.
- OBB splitting, frontage-perpendicular cuts and remnant merging: no library needed; Plot already does this. `polylabel` (ISC, 2.1.0, 16 kB) gives a visual centre for labels and pole-of-inaccessibility checks: adopt if labelling needs it.
- UrbanSim (UDST/urbansim) https://github.com/UDST/urbansim: BSD-style (LICENSE.txt, first lines verified), Python. Reference for how mix and feasibility models are structured; not usable in browser.

## 3. Topographic survey and terrain

### Reading survey files

| Name | Licence | Browser | Status | Size | Notes and verdict |
|---|---|---|---|---|---|
| `dxf-parser` (already used) https://github.com/gdsestimating/dxf-parser | MIT (verified) | Yes | 1.1.2, 2021-11 | 193 kB | I read the shipped source. It keeps z on LINE, POINT, 3DFACE, per-vertex on LWPOLYLINE and old-style POLYLINE (flag `is3dPolyline`), and LWPOLYLINE `elevation` (code 38). Gaps: no `ATTRIB` handler (elevation stored as block attributes on INSERT is lost), no HATCH, SPLINE only as raw control and knot data, POLYLINE header elevation ignored, unmaintained since 2021. Verdict: keep, but extend (ATTRIB, MTEXT cleanup) by wrapping or forking; test with real survey files. |
| `dxf` (skymakerolof) https://github.com/skymakerolof/dxf | MIT (verified) | Yes | 5.3.1, 2025-09 | 535 kB | More recently maintained alternative, also a renderer. Reference as fallback parser. |
| `landxml` (abrman) https://github.com/abrman/landxml | MIT (npm and package.json; no LICENSE file found) | Yes | 0.10.1, 2026-11 | 90 kB | Parses surfaces for the web, but pulls `mproj`, a worker helper and a glTF library. Reference. |
| `@rodeo.build/landxml` | See red flags | Yes | 0.1.1, 2026-12 | 45 kB | Reference. |
| LandXML in general | n/a | n/a | n/a | n/a | Port: a TIN surface is `Pnts` plus `Faces` in plain XML; `DOMParser` and 150 lines of TypeScript is cheaper than a dependency. |
| `geotiff` (geotiff.js) https://github.com/geotiffjs/geotiff.js | MIT (verified) | Yes (workers, range requests) | 3.0.5, 2026-03 | 3.8 MB (decoders load lazily) | Adopt: reads DEM GeoTIFFs and Cloud Optimized GeoTIFF windows over HTTP range requests. |
| `laz-perf` https://github.com/hobuinc/laz-perf | Apache-2.0 (COPYING file verified) | C++ to WASM | Yes | 0.0.7, 2025-02 | 1.2 MB | Adopt for LAZ decompression if point clouds are in scope. |
| `copc` (npm, MIT) | MIT (npm only) | Yes | 0.0.9, 2026-08 | 78 kB | COPC lets a browser fetch only the points inside a window; adopt if lidar import goes ahead. |
| `@loaders.gl/las` https://github.com/visgl/loaders.gl | MIT (verified) | Yes | 4.5.5, 2026-11 | 6.4 MB | Heavy framework dependency; reference. |
| `las-laz-js` https://github.com/brentbuffham/las-laz-js | MIT (repo) AND Apache-2.0 | Yes, pure JS | 0.26.1, 2026-12; early, single author | 1.1 MB | Streaming reader with polygon crop. Promising, immature. Reference. |
| `pdfjs-dist` https://github.com/mozilla/pdf.js | Apache-2.0 (verified) | Yes | 6.5.438, 2026-11 | 37.6 MB unpacked | Adopt as lazy-loaded worker for vector PDF text and path extraction (`getOperatorList`, `getTextContent`). Elevation labels in vector PDFs come out as text with coordinates. |
| `tesseract.js` https://github.com/naptha/tesseract.js | Apache-2.0 (npm) | Yes | 7.0.0, 2025-12 | 1.4 MB | Adopt as optional, for scans. Self-host the WASM core and trained data to stay no-server. Expect poor reliability on small survey labels. |
| `proj4` (already used) | MIT | Yes | 2.23.0, 2026-11 | 824 kB | Keep; define NAD83 CSRS / UTM and MTM zones for Ontario. |

### Triangulation, contours, slope and drainage

| Name | Licence | Status | Size | Verdict |
|---|---|---|---|---|
| `delaunator` https://github.com/mapbox/delaunator | ISC (verified) | 5.1.0, 2026-03 | 67 kB | Adopt: unconstrained TIN from spot elevations. |
| `@kninnug/constrainautor` https://github.com/kninnug/Constrainautor | ISC (verified) | 4.1.0, 2026-03 | 223 kB | Adopt: adds constrained edges (breaklines, road edges) to a Delaunator triangulation. Best fit for a TIN with breaklines. |
| `cdt2d` https://github.com/mikolalysenko/cdt2d | MIT (verified) | 1.0.0, 2015 | n/a | Reference; works but old. |
| `poly2tri` | BSD-3-Clause (npm only) | 1.5.0, 2017 | n/a | Reference; unmaintained. |
| `earcut` https://github.com/mapbox/earcut | ISC (verified) | 3.2.5, 2026-12 | 113 kB | Adopt for fill triangulation of rendering only (not a valid CDT for terrain). |
| `robust-predicates` https://github.com/mourner/robust-predicates | Unlicense (verified) | 3.0.3, 2026-03 | 294 kB | Adopt (comes with Delaunator). |
| `d3-contour` https://github.com/d3/d3-contour | ISC (verified) | 4.0.3, 2026-11 | 39 kB | Adopt for gridded DEM contours. For TIN contours, port: interpolate along triangle edges and chain segments (about 100 lines), which gives cleaner survey-style lines. |
| `@mapbox/martini` / `delatin` | ISC (npm) | 2020 | 18 kB | Reference for DEM simplification into a TIN. |
| WhiteboxTools https://github.com/jblindsay/whitebox-tools | MIT (verified) | Rust, active | n/a | No official WASM build. Port the ideas: depression breaching or filling, D8 flow direction, flow accumulation, watershed delineation. |
| RichDEM | GPL-3.0 | n/a | n/a | Avoid; use Barnes' Priority-Flood paper to write a TypeScript version. |

Slope, aspect, cut and fill, and terrain-aware grading are grid or TIN arithmetic; no library is warranted. Terrain-aware road alignment (a profile along the centreline, grade limits, cut and fill volumes by end-area or grid differencing) is a Plot feature to build, with no open implementation found that fits. A TIN plus Constrainautor gives the data structure; Clipper2 handles footprints.

## 4. Open terrain data for Ontario

Hosts other than the AWS S3 bucket were blocked here, so these rows rest on search results and need a first-hand check.

| Dataset | Licence (as reported) | Format and access | Browser fit |
|---|---|---|---|
| Ontario Digital Terrain Model (Lidar-Derived), data.ontario.ca / GeoHub | Open Government Licence Ontario | 0.5 m bare-earth raster in 1 km tiles in downloadable packages, tile index as ZIP; coverage varies by project, years sources give as 2014 to 2019 or to 2024. Search results showed a provincial WMS endpoint (`.../Elevation/Ontario_DTM_LidarDerived/ImageServer/WMSServer`) and a county-run ImageServer derivative. | Tile download is not a browser flow. WMS gives images, not elevations. No COG or CORS confirmed. Plan for the user to upload tiles, or check whether the ImageServer allows `exportImage` with `pixelType=F32` and CORS. |
| Ontario Digital Surface Model, Classified Point Cloud | OGL-Ontario | Tiles; also LAZ | Same limits; point cloud suits COPC conversion offline. |
| NRCan HRDEM (1 m and 2 m mosaics) and MRDEM-30 (CanElevation series) | Open Government Licence Canada | COG files in a public S3 bucket `canelevation-dem` (ca-central-1; prefixes `hrdem-mosaic-1m`, `hrdem-mosaic-2m`, `mrdem-30`, `hrdem-lidar`), plus a STAC API at datacube.services.geo.ca (search result). NRCan says the older WCS is being phased out in favour of COG and STAC. | Best fit. I confirmed the S3 bucket answers a HEAD request with `Access-Control-Allow-Origin: *` and GET/HEAD allowed, so `geotiff.js` can range-read windows directly. STAC API CORS is unconfirmed. |
| NRCan CDEM | OGL-Canada | Coarse (about 20 m); also in Earth Engine | Reference only; too coarse for site work. |
| City of Toronto contours | Not confirmed | Search found the City's catalogue lists topographic mapping (WMS free, GeoTIFF tiles priced) and University of Toronto library copies of 1 m and 10 m contours (2002 era). I found no current open spot-elevation dataset and could not confirm an Open Government Licence Toronto on a contours product. | Treat as unverified. Check the City portal before promising Toronto contours. |

Open question for the data owners: whether HRDEM lidar-derived mosaics have enough vertical accuracy for planning-level grading (planning use is fine; engineering drawings need a survey).

## 5. Geometry and GIS utilities

| Name | Licence | Browser | Status | Size | Verdict |
|---|---|---|---|---|---|
| `@turf/*` https://github.com/Turfjs/turf | MIT (verified) | Yes | 7.5.1, 2026-12 | 610 kB for the meta-package (import single modules; `@turf/buffer` is 37 kB) | Adopt module by module (distance, area, centroid, bbox). Do not use `@turf/turf` whole. |
| `jsts` https://github.com/bjornharrtell/jsts | EDL-1.0 OR EPL-1.0 (files verified) | Yes | 2.12.1, 2024-11 | 3.7 MB | Reference. Heavy; useful only for operations Clipper2 cannot do (validity, `isValid` repair, linear referencing). |
| `flatbush` https://github.com/mourner/flatbush | ISC (verified) | Yes | 4.10.0, 2026-12 | 61 kB | Adopt: static spatial index for snapping and hit tests. |
| `rbush` | MIT | Yes | 4.0.1, 2024-08 | 49 kB | Adopt if dynamic insert and remove is needed. |
| `kdbush`, `cheap-ruler`, `polylabel` | ISC | Yes | 2026 | under 60 kB each | Adopt as needed. |
| `d3-delaunay` | ISC | Yes | 6.0.6, 2026-11 | 141 kB | Reference; Voronoi for service-area shading. |
| `manifold-3d` https://github.com/elalish/manifold | Apache-2.0 (verified) | WASM | 4.0.0, 2026-12 | 841 kB | Adopt later, if 3D massing booleans are added. |
| `fabric` | MIT (verified) | Yes | 7.4.0, 2026-05 | 22 MB unpacked | Reference only; canvas object model, heavy. |
| `paper` https://github.com/paperjs/paper.js | MIT (npm; LICENSE.txt read) | Yes | 0.17.0, 2026-11 | 9 MB | Reference: Bezier boolean and hit-test model. |
| `@jscad/modeling` | MIT | Yes | 2.13.0 | 1.6 MB | Reference; 3D focus. |

## 6. Comparable tools for UI and algorithm ideas

| Tool | Licence | Notes |
|---|---|---|
| ur-scape https://github.com/UrbanRuralSystems/ur-scape | MIT (verified) | Planning support tool from a university lab; reference for scenario comparison and indicators. Not a browser app as far as I could tell. |
| UDST/urbansim | BSD-style | Python feasibility and mix modelling; reference. |
| Streetmix, streetsketch | AGPL-3.0 | Cross-section editing UX; ideas only. |
| BlenderGIS, bss116/citygenerator | GPL-3.0 | Reference only. |
| Urban IO, Planscape, City Generator (Grasshopper plugins) | Not checked | Rhino and Grasshopper ecosystem; ideas only. |
| TestFit, Giraffe, Autodesk Forma, CityEngine, OpenSite | Commercial | UX benchmarks only. |

I found no open-source, browser-based tool that does subdivision test-fitting against by-law rulesets, so Plot's niche appears unoccupied.

## Ranked shortlist (top 10)

1. **geotiff.js** (MIT): reads DEM GeoTIFF and COG windows straight from the NRCan S3 bucket. Enables a "fetch terrain for this site" button with no server.
2. **delaunator + @kninnug/constrainautor + robust-predicates** (ISC, ISC, Unlicense): TIN from spot elevations with breaklines. Replaces any hand-rolled triangulation; foundation for slope, cut and fill.
3. **d3-contour** (ISC): contours from gridded DEMs; pair with a small TIN contour port for survey-style lines.
4. **Extending dxf-parser** (MIT): add ATTRIB, SPLINE evaluation and MTEXT clean-up so elevations stored as block attributes or 3D polylines are read. Enables real survey imports.
5. **flatbush** (ISC): spatial index for snapping, selection and lot adjacency. Replaces linear scans in the editor.
6. **pdf.js** (Apache-2.0, lazy-loaded worker): extract vector contours and elevation text from PDF surveys. Enables PDF import without OCR.
7. **Clothoid method (Bertolazzi, BSD-2) ported to TypeScript**, with `ess` (MIT) for streamlines: tangent-continuous curves with spirals and a tensor-field street suggester. Replaces the polyline-only curve handling; keep the credit.
8. **Turf modules** (MIT): per-module distance, area and bbox helpers; `@turf/buffer` only where Clipper2 offsets are not needed.
9. **laz-perf + copc** (Apache-2.0, MIT): optional lidar point-cloud import and windowed fetch. Enables point-cloud-to-DEM for sites with LAZ.
10. **StrandedKitty straight-skeleton v1 branch** (MIT, pure TypeScript), tested against slivers: medial-line and setback inference for odd-shaped blocks. Do not use v3 or str8.

Also worth building in-house: a priority-flood and D8 drainage module (from the Barnes paper and WhiteboxTools methods), the OBB lot split from Vanegas 2012, and a LandXML TIN reader.

## Follow-ups

- Allow data.ontario.ca, geohub.lio.gov.on.ca, datacube.services.geo.ca, open.toronto.ca and nrcan.github.io in the session network settings, then verify the Ontario ImageServer CORS behaviour, STAC CORS, and the Toronto contour licence.
- Before shipping any dependency, re-run licence checks with a tool such as `license-checker` against the lockfile, and confirm no transitive GPL/LGPL packages.
