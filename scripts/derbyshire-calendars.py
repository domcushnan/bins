"""python3 scripts/derbyshire-calendars.py ons.zip ud.zip >src/lib/bins/derbyshire-towns.json
Use ONSPD November 2026 and ONSUD September 2026. No property data exported.
See public/derbyshire-method.txt for sources and limitations.
"""
import collections
import json
import sys
import zipfile

# District, April 2026 parish, ONSPD built-up area.
places = {
    ('E07000038','E04002867','E63015790'): 'Dronfield',
    ('E07000038','E04002868','E63015783'): 'Eckington',
    ('E07000038','E04002873','E63015769'): 'Killamarsh',
    ('E07000038','E04002866','E63015985'): 'Clay Cross',
    ('E07000038','E04002884','E63015939'): 'Wingerworth',
    ('E07000038','E04002875','E63015961'): 'North Wingfield',
    ('E07000033','E04002704','E63015900'): 'Bolsover',
    ('E07000033','E04002701','E63015834'): 'Clowne',
    ('E07000033','E04002699','E63015814'): 'Barlborough',
    ('E07000033','E04012402','E63015817'): 'Whitwell',
    ('E07000033','E04012401','E63015859'): 'Creswell',
    ('E07000033','E04002708','E63015936'): 'Shirebrook',
    ('E07000033','E04002709','E63016067'): 'South Normanton',
    ('E07000033','E04002705','E63016081'): 'Pinxton',
    ('E07000033','E04002710','E63016011'): 'Tibshelf',
    ('E07000033','E04002703','E63015955'): 'Glapwell',
}
# September ONSUD still uses the 2024 built-up areas. Match exact
# published names across versions, including district disambiguation.
def areas(path):
    with zipfile.ZipFile(path) as archive:
        name, = [n for n in archive.namelist() if n.startswith('Documents/BUA ') and n.endswith('.csv')]
        return {row.split(b',')[0].decode('utf-8-sig'):row.strip().split(b',')[1].strip(b'"') for row in archive.open(name)}

current = areas(sys.argv[1])
previous = areas(sys.argv[2])
older = {}
for _, _, code in places:
    older[code], = [old for old, name in previous.items() if name==current[code]]
eligible = {}
with zipfile.ZipFile(sys.argv[1]) as archive:
    for name in archive.namelist():
        if not name.startswith('Data/multi_csv/') or not name.endswith(('_S.csv','_NG.csv','_DE.csv')):
            continue
        for row in archive.open(name):
            if b'E07000038' not in row and b'E07000033' not in row:
                continue
            fields = row.replace(b'"',b'').split(b',')
            key = tuple(fields[i].decode() for i in (7,9,38))
            if key in places and not fields[4] and fields[10]==b'0' and fields[13]==b'1':
                eligible[fields[2]] = key

counts = collections.Counter()
excluded = set()
with zipfile.ZipFile(sys.argv[2]) as archive:
    for name in archive.namelist():
        if not name.startswith('Data/ONSUD_') or not name.endswith('.csv'):
            continue
        for row in archive.open(name):
            pc = row.split(b',',4)[3]
            if pc not in eligible:
                continue
            fields = row.split(b',')
            district, parish, bua = eligible[pc]
            if tuple(fields[i].decode() for i in (6,8,22)) != (district, parish, older[bua]):
                excluded.add(pc)
            counts[pc] += 1

result = collections.defaultdict(list)
for pc in sorted(eligible):
    if counts[pc]>=5 and pc not in excluded:
        result[places[eligible[pc]]].append(pc.decode().replace(' ',''))
if set(result) != set(places.values()):
    raise ValueError('Missing town. Check ONS releases and codes.')
print(json.dumps({town:' '.join(values) for town,values in result.items()},sort_keys=True,indent=2))
