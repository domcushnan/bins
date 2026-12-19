# North Ayrshire household calendar

Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains OS data © Crown copyright and database right 2026.

* [North Ayrshire Council Domestic Waste Collections](https://www.arcgis.com/home/item.html?id=a31ab0fac25e44fe9288b0b9822e02f9) and [published fields](https://www.maps.north-ayrshire.gov.uk/arcgis/rest/services/AGOL/Open_Data_Portal2/FeatureServer/16)
* [OS Open UPRN](https://osdatahub.os.uk/downloads/open/OpenUPRN), December 2026 CSV, MD5 3289e7fdc073c99eaf8681d63e17e8c7
* [Festive service notice](https://www.north-ayrshire.gov.uk/news/festive-period-bin-collection-information-all-areas-2)
* [Map tiles and copyright](https://www.openstreetmap.org/copyright)

The council's 18 December 2026 release contained 71,839 rows and 71,501 unique UPRNs. 71,473 matched OS locations. After grouping shared coordinates and excluding five conflicting locations, 59,674 points referenced 92 distinct combinations of calendar and dates. A combination is not necessarily a vehicle round. The deployed index contains coordinates and schedule indexes, no UPRNs or address strings.

A separate open postcode index links 53,398 unique OS points in 3,630 postcode units to published locations. Of these, 7,805 have numbered building suggestions. It uses [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL, [Scotland extract](https://download.geofabrik.de/europe/united-kingdom/scotland.html), September 2026 ONSUD and November 2026 ONSPD. Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026. Source Office for National Statistics licensed under the Open Government Licence v3.

Postcodes.io supplies the centre. The map retains the nearest 250 points within 1.2 km and adds exact postcode matches even outside that radius. Nearby postcodes are hidden initially where the directory identifies exact points. A suggested label highlights a point. The resident confirms the building before a calendar request. Some flats and shared locations lack unique labels. No closest-point substitution. The map loads OpenStreetMap tiles from the browser. Use only for interactive viewing. Respect the [tile policy](https://operations.osmfoundation.org/policies/tiles/).

## Refresh

Use Python 3.9+ on a trusted machine with the repository as working directory. Download the current CSV zip using the [OS product manifest](https://api.os.uk/downloads/v1/products/OpenUPRN/downloads), verify its listed checksum and keep it outside git. Give each new run a clean private work directory with that zip as uprn.zip. A local daily job can run the following with WORK set to that directory.

```sh
python3 scripts/north-ayrshire.py "$WORK" --output "$WORK/candidate.json"
```

The script requests the OGL table in pages of 1,000, pauses between pages and stops on HTTP errors. Only reuse a directory to resume a same-day interruption. The oldest page determines freshness. Review the digest, counts, date ranges and holiday notices. Check the sample against the public checker. Replace src/lib/bins/north-ayrshire-data.json with the verified candidate and run typecheck, tests, lint and build before releasing. Avoid committing a newer timestamp for unchanged old data.

Only upcoming published dates are returned. The current snapshot expires seven London days after retrieval. The local checker below stages changes for review. No unattended deployments are enabled. The council address service remains disabled. No external schedule requests, no account saves and no database writes for map selections.

## Daily macOS check

Studio 01 runs a per-user launch agent at 06:10 local time while the user is logged in. The daily check makes one grouped request to the OGL layer. It includes counts, calendar, weekdays and all four dates. The 93 source groups in December 2026 reduce to 92 calendar/date combinations in the index. Route names and weekdays alone are ambiguous. A change triggers the full paged build. Since counts cannot detect all reassignments, the checker also rebuilds after five days with no changes.

The private directory is `~/.bins-private/north-ayrshire`. The latest outcome is in `status.json`, with diagnostics in `check.log` and `error.log`. Failed checks leave the prior candidate in place. Only consider a candidate when the current status succeeded. If `review_pending` is true, review `candidate.json` using the procedure above. After releasing an approved snapshot, move the reviewed candidate to an archive outside this directory. No credentials, external uploads or repository writes are configured in the agent. The OS edition is pinned by checksum. Review new OS releases separately and update the installed script with any approved changes.

To install once on a new Mac with an already reviewed download directory containing uprn.zip and data/*.json, from the repository root run

```sh
python3 scripts/test_north_check.py
plist=$(python3 scripts/install-north-check.py "$WORK") || exit 1
plutil -lint "$plist" && launchctl bootstrap "gui/$(id -u)" "$plist"
launchctl kickstart "gui/$(id -u)/com.domcushnan.bins.north-ayrshire"
```

To unload, run `launchctl bootout "gui/$(id -u)/com.domcushnan.bins.north-ayrshire"` and move its plist out of ~/Library/LaunchAgents to prevent it loading at the next login.


## Rebuilding the optional postcode index

Use a working directory outside git and the reviewed council snapshot. The boundary is the ONS May 2026 full resolution district in EPSG 27700. Both methods are published with the app. Rebuild and compare whenever the open sources change.

```sh
python3 public/numbered-buildings.py "$WORK/uprn.zip" "$WORK/boundary.json" "$WORK/points.json" "$WORK/scotland.osm.pbf" --code S12000021 --onsud "$WORK/ud.zip"
python3 public/north-postcodes.py "$WORK/points.json" "$WORK/ons.zip" src/lib/bins/north-ayrshire-data.json "$WORK/north-ayrshire-postcodes.json"
```

Check the [holiday announcement](https://www.north-ayrshire.gov.uk/news/festive-period-bin-collection-information-all-areas-2) before replacing the dates. Arran household shifts differ from commercial and mainland rounds. In the December snapshot the paired blue date supplies the normal weekday. Recheck that anchor if a newer snapshot drops the pre-Christmas date.
