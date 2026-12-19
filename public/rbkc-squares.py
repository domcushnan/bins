"""Usage: python rbkc-squares.py greater-london.osm.pbf uprn.zip ud.zip ons.zip
Greater London OSM extract from Geofabrik, December 2026. OS Open UPRN December 2026.
Use September 2026 ONSUD and November 2026 ONSPD. No flat numbers or UPRNs exported.
Requires osmium and shapely 2. Dates are not derived from building locations.
© OpenStreetMap contributors https://www.openstreetmap.org/copyright
ODbL https://opendatacommons.org/licenses/odbl/1-0/
Contains OS data © Crown copyright and database right 2026.
Source: Office for National Statistics licensed under the Open Government Licence v.3.0.
Contains Royal Mail data © Royal Mail copyright and Database right 2026.
Contains GeoPlace data © Local Government Information House Limited copyright and database right 2026.
"""
import osmium,shapely,json,collections,zipfile,sys,re
pbf,oszip,udzip,onszip=sys.argv[1:]
squares={"Cheniston Gardens":"Cheniston Gardens","Earl's Court Square":"Earl’s Court Square","Earls Court Square":"Earl’s Court Square","Ovington Square":"Ovington Square"}
buildings=[]
for o in osmium.FileProcessor(pbf).with_locations().with_filter(osmium.filter.KeyFilter('building')):
    if not o.is_way() or not o.is_closed():continue
    road=squares.get(o.tags.get('addr:street'))
    if not road or o.tags['building'] not in ['residential','house','apartments','terrace','yes']:continue
    if any(tag in o.tags for tag in ('office','amenity','shop','tourism')):continue
    number=o.tags.get('addr:housenumber','')
    if not re.fullmatch(r'[1-9][0-9]{0,2}[A-Z]?',number):continue
    poly=shapely.Polygon([(n.lon,n.lat) for n in o.nodes])
    if poly.is_valid:buildings.append((poly,road,number,o.tags.get('addr:postcode')))
tree=shapely.STRtree([v[0] for v in buildings])
points=collections.defaultdict(set)
with zipfile.ZipFile(oszip) as z:
    for name in z.namelist():
        if not name.lower().endswith('.csv'):continue
        f=z.open(name)
        next(f)
        for line in f:
            ref,x,y,lat,lon=line.split(b',')
            if not (b'51.48'<lat<b'51.51' and -0.21<float(lon)<-0.15):continue
            hits=tree.query(shapely.Point(float(lon),float(lat)),predicate='within')
            for idx in hits:points[idx].add(ref)
refs=set().union(*points.values())
print(len(buildings),'buildings',len(refs),'references',file=sys.stderr)
matches={}
with zipfile.ZipFile(udzip) as z:
    for row in z.open('Data/ONSUD_E128_SEP_2026_LN.csv'):
        ref,_,_,pc,_,_,district,_=row.split(b',',7)
        if ref in refs and district==b'E09000020':matches[ref]=pc.decode()
valid=set()
with zipfile.ZipFile(onszip) as z:
    for name in z.namelist():
        if not name.startswith('Data/multi_csv/') or not name.endswith(('_SW.csv','_W.csv')):continue
        for line in z.open(name):
            if b'E09000020' not in line:continue
            row=line.replace(b'"',b'').split(b',')
            if not row[4] and row[7]==b'E09000020' and row[10]==b'0' and row[13]==b'1':valid.add(row[2].decode())
out=collections.defaultdict(list)
for i,(_,road,number,tag) in enumerate(buildings):
    pcs={matches.get(ref) for ref in points[i]}
    if len(pcs)!=1:continue
    pc=pcs.pop()
    if pc not in valid or tag and tag!=pc:continue
    out[pc].append([number,road])
for pc,items in out.items():
    assert len(set(n for n,r in items))==len(items) and len(set(r for n,r in items))==1
    items.sort(key=lambda item:int(re.match(r'\d+',item[0])[0]))
print(json.dumps(out,sort_keys=True,ensure_ascii=False))
