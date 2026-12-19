"""Offline household labels for North Buckinghamshire. No collection data.
© OpenStreetMap contributors, ODbL. See bucks-method.txt for terms and sources.
Python with osmium and shapely 2. Use the November ONSPD areas from scripts/bucks-areas.py.
"""
import argparse,collections,json,zipfile
from pathlib import Path
import shapely, osmium, re
from shapely.geometry import Polygon

p=argparse.ArgumentParser()
p.add_argument('archive',type=Path)
p.add_argument('boundary',type=Path)
p.add_argument('output',type=Path)
p.add_argument('pbf',type=Path)
p.add_argument('onsud',type=Path)
p.add_argument('areas',type=Path)
args=p.parse_args()
args.code='E06000060'
source=json.loads(args.boundary.read_text())
assert source['crs']['properties']['name']=='EPSG:27700' and len(source['features'])==1
feature=source['features'][0]
assert feature['properties']['LAD26CD']==args.code
border=shapely.geometry.shape(feature['geometry'])
shapely.prepare(border)
west,south,east,north=border.bounds
points=collections.defaultdict(set)
with zipfile.ZipFile(args.archive) as archive:
    for name in archive.namelist():
        if not name.lower().endswith('.csv'):continue
        with archive.open(name) as f:
            next(f)
            for line in f:
                key,x,y,lat,lon=line.split(b',')
                if not south<float(y)<north or not west<float(x)<east:continue
                if not shapely.contains_xy(border,float(x),float(y)):continue
                if not key.isdigit():raise ValueError('Invalid property reference')
                points[round(float(lat)*1000000),round(float(lon)*1000000)].add(int(key))
rows=[(y,x,str(next(iter(ids)))) for (y,x),ids in sorted(points.items()) if len(ids)==1]
def join(pbf,rows):
 points=shapely.points([(int(x)/1e6,int(y)/1e6) for y,x,_ in rows])
 tree=shapely.STRtree(points)
 matches=collections.defaultdict(list)
 for way in osmium.FileProcessor(str(pbf)).with_locations().with_filter(osmium.filter.EntityFilter(osmium.osm.WAY)).with_filter(osmium.filter.KeyFilter('addr:housenumber')):
  if way.tags.get('building') not in ('house','detached','semidetached_house','terrace','bungalow'):continue
  pc=way.tags.get('addr:postcode','').upper()
  n=way.tags.get('addr:housenumber','')
  street=way.tags.get('addr:street','')
  if not re.fullmatch('[A-Z]{1,2}[0-9]{1,2} [0-9][A-Z]{2}',pc) or not re.fullmatch('[0-9]{1,4}',n) or not street:continue
  try:
   if not way.is_closed():continue
   poly=Polygon([(nd.lon,nd.lat) for nd in way.nodes])
  except Exception:continue
  if any(key in way.tags for key in ('addr:flats','addr:unit','shop','office','amenity','addr:housename')):continue
  if not re.fullmatch(r"[A-Za-z .’'-]{2,75}",street):continue
  if not poly.is_valid:continue
  ids=tree.query(poly,predicate='contains')
  if len(ids)==1:matches[pc].append((n,street,rows[ids[0]][2]))

 keys=collections.Counter(key for group in matches.values() for _,_,key in group)
 out={}
 for pc,group in sorted(matches.items()):
  counts=collections.Counter(n for n,_,_ in group)
  addresses=[(n,street,key) for n,street,key in group if counts[n]==1 and keys[key]==1]
  if addresses:out[pc]=sorted(addresses,key=lambda row:(row[1],int(row[0])))
 return out
result=join(args.pbf,rows)

m=result
north=set(json.loads(args.areas.read_text())['north'].split())
lookup={k:pc for pc,rows in m.items() if pc.replace(' ','') in north for _,_,k in rows}
valid=set()
with zipfile.ZipFile(args.onsud) as archive:
 for row in archive.open('Data/ONSUD_E128_SEP_2026_SE.csv'):
  ref,_,_,pc,_,_,district,_=row.split(b',',7)
  if district==b'E06000060' and lookup.get(ref.decode())==' '.join(pc.decode().split()):valid.add(ref.decode())
counts=collections.Counter((n,s.casefold()) for rows in m.values() for n,s,k in rows)
out={}
for pc,rows in sorted(m.items()):
 homes=[[n+' '+s,k] for n,s,k in rows if k in valid and counts[n,s.casefold()]==1 and re.fullmatch('[1-9][0-9]{0,3}',n)]
 if homes:out[pc]=homes
assert len({ref for group in out.values() for _,ref in group})==sum(map(len,out.values()))
args.output.write_text(json.dumps(out,separators=(',',':')))
