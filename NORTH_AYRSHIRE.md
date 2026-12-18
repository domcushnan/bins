# North Ayrshire household calendar

Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). Contains OS data © Crown copyright and database right 2026.

* [North Ayrshire Council Domestic Waste Collections](https://www.arcgis.com/home/item.html?id=a31ab0fac25e44fe9288b0b9822e02f9) and [published fields](https://www.maps.north-ayrshire.gov.uk/arcgis/rest/services/AGOL/Open_Data_Portal2/FeatureServer/16)
* [OS Open UPRN](https://osdatahub.os.uk/downloads/open/OpenUPRN), December 2026 CSV, MD5 3289e7fdc073c99eaf8681d63e17e8c7
* [Festive service notice](https://www.north-ayrshire.gov.uk/news/festive-period-bin-collection-information-all-areas-2)
* [Map tiles and copyright](https://www.openstreetmap.org/copyright)

The council's 18 December 2026 release contained 71,839 rows and 71,501 unique UPRNs. 71,473 matched OS locations. After grouping shared coordinates and excluding five conflicting locations, 59,674 points referenced 92 distinct combinations of calendar and dates. A combination is not necessarily a vehicle round. The deployed index contains coordinates and schedule indexes, no UPRNs or address strings.

Postcodes.io supplies the centre. The map offers up to 250 nearby locations within 1.2 km, including adjacent postcodes. Check the building. Rural properties far from the postcode centre can be missing. No closest-point substitution. The map loads OpenStreetMap tiles from the browser. Use only for interactive viewing. Respect the [tile policy](https://operations.osmfoundation.org/policies/tiles/).

## Refresh

Use Python 3.9+ on a trusted machine with the repository as working directory. Download the current CSV zip using the [OS product manifest](https://api.os.uk/downloads/v1/products/OpenUPRN/downloads), verify its listed checksum and keep it outside git. Give each new run a clean private work directory with that zip as uprn.zip. A local daily job can run the following with WORK set to that directory.

```sh
python3 scripts/north-ayrshire.py "$WORK" --output "$WORK/candidate.json"
```

The script requests the OGL table in pages of 1,000, pauses between pages and stops on HTTP errors. Only reuse a directory to resume a same-day interruption. The oldest page determines freshness. Review the digest, counts, date ranges and holiday notices. Check the sample against the public checker. Replace src/lib/bins/north-ayrshire-data.json with the verified candidate and run typecheck, tests, lint and build before releasing. Avoid committing a newer timestamp for unchanged old data.

Only upcoming published dates are returned. The current snapshot expires seven London days after retrieval. No scheduler or unattended deployments are enabled. The council address service remains disabled. No external schedule requests, no account saves and no database writes for map selections.
