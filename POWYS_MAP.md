# Powys household lookup

The interactive picker uses [OS Open UPRN](https://osdatahub.os.uk/downloads/open/OpenUPRN), December 2026, clipped to the [May 2026 ONS local authority boundary](https://geoportal.statistics.gov.uk/datasets/3030fda24bc34e3080d326db2942feaf). It contains 97,116 unique locations. The build excludes 5,286 shared points. The point layer contains no names or calendars. A separate open building layer supplies a limited set of numbered address labels. Points include non-residential sites. The picker keeps the nearest 250 points within about 3 km of the postcode centre, plus numbered matches inside that radius only for a street already listed with the same postcode and at least two other matching street and postcode labels within 100 metres of the additional home. This conservative threshold excludes an isolated Welshpool tag absent from the official picker. Clusters can still contain incorrect labels. Nearby points can include neighbouring postcodes and miss remote properties or flats. No point is automatically selected.

Source: Office for National Statistics licensed under the Open Government Licence v.3.0

Contains OS data © Crown copyright and database right 2026.

Follow [ONS attribution](https://www.ons.gov.uk/methodology/geography/licences) and the [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/). Rebuild from the OS CSV archive and a single-feature layer 0 GeoJSON for W06000023 in EPSG:27700 using Python with Shapely 2.

```sh
python3 scripts/perth-points.py uprn.zip powys.geojson src/lib/bins/powys-points.json --code W06000023
```

The existing stored-only path takes precedence. The interactive lookup sends a user-selected reference and postcode to the [UK Bin Day public schedule API](https://ukbinday.co.uk/api-docs) only when the user selects a listed address or requests dates for a point. Do not use its restricted address search. A miss can initiate a provider lookup. In-process caching lasts up to one hour, with concurrent lookups sharing a request. The provider has a separate cache. A cache timestamp is not a guarantee of council freshness. Browser, consent, authentication or other blockers returned as links are never followed. There is no scheduled crawl. Free API access does not establish rights to republish a bulk dataset.

Verify a sample against the public council picker after changing data sources. The provider can return different horizons for each service. Never generate missing dates from frequency, infer garden subscriptions or transfer collections between points. Residents can choose separate weekday estimates when the map does not identify their home.

## Additional property layers

Use the same inputs, licence notices and build command for each area. Replace the boundary, output filename and code together. The app loads the requested area on demand. The council and property must both match the response. Unknown services reject the entire result.

| Area | Code and output basename | Distinct selectable locations |
|---|---|---:|
| South Tyneside | E08000023.json | 70,394 |
| South Gloucestershire | E06000025.json | 159,551 |
| Dumfries and Galloway | S12000006.json | 102,713 |
| East Lothian | S12000010.json | 54,558 |
| Warrington | E06000007.json | 100,268 |
| North Kesteven | E07000139.json | 65,449 |
| Rother | E07000064.json | 55,433 |
| Blackpool | E06000009.json | 59,343 |
| Dorset | E06000059.json | 253,336 |
| Exeter | E07000041.json | 52,611 |
| Wealden | E07000065.json | 88,574 |
| Kirklees | E08000034.json | 206,328 |
| Birmingham | E08000025.json | 375,196 |
| West Devon | E07000047.json | 37,499 |
| South Holland | E07000140.json | 54,627 |
| South Ayrshire | S12000028.json | 52,801 |
| East Renfrewshire | S12000011.json | 47,862 |
| Bridgend | W06000013.json | 72,639 |
| Fife | S12000047.json | 189,971 |
| East Devon | E07000040.json | 96,267 |
| North West Leicestershire | E07000134.json | 63,675 |
| Sandwell | E08000028.json | 153,585 |
| Hull | E06000010.json | 140,042 |
| North Somerset | E06000024.json | 106,922 |

These counts include non-household points and exclude shared coordinates. They are not counts of verified households. South Tyneside retains its day and bin questions if the home is unclear. No address-to-postcode relationship is inferred.

Bridgend and Fife showed provider dates for individual selected points on 18 December 2026. The status page keeps them unconfirmed pending an independent council calendar for the same property. Bridgend also retains its separate weekday estimates. For Friday services the [Bridgend timetable](https://www.bridgend.gov.uk/residents/recycling-and-waste/bank-holiday-collections/) and [Fife closures](https://www.fife.gov.uk/news/2026/christmas-and-new-year-closures-winter-202627) move 25 December and 1 January to the following Sundays. Only apply those moves to the original dates.

Each running instance shares concurrent requests and retains positive results for up to an hour. A 404, 422 or empty calendar is remembered for five minutes. Rejected requests are evicted and provider cooldowns still apply. A missed point says nothing about the rest of a postcode.

## Lancaster numbered homes

The hosted picker joins OpenStreetMap building outlines to OS Open UPRN points within the ONS district boundary. See [the reproducible method](public/numbered-buildings.py) for data sources, attribution, licences and arguments. The resulting database in lancaster-buildings.json is available under ODbL 1.0. © OpenStreetMap contributors. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0.

The December build has 17,563 unique numbered matches in 1,130 postcodes. These are candidate homes. Incomplete open mapping, shared points, postal changes and flats can cause omissions or mistakes. No nearest-address fallback. Only after a selection does the server recheck membership and send the matching number, postcode and UPRN to UK Bin Day. No scheduled refresh or bulk provider requests. An unknown service blocks the calendar. The local council connector remains disabled on Vercel.

The same licence, sources and checks apply to Waverley. Use the Surrey extract and E07000216 boundary with --code E07000216 to build waverley-buildings.json. The December build contains 5,455 candidates across 633 postcodes.

Surrey Heath (E07000214) and Woking (E07000217) use the same open data licence and Surrey extract with separate boundaries. The December builds include 683 candidates across 49 postcodes and 2,244 across 189 postcodes respectively. Pass the applicable district to --code. Both checks used the Joint Waste Solutions household portal. The additional items service covers batteries, small electricals and textiles. Only the sampled Woking calendar showed Garden.

Mid Sussex (E07000228) uses the West Sussex extract under the same terms. Use --code E07000228 and its own ONS district boundary. The December index contains 26,420 candidate homes across 1,764 postcodes. The observed calendar had both recycling and refuse on the same date. Preserve the individual visits even when the usual alternation changes.

Newcastle upon Tyne and Nottingham use the same open data terms and building filter, with --code E08000021 (Tyne and Wear) or E06000018 (Nottinghamshire). The script discards property references before writing these suggestion lists. The December datasets include 7,517 labels in 486 postcodes and 47,271 labels in 2,784 postcodes respectively. These optional choices prefill the existing Binable request. A resident can enter a missing address manually. A calendar lookup still requires explicit consent. The address match alone cannot independently confirm the provider’s schedule.

Rossendale (E07000125) uses the same licence and Lancashire extract. 282 numbered matches in 34 postcodes. The selected street and number are derived on the server from a verified offer. Food dates are added only from matching published council calendars. Where a split paper/container calendar and a zone have the same general/recycling dates the result keeps the generic recycling label. Calendar choice remains available independently.

Wigan E08000010 uses the Greater Manchester extract under the same terms (32,071 open candidates in 2,044 postcodes). The selected street and number are sent with postcode and property reference. The provider reports next dates and can omit collections marked TODAY on the council site. Require all four streams, disclose the omission and never derive a visit from the interval.

Tonbridge and Malling E07000115 uses the Kent extract under the same terms (326 unique numbered candidates in 41 postcodes). The selected address is reconstructed server-side and the house number, street, formatted address, postcode and UPRN go to UK Bin Day. No projection beyond the returned events. The [council guide](https://www.tmbc.gov.uk/recycleforall) specifies 7am.

Canterbury E07000106 uses the same Kent extract and terms. The open index contains 22,819 candidates in 1,566 postcodes. The council picker offered the selected address, then displayed an application error. Dates from UK Bin Day are explicitly unconfirmed. The app sends the same address fields as for Tonbridge and Malling.

### Sunderland and Swale, 18 December 2026

Numbered building matches from the same open-data method cover 13,258 candidates in 921 postcodes in Sunderland and 6,313 in 664 postcodes in Swale. Coverage is partial. UK Bin Day supplied the next two visits for each sample. Neither authority has independent address-level date confirmation.

* Sunderland SR3 2DD returned blue recycling on 28 December and green household waste on 4 January. Both Mondays appear in the [holiday notice](https://www.sunderland.gov.uk/article/14902/Christmas-bin-days). Follow the [7.30am guidance](https://www.sunderland.gov.uk/householdwaste).
* Swale ME13 7EG returned recycling on 23 December and refuse on 2 January. Preserve the [Saturday exception](https://news.swale.gov.uk/news/changes-for-christmas-and-new-year-20262027). [Food guidance](https://swale.gov.uk/bins-littering-and-the-environment/bins/guidance-on-putting-your-bins-out) adds a labelled food reminder on those dates only. Use the earlier 5.30am time from the [route notice](https://news.swale.gov.uk/news/bin-day-changes).

### Dartford, 18 December 2026

1,732 numbered building candidates in 166 postcodes from Kent open data. Partial coverage. A DA1 5SZ choice uniquely matched a number, street and postcode in the [public collection form](https://windmz.dartford.gov.uk/ufs/WS_CHECK_COLLECTIONS.eb). Its ten dated entries matched UK Bin Day exactly from 22 December through 13 January including two Thursdays and a Wednesday after Christmas. Keep the explicit dates and [6am set-out time](https://www.dartford.gov.uk/waste-recycling/refuse-collection). The hosted council adapter stays inactive.

### Caerphilly, 18 December 2026

An independent UK Bin Day lookup of CF83 8DH returned 20 rows including a combined Food & Garden label. Show food with a winter garden warning. No separate garden date can be confirmed. Open numbered building choices cover 12,467 candidates across 762 postcodes and apply only while the active custom adapter reports an error. The earlier ReCollect 401 remains unresolved. The suggested 5.30am time comes from [secondary guidance](https://councilbincollection.org/caerphilly-refuse-collection/).

### Gateshead, 18 December 2026

The open building method found 3,898 numbered candidates in 290 postcodes. DH3 1FE returned seven UK Bin Day entries including same-day recycling, household waste on Sunday 27 December and recycling on Saturday 2 January. Dates and property coverage are unconfirmed. Use the supplied dates without projecting or shifting them again. The suggested 7.30am time comes from a [secondary guide](https://bincollections.co.uk/councils/). The council checker remains inactive.

### Castle Point, 18 December 2026

579 candidates in 56 postcodes from the Essex extract. SS7 4JQ matched one [council street calendar](https://apps.castlepoint.gov.uk/cpapps/index.cfm?fa=mystreet). Six dates matched UK Bin Day. Separate food and glass from the grouped labels, use the council recycling key for blue and pink sacks and apply the [three-week garden closure](https://www.castlepoint.gov.uk/garden-waste-wheeled-bin-collection-terms-conditions) before displaying the 18 entries. [Present by 7am](https://www.castlepoint.gov.uk/missed-collections). Council schedules are street-level and do not establish individual garden subscriptions.

### East Ayrshire and Stirling, 18 December 2026

[Scotland extract](https://download.geofabrik.de/europe/united-kingdom/scotland.html) with the same open join. Both samples are UK Bin Day only. Offer these numbered choices when the existing adapter reports an error.

* East Ayrshire KA3 2TZ. Only 163 candidates in 19 postcodes. Apply the [Christmas and New Year amendments](https://www.east-ayrshire.gov.uk/Housing/RubbishAndRecycling/Collection-days/bin-collections-christmas-new-year.aspx) once. The transition week is a marker. Show food on explicitly combined recycling days and with general waste only after a full transition week. If the marker is absent, general-day food remains unconfirmed. See the [collection rule](https://www.east-ayrshire.gov.uk/Housing/RubbishAndRecycling/Collection-days/bin-collection-days.aspx) and [new service colours](https://www.east-ayrshire.gov.uk/Housing/RubbishAndRecycling/your-bins-and-containers/bins.aspx).
* Stirling G63 9DU. Only 185 candidates in 41 postcodes. Fifteen entries. Respect the [brown bin pause](https://www.stirling.gov.uk/service-updates/festive-break-20262027-service-updates/waste-and-recycling-collections/) from 21 December through 3 January. No household glass dates supplied.

### Westminster, 18 December 2026

2,419 open candidates across 379 postcodes. The [provider](https://ukbinday.co.uk/api-docs) requires a street reference (USRN) as well as a property reference. Resolve a single exact [council directory](https://transact.westminster.gov.uk/env/streetsearch.aspx) match, share its timetable in memory for an hour and check all provider events for the next 14 London calendar days against the residential street timetable. Retain time windows and reject partial or conflicting matches. No business-only services. A separate street search still provides estimates. The council publishes weekly patterns so even an exact provider comparison does not independently establish household dates.

### Boston, 18 December 2026

335 open building candidates in 37 postcodes. PE21 7LU returned one UK Bin Day visit per container, including two distinct recycling streams. No projections between visits. Brown bins require a [subscription](https://www.boston.gov.uk/article/21021/Garden-Waste-Service-2026-27-Terms-and-Conditions). Use the [published 5.30am time](https://www.boston.gov.uk/media/28693/Bin-collection-calendar-2026-27/pdf/Bin_collection_calendar_2026-27.pdf?m=1770819901043). Household dates are unconfirmed.

### Warrington, 18 December 2026

35,105 numbered candidates over 1,832 postcodes in the Cheshire extract. Label only the intersection of exact postcode matches and the existing 250 nearby property points. The map remains available. Only the postcode and property reference go to UK Bin Day. Show food reminders on supplied household dates when multiple black and blue visits establish a common collection day under the [weekly food rule](https://www.warrington.gov.uk/news/new-food-waste-service-launch) and [Christmas timetable](https://www.warrington.gov.uk/christmas). No reminders from garden dates, inconsistent weekdays or single visits. A direct food feed supersedes the reminders.

### Harborough, Hart and Gosport, 18 December 2026

Open building coverage remains partial. Harborough LE16 9FA matched a choice on the [FCC postcode form](https://harborough.fccenvironment.co.uk/) and both dates agreed. 289 candidates across 33 postcodes. FCC returned HTTP 401 from the hosted browser. The adapter is local only. Production uses UK Bin Day independently.

[Hart](https://www.hart.gov.uk/waste-and-recycling/when-my-bin-day) RG27 9QH matched ten upcoming entries. Ignore the generic Christmas notices. Later provider dates are unconfirmed. 1,150 candidates across 157 postcodes. [Gosport](https://www.gosport.gov.uk/refuserecyclingdays) PO13 9NU matched all five visits including Saturday 9 January. 158 candidates across 21 postcodes.

Oadby and Wigston has 227 open building candidates across 33 postcodes before filtering. For LE18 4SY the [council picker](https://my.oadby-wigston.gov.uk/) offered one exact match by reference and address. UK Bin Day returned the first four of twelve council entries on 18 December 2026. The hosted council adapter stays disabled. LE18 4ST did not produce dates in the provider test. The [food](https://www.oadby-wigston.gov.uk/pages/food_waste) and [recycling](https://www.oadby-wigston.gov.uk/pages/recycling_collection) instructions specify 6:30am.

Breckland has 9,178 candidates in 612 postcodes before filtering. On 18 December 2026 the IP24 2YD sample matched one of 92 [council choices](https://www.breckland.gov.uk/article/3025/Find-your-bin-collection-date-and-calendar). All ten UK Bin Day entries matched, including separate subscription garden visits and [holiday changes](https://www.breckland.gov.uk/rubbish/christmas-bin-collection). The direct hosted adapter stays disabled.

Northumberland has 1,350 open candidates across 246 postcodes. On 18 December 2026 the [council picker](https://bincollection.northumberland.gov.uk/start) and UK Bin Day agreed on all four refuse and recycling entries for the selected NE63 9DW home. The council confirms [unchanged Christmas arrangements](https://www.northumberland.gov.uk/bins-recycling-waste/recycling-christmas) and [7am presentation](https://www.northumberland.gov.uk/bins-recycling-waste/why-your-bin-was-not-emptied). NE62 5UH previously gave no dates for one point.

### Numbered home choices alongside the map, 18 December 2026

Powys has 606 open candidates across 50 postcodes, Bridgend 572 across 40 and Fife 18,503 across 1,292. These totals precede intersection with the nearest 250 selectable points. Numbered matches require a unique point inside the building and the exact postcode tag. The map and reference picker remain available. Address text stays out of provider requests.

In SY21 7TW the selected reference and normalised address matched a [Powys form](https://en.powys.gov.uk/binday) option. All 15 service entries matched. SY22 6FG still requires the map or a reference. Bridgend and Fife remain independently unconfirmed. Bridgend omits specialist absorbent collections from the general household display.

### Further map labels, 18 December 2026

These layers use the same build method on the district's existing OS point triples. In the build script, the rows immediately before the spatial join are equivalent to splitting the points string on semicolons and then each triple on commas. Only the intersection with the selectable points is shown. The counts below describe candidate labels before that intersection. No schedule was used to assign an address.

| Area | Code | Postcodes | Numbered candidates |
|---|---|---:|---:|
| South Tyneside | E08000023 | 15 | 82 |
| North West Leicestershire | E07000134 | 292 | 3,437 |
| Birmingham | E08000025 | 490 | 4,190 |
| Sandwell | E08000028 | 72 | 839 |
| East Devon | E07000040 | 294 | 5,071 |
| Exeter | E07000041 | 491 | 6,992 |
| West Devon | E07000047 | 28 | 255 |
| North Kesteven | E07000139 | 228 | 1,668 |
| South Holland | E07000140 | 43 | 384 |
| Blackpool | E06000009 | 229 | 2,308 |
| East Renfrewshire | S12000011 | 241 | 2,759 |
| South Ayrshire | S12000028 | 646 | 7,825 |
| Dumfries and Galloway | S12000006 | 82 | 702 |
| East Lothian | S12000010 | 58 | 585 |
| Kingston upon Hull, City of | E06000010 | 646 | 9,111 |
| Kirklees | E08000034 | 3,019 | 49,334 |
| North Somerset | E06000024 | 2,266 | 30,555 |
| Rother | E07000064 | 879 | 12,745 |
| Wealden | E07000065 | 596 | 8,438 |
| Dorset | E06000059 | 894 | 9,773 |
| South Gloucestershire | E06000025 | 3,732 | 61,546 |

### East Renfrewshire festive exceptions

The G76 7JD provider sample included Christmas Day and New Year's Day visits. [Bin Day](https://binday.org.uk/council/east-renfrewshire) and [Bin Collection Days](https://bincollectiondays.co.uk/east-renfrewshire) report an interruption to brown collections from 25 December 2026 through 7 January 2027. Friday households should present other bins from 7am on 26 December and 2 January. These are reminders with uncertain pickup dates. The [council notice](https://www.eastrenfrewshire.gov.uk/article/8230/Festive-arrangements-2026-27) could not be independently read. Household confirmation remains outstanding.

### Bassetlaw, Denbighshire and Hammersmith and Fulham

On 18 December 2026 the open building join yielded 32,260 Bassetlaw candidates across 1,699 postcodes, 441 Denbighshire candidates across 69 postcodes and 1,333 Hammersmith and Fulham candidates across 238 postcodes. The selected numbered home is checked with UK Bin Day. Postcodes without such matches keep the existing timetable lookup. The dated results do not inherit any calculated weekly dates. A user may explicitly choose the earlier estimates.

Newcastle NE4 5PE had 71 open choices. The first selected address returned 20 live entries via Binable. All matched a second dated feed from UK Bin Day for that home through 12 March. Both sources may use the same upstream calendar. Neither a direct ReCollect call nor a countywide verification is implied.

Denbighshire LL18 6LN matched one of 52 council choices by property reference and address. Three directly dated services matched, and the food date agreed with [paired caddy guidance](https://www.denbighshire.gov.uk/en/bins-and-recycling/service-changes/guides-and-information/frequently-asked-questions.aspx). Earlier samples LL18 5RD and LL15 1AA had no usable household result. This does not establish full postcode coverage.

### Additional numbered homes checked on 18 December 2026

Open building candidates only, using the inputs listed in numbered-buildings.py.
Choosing a home sends the listed number, street, postcode and reference to
[UK Bin Day](https://ukbinday.co.uk/api-docs). Its dated responses matched the selected
reference and authority. There is no independent council confirmation of each home.

* Merthyr Tydfil has 4,688 candidates across 266 postcodes. CF48 2LF returned
  eight visits. Six agree with the postcode timetable, which remains available
  as an estimate. Suppress two garden visits during the [winter pause](https://www.merthyr.gov.uk/resident/bins-and-recycling/)
  and apply [Friday holiday changes](https://www.merthyr.gov.uk/resident/public-holidays/christmas-and-new-year-holiday-arrangements/)
  only to unadjusted 25 December 2026 and 1 January 2027 dates.
* Stratford-on-Avon has 537 candidates across 51 postcodes. WR11 8AF returned
  44 entries through 31 May 2027. The two Tuesday substitutions agree with
  [Christmas changes](https://www.stratford.gov.uk/waste-recycling/christmas-recycling-and-rubbish-collections.cfm).
* West Berkshire has 1,789 candidates across 203 postcodes. RG14 2BB returned
  one visit each for food, recycling and rubbish. The [rubbish timetable](https://www.westberks.gov.uk/rubbishcollection)
  describes a three-week cycle. Do not infer further dates from it.

Brighton BN1 and BN2 use the consent-based Binable form. The East Sussex
extract yielded 36 numbered suggestions in eight BN2 postcodes. Only number
and street labels are stored against the postcode. There are no references
in that file. BN2 8RB returned general, recycling, paper and organic entries.
Binable's bio label leaves food versus garden service unclear. Show this
uncertainty and keep the dates separate. Provider address echoes do not
independently confirm a property match.

East Staffordshire has 170 candidates in 28 postcodes. UK Bin Day returned
six entries for DE13 9FP, matching the same number and street on the
[council checker](https://www.eaststaffsbc.gov.uk/bins-rubbish-recycling/collection-dates).
The blue bag and blue bin are separate. Stockton-on-Tees has 1,091 candidates
in 118 postcodes. TS18 4QH returned only waste and recycling on 24 December.
Food waste is missing. The [council guidance](https://www.stockton.gov.uk/bin-collection-days)
gives separate deadlines for farms and hard-to-reach addresses.

### Additional voluntary calendar lookups, 18 December 2026

The open building method yielded 35,824 Sheffield labels across 1,973
postcodes, 709 Nuneaton labels across 92 CV10 and CV11 postcodes and
1,189 Edinburgh labels across 129 postcodes. These suggestion files contain
number and street labels grouped by postcode. They do not contain property
references or resident names. Residents can enter a missing numbered address
manually. [Binable](https://binable.app/en/integration/api) receives the
selected address only with consent. An echoed address does not independently
validate the provider's household match.

For Edinburgh, use the dated result separately from the council street
timetable. The provider's organic service is ambiguous. A missing glass date
is not a cancellation. Do not accept unadjusted Christmas Day or New Year's
Day visits. The sample at EH13 0RQ had two identically named street options
and no independently verified assignment. Sheffield S10 1SN returned only
one visit per service. The CV10 9EA sample matched all 61 Monday A events
in the published Nuneaton calendar, including the January garden break.

### Pendle and weekday checks, 18 December 2026

The Pendle open map covers 2,488 numbered matches across 122 postcodes.
For a selected home, require grey, blue and brown visits and a single
[printed calendar](https://www.pendle.gov.uk/downloads/download/3061/recycling_calendars)
consistent with every supplied visit, allowing the published festive moves.
BB9 8AZ returned 56 choices. The tested match gives Friday Zone 10 and 120
entries through November 2027. This infers a zone from the pattern. The council
address mapping remains unverified. Keep manual zone selection available.

For the Vale of Glamorgan, Islington and Lewisham, residents can decline the
additional UK Bin Day check. It uses the selected council reference and postcode.
Keep dated council entries and holiday overrides. Only upgrade estimates for
matching services and dates within the council timetable. At CF62 9EW both
black bag dates matched the council and 16 weekly entries matched the provider.
At N7 0EY only general waste was supplied, with two regular dates and three
holiday dates. SE12 9TA returned eight food and recycling entries. A fresh
Lewisham holiday comparison was blocked, so leave that sample unconfirmed.

### Tower Hamlets, 18 December 2026

4,943 open numbered matches across 502 postcodes. The E14 3AB sample
returned 68 choices. For the tested home the [council checker](https://towerhamlets-self.achieveservice.com/service/Check_your_waste_and_recycling_collection_days)
and UK Bin Day agree on all three services for 30 December, 7 and 14 January.
The checker pairs Wednesday with 24 December, a Thursday. The [holiday notice](https://www.towerhamlets.gov.uk/News_events/2026/December/Service-updates-between-Christmas-and-the-new-year.aspx)
moves Thursday to 23 December. Omit 20–27 December 2026 and flag the gap.
Signed street time bands remain a separate estimated timetable.

### Service end dates and household comparisons, 18 December 2026

Chrome on production checked a numbered home among 52 listed matches for Birmingham
B42 2PF and the one numbered match for Sandwell B71 4AB. Each picker also offered
nearby unlabelled points. For each selected home every service and date in the
UK Bin Day result matched a separate address lookup through Binable. The two
services may share data. UK Bin Day identified the organic entries as food.
This comparison covers only those homes and adds no new runtime requests.

Birmingham showed 13 entries through 29 January, with food ending on 22 January.
Sandwell showed six through 13 January, with food ending on 29 December.
Powys SY22 6FG showed 15 through 15 March, with food and recycling ending on
18 January. The page flags earlier ends to these weekly lists without assuming
a later visit or a cancellation.

## Nuneaton and Bedworth street checks, 18 December 2026

The council [directory](https://www.nuneatonandbedworth.gov.uk/bin-day) uses street names for collection days. Each indexed record below gives one weekday and cycle letter without a property range. The app checks every suggested street name in the postcode and requires one exact calendar match. It never applies a result to another postcode by proximity.

| Directory record | Calendar | Postcodes | Open numbered homes |
|---|---|---|---:|
| [Somerset Drive](https://www.nuneatonandbedworth.gov.uk/directory-record/268795/somerset-drive) | Monday B | CV10 8DD | 40 |
| [Watitune Avenue](https://www.nuneatonandbedworth.gov.uk/directory-record/269477/watitune-avenue) | Tuesday B | CV10 0BF and 0DG | 41 |
| [Smorrall Lane](https://www.nuneatonandbedworth.gov.uk/directory-record/269832/smorrall-lane) | Friday A | CV12 0JP, 0JR and 0JW | 68 |
| [Camp Hill Road](https://www.nuneatonandbedworth.gov.uk/directory-record/269982/camp-hill-road) | Monday A | CV10 0JT and 0JU | 22 |
| [Roman Avenue](https://www.nuneatonandbedworth.gov.uk/directory-record/268675/roman-avenue) | Wednesday A | CV11 6AF and 6ZS | 15 |
| [The Lawns](https://www.nuneatonandbedworth.gov.uk/directory-record/269843/the-lawns) | Friday A | CV12 0NG | 15 |

Recheck each council record when replacing the [printed calendars](https://www.nuneatonandbedworth.gov.uk/bin-calendars). Current coverage ends in September 2027. Shared bins may have different arrangements. Garden dates are subscriber only. The street choice does not establish a private subscription.

### Welsh address expansion, 18 December 2026

The following totals supersede earlier building counts. These are open address candidates before any map limits or council fallback rules. They do not establish service eligibility.

| Area | Candidates | Postcodes | Added candidates | Newly covered postcodes |
|---|---:|---:|---:|---:|
| Powys | 729 | 60 | 123 | 10 |
| Bridgend | 596 | 44 | 24 | 4 |
| Denbighshire | 475 | 70 | 34 | 1 |
| Merthyr Tydfil | 4,779 | 269 | 91 | 3 |
| Caerphilly | 12,935 | 783 | 468 | 21 |

Run [the builder](public/numbered-buildings.py) with the Wales extract and the matching district boundary and --code. The supplementary pass checks raw OS Open UPRN points including coincident locations and a 100 m boundary margin. A footprint must intersect exactly one point, strictly inside the footprint and in the district. The address can come from the building or a single tagged node. Conflicting labels, unit and business tags, duplicate references and duplicate postcode/number pairs are filtered. Two further labels on the same street and postcode must lie within approximately 130 m. Generic building tags can still include non-household premises. The service lookup uses the chosen property only.

For SY21 7RL the Powys form offered 25 choices. One newly labelled home matched both its reference and normalised address and returned 15 service entries. SY22 6FG still needs the map or reference. No council address list is bundled.

### English address expansion, 18 December 2026

The supplementary footprint checks above now apply to Blackpool (2,343 candidates across 234 postcodes), Rother (12,905 across 897) and South Holland (11,144 across 603). These counts supersede the original building totals. Rebuild with the corresponding Lancashire, East Sussex or Lincolnshire extract. No schedule is inferred from a street, building or neighbour.

At TN35 4NP the council listed all 35 proposed property references but their address labels disagreed. These labels are excluded pending a new check. At TN33 0BD all 13 matched. The Rother provider omitted food compared with the council for the selected home. At FY4 5DY the Blackpool provider returned four of 26 upcoming council entries. The combined grey bin or red sack label leaves the container uncertain. South Holland food reminders remain separate from dated entries.

The Blackpool calendar for FY4 5DY included a previously unsupported general waste label. Without that mapping the parser rejected the whole response, including the food and paper dates. Other unknown labels still fail closed.

### East Midlands address expansion, 18 December 2026

The supplementary footprint checks also cover these four areas. Rebuild using the matching ONS boundary, December OS Open UPRN and the indicated Geofabrik extract. These counts replace earlier totals. The samples do not imply that every suggestion receives a household collection.

| Area | Extract | Open candidates | Postcodes | New labels |
|---|---|---:|---:|---:|
| Nottingham | Nottinghamshire | 49,018 | 2,857 | 1,747 |
| Bassetlaw | Nottinghamshire | 36,579 | 1,920 | 4,319 |
| Boston | Lincolnshire | 379 | 39 | 44 |
| North Kesteven | Lincolnshire | 1,755 | 232 | 87 |

Nottingham stores number and street only. Sending a selection to Binable still requires explicit consent. Boston and Bassetlaw require numbered addresses. North Kesteven retains the map and reference options. For one new NG34 7PA choice the council reference and normalised street address agreed. The council and the provider both listed black bin and food caddy on 21 December. No council directory or personal calendar forms part of this build.

### Kensington and Chelsea garden waste, 18 December 2026

Run the numbered building builder for E09000020 with the Greater London Geofabrik extract. It discards references and writes 1,947 candidate labels across 472 postcodes. Only 384 on 12 streets across 31 postcodes have a checked garden area. The other postcodes offer the printed area choice only. An address match is no proof of subscription.

[Council guide for 2026–27](https://www.rbkc.gov.uk/sites/default/files/media/documents/Waste%20Garden%20Calendar%202026%20to%202027.pdf), SHA-256 aba07f33f6979f2b5979a44d1aedcb1b9e4d89404d8df62abbce8efaa8b884ce. On page 2 the blue Wednesdays are North and orange Wednesdays South. The 12 exact street entries are on pages 6, 7, 9, 10, 12, 13, 17, 18 and 22. Only the remaining dates in the guide are included. Recheck street, service and colour assignments when replacing the guide. The two older domestic refuse documents returned 404 and were excluded.

### Pendle supplementary building matches, 18 December 2026

The extended footprint check added 12 numbered homes, bringing the open
directory to 2,500 candidates across 123 postcodes. The BB12 9DA sample
returned brown and food collections on the ordinary Thursday 24 December,
grey on 31 December and blue on 7 January. Only the council’s printed
[Zone 9 calendar](https://www.pendle.gov.uk/downloads/download/3061/recycling_calendars)
matches all three colours after moving the first visit to Wednesday
23 December. The calendar determines the dates. The service sequence
identifies a likely zone and does not prove an independent council address
assignment or garden subscription.

### Rother · 18 December 2026

[Find My Nearest](https://www.rother.gov.uk/whenismybinday) © Rother District Council.
[Reuse conditions](https://www.rother.gov.uk/privacy-copyright-and-legal/).
The open map labels remain separate. Three labels at TN40 2RA disagreed
with the council choices and have been removed. The building script retains
the original map points.

One household in each of TN33 0BD, TN40 1SX and TN40 2RA has a stored
council result. The local public form matched both the open reference and
the number and street. Only service dates, verification time, postcode
and a hash of the postcode and reference are bundled. The hash is a
lookup key, not anonymisation. No garden date was shown. A previous
third-party garden entry could not be confirmed. Never infer eligibility.

The server validates the offered choice first and uses remaining council
dates before calling UK Bin Day. Expired events disappear. After the last
one, the usual partial feed resumes. There is no automatic republication.
For a refresh, use the existing private single-home worker, check the
selected option against the open map again, and review service dates and
attribution before updating the bundle and the coverage window. Never
commit the worker profile or raw picker. The hosted council form stays off.

### City of London blocks, 19 December 2026

The [building script](public/city-blocks.py) reads the Greater London
Geofabrik extract. The original list combines 21 explicit postcode tags with 29 further
suggestions from November 2026 ONSPD small-user postcode centres within
reviewed Barbican apartment outlines. Only EC2Y 8 points with grid quality
1 inside a single reviewed footprint qualify for this second step.
A postcode can span buildings. Confirm the standard service before use,
as the [estate guidance](https://www.cityoflondon.gov.uk/services/barbican-estate/barbican-estate-resident-information-pack/barbican-estate-cleaning-and-refuse-collection)
warns of local variations. Contains OS data and National Statistics data
© Crown copyright and database right 2026 (OGL v3.0).
See the [54 postcode associations](public/city-blocks.json).
© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
The original 50 were checked against E09000001 via Postcodes.io.

Four additional small-user postcode centres in the same district passed
the November ONSPD grid quality 1 check. E1 8AB, E1 8AE and E1 8AQ are
tagged on the same Mansell Street apartment outline. The
[City guidance](https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services/mansell-street-estate-recycling)
identifies Guinness Court on this estate. [Petticoat Square](https://uc.checkmypostcode.uk/e17ad)
at E1 7AD falls within the mapped Middlesex Street Estate. This is an
estate suggestion. No flat or building within the square is inferred.
Both services collect doorstep recycling and food on Tuesdays and Fridays.
The set-out times differ, 12.30pm for Mansell Street and 9am for
[Middlesex Street](https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services/middlesex-street-estate-recycling).
The user must confirm the address and service.

The 16 reviewed Barbican blocks use the Barbican timetable, Petticoat Tower follows
Middlesex Street, and nine named Golden Lane blocks use that estate’s
doorstep collections. The resident confirms the block. No flat number
or address lookup is required. The six existing choices remain available
for homes with different arrangements. Dates use the
[City timetables](https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services)
and remain estimates. Chutes and communal containers have no dated pickup
in this view.

### South Hams, 18 December 2026

Two individual homes matched by number, street and offered property reference in the [district checker](https://waste.southhams.gov.uk/). Both showed recycling on 22 December. The PL21 0PN sample showed refuse on 22 December and the PL8 1HY sample on 31 December. A third sample in Dartmouth lacked a refuse date and was excluded. Never apply a sample to neighbours. Only the first two service observations per home are direct. Later recycling follows the [holiday timetable](https://www.southhams-today.co.uk/news/south-hams-bin-collections-announced-for-christmas-and-new-year-period-981228). Fortnightly refuse projections and weekly food reminders are estimates. Retire these household options after 13 January 2027.

Independent building labels in public/south-hams-open.json from © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright) under ODbL, method in public/numbered-buildings.py. Contains OS data and National Statistics data © Crown copyright and database right 2026. No council address list or reference is distributed. Wider reuse permission remains unknown.

### Havant calendar suggestions, 18 December 2026

Use only after an E07000090 postcode result. The [2026](https://www.havant.gov.uk/sites/default/files/2025-11/Waste%20calendar%20South%202026%20V1.pdf) and [2027](https://www.havant.gov.uk/media/12146/download?inline) collection maps place Hayling Island in South. The mainland suggestions cover six North and three South sectors away from the dividing line. Compared November 2026 ONSPD active small-user postcode centres with the map and the A3(M). PO9 3 spans both areas. Excluded that sector and others near or beyond the mapped boundary. All residents can override the suggestion. No household weekday is established by postcode, and [food](https://www.havant.gov.uk/food-waste) remains opt-in. Recheck when maps change.

Source: Office for National Statistics licensed under the Open Government Licence v3.0. Contains OS data and National Statistics data © Crown copyright and database right 2026. Road comparison © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL via Geofabrik Hampshire. No point or road geometry included.

### Kerbside estimates, 18 December 2026

Preston, Halton, East Lindsey and Burnley have no verified property feed here. No property identifier is offered. A postcode confirms the authority only. The resident chooses a matching regular round. See preston.ts and standard-weeks.ts for sources, excluded dates and cadence. Holiday gaps mean earlier collections may be missing. These estimates expire before Good Friday 2027. Replace them only with permitted, checked household data. No requests to account or verification services are required for this fallback.

Preston uses black bins alternating with both recycling containers. Skip 25 and 28 December and 1 January. Halton and Burnley require a known recycling day. In East Lindsey the grey bin date identifies the phase of the four-week cycle. The last three areas omit 19 December through 10 January as a precaution. This gap does not imply cancelled collections. All four assume a weekly food service on the same day. Garden services, nonstandard rounds and shared bins are excluded.

### Postcode filtering on 31 property maps · 18 December 2026

The [September 2026 ONS UPRN Directory, Epoch 128](https://www.arcgis.com/home/item.html?id=4198f5e0d6654d8a9661d0c15d4f912b) supplies a postcode for 3,083,565 of 3,112,609 map points across these 31 GB authorities. Rebuild after changing the point files with `python3 scripts/map-postcodes.py path/to/ONSUD.zip`. Use the GB directory with the named September CSV files. The map verifies the point sequence digest and index length before using it. Unmatched and conflicting references are left unassigned. Do not assume all UPRNs are houses or that a postal association confirms a collection round.

Initial map view favours matching postcodes when available. The previous nearby points, manual reference entry and numbered directory remain available. The 3 km limit applies to proximity suggestions. Exact directory matches in the same authority also appear outside that radius as unlabelled pins. For distant matches the map opens at a wider zoom. Directory membership cannot confirm a household collection. The map filter sends no schedule request. Select a point to check a schedule. Users can expand the view when postal and council records disagree. The older Perth and North Ayrshire maps use separate data and are unaffected.

Source: Office for National Statistics licensed under the Open Government Licence v.3.0

Contains OS data © Crown copyright and database right 2026.

Contains Royal Mail data © Royal Mail copyright and Database right 2026.

Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.

### Supplemental numbered buildings, 18 December 2026

The [additional database](public/postcode-buildings.json) adds 54,594 labels in 4,646 postcodes across 30 councils. It supplies no schedules. The JSON buildings string decodes to council code → postcode → triples of number, street and open UPRN. © OpenStreetMap contributors, available under the [ODbL](https://opendatacommons.org/licenses/odbl/1-0/). The OS, ONS, Royal Mail and GeoPlace credits above also apply.

Run `python public/postcode-buildings.py uprn.zip regional-pbf-directory` from the project root with osmium and shapely 2. Use December 2026 OS Open UPRN, the existing September ONSUD map index and Geofabrik extracts named for the regions in the script’s groups table with the .osm.pbf suffix. Recheck exclusions when refreshing. The script needs local temporary disk space for clipped points and geometry.

An unpostcoded building or interior node must give one usable numeric label. The footprint must contain just one OS point, with a known postcode and two nearby supporting addresses on that street and postcode. Reject ambiguous numbers, previously listed references and known conflicts. Only display the addition for an exact postcode match in the validated point index. This can still be wrong for conversions and stale mapping. Keep the map available. Never transfer dates between neighbours.

Six council postcode checks matched 276 of 281 candidate labels by reference and address. A further nine checks across East Devon, Exeter, West Devon, North Somerset, Dorset, South Gloucestershire, Warrington and North West Leicestershire matched 397 of 414 candidates by reference and normalised number and street prefix. Exclusions include all 22 mismatches from the two runs. The 17 newly included councils have 34,936 additional labels across 3,181 postcodes. These checks are small samples, and the results do not measure the accuracy of the entire dataset. The other labels are inferred from open data. One selected TN40 2GR property has three next visits from [Find My Nearest](https://www.rother.gov.uk/whenismybinday) © Rother District Council, checked 18 December. Never extrapolate from this snapshot.

## Numbered postcode checks, December 2026

Run `python3 public/numbered-postcodes.py path/to/ONSUD.zip` from this repository with the [September 2026 ONS UPRN directory, Epoch 128](https://www.arcgis.com/home/item.html?id=4198f5e0d6654d8a9661d0c15d4f912b). This applies to the 30 numbered address sources, including Sunderland's fallback when the council list is unavailable. Earlier counts describe the base layers.

The directory postcode differs on 1,888 of 207,359 references. The [correction file](public/numbered-postcodes.json) moves 629 existing choices in 16 authorities. Each requires a unique destination number, matching authority and at least two other directory matches with the same street label in the destination postcode. At least one of those house numbers must be within six of the candidate. These are inferred labels. A postcode match does not prove service eligibility. The [review file](public/numbered-review.json) flags the other 1,259 conflicts in the picker. The app keeps them in their original locations because the directory may predate local changes. Changes do not copy any calendar. The next request still uses the chosen property and validates the address against the current list.

The derived files follow the numbered building layer's ODbL terms. © OpenStreetMap contributors. Source: Office for National Statistics licensed under the Open Government Licence v.3.0. Contains OS data © Crown copyright and database right 2026. Contains Royal Mail data © Royal Mail copyright and Database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.

### Gaps between mapped homes, 19 December 2026

The [supplemental database](public/postcode-buildings.json) now has 54,705 labels in 4,742 postcodes. This adds 111 candidate labels across 100 existing postcode areas in 20 authorities. The [builder](public/postcode-buildings.py) also accepts a single-point footprint between two previously mapped numbered homes. Both must have the same street and ONS postcode as the candidate. Their numbers must bracket the supplied OSM house number by one or two on each side. Require a span of 6–50 metres and a distance from the midpoint of at most four metres and at most one fifth of the span. The number comes from the footprint or its address node. No number or date is interpolated. These labels remain suggestions under the same open database terms above.

Checks against the Powys, Exeter and Dorset address selectors identified three discrepancies among eight preliminary candidates. All three are excluded. The remaining five matched the offered property reference, number and street prefix. This small check cannot verify the whole layer.

### East Renfrewshire numbered homes, 19 December 2026

[Additional labels](public/east-renfrewshire-nodes.json) use explicit street and
number tags on a building or its single address node. Each
building must contain exactly one OS Open UPRN point. Exclude conflicting
labels, shared points, repeated labels and previously offered references.
Two nearby same-street labels corroborate the postcode. For pairs of
explicitly numbered houses, one other house on the same street and
postcode within 35 metres qualifies if their numbers differ by one or
two. A unique interior property point can supply a missing postcode
from the directory for a house. Existing postcode tags must agree. The ONS
directory must match both the district and postcode. The map still shows
unlabelled points and residents must choose their own home.

This adds 7,404 numbered options in 507 active postcode units, including 456
units with no previous numbered choice. The three layers together contain
10,483 labels in 722 units. These counts describe address options only.
The script uses the existing Python dependencies, the May 2026 ONS BFC
district geometry in EPSG:27700, December OS Open UPRN, the Scotland
Geofabrik extract and September 2026 ONSUD.

```sh
python3 public/numbered-buildings.py uprn.zip S12000011-clip.json public/east-renfrewshire-nodes.json scotland.osm.pbf --code S12000011 --onsud ud.zip --east-nodes src/lib/bins/S12000011-buildings.json public/postcode-buildings.json
```

© [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
under [ODbL](https://opendatacommons.org/licenses/odbl/1-0/).
Source: Office for National Statistics licensed under the Open Government
Licence v3.0. Contains OS data © Crown copyright and database right 2026.
Contains Royal Mail data © Royal Mail copyright and Database right 2026.
Contains GeoPlace data © Local Government Information House Limited
copyright and database right 2026.

### Further Scottish address choices, 19 December 2026

The [address layer](public/scottish-address-nodes.json) contains 2,500
additional labels across 287 postcode units. The picker compares each
property reference to the postcode directory and keeps the original map
points. The label suggests an address for the user to confirm. It gives
no information about a household's service or schedule.

|District|Code|Base file|Added labels|
|---|---|---|---:|
|Dumfries and Galloway|S12000006|S12000006-buildings.json|3|
|East Lothian|S12000010|S12000010-buildings.json|21|
|South Ayrshire|S12000028|S12000028-buildings.json|54|
|Fife|S12000047|fife-buildings.json|2,422|

Dumfries and Galloway and East Lothian are limited to DG9 8SW and
EH39 5HT. The council pickers disagreed with three candidate labels
on the same references. The generator excludes those three. Fife and
South Ayrshire labels use the open data checks only. No council list
or household calendar is distributed here.

Use the East Renfrewshire command above with `--address-nodes` in
place of `--east-nodes`, the appropriate district code, boundary and
base file from the table, and a separate output named CODE.json for
each district. Combine the four outputs in the repository root using
Python 3.

```python
import json
from pathlib import Path
codes = ['S12000006', 'S12000010', 'S12000028', 'S12000047']
layers = {c: json.loads(json.loads(Path(c+'.json').read_text())['buildings']) for c in codes}
packed = json.dumps(layers, sort_keys=True, separators=(',', ':'))
Path('public/scottish-address-nodes.json').write_text(json.dumps({'buildings': packed})+'\n')
```

The same data versions, credits and ODbL terms as the East Renfrewshire
layer apply. Postcodes screened against November 2026 ONSPD must be
active, small-user, grid quality 1 and in the named district.

### Nottingham residential choices, 19 December 2026

The Nottingham picker contains 49,642 numbered labels in 2,888 postcode units. The [rebuild script](public/numbered-buildings.py) uses the Nottinghamshire extract, December OS Open UPRN, the district boundary and September 2026 ONSUD with `--code E06000018 --onsud ud.zip`. A single residential footprint can supply a missing postcode through its one interior property point. A conflicting postcode tag is never overwritten.

Where two corroborating addresses are missing within the same postcode, a numbered house can qualify with a nearby address on each side of its number on the same street. Both must be within 70 metres, with numbers one lower and one higher, or two lower and two higher. The house number and street must be explicitly mapped. The postcode still has to match the property's own ONSUD record. The 19 additions passed the November ONSPD active small-user and positional quality 1 checks.

No property references or calendar contents are distributed in this list. The selected address goes to Binable only after consent. The provider's dates can conflict, particularly at New Year.

© OpenStreetMap contributors under ODbL. Contains OS data © Crown copyright and database right 2026. Source: Office for National Statistics licensed under the Open Government Licence v.3.0. Contains Royal Mail data © Royal Mail copyright and database right 2026. Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.

### Boston postcode checks, 19 December 2026

425 numbered matches in 42 postcode units supersede the Boston total above. The September 2026 ONS UPRN Directory checks the authority and postcode of every match and can supply a missing postcode for a single residential footprint. The 46 additions have a house number and street from OpenStreetMap, a unique OS Open UPRN point and at least two nearby labels on the same street and postcode. They span five active small-user postcodes in the November ONSPD. These are candidate homes. Only an individual selection requests dates.

Rebuild with the Lincolnshire extract, December OS Open UPRN and the LAD26 Boston boundary in British National Grid.

```sh
python public/numbered-buildings.py uprn.zip boston.json src/lib/bins/boston-buildings.json lincolnshire.osm.pbf --code E07000136 --onsud ud.zip
```

### Gateshead postcode expansion, 19 December 2026

The Gateshead source file now contains 4,163 numbered candidates across 308 postcode units before the existing two postcode corrections and one conflict warning. This replaces the earlier raw total of 3,898. The 265 additional candidates span 37 active small-user postcodes in the November ONSPD. Each new label requires a matching district and postcode in September ONSUD. The Tyne and Wear OpenStreetMap extract provides the explicit number and street. The postcode can come from the directory if absent on a qualifying single-home footprint. No new labels overlap the review list.

Rebuild using December OS Open UPRN, the Gateshead LAD26 boundary in British National Grid and the 18 December extract.

```sh
python public/numbered-buildings.py uprn.zip gateshead.json src/lib/bins/gateshead-buildings.json tyne-and-wear.osm.pbf --code E08000037 --onsud ud.zip
```

NE9 7BL returned six dates for one selected address via UK Bin Day. No round is shared automatically with other homes. A provider handoff does not establish an individual's collection date.

### Nottingham numbered homes, 19 December 2026

The picker now contains 49,653 numbered choices in 2,888 postcode units. Eleven more labels passed checks across NG2 4DL, NG6 0AW, NG6 8JG and NG6 9JB. Each unit had a new sample returning dated collections. The new NG7 3FF candidate did not match the provider and was omitted.

For a generic building without a postcode, the [builder](public/numbered-buildings.py) requires a number and street, one OS Open UPRN point inside the footprint, a matching Nottingham postcode in September ONSUD and at least two nearby residential buildings with addresses on that street and postcode. This extension is limited to the four sampled postcode units. The match cannot establish household eligibility. The public list contains no property references or dates. Dates are looked up for the selected home after consent.

### Enfield, 19 December 2026

Eight individual postcode and house number checks now include EN1 1HS, N13 4LR and N14 7EX. These three selections each have one open property reference in a single residential footprint matching September ONSUD. The [lookup](https://mybin.day/bin-collection-days/enfield) did not confirm the property reference. The downloadable file contains open building labels only. See [the reconstruction method](public/numbered-buildings.py).

The [holiday table](https://www.enfield.gov.uk/services/rubbish-and-recycling/christmas-and-new-year-rubbish-and-recycling-collections) adjusts nominal dates when the reported pair supports that weekday. We omit conflicting entries. Optional weekly food reminders follow the [service guide](https://www.enfield.gov.uk/services/rubbish-and-recycling/find-my-collection-day) and remain separate from the household calendar.

### Nottingham street relations, 19 December 2026

The directory now has 51,323 labels across 2,971 postcode units. Some
buildings have a number but no street tag. The Nottingham builder accepts
an explicit house or address membership in a named OSM street or
associatedStreet relation when all such memberships agree. It skips
generic buildings and footprints containing another address node for
this step. A road passing near a house cannot supply the street name.

Each additional label requires one property reference inside the
footprint and an exact district and postcode match in September ONSUD.
The adjacent-number check now tests the building type of each neighbour.
The download contains labels only. Dates require a separate, consented
lookup. New Year conflicts remain excluded.

### Enfield optional household lookup, 19 December 2026

For EN1 and EN2, the optional Binable form offers 1,765 numbered choices
in 191 postcode units. These are open address labels only. Some homes
have no provider calendar. Residents can enter a missing address or use
the existing timetable without sharing their address with Binable.

Rebuild with the Greater London OSM extract, December OS Open UPRN,
LAD26 boundary in EPSG 27700 and September 2026 ONSUD.

    python public/numbered-buildings.py uprn.zip boundary.json enfield-suggestions.json greater-london.osm.pbf --code E09000010 --onsud ud.zip --enfield-homes

Use a numbered residential footprint with a single interior property
reference and matching authority and postcode in ONSUD. Count shared
coordinates before deciding whether the footprint is unique. The checked
MY BIN.DAY calendar labels are built separately without --enfield-homes.

### Additional directory matches, 19 December 2026

Run `python3 public/map-postcode-labels.py /path/to/ONSPD_NOV_2026_UK.zip` from the repository root after building the layers above. The downloadable ODbL derivative in public/map-postcode-labels.json contains 1,916 candidates in 331 postcodes across 23 authorities. The source credits above apply. No council or provider responses enter this file.

A numbered OpenStreetMap label can carry a different postcode from the September ONSUD record of its OS Open UPRN point. Require unique reference, unique destination number, no occupied number in the destination, two other numbers on the same street in that directory unit and one within six numbers. Require an active November ONSPD small-user unit with grid quality 1 in the same authority. The picker requires a matching directory point at runtime. The original postcode list retains disputed labels with a warning and map review. A pin can represent a different entrance or building. These are suggestions, never proof of a collection round.

Offline checks found all 1,916 distinct points in the picker. Powys independently matched number, street and reference for one candidate each at SY10 0LF, SY21 7QT and SY21 7QL, and both additions at SY21 7TG. No property references or individual schedules are included in this evidence.

### Chichester PO18 9BL, 19 December 2026

The Chichester builder now accepts a missing postcode in PO18 from an unambiguous interior OS Open UPRN and its September ONSUD district and postcode. PO18 9BL passed the November ONSPD active small-user and positional quality checks. Four numbered labels from the West Sussex extract were added, preserving all previous lists. This brings the total to 1,589 suggestions across 135 units. The first new choice returned a matching Chichester District Council calendar via Binable. The independent UK Bin Day check returned no dates. These suggestions carry no schedule or implied service eligibility.

From the repository root, run the existing Python builder with the district boundary in British National Grid, for example

```sh
python3 public/numbered-buildings.py uprn.zip E07000225-clip.json src/lib/bins/chichester-suggestions.json west-sussex.osm.pbf --code E07000225 --onsud ud.zip
```

### Nottingham pairs on short streets, 19 December 2026

Two explicitly numbered residential buildings on the same street can
corroborate each other within 35 metres when their numbers differ by
one or two. Both references must match the postcode in September ONSUD.
Each requires a single property point inside the footprint. The extra
candidate cannot displace an existing number and street. This added
18 labels in nine postcode units, seven previously missing, for a total
of 51,341 choices across 2,978 units. A neighbour never supplies dates.

### Manual Chichester District checks, 19 December 2026

The [postcode builder](public/chichester-units.py) covers 226 additional
postcode units without open house labels. It selects active small-user
units with positional quality 1 in three built-up areas sampled with
Binable. It requires at least five September 2026 directory entries,
all in Chichester District. The November 2026 ONSPD built-up area and
postal district must both match. ONSPD and ONSUD attribution above applies.

| Postal town | District | Built-up area | Manual units |
|---|---|---|---:|
| Billingshurst | RH14 | E63020467 | 17 |
| Petworth | GU28 | E63020583 | 70 |
| Chichester | PO20 | E63021038 | 139 |

Residents can enter a house number and street with consent. The postcode
list contains no addresses or service assignments. Check the district at
lookup and require a matching provider, address and service dates. The
counts describe form availability only. GU28 0BB remains outside the
list after two unsuccessful checks.

Run after rebuilding the numbered house labels.

```sh
python3 public/chichester-units.py onspd.zip onsud.zip src/lib/bins/chichester-suggestions.json src/lib/bins/chichester-manual.json
```

### Fylde household lookup in PR4, 19 December 2026

[Village builder](public/fylde-villages.py) uses November 2026 ONSPD
active small-user postcodes of grid quality 1 in Fylde. Require a matching
built-up area and parish, then at least five September 2026 ONSUD entries,
all in that district and parish. The provider town is Freckleton or Warton
only for the selected units. The same ONS and OS credits above apply.

Each village has 104 qualifying postcode units. Of the 208, 17 have
numbered labels and 191 support manual entry only. Four previously
supported postcode lists cross parish boundaries within Fylde and retain
their earlier routing separately. Always require consent and an exact
provider response. Village membership never supplies a date.

Eight additional houses in PR4 1DP, PR4 1HJ, PR4 1RS and PR4 1ZA have
one point inside each mapped house. Two same-street numbers within
35 metres differing by one or two corroborate each other. Each must
match its own directory postcode. No property references are exported.

```sh
python3 public/fylde-villages.py ons.zip ud.zip src/lib/bins/fylde-villages.json
python3 public/numbered-buildings.py uprn.zip E07000119-clip.json src/lib/bins/fylde-suggestions.json lancashire.osm.pbf --code E07000119 --onsud ud.zip
```

### Gateshead address pairs, 19 December 2026

The Gateshead rebuild above now yields 4,172 candidates across 311 postcode units before postcode review. Nine additional choices in five active postcode units use the same pair checks as Nottingham. Both houses must have distinct, explicit residential footprints, individual property points, street and number labels, and the same postcode confirmed by ONSUD. Numbers must differ by one or two, within 35 metres, without introducing a duplicate number and street. The pair establishes possible address choices only. Each calendar still requires a separate match for the selected property.

### Powys and Bridgend address pairs, 19 December 2026

The new layer uses the September 2026 ONSUD postcode of a unique OS Open UPRN inside an explicitly residential building. Both numbers must be mapped on the same street, differ by one or two and lie within 35 metres. Existing labels and references take priority. Only matching postcode points on the existing map can display an additional name. The name never supplies dates.

Both pairs at SY22 5DN and LD3 9BU matched the Powys address picker by reference and label. The trial at SY21 7BU failed that check and is excluded. SY22 6FG remains a point selection. The three Bridgend pairs are candidates from open data only. No council address lists are redistributed.

Rebuild from the root using the same December OS Open UPRN, LAD26 boundary and Welsh extract as above. Keep map-postcode-labels.json alongside postcode-buildings.json.

```sh
for area in powys bridgend; do
  code=W06000023
  if test "$area" = bridgend; then code=W06000013; fi
  python3 public/numbered-buildings.py uprn.zip "$code-clip.json" "public/$area-nodes.json" wales.osm.pbf --code "$code" --onsud ud.zip --address-nodes "src/lib/bins/$area-buildings.json" public/postcode-buildings.json
done
```
