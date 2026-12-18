# Surrey waste collection areas

[Surrey’s transition guidance](https://www.surreylgrhub.gov.uk/frequently-asked-questions) lists the eleven districts and two successor authorities. The [government programme](https://www.gov.uk/guidance/local-government-reorganisation-list-of-programme-announcements) confirms April 2027. Collection arrangements may change later. The status page counts service areas across the transition, preserving the original 361-area denominator.

From 1 April 2027 in Europe/London, if postcodes.io supplies an English unitary code and East Surrey or West Surrey, the postcode resolver checks the November 2026 directory. An exact match within the same successor area retains the district service key for the existing calendar adapter and cache. Unrecognised postcodes and mismatches retain the returned authority. No nearest-neighbour routing. No dates or address labels are derived from this file. The actual successor code values and live post-transition services still need verification after the handover.

This preserves legacy keys only while the corresponding checkers continue serving residents. Before changing a key, verify an offered property, check the source dates against the live app, then migrate saved schedule references. The 2027 transition test uses a fictional successor code. No other proposed reorganisations are enabled.

## Reproduction and attribution

[ONS Postcode Directory, November 2026](https://www.arcgis.com/home/item.html?id=c30935856807445cb57da840abf54b29), active GB postcodes only. The script verifies the source SHA-256, excludes terminated entries and keeps only postcodes and district codes. This is a historical lookup. Do not replace it with a post-merger directory. Run `python3 scripts/surrey-routing.py /path/to/ons.zip` and `npm test`.

Contains OS data © Crown copyright and database right 2026

Contains Royal Mail data © Royal Mail copyright and database right 2026

Source: Office for National Statistics licensed under the Open Government Licence v.3.0

[ONS licence conditions](https://www.ons.gov.uk/methodology/geography/licences) and [Open Government Licence](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). These permissions do not cover council calendar data or property labels.
