# Perth and Kinross property selection

Source: Office for National Statistics licensed under the Open Government Licence v.3.0

Contains OS data © Crown copyright and database right 2026.

The index uses [OS Open UPRN](https://osdatahub.os.uk/downloads/open/OpenUPRN) December 2026 CSV with the [ONS May 2026 full resolution clipped boundary](https://geoportal.statistics.gov.uk/datasets/3030fda24bc34e3080d326db2942feaf) and [ONS attribution terms](https://www.ons.gov.uk/methodology/geography/licences). OpenStreetMap provides the interactive basemap under its [tile policy](https://operations.osmfoundation.org/policies/tiles/).

Only a user selection initiates a schedule lookup. The council postcode integration remains off on the hosted app. No council data was bulk downloaded for the map. The points include non-residential properties and can include adjoining postcodes. At most 250 nearby locations within 1.2 km are offered. Omitted shared locations, rural properties farther away and flats without distinct locations can use the manual UPRN field. No results are inferred from neighbours.

To rebuild, use Python with Shapely 2 and a verified OS zip. Export the ONS layer 0 as GeoJSON with LAD26CD='S12000048', outFields=LAD26CD and outSR=27700. Run

```sh
python3 scripts/perth-points.py uprn.zip perth.geojson src/lib/bins/perth-open-data.json
```

The initial extract contained 118,838 references at 110,999 locations. 108,218 locations had a single reference. Recheck a council-offered sample against the live map after replacing the index.
