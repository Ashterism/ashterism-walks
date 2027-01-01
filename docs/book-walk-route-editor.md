# Walk Books: mapped routes in Ashterism Walks

Status: **feature branch / not yet deployed or authenticated live-verified**.

## Architecture

The private catalogue stays in its existing Ashterix Media asset
`0e1d6348-cf2a-48b9-b615-3bf44e45d85c`. Walks reads it through the
existing ZITADEL access token. The browser never publishes the book
catalogue, scanned pages, or private geometries in Git.

This feature **reuses Moorbox PR #18 / Walks PR #5** rather than introducing
another route format or store:

- Each walk has the existing SHA-256 `bookWalkKey`, calculated from
  `[book.id || cover asset path || book title, walk.number]`.
- Each saved route is an immutable JSON Media asset:
  `{ "schemaVersion":1, "walkKey":"<key>", "parts":[[[lon,lat],...]] }`.
- Assets use the catalogue's **collection ID and requiredRoles**, remain
  `visibility:"authenticated"`, and have the shared link
  `{siteId:"ashterism-walks",objectType:"book-walk-route",objectId:<catalogue asset ID>}`.
- `custom` contains `schemaVersion:1`, `bookWalkKey`, `source`
  (`drawn`/`imported`) and a SHA-256 payload digest. The existing Media
  listing selects the newest asset version per walk. An identical save
  reuses the current version; a changed save creates a new version.
- The private catalogue is not modified to store geometries or status.
  Walks calculates its mapped/unmapped badges from the private Media listing.
  Moorbox can read the same asset version; its separate authentication
  issue is **not** changed here.

## UI

Walk Books adds an interactive MapLibre map beneath each selected walk.
An OS National Grid reference appears as an area matching its printed
precision (4-figure = 1 km, 6-figure = 100 m, 8-figure = 10 m, and so
on), not a precise point. The OSGB36 grid square is transformed to
WGS84 for MapLibre. The editor can draw points, move points by dragging,
remove selected points, undo the last point, import GPX or GeoJSON, and
open a saved route for editing. Multi-segment imports remain separated.

Route distance is calculated along the supplied straight-line
segments (great-circle distances) and shown beside the book distance.
No road/path snapping or elevation adjustment is implied.

The browser saves through the existing authenticated Media multipart
upload endpoint with the user's Media editor/admin role. Media enforces
permissions; UI gating is not an authorisation boundary. Existing
private page rendering, full-size page viewer, Walk Books navigation,
Moorbox deep links and route GeoJSON downloads are retained.

## Checks and rollout

Local checks:

```sh
npm ci
npm test
npm run build
```

The new tests cover grid square precision and WGS84 conversion,
GPX/GeoJSON multipart input, distance, and a mocked private save/reopen/
edit/version cycle. Actual authenticated integration requires a browser
session and intentionally has **not** been run against production assets
in this development session.

Before merging, verify against the existing development site or a
controlled preview with an authorised account:

1. Open Walk Books and confirm private covers/scanned pages still work.
2. Select a walk, check the printed National Grid area, and confirm mapped
   vs unmapped labels in the catalogue.
3. Draw a route, save, reload/reopen the same walk, and verify its geometry.
4. Drag/remove/add a point, save, reload and confirm a new version has
   become the latest while the earlier asset remains unchanged.
5. Import GPX and GeoJSON, check multi-segment distance, save, reopen,
   view and download the resulting GeoJSON.
6. Confirm signed-out/insufficient-role users cannot read private assets
   and cannot upload. Do not place credentials in logs.
7. Verify existing public Walks routes and private book page viewer.

No Media code change, database, additional service, or catalogue migration
is required. Merge into Walks `main` only after the authenticated
verification; its existing GitHub Pages workflow deploys that merge.
Rollback is to revert the Walks UI commit. Saved route assets remain safely
in Media and are not deleted or migrated on rollback.

Outstanding: Moorbox's cross-project private catalogue authentication is
separate and remains unresolved. This feature does not attempt to fix it.
