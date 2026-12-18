"""Build city-blocks.json locally with Python, osmium and the Greater London
extract from https://download.geofabrik.de/europe/united-kingdom/england/greater-london.html
Run python city-blocks.py greater-london.osm.pbf > city-blocks.json
© OpenStreetMap contributors, https://www.openstreetmap.org/copyright (ODbL).
Only named apartment buildings on reviewed City estates. Never infer a
postcode from a nearby building or assume every flat has cupboard service.
"""
import json
import osmium
import re
import sys

# Verify the estate in the City residential directory or recycling map.
# https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services
approved = {
    'Silk Street': ('barbican', {'Cromwell Tower'}),
    'Middlesex Street': ('middlesex', {'Petticoat Tower'}),
    'Golden Lane Estate': ('golden', {
        'Crescent House', 'Great Arthur House', 'Bowater House', 'Bayer House',
        'Basterfield House', 'Stanley Cohen House', 'Cullum Welch House',
        'Cuthbert Harrowing House', 'Hatfield House',
    }),
}
directory = {}
for o in osmium.FileProcessor(sys.argv[1]).with_filter(osmium.filter.KeyFilter('addr:postcode')):
    t = o.tags
    if t.get('building') != 'apartments':
        continue
    estate, names = approved.get(t.get('addr:street'), (None, set()))
    name = t.get('addr:housename') or t.get('name')
    if name not in names:
        continue
    for pc in t['addr:postcode'].split(';'):
        pc = pc.strip()
        if not re.fullmatch(r'(?:EC1Y 0|EC2Y 8|E1 7)[A-Z]{2}', pc):
            raise ValueError('Review new postcode')
        if directory.setdefault(pc, [name, estate]) != [name, estate]:
            raise ValueError('Ambiguous building')
print(json.dumps(directory, sort_keys=True, indent=2))
