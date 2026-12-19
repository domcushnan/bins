"""Build city-blocks.json locally with Python, osmium and the Greater London
extract from https://download.geofabrik.de/europe/united-kingdom/england/greater-london.html
Run python city-blocks.py greater-london.osm.pbf ons.zip > city-blocks.json
© OpenStreetMap contributors, https://www.openstreetmap.org/copyright (ODbL).
Use the November 2026 ONS Postcode Directory (OGL v3.0).
Contains OS data and National Statistics data © Crown copyright and database right 2026.
Only reviewed residential buildings and estate locations. Never infer a
postcode from a nearby building or assume every flat has cupboard service.
"""
import csv
import io
import zipfile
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

# Supplement explicit tags only where a precise postcode centre falls
# inside one reviewed residential way. This is a suggestion to confirm.
# https://www.cityoflondon.gov.uk/services/barbican-estate/barbican-estate-resident-information-pack/barbican-estate-service-charges-by-block
barbican = {
    34038670: 'Speed House',
    34038671: 'Andrewes House',
    34038672: 'Willoughby House',
    34038673: 'Gilbert House',
    34038676: 'Defoe House',
    34038677: 'Thomas More House',
    34038678: 'Mountjoy House',
    34038679: 'Seddon House',
    34038683: 'Shakespeare Tower',
    34038684: 'Cromwell Tower',
    34038685: 'Lauderdale Tower',
    34039995: 'Ben Jonson House',
    34039996: 'Breton House',
    34040001: 'Bryer Court',
    91973940: 'John Trundle Court',
    257777649: 'Bunyan Court',
}
# Mixed-use and mews outlines on the City's block list. Restrict them
# to the reviewed small-user postcodes and require resident confirmation.
other_blocks = {
    156193761: ('Wallside', 'residential', 'EC2Y 8BH'),
    156268363: ('Brandon Mews', 'yes', 'EC2Y 8BE'),
    177832589: ('Frobisher Crescent', 'yes', 'EC2Y 8HD'),
}
reviewed = {name: pc for name, _, pc in other_blocks.values()}
polygons = {}
for way in osmium.FileProcessor(sys.argv[1]).with_locations().with_filter(osmium.filter.KeyFilter('building')):
    if not way.is_way() or (way.id not in barbican and way.id not in other_blocks):
        continue
    if way.id in other_blocks:
        name, kind, _ = other_blocks[way.id]
    else:
        name, kind = barbican[way.id], 'apartments'
    if not way.is_closed() or (way.tags.get('name') or way.tags.get('addr:housename')) != name or way.tags['building'] != kind:
        raise ValueError(f'Review building {name}')
    polygons[name] = [(n.lon, n.lat) for n in way.nodes]
if len(polygons) != len(barbican) + len(other_blocks):
    raise ValueError('Missing building')


def inside(x, y, polygon):
    crossings = sum(
        (b > y) != (d > y) and x < a + (y - b) * (c - a) / (d - b)
        for (a, b), (c, d) in zip(polygon, polygon[1:])
    )
    return crossings % 2 == 1


with zipfile.ZipFile(sys.argv[2]) as archive:
    with archive.open('Data/multi_csv/ONSPD_NOV_2026_UK_EC.csv') as raw:
        for row in csv.DictReader(io.TextIOWrapper(raw, encoding='utf-8-sig')):
            pc = row['pcds']
            if (not pc.startswith('EC2Y 8') or row['doterm'] or row['lad26cd'] != 'E09000001'
                    or row['usrtypind'] != '0' or row['gridind'] != '1'):
                continue
            hits = [name for name, polygon in polygons.items()
                    if inside(float(row['long']), float(row['lat']), polygon)]
            if len(hits) == 1 and reviewed.get(hits[0], pc) == pc:
                suggestion = [hits[0], 'barbican']
                if directory.setdefault(pc, suggestion) != suggestion:
                    raise ValueError(f'Conflicting map data for {pc}')
for name, pc in reviewed.items():
    if directory.get(pc) != [name, 'barbican']:
        raise ValueError(f'Review building assignment for {pc}')
# Two reviewed East London locations. The Mansell Street Estate guide
# identifies Guinness Court. The other polygon is an estate, not one block.
# https://www.cityoflondon.gov.uk/services/waste-and-recycling/household-waste-and-recycling/your-waste-collection-services/mansell-street-estate-recycling
# https://uc.checkmypostcode.uk/e17ad
guinness = {'E1 8AB', 'E1 8AE', 'E1 8AQ'}
east = {pc: (150382505, 'Guinness Court', 'mansell') for pc in guinness}
# Postcode centres within the estate. The suggestion must be confirmed
# because some property points fall outside the mapped polygon.
for pc in ('E1 7AD', 'E1 7EA', 'E1 7EB', 'E1 7ED'):
    east[pc] = (27510063, 'Petticoat Square', 'middlesex')
outlines = {}
for way in osmium.FileProcessor(sys.argv[1]).with_locations().with_filter(osmium.filter.IdFilter([150382505, 27510063])):
    if not way.is_way() or not way.is_closed():
        continue
    t = way.tags
    if way.id == 150382505:
        if (t.get('building') != 'apartments' or t.get('addr:street') != 'Mansell Street'
                or set(t.get('addr:postcode', '').split(';')) != guinness):
            raise ValueError('Review Guinness Court tags')
    elif t.get('landuse') != 'residential' or t.get('name') != 'Middlesex Street Estate':
        raise ValueError('Review estate boundary')
    outlines[way.id] = [(n.lon, n.lat) for n in way.nodes]

with zipfile.ZipFile(sys.argv[2]) as archive:
    with archive.open('Data/multi_csv/ONSPD_NOV_2026_UK_E.csv') as raw:
        for row in csv.DictReader(io.TextIOWrapper(raw, encoding='utf-8-sig')):
            pc = row['pcds']
            if pc not in east or row['doterm'] or row['lad26cd'] != 'E09000001':
                continue
            way_id, name, estate = east[pc]
            if (row['usrtypind'] != '0' or row['gridind'] != '1'
                    or not inside(float(row['long']), float(row['lat']), outlines[way_id])):
                raise ValueError(f'Review location for {pc}')
            if directory.setdefault(pc, [name, estate]) != [name, estate]:
                raise ValueError(f'Conflicting estate for {pc}')
if not east.keys() <= directory.keys():
    raise ValueError('Review missing estate postcodes')

print(json.dumps(directory, sort_keys=True, indent=2))
